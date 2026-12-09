import { describe, it, expect, beforeEach } from 'vitest';
import { createApiDispatcher } from '../api/[...path].js';
import { withRequestSecurity } from '../api/_lib/requestSecurity.js';
import { createStreetlightOutageReportsHandler } from '../api/_lib/handlers/streetlight-outage-reports.js';
import { InMemoryStreetlightOutageStore, FirestoreStreetlightOutageStore } from '../api/_lib/streetlightOutageReportStore.js';
import { createRateLimiter } from '../api/_lib/abuseGuard.js';
import { StreetlightFirestoreFixture } from './helpers/streetlightFirestore.js';

// Synthetic accounts and data only.
const ACTORS = {
  'Bearer citizen-a': { ok: true, actorId: 'user_citizen_a', role: 'citizen', streetlightRole: null, jurisdiction: '*' },
  'Bearer citizen-b': { ok: true, actorId: 'user_citizen_b', role: 'citizen', streetlightRole: 'supervisor', jurisdiction: '*' },
  'Bearer reviewer': { ok: true, actorId: 'user_reviewer', role: 'admin', streetlightRole: 'reviewer', jurisdiction: 'demo-city' },
  'Bearer operator': { ok: true, actorId: 'user_operator', role: 'admin', streetlightRole: null, jurisdiction: '*' },
  'Bearer ward2': { ok: true, actorId: 'user_ward2', role: 'admin', streetlightRole: 'operator', jurisdiction: 'ward-2' },
  'Bearer auditor': { ok: true, actorId: 'user_auditor', role: 'admin', streetlightRole: 'auditor', jurisdiction: '*' },
};
const verifyActor = async (req) => ACTORS[req.headers?.authorization] || { ok: false, status: 401, error: 'Sign in to continue.' };

let nowMs = Date.parse('2026-12-08T18:30:00Z');
const code = (c) => `SL-${c.repeat(4)}-EFGH-JKMN-PQRS`;
const report = (over = {}) => ({
  reportId: code('A'), jurisdiction: 'demo-city', location: { lat: 30.70001, lon: 76.70001 },
  observedAt: '2026-12-08T17:00:00Z', poleCode: 'DC-W1-001', declaredState: 'off', ...over,
});

function mockRes() {
  return {
    statusCode: 200, headers: {}, body: null, writableEnded: false,
    setHeader(k, v) { this.headers[k] = v; },
    getHeader(k) { return this.headers[k]; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; this.writableEnded = true; return this; },
    end() { this.writableEnded = true; return this; },
  };
}

function setup(over = {}) {
  const store = over.store || new InMemoryStreetlightOutageStore();
  const handler = createStreetlightOutageReportsHandler({
    verifyActor,
    getStore: async () => store,
    rateLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
    reportLimiter: createRateLimiter({ limit: 100, windowMs: 3600000 }),
    now: () => nowMs,
    actorSalt: 'test-salt',
    ...over,
  });
  const call = async (method, path, { token, body, headers = {} } = {}) => {
    const res = mockRes();
    await handler({
      method, url: `/api/streetlight-outage-reports${path}`,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body,
    }, res);
    return res;
  };
  return { store, call };
}

describe('streetlight outage reports API (#2744)', () => {
  beforeEach(() => { nowMs = Date.parse('2026-12-08T18:30:00Z'); });

  it('serves public config without auth, including whether storage is persistent', async () => {
    const { call } = setup();
    const res = await call('GET', '');
    expect(res.statusCode).toBe(200);
    expect(res.headers['Cache-Control']).toBe('no-store');
    expect(res.body).toMatchObject({ service: 'streetlight-outage-reports', storage: { available: true, persistent: false } });
    expect(res.body.jurisdictions[0].poles.length).toBeGreaterThan(3);
    expect(JSON.stringify(res.body.jurisdictions)).not.toContain('F-11');
    const down = setup({ getStore: async () => { throw new Error('no db'); } });
    expect((await down.call('GET', '')).body.storage).toEqual({ available: false, persistent: false });
    const list = await down.call('GET', '/outages');
    expect(list.statusCode).toBe(503);
    expect(list.body.code).toBe('ERR_STORAGE_UNAVAILABLE');
  });

  it('requires sign-in to report and rejects personal data and invalid input', async () => {
    const { call, store } = setup();
    expect((await call('POST', '/reports', { body: report() })).statusCode).toBe(401);
    const pii = await call('POST', '/reports', { token: 'citizen-a', body: { ...report(), phone: '9876543210' } });
    expect(pii.statusCode).toBe(400);
    expect(pii.body.code).toBe('ERR_PERSONAL_DATA');
    const pii2 = await call('POST', '/reports', { token: 'citizen-a', body: report({ poleCode: 'me@mail.example' }) });
    expect(pii2.body.code).toBe('ERR_PERSONAL_DATA');
    const bad = await call('POST', '/reports', { token: 'citizen-a', body: report({ declaredState: 'on', location: { lat: 28.6, lon: 77.2 } }) });
    expect(bad.statusCode).toBe(400);
    expect(bad.body.code).toBe('ERR_INVALID_REPORT');
    expect(bad.body.details.length).toBe(2);
    expect((await call('POST', '/reports', { token: 'citizen-a', body: '{not json' })).body.code).toBe('ERR_INVALID_JSON');
    expect(await store.listOutages({ jurisdiction: 'demo-city' })).toEqual([]);
  });

  it('runs the full citizen-to-reviewer workflow end to end', async () => {
    const { call } = setup();
    // 1. Citizen reports; the response explains that a reviewer checks it.
    const created = await call('POST', '/reports', { token: 'citizen-a', body: report() });
    expect(created.statusCode).toBe(201);
    expect(created.body).toMatchObject({ trackingCode: code('A'), merged: false, replay: false, poleMatch: { reason: 'pole_code', poleId: 'DC-W1-001' } });
    expect(created.body.explanation.join(' ')).toMatch(/operator will check/);
    const id = created.body.outage.id;
    // Retrying the same request is safe; reusing the code for another report is not.
    expect((await call('POST', '/reports', { token: 'citizen-a', body: report() })).statusCode).toBe(200);
    expect((await call('POST', '/reports', { token: 'citizen-a', body: report({ declaredState: 'dim' }) })).statusCode).toBe(409);
    // 2. A second person reports the same pole: merged, counted once each.
    const second = await call('POST', '/reports', { token: 'citizen-b', body: report({ reportId: code('B') }) });
    expect(second.body).toMatchObject({ merged: true, outage: { id, distinctReports: 2 } });
    expect(second.body.outage.yourReport.merged).toBe(true);

    // 3. Public list and tracking show status without reporter data.
    const list = await call('GET', '/outages?jurisdiction=demo-city');
    expect(list.body.outages).toHaveLength(1);
    expect(list.body.outages[0]).toMatchObject({ id, status: 'open_unconfirmed', poleId: 'DC-W1-001' });
    const track = await call('GET', `/track/${code('B')}`);
    expect(track.body.outage.latestMessage).toMatch(/reviewer will check/);
    for (const body of [list.body, track.body, created.body]) {
      expect(JSON.stringify(body)).not.toMatch(/user_citizen|bucket|history/);
    }
    expect((await call('GET', '/track/not-a-code')).statusCode).toBe(400);
    expect((await call('GET', `/track/${code('Z')}`)).statusCode).toBe(404);

    // 4. Review queue: citizens (even with a forged streetlightRole) are refused.
    expect((await call('GET', '/review-queue')).statusCode).toBe(401);
    expect((await call('GET', '/review-queue', { token: 'citizen-b' })).statusCode).toBe(403);
    const queue = await call('GET', '/review-queue', { token: 'reviewer' });
    expect(queue.statusCode).toBe(200);
    expect(queue.body).toMatchObject({ role: 'reviewer', scope: 'demo-city' });
    expect(queue.body.outages[0]).toMatchObject({ id, version: 2, priority: { band: 'normal' } });

    // 5. After 25 hours unverified, the review lead is notified.
    nowMs += 25 * 3600000;
    const overdue = await call('GET', '/review-queue', { token: 'reviewer' });
    expect(overdue.body.notifications).toEqual([expect.objectContaining({ to: 'review_lead', id, band: 'high' })]);

    // 6. Verify, update, resolve with role checks.
    expect((await call('POST', `/outages/${id}/verify`, { token: 'citizen-a', body: { decision: 'confirmed' } })).statusCode).toBe(403);
    expect((await call('POST', `/outages/${id}/verify`, { token: 'auditor', body: { decision: 'confirmed' } })).statusCode).toBe(403);
    expect((await call('POST', `/outages/${id}/verify`, { token: 'reviewer', body: { decision: 'confirmed', expectedVersion: 1 } })).body.code).toBe('stale_version');
    const verified = await call('POST', `/outages/${id}/verify`, { token: 'reviewer', body: { decision: 'confirmed', expectedVersion: 2 } });
    expect(verified.statusCode).toBe(200);
    expect(verified.body.outage).toMatchObject({ status: 'confirmed', workStage: 'awaiting_crew', version: 3 });
    expect((await call('POST', `/outages/${id}/verify`, { token: 'reviewer', body: { decision: 'confirmed' } })).statusCode).toBe(409);
    const staged = await call('POST', `/outages/${id}/update`, { token: 'reviewer', body: { workStage: 'crew_assigned', note: 'Crew 4 today' } });
    expect(staged.body.outage.workStage).toBe('crew_assigned');
    expect((await call('POST', `/outages/${id}/resolve`, { token: 'reviewer', body: {} })).statusCode).toBe(403);
    const resolved = await call('POST', `/outages/${id}/resolve`, { token: 'operator', body: { note: 'Lamp replaced' } });
    expect(resolved.body.outage).toMatchObject({ status: 'resolved', workStage: null });

    // 7. The citizen sees every step; the outage moves to the closed list.
    const timeline = (await call('GET', `/track/${code('A')}`)).body.outage.timeline.map((e) => e.key);
    expect(timeline).toEqual(['status.open_unconfirmed', 'status.confirmed', 'stage.crew_assigned', 'status.resolved']);
    expect((await call('GET', '/outages')).body.outages).toEqual([]);
    expect((await call('GET', '/outages?state=closed')).body.outages[0].id).toBe(id);

    // 8. The audit log is for supervisors and auditors, verifies, and holds no account ids or notes.
    expect((await call('GET', '/audit-log', { token: 'operator' })).statusCode).toBe(403);
    const audit = await call('GET', '/audit-log', { token: 'auditor' });
    expect(audit.body.verification).toMatchObject({ ok: true, complete: true });
    expect(audit.body.entries.map((e) => e.type)).toEqual(['outage.created', 'outage.report_merged', 'outage.verified', 'outage.updated', 'outage.resolved']);
    expect(JSON.stringify(audit.body)).not.toMatch(/user_|Crew 4|Lamp replaced/);
  });

  it('keeps ward-scoped staff inside their ward', async () => {
    const { call } = setup();
    const w1 = await call('POST', '/reports', { token: 'citizen-a', body: report() });
    const w2 = await call('POST', '/reports', { token: 'citizen-a', body: report({ reportId: code('C'), poleCode: 'DC-W2-001', location: { lat: 30.71, lon: 76.71 } }) });
    const queue = await call('GET', '/review-queue', { token: 'ward2' });
    expect(queue.body.outages.map((o) => o.id)).toEqual([w2.body.outage.id]);
    const denied = await call('POST', `/outages/${w1.body.outage.id}/verify`, { token: 'ward2', body: { decision: 'confirmed' } });
    expect(denied.statusCode).toBe(403);
    expect(denied.body.code).toBe('jurisdiction_forbidden');
    expect((await call('POST', `/outages/${w2.body.outage.id}/verify`, { token: 'ward2', body: { decision: 'confirmed' } })).statusCode).toBe(200);
    expect((await call('GET', '/audit-log', { token: 'ward2' })).statusCode).toBe(403);
  });

  it('validates review input: ids, personal data, notes, versions', async () => {
    const { call } = setup();
    const id = (await call('POST', '/reports', { token: 'citizen-a', body: report() })).body.outage.id;
    expect((await call('POST', '/outages/../verify', { token: 'reviewer', body: { decision: 'confirmed' } })).body.code).toBe('ERR_INVALID_ID');
    expect((await call('POST', '/outages/BAD_ID/verify', { token: 'reviewer', body: { decision: 'confirmed' } })).body.code).toBe('ERR_INVALID_ID');
    expect((await call('POST', '/outages/slo-missing0-00000000/verify', { token: 'reviewer', body: { decision: 'confirmed' } })).statusCode).toBe(404);
    const pii = await call('POST', `/outages/${id}/verify`, { token: 'reviewer', body: { decision: 'dismissed', note: 'Resident at owner@mail.example says fixed' } });
    expect(pii.body.code).toBe('ERR_PERSONAL_DATA');
    expect((await call('POST', `/outages/${id}/verify`, { token: 'reviewer', body: { decision: 'dismissed' } })).body.code).toBe('note_required');
    expect((await call('POST', `/outages/${id}/verify`, { token: 'reviewer', body: { decision: 'confirmed', expectedVersion: '1' } })).body.code).toBe('ERR_INVALID_VERSION');
    expect((await call('POST', `/outages/${id}/update`, { token: 'reviewer', body: { poleId: 'DC-W9-999' } })).body.code).toBe('unknown_pole');
    expect((await call('DELETE', `/outages/${id}`, { token: 'operator' })).statusCode).toBe(404);
  });

  it('rate limits by address and limits reports per person', async () => {
    const ipLimited = setup({ rateLimiter: createRateLimiter({ limit: 1, windowMs: 60000 }) });
    const headers = { 'x-vercel-forwarded-for': '203.0.113.9' };
    expect((await ipLimited.call('GET', '/outages', { headers })).statusCode).toBe(200);
    const blocked = await ipLimited.call('GET', '/outages', { headers });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers['Retry-After']).toBeDefined();

    const perPerson = setup({ reportLimiter: createRateLimiter({ limit: 1, windowMs: 3600000 }) });
    expect((await perPerson.call('POST', '/reports', { token: 'citizen-a', body: report() })).statusCode).toBe(201);
    const second = await perPerson.call('POST', '/reports', { token: 'citizen-a', body: report({ reportId: code('B'), poleCode: 'DC-W1-002', location: { lat: 30.7004, lon: 76.7 } }) });
    expect(second.body.code).toBe('ERR_REPORT_LIMIT');
    expect((await perPerson.call('POST', '/reports', { token: 'citizen-b', body: report({ reportId: code('C') }) })).statusCode).toBe(201);
  });

  it('works the same on the Firestore store and returns 503 when a write fails', async () => {
    const db = new StreetlightFirestoreFixture();
    const { call } = setup({ store: new FirestoreStreetlightOutageStore(db) });
    db.failNext = true;
    const failed = await call('POST', '/reports', { token: 'citizen-a', body: report() });
    expect(failed.statusCode).toBe(503);
    expect(failed.body.trackingCode).toBeUndefined();
    const ok = await call('POST', '/reports', { token: 'citizen-a', body: report() });
    expect(ok.statusCode).toBe(201);
    expect((await call('GET', `/track/${code('A')}`)).body.outage.id).toBe(ok.body.outage.id);
  });
});

// The default export of api/[...path].js also wraps the response in the error-contract proxy; with a
// plain mock response that proxy and the gateway's res.status wrapper recurse (tests/public-toilets.test.js
// fails the same way on main). So these tests use the same dispatcher and the same CSRF/Origin wrapper
// the default export uses, without the error-contract layer.
const apiRouter = withRequestSecurity(createApiDispatcher(), { allowMissingOrigin: true });

describe('dispatcher wiring', () => {
  it('routes the base path and sub-paths through api/[...path].js', async () => {
    const res = mockRes();
    await apiRouter({ method: 'GET', headers: {}, query: { path: ['streetlight-outage-reports'] } }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body.service).toBe('streetlight-outage-reports');
    const sub = mockRes();
    await apiRouter({ method: 'GET', headers: {}, url: '/api/streetlight-outage-reports/outages', query: { path: ['streetlight-outage-reports', 'outages'] } }, sub);
    expect(sub.body?.error).not.toBe('API route not found');
    // Firestore is not configured in tests and the memory store is opt-in, so the store is unavailable.
    expect(sub.statusCode).toBe(503);
  });

  it('keeps CSRF protection for cookie-authenticated reports', async () => {
    const res = mockRes();
    await apiRouter({
      method: 'POST',
      headers: { cookie: '__session=abc', origin: 'https://evil.example', host: 'localhost' },
      url: '/api/streetlight-outage-reports/reports',
      query: { path: ['streetlight-outage-reports', 'reports'] },
      body: report(),
    }, res);
    expect(res.statusCode).toBe(403);
  });
});

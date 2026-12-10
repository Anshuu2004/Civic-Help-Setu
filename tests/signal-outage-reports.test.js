import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createApiDispatcher } from '../api/[...path].js';
import { withRequestSecurity } from '../api/_lib/requestSecurity.js';
import { createSignalOutageReportsHandler, actorRefFor, resolveActorPepper } from '../api/_lib/handlers/signal-outage-reports.js';
import { withApiErrorContract } from '../api/_lib/errorContract.js';
import { createMemorySignalOutageStore } from '../api/_lib/signalOutageStore.js';
import { createRateLimiter } from '../api/_lib/abuseGuard.js';

// All actors, ids and reports below are SYNTHETIC test data.
const PEPPER = 'test-pepper';
const START = Date.parse('2026-12-08T12:00:00.000Z');
const OBSERVED = '2026-12-08T11:30:00Z';

const ACTORS = {
  'Bearer citizen-a': { ok: true, actorId: 'user_citizen_a', role: 'citizen', jurisdiction: '*' },
  'Bearer citizen-b': { ok: true, actorId: 'user_citizen_b', role: 'citizen', jurisdiction: '*' },
  'Bearer citizen-c': { ok: true, actorId: 'user_citizen_c', role: 'citizen', jurisdiction: '*' },
  'Bearer reviewer-dl': { ok: true, actorId: 'user_rev_dl', role: 'admin', jurisdiction: 'IN-DL', municipalRole: 'reviewer' },
  'Bearer reviewer-ka': { ok: true, actorId: 'user_rev_ka', role: 'admin', jurisdiction: 'IN-KA', municipalRole: 'reviewer' },
  'Bearer supervisor-dl': { ok: true, actorId: 'user_sup_dl', role: 'admin', jurisdiction: 'IN-DL', municipalRole: 'supervisor' },
  'Bearer supervisor2-dl': { ok: true, actorId: 'user_sup2_dl', role: 'admin', jurisdiction: 'in-dl', municipalRole: 'supervisor' },
  'Bearer maintenance-dl': { ok: true, actorId: 'user_mnt_dl', role: 'admin', jurisdiction: 'IN-DL', municipalRole: 'maintenance' },
  'Bearer auditor-dl': { ok: true, actorId: 'user_aud_dl', role: 'admin', jurisdiction: 'IN-DL', municipalRole: 'auditor' },
  'Bearer admin-any': { ok: true, actorId: 'user_admin_any', role: 'admin', jurisdiction: '*' },
};

const verifyActor = async (req) => ACTORS[req.headers?.authorization] || { ok: false, status: 401, error: 'Sign in to use this service.' };

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    writableEnded: false,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; this.writableEnded = true; return this; },
    end() { this.writableEnded = true; return this; },
  };
}

let store;
let clock;
let handler;
let seq;

function build(over = {}) {
  return createSignalOutageReportsHandler({
    verifyActor,
    getStore: async () => store,
    rateLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
    submitLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
    nowMs: () => clock,
    pepper: PEPPER,
    newId: () => { seq += 1; return seq.toString(16).padStart(32, '0'); },
    ...over,
  });
}

async function call(method, path, { as, body, headers = {}, h = handler } = {}) {
  const res = mockRes();
  await h({ method, url: `/api/signal-outage-reports${path}`, headers: { ...(as ? { authorization: as } : {}), ...headers }, body }, res);
  return res;
}

const signalReport = (over = {}) => ({
  jurisdiction: 'IN-DL', assetType: 'traffic_signal', assetId: 'dl-sig-001', declaredCondition: 'dark', observedAt: OBSERVED, ...over,
});

beforeEach(() => {
  store = createMemorySignalOutageStore();
  clock = START;
  seq = 0;
  handler = build();
});

describe('signal-outage-reports API: configuration and intake (#2743)', () => {
  it('serves the public form configuration without coordinates and reports the storage kind', async () => {
    const res = await call('GET', '');
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.storage).toEqual({ kind: 'memory', persistent: false });
    expect(res.body.jurisdictions.map((j) => j.code)).toEqual(['IN-DL', 'IN-KA']);
    expect(res.body.assets.length).toBeGreaterThan(5);
    expect(res.body.assets.every((a) => a.lat === undefined && a.lon === undefined)).toBe(true);
    const signal = res.body.assetTypes.find((t) => t.value === 'traffic_signal');
    expect(signal.conditions.map((c) => c.value)).toEqual(['dark', 'flashing_fault', 'partial_failure']);
  });

  it('requires sign-in to submit and answers 503 when storage is not configured', async () => {
    expect((await call('POST', '/reports', { body: signalReport() })).statusCode).toBe(401);
    const noStore = build({ getStore: async () => { throw new Error('storage_unavailable'); } });
    const res = await call('GET', '', { h: noStore });
    expect(res.statusCode).toBe(503);
    expect(res.body.code).toBe('ERR_STORAGE_UNAVAILABLE');
  });

  it('rejects personal data in keys and values before anything is stored', async () => {
    for (const body of [
      signalReport({ note: 'Call me on 98450 12345 please' }),
      signalReport({ note: 'mail resident@example.org' }),
      { ...signalReport(), vehicleNo: 'XX00XX0000' },
      { ...signalReport(), phone: 'n/a' },
    ]) {
      const res = await call('POST', '/reports', { as: 'Bearer citizen-a', body });
      expect(res.statusCode).toBe(422);
      expect(res.body.code).toBe('SENSITIVE_DATA_REJECTED');
    }
    expect((await store.listIncidents('IN-DL', { view: 'all' }))).toHaveLength(0);
  });

  it('keeps the personal-data message specific behind the production error contract', async () => {
    const contracted = withApiErrorContract(handler, { log: () => {} });
    const res = await call('POST', '/reports', { as: 'Bearer citizen-a', body: signalReport({ note: 'Call me on 98450 12345' }), h: contracted });
    expect(res.statusCode).toBe(422);
    expect(res.body).toMatchObject({ errorVersion: 1, code: 'SENSITIVE_DATA_REJECTED', message: 'Personal identifiers cannot be submitted here.' });
    expect(JSON.stringify(res.body)).not.toContain('98450');
  });

  it('rejects invalid input with a clear message', async () => {
    const cases = [
      [signalReport({ declaredCondition: 'working' }), 'choose the problem you saw'],
      [signalReport({ declaredCondition: 'faded' }), 'choose the problem you saw'],
      [{ ...signalReport(), colour: 'red' }, 'unknown field: colour'],
      [signalReport({ jurisdiction: 'XX-YY' }), 'jurisdiction is not supported'],
      [signalReport({ assetId: 'ka-sig-001' }), 'assetId is not a listed location in this area'],
      [signalReport({ assetId: 'dl-zeb-001' }), 'the listed location is a different kind of asset'],
      [signalReport({ assetId: undefined, location: { lat: 12.97, lon: 77.59 }, roadClass: 'local' }), 'location is outside the selected area'],
      [signalReport({ assetId: undefined, location: { lat: 28.7, lon: 77.1, accuracy: 3 }, roadClass: 'local' }), 'location invalid'],
      [signalReport({ observedAt: '2026-12-09T12:00:00Z' }), 'observedAt is in the future'],
      [signalReport({ observedAt: '2026-11-01T12:00:00Z' }), 'observedAt is too old'],
      [signalReport({ observedAt: 'yesterday' }), 'observedAt must be UTC ISO-8601'],
      [signalReport({ note: 'x'.repeat(281) }), 'note longer than 280 characters'],
    ];
    for (const [body, message] of cases) {
      const res = await call('POST', '/reports', { as: 'Bearer citizen-a', body });
      expect(res.statusCode, message).toBe(400);
      expect(res.body.details, message).toContain(message);
    }
    const tooBig = await call('POST', '/reports', { as: 'Bearer citizen-a', body: signalReport({ note: 'y'.repeat(5000) }) });
    expect([400, 413]).toContain(tooBig.statusCode);
    expect((await call('POST', '/reports', { as: 'Bearer citizen-a', body: '[1,2]' })).statusCode).toBe(400);
  });

  it('creates an incident, merges a second reporter and replays a retried request', async () => {
    const first = await call('POST', '/reports', { as: 'Bearer citizen-a', body: signalReport({ clientRequestId: 'req-aaaaaaaa', note: 'Off since the evening.' }) });
    expect(first.statusCode).toBe(201);
    expect(first.body.merged).toBe(false);
    expect(first.body.report.status.code).toBe('received');
    expect(first.body.report.trackingRef).toMatch(/^[0-9a-f]{32}$/);
    expect(first.body.report.assetLabel).toContain('Synthetic');

    const retry = await call('POST', '/reports', { as: 'Bearer citizen-a', body: signalReport({ clientRequestId: 'req-aaaaaaaa', note: 'Off since the evening.' }) });
    expect(retry.statusCode).toBe(200);
    expect(retry.body.replay).toBe(true);
    expect(retry.body.report.trackingRef).toBe(first.body.report.trackingRef);

    const second = await call('POST', '/reports', { as: 'Bearer citizen-b', body: signalReport({ declaredCondition: 'flashing_fault', observedAt: '2026-12-08T11:45:00Z' }) });
    expect(second.statusCode).toBe(201);
    expect(second.body.merged).toBe(true);
    expect(second.body.report.incident.id).toBe(first.body.report.incident.id);
    expect(second.body.report.incident.distinctReports).toBe(2);

    const all = await store.listIncidents('IN-DL', { view: 'all' });
    expect(all).toHaveLength(1);
    expect(all[0].reports).toHaveLength(2);
  });

  it('accepts a location that is not listed and keeps it coarse', async () => {
    const res = await call('POST', '/reports', {
      as: 'Bearer citizen-a',
      body: { jurisdiction: 'IN-DL', assetType: 'zebra_crossing', location: { lat: 28.712345678, lon: 77.112345678 }, roadClass: 'local', declaredCondition: 'missing', observedAt: OBSERVED },
    });
    expect(res.statusCode).toBe(201);
    const [inc] = await store.listIncidents('IN-DL');
    expect(inc.assetId).toBeNull();
    expect(inc.linkReason).toBe('no_asset_in_range');
    expect(inc.location).toEqual({ lat: 28.7123, lon: 77.1123 });
  });

  it('shows each person only their own reports', async () => {
    await call('POST', '/reports', { as: 'Bearer citizen-a', body: signalReport() });
    const mine = await call('GET', '/reports/mine', { as: 'Bearer citizen-a' });
    expect(mine.statusCode).toBe(200);
    expect(mine.body.reports).toHaveLength(1);
    expect(mine.body.reports[0].status.label).toBe('Received');
    expect(mine.body.reports[0].canAppeal).toBe(false);
    const other = await call('GET', '/reports/mine', { as: 'Bearer citizen-c' });
    expect(other.body.reports).toEqual([]);
    expect((await call('GET', '/reports/mine')).statusCode).toBe(401);
  });

  it('rate limits submissions per person', async () => {
    const h = build({ submitLimiter: createRateLimiter({ limit: 1, windowMs: 60000 }) });
    expect((await call('POST', '/reports', { as: 'Bearer citizen-a', body: signalReport(), h })).statusCode).toBe(201);
    const limited = await call('POST', '/reports', { as: 'Bearer citizen-a', body: signalReport({ observedAt: '2026-12-08T11:31:00Z' }), h });
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['retry-after']).toBeDefined();
    const ipLimited = build({ rateLimiter: createRateLimiter({ limit: 1, windowMs: 60000 }) });
    expect((await call('GET', '', { h: ipLimited, headers: { 'x-real-ip': '203.0.113.9' } })).statusCode).toBe(200);
    expect((await call('GET', '', { h: ipLimited, headers: { 'x-real-ip': '203.0.113.9' } })).statusCode).toBe(429);
  });
});

describe('signal-outage-reports API: municipal review, status and escalation (#2743)', () => {
  async function submitDark() {
    const res = await call('POST', '/reports', { as: 'Bearer citizen-a', body: signalReport() });
    return res.body.report.incident.id;
  }

  it('keeps the queue to staff of the right jurisdiction and hides reporter ids', async () => {
    await submitDark();
    expect((await call('GET', '/incidents?jurisdiction=IN-DL', { as: 'Bearer citizen-a' })).statusCode).toBe(403);
    expect((await call('GET', '/incidents?jurisdiction=IN-DL', { as: 'Bearer reviewer-ka' })).statusCode).toBe(403);
    expect((await call('GET', '/incidents', { as: 'Bearer admin-any' })).statusCode).toBe(400);
    const any = await call('GET', '/incidents?jurisdiction=IN-DL', { as: 'Bearer admin-any' });
    expect(any.statusCode).toBe(200);
    expect(any.body.actor.role).toBe('reviewer');

    const res = await call('GET', '/incidents', { as: 'Bearer reviewer-dl' });
    expect(res.statusCode).toBe(200);
    expect(res.body.incidents).toHaveLength(1);
    const [inc] = res.body.incidents;
    expect(inc.status).toBe('open_unverified');
    expect(inc.tier).toBe('urgent');
    expect(inc.routing.team).toBe('signal_maintenance');
    expect(inc.availableActions).toEqual(['claim']);
    const dump = JSON.stringify(res.body);
    expect(dump).not.toContain(actorRefFor(PEPPER, 'user_citizen_a'));
    expect(dump).not.toContain('user_citizen_a');
  });

  it('runs claim, confirm, routing, repair and shows the status to the reporter', async () => {
    const id = await submitDark();
    expect((await call('POST', `/incidents/${id}/claim`, { as: 'Bearer citizen-a', body: {} })).statusCode).toBe(403);
    expect((await call('POST', `/incidents/${id}/claim`, { as: 'Bearer reviewer-ka', body: {} })).statusCode).toBe(403);
    expect((await call('POST', '/incidents/not-an-id/claim', { as: 'Bearer reviewer-dl', body: {} })).statusCode).toBe(400);
    expect((await call('POST', '/incidents/inc-MISSING/claim', { as: 'Bearer reviewer-dl', body: {} })).statusCode).toBe(404);

    const claim = await call('POST', `/incidents/${id}/claim`, { as: 'Bearer reviewer-dl', body: {} });
    expect(claim.statusCode).toBe(200);
    expect(claim.body.incident.review.claimedByMe).toBe(true);
    expect(claim.body.incident.availableActions).toEqual(['decide']);

    // Maintenance cannot decide: the engine denies it and the denial is audited.
    const denied = await call('POST', `/incidents/${id}/decide`, { as: 'Bearer maintenance-dl', body: { decision: 'confirmed' } });
    expect(denied.statusCode).toBe(403);
    expect((await call('POST', `/incidents/${id}/decide`, { as: 'Bearer reviewer-dl', body: { decision: 'confirmed', extra: 1 } })).statusCode).toBe(400);
    expect((await call('POST', `/incidents/${id}/decide`, { as: 'Bearer reviewer-dl', body: { decision: 'corrected', finalLabel: 'faded' } })).body.code).toBe('invalid_final_label');
    expect((await call('POST', `/incidents/${id}/resolve`, { as: 'Bearer maintenance-dl', body: {} })).statusCode).toBe(409);

    const decided = await call('POST', `/incidents/${id}/decide`, { as: 'Bearer reviewer-dl', body: { decision: 'confirmed', note: 'Checked with the control room.' } });
    expect(decided.statusCode).toBe(200);
    expect(decided.body.incident.status).toBe('verified');
    expect(decided.body.incident.routing.alsoNotify).toEqual(['traffic_police']);

    const notes = await call('GET', '/notifications', { as: 'Bearer maintenance-dl' });
    expect(notes.statusCode).toBe(200);
    expect(notes.body.notifications.map((n) => n.to).sort()).toEqual(['signal_maintenance', 'traffic_police']);
    expect(JSON.stringify(notes.body)).not.toContain('user_');

    const mine = await call('GET', '/reports/mine', { as: 'Bearer citizen-a' });
    expect(mine.body.reports[0].status.code).toBe('verified');
    expect(mine.body.reports[0].status.detail).toContain('Traffic signal maintenance');

    expect((await call('POST', `/incidents/${id}/resolve`, { as: 'Bearer reviewer-dl', body: {} })).statusCode).toBe(403);
    const repaired = await call('POST', `/incidents/${id}/resolve`, { as: 'Bearer maintenance-dl', body: { note: 'Controller replaced.' } });
    expect(repaired.statusCode).toBe(200);
    expect(repaired.body.incident.status).toBe('resolved');
    const after = await call('GET', '/reports/mine', { as: 'Bearer citizen-a' });
    expect(after.body.reports[0].status.label).toBe('Repaired');
    expect((await call('GET', '/incidents?view=closed', { as: 'Bearer reviewer-dl' })).body.incidents).toHaveLength(1);
    expect((await call('GET', '/incidents', { as: 'Bearer reviewer-dl' })).body.incidents).toHaveLength(0);
  });

  it('lets a reporter appeal a dismissal and enforces four eyes on the appeal', async () => {
    const created = await call('POST', '/reports', {
      as: 'Bearer citizen-a',
      body: { jurisdiction: 'IN-DL', assetType: 'zebra_crossing', assetId: 'dl-zeb-001', declaredCondition: 'faded', observedAt: OBSERVED },
    });
    const id = created.body.report.incident.id;
    await call('POST', `/incidents/${id}/claim`, { as: 'Bearer supervisor-dl', body: {} });
    const dismissed = await call('POST', `/incidents/${id}/decide`, { as: 'Bearer supervisor-dl', body: { decision: 'dismissed', note: 'Markings looked fine on the latest survey.' } });
    expect(dismissed.body.incident.status).toBe('dismissed');

    const mine = await call('GET', '/reports/mine', { as: 'Bearer citizen-a' });
    expect(mine.body.reports[0].status.code).toBe('not_confirmed');
    expect(mine.body.reports[0].canAppeal).toBe(true);

    expect((await call('POST', `/incidents/${id}/appeal`, { as: 'Bearer citizen-b', body: { reason: 'It is faded.' } })).body.code).toBe('not_your_report');
    expect((await call('POST', `/incidents/${id}/appeal`, { as: 'Bearer citizen-a', body: { reason: '' } })).body.code).toBe('invalid_reason');
    const appeal = await call('POST', `/incidents/${id}/appeal`, { as: 'Bearer citizen-a', body: { reason: 'The paint is worn away near the school gate.' } });
    expect(appeal.statusCode).toBe(200);
    expect(appeal.body.status.code).toBe('appeal_pending');

    const same = await call('POST', `/incidents/${id}/appeal-decision`, { as: 'Bearer supervisor-dl', body: { outcome: 'upheld', finalLabel: 'faded' } });
    expect(same.statusCode).toBe(409);
    expect(same.body.code).toBe('four_eyes_required');
    expect((await call('POST', `/incidents/${id}/appeal-decision`, { as: 'Bearer reviewer-dl', body: { outcome: 'upheld', finalLabel: 'faded' } })).statusCode).toBe(403);

    const upheld = await call('POST', `/incidents/${id}/appeal-decision`, { as: 'Bearer supervisor2-dl', body: { outcome: 'upheld', finalLabel: 'faded', note: 'Site photo from the ward office confirms it.' } });
    expect(upheld.statusCode).toBe(200);
    expect(upheld.body.incident.status).toBe('verified');
    expect(upheld.body.incident.routing.team).toBe('road_markings');
    expect(upheld.body.incident.history.map((h) => h.event)).toContain('reopened_on_appeal');
    const finalView = await call('GET', '/reports/mine', { as: 'Bearer citizen-a' });
    expect(finalView.body.reports[0].status.code).toBe('appeal_upheld');
    expect(finalView.body.reports[0].canAppeal).toBe(false);
  });

  it('escalates overdue incidents once per step and only for supervisors', async () => {
    const id = await submitDark();
    expect((await call('POST', '/escalations/run', { as: 'Bearer reviewer-dl', body: {} })).statusCode).toBe(403);
    const early = await call('POST', '/escalations/run', { as: 'Bearer supervisor-dl', body: {} });
    expect(early.statusCode).toBe(200);
    expect(early.body.notified).toBe(0);

    clock = START + 25 * 3600000;
    const late = await call('POST', '/escalations/run', { as: 'Bearer supervisor-dl', body: {} });
    expect(late.body.notified).toBe(1);
    expect(late.body.notifications[0]).toMatchObject({ incidentId: id, action: 'notify_review_lead', to: 'review_lead' });
    expect((await call('POST', '/escalations/run', { as: 'Bearer supervisor-dl', body: {} })).body.notified).toBe(0);

    await call('POST', `/incidents/${id}/claim`, { as: 'Bearer reviewer-dl', body: {} });
    await call('POST', `/incidents/${id}/decide`, { as: 'Bearer reviewer-dl', body: { decision: 'confirmed' } });
    clock += 5 * 3600000;
    const queue = await call('GET', '/incidents', { as: 'Bearer supervisor-dl' });
    expect(queue.body.incidents[0].escalation.action).toBe('escalate_supervisor');
    const sla = await call('POST', '/escalations/run', { as: 'Bearer supervisor-dl', body: { jurisdiction: 'IN-DL' } });
    expect(sla.body.notifications.map((n) => n.action)).toEqual(['escalate_supervisor']);
    expect((await call('POST', '/escalations/run', { as: 'Bearer supervisor-dl', body: { jurisdiction: 'IN-KA' } })).statusCode).toBe(403);
  });

  it('keeps a verifiable audit trail without personal identifiers', async () => {
    const id = await submitDark();
    await call('POST', `/incidents/${id}/claim`, { as: 'Bearer reviewer-dl', body: {} });
    await call('POST', `/incidents/${id}/decide`, { as: 'Bearer maintenance-dl', body: { decision: 'confirmed' } });
    await call('POST', `/incidents/${id}/decide`, { as: 'Bearer reviewer-dl', body: { decision: 'confirmed' } });

    expect((await call('GET', '/audit', { as: 'Bearer reviewer-dl' })).statusCode).toBe(403);
    const res = await call('GET', '/audit', { as: 'Bearer auditor-dl' });
    expect(res.statusCode).toBe(200);
    expect(res.body.chain.ok).toBe(true);
    expect(res.body.chain.headSeq).toBe(res.body.entries[0].seq);
    const types = res.body.entries.map((e) => e.type);
    expect(types).toEqual(expect.arrayContaining(['incident.created', 'review.enqueued', 'review.claimed', 'review.denied', 'review.decided', 'incident.review_applied', 'incident.routed']));
    const dump = JSON.stringify(res.body);
    for (const raw of ['user_citizen_a', 'user_rev_dl', 'user_mnt_dl']) expect(dump).not.toContain(raw);
    expect(res.body.entries.find((e) => e.type === 'review.claimed').actorId).toBe(actorRefFor(PEPPER, 'user_rev_dl'));

    // Tampering with a stored entry is detected.
    const [path] = [...store.db.docs.keys()].filter((p) => p.includes('/audit/')).sort();
    store.db.docs.set(path, { ...store.db.docs.get(path), type: 'review.edited' });
    expect((await call('GET', '/audit?limit=200', { as: 'Bearer supervisor-dl' })).body.chain.ok).toBe(false);
  });
});

describe('signal-outage-reports API: actor pseudonym key (#2743)', () => {
  afterEach(() => { vi.unstubAllEnvs(); });

  it('uses the configured key, falls back to a development key locally and refuses the public key in production', () => {
    expect(resolveActorPepper({ SIGNAL_OUTAGE_ACTOR_PEPPER: 'a-long-random-secret-value' })).toBe('a-long-random-secret-value');
    expect(resolveActorPepper({ NODE_ENV: 'test' })).toMatch(/dev-only/);
    expect(resolveActorPepper({ NODE_ENV: 'production' })).toBeNull();
    expect(resolveActorPepper({ VERCEL_ENV: 'preview' })).toBeNull();
    expect(resolveActorPepper({ NODE_ENV: 'production', SIGNAL_OUTAGE_ACTOR_PEPPER: 'short' })).toBeNull();
  });

  it('answers 503 for signed-in calls in production when the key is missing, and stores nothing', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('SIGNAL_OUTAGE_ACTOR_PEPPER', '');
    const h = build({ pepper: null });
    const res = await call('POST', '/reports', { as: 'Bearer citizen-a', body: signalReport(), h });
    expect(res.statusCode).toBe(503);
    expect(res.body.code).toBe('ERR_NOT_CONFIGURED');
    expect(await store.listIncidents('IN-DL', { view: 'all' })).toHaveLength(0);
    expect((await call('GET', '', { h })).statusCode).toBe(200);
  });
});

describe('signal-outage-reports through the API dispatcher (#2743)', () => {
  // The default export also runs the gateway middleware, whose res.status wrapper recurses
  // with the error-contract proxy under these mocks (tests/public-toilets.test.js fails the
  // same way on main). The route map, delegation and CSRF layer are tested directly here.
  const dispatcher = () => createApiDispatcher({ gatewayMiddleware: null, backpressureMiddleware: null });

  it('routes the base path and nested paths to the handler', async () => {
    const api = dispatcher();
    const base = mockRes();
    await api({ method: 'GET', headers: {}, query: { path: ['signal-outage-reports'] } }, base);
    expect(base.statusCode).toBe(200);
    expect(base.body.service).toBe('signal-outage-reports');

    const nested = mockRes();
    await api({ method: 'GET', url: '/api/signal-outage-reports/incidents?jurisdiction=IN-DL', headers: {}, query: { path: ['signal-outage-reports', 'incidents'] } }, nested);
    expect(nested.statusCode).toBe(401);
    expect(nested.body.code).toBe('ERR_AUTH');
  });

  it('refuses a cross-site POST before the handler runs', async () => {
    const api = withRequestSecurity(dispatcher(), { allowMissingOrigin: true });
    const res = mockRes();
    await api({
      method: 'POST',
      url: '/api/signal-outage-reports/reports',
      headers: { origin: 'https://attacker.invalid', host: 'civic.example.org' },
      query: { path: ['signal-outage-reports', 'reports'] },
      body: signalReport(),
    }, res);
    expect(res.statusCode).toBe(403);
  });
});

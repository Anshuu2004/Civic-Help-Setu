/* global process */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import apiRouter, { createApiDispatcher } from '../api/[...path].js';
import { withRequestSecurity } from '../api/_lib/requestSecurity.js';
import { createToiletInspectionsHandler, defaultVerifyToiletInspectionActor } from '../api/_lib/handlers/toilet-inspections.js';
import { FirestoreToiletInspectionStore, createMemoryInspectionStore } from '../api/_lib/toiletInspectionStore.js';
import { createRateLimiter } from '../api/_lib/abuseGuard.js';
import { pseudonymousActorRef } from '../src/services/toiletInspectionWorkflow.js';
import { findForbiddenContent, verifyAuditChain } from '../src/services/toiletInspectionService.js';
import { InspectionFirestoreFixture } from './helpers/toiletInspectionFirestore.js';

const clerk = vi.hoisted(() => ({ verifyToken: null, getUser: null }));
vi.mock('@clerk/backend', () => ({
  verifyToken: (...args) => clerk.verifyToken(...args),
  createClerkClient: () => ({ users: { getUser: (...args) => clerk.getUser(...args) } }),
}));

// SYNTHETIC staff accounts, facilities and conditions.
const NOW_MS = Date.parse('2026-12-09T12:00:00Z');
const GOOD = { water_availability: 'available', fixtures: 'intact', cleanliness: 'clean', accessibility: 'accessible', lighting: 'good' };
const BAD = { ...GOOD, water_availability: 'none', cleanliness: 'dirty' };
const ACCOUNTS = {
  'tok-inspector': { actorId: 'user_inspector_a', inspectionRole: 'inspector', jurisdiction: 'demo-ward-a' },
  'tok-inspector-b': { actorId: 'user_inspector_b', inspectionRole: 'inspector', jurisdiction: 'demo-ward-b' },
  'tok-supervisor': { actorId: 'user_supervisor_a', inspectionRole: 'supervisor', jurisdiction: 'demo-ward-a' },
  'tok-supervisor-b': { actorId: 'user_supervisor_b', inspectionRole: 'supervisor', jurisdiction: 'demo-ward-b' },
  'tok-maintenance': { actorId: 'user_maintenance_a', inspectionRole: 'maintenance', jurisdiction: 'demo-ward-a' },
  'tok-auditor': { actorId: 'user_auditor', inspectionRole: 'auditor', jurisdiction: '*' },
  'tok-citizen': { actorId: 'user_citizen', inspectionRole: null, jurisdiction: '' },
};
const verifyActor = async (req) => {
  const token = (req.headers?.authorization || '').replace(/^Bearer /, '');
  if (!token) return { ok: false, status: 401, error: 'authentication_required' };
  const account = ACCOUNTS[token];
  return account ? { ok: true, ...account } : { ok: false, status: 401, error: 'invalid_token' };
};

function res() {
  return {
    statusCode: 200, body: null, headers: {}, writableEnded: false,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; this.writableEnded = true; return this; },
    end() { this.writableEnded = true; return this; },
  };
}

let store; let handler;
const make = (over = {}) => {
  let n = 0;
  return createToiletInspectionsHandler({
    verifyActor,
    getStore: async () => store,
    rateLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
    now: () => new Date(NOW_MS + n * 1000).toISOString(),
    nowMs: () => NOW_MS + (n++) * 1000,
    ...over,
  });
};
const call = async (method, path, { token, body, query, h = handler } = {}) => {
  const r = res();
  await h({ method, url: `/api/toilet-inspections${path}`, headers: token ? { authorization: `Bearer ${token}` } : {}, body, query }, r);
  return r;
};
const submission = (id, states = GOOD, facilityId = 'TF-DEMO-A1') => ({ inspectionId: id, facilityId, startedAt: '2026-12-09T11:00:00Z', states });

describe('toilet inspections API (#2746)', () => {
  beforeEach(() => {
    store = createMemoryInspectionStore();
    handler = make();
  });

  it('serves a public health check with the checklist config and no records', async () => {
    const r = await call('GET', '');
    expect(r.statusCode).toBe(200);
    expect(r.body).toMatchObject({ service: 'toilet-inspections', status: 'healthy', schemaVersion: 'toilet-checklist/1' });
    expect(r.body.checklist.items.map((i) => i.itemId)).toEqual(['water_availability', 'fixtures', 'cleanliness', 'accessibility', 'lighting']);
    expect(r.body.items).toBeUndefined();
    expect(r.headers['cache-control']).toBe('no-store');
  });

  it('requires a verified session and a staff role for everything else', async () => {
    for (const path of ['/me', '/facilities', '/inspections', '/tickets', '/notifications', '/audit-log']) {
      expect((await call('GET', path)).statusCode).toBe(401);
      expect((await call('GET', path, { token: 'tok-unknown' })).statusCode).toBe(401);
      const citizen = await call('GET', path, { token: 'tok-citizen' });
      expect(citizen.statusCode).toBe(403);
      expect(citizen.body.code).toBe('staff_role_required');
    }
    expect((await call('POST', '/inspections', { body: submission('insp-x') })).statusCode).toBe(401);
    expect((await call('POST', '/inspections', { token: 'tok-citizen', body: submission('insp-x') })).statusCode).toBe(403);
  });

  it('reports the caller role, jurisdiction and storage mode, never the account id', async () => {
    const r = await call('GET', '/me', { token: 'tok-supervisor' });
    expect(r.body.actor).toMatchObject({ role: 'supervisor', jurisdiction: 'demo-ward-a', ref: pseudonymousActorRef('user_supervisor_a') });
    expect(r.body.storage).toBe('memory');
    expect(JSON.stringify(r.body)).not.toContain('user_supervisor_a');
  });

  it('rejects invalid input with field errors and personal data outright', async () => {
    const bad = await call('POST', '/inspections', { token: 'tok-inspector', body: { ...submission('insp-x'), states: { ...GOOD, lighting: 'disco' } } });
    expect(bad.statusCode).toBe(400);
    expect(bad.body.code).toBe('invalid_submission');
    expect(bad.body.errors.join(' ')).toMatch(/lighting/);
    const photos = await call('POST', '/inspections', { token: 'tok-inspector', body: { ...submission('insp-x'), photos: [] } });
    expect(photos.body.errors).toContain('photos are not accepted: use the checklist only');
    for (const extra of [{ inspectorName: 'X' }, { note: 'call 9876543210' }, { note: 'write to a@b.co' }, { visitor: { mobile: '1' } }]) {
      const r = await call('POST', '/inspections', { token: 'tok-inspector', body: { ...submission('insp-x'), ...extra } });
      expect(r.statusCode).toBe(400);
      expect(r.body.code).toBe('personal_data_rejected');
    }
    expect((await call('POST', '/inspections', { token: 'tok-inspector', body: '{not json' })).body.code).toBe('invalid_body');
    expect((await call('POST', '/inspections', { token: 'tok-inspector', body: [1] })).body.code).toBe('invalid_body');
    expect((await call('POST', '/inspections', { token: 'tok-inspector', body: { note: 'x'.repeat(9000) } })).body.code).toBe('invalid_body');
    expect((await call('GET', '/inspections', { token: 'tok-supervisor', query: { status: 'weird' } })).statusCode).toBe(400);
    expect((await call('GET', '/inspections/bad%20id', { token: 'tok-supervisor' })).statusCode).toBe(400);
    expect(await store.listInspections()).toEqual([]);
  });

  it('enforces jurisdiction on submit, read, review and ticket updates', async () => {
    expect((await call('POST', '/inspections', { token: 'tok-inspector-b', body: submission('insp-j') })).statusCode).toBe(403);
    expect((await call('POST', '/inspections', { token: 'tok-inspector', body: submission('insp-j', BAD) })).statusCode).toBe(201);
    const read = await call('GET', '/inspections/insp-j', { token: 'tok-supervisor-b' });
    expect(read.statusCode).toBe(403);
    expect(read.body.code).toBe('wrong_jurisdiction');
    expect((await call('POST', '/inspections/insp-j/review', { token: 'tok-supervisor-b', body: { decision: 'confirm', finalStates: BAD } })).statusCode).toBe(403);
    expect((await call('GET', '/inspections', { token: 'tok-supervisor-b' })).body.items).toEqual([]);
    expect((await call('GET', '/facilities/TF-DEMO-A1/history', { token: 'tok-supervisor-b' })).statusCode).toBe(403);
  });

  it('runs the whole workflow over HTTP with roles, four eyes, tickets and notifications', async () => {
    const created = await call('POST', '/inspections', { token: 'tok-inspector', body: submission('insp-flow', BAD) });
    expect(created.statusCode).toBe(201);
    expect(created.body.inspection.reported.score.grade).toBe('critical_attention');
    expect((await call('POST', '/inspections', { token: 'tok-inspector', body: submission('insp-flow', BAD) })).statusCode).toBe(200);
    expect((await call('POST', '/inspections', { token: 'tok-inspector', body: submission('insp-flow', GOOD) })).statusCode).toBe(409);
    expect((await call('GET', '/tickets', { token: 'tok-maintenance' })).body.items).toEqual([]);

    expect((await call('POST', '/inspections/insp-flow/review', { token: 'tok-inspector', body: { decision: 'confirm', finalStates: BAD } })).statusCode).toBe(403);
    expect((await call('GET', '/inspections', { token: 'tok-maintenance' })).statusCode).toBe(403);
    const missingNote = await call('POST', '/inspections/insp-flow/review', { token: 'tok-supervisor', body: { decision: 'confirm', finalStates: { ...BAD, cleanliness: 'acceptable' } } });
    expect(missingNote.statusCode).toBe(400);
    expect(missingNote.body.code).toBe('note_required');
    const reviewed = await call('POST', '/inspections/insp-flow/review', {
      token: 'tok-supervisor', body: { decision: 'confirm', finalStates: { ...BAD, cleanliness: 'acceptable' }, note: 'Cleaned during the visit' },
    });
    expect(reviewed.statusCode).toBe(200);
    expect(reviewed.body.tickets.map((t) => [t.itemId, t.priority])).toEqual([['water_availability', 'urgent']]);
    expect((await call('POST', '/inspections/insp-flow/review', { token: 'tok-supervisor', body: { decision: 'reject', note: 'Too late now' } })).statusCode).toBe(409);

    const tickets = await call('GET', '/tickets', { token: 'tok-maintenance' });
    const ticketId = tickets.body.items[0].ticketId;
    expect((await call('POST', `/tickets/${ticketId}/status`, { token: 'tok-supervisor', body: { status: 'done' } })).statusCode).toBe(403);
    expect((await call('POST', `/tickets/${ticketId}/status`, { token: 'tok-maintenance', body: { status: 'reopened' } })).statusCode).toBe(400);
    expect((await call('POST', `/tickets/${ticketId}/status`, { token: 'tok-maintenance', body: { status: 'in_progress', note: 'Tanker ordered' } })).body.ticket.status).toBe('in_progress');
    expect((await call('POST', `/tickets/${ticketId}/status`, { token: 'tok-maintenance', body: { status: 'in_progress' } })).statusCode).toBe(409);
    expect((await call('POST', `/tickets/${ticketId}/status`, { token: 'tok-maintenance', body: { status: 'done' } })).body.ticket.status).toBe('done');
    expect((await call('POST', '/tickets/tkt-missing/status', { token: 'tok-maintenance', body: { status: 'done' } })).statusCode).toBe(404);

    const supNotes = (await call('GET', '/notifications', { token: 'tok-supervisor' })).body.items.map((n) => n.type);
    expect(supNotes).toEqual(['ticket_updated', 'ticket_updated', 'inspection_submitted']);
    expect((await call('GET', '/notifications', { token: 'tok-inspector' })).body.items.map((n) => n.type)).toEqual(['inspection_confirmed']);
    expect((await call('GET', '/notifications', { token: 'tok-maintenance' })).body.items.map((n) => n.type)).toEqual(['ticket_created']);

    const facilities = await call('GET', '/facilities', { token: 'tok-supervisor' });
    const a1 = facilities.body.facilities.find((f) => f.id === 'TF-DEMO-A1');
    expect(a1.summary.latest.grade).toBe('critical_attention');
    expect(a1.summary.openTickets).toBe(0);
    expect((await call('GET', '/facilities/TF-DEMO-A1/history', { token: 'tok-supervisor' })).body.summary.history).toHaveLength(1);
    expect((await call('GET', '/facilities', { token: 'tok-inspector' })).body.facilities[0].summary).toBeUndefined();

    expect((await call('GET', '/audit-log', { token: 'tok-supervisor' })).statusCode).toBe(403);
    const audit = await call('GET', '/audit-log', { token: 'tok-auditor' });
    expect(audit.body.verify.ok).toBe(true);
    expect(verifyAuditChain(audit.body.entries).ok).toBe(true);
    const text = JSON.stringify(audit.body.entries);
    for (const id of Object.values(ACCOUNTS).map((a) => a.actorId)) expect(text).not.toContain(id);
    expect(text).not.toMatch(/Cleaned during|Tanker ordered/);
    expect(findForbiddenContent(audit.body.entries)).toEqual([]);
  });

  it('a supervisor cannot review their own inspection', async () => {
    await call('POST', '/inspections', { token: 'tok-supervisor', body: submission('insp-own') });
    const r = await call('POST', '/inspections/insp-own/review', { token: 'tok-supervisor', body: { decision: 'confirm', finalStates: GOOD } });
    expect(r.statusCode).toBe(403);
    expect(r.body.code).toBe('self_review_not_allowed');
  });

  it('answers 405, 404, 429 and 503 with stable codes', async () => {
    expect((await call('PUT', '/inspections', { token: 'tok-inspector' })).statusCode).toBe(405);
    expect((await call('DELETE', '')).headers.allow).toBe('GET, POST');
    expect((await call('GET', '/unknown', { token: 'tok-inspector' })).statusCode).toBe(404);
    expect((await call('GET', '/inspections/insp-none', { token: 'tok-supervisor' })).statusCode).toBe(404);

    const limited = make({ rateLimiter: createRateLimiter({ limit: 1, windowMs: 60000 }) });
    await call('GET', '', { h: limited });
    const r = await call('GET', '', { h: limited });
    expect(r.statusCode).toBe(429);
    expect(r.headers['retry-after']).toBeDefined();

    const noStore = make({ getStore: async () => { throw new Error('no db'); } });
    expect((await call('GET', '/me', { token: 'tok-inspector', h: noStore })).body.code).toBe('storage_unavailable');

    const db = new InspectionFirestoreFixture();
    store = new FirestoreToiletInspectionStore(db);
    db.failNext = true;
    const failed = await call('POST', '/inspections', { token: 'tok-inspector', body: submission('insp-down') });
    expect(failed.statusCode).toBe(503);
    expect(failed.body).toEqual({ ok: false, code: 'storage_unavailable', error: 'storage_unavailable' });
    expect((await call('POST', '/inspections', { token: 'tok-inspector', body: submission('insp-down') })).statusCode).toBe(201);
  });
});

describe('defaultVerifyToiletInspectionActor (Clerk session + server metadata)', () => {
  const saved = process.env.CLERK_SECRET_KEY;
  const req = { headers: { authorization: 'Bearer synthetic-session-token' } };
  afterEach(() => {
    if (saved === undefined) delete process.env.CLERK_SECRET_KEY;
    else process.env.CLERK_SECRET_KEY = saved;
  });

  it('needs a bearer token and a configured secret', async () => {
    expect(await defaultVerifyToiletInspectionActor({ headers: {} })).toMatchObject({ ok: false, status: 401 });
    delete process.env.CLERK_SECRET_KEY;
    expect(await defaultVerifyToiletInspectionActor(req)).toMatchObject({ ok: false, status: 503, error: 'authentication_not_configured' });
  });

  it('takes the role and jurisdiction from publicMetadata, never from the request', async () => {
    process.env.CLERK_SECRET_KEY = 'sk_test_synthetic';
    clerk.verifyToken = async () => ({ sub: 'user_synthetic_1' });
    clerk.getUser = async () => ({ publicMetadata: { toiletInspectionRole: 'maintenance', jurisdiction: 'demo-ward-a' } });
    expect(await defaultVerifyToiletInspectionActor({ ...req, body: { role: 'supervisor' } }))
      .toEqual({ ok: true, actorId: 'user_synthetic_1', inspectionRole: 'maintenance', jurisdiction: 'demo-ward-a' });
    clerk.getUser = async () => ({ publicMetadata: { role: 'admin' } });
    expect(await defaultVerifyToiletInspectionActor(req)).toMatchObject({ inspectionRole: 'supervisor', jurisdiction: '*' });
    clerk.getUser = async () => ({ publicMetadata: { role: 'citizen', toiletInspectionRole: 'root' } });
    expect(await defaultVerifyToiletInspectionActor(req)).toMatchObject({ ok: true, inspectionRole: null, jurisdiction: '' });
    clerk.verifyToken = async () => { throw new Error('expired'); };
    expect(await defaultVerifyToiletInspectionActor(req)).toMatchObject({ ok: false, status: 401, error: 'invalid_token' });
  });
});

describe('route registration in api/[...path].js', () => {
  // The full default export also runs the gateway middleware, which currently recurses
  // inside the error-contract proxy when a handler is reached in-process (the existing
  // public-toilets dispatcher test fails the same way on main). Routing is checked on the
  // dispatcher with the same request-security wrapper and without the gateway.
  const router = withRequestSecurity(createApiDispatcher({ gatewayMiddleware: null, backpressureMiddleware: null }), { allowMissingOrigin: true });

  it('serves the health check and routes sub-paths to the handler', async () => {
    const health = res();
    await router({ method: 'GET', url: '/api/toilet-inspections', headers: {}, query: { path: ['toilet-inspections'] } }, health);
    expect(health.statusCode).toBe(200);
    expect(health.body.service).toBe('toilet-inspections');

    const me = res();
    await router({ method: 'GET', url: '/api/toilet-inspections/me', headers: {}, query: { path: ['toilet-inspections', 'me'] } }, me);
    expect(me.statusCode).toBe(401);
    expect(me.body.code).toBe('authentication_required');
  });

  it('keeps the CSRF and Origin protection for mutations', async () => {
    const forgedOrigin = { method: 'POST', url: '/api/toilet-inspections/inspections', query: { path: ['toilet-inspections', 'inspections'] }, body: submission('insp-csrf'),
      headers: { origin: 'https://attacker.example', 'content-type': 'application/json' } };
    const forged = res();
    await router(forgedOrigin, forged);
    expect(forged.statusCode).toBe(403);
    expect(forged.body.code).toBe('ORIGIN_NOT_ALLOWED');
    const viaDefault = res();
    await apiRouter({ ...forgedOrigin }, viaDefault);
    expect(viaDefault.statusCode).toBe(403);

    const cookieOnly = res();
    await router({ ...forgedOrigin, headers: { origin: 'http://localhost:5173', cookie: 'session=abc', 'content-type': 'application/json' } }, cookieOnly);
    expect(cookieOnly.statusCode).toBe(403);
    expect(cookieOnly.body.code).toBe('CSRF_TOKEN_MISSING');
  });
});

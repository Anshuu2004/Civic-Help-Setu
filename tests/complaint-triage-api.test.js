/**
 * API for the complaint triage workflow (#2752): Clerk sign-in and roles (mocked
 * @clerk/backend), pseudonymous references, the salt and storage fail-closed rules,
 * rate limits, request checks, a full complaint over HTTP, and the dispatcher route.
 * All people, areas and complaints are SYNTHETIC.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const clerk = vi.hoisted(() => ({
  users: {
    'tok-citizen': { sub: 'user_citizen_1', meta: {} },
    'tok-citizen-2': { sub: 'user_citizen_2', meta: {} },
    'tok-officer': { sub: 'user_officer_1', meta: { complaintTriageRole: 'triage_officer', jurisdiction: 'demo-north' } },
    'tok-supervisor': { sub: 'user_supervisor_1', meta: { complaintTriageRole: 'Supervisor', jurisdiction: 'DEMO-NORTH' } },
    'tok-department': { sub: 'user_department_1', meta: { complaintTriageRole: 'department_officer', jurisdiction: 'demo-north' } },
    'tok-south-officer': { sub: 'user_officer_2', meta: { complaintTriageRole: 'triage_officer', jurisdiction: 'demo-south' } },
    'tok-app-admin': { sub: 'user_admin_1', meta: { role: 'admin' } },
    'tok-forged': { sub: 'user_forged_1', meta: { complaintTriageRole: 'mayor', jurisdiction: 'demo-north' } },
  },
}));

vi.mock('@clerk/backend', () => ({
  verifyToken: async (token) => {
    const user = clerk.users[token];
    if (!user) throw new Error('invalid token');
    return { sub: user.sub };
  },
  createClerkClient: () => ({
    users: {
      getUser: async (sub) => ({ publicMetadata: Object.values(clerk.users).find((u) => u.sub === sub).meta }),
    },
  }),
}));

import {
  MIN_SALT_LENGTH,
  createComplaintTriageHandler,
  pseudonymousRef,
  refSaltFrom,
  resolveComplaintTriageJurisdiction,
  resolveComplaintTriageRole,
} from '../api/_lib/handlers/complaint-triage.js';
import { MemoryComplaintTriageStore } from '../api/_lib/complaintTriageStore.js';
import { createRateLimiter } from '../api/_lib/abuseGuard.js';
import { withRequestSecurity } from '../api/_lib/requestSecurity.js';
import defaultDispatcher, { createApiDispatcher } from '../api/[...path].js';

const SALT = 'test-salt-for-complaint-refs-0001';
const START = Date.parse('2026-12-01T09:00:00.000Z');

function response() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    writableEnded: false,
    setHeader(key, value) { this.headers[key.toLowerCase()] = value; },
    getHeader(key) { return this.headers[key.toLowerCase()]; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; this.writableEnded = true; return this; },
    end() { this.writableEnded = true; return this; },
  };
}

let store;
let handler;
let now;

function makeHandler(over = {}) {
  return createComplaintTriageHandler({
    getStore: async () => store,
    rateLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
    writeLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
    submitLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
    clock: () => now,
    env: { NODE_ENV: 'production', COMPLAINT_TRIAGE_REF_SALT: SALT },
    ...over,
  });
}

async function call(method, path, { token, body, headers = {}, h = handler } = {}) {
  const res = response();
  await h({
    method,
    url: `/api/complaint-triage${path}`,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    ...(body !== undefined ? { body } : {}),
  }, res);
  return res;
}

const submission = (over = {}) => ({
  jurisdiction: 'demo-north',
  wardId: 'N-01',
  citizenCategory: 'road_damage',
  landmarkType: 'main_road',
  startedWhen: 'this_week',
  danger: false,
  description: 'Deep pothole and broken road near the junction, two wheelers are falling',
  notifyLanguage: 'hi',
  clientRequestId: 'api-request-0001',
  consent: true,
  ...over,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  now = START;
  vi.setSystemTime(now);
  vi.stubEnv('CLERK_SECRET_KEY', 'sk_test_synthetic');
  store = new MemoryComplaintTriageStore();
  handler = makeHandler();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('roles and references', () => {
  it('takes the staff role and area only from Clerk publicMetadata', () => {
    expect(resolveComplaintTriageRole({ complaintTriageRole: 'supervisor' })).toBe('supervisor');
    expect(resolveComplaintTriageRole({ complaintTriageRole: 'mayor' })).toBe('citizen');
    expect(resolveComplaintTriageRole({ role: 'admin' })).toBe('supervisor');
    expect(resolveComplaintTriageRole({})).toBe('citizen');
    expect(resolveComplaintTriageJurisdiction({ jurisdiction: ' Demo-North ' })).toBe('demo-north');
    expect(resolveComplaintTriageJurisdiction({ role: 'admin' })).toBe('*');
    expect(resolveComplaintTriageJurisdiction({})).toBe('');
  });

  it('derives a keyed pseudonymous reference and fails closed without a salt in production and preview', () => {
    const ref = pseudonymousRef('user_citizen_1', SALT);
    expect(ref).toMatch(/^ref-[0-9a-f]{32}$/);
    expect(pseudonymousRef('user_citizen_1', SALT)).toBe(ref);
    expect(pseudonymousRef('user_citizen_1', `${SALT}x`)).not.toBe(ref);
    expect(refSaltFrom({ NODE_ENV: 'production' })).toBeNull();
    expect(refSaltFrom({ VERCEL_ENV: 'preview', COMPLAINT_TRIAGE_REF_SALT: 'x'.repeat(MIN_SALT_LENGTH - 1) })).toBeNull();
    expect(refSaltFrom({ VERCEL_ENV: 'production', COMPLAINT_TRIAGE_REF_SALT: SALT })).toBe(SALT);
    expect(refSaltFrom({ NODE_ENV: 'development' })).toEqual(expect.any(String));
  });
});

describe('authentication and configuration', () => {
  it('serves the form options without sign-in and nothing else', async () => {
    const health = await call('GET', '');
    expect(health.statusCode).toBe(200);
    expect(health.headers['cache-control']).toBe('no-store');
    expect(health.body).toMatchObject({ service: 'complaint-triage', status: 'healthy', storage: { kind: 'memory', persistent: false }, areasSynthetic: true });
    expect(health.body.classifier).toMatchObject({ mode: 'keyword_rules', calibrated: false });
    expect((await call('GET', '/me')).statusCode).toBe(401);
    const bad = await call('GET', '/me', { token: 'tok-unknown' });
    expect(bad.statusCode).toBe(401);
    expect(bad.body.code).toBe('unauthenticated');
  });

  it('answers 503 when Clerk is not configured', async () => {
    vi.stubEnv('CLERK_SECRET_KEY', '');
    const res = await call('GET', '/me', { token: 'tok-citizen' });
    expect(res.statusCode).toBe(503);
    expect(res.body.code).toBe('auth_unavailable');
  });

  it('reports the role and area from publicMetadata, with unknown roles as citizens', async () => {
    expect((await call('GET', '/me', { token: 'tok-supervisor' })).body).toMatchObject({ role: 'supervisor', jurisdiction: 'demo-north' });
    expect((await call('GET', '/me', { token: 'tok-app-admin' })).body).toMatchObject({ role: 'supervisor', jurisdiction: '*' });
    expect((await call('GET', '/me', { token: 'tok-forged' })).body).toMatchObject({ role: 'citizen' });
    expect((await call('GET', '/queue', { token: 'tok-forged' })).statusCode).toBe(403);
  });

  it('fails closed without a long enough reference salt in production', async () => {
    for (const env of [{ NODE_ENV: 'production' }, { VERCEL_ENV: 'preview', COMPLAINT_TRIAGE_REF_SALT: 'short-salt' }]) {
      const h = makeHandler({ env });
      expect((await call('GET', '', { h })).body.status).toBe('degraded');
      const res = await call('POST', '/complaints', { h, token: 'tok-citizen', body: submission() });
      expect(res.statusCode).toBe(503);
      expect(res.body.code).toBe('configuration_missing');
    }
    expect(store.data.get('complaints').size).toBe(0);
  });

  it('fails closed when storage is not available', async () => {
    const h = makeHandler({ getStore: async () => { throw Object.assign(new Error('no firestore'), { code: 'storage_unavailable' }); } });
    const health = await call('GET', '', { h });
    expect(health.body).toMatchObject({ status: 'degraded', storage: { kind: 'unavailable' } });
    const res = await call('POST', '/complaints', { h, token: 'tok-citizen', body: submission() });
    expect(res.statusCode).toBe(503);
    expect(res.body.code).toBe('storage_unavailable');
  });

  it('hides unexpected storage errors behind a generic 503', async () => {
    store.get = async () => { throw new Error('socket hang up at 10.0.0.1'); };
    const res = await call('GET', '/complaints/CT-AAAA-AAAA-AAAA', { token: 'tok-citizen' });
    expect(res.statusCode).toBe(503);
    expect(res.body).toEqual({ error: expect.any(String), code: 'storage_error' });
    expect(JSON.stringify(res.body)).not.toContain('10.0.0.1');
  });
});

describe('request checks and limits', () => {
  it('refuses bad methods, bodies and paths', async () => {
    expect((await call('DELETE', '/complaints/CT-AAAA-AAAA-AAAA', { token: 'tok-citizen' })).statusCode).toBe(405);
    const big = await call('POST', '/complaints', { token: 'tok-citizen', body: JSON.stringify({ description: 'x'.repeat(17 * 1024) }) });
    expect(big.statusCode).toBe(413);
    expect((await call('POST', '/complaints', { token: 'tok-citizen', body: '{not json' })).body.code).toBe('invalid_body');
    expect((await call('POST', '/complaints', { token: 'tok-citizen', body: '[1,2]' })).body.code).toBe('invalid_body');
    expect((await call('GET', '/complaints/..%2F..%2Fetc', { token: 'tok-citizen' })).statusCode).toBe(404);
    expect((await call('GET', '/nowhere', { token: 'tok-citizen' })).statusCode).toBe(404);
  });

  it('rejects personal-data fields and returns field details for the form', async () => {
    const pii = await call('POST', '/complaints', { token: 'tok-citizen', body: { ...submission(), email: 'a@example.com' } });
    expect(pii.statusCode).toBe(400);
    expect(pii.body).toMatchObject({ code: 'personal_data_rejected', details: [{ field: 'email', code: 'personal_data' }] });
    const invalid = await call('POST', '/complaints', { token: 'tok-citizen', body: submission({ consent: false, startedWhen: '' }) });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.body.details.map((d) => d.field).sort()).toEqual(['consent', 'startedWhen']);
  });

  it('limits submissions per person and requests per address', async () => {
    const h = makeHandler({ submitLimiter: createRateLimiter({ limit: 1, windowMs: 60 * 60 * 1000 }) });
    expect((await call('POST', '/complaints', { h, token: 'tok-citizen', body: submission() })).statusCode).toBe(201);
    const limited = await call('POST', '/complaints', { h, token: 'tok-citizen', body: submission({ clientRequestId: 'api-request-0002' }) });
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['retry-after']).toEqual(expect.any(String));
    expect((await call('POST', '/complaints', { h, token: 'tok-citizen-2', body: submission({ clientRequestId: 'api-request-0003' }) })).statusCode).toBe(201);

    const byIp = makeHandler({ rateLimiter: createRateLimiter({ limit: 1, windowMs: 60000 }) });
    const ip = { 'x-real-ip': '203.0.113.9' };
    expect((await call('GET', '', { h: byIp, headers: ip })).statusCode).toBe(200);
    expect((await call('GET', '', { h: byIp, headers: ip })).statusCode).toBe(429);

    const writes = makeHandler({ writeLimiter: createRateLimiter({ limit: 1, windowMs: 60000 }) });
    await call('POST', '/complaints', { h: writes, token: 'tok-citizen-2', body: submission({ clientRequestId: 'api-request-0004' }) });
    expect((await call('POST', '/notifications/ntf-aaaaaaaaaaaaaaaa/read', { h: writes, token: 'tok-citizen-2' })).statusCode).toBe(429);
  });
});

describe('a complaint over HTTP', () => {
  it('files, reviews, routes, resolves and appeals with the right status codes', async () => {
    const created = await call('POST', '/complaints', { token: 'tok-citizen', body: submission({ description: 'My name is Ravi Kumar. Deep pothole and broken road near the junction' }) });
    expect(created.statusCode).toBe(201);
    const id = created.body.complaint.id;
    expect(created.body.complaint.description.text).toContain('[name]');
    expect((await call('POST', '/complaints', { token: 'tok-citizen', body: submission({ description: 'My name is Ravi Kumar. Deep pothole and broken road near the junction' }) })).statusCode).toBe(200);

    expect((await call('GET', `/complaints/${id}`, { token: 'tok-citizen-2' })).statusCode).toBe(404);
    expect((await call('GET', `/complaints/${id}`, { token: 'tok-south-officer' })).statusCode).toBe(404);
    expect((await call('GET', '/queue?jurisdiction=demo-north', { token: 'tok-south-officer' })).statusCode).toBe(403);
    expect((await call('POST', `/complaints/${id}/review`, { token: 'tok-citizen', body: { decision: 'approve', note: 'Approve it' } })).statusCode).toBe(403);

    const queue = await call('GET', '/queue?queue=review', { token: 'tok-officer' });
    expect(queue.body.items.map((i) => i.id)).toEqual([id]);
    const view = await call('GET', `/complaints/${id}`, { token: 'tok-officer' });
    expect(view.body.view).toBe('staff');
    const stale = await call('POST', `/complaints/${id}/review`, { token: 'tok-officer', body: { decision: 'approve', note: 'Road damage', expectedVersion: 99 } });
    expect(stale.statusCode).toBe(409);
    const approved = await call('POST', `/complaints/${id}/review`, { token: 'tok-officer', body: { decision: 'approve', note: 'Road damage', expectedVersion: view.body.complaint.version } });
    expect(approved.statusCode).toBe(200);
    expect(approved.body.complaint).toMatchObject({ status: 'routed', department: 'dept.roads' });

    expect((await call('POST', `/complaints/${id}/department-action`, { token: 'tok-department', body: { action: 'START_WORK' } })).statusCode).toBe(200);
    const resolved = await call('POST', `/complaints/${id}/department-action`, { token: 'tok-department', body: { action: 'RESOLVE', reasonCode: 'SATISFACTORILY_RESOLVED', note: 'Pothole filled' } });
    expect(resolved.body.complaint.status).toBe('resolved');

    const appeal = await call('POST', `/complaints/${id}/appeal`, { token: 'tok-citizen', body: { grounds: 'The pothole is still there after the rain' } });
    expect(appeal.statusCode).toBe(201);
    expect((await call('POST', `/complaints/${id}/appeal/decision`, { token: 'tok-department', body: { outcome: 'overturn', note: 'Reopen the work order' } })).statusCode).toBe(403);
    const decided = await call('POST', `/complaints/${id}/appeal/decision`, { token: 'tok-supervisor', body: { outcome: 'overturn', note: 'Site photos show it is back' } });
    expect(decided.statusCode).toBe(200);
    expect(decided.body.complaint.status).toBe('in_progress');

    const mine = await call('GET', '/complaints/mine', { token: 'tok-citizen' });
    expect(mine.body.items[0].timeline.map((e) => e.event)).toEqual(['submitted', 'routed', 'work_started', 'resolved', 'appeal_filed', 'appeal_overturned']);
    const notes = await call('GET', '/notifications', { token: 'tok-citizen' });
    expect(notes.body.items.every((n) => n.language === 'hi')).toBe(true);
    const read = await call('POST', `/notifications/${notes.body.items[0].id}/read`, { token: 'tok-citizen' });
    expect(read.body).toEqual({ id: notes.body.items[0].id, read: true });

    const audit = await call('GET', '/audit-log', { token: 'tok-supervisor' });
    expect(audit.body.verification.ok).toBe(true);
    expect(audit.body.entries[0].hash).toMatch(/^[0-9a-f]{64}$/);
    expect((await call('GET', '/audit-log', { token: 'tok-officer' })).statusCode).toBe(403);
    expect((await call('POST', '/retention/run', { token: 'tok-officer' })).statusCode).toBe(403);
    expect((await call('POST', '/retention/run', { token: 'tok-supervisor' })).statusCode).toBe(200);

    // Neither the Clerk user ids nor the redacted name reach storage.
    const dump = JSON.stringify([...store.data.values()].map((rows) => [...rows.values()]));
    expect(dump).not.toMatch(/user_citizen_1|user_officer_1|user_supervisor_1|user_department_1|Ravi/);
    expect(dump).toContain(pseudonymousRef('user_citizen_1', SALT));
  });

  it('deletes a complaint withdrawn before any decision', async () => {
    const created = await call('POST', '/complaints', { token: 'tok-citizen', body: submission() });
    const id = created.body.complaint.id;
    const res = await call('POST', `/complaints/${id}/withdraw`, { token: 'tok-citizen' });
    expect(res.body).toEqual({ deleted: true, id });
    expect((await call('GET', `/complaints/${id}`, { token: 'tok-citizen' })).statusCode).toBe(404);
  });
});

describe('dispatcher', () => {
  // The default export of api/[...path].js builds the gateway and backpressure layers,
  // which overflow the stack under Vitest on main. The route itself is checked through
  // createApiDispatcher without them, wrapped in the same request security layer.
  const dispatcher = () => withRequestSecurity(createApiDispatcher({ gatewayMiddleware: null, backpressureMiddleware: null }), { allowMissingOrigin: true });

  it('routes /api/complaint-triage and its sub-paths to the handler', async () => {
    const h = dispatcher();
    const health = response();
    await h({ method: 'GET', url: '/api/complaint-triage', headers: {}, query: { path: 'complaint-triage' } }, health);
    expect(health.statusCode).toBe(200);
    expect(health.body.service).toBe('complaint-triage');

    const me = response();
    await h({ method: 'GET', url: '/api/complaint-triage/me', headers: { authorization: 'Bearer tok-officer' }, query: { path: 'complaint-triage/me' } }, me);
    expect(me.statusCode).toBe(200);
    expect(me.body).toMatchObject({ role: 'triage_officer', jurisdiction: 'demo-north' });

    const unauth = response();
    await h({ method: 'GET', url: '/api/complaint-triage/queue', headers: {}, query: { path: 'complaint-triage/queue' } }, unauth);
    expect(unauth.statusCode).toBe(401);
  });

  it('refuses a write from a forged Origin before it reaches the handler', async () => {
    const res = response();
    await defaultDispatcher({
      method: 'POST',
      url: '/api/complaint-triage/complaints',
      headers: { origin: 'https://attacker.invalid', host: 'civic.example.org', authorization: 'Bearer tok-citizen', 'content-type': 'application/json' },
      query: { path: 'complaint-triage/complaints' },
      body: submission(),
    }, res);
    expect(res.statusCode).toBe(403);
  });
});

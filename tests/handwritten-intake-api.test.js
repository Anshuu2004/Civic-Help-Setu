/* global process */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import apiRouter, { createApiDispatcher } from '../api/[...path].js';
import { withRequestSecurity } from '../api/_lib/requestSecurity.js';
import {
  createHandwrittenIntakeHandler,
  defaultVerifyIntakeActor,
  pseudonymousActorRef,
  resolveActorSalt,
  resolveRetentionDays,
} from '../api/_lib/handlers/handwritten-intake.js';
import { FirestoreHandwrittenIntakeStore, createMemoryIntakeStore } from '../api/_lib/handwrittenIntakeStore.js';
import { createRateLimiter } from '../api/_lib/abuseGuard.js';
import { DISCLAIMER } from '../src/services/handwrittenCounterIntakeService.js';
import { HandwrittenIntakeFirestoreFixture } from './helpers/handwrittenIntakeFirestore.js';
import { FIXTURE_NOW, SAMPLE_VALUES, buildVerifiedPayload, clone, newTestIntakeId, rehashCoreAudit } from './helpers/handwrittenIntakeFixtures.js';

const clerk = vi.hoisted(() => ({ verifyToken: null, getUser: null }));
vi.mock('@clerk/backend', () => ({
  verifyToken: (...args) => clerk.verifyToken(...args),
  createClerkClient: () => ({ users: { getUser: (...args) => clerk.getUser(...args) } }),
}));

// SYNTHETIC staff accounts and applications (#2756).
const SALT = 'synthetic-test-salt-0123456789';
const SOUTH = 'delhi-south-collectorate';
const RTO = 'delhi-rto-sarai-kale-khan';
const ACCOUNTS = {
  'tok-staff': { actorId: 'user_counter_staff_a', role: 'counter_staff', officeId: SOUTH },
  'tok-staff-rto': { actorId: 'user_counter_staff_rto', role: 'counter_staff', officeId: RTO },
  'tok-supervisor': { actorId: 'user_supervisor_a', role: 'supervisor', officeId: SOUTH },
  'tok-admin': { actorId: 'user_admin', role: 'supervisor', officeId: '*' },
  'tok-no-office': { actorId: 'user_staff_no_office', role: 'counter_staff', officeId: '' },
  'tok-citizen': { actorId: 'user_citizen', role: null, officeId: '' },
};
const verifyActor = async (req) => {
  const token = (req.headers?.authorization || '').replace(/^Bearer /, '');
  if (!token) return { ok: false, status: 401, error: 'authentication_required' };
  const account = ACCOUNTS[token];
  return account ? { ok: true, ...account } : { ok: false, status: 401, error: 'invalid_token' };
};
const valueText = [SAMPLE_VALUES.applicantName, SAMPLE_VALUES.guardianName, SAMPLE_VALUES.address, SAMPLE_VALUES.mobileNumber];
const holdsNoValues = (data) => valueText.every((v) => !JSON.stringify(data).includes(v));

function res() {
  return {
    statusCode: 200, body: null, headers: {}, writableEnded: false,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    getHeader(k) { return this.headers[k.toLowerCase()]; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; this.writableEnded = true; return this; },
    end() { this.writableEnded = true; return this; },
  };
}

let store;
let handler;
const make = (over = {}) => {
  let n = 0;
  return createHandwrittenIntakeHandler({
    verifyActor,
    getStore: async () => store,
    rateLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
    env: { HANDWRITTEN_INTAKE_ACTOR_SALT: SALT },
    nowMs: () => FIXTURE_NOW + (n++) * 1000,
    ...over,
  });
};
const call = async (method, path, { token, body, query, h = handler } = {}) => {
  const r = res();
  await h({ method, url: `/api/handwritten-intake${path}`, headers: token ? { authorization: `Bearer ${token}` } : {}, body, query }, r);
  return r;
};
const submit = (token, intakeId, record) => call('POST', '/records', { token, body: { intakeId, record } });

describe('handwritten intake API (#2756)', () => {
  beforeEach(() => {
    store = createMemoryIntakeStore();
    handler = make();
  });

  it('serves a public health check with layouts and the disclaimer, and no records', async () => {
    const r = await call('GET', '', { h: make({ env: { HANDWRITTEN_INTAKE_RETENTION_DAYS: '45' } }) });
    expect(r.statusCode).toBe(200);
    expect(r.body).toMatchObject({ service: 'handwritten-intake', status: 'healthy', recogniser: 'none', disclaimer: DISCLAIMER, retentionDays: 45 });
    expect(r.body.forms.map((f) => f.id)).toEqual(['income-certificate-application', 'driving-licence-application']);
    expect(r.body.items).toBeUndefined();
    expect(r.headers['cache-control']).toBe('no-store');
  });

  it('needs a staff session; the role is never taken from the request', async () => {
    expect((await call('GET', '/me')).statusCode).toBe(401);
    expect((await call('GET', '/me', { token: 'tok-unknown' })).body.code).toBe('invalid_token');
    const citizen = await call('POST', '/records', { token: 'tok-citizen', body: { intakeId: newTestIntakeId(), record: buildVerifiedPayload(), role: 'supervisor' } });
    expect(citizen.statusCode).toBe(403);
    expect(citizen.body.code).toBe('staff_role_required');
    const me = await call('GET', '/me', { token: 'tok-staff' });
    expect(me.statusCode).toBe(200);
    expect(me.body.actor).toMatchObject({ role: 'counter_staff', officeId: SOUTH, permissions: ['submit', 'view_status'] });
    expect(me.body.actor.ref).toBe(pseudonymousActorRef('user_counter_staff_a', SALT));
    expect(JSON.stringify(me.body)).not.toContain('user_counter_staff_a');
    expect(me.body.forms).toEqual(['income-certificate-application']);
  });

  it('fails closed without a proper actor salt in production and preview', async () => {
    for (const env of [{ NODE_ENV: 'production' }, { VERCEL_ENV: 'preview' }, { HANDWRITTEN_INTAKE_ACTOR_SALT: 'short' }, { NODE_ENV: 'production', HANDWRITTEN_INTAKE_ACTOR_SALT: '15-chars-salt!!' }]) {
      const h = make({ env });
      const r = await call('GET', '/me', { token: 'tok-staff', h });
      expect(r.statusCode).toBe(503);
      expect(r.body.code).toBe('actor_salt_not_configured');
      expect((await call('POST', '/records', { token: 'tok-staff', h, body: { intakeId: newTestIntakeId(), record: buildVerifiedPayload() } })).statusCode).toBe(503);
      expect((await call('GET', '', { h })).statusCode).toBe(200);
    }
    expect(store && (await store.listRecords())).toEqual([]);
    expect(resolveActorSalt({ NODE_ENV: 'production', HANDWRITTEN_INTAKE_ACTOR_SALT: 'x'.repeat(16) })).toBe('x'.repeat(16));
    expect(resolveActorSalt({})).toMatch(/dev/);
    expect(resolveRetentionDays({ HANDWRITTEN_INTAKE_RETENTION_DAYS: 'lots' })).toBe(90);
  });

  it('accepts a verified record once and answers repeats idempotently', async () => {
    const intakeId = newTestIntakeId();
    const record = buildVerifiedPayload();
    const first = await submit('tok-staff', intakeId, record);
    expect(first.statusCode).toBe(201);
    expect(first.body).toMatchObject({ ok: true, duplicate: false, record: { intakeId, status: 'received', fieldCount: 7, submittedByYou: true } });
    const again = await submit('tok-staff', intakeId, clone(record));
    expect(again.statusCode).toBe(200);
    expect(again.body.duplicate).toBe(true);
    const asText = await call('POST', '/records', { token: 'tok-staff', body: JSON.stringify({ intakeId, record }) });
    expect(asText.statusCode).toBe(200);
    const conflict = await submit('tok-staff', intakeId, buildVerifiedPayload({ values: { purpose: 'Different purpose' } }));
    expect(conflict.statusCode).toBe(409);
    expect(conflict.body.code).toBe('idempotency_conflict');
    for (const r of [first, again, conflict]) expect(holdsNoValues(r.body)).toBe(true);
    expect(await store.listRecords()).toHaveLength(1);
  });

  it('never stores the Clerk user id', async () => {
    await submit('tok-staff', newTestIntakeId(), buildVerifiedPayload());
    await call('GET', '/records', { token: 'tok-citizen' });
    await call('GET', '/records', { token: 'tok-staff' });
    const stored = JSON.stringify([await store.listRecords(), await store.listAudit()]);
    expect(stored).not.toMatch(/user_/);
    expect(stored).toContain(pseudonymousActorRef('user_counter_staff_a', SALT));
  });

  it('refuses records that were not fully checked, are malformed or belong to another office', async () => {
    const unverified = clone(buildVerifiedPayload());
    unverified.audit.splice(unverified.audit.findIndex((e) => e.type === 'verified' && e.field === 'mobileNumber'), 1);
    unverified.audit = rehashCoreAudit(unverified.audit);
    const notVerified = await submit('tok-staff', newTestIntakeId(), unverified);
    expect(notVerified.statusCode).toBe(400);
    expect(notVerified.body).toMatchObject({ code: 'not_verified', errors: ['mobileNumber'] });

    const identity = await submit('tok-staff', newTestIntakeId(), buildVerifiedPayload({ values: { guardianName: 'ABCDE1234F' } }));
    expect(identity.body).toMatchObject({ code: 'identity_number_rejected', errors: ['guardianName'] });
    expect(identity.body.errors.join()).not.toContain('ABCDE');

    const wrongOffice = await submit('tok-staff-rto', newTestIntakeId(), buildVerifiedPayload());
    expect(wrongOffice.statusCode).toBe(403);
    expect(wrongOffice.body.code).toBe('wrong_office');
    expect((await submit('tok-no-office', newTestIntakeId(), buildVerifiedPayload())).body.code).toBe('office_required');

    expect((await call('POST', '/records', { token: 'tok-staff', body: '{not json' })).body.code).toBe('invalid_body');
    expect((await call('POST', '/records', { token: 'tok-staff', body: [1, 2] })).body.code).toBe('invalid_body');
    expect((await submit('tok-staff', 'hci-not-a-uuid', buildVerifiedPayload())).body.code).toBe('invalid_record');
    const big = await call('POST', '/records', { token: 'tok-staff', body: { intakeId: newTestIntakeId(), record: { padding: 'x'.repeat(70 * 1024) } } });
    expect(big.statusCode).toBe(413);
    expect(await store.listRecords()).toEqual([]);
    const denied = (await store.listAudit()).filter((e) => e.type === 'denied');
    expect(denied.map((e) => e.code)).toEqual(['wrong_office']);
  });

  it('shows status within the office and lets supervisors list, delete and run retention', async () => {
    const intakeId = newTestIntakeId();
    await submit('tok-staff', intakeId, buildVerifiedPayload());
    expect((await call('GET', `/records/${intakeId}`, { token: 'tok-staff' })).body.record.status).toBe('received');
    expect((await call('GET', `/records/${intakeId}`, { token: 'tok-staff-rto' })).statusCode).toBe(404);
    expect((await call('GET', '/records', { token: 'tok-staff' })).statusCode).toBe(403);
    const list = await call('GET', '/records', { token: 'tok-supervisor', query: { limit: '10' } });
    expect(list.body.items.map((i) => i.intakeId)).toEqual([intakeId]);
    expect(holdsNoValues(list.body)).toBe(true);

    expect((await call('POST', `/records/${intakeId}/delete`, { token: 'tok-staff', body: { reason: 'entered_in_error' } })).statusCode).toBe(403);
    expect((await call('POST', `/records/${intakeId}/delete`, { token: 'tok-supervisor', body: { reason: 'no reason' } })).body.code).toBe('invalid_reason');
    const del = await call('POST', `/records/${intakeId}/delete`, { token: 'tok-supervisor', body: { reason: 'entered_in_error' } });
    expect(del.statusCode).toBe(200);
    expect(del.body.record).toMatchObject({ status: 'deleted', deletedReason: 'entered_in_error' });
    expect((await store.getRecord(intakeId)).values).toBeNull();

    expect((await call('POST', '/retention/run', { token: 'tok-staff' })).statusCode).toBe(403);
    expect((await call('POST', '/retention/run', { token: 'tok-supervisor' })).body).toEqual({ ok: true, purged: 0 });
    const audit = await call('GET', '/audit-log', { token: 'tok-admin' });
    expect(audit.body.chain.ok).toBe(true);
    // A retention run that finds nothing to delete writes no entry.
    expect(audit.body.entries.map((e) => e.type)).toEqual(['intake_received', 'denied', 'denied', 'intake_deleted', 'denied']);
    expect(holdsNoValues(audit.body)).toBe(true);
    expect((await call('GET', '/audit-log', { token: 'tok-staff' })).statusCode).toBe(403);
  });

  it('rejects unknown routes, methods and path segments', async () => {
    expect((await call('GET', '/nothing', { token: 'tok-staff' })).statusCode).toBe(404);
    const put = await call('PUT', '/records', { token: 'tok-staff' });
    expect(put.statusCode).toBe(405);
    expect(put.headers.allow).toBe('GET, POST');
    expect((await call('GET', '/records/..%2F..', { token: 'tok-staff' })).statusCode).toBe(400);
  });

  it('limits the request rate and reports storage outages without saving anything', async () => {
    const limited = make({ rateLimiter: createRateLimiter({ limit: 2, windowMs: 60000 }) });
    await call('GET', '', { h: limited });
    await call('GET', '', { h: limited });
    const r = await call('GET', '', { h: limited });
    expect(r.statusCode).toBe(429);
    expect(r.headers['retry-after']).toBeDefined();

    const noStore = make({ getStore: async () => { throw new Error('no db'); } });
    expect((await call('GET', '/me', { token: 'tok-staff', h: noStore })).body.code).toBe('storage_unavailable');

    const db = new HandwrittenIntakeFirestoreFixture();
    store = new FirestoreHandwrittenIntakeStore(db);
    const intakeId = newTestIntakeId();
    const record = buildVerifiedPayload();
    db.failNext = true;
    const failed = await submit('tok-staff', intakeId, record);
    expect(failed.statusCode).toBe(503);
    expect(failed.body).toEqual({ ok: false, code: 'storage_unavailable', error: 'storage_unavailable' });
    expect(await store.getRecord(intakeId)).toBeNull();
    expect((await submit('tok-staff', intakeId, record)).statusCode).toBe(201);
  });
});

describe('defaultVerifyIntakeActor (Clerk session and server metadata)', () => {
  const saved = process.env.CLERK_SECRET_KEY;
  const req = { headers: { authorization: 'Bearer synthetic-session-token' } };
  afterEach(() => {
    if (saved === undefined) delete process.env.CLERK_SECRET_KEY;
    else process.env.CLERK_SECRET_KEY = saved;
  });

  it('needs a bearer token and a configured secret', async () => {
    expect(await defaultVerifyIntakeActor({ headers: {} })).toMatchObject({ ok: false, status: 401 });
    delete process.env.CLERK_SECRET_KEY;
    expect(await defaultVerifyIntakeActor(req)).toMatchObject({ ok: false, status: 503, error: 'authentication_not_configured' });
  });

  it('takes the intake role and office from publicMetadata, never from the request', async () => {
    process.env.CLERK_SECRET_KEY = 'sk_test_synthetic';
    clerk.verifyToken = async () => ({ sub: 'user_synthetic_1' });
    clerk.getUser = async () => ({ publicMetadata: { counterIntakeRole: 'counter_staff', counterOfficeId: SOUTH } });
    expect(await defaultVerifyIntakeActor({ ...req, body: { role: 'supervisor', officeId: '*' } }))
      .toEqual({ ok: true, actorId: 'user_synthetic_1', role: 'counter_staff', officeId: SOUTH });
    clerk.getUser = async () => ({ publicMetadata: { role: 'admin' } });
    expect(await defaultVerifyIntakeActor(req)).toMatchObject({ role: 'supervisor', officeId: '*' });
    clerk.getUser = async () => ({ publicMetadata: { role: 'citizen', counterIntakeRole: 'root', counterOfficeId: '../all' } });
    expect(await defaultVerifyIntakeActor(req)).toMatchObject({ ok: true, role: null, officeId: '' });
    clerk.verifyToken = async () => { throw new Error('expired'); };
    expect(await defaultVerifyIntakeActor(req)).toMatchObject({ ok: false, status: 401, error: 'invalid_token' });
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
    await router({ method: 'GET', url: '/api/handwritten-intake', headers: {}, query: { path: ['handwritten-intake'] } }, health);
    expect(health.statusCode).toBe(200);
    expect(health.body.service).toBe('handwritten-intake');

    const me = res();
    await router({ method: 'GET', url: '/api/handwritten-intake/me', headers: {}, query: { path: ['handwritten-intake', 'me'] } }, me);
    expect(me.statusCode).toBe(401);
    expect(me.body.code).toBe('authentication_required');
  });

  it('keeps the CSRF and Origin protection for submissions', async () => {
    const forgedOrigin = {
      method: 'POST', url: '/api/handwritten-intake/records', query: { path: ['handwritten-intake', 'records'] },
      body: { intakeId: newTestIntakeId(), record: buildVerifiedPayload() },
      headers: { origin: 'https://attacker.example', 'content-type': 'application/json' },
    };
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

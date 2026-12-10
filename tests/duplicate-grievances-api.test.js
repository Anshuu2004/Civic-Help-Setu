/* global process */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import apiRouter, { createApiDispatcher } from '../api/[...path].js';
import { withRequestSecurity } from '../api/_lib/requestSecurity.js';
import { createDuplicateGrievancesHandler, defaultVerifyGrievanceActor } from '../api/_lib/handlers/duplicate-grievances.js';
import { FirestoreDuplicateGrievanceStore, createMemoryDuplicateGrievanceStore } from '../api/_lib/duplicateGrievanceStore.js';
import { createRateLimiter } from '../api/_lib/abuseGuard.js';
import { pseudonymousRef } from '../src/services/duplicateGrievanceWorkflow.js';
import { GrievanceFirestoreFixture } from './helpers/duplicateGrievanceFirestore.js';

const clerk = vi.hoisted(() => ({ verifyToken: null, getUser: null }));
vi.mock('@clerk/backend', () => ({
  verifyToken: (...args) => clerk.verifyToken(...args),
  createClerkClient: () => ({ users: { getUser: (...args) => clerk.getUser(...args) } }),
}));

// SYNTHETIC accounts, wards and complaints.
const SALT = 'synthetic-api-test-salt-000001';
const T0 = Date.parse('2026-12-09T10:00:00Z');
const ACCOUNTS = {
  'tok-citizen-a': { actorId: 'user_citizen_a', grievanceRole: 'citizen', jurisdiction: [] },
  'tok-citizen-b': { actorId: 'user_citizen_b', grievanceRole: 'citizen', jurisdiction: [] },
  'tok-intake': { actorId: 'user_intake', grievanceRole: 'intake', jurisdiction: ['demo-ward-01', 'demo-ward-02'] },
  'tok-reviewer-1': { actorId: 'user_reviewer_1', grievanceRole: 'reviewer', jurisdiction: ['demo-ward-01', 'demo-ward-02'] },
  'tok-reviewer-2': { actorId: 'user_reviewer_2', grievanceRole: 'reviewer', jurisdiction: '*' },
  'tok-reviewer-3': { actorId: 'user_reviewer_3', grievanceRole: 'reviewer', jurisdiction: ['demo-ward-03'] },
  'tok-reviewer-none': { actorId: 'user_reviewer_none', grievanceRole: 'reviewer', jurisdiction: [] },
  'tok-supervisor': { actorId: 'user_supervisor', grievanceRole: 'supervisor', jurisdiction: '*' },
  'tok-auditor': { actorId: 'user_auditor', grievanceRole: 'auditor', jurisdiction: '*' },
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

let store;
let handler;
let clock;
const roomy = () => createRateLimiter({ limit: 1000, windowMs: 60000 });
const make = (over = {}) => createDuplicateGrievancesHandler({
  verifyActor, getStore: async () => store, rateLimiter: roomy(), trackLimiter: roomy(), intakeLimiter: roomy(), refSalt: SALT, nowMs: () => clock, ...over,
});
const call = async (method, path, { token, body, h = handler, headers = {} } = {}) => {
  const r = res();
  await h({ method, url: `/api/duplicate-grievances${path}`, headers: { ...headers, ...(token ? { authorization: `Bearer ${token}` } : {}) }, body }, r);
  return r;
};

const BASE = { ward: 'demo-ward-01', assetId: 'SL-DEMO-0101', category: 'streetlight', language: 'en' };
const WEB = { ...BASE, clientRequestId: 'req-api-web-0001', channel: 'web', text: 'The streetlight at the market gate has not worked for three nights and the road is very dark.' };
const CALL = { ...BASE, clientRequestId: 'req-api-call-0001', channel: 'call_centre', text: 'Caller says the streetlight at the market gate has not worked for three nights, road is dark.' };
const MOBILE = { clientRequestId: 'req-api-mobile-001', channel: 'mobile', ward: 'demo-ward-02', category: 'water_supply', language: 'en', text: 'The public tap at the ghat is leaking all day and a lot of water is wasted.' };
const MAIL = { clientRequestId: 'req-api-mail-0001', channel: 'email_import', ward: 'demo-ward-02', assetId: 'WS-DEMO-0202', category: 'water_supply', language: 'en', text: 'E-mail reports that the public tap at the ghat is leaking all day and water is wasted.' };

beforeEach(() => {
  clock = T0;
  store = createMemoryDuplicateGrievanceStore();
  handler = make();
});

describe('duplicate grievances API (#2753)', () => {
  it('serves public configuration without records', async () => {
    const r = await call('GET', '');
    expect(r.statusCode).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.body).toMatchObject({ service: 'duplicate-grievances', status: 'healthy', configured: true, channels: { citizen: ['web', 'mobile'], staff: ['email_import', 'call_centre'] } });
    expect(r.body.constraints).toMatchObject({ sameWardRequired: true, timeWindowHours: 168, suggestMin: 0.8, reviewMin: 0.6 });
    expect(r.body.retention).toMatchObject({ complaintTextDays: 365, unconfirmedPairDays: 90, notificationDays: 90 });
    expect(r.body.storage).toEqual({ available: true, mode: 'memory' });
    expect(r.body.uiLanguages.map((l) => l.code)).toEqual(['en', 'hi', 'bn', 'ta']);
  });

  it('fails closed without a proper salt', async () => {
    for (const refSalt of [null, 'too-short']) {
      const h = make({ refSalt });
      expect((await call('GET', '', { h })).body).toMatchObject({ configured: false, status: 'unavailable' });
      for (const [method, path] of [['GET', '/me'], ['GET', '/track/DG-AAAAA-AAAAA-AAAAA-AAAAA'], ['POST', '/complaints']]) {
        const r = await call(method, path, { h, token: 'tok-citizen-a', body: WEB });
        expect(r.statusCode).toBe(503);
        expect(r.body.code).toBe('service_not_configured');
      }
    }
    expect(store.stats().complaints).toBe(0);
  });

  it('needs a verified session for everything except configuration and tracking', async () => {
    for (const [method, path] of [['GET', '/me'], ['GET', '/complaints/mine'], ['GET', '/queue'], ['GET', '/notifications'], ['POST', '/complaints'], ['GET', '/audit-log']]) {
      expect((await call(method, path, { body: WEB })).statusCode).toBe(401);
      expect((await call(method, path, { token: 'tok-unknown', body: WEB })).body.code).toBe('invalid_token');
    }
    const me = await call('GET', '/me', { token: 'tok-reviewer-1' });
    expect(me.body.actor).toMatchObject({ role: 'reviewer', jurisdiction: ['demo-ward-01', 'demo-ward-02'], ref: pseudonymousRef('user_reviewer_1', SALT) });
    expect(JSON.stringify(me.body)).not.toContain('user_reviewer_1');
  });

  it('accepts each channel only from the right role and refuses personal data and bad bodies', async () => {
    expect((await call('POST', '/complaints', { token: 'tok-citizen-a', body: { ...CALL } })).body).toMatchObject({ code: 'invalid_complaint', errors: ['channel'] });
    expect((await call('POST', '/complaints', { token: 'tok-intake', body: { ...WEB } })).body).toMatchObject({ code: 'invalid_complaint', errors: ['channel'] });
    expect((await call('POST', '/complaints', { token: 'tok-auditor', body: CALL })).statusCode).toBe(403);
    expect((await call('POST', '/complaints', { token: 'tok-intake', body: { ...CALL, ward: 'demo-ward-03', assetId: null } })).body.code).toBe('wrong_jurisdiction');
    for (const body of [{ ...WEB, text: 'Dark road. Call 98765 43210.' }, { ...WEB, text: 'Mail me at someone@example.org' }, { ...WEB, callerPhone: 'x' }, { ...CALL, complainant: { name: 'x' } }]) {
      const r = await call('POST', '/complaints', { token: 'tok-intake', body });
      expect(r.statusCode).toBe(400);
      expect(r.body.code).toBe('personal_data_rejected');
    }
    expect((await call('POST', '/complaints', { token: 'tok-citizen-a', body: '{not json' })).body.code).toBe('invalid_body');
    expect((await call('POST', '/complaints', { token: 'tok-citizen-a', body: [WEB] })).body.code).toBe('invalid_body');
    expect((await call('POST', '/complaints', { token: 'tok-citizen-a', body: { ...WEB, text: 'x'.repeat(9000) } })).body.code).toBe('invalid_body');
    expect((await call('PUT', '/complaints', { token: 'tok-citizen-a' })).statusCode).toBe(405);
    expect((await call('GET', '/pairs/bad%20id', { token: 'tok-reviewer-2' })).statusCode).toBe(400);
    expect((await call('GET', '/nothing-here', { token: 'tok-reviewer-2' })).statusCode).toBe(404);
    expect(store.stats().complaints).toBe(0);
  });

  it('runs the whole flow across web, mobile, e-mail import and call centre', async () => {
    const web = await call('POST', '/complaints', { token: 'tok-citizen-a', body: WEB });
    expect(web.statusCode).toBe(201);
    expect((await call('POST', '/complaints', { token: 'tok-citizen-a', body: WEB })).statusCode).toBe(200);
    clock += 3600000;
    const phone = await call('POST', '/complaints', { token: 'tok-intake', body: { ...CALL, receivedAt: new Date(clock - 600000).toISOString() } });
    expect(phone.statusCode).toBe(201);
    expect(phone.body.detection.candidates).toHaveLength(1);
    const mobile = await call('POST', '/complaints', { token: 'tok-citizen-b', body: MOBILE });
    const mail = await call('POST', '/complaints', { token: 'tok-intake', body: MAIL });
    expect(mobile.body.complaint.channel).toBe('mobile');
    expect(mail.body.detection.candidates).toHaveLength(1);
    const lightPair = phone.body.detection.candidates[0].pairId;

    const queue = await call('GET', '/queue?lang=hi', { token: 'tok-reviewer-1' });
    expect(queue.statusCode).toBe(200);
    expect(queue.body.items).toHaveLength(2);
    expect(queue.body.items.flatMap((p) => p.channels).sort()).toEqual(['call_centre', 'email_import', 'mobile', 'web']);
    expect(queue.body.items[0].explanation.at(-1).text).toMatch(/[ऀ-ॿ]/);
    expect((await call('GET', '/queue', { token: 'tok-reviewer-3' })).body.items).toEqual([]);
    expect((await call('GET', '/queue?ward=demo-ward-01', { token: 'tok-reviewer-3' })).statusCode).toBe(403);
    expect((await call('GET', '/queue', { token: 'tok-reviewer-none' })).body.code).toBe('no_jurisdiction');
    expect((await call('GET', '/queue', { token: 'tok-citizen-a' })).statusCode).toBe(403);

    clock += 60000;
    const confirm = await call('POST', `/pairs/${lightPair}/decision`, { token: 'tok-reviewer-1', body: { decision: 'confirm', reason: 'Same pole at the market gate.' } });
    expect(confirm.body.pair).toMatchObject({ status: 'confirmed' });
    expect((await call('POST', `/pairs/${lightPair}/decision`, { token: 'tok-reviewer-2', body: { decision: 'reject', reason: 'Second opinion here.' } })).statusCode).toBe(409);

    const claim = await call('POST', '/complaints/claim', { token: 'tok-citizen-b', body: { trackingCode: phone.body.trackingCode } });
    expect(claim.body).toMatchObject({ ok: true, already: false });
    expect((await call('POST', '/complaints/claim', { token: 'tok-citizen-a', body: { trackingCode: phone.body.trackingCode } })).statusCode).toBe(409);

    const notes = await call('GET', '/notifications?lang=hi', { token: 'tok-citizen-a' });
    expect(notes.body.items[0]).toMatchObject({ code: 'linked', read: false });
    expect(notes.body.items[0].message).toMatch(/[ऀ-ॿ]/);
    expect((await call('POST', `/notifications/${notes.body.items[0].id}/read`, { token: 'tok-citizen-a', body: {} })).statusCode).toBe(200);
    expect((await call('GET', '/notifications', { token: 'tok-citizen-a' })).body.unread).toBe(notes.body.unread - 1);

    const myId = web.body.complaint.complaintId;
    expect((await call('POST', `/pairs/${lightPair}/appeal`, { token: 'tok-citizen-b', body: { complaintId: myId, reason: 'Not mine but I object' } })).statusCode).toBe(403);
    const appeal = await call('POST', `/pairs/${lightPair}/appeal`, { token: 'tok-citizen-a', body: { complaintId: myId, reason: 'My light is the second pole, not the first.' } });
    expect(appeal.body.link.appeal).toEqual({ status: 'open', mine: true });
    expect((await call('GET', '/appeals', { token: 'tok-reviewer-2' })).body.items).toHaveLength(1);
    expect((await call('POST', `/pairs/${lightPair}/appeal-resolution`, { token: 'tok-reviewer-1', body: { outcome: 'reversed', reason: 'I confirmed it.' } })).statusCode).toBe(403);
    clock += 60000;
    const resolved = await call('POST', `/pairs/${lightPair}/appeal-resolution`, { token: 'tok-reviewer-2', body: { outcome: 'upheld', reason: 'Same pole: checked the asset register.' } });
    expect(resolved.body.pair).toMatchObject({ status: 'confirmed', appeal: { status: 'upheld' } });

    const correct = await call('POST', `/complaints/${myId}/correct`, { token: 'tok-citizen-a', body: { text: `${WEB.text} It is the pole nearest the gate.` } });
    expect(correct.body).toMatchObject({ ok: true, changed: ['text'] });
    expect((await call('POST', `/complaints/${myId}/correct`, { token: 'tok-citizen-b', body: { category: 'road' } })).statusCode).toBe(403);

    const tracked = await call('GET', `/track/${phone.body.trackingCode}?lang=ta`);
    expect(tracked.statusCode).toBe(200);
    expect(tracked.body.complaint).toMatchObject({ channel: 'call_centre', inAccount: true });
    expect(JSON.stringify(tracked.body)).not.toContain('market gate');
    expect(tracked.body.complaint.notifications.map((n) => n.code)).toEqual(expect.arrayContaining(['linked', 'received']));
    expect((await call('GET', '/track/DG-ZZ')).statusCode).toBe(400);

    const mine = await call('GET', '/complaints/mine', { token: 'tok-citizen-b' });
    expect(mine.body.items.map((c) => c.channel).sort()).toEqual(['call_centre', 'mobile']);
    const list = await call('GET', '/complaints?ward=demo-ward-02', { token: 'tok-intake' });
    expect(list.body.items.map((c) => c.channel).sort()).toEqual(['email_import', 'mobile']);
    expect(JSON.stringify(list.body)).not.toMatch(/usr-/);
    expect((await call('GET', `/pairs/${lightPair}`, { token: 'tok-reviewer-2' })).body.pair.history.map((h) => h.action)).toEqual(['confirmed', 'appeal_opened', 'appeal_upheld']);

    const audit = await call('GET', '/audit-log?limit=200', { token: 'tok-auditor' });
    expect(audit.body.verification.ok).toBe(true);
    expect(JSON.stringify(audit.body)).not.toContain('user_');
    expect((await call('GET', '/audit-log', { token: 'tok-reviewer-1' })).statusCode).toBe(403);

    expect((await call('POST', '/retention/run', { token: 'tok-auditor', body: {} })).statusCode).toBe(403);
    clock = T0 + 400 * 86400000;
    const run = await call('POST', '/retention/run', { token: 'tok-supervisor', body: {} });
    expect(run.body.counts.textRemoved).toBe(4);
  });

  it('rate limits per address, tracking lookups and citizen filing', async () => {
    const tight = make({ rateLimiter: createRateLimiter({ limit: 1, windowMs: 60000 }) });
    const headers = { 'x-vercel-forwarded-for': '203.0.113.9' };
    expect((await call('GET', '', { h: tight, headers })).statusCode).toBe(200);
    const blocked = await call('GET', '', { h: tight, headers });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers['retry-after']).toBeDefined();

    const trackTight = make({ trackLimiter: createRateLimiter({ limit: 1, windowMs: 60000 }) });
    await call('GET', '/track/DG-AAAAA-AAAAA-AAAAA-AAAAA', { h: trackTight });
    expect((await call('GET', '/track/DG-AAAAA-AAAAA-AAAAA-AAAAB', { h: trackTight })).statusCode).toBe(429);

    const intakeTight = make({ intakeLimiter: createRateLimiter({ limit: 1, windowMs: 60000 }) });
    expect((await call('POST', '/complaints', { h: intakeTight, token: 'tok-citizen-a', body: WEB })).statusCode).toBe(201);
    expect((await call('POST', '/complaints', { h: intakeTight, token: 'tok-citizen-a', body: { ...WEB, clientRequestId: 'req-api-web-0002' } })).statusCode).toBe(429);
    expect((await call('POST', '/complaints', { h: intakeTight, token: 'tok-intake', body: CALL })).statusCode).toBe(201);
  });

  it('answers 503 and saves nothing when storage is down', async () => {
    const noStore = make({ getStore: async () => { throw new Error('no db'); } });
    expect((await call('GET', '', { h: noStore })).body).toMatchObject({ status: 'unavailable', storage: { available: false } });
    expect((await call('POST', '/complaints', { h: noStore, token: 'tok-citizen-a', body: WEB })).body.code).toBe('storage_unavailable');

    const db = new GrievanceFirestoreFixture();
    store = new FirestoreDuplicateGrievanceStore(db);
    db.failNext = true;
    const failed = await call('POST', '/complaints', { token: 'tok-citizen-a', body: WEB });
    expect(failed.statusCode).toBe(503);
    expect(failed.body).toEqual({ ok: false, code: 'storage_unavailable', error: 'storage_unavailable' });
    expect(db.rows('duplicateGrievanceComplaints')).toEqual([]);
    expect((await call('POST', '/complaints', { token: 'tok-citizen-a', body: WEB })).statusCode).toBe(201);
  });
});

describe('defaultVerifyGrievanceActor (Clerk session + server metadata)', () => {
  const saved = process.env.CLERK_SECRET_KEY;
  const req = { headers: { authorization: 'Bearer synthetic-session-token' } };
  afterEach(() => {
    if (saved === undefined) delete process.env.CLERK_SECRET_KEY;
    else process.env.CLERK_SECRET_KEY = saved;
  });

  it('needs a bearer token and a configured secret', async () => {
    expect(await defaultVerifyGrievanceActor({ headers: {} })).toMatchObject({ ok: false, status: 401 });
    delete process.env.CLERK_SECRET_KEY;
    expect(await defaultVerifyGrievanceActor(req)).toMatchObject({ ok: false, status: 503, error: 'authentication_not_configured' });
  });

  it('takes role and wards from publicMetadata, never from the request', async () => {
    process.env.CLERK_SECRET_KEY = 'sk_test_synthetic';
    clerk.verifyToken = async () => ({ sub: 'user_synthetic_1' });
    clerk.getUser = async () => ({ publicMetadata: { grievanceRole: 'reviewer', grievanceWards: ['demo-ward-01'] } });
    expect(await defaultVerifyGrievanceActor({ ...req, body: { role: 'supervisor' } }))
      .toEqual({ ok: true, actorId: 'user_synthetic_1', grievanceRole: 'reviewer', jurisdiction: ['demo-ward-01'] });
    clerk.getUser = async () => ({ publicMetadata: { role: 'admin' } });
    expect(await defaultVerifyGrievanceActor(req)).toMatchObject({ grievanceRole: 'supervisor', jurisdiction: '*' });
    clerk.getUser = async () => ({ publicMetadata: { grievanceRole: 'root', jurisdiction: '*' } });
    expect(await defaultVerifyGrievanceActor(req)).toMatchObject({ grievanceRole: 'citizen', jurisdiction: [] });
    clerk.verifyToken = async () => { throw new Error('expired'); };
    expect(await defaultVerifyGrievanceActor(req)).toMatchObject({ ok: false, status: 401, error: 'invalid_token' });
  });
});

describe('route registration in api/[...path].js', () => {
  // The full default export also runs the gateway and backpressure middleware, which recurse
  // inside the error-contract proxy when a handler is reached in-process (the public-toilets
  // dispatcher test fails the same way on main). Routing is checked on the dispatcher with the
  // same request-security wrapper and without those two middlewares.
  const router = withRequestSecurity(createApiDispatcher({ gatewayMiddleware: null, backpressureMiddleware: null }), { allowMissingOrigin: true });

  it('serves the configuration and routes sub-paths to the handler', async () => {
    const config = res();
    await router({ method: 'GET', url: '/api/duplicate-grievances', headers: {}, query: { path: ['duplicate-grievances'] } }, config);
    expect(config.statusCode).toBe(200);
    expect(config.body.service).toBe('duplicate-grievances');

    const me = res();
    await router({ method: 'GET', url: '/api/duplicate-grievances/me', headers: {}, query: { path: ['duplicate-grievances', 'me'] } }, me);
    expect(me.statusCode).toBe(401);
    expect(me.body.code).toBe('authentication_required');
  });

  it('keeps the CSRF and Origin protection for mutations', async () => {
    const forgedOrigin = {
      method: 'POST', url: '/api/duplicate-grievances/complaints', query: { path: ['duplicate-grievances', 'complaints'] }, body: WEB,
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

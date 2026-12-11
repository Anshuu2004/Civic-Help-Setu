/* global process */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import apiRouter, { createApiDispatcher } from '../api/[...path].js';
import { withRequestSecurity } from '../api/_lib/requestSecurity.js';
import {
  createBuildingAccessibilityAuditsHandler,
  defaultVerifyBuildingAuditActor,
  pseudonymousStaffRef,
  resolveActorPepper,
  resolveBuildings,
  resolvePackConfigs,
} from '../api/_lib/handlers/building-accessibility-audits.js';
import { FirestoreBuildingAuditStore, createMemoryAuditStore } from '../api/_lib/buildingAccessibilityAuditStore.js';
import { createRateLimiter } from '../api/_lib/abuseGuard.js';
import { AuditFirestoreFixture } from './helpers/buildingAccessibilityAuditFirestore.js';

const clerk = vi.hoisted(() => ({ verifyToken: null, getUser: null }));
vi.mock('@clerk/backend', () => ({
  verifyToken: (...args) => clerk.verifyToken(...args),
  createClerkClient: () => ({ users: { getUser: (...args) => clerk.getUser(...args) } }),
}));

// SYNTHETIC staff accounts, buildings and measurements.
const NOW_MS = Date.parse('2026-12-09T12:00:00Z');
const SYN_KEY = 'SYNTHETIC-TEST-PACK@1.0.0';
const PEPPER = 'test-pepper-0123456789abcdef';
const DEV_ENV = { NODE_ENV: 'test', ACCESSIBILITY_AUDIT_ACTOR_PEPPER: PEPPER };
const ACCOUNTS = {
  'tok-surveyor': { actorId: 'user_surveyor_a', auditRole: 'surveyor', jurisdiction: 'demo-ward-a' },
  'tok-surveyor-b': { actorId: 'user_surveyor_b', auditRole: 'surveyor', jurisdiction: 'demo-ward-b' },
  'tok-auditor': { actorId: 'user_auditor_a', auditRole: 'auditor', jurisdiction: 'demo-ward-a', credentialRef: 'REG-SYN-001' },
  'tok-auditor-nocred': { actorId: 'user_auditor_c', auditRole: 'auditor', jurisdiction: 'demo-ward-a' },
  'tok-coordinator': { actorId: 'user_coordinator', auditRole: 'coordinator', jurisdiction: '*' },
  'tok-citizen': { actorId: 'user_citizen', auditRole: null, jurisdiction: '' },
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
  return createBuildingAccessibilityAuditsHandler({
    verifyActor,
    getStore: async () => store,
    rateLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
    env: DEV_ENV,
    now: () => new Date(NOW_MS + n * 1000).toISOString(),
    nowMs: () => NOW_MS + (n++) * 1000,
    ...over,
  });
};
const call = async (method, path, { token, body, query, h = handler } = {}) => {
  const r = res();
  await h({ method, url: `/api/building-accessibility-audits${path}`, headers: token ? { authorization: `Bearer ${token}` } : {}, body, query }, r);
  return r;
};
const ANSWERS = [
  { checkId: 'ent.door_width', value: 84, unit: 'cm', source: 'tape', uncertainty: 1 },
  { checkId: 'ent.step_free', value: true },
  { checkId: 'ramp.slope', value: 6, unit: 'percent', source: 'laser', uncertainty: 0.5 },
];

describe('building accessibility audits API (#2751)', () => {
  beforeEach(() => {
    store = createMemoryAuditStore();
    handler = make();
  });

  it('serves a public health check without records', async () => {
    const r = await call('GET', '');
    expect(r.statusCode).toBe(200);
    expect(r.body).toMatchObject({ service: 'building-accessibility-audits', status: 'healthy', standardsConfig: 'ok', realPacks: 0, syntheticPackAllowed: true });
    expect(r.body.elements).toEqual(['entrance', 'ramp', 'lift', 'accessible_toilet', 'tactile_path']);
    expect(r.headers['cache-control']).toBe('no-store');
  });

  it('requires a verified session and an audit role for everything else', async () => {
    for (const path of ['/me', '/standards', '/buildings', '/audits', '/notifications', '/audit-log']) {
      expect((await call('GET', path)).statusCode).toBe(401);
      expect((await call('GET', path, { token: 'tok-unknown' })).statusCode).toBe(401);
      const citizen = await call('GET', path, { token: 'tok-citizen' });
      expect(citizen.statusCode).toBe(403);
      expect(citizen.body.code).toBe('staff_role_required');
    }
    expect((await call('POST', '/audits', { body: {} })).statusCode).toBe(401);
  });

  it('stores a peppered pseudonymous reference, never the account id', async () => {
    const r = await call('GET', '/me', { token: 'tok-auditor' });
    expect(r.body.actor).toMatchObject({ role: 'auditor', jurisdiction: 'demo-ward-a', ref: pseudonymousStaffRef('user_auditor_a', PEPPER), hasCredential: true });
    expect(r.body.actor.ref).toMatch(/^stf-[a-p]{24}$/);
    expect(pseudonymousStaffRef('user_auditor_a', 'another-pepper-123456')).not.toBe(r.body.actor.ref);
    expect(JSON.stringify(r.body)).not.toContain('user_auditor_a');
    expect(r.body.storage).toBe('memory');
  });

  it('fails closed in production without a pepper, storage or a valid standards setting', async () => {
    expect(resolveActorPepper({ NODE_ENV: 'production' })).toBeNull();
    expect(resolveActorPepper({ VERCEL_ENV: 'preview', ACCESSIBILITY_AUDIT_ACTOR_PEPPER: 'short' })).toBeNull();
    expect(resolveActorPepper({ NODE_ENV: 'development' })).toMatch(/development-only/);
    const prod = make({ env: { NODE_ENV: 'production' } });
    expect((await call('GET', '/me', { token: 'tok-auditor', h: prod })).body.code).toBe('pseudonymisation_not_configured');
    const badJson = make({ env: { ...DEV_ENV, ACCESSIBILITY_AUDIT_STANDARDS_JSON: '[broken' } });
    expect((await call('GET', '', { h: badJson })).body.standardsConfig).toBe('invalid');
    const r = await call('GET', '/standards', { token: 'tok-auditor', h: badJson });
    expect(r.statusCode).toBe(503);
    expect(r.body.code).toBe('standards_config_invalid');
    const noStore = make({ getStore: async () => { throw new Error('no db'); } });
    expect((await call('GET', '/me', { token: 'tok-auditor', h: noStore })).statusCode).toBe(503);
  });

  it('never offers the synthetic pack or the synthetic buildings in production or preview', async () => {
    const BUILDINGS_JSON = JSON.stringify([{ id: 'BLD-WARD-A-OFFICE', label: 'Ward A office (test entry)', jurisdiction: 'demo-ward-a' }]);
    const env = { NODE_ENV: 'production', ACCESSIBILITY_AUDIT_ACTOR_PEPPER: PEPPER, ACCESSIBILITY_AUDIT_BUILDINGS_JSON: BUILDINGS_JSON };
    const prod = make({ buildings: null, env });
    const health = (await call('GET', '', { h: prod })).body;
    expect(health.syntheticPackAllowed).toBe(false);
    expect(health.buildingsConfig).toBe('ok');
    expect(health.buildings).toBe(1);
    expect((await call('GET', '/standards', { token: 'tok-auditor', h: prod })).body.standards).toEqual([]);
    expect((await call('GET', '/buildings', { token: 'tok-auditor', h: prod })).body.buildings.map((b) => b.id)).toEqual(['BLD-WARD-A-OFFICE']);
    const demoBuilding = await call('POST', '/audits', { token: 'tok-surveyor', h: prod, body: { auditId: 'aud-prod-demo', buildingId: 'BLD-DEMO-A1', standardKey: SYN_KEY } });
    expect(demoBuilding.statusCode).toBe(400);
    const created = await call('POST', '/audits', { token: 'tok-surveyor', h: prod, body: { auditId: 'aud-prod', buildingId: 'BLD-WARD-A-OFFICE', standardKey: SYN_KEY } });
    expect(created.statusCode).toBe(409);
    expect(created.body.code).toBe('standard_unavailable');
    expect(resolvePackConfigs({}).configs.map((c) => c.status)).toEqual(['synthetic']);
  });

  it('reads the building list from ACCESSIBILITY_AUDIT_BUILDINGS_JSON and fails closed when it is invalid', async () => {
    expect(resolveBuildings({ NODE_ENV: 'development' }).buildings.map((b) => b.id)).toEqual(['BLD-DEMO-A1', 'BLD-DEMO-A2', 'BLD-DEMO-B1']);
    expect(resolveBuildings({ VERCEL_ENV: 'preview' }).buildings).toEqual([]);
    const bad = [
      '[broken',
      '{"id":"BLD-X"}',
      JSON.stringify([{ id: '9-starts-with-digit', label: 'Office', jurisdiction: 'w' }]),
      JSON.stringify([{ id: 'BLD-A', label: 'Call 9876543210', jurisdiction: 'w' }]),
      JSON.stringify([{ id: 'BLD-A', label: 'Office', jurisdiction: '*' }]),
      JSON.stringify([{ id: 'BLD-A', label: 'Office', jurisdiction: 'w' }, { id: 'BLD-A', label: 'Office 2', jurisdiction: 'w' }]),
      JSON.stringify([{ id: 'BLD-A', label: 'Office', jurisdiction: 'w', caretakerPhone: 'x' }]),
    ];
    for (const text of bad) expect(resolveBuildings({ ACCESSIBILITY_AUDIT_BUILDINGS_JSON: text }).ok, text).toBe(false);
    const broken = make({ buildings: null, env: { ...DEV_ENV, ACCESSIBILITY_AUDIT_BUILDINGS_JSON: '[broken' } });
    expect((await call('GET', '', { h: broken })).body.buildingsConfig).toBe('invalid');
    const r = await call('GET', '/buildings', { token: 'tok-auditor', h: broken });
    expect(r.statusCode).toBe(503);
    expect(r.body.code).toBe('buildings_config_invalid');
  });

  it('rejects invalid input, personal data and media', async () => {
    await call('POST', '/audits', { token: 'tok-surveyor', body: { auditId: 'aud-in', buildingId: 'BLD-DEMO-A1', standardKey: SYN_KEY } });
    const bad = await call('POST', '/audits/aud-in/answers', { token: 'tok-surveyor', body: { answers: [{ checkId: 'ramp.slope', value: 6, unit: 'percent', source: 'cv_estimate', uncertainty: 1 }] } });
    expect(bad.statusCode).toBe(400);
    expect(bad.body.errors).toEqual(['ramp.slope: source:image_estimates_not_allowed']);
    expect((await call('POST', '/audits/aud-in/observations', { token: 'tok-surveyor', body: { observationId: 'obs-a', element: 'ramp', kind: 'other', note: 'Note here', photoUrl: 'x' } })).body.code).toBe('media_not_accepted');
    expect((await call('POST', '/audits/aud-in/observations', { token: 'tok-surveyor', body: { observationId: 'obs-a', element: 'ramp', kind: 'other', note: 'Call 9876543210' } })).body.code).toBe('personal_data_rejected');
    expect((await call('POST', '/audits', { token: 'tok-surveyor', body: { auditId: 'aud-x', buildingId: 'BLD-DEMO-A1', standardKey: SYN_KEY, surveyorName: 'X' } })).body.code).toBe('personal_data_rejected');
    expect((await call('POST', '/audits', { token: 'tok-surveyor', body: '{not json' })).body.code).toBe('invalid_body');
    expect((await call('POST', '/audits', { token: 'tok-surveyor', body: { note: 'x'.repeat(17000) } })).body.code).toBe('invalid_body');
    expect((await call('GET', '/audits/bad%20id', { token: 'tok-auditor' })).statusCode).toBe(400);
    expect((await call('GET', '/audits', { token: 'tok-auditor', query: { limit: '500' } })).statusCode).toBe(400);
  });

  it('runs the whole workflow over HTTP with roles, jurisdiction, independent sign-off and reports', async () => {
    const created = await call('POST', '/audits', { token: 'tok-surveyor', body: { auditId: 'aud-http', buildingId: 'BLD-DEMO-A1', standardKey: SYN_KEY } });
    expect(created.statusCode).toBe(201);
    expect((await call('POST', '/audits', { token: 'tok-surveyor', body: { auditId: 'aud-http', buildingId: 'BLD-DEMO-A1', standardKey: SYN_KEY } })).statusCode).toBe(200);
    expect((await call('POST', '/audits', { token: 'tok-surveyor-b', body: { auditId: 'aud-b', buildingId: 'BLD-DEMO-A1', standardKey: SYN_KEY } })).statusCode).toBe(403);

    expect((await call('POST', '/audits/aud-http/answers', { token: 'tok-surveyor', body: { answers: ANSWERS } })).statusCode).toBe(200);
    expect((await call('POST', '/audits/aud-http/observations', { token: 'tok-surveyor', body: { observationId: 'obs-http', element: 'entrance', kind: 'obstruction', note: 'Planter narrows the doorway' } })).statusCode).toBe(201);
    const early = await call('POST', '/audits/aud-http/submit', { token: 'tok-surveyor', body: {} });
    expect(early.statusCode).toBe(409);
    expect(early.body.code).toBe('observations_unresolved');
    expect((await call('POST', '/audits/aud-http/observations/obs-http/resolve', { token: 'tok-surveyor', body: { decision: 'confirm', note: 'Seen' } })).statusCode).toBe(403);
    expect((await call('POST', '/audits/aud-http/observations/obs-http/resolve', { token: 'tok-auditor', body: { decision: 'confirm', note: 'Planter seen in walkthrough' } })).statusCode).toBe(200);
    expect((await call('POST', '/audits/aud-http/submit', { token: 'tok-surveyor', body: {} })).body.audit.status).toBe('submitted');

    expect((await call('GET', '/audits/aud-http', { token: 'tok-surveyor-b' })).statusCode).toBe(403);
    const view = await call('GET', '/audits/aud-http', { token: 'tok-auditor' });
    expect(view.body.evaluation.rows.find((r) => r.checkId === 'ent.door_width').result).toBe('does_not_meet');
    expect(view.body.standard.status).toBe('synthetic');

    const noCred = await call('POST', '/audits/aud-http/sign-off', { token: 'tok-auditor-nocred', body: { statement: 'Reviewed on site with the surveyor notes.' } });
    expect(noCred.statusCode).toBe(403);
    expect(noCred.body.code).toBe('credential_required');
    expect((await call('POST', '/audits/aud-http/sign-off', { token: 'tok-surveyor', body: { statement: 'Reviewed on site with the surveyor notes.' } })).statusCode).toBe(403);
    expect((await call('POST', '/audits/aud-http/sign-off', { token: 'tok-coordinator', body: { statement: 'Reviewed on site with the surveyor notes.' } })).statusCode).toBe(403);
    const signed = await call('POST', '/audits/aud-http/sign-off', { token: 'tok-auditor', body: { statement: 'Reviewed on site with the surveyor notes.' } });
    expect(signed.statusCode).toBe(200);
    expect(signed.body.audit.signOff.credentialRef).toBe('REG-SYN-001');
    expect((await call('POST', '/audits/aud-http/answers', { token: 'tok-surveyor', body: { answers: ANSWERS } })).statusCode).toBe(409);

    const report = await call('GET', '/audits/aud-http/report', { token: 'tok-coordinator' });
    expect(report.body.report).toMatchObject({ status: 'signed_off', integrity: 'verified', standardStatus: 'synthetic' });
    expect(report.body.report.actions.map((a) => a.checkId)).toEqual(['ent.door_width']);
    expect(report.body.text).toMatch(/not a certificate of accessibility or legal compliance/);
    expect(report.body.html).toContain('<html lang="en">');

    const history = await call('GET', '/buildings/BLD-DEMO-A1/history', { token: 'tok-coordinator' });
    expect(history.body.audits.map((a) => a.status)).toEqual(['signed_off']);
    const buildings = await call('GET', '/buildings', { token: 'tok-surveyor' });
    expect(buildings.body.buildings.find((b) => b.id === 'BLD-DEMO-A1').latestSignedOff.auditId).toBe('aud-http');

    expect((await call('GET', '/notifications', { token: 'tok-surveyor' })).body.items.map((n) => n.type)).toEqual(['audit_signed_off', 'observation_resolved']);
    expect((await call('GET', '/audit-log', { token: 'tok-surveyor' })).statusCode).toBe(403);
    const log = await call('GET', '/audit-log', { token: 'tok-coordinator' });
    expect(log.body.verify.ok).toBe(true);
    const text = JSON.stringify(log.body.entries);
    for (const id of Object.values(ACCOUNTS).map((a) => a.actorId)) expect(text).not.toContain(id);
    expect(text).not.toMatch(/Planter|Reviewed on site/);
  });

  it('answers 405, 404, 429 and 503 with stable codes', async () => {
    expect((await call('PUT', '/audits', { token: 'tok-surveyor' })).statusCode).toBe(405);
    expect((await call('DELETE', '')).headers.allow).toBe('GET, POST');
    expect((await call('GET', '/unknown', { token: 'tok-surveyor' })).statusCode).toBe(404);
    expect((await call('GET', '/audits/aud-none', { token: 'tok-auditor' })).statusCode).toBe(404);
    const limited = make({ rateLimiter: createRateLimiter({ limit: 1, windowMs: 60000 }) });
    await call('GET', '', { h: limited });
    const r = await call('GET', '', { h: limited });
    expect(r.statusCode).toBe(429);
    expect(r.headers['retry-after']).toBeDefined();

    const db = new AuditFirestoreFixture();
    store = new FirestoreBuildingAuditStore(db);
    db.failNext = true;
    const failed = await call('POST', '/audits', { token: 'tok-surveyor', body: { auditId: 'aud-down', buildingId: 'BLD-DEMO-A1', standardKey: SYN_KEY } });
    expect(failed.statusCode).toBe(503);
    expect(failed.body).toEqual({ ok: false, code: 'storage_unavailable', error: 'storage_unavailable' });
    expect((await call('POST', '/audits', { token: 'tok-surveyor', body: { auditId: 'aud-down', buildingId: 'BLD-DEMO-A1', standardKey: SYN_KEY } })).statusCode).toBe(201);
  });
});

describe('defaultVerifyBuildingAuditActor (Clerk session + server metadata)', () => {
  const saved = process.env.CLERK_SECRET_KEY;
  const req = { headers: { authorization: 'Bearer synthetic-session-token' } };
  afterEach(() => {
    if (saved === undefined) delete process.env.CLERK_SECRET_KEY;
    else process.env.CLERK_SECRET_KEY = saved;
  });

  it('needs a bearer token and a configured secret', async () => {
    expect(await defaultVerifyBuildingAuditActor({ headers: {} })).toMatchObject({ ok: false, status: 401 });
    delete process.env.CLERK_SECRET_KEY;
    expect(await defaultVerifyBuildingAuditActor(req)).toMatchObject({ ok: false, status: 503, error: 'authentication_not_configured' });
  });

  it('takes role, jurisdiction and credential from publicMetadata, never from the request', async () => {
    process.env.CLERK_SECRET_KEY = 'sk_test_synthetic';
    clerk.verifyToken = async () => ({ sub: 'user_synthetic_1' });
    clerk.getUser = async () => ({ publicMetadata: { accessibilityAuditRole: 'auditor', jurisdiction: 'demo-ward-a', accessibilityAuditCredentialRef: 'REG-SYN-9' } });
    expect(await defaultVerifyBuildingAuditActor({ ...req, body: { role: 'coordinator' } }))
      .toEqual({ ok: true, actorId: 'user_synthetic_1', auditRole: 'auditor', jurisdiction: 'demo-ward-a', credentialRef: 'REG-SYN-9' });
    clerk.getUser = async () => ({ publicMetadata: { role: 'admin' } });
    expect(await defaultVerifyBuildingAuditActor(req)).toMatchObject({ auditRole: 'coordinator', jurisdiction: '*', credentialRef: null });
    clerk.verifyToken = async () => { throw new Error('expired'); };
    expect(await defaultVerifyBuildingAuditActor(req)).toMatchObject({ ok: false, status: 401, error: 'invalid_token' });
  });
});

describe('route registration in api/[...path].js', () => {
  // The full default export also runs the gateway and backpressure middleware, which
  // currently overflow the stack when a handler is reached in-process (the existing
  // public-toilets dispatcher test fails the same way on main). Routing is checked on the
  // dispatcher with the same request-security wrapper and without those two middlewares.
  const router = withRequestSecurity(createApiDispatcher({ gatewayMiddleware: null, backpressureMiddleware: null }), { allowMissingOrigin: true });

  it('serves the health check and routes sub-paths to the handler', async () => {
    const health = res();
    await router({ method: 'GET', url: '/api/building-accessibility-audits', headers: {}, query: { path: ['building-accessibility-audits'] } }, health);
    expect(health.statusCode).toBe(200);
    expect(health.body.service).toBe('building-accessibility-audits');
    const me = res();
    await router({ method: 'GET', url: '/api/building-accessibility-audits/me', headers: {}, query: { path: ['building-accessibility-audits', 'me'] } }, me);
    expect(me.statusCode).toBe(401);
  });

  it('keeps the CSRF and Origin protection for mutations', async () => {
    const forgedOrigin = {
      method: 'POST', url: '/api/building-accessibility-audits/audits', query: { path: ['building-accessibility-audits', 'audits'] },
      body: { auditId: 'aud-csrf', buildingId: 'BLD-DEMO-A1', standardKey: SYN_KEY }, headers: { origin: 'https://attacker.example', 'content-type': 'application/json' },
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

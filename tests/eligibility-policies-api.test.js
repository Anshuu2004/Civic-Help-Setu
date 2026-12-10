import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Clerk is mocked: these tests never reach a real Clerk instance.
const clerk = vi.hoisted(() => ({ verifyToken: vi.fn(), getUser: vi.fn() }));
vi.mock('@clerk/backend', async (importOriginal) => ({
  ...(await importOriginal()),
  verifyToken: clerk.verifyToken,
  createClerkClient: () => ({ users: { getUser: clerk.getUser } }),
}));

import apiRouter, { createApiDispatcher } from '../api/[...path].js';
import { withRequestSecurity } from '../api/_lib/requestSecurity.js';
import { withApiErrorContract } from '../api/_lib/errorContract.js';
import {
  SERVICE_NAME,
  createEligibilityPoliciesHandler,
  defaultVerifyEligibilityActor,
  pseudonymousActorRef,
  resolveActorSalt,
  resolveEligibilityPolicyRole,
  resolveEligibilityPolicyScope,
} from '../api/_lib/handlers/eligibility-policies.js';
import { createMemoryPolicyStore, resetDevelopmentEligibilityPolicyStoreForTests } from '../api/_lib/eligibilityPolicyStore.js';
import { KUSUM_OK, NOW, VISHWAKARMA_OK } from './helpers/eligibilityPolicyTestKit.js';

// Synthetic users. The ids look like Clerk ids so the tests can prove they are never stored.
const USERS = Object.freeze({
  author: { actorId: 'user_2TestAuthor', role: 'author', scope: '*' },
  approver: { actorId: 'user_2TestApprover', role: 'approver', scope: '*' },
  officerKa: { actorId: 'user_2TestOfficerKa', role: 'officer', scope: 'Karnataka' },
  officerKa2: { actorId: 'user_2TestOfficerKa2', role: 'officer', scope: 'karnataka' },
  officerMh: { actorId: 'user_2TestOfficerMh', role: 'officer', scope: 'Maharashtra' },
  citizen: { actorId: 'user_2TestCitizen', role: 'citizen', scope: '' },
  citizen2: { actorId: 'user_2TestCitizenTwo', role: 'citizen', scope: '' },
  sneaky: { actorId: 'user_2TestSneaky', role: 'superuser', scope: '*' },
});

const fakeVerifyActor = async (req) => {
  const user = USERS[req.headers?.['x-test-user']];
  return user ? { ok: true, ...user } : { ok: false, status: 401, code: 'unauthenticated', error: 'Sign in to continue.' };
};

const allowAll = { take: () => ({ allowed: true }) };
const denyAll = { take: () => ({ allowed: false, retryAfterSeconds: 7 }) };

function createRes() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    writableEnded: false,
    headersSent: false,
    setHeader(name, value) {
      this.headers[String(name).toLowerCase()] = value;
      return this;
    },
    getHeader(name) {
      return this.headers[String(name).toLowerCase()];
    },
    removeHeader(name) {
      delete this.headers[String(name).toLowerCase()];
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      this.writableEnded = true;
      return this;
    },
    end() {
      this.writableEnded = true;
      return this;
    },
  };
}

function makeHandler(overrides = {}) {
  const store = overrides.store || createMemoryPolicyStore();
  let t = NOW;
  const handler = createEligibilityPoliciesHandler({
    verifyActor: fakeVerifyActor,
    getStore: async () => store,
    rateLimiter: allowAll,
    checkLimiter: allowAll,
    writeLimiter: allowAll,
    now: () => (t += 1000),
    actorSalt: 'test-salt-0123456789',
    ...overrides,
  });
  return { handler, store };
}

async function call(handler, method, path, { user, body, headers = {} } = {}) {
  const req = {
    method,
    url: `/api/eligibility-policies${path}`,
    headers: { 'x-real-ip': '10.0.0.9', ...(user ? { 'x-test-user': user } : {}), ...headers },
    body,
    query: {},
  };
  const res = createRes();
  await handler(req, res);
  return res;
}

async function publishOfficial(handler) {
  const imported = await call(handler, 'POST', '/staff/policies/import-official', { user: 'author' });
  expect(imported.statusCode).toBe(200);
  for (const { service, version } of imported.body.created) {
    expect((await call(handler, 'POST', `/staff/policies/${service}/versions/${version}/submit`, { user: 'author' })).statusCode).toBe(200);
    const reviewed = await call(handler, 'POST', `/staff/policies/${service}/versions/${version}/review`, { user: 'approver', body: { decision: 'approve', reason: 'Checked each condition against its source.', sourcesChecked: true } });
    expect(reviewed.statusCode).toBe(200);
    expect((await call(handler, 'POST', `/staff/policies/${service}/versions/${version}/publish`, { user: 'approver' })).statusCode).toBe(200);
  }
  return imported.body.created;
}

async function everythingStored(store) {
  const metas = await store.listServiceMetas();
  const versions = (await Promise.all(metas.map((m) => store.listVersions(m.service)))).flat();
  const cases = await store.listCases({});
  const notifications = [
    ...(await store.listExpired({ kind: 'notifications', nowMs: Number.MAX_SAFE_INTEGER, limit: 5000 })),
  ];
  const audit = await store.listAudit({ limit: 10000 });
  return JSON.stringify({ metas, versions, cases, notifications, audit });
}

describe('public routes', () => {
  it('answers health, lists published rules and checks answers without storing them', async () => {
    const { handler, store } = makeHandler();
    const health = await call(handler, 'GET', '');
    expect(health.statusCode).toBe(200);
    expect(health.body).toMatchObject({ service: SERVICE_NAME, status: 'healthy', storage: { kind: 'memory', persistent: false } });
    expect(health.headers['cache-control']).toBe('no-store');

    expect((await call(handler, 'GET', '/policies')).body.policies).toEqual([]);
    await publishOfficial(handler);
    const list = await call(handler, 'GET', '/policies');
    expect(list.body.policies.map((p) => p.service).sort()).toEqual(['pm-kusum-component-b', 'pm-vishwakarma', 'sbm-urban-household-toilet']);
    const one = await call(handler, 'GET', '/policies/pm-vishwakarma');
    expect(one.body.policy.provenance.criteria['age-18-plus'].sourceUrl).toMatch(/^https:\/\/[^/]*gov\.in\//);
    expect((await call(handler, 'GET', '/policies/not-a-policy')).statusCode).toBe(404);

    const auditBefore = (await store.listAudit({ limit: 1000 })).length;
    const check = await call(handler, 'POST', '/check', { body: { service: 'pm-kusum-component-b', answers: KUSUM_OK, language: 'ta' } });
    expect(check.statusCode).toBe(200);
    expect(check.body).toMatchObject({ ok: true, stored: false, evaluation: { outcome: 'meets_criteria', requiresHumanDecision: true } });
    expect((await store.listAudit({ limit: 1000 })).length).toBe(auditBefore);

    const unknown = await call(handler, 'POST', '/check', { body: { service: 'pm-vishwakarma', answers: { age: 30 } } });
    expect(unknown.body.evaluation.outcome).toBe('needs_information');
    expect(unknown.body.evaluation.missingFields).toEqual(expect.arrayContaining(['trade', 'familyMemberRegistered']));
  });

  it('refuses personal data, bad bodies, oversize bodies and other methods', async () => {
    const { handler } = makeHandler();
    expect((await call(handler, 'POST', '/check', { body: { service: 'x', answers: { aadhaarNumber: '1' } } })).body.code).toBe('personal_data_rejected');
    expect((await call(handler, 'POST', '/check', { body: { service: 'x', phone: '1' } })).statusCode).toBe(400);
    expect((await call(handler, 'POST', '/check', { body: '[1,2]' })).body.code).toBe('invalid_body');
    expect((await call(handler, 'POST', '/check', { body: '{not json' })).body.code).toBe('invalid_body');
    expect((await call(handler, 'POST', '/check', { body: { service: 'x', answers: { note: 'x'.repeat(9000) } } })).statusCode).toBe(413);
    const put = await call(handler, 'PUT', '/check', { body: {} });
    expect(put.statusCode).toBe(405);
    expect(put.headers.allow).toBe('GET, POST');
    expect((await call(handler, 'GET', '/policies/..%2Fsecrets')).statusCode).toBe(404);
    expect((await call(handler, 'GET', '/a/b/c/d/e/f/g')).statusCode).toBe(404);
    expect((await call(handler, 'GET', '/no-such-route', { user: 'citizen' })).statusCode).toBe(404);
  });

  it('rate-limits per address and per person', async () => {
    const limited = makeHandler({ rateLimiter: denyAll }).handler;
    const res = await call(limited, 'GET', '/policies');
    expect(res.statusCode).toBe(429);
    expect(res.headers['retry-after']).toBe('7');
    expect((await call(makeHandler({ checkLimiter: denyAll }).handler, 'POST', '/check', { body: { service: 'x' } })).statusCode).toBe(429);
    const writes = makeHandler({ writeLimiter: denyAll }).handler;
    expect((await call(writes, 'GET', '/me', { user: 'citizen' })).statusCode).toBe(200);
    expect((await call(writes, 'POST', '/cases', { user: 'citizen', body: {} })).statusCode).toBe(429);
  });

  it('says so when storage is down and saves nothing', async () => {
    const { handler } = makeHandler({ getStore: async () => { throw new Error('no firestore'); } });
    const health = await call(handler, 'GET', '');
    expect(health.body).toMatchObject({ status: 'degraded', storage: { kind: 'unavailable' } });
    expect((await call(handler, 'GET', '/policies')).statusCode).toBe(503);
    expect((await call(handler, 'POST', '/cases', { user: 'citizen', body: { service: 'x' } })).body.code).toBe('storage_unavailable');
    const broken = createMemoryPolicyStore();
    broken.runTransaction = async () => { throw Object.assign(new Error('quota'), { code: 'storage_unavailable' }); };
    const h2 = makeHandler({ store: broken }).handler;
    expect((await call(h2, 'POST', '/staff/policies/import-official', { user: 'author' })).statusCode).toBe(503);
    broken.runTransaction = async () => { throw new Error('secret internal detail'); };
    const crash = await call(h2, 'POST', '/staff/policies/import-official', { user: 'author' });
    expect(crash.statusCode).toBe(500);
    expect(JSON.stringify(crash.body)).not.toContain('secret internal detail');
  });
});

describe('sign-in, roles and areas', () => {
  it('needs sign-in and a pseudonym salt for every non-public route', async () => {
    const { handler } = makeHandler();
    expect((await call(handler, 'GET', '/me')).statusCode).toBe(401);
    expect((await call(handler, 'POST', '/cases', { body: {} })).statusCode).toBe(401);
    const noSalt = makeHandler({ actorSalt: null }).handler;
    const res = await call(noSalt, 'GET', '/me', { user: 'citizen' });
    expect(res.statusCode).toBe(503);
    expect(res.body.code).toBe('pseudonym_salt_missing');
    expect(resolveActorSalt({ NODE_ENV: 'production' })).toBeNull();
    expect(resolveActorSalt({ VERCEL_ENV: 'preview', ELIGIBILITY_POLICY_ACTOR_SALT: 'too-short' })).toBeNull();
    expect(resolveActorSalt({ VERCEL_ENV: 'production', ELIGIBILITY_POLICY_ACTOR_SALT: 'a-long-enough-salt-value' })).toBe('a-long-enough-salt-value');
    expect(resolveActorSalt({ NODE_ENV: 'development' })).toBeTruthy();
    const deployed = makeHandler({ actorSalt: undefined, env: { NODE_ENV: 'production' } }).handler;
    expect((await call(deployed, 'GET', '/cases', { user: 'citizen' })).statusCode).toBe(503);
  });

  it('keeps staff routes to staff roles and areas', async () => {
    const { handler } = makeHandler();
    expect((await call(handler, 'GET', '/staff/policies', { user: 'citizen' })).statusCode).toBe(403);
    expect((await call(handler, 'GET', '/staff/policies', { user: 'sneaky' })).statusCode).toBe(403);
    expect((await call(handler, 'POST', '/staff/policies/import-official', { user: 'officerKa' })).statusCode).toBe(403);
    expect((await call(handler, 'GET', '/staff/audit', { user: 'author' })).statusCode).toBe(403);
    expect((await call(handler, 'POST', '/staff/retention/run', { user: 'officerKa' })).statusCode).toBe(403);
    const me = await call(handler, 'GET', '/me', { user: 'officerKa2' });
    expect(me.body).toMatchObject({ role: 'officer', scope: 'Karnataka', staff: true });
    expect((await call(handler, 'GET', '/me', { user: 'sneaky' })).body).toMatchObject({ role: 'citizen', scope: '', staff: false });
  });

  it('reads the role and area from Clerk public metadata only', () => {
    expect(resolveEligibilityPolicyRole({ eligibilityPolicyRole: 'Officer' })).toBe('officer');
    expect(resolveEligibilityPolicyRole({ eligibilityPolicyRole: 'root' })).toBe('citizen');
    expect(resolveEligibilityPolicyRole({ role: 'admin' })).toBe('approver');
    expect(resolveEligibilityPolicyRole(undefined)).toBe('citizen');
    expect(resolveEligibilityPolicyScope({ eligibilityPolicyJurisdiction: 'tamil nadu' })).toBe('Tamil Nadu');
    expect(resolveEligibilityPolicyScope({ jurisdiction: 'Kerala' })).toBe('Kerala');
    expect(resolveEligibilityPolicyScope({ jurisdiction: 'Narnia' })).toBe('');
    expect(resolveEligibilityPolicyScope({ role: 'admin' })).toBe('*');
    expect(pseudonymousActorRef('user_1', 'salt-a-0123456789')).toMatch(/^act-[0-9a-f]{24}$/);
    expect(pseudonymousActorRef('user_1', 'salt-a-0123456789')).not.toBe(pseudonymousActorRef('user_1', 'salt-b-0123456789'));
  });

  describe('default Clerk verification (Clerk mocked)', () => {
    beforeEach(() => {
      clerk.verifyToken.mockReset();
      clerk.getUser.mockReset();
    });
    afterEach(() => vi.unstubAllEnvs());

    it('needs a bearer token and a configured Clerk key', async () => {
      expect(await defaultVerifyEligibilityActor({ headers: {} })).toMatchObject({ ok: false, status: 401 });
      vi.stubEnv('CLERK_SECRET_KEY', '');
      expect(await defaultVerifyEligibilityActor({ headers: { authorization: 'Bearer abcdefghijklmnop' } })).toMatchObject({ ok: false, status: 503, code: 'auth_unavailable' });
    });

    it('takes the role and area from the verified user', async () => {
      vi.stubEnv('CLERK_SECRET_KEY', 'sk_test_synthetic');
      clerk.verifyToken.mockResolvedValue({ sub: 'user_2Verified' });
      clerk.getUser.mockResolvedValue({ publicMetadata: { eligibilityPolicyRole: 'officer', eligibilityPolicyJurisdiction: 'karnataka' } });
      expect(await defaultVerifyEligibilityActor({ headers: { Authorization: 'Bearer abcdefghijklmnop' } })).toEqual({ ok: true, actorId: 'user_2Verified', role: 'officer', scope: 'Karnataka' });
      clerk.verifyToken.mockRejectedValue(new Error('expired'));
      expect(await defaultVerifyEligibilityActor({ headers: { authorization: 'Bearer abcdefghijklmnop' } })).toMatchObject({ ok: false, status: 401 });
      clerk.verifyToken.mockResolvedValue({});
      expect(await defaultVerifyEligibilityActor({ headers: { authorization: 'Bearer abcdefghijklmnop' } })).toMatchObject({ ok: false, status: 401 });
    });
  });
});

describe('the whole flow over HTTP', () => {
  it('drafts, reviews and publishes; a citizen asks; an officer decides; a second officer hears the appeal', async () => {
    const { handler, store } = makeHandler();
    await publishOfficial(handler);

    // Author and approver must differ.
    const copy = await call(handler, 'POST', '/staff/policies/pm-kusum-component-b/versions', { user: 'author', body: { copyFrom: 1 } });
    expect(copy.statusCode).toBe(201);
    expect(copy.body.version).toMatchObject({ version: 2, status: 'draft' });
    const pkg = copy.body.version.package;
    pkg.ruleSet.effectiveFrom = '2026-12-31';
    const edited = await call(handler, 'POST', '/staff/policies/pm-kusum-component-b/versions/2', { user: 'author', body: { package: pkg, expectedUpdatedAtMs: copy.body.version.updatedAtMs } });
    expect(edited.statusCode).toBe(200);
    expect((await call(handler, 'POST', '/staff/policies/pm-kusum-component-b/versions/2/submit', { user: 'author' })).statusCode).toBe(200);
    const sim = await call(handler, 'GET', '/staff/policies/pm-kusum-component-b/versions/2/simulation', { user: 'approver' });
    expect(sim.body.simulation.mismatches).toEqual([]);
    const noCheck = await call(handler, 'POST', '/staff/policies/pm-kusum-component-b/versions/2/review', { user: 'approver', body: { decision: 'approve', reason: 'Looks right to me today.' } });
    expect(noCheck.statusCode).toBe(409);
    expect(noCheck.body.code).toBe('sources_not_checked');
    const withdrawn = await call(handler, 'POST', '/staff/policies/pm-kusum-component-b/versions/1/withdraw', { user: 'approver', body: { reason: 'Superseded by the next draft.' } });
    expect(withdrawn.body.version.status).toBe('withdrawn');
    const rollback = await call(handler, 'POST', '/staff/policies/pm-kusum-component-b/rollback', { user: 'approver', body: { toVersion: 1, effectiveFrom: '2026-12-10', reason: 'Bring version 1 back for now.' } });
    expect(rollback.statusCode).toBe(201);
    expect(rollback.body.version).toMatchObject({ version: 3, published: true, rollbackOf: 1 });

    // Citizen request: rule fields only, advice is not a decision.
    const body = { service: 'pm-vishwakarma', state: 'Karnataka', answers: { ...VISHWAKARMA_OK, trade: 'unknown' }, evidence: ['ration_card'], language: 'hi', requestId: 'req-abc-123' };
    const created = await call(handler, 'POST', '/cases', { user: 'citizen', body });
    expect(created.statusCode).toBe(201);
    const caseId = created.body.case.caseId;
    expect(created.body.case.latest).toMatchObject({ outcome: 'needs_information', missingFields: ['trade'] });
    expect((await call(handler, 'POST', '/cases', { user: 'citizen', body })).statusCode).toBe(200);
    expect((await call(handler, 'GET', `/cases/${caseId}`, { user: 'citizen2' })).statusCode).toBe(403);
    expect((await call(handler, 'GET', '/cases', { user: 'citizen' })).body.cases).toHaveLength(1);

    expect((await call(handler, 'GET', '/staff/cases', { user: 'officerMh' })).body.cases).toEqual([]);
    expect((await call(handler, 'POST', `/staff/cases/${caseId}/decision`, { user: 'officerMh', body: { decision: 'approved', reason: 'Not my area at all.' } })).statusCode).toBe(403);
    const queue = await call(handler, 'GET', '/staff/cases?status=awaiting_decision', { user: 'officerKa' });
    expect(queue.body.cases.map((x) => x.caseId)).toEqual([caseId]);
    const more = await call(handler, 'POST', `/staff/cases/${caseId}/decision`, { user: 'officerKa', body: { decision: 'more_information', reason: 'Please tell us your trade.' } });
    expect(more.body.case.status).toBe('more_information');
    const fixed = await call(handler, 'POST', `/cases/${caseId}/correction`, { user: 'citizen', body: { answers: VISHWAKARMA_OK, evidence: ['ration_card', 'aadhaar_card'] } });
    expect(fixed.body.case.latest.outcome).toBe('meets_criteria');
    const denied = await call(handler, 'POST', `/staff/cases/${caseId}/decision`, { user: 'officerKa', body: { decision: 'denied', reason: 'Trade could not be confirmed locally.' } });
    expect(denied.body.case.decision).toMatchObject({ decision: 'denied', adviceOutcome: 'meets_criteria' });
    const appeal = await call(handler, 'POST', `/cases/${caseId}/appeal`, { user: 'citizen', body: { reason: 'The ward office knows my workshop.' } });
    expect(appeal.body.case.status).toBe('appealed');
    expect((await call(handler, 'POST', `/staff/cases/${caseId}/appeal-resolution`, { user: 'officerKa', body: { outcome: 'upheld', reason: 'My decision stands as made.' } })).statusCode).toBe(403);
    const resolved = await call(handler, 'POST', `/staff/cases/${caseId}/appeal-resolution`, { user: 'officerKa2', body: { outcome: 'overturned', reason: 'Ward office confirmed the workshop.' } });
    expect(resolved.body.case.appeal.status).toBe('overturned');

    const notes = await call(handler, 'GET', '/notifications', { user: 'citizen' });
    expect(notes.body.notifications.map((n) => n.type)).toEqual(expect.arrayContaining(['more_information_requested', 'decision_recorded', 'appeal_resolved']));
    const read = await call(handler, 'POST', `/notifications/${notes.body.notifications[0].id}/read`, { user: 'citizen' });
    expect(read.body).toMatchObject({ read: true });

    const audit = await call(handler, 'GET', '/staff/audit?limit=500', { user: 'approver' });
    expect(audit.body.verification.ok).toBe(true);
    expect((await call(handler, 'POST', '/staff/retention/run', { user: 'approver' })).body).toMatchObject({ deletedCases: 0 });

    const stored = await everythingStored(store);
    for (const user of Object.values(USERS)) expect(stored).not.toContain(user.actorId);
    expect(stored).toContain(pseudonymousActorRef(USERS.citizen.actorId, 'test-salt-0123456789'));

    const removed = await call(handler, 'POST', `/cases/${caseId}/delete`, { user: 'citizen' });
    expect(removed.body).toMatchObject({ deleted: false, minimised: true });
  });

  it('accepts a full rule package from an author but still validates it', async () => {
    const { handler } = makeHandler();
    const bad = await call(handler, 'POST', '/staff/policies/new-thing/versions', { user: 'author', body: { package: { ruleSet: { service: 'new-thing' }, provenance: {} } } });
    expect(bad.statusCode).toBe(400);
    expect(Array.isArray(bad.body.details)).toBe(true);
    const huge = await call(handler, 'POST', '/staff/policies/new-thing/versions', { user: 'author', body: { package: { pad: 'x'.repeat(71000) } } });
    expect(huge.statusCode).toBe(413);
  });
});

/**
 * Through the dispatcher. On main, the full default export overflows the stack on any
 * route that reaches a handler: the gateway and backpressure middlewares wrap
 * res.status / res.json, and the error-contract Proxy and those wrappers call each other.
 * The same failure breaks tests/public-toilets.test.js on main; it is not part of this
 * change. So the routing tests build the same stack (request security, error contract,
 * dispatcher, idempotency layer) with those two middlewares switched off. The
 * forged-origin test uses the real export, because the origin check answers first.
 */
function securedDispatcher(extraHandlers = {}) {
  return withApiErrorContract(withRequestSecurity(createApiDispatcher({ gatewayMiddleware: null, backpressureMiddleware: null, extraHandlers }), { allowMissingOrigin: true }));
}

describe('eligibility policies through api/[...path].js', () => {
  beforeEach(() => resetDevelopmentEligibilityPolicyStoreForTests());

  it('is registered with its sub-paths: public reads, protected everything else', async () => {
    const router = securedDispatcher();
    const send = async (method, rest, body) => {
      const res = createRes();
      await router({ method, url: `/api/eligibility-policies/${rest.join('/')}`, headers: {}, body, query: { path: ['eligibility-policies', ...rest] } }, res);
      return res;
    };
    const health = await send('GET', []);
    expect(health.statusCode).toBe(200);
    expect(health.body).toMatchObject({ service: SERVICE_NAME, storage: { kind: 'memory' } });
    expect((await send('GET', ['policies'])).statusCode).toBe(200);
    expect((await send('GET', ['me'])).statusCode).toBe(401);
    expect((await send('POST', ['staff', 'cases', 'case-1', 'decision'], { decision: 'approved' })).statusCode).toBe(401);
  });

  it('rejects a write from a forged origin before the handler runs', async () => {
    const forged = (rest) => ({
      method: 'POST',
      url: `/api/eligibility-policies/${rest.join('/')}`,
      headers: { origin: 'https://attacker.example', host: 'civic.example.org', 'x-forwarded-proto': 'https', authorization: 'Bearer abcdefghijklmnop' },
      body: { decision: 'approved', reason: 'Forged request from elsewhere.' },
      query: { path: ['eligibility-policies', ...rest] },
    });
    const res = createRes();
    await apiRouter(forged(['staff', 'cases', 'case-1', 'decision']), res);
    expect(res.statusCode).toBe(403);

    const spy = vi.fn(async (req, r) => r.status(200).json({ ok: true }));
    const res2 = createRes();
    await securedDispatcher({ 'eligibility-policies': spy })(forged(['cases']), res2);
    expect(res2.statusCode).toBe(403);
    expect(spy).not.toHaveBeenCalled();
  });

  it('works end to end through the dispatcher with the shared error contract', async () => {
    const { handler } = makeHandler();
    const router = securedDispatcher({ 'eligibility-policies': handler });
    const send = async (method, rest, { user, body } = {}) => {
      const res = createRes();
      await router({ method, url: `/api/eligibility-policies/${rest.join('/')}`, headers: { 'x-test-user': user }, body, query: { path: ['eligibility-policies', ...rest] } }, res);
      return res;
    };
    const imported = await send('POST', ['staff', 'policies', 'import-official'], { user: 'author' });
    expect(imported.statusCode).toBe(200);
    await send('POST', ['staff', 'policies', 'pm-vishwakarma', 'versions', '1', 'submit'], { user: 'author' });
    const own = await send('POST', ['staff', 'policies', 'pm-vishwakarma', 'versions', '1', 'review'], { user: 'author', body: { decision: 'approve', reason: 'Approving my own draft.', sourcesChecked: true } });
    expect(own.statusCode).toBe(403);
    expect(own.body).toMatchObject({ ok: false, code: 'FORBIDDEN' });
    const ok = await send('POST', ['staff', 'policies', 'pm-vishwakarma', 'versions', '1', 'review'], { user: 'approver', body: { decision: 'approve', reason: 'Checked every clause against the guideline.', sourcesChecked: true } });
    expect(ok.statusCode).toBe(200);
    expect(ok.body.version.status).toBe('approved');
  });
});

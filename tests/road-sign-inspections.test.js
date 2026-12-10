import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import apiRouter, { createApiDispatcher } from '../api/[...path].js';
import { withRequestSecurity } from '../api/_lib/requestSecurity.js';
import { withApiErrorContract } from '../api/_lib/errorContract.js';
import {
  SERVICE_NAME,
  createRoadSignInspectionHandler,
  defaultVerifyRoadSignActor,
  pseudonymousActorRef,
  resolveRoadSignJurisdiction,
  resolveRoadSignStaffRole,
} from '../api/_lib/handlers/road-sign-inspections.js';
import { MemoryRoadSignInspectionStore } from '../src/services/roadSignInspectionMemoryStore.js';
import { resetRoadSignInspectionStoreForTests } from '../api/_lib/roadSignInspectionStore.js';

const SCHOOL_SIGN = 'RS-KA-BLR-NH44-KM14-02';

// Synthetic test users. The ids look like Clerk ids so the test can prove they are never stored.
const USERS = Object.freeze({
  inspectorA: { actorId: 'user_2TestInspectorA', role: 'inspector', jurisdiction: 'IN-KA' },
  inspectorB: { actorId: 'user_2TestInspectorB', role: 'inspector', jurisdiction: 'IN-KA' },
  supervisorKA: { actorId: 'user_2TestSupervisorKA', role: 'supervisor', jurisdiction: 'IN-KA' },
  supervisorKA2: { actorId: 'user_2TestSupervisorKA2', role: 'supervisor', jurisdiction: 'IN-KA' },
  supervisorMH: { actorId: 'user_2TestSupervisorMH', role: 'supervisor', jurisdiction: 'IN-MH' },
  citizen: { actorId: 'user_2TestCitizen', role: 'citizen', jurisdiction: 'IN-KA' },
  noArea: { actorId: 'user_2TestNoArea', role: 'inspector', jurisdiction: '' },
});

const fakeVerifyActor = async (req) => {
  const user = USERS[req.headers?.['x-test-user']];
  return user ? { ok: true, ...user } : { ok: false, status: 401, code: 'unauthenticated', error: 'Authentication required.' };
};

const allowAll = { take: () => ({ allowed: true }) };

function createRes() {
  const res = {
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
  return res;
}

function makeHandler(overrides = {}) {
  const store = overrides.store || new MemoryRoadSignInspectionStore();
  let ms = Date.parse('2026-12-01T10:00:00.000Z');
  const handler = createRoadSignInspectionHandler({
    verifyActor: fakeVerifyActor,
    getStore: async () => store,
    rateLimiter: allowAll,
    writeLimiter: allowAll,
    clock: () => {
      ms += 1000;
      return new Date(ms).toISOString();
    },
    actorSalt: 'test-salt',
    ...overrides,
  });
  return { handler, store };
}

async function call(handler, method, path, { user, body, headers = {} } = {}) {
  const req = {
    method,
    url: `/api/road-sign-inspections${path}`,
    headers: { 'x-real-ip': '10.0.0.7', ...(user ? { 'x-test-user': user } : {}), ...headers },
    body,
    query: {},
  };
  const res = createRes();
  await handler(req, res);
  return res;
}

const inspection = (overrides = {}) => ({
  assetId: SCHOOL_SIGN,
  condition: 'damaged',
  faceCondition: 'faded',
  damageType: 'bent',
  obstructionPercent: 0,
  tiltDeg: 25,
  observedAt: '2026-12-01T09:30:00.000Z',
  note: 'Sign bent towards the road edge',
  ...overrides,
});

async function dump(store) {
  const out = {};
  for (const c of ['reports', 'tasks', 'changes', 'assets', 'notifications']) out[c] = (await store.list(c, { limit: 100 })).items;
  return JSON.stringify(out);
}

describe('road-sign inspections API: access control', () => {
  it('answers health without signing in', async () => {
    const { handler } = makeHandler();
    const res = await call(handler, 'GET', '');
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ service: SERVICE_NAME, status: 'healthy', storage: { kind: 'memory', persistent: false }, inventory: { synthetic: true } });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('needs a signed-in person for everything else', async () => {
    const { handler } = makeHandler();
    for (const [method, path] of [['GET', '/summary'], ['GET', '/reports'], ['POST', '/reports'], ['POST', '/inventory-changes']]) {
      const res = await call(handler, method, path, { body: inspection() });
      expect(res.statusCode).toBe(401);
      expect(res.body.code).toBe('unauthenticated');
    }
  });

  it('refuses citizens and staff without an area', async () => {
    const { handler, store } = makeHandler();
    const citizen = await call(handler, 'POST', '/reports', { user: 'citizen', body: inspection() });
    expect(citizen.statusCode).toBe(403);
    expect(citizen.body.code).toBe('forbidden');
    const noArea = await call(handler, 'GET', '/summary', { user: 'noArea' });
    expect(noArea.statusCode).toBe(403);
    expect((await store.list('reports')).items).toEqual([]);
  });

  it('keeps each area to its own records', async () => {
    const { handler } = makeHandler();
    const sent = await call(handler, 'POST', '/reports', { user: 'inspectorA', body: inspection() });
    const id = sent.body.report.id;
    const read = await call(handler, 'GET', `/reports/${id}`, { user: 'supervisorMH' });
    expect(read.statusCode).toBe(403);
    expect(read.body.code).toBe('jurisdiction_forbidden');
    const decide = await call(handler, 'POST', `/reports/${id}/review`, { user: 'supervisorMH', body: { decision: 'approve', note: 'Outside my area', expectedRevision: 1 } });
    expect(decide.statusCode).toBe(403);
    const list = await call(handler, 'GET', '/reports', { user: 'supervisorMH' });
    expect(list.body.items).toEqual([]);
    const otherArea = await call(handler, 'POST', '/reports', { user: 'inspectorA', body: inspection({ assetId: 'RS-MH-MUM-WEH-GOREGAON-01' }) });
    expect(otherArea.statusCode).toBe(403);
  });
});

describe('road-sign inspections API: input and privacy', () => {
  it('returns field errors for invalid input and stores nothing', async () => {
    const { handler, store } = makeHandler();
    const res = await call(handler, 'POST', '/reports', { user: 'inspectorA', body: inspection({ condition: 'shiny', observedAt: 'yesterday' }) });
    expect(res.statusCode).toBe(400);
    expect(res.body.code).toBe('invalid_input');
    expect(res.body.details).toEqual(expect.arrayContaining([{ field: 'condition', code: 'invalid_choice' }, { field: 'observedAt', code: 'invalid_format' }]));
    expect((await store.list('reports')).items).toEqual([]);
  });

  it('refuses personal-data fields and personal details in text without echoing them', async () => {
    const { handler, store } = makeHandler();
    const field = await call(handler, 'POST', '/reports', { user: 'inspectorA', body: inspection({ photo: 'data:image/jpeg;base64,AAAA', ownerPhone: '9876543210' }) });
    expect(field.statusCode).toBe(400);
    expect(field.body.details).toEqual(expect.arrayContaining([{ field: 'photo', code: 'personal_data_field' }, { field: 'ownerPhone', code: 'personal_data_field' }]));
    const text = await call(handler, 'POST', '/reports', { user: 'inspectorA', body: inspection({ note: 'Owner phone 9876543210, car KA 05 MN 4321' }) });
    expect(text.statusCode).toBe(400);
    expect(text.body.details[0]).toMatchObject({ field: 'note', code: 'personal_data' });
    expect(JSON.stringify([field.body, text.body])).not.toMatch(/9876543210|KA 05 MN 4321|base64/);
    expect((await store.list('reports')).items).toEqual([]);
  });

  it('refuses bodies that are not JSON objects or are too large', async () => {
    const { handler } = makeHandler();
    expect((await call(handler, 'POST', '/reports', { user: 'inspectorA', body: '[1,2]' })).statusCode).toBe(400);
    expect((await call(handler, 'POST', '/reports', { user: 'inspectorA', body: '{oops' })).body.code).toBe('invalid_body');
    const big = await call(handler, 'POST', '/reports', { user: 'inspectorA', body: inspection({ note: 'x'.repeat(20000) }) });
    expect(big.statusCode).toBe(413);
  });

  it('answers 405, 404 and 429 where it should', async () => {
    const { handler } = makeHandler();
    const put = await call(handler, 'PUT', '/reports', { user: 'inspectorA', body: {} });
    expect(put.statusCode).toBe(405);
    expect(put.headers.allow).toBe('GET, POST');
    expect((await call(handler, 'GET', '/nothing-here', { user: 'inspectorA' })).statusCode).toBe(404);
    expect((await call(handler, 'GET', '/reports/bad%20id!', { user: 'inspectorA' })).statusCode).toBe(404);
    expect((await call(handler, 'GET', '/reports/rsi-unknown', { user: 'inspectorA' })).statusCode).toBe(404);

    const limited = makeHandler({ writeLimiter: { take: () => ({ allowed: false, retryAfterSeconds: 30 }) } }).handler;
    const res = await call(limited, 'POST', '/reports', { user: 'inspectorA', body: inspection() });
    expect(res.statusCode).toBe(429);
    expect(res.headers['retry-after']).toBe('30');
    const ipLimited = makeHandler({ rateLimiter: { take: () => ({ allowed: false, retryAfterSeconds: 60 }) } }).handler;
    expect((await call(ipLimited, 'GET', '', {})).statusCode).toBe(429);
  });

  it('hides internal errors', async () => {
    const store = new MemoryRoadSignInspectionStore();
    store.list = async () => {
      throw new Error('db password=hunter2 at 10.1.2.3');
    };
    const { handler } = makeHandler({ store });
    const res = await call(handler, 'GET', '/reports', { user: 'supervisorKA' });
    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Internal error. Nothing was changed.', code: 'internal_error' });
  });

  it('keeps health up and refuses work when storage is unavailable', async () => {
    const { handler } = makeHandler({
      getStore: async () => {
        throw Object.assign(new Error('Firestore is not configured'), { code: 'storage_unavailable' });
      },
    });
    const health = await call(handler, 'GET', '');
    expect(health.body).toMatchObject({ status: 'degraded', storage: { kind: 'unavailable', persistent: false } });
    const res = await call(handler, 'POST', '/reports', { user: 'inspectorA', body: inspection() });
    expect(res.statusCode).toBe(503);
    expect(res.body.code).toBe('storage_unavailable');
  });
});

describe('road-sign inspections API: workflow over HTTP', () => {
  it('records, reviews, assigns and changes the inventory with human approval, storing only pseudonymous references', async () => {
    const { handler, store } = makeHandler();

    const sent = await call(handler, 'POST', '/reports', { user: 'inspectorA', body: inspection({ clientRequestId: 'req_http_0001' }) });
    expect(sent.statusCode).toBe(201);
    expect(sent.body.report).toMatchObject({ status: 'pending_review', priorityBand: 'P1', zone: 'school_zone' });
    const repeat = await call(handler, 'POST', '/reports', { user: 'inspectorA', body: inspection({ clientRequestId: 'req_http_0001' }) });
    expect(repeat.statusCode).toBe(200);
    expect(repeat.body.duplicate).toBe(true);
    const id = sent.body.report.id;

    const own = await call(handler, 'POST', `/reports/${id}/review`, { user: 'inspectorA', body: { decision: 'approve', note: 'My own report', expectedRevision: 1 } });
    expect(own.statusCode).toBe(403);
    expect(own.body.code).toBe('four_eyes');

    const approved = await call(handler, 'POST', `/reports/${id}/review`, { user: 'supervisorKA', body: { decision: 'approve', note: 'Damage is clear from the record', expectedRevision: 1 } });
    expect(approved.statusCode).toBe(200);
    const task = approved.body.task;
    expect(task).toMatchObject({ status: 'open', action: 'inspect_on_site', priorityBand: 'P1' });

    const conflict = await call(handler, 'POST', `/reports/${id}/review`, { user: 'supervisorKA2', body: { decision: 'reject', note: 'Second decision', expectedRevision: 1 } });
    expect(conflict.statusCode).toBe(409);

    const tasks = await call(handler, 'GET', '/tasks?status=open', { user: 'inspectorB' });
    expect(tasks.body.items.map((t) => t.id)).toEqual([task.id]);
    const started = await call(handler, 'POST', `/tasks/${task.id}/status`, { user: 'inspectorB', body: { status: 'in_progress', expectedVersion: 1 } });
    expect(started.statusCode).toBe(200);
    const done = await call(handler, 'POST', `/tasks/${task.id}/status`, { user: 'inspectorB', body: { status: 'completed', outcome: 'confirmed_missing', note: 'Only the post remains', expectedVersion: 2 } });
    expect(done.body.suggestedChange).toMatchObject({ type: 'set_status', assetId: SCHOOL_SIGN });

    const proposed = await call(handler, 'POST', '/inventory-changes', { user: 'inspectorB', body: { ...done.body.suggestedChange, reason: 'Confirmed missing on site' } });
    expect(proposed.statusCode).toBe(201);
    const changeId = proposed.body.change.id;
    const byInspector = await call(handler, 'POST', `/inventory-changes/${changeId}/review`, { user: 'inspectorA', body: { decision: 'approve', note: 'Inspector approving', expectedVersion: 1 } });
    expect(byInspector.statusCode).toBe(403);
    const ok = await call(handler, 'POST', `/inventory-changes/${changeId}/review`, { user: 'supervisorKA', body: { decision: 'approve', note: 'Matches the task outcome', expectedVersion: 1 } });
    expect(ok.body.change.status).toBe('approved');

    const inventory = await call(handler, 'GET', '/inventory?segmentId=seg-ka-blr-nh44-01', { user: 'inspectorA' });
    expect(inventory.body.items).toHaveLength(5);
    expect(inventory.body.items.find((a) => a.assetId === SCHOOL_SIGN).status).toBe('missing');

    const match = await call(handler, 'GET', '/inventory/match?lat=13.03742&lng=77.59766&signClass=school_zone', { user: 'inspectorA' });
    expect(match.body.state).toBe('matched');

    const notes = await call(handler, 'GET', '/notifications', { user: 'inspectorA' });
    expect(notes.body.items.map((n) => n.type)).toContain('report_approved');
    const read = await call(handler, 'POST', `/notifications/${notes.body.items[0].id}/read`, { user: 'inspectorA', body: {} });
    expect(read.body.notification.read).toBe(true);

    const summary = await call(handler, 'GET', '/summary', { user: 'supervisorKA' });
    expect(summary.body).toMatchObject({ actor: { role: 'supervisor', jurisdiction: 'IN-KA' }, tasks: { completed: 1 } });
    expect(summary.body.actor.ref).toBe(pseudonymousActorRef(USERS.supervisorKA.actorId, 'test-salt'));

    const full = await call(handler, 'GET', `/reports/${id}`, { user: 'supervisorKA' });
    expect(full.body.report.auditCheck.ok).toBe(true);
    expect(full.body.report.payloadHash).toBeUndefined();

    // Nothing stored or returned contains the sign-in ids or the caller's address.
    const stored = await dump(store);
    expect(stored).not.toMatch(/user_2Test/);
    expect(stored).not.toContain('10.0.0.7');
    expect(JSON.stringify([sent.body, approved.body, done.body, ok.body, notes.body, summary.body, full.body])).not.toMatch(/user_2Test/);
  });
});

describe('road-sign inspections API: role and identity helpers', () => {
  it('takes the role and area only from Clerk public metadata', () => {
    expect(resolveRoadSignStaffRole({ role: 'admin' })).toBe('supervisor');
    expect(resolveRoadSignStaffRole({ roadSignRole: 'Inspector' })).toBe('inspector');
    expect(resolveRoadSignStaffRole({ roadSignRole: 'root' })).toBe('citizen');
    expect(resolveRoadSignStaffRole(undefined)).toBe('citizen');
    expect(resolveRoadSignJurisdiction({ jurisdiction: ' IN-KA ' })).toBe('IN-KA');
    expect(resolveRoadSignJurisdiction({ role: 'admin' })).toBe('*');
    expect(resolveRoadSignJurisdiction({ roadSignRole: 'inspector' })).toBe('');
  });

  it('derives a stable reference that does not contain the user id', () => {
    const a = pseudonymousActorRef('user_2Abc', 'salt-1');
    expect(a).toMatch(/^act-[0-9a-f]{24}$/);
    expect(a).toBe(pseudonymousActorRef('user_2Abc', 'salt-1'));
    expect(a).not.toBe(pseudonymousActorRef('user_2Abc', 'salt-2'));
  });

  describe('default Clerk verification', () => {
    beforeEach(() => vi.stubEnv('CLERK_SECRET_KEY', ''));
    afterEach(() => vi.unstubAllEnvs());

    it('needs a bearer token and a configured Clerk key', async () => {
      expect(await defaultVerifyRoadSignActor({ headers: {} })).toMatchObject({ ok: false, status: 401 });
      expect(await defaultVerifyRoadSignActor({ headers: { authorization: 'Bearer abcdefghijklmnop' } })).toMatchObject({ ok: false, status: 503, code: 'auth_unavailable' });
    });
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

describe('road-sign inspections through api/[...path].js', () => {
  beforeEach(() => resetRoadSignInspectionStoreForTests());

  it('is registered with its sub-paths: public health, protected everything else', async () => {
    const router = securedDispatcher();
    const health = createRes();
    await router({ method: 'GET', url: '/api/road-sign-inspections', headers: {}, query: { path: ['road-sign-inspections'] } }, health);
    expect(health.statusCode).toBe(200);
    expect(health.body).toMatchObject({ service: SERVICE_NAME, status: 'healthy', storage: { kind: 'memory', persistent: false } });

    const summary = createRes();
    await router({ method: 'GET', url: '/api/road-sign-inspections/summary', headers: {}, query: { path: ['road-sign-inspections', 'summary'] } }, summary);
    expect(summary.statusCode).toBe(401);

    const review = createRes();
    await router(
      { method: 'POST', url: '/api/road-sign-inspections/reports/rsi-1/review', headers: {}, body: {}, query: { path: ['road-sign-inspections', 'reports', 'rsi-1', 'review'] } },
      review,
    );
    expect(review.statusCode).toBe(401);
  });

  it('rejects a write from a forged origin before the handler runs', async () => {
    const forged = (rest) => ({
      method: 'POST',
      url: `/api/road-sign-inspections/${rest.join('/')}`,
      headers: { origin: 'https://attacker.example', host: 'civic.example.org', 'x-forwarded-proto': 'https', authorization: 'Bearer abcdefghijklmnop', 'x-test-user': 'supervisorKA' },
      body: inspection(),
      query: { path: ['road-sign-inspections', ...rest] },
    });

    // The real entry point: the handler would answer 401 or 503 here, so 403 comes from the origin check.
    const res = createRes();
    await apiRouter(forged(['reports']), res);
    expect(res.statusCode).toBe(403);

    // Same wrapping, with a handler that records whether it ran.
    const spy = vi.fn(async (req, r) => r.status(201).json({ ok: true }));
    const res2 = createRes();
    await securedDispatcher({ 'road-sign-inspections': spy })(forged(['reports']), res2);
    expect(res2.statusCode).toBe(403);
    expect(spy).not.toHaveBeenCalled();
  });

  it('works end to end through the dispatcher with the shared error contract', async () => {
    const store = new MemoryRoadSignInspectionStore();
    const handler = createRoadSignInspectionHandler({ verifyActor: fakeVerifyActor, getStore: async () => store, rateLimiter: allowAll, writeLimiter: allowAll, actorSalt: 'test-salt' });
    const router = securedDispatcher({ 'road-sign-inspections': handler });
    const send = async (method, rest, { user, body } = {}) => {
      const res = createRes();
      await router({ method, url: `/api/road-sign-inspections/${rest.join('/')}`, headers: { 'x-test-user': user }, body, query: { path: ['road-sign-inspections', ...rest] } }, res);
      return res;
    };
    const created = await send('POST', ['reports'], { user: 'inspectorA', body: inspection({ observedAt: new Date(Date.now() - 60000).toISOString() }) });
    expect(created.statusCode).toBe(201);
    const id = created.body.report.id;
    const own = await send('POST', ['reports', id, 'review'], { user: 'inspectorA', body: { decision: 'approve', note: 'My own report', expectedRevision: 1 } });
    expect(own.statusCode).toBe(403);
    // The dispatcher replaces handler error bodies with the shared, generic contract.
    expect(own.body).toMatchObject({ ok: false, code: 'FORBIDDEN' });
    expect(own.body.details).toBeUndefined();
    const ok = await send('POST', ['reports', id, 'review'], { user: 'supervisorKA', body: { decision: 'approve', note: 'Clear from the record', expectedRevision: 1 } });
    expect(ok.statusCode).toBe(200);
    expect(ok.body.task.status).toBe('open');
  });
});

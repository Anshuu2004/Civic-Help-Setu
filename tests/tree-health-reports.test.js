import { describe, it, expect, beforeEach } from 'vitest';
import { createApiDispatcher } from '../api/[...path].js';
import { createTreeHealthReportsHandler } from '../api/_lib/handlers/tree-health-reports.js';
import { InMemoryTreeHealthStore, resetMemoryTreeHealthStoreForTests } from '../api/_lib/treeHealthReportStore.js';
import { createRateLimiter } from '../api/_lib/abuseGuard.js';
import { verifyAuditChain } from '../src/services/treeHealthReportingService.js';

// SYNTHETIC accounts. verifyActor is a fake that maps a bearer token to Clerk-like claims.
const ACCOUNTS = {
  'tok-citizen': { actorId: 'user_cit_1', role: 'citizen' },
  'tok-citizen2': { actorId: 'user_cit_2', role: 'citizen' },
  'tok-fake-staff': { actorId: 'user_cit_3', role: 'citizen', treeRole: 'arborist', jurisdictionId: 'blr' },
  'tok-arb-blr': { actorId: 'user_arb_blr', role: 'admin', treeRole: 'arborist', jurisdictionId: 'blr' },
  'tok-arb-del': { actorId: 'user_arb_del', role: 'admin', treeRole: 'arborist', jurisdictionId: 'del' },
  'tok-arb-none': { actorId: 'user_arb_none', role: 'admin', treeRole: 'arborist' },
  'tok-rev-blr': { actorId: 'user_rev_blr', role: 'admin', treeRole: 'reviewer', jurisdictionId: 'blr' },
  'tok-op-blr': { actorId: 'user_op_blr', role: 'admin', treeRole: 'operator', jurisdictionId: 'blr' },
  'tok-sup': { actorId: 'user_sup_all', role: 'admin' },
  'tok-sup-blr': { actorId: 'user_sup_blr', role: 'admin', treeRole: 'supervisor', jurisdictionId: 'blr' },
};
const START = Date.parse('2026-12-09T08:00:00Z');

let store;
let clock;
let handler;

const makeHandler = (over = {}) => createTreeHealthReportsHandler({
  getStore: async () => store,
  now: () => clock,
  rateLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
  submitLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
  idSalt: 'test-salt',
  verifyActor: async (req) => {
    const token = (req.headers?.authorization || '').replace(/^Bearer /, '');
    if (!token) return { ok: false, status: 401, error: 'Sign in to continue.' };
    return ACCOUNTS[token] ? { ok: true, ...ACCOUNTS[token] } : { ok: false, status: 401, error: 'Invalid token.' };
  },
  ...over,
});

const call = async (method, path, { token, body, h = handler } = {}) => {
  const res = {
    statusCode: 200, headers: {}, body: null,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
  };
  await h({ method, url: `/api/tree-health-reports${path}`, headers: token ? { authorization: `Bearer ${token}` } : {}, body }, res);
  return res;
};

const report = (over = {}) => ({
  reportId: 'rep-handlera', jurisdictionId: 'blr', treeCode: 'BLR-TREE-0006', declaredIssue: 'hanging_branch',
  exposure: 'road', observedSigns: ['near_power_lines'], safetyAcknowledged: true, ...over,
});

const submitted = async (over = {}, token = 'tok-citizen') => {
  const res = await call('POST', '/reports', { token, body: report(over) });
  expect(res.statusCode).toBe(201);
  return res.body.case;
};

const action = (id, token, body) => call('POST', `/cases/${id}/actions`, { token, body });

beforeEach(() => {
  store = new InMemoryTreeHealthStore();
  clock = START;
  handler = makeHandler();
  resetMemoryTreeHealthStoreForTests();
});

describe('tree-health-reports API: public reads', () => {
  it('describes the service, storage mode and form options without signing in', async () => {
    const res = await call('GET', '');
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({ service: 'tree-health-reports', storage: 'memory', persistent: false, removalAuthorized: false });
    expect(res.body.options.issues).toContain('fallen_branch');
    expect(res.body.jurisdictions.map((j) => j.id)).toEqual(['blr', 'del']);
  });

  it('lists the registry without precise coordinates and rejects unknown jurisdictions', async () => {
    const res = await call('GET', '/registry?jurisdictionId=blr');
    expect(res.statusCode).toBe(200);
    expect(res.body.trees.map((t) => t.treeCode)).toContain('BLR-TREE-0006');
    expect(JSON.stringify(res.body)).not.toContain('13.003881');
    expect((await call('GET', '/registry?jurisdictionId=mars')).statusCode).toBe(400);
  });

  it('shows reported trees publicly with coarse locations and no reporter data', async () => {
    const c = await submitted();
    const res = await call('GET', '/public?jurisdictionId=blr');
    expect(res.statusCode).toBe(200);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0]).toMatchObject({ id: c.id, status: 'reported', checkedByArborist: false, location: { lat: 13.004, lon: 77.571 } });
    expect(JSON.stringify(res.body)).not.toMatch(/a_[a-p]{32}|user_cit_1|reporterBuckets/);
    expect((await call('GET', '/public?cursor=abc')).statusCode).toBe(400);
  });
});

describe('tree-health-reports API: citizen reports', () => {
  it('requires a sign-in and passes through an unconfigured auth service', async () => {
    expect((await call('POST', '/reports', { body: report() })).statusCode).toBe(401);
    expect((await call('GET', '/reports/mine')).statusCode).toBe(401);
    const noAuth = makeHandler({ verifyActor: async () => ({ ok: false, status: 503, error: 'Authentication service is not configured.' }) });
    const res = await call('POST', '/reports', { body: report(), h: noAuth });
    expect(res.statusCode).toBe(503);
    expect(res.body.code).toBe('auth_unavailable');
  });

  it('creates a case, returns the reporter view and stores an audit trail without account ids', async () => {
    const res = await call('POST', '/reports', { token: 'tok-citizen', body: report() });
    expect(res.statusCode).toBe(201);
    expect(res.body.case).toMatchObject({ treeCode: 'BLR-TREE-0006', issue: 'hanging_branch', tier: 'priority', status: 'reported', removalAuthorized: false });
    expect(res.body.case.notifications.map((n) => n.type)).toEqual(['report_received']);
    const audit = await store.listAudit({ limit: 50 });
    expect(audit.map((e) => e.type).reverse()).toEqual(['report.received', 'case.created', 'review.enqueued']);
    expect(JSON.stringify(audit)).not.toContain('user_cit_1');
  });

  it('rejects personal data and invalid reports', async () => {
    const pii = await call('POST', '/reports', { token: 'tok-citizen', body: report({ email: 'someone@example.com' }) });
    expect(pii.statusCode).toBe(400);
    expect(pii.body.code).toBe('personal_data_rejected');
    const phone = await call('POST', '/reports', { token: 'tok-citizen', body: report({ ward: 'call 98765 43210' }) });
    expect(phone.body.code).toBe('personal_data_rejected');
    const photo = await call('POST', '/reports', { token: 'tok-citizen', body: report({ image: 'data:image/png;base64,AAAA' }) });
    expect(photo.body.code).toBe('personal_data_rejected');
    const invalid = await call('POST', '/reports', { token: 'tok-citizen', body: report({ declaredIssue: 'alien', safetyAcknowledged: false }) });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.body.details).toEqual(expect.arrayContaining(['declaredIssue invalid', 'safety guidance must be acknowledged']));
    expect((await call('POST', '/reports', { token: 'tok-citizen', body: '{not json' })).statusCode).toBe(400);
    expect((await call('POST', '/reports', { token: 'tok-citizen', body: [] })).statusCode).toBe(400);
    expect((await store.listAudit({ limit: 50 })).map((e) => e.type)).toContain('request.rejected');
  });

  it('replays a resent report for its author and refuses the same report id from someone else', async () => {
    const c = await submitted();
    const again = await call('POST', '/reports', { token: 'tok-citizen', body: report() });
    expect(again.statusCode).toBe(200);
    expect(again.body).toMatchObject({ replayed: true, case: { id: c.id } });
    const stolen = await call('POST', '/reports', { token: 'tok-citizen2', body: report() });
    expect(stolen.statusCode).toBe(409);
    const merged = await call('POST', '/reports', { token: 'tok-citizen2', body: report({ reportId: 'rep-handlerb' }) });
    expect(merged.statusCode).toBe(200);
    expect(merged.body.created).toBe(false);
    expect(merged.body.case.distinctReports).toBe(2);
  });

  it('limits how many reports one account can send', async () => {
    const h = makeHandler({ submitLimiter: createRateLimiter({ limit: 1, windowMs: 3600000 }) });
    expect((await call('POST', '/reports', { token: 'tok-citizen', body: report(), h })).statusCode).toBe(201);
    const second = await call('POST', '/reports', { token: 'tok-citizen', body: report({ reportId: 'rep-handlerc' }), h });
    expect(second.statusCode).toBe(429);
    expect(second.headers['retry-after']).toBeTruthy();
  });

  it('lists only the caller\'s own reports', async () => {
    await submitted();
    expect((await call('GET', '/reports/mine', { token: 'tok-citizen' })).body.items).toHaveLength(1);
    expect((await call('GET', '/reports/mine', { token: 'tok-citizen2' })).body.items).toHaveLength(0);
  });
});

describe('tree-health-reports API: arborist dashboard security', () => {
  it('refuses citizens, citizens claiming a tree role, wrong jurisdictions and staff without a jurisdiction', async () => {
    const c = await submitted();
    for (const token of ['tok-citizen', 'tok-fake-staff']) {
      expect((await call('GET', '/cases', { token })).statusCode).toBe(403);
      expect((await action(c.id, token, { action: 'claim' })).statusCode).toBe(403);
    }
    expect((await call('GET', '/cases?jurisdictionId=blr', { token: 'tok-arb-del' })).statusCode).toBe(403);
    expect((await call('GET', `/cases/${c.id}`, { token: 'tok-arb-del' })).statusCode).toBe(403);
    expect((await action(c.id, 'tok-arb-del', { action: 'claim' })).statusCode).toBe(403);
    expect((await call('GET', '/cases?jurisdictionId=blr', { token: 'tok-arb-none' })).statusCode).toBe(403);
    expect((await call('GET', '/cases', { token: 'tok-arb-blr' })).statusCode).toBe(200);
    const denied = (await store.listAudit({ limit: 50 })).filter((e) => e.type === 'access.denied');
    expect(denied.length).toBeGreaterThanOrEqual(5);
    expect(JSON.stringify(denied)).not.toMatch(/user_/);
  });

  it('validates case ids, actions, versions and personal data in staff notes', async () => {
    const c = await submitted();
    expect((await call('GET', '/cases/not-a-case', { token: 'tok-arb-blr' })).statusCode).toBe(400);
    expect((await call('GET', '/cases/tc-pppppppppppppppppppppppp', { token: 'tok-arb-blr' })).statusCode).toBe(404);
    expect((await action(c.id, 'tok-arb-blr', { action: 'authorise_removal' })).body.code).toBe('invalid_action');
    expect((await action(c.id, 'tok-arb-blr', { action: 'claim', expectedVersion: 99 })).statusCode).toBe(409);
    await action(c.id, 'tok-arb-blr', { action: 'claim' });
    const pii = await action(c.id, 'tok-arb-blr', { action: 'decide', decision: 'confirmed', note: 'Resident Ravi, 9876543210' });
    expect(pii.statusCode).toBe(400);
    expect(pii.body.code).toBe('personal_data_rejected');
    expect((await call('GET', '/nowhere', { token: 'tok-arb-blr' })).statusCode).toBe(404);
  });
});

describe('tree-health-reports API: review, inspection and approval workflow', () => {
  it('runs review, scheduling, removal assessment with second approval, closure and reporter notices', async () => {
    const c = await submitted();
    const list = await call('GET', '/cases', { token: 'tok-rev-blr' });
    expect(list.body.items[0]).toMatchObject({ id: c.id, inspectionStatus: 'reported', reporterCount: 1, protectedOrUnregistered: true });
    expect(JSON.stringify(list.body)).not.toMatch(/reporterBuckets|"bucket"/);

    const claim = await action(c.id, 'tok-rev-blr', { action: 'claim', expectedVersion: list.body.items[0].version });
    expect(claim.body.case.inspectionStatus).toBe('under_review');
    expect((await action(c.id, 'tok-op-blr', { action: 'decide', decision: 'confirmed' })).statusCode).toBe(403);
    expect((await action(c.id, 'tok-arb-blr', { action: 'decide', decision: 'confirmed' })).statusCode).toBe(409);
    const decide = await action(c.id, 'tok-rev-blr', { action: 'decide', decision: 'confirmed', note: 'Limb hanging over the bus stop' });
    expect(decide.body.case.inspectionStatus).toBe('inspection_pending');
    expect(decide.body.case.inspection.dueAt).toBe('2026-12-10T08:00:00.000Z');

    expect((await action(c.id, 'tok-rev-blr', { action: 'schedule', scheduledFor: '2026-12-10' })).statusCode).toBe(403);
    expect((await action(c.id, 'tok-arb-blr', { action: 'schedule', scheduledFor: '2026-12-01' })).body.code).toBe('invalid_date');
    expect((await action(c.id, 'tok-arb-blr', { action: 'schedule', scheduledFor: '2026-12-10' })).body.case.inspectionStatus).toBe('inspection_scheduled');

    const remove = await action(c.id, 'tok-sup-blr', { action: 'assess', assessment: 'remove', reason: 'Trunk split at the main union' });
    expect(remove.body.case).toMatchObject({ inspectionStatus: 'awaiting_second_approval', removalAuthorized: false, assessment: { executedByThisModule: false } });
    expect((await action(c.id, 'tok-sup-blr', { action: 'second_approval', approve: true })).body.code).toBe('four_eyes_required');
    expect((await action(c.id, 'tok-arb-blr', { action: 'second_approval', approve: true })).statusCode).toBe(403);
    const approved = await action(c.id, 'tok-sup', { action: 'second_approval', approve: true, note: 'Checked on site photos and visit notes' });
    expect(approved.body.case.inspectionStatus).toBe('assessed');
    expect((await action(c.id, 'tok-arb-blr', { action: 'close' })).body.case.inspectionStatus).toBe('closed');

    const mine = await call('GET', '/reports/mine', { token: 'tok-citizen' });
    expect(mine.body.items[0].notifications.map((n) => n.type)).toEqual([
      'report_received', 'review_started', 'review_confirmed', 'inspection_scheduled',
      'assessment_pending_approval', 'second_approval_given', 'case_closed',
    ]);
    expect((await call('GET', '/public', {})).body.items).toHaveLength(0);
    expect((await call('GET', '/cases?open=false', { token: 'tok-arb-blr' })).body.items).toHaveLength(1);

    const detail = await call('GET', `/cases/${c.id}`, { token: 'tok-arb-blr' });
    expect(detail.body.case.trace.map((s) => s.step)).toEqual(expect.arrayContaining(['created', 'urgency', 'arborist_review', 'inspection_scheduled', 'assessment', 'second_approval']));
    expect(detail.body.audit.length).toBeGreaterThan(5);
  });

  it('flags overdue reviews on the dashboard', async () => {
    await submitted();
    clock = START + 25 * 3600000;
    const res = await call('GET', '/cases', { token: 'tok-arb-blr' });
    expect(res.body.attention).toEqual({ reviewOverdue: 1, inspectionOverdue: 0 });
  });
});

describe('tree-health-reports API: weather and audit', () => {
  const alert = { jurisdictionId: 'blr', type: 'strong_wind', severity: 'warning', startsAt: '2026-12-09T06:00:00Z', endsAt: '2026-12-09T20:00:00Z', wards: ['Ward 45 - Malleshwaram North'] };

  it('lets only a supervisor record an alert, re-ranks waiting cases and shows the alert publicly', async () => {
    const c = await submitted();
    expect((await call('POST', '/weather', { token: 'tok-arb-blr', body: alert })).statusCode).toBe(403);
    expect((await call('POST', '/weather', { token: 'tok-sup', body: { ...alert, severity: 'extreme' } })).statusCode).toBe(400);
    const res = await call('POST', '/weather', { token: 'tok-sup', body: alert });
    expect(res.statusCode).toBe(201);
    expect(res.body.reprioritised).toBe(1);
    expect((await call('POST', '/weather', { token: 'tok-sup', body: alert })).statusCode).toBe(200);
    const pub = await call('GET', '/public', {});
    expect(pub.body.alerts).toHaveLength(1);
    expect(pub.body.items[0]).toMatchObject({ id: c.id, tier: 'urgent' });
    expect((await call('GET', '/weather?jurisdictionId=blr', {})).body.alerts[0].severity).toBe('warning');
    const later = await call('POST', '/reports', { token: 'tok-citizen2', body: report({ reportId: 'rep-handlerd', treeCode: 'BLR-TREE-0001', exposure: 'none', declaredIssue: 'canopy_stress' }) });
    expect(later.body.case.tier).toBe('routine');
  });

  it('serves the audit log with a chain check to supervisors only', async () => {
    const c = await submitted();
    expect((await call('GET', '/audit', { token: 'tok-citizen' })).statusCode).toBe(403);
    expect((await call('GET', '/audit', { token: 'tok-arb-blr' })).statusCode).toBe(403);
    expect((await call('GET', '/audit', { token: 'tok-sup-blr' })).statusCode).toBe(403);
    expect((await call('GET', `/audit?subjectId=${c.id}`, { token: 'tok-sup-blr' })).statusCode).toBe(200);
    const res = await call('GET', '/audit', { token: 'tok-sup' });
    expect(res.statusCode).toBe(200);
    expect(res.body.chain.ok).toBe(true);
    expect(verifyAuditChain([...res.body.entries].reverse()).ok).toBe(true);
  });
});

describe('tree-health-reports API: failures', () => {
  it('answers 503 when storage is unavailable and 429 when rate limited', async () => {
    const down = makeHandler({ getStore: async () => { throw new Error('no firestore'); } });
    const res = await call('GET', '', { h: down });
    expect(res.statusCode).toBe(503);
    expect(res.body.code).toBe('storage_unavailable');
    const limited = makeHandler({ rateLimiter: createRateLimiter({ limit: 1, windowMs: 60000 }) });
    await call('GET', '', { h: limited });
    expect((await call('GET', '', { h: limited })).statusCode).toBe(429);
  });

  // The gateway middleware is left out: on this base it recurses with the error-contract proxy for
  // every route (tests/public-toilets.test.js fails the same way), which is unrelated to this route.
  it('is registered in the api/[...path].js route map, including nested paths', async () => {
    const apiRouter = createApiDispatcher({ gatewayMiddleware: null, backpressureMiddleware: null });
    const res = {
      statusCode: 200, headers: {}, body: null, writableEnded: false,
      setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
      status(code) { this.statusCode = code; return this; },
      json(payload) { this.body = payload; this.writableEnded = true; return this; },
      end() { this.writableEnded = true; return this; },
    };
    await apiRouter({ method: 'GET', headers: {}, url: '/api/tree-health-reports/registry?jurisdictionId=blr', query: { path: ['tree-health-reports', 'registry'], jurisdictionId: 'blr' } }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body.trees.length).toBeGreaterThan(0);
  });
});

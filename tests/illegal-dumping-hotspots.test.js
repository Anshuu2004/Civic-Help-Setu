import { describe, it, expect, beforeEach } from 'vitest';
import { createApiDispatcher } from '../api/[...path].js';
import { withRequestSecurity } from '../api/_lib/requestSecurity.js';
import { createIllegalDumpingHotspotHandler, defaultPseudonymSalt } from '../api/_lib/handlers/illegal-dumping-hotspots.js';
import { FirestoreIllegalDumpingStore, InMemoryIllegalDumpingStore, IllegalDumpingStoreError } from '../api/_lib/illegalDumpingHotspotStore.js';
import { createRateLimiter } from '../api/_lib/abuseGuard.js';
import { verifyAuditChain } from '../src/services/dumpingHotspotService.js';
import { FakeFirestore } from './helpers/fakeFirestore.js';

// All accounts, places and descriptions are SYNTHETIC.
const NOW = Date.parse('2026-12-09T10:00:00Z');
const SITE = { lat: 12.9784, lon: 77.6408 }; // ward-101 (Indiranagar) in the existing heatmap ward data
const ACCOUNTS = {
  'Bearer citizen-a': { userId: 'user_synthetic_citizen_a', appRole: 'citizen' },
  'Bearer citizen-b': { userId: 'user_synthetic_citizen_b', appRole: 'citizen' },
  'Bearer citizen-c': { userId: 'user_synthetic_citizen_c', appRole: 'citizen' },
  'Bearer reviewer': { userId: 'user_synthetic_reviewer', appRole: 'admin', dumpingRole: 'reviewer' },
  'Bearer reviewer-102': { userId: 'user_synthetic_reviewer_102', appRole: 'admin', dumpingRole: 'reviewer', wardIds: ['ward-102'] },
  'Bearer supervisor': { userId: 'user_synthetic_supervisor', appRole: 'admin', dumpingRole: 'supervisor' },
  'Bearer inspector': { userId: 'user_synthetic_inspector', appRole: 'admin', dumpingRole: 'inspector', wardIds: ['ward-101'] },
  'Bearer auditor': { userId: 'user_synthetic_auditor', appRole: 'admin', dumpingRole: 'auditor' },
  'Bearer fake-staff': { userId: 'user_synthetic_fake', appRole: 'citizen', dumpingRole: 'supervisor' },
};

function response() {
  return {
    statusCode: 200, headers: {}, body: null, writableEnded: false,
    setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; this.writableEnded = true; return this; },
    end() { this.writableEnded = true; return this; },
  };
}

let store;
let handler;
const make = (over = {}) => createIllegalDumpingHotspotHandler({
  getStore: async () => store,
  nowMs: () => NOW,
  rateLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
  pseudonymSalt: () => 'synthetic-test-salt',
  verifyActor: async (req) => {
    const account = ACCOUNTS[req.headers && req.headers.authorization];
    if (req.headers && req.headers.authorization === 'Bearer outage') return { ok: false, status: 503, error: 'Sign-in is not configured on this server.' };
    return account ? { ok: true, ...account } : { ok: false, status: 401, error: 'Sign in to continue.' };
  },
  ...over,
});
async function call(method, path, who, body, h = handler) {
  const res = response();
  await h({ method, url: `/api/illegal-dumping-hotspots${path}`, headers: who ? { authorization: `Bearer ${who}` } : {}, body }, res);
  return res;
}
const form = (n, over = {}) => ({
  submissionId: `synthetic-submission-${n}`, wardId: 'ward-101', location: SITE, observedOn: '2026-12-08',
  wasteType: 'construction_debris', description: `Synthetic test: pile of debris near the drain (${n}).`, ...over,
});

/** Three residents report the same place on different days; returns their report ids. */
async function threeReports() {
  const ids = [];
  for (const [who, day] of [['citizen-a', '2026-12-06'], ['citizen-b', '2026-12-07'], ['citizen-c', '2026-12-08']]) {
    const r = await call('POST', '/reports', who, form(who, { observedOn: day }));
    expect(r.statusCode).toBe(201);
    ids.push(r.body.report.reportId);
  }
  return ids;
}
async function proposedHotspot() {
  const ids = await threeReports();
  expect((await call('POST', `/reports/${ids[0]}/review`, 'reviewer', { label: 'dumping' })).body.proposed).toBe(0);
  const second = await call('POST', `/reports/${ids[1]}/review`, 'reviewer', { label: 'dumping', note: 'debris visible from road' });
  expect(second.statusCode).toBe(200);
  expect(second.body.proposed).toBe(1); // the deterministic rules ran after the review
  const dash = await call('GET', '/dashboard', 'reviewer');
  return { ids, key: dash.body.dashboard.hotspots[0].key };
}

beforeEach(() => {
  store = new InMemoryIllegalDumpingStore();
  handler = make();
});

describe('public endpoints', () => {
  it('serves wards, categories, rules and the storage kind without sign-in', async () => {
    const res = await call('GET', '');
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ service: 'illegal-dumping-hotspots', storage: 'memory', windowDays: 30 });
    expect(res.body.wards.map((w) => w.id)).toContain('ward-101');
    expect(res.headers['Cache-Control']).toBe('no-store');
  });

  it('public summary withholds thin cells and never exposes report ids, pseudonyms or descriptions', async () => {
    await threeReports();
    const res = await call('GET', '/summary');
    expect(res.statusCode).toBe(200);
    const w101 = res.body.summary.wards.find((w) => w.wardId === 'ward-101');
    expect(w101.cells).toHaveLength(1);
    expect(JSON.stringify(res.body)).not.toMatch(/dr-|rb-|st-|user_|Synthetic test/);
  });
});

describe('authentication, roles and input checks', () => {
  it('requires sign-in for reports and staff data', async () => {
    for (const [method, path] of [['POST', '/reports'], ['GET', '/me'], ['GET', '/reports/mine'], ['GET', '/dashboard'], ['GET', '/notifications']]) {
      const res = await call(method, path, null, form(1));
      expect(res.statusCode).toBe(401);
    }
    expect((await call('GET', '/me', 'outage')).statusCode).toBe(503);
    expect((await call('GET', '/me', 'citizen-a')).body).toMatchObject({ staffRole: null, signedIn: true });
  });

  it('keeps residents and non-admin accounts out of every staff action', async () => {
    const { ids, key } = await proposedHotspot();
    for (const who of ['citizen-a', 'fake-staff']) {
      expect((await call('GET', '/dashboard', who)).statusCode).toBe(403);
      expect((await call('GET', '/audit', who)).statusCode).toBe(403);
      expect((await call('POST', '/analyze', who, {})).statusCode).toBe(403);
      expect((await call('POST', `/reports/${ids[2]}/review`, who, { label: 'dumping' })).statusCode).toBe(403);
      expect((await call('POST', `/hotspots/${key}/decide`, who, { decision: 'confirmed' })).statusCode).toBe(403);
      expect((await call('POST', `/hotspots/${key}/task`, who, {})).statusCode).toBe(403);
    }
    // Each staff role only gets its own actions.
    expect((await call('POST', `/hotspots/${key}/decide`, 'inspector', { decision: 'confirmed' })).body.error).toBe('The inspector role cannot do this.');
    expect((await call('POST', `/reports/${ids[2]}/review`, 'auditor', { label: 'dumping' })).statusCode).toBe(403);
    expect((await call('GET', '/dashboard', 'auditor')).statusCode).toBe(200);
    expect((await call('GET', '/audit', 'reviewer')).statusCode).toBe(403);
  });

  it('enforces ward scope for staff', async () => {
    const { ids, key } = await proposedHotspot();
    const review = await call('POST', `/reports/${ids[2]}/review`, 'reviewer-102', { label: 'dumping' });
    expect(review.statusCode).toBe(403);
    expect(review.body.code).toBe('out_of_ward');
    expect((await call('POST', `/hotspots/${key}/decide`, 'reviewer-102', { decision: 'confirmed' })).body.code).toBe('out_of_ward');
    const dash = await call('GET', '/dashboard', 'reviewer-102');
    expect(dash.body.dashboard.hotspots).toEqual([]);
    expect(dash.body.dashboard.reportsToReview).toEqual([]);
  });

  it('rejects invalid input and personal data before anything is stored', async () => {
    const cases = [
      [{ ...form(1), reporterName: 'x' }, 'invalid_report'],
      [{ ...form(1), phone: '9876543210' }, 'personal_data_rejected'],
      [form(1, { description: 'Call the owner at someone@example.org now' }), 'personal_data_rejected'],
      [form(1, { submissionId: 'short' }), 'invalid_report'],
      [form(1, { observedOn: '2026-12-25' }), 'invalid_report'],
      [form(1, { wasteType: 'person' }), 'invalid_report'],
      [form(1, { wardId: 'ward-999' }), 'invalid_report'],
      [form(1, { location: { lat: 12.9352, lon: 77.6245 } }), 'location_outside_ward'],
      [form(1, { description: 'tiny' }), 'invalid_report'],
    ];
    for (const [body, code] of cases) {
      const res = await call('POST', '/reports', 'citizen-a', body);
      expect(res.statusCode).toBe(400);
      expect(res.body.code).toBe(code);
    }
    expect((await call('POST', '/reports', 'citizen-a', 'not json')).body.code).toBe('invalid_body');
    expect((await call('POST', '/reports', 'citizen-a', [form(1)])).body.code).toBe('invalid_body');
    expect((await store.loadState()).version).toBe(0);
  });

  it('rejects bad staff input with clear codes', async () => {
    const { ids, key } = await proposedHotspot();
    expect((await call('POST', `/reports/${ids[2]}/review`, 'reviewer', { label: 'maybe' })).body.code).toBe('invalid_label');
    expect((await call('POST', `/reports/${ids[2]}/review`, 'reviewer', { label: 'dumping', note: 'x'.repeat(501) })).body.code).toBe('invalid_note');
    expect((await call('POST', `/hotspots/${key}/decide`, 'reviewer', { decision: 'approve' })).body.code).toBe('invalid_decision');
    expect((await call('POST', `/hotspots/${key}/decide`, 'reviewer', { decision: 'corrected' })).body.code).toBe('final_label_required');
    expect((await call('POST', '/reports/dr-unknown/review', 'reviewer', { label: 'dumping' })).statusCode).toBe(404);
    expect((await call('POST', '/hotspots/hs-unknown/decide', 'reviewer', { decision: 'confirmed' })).statusCode).toBe(404);
    expect((await call('POST', '/hotspots/bad id!/decide', 'reviewer', { decision: 'confirmed' })).statusCode).toBe(404);
    expect((await call('PUT', '/reports', 'citizen-a', form(1))).statusCode).toBe(404);
  });
});

describe('resident reports', () => {
  it('stores a report once per submission and tells the resident its status', async () => {
    const first = await call('POST', '/reports', 'citizen-a', form(1));
    expect(first.statusCode).toBe(201);
    expect(first.body.report).toMatchObject({ wardName: 'Indiranagar', status: 'awaiting_review', location: { lat: 12.978, lon: 77.641 } });
    const replay = await call('POST', '/reports', 'citizen-a', form(1));
    expect(replay.statusCode).toBe(200);
    expect(replay.body.replay).toBe(true);
    expect(replay.body.report.reportId).toBe(first.body.report.reportId);
    const dup = await call('POST', '/reports', 'citizen-a', form(2, { description: 'Synthetic test: same place, same day, same category.' }));
    expect(dup.statusCode).toBe(409);
    expect(dup.body.code).toBe('duplicate_report');
    const mine = await call('GET', '/reports/mine', 'citizen-a');
    expect(mine.body.reports).toHaveLength(1);
    expect((await call('GET', '/reports/mine', 'citizen-b')).body.reports).toEqual([]);
  });

  it('caps reports per resident per day', async () => {
    for (let n = 1; n <= 5; n += 1) {
      const res = await call('POST', '/reports', 'citizen-a', form(n, { location: { lat: 12.975 + n * 0.001, lon: 77.64 } }));
      expect(res.statusCode).toBe(201);
    }
    const sixth = await call('POST', '/reports', 'citizen-a', form(6, { location: { lat: 12.982, lon: 77.64 } }));
    expect(sixth.statusCode).toBe(429);
    expect(sixth.body.code).toBe('daily_limit');
  });

  it('stores no account ids, only pseudonyms', async () => {
    await proposedHotspot();
    const state = await store.loadState();
    const everything = JSON.stringify([state, store.audit, [...store.notifications.values()]]);
    expect(everything).not.toMatch(/user_synthetic/);
    expect(state.reports.every((r) => /^rb-[a-p]{24}$/.test(r.reporterBucket))).toBe(true);
    expect(store.audit.filter((e) => e.actorId !== 'system').every((e) => /^st-[a-p]{24}$/.test(e.actorId))).toBe(true);
  });
});

describe('review, inspection approval and tracking', () => {
  it('runs the whole workflow with human decisions at each consequential step', async () => {
    const { ids, key } = await proposedHotspot();
    expect((await call('POST', `/hotspots/${key}/task`, 'supervisor', {})).body.code).toBe('hotspot_not_confirmed');
    const decided = await call('POST', `/hotspots/${key}/decide`, 'reviewer', { decision: 'confirmed', note: 'two confirmed reports, three residents' });
    expect(decided.body.status).toBe('confirmed');
    expect((await call('POST', `/hotspots/${key}/decide`, 'supervisor', { decision: 'dismissed' })).statusCode).toBe(409);
    expect((await call('POST', `/hotspots/${key}/task`, 'reviewer', {})).statusCode).toBe(403);
    const task = await call('POST', `/hotspots/${key}/task`, 'supervisor', { note: 'weekday morning visit' });
    expect(task.statusCode).toBe(200);
    const taskId = task.body.taskId;
    expect((await call('POST', `/hotspots/${key}/task`, 'supervisor', {})).body.code).toBe('task_exists');

    const status = (who, body) => call('POST', `/tasks/${taskId}/status`, who, body);
    expect((await status('reviewer', { status: 'scheduled' })).statusCode).toBe(403);
    expect((await status('inspector', { status: 'completed', outcome: 'site_cleared' })).statusCode).toBe(409);
    expect((await status('inspector', { status: 'scheduled', scheduledFor: '2026-12-11' })).body.status).toBe('scheduled');
    expect((await status('inspector', { status: 'in_progress' })).body.status).toBe('in_progress');
    expect((await status('inspector', { status: 'completed' })).body.code).toBe('outcome_required');
    const done = await status('inspector', { status: 'completed', outcome: 'cleanup_requested', note: 'crew informed' });
    expect(done.body).toMatchObject({ status: 'completed', outcome: 'cleanup_requested' });

    const mine = await call('GET', '/reports/mine', 'citizen-c');
    expect(mine.body.reports[0]).toMatchObject({ reportId: ids[2], status: 'inspection_completed', statusText: 'Inspection completed: Clean-up requested.' });
    const notes = await call('GET', '/notifications', 'citizen-a');
    const texts = notes.body.notifications.map((n) => n.text);
    expect(texts).toContain('Your report from 2026-12-06 in Indiranagar was confirmed as dumping by a reviewer.');
    expect(texts).toContain('Staff confirmed a dumping hotspot in Indiranagar that includes your report.');
    expect(texts[0]).toBe('Inspection of a dumping hotspot in Indiranagar: inspection completed (clean-up requested).');
    expect(notes.body.notifications.every((n) => n.recipient === undefined && n.forStaff === false)).toBe(true);
    const staffNotes = await call('GET', '/notifications', 'supervisor');
    expect(staffNotes.body.notifications.some((n) => n.forStaff && n.kind === 'hotspot_proposed')).toBe(true);

    const summary = await call('GET', '/summary');
    expect(summary.body.summary.hotspots).toEqual([{ wardId: 'ward-101', point: { lat: 12.978, lon: 77.641 }, status: 'completed', statusLabel: 'Inspection completed', outcome: 'Clean-up requested' }]);
    expect(summary.body.summary.wards.find((w) => w.wardId === 'ward-101')).toMatchObject({ confirmedHotspots: 1, inspectionsCompleted: 1 });

    const audit = await call('GET', '/audit?limit=100', 'auditor');
    expect(audit.statusCode).toBe(200);
    expect(audit.body.window.ok).toBe(true);
    expect(audit.body.entries.map((e) => e.type)).toEqual(expect.arrayContaining(['hotspot.proposed', 'review.decided', 'task.created', 'task.status_changed']));
    expect(verifyAuditChain(store.audit).ok).toBe(true);
  });

  it('a rejected suggestion cannot get a task, and a supervisor can correct a boundary', async () => {
    const { key } = await proposedHotspot();
    const poly = [{ lat: 12.9779, lon: 77.6404 }, { lat: 12.9789, lon: 77.6404 }, { lat: 12.9789, lon: 77.6414 }, { lat: 12.9779, lon: 77.6414 }];
    expect((await call('POST', `/hotspots/${key}/boundary`, 'reviewer', { vertices: poly })).statusCode).toBe(403);
    expect((await call('POST', `/hotspots/${key}/boundary`, 'supervisor', { vertices: poly.slice(0, 2) })).body.code).toBe('invalid_boundary');
    expect((await call('POST', `/hotspots/${key}/boundary`, 'supervisor', { vertices: [{ lat: 10, lon: 10 }, { lat: 11, lon: 10 }, { lat: 11, lon: 11 }] })).body.code).toBe('boundary_area_out_of_range');
    expect((await call('POST', `/hotspots/${key}/boundary`, 'supervisor', { vertices: poly })).statusCode).toBe(200);
    const dash = await call('GET', '/dashboard', 'supervisor');
    expect(dash.body.dashboard.hotspots[0].boundaryOverridden).toBe(true);
    expect((await call('POST', `/hotspots/${key}/decide`, 'reviewer', { decision: 'dismissed', note: 'licensed skip, not dumping' })).body.status).toBe('false_positive');
    expect((await call('POST', `/hotspots/${key}/task`, 'supervisor', {})).body.code).toBe('hotspot_not_confirmed');
    expect((await call('GET', '/summary')).body.summary.hotspots).toEqual([]);
  });

  it('a reviewer cannot take over a suggestion another reviewer is deciding', async () => {
    const { key } = await proposedHotspot();
    // Another reviewer has already claimed the suggestion (written straight into the in-memory store).
    const state = await store.loadState();
    state.reviewItems[0] = { ...state.reviewItems[0], status: 'in_review', reviewer: 'st-someone-else' };
    store.reviewItems.set(state.reviewItems[0].id, state.reviewItems[0]);
    const res = await call('POST', `/hotspots/${key}/decide`, 'reviewer', { decision: 'confirmed' });
    expect(res.statusCode).toBe(409);
    expect(res.body.code).toBe('bad_state');
    expect((await call('GET', '/dashboard', 'reviewer')).body.dashboard.hotspots[0].review).toMatchObject({ claimed: true, claimedByYou: false });
  });

  it('the staff analysis button proposes nothing new when nothing changed', async () => {
    await proposedHotspot();
    const res = await call('POST', '/analyze', 'supervisor', {});
    expect(res.statusCode).toBe(200);
    expect(res.body.proposed).toBe(0);
  });
});

describe('storage behaviour', () => {
  it('retries on a write conflict and gives up with 409 when it keeps happening', async () => {
    let conflicts = 1;
    const flaky = Object.create(store);
    flaky.kind = 'memory';
    flaky.commit = async (changes) => {
      if (conflicts > 0) { conflicts -= 1; throw new IllegalDumpingStoreError('version_conflict'); }
      return store.commit(changes);
    };
    const h = make({ getStore: async () => flaky });
    expect((await call('POST', '/reports', 'citizen-a', form(1), h)).statusCode).toBe(201);
    conflicts = 99;
    const res = await call('POST', '/reports', 'citizen-b', form(2), h);
    expect(res.statusCode).toBe(409);
    expect(res.body.code).toBe('version_conflict');
    expect((await store.loadState()).reports).toHaveLength(1);
  });

  it('answers 503 and saves nothing when storage is unavailable', async () => {
    const h = make({ getStore: async () => { throw new IllegalDumpingStoreError('storage_unavailable'); } });
    const res = await call('POST', '/reports', 'citizen-a', form(1), h);
    expect(res.statusCode).toBe(503);
    expect(res.body.code).toBe('storage_unavailable');
  });

  it('refuses signed-in requests in production until a pseudonym salt is configured', async () => {
    expect(defaultPseudonymSalt({ VERCEL_ENV: 'production' })).toBeNull();
    expect(defaultPseudonymSalt({ VERCEL_ENV: 'production', ILLEGAL_DUMPING_PSEUDONYM_SALT: 'short' })).toBeNull();
    expect(defaultPseudonymSalt({ VERCEL_ENV: 'production', ILLEGAL_DUMPING_PSEUDONYM_SALT: 'synthetic-salt-0123456789' })).toBe('synthetic-salt-0123456789');
    expect(typeof defaultPseudonymSalt({ VERCEL_ENV: 'preview' })).toBe('string');
    const h = make({ pseudonymSalt: () => null });
    const res = await call('POST', '/reports', 'citizen-a', form(1), h);
    expect(res.statusCode).toBe(503);
    expect(res.body.code).toBe('pseudonym_salt_missing');
    expect((await store.loadState()).reports).toHaveLength(0);
    expect((await call('GET', '/summary', null, undefined, h)).statusCode).toBe(200); // public data still served
  });

  it('works the same on the Firestore store, across separate handler instances', async () => {
    const db = new FakeFirestore();
    const a = make({ getStore: async () => new FirestoreIllegalDumpingStore(db) });
    const b = make({ getStore: async () => new FirestoreIllegalDumpingStore(db) });
    const sent = await call('POST', '/reports', 'citizen-a', form(1), a);
    expect(sent.statusCode).toBe(201);
    expect((await call('GET', '/', null, undefined, b)).body.storage).toBe('firestore');
    const mine = await call('GET', '/reports/mine', 'citizen-a', undefined, b);
    expect(mine.body.reports.map((r) => r.reportId)).toEqual([sent.body.report.reportId]);
  });

  it('rate limits by client address', async () => {
    const h = make({ rateLimiter: createRateLimiter({ limit: 1, windowMs: 60000 }) });
    const req = () => ({ method: 'GET', url: '/api/illegal-dumping-hotspots', headers: { 'x-real-ip': '203.0.113.9' } });
    const ok = response(); await h(req(), ok);
    const limited = response(); await h(req(), limited);
    expect(ok.statusCode).toBe(200);
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['Retry-After']).toBeDefined();
  });
});

describe('dispatcher wiring (api/[...path].js)', () => {
  // Same wrapping as the default export (CSRF / Origin / CORS around the route map). The gateway
  // middleware is left out: with a plain mock response it recurses between its res.status wrapper and
  // the error-contract proxy, which also breaks the existing public-toilets dispatcher test on main.
  const apiRouter = withRequestSecurity(createApiDispatcher({ gatewayMiddleware: null, backpressureMiddleware: null }), { allowMissingOrigin: true });

  it('routes the base and nested paths to this handler', async () => {
    const base = response();
    await apiRouter({ method: 'GET', headers: {}, query: { path: ['illegal-dumping-hotspots'] }, url: '/api/illegal-dumping-hotspots' }, base);
    expect(base.statusCode).toBe(200);
    expect(base.body.service).toBe('illegal-dumping-hotspots');
    const nested = response();
    await apiRouter({ method: 'GET', headers: {}, query: { path: ['illegal-dumping-hotspots', 'summary'] }, url: '/api/illegal-dumping-hotspots/summary' }, nested);
    expect(nested.statusCode).toBe(200);
    expect(Array.isArray(nested.body.summary.wards)).toBe(true);
  });

  it('keeps the CSRF and Origin checks on report submission', async () => {
    const forged = response();
    await apiRouter({
      method: 'POST', url: '/api/illegal-dumping-hotspots/reports', query: { path: ['illegal-dumping-hotspots', 'reports'] },
      headers: { origin: 'https://evil.example', cookie: '__session=x' }, body: form(1),
    }, forged);
    expect(forged.statusCode).toBe(403);
    const noOrigin = response();
    await apiRouter({
      method: 'POST', url: '/api/illegal-dumping-hotspots/reports', query: { path: ['illegal-dumping-hotspots', 'reports'] },
      headers: { cookie: '__session=x' }, body: form(1),
    }, noOrigin);
    expect(noOrigin.statusCode).toBe(403);
  });
});

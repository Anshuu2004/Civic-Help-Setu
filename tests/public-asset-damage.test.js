import { describe, it, expect, beforeEach } from 'vitest';
import apiRouter, { createApiDispatcher } from '../api/[...path].js';
import { withRequestSecurity } from '../api/_lib/requestSecurity.js';
import { createPublicAssetDamageHandler } from '../api/_lib/handlers/public-asset-damage.js';
import { InMemoryPublicAssetDamageStore } from '../api/_lib/publicAssetDamageStore.js';
import { createRateLimiter } from '../api/_lib/abuseGuard.js';

// Synthetic accounts, places and assets only.
const NOW = Date.parse('2026-12-09T10:00:00.000Z');
const SALT = 'handler-test-salt-0123';

const ACTORS = {
  'Bearer citizen': { actorId: 'user_citizen', role: 'citizen', staffRole: null, jurisdiction: '*' },
  'Bearer citizen2': { actorId: 'user_citizen_2', role: 'citizen', staffRole: null, jurisdiction: '*' },
  'Bearer reviewer-blr': { actorId: 'user_reviewer_blr', role: 'admin', staffRole: 'reviewer', jurisdiction: 'Bengaluru, Karnataka' },
  'Bearer supervisor-blr': { actorId: 'user_supervisor_blr', role: 'admin', staffRole: 'supervisor', jurisdiction: 'Bengaluru, Karnataka' },
  'Bearer supervisor2-blr': { actorId: 'user_supervisor2_blr', role: 'admin', staffRole: 'supervisor', jurisdiction: 'Bengaluru, Karnataka' },
  'Bearer reviewer-del': { actorId: 'user_reviewer_del', role: 'admin', staffRole: 'reviewer', jurisdiction: 'Delhi' },
};

async function verifyActor(req) {
  const header = req.headers?.authorization;
  if (!header) return { ok: false, status: 401, error: 'Authentication required.' };
  const actor = ACTORS[header];
  return actor ? { ok: true, ...actor } : { ok: false, status: 401, error: 'Invalid or expired authentication token.' };
}

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    writableEnded: false,
    setHeader(k, v) {
      this.headers[k.toLowerCase()] = v;
    },
    getHeader(k) {
      return this.headers[k.toLowerCase()];
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
      this.writableEnded = true;
      return this;
    },
    end() {
      this.writableEnded = true;
      return this;
    },
  };
}

let store;
let clock;
let handler;
let ids;

function makeHandler(overrides = {}) {
  return createPublicAssetDamageHandler({
    verifyActor,
    getStore: async () => store,
    rateLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
    submitLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
    now: () => clock,
    getSalt: () => SALT,
    newReportId: () => `PAD-${String((ids += 1)).padStart(4, '0')}`,
    ...overrides,
  });
}

async function call(h, { method = 'GET', path = '', token, body, query } = {}) {
  const res = mockRes();
  await h({ method, url: `/api/public-asset-damage${path}`, headers: token ? { authorization: token } : {}, body, query }, res);
  return res;
}

const shelterReport = (overrides = {}) => ({
  clientRequestId: 'req-shelter-0001',
  assetClass: 'shelter',
  defects: ['broken_glass'],
  assetId: 'SYN-BLR-SHE-001',
  capturedAt: '2026-12-09T09:30:00.000Z',
  locale: 'hi',
  ...overrides,
});

const benchReport = (overrides = {}) => ({
  clientRequestId: 'req-bench-0001',
  assetClass: 'bench',
  defects: ['broken_slat'],
  assetId: 'SYN-BLR-BEN-001',
  capturedAt: '2026-12-09T09:30:00.000Z',
  ...overrides,
});

beforeEach(() => {
  store = new InMemoryPublicAssetDamageStore();
  clock = NOW;
  ids = 0;
  handler = makeHandler();
});

describe('public endpoints', () => {
  it('reports health and the storage kind without authentication', async () => {
    const res = await call(handler);
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ service: 'public-asset-damage', status: 'healthy', storage: 'memory', persistent: false });
    expect(res.headers['cache-control']).toBe('no-store');
    const down = await call(makeHandler({ getStore: async () => { throw new Error('no db'); } }));
    expect(down.statusCode).toBe(503);
    expect(down.body).toMatchObject({ status: 'degraded', storage: 'unavailable' });
  });

  it('serves the asset registry for the form, filtered by type and area', async () => {
    const res = await call(handler, { path: '/registry?assetClass=bench&jurisdiction=Delhi' });
    expect(res.statusCode).toBe(200);
    expect(res.body.assets.map((a) => a.assetId)).toEqual(['SYN-DEL-BEN-001']);
    expect(res.body.jurisdictions).toContain('Bengaluru, Karnataka');
    const stops = await call(handler, { path: '/registry', query: { assetClass: 'bus_stop' } });
    expect(stops.body.assets.map((a) => a.assetId)).toEqual(['BUS-BMTC_1042', 'BUS-DTC_4409', 'BUS-BEST_218', 'BUS-MTC_803']);
    expect((await call(handler, { path: '/registry?assetClass=lamp' })).statusCode).toBe(400);
  });
});

describe('authentication and roles', () => {
  it('refuses unauthenticated calls to everything but health and registry', async () => {
    for (const [method, path] of [['POST', '/reports'], ['GET', '/my-reports'], ['GET', '/reports'], ['GET', '/audit-log'], ['POST', '/reports/PAD-0001/actions']]) {
      const res = await call(handler, { method, path, body: method === 'POST' ? {} : undefined });
      expect(res.statusCode, `${method} ${path}`).toBe(401);
    }
    expect((await call(handler, { path: '/my-reports', token: 'Bearer forged' })).statusCode).toBe(401);
  });

  it('keeps citizens out of every staff route', async () => {
    await call(handler, { method: 'POST', path: '/reports', token: 'Bearer citizen', body: benchReport() });
    for (const [method, path, body] of [
      ['GET', '/reports'],
      ['GET', '/reports/PAD-0001'],
      ['GET', '/notifications'],
      ['GET', '/audit-log'],
      ['POST', '/reports/PAD-0001/actions', { action: 'approve', expectedVersion: 1, note: 'self approval' }],
      ['POST', '/reports/PAD-0001/merge', { primaryReportId: 'PAD-0002', expectedVersion: 1, primaryExpectedVersion: 1 }],
    ]) {
      const res = await call(handler, { method, path, token: 'Bearer citizen', body });
      expect(res.statusCode, `${method} ${path}`).toBe(403);
    }
    expect((await store.getReport('PAD-0001')).status).toBe('triage');
  });

  it('limits staff to their own jurisdiction', async () => {
    await call(handler, { method: 'POST', path: '/reports', token: 'Bearer citizen', body: benchReport() });
    const read = await call(handler, { path: '/reports/PAD-0001', token: 'Bearer reviewer-del' });
    expect(read.statusCode).toBe(403);
    const act = await call(handler, { method: 'POST', path: '/reports/PAD-0001/actions', token: 'Bearer reviewer-del', body: { action: 'approve', expectedVersion: 1, note: 'not my area' } });
    expect(act.statusCode).toBe(403);
    expect(act.body.code).toBe('ERR_JURISDICTION');
    const queue = await call(handler, { path: '/reports', token: 'Bearer reviewer-del' });
    expect(queue.body.items).toEqual([]);
    const own = await call(handler, { path: '/reports', token: 'Bearer reviewer-blr' });
    expect(own.body.items.map((i) => i.reportId)).toEqual(['PAD-0001']);
  });

  it('refuses to run without a configured salt and when storage is down', async () => {
    const noSalt = await call(makeHandler({ getSalt: () => null }), { path: '/my-reports', token: 'Bearer citizen' });
    expect(noSalt.statusCode).toBe(503);
    expect(noSalt.body.code).toBe('ERR_NOT_CONFIGURED');
    const noStore = await call(makeHandler({ getStore: async () => { throw new Error('down'); } }), { method: 'POST', path: '/reports', token: 'Bearer citizen', body: benchReport() });
    expect(noStore.statusCode).toBe(503);
  });
});

describe('citizen reports', () => {
  it('accepts a structured report, routes it, and replays a retry with the same request id', async () => {
    const res = await call(handler, { method: 'POST', path: '/reports', token: 'Bearer citizen', body: shelterReport() });
    expect(res.statusCode).toBe(201);
    expect(res.body.report).toMatchObject({ reportRef: 'PAD-0001', status: 'triage', urgency: 'urgent', assetClass: 'shelter', jurisdiction: 'Bengaluru, Karnataka' });
    expect(res.body.report).not.toHaveProperty('reporterHash');
    expect(res.body.report).not.toHaveProperty('location');
    const retry = await call(handler, { method: 'POST', path: '/reports', token: 'Bearer citizen', body: shelterReport() });
    expect(retry.statusCode).toBe(200);
    expect(retry.body).toMatchObject({ replayed: true, report: { reportRef: 'PAD-0001' } });
    const conflict = await call(handler, { method: 'POST', path: '/reports', token: 'Bearer citizen', body: shelterReport({ defects: ['graffiti'] }) });
    expect(conflict.statusCode).toBe(409);
    const stored = JSON.stringify(await store.getReport('PAD-0001'));
    expect(stored).not.toContain('user_citizen');
  });

  it('rejects personal data, media and invalid input', async () => {
    const personal = await call(handler, { method: 'POST', path: '/reports', token: 'Bearer citizen', body: benchReport({ name: 'Asha', phone: '9876543210' }) });
    expect(personal.statusCode).toBe(400);
    expect(personal.body.code).toBe('ERR_PERSONAL_DATA');
    expect(personal.body.details).toEqual(['personal_field:name', 'personal_field:phone']);
    const media = await call(handler, { method: 'POST', path: '/reports', token: 'Bearer citizen', body: benchReport({ photo: 'data:image/png;base64,AAAA' }) });
    expect(media.body.code).toBe('ERR_PERSONAL_DATA');
    const invalid = await call(handler, { method: 'POST', path: '/reports', token: 'Bearer citizen', body: benchReport({ assetClass: 'lamp', note: 'free text' }) });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.body).toMatchObject({ code: 'ERR_VALIDATION', details: expect.arrayContaining(['unexpected_field:note', 'assetClass']) });
    const notJson = await call(handler, { method: 'POST', path: '/reports', token: 'Bearer citizen', body: '{nope' });
    expect(notJson.statusCode).toBe(400);
    expect((await store.listReports({ jurisdiction: '*' })).items).toEqual([]);
  });

  it('rate limits report submission per account', async () => {
    const limited = makeHandler({ submitLimiter: createRateLimiter({ limit: 1, windowMs: 60000 }) });
    expect((await call(limited, { method: 'POST', path: '/reports', token: 'Bearer citizen', body: benchReport() })).statusCode).toBe(201);
    const second = await call(limited, { method: 'POST', path: '/reports', token: 'Bearer citizen', body: benchReport({ clientRequestId: 'req-bench-0002' }) });
    expect(second.statusCode).toBe(429);
    expect(second.headers['retry-after']).toBeTruthy();
  });

  it('rate limits all calls per client address', async () => {
    const limited = makeHandler({ rateLimiter: createRateLimiter({ limit: 1, windowMs: 60000 }) });
    await call(limited);
    expect((await call(limited)).statusCode).toBe(429);
  });
});

describe('end-to-end repair workflow', () => {
  it('runs submission, supervisor validation, assignment, progress, resolution, notifications and a citizen reopen', async () => {
    await call(handler, { method: 'POST', path: '/reports', token: 'Bearer citizen', body: shelterReport() });
    const path = '/reports/PAD-0001/actions';

    clock = NOW + 60000;
    const early = await call(handler, { method: 'POST', path, token: 'Bearer supervisor-blr', body: { action: 'assign', expectedVersion: 1, crewId: 'crew-ta-1' } });
    expect(early.statusCode).toBe(409);
    expect(early.body.code).toBe('invalid_transition');

    const asReviewer = await call(handler, { method: 'POST', path, token: 'Bearer reviewer-blr', body: { action: 'approve', expectedVersion: 1, note: 'confirmed on site' } });
    expect(asReviewer.statusCode).toBe(403);

    const approved = await call(handler, { method: 'POST', path, token: 'Bearer supervisor-blr', body: { action: 'approve', expectedVersion: 1, note: 'confirmed on site' } });
    expect(approved.statusCode).toBe(200);
    expect(approved.body.report).toMatchObject({ status: 'validated', version: 2, routing: { ownerBody: 'transit_authority', urgency: 'urgent' } });
    expect(approved.body.report).not.toHaveProperty('reporterHash');

    const stale = await call(handler, { method: 'POST', path, token: 'Bearer supervisor-blr', body: { action: 'assign', expectedVersion: 1, crewId: 'crew-ta-1' } });
    expect(stale.statusCode).toBe(409);
    expect(stale.body.code).toBe('ERR_VERSION_CONFLICT');

    const wrongCrew = await call(handler, { method: 'POST', path, token: 'Bearer supervisor-blr', body: { action: 'assign', expectedVersion: 2, crewId: 'crew-mw-1' } });
    expect(wrongCrew.statusCode).toBe(409);
    expect(wrongCrew.body.code).toBe('crew_owner_mismatch');

    let version = 2;
    for (const body of [
      { action: 'assign', crewId: 'crew-ta-1' },
      { action: 'start' },
      { action: 'progress', stage: 'materials_ordered', percent: 30 },
      { action: 'resolve', evidenceRef: 'WO/TA/2026/118' },
    ]) {
      clock += 60000;
      const res = await call(handler, { method: 'POST', path, token: 'Bearer reviewer-blr', body: { ...body, expectedVersion: version } });
      expect(res.statusCode, body.action).toBe(200);
      version = res.body.report.version;
    }

    const mine = await call(handler, { path: '/my-reports', token: 'Bearer citizen' });
    expect(mine.statusCode).toBe(200);
    expect(mine.body.reports).toEqual([expect.objectContaining({ reportRef: 'PAD-0001', status: 'resolved', canReopen: true, progress: expect.objectContaining({ stage: 'materials_ordered', percent: 30 }) })]);
    expect(mine.body.notifications.map((n) => n.type)).toEqual(['status_changed', 'repair_progress', 'status_changed', 'status_changed', 'status_changed', 'report_received']);
    expect(mine.body.notifications[0]).toMatchObject({ status: 'resolved', fromStatus: 'in_repair' });
    expect(mine.body.notifications[0]).not.toHaveProperty('recipientKey');

    const otherCitizen = await call(handler, { method: 'POST', path: '/reports/PAD-0001/reopen', token: 'Bearer citizen2', body: { reason: 'Still broken today' } });
    expect(otherCitizen.statusCode).toBe(404);
    const reopened = await call(handler, { method: 'POST', path: '/reports/PAD-0001/reopen', token: 'Bearer citizen', body: { reason: 'Glass still cracked' } });
    expect(reopened.statusCode).toBe(200);
    expect(reopened.body.report.status).toBe('reopened');

    const staffNotes = await call(handler, { path: '/notifications', token: 'Bearer reviewer-blr' });
    expect(staffNotes.body.notifications.map((n) => n.type)).toEqual(['citizen_reopened', 'new_report']);
    expect((await call(handler, { path: '/notifications', token: 'Bearer reviewer-del' })).body.notifications).toEqual([]);

    const audit = await call(handler, { path: '/audit-log', token: 'Bearer reviewer-blr' });
    expect(audit.body.entries.map((e) => e.action)).toEqual(['citizen.reopen', 'staff.resolve', 'staff.progress', 'staff.start', 'staff.assign', 'staff.approve', 'report.submitted']);
    const auditText = JSON.stringify(audit.body);
    for (const id of ['user_citizen', 'user_supervisor_blr', 'user_reviewer_blr']) expect(auditText).not.toContain(id);
    expect((await call(handler, { path: '/audit-log', token: 'Bearer reviewer-del' })).body.entries).toEqual([]);

    const detail = await call(handler, { path: '/reports/PAD-0001', token: 'Bearer reviewer-blr' });
    expect(detail.body.report).toMatchObject({ status: 'reopened', auditChainIntact: true, media: { accepted: false, staffMayView: true } });
  });

  it('validates staff action input, including personal data in reasons', async () => {
    await call(handler, { method: 'POST', path: '/reports', token: 'Bearer citizen', body: benchReport() });
    const path = '/reports/PAD-0001/actions';
    const cases = [
      [{ action: 'approve', note: 'confirmed' }, 'ERR_VALIDATION'],
      [{ action: 'explode', expectedVersion: 1 }, 'ERR_VALIDATION'],
      [{ action: 'approve', expectedVersion: 1, note: 'confirmed', ownerEmail: 'x' }, 'ERR_VALIDATION'],
      [{ action: 'reject', expectedVersion: 1, reason: 'call me on 9876543210' }, 'ERR_PERSONAL_DATA'],
      [{ action: 'approve', expectedVersion: 1 }, 'note_required'],
    ];
    for (const [body, code] of cases) {
      const res = await call(handler, { method: 'POST', path, token: 'Bearer reviewer-blr', body });
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
      expect(res.body.code).toBe(code);
    }
    expect((await call(handler, { method: 'POST', path: '/reports/..%2F/actions', token: 'Bearer reviewer-blr', body: { action: 'approve', expectedVersion: 1, note: 'confirmed' } })).statusCode).toBe(400);
    expect((await call(handler, { method: 'POST', path: '/reports/PAD-0404/actions', token: 'Bearer reviewer-blr', body: { action: 'approve', expectedVersion: 1, note: 'confirmed' } })).statusCode).toBe(404);
    expect((await call(handler, { path: '/reports?status=everything', token: 'Bearer reviewer-blr' })).statusCode).toBe(400);
  });

  it('lets staff correct and approve, reject, and decide an appeal with a different person', async () => {
    await call(handler, { method: 'POST', path: '/reports', token: 'Bearer citizen', body: benchReport() });
    await call(handler, { method: 'POST', path: '/reports', token: 'Bearer citizen', body: benchReport({ clientRequestId: 'req-bench-0002', assetId: 'SYN-BLR-BEN-003' }) });
    const corrected = await call(handler, { method: 'POST', path: '/reports/PAD-0001/actions', token: 'Bearer reviewer-blr', body: { action: 'correct', expectedVersion: 1, note: 'edge is sharp', defects: ['broken_slat', 'sharp_edge'] } });
    expect(corrected.statusCode).toBe(200);
    expect(corrected.body.report).toMatchObject({ status: 'validated', urgency: 'high', review: { status: 'corrected', correctedFields: ['defects'] } });

    const noOwner = await call(handler, { method: 'POST', path: '/reports/PAD-0002/actions', token: 'Bearer reviewer-blr', body: { action: 'approve', expectedVersion: 1, note: 'confirmed' } });
    expect(noOwner.body.code).toBe('owner_required');
    const rejected = await call(handler, { method: 'POST', path: '/reports/PAD-0002/actions', token: 'Bearer supervisor-blr', body: { action: 'reject', expectedVersion: 1, reason: 'Private property bench' } });
    expect(rejected.body.report.status).toBe('rejected');
    const appeal = await call(handler, { method: 'POST', path: '/reports/PAD-0002/appeal', token: 'Bearer citizen', body: { reason: 'It is on the public footpath' } });
    expect(appeal.statusCode).toBe(200);
    expect(appeal.body.report).toMatchObject({ appealStatus: 'open', canAppeal: false });
    const sameStaff = await call(handler, { method: 'POST', path: '/reports/PAD-0002/actions', token: 'Bearer supervisor-blr', body: { action: 'resolve_appeal', expectedVersion: 3, outcome: 'overturn' } });
    expect(sameStaff.statusCode).toBe(403);
    expect(sameStaff.body.code).toBe('four_eyes');
    const decided = await call(handler, { method: 'POST', path: '/reports/PAD-0002/actions', token: 'Bearer supervisor2-blr', body: { action: 'resolve_appeal', expectedVersion: 3, outcome: 'overturn' } });
    expect(decided.statusCode).toBe(200);
    expect(decided.body.report.status).toBe('triage');
  });

  it('merges a duplicate report into the earlier one', async () => {
    await call(handler, { method: 'POST', path: '/reports', token: 'Bearer citizen', body: benchReport() });
    clock += 60000;
    const second = await call(handler, { method: 'POST', path: '/reports', token: 'Bearer citizen2', body: benchReport({ clientRequestId: 'req-bench-0009' }) });
    expect(second.statusCode).toBe(201);
    const detail = await call(handler, { path: '/reports/PAD-0002', token: 'Bearer reviewer-blr' });
    expect(detail.body.report.duplicates).toEqual([expect.objectContaining({ reportId: 'PAD-0001' })]);
    expect(detail.body.report.flags).toContain('possible_duplicate');
    const merged = await call(handler, { method: 'POST', path: '/reports/PAD-0002/merge', token: 'Bearer reviewer-blr', body: { primaryReportId: 'PAD-0001', expectedVersion: 1, primaryExpectedVersion: 1 } });
    expect(merged.statusCode).toBe(200);
    expect(merged.body.duplicate).toMatchObject({ status: 'duplicate_merged', mergedInto: 'PAD-0001' });
    expect(merged.body.primary.mergedFrom).toEqual(['PAD-0002']);
    const mine = await call(handler, { path: '/my-reports', token: 'Bearer citizen2' });
    expect(mine.body.reports[0].status).toBe('duplicate_merged');
    expect(mine.body.notifications[0]).toMatchObject({ type: 'status_changed', status: 'duplicate_merged' });
    const again = await call(handler, { method: 'POST', path: '/reports/PAD-0002/merge', token: 'Bearer reviewer-blr', body: { primaryReportId: 'PAD-0001', expectedVersion: 2, primaryExpectedVersion: 2 } });
    expect(again.statusCode).toBe(409);
  });
});

describe('dispatcher wiring (api/[...path].js)', () => {
  // The full default export also runs the gateway middleware, which currently recurses on
  // res.status when called in-process (tests/public-toilets.test.js fails the same way on
  // main). The route map and the CSRF/Origin layer are exercised without it here.
  const dispatcher = withRequestSecurity(createApiDispatcher({ gatewayMiddleware: null, backpressureMiddleware: null }), { allowMissingOrigin: true });

  it('routes nested public-asset-damage paths to the handler', async () => {
    const res = mockRes();
    await dispatcher({ method: 'GET', headers: {}, url: '/api/public-asset-damage/registry?assetClass=shelter', query: { path: ['public-asset-damage', 'registry'], assetClass: 'shelter' } }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body.assets.length).toBeGreaterThan(0);
    expect(res.body.assets.every((a) => a.assetClass === 'shelter')).toBe(true);
  });

  it('keeps the Origin check on mutations in the exported entry point', async () => {
    const res = mockRes();
    await apiRouter(
      { method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, url: '/api/public-asset-damage/reports', query: { path: ['public-asset-damage', 'reports'] }, body: benchReport() },
      res
    );
    expect(res.statusCode).toBe(403);
  });

  it('still requires sign-in when the request passes the Origin check', async () => {
    const res = mockRes();
    await dispatcher(
      { method: 'POST', headers: { 'content-type': 'application/json' }, url: '/api/public-asset-damage/reports', query: { path: ['public-asset-damage', 'reports'] }, body: benchReport() },
      res
    );
    expect(res.statusCode).toBe(401);
  });
});

import { beforeEach, describe, expect, it } from 'vitest';
import { actorReference, createFloodDepthReportsHandler } from '../api/_lib/handlers/flood-depth-reports.js';
import { InMemoryFloodDepthStore } from '../api/_lib/floodDepthReportStore.js';
import { createRateLimiter } from '../api/_lib/abuseGuard.js';
import { createSyntheticFixtureProvider, createManualEntryProvider, createCompositeProvider } from '../src/services/floodEvidenceProviders.js';
import { verifyAuditChain } from '../src/services/floodReportWorkflowService.js';

// Synthetic users, areas and readings only.
const START = Date.parse('2026-12-08T10:00:00.000Z');
const USERS = {
  'Bearer resident-token': { actorId: 'user_resident_1', role: 'citizen', jurisdiction: '' },
  'Bearer resident-two': { actorId: 'user_resident_2', role: 'citizen', jurisdiction: '' },
  'Bearer duty-north': { actorId: 'user_duty_north', role: 'duty_officer', jurisdiction: 'demo-city-north' },
  'Bearer emergency-north': { actorId: 'user_emerg_north', role: 'emergency_officer', jurisdiction: 'demo-city-north' },
  'Bearer emergency-south': { actorId: 'user_emerg_south', role: 'emergency_officer', jurisdiction: 'demo-city-south' },
  'Bearer officer-no-scope': { actorId: 'user_no_scope', role: 'emergency_officer', jurisdiction: '' },
};

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) {
      this.headers[k] = v;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

function setup({ store = new InMemoryFloodDepthStore(), getStore, reportLimit = 50, evidence = 'fixtures' } = {}) {
  let clock = START;
  let n = 0;
  const provider = evidence === 'none'
    ? createManualEntryProvider({ listReadings: (q) => store.listReadings(q) })
    : createCompositeProvider([createSyntheticFixtureProvider(), createManualEntryProvider({ listReadings: (q) => store.listReadings(q) })]);
  const handler = createFloodDepthReportsHandler({
    getStore: getStore || (async () => store),
    rateLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
    reportLimiter: createRateLimiter({ limit: reportLimit, windowMs: 60000, now: () => clock }),
    evidenceProvider: provider,
    now: () => clock,
    newId: (prefix) => `${prefix}-${String(++n).padStart(20, '0')}`.replace(/^(FD[A-Z])-0*(\d+)$/, (_, p, d) => `${p}-${d.padStart(20, 'a').slice(-20)}`),
    verifyActor: async (req) => {
      const header = req.headers?.authorization;
      if (!header) return { ok: false, status: 401, error: 'unauthenticated' };
      const u = USERS[header];
      return u ? { ok: true, ...u } : { ok: false, status: 401, error: 'invalid_token' };
    },
  });
  const call = async (method, path, { body, auth, headers = {} } = {}) => {
    const res = mockRes();
    await handler({ method, url: `/api/flood-depth-reports${path}`, headers: { ...(auth ? { authorization: `Bearer ${auth}` } : {}), ...headers }, body }, res);
    return res;
  };
  return { call, store, advance: (minutes) => { clock += minutes * 60000; } };
}

const ago = (m) => new Date(START - m * 60000).toISOString();
const markerReport = (over = {}) => ({
  areaId: 'demo-ward-01',
  siteId: 'RS-W01-UNDERPASS',
  observedAt: ago(10),
  measurement: { type: 'reference', referenceObjectId: 'depth-post', visibleAboveWaterCm: 70, readingToleranceCm: 5 },
  ...over,
});

describe('flood-depth-reports API (#2748)', () => {
  let ctx;
  beforeEach(() => {
    ctx = setup();
  });

  it('serves public reference data without sign-in and says when storage is not persistent', async () => {
    const res = await ctx.call('GET', '?locale=hi');
    expect(res.statusCode).toBe(200);
    expect(res.headers['Cache-Control']).toBe('no-store');
    expect(res.body.storage).toEqual({ kind: 'memory', persistent: false });
    expect(res.body.areas.map((a) => a.areaId)).toEqual(['demo-ward-01', 'demo-ward-02', 'demo-ward-07', 'demo-ward-09']);
    expect(res.body.areas[0].label).toContain('वार्ड');
    expect(res.body.sites.find((s) => s.siteId === 'RS-W09-CULVERT').calibrationStatus).toBe('expired');
  });

  it('requires sign-in to submit and rejects invalid input and personal data without storing it', async () => {
    expect((await ctx.call('POST', '/reports', { body: markerReport() })).statusCode).toBe(401);
    expect((await ctx.call('POST', '/reports', { body: markerReport(), auth: 'forged' })).statusCode).toBe(401);
    const bad = await ctx.call('POST', '/reports', { body: markerReport({ areaId: 'nowhere' }), auth: 'resident-token' });
    expect(bad.statusCode).toBe(400);
    expect(bad.body.error).toBe('invalid_report');
    expect(bad.body.details).toContainEqual({ field: 'areaId', code: 'unknown_area' });
    const pii = await ctx.call('POST', '/reports', { body: { ...markerReport(), landmark: 'call me on 9876543210' }, auth: 'resident-token' });
    expect(pii.statusCode).toBe(400);
    expect(pii.body.error).toBe('personal_data_not_accepted');
    expect(JSON.stringify(pii.body)).not.toContain('9876543210');
    const key = await ctx.call('POST', '/reports', { body: { ...markerReport(), reporterName: 'Someone' }, auth: 'resident-token' });
    expect(key.body.error).toBe('personal_data_not_accepted');
    expect((await ctx.call('POST', '/reports', { body: 'not json', auth: 'resident-token' })).body.error).toBe('invalid_body');
    expect(await ctx.store.listReports({ sinceMs: 0 })).toEqual([]);
  });

  it('accepts a report, assesses the area with the estimation service, and tracks its status by receipt', async () => {
    const res = await ctx.call('POST', '/reports?locale=en', { body: markerReport(), auth: 'resident-token' });
    expect(res.statusCode).toBe(201);
    const receipt = res.body.report.id;
    expect(receipt).toMatch(/^FDR-[a-f0-9]{20}$/);
    expect(res.body.status).toMatchObject({ usedAs: 'depth_reading', assessment: { status: 'pending_approval', level: null } });
    const stored = await ctx.store.getReport(receipt);
    expect(JSON.stringify(stored)).not.toContain('user_resident_1');
    const status = await ctx.call('GET', `/reports/${receipt}/status`);
    expect(status.statusCode).toBe(200);
    expect(status.body.status.timeline.map((s) => s.step)).toEqual(['received', 'assessed', 'pending_approval']);
    expect((await ctx.call('GET', '/reports/FDR-bad/status')).statusCode).toBe(400);
    expect((await ctx.call('GET', '/reports/FDR-ffffffffffffffffffff/status')).statusCode).toBe(404);
  });

  it('replays an idempotent submission and refuses the same key with a different report', async () => {
    const headers = { 'idempotency-key': 'flood-key-0001' };
    const a = await ctx.call('POST', '/reports', { body: markerReport(), auth: 'resident-token', headers });
    const b = await ctx.call('POST', '/reports', { body: markerReport(), auth: 'resident-token', headers });
    expect(b.statusCode).toBe(200);
    expect(b.body.replayed).toBe(true);
    expect(b.body.report.id).toBe(a.body.report.id);
    const c = await ctx.call('POST', '/reports', { body: markerReport({ observedAt: ago(12) }), auth: 'resident-token', headers });
    expect(c.statusCode).toBe(409);
    const otherUser = await ctx.call('POST', '/reports', { body: markerReport(), auth: 'resident-two', headers });
    expect(otherUser.statusCode).toBe(201);
    expect(otherUser.body.report.id).not.toBe(a.body.report.id);
    expect((await ctx.call('POST', '/reports', { body: markerReport(), auth: 'resident-token', headers: { 'idempotency-key': 'x' } })).statusCode).toBe(400);
  });

  it('assesses a replayed report whose first attempt stopped before the assessment', async () => {
    const store = new InMemoryFloodDepthStore();
    const realCreate = store.createAssessment.bind(store);
    store.createAssessment = async () => {
      throw new Error('disk full');
    };
    const flaky = setup({ store });
    const headers = { 'idempotency-key': 'flood-key-retry' };
    const first = await flaky.call('POST', '/reports', { body: markerReport(), auth: 'resident-token', headers });
    expect(first.statusCode).toBe(503);
    store.createAssessment = realCreate;
    const retry = await flaky.call('POST', '/reports', { body: markerReport(), auth: 'resident-token', headers });
    expect(retry.statusCode).toBe(200);
    expect(retry.body.replayed).toBe(true);
    expect(retry.body.status.assessment.status).toBe('pending_approval');
    expect((await store.listReports({ sinceMs: 0 }))).toHaveLength(1);
  });

  it('limits reports per signed-in person', async () => {
    const limited = setup({ reportLimit: 2 });
    await limited.call('POST', '/reports', { body: markerReport(), auth: 'resident-token' });
    await limited.call('POST', '/reports', { body: markerReport(), auth: 'resident-token' });
    const third = await limited.call('POST', '/reports', { body: markerReport(), auth: 'resident-token' });
    expect(third.statusCode).toBe(429);
    expect(third.headers['Retry-After']).toBeDefined();
    expect((await limited.call('POST', '/reports', { body: markerReport(), auth: 'resident-two' })).statusCode).toBe(201);
  });

  it('keeps the officer dashboard and audit log away from residents, unscoped officers and other jurisdictions', async () => {
    await ctx.call('POST', '/reports', { body: markerReport(), auth: 'resident-token' });
    expect((await ctx.call('GET', '/dashboard')).statusCode).toBe(401);
    expect((await ctx.call('GET', '/dashboard', { auth: 'resident-token' })).body.error).toBe('officer_role_required');
    expect((await ctx.call('GET', '/dashboard', { auth: 'officer-no-scope' })).body.error).toBe('no_jurisdiction_assigned');
    expect((await ctx.call('GET', '/audit-log', { auth: 'resident-token' })).statusCode).toBe(403);
    const south = await ctx.call('GET', '/dashboard', { auth: 'emergency-south' });
    expect(south.statusCode).toBe(200);
    expect(south.body.assessments).toEqual([]);
    const north = await ctx.call('GET', '/dashboard', { auth: 'duty-north' });
    expect(north.body.assessments).toHaveLength(1);
    expect(north.body.assessments[0].reports).toHaveLength(1);
    const id = north.body.assessments[0].id;
    const cross = await ctx.call('POST', `/assessments/${id}/decision`, { body: { decision: 'approve', note: 'Seen from bridge' }, auth: 'emergency-south' });
    expect(cross.statusCode).toBe(403);
    expect(cross.body.error).toBe('outside_jurisdiction');
    expect((await ctx.call('POST', `/assessments/${id}/decision`, { body: { decision: 'approve', note: 'Seen from bridge' }, auth: 'resident-token' })).statusCode).toBe(403);
    expect((await ctx.call('POST', '/assessments/not-an-id/decision', { body: { decision: 'approve', note: 'x' }, auth: 'duty-north' })).statusCode).toBe(400);
  });

  it('needs an emergency officer to approve a warning, then publishes it and notifies the public', async () => {
    await ctx.call('POST', '/reports', { body: markerReport(), auth: 'resident-token' });
    const before = await ctx.call('GET', '/advisories');
    const w1 = before.body.areas.find((a) => a.areaId === 'demo-ward-01');
    expect(w1).toMatchObject({ current: null, underReview: true });
    const id = (await ctx.call('GET', '/dashboard', { auth: 'duty-north' })).body.assessments[0].id;
    const duty = await ctx.call('POST', `/assessments/${id}/decision`, { body: { decision: 'approve', note: 'Looks right' }, auth: 'duty-north' });
    expect(duty.statusCode).toBe(403);
    expect(duty.body.error).toBe('forbidden');
    const shortNote = await ctx.call('POST', `/assessments/${id}/decision`, { body: { decision: 'approve', note: 'ok' }, auth: 'emergency-north' });
    expect(shortNote.statusCode).toBe(400);
    const ok = await ctx.call('POST', `/assessments/${id}/decision`, { body: { decision: 'approve', note: 'Confirmed by patrol' }, auth: 'emergency-north' });
    expect(ok.statusCode).toBe(200);
    expect(ok.body.assessment.status).toBe('published');
    expect(ok.body.assessment.alert.role).toBe('alert');
    const again = await ctx.call('POST', `/assessments/${id}/decision`, { body: { decision: 'reject', note: 'Changed my mind' }, auth: 'emergency-north' });
    expect(again.statusCode).toBe(409);
    const after = await ctx.call('GET', '/advisories?locale=hi');
    const current = after.body.areas.find((a) => a.areaId === 'demo-ward-01').current;
    expect(current).toMatchObject({ level: 'warning', depthRangeCm: { lowCm: 35, highCm: 65 } });
    expect(current.alert.text).toContain('बाढ़ चेतावनी');
    const notes = await ctx.call('GET', '/notifications');
    expect(notes.body.notifications).toEqual([expect.objectContaining({ kind: 'advisory_published', level: 'warning', ariaLive: 'assertive' })]);
    ctx.advance(31);
    const expired = await ctx.call('GET', '/advisories');
    expect(expired.body.areas.find((a) => a.areaId === 'demo-ward-01').current).toBeNull();
  });

  it('lets an officer correct a pending advisory up to its possible level, and never above what the evidence allows', async () => {
    await ctx.call('POST', '/reports', { body: markerReport(), auth: 'resident-token' });
    const id = (await ctx.call('GET', '/dashboard', { auth: 'emergency-north' })).body.assessments[0].id;
    // possibleLevel was emergency_candidate and heavy rain is a second kind of evidence, so the rules allow it.
    const upToPossible = await ctx.call('POST', `/assessments/${id}/correction`, { body: { lowCm: 60, highCm: 80, note: 'Deeper at the marker' }, auth: 'emergency-north' });
    expect(upToPossible.statusCode).toBe(200);
    expect(upToPossible.body.assessment.advisory.level).toBe('emergency_candidate');
    const ctx2 = setup();
    await ctx2.call('POST', '/reports', { body: { areaId: 'demo-ward-02', observedAt: ago(5), measurement: { type: 'visual', band: 'knee' } }, auth: 'resident-token' });
    const watchId = (await ctx2.call('GET', '/dashboard', { auth: 'duty-north' })).body.assessments[0].id;
    const exceed = await ctx2.call('POST', `/assessments/${watchId}/correction`, { body: { lowCm: 40, highCm: 50, note: 'Looks deeper' }, auth: 'duty-north' });
    expect(exceed.statusCode).toBe(422);
    expect(exceed.body.error).toBe('correction_exceeds_evidence');
    const lower = await ctx2.call('POST', `/assessments/${watchId}/correction`, { body: { lowCm: 15, highCm: 20, note: 'Measured on patrol' }, auth: 'duty-north' });
    expect(lower.statusCode).toBe(200);
    expect(lower.body.assessment.correction.to.level).toBe('watch');
    const pub = await ctx2.call('GET', '/notifications');
    expect(pub.body.notifications[0].kind).toBe('advisory_corrected');
  });

  it('accepts official readings from officers in scope and feeds them into a new assessment', async () => {
    const quiet = setup({ evidence: 'none' });
    const resident = await quiet.call('POST', '/readings', { body: { kind: 'gauge', areaId: 'demo-ward-07', gaugeId: 'G-1', depthCm: 22, observedAt: ago(2) }, auth: 'resident-token' });
    expect(resident.statusCode).toBe(403);
    const wrongArea = await quiet.call('POST', '/readings', { body: { kind: 'gauge', areaId: 'demo-ward-07', gaugeId: 'G-1', depthCm: 22, observedAt: ago(2) }, auth: 'emergency-north' });
    expect(wrongArea.body.error).toBe('outside_jurisdiction');
    const invalid = await quiet.call('POST', '/readings', { body: { kind: 'gauge', areaId: 'demo-ward-07', gaugeId: 'G-1', depthCm: -4, observedAt: ago(2) }, auth: 'emergency-south' });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.body.details).toContainEqual({ field: 'depthCm', code: 'out_of_range' });
    const ok = await quiet.call('POST', '/readings', { body: { kind: 'gauge', areaId: 'demo-ward-07', gaugeId: 'G-1', depthCm: 22, observedAt: ago(2) }, auth: 'emergency-south' });
    expect(ok.statusCode).toBe(201);
    expect(ok.body.reading.enteredByRef).toBe(actorReference('user_emerg_south'));
    expect(ok.body.assessment.advisory.sources).toEqual([expect.objectContaining({ kind: 'sensor', id: 'G-1' })]);
    expect(ok.body.assessment.status).toBe('published');
    const rain = await quiet.call('POST', '/readings', { body: { kind: 'rainfall', areaId: 'demo-ward-07', mmPerHour: 40, observedAt: ago(1) }, auth: 'emergency-south' });
    expect(rain.body.assessment.advisory.sources.map((s) => s.kind)).toEqual(['sensor', 'rainfall']);
    const re = await quiet.call('POST', '/areas/demo-ward-07/reassess', { auth: 'emergency-south' });
    expect(re.statusCode).toBe(201);
    expect((await quiet.call('POST', '/areas/nowhere/reassess', { auth: 'emergency-south' })).statusCode).toBe(404);
    expect((await quiet.call('POST', '/areas/demo-ward-01/reassess', { auth: 'emergency-south' })).statusCode).toBe(403);
  });

  it('writes a verifiable audit trail without raw user ids, names or contact details', async () => {
    await ctx.call('POST', '/reports', { body: { ...markerReport(), landmark: 'Near the temple gate' }, auth: 'resident-token' });
    const id = (await ctx.call('GET', '/dashboard', { auth: 'emergency-north' })).body.assessments[0].id;
    await ctx.call('POST', `/assessments/${id}/decision`, { body: { decision: 'reject', note: 'Marker misread by reporter' }, auth: 'emergency-north' });
    const log = await ctx.call('GET', '/audit-log?limit=50', { auth: 'emergency-north' });
    expect(log.statusCode).toBe(200);
    const types = log.body.entries.map((e) => e.type).reverse();
    expect(types).toEqual(['flood.report_received', 'flood.assessment_created', 'review.enqueued', 'review.rejected', 'flood.advisory_decided']);
    const text = JSON.stringify(log.body.entries);
    for (const forbidden of ['user_resident_1', 'user_emerg_north', 'temple', 'Marker misread']) expect(text).not.toContain(forbidden);
    expect(log.body.entries.find((e) => e.type === 'review.rejected').actorRef).toBe(actorReference('user_emerg_north'));
    expect(verifyAuditChain(await ctx.store.allAuditForTests())).toEqual({ ok: true, brokenAt: null });
  });

  it('answers 503 for data routes when storage is unavailable but still serves reference data', async () => {
    const down = setup({ getStore: async () => { const e = new Error('storage_unavailable'); e.code = 'storage_unavailable'; throw e; } });
    const meta = await down.call('GET', '');
    expect(meta.statusCode).toBe(200);
    expect(meta.body.storage).toEqual({ kind: 'unavailable', persistent: false });
    const post = await down.call('POST', '/reports', { body: markerReport(), auth: 'resident-token' });
    expect(post.statusCode).toBe(503);
    expect((await down.call('GET', '/advisories')).statusCode).toBe(503);
  });

  it('returns 404 for unknown routes', async () => {
    expect((await ctx.call('GET', '/nothing-here', { auth: 'resident-token' })).statusCode).toBe(404);
  });
});

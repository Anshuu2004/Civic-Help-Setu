import { describe, it, expect } from 'vitest';
import {
  sha256Hex, stableStringify, createAuditLog, verifyAuditChain, fitCalibration, calibrateScore,
  evaluateClassifier, seededRandom, runInferenceSafely, retentionDecision, applyRetention,
  findForbiddenContent, sanitizeNote, createReviewQueue, createMessageCatalog, haversineM,
  validateReport, validateModelOutput, buildTriage, createProvenance, dbscan, convexBoundary,
  evaluateHotspotRule, eligibleReports, wardHeatmap, createHotspotRegistry, explainTriage,
  metricsFingerprint, createDumpingHotspotService, DEFAULT_POLICY, ROLE_PERMISSIONS, MESSAGES,
  TASK_TYPES, WASTE_TYPES, VISION_LABELS,
  validateCitizenReport, safeHexKey, INSPECTION_STATUS_FLOW, INSPECTION_OUTCOMES, CITIZEN_REPORT_SCHEMA_VERSION,
} from './dumpingHotspotService.js';

// All fixtures are SYNTHETIC: invented coordinates, wards, hashes and model scores.
const NOW_MS = Date.parse('2026-12-08T12:00:00Z');
const WARDS = ['W1', 'W2'];
const HASH = (n) => sha256Hex(`synthetic-dumping-image-${n}`);
const clock = () => { let n = 0; return () => `2026-12-08T12:00:${String(n++ % 60).padStart(2, '0')}Z`; };
const STEPS = fitCalibration(Array.from({ length: 200 }, (_, i) => ({ score: (i % 100) / 100, correct: (i % 100) / 100 > 0.5 })), 10).steps;
const mk = (n, over = {}) => ({
  reportId: `r-${n}`, wardId: 'W1', location: { lat: 30.7, lon: 76.7 }, capturedAt: '2026-12-07T09:00:00Z',
  wasteType: 'bulk', reporterBucket: `b-${n}`,
  image: { sha256: HASH(n), widthPx: 640, heightPx: 480, privacy: { facesMasked: true, platesMasked: true, maskVersion: 'mask-1' } },
  ...over,
});
// The synthetic model answers by image hash so tests control strong and weak evidence.
const labelByHash = new Map();
const infer = ({ imageSha256 }) => ({ modelVersion: 'synthetic-dump-model-0', label: labelByHash.get(imageSha256) || 'dumping', score: 0.95 });
const build = (over = {}) => createDumpingHotspotService({ wards: WARDS, inferFn: infer, calibrationSteps: STEPS, now: clock(), nowMs: () => NOW_MS, ...over });
const rev = { id: 'u-rev', role: 'reviewer' }; const sup = { id: 'u-sup', role: 'supervisor' }; const rep = { id: 'u-rep', role: 'reporter' };
const cluster = [
  [0, 30.700, 76.700, '2026-12-05T09:00:00Z'], [1, 30.701, 76.700, '2026-12-06T09:00:00Z'], [2, 30.700, 76.701, '2026-12-07T09:00:00Z'],
  [3, 30.701, 76.701, '2026-12-07T10:00:00Z'], [4, 30.7005, 76.7005, '2026-12-07T11:00:00Z'],
];
async function seed(s) {
  for (const [n, lat, lon, at] of cluster) await s.submit(mk(n, { location: { lat, lon }, capturedAt: at }));
}

describe('shared primitives', () => {
  it('SHA-256 vectors, stable stringify, ASCII messages', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(stableStringify({ b: 1, a: 2 })).toBe(stableStringify({ a: 2, b: 1 }));
    for (const t of Object.values(MESSAGES)) expect(/^[\x20-\x7e]+$/.test(t)).toBe(true);
  });
  it('forbidden-content scan and notes', () => {
    expect(findForbiddenContent({ plateNumber: 'x', a: 'x@y.co', b: 'data:image/png;base64,AA', hash: HASH(1) })).toHaveLength(3);
    expect(sanitizeNote('call 9876543210').ok).toBe(false);
  });
  it('audit chain tamper detection', () => {
    const a = createAuditLog({ now: clock() }); ['a.1', 'a.2', 'a.3'].forEach((t) => a.append(t));
    expect(a.verify().ok).toBe(true);
    const e = a.entries(); e[0].type = 'x.y';
    expect(verifyAuditChain(e).brokenAt).toBe(1);
    expect(() => a.append('x', { data: { phone: '1' } })).toThrow();
  });
  it('calibration, retention, fallback wrapper, catalog', async () => {
    expect(calibrateScore(STEPS, 0.99)).toBe(1);
    expect(calibrateScore(STEPS, -1)).toBeNull();
    const s = DEFAULT_POLICY.retentionDays;
    expect(retentionDecision({ id: 'x', class: 'raw_report', createdAt: '2026-10-08T12:00:00Z' }, NOW_MS, s).action).toBe('purge');
    expect(retentionDecision({ id: 'x', class: 'raw_report', createdAt: '2026-10-09T12:00:01Z' }, NOW_MS, s).action).toBe('retain');
    expect(retentionDecision({ id: 'x', class: 'raw_report', createdAt: '2020-01-01T00:00:00Z', legalHold: true }, NOW_MS, s).action).toBe('retain');
    expect(applyRetention([{ id: 'x', class: 'dismissed_report', createdAt: '2020-01-01T00:00:00Z', n: 'q' }], NOW_MS, s).tombstones[0].contentHash).toHaveLength(64);
    expect((await runInferenceSafely(() => { throw new Error('x'); }, {})).fallbackReason).toBe('inference_error');
    expect((await runInferenceSafely(() => new Promise(() => {}), {}, { timeoutMs: 15 })).fallbackReason).toBe('inference_timeout');
    expect((await runInferenceSafely(() => ({}), {}, { validateOutput: validateModelOutput })).fallbackReason).toBe('inference_output_invalid');
    const c = createMessageCatalog({ a: 'Hi' }); c.register('es', {});
    expect(c.t('es', 'a')).toBe('Hi');
  });
});

describe('report validation', () => {
  const v = (r) => validateReport(r, { wards: WARDS, nowMs: NOW_MS });
  it('accepts valid and coarsens to 3 decimals, hash only', () => {
    const r = v(mk(1, { location: { lat: 30.70049, lon: 76.70051 } }));
    expect(r.ok).toBe(true);
    expect(r.report.location).toEqual({ lat: 30.7, lon: 76.701 });
    expect(r.report.imageSha256).toBe(HASH(1));
  });
  it('rejects unmasked, pixels, biometric, unknown ward, bad enums, stale and future times', () => {
    const bad = mk(1); bad.image.privacy.facesMasked = false;
    expect(v(bad).errors.join()).toContain('masked');
    expect(v(mk(1, { imageData: 'x' })).ok).toBe(false);
    expect(v(mk(1, { faceTemplate: [1] })).ok).toBe(false);
    expect(v(mk(1, { licensePlate: 'x' })).ok).toBe(false);
    expect(v(mk(1, { wardId: 'W9' })).errors.join()).toContain('wardId');
    expect(v(mk(1, { wasteType: 'gold' })).ok).toBe(false);
    expect(v(mk(1, { capturedAt: '2026-12-09T00:00:00Z' })).errors.join()).toContain('future');
    expect(v(mk(1, { capturedAt: '2026-10-01T00:00:00Z' })).errors.join()).toContain('old');
    expect(v(mk(1, { extra: 1 })).errors.join()).toContain('unknown field');
    expect(v(mk(1, { location: { lat: 'x', lon: 0 } })).ok).toBe(false);
    expect(v(null).ok).toBe(false);
    const noPriv = mk(1); delete noPriv.image.privacy;
    expect(v(noPriv).ok).toBe(false);
  });
});

describe('triage', () => {
  const inf = (label, score) => ({ ok: true, output: { modelVersion: 'm', label, score } });
  it('strong only for high-band dumping', () => {
    expect(buildTriage({ inference: inf('dumping', 0.9), calibrationSteps: STEPS }).strong).toBe(true);
    expect(buildTriage({ inference: inf('clean', 0.9), calibrationSteps: STEPS }).strong).toBe(false);
    const at = (rate) => buildTriage({ inference: inf('dumping', 0.5), calibrationSteps: [{ lo: 0, hi: 1, rate, n: 1 }] });
    expect(at(0.85).strong).toBe(true);
    expect(at(0.8499)).toMatchObject({ strong: false, confidenceBand: 'medium' });
    expect(at(0.4999)).toMatchObject({ confidenceBand: 'low', suggestedLabel: null });
  });
  it('is advisory, drops uncalibrated scores and falls back on failure', () => {
    const t = buildTriage({ inference: inf('dumping', 0.9), calibrationSteps: null });
    expect(t).toMatchObject({ suggestedLabel: null, advisory: true, humanConfirmationRequired: true });
    expect(buildTriage({ inference: { ok: false, fallbackReason: 'inference_timeout' } })).toMatchObject({ mode: 'manual_fallback', strong: false });
    expect(explainTriage(buildTriage({ inference: null })).lines[0]).toContain('reviewer');
  });
  it('validates the contract', () => {
    for (const l of VISION_LABELS) expect(validateModelOutput({ modelVersion: 'm', label: l, score: 0 })).toBeNull();
    expect(validateModelOutput({ modelVersion: 'm', label: 'fine', score: 0 })).toBeTruthy();
    expect(validateModelOutput({ modelVersion: 'm', label: 'dumping', score: 2 })).toBeTruthy();
  });
});

describe('clustering and boundary', () => {
  const pts = (list) => list.map(([id, lat, lon]) => ({ id, lat, lon }));
  it('dbscan finds a dense cluster, leaves isolated points as noise, is order independent', () => {
    const list = pts([['a', 30.7, 76.7], ['b', 30.7005, 76.7], ['c', 30.7, 76.7005], ['d', 30.8, 76.8]]);
    const r = dbscan(list, { epsM: 150, minPts: 3 });
    expect(r.clusters).toEqual([['a', 'b', 'c']]);
    expect(r.noise).toEqual(['d']);
    expect(dbscan([...list].reverse(), { epsM: 150, minPts: 3 })).toEqual(r);
  });
  it('eps boundary: a point just inside links, just outside does not', () => {
    const base = [['a', 30.7, 76.7], ['b', 30.7, 76.7], ['c', 30.7, 76.7]];
    const d = (lonDelta) => haversineM({ lat: 30.7, lon: 76.7 }, { lat: 30.7, lon: 76.7 + lonDelta });
    const inside = 150 / d(0.001) * 0.001 * 0.99; const outside = 150 / d(0.001) * 0.001 * 1.01;
    expect(dbscan(pts([...base, ['x', 30.7, 76.7 + inside]]), { epsM: 150, minPts: 4 }).clusters).toHaveLength(1);
    expect(dbscan(pts([...base, ['x', 30.7, 76.7 + outside]]), { epsM: 150, minPts: 4 }).clusters).toHaveLength(0);
  });
  it('border points join a cluster and two separate clusters stay separate', () => {
    const list = pts([['a', 30.7, 76.7], ['b', 30.7, 76.7], ['c', 30.7, 76.7], ['e', 30.7012, 76.7], ['f', 30.9, 76.9], ['g', 30.9, 76.9], ['h', 30.9, 76.9]]);
    const r = dbscan(list, { epsM: 150, minPts: 3 });
    expect(r.clusters).toHaveLength(2);
    expect(r.clusters[0]).toEqual(['a', 'b', 'c', 'e']);
  });
  it('rejects oversized inputs and handles empty input', () => {
    expect(() => dbscan(pts([['a', 0, 0], ['b', 0, 0]]), { epsM: 1, minPts: 1, maxPoints: 1 })).toThrow();
    expect(dbscan([], { epsM: 100, minPts: 3 })).toEqual({ clusters: [], noise: [] });
  });
  it('convex boundary has area, contains the points and works for one point', () => {
    const b = convexBoundary([{ lat: 30.7, lon: 76.7 }, { lat: 30.701, lon: 76.7 }, { lat: 30.7, lon: 76.701 }]);
    expect(b.vertices.length).toBeGreaterThanOrEqual(4);
    expect(b.areaM2).toBeGreaterThan(5000);
    const one = convexBoundary([{ lat: 30.7, lon: 76.7 }]);
    expect(one.areaM2).toBe(2500);
    expect(convexBoundary([])).toEqual({ vertices: [], areaM2: 0, centroid: null });
    expect(stableStringify(convexBoundary([{ lat: 30.7, lon: 76.7 }, { lat: 30.701, lon: 76.7 }]))).toBe(stableStringify(convexBoundary([{ lat: 30.701, lon: 76.7 }, { lat: 30.7, lon: 76.7 }])));
  });
});

describe('threshold rule and eligibility', () => {
  const m = (n, over = {}) => ({ reportId: `r${n}`, reporterBucket: `b${n}`, imageSha256: HASH(n), capturedAt: `2026-12-0${(n % 5) + 1}T09:00:00Z`, strong: true, ...over });
  it('meets and fails at each boundary', () => {
    expect(evaluateHotspotRule([m(1), m(2), m(3)]).meets).toBe(true);
    expect(evaluateHotspotRule([m(1), m(2)]).failures).toContain('too_few_distinct_reporters');
    expect(evaluateHotspotRule([m(1), m(1, { reportId: 'x' }), m(1, { reportId: 'y' })]).failures).toContain('too_few_distinct_reporters');
    const sameDay = [m(1, { capturedAt: '2026-12-01T01:00:00Z' }), m(2, { capturedAt: '2026-12-01T05:00:00Z' }), m(3, { capturedAt: '2026-12-01T09:00:00Z' })];
    expect(evaluateHotspotRule(sameDay).failures).toContain('too_few_distinct_days');
    expect(evaluateHotspotRule([m(1, { strong: false }), m(2, { strong: false }), m(3, { strong: true })]).failures).toContain('too_few_strong_reports');
    expect(evaluateHotspotRule([m(1, { strong: false, humanLabel: 'dumping' }), m(2, { strong: false, humanLabel: 'dumping' }), m(3)]).meets).toBe(true);
  });
  it('windows reports and drops human-rejected and model-clean ones', () => {
    const r = (id, at, over = {}) => ({ reportId: id, capturedAt: at, ...over });
    const list = [r('a', '2026-12-07T00:00:00Z'), r('b', '2026-11-08T12:00:00Z'), r('c', '2026-11-08T11:59:59Z'), r('d', '2026-12-07T00:00:00Z', { humanLabel: 'not_dumping' }), r('e', '2026-12-07T00:00:00Z', { suggestedLabel: 'clean' }), r('f', '2026-12-09T00:00:00Z'), r('g', 'junk')];
    expect(eligibleReports(list, NOW_MS).map((x) => x.reportId)).toEqual(['a', 'b']);
  });
});

describe('heatmap', () => {
  it('suppresses cells with too few distinct reporters and normalises intensity', () => {
    const r = (id, bucket, lat, lon, ward = 'W1') => ({ reportId: id, reporterBucket: bucket, imageSha256: HASH(id), wardId: ward, location: { lat, lon }, capturedAt: '2026-12-07T00:00:00Z' });
    const reports = [r('1', 'a', 30.7, 76.7), r('2', 'b', 30.7, 76.7), r('3', 'c', 30.7, 76.7), r('4', 'c', 30.7, 76.7), r('5', 'a', 30.8, 76.8), r('6', 'a', 30.8, 76.8), r('7', 'a', 30.8, 76.8, 'W2')];
    const h = wardHeatmap(reports, NOW_MS);
    expect(h.cells).toHaveLength(1);
    expect(h.cells[0]).toMatchObject({ wardId: 'W1', count: 4, intensity: 1 });
    expect(h.suppressedCells).toBe(2);
    expect(h.wards).toEqual({ W1: 4 });
    expect(JSON.stringify(h)).not.toContain('reportId');
    expect(wardHeatmap([], NOW_MS).cells).toEqual([]);
  });
});

describe('provenance', () => {
  it('records a verifiable trail and rejects unknown events', () => {
    const audit = createAuditLog({ now: clock() }); const p = createProvenance(audit);
    p.record('r-1', 'captured_masked'); p.record('r-1', 'received'); p.record('r-2', 'received');
    const t = p.provenanceFor('r-1');
    expect(t.trail.map((e) => e.type)).toEqual(['evidence.captured_masked', 'evidence.received']);
    expect(t.chainOk).toBe(true);
    expect(() => p.record('r-1', 'deleted_secretly')).toThrow();
  });
});

describe('end to end: reports, review, hotspot, task', () => {
  it('proposes a hotspot only when the rule is met, and queues it for review', async () => {
    const s = build();
    await s.submit(mk(0)); await s.submit(mk(1));
    expect(s.analyze().proposed).toHaveLength(0);
    const s2 = build(); await seed(s2);
    const out = s2.analyze();
    expect(out.proposed).toHaveLength(1);
    expect(out.proposed[0]).toMatchObject({ status: 'proposed', wardId: 'W1' });
    expect(out.proposed[0].key).toMatch(/^hs-[0-9a-f]{12}$/);
    expect(out.reviewItems[0].reason).toBe('hotspot_review');
    expect(s2.analyze().proposed).toHaveLength(0); // idempotent
  });
  it('model-only weak evidence does not propose a hotspot', async () => {
    cluster.forEach(([n]) => labelByHash.set(HASH(n), 'unclear'));
    const s = build(); await seed(s);
    expect(s.analyze().proposed).toHaveLength(0);
    labelByHash.clear();
    // human spot checks confirm two reports, which makes them strong evidence
    const s2 = build(); cluster.forEach(([n]) => labelByHash.set(HASH(n), 'unclear')); await seed(s2); labelByHash.clear();
    s2.reviewReport(rev, 'r-0', 'dumping'); s2.reviewReport(rev, 'r-1', 'dumping');
    expect(s2.analyze().proposed).toHaveLength(1);
  });
  it('fallback mode (no model) needs human confirmation of evidence', async () => {
    const s = build({ inferFn: null }); await seed(s);
    expect(s.analyze().proposed).toHaveLength(0);
    s.reviewReport(rev, 'r-2', 'dumping'); s.reviewReport(rev, 'r-3', 'dumping');
    expect(s.analyze().proposed).toHaveLength(1);
  });
  it('false-positive review excludes a report and records model disagreement', async () => {
    const s = build(); await seed(s);
    const r = s.reviewReport(rev, 'r-0', 'not_dumping', 'it is a skip bin');
    expect(r.modelDisagreed).toBe(true);
    expect(s.reviewReport(rep, 'r-0', 'dumping').code).toBe('forbidden');
    expect(s.reviewReport(rev, 'zzz', 'dumping').code).toBe('not_found');
    expect(s.reviewReport(rev, 'r-1', 'maybe').code).toBe('invalid_label');
    expect(s.reviewReport(rev, 'r-1', 'dumping', 'mail a@b.co').code).toBe('invalid_note');
    expect(s.provenance.provenanceFor('r-0').trail.map((e) => e.type)).toContain('evidence.human_reviewed');
  });
  it('requires human confirmation, a supervisor and a task type from the allow list', async () => {
    const s = build(); await seed(s);
    const key = s.analyze().proposed[0].key;
    expect(s.registry.createTask(sup, key).code).toBe('hotspot_not_confirmed');
    s.queue.claim(rev, `rev-${key}`);
    const d = s.queue.decide(rev, `rev-${key}`, { decision: 'confirmed', note: 'photos show a pile of debris' });
    expect(s.registry.applyReview(key, d.item).hotspot.status).toBe('confirmed');
    expect(s.registry.createTask(rev, key).code).toBe('forbidden');
    expect(s.registry.createTask(sup, key, { taskType: 'fine' }).code).toBe('task_type_not_allowed');
    expect(s.registry.createTask(sup, key, { taskType: 'penalty_notice' }).code).toBe('task_type_not_allowed');
    expect(s.registry.createTask(sup, key, { note: 'call 9876543210' }).code).toBe('invalid_note');
    const t = s.registry.createTask(sup, key, { note: 'visit on weekday' });
    expect(t.ok).toBe(true);
    expect(t.task).toMatchObject({ type: 'site_inspection', hotspotKey: key, ruleVersion: expect.stringMatching(/rules/) });
    expect(t.task.snapshotHash).toHaveLength(64);
    expect(t.task.ruleInputs.distinctReporters).toBeGreaterThanOrEqual(3);
    expect(s.registry.createTask(sup, key).code).toBe('task_exists');
    expect(TASK_TYPES).toEqual(['site_inspection']);
    expect(s.audit.entries().find((e) => e.type === 'task.created').data).toMatchObject({ hotspotKey: key, type: 'site_inspection' });
    expect(s.provenance.provenanceFor('r-0').trail.map((e) => e.type)).toEqual(expect.arrayContaining(['evidence.used_in_hotspot', 'evidence.used_in_task']));
    expect(s.audit.verify().ok).toBe(true);
  });
  it('a dismissed hotspot is a false positive and cannot get a task; appeal can overturn it', async () => {
    const s = build(); await seed(s);
    const key = s.analyze().proposed[0].key;
    s.queue.claim(rev, `rev-${key}`);
    const d = s.queue.decide(rev, `rev-${key}`, { decision: 'dismissed', note: 'licensed skip site' });
    expect(s.registry.applyReview(key, d.item).hotspot.status).toBe('false_positive');
    expect(s.registry.createTask(sup, key).code).toBe('hotspot_not_confirmed');
    expect(s.registry.reviewStats()).toMatchObject({ proposed: 1, decided: 1, falsePositives: 1, falsePositiveRate: 1 });
    expect(s.registry.markAppealed(key).hotspot.status).toBe('appealed');
    expect(s.queue.appeal({ id: 'u-rep', role: 'community_rep' }, `rev-${key}`, { reason: 'There is dumping every week here' }).item.status).toBe('appealed');
    expect(s.queue.resolveAppeal({ id: 'u-rev', role: 'supervisor' }, `rev-${key}`, { outcome: 'rejected' }).code).toBe('four_eyes_required');
    const up = s.queue.resolveAppeal(sup, `rev-${key}`, { outcome: 'upheld', finalLabel: 'confirmed' });
    expect(s.registry.applyReview(key, up.item).hotspot.status).toBe('confirmed');
    expect(s.registry.createTask(sup, key).ok).toBe(true);
  });
  it('applyReview rejects bad states and outcomes', async () => {
    const s = build(); await seed(s);
    const key = s.analyze().proposed[0].key;
    expect(s.registry.applyReview('nope', {}).code).toBe('not_found');
    expect(s.registry.applyReview(key, {}).code).toBe('invalid_outcome');
    expect(s.registry.applyReview(key, { decision: { decision: 'corrected', finalLabel: 'banana' } }).code).toBe('invalid_outcome');
    expect(s.registry.markAppealed(key).code).toBe('bad_state');
    s.registry.applyReview(key, { decision: { decision: 'confirmed' } });
    expect(s.registry.applyReview(key, { decision: { decision: 'confirmed' } }).code).toBe('bad_state');
  });
  it('supervisors can correct a boundary with validation and audit', async () => {
    const s = build(); await seed(s);
    const key = s.analyze().proposed[0].key;
    const poly = [{ lat: 30.699, lon: 76.699 }, { lat: 30.702, lon: 76.699 }, { lat: 30.702, lon: 76.702 }, { lat: 30.699, lon: 76.702 }];
    expect(s.registry.correctBoundary(rev, key, poly).code).toBe('forbidden');
    expect(s.registry.correctBoundary(sup, 'nope', poly).code).toBe('not_found');
    expect(s.registry.correctBoundary(sup, key, poly.slice(0, 2)).code).toBe('invalid_boundary');
    expect(s.registry.correctBoundary(sup, key, [...poly.slice(0, 3), { lat: 99, lon: 0 }]).code).toBe('invalid_boundary');
    expect(s.registry.correctBoundary(sup, key, [{ lat: 10, lon: 10 }, { lat: 11, lon: 10 }, { lat: 11, lon: 11 }]).code).toBe('boundary_area_out_of_range');
    const ok = s.registry.correctBoundary(sup, key, poly);
    expect(ok.hotspot.boundaryOverridden).toBe(true);
    expect(s.audit.entries().some((e) => e.type === 'hotspot.boundary_corrected')).toBe(true);
    s.analyze();
    expect(s.registry.get(key).boundary).toHaveLength(4); // a later analysis does not overwrite the correction
  });
  it('rejects unmasked images and duplicates, and stores no payload', async () => {
    const s = build();
    const bad = mk(1); bad.image.privacy.platesMasked = false;
    expect(await s.submit(bad)).toMatchObject({ ok: false, code: 'privacy_attestation_missing' });
    expect((await s.submit(mk(1, { faceEmbedding: [1] }))).ok).toBe(false);
    expect((await s.submit(mk(1))).ok).toBe(true);
    expect((await s.submit(mk(1))).code).toBe('duplicate_report_id');
    expect((await s.submit(mk(2, { image: mk(1).image, reporterBucket: 'b-1' }))).code).toBe('duplicate_image');
    expect(JSON.stringify(s.audit.entries())).not.toContain('"imageData"');
    expect(s.reports()).toHaveLength(1);
  });
  it('is deterministic and keeps coordinates coarse in state and audit', async () => {
    const a = build(); const b = build(); await seed(a); await seed(b);
    expect(a.analyze().proposed).toEqual(b.analyze().proposed);
    expect(a.audit.head()).toBe(b.audit.head());
    const dump = JSON.stringify([a.registry.list(), a.audit.entries()]);
    expect(dump).not.toMatch(/data:image/);
    expect(a.reports().every((r) => String(r.location.lat).split('.')[1].length <= 3)).toBe(true);
  });
  it('heatmap through the service hides thin cells and shows a busy one', async () => {
    const s = build(); await seed(s);
    const thin = s.heatmap();
    expect(thin.cells).toEqual([]);
    expect(thin.suppressedCells).toBeGreaterThan(0);
    for (const n of [10, 11, 12]) await s.submit(mk(n, { location: { lat: 30.7, lon: 76.7 }, capturedAt: '2026-12-07T08:00:00Z' }));
    const h = s.heatmap();
    expect(h.cells).toHaveLength(1);
    expect(Object.keys(h.cells[0])).toEqual(['wardId', 'lat', 'lon', 'count', 'intensity']);
    expect(h.cells[0].count).toBeGreaterThanOrEqual(3);
  });
});

describe('registry guards and role map', () => {
  it('denied actions are audited and unknown roles have no rights', () => {
    const audit = createAuditLog({ now: clock() });
    const reg = createHotspotRegistry({ audit, provenance: createProvenance(audit) });
    expect(reg.createTask({ id: 'u-x', role: 'hacker' }, 'k').code).toBe('forbidden');
    expect(reg.createTask(null, 'k').code).toBe('forbidden');
    expect(reg.createTask(sup, 'k').code).toBe('not_found');
    expect(audit.entries().filter((e) => e.type === 'hotspot.denied')).toHaveLength(2);
    expect(ROLE_PERMISSIONS.reporter).toEqual(['appeal']);
    const q = createReviewQueue({ audit, permissions: ROLE_PERMISSIONS });
    expect(q.list(rep).code).toBe('forbidden');
  });
  it('waste types never include a person field', () => {
    expect(WASTE_TYPES.join()).not.toMatch(/person|vehicle|plate/);
  });
});

describe('reproducible model metrics', () => {
  const labels = VISION_LABELS;
  const makeSamples = (seed) => {
    const rnd = seededRandom(seed);
    return Array.from({ length: 600 }, (_, i) => {
      const truth = labels[i % 4]; const quality = rnd() < 0.25 ? 'low' : 'good';
      const wrong = rnd() < (quality === 'low' ? 0.3 : 0.07);
      return { truth, predicted: wrong ? labels[(i + 1) % 4] : truth, group: ['street', 'vacant_lot', 'drain_edge'][i % 3], quality };
    });
  };
  it('same seed gives the same fingerprint; different seed differs', () => {
    const a = metricsFingerprint(makeSamples(25), labels, { dataset: 'synthetic-seed-25' });
    const b = metricsFingerprint(makeSamples(25), labels, { dataset: 'synthetic-seed-25' });
    const c = metricsFingerprint(makeSamples(26), labels, { dataset: 'synthetic-seed-26' });
    expect(a.fingerprint).toBe(b.fingerprint);
    expect(a.fingerprint).not.toBe(c.fingerprint);
    expect(a.fingerprint).toHaveLength(64);
  });
  it('reports subgroup and low-quality analysis', () => {
    const e = evaluateClassifier(makeSamples(25), { labels });
    expect(Object.keys(e.groups)).toEqual(['drain_edge', 'street', 'vacant_lot']);
    expect(e.lowQuality.accuracy).toBeLessThan(e.goodQuality.accuracy);
    expect(e.overall.perLabel.map((p) => p.label)).toEqual(labels);
  });
});

describe('application integration hooks (#2745)', () => {
  // SYNTHETIC citizen-form reports: invented wards, places, buckets and descriptions.
  const cit = (n, over = {}) => ({
    reportId: `c-${n}`, wardId: 'W1', location: { lat: 30.7, lon: 76.7 }, observedOn: '2026-12-07', wasteType: 'bulk',
    description: 'Pile of broken furniture near the bus stop.', ...over,
  });
  const vOpts = { wards: WARDS, nowMs: NOW_MS };
  const errs = (over) => validateCitizenReport(cit(1, over), vOpts).errors.join('|');
  const citizenCluster = (s) => {
    const rows = [[1, 'b-1', '2026-12-06'], [2, 'b-2', '2026-12-06'], [3, 'b-3', '2026-12-07'], [4, 'b-4', '2026-12-07']];
    for (const [n, bucket, day] of rows) expect(s.submitCitizenReport(cit(n, { observedOn: day }), { reporterBucket: bucket }).ok).toBe(true);
  };
  const confirmHotspot = (s) => {
    for (const id of ['c-1', 'c-3']) expect(s.reviewReport(rev, id, 'dumping').ok).toBe(true);
    const key = s.analyze().proposed[0].key;
    s.queue.claim(rev, `rev-${key}`);
    const d = s.queue.decide(rev, `rev-${key}`, { decision: 'confirmed', note: 'synthetic check' });
    expect(s.registry.applyReview(key, d.item).hotspot.status).toBe('confirmed');
    return key;
  };

  it('validates a citizen form report and coarsens the place', () => {
    const v = validateCitizenReport(cit(1, { location: { lat: 30.70049, lon: 76.70051 }, schemaVersion: CITIZEN_REPORT_SCHEMA_VERSION }), vOpts);
    expect(v.ok).toBe(true);
    expect(v.report).toMatchObject({ location: { lat: 30.7, lon: 76.701 }, capturedAt: '2026-12-07T00:00:00Z', observedOn: '2026-12-07' });
    // A reporter ahead of UTC may pick their own "today" (up to 14 hours ahead), not later.
    expect(validateCitizenReport(cit(1, { observedOn: '2026-12-09' }), vOpts).ok).toBe(true);
    expect(errs({ observedOn: '2026-12-10' })).toMatch(/future/);
    expect(errs({ observedOn: '2026-10-01' })).toMatch(/too old/);
    expect(errs({ observedOn: '2026-02-31' })).toMatch(/observedOn must be a date/);
    expect(errs({ wardId: 'W9' })).toMatch(/wardId unknown/);
    expect(errs({ wasteType: 'person' })).toMatch(/wasteType invalid/);
    expect(errs({ description: 'short' })).toMatch(/shorter than 10/);
    expect(errs({ description: 'x'.repeat(501) })).toMatch(/longer than 500/);
    expect(errs({ location: { lat: 91, lon: 0 } })).toMatch(/location invalid/);
    expect(errs({ schemaVersion: 'other/1' })).toMatch(/schemaVersion/);
  });

  it('rejects personal data and unknown fields in a citizen report', () => {
    expect(errs({ description: 'Dumped again, call 98765 43210 for details' })).toMatch(/contact|forbidden/);
    expect(errs({ description: 'Ask owner at someone@example.org about it' })).toMatch(/contact|forbidden/);
    expect(errs({ phone: '1' })).toMatch(/forbidden content at \$\.phone/);
    expect(errs({ vehicleNo: 'x' })).toMatch(/forbidden content/);
    expect(errs({ image: { sha256: HASH(1) } })).toMatch(/unknown field: image/);
  });

  it('manual reports need human confirmation before they can propose a hotspot', () => {
    const s = build();
    citizenCluster(s);
    expect(s.analyze().proposed).toHaveLength(0); // 4 reporters, 2 days, but nothing confirmed yet
    expect(s.reports().every((r) => r.strong === false && r.suggestedLabel === null && r.source === 'citizen_form')).toBe(true);
    s.reviewReport(rev, 'c-1', 'dumping');
    expect(s.analyze().proposed).toHaveLength(0); // one confirmed report is not enough
    s.reviewReport(rev, 'c-3', 'dumping');
    const out = s.analyze();
    expect(out.proposed).toHaveLength(1);
    expect(out.proposed[0].rule).toMatchObject({ meets: true, distinctReporters: 4, distinctDays: 2, strongReports: 2 });
    expect(out.reviewItems[0].status).toBe('pending');
  });

  it('refuses duplicate, anonymous and invalid citizen reports', () => {
    const s = build();
    expect(s.submitCitizenReport(cit(1), {}).code).toBe('reporter_bucket_required');
    expect(s.submitCitizenReport(cit(1), { reporterBucket: 'b-1' }).ok).toBe(true);
    expect(s.submitCitizenReport(cit(1), { reporterBucket: 'b-1' }).code).toBe('duplicate_report_id');
    expect(s.submitCitizenReport(cit(2), { reporterBucket: 'b-1' }).code).toBe('duplicate_report'); // same place, day, type
    expect(s.submitCitizenReport(cit(2), { reporterBucket: 'b-2' }).ok).toBe(true);
    const bad = s.submitCitizenReport(cit(3, { description: 'call 9876543210' }), { reporterBucket: 'b-3' });
    expect(bad.code).toBe('invalid_report');
    expect(s.audit.entries().find((e) => e.type === 'report.rejected').data).toMatchObject({ privacy: true });
    expect(JSON.stringify(s.audit.entries())).not.toContain('9876543210');
    expect(JSON.stringify(s.audit.entries())).not.toContain('broken furniture'); // descriptions stay out of the audit log
  });

  it('continues a stored audit chain', () => {
    const a = createAuditLog({ now: clock() });
    a.append('a.one'); a.append('a.two');
    const stored = a.entries();
    const b = createAuditLog({ now: clock(), head: { seq: 2, hash: a.head() } });
    b.append('a.three');
    expect(b.entries()[0]).toMatchObject({ seq: 3, prevHash: a.head() });
    expect(b.verify().ok).toBe(true);
    expect(verifyAuditChain([...stored, ...b.entries()]).ok).toBe(true);
    expect(verifyAuditChain(b.entries()).ok).toBe(false); // not a chain from GENESIS on its own
    expect(createAuditLog({ head: { seq: 1, hash: 'not-a-hash' } }).head()).toBe('GENESIS');
  });

  it('round-trips state through exportState so a new instance continues review, task and audit', () => {
    const s1 = build();
    citizenCluster(s1);
    for (const id of ['c-1', 'c-3']) s1.reviewReport(rev, id, 'dumping');
    const key = s1.analyze().proposed[0].key;
    const e1 = s1.exportState();
    expect(e1.hotspots).toHaveLength(1);
    expect(e1.reviewItems).toHaveLength(1);
    const taskIdFor = (k) => `task-${k.slice(3)}`;
    const s2 = build({ state: { auditHead: e1.auditHead, reports: e1.reports, hotspots: e1.hotspots, tasks: e1.tasks, reviewItems: e1.reviewItems }, taskIdFor });
    expect(s2.reports()).toHaveLength(4);
    expect(s2.analyze().proposed).toHaveLength(0); // already known, not proposed twice
    s2.queue.claim(rev, `rev-${key}`);
    const d = s2.queue.decide(rev, `rev-${key}`, { decision: 'confirmed' });
    s2.registry.applyReview(key, d.item);
    const task = s2.createInspectionTask(sup, key, { note: 'synthetic visit' });
    expect(task.ok).toBe(true);
    expect(task.task.id).toBe(`task-${key.slice(3)}`);
    const e2 = s2.exportState();
    expect(e2.auditEntries[0].seq).toBe(e1.auditHead.seq + 1);
    expect(verifyAuditChain([...e1.auditEntries, ...e2.auditEntries]).ok).toBe(true);
    // Loading the task again keeps the guard against a second task.
    const s3 = build({ state: { auditHead: e2.auditHead, reports: e2.reports, hotspots: e2.hotspots, tasks: e2.tasks, reviewItems: e2.reviewItems }, taskIdFor });
    expect(s3.createInspectionTask(sup, key).code).toBe('task_exists');
  });

  it('re-checks the threshold rule when a supervisor approves the task', () => {
    const s = build();
    citizenCluster(s);
    const key = confirmHotspot(s);
    expect(s.registry.get(key).rule.meets).toBe(true);
    // Later evidence: a reviewer rejects one of the two confirmed reports.
    s.reviewReport(rev, 'c-3', 'not_dumping');
    expect(s.createInspectionTask(rev, key).code).toBe('forbidden'); // reviewers cannot approve tasks
    const out = s.createInspectionTask(sup, key);
    expect(out.code).toBe('rule_not_met');
    expect(s.registry.get(key).rule.failures).toContain('too_few_strong_reports');
    expect(s.audit.entries().some((e) => e.type === 'hotspot.rule_rechecked')).toBe(true);
    expect(s.registry.tasks()).toHaveLength(0);
    s.reviewReport(rev, 'c-2', 'dumping'); // new confirmed evidence restores the rule
    expect(s.createInspectionTask(sup, key).ok).toBe(true);
  });

  it('tracks inspection status with legal moves, roles, outcomes and history', () => {
    const s = build();
    citizenCluster(s);
    const key = confirmHotspot(s);
    const id = s.createInspectionTask(sup, key).task.id;
    const insp = { id: 'u-insp', role: 'inspector' };
    const up = (actor, args) => s.registry.updateTaskStatus(actor, id, args);
    expect(ROLE_PERMISSIONS.inspector).toEqual(['update_task']);
    expect(up(rev, { status: 'scheduled' }).code).toBe('forbidden');
    expect(up({ id: 'u-aud', role: 'auditor' }, { status: 'scheduled' }).code).toBe('forbidden');
    expect(up(insp, { status: 'completed', outcome: 'site_cleared' }).code).toBe('invalid_transition');
    expect(up(insp, { status: 'scheduled', scheduledFor: '2026-02-31' }).code).toBe('invalid_schedule_date');
    expect(up(insp, { status: 'scheduled', outcome: 'site_cleared' }).code).toBe('outcome_not_allowed');
    expect(up(insp, { status: 'scheduled', note: 'call 9876543210' }).code).toBe('invalid_note');
    expect(up(insp, { status: 'scheduled', scheduledFor: '2026-12-10' }).task).toMatchObject({ status: 'scheduled', scheduledFor: '2026-12-10' });
    expect(up(sup, { status: 'in_progress' }).ok).toBe(true);
    expect(up(insp, { status: 'completed' }).code).toBe('outcome_required');
    expect(up(insp, { status: 'completed', outcome: 'fine_issued' }).code).toBe('outcome_required');
    const done = up(insp, { status: 'completed', outcome: 'cleanup_requested', note: 'crew informed' });
    expect(done.task).toMatchObject({ status: 'completed', outcome: 'cleanup_requested' });
    expect(done.task.history.map((h) => `${h.from}>${h.to}`)).toEqual(['open>scheduled', 'scheduled>in_progress', 'in_progress>completed']);
    expect(up(sup, { status: 'cancelled', note: 'x' }).code).toBe('invalid_transition'); // completed is final
    expect(s.audit.entries().filter((e) => e.type === 'task.status_changed')).toHaveLength(3);
    expect(INSPECTION_STATUS_FLOW.completed).toEqual([]);
    expect(INSPECTION_OUTCOMES.join()).not.toMatch(/fine|penalt|person/);
    expect(s.audit.verify().ok).toBe(true);
  });

  it('a cancelled inspection needs a reason', () => {
    const s = build();
    citizenCluster(s);
    const key = confirmHotspot(s);
    const id = s.createInspectionTask(sup, key).task.id;
    expect(s.registry.updateTaskStatus(sup, id, { status: 'cancelled' }).code).toBe('reason_required');
    expect(s.registry.updateTaskStatus(sup, id, { status: 'cancelled', note: 'duplicate of another task' }).task.status).toBe('cancelled');
    expect(s.registry.updateTaskStatus(sup, 'task-none', { status: 'scheduled' }).code).toBe('not_found');
  });

  it('hotspot keys never look like a phone number to the contact scan', () => {
    const risky = `0123456789${'ab'.repeat(27)}`;
    expect(findForbiddenContent({ hotspot: `hs-${risky.slice(0, 12)}` })).toHaveLength(1); // the problem
    const safe = safeHexKey(risky);
    expect(safe).toMatch(/^[0-9a-f]{12}$/);
    expect(findForbiddenContent({ hotspot: `hs-${safe}` })).toEqual([]);
    const plain = sha256Hex('synthetic-centroid');
    expect(safeHexKey(plain)).toBe(plain.slice(0, 12)); // keys without a digit run are unchanged
  });
});

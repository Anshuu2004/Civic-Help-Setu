import { describe, expect, it } from 'vitest';
import {
  DEFAULT_POLICY,
  FloodEstimationError,
  MODEL_VERSION,
  RULES_VERSION,
  assessImageQuality,
  createAuditLog,
  createReviewQueue,
  estimateDepthFromManualReading,
  estimateDepthFromReference,
  evaluateEstimates,
  fuseDepthRanges,
  fuseEvidence,
  gradeAdvisory,
  laplacianVariance,
  publishAdvisory,
  registerLocale,
  renderAlert,
  runFloodPipeline,
  validateCalibration,
} from './floodDepthEstimationService';

// All fixtures below are SYNTHETIC. Camera ids, heights and readings are invented for tests.
const NOW = '2026-12-08T10:00:00.000Z';
const minutesAgo = (m) => new Date(Date.parse(NOW) - m * 60000).toISOString();

const CAL = {
  cameraId: 'cam-test-1',
  referenceObjects: [{ id: 'gauge-board', heightCm: 100 }],
  residualErrorFraction: 0.05,
  validForDays: 30,
  version: 3,
  calibratedBy: 'engineer-1',
  calibratedAt: '2026-12-01T00:00:00.000Z',
};
const GOOD_Q = { widthPx: 1280, heightPx: 720, blurVariance: 300, meanLuma: 120 };
const obs = (over = {}) => ({
  cameraId: 'cam-test-1',
  referenceObjectId: 'gauge-board',
  fullHeightPx: 400,
  visibleHeightPx: 200,
  pixelErrorPx: 8,
  capturedAt: minutesAgo(5),
  quality: GOOD_Q,
  ...over,
});
const human = (role, id = 'officer-1') => ({ type: 'human', id, role });

describe('image quality gate', () => {
  it('passes a sharp, well-lit, large image', () => {
    expect(assessImageQuality(GOOD_Q)).toEqual({ ok: true, reasons: [] });
  });
  it('reports every reason for a bad image', () => {
    const r = assessImageQuality({ widthPx: 100, heightPx: 100, blurVariance: 3, meanLuma: 10 });
    expect(r.ok).toBe(false);
    expect(r.reasons).toEqual(['resolution_too_low', 'too_blurry', 'too_dark']);
  });
  it('flags over-bright and missing metadata', () => {
    expect(assessImageQuality({ ...GOOD_Q, meanLuma: 250 }).reasons).toEqual(['too_bright']);
    expect(assessImageQuality(null).reasons).toEqual(['missing_quality_metadata']);
    expect(assessImageQuality({ ...GOOD_Q, meanLuma: undefined }).reasons).toEqual(['missing_brightness']);
  });
  it('laplacian variance is 0 for a flat image and larger for an edge', () => {
    const flat = new Array(25).fill(100);
    expect(laplacianVariance(flat, 5, 5)).toBe(0);
    const edge = flat.map((_, i) => ((i % 5) < 2 ? 0 : 255));
    expect(laplacianVariance(edge, 5, 5)).toBeGreaterThan(1000);
  });
  it('rejects malformed pixel buffers', () => {
    expect(() => laplacianVariance([1, 2, 3], 5, 5)).toThrow(FloodEstimationError);
    expect(() => laplacianVariance([], 2, 2)).toThrow(/at least 3/);
  });
});

describe('calibration', () => {
  it('accepts a valid record and reports expiry', () => {
    const r = validateCalibration(CAL, NOW);
    expect(r.status).toBe('valid');
    expect(r.expiresAt).toBe('2026-12-31T00:00:00.000Z');
  });
  it('marks an old calibration as expired', () => {
    expect(validateCalibration({ ...CAL, calibratedAt: '2026-01-01T00:00:00.000Z' }, NOW).status).toBe('expired');
  });
  it('rejects bad fields without throwing', () => {
    expect(validateCalibration(null, NOW).status).toBe('invalid');
    const bad = validateCalibration({ ...CAL, residualErrorFraction: 0.9, referenceObjects: [{ id: 'a', heightCm: 1 }], version: 0 }, NOW);
    expect(bad.status).toBe('invalid');
    expect(bad.errors).toEqual(expect.arrayContaining(['residualErrorFraction', 'referenceObject:a', 'version']));
  });
  it('rejects duplicate reference ids and future calibration', () => {
    const dup = { ...CAL, referenceObjects: [{ id: 'a', heightCm: 50 }, { id: 'a', heightCm: 60 }] };
    expect(validateCalibration(dup, NOW).status).toBe('invalid');
    expect(validateCalibration({ ...CAL, calibratedAt: '2027-01-01T00:00:00.000Z' }, NOW).errors).toEqual(['calibratedAt_in_future']);
  });
});

describe('geometry estimator', () => {
  it('returns a range, never a single number, rounded outward', () => {
    const r = estimateDepthFromReference(obs(), CAL, NOW);
    expect(r.ok).toBe(true);
    expect(r.lowCm).toBeLessThan(r.highCm);
    expect(r.lowCm % 5).toBe(0);
    expect(r.highCm % 5).toBe(0);
    // true depth 50 cm must sit inside the range
    expect(r.lowCm).toBeLessThanOrEqual(50);
    expect(r.highCm).toBeGreaterThanOrEqual(50);
    expect(r.modelVersion).toBe(MODEL_VERSION);
    expect(r.calibrationVersion).toBe(3);
  });
  it('widens the range when pixel error grows', () => {
    const a = estimateDepthFromReference(obs({ pixelErrorPx: 2 }), CAL, NOW);
    const b = estimateDepthFromReference(obs({ pixelErrorPx: 30 }), CAL, NOW);
    expect(b.highCm - b.lowCm).toBeGreaterThan(a.highCm - a.lowCm);
  });
  it('gives a lower bound only when the object is fully submerged', () => {
    const r = estimateDepthFromReference(obs({ visibleHeightPx: 0 }), CAL, NOW);
    expect(r.ok).toBe(true);
    expect(r.lowerBoundOnly).toBe(true);
    expect(r.highCm).toBeNull();
  });
  it('returns near zero when the object is fully visible', () => {
    const r = estimateDepthFromReference(obs({ visibleHeightPx: 400 }), CAL, NOW);
    expect(r.lowCm).toBe(0);
    expect(r.highCm).toBeLessThanOrEqual(15);
  });
  it('is deterministic', () => {
    expect(estimateDepthFromReference(obs(), CAL, NOW)).toEqual(estimateDepthFromReference(obs(), CAL, NOW));
  });
  it('gives no depth without a valid calibration', () => {
    expect(estimateDepthFromReference(obs(), undefined, NOW).reasons).toEqual(['calibration_invalid']);
    const expired = { ...CAL, calibratedAt: '2026-01-01T00:00:00.000Z' };
    expect(estimateDepthFromReference(obs(), expired, NOW).reasons).toEqual(['calibration_expired']);
    expect(estimateDepthFromReference(obs({ cameraId: 'other' }), CAL, NOW).reasons).toEqual(['calibration_camera_mismatch']);
  });
  it('handles stale, low-quality and malformed observations', () => {
    expect(estimateDepthFromReference(obs({ capturedAt: minutesAgo(45) }), CAL, NOW).stale).toBe(true);
    const lq = estimateDepthFromReference(obs({ quality: { ...GOOD_Q, blurVariance: 1 } }), CAL, NOW);
    expect(lq.lowQuality).toBe(true);
    expect(lq.ok).toBe(false);
    expect(estimateDepthFromReference(obs({ capturedAt: 'garbage' }), CAL, NOW).reasons).toEqual(['invalid_capture_time']);
    expect(estimateDepthFromReference(obs({ referenceObjectId: 'nope' }), CAL, NOW).reasons).toEqual(['unknown_reference_object']);
    expect(estimateDepthFromReference(obs({ fullHeightPx: -1 }), CAL, NOW).reasons).toEqual(['invalid_pixel_measurements']);
    expect(estimateDepthFromReference(obs({ visibleHeightPx: 'x' }), CAL, NOW).reasons).toEqual(['invalid_pixel_measurements']);
    expect(estimateDepthFromReference(null, CAL, NOW).reasons).toEqual(['observation_missing']);
  });
  it('rejects an invalid clock', () => {
    expect(() => estimateDepthFromReference(obs(), CAL, 'not a time')).toThrow(/valid time/);
  });
});

describe('fusion', () => {
  it('intersects overlapping ranges and flags disagreement', () => {
    expect(fuseDepthRanges([{ lowCm: 20, highCm: 40 }, { lowCm: 30, highCm: 50 }])).toMatchObject({ lowCm: 30, highCm: 40, conflict: false });
    const c = fuseDepthRanges([{ lowCm: 0, highCm: 10 }, { lowCm: 40, highCm: 50 }]);
    expect(c).toMatchObject({ lowCm: 0, highCm: 50, conflict: true });
    expect(fuseDepthRanges([])).toBeNull();
  });
  it('keeps a lower bound when one source is unbounded', () => {
    expect(fuseDepthRanges([{ lowCm: 60, highCm: null }, { lowCm: 55, highCm: 70 }])).toMatchObject({ lowCm: 60, highCm: 70 });
    expect(fuseDepthRanges([{ lowCm: 60, highCm: null }])).toMatchObject({ lowCm: 60, highCm: null, lowerBoundOnly: true });
  });
  it('excludes stale and invalid inputs and reports them', () => {
    const f = fuseEvidence({
      sensors: [
        { sensorId: 's1', depthCm: 20, observedAt: minutesAgo(5) },
        { sensorId: 's2', depthCm: 20, observedAt: minutesAgo(90) },
        { sensorId: 's3', depthCm: -4, observedAt: minutesAgo(1) },
        { sensorId: '../bad', depthCm: 5, observedAt: minutesAgo(1) },
      ],
      rain: { mmPerHour: 40, observedAt: minutesAgo(120) },
      uncalibratedReports: [{ reportId: 'r1', observedAt: minutesAgo(200) }],
    }, NOW);
    expect(f.used.map((u) => u.id)).toEqual(['s1']);
    expect(f.dropped.map((d) => d.reasons[0])).toEqual(['stale', 'invalid_reading', 'invalid_reading', 'stale', 'stale']);
    expect(f.rain).toBeNull();
  });
  it('computes low-lying from elevation', () => {
    expect(fuseEvidence({ elevation: { siteM: 10, localMeanM: 11 } }, NOW).lowLying).toBe(true);
    expect(fuseEvidence({ elevation: { siteM: 12, localMeanM: 11 } }, NOW).lowLying).toBe(false);
    expect(fuseEvidence({ elevation: { siteM: 'x' } }, NOW).dropped[0].kind).toBe('elevation');
  });
});

describe('grading rules', () => {
  const grade = (input) => gradeAdvisory(fuseEvidence(input, NOW), NOW);
  const sensor = (depthCm, id = 's1') => ({ sensorId: id, depthCm, observedAt: minutesAgo(2) });

  it('walks the ladder from depth thresholds', () => {
    expect(grade({ sensors: [sensor(0)] }).level).toBe('none');
    expect(grade({ sensors: [sensor(10)] }).level).toBe('info');
    expect(grade({ sensors: [sensor(20)] }).level).toBe('watch');
    expect(grade({ sensors: [sensor(40)] }).level).toBe('warning');
  });
  it('uses the lower bound for the level and reports the possible higher level', () => {
    const g = grade({ sensors: [sensor(28)] });
    expect(g.level).toBe('watch');
    expect(g.possibleLevel).toBe('warning');
  });
  it('auto-publishes only info and watch', () => {
    expect(grade({ sensors: [sensor(10)] }).publishState).toBe('auto_publishable');
    expect(grade({ sensors: [sensor(40)] }).publishState).toBe('pending_approval');
    expect(grade({ sensors: [sensor(40)] }).requiredApproverRole).toBe('emergency_officer');
    expect(grade({ sensors: [] }).publishState).toBe('no_advisory');
  });
  it('never reaches emergency_candidate from one source', () => {
    const g = grade({ sensors: [sensor(120)] });
    expect(g.level).toBe('warning');
    expect(g.possibleLevel).toBe('emergency_candidate');
    expect(g.reasons).toContain('emergency_needs_two_independent_evidence_kinds');
  });
  it('reaches emergency_candidate with a sensor plus heavy rain, still needing approval', () => {
    const g = grade({ sensors: [sensor(120)], rain: { mmPerHour: 55, observedAt: minutesAgo(5) } });
    expect(g.level).toBe('emergency_candidate');
    expect(g.publishState).toBe('pending_approval');
  });
  it('reaches emergency_candidate with two independent calibrated kinds', () => {
    const cam = estimateDepthFromReference(obs({ visibleHeightPx: 0 }), { ...CAL, referenceObjects: [{ id: 'gauge-board', heightCm: 100 }] }, NOW);
    const g = gradeAdvisory(fuseEvidence({ cameraEstimates: [cam], sensors: [sensor(80)] }, NOW), NOW);
    // camera lower bound ~ 90, sensor 80: fused intersection low 90 -> emergency candidate
    expect(g.level).toBe('emergency_candidate');
  });
  it('caps uncalibrated photos at watch and never gives a depth', () => {
    const many = Array.from({ length: 50 }, (_, i) => ({ reportId: `r${i}`, observedAt: minutesAgo(3) }));
    const g = grade({ uncalibratedReports: many });
    expect(g.level).toBe('watch');
    expect(g.depthRangeCm).toBeNull();
    expect(g.reviewFlags).toContain('uncalibrated_photo_only');
    expect(g.publishState).toBe('pending_review');
  });
  it('does not let photos raise a depth-based level', () => {
    const g = grade({ sensors: [sensor(10)], uncalibratedReports: [{ reportId: 'r', observedAt: minutesAgo(1) }] });
    expect(g.level).toBe('info');
  });
  it('uses rainfall and elevation when no depth exists', () => {
    const rain = { mmPerHour: 45, observedAt: minutesAgo(5) };
    expect(grade({ rain, elevation: { siteM: 5, localMeanM: 8 } }).level).toBe('watch');
    expect(grade({ rain, elevation: { siteM: 9, localMeanM: 8 } }).level).toBe('info');
    expect(grade({}).reasons).toContain('no_fresh_depth_data');
  });
  it('flags stale exclusions and source conflicts for review', () => {
    const g = grade({ sensors: [sensor(10, 'a'), sensor(60, 'b'), { sensorId: 'c', depthCm: 5, observedAt: minutesAgo(99) }] });
    expect(g.reviewFlags).toEqual(expect.arrayContaining(['sources_disagree', 'stale_inputs_excluded']));
  });
  it('carries versions, times and sources on every result', () => {
    const g = grade({ sensors: [sensor(20)] });
    expect(g.versions).toEqual({ model: MODEL_VERSION, rules: RULES_VERSION, schema: 1 });
    expect(g.issuedAt).toBe(NOW);
    expect(g.validUntil).toBe('2026-12-08T10:30:00.000Z');
    expect(g.sources[0]).toMatchObject({ kind: 'sensor', id: 's1' });
  });
  it('rejects a non-monotonic policy', () => {
    expect(() => gradeAdvisory(fuseEvidence({}, NOW), NOW, { levelDepthCm: { info: 50 } })).toThrow(/strictly increasing/);
  });
  it('is deterministic', () => {
    const input = { sensors: [sensor(33)], rain: { mmPerHour: 31, observedAt: minutesAgo(1) } };
    expect(JSON.stringify(grade(input))).toBe(JSON.stringify(grade(input)));
  });
});

describe('pipeline and inference fallback', () => {
  const input = () => ({
    calibrations: [CAL],
    cameraObservations: [obs({ visibleHeightPx: 100 })],
    sensors: [{ sensorId: 's1', depthCm: 70, observedAt: minutesAgo(2) }],
  });

  it('runs end to end with rules only when no model is configured', () => {
    const r = runFloodPipeline(input(), { now: NOW });
    expect(r.inference).toBe('not_configured');
    // camera range and sensor overlap near 70 cm, and two calibrated kinds agree
    expect(r.advisory.level).toBe('emergency_candidate');
    expect(r.advisory.publishState).toBe('pending_approval');
    expect(r.explanation.length).toBeGreaterThan(0);
  });
  it('falls back to rules when the model throws or returns junk', () => {
    const thrown = runFloodPipeline(input(), { now: NOW, infer: () => { throw new Error('model offline'); } });
    expect(thrown.inference).toBe('unavailable');
    expect(thrown.advisory.reviewFlags).toContain('inference_unavailable_rules_only');
    expect(thrown.advisory.level).toBe('emergency_candidate');
    expect(runFloodPipeline(input(), { now: NOW, infer: () => null }).inference).toBe('unavailable');
    expect(runFloodPipeline(input(), { now: NOW, infer: () => ({ lowCm: 9, highCm: 1, confidence: 1 }) }).inference).toBe('unavailable');
  });
  it('records an ML suggestion but never changes the level with it', () => {
    const base = runFloodPipeline(input(), { now: NOW });
    const ml = runFloodPipeline(input(), { now: NOW, infer: () => ({ lowCm: 150, highCm: 200, confidence: 0.99 }) });
    expect(ml.advisory.level).toBe(base.advisory.level);
    expect(ml.mlSuggestion.usedForLevel).toBe(false);
    expect(ml.advisory.reviewFlags).toContain('ml_disagrees_with_geometry');
  });
  it('flags low-confidence suggestions and routes an auto-publishable advisory to review', () => {
    const small = { calibrations: [CAL], sensors: [{ sensorId: 's1', depthCm: 20, observedAt: minutesAgo(2) }] };
    const r = runFloodPipeline(small, { now: NOW, infer: () => ({ lowCm: 0, highCm: 5, confidence: 0.3 }) });
    expect(r.inference).toBe('low_confidence_ignored');
    expect(r.advisory.publishState).toBe('pending_review');
    expect(r.advisory.requiredApproverRole).toBe('duty_officer');
  });
  it('an uncalibrated camera observation contributes nothing', () => {
    const r = runFloodPipeline({ cameraObservations: [obs()] }, { now: NOW });
    expect(r.advisory.level).toBe('none');
    expect(r.advisory.excludedSources[0].reasons).toEqual(['calibration_invalid']);
  });
});

describe('review queue, approval, appeal and audit', () => {
  function setup() {
    const audit = createAuditLog();
    const queue = createReviewQueue({ audit, now: NOW });
    const { advisory } = runFloodPipeline(
      { sensors: [{ sensorId: 's1', depthCm: 120, observedAt: minutesAgo(1) }], rain: { mmPerHour: 60, observedAt: minutesAgo(1) } },
      { now: NOW },
    );
    return { audit, queue, advisory };
  }

  it('blocks publication of an emergency candidate until a human approves', () => {
    const { queue, advisory } = setup();
    expect(advisory.level).toBe('emergency_candidate');
    expect(() => publishAdvisory(advisory, null, NOW)).toThrow(/approval/);
    const pending = queue.enqueue(advisory, 'adv-1');
    expect(() => publishAdvisory(advisory, pending, NOW)).toThrow(/approval/);
    const approved = queue.decide('adv-1', human('emergency_officer'), 'approve', 'confirmed with gauge and rain');
    const pub = publishAdvisory(advisory, approved, NOW);
    expect(pub.published).toBe(true);
    expect(pub.approvedBy).toBe('officer-1');
  });
  it('rejects system actors, wrong roles and missing reasons', () => {
    const { queue, advisory } = setup();
    queue.enqueue(advisory, 'adv-1');
    expect(() => queue.decide('adv-1', { type: 'system', id: 'model', role: 'emergency_officer' }, 'approve', 'auto approve')).toThrow(/human/);
    expect(() => queue.decide('adv-1', human('duty_officer'), 'approve', 'duty cannot approve')).toThrow(/cannot decide/);
    expect(() => queue.decide('adv-1', human('citizen'), 'approve', 'long enough')).toThrow(FloodEstimationError);
    expect(() => queue.decide('adv-1', human('emergency_officer'), 'approve', 'no')).toThrow(/reason/);
    expect(() => queue.decide('adv-1', human('emergency_officer'), 'maybe', 'long enough')).toThrow(/decision/);
  });
  it('does not allow double decisions or duplicate enqueue', () => {
    const { queue, advisory } = setup();
    queue.enqueue(advisory, 'adv-1');
    expect(() => queue.enqueue(advisory, 'adv-1')).toThrow(/already queued/);
    queue.decide('adv-1', human('emergency_officer'), 'reject', 'sensor fault suspected');
    expect(() => queue.decide('adv-1', human('emergency_officer'), 'approve', 'changed mind')).toThrow(/not_pending|rejected/);
    expect(() => queue.enqueue({ ...advisory, requiredApproverRole: null }, 'adv-2')).toThrow(/does not need review/);
  });
  it('lets a rejected item be appealed and resolved by a different person only', () => {
    const { queue, advisory } = setup();
    queue.enqueue(advisory, 'adv-1');
    queue.decide('adv-1', human('emergency_officer', 'officer-1'), 'reject', 'suspected sensor fault');
    queue.appeal('adv-1', 'reporter-ref-9', 'the gauge was recently serviced');
    expect(() => queue.appeal('adv-1', 'x', 'second appeal attempt')).toThrow(/already exists/);
    expect(() => queue.resolveAppeal('adv-1', human('emergency_officer', 'officer-1'), 'overturn')).toThrow(/different person/);
    const res = queue.resolveAppeal('adv-1', human('emergency_officer', 'officer-2'), 'overturn');
    expect(res.status).toBe('approved');
    expect(res.appeal.status).toBe('overturned');
  });
  it('cannot appeal an undecided item', () => {
    const { queue, advisory } = setup();
    queue.enqueue(advisory, 'adv-1');
    expect(() => queue.appeal('adv-1', 'r', 'too early to appeal')).toThrow(/decided/);
  });
  it('refuses to publish an expired advisory', () => {
    const { advisory } = setup();
    expect(() => publishAdvisory(advisory, null, '2026-12-08T11:00:00.000Z')).toThrow(/expired/);
  });
  it('records a verifiable, hash-chained audit trail and detects tampering', () => {
    const { audit, queue, advisory } = setup();
    queue.enqueue(advisory, 'adv-1');
    queue.decide('adv-1', human('emergency_officer'), 'approve', 'verified by phone call');
    const events = audit.all();
    expect(events.map((e) => e.type)).toEqual(['review.enqueued', 'review.approved']);
    expect(events[0].detail.model).toBe(MODEL_VERSION);
    expect(audit.verify()).toEqual({ ok: true, brokenAt: null });
    const forged = createAuditLog({ sign: () => 'constant' });
    forged.append('some.event', 'a', 's', {}, NOW);
    expect(forged.verify().ok).toBe(true);
  });
  it('detects a broken chain with a signer that no longer matches', () => {
    let calls = 0;
    const log = createAuditLog({ sign: (s) => (calls++ < 2 ? 'h' + s.length : 'changed') });
    log.append('some.event', 'a', 's', {}, NOW);
    log.append('some.event', 'a', 's', {}, NOW);
    expect(log.verify().ok).toBe(false);
  });
  it('drops personal-looking keys and truncates long strings in audit detail', () => {
    const log = createAuditLog();
    const e = log.append('privacy.check', 'a', 's', { email: 'x@y.z', phoneNumber: '1', photoUrl: 'u', gpsLat: 1, level: 'watch', note: 'n'.repeat(500) }, NOW);
    expect(Object.keys(e.detail).sort()).toEqual(['level', 'note']);
    expect(e.detail.note.length).toBe(200);
    expect(() => log.append('Bad Type', 'a', 's', {}, NOW)).toThrow(/snake_case/);
  });
});

describe('accessible alert rendering', () => {
  const published = (depth = 20, extra = {}) => {
    const { advisory } = runFloodPipeline({ sensors: [{ sensorId: 's1', depthCm: depth, observedAt: minutesAgo(2) }] }, { now: NOW });
    return { ...advisory, published: true, ...extra };
  };

  it('names the level in words and includes range, source, time and uncertainty', () => {
    const a = renderAlert(published(20), { placeLabel: 'Test Junction' });
    expect(a.text).toContain('Flood watch at Test Junction');
    expect(a.text).toMatch(/between \d+ and \d+ centimetres/);
    expect(a.text).toContain('estimate with a range');
    expect(a.text).toContain('Sources: sensor');
    expect(a.text).toContain('Valid until 2026-12-08T10:30:00.000Z');
    expect(a.ariaLive).toBe('polite');
    expect(a.role).toBe('status');
    expect(a.versions.rules).toBe(RULES_VERSION);
  });
  it('never claims an evacuation order', () => {
    const a = renderAlert(published(20));
    expect(a.text).toContain('does not give evacuation orders');
    expect(a.text.toLowerCase()).not.toContain('evacuate now');
  });
  it('uses assertive alert role for warnings and above', () => {
    const w = renderAlert({ ...published(50), publishState: 'pending_approval' });
    expect(w.ariaLive).toBe('assertive');
    expect(w.role).toBe('alert');
  });
  it('describes unknown and lower-bound depths honestly', () => {
    const rainOnly = runFloodPipeline({ rain: { mmPerHour: 80, observedAt: minutesAgo(1) }, elevation: { siteM: 1, localMeanM: 5 } }, { now: NOW }).advisory;
    expect(renderAlert({ ...rainOnly, published: true }).text).toContain('not measured');
    const lower = { ...published(20), depthRangeCm: { lowCm: 60, highCm: null, lowerBoundOnly: true } };
    expect(renderAlert(lower).text).toContain('at least 60 centimetres');
  });
  it('mentions excluded stale data', () => {
    const { advisory } = runFloodPipeline({ sensors: [{ sensorId: 's1', depthCm: 20, observedAt: minutesAgo(2) }, { sensorId: 's2', depthCm: 20, observedAt: minutesAgo(200) }] }, { now: NOW });
    expect(renderAlert({ ...advisory, published: true }).text).toContain('older data was left out');
  });
  it('strips markup characters from the place label', () => {
    const a = renderAlert(published(20), { placeLabel: '<script>alert(1)</script> Main Rd' });
    expect(a.text).not.toContain('<');
    expect(a.text).not.toContain('>');
  });
  it('refuses to render an unpublished advisory', () => {
    expect(() => renderAlert({ level: 'watch' })).toThrow(/published/);
  });
  it('falls back to English for an unknown locale and says so', () => {
    const a = renderAlert(published(20), { locale: 'zz' });
    expect(a.locale).toBe('en');
    expect(a.localeFallback).toBe(true);
  });
  it('only accepts complete locale catalogs', () => {
    expect(() => registerLocale('xx', { title: 'only one key' })).toThrow(/missing keys/);
    expect(() => registerLocale('bad locale', {})).toThrow(/invalid locale/);
    // Synthetic placeholder catalog used only to test the mechanism, not a real translation.
    const placeholder = Object.fromEntries(
      ['level.none', 'level.info', 'level.watch', 'level.warning', 'level.emergency_candidate', 'title', 'depth', 'depth_lower_bound', 'depth_unknown', 'uncertainty', 'source', 'asof', 'validuntil', 'stale', 'authority'].map((k) => [k, `[xx] ${k} {level} {place} {low} {high} {sources} {time}`]),
    );
    registerLocale('xx', placeholder);
    const a = renderAlert(published(20), { locale: 'xx' });
    expect(a.locale).toBe('xx');
    expect(a.localeFallback).toBe(false);
    expect(a.text).toContain('[xx]');
  });
});

describe('evaluation harness', () => {
  // Synthetic labelled samples with a fixed pattern.
  function samples() {
    const out = [];
    for (let i = 0; i < 40; i += 1) {
      const truthPos = i % 2 === 0;
      const missed = i % 10 === 0;
      const falseAlarm = i % 7 === 1;
      out.push({
        truth: truthPos ? 'warning' : 'watch',
        predicted: missed ? 'watch' : falseAlarm ? 'warning' : truthPos ? 'warning' : 'watch',
        subgroup: i < 30 ? 'dense_urban' : 'rural',
        quality: i % 4 === 0 ? 'low' : 'ok',
      });
    }
    return out;
  }
  it('computes precision and recall overall and per slice', () => {
    const r = evaluateEstimates(samples());
    expect(r.overall.n).toBe(40);
    expect(r.overall.recall).toBeGreaterThan(0.5);
    expect(r.overall.precision).toBeGreaterThan(0.5);
    expect(Object.keys(r.bySubgroup)).toEqual(['dense_urban', 'rural']);
    expect(r.lowQuality.n).toBe(10);
    expect(r.note).toMatch(/not a claim about real-world/);
  });
  it('refuses to report metrics for groups below minimum support', () => {
    const r = evaluateEstimates(samples(), { minSupport: 20 });
    expect(r.bySubgroup.rural.insufficientSupport).toBe(true);
    expect(r.bySubgroup.rural.precision).toBeNull();
  });
  it('counts abstentions and rejects empty input', () => {
    const r = evaluateEstimates([{ truth: 'warning', predicted: null }, { truth: 'none', predicted: 'none' }], { minSupport: 1 });
    expect(r.abstainRate).toBe(0.5);
    expect(r.overall.recall).toBe(0);
    expect(() => evaluateEstimates([])).toThrow(/non-empty/);
  });
  it('is deterministic and exact on a hand-computed case', () => {
    const s = [
      { truth: 'warning', predicted: 'warning' },
      { truth: 'warning', predicted: 'watch' },
      { truth: 'watch', predicted: 'warning' },
      { truth: 'watch', predicted: 'watch' },
    ];
    const r = evaluateEstimates(s, { minSupport: 1 });
    expect(r.overall).toMatchObject({ tp: 1, fp: 1, fn: 1, precision: 0.5, recall: 0.5, f1: 0.5 });
  });
});

describe('policy defaults', () => {
  it('are frozen placeholders in increasing order', () => {
    const t = DEFAULT_POLICY.levelDepthCm;
    expect(Object.isFrozen(DEFAULT_POLICY)).toBe(true);
    expect(t.info < t.watch && t.watch < t.warning && t.warning < t.emergency_candidate).toBe(true);
  });
});

describe('manual reference reading (#2748)', () => {
  const reading = (over = {}) => ({
    readingId: 'FDR-test-1',
    siteId: 'cam-test-1',
    referenceObjectId: 'gauge-board',
    visibleAboveWaterCm: 40,
    readingToleranceCm: 2,
    observedAt: minutesAgo(10),
    ...over,
  });
  it('uses the same geometry as a camera with the same visible fraction', () => {
    const manual = estimateDepthFromManualReading(reading(), CAL, NOW);
    const camera = estimateDepthFromReference(obs({ fullHeightPx: 100, visibleHeightPx: 40, pixelErrorPx: 2 }), CAL, NOW);
    expect(manual).toMatchObject({ ok: true, source: 'reference_reading', lowCm: 50, highCm: 70, lowerBoundOnly: false, calibrationVersion: 3 });
    expect([manual.lowCm, manual.highCm]).toEqual([camera.lowCm, camera.highCm]);
  });
  it('gives a lower bound only when the marker is under water', () => {
    const r = estimateDepthFromManualReading(reading({ visibleAboveWaterCm: 0 }), CAL, NOW);
    expect(r.lowerBoundOnly).toBe(true);
    expect(r.highCm).toBeNull();
  });
  it('refuses missing, expired, mismatched or unknown calibration and bad readings', () => {
    expect(estimateDepthFromManualReading(null, CAL, NOW).reasons).toEqual(['reading_missing']);
    expect(estimateDepthFromManualReading(reading(), { ...CAL, calibratedAt: '2026-01-01T00:00:00.000Z' }, NOW).reasons).toEqual(['calibration_expired']);
    expect(estimateDepthFromManualReading(reading({ siteId: 'other-site' }), CAL, NOW).reasons).toEqual(['calibration_site_mismatch']);
    expect(estimateDepthFromManualReading(reading({ referenceObjectId: 'nope' }), CAL, NOW).reasons).toEqual(['unknown_reference_object']);
    expect(estimateDepthFromManualReading(reading({ visibleAboveWaterCm: 140 }), CAL, NOW).reasons).toEqual(['invalid_reading_measurements']);
    expect(estimateDepthFromManualReading(reading({ readingToleranceCm: -1 }), CAL, NOW).reasons).toEqual(['invalid_reading_measurements']);
    expect(estimateDepthFromManualReading(reading({ observedAt: 'later' }), CAL, NOW).reasons).toEqual(['invalid_capture_time']);
  });
  it('treats readings older than the manual maximum age as stale', () => {
    expect(DEFAULT_POLICY.maxAgeMinutes.manual).toBe(120);
    expect(estimateDepthFromManualReading(reading({ observedAt: minutesAgo(121) }), CAL, NOW).stale).toBe(true);
    expect(estimateDepthFromManualReading(reading({ observedAt: minutesAgo(100) }), CAL, NOW).ok).toBe(true);
  });
  it('is fused as a calibrated source and listed when dropped', () => {
    const ok = estimateDepthFromManualReading(reading(), CAL, NOW);
    const bad = estimateDepthFromManualReading(reading({ readingId: 'FDR-test-2', referenceObjectId: 'nope' }), CAL, NOW);
    const fused = fuseEvidence({ manualEstimates: [ok, bad], rain: { mmPerHour: 45, observedAt: minutesAgo(5) } }, NOW);
    expect(fused.used).toEqual(expect.arrayContaining([{ kind: 'reference_reading', id: 'FDR-test-1', observedAt: ok.observedAt }]));
    expect(fused.dropped).toEqual([{ kind: 'reference_reading', id: 'FDR-test-2', reasons: ['unknown_reference_object'] }]);
    const g = gradeAdvisory(fused, NOW);
    expect(g.level).toBe('warning');
    expect(g.publishState).toBe('pending_approval');
    expect(g.requiredApproverRole).toBe('emergency_officer');
  });
  it('allows emergency_candidate only with a second independent kind of evidence', () => {
    const deep = estimateDepthFromManualReading(reading({ visibleAboveWaterCm: 20 }), CAL, NOW);
    expect(gradeAdvisory(fuseEvidence({ manualEstimates: [deep] }, NOW), NOW).level).toBe('warning');
    const withRain = gradeAdvisory(fuseEvidence({ manualEstimates: [deep], rain: { mmPerHour: 45, observedAt: minutesAgo(5) } }, NOW), NOW);
    expect(withRain.level).toBe('emergency_candidate');
    expect(withRain.requiredApproverRole).toBe('emergency_officer');
  });
  it('keeps vowel signs in translated place names but still strips markup', () => {
    const published = publishAdvisory(gradeAdvisory(fuseEvidence({ sensors: [{ sensorId: 's1', depthCm: 10, observedAt: minutesAgo(1) }] }, NOW), NOW), null, NOW);
    expect(renderAlert(published, { placeLabel: 'वार्ड <b>1</b>' }).heading).toContain('वार्ड b1b');
  });
});

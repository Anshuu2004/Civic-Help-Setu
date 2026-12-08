import { describe, expect, it } from 'vitest';
import {
  DEFAULT_POLICY,
  PROHIBITED_CLASSES,
  REVIEW_ROLES,
  RULES_VERSION,
  RoadSignError,
  bearingDeg,
  buildInspectionTask,
  checkBenchmark,
  createAuditLog,
  createReviewQueue,
  evaluatePredictions,
  findMissingSigns,
  haversineMeters,
  headingDiff,
  matchDetection,
  planCrop,
  prioritiseFinding,
  runSurvey,
  scoreReadability,
  stableHash,
  validateDetection,
} from './roadSignInventoryService';

// All fixtures are SYNTHETIC: invented ids and coordinates, no real signs or places.
const NOW = '2026-12-08T10:00:00.000Z';
const VIS = { occlusionFraction: 0.05, contrast: 0.9, blurVariance: 320, tiltDeg: 3 };
// Camera drives north (heading 0) toward signs placed ahead; signs face south (180).
const det = (over = {}) => ({
  detectionId: 'd-1',
  signClass: 'stop',
  confidence: 0.92,
  bbox: { x: 0.4, y: 0.3, w: 0.08, h: 0.1 },
  location: { lat: 12.9000, lng: 77.5000 },
  locationAccuracyM: 6,
  cameraHeadingDeg: 0,
  capturedAt: '2026-12-08T09:30:00.000Z',
  visibility: { ...VIS },
  modelVersion: 'test-detector-0',
  ...over,
});
const INV = [
  { assetId: 'S-1', signClass: 'stop', lat: 12.90010, lng: 77.5000, facingDeg: 180, zone: 'intersection', lastInspectedAt: '2026-06-01T00:00:00Z' },
  { assetId: 'S-2', signClass: 'school_zone', lat: 12.90200, lng: 77.5000, facingDeg: 180, zone: 'school_zone', lastInspectedAt: '2026-11-01T00:00:00Z' },
  { assetId: 'S-3', signClass: 'direction_info', lat: 12.90400, lng: 77.5000, facingDeg: 180, zone: 'standard', lastInspectedAt: '2024-01-01T00:00:00Z' },
  { assetId: 'S-4', signClass: 'stop', lat: 12.90010, lng: 77.5000, facingDeg: 0, status: 'active' },
  { assetId: 'S-5', signClass: 'stop', lat: 12.90010, lng: 77.5000, facingDeg: 180, status: 'removed' },
  { assetId: 'bad', signClass: 'unicorn', lat: 1, lng: 1, facingDeg: 0 },
];
const frame = (lat, q = 'ok', i = 0) => ({ frameId: `f-${lat}-${i}`, location: { lat, lng: 77.5 }, headingDeg: 0, quality: q });
const human = (role, id = 'insp-1') => ({ type: 'human', id, role });

describe('detection validation and privacy gate', () => {
  it('accepts a good detection and sets the disposition by confidence', () => {
    const v = validateDetection(det(), NOW);
    expect(v.ok).toBe(true);
    expect(v.disposition).toBe('accept');
    expect(validateDetection(det({ confidence: 0.6 }), NOW).disposition).toBe('review');
    expect(validateDetection(det({ confidence: 0.2 }), NOW).disposition).toBe('discard');
    expect(v.detection.modelVersion).toBe('test-detector-0');
  });
  it('rejects prohibited classes without recording any other field', () => {
    for (const c of PROHIBITED_CLASSES) {
      const v = validateDetection(det({ signClass: c.toUpperCase() }), NOW);
      expect(v).toEqual({ ok: false, errors: ['prohibited_class'], prohibited: true });
    }
  });
  it('lists every invalid field', () => {
    const v = validateDetection(det({ detectionId: '../x', signClass: 'tree', confidence: 2, bbox: { x: 0.9, y: 0, w: 0.5, h: 0.1 }, location: { lat: 100, lng: 0 }, locationAccuracyM: -1, cameraHeadingDeg: 400, capturedAt: 'nope', visibility: null }), NOW);
    expect(v.errors).toEqual(['detectionId', 'signClass', 'confidence', 'bbox', 'location', 'locationAccuracyM', 'cameraHeadingDeg', 'capturedAt', 'visibility']);
    expect(validateDetection(null, NOW).errors).toEqual(['detection_missing']);
  });
  it('rejects future capture time and out-of-range visibility', () => {
    expect(validateDetection(det({ capturedAt: '2027-01-01T00:00:00Z' }), NOW).errors).toEqual(['capturedAt']);
    expect(validateDetection(det({ visibility: { ...VIS, occlusionFraction: 1.5 } }), NOW).errors).toEqual(['visibility']);
  });
  it('rejects an inverted review/accept policy', () => {
    expect(() => validateDetection(det(), NOW, { policy: { reviewConfidence: 0.9, acceptConfidence: 0.5 } })).toThrow(/reviewConfidence/);
  });
});

describe('readability scoring', () => {
  const d = (vis, h = 0.1) => validateDetection(det({ visibility: { ...VIS, ...vis }, bbox: { x: 0.05, y: 0.0, w: 0.08, h } }), NOW).detection;
  it('rates a clear sign readable and a hidden one unreadable', () => {
    expect(scoreReadability(d({})).band).toBe('readable');
    expect(scoreReadability(d({ occlusionFraction: 0.95, contrast: 0.1, blurVariance: 5, tiltDeg: 40 }, 0.02)).band).toBe('unreadable');
  });
  it('lowers the score as occlusion rises', () => {
    const scores = [0, 0.3, 0.6, 0.9].map((o) => scoreReadability(d({ occlusionFraction: o })).score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(new Set(scores).size).toBe(4);
  });
  it('forces at least degraded when more than half is hidden', () => {
    const r = scoreReadability(d({ occlusionFraction: 0.55 }));
    expect(r.reasons).toContain('mostly_occluded');
    expect(r.band).not.toBe('readable');
  });
  it('names small and blurry causes', () => {
    const r = scoreReadability(d({ blurVariance: 10 }, 0.02));
    expect(r.reasons).toEqual(expect.arrayContaining(['sign_too_small_in_frame', 'image_blurry']));
  });
  it('does not read detector confidence', () => {
    const a = validateDetection(det({ confidence: 0.99 }), NOW).detection;
    const b = validateDetection(det({ confidence: 0.55 }), NOW).detection;
    expect(scoreReadability(a)).toEqual(scoreReadability(b));
  });
  it('keeps the score in 0..1 and is deterministic', () => {
    const r = scoreReadability(d({ occlusionFraction: 0, contrast: 1, blurVariance: 99999, tiltDeg: 0 }, 1));
    expect(r.score).toBeLessThanOrEqual(1);
    expect(JSON.stringify(scoreReadability(d({})))).toBe(JSON.stringify(scoreReadability(d({}))));
  });
});

describe('crop minimisation', () => {
  const run = (over, disposition = 'accept') => {
    const dd = validateDetection(det(over), NOW).detection;
    return planCrop(dd, scoreReadability(dd), disposition);
  };
  it('keeps nothing for a clearly readable, confident sign', () => {
    expect(run({})).toEqual({ retain: false, reason: 'not_needed', cropBox: null });
  });
  it('keeps a padded tight crop for a degraded sign, never a full frame', () => {
    const p = run({ visibility: { ...VIS, occlusionFraction: 0.7 } });
    expect(p.retain).toBe(true);
    expect(p.storeFullFrame).toBe(false);
    expect(p.requiresRedactionBeforeStaffView).toBe(true);
    expect(p.cropBox.w * p.cropBox.h).toBeLessThan(0.1);
    expect(p.deleteAfterDays).toBe(30);
  });
  it('keeps a crop for review-confidence detections', () => {
    expect(run({ confidence: 0.6 }, 'review').retain).toBe(true);
  });
  it('refuses an oversized crop that could contain people', () => {
    const p = run({ bbox: { x: 0.05, y: 0.05, w: 0.9, h: 0.9 }, visibility: { ...VIS, occlusionFraction: 0.7 } });
    expect(p).toEqual({ retain: false, reason: 'crop_too_large_may_contain_people', cropBox: null });
  });
  it('clamps the padded box to the frame', () => {
    const p = run({ bbox: { x: 0, y: 0, w: 0.2, h: 0.2 }, visibility: { ...VIS, occlusionFraction: 0.7 } });
    expect(p.cropBox.x).toBe(0);
    expect(p.cropBox.x + p.cropBox.w).toBeLessThanOrEqual(1);
  });
});

describe('geometry helpers', () => {
  it('computes distance, bearing and heading difference', () => {
    expect(haversineMeters({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeGreaterThan(111000);
    expect(Math.round(bearingDeg({ lat: 0, lng: 0 }, { lat: 1, lng: 0 }))).toBe(0);
    expect(Math.round(bearingDeg({ lat: 0, lng: 0 }, { lat: 0, lng: 1 }))).toBe(90);
    expect(headingDiff(350, 10)).toBe(20);
    expect(headingDiff(0, 180)).toBe(180);
  });
});

describe('inventory matching', () => {
  const d = (over) => validateDetection(det(over), NOW).detection;
  it('matches by class, distance and facing and skips removed or bad rows', () => {
    const m = matchDetection(d(), INV);
    expect(m.state).toBe('matched');
    expect(m.best.assetId).toBe('S-1');
    expect(m.skippedInventoryRows).toBe(1);
    expect(m.candidates.map((c) => c.assetId)).toEqual(['S-1']);
  });
  it('ignores a sign facing the wrong way (S-4 faces the camera heading)', () => {
    expect(matchDetection(d(), INV).candidates.find((c) => c.assetId === 'S-4')).toBeUndefined();
  });
  it('reports unmatched detections as candidates for a human', () => {
    expect(matchDetection(d({ location: { lat: 13.5, lng: 77.5 } }), INV).state).toBe('unmatched_detection');
    expect(matchDetection(d({ signClass: 'no_entry' }), INV).state).toBe('unmatched_detection');
  });
  it('reports ambiguity rather than guessing', () => {
    const twin = [...INV, { assetId: 'S-1b', signClass: 'stop', lat: 12.90011, lng: 77.5, facingDeg: 180 }];
    const m = matchDetection(d(), twin);
    expect(m.state).toBe('ambiguous');
    expect(m.best).toBeNull();
  });
  it('widens the radius with GPS error up to a cap', () => {
    expect(matchDetection(d({ locationAccuracyM: 40 }), INV).radiusM).toBe(40);
    expect(matchDetection(d({ locationAccuracyM: 200 }), INV).radiusM).toBe(60);
  });
  it('rejects a non-array inventory', () => {
    expect(() => matchDetection(d(), {})).toThrow(RoadSignError);
  });
});

describe('missing-sign inference', () => {
  const seen = (assetId, over = {}) => {
    const dd = validateDetection(det({ detectionId: `d-${assetId}`, ...over }), NOW).detection;
    return { ...dd, matchedAssetId: assetId, readability: scoreReadability(dd) };
  };
  const frames = [frame(12.8998, 'ok', 1), frame(12.89985, 'ok', 2), frame(12.8999, 'ok', 3)];
  it('flags a covered sign with no detection as a hint only', () => {
    const out = findMissingSigns([INV[0]], frames, []);
    expect(out[0]).toMatchObject({ assetId: 'S-1', finding: 'likely_missing', note: 'hint_for_human_inspection_only' });
  });
  it('does not flag a sign that was seen', () => {
    expect(findMissingSigns([INV[0]], frames, [seen('S-1')])[0].finding).toBe('readable');
  });
  it('reports the readability band of a seen but hidden sign', () => {
    const hidden = seen('S-1', { visibility: { ...VIS, occlusionFraction: 0.9, contrast: 0.2, blurVariance: 20 } });
    expect(['poor', 'unreadable', 'degraded']).toContain(findMissingSigns([INV[0]], frames, [hidden])[0].finding);
  });
  it('does not assess a sign with too little or poor-quality coverage', () => {
    expect(findMissingSigns([INV[0]], [frames[0]], [])[0]).toMatchObject({ finding: 'not_assessed', reason: 'insufficient_coverage' });
    const bad = frames.map((f) => ({ ...f, quality: 'low' }));
    expect(findMissingSigns([INV[0]], bad, [])[0]).toMatchObject({ finding: 'not_assessed', reason: 'low_quality_coverage' });
    expect(findMissingSigns([INV[0]], [], [])[0].finding).toBe('not_assessed');
  });
  it('ignores frames facing away or too far away', () => {
    const away = frames.map((f) => ({ ...f, headingDeg: 180 }));
    expect(findMissingSigns([INV[0]], away, [])[0].finding).toBe('not_assessed');
    const far = [frame(12.85, 'ok', 1), frame(12.851, 'ok', 2)];
    expect(findMissingSigns([INV[0]], far, [])[0].finding).toBe('not_assessed');
  });
  it('skips removed and malformed inventory rows and sorts by id', () => {
    const out = findMissingSigns([INV[4], INV[5], INV[1], INV[0]], frames, []);
    expect(out.map((o) => o.assetId)).toEqual(['S-1', 'S-2']);
  });
});

describe('priority rules', () => {
  const f = (finding) => ({ assetId: 'S-1', finding });
  const now = NOW;
  it('ranks school-zone and high-risk signs above standard ones', () => {
    const school = prioritiseFinding(f('likely_missing'), INV[1], now);
    const standard = prioritiseFinding(f('likely_missing'), INV[2], now);
    expect(school.score).toBeGreaterThan(standard.score);
    expect(school.band).toBe('P1');
  });
  it('ranks missing above degraded and gives an overdue bonus', () => {
    const missing = prioritiseFinding(f('likely_missing'), INV[0], now);
    const degraded = prioritiseFinding(f('degraded'), INV[0], now);
    expect(missing.score).toBeGreaterThan(degraded.score);
    expect(prioritiseFinding(f('degraded'), INV[2], now).parts.overdue).toBe(10);
    expect(prioritiseFinding(f('degraded'), INV[1], now).parts.overdue).toBe(0);
  });
  it('never takes an automatic action and ignores detector confidence', () => {
    const p = prioritiseFinding({ ...f('poor'), confidence: 0.01 }, INV[0], now);
    expect(p.autoAction).toBe('none');
    expect(p).toEqual(prioritiseFinding({ ...f('poor'), confidence: 0.99 }, INV[0], now));
    expect(p.rulesVersion).toBe(RULES_VERSION);
  });
  it('puts unassessed and readable findings at the bottom', () => {
    expect(prioritiseFinding(f('not_assessed'), INV[1], now).band).toBe('P4');
    expect(prioritiseFinding(f('readable'), INV[1], now).band).toBe('P4');
  });
  it('treats an unknown zone as standard', () => {
    expect(prioritiseFinding(f('poor'), { ...INV[0], zone: 'weird' }, now).zone).toBe('standard');
  });
});

describe('survey pipeline', () => {
  const survey = (over = {}) => ({
    detections: [det()],
    frames: [frame(12.8998, 'ok', 1), frame(12.89985, 'ok', 2), frame(12.8999, 'ok', 3), frame(12.9018, 'ok', 4), frame(12.90185, 'ok', 5), frame(12.9019, 'ok', 6)],
    inventory: INV.slice(0, 2),
    ...over,
  });
  it('finds the missing school sign and ranks it first for review', () => {
    const r = runSurvey(survey(), { now: NOW });
    expect(r.requiresHumanReview).toBe(true);
    const missing = r.findings.find((x) => x.assetId === 'S-2');
    expect(missing.finding).toBe('likely_missing');
    expect(r.findings[0].assetId).toBe('S-2');
    expect(r.findings.find((x) => x.assetId === 'S-1')).toBeUndefined();
    expect(r.counts).toMatchObject({ received: 1, accepted: 1 });
  });
  it('counts prohibited, invalid and discarded detections without describing them', () => {
    const r = runSurvey(survey({ detections: [det(), det({ detectionId: 'd-2', signClass: 'person' }), { nope: 1 }, det({ detectionId: 'd-3', confidence: 0.1 })] }), { now: NOW });
    expect(r.counts).toMatchObject({ received: 4, accepted: 1, prohibited: 1, invalid: 1, discarded: 1 });
    expect(JSON.stringify(r)).not.toContain('person');
  });
  it('lists unmatched detections for a human to add', () => {
    const r = runSurvey(survey({ detections: [det({ location: { lat: 13.5, lng: 77.5 } })] }), { now: NOW });
    expect(r.unmatched).toEqual([{ detectionId: 'd-1', state: 'unmatched_detection', signClass: 'stop' }]);
  });
  it('flags results as possibly incomplete when the detector is unavailable', () => {
    const r = runSurvey(survey(), { now: NOW, infer: () => { throw new Error('down'); } });
    expect(r.inference).toBe('unavailable');
    expect(r.flags).toContain('detector_unavailable_findings_may_be_incomplete');
    expect(runSurvey(survey(), { now: NOW, infer: () => null }).inference).toBe('unavailable');
    expect(runSurvey(survey(), { now: NOW, infer: () => ({}) }).inference).toBe('ok');
  });
  it('keeps only needed crops and is deterministic', () => {
    const r = runSurvey(survey({ detections: [det(), det({ detectionId: 'd-9', confidence: 0.6, location: { lat: 12.902, lng: 77.5 }, signClass: 'school_zone' })] }), { now: NOW });
    expect(r.detections.filter((d) => d.crop.retain)).toHaveLength(1);
    expect(JSON.stringify(r)).toBe(JSON.stringify(runSurvey(survey({ detections: [det(), det({ detectionId: 'd-9', confidence: 0.6, location: { lat: 12.902, lng: 77.5 }, signClass: 'school_zone' })] }), { now: NOW })));
  });
  it('handles empty input', () => {
    const r = runSurvey({ inventory: [] }, { now: NOW });
    expect(r.findings).toEqual([]);
    expect(r.counts.received).toBe(0);
  });
});

describe('human approval gate', () => {
  function approvedItem() {
    const audit = createAuditLog();
    const queue = createReviewQueue({ audit, now: NOW, roles: REVIEW_ROLES });
    queue.enqueue({ subjectId: 'find-S-2', requiredRole: 'inspector', summary: { finding: 'likely_missing' } });
    return { queue, audit };
  }
  const finding = { assetId: 'S-2', finding: 'likely_missing' };
  const priority = prioritiseFinding(finding, INV[1], NOW);
  it('refuses to build a task before a human approves', () => {
    const { queue } = approvedItem();
    expect(() => buildInspectionTask(finding, priority, queue.get('find-S-2'))).toThrow(/approval/);
    expect(() => buildInspectionTask(finding, priority, null)).toThrow(RoadSignError);
    queue.decide('find-S-2', human('inspector'), 'reject', 'sign was removed on purpose');
    expect(() => buildInspectionTask(finding, priority, queue.get('find-S-2'))).toThrow(/approval/);
  });
  it('builds an inspection-only task after approval', () => {
    const { queue } = approvedItem();
    queue.decide('find-S-2', human('inspector'), 'approve', 'confirmed from video');
    const t = buildInspectionTask(finding, priority, queue.get('find-S-2'));
    expect(t).toMatchObject({ assetId: 'S-2', action: 'inspect_on_site', priorityBand: 'P1', approvedBy: 'insp-1' });
    expect(t.note).toMatch(/Inspection request only/);
    expect(t.taskId).toMatch(/^insp-[0-9a-f]{14}$/);
  });
});

describe('benchmark check', () => {
  const perfect = (n) => Array.from({ length: n }, (_, i) => ({ truth: i % 2 ? 'stop' : 'give_way', predicted: i % 2 ? 'stop' : 'give_way', subgroup: i % 4 < 2 ? 'day' : 'night', quality: i % 5 === 0 ? 'low' : 'ok' }));
  it('passes a clean synthetic benchmark', () => {
    const r = checkBenchmark(evaluatePredictions(perfect(80)));
    expect(r).toEqual({ pass: true, problems: [] });
  });
  it('fails closed on weak classes and thin slices', () => {
    const s = perfect(40);
    s[0].predicted = 'stop';
    s[2].predicted = null;
    const r = checkBenchmark(evaluatePredictions(s), { minPrecision: 0.99, minRecall: 0.99 });
    expect(r.pass).toBe(false);
    expect(r.problems.length).toBeGreaterThan(0);
    const thin = checkBenchmark(evaluatePredictions(perfect(8)));
    expect(thin.pass).toBe(false);
    expect(thin.problems).toContain('low_quality_slice:insufficient_support');
  });
  it('exposes frozen defaults', () => {
    expect(Object.isFrozen(DEFAULT_POLICY)).toBe(true);
    expect(stableHash('x')).toHaveLength(14);
  });
});

describe('shared review queue, appeal and audit', () => {
  const T = '2026-12-08T10:00:00.000Z';
  const roles = { reviewer: ['reviewer', 'supervisor'], supervisor: ['supervisor'] };
  const human = (role, id = 'person-1') => ({ type: 'human', id, role });
  function setup() {
    const audit = createAuditLog();
    const queue = createReviewQueue({ audit, now: T, roles });
    queue.enqueue({ subjectId: 'case-1', requiredRole: 'reviewer', summary: { kind: 'synthetic', score: 0.4 } });
    return { audit, queue };
  }

  it('enqueues, lists and gets items', () => {
    const { queue } = setup();
    expect(queue.list('pending')).toHaveLength(1);
    expect(queue.get('case-1').status).toBe('pending');
    expect(queue.get('nope')).toBeNull();
  });
  it('rejects bad ids, unknown roles and duplicates', () => {
    const { queue } = setup();
    expect(() => queue.enqueue({ subjectId: '../x', requiredRole: 'reviewer' })).toThrow(/subjectId/);
    expect(() => queue.enqueue({ subjectId: 'c2', requiredRole: 'wizard' })).toThrow(/unknown required role/);
    expect(() => queue.enqueue({ subjectId: 'case-1', requiredRole: 'reviewer' })).toThrow(/already queued/);
  });
  it('accepts only human actors in an allowed role, with a reason', () => {
    const { queue } = setup();
    expect(() => queue.decide('case-1', { type: 'system', id: 'model', role: 'reviewer' }, 'approve', 'auto approve')).toThrow(/human/);
    expect(() => queue.decide('case-1', human('citizen'), 'approve', 'not allowed')).toThrow(/cannot decide/);
    expect(() => queue.decide('case-1', human('reviewer'), 'approve', 'no')).toThrow(/reason/);
    expect(() => queue.decide('case-1', human('reviewer'), 'maybe', 'long enough')).toThrow(/decision/);
    expect(() => queue.decide('missing', human('reviewer'), 'approve', 'long enough')).toThrow(/no such item/);
  });
  it('supports correction and refuses a second decision', () => {
    const { queue } = setup();
    expect(() => queue.decide('case-1', human('reviewer'), 'correct', 'wrong class')).toThrow(/correction/);
    const done = queue.decide('case-1', human('reviewer'), 'correct', 'wrong class', { label: 'other' });
    expect(done.status).toBe('corrected');
    expect(done.correction).toEqual({ label: 'other' });
    expect(() => queue.decide('case-1', human('reviewer'), 'approve', 'second try')).toThrow(/corrected/);
  });
  it('allows an appeal that a different person resolves', () => {
    const { queue } = setup();
    expect(() => queue.appeal('case-1', 'ref-1', 'too early to appeal')).toThrow(/decided/);
    queue.decide('case-1', human('reviewer', 'person-1'), 'reject', 'not enough evidence');
    queue.appeal('case-1', 'ref-1', 'new evidence is available');
    expect(() => queue.appeal('case-1', 'ref-1', 'a second appeal')).toThrow(/already exists/);
    expect(() => queue.resolveAppeal('case-1', human('supervisor', 'person-1'), 'overturn')).toThrow(/different person/);
    expect(() => queue.resolveAppeal('case-1', human('reviewer', 'person-2'), 'overturn')).not.toThrow();
    expect(queue.get('case-1').status).toBe('approved');
    expect(() => queue.resolveAppeal('case-1', human('reviewer', 'person-3'), 'uphold')).toThrow(/no open appeal/);
  });
  it('validates appeal outcomes and text', () => {
    const { queue } = setup();
    queue.decide('case-1', human('reviewer'), 'approve', 'looks right');
    expect(() => queue.appeal('case-1', 'r', 'x')).toThrow(/reason/);
    queue.appeal('case-1', 'r', 'please look again');
    expect(() => queue.resolveAppeal('case-1', human('reviewer', 'person-2'), 'maybe')).toThrow(/uphold or overturn/);
  });
  it('writes a verifiable audit chain without free text', () => {
    const { audit, queue } = setup();
    queue.decide('case-1', human('reviewer'), 'approve', 'a private free text note');
    const events = audit.all();
    expect(events.map((e) => e.type)).toEqual(['review.enqueued', 'review.approved']);
    expect(JSON.stringify(events)).not.toContain('private free text');
    expect(audit.verify()).toEqual({ ok: true, brokenAt: null });
  });
  it('detects a signer mismatch as a broken chain', () => {
    let calls = 0;
    const log = createAuditLog({ sign: (s) => (calls++ < 2 ? `h${s.length}` : 'changed') });
    log.append('some.event', 'a', 's', {}, T);
    log.append('some.event', 'a', 's', {}, T);
    expect(log.verify().ok).toBe(false);
  });
  it('drops personal-looking keys, truncates strings and rejects bad event names', () => {
    const log = createAuditLog();
    const e = log.append('privacy.check', 'a', 's', { email: 'x@y.z', phoneNumber: '1', photoUrl: 'u', gpsLat: 1, bodyText: 'secret', level: 'watch', note: 'n'.repeat(500), nested: { a: 1 } }, T);
    expect(Object.keys(e.detail).sort()).toEqual(['level', 'note']);
    expect(e.detail.note.length).toBe(200);
    expect(() => log.append('Bad Type', 'a', 's', {}, T)).toThrow(/snake_case/);
    expect(() => log.append('ok.type', 'a', 's', {}, 'not a time')).toThrow(/valid time/);
  });
  it('hashes deterministically', () => {
    expect(stableHash('abc')).toBe(stableHash('abc'));
    expect(stableHash('abc')).not.toBe(stableHash('abd'));
    expect(stableHash('abc')).toMatch(/^[0-9a-f]{14}$/);
  });
});

describe('shared evaluation harness', () => {
  // Synthetic labelled samples with a fixed pattern.
  function samples() {
    const out = [];
    for (let i = 0; i < 40; i += 1) {
      const truth = i % 2 === 0 ? 'a' : 'b';
      let predicted = truth;
      if (i % 10 === 0) predicted = 'b';
      if (i % 7 === 1) predicted = 'a';
      if (i % 13 === 3) predicted = null;
      out.push({ truth, predicted, subgroup: i < 30 ? 'group_x' : 'group_y', quality: i % 4 === 0 ? 'low' : 'ok' });
    }
    return out;
  }
  it('computes exact precision and recall on a hand-computed case', () => {
    const r = evaluatePredictions([
      { truth: 'a', predicted: 'a' },
      { truth: 'a', predicted: 'b' },
      { truth: 'b', predicted: 'a' },
      { truth: 'b', predicted: 'b' },
    ], { minSupport: 1 });
    expect(r.overall.perClass.a).toMatchObject({ tp: 1, fp: 1, fn: 1, precision: 0.5, recall: 0.5, f1: 0.5 });
    expect(r.overall.accuracyOnAnswered).toBe(0.5);
  });
  it('slices by subgroup and quality and is deterministic', () => {
    const r = evaluatePredictions(samples());
    expect(Object.keys(r.bySubgroup)).toEqual(['group_x', 'group_y']);
    expect(r.lowQuality.n).toBe(10);
    expect(r.goodQuality.n).toBe(30);
    expect(JSON.stringify(evaluatePredictions(samples()))).toBe(JSON.stringify(r));
    expect(r.note).toMatch(/not a claim about real-world/);
  });
  it('withholds numbers for slices below minimum support', () => {
    const r = evaluatePredictions(samples(), { minSupport: 20 });
    expect(r.bySubgroup.group_y.insufficientSupport).toBe(true);
    expect(r.bySubgroup.group_y.perClass.a.precision).toBeNull();
    expect(r.bySubgroup.group_y.accuracyOnAnswered).toBeNull();
  });
  it('counts abstentions as lost coverage, not as correct answers', () => {
    const r = evaluatePredictions([{ truth: 'a', predicted: null }, { truth: 'a', predicted: 'a' }], { minSupport: 1 });
    expect(r.overall.abstained).toBe(1);
    expect(r.overall.coverage).toBe(0.5);
    expect(r.overall.perClass.a.recall).toBe(0.5);
  });
  it('rejects empty input', () => {
    expect(() => evaluatePredictions([])).toThrow(/non-empty/);
    expect(() => evaluatePredictions('x')).toThrow(RoadSignError);
  });
});

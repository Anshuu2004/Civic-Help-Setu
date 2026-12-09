import { describe, it, expect } from 'vitest';
import {
  parseUtc, mergePolicy, can, createAuditLog, verifyAuditChain, normaliseRoute, validateStop, validateCapture, assessQuality, buildCaptureChecklist,
  normalizeModelOutput, runInference, compareRoutes, evaluateMeasurements, deriveFindings, decideRoute, createReviewDesk, clusterFindings, compareAudits,
  buildStopReport, toObservations, describeFinding, evaluateDetector, wilson, sweepRetention, DEFAULT_POLICY, BusStopAuditError, LABELS, FINDING_CODES,
} from './busStopVisionAuditService';
import { assessStop } from './busStopAccessibilityService';

// All fixtures are SYNTHETIC: invented stop and device ids, made-up route numbers, fake hashes, no images.
const NOW = Date.parse('2026-12-08T12:00:00Z');
const HOUR = 3600000;
const DAY = 86400000;
const at = (off) => new Date(NOW + off).toISOString().replace('.000Z', 'Z');
let n = 0;
const hash = (i = ++n) => i.toString(16).padStart(64, '0');
const stopRaw = (o = {}) => ({ stopId: 'STOP1', expectedRoutes: ['12A', '45', '7'], shelterExpected: true, tactileExpected: true, ...o });
const stop = (o) => validateStop(stopRaw(o)).stop;
const capRaw = (o = {}) => ({
  captureId: `cap${++n}`, stopId: 'STOP1', capturedAt: at(-HOUR), deviceId: 'dev1', distanceFromStopM: 10, locationAccuracyM: 8,
  quality: { blurVariance: 120, meanLuma: 120, underexposedFraction: 0.05, overexposedFraction: 0.05, widthPx: 1280, heightPx: 720 },
  slice: { lighting: 'day', weather: 'clear', angle: 'front' }, imageHash: hash(), redactionAttested: true, detections: [], ocrRoutes: [], measurements: [], ...o,
});
const cap = (o) => validateCapture(capRaw(o), { now: NOW }).capture;
const det = (label, confidence = 0.9) => ({ label, confidence });
const ocr = (...tokens) => tokens.map((t) => ({ token: t, confidence: 0.9 }));
const analyse = (o, st = stop()) => {
  const c = cap(o);
  const findings = deriveFindings(c, st);
  const quality = assessQuality(c.quality);
  return { capture: c, findings, quality, route: decideRoute({ capture: c, findings, quality }) };
};

describe('policy and helpers', () => {
  it('parses strict UTC and validates policy', () => {
    expect(parseUtc('2026-12-08T12:00:00Z')).toBe(NOW);
    expect(parseUtc('2026-12-32T12:00:00Z')).toBeNull();
    expect(parseUtc(5)).toBeNull();
    expect(() => mergePolicy({ kerbHeightMm: [200, 100] })).toThrow(BusStopAuditError);
    expect(() => mergePolicy({ reviewConfidence: 0.9, highConfidence: 0.8 })).toThrow(/confidences/);
    expect(() => mergePolicy({ maxPlatformGapMm: -1 })).toThrow(/maxPlatformGapMm/);
    expect(Object.isFrozen(DEFAULT_POLICY)).toBe(true);
  });
  it('normalises route tokens', () => {
    expect(normaliseRoute(' 12-a ')).toBe('12A');
    expect(normaliseRoute(5)).toBe('');
  });
});

describe('asset record', () => {
  it('accepts and normalises a stop', () => {
    const v = validateStop(stopRaw({ expectedRoutes: ['45', '12-a', '45'] }));
    expect(v.ok).toBe(true);
    expect(v.stop.expectedRoutes).toEqual(['12A', '45']);
  });
  it('rejects bad stops and personal-data keys', () => {
    expect(validateStop(stopRaw({ stopId: '../x' })).codes).toContain('bad_stopId');
    expect(validateStop(stopRaw({ expectedRoutes: ['TOOLONG123'] })).codes).toContain('bad_expectedRoutes');
    expect(validateStop(stopRaw({ shelterExpected: 'yes' })).codes).toContain('bad_shelterExpected');
    expect(validateStop({ ...stopRaw(), ownerName: 'x' }).codes).toContain('forbidden_content');
    expect(validateStop({ ...stopRaw(), extra: 1 }).codes).toContain('unknown_field');
    expect(validateStop(null).codes).toEqual(['not_an_object']);
  });
});

describe('capture validation', () => {
  it('accepts a clean capture and normalises OCR tokens', () => {
    const v = validateCapture(capRaw({ ocrRoutes: [{ token: '12-a', confidence: 0.9 }] }), { now: NOW });
    expect(v.ok).toBe(true);
    expect(v.capture.ocrRoutes[0].token).toBe('12A');
    expect(JSON.stringify(v.capture)).not.toMatch(/"lat"|"lon"/);
  });
  it('rejects raw images, faces, plates and any personal field', () => {
    for (const extra of [{ imageBase64: 'AAAA' }, { faceBoxes: [[1, 2, 3, 4]] }, { plateText: 'XX' }, { personCount: 3 }, { photoUrl: 'x' }, { reporterName: 'A' }, { phone: '1' }, { passengerId: 'p' }]) {
      const v = validateCapture({ ...capRaw(), ...extra }, { now: NOW });
      expect(v.ok).toBe(false);
      expect(v.codes).toContain('forbidden_content');
    }
    expect(validateCapture({ ...capRaw(), quality: { ...capRaw().quality, faceScore: 1 } }, { now: NOW }).codes).toContain('forbidden_content');
    expect(validateCapture({ ...capRaw(), detections: [{ label: 'shelter_intact', confidence: 0.9, faceBox: [1] }] }, { now: NOW }).codes).toContain('forbidden_content');
    expect(validateCapture({ ...capRaw(), colour: 'red' }, { now: NOW }).codes).toContain('unknown_field');
  });
  it('rejects bad hashes, times, positions, enums and values', () => {
    const c = (o) => validateCapture(capRaw(o), { now: NOW }).codes;
    expect(c({ imageHash: 'xyz' })).toContain('bad_imageHash');
    expect(c({ capturedAt: at(HOUR) })).toContain('in_the_future');
    expect(c({ capturedAt: at(-30 * DAY) })).toContain('too_old');
    expect(c({ capturedAt: 'soon' })).toContain('bad_capturedAt');
    expect(c({ distanceFromStopM: 400 })).toContain('too_far_from_stop');
    expect(c({ locationAccuracyM: 400 })).toContain('location_too_imprecise');
    expect(c({ distanceFromStopM: -1 })).toContain('bad_distanceFromStopM');
    expect(c({ slice: { lighting: 'noon', weather: 'clear', angle: 'front' } })).toContain('bad_slice_lighting');
    expect(c({ detections: [{ label: 'dragon', confidence: 0.9 }] })).toContain('bad_detection');
    expect(c({ detections: [{ label: 'shelter_intact', confidence: 2 }] })).toContain('bad_detection');
    expect(c({ ocrRoutes: [{ token: 'TOO-LONG-TOKEN', confidence: 0.9 }] })).toContain('bad_ocrRoute');
    expect(c({ measurements: [{ kind: 'kerb_height_mm', valueMm: -5, instrument: 'tape' }] })).toContain('bad_measurement');
    expect(c({ measurements: [{ kind: 'kerb_height_mm', valueMm: 9999, instrument: 'tape' }] })).toContain('bad_measurement');
    expect(c({ measurements: [{ kind: 'kerb_height_mm', valueMm: 100, instrument: 'eyeball' }] })).toContain('bad_measurement');
    expect(c({ measurements: [{ kind: 'weight_kg', valueMm: 100, instrument: 'tape' }] })).toContain('bad_measurement');
    expect(c({ redactionAttested: 'yes' })).toContain('bad_redactionAttested');
    expect(c({ captureId: '<x>' })).toContain('bad_captureId');
    expect(c({ detections: Array.from({ length: 31 }, () => det('shelter_intact')) })).toContain('bad_detections');
    expect(validateCapture('x').codes).toEqual(['not_an_object']);
  });
  it('rejects missing fields and prototype-pollution keys', () => {
    const partial = capRaw();
    delete partial.imageHash;
    expect(validateCapture(partial, { now: NOW }).codes).toContain('missing_imageHash');
    const evil = JSON.parse('{"__proto__": {"polluted": true}, "captureId": "x"}');
    expect(validateCapture(evil, { now: NOW }).ok).toBe(false);
    expect({}.polluted).toBeUndefined();
  });
});

describe('quality and checklist', () => {
  it('flags each quality problem with guidance', () => {
    const q = (o) => assessQuality({ ...capRaw().quality, ...o });
    expect(q({}).usable).toBe(true);
    expect(q({ blurVariance: 5 }).guidance).toContain('hold_steady_and_refocus');
    expect(q({ meanLuma: 5 }).flags).toContain('too_dark');
    expect(q({ overexposedFraction: 0.7 }).flags).toContain('too_bright');
    expect(q({ widthPx: 200, heightPx: 200 }).flags).toContain('low_resolution');
    expect(q({ blurVariance: 1, meanLuma: 1 }).score).toBeLessThan(0.6);
  });
  it('builds a mobile checklist that depends on the asset record', () => {
    const full = buildCaptureChecklist(stop());
    expect(full.steps.map((s) => s.id)).toEqual(['wide_view', 'shelter', 'route_board', 'boarding_zone', 'measure_kerb', 'measure_gap', 'measure_width', 'tactile']);
    expect(full.steps[0].text).toMatch(/Do not include people/);
    expect(full.steps.find((s) => s.id === 'measure_kerb').text).toMatch(/placeholder/);
    const bare = buildCaptureChecklist(stop({ shelterExpected: false, tactileExpected: false, expectedRoutes: [] }));
    expect(bare.steps.map((s) => s.id)).not.toContain('shelter');
    expect(bare.steps.find((s) => s.id === 'route_board').text).toMatch(/no routes/);
    expect(full.manualMode).toMatch(/reviewer will decide/);
  });
});

describe('inference adapter', () => {
  it('normalises good output and rejects bad output', () => {
    expect(normalizeModelOutput({ detections: [det('shelter_intact')], ocrRoutes: [{ token: '7', confidence: 0.8 }] }).ok).toBe(true);
    expect(normalizeModelOutput(null).ok).toBe(false);
    expect(normalizeModelOutput({ detections: [{ label: 'x', confidence: 1 }] }).error).toBe('bad_detection');
    expect(normalizeModelOutput({ detections: [], ocrRoutes: [{ token: '!!', confidence: 1 }] }).error).toBe('bad_ocr_route');
    expect(normalizeModelOutput({ detections: Array.from({ length: 31 }, () => det('shelter_intact')) }).error).toBe('too_many_detections');
  });
  it('falls back to manual inspection on timeout, error or bad output', async () => {
    const ok = await runInference(async () => ({ detections: [det('shelter_damaged')] }), {});
    expect(ok).toMatchObject({ ok: true, fallback: null });
    expect(await runInference(() => new Promise(() => {}), {}, { timeoutMs: 20 })).toMatchObject({ ok: false, fallback: 'manual_inspection', reason: 'timeout' });
    expect(await runInference(async () => { throw new Error('boom'); }, {})).toMatchObject({ reason: 'adapter_error' });
    expect(await runInference(async () => ({ nonsense: true }), {})).toMatchObject({ reason: 'output_not_object' });
  });
});

describe('route board comparison', () => {
  it('matches, finds missing and unexpected routes, and respects the confidence floor', () => {
    const r = compareRoutes(['12A', '45', '7'], ocr('12A', '45', '99'));
    expect(r).toMatchObject({ matched: ['12A', '45'], missing: ['7'], unexpected: ['99'], readable: true });
    const low = compareRoutes(['12A'], [{ token: '12A', confidence: 0.2 }]);
    expect(low.unreadable).toBe(true);
    expect(low.missing).toEqual([]);
  });
  it('treats a one-character OCR slip as uncertain, not a mismatch, but not for short tokens', () => {
    const r = compareRoutes(['12A'], ocr('12B'));
    expect(r.uncertain).toEqual([{ expected: '12A', read: '12B' }]);
    expect(r.missing).toEqual([]);
    expect(r.unexpected).toEqual([]);
    const short = compareRoutes(['7'], ocr('1'));
    expect(short.missing).toEqual(['7']);
    expect(compareRoutes(['345'], ocr('34')).uncertain).toHaveLength(0);
    expect(compareRoutes(['345'], ocr('3457')).uncertain).toHaveLength(1);
    expect(compareRoutes(['345'], ocr('9999')).missing).toEqual(['345']);
  });
});

describe('measurements', () => {
  const m = (kind, valueMm, instrument = 'laser') => ({ kind, valueMm, instrument });
  it('passes, fails and marks borderline within the instrument tolerance', () => {
    const r = evaluateMeasurements([m('kerb_height_mm', 150), m('kerb_height_mm', 60), m('kerb_height_mm', 98), m('kerb_height_mm', 98, 'tape')]);
    expect(r.map((x) => x.status)).toEqual(['measured_pass', 'measured_fail', 'borderline', 'borderline']);
    const gap = evaluateMeasurements([m('platform_gap_mm', 45), m('platform_gap_mm', 52), m('platform_gap_mm', 90), m('platform_gap_mm', 53, 'laser'), m('platform_gap_mm', 54, 'tape')]);
    expect(gap.map((x) => x.status)).toEqual(['measured_pass', 'borderline', 'measured_fail', 'measured_fail', 'borderline']);
    const w = evaluateMeasurements([m('clear_width_mm', 1500), m('clear_width_mm', 900), m('clear_width_mm', 1198)]);
    expect(w.map((x) => x.status)).toEqual(['measured_pass', 'measured_fail', 'borderline']);
    expect(r[1]).toMatchObject({ code: 'kerb_height_out_of_range', toleranceMm: 2 });
    expect(evaluateMeasurements([m('kerb_height_mm', 250)])[0].status).toBe('measured_fail');
  });
});

describe('findings', () => {
  const codes = (a) => a.findings.map((f) => f.code);
  it('reports nothing for a clean capture and the route stays advisory', () => {
    const a = analyse({ detections: [det('route_board_present'), det('shelter_intact'), det('boarding_zone_clear'), det('tactile_paving_present')], ocrRoutes: ocr('12A', '45', '7'), measurements: [{ kind: 'kerb_height_mm', valueMm: 150, instrument: 'laser' }] });
    expect(a.findings).toEqual([]);
    expect(a.route).toMatchObject({ route: 'no_issue_suggested', advisoryOnly: true });
    expect(a.route.note).toMatch(/not a statement that the stop is accessible/);
  });
  it('flags a missing board only when routes are expected', () => {
    expect(codes(analyse({ detections: [det('route_board_absent')] }))).toEqual(['missing_route_board']);
    expect(codes(analyse({ detections: [det('route_board_absent')] }, stop({ expectedRoutes: [] })))).toEqual([]);
  });
  it('ignores shelter and tactile labels the asset record does not expect', () => {
    const st = stop({ shelterExpected: false, tactileExpected: false });
    expect(codes(analyse({ detections: [det('shelter_absent'), det('shelter_damaged'), det('tactile_paving_absent')] }, st))).toEqual([]);
    expect(codes(analyse({ detections: [det('shelter_damaged'), det('tactile_paving_absent')] }))).toEqual(['damaged_shelter', 'tactile_paving_missing']);
  });
  it('uses the review and high confidence thresholds', () => {
    expect(analyse({ detections: [det('shelter_damaged', 0.49)] }).findings).toEqual([]);
    const low = analyse({ detections: [det('shelter_damaged', 0.6)] });
    expect(low.findings[0]).toMatchObject({ status: 'suspected', needsManual: true });
    const high = analyse({ detections: [det('shelter_damaged', 0.95)] });
    expect(high.findings[0].needsManual).toBe(false);
    expect(high.route.route).toBe('standard_review');
  });
  it('marks contradicting labels as a conflict that needs manual inspection', () => {
    const a = analyse({ detections: [det('shelter_intact', 0.9), det('shelter_damaged', 0.9)] });
    expect(a.findings[0]).toMatchObject({ code: 'damaged_shelter', status: 'conflict', needsManual: true });
    expect(a.route.route).toBe('manual_inspection');
  });
  it('lets measurements outrank vision and sends a failed measurement to priority review', () => {
    const a = analyse({ detections: [det('boarding_zone_clear', 0.95)], measurements: [{ kind: 'clear_width_mm', valueMm: 800, instrument: 'tape' }, { kind: 'kerb_height_mm', valueMm: 150, instrument: 'tape' }] });
    expect(codes(a)).toEqual(['clear_width_too_small']);
    expect(a.findings[0]).toMatchObject({ status: 'measured_fail', confidence: 1, needsManual: false });
    expect(a.route.route).toBe('priority_review');
    const border = analyse({ measurements: [{ kind: 'platform_gap_mm', valueMm: 52, instrument: 'tape' }] });
    expect(border.route.route).toBe('manual_inspection');
  });
  it('flags an obstructed boarding zone by vision as a suspicion only', () => {
    const a = analyse({ detections: [det('boarding_zone_obstructed', 0.9)] });
    expect(a.findings[0]).toMatchObject({ code: 'obstructed_boarding_zone', status: 'suspected' });
    expect(a.route.route).toBe('standard_review');
  });
  it('compares OCR routes with the asset record', () => {
    const a = analyse({ detections: [det('route_board_present')], ocrRoutes: ocr('12A', '45', '99') });
    expect(a.findings[0]).toMatchObject({ code: 'route_info_mismatch', status: 'suspected' });
    expect(a.findings[0].routeComparison).toMatchObject({ missing: ['7'], unexpected: ['99'] });
    const unreadable = analyse({ detections: [det('route_board_present')], ocrRoutes: [] });
    expect(unreadable.findings[0]).toMatchObject({ code: 'route_info_mismatch', status: 'unreadable', needsManual: true });
    expect(unreadable.route.route).toBe('manual_inspection');
    const near = analyse({ detections: [det('route_board_present')], ocrRoutes: ocr('12B', '45', '7') });
    expect(near.findings).toEqual([]);
  });
  it('prefers the inference result when an adapter ran, and falls back to manual inspection when it failed', async () => {
    const c = cap({ detections: [det('shelter_intact')] });
    const inf = await runInference(async () => ({ detections: [det('shelter_damaged', 0.95)] }), {});
    expect(deriveFindings(c, stop(), { inference: inf })[0].code).toBe('damaged_shelter');
    const failed = await runInference(async () => { throw new Error('x'); }, {});
    const q = assessQuality(c.quality);
    const route = decideRoute({ capture: c, findings: [], quality: q, inference: failed });
    expect(route).toMatchObject({ route: 'manual_inspection', humanRequired: true });
    expect(route.reasons).toContain('inference_adapter_error');
  });
  it('routes poor quality to a retake and unattested redaction to a block, before anything else', () => {
    const bad = analyse({ quality: { ...capRaw().quality, blurVariance: 3 }, detections: [det('shelter_damaged')] });
    expect(bad.route).toMatchObject({ route: 'retake_request', humanRequired: false });
    const unred = analyse({ redactionAttested: false, measurements: [{ kind: 'clear_width_mm', valueMm: 100, instrument: 'tape' }] });
    expect(unred.route).toMatchObject({ route: 'blocked_redaction', humanRequired: true });
  });
  it('is deterministic and every code is a known code', () => {
    const raw = { captureId: 'fixed1', imageHash: hash(999), detections: [det('shelter_damaged', 0.9), det('tactile_paving_absent', 0.7)], measurements: [{ kind: 'platform_gap_mm', valueMm: 90, instrument: 'tape' }] };
    expect(JSON.stringify(analyse(raw))).toBe(JSON.stringify(analyse(raw)));
    for (const f of analyse(raw).findings) expect(FINDING_CODES).toContain(f.code);
    expect(LABELS).toHaveLength(10);
  });
});

describe('review desk and appeals', () => {
  const setup = (raw = { detections: [det('shelter_damaged', 0.9), det('tactile_paving_absent', 0.9)] }) => {
    const audit = createAuditLog({ now: () => at(0) });
    const desk = createReviewDesk(audit, { now: () => at(0) });
    const a = analyse(raw);
    const task = desk.create({ capture: a.capture, stop: stop(), findings: a.findings, route: a.route });
    return { audit, desk, task };
  };
  it('creates tasks only for routes that need a human and records a hash chain', () => {
    const { desk, task, audit } = setup();
    expect(task).toMatchObject({ id: 'task-1', route: 'standard_review', status: 'open' });
    const clean = analyse({});
    expect(() => desk.create({ capture: clean.capture, stop: stop(), findings: [], route: clean.route })).toThrow(/does not create a task/);
    expect(audit.verify().ok).toBe(true);
  });
  it('lets only reviewers decide, with reasons, once per finding', () => {
    const { desk, task } = setup();
    const base = { findingCode: 'damaged_shelter', decision: 'confirm', reasonCode: 'seen_on_site', actorId: 'rev1', role: 'reviewer' };
    expect(() => desk.decide(task.id, { ...base, role: 'inspector' })).toThrow(/may not/);
    expect(() => desk.decide(task.id, { ...base, decision: 'approve' })).toThrow(/decision/);
    expect(() => desk.decide(task.id, { ...base, reasonCode: '' })).toThrow(/reason/);
    expect(() => desk.decide(task.id, { ...base, findingCode: 'nope' })).toThrow(/unknown finding/);
    expect(() => desk.decide('task-9', base)).toThrow(/unknown task/);
    expect(() => desk.decide(task.id, { ...base, decision: 'correct' })).toThrow(/valid finding code/);
    expect(() => desk.decide(task.id, { ...base, correctedCode: 'damaged_shelter' })).toThrow(/only correct/);
    expect(desk.decide(task.id, base).status).toBe('open');
    expect(() => desk.decide(task.id, base)).toThrow(/already decided/);
    const done = desk.decide(task.id, { ...base, findingCode: 'tactile_paving_missing', decision: 'reject', reasonCode: 'not_a_defect' });
    expect(done.status).toBe('decided');
  });
  it('supports correct and escalate, and an escalated finding can be decided later', () => {
    const { desk, task } = setup();
    const e = desk.decide(task.id, { findingCode: 'damaged_shelter', decision: 'escalate', reasonCode: 'needs_engineer', actorId: 'rev1', role: 'reviewer' });
    expect(e.status).toBe('escalated');
    const c = desk.decide(task.id, { findingCode: 'damaged_shelter', decision: 'correct', correctedCode: 'missing_shelter', reasonCode: 'wrong_label', actorId: 'sup1', role: 'supervisor' });
    expect(c.findings[0].review.correctedCode).toBe('missing_shelter');
  });
  it('lets the stop authority appeal an upheld finding and needs a different officer to resolve it', () => {
    const { desk, task } = setup();
    desk.decide(task.id, { findingCode: 'damaged_shelter', decision: 'confirm', reasonCode: 'seen_on_site', actorId: 'rev1', role: 'reviewer' });
    desk.decide(task.id, { findingCode: 'tactile_paving_missing', decision: 'reject', reasonCode: 'not_a_defect', actorId: 'rev1', role: 'reviewer' });
    expect(() => desk.appeal(task.id, { findingCode: 'tactile_paving_missing', reasonCode: 'x', actorId: 'a', role: 'stop_authority' })).toThrow(/upheld/);
    expect(() => desk.appeal(task.id, { findingCode: 'damaged_shelter', reasonCode: 'repaired', actorId: 'a', role: 'public' })).toThrow(/may not/);
    desk.appeal(task.id, { findingCode: 'damaged_shelter', reasonCode: 'already_repaired', actorId: 'auth1', role: 'stop_authority' });
    expect(() => desk.appeal(task.id, { findingCode: 'damaged_shelter', reasonCode: 'again', actorId: 'auth1', role: 'stop_authority' })).toThrow(/already appealed/);
    expect(() => desk.resolveAppeal(task.id, { outcome: 'overturned', reasonCode: 'x', actorId: 'rev1', role: 'supervisor' })).toThrow(/original reviewer/);
    expect(() => desk.resolveAppeal(task.id, { outcome: 'maybe', reasonCode: 'x', actorId: 'sup2', role: 'supervisor' })).toThrow(/outcome/);
    expect(() => desk.resolveAppeal(task.id, { outcome: 'upheld', reasonCode: 'x', actorId: 'sup2', role: 'reviewer' })).toThrow(/may not/);
    const r = desk.resolveAppeal(task.id, { outcome: 'overturned', reasonCode: 'photo_shows_repair', actorId: 'sup2', role: 'supervisor' });
    expect(r.findings[0].review).toMatchObject({ decision: 'reject', reasonCode: 'appeal_overturned' });
    expect(() => desk.resolveAppeal(task.id, { outcome: 'upheld', reasonCode: 'x', actorId: 'sup2', role: 'supervisor' })).toThrow(/no open appeal/);
  });
});

describe('clusters, corroboration and before-after', () => {
  const entry = (deviceId, hashId, raw = {}) => analyse({ deviceId, imageHash: hash(hashId), detections: [det('shelter_damaged', 0.9)], ...raw });
  it('does not let one device corroborate itself, but two devices with different images do', () => {
    const one = clusterFindings([entry('devA', 1), entry('devA', 2), entry('devA', 3)], { now: NOW });
    expect(one[0]).toMatchObject({ code: 'damaged_shelter', captures: 3, distinctDevices: 1, corroboration: 'single_source' });
    const two = clusterFindings([entry('devA', 1), entry('devB', 2)], { now: NOW });
    expect(two[0].corroboration).toBe('corroborated_by_devices');
    const sameImage = clusterFindings([entry('devA', 7), entry('devB', 7)], { now: NOW });
    expect(sameImage[0].corroboration).toBe('single_source');
  });
  it('treats a failed measurement as corroborated and ignores old captures', () => {
    const m = analyse({ measurements: [{ kind: 'clear_width_mm', valueMm: 500, instrument: 'laser' }] });
    expect(clusterFindings([m], { now: NOW })[0].corroboration).toBe('corroborated_by_measurement');
    const old = analyse({ capturedAt: at(-13 * DAY), detections: [det('shelter_damaged', 0.9)] });
    expect(clusterFindings([old], { now: NOW + 40 * DAY })).toEqual([]);
  });
  it('compares audits before and after a repair', () => {
    expect(compareAudits(['damaged_shelter', 'missing_route_board'], ['missing_route_board'])).toEqual({ resolved: ['damaged_shelter'], persisted: ['missing_route_board'], appeared: [], improved: true });
    expect(compareAudits([], ['damaged_shelter'])).toMatchObject({ appeared: ['damaged_shelter'], improved: false });
    expect(compareAudits(['a'], ['a'])).toMatchObject({ improved: false });
  });
});

describe('reports and wiring with the existing audit module', () => {
  const decided = () => {
    const audit = createAuditLog();
    const desk = createReviewDesk(audit);
    const a = analyse({ detections: [det('shelter_damaged', 0.9), det('tactile_paving_absent', 0.9)], measurements: [{ kind: 'platform_gap_mm', valueMm: 90, instrument: 'laser' }] });
    const t = desk.create({ capture: a.capture, stop: stop(), findings: a.findings, route: a.route });
    return { desk, t, audit };
  };
  it('never says compliant, and moves from suspected to confirmed only through a reviewer', () => {
    const { desk, t } = decided();
    expect(buildStopReport(stop(), [])).toMatchObject({ status: 'insufficient_evidence' });
    expect(buildStopReport(stop(), desk.list()).status).toBe('issues_suspected');
    desk.decide(t.id, { findingCode: 'damaged_shelter', decision: 'confirm', reasonCode: 'seen', actorId: 'r', role: 'reviewer' });
    const rep = buildStopReport(stop(), desk.list());
    expect(rep.status).toBe('issues_confirmed_by_reviewer');
    expect(rep.confirmedFindings).toEqual(['damaged_shelter']);
    expect(rep.text).toMatch(/not an accessibility compliance certificate or a legal finding/);
    expect(rep.statusText).not.toMatch(/compliant|certified accessible/i);
    const clean = createReviewDesk(createAuditLog());
    const a = analyse({ detections: [det('shelter_damaged', 0.9)] });
    const t2 = clean.create({ capture: a.capture, stop: stop(), findings: a.findings, route: a.route });
    clean.decide(t2.id, { findingCode: 'damaged_shelter', decision: 'reject', reasonCode: 'not_a_defect', actorId: 'r', role: 'reviewer' });
    expect(buildStopReport(stop(), clean.list()).status).toBe('no_issue_found_advisory');
    expect(buildStopReport(stop(), clean.list()).text).toMatch(/advisory/);
  });
  it('turns only confirmed findings into observations the existing module understands', () => {
    const { desk, t } = decided();
    expect(toObservations(desk.list(), 'STOP1', { observedAt: at(0) })).toEqual([]);
    desk.decide(t.id, { findingCode: 'damaged_shelter', decision: 'confirm', reasonCode: 'seen', actorId: 'r', role: 'reviewer' });
    desk.decide(t.id, { findingCode: 'platform_gap_too_large', decision: 'confirm', reasonCode: 'measured', actorId: 'r', role: 'reviewer' });
    desk.decide(t.id, { findingCode: 'tactile_paving_missing', decision: 'reject', reasonCode: 'not_a_defect', actorId: 'r', role: 'reviewer' });
    const obs = toObservations(desk.list(), 'STOP1', { observedAt: at(0) });
    expect(obs.map((o) => o.attribute).sort()).toEqual(['kerbAccess', 'shelter']);
    expect(obs.every((o) => o.present === false && o.source === 'official' && o.moderation === 'approved')).toBe(true);
    const status = assessStop({ id: 'STOP1', name: 'Stop 1', observations: obs }, NOW);
    expect(status.status).toBe('not_accessible');
    expect(toObservations(desk.list(), 'OTHER', { observedAt: at(0) })).toEqual([]);
  });
  it('describes findings in words for a screen reader', () => {
    expect(describeFinding({ code: 'damaged_shelter', status: 'suspected', needsManual: true })).toBe('damaged shelter: suspected by the model, needs a manual check.');
    expect(describeFinding({ code: 'platform_gap_too_large', status: 'measured_fail', needsManual: false })).toMatch(/measured outside the reference\.$/);
  });
});

describe('detector evaluation', () => {
  const rnd = (seed) => { let a = seed; return () => { a = (a * 1664525 + 1013904223) % 4294967296; return a / 4294967296; }; };
  const make = (r, perSlice, recallNight = 0.9) => {
    const out = [];
    for (const lighting of ['day', 'dusk', 'night']) for (const weather of ['clear', 'rain', 'fog']) for (const angle of ['front', 'side', 'oblique']) {
      for (let i = 0; i < perSlice; i += 1) {
        const truth = r() < 0.5;
        const rec = lighting === 'night' ? recallNight : 0.9;
        out.push({ truth, predicted: truth ? r() < rec : r() < 0.08, slice: { lighting, weather, angle, device: `d${i % 2}` } });
      }
    }
    return out;
  };
  it('passes the gate on a well-behaved synthetic set and beats the always-no-issue baseline', () => {
    const r = evaluateDetector(make(rnd(1), 40));
    expect(r.gate.passes).toBe(true);
    expect(r.overall.recall).toBeGreaterThan(0.8);
    expect(r.baseline).toMatchObject({ name: 'always_no_issue', recall: 0 });
    expect(r.overall.accuracy).toBeGreaterThan(r.baseline.accuracy);
    expect(r.overall.recallCi[0]).toBeLessThanOrEqual(r.overall.recall);
    expect(r.caveat).toMatch(/supplied/);
  });
  it('names the failing slice and the recall gap when night is poor', () => {
    const r = evaluateDetector(make(rnd(2), 40, 0.4));
    expect(r.gate.passes).toBe(false);
    expect(r.failingSlices).toContain('lighting:night');
    expect(r.gap).toBeGreaterThan(0.2);
  });
  it('fails the gate when a required slice has too few positives and rejects empty input', () => {
    const r = evaluateDetector(make(rnd(3), 40).filter((s) => s.slice.weather !== 'fog'));
    expect(r.gate.passes).toBe(false);
    expect(r.missingSlices).toContain('weather:fog');
    expect(() => evaluateDetector([])).toThrow(BusStopAuditError);
    expect(wilson(3, 6)).toHaveLength(2);
    expect(wilson(7, 3)).toBeNull();
  });
});

describe('roles, audit and retention', () => {
  it('limits actions by role', () => {
    expect(can('inspector', 'submit_capture')).toBe(true);
    expect(can('inspector', 'decide_task')).toBe(false);
    expect(can('reviewer', 'resolve_appeal')).toBe(false);
    expect(can('supervisor', 'resolve_appeal')).toBe(true);
    expect(can('stop_authority', 'file_appeal')).toBe(true);
    expect(can('auditor', 'view_audit')).toBe(true);
    expect(can('toString', 'view_public')).toBe(false);
  });
  it('detects audit tampering and bad codes, and hides actors', () => {
    const audit = createAuditLog({ salt: 's' });
    audit.append({ action: 'one', role: 'inspector', actorId: 'alice@example.org' });
    audit.append({ action: 'two', role: 'inspector', actorId: 'alice@example.org', codes: ['why'] });
    const list = audit.entries();
    expect(JSON.stringify(list)).not.toContain('alice');
    list[1].codes = ['other'];
    expect(verifyAuditChain(list)).toEqual({ ok: false, brokenAt: 2 });
    expect(() => audit.append({ action: 'Bad Action', role: 'x', actorId: 'x' })).toThrow(/action/);
    expect(() => audit.append({ action: 'ok', role: 'x', actorId: 'x', codes: ['a b'] })).toThrow(/reason/);
  });
  it('drops old metrics and tells storage how long images may live', () => {
    const c = cap({});
    const out = sweepRetention({ captures: [c, { ...c, t: NOW - 800 * DAY }], tasks: [{ createdAt: at(-DAY) }, { createdAt: at(-900 * DAY) }] }, NOW);
    expect(out.captures).toHaveLength(1);
    expect(out.droppedCaptures).toBe(1);
    expect(out.tasks).toHaveLength(1);
    expect(out.note).toMatch(/raw images after 7 days/);
  });
});

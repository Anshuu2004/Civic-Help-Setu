import { describe, it, expect } from 'vitest';
import {
  parseUtc, mergeConfig, can, createAuditLog, verifyAuditChain, validateJob, validateCapture, validateAnalysis, assessQuality, buildCaptureGuidance,
  hamming, checkEvidence, detectMismatches, checkRegistration, residualInterval, verifyRepair, detectImageReuse, createVerificationDesk,
  describeForScreenReader, evaluateVerification, wilson, seededRandom, sweepRetention, DEFAULT_CONFIG, RepairVerifyError,
} from './potholeRepairVerificationService';

// All fixtures are SYNTHETIC: invented job and device ids, fake hashes from a seeded generator, no images.
const NOW = Date.parse('2026-12-08T12:00:00Z');
const HOUR = 3600000;
const DAY = 86400000;
const at = (off) => new Date(NOW + off).toISOString().replace('.000Z', 'Z');
const rnd = seededRandom(42);
const hex = (len) => Array.from({ length: len }, () => Math.floor(rnd() * 16).toString(16)).join('');
let n = 0;

const jobRaw = (o = {}) => ({ jobId: 'JOB1', defectRef: 'DEF-0001', segmentId: 'SEG1', workOrderRef: 'WO-2026-01', claimedRepairedAt: at(-2 * DAY), ...o });
const capRaw = (o = {}) => ({
  captureId: `cap${++n}`, capturedAt: at(-3 * DAY), capturedByRole: 'inspector', deviceId: 'devA', imageHash: hex(64), perceptualHash: hex(16), redactionAttested: true, distanceFromJobM: 6,
  quality: { blurVariance: 120, meanLuma: 120, underexposedFraction: 0.05, overexposedFraction: 0.05, widthPx: 1280, heightPx: 720 },
  pose: { tiltDeg: 40, headingDeg: 90 }, conditions: { lighting: 'day', weather: 'clear', surface: 'dry' }, ...o,
});
const beforeRaw = (o) => capRaw({ capturedAt: at(-5 * DAY), ...o });
const afterRaw = (o) => capRaw({ capturedAt: at(-1 * DAY), capturedByRole: 'inspector', deviceId: 'devB', ...o });
const anaRaw = (o = {}) => ({
  model: { name: 'seg-worker', version: '1.2.0' },
  registration: { method: 'orb_ransac', inlierRatio: 0.8, reprojectionErrorPx: 1.2, scale: 1.05, rotationDeg: 3, roiOverlap: 0.85, ...(o.registration || {}) },
  segmentation: { before: { defectAreaFraction: 0.2, uncertaintyFraction: 0.02, confidence: 0.9, ...((o.segmentation || {}).before || {}) }, after: { defectAreaFraction: 0.005, uncertaintyFraction: 0.005, confidence: 0.9, ...((o.segmentation || {}).after || {}) } },
});
const parts = (o = {}) => ({ job: validateJob(jobRaw(o.job), { now: NOW }).job, before: validateCapture(beforeRaw(o.before), { now: NOW }).capture, after: validateCapture(afterRaw(o.after), { now: NOW }).capture, analysis: validateAnalysis(anaRaw(o.analysis)).analysis });
const verify = (o = {}, extra = {}) => verifyRepair(parts(o), { now: NOW, ...extra });

describe('config and time', () => {
  it('parses strict UTC and validates config', () => {
    expect(parseUtc('2026-12-08T12:00:00Z')).toBe(NOW);
    expect(parseUtc('2026-13-08T12:00:00Z')).toBeNull();
    expect(parseUtc(1)).toBeNull();
    expect(() => mergeConfig({ maxResidualFraction: 1.5 })).toThrow(RepairVerifyError);
    expect(() => mergeConfig({ registration: { scaleRange: [2, 1] } })).toThrow(/scaleRange/);
    expect(() => mergeConfig({ escalateAfterRejections: 0 })).toThrow(/escalateAfterRejections/);
    expect(() => mergeConfig({ registration: { minInlierRatio: 0 } })).toThrow(/registration/);
    expect(Object.isFrozen(DEFAULT_CONFIG)).toBe(true);
  });
});

describe('input validation', () => {
  it('accepts a clean job, capture and analysis', () => {
    expect(validateJob(jobRaw(), { now: NOW }).ok).toBe(true);
    expect(validateCapture(capRaw(), { now: NOW }).ok).toBe(true);
    expect(validateAnalysis(anaRaw()).ok).toBe(true);
  });
  it('rejects bad jobs and identity fields', () => {
    expect(validateJob(jobRaw({ jobId: '../x' }), { now: NOW }).codes).toContain('bad_jobId');
    expect(validateJob(jobRaw({ workOrderRef: 'x' }), { now: NOW }).codes).toContain('bad_workOrderRef');
    expect(validateJob(jobRaw({ claimedRepairedAt: at(DAY) }), { now: NOW }).codes).toContain('in_the_future');
    expect(validateJob({ ...jobRaw(), contractorName: 'x' }, { now: NOW }).codes).toContain('forbidden_content');
    expect(validateJob({ ...jobRaw(), note: 'x' }, { now: NOW }).codes).toContain('unknown_field');
    expect(validateJob(null).codes).toEqual(['not_an_object']);
  });
  it('rejects raw images, faces, plates and any personal field in a capture', () => {
    for (const extra of [{ imageBase64: 'A' }, { faceBoxes: [] }, { plateText: 'XX' }, { driverName: 'A' }, { phone: '1' }, { videoClip: 'v' }, { personCount: 2 }, { vehicleId: 'v' }]) {
      const v = validateCapture({ ...capRaw(), ...extra }, { now: NOW });
      expect(v.ok).toBe(false);
      expect(v.codes).toContain('forbidden_content');
    }
    expect(validateCapture({ ...capRaw(), quality: { ...capRaw().quality, faceScore: 1 } }, { now: NOW }).codes).toContain('forbidden_content');
    expect(validateCapture({ ...capRaw(), colour: 'x' }, { now: NOW }).codes).toContain('unknown_field');
  });
  it('rejects bad capture values', () => {
    const c = (o) => validateCapture(capRaw(o), { now: NOW }).codes;
    expect(c({ imageHash: 'nope' })).toContain('bad_imageHash');
    expect(c({ perceptualHash: 'abc' })).toContain('bad_perceptualHash');
    expect(c({ capturedByRole: 'mayor' })).toContain('bad_capturedByRole');
    expect(c({ capturedAt: at(HOUR) })).toContain('in_the_future');
    expect(c({ redactionAttested: 1 })).toContain('bad_redactionAttested');
    expect(c({ distanceFromJobM: -1 })).toContain('bad_distanceFromJobM');
    expect(c({ pose: { tiltDeg: 200, headingDeg: 10 } })).toContain('bad_pose_tiltDeg');
    expect(c({ pose: { tiltDeg: 10, headingDeg: 400 } })).toContain('bad_pose_headingDeg');
    expect(c({ conditions: { lighting: 'noon', weather: 'clear', surface: 'dry' } })).toContain('bad_conditions_lighting');
    expect(c({ quality: { ...capRaw().quality, underexposedFraction: 3 } })).toContain('bad_quality_underexposedFraction');
    const partial = capRaw(); delete partial.pose;
    expect(validateCapture(partial, { now: NOW }).codes).toContain('missing_pose');
    expect(validateCapture('x').codes).toEqual(['not_an_object']);
  });
  it('rejects bad analysis and prototype-pollution keys', () => {
    const a = (o) => validateAnalysis({ ...anaRaw(), ...o }).codes;
    expect(a({ registration: { ...anaRaw().registration, method: 'magic' } })).toContain('bad_registration_method');
    expect(a({ registration: { ...anaRaw().registration, inlierRatio: 2 } })).toContain('bad_registration_inlierRatio');
    expect(a({ registration: { ...anaRaw().registration, scale: 0 } })).toContain('bad_registration_scale');
    expect(a({ registration: { ...anaRaw().registration, reprojectionErrorPx: -1 } })).toContain('bad_registration_reprojectionErrorPx');
    expect(a({ segmentation: { before: { defectAreaFraction: 2, uncertaintyFraction: 0, confidence: 1 }, after: anaRaw().segmentation.after } })).toContain('bad_segmentation_before_defectAreaFraction');
    expect(a({ model: { name: '<x>', version: '1' } })).toContain('bad_model');
    expect(a({ debugMask: [1] })).toContain('unknown_field');
    expect(validateAnalysis(JSON.parse('{"__proto__": {"x": 1}}')).ok).toBe(false);
    expect({}.x).toBeUndefined();
  });
  it('flags quality problems and gives phone guidance', () => {
    expect(assessQuality(capRaw().quality).usable).toBe(true);
    expect(assessQuality({ ...capRaw().quality, blurVariance: 1 }).flags).toContain('blurry');
    expect(assessQuality({ ...capRaw().quality, meanLuma: 1 }).flags).toContain('too_dark');
    expect(assessQuality({ ...capRaw().quality, overexposedFraction: 0.9 }).flags).toContain('too_bright');
    expect(assessQuality({ ...capRaw().quality, widthPx: 100, heightPx: 100 }).guidance).toContain('move_closer');
    expect(buildCaptureGuidance('before').steps.join(' ')).toMatch(/plates out of the frame/);
    expect(buildCaptureGuidance('after').steps.join(' ')).toMatch(/different person from the contractor/);
    expect(buildCaptureGuidance('after').manualMode).toMatch(/inspector inspects on site/);
    expect(() => buildCaptureGuidance('during')).toThrow(/stage/);
  });
});

describe('evidence integrity', () => {
  it('computes hamming distance on perceptual hashes', () => {
    expect(hamming('0000000000000000', 'ffffffffffffffff')).toBe(64);
    expect(hamming('0000000000000000', '0000000000000001')).toBe(1);
    expect(hamming('abcdefabcdefabcd', 'abcdefabcdefabcd')).toBe(0);
    expect(() => hamming('xyz', 'abcdefabcdefabcd')).toThrow(/16 hex/);
  });
  const evidence = (o) => { const p = parts(o); return checkEvidence(p.job, p.before, p.after, { now: NOW }); };
  it('accepts a plausible pair and warns about contractor evidence', () => {
    expect(evidence({})).toEqual({ problems: [], warnings: [] });
    expect(evidence({ after: { capturedByRole: 'contractor' } }).warnings).toContain('after_supplied_by_contractor');
    expect(evidence({ before: { capturedByRole: 'contractor' } }).warnings).toContain('before_supplied_by_contractor');
    expect(evidence({ before: { deviceId: 'devB' } }).warnings).toContain('same_device_both_captures');
  });
  it('blocks reused, misordered, distant, stale, unredacted and poor evidence', () => {
    const h = hex(64); const ph = hex(16);
    expect(evidence({ before: { imageHash: h }, after: { imageHash: h } }).problems).toContain('same_image_reused');
    expect(evidence({ before: { perceptualHash: ph }, after: { perceptualHash: ph } }).problems).toContain('same_image_reused');
    expect(evidence({ before: { perceptualHash: '0000000000000000' }, after: { perceptualHash: '0000000000000001' } }).problems).toContain('same_image_reused');
    expect(evidence({ after: { capturedAt: at(-6 * DAY) } }).problems).toContain('after_not_later_than_before');
    expect(evidence({ after: { capturedAt: at(-4 * DAY + HOUR) }, job: { claimedRepairedAt: at(-1 * DAY) } }).problems).toContain('after_predates_claimed_repair');
    expect(evidence({ after: { capturedAt: at(-20 * DAY) }, before: { capturedAt: at(-25 * DAY) }, job: { claimedRepairedAt: at(-21 * DAY) } }).problems).toContain('after_too_old');
    expect(evidence({ after: { distanceFromJobM: 200 } }).problems).toContain('too_far_from_job_location');
    expect(evidence({ before: { redactionAttested: false } }).problems).toContain('redaction_not_attested');
    expect(evidence({ after: { quality: { ...capRaw().quality, blurVariance: 2 } } }).problems).toContain('after_quality_blurry');
    expect(evidence({ before: { quality: { ...capRaw().quality, meanLuma: 2 } } }).problems).toContain('before_quality_too_dark');
  });
  it('finds image reuse across jobs but not within different stages of the same job', () => {
    const mk = (jobId, bh, bp, ah, ap) => ({ jobId, before: { imageHash: bh, perceptualHash: bp }, after: { imageHash: ah, perceptualHash: ap } });
    const shared = hex(64);
    const flags = detectImageReuse([mk('J1', hex(64), hex(16), shared, '1111111111111111'), mk('J2', hex(64), hex(16), shared, 'eeeeeeeeeeeeeeee'), mk('J3', hex(64), hex(16), hex(64), '1111111111111110')]);
    expect(flags.map((f) => f.kind).sort()).toEqual(['identical_image', 'near_duplicate_image']);
    expect(flags[0].jobs).toHaveLength(2);
    expect(detectImageReuse([mk('J1', hex(64), '0f0f0f0f0f0f0f0f', hex(64), 'f0f0f0f0f0f0f0f0')])).toEqual([]);
    expect(detectImageReuse([])).toEqual([]);
  });
});

describe('mismatch and registration checks', () => {
  const mism = (o) => { const p = parts(o); return detectMismatches(p.before, p.after); };
  it('detects lighting, weather, surface and angle mismatch', () => {
    expect(mism({})).toEqual([]);
    expect(mism({ after: { conditions: { lighting: 'night', weather: 'clear', surface: 'dry' } } })).toEqual(['lighting']);
    expect(mism({ before: { conditions: { lighting: 'dusk', weather: 'clear', surface: 'dry' } } })).toEqual([]);
    expect(mism({ after: { conditions: { lighting: 'day', weather: 'rain', surface: 'dry' } } })).toEqual(['weather']);
    expect(mism({ before: { conditions: { lighting: 'day', weather: 'rain', surface: 'dry' } }, after: { conditions: { lighting: 'day', weather: 'rain', surface: 'dry' } } })).toEqual([]);
    expect(mism({ after: { conditions: { lighting: 'day', weather: 'clear', surface: 'wet' } } })).toEqual(['surface']);
    expect(mism({ after: { pose: { tiltDeg: 70, headingDeg: 90 } } })).toEqual(['angle']);
    expect(mism({ after: { pose: { tiltDeg: 40, headingDeg: 170 } } })).toEqual(['angle']);
    expect(mism({ before: { pose: { tiltDeg: 40, headingDeg: 355 } }, after: { pose: { tiltDeg: 40, headingDeg: 10 } } })).toEqual([]);
  });
  it('checks each registration threshold', () => {
    const reg = (o) => checkRegistration({ ...anaRaw().registration, ...o });
    expect(reg({}).ok).toBe(true);
    expect(reg({ inlierRatio: 0.3 }).failures).toEqual(['low_inlier_ratio']);
    expect(reg({ reprojectionErrorPx: 9 }).failures).toEqual(['high_reprojection_error']);
    expect(reg({ scale: 2.4 }).failures).toEqual(['scale_out_of_range']);
    expect(reg({ scale: 0.4 }).failures).toEqual(['scale_out_of_range']);
    expect(reg({ rotationDeg: -45 }).failures).toEqual(['rotation_out_of_range']);
    expect(reg({ roiOverlap: 0.2 }).failures).toEqual(['low_roi_overlap']);
    expect(reg({ inlierRatio: 0.5, roiOverlap: 0.5 }).ok).toBe(true);
    expect(reg({ inlierRatio: 0.1, scale: 5 }).failures).toHaveLength(2);
  });
  it('builds a residual interval with interval arithmetic', () => {
    const r = residualInterval({ before: { defectAreaFraction: 0.2, uncertaintyFraction: 0.02 }, after: { defectAreaFraction: 0.01, uncertaintyFraction: 0.005 } });
    expect(r.point).toBe(0.05);
    expect(r.low).toBeCloseTo(0.005 / 0.22, 3);
    expect(r.high).toBeCloseTo(0.015 / 0.18, 3);
    expect(residualInterval({ before: { defectAreaFraction: 0.01, uncertaintyFraction: 0.02 }, after: { defectAreaFraction: 0, uncertaintyFraction: 0 } }).high).toBeNull();
    expect(residualInterval({ before: { defectAreaFraction: 0, uncertaintyFraction: 0 }, after: { defectAreaFraction: 0, uncertaintyFraction: 0 } }).point).toBeNull();
  });
});

describe('verification verdicts', () => {
  it('says repair likely complete when the whole residual interval is under the limit', () => {
    const r = verify();
    expect(r.verdict).toBe('repair_likely_complete');
    expect(r.residual.high).toBeLessThanOrEqual(0.1);
    expect(r.confidence).toBeGreaterThan(0.5);
    expect(r.signOffRequired).toBe(true);
    expect(r.advisory).toMatchObject({ advisoryOnly: true, paymentDecisionAllowed: false, penaltyAllowed: false });
    expect(r.explanation).toMatch(/limit 0.1/);
    expect(r.nextStep).toBe('inspector_sign_off');
    expect(r.evidenceIndependence).toBe('independent');
  });
  it('says residual defect likely when the whole interval is above the limit', () => {
    const r = verify({ analysis: { segmentation: { after: { defectAreaFraction: 0.1, uncertaintyFraction: 0.01 } } } });
    expect(r.verdict).toBe('residual_defect_likely');
    expect(r.residual.low).toBeGreaterThan(0.1);
  });
  it('is inconclusive when the interval spans the limit, rather than guessing', () => {
    const r = verify({ analysis: { segmentation: { after: { defectAreaFraction: 0.02, uncertaintyFraction: 0.01 } } } });
    expect(r.verdict).toBe('inconclusive_segmentation');
    expect(r.reasons).toEqual(['residual_interval_spans_limit']);
    expect(r.confidence).toBe(0);
  });
  it('is inconclusive for a tiny or hidden before defect and for low segmentation confidence', () => {
    expect(verify({ analysis: { segmentation: { before: { defectAreaFraction: 0.005 } } } }).reasons).toEqual(['before_defect_not_visible']);
    const low = verify({ analysis: { segmentation: { after: { confidence: 0.3 } } } });
    expect(low).toMatchObject({ verdict: 'inconclusive_segmentation', reasons: ['low_segmentation_confidence'] });
    expect(low.residual).not.toBeNull();
  });
  it('refuses to compare badly registered photos', () => {
    const r = verify({ analysis: { registration: { inlierRatio: 0.2, reprojectionErrorPx: 8 } } });
    expect(r).toMatchObject({ verdict: 'inconclusive_registration', residual: null });
    expect(r.reasons).toEqual(['low_inlier_ratio', 'high_reprojection_error']);
    expect(r.nextStep).toMatch(/inspect_on_site/);
  });
  it('is inconclusive on weather, light, surface or angle mismatch until an inspector accepts it', () => {
    const o = { after: { conditions: { lighting: 'day', weather: 'rain', surface: 'wet' } } };
    const r = verify(o);
    expect(r).toMatchObject({ verdict: 'inconclusive_conditions', mismatches: ['weather', 'surface'] });
    const part = verify(o, { overrides: ['weather'] });
    expect(part.reasons).toEqual(['surface_mismatch']);
    const done = verify(o, { overrides: ['weather', 'surface'] });
    expect(done.verdict).toBe('repair_likely_complete');
    expect(done.overridden).toEqual(['weather', 'surface']);
    expect(done.confidence).toBeLessThan(verify().confidence);
  });
  it('rejects unusable evidence without analysing it', () => {
    const r = verify({ before: { redactionAttested: false } });
    expect(r).toMatchObject({ verdict: 'evidence_rejected', confidence: 0, residual: null });
    expect(r.reasons).toContain('redaction_not_attested');
  });
  it('marks contractor-supplied evidence and lowers confidence', () => {
    const r = verify({ after: { capturedByRole: 'contractor' } });
    expect(r.evidenceIndependence).toBe('contractor_supplied');
    expect(r.confidence).toBeLessThan(verify().confidence);
    expect(r.warnings).toContain('after_supplied_by_contractor');
  });
  it('is deterministic and does not echo hashes', () => {
    const p = parts();
    expect(JSON.stringify(verifyRepair(p, { now: NOW }))).toBe(JSON.stringify(verifyRepair(p, { now: NOW })));
    expect(JSON.stringify(verifyRepair(p, { now: NOW }))).not.toContain(p.before.imageHash);
  });
  it('describes the verdict in words', () => {
    const t = describeForScreenReader(verify());
    expect(t.lang).toBe('en');
    expect(t.text).toMatch(/repair looks complete/);
    expect(t.text).toMatch(/not a basis for payment or penalty/);
    expect(describeForScreenReader(verify({ analysis: { registration: { inlierRatio: 0.1 } } })).text).toMatch(/could not be aligned/);
  });
});

describe('verification desk', () => {
  const setup = (opts = {}) => {
    let t = NOW;
    const audit = createAuditLog({ now: () => at(0) });
    const desk = createVerificationDesk(audit, { now: () => t, ...opts });
    const submit = (o = {}) => desk.submit({ job: jobRaw(o.job), before: beforeRaw(o.before), after: afterRaw(o.after), analysis: anaRaw(o.analysis) }, { actorId: 'contractor1', role: 'contractor' });
    return { audit, desk, submit, setNow: (x) => { t = x; } };
  };
  it('creates a case that awaits an inspector and stores the record fields', () => {
    const { submit, audit } = setup();
    const c = submit();
    expect(c).toMatchObject({ id: 'case-1', status: 'awaiting_inspector', jobId: 'JOB1' });
    expect(c.record).toMatchObject({ defectRef: 'DEF-0001', segmentId: 'SEG1', modelVersion: 'seg-worker@1.2.0', reviewerDecision: null });
    expect(c.record.confidence).toBeGreaterThan(0);
    expect(JSON.stringify(c)).not.toMatch(/imageHash|perceptualHash/);
    expect(audit.verify().ok).toBe(true);
  });
  it('rejects forbidden content and bad evidence at submission and enforces roles', () => {
    const { desk, submit } = setup();
    expect(() => desk.submit({ job: jobRaw(), before: beforeRaw(), after: afterRaw(), analysis: anaRaw() }, { actorId: 'x', role: 'auditor' })).toThrow(/may not/);
    expect(() => submit({ before: { faceBoxes: [] } })).toThrow(/forbidden_content|rejected/);
    try { submit({ before: { faceBoxes: [] } }); } catch (e) { expect(e.code).toBe('forbidden_content'); }
    expect(() => submit({ job: { jobId: '../x' } })).toThrow(/bad_jobId/);
    const same = capRaw({ capturedAt: at(-5 * DAY) });
    expect(() => desk.submit({ job: jobRaw(), before: same, after: { ...same }, analysis: anaRaw() }, { actorId: 'x', role: 'inspector' })).toThrow(/different captures/);
    expect(desk.list()).toHaveLength(0);
  });
  it('lets only an inspector or supervisor sign off, with a reason, and never the submitter', () => {
    const { desk, submit } = setup();
    const c = submit();
    expect(() => desk.signOff(c.id, { decision: 'accept_repair', reasonCode: 'ok', actorId: 'k', role: 'contractor' })).toThrow(/may not/);
    expect(() => desk.signOff(c.id, { decision: 'approve', reasonCode: 'ok', actorId: 'i1', role: 'inspector' })).toThrow(/sign-off/);
    expect(() => desk.signOff(c.id, { decision: 'accept_repair', reasonCode: '', actorId: 'i1', role: 'inspector' })).toThrow(/sign-off/);
    expect(() => desk.signOff('case-9', { decision: 'accept_repair', reasonCode: 'ok', actorId: 'i1', role: 'inspector' })).toThrow(/unknown case/);
    const own = desk.submit({ job: jobRaw({ jobId: 'JOB2' }), before: beforeRaw(), after: afterRaw(), analysis: anaRaw() }, { actorId: 'insp7', role: 'inspector' });
    expect(() => desk.signOff(own.id, { decision: 'accept_repair', reasonCode: 'ok', actorId: 'insp7', role: 'inspector' })).toThrow(/own case/);
    const ok = desk.signOff(c.id, { decision: 'accept_repair', reasonCode: 'checked_on_site', actorId: 'i1', role: 'inspector' });
    expect(ok).toMatchObject({ status: 'accepted' });
    expect(ok.signOff).toMatchObject({ verdictAtSignOff: 'repair_likely_complete', agreedWithModel: true });
    expect(ok.record.reviewerDecision).toBe('accept_repair');
    expect(() => desk.signOff(c.id, { decision: 'reject_repair', reasonCode: 'x', actorId: 'i2', role: 'inspector' })).toThrow(/already/);
  });
  it('lets an inspector disagree with the model and records it', () => {
    const { desk, submit } = setup();
    const c = submit();
    const r = desk.signOff(c.id, { decision: 'reject_repair', reasonCode: 'patch_sunken', actorId: 'i1', role: 'inspector' });
    expect(r.status).toBe('rejected_rework_needed');
    expect(r.signOff.agreedWithModel).toBe(false);
  });
  it('needs an independent check to accept contractor-supplied evidence and never accepts rejected evidence', () => {
    const { desk, submit } = setup();
    const c = submit({ after: { capturedByRole: 'contractor' } });
    expect(() => desk.signOff(c.id, { decision: 'accept_repair', reasonCode: 'ok', actorId: 'i1', role: 'inspector' })).toThrow(/independent check/);
    expect(desk.signOff(c.id, { decision: 'accept_repair', reasonCode: 'visited_site', independentCheck: true, actorId: 'i1', role: 'inspector' }).signOff.independentCheck).toBe(true);
    const bad = submit({ job: { jobId: 'JOB3' }, before: { redactionAttested: false } });
    expect(bad.result.verdict).toBe('evidence_rejected');
    expect(() => desk.signOff(bad.id, { decision: 'accept_repair', reasonCode: 'ok', independentCheck: true, actorId: 'i1', role: 'inspector' })).toThrow(/rejected evidence/);
    expect(desk.signOff(bad.id, { decision: 'request_reinspection', reasonCode: 'need_new_photos', actorId: 'i1', role: 'inspector' }).status).toBe('reinspection_requested');
  });
  it('lets an inspector override a mismatch that is actually present, with a reason, and shows it', () => {
    const { desk, submit } = setup();
    const c = submit({ after: { conditions: { lighting: 'day', weather: 'rain', surface: 'dry' } } });
    expect(c.result.verdict).toBe('inconclusive_conditions');
    expect(() => desk.overrideMismatch(c.id, { kind: 'weather', reasonCode: 'ok', actorId: 'k', role: 'contractor' })).toThrow(/may not/);
    expect(() => desk.overrideMismatch(c.id, { kind: 'angle', reasonCode: 'ok', actorId: 'i1', role: 'inspector' })).toThrow(/not present/);
    expect(() => desk.overrideMismatch(c.id, { kind: 'moon', reasonCode: 'ok', actorId: 'i1', role: 'inspector' })).toThrow(/bad override/);
    expect(() => desk.overrideMismatch(c.id, { kind: 'weather', reasonCode: '', actorId: 'i1', role: 'inspector' })).toThrow(/bad override/);
    const o = desk.overrideMismatch(c.id, { kind: 'weather', reasonCode: 'light_drizzle_only', actorId: 'i1', role: 'inspector' });
    expect(o.result.verdict).toBe('repair_likely_complete');
    expect(o.result.overridden).toEqual(['weather']);
    expect(o.overrides[0]).toMatchObject({ kind: 'weather', reasonCode: 'light_drizzle_only' });
    expect(() => desk.overrideMismatch(c.id, { kind: 'weather', reasonCode: 'again', actorId: 'i1', role: 'inspector' })).toThrow(/already overridden/);
    desk.signOff(c.id, { decision: 'accept_repair', reasonCode: 'ok', actorId: 'i2', role: 'inspector' });
    expect(() => desk.overrideMismatch(c.id, { kind: 'weather', reasonCode: 'late', actorId: 'i1', role: 'inspector' })).toThrow(/signed off/);
  });
  it('escalates to a supervisor after repeated rejections on the same job', () => {
    const { desk, submit } = setup();
    const a = submit();
    const b = submit();
    expect(desk.signOff(a.id, { decision: 'reject_repair', reasonCode: 'patch_sunken', actorId: 'i1', role: 'inspector' }).escalatedTo).toBeNull();
    expect(desk.signOff(b.id, { decision: 'reject_repair', reasonCode: 'still_loose', actorId: 'i1', role: 'inspector' })).toMatchObject({ rejections: 2, escalatedTo: 'supervisor' });
  });
  it('supports reinspection deadlines and overdue detection', () => {
    const { desk, submit, setNow } = setup();
    const c = submit();
    expect(desk.overdue()).toEqual([]);
    setNow(NOW + 80 * HOUR);
    expect(desk.overdue()).toEqual([{ id: c.id, status: 'awaiting_inspector' }]);
    setNow(NOW);
    const r = desk.signOff(c.id, { decision: 'request_reinspection', reasonCode: 'photos_unclear', actorId: 'i1', role: 'inspector' });
    expect(Date.parse(r.reinspectionDue) - NOW).toBe(72 * HOUR);
    setNow(NOW + 100 * HOUR);
    expect(desk.overdue()).toEqual([{ id: c.id, status: 'reinspection_requested' }]);
  });
  it('lets the contractor appeal a rejection and needs a different officer to resolve it', () => {
    const { desk, submit } = setup();
    const c = submit();
    expect(() => desk.appeal(c.id, { reasonCode: 'x', actorId: 'k', role: 'contractor' })).toThrow(/only a rejected case/);
    desk.signOff(c.id, { decision: 'reject_repair', reasonCode: 'patch_sunken', actorId: 'i1', role: 'inspector' });
    expect(() => desk.appeal(c.id, { reasonCode: 'x', actorId: 'k', role: 'inspector' })).toThrow(/may not/);
    expect(() => desk.appeal(c.id, { reasonCode: '', actorId: 'k', role: 'contractor' })).toThrow(/reason/);
    desk.appeal(c.id, { reasonCode: 'repaired_after_photo', actorId: 'k', role: 'contractor' });
    expect(() => desk.appeal(c.id, { reasonCode: 'again', actorId: 'k', role: 'contractor' })).toThrow(/already appealed/);
    expect(() => desk.resolveAppeal(c.id, { outcome: 'overturned', reasonCode: 'x', actorId: 'i1', role: 'supervisor' })).toThrow(/original inspector/);
    expect(() => desk.resolveAppeal(c.id, { outcome: 'maybe', reasonCode: 'x', actorId: 's1', role: 'supervisor' })).toThrow(/outcome/);
    expect(() => desk.resolveAppeal(c.id, { outcome: 'upheld', reasonCode: 'x', actorId: 's1', role: 'inspector' })).toThrow(/may not/);
    const r = desk.resolveAppeal(c.id, { outcome: 'overturned', reasonCode: 'photos_show_repair', actorId: 's1', role: 'supervisor' });
    expect(r.status).toBe('reinspection_requested');
    expect(() => desk.resolveAppeal(c.id, { outcome: 'upheld', reasonCode: 'x', actorId: 's1', role: 'supervisor' })).toThrow(/no open appeal/);
  });
});

describe('evaluation against a baseline', () => {
  const make = (rand, per, badWet = false) => {
    const out = [];
    for (const lighting of ['day', 'dusk', 'night']) for (const weather of ['clear', 'rain', 'fog']) for (const surface of ['dry', 'wet']) for (const angle of ['aligned', 'moderate', 'large']) {
      for (let i = 0; i < per; i += 1) {
        const truthRepaired = rand() < 0.5;
        const noisy = surface === 'wet' && badWet;
        const raw = truthRepaired ? rand() * 0.14 : 0.06 + rand() * 0.3;
        const verdict = rand() < 0.15 ? 'inconclusive_segmentation' : (noisy ? (rand() < 0.5 ? 'repair_likely_complete' : 'residual_defect_likely') : (truthRepaired ? (rand() < 0.97 ? 'repair_likely_complete' : 'residual_defect_likely') : (rand() < 0.02 ? 'repair_likely_complete' : 'residual_defect_likely')));
        out.push({ truthRepaired, verdict, rawAfterFraction: raw, slice: { lighting, weather, surface, angle, device: `d${i % 2}` } });
      }
    }
    return out;
  };
  it('passes the gate on a well-behaved synthetic set and cuts false accepts versus the no-registration baseline', () => {
    const r = evaluateVerification(make(seededRandom(7), 12));
    expect(r.gate.passes).toBe(true);
    expect(r.overall.falseAcceptRate).toBeLessThan(0.1);
    expect(r.baseline.falseAcceptRate).toBeGreaterThan(r.overall.falseAcceptRate);
    expect(r.baseline.falseAcceptReductionByVerification.ci95[0]).toBeGreaterThan(0);
    expect(r.overall.falseAcceptCi[0]).toBeLessThanOrEqual(r.overall.falseAcceptRate);
    expect(r.caveat).toMatch(/supplied inspector-labelled sample/);
    expect(JSON.stringify(evaluateVerification(make(seededRandom(7), 12)))).toBe(JSON.stringify(r));
  });
  it('fails the gate and names the slice when wet surfaces cause false accepts', () => {
    const r = evaluateVerification(make(seededRandom(8), 12, true));
    expect(r.gate.passes).toBe(false);
    expect(r.failingSlices).toContain('surface:wet');
  });
  it('fails the gate when a required slice lacks samples and rejects empty input', () => {
    const r = evaluateVerification(make(seededRandom(9), 12).filter((s) => s.slice.weather !== 'fog'));
    expect(r.gate.passes).toBe(false);
    expect(r.missingSlices).toContain('weather:fog');
    expect(() => evaluateVerification([])).toThrow(RepairVerifyError);
    expect(evaluateVerification(make(seededRandom(9), 1), { minSlice: 0 }).gate).toBeDefined();
    expect(wilson(1, 4)).toHaveLength(2);
    expect(wilson(0, 0)).toBeNull();
  });
});

describe('roles, audit and retention', () => {
  it('limits actions by role', () => {
    expect(can('contractor', 'submit_evidence')).toBe(true);
    expect(can('contractor', 'sign_off')).toBe(false);
    expect(can('inspector', 'sign_off')).toBe(true);
    expect(can('inspector', 'resolve_appeal')).toBe(false);
    expect(can('supervisor', 'resolve_appeal')).toBe(true);
    expect(can('auditor', 'view_case')).toBe(false);
    expect(can('system', 'run_verification')).toBe(true);
    expect(can('constructor', 'sign_off')).toBe(false);
  });
  it('detects audit tampering and hides actors', () => {
    const audit = createAuditLog({ salt: 'z' });
    audit.append({ action: 'one', role: 'inspector', actorId: 'bob@example.org' });
    audit.append({ action: 'two', role: 'inspector', actorId: 'bob@example.org', codes: ['why'] });
    const list = audit.entries();
    expect(JSON.stringify(list)).not.toContain('bob');
    list[0].role = 'admin';
    expect(verifyAuditChain(list)).toEqual({ ok: false, brokenAt: 1 });
    expect(() => audit.append({ action: 'Bad Action', role: 'x', actorId: 'x' })).toThrow(/action/);
    expect(() => audit.append({ action: 'ok', role: 'x', actorId: 'x', codes: ['a b'] })).toThrow(/reason/);
  });
  it('drops old cases and states the image deletion period', () => {
    const out = sweepRetention({ cases: [{ record: { afterAt: at(-DAY) } }, { record: { afterAt: at(-900 * DAY) } }] }, NOW);
    expect(out.cases).toHaveLength(1);
    expect(out.dropped).toBe(1);
    expect(out.note).toMatch(/after 7 days/);
  });
});

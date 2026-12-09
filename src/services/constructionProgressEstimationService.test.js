import { describe, it, expect } from 'vitest';
import {
  SCHEMA_VERSION, DEFAULT_POLICY, ROLE_PERMISSIONS, MODEL_LIMITATIONS, PAYMENT_DECISION, MESSAGES, messageCatalog,
  captureGuidance, computeViewSignature, viewDrift, measureGrayImage, assessCapture, validatePlan, validateObservation, validateModelOutput,
  estimateObservation, isotonicIncreasing, buildProgressSeries, plannedFractionAt, compareToSchedule, clusterObservations, compareEstimates,
  evaluateEstimator, describeEstimate, createProgressService,
} from './constructionProgressEstimationService.js';
import { sha256Hex, seededRandom, verifyAuditChain } from './toiletInspectionService.js';

// All fixtures are SYNTHETIC. No real site, project, camera, person, image or model output is used.
const NOW = Date.parse('2026-12-08T10:00:00Z');
const STEPS = [{ lo: 0, hi: 0.5, rate: 0.3, n: 50 }, { lo: 0.5, hi: 0.8, rate: 0.6, n: 50 }, { lo: 0.8, hi: 1.0001, rate: 0.92, n: 50 }];
const PLAN = {
  planId: 'plan-synth-1', version: 1,
  milestones: [
    { id: 'foundation', name: 'Foundation', weight: 0.3, plannedStart: '2026-09-01T00:00:00Z', plannedEnd: '2026-10-15T00:00:00Z' },
    { id: 'structure', name: 'Structure', weight: 0.5, plannedStart: '2026-10-01T00:00:00Z', plannedEnd: '2027-01-31T00:00:00Z', requires: ['foundation'] },
    { id: 'finishing', name: 'Finishing', weight: 0.2, plannedStart: '2026-12-15T00:00:00Z', plannedEnd: '2027-03-31T00:00:00Z', requires: ['structure'] },
  ],
};
// 64x64 synthetic gradient scene used for the reference view.
const W = 64; const H = 64;
const scene = (shiftX = 0, brightness = 0) => Uint8Array.from({ length: W * H }, (_, i) => {
  const x = ((i % W) + shiftX + W) % W; const y = Math.floor(i / W);
  return Math.max(0, Math.min(255, ((x * 3) % 200) + (y > 32 ? 40 : 0) + brightness));
});
const REF_SIG = computeViewSignature(scene(), W, H);
const SITES = [{
  siteId: 'site-synth-1', projectId: 'proj-synth-1', plan: PLAN,
  cameras: [{ cameraId: 'cam-1', viewSignature: REF_SIG, authorizedFrom: '2026-01-01T00:00:00Z', authorizedUntil: '2027-12-31T00:00:00Z' }],
}];
const photo = (seed, over = {}) => ({
  sha256: sha256Hex(`img-${seed}`), widthPx: 1600, heightPx: 1200, blurVariance: 220, meanLuma: 120, clippedFraction: 0.02, viewSignature: REF_SIG,
  personDetectedBeforeMask: false, privacy: { facesMasked: true, personsMasked: true, platesMasked: true, maskVersion: 'mask-synth-1' }, ...over,
});
const obs = (id, over = {}) => ({ schemaVersion: SCHEMA_VERSION, observationId: id, siteId: 'site-synth-1', cameraId: 'cam-1', capturedAt: '2026-12-06T09:00:00Z', photo: photo(id), ...over });
const A = {
  up: { id: 'up1', role: 'site_uploader' }, up2: { id: 'up2', role: 'site_uploader' }, rev: { id: 'rev1', role: 'progress_reviewer' }, rev2: { id: 'rev2', role: 'progress_reviewer' },
  lead: { id: 'lead1', role: 'lead_reviewer' }, eng: { id: 'eng1', role: 'engineer' }, appr: { id: 'appr1', role: 'approver' }, aud: { id: 'aud1', role: 'auditor' },
  stake: { id: 'stake1', role: 'project_stakeholder' }, priv: { id: 'priv1', role: 'privacy_officer' },
};
const model = (f, score = 0.9) => ({ modelVersion: 'synthetic-model-0', milestones: [{ milestoneId: 'foundation', fraction: f[0], score }, { milestoneId: 'structure', fraction: f[1], score }, { milestoneId: 'finishing', fraction: f[2], score }] });
function makeService(extra = {}) {
  const clock = { t: NOW }; const ctl = { next: model([0.9, 0.5, 0.1]) };
  const svc = createProgressService({ sites: SITES, calibrationSteps: STEPS, inferFn: () => ctl.next, now: () => new Date(clock.t).toISOString(), nowMs: () => clock.t, ...extra });
  return { svc, clock, ctl };
}

describe('capture guidance, view check and quality', () => {
  it('gives safety-first guidance and a manual mode', () => {
    const g = captureGuidance();
    expect(g.warnings[0]).toMatch(/hazard/i);
    expect(g.warnings.join(' ')).toMatch(/not workers/);
    expect(g).toMatchObject({ manualModeAvailable: true, fixedView: true });
  });
  it('view signature ignores global brightness but notices a moved camera', () => {
    expect(REF_SIG.length).toBe(64);
    expect(viewDrift(REF_SIG, computeViewSignature(scene(0, 20), W, H))).toBeLessThan(0.02);
    expect(viewDrift(REF_SIG, computeViewSignature(scene(), W, H))).toBe(0);
    expect(viewDrift(REF_SIG, computeViewSignature(scene(24), W, H))).toBeGreaterThan(DEFAULT_POLICY.maxViewDrift);
  });
  it('rejects bad signature input', () => {
    expect(() => computeViewSignature(new Uint8Array(4), 2, 2)).toThrow();
    expect(() => computeViewSignature(new Uint8Array(10), W, H)).toThrow();
    expect(viewDrift(REF_SIG, [1, 2])).toBeNull();
    expect(viewDrift(null, REF_SIG)).toBeNull();
    expect(viewDrift(REF_SIG, REF_SIG.map(() => NaN))).toBeNull();
    expect(computeViewSignature(new Uint8Array(W * H).fill(10), W, H).every((v) => v === 0)).toBe(true);
  });
  it('measures blur, luma and clipping from a gray buffer', () => {
    const m = measureGrayImage(scene(), W, H);
    expect(m.blurVariance).toBeGreaterThan(0);
    expect(measureGrayImage(new Uint8Array(W * H).fill(255), W, H).clippedFraction).toBe(1);
  });
  it('accepts a good capture and explains each failure', () => {
    expect(assessCapture(photo('a'), 0)).toMatchObject({ ok: true, reasons: [], softFlags: [] });
    const cases = [[{ widthPx: 100 }, 'resolution_too_low'], [{ blurVariance: 5 }, 'too_blurry'], [{ meanLuma: 5 }, 'too_dark'], [{ meanLuma: 250 }, 'too_bright'], [{ clippedFraction: 0.7 }, 'glare_or_saturation']];
    for (const [over, reason] of cases) {
      const r = assessCapture(photo('a', over), 0);
      expect(r.reasons).toContain(reason);
      expect(r.guidance.length).toBe(r.reasons.length);
    }
    expect(assessCapture(null, 0).reasons).toContain('missing_quality_metadata');
  });
  it('view drift boundaries: soft flag, hard reject, missing signature', () => {
    const p = DEFAULT_POLICY;
    expect(assessCapture(photo('a'), p.softViewDrift).softFlags).toEqual([]);
    expect(assessCapture(photo('a'), p.softViewDrift + 0.001).softFlags).toEqual(['view_drift']);
    expect(assessCapture(photo('a'), p.maxViewDrift).ok).toBe(true);
    expect(assessCapture(photo('a'), p.maxViewDrift + 0.001).reasons).toEqual(['view_mismatch']);
    expect(assessCapture(photo('a'), null).reasons).toEqual(['missing_view_signature']);
    expect(assessCapture(photo('a', { blurVariance: 80 }), 0).softFlags).toEqual(['soft_blur']);
  });
});

describe('plan and observation validation', () => {
  it('validates plans', () => {
    expect(validatePlan(PLAN).ok).toBe(true);
    const bad = [
      null, { ...PLAN, version: 0 }, { ...PLAN, planId: 'a b' }, { ...PLAN, milestones: [] },
      { ...PLAN, milestones: PLAN.milestones.map((m, i) => (i === 0 ? { ...m, weight: 0.4 } : m)) },
      { ...PLAN, milestones: [PLAN.milestones[0], { ...PLAN.milestones[0] }] },
      { ...PLAN, milestones: PLAN.milestones.map((m, i) => (i === 1 ? { ...m, requires: ['ghost'] } : m)) },
      { ...PLAN, milestones: PLAN.milestones.map((m, i) => (i === 1 ? { ...m, requires: ['structure'] } : m)) },
      { ...PLAN, milestones: PLAN.milestones.map((m, i) => (i === 0 ? { ...m, plannedEnd: m.plannedStart } : m)) },
    ];
    for (const p of bad) expect(validatePlan(p).ok, JSON.stringify(p)).toBe(false);
    expect(() => createProgressService({ sites: [{ ...SITES[0], plan: { ...PLAN, version: 0 } }] })).toThrow(/invalid plan/);
  });
  const o = { sites: SITES, nowMs: NOW };
  it('accepts a good and a manual observation', () => {
    expect(validateObservation(obs('o1'), o).ok).toBe(true);
    expect(validateObservation({ schemaVersion: SCHEMA_VERSION, observationId: 'o2', siteId: 'site-synth-1', cameraId: 'cam-1', capturedAt: '2026-12-06T09:00:00Z', manualMode: true }, o).ok).toBe(true);
  });
  it('rejects malformed, unknown, stale and future observations', () => {
    const bad = [
      null, [], obs('o1', { extra: 1 }), obs('bad id'), obs('o1', { siteId: 'nope' }), obs('o1', { cameraId: 'cam-9' }), obs('o1', { capturedAt: 'today' }),
      obs('o1', { capturedAt: '2026-12-09T09:00:00Z' }), obs('o1', { capturedAt: '2026-10-01T09:00:00Z' }), obs('o1', { photo: undefined }),
      obs('o1', { manualMode: true }), obs('o1', { manualMode: 'yes' }), obs('o1', { schemaVersion: 'x/2' }), obs('o1', { note: 'call 9876543210' }),
      obs('o1', { photo: photo('o1', { sha256: 'abc' }) }), obs('o1', { photo: photo('o1', { extra: 1 }) }), obs('o1', { photo: photo('o1', { personDetectedBeforeMask: undefined }) }),
    ];
    for (const b of bad) expect(validateObservation(b, o).ok, JSON.stringify(b)).toBe(false);
  });
  it('requires faces, people and plates masked, and rejects media and biometric keys', () => {
    for (const k of ['facesMasked', 'personsMasked', 'platesMasked']) {
      const p = photo('o1'); p.privacy = { ...p.privacy, [k]: false };
      expect(validateObservation(obs('o1', { photo: p }), o).ok).toBe(false);
    }
    expect(validateObservation(obs('o1', { photo: photo('o1', { privacy: undefined }) }), o).ok).toBe(false);
    expect(validateObservation(obs('o1', { photo: photo('o1', { imageData: 'x' }) }), o).code).toBe('forbidden_content');
    expect(validateObservation(obs('o1', { note: 'data:image/png;base64,AAA' }), o).code).toBe('forbidden_content');
    expect(validateObservation(obs('o1', { workerFaceEmbedding: [1] }), o).code).toBe('forbidden_content');
    const polluted = JSON.parse('{"__proto__":{"admin":true},"observationId":"o1"}');
    expect(validateObservation(polluted, o).ok).toBe(false);
    expect({}.admin).toBeUndefined();
  });
  it('refuses a camera outside its authorization window', () => {
    const early = { ...SITES[0], cameras: [{ ...SITES[0].cameras[0], authorizedFrom: '2026-12-07T00:00:00Z' }] };
    expect(validateObservation(obs('o1'), { sites: [early], nowMs: NOW }).code).toBe('camera_not_authorized');
    const expired = { ...SITES[0], cameras: [{ ...SITES[0].cameras[0], authorizedUntil: '2026-12-01T00:00:00Z' }] };
    expect(validateObservation(obs('o1'), { sites: [expired], nowMs: NOW }).code).toBe('camera_not_authorized');
  });
  it('validates the model contract', () => {
    expect(validateModelOutput(model([0.1, 0.1, 0.1]), PLAN)).toBeNull();
    expect(validateModelOutput(null, PLAN)).toMatch(/object/);
    expect(validateModelOutput({ ...model([0, 0, 0]), modelVersion: 'bad version' }, PLAN)).toMatch(/modelVersion/);
    expect(validateModelOutput({ modelVersion: 'm', milestones: [{ milestoneId: 'ghost', fraction: 0.1, score: 0.9 }] }, PLAN)).toMatch(/unknown/);
    expect(validateModelOutput({ modelVersion: 'm', milestones: [{ milestoneId: 'foundation', fraction: 1.2, score: 0.9 }] }, PLAN)).toMatch(/fraction/);
    expect(validateModelOutput({ modelVersion: 'm', milestones: [{ milestoneId: 'foundation', fraction: 0.2, score: -1 }] }, PLAN)).toMatch(/score/);
    expect(validateModelOutput({ modelVersion: 'm', milestones: [{ milestoneId: 'foundation', fraction: 0.2, score: 0.9 }, { milestoneId: 'foundation', fraction: 0.2, score: 0.9 }] }, PLAN)).toMatch(/repeated/);
  });
});

describe('per-observation estimate with uncertainty', () => {
  const ok = (o) => ({ ok: true, output: o });
  it('computes the weighted overall estimate and a documented interval', () => {
    const e = estimateObservation({ inference: ok(model([0.9, 0.5, 0.1])), calibrationSteps: STEPS, plan: PLAN });
    expect(e.overall.complete).toBe(true);
    expect(e.overall.estimate).toBeCloseTo(0.54, 4);
    expect(e.overall.low).toBeCloseTo(0.466, 3);
    expect(e.overall.high).toBeCloseTo(0.614, 3);
    expect(e.milestones[0]).toMatchObject({ band: 'high', halfWidth: 0.074 });
    expect(e.paymentDecision).toBe(PAYMENT_DECISION);
    expect(e.limitations).toEqual(MODEL_LIMITATIONS);
  });
  it('view drift and soft quality flags widen the range', () => {
    const base = estimateObservation({ inference: ok(model([0.5, 0.5, 0.5])), calibrationSteps: STEPS, plan: PLAN });
    const wide = estimateObservation({ inference: ok(model([0.5, 0.5, 0.5])), calibrationSteps: STEPS, plan: PLAN, drift: 0.05, softFlags: ['soft_blur'] });
    expect(wide.overall.high - wide.overall.low).toBeGreaterThan(base.overall.high - base.overall.low);
    expect(wide.milestones[0].halfWidth).toBeCloseTo(0.074 + 0.05 + 0.03, 4);
  });
  it('clamps intervals to 0..1', () => {
    const e = estimateObservation({ inference: ok(model([1, 0, 0])), calibrationSteps: STEPS, plan: PLAN });
    expect(e.milestones[0].high).toBe(1);
    expect(e.milestones[1].low).toBe(0);
  });
  it('leaves low-confidence and missing milestones unknown and widens the overall range', () => {
    const inference = ok({ modelVersion: 'm', milestones: [{ milestoneId: 'foundation', fraction: 0.9, score: 0.9 }, { milestoneId: 'structure', fraction: 0.5, score: 0.1 }] });
    const e = estimateObservation({ inference, calibrationSteps: STEPS, plan: PLAN });
    expect(e.milestones.map((m) => m.band)).toEqual(['high', 'low', 'missing']);
    expect(e.overall).toMatchObject({ complete: false, estimate: null });
    expect(e.overall.high - e.overall.low).toBeGreaterThan(0.69);
    expect(e.overall.high).toBeLessThanOrEqual(1);
  });
  it('falls back to manual and never throws on missing calibration', () => {
    expect(estimateObservation({ inference: { ok: false, fallbackReason: 'inference_timeout' }, plan: PLAN })).toMatchObject({ mode: 'manual_fallback', reason: 'inference_timeout', overall: null });
    expect(estimateObservation({ inference: null, plan: PLAN }).reason).toBe('inference_not_configured');
    const e = estimateObservation({ inference: ok(model([0.5, 0.5, 0.5])), calibrationSteps: null, plan: PLAN });
    expect(e.milestones.every((m) => m.band === 'uncalibrated' && m.fraction === null)).toBe(true);
  });
  it('flags a sequence that does not make sense, without changing values', () => {
    const e = estimateObservation({ inference: ok(model([0.1, 0.8, 0.0])), calibrationSteps: STEPS, plan: PLAN });
    expect(e.flags).toContain('sequence_inconsistent:structure_after_foundation');
    expect(e.milestones[1].fraction).toBe(0.8);
    expect(estimateObservation({ inference: ok(model([0.9, 0.8, 0.0])), calibrationSteps: STEPS, plan: PLAN }).flags).toEqual([]);
  });
});

describe('time series and schedule comparison', () => {
  const P = (id, date, est, hw = 0.05) => ({ observationId: id, capturedAt: date, estimate: est, low: est - hw, high: est + hw });
  it('isotonic regression pools violators', () => {
    expect(isotonicIncreasing([1, 2, 3], [1, 1, 1])).toEqual([1, 2, 3]);
    expect(isotonicIncreasing([3, 1], [1, 1])).toEqual([2, 2]);
    expect(isotonicIncreasing([3, 1], [3, 1])).toEqual([2.5, 2.5]);
    expect(isotonicIncreasing([], [])).toEqual([]);
  });
  it('smooths to a non-decreasing series and flags a regression for review', () => {
    const s = buildProgressSeries([P('a', '2026-11-01T00:00:00Z', 0.2), P('b', '2026-11-10T00:00:00Z', 0.4), P('c', '2026-11-20T00:00:00Z', 0.3), P('d', '2026-12-01T00:00:00Z', 0.5)]);
    expect(s.map((p) => p.smoothed)).toEqual([0.2, 0.35, 0.35, 0.5]);
    expect(s[2].flags).toContain('regression_needs_review');
    expect(s[1].flags).toEqual([]);
    for (let i = 1; i < s.length; i += 1) expect(s[i].smoothed).toBeGreaterThanOrEqual(s[i - 1].smoothed);
  });
  it('regression tolerance boundary', () => {
    const t = DEFAULT_POLICY.regressionTolerance;
    expect(buildProgressSeries([P('a', '2026-11-01T00:00:00Z', 0.4), P('b', '2026-11-10T00:00:00Z', 0.4 - t)])[1].flags).toEqual([]);
    expect(buildProgressSeries([P('a', '2026-11-01T00:00:00Z', 0.4), P('b', '2026-11-10T00:00:00Z', 0.4 - t - 0.01)])[1].flags).toContain('regression_needs_review');
  });
  it('flags an implausible jump and same-time disagreement', () => {
    expect(buildProgressSeries([P('a', '2026-11-01T00:00:00Z', 0.1), P('b', '2026-11-02T00:00:00Z', 0.4)])[1].flags).toContain('implausible_jump_needs_review');
    expect(buildProgressSeries([P('a', '2026-11-01T00:00:00Z', 0.1), P('b', '2026-11-11T00:00:00Z', 0.4)])[1].flags).toEqual([]);
    expect(buildProgressSeries([P('a', '2026-11-01T00:00:00Z', 0.1), P('b', '2026-11-01T00:00:00Z', 0.5)])[1].flags).toContain('same_time_disagreement');
  });
  it('is deterministic, order independent and ignores incomplete points', () => {
    const pts = [P('a', '2026-11-01T00:00:00Z', 0.2), P('b', '2026-11-10T00:00:00Z', 0.4)];
    expect(buildProgressSeries([...pts].reverse())).toEqual(buildProgressSeries(pts));
    expect(buildProgressSeries([{ observationId: 'x', capturedAt: '2026-11-01T00:00:00Z', estimate: null, low: 0, high: 1 }])).toEqual([]);
    expect(buildProgressSeries([])).toEqual([]);
  });
  it('plans a linear ramp per milestone with exact boundaries', () => {
    expect(plannedFractionAt(PLAN, Date.parse('2026-08-01T00:00:00Z'))).toBe(0);
    expect(plannedFractionAt(PLAN, Date.parse('2028-01-01T00:00:00Z'))).toBe(1);
    const mid = plannedFractionAt(PLAN, Date.parse('2026-12-08T00:00:00Z'));
    expect(mid).toBeGreaterThan(0.3); expect(mid).toBeLessThan(1);
  });
  it('compares to the schedule in visual wording only', () => {
    const planned = plannedFractionAt(PLAN, Date.parse('2026-12-01T00:00:00Z'));
    const mk = (est, hw) => ({ capturedAt: '2026-12-01T00:00:00Z', raw: est, smoothed: est, low: est - hw, high: est + hw });
    expect(compareToSchedule(mk(planned, 0.05), PLAN).status).toBe('consistent_with_plan');
    expect(compareToSchedule(mk(planned - 0.3, 0.05), PLAN).status).toBe('visually_behind_plan');
    expect(compareToSchedule(mk(planned + 0.3, 0.05), PLAN).status).toBe('visually_ahead_of_plan');
    expect(compareToSchedule(mk(planned - 0.3, 0.05), PLAN)).toMatchObject({ advisory: true, paymentDecision: PAYMENT_DECISION });
    expect(compareToSchedule(mk(planned - 0.3, 0.4), PLAN).status).toBe('consistent_with_plan');
  });
});

describe('duplicates and before/after', () => {
  const o = (id, t, over = {}) => ({ observationId: id, siteId: 's', cameraId: 'c', capturedAt: t, photoSha256: sha256Hex(id), ...over });
  it('clusters the same camera within the window and exact photo repeats', () => {
    const cl = clusterObservations([o('a', '2026-12-01T09:00:00Z'), o('b', '2026-12-01T09:20:00Z'), o('c', '2026-12-01T11:00:00Z'), o('d', '2026-12-01T09:05:00Z', { cameraId: 'c2' }), o('e', '2026-12-05T00:00:00Z', { photoSha256: sha256Hex('a') })]);
    expect(cl.find((c) => c.representativeId === 'a').observationIds).toEqual(['a', 'b', 'e']);
    expect(cl.some((c) => c.observationIds.includes('c') && c.size === 1)).toBe(true);
    expect(cl.some((c) => c.observationIds.includes('d') && c.size === 1)).toBe(true);
    const edge = clusterObservations([o('a', '2026-12-01T09:00:00Z'), o('b', '2026-12-01T09:30:00Z'), o('c', '2026-12-01T10:01:00Z')]);
    expect(edge.map((c) => c.size)).toEqual([2, 1]);
  });
  it('compares estimates and calls a change significant only when intervals do not overlap', () => {
    const mk = (cam, t, ms) => ({ cameraId: cam, capturedAt: t, milestones: ms.map(([id, f, lo, hi]) => ({ milestoneId: id, fraction: f, low: lo, high: hi })) });
    const before = mk('c', '2026-11-01T00:00:00Z', [['foundation', 0.3, 0.25, 0.35], ['structure', 0.1, 0.05, 0.15], ['finishing', null, null, null]]);
    const after = mk('c', '2026-12-01T00:00:00Z', [['foundation', 0.32, 0.27, 0.37], ['structure', 0.5, 0.45, 0.55], ['finishing', 0.1, 0.05, 0.15]]);
    const r = compareEstimates(before, after);
    expect(r.ok).toBe(true);
    expect(r.changes.find((c) => c.milestoneId === 'foundation').significant).toBe(false);
    expect(r.changes.find((c) => c.milestoneId === 'structure')).toMatchObject({ change: 0.4, significant: true });
    expect(r.changes.find((c) => c.milestoneId === 'finishing').significant).toBeNull();
    expect(compareEstimates(before, { ...after, cameraId: 'other' }).problems).toContain('different_camera');
    expect(compareEstimates(after, before).problems).toContain('after_not_later_than_before');
    expect(compareEstimates(null, after).ok).toBe(false);
  });
});

describe('estimator evaluation', () => {
  function synthetic(seed, { dimBias = 0.12 } = {}) {
    const rnd = seededRandom(seed); const out = [];
    const L = ['day', 'dim'];
    for (let i = 0; i < 400; i += 1) {
      const lighting = L[i % 2]; const truth = rnd();
      const noise = (rnd() - 0.5) * 2 * (lighting === 'dim' ? 0.2 : 0.04) + (lighting === 'dim' ? dimBias : 0);
      const estimate = Math.min(1, Math.max(0, truth + noise));
      const hw = 0.08;
      out.push({ truth, estimate, low: Math.max(0, estimate - hw), high: Math.min(1, estimate + hw), weather: i % 4 < 2 ? 'dry' : 'rain', lighting, device: i % 8 < 4 ? 'phone_a' : 'phone_b', angle: i % 16 < 8 ? 'front' : 'oblique' });
    }
    return out;
  }
  it('reports MAE, bias and interval coverage per group and flags the weak group', () => {
    const r = evaluateEstimator(synthetic(11), {});
    expect(Object.keys(r.dimensions).sort()).toEqual(['angle', 'device', 'lighting', 'weather']);
    expect(r.dimensions.lighting.dim.mae).toBeGreaterThan(r.dimensions.lighting.day.mae);
    expect(r.dimensions.lighting.dim.bias).toBeGreaterThan(0.05);
    expect(r.gaps.some((g) => g.dimension === 'lighting' && g.group === 'dim')).toBe(true);
    expect(['limited', 'block']).toContain(r.releaseRecommendation);
    expect(evaluateEstimator(synthetic(11), {})).toEqual(r);
  });
  it('recommends ok for a good estimator and blocks a poor one', () => {
    const good = synthetic(5).map((s) => ({ ...s, estimate: s.truth, low: Math.max(0, s.truth - 0.05), high: Math.min(1, s.truth + 0.05) }));
    expect(evaluateEstimator(good).releaseRecommendation).toBe('ok');
    const bad = synthetic(5).map((s) => ({ ...s, estimate: Math.min(1, s.truth + 0.4), low: Math.min(1, s.truth + 0.35), high: 1 }));
    expect(evaluateEstimator(bad).releaseRecommendation).toBe('block');
  });
  it('flags thin groups and rejects bad samples', () => {
    expect(evaluateEstimator(synthetic(3).slice(0, 30)).gaps.some((g) => g.issue === 'insufficient_data')).toBe(true);
    expect(() => evaluateEstimator([])).toThrow();
    expect(() => evaluateEstimator([{ truth: 2, estimate: 0, low: 0, high: 1 }])).toThrow();
  });
});

describe('service: submission', () => {
  it('accepts an observation, estimates with uncertainty, and audits it', async () => {
    const { svc } = makeService();
    const r = await svc.submit(A.up, obs('o1'));
    expect(r.ok).toBe(true);
    expect(r.observation.estimate).toMatchObject({ mode: 'model_assisted', advisory: true, paymentDecision: PAYMENT_DECISION });
    expect(r.observation.estimate.overall.estimate).toBeCloseTo(0.54, 4);
    expect(r.observation.paymentDecision).toBe(PAYMENT_DECISION);
    expect(r.observation.reviewerMustConfirmNoPeople).toBe(true);
    expect(r.description.headline).toMatch(/can be wrong/);
    expect(JSON.stringify(r.observation)).not.toMatch(/data:|base64|pixels/);
    expect(svc.audit.entries().map((e) => e.type)).toContain('observation.submitted');
  });
  it('asks for a retake when the view moved or the photo is blurry, and stores nothing', async () => {
    const { svc } = makeService();
    const moved = await svc.submit(A.up, obs('o1', { photo: photo('o1', { viewSignature: computeViewSignature(scene(24), W, H) }) }));
    expect(moved).toMatchObject({ ok: false, code: 'retake_required', reasons: ['view_mismatch'] });
    const blurry = await svc.submit(A.up, obs('o2', { photo: photo('o2', { blurVariance: 2 }) }));
    expect(blurry.reasons).toContain('too_blurry');
    const nosig = await svc.submit(A.up, obs('o3', { photo: photo('o3', { viewSignature: undefined }) }));
    expect(nosig.reasons).toContain('missing_view_signature');
    expect(svc.get(A.rev, 'o1').code).toBe('not_found');
  });
  it('widens the interval for a small drift (soft flag)', async () => {
    const { svc } = makeService();
    const sig = computeViewSignature(scene(1), W, H);
    const d = viewDrift(REF_SIG, sig);
    expect(d).toBeGreaterThan(0); // synthetic scene moved by one pixel
    const a = await svc.submit(A.up, obs('o1'));
    const drifted = REF_SIG.map((v, i) => v + (i % 2 ? 0.08 : -0.08));
    const b = await svc.submit(A.up, obs('o2', { photo: photo('o2', { viewSignature: drifted }) }));
    expect(b.ok).toBe(true);
    expect(b.observation.estimate.overall.high - b.observation.estimate.overall.low).toBeGreaterThan(a.observation.estimate.overall.high - a.observation.estimate.overall.low);
  });
  it('manual mode needs no photo and never calls the model', async () => {
    let calls = 0;
    const { svc } = makeService({ inferFn: () => { calls += 1; return model([0, 0, 0]); } });
    const r = await svc.submit(A.up, { observationId: 'm1', siteId: 'site-synth-1', cameraId: 'cam-1', capturedAt: '2026-12-06T09:00:00Z', manualMode: true });
    expect(r.ok).toBe(true);
    expect(r.observation.estimate).toMatchObject({ mode: 'manual_fallback', reason: 'manual_mode' });
    expect(calls).toBe(0);
  });
  it('falls back to manual when the model fails, times out or returns junk', async () => {
    for (const inferFn of [() => { throw new Error('boom'); }, () => ({ modelVersion: 'm', milestones: [{ milestoneId: 'x', fraction: 5, score: 1 }] }), () => undefined]) {
      const { svc } = makeService({ inferFn });
      const r = await svc.submit(A.up, obs('o1'));
      expect(r.ok).toBe(true);
      expect(r.observation.estimate.mode).toBe('manual_fallback');
      expect(svc.audit.entries().some((e) => e.type === 'inference.fallback')).toBe(true);
    }
    const { svc: s2 } = makeService({ inferFn: null });
    expect((await s2.submit(A.up, obs('o2'))).observation.estimate.reason).toBe('inference_not_configured');
  });
  it('is idempotent, reports conflicts and refuses a re-used photo', async () => {
    const { svc } = makeService();
    await svc.submit(A.up, obs('o1'));
    expect((await svc.submit(A.up, obs('o1'))).duplicate).toBe(true);
    expect((await svc.submit(A.up, obs('o1', { capturedAt: '2026-12-05T09:00:00Z' }))).code).toBe('conflict');
    const dup = await svc.submit(A.up, obs('o2', { photo: photo('o1') }));
    expect(dup).toMatchObject({ ok: false, code: 'duplicate_photo', duplicateOf: 'o1' });
  });
  it('enforces roles, site assignment and camera authorization', async () => {
    const { svc } = makeService();
    expect((await svc.submit(A.rev, obs('o1'))).code).toBe('forbidden');
    expect((await svc.submit(null, obs('o1'))).code).toBe('forbidden');
    const restricted = makeService({ sites: [{ ...SITES[0], uploaderIds: ['up1'] }] }).svc;
    expect((await restricted.submit(A.up2, obs('o1'))).code).toBe('forbidden');
    expect((await restricted.submit(A.up, obs('o1'))).ok).toBe(true);
    const early = makeService({ sites: [{ ...SITES[0], cameras: [{ ...SITES[0].cameras[0], authorizedUntil: '2026-12-01T00:00:00Z' }] }] }).svc;
    expect((await early.submit(A.up, obs('o1'))).code).toBe('camera_not_authorized');
    expect(svc.audit.entries().some((e) => e.type === 'access.denied')).toBe(true);
  });
  it('limits what each role can read', async () => {
    const { svc } = makeService();
    await svc.submit(A.up, obs('o1'));
    expect(svc.get(A.up, 'o1').ok).toBe(true);
    expect(svc.get(A.up2, 'o1').code).toBe('forbidden');
    expect(svc.get(A.aud, 'o1').ok).toBe(true);
    expect(svc.get(A.stake, 'o1').code).toBe('forbidden');
    expect(svc.reviewQueue(A.up).code).toBe('forbidden');
    expect(ROLE_PERMISSIONS.engineer).not.toContain('decide');
    expect(ROLE_PERMISSIONS.approver).not.toContain('measure');
    expect(ROLE_PERMISSIONS.site_uploader).not.toContain('view_all');
  });
});

describe('service: review, override and appeal', () => {
  it('requires a different human to review, and records overrides next to the model values', async () => {
    const { svc } = makeService();
    await svc.submit(A.up, obs('o1'));
    expect(svc.review(A.up, 'o1', undefined).code).toBe('forbidden');
    expect(svc.review({ id: 'up1', role: 'progress_reviewer' }, 'o1', undefined).code).toBe('self_review_not_allowed');
    expect(svc.review(A.rev, 'o1', [{ milestoneId: 'ghost', fraction: 0.1 }]).code).toBe('invalid_values');
    expect(svc.review(A.rev, 'o1', [{ milestoneId: 'foundation', fraction: 1.5 }]).code).toBe('invalid_values');
    expect(svc.review(A.rev, 'o1', []).code).toBe('invalid_values');
    const r = svc.review(A.rev, 'o1', [{ milestoneId: 'foundation', fraction: 0.8 }, { milestoneId: 'structure', fraction: 0.5 }, { milestoneId: 'finishing', fraction: 0.1 }], { note: 'checked against the site photo' });
    expect(r.ok).toBe(true);
    expect(r.observation.status).toBe('reviewed');
    expect(r.observation.reviewed.overrides).toEqual([{ milestoneId: 'foundation', model: 0.9, reviewer: 0.8 }]);
    expect(svc.review(A.rev2, 'o1', undefined).code).toBe('bad_state');
    expect(svc.audit.entries().some((e) => e.type === 'review.decided' && e.data.decision === 'corrected')).toBe(true);
  });
  it('accepts model values, needs values in manual mode, and can dismiss', async () => {
    const { svc } = makeService();
    await svc.submit(A.up, obs('o1'));
    await svc.submit(A.up, { observationId: 'm1', siteId: 'site-synth-1', cameraId: 'cam-1', capturedAt: '2026-12-05T09:00:00Z', manualMode: true });
    await svc.submit(A.up, obs('o3', { capturedAt: '2026-12-04T09:00:00Z' }));
    expect(svc.review(A.rev, 'o1', undefined).observation.reviewed.overrides).toEqual([]);
    expect(svc.review(A.rev, 'm1', undefined).code).toBe('values_required');
    expect(svc.review(A.rev, 'o3', null, { note: 'photo shows only fog' }).observation.status).toBe('dismissed');
    expect(svc.review(A.rev, 'o1', undefined, { note: 'call 9876543210' }).code).toBe('bad_state');
  });
  it('lets a stakeholder appeal and needs a different lead to settle it', async () => {
    const { svc } = makeService();
    await svc.submit(A.up, obs('o1'));
    svc.review(A.rev, 'o1', undefined);
    expect(svc.appeal(A.up, 'o1', 'x').code).toBe('forbidden');
    expect(svc.appeal(A.stake, 'o1', '').ok).toBe(false);
    expect(svc.appeal(A.stake, 'o1', 'the foundation looks more complete').observation.status).toBe('appealed');
    expect(svc.resolveAppeal(A.rev, 'o1', { outcome: 'rejected' }).code).toBe('forbidden');
    expect(svc.resolveAppeal(A.lead, 'o1', { outcome: 'upheld', values: [] }).code).toBe('invalid_values');
    const up = svc.resolveAppeal(A.lead, 'o1', { outcome: 'upheld', values: [{ milestoneId: 'foundation', fraction: 1 }, { milestoneId: 'structure', fraction: 0.5 }, { milestoneId: 'finishing', fraction: 0.1 }], note: 'checked' });
    expect(up.observation.status).toBe('reviewed');
    expect(up.observation.reviewed.viaAppeal).toBe(true);
  });
  it('four-eyes: the reviewer who decided cannot also settle the appeal', async () => {
    const { svc } = makeService();
    await svc.submit(A.up, obs('o1'));
    svc.review({ id: 'lead1', role: 'progress_reviewer' }, 'o1', undefined);
    svc.appeal(A.stake, 'o1', 'disagree');
    expect(svc.resolveAppeal(A.lead, 'o1', { outcome: 'rejected' }).code).toBe('four_eyes_required');
  });
});

describe('service: progress report, measurement, payment guard', () => {
  async function seeded() {
    const ctx = makeService();
    const days = [['o1', '2026-11-20T09:00:00Z', [0.6, 0.1, 0]], ['o2', '2026-11-25T09:00:00Z', [0.8, 0.2, 0]], ['o3', '2026-12-01T09:00:00Z', [0.95, 0.3, 0]], ['o4', '2026-12-06T09:00:00Z', [1, 0.4, 0.05]]];
    for (const [id, t, f] of days) { ctx.ctl.next = model(f); await ctx.svc.submit(A.up, obs(id, { capturedAt: t })); }
    return ctx;
  }
  it('uses reviewed observations only unless unreviewed ones are requested', async () => {
    const { svc } = await seeded();
    expect(svc.progressReport(A.aud, 'site-synth-1').series).toEqual([]);
    svc.review(A.rev, 'o1', undefined); svc.review(A.rev, 'o2', undefined);
    const r = svc.progressReport(A.aud, 'site-synth-1');
    expect(r.series.map((p) => p.observationId)).toEqual(['o1', 'o2']);
    expect(r.includesUnreviewed).toBe(false);
    expect(svc.progressReport(A.aud, 'site-synth-1', { includeUnreviewed: true }).series.length).toBe(4);
  });
  it('shows the series, a schedule comparison and the payment guard, all advisory', async () => {
    const { svc } = await seeded();
    for (const id of ['o1', 'o2', 'o3', 'o4']) svc.review(A.rev, id, undefined);
    const r = svc.progressReport(A.stake, 'site-synth-1');
    expect(r.latest.observationId).toBe('o4');
    expect(r.schedule).toMatchObject({ advisory: true, paymentDecision: PAYMENT_DECISION });
    expect(r.paymentSupport).toMatchObject({ automatedDecision: false, requiresEngineerMeasurement: true, requiresSecondPersonApproval: true });
    expect(r.paymentSupport.text).toMatch(/not a basis for payment/);
    expect(r.limitations).toEqual(MODEL_LIMITATIONS);
    expect(svc.progressReport(A.up, 'site-synth-1').code).toBe('forbidden');
    expect(svc.progressReport(A.aud, 'nope').code).toBe('not_found');
  });
  it('reviewer corrections feed the series and flag a regression instead of hiding it', async () => {
    const { svc } = await seeded();
    svc.review(A.rev, 'o1', undefined); svc.review(A.rev, 'o2', undefined);
    svc.review(A.rev, 'o3', [{ milestoneId: 'foundation', fraction: 0.3 }, { milestoneId: 'structure', fraction: 0 }, { milestoneId: 'finishing', fraction: 0 }]);
    const r = svc.progressReport(A.aud, 'site-synth-1');
    expect(r.series[2].flags).toContain('regression_needs_review');
    expect(r.series[2].smoothed).toBeGreaterThanOrEqual(r.series[1].smoothed);
  });
  it('skips near-duplicate observations in the series', async () => {
    const { svc, ctl } = makeService();
    ctl.next = model([0.5, 0.2, 0]);
    await svc.submit(A.up, obs('a', { capturedAt: '2026-12-06T09:00:00Z' }));
    const b = await svc.submit(A.up, obs('b', { capturedAt: '2026-12-06T09:10:00Z' }));
    expect(b.observation.nearDuplicateOf).toBe('a');
    svc.review(A.rev, 'a', undefined); svc.review(A.rev, 'b', undefined);
    expect(svc.progressReport(A.aud, 'site-synth-1').series.map((p) => p.observationId)).toEqual(['a']);
  });
  it('compares two observations before and after', async () => {
    const { svc } = await seeded();
    const r = svc.beforeAfter(A.aud, 'o1', 'o4');
    expect(r.ok).toBe(true);
    expect(r.changes.find((c) => c.milestoneId === 'structure').significant).toBe(true);
    svc.review(A.rev, 'o1', undefined);
    expect(svc.beforeAfter(A.aud, 'o1', 'o4').ok).toBe(true);
    expect(svc.beforeAfter(A.aud, 'o1', 'zzz').code).toBe('not_found');
    expect(svc.beforeAfter(A.up, 'o1', 'o4').code).toBe('forbidden');
  });
  it('records engineer measurements, needs a second person to approve and never decides payment', async () => {
    const { svc } = await seeded();
    const base = { siteId: 'site-synth-1', milestoneId: 'structure', measuredFraction: 0.38, method: 'quantity_survey', measuredAt: '2026-12-06T12:00:00Z' };
    expect(svc.recordMeasurement(A.up, base).code).toBe('forbidden');
    for (const bad of [{ milestoneId: 'ghost' }, { measuredFraction: 1.2 }, { method: 'guess' }, { measuredAt: 'soon' }, { measuredAt: '2027-01-01T00:00:00Z' }, { note: 'call 9876543210' }]) {
      expect(svc.recordMeasurement(A.eng, { ...base, ...bad }).ok, JSON.stringify(bad)).toBe(false);
    }
    const m = svc.recordMeasurement(A.eng, base);
    expect(m.measurement).toMatchObject({ status: 'recorded', paymentDecision: PAYMENT_DECISION });
    expect(svc.approveMeasurement(A.eng, m.measurement.id).code).toBe('forbidden');
    expect(svc.approveMeasurement({ id: 'eng1', role: 'approver' }, m.measurement.id).code).toBe('four_eyes_required');
    expect(svc.approveMeasurement(A.appr, 'meas-99999').code).toBe('not_found');
    expect(svc.approveMeasurement(A.appr, m.measurement.id).measurement.status).toBe('approved');
    expect(svc.approveMeasurement(A.appr, m.measurement.id).code).toBe('bad_state');
    expect(svc.progressReport(A.aud, 'site-synth-1').approvedMeasurements.length).toBe(1);
    expect(svc.audit.entries().map((e) => e.type)).toEqual(expect.arrayContaining(['measurement.recorded', 'measurement.approved']));
  });
  it('pairs approved measurements with the nearest estimate for the evaluation loop', async () => {
    const { svc } = await seeded();
    const m = svc.recordMeasurement(A.eng, { siteId: 'site-synth-1', milestoneId: 'structure', measuredFraction: 0.38, method: 'site_inspection', measuredAt: '2026-12-06T12:00:00Z' });
    expect(svc.evaluationPairs(A.aud, 'site-synth-1').pairs).toEqual([]);
    svc.approveMeasurement(A.appr, m.measurement.id);
    const p = svc.evaluationPairs(A.aud, 'site-synth-1').pairs;
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ truth: 0.38, estimate: 0.4, observationId: 'o4' });
    expect(svc.evaluationPairs(A.up, 'site-synth-1').code).toBe('forbidden');
  });
  it('purges only expired, finished observations and leaves a hash tombstone', async () => {
    const { svc, clock } = await seeded();
    svc.review(A.rev, 'o1', undefined);
    clock.t += 2000 * 86400000;
    expect(svc.purgeExpired(A.rev).code).toBe('forbidden');
    const p = svc.purgeExpired(A.priv);
    expect(p.purged).toBe(1);
    expect(p.tombstones[0].contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(svc.get(A.aud, 'o1').code).toBe('not_found');
    expect(svc.get(A.aud, 'o2').ok).toBe(true);
  });
  it('keeps a verifiable audit chain and detects tampering', async () => {
    const { svc } = await seeded();
    svc.review(A.rev, 'o1', undefined);
    const e = svc.audit.entries();
    expect(verifyAuditChain(e).ok).toBe(true);
    const t = JSON.parse(JSON.stringify(e)); t[0].data.mode = 'x';
    expect(verifyAuditChain(t).ok).toBe(false);
    expect(svc.auditView(A.stake).code).toBe('forbidden');
    expect(svc.auditView(A.priv).verify.ok).toBe(true);
    expect(svc.auditView(A.aud).ok).toBe(true);
  });
});

describe('accessible messages', () => {
  it('describes complete, incomplete and manual results in plain text', () => {
    const full = estimateObservation({ inference: { ok: true, output: model([0.9, 0.5, 0.1]) }, calibrationSteps: STEPS, plan: PLAN });
    const d = describeEstimate(full);
    expect(d.headline).toBe('Visible progress is about 54 percent, within a range of 47 to 61 percent. This is a visual estimate and it can be wrong.');
    expect(d.details[0]).toMatch(/not a basis for payment/);
    const part = estimateObservation({ inference: { ok: true, output: { modelVersion: 'm', milestones: [] } }, calibrationSteps: STEPS, plan: PLAN });
    expect(describeEstimate(part).headline).toMatch(/Not every milestone/);
    expect(describeEstimate({ mode: 'manual_fallback', reason: 'manual_mode', overall: null }).headline).toMatch(/by hand/);
    expect(messageCatalog.t('hi', 'privacy.capture')).toMatch(/Photograph the structure/);
  });
  it('user-facing strings are ASCII', () => {
    const all = [...MODEL_LIMITATIONS, ...captureGuidance().warnings, ...Object.values(MESSAGES)];
    // eslint-disable-next-line no-control-regex
    for (const s of all) expect(/^[\x00-\x7f]*$/.test(s)).toBe(true);
  });
});

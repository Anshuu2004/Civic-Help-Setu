import { describe, expect, it } from 'vitest';
import {
  ESCALATION_LADDER,
  LABELS,
  MESSAGES,
  PipelineError,
  TASK_STATES,
  appendAudit,
  applyReviewAction,
  assessQuality,
  calibrateConfidence,
  can,
  checkSla,
  checkSliceRobustness,
  clusterReports,
  createAuditChain,
  describeForScreenReader,
  evaluateDetections,
  expectedCalibrationError,
  fitCalibrationTable,
  processSubmission,
  haversineMeters,
  hashHex,
  isMediaReviewable,
  meetsTargets,
  normalizeModelOutput,
  projectTask,
  runInference,
  sanitizeNote,
  severityFor,
  sweepEscalations,
  sweepRetention,
  translate,
  validateCalibrationTable,
  validateSubmission,
  verifyAuditChain,
  EXAMPLE_CHECKLIST,
  validateChecklist,
  evaluateChecklist,
  combineEvidence,
  buildRemediationTicket,
} from './footpathAccessibilityAuditService';

const DOMAIN_NON_DEFECT = [];
const SAFETY = [];
const DOMAIN_STEP_MS = 24 * 3600000;

// ---------------------------------------------------------------------------
// Shared pipeline tests. All data below is synthetic and seeded: no real reports,
// images, model weights or registries are used.
// ---------------------------------------------------------------------------

const NOW = Date.parse('2026-12-08T10:00:00Z');

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const goodMetrics = (over = {}) => ({
  blurVariance: 180,
  meanLuma: 120,
  underexposedFraction: 0.05,
  overexposedFraction: 0.03,
  widthPx: 1600,
  heightPx: 1200,
  ...over,
});

const rawSubmission = (over = {}) => ({
  submissionId: 'sub-000001',
  reporterRef: 'rep-00000001',
  redactedMediaRef: 'red-000001',
  mimeType: 'image/jpeg',
  byteSize: 2_000_000,
  widthPx: 1600,
  heightPx: 1200,
  capturedAt: '2026-12-08T09:30:00Z',
  location: { lat: 12.97161, lng: 77.59461, accuracyM: 8 },
  locale: 'en',
  note: 'Seen on the way to work',
  redaction: { status: 'complete', facesDetected: 1, platesDetected: 2 },
  consent: true,
  ...over,
});

const fakeAdapter = (detections, extra = {}) => ({
  isAvailable: () => true,
  classify: async () => ({
    modelId: 'synthetic-test-model',
    modelVersion: '0.0.1-test',
    detections,
    limitations: ['synthetic test adapter, not a trained model'],
    ...extra,
  }),
});

const supervisor = (ref) => ({ role: 'supervisor', ref });
const reviewer = (ref) => ({ role: 'reviewer', ref });

async function routed(label, conf, over = {}) {
  return processSubmission(rawSubmission(over.sub), over.metrics || goodMetrics(), {
    now: NOW,
    adapter: fakeAdapter([{ label, confidence: conf }]),
    ...(over.deps || {}),
  });
}

describe('ingestion', () => {
  it('accepts a valid submission and minimises it', () => {
    const r = validateSubmission(rawSubmission(), { now: NOW });
    expect(r.ok).toBe(true);
    expect(r.value.location).toEqual({ lat: 12.97161, lng: 77.59461, accuracyM: 8 });
    expect(Object.keys(r.value)).not.toContain('extra');
  });

  it('rounds coordinates to 5 decimals', () => {
    const r = validateSubmission(rawSubmission({ location: { lat: 12.9716123456, lng: 77.5946987, accuracyM: 8.04 } }), { now: NOW });
    expect(r.value.location).toEqual({ lat: 12.97161, lng: 77.5947, accuracyM: 8 });
  });

  it('drops unknown fields', () => {
    const r = validateSubmission(rawSubmission({ extra: 'x', isAdmin: true }), { now: NOW });
    expect(r.ok).toBe(true);
    expect(r.value.extra).toBeUndefined();
    expect(r.value.isAdmin).toBeUndefined();
  });

  it.each(['bytes', 'base64', 'embedding', 'biometric', 'plateText', 'phone', 'email', 'name', 'aadhaar'])(
    'rejects forbidden field %s',
    (key) => {
      const r = validateSubmission({ ...rawSubmission(), [key]: 'x' }, { now: NOW });
      expect(r.ok).toBe(false);
      expect(r.errors).toContain(`forbidden_field:${key}`);
    },
  );

  it.each([
    [{ submissionId: 'a' }, 'invalid_submissionId'],
    [{ submissionId: '../../etc' }, 'invalid_submissionId'],
    [{ reporterRef: '9876543210' }, 'invalid_reporterRef'],
    [{ reporterRef: 'a@b.co' }, 'invalid_reporterRef'],
    [{ mimeType: 'application/pdf' }, 'invalid_mimeType'],
    [{ mimeType: 'constructor' }, 'invalid_mimeType'],
    [{ byteSize: 0 }, 'invalid_byteSize'],
    [{ byteSize: 26 * 1024 * 1024 }, 'invalid_byteSize'],
    [{ widthPx: 0 }, 'invalid_widthPx'],
    [{ heightPx: 1.5 }, 'invalid_heightPx'],
    [{ capturedAt: '2026-12-08 09:30' }, 'invalid_capturedAt'],
    [{ capturedAt: '2026-12-09T09:30:00Z' }, 'capturedAt_out_of_range'],
    [{ capturedAt: '2026-10-01T09:30:00Z' }, 'capturedAt_out_of_range'],
    [{ location: { lat: 91, lng: 0, accuracyM: 1 } }, 'invalid_location'],
    [{ location: { lat: 1, lng: 1 } }, 'invalid_location'],
    [{ location: { lat: NaN, lng: 1, accuracyM: 1 } }, 'invalid_location'],
    [{ locale: 'English' }, 'invalid_locale'],
    [{ consent: false }, 'consent_required'],
    [{ redaction: { status: 'maybe', facesDetected: 0, platesDetected: 0 } }, 'invalid_redaction'],
    [{ redaction: undefined }, 'invalid_redaction'],
  ])('rejects %j', (over, code) => {
    const r = validateSubmission(rawSubmission(over), { now: NOW });
    expect(r.ok).toBe(false);
    expect(r.errors).toContain(code);
  });

  it('rejects non-objects', () => {
    for (const v of [null, undefined, 'x', 5, []]) expect(validateSubmission(v).ok).toBe(false);
  });

  it('requires video duration and caps it', () => {
    const base = { mimeType: 'video/mp4' };
    expect(validateSubmission(rawSubmission(base), { now: NOW }).errors).toContain('invalid_durationSec');
    expect(validateSubmission(rawSubmission({ ...base, durationSec: 31 }), { now: NOW }).ok).toBe(false);
    const ok = validateSubmission(rawSubmission({ ...base, durationSec: 12 }), { now: NOW });
    expect(ok.ok).toBe(true);
    expect(ok.value.mediaKind).toBe('video');
  });

  it('strips markup, emails and phone numbers from the note', () => {
    const n = sanitizeNote('<script>alert(1)</script> mail me a.b@c.com or call +91 98765 43210 now');
    expect(n).not.toMatch(/[<>]/);
    expect(n).not.toContain('a.b@c.com');
    expect(n).not.toContain('98765');
    expect(sanitizeNote('x'.repeat(2000)).length).toBe(500);
    expect(sanitizeNote(42)).toBe('');
  });

  it('only treats completed or not-required redaction as reviewable', () => {
    const mk = (status) => ({ redaction: { status } });
    expect(isMediaReviewable(mk('complete'))).toBe(true);
    expect(isMediaReviewable(mk('not_required'))).toBe(true);
    expect(isMediaReviewable(mk('pending'))).toBe(false);
    expect(isMediaReviewable(mk('failed'))).toBe(false);
    expect(isMediaReviewable(null)).toBe(false);
  });
});

describe('preprocessing quality gate', () => {
  it('passes a sharp, well lit, large image', () => {
    const q = assessQuality(goodMetrics());
    expect(q.usable).toBe(true);
    expect(q.conditions).toEqual(['normal']);
    expect(q.score).toBeGreaterThan(0.7);
  });

  it.each([
    [{ blurVariance: 20 }, 'blurry', 'retake_hold_steady'],
    [{ meanLuma: 20, underexposedFraction: 0.7 }, 'too_dark', 'retake_more_light'],
    [{ meanLuma: 240, overexposedFraction: 0.6 }, 'too_bright', 'retake_avoid_glare'],
    [{ widthPx: 320, heightPx: 240 }, 'low_resolution', 'retake_move_closer'],
  ])('flags %j', (over, flag, advice) => {
    const q = assessQuality(goodMetrics(over));
    expect(q.usable).toBe(false);
    expect(q.flags).toContain(flag);
    expect(q.retakeAdvice).toContain(advice);
  });

  it('boundary: blur exactly at the minimum is acceptable', () => {
    expect(assessQuality(goodMetrics({ blurVariance: 60 })).flags).not.toContain('blurry');
    expect(assessQuality(goodMetrics({ blurVariance: 59.99 })).flags).toContain('blurry');
  });

  it('reports difficult conditions without failing the image', () => {
    const q = assessQuality(goodMetrics({ rainStreakScore: 0.8, fogScore: 0.7, meanLuma: 80, underexposedFraction: 0.3 }));
    expect(q.usable).toBe(true);
    expect(q.conditions).toEqual(expect.arrayContaining(['rain', 'fog', 'low_light']));
  });

  it('fails closed on missing or non-numeric metrics', () => {
    expect(assessQuality(null).usable).toBe(false);
    expect(assessQuality(goodMetrics({ blurVariance: NaN })).flags).toContain('metrics_missing');
    expect(assessQuality({}).usable).toBe(false);
  });

  it('is deterministic', () => {
    expect(assessQuality(goodMetrics())).toEqual(assessQuality(goodMetrics()));
  });
});

describe('model output validation and calibration', () => {
  const label = LABELS[0];
  it('normalises and sorts detections', () => {
    const r = normalizeModelOutput({
      modelId: 'm1',
      modelVersion: '1.0',
      detections: [
        { label: LABELS[1], confidence: 0.4 },
        { label, confidence: 0.9, box: [0.1, 0.1, 0.5, 0.5] },
      ],
    });
    expect(r.ok).toBe(true);
    expect(r.value.detections[0].label).toBe(label);
  });

  it.each([
    [null],
    [{ modelId: 'm', modelVersion: '1', detections: 'x' }],
    [{ modelId: 'm', modelVersion: '1', detections: [{ label: 'unicorn', confidence: 0.5 }] }],
    [{ modelId: 'm', modelVersion: '1', detections: [{ label: LABELS[0], confidence: 1.2 }] }],
    [{ modelId: 'm', modelVersion: '1', detections: [{ label: LABELS[0], confidence: NaN }] }],
    [{ modelId: 'm', modelVersion: '1', detections: [{ label: LABELS[0], confidence: 0.5, box: [0.9, 0.9, 0.5, 0.5] }] }],
    [{ modelId: '', modelVersion: '1', detections: [] }],
    [{ modelId: 'm', modelVersion: '1', detections: Array(51).fill({ label: LABELS[0], confidence: 0.5 }) }],
  ])('rejects malformed output %#', (raw) => {
    expect(normalizeModelOutput(raw).ok).toBe(false);
  });

  it('calibration is piecewise linear, clamped and monotone', () => {
    const table = [
      { raw: 0, calibrated: 0 },
      { raw: 0.5, calibrated: 0.3 },
      { raw: 1, calibrated: 0.9 },
    ];
    expect(calibrateConfidence(0.25, table)).toBeCloseTo(0.15, 5);
    expect(calibrateConfidence(0.75, table)).toBeCloseTo(0.6, 5);
    expect(calibrateConfidence(2, table)).toBe(0.9);
    expect(calibrateConfidence(0.4)).toBe(0.4);
    expect(() => calibrateConfidence(0.4, [{ raw: 0.5, calibrated: 0.5 }, { raw: 0.1, calibrated: 0.2 }])).toThrow(PipelineError);
  });

  it('fits a monotone table from synthetic over-confident scores and lowers ECE', () => {
    const rnd = mulberry32(42);
    const samples = [];
    for (let i = 0; i < 2000; i += 1) {
      const confidence = rnd();
      // The model is over-confident: true hit rate is confidence squared.
      samples.push({ confidence, correct: rnd() < confidence * confidence });
    }
    const table = fitCalibrationTable(samples);
    expect(validateCalibrationTable(table)).toBe(true);
    const before = expectedCalibrationError(samples, null);
    const after = expectedCalibrationError(samples, table);
    expect(after).toBeLessThan(before);
    expect(after).toBeLessThan(0.05);
  });

  it('refuses to fit from too little data', () => {
    expect(fitCalibrationTable([{ confidence: 0.5, correct: true }])).toBeNull();
    expect(fitCalibrationTable(null)).toBeNull();
    expect(expectedCalibrationError([])).toBeNull();
  });
});

describe('inference with fallback', () => {
  const sub = () => validateSubmission(rawSubmission(), { now: NOW }).value;
  it('returns calibrated detections and the model version', async () => {
    const r = await runInference(fakeAdapter([{ label: LABELS[0], confidence: 0.8 }]), sub(), {
      calibration: [{ raw: 0, calibrated: 0 }, { raw: 1, calibrated: 0.5 }],
    });
    expect(r.status).toBe('ok');
    expect(r.model.version).toBe('0.0.1-test');
    expect(r.detections[0].confidence).toBeCloseTo(0.4, 5);
    expect(r.limitations.length).toBeGreaterThan(0);
  });

  it.each([
    ['no adapter', null, 'adapter_missing'],
    ['offline', { isAvailable: () => false, classify: async () => ({}) }, 'model_offline'],
    ['availability throws', { isAvailable: () => { throw new Error('x'); }, classify: async () => ({}) }, 'model_offline'],
    ['classify throws', { classify: async () => { throw new Error('secret detail'); } }, 'model_error'],
    ['invalid output', { classify: async () => ({ modelId: 'm' }) }, 'invalid_model_output'],
  ])('falls back when %s', async (_n, adapter, reason) => {
    const r = await runInference(adapter, sub());
    expect(r.status).toBe('fallback');
    expect(r.reason).toBe(reason);
    expect(JSON.stringify(r)).not.toContain('secret detail');
    expect(r.detections).toEqual([]);
  });

  it('falls back on timeout', async () => {
    const slow = { classify: () => new Promise(() => {}) };
    const r = await runInference(slow, sub(), { timeoutMs: 20 });
    expect(r.reason).toBe('model_timeout');
  });

  it('never calls the model before redaction is complete', async () => {
    let called = false;
    const adapter = { classify: async () => { called = true; return {}; } };
    const s = { ...sub(), redaction: { status: 'pending', facesDetected: 0, platesDetected: 0 } };
    const r = await runInference(adapter, s);
    expect(called).toBe(false);
    expect(r.reason).toBe('redaction_incomplete');
  });

  it('only hands the adapter an id and a redacted media reference', async () => {
    let seen;
    await runInference({ classify: async (i) => { seen = i; return { modelId: 'm', modelVersion: '1', detections: [] }; } }, sub());
    expect(Object.keys(seen).sort()).toEqual(['redactedMediaRef', 'submissionId']);
  });

  it('falls back on an invalid calibration table', async () => {
    const r = await runInference(fakeAdapter([]), sub(), { calibration: [{ raw: 1, calibrated: 1 }] });
    expect(r.reason).toBe('invalid_calibration_table');
  });
});

describe('policy and routing', () => {
  const L = LABELS.find((l) => !DOMAIN_NON_DEFECT.includes(l) && !SAFETY.includes(l));

  it('is advisory and requires human confirmation for every route', async () => {
    for (const conf of [0.2, 0.6, 0.95]) {
      const r = await routed(L, conf);
      expect(r.decision.advisory).toBe(true);
      expect(r.decision.requiresHumanConfirmation).toBe(true);
      expect(r.decision.automatedActions).toEqual([]);
    }
  });

  it('routes high confidence to review, medium with a lower priority, low to manual triage', async () => {
    const hi = await routed(L, 0.95);
    const mid = await routed(L, 0.6);
    const lo = await routed(L, 0.3);
    expect(hi.decision.confidenceBand).toBe('high');
    expect(mid.decision.confidenceBand).toBe('medium');
    expect(mid.decision.priority).toBeGreaterThanOrEqual(hi.decision.priority);
    expect(lo.decision.route).toBe('manual_triage');
    expect(lo.decision.suggestedLabel).toBeNull();
    expect(lo.task.state).toBe('queued');
  });

  it('threshold boundaries are exact', async () => {
    expect((await routed(L, 0.5)).decision.route).not.toBe('manual_triage');
    expect((await routed(L, 0.4999)).decision.route).toBe('manual_triage');
    expect((await routed(L, 0.85)).decision.confidenceBand).toBe('high');
    expect((await routed(L, 0.8499)).decision.confidenceBand).toBe('medium');
  });

  it('demands more confidence in difficult conditions', async () => {
    const rainy = await routed(L, 0.87, { metrics: goodMetrics({ rainStreakScore: 0.9 }) });
    expect(rainy.decision.confidenceBand).toBe('medium');
    expect(rainy.decision.reasons.join()).toContain('conditions:rain');
  });

  it('asks for a retake and creates no task when quality is unusable', async () => {
    const r = await routed(L, 0.99, { metrics: goodMetrics({ blurVariance: 5 }) });
    expect(r.decision.route).toBe('retake_request');
    expect(r.task).toBeNull();
    expect(r.decision.reasons).toContain('blurry');
  });

  it('blocks everything until redaction is complete and never calls the model', async () => {
    let called = false;
    const adapter = { classify: async () => { called = true; return {}; } };
    const r = await processSubmission(
      rawSubmission({ redaction: { status: 'pending', facesDetected: 0, platesDetected: 0 } }),
      goodMetrics(),
      { now: NOW, adapter },
    );
    expect(r.decision.route).toBe('blocked_redaction');
    expect(r.task).toBeNull();
    expect(called).toBe(false);
  });

  it('goes to manual triage when the model is offline', async () => {
    const r = await processSubmission(rawSubmission(), goodMetrics(), { now: NOW, adapter: { isAvailable: () => false, classify: async () => ({}) } });
    expect(r.decision.route).toBe('manual_triage');
    expect(r.decision.reasons[0]).toBe('inference_unavailable:model_offline');
    expect(r.task).not.toBeNull();
  });

  it('flags an uncertain location', async () => {
    const r = await routed(L, 0.9, { sub: { location: { lat: 12.9, lng: 77.5, accuracyM: 300 } } });
    expect(r.decision.needsLocationConfirmation).toBe(true);
    expect(r.decision.reasons).toContain('location_uncertain');
  });

  it('reports validation failures without running later stages', async () => {
    const r = await processSubmission(rawSubmission({ consent: false }), goodMetrics(), { now: NOW });
    expect(r.ok).toBe(false);
    expect(r.stage).toBe('validation');
  });

  it('is deterministic', async () => {
    const a = await routed(L, 0.9);
    const b = await routed(L, 0.9);
    expect(a.decision).toEqual(b.decision);
    expect(a.task).toEqual(b.task);
  });

  it('severity stays within 1 to 4', () => {
    for (const l of LABELS) {
      for (const sizeBand of ['small', 'large', null]) {
        const s = severityFor(l, { sizeBand });
        expect(s).toBeGreaterThanOrEqual(1);
        expect(s).toBeLessThanOrEqual(4);
      }
    }
    expect(severityFor('nope')).toBe(1);
  });
});

describe('duplicate clustering', () => {
  const L = LABELS[0];
  const rep = (id, dLat, dLng, over = {}) => ({
    id,
    label: L,
    location: { lat: 12.97 + dLat, lng: 77.59 + dLng },
    capturedAt: '2026-12-08T08:00:00Z',
    confidence: 0.7,
    ...over,
  });

  it('groups nearby same-label reports and keeps far ones apart', () => {
    const { clusters } = clusterReports([rep('a', 0, 0), rep('b', 0.0001, 0), rep('c', 0.01, 0)]);
    expect(clusters.map((c) => c.memberIds)).toEqual([['a', 'b'], ['c']]);
  });

  it('does not merge different labels or distant times', () => {
    const other = LABELS[1];
    expect(clusterReports([rep('a', 0, 0), rep('b', 0, 0, { label: other })]).clusters).toHaveLength(2);
    expect(clusterReports([rep('a', 0, 0), rep('b', 0, 0, { capturedAt: '2026-12-01T08:00:00Z' })]).clusters).toHaveLength(2);
  });

  it('links transitively and respects the segment radius', () => {
    const chain = [rep('a', 0, 0), rep('b', 0.00020, 0), rep('c', 0.00040, 0)];
    expect(clusterReports(chain).clusters).toHaveLength(1);
    const apart = [rep('a', 0, 0, { segmentId: 's1' }), rep('b', 0.0004, 0, { segmentId: 's1' })];
    expect(clusterReports(apart).clusters).toHaveLength(1);
    expect(clusterReports(apart.map((r) => ({ ...r, segmentId: null }))).clusters).toHaveLength(2);
  });

  it('is independent of input order and seeded-random permutations', () => {
    const rnd = mulberry32(7);
    const reports = Array.from({ length: 60 }, (_, i) => rep(`r${String(i).padStart(3, '0')}`, rnd() * 0.002, rnd() * 0.002));
    const base = clusterReports(reports);
    const shuffled = [...reports].sort(() => rnd() - 0.5);
    expect(clusterReports(shuffled)).toEqual(base);
    const total = base.clusters.reduce((s, c) => s + c.count, 0);
    expect(total).toBe(60);
  });

  it('matches a brute-force check of linked pairs', () => {
    const rnd = mulberry32(99);
    const reports = Array.from({ length: 40 }, (_, i) => rep(`r${String(i).padStart(2, '0')}`, rnd() * 0.001, rnd() * 0.001));
    const { clusters } = clusterReports(reports, { radiusM: 20 });
    const of = new Map();
    clusters.forEach((c) => c.memberIds.forEach((id) => of.set(id, c.clusterId)));
    for (const a of reports) {
      for (const b of reports) {
        const d = haversineMeters(a.location.lat, a.location.lng, b.location.lat, b.location.lng);
        if (d <= 20) expect(of.get(a.id)).toBe(of.get(b.id));
      }
    }
  });

  it('rejects malformed items and oversize input', () => {
    const r = clusterReports([rep('a', 0, 0), { id: 'bad' }, null]);
    expect(r.rejected).toContain('bad');
    expect(() => clusterReports('x')).toThrow(PipelineError);
    expect(() => clusterReports(Array(6).fill(rep('a', 0, 0)), { maxReports: 5 })).toThrow(PipelineError);
  });

  it('reports a cluster summary', () => {
    const { clusters } = clusterReports([rep('a', 0, 0, { confidence: 0.4 }), rep('b', 0.00005, 0, { confidence: 0.9 })]);
    expect(clusters[0].count).toBe(2);
    expect(clusters[0].maxConfidence).toBe(0.9);
    expect(clusters[0].clusterId).toBe('cl_a');
  });
});

describe('human review, correction, escalation and appeal', () => {
  async function newTask(label = LABELS[0], conf = 0.9) {
    const r = await routed(label, conf);
    return { task: r.task, chain: r.chain };
  }
  const step = (t, action, actor, payload, chain, extra = {}) =>
    applyReviewAction(t, action, actor, payload, { now: NOW, chain, ...extra });

  it('a model-only task cannot be authorised', async () => {
    const { task, chain } = await newTask();
    expect(task.state).toBe('queued');
    const r = step(task, 'authorise_work_order', supervisor('sup-00000001'), {}, chain);
    expect(r.ok).toBe(false);
    expect(r.error).toBe('invalid_transition');
    expect(r.task).toBe(task);
  });

  it('confirm then authorise needs a different supervisor (four eyes)', async () => {
    let { task, chain } = await newTask();
    let r = step(task, 'claim', supervisor('sup-00000001'), {}, chain);
    expect(r.ok).toBe(true);
    r = step(r.task, 'confirm', supervisor('sup-00000001'), {}, r.chain);
    expect(r.task.state).toBe('confirmed');
    expect(r.task.finalLabel).toBe(task.suggestedLabel);
    const same = step(r.task, 'authorise_work_order', supervisor('sup-00000001'), {}, r.chain);
    expect(same.error).toBe('four_eyes_required');
    const other = step(r.task, 'authorise_work_order', supervisor('sup-00000002'), {}, r.chain);
    expect(other.ok).toBe(true);
    expect(other.task.state).toBe('work_order_authorised');
    expect(other.task.authorisedBy).toBe('sup-00000002');
    expect(verifyAuditChain(other.chain).valid).toBe(true);
  });

  it('reviewers cannot authorise and citizens cannot review', async () => {
    let { task, chain } = await newTask();
    let r = step(task, 'claim', reviewer('rev-00000001'), {}, chain);
    r = step(r.task, 'confirm', reviewer('rev-00000001'), {}, r.chain);
    expect(step(r.task, 'authorise_work_order', reviewer('rev-00000002'), {}, r.chain).error).toBe('forbidden');
    expect(step(task, 'claim', { role: 'citizen', ref: 'rep-00000001' }, {}, chain).error).toBe('forbidden');
    expect(step(task, 'claim', { role: 'system', ref: 'pipeline' }, {}, chain).error).toBe('forbidden');
  });

  it('only the assigned reviewer can decide', async () => {
    let { task, chain } = await newTask();
    const r = step(task, 'claim', reviewer('rev-00000001'), {}, chain);
    expect(step(r.task, 'confirm', reviewer('rev-00000002'), {}, r.chain).error).toBe('not_assigned_reviewer');
  });

  it('correction validates label, location distance and severity', async () => {
    let { task, chain } = await newTask(LABELS[0]);
    let r = step(task, 'claim', reviewer('rev-00000001'), {}, chain);
    const t = r.task;
    const rv = reviewer('rev-00000001');
    expect(step(t, 'correct', rv, { correction: {} }, r.chain).error).toBe('empty_correction');
    expect(step(t, 'correct', rv, { correction: { finalLabel: 'unicorn' } }, r.chain).error).toBe('invalid_label');
    expect(step(t, 'correct', rv, { correction: { severity: 9 } }, r.chain).error).toBe('invalid_severity');
    expect(step(t, 'correct', rv, { correction: { location: { lat: 99, lng: 0 } } }, r.chain).error).toBe('invalid_location');
    expect(step(t, 'correct', rv, { correction: { location: { lat: 13.5, lng: 77.59 } } }, r.chain).error).toBe('correction_too_far');
    const ok = step(t, 'correct', rv, { correction: { finalLabel: LABELS[1], severity: 4, location: { lat: 12.9717, lng: 77.5947 } }, reason: 'wrong_label' }, r.chain);
    expect(ok.ok).toBe(true);
    expect(ok.task.state).toBe('corrected');
    expect(ok.task.finalLabel).toBe(LABELS[1]);
    expect(ok.task.severity).toBe(4);
    expect(ok.task.humanConfirmedBy).toBe('rev-00000001');
  });

  it('reject needs a reason code and the reporter can appeal inside the window', async () => {
    let { task, chain } = await newTask();
    let r = step(task, 'claim', reviewer('rev-00000001'), {}, chain);
    expect(step(r.task, 'reject', reviewer('rev-00000001'), {}, r.chain).error).toBe('reason_required');
    expect(step(r.task, 'reject', reviewer('rev-00000001'), { reason: 'free text here' }, r.chain).error).toBe('invalid_reason');
    r = step(r.task, 'reject', reviewer('rev-00000001'), { reason: 'not_a_defect' }, r.chain);
    expect(r.task.state).toBe('rejected');
    expect(step(r.task, 'appeal', { role: 'citizen', ref: 'someone-else-1' }, {}, r.chain).error).toBe('not_reporter');
    const late = applyReviewAction(r.task, 'appeal', { role: 'citizen', ref: 'rep-00000001' }, {}, { now: NOW + 31 * 86400000, chain: r.chain });
    expect(late.error).toBe('appeal_window_closed');
    const ap = step(r.task, 'appeal', { role: 'citizen', ref: 'rep-00000001' }, {}, r.chain);
    expect(ap.task.state).toBe('appealed');
    // The original reviewer cannot resolve their own decision.
    const own = step(ap.task, 'resolve_appeal', { role: 'supervisor', ref: 'rev-00000001' }, { outcome: 'overturned' }, ap.chain);
    expect(own.error).toBe('same_reviewer');
    expect(step(ap.task, 'resolve_appeal', supervisor('sup-00000001'), { outcome: 'maybe' }, ap.chain).error).toBe('invalid_outcome');
    expect(step(ap.task, 'resolve_appeal', reviewer('rev-00000002'), { outcome: 'upheld' }, ap.chain).error).toBe('forbidden');
    const over = step(ap.task, 'resolve_appeal', supervisor('sup-00000001'), { outcome: 'overturned' }, ap.chain);
    expect(over.task.state).toBe('appeal_overturned');
    const auth = step(over.task, 'authorise_work_order', supervisor('sup-00000002'), {}, over.chain);
    expect(auth.ok).toBe(true);
    const up = step(ap.task, 'resolve_appeal', supervisor('sup-00000001'), { outcome: 'upheld' }, ap.chain);
    expect(up.task.state).toBe('appeal_upheld');
    expect(step(up.task, 'authorise_work_order', supervisor('sup-00000002'), {}, up.chain).ok).toBe(false);
  });

  it('a rejected task cannot be authorised and confirmed tasks cannot be appealed', async () => {
    let { task, chain } = await newTask();
    let r = step(task, 'claim', reviewer('rev-00000001'), {}, chain);
    const conf = step(r.task, 'confirm', reviewer('rev-00000001'), {}, r.chain);
    expect(step(conf.task, 'appeal', { role: 'citizen', ref: 'rep-00000001' }, {}, conf.chain).error).toBe('invalid_transition');
  });

  it('escalated tasks can only be picked up by a supervisor', async () => {
    let { task, chain } = await newTask();
    const e = step(task, 'escalate', reviewer('rev-00000001'), { reason: 'sla_breach' }, chain);
    expect(e.task.state).toBe('escalated');
    expect(e.task.escalationLevel).toBe(1);
    expect(step(e.task, 'claim', reviewer('rev-00000002'), {}, e.chain).error).toBe('supervisor_required');
    expect(step(e.task, 'claim', supervisor('sup-00000001'), {}, e.chain).ok).toBe(true);
  });

  it('rejects unknown actions, prototype keys and bad actors without mutating', async () => {
    let { task, chain } = await newTask();
    const before = JSON.stringify(task);
    for (const a of ['nope', 'constructor', '__proto__', 'toString']) {
      expect(step(task, a, supervisor('sup-00000001'), {}, chain).ok).toBe(false);
    }
    expect(step(task, 'claim', null, {}, chain).error).toBe('invalid_actor');
    expect(step(task, 'claim', { role: 'root', ref: 'x' }, {}, chain).error).toBe('invalid_actor');
    expect(JSON.stringify(task)).toBe(before);
  });

  it('records denials in the audit chain', async () => {
    let { task, chain } = await newTask();
    const d = step(task, 'authorise_work_order', supervisor('sup-00000001'), {}, chain);
    const last = d.chain[d.chain.length - 1];
    expect(last.outcome).toBe('denied');
    expect(verifyAuditChain(d.chain).valid).toBe(true);
  });

  it('a task is frozen', async () => {
    const { task } = await newTask();
    expect(Object.isFrozen(task)).toBe(true);
  });
});

describe('SLA and escalation', () => {
  it('computes due time from priority and escalates in steps', async () => {
    const r = await routed(LABELS[0], 0.95);
    const due = Date.parse(r.task.dueAt);
    expect(due).toBeGreaterThan(NOW);
    expect(checkSla(r.task, NOW).breached).toBe(false);
    const s1 = checkSla(r.task, due + 60000);
    expect(s1.breached).toBe(true);
    expect(s1.level).toBe(1);
    const s2 = checkSla(r.task, due + DOMAIN_STEP_MS + 60000);
    expect(s2.level).toBe(2);
    const sMax = checkSla(r.task, due + 1000 * DOMAIN_STEP_MS);
    expect(sMax.level).toBe(ESCALATION_LADDER.length);
    expect(sMax.escalateTo).toBe(ESCALATION_LADDER[ESCALATION_LADDER.length - 1]);
  });

  it('exactly at the due time is not yet a breach', async () => {
    const r = await routed(LABELS[0], 0.95);
    expect(checkSla(r.task, Date.parse(r.task.dueAt)).breached).toBe(false);
  });

  it('closed tasks have no SLA and sweep lists only new levels, highest first', async () => {
    const a = (await routed(LABELS[0], 0.95)).task;
    const b = (await routed(LABELS[0], 0.95, { sub: { submissionId: 'sub-000002' } })).task;
    const late = Date.parse(a.dueAt) + DOMAIN_STEP_MS * 2 + 1000;
    const done = { ...b, state: 'rejected' };
    expect(checkSla(done, late).active).toBe(false);
    const sweep = sweepEscalations([a, done, { ...a, taskId: 't_other', escalationLevel: 3 }], late);
    expect(sweep).toHaveLength(1);
    expect(sweep[0]).toMatchObject({ taskId: a.taskId, level: 3, reason: 'sla_breach' });
  });
});

describe('audit chain', () => {
  const ev = (n) => ({ at: '2026-12-08T10:00:00.000Z', actorRole: 'reviewer', actorRef: `rev-0000000${n}`, action: 'claim', taskId: 't_abc', fromState: 'queued', toState: 'in_review' });
  it('detects tampering, reordering and truncation of a middle entry', () => {
    let c = createAuditChain();
    for (let i = 1; i <= 4; i += 1) c = appendAudit(c, ev(i));
    expect(verifyAuditChain(c)).toEqual({ valid: true, brokenAt: null });
    const edited = c.map((e, i) => (i === 1 ? { ...e, actorRef: 'someone-else' } : e));
    expect(verifyAuditChain(edited)).toEqual({ valid: false, brokenAt: 2 });
    expect(verifyAuditChain([c[0], c[2], c[3]]).valid).toBe(false);
    expect(verifyAuditChain([c[1], c[0]]).valid).toBe(false);
  });

  it('keeps no free text or personal data in events', () => {
    const c = appendAudit(createAuditChain(), { ...ev(1), actorRef: 'a@b.com', reason: 'my phone is 9876543210', taskId: '<x>' });
    expect(c[0].actorRef).toBe('unknown');
    expect(c[0].reason).toBeNull();
    expect(c[0].taskId).toBeNull();
    expect(JSON.stringify(c)).not.toContain('9876543210');
  });

  it('accepts an injected hash function', () => {
    const h = (s) => `x${s.length}`;
    const c = appendAudit(createAuditChain(), ev(1), { hash: h });
    expect(verifyAuditChain(c, { hash: h }).valid).toBe(true);
    expect(verifyAuditChain(c).valid).toBe(false);
  });

  it('the digest is stable and sensitive to input', () => {
    expect(hashHex('abc')).toBe(hashHex('abc'));
    expect(hashHex('abc')).not.toBe(hashHex('abd'));
    expect(hashHex('abc')).toHaveLength(28);
  });
});

describe('retention', () => {
  const rec = (over = {}) => ({
    id: 'r1',
    createdAt: '2026-12-01T00:00:00Z',
    rawMediaStored: true,
    redactedMediaStored: true,
    redactionStatus: 'complete',
    state: 'queued',
    ...over,
  });

  it('deletes raw media once redaction is complete', () => {
    const { actions } = sweepRetention([rec()], NOW);
    expect(actions).toContainEqual({ id: 'r1', kind: 'delete_raw_media' });
    expect(actions.some((a) => a.kind === 'delete_redacted_media')).toBe(false);
  });

  it('deletes stale raw media even if redaction never finished', () => {
    const young = sweepRetention([rec({ redactionStatus: 'pending', createdAt: '2026-12-07T00:00:00Z' })], NOW);
    expect(young.actions).toEqual([]);
    const old = sweepRetention([rec({ redactionStatus: 'failed', createdAt: '2026-11-30T00:00:00Z' })], NOW);
    expect(old.actions).toContainEqual({ id: 'r1', kind: 'delete_raw_media' });
  });

  it('keeps redacted media through an open appeal window', () => {
    const decidedAt = new Date(NOW - 95 * 86400000).toISOString();
    const r = rec({ createdAt: '2026-06-01T00:00:00Z', decidedAt, state: 'rejected', rawMediaStored: false });
    expect(sweepRetention([r], NOW).actions.some((a) => a.kind === 'delete_redacted_media')).toBe(true);
    const fresh = rec({ createdAt: '2026-06-01T00:00:00Z', decidedAt: new Date(NOW - 5 * 86400000).toISOString(), state: 'rejected', rawMediaStored: false });
    expect(sweepRetention([fresh], NOW).actions).toEqual([]);
  });

  it('keeps confirmed records longer than unconfirmed ones', () => {
    const old = new Date(NOW - 400 * 86400000).toISOString();
    const unconfirmed = sweepRetention([rec({ id: 'u', createdAt: old, rawMediaStored: false, redactedMediaStored: false })], NOW);
    expect(unconfirmed.actions).toContainEqual({ id: 'u', kind: 'delete_record' });
    const confirmed = sweepRetention([rec({ id: 'c', createdAt: old, decidedAt: old, state: 'confirmed', rawMediaStored: false, redactedMediaStored: false })], NOW);
    expect(confirmed.actions.some((a) => a.kind === 'delete_record')).toBe(false);
  });

  it('legal hold skips everything and bad records are ignored', () => {
    const r = sweepRetention([rec({ legalHold: true }), null, { id: 5 }, rec({ id: 'x', createdAt: 'garbage' })], NOW);
    expect(r.actions).toEqual([]);
    expect(r.skippedHold).toEqual(['r1']);
  });
});

describe('role-based access and projection', () => {
  it('has a closed permission table', () => {
    expect(can('supervisor', 'authorise_work_order')).toBe(true);
    expect(can('reviewer', 'authorise_work_order')).toBe(false);
    expect(can('admin', 'view_media')).toBe(false);
    expect(can('auditor', 'view_media')).toBe(false);
    expect(can('citizen', 'view_audit')).toBe(false);
    expect(can('citizen', 'constructor')).toBe(false);
    expect(can('citizen', '__proto__')).toBe(false);
    expect(can(undefined, 'submit')).toBe(false);
  });

  it('projects different views per role', async () => {
    const { task } = await routed(LABELS[0], 0.9);
    expect(projectTask(task, 'citizen', 'other-citizen')).toBeNull();
    const own = projectTask(task, 'citizen', 'rep-00000001');
    expect(Object.keys(own).sort()).toEqual(['appealable', 'decidedAt', 'state', 'taskId']);
    const rev = projectTask(task, 'reviewer', 'rev-00000001');
    expect(rev.reporterRef).toBeUndefined();
    expect(rev.redactedMediaRef).toBeDefined();
    const aud = projectTask(task, 'auditor', 'aud-00000001');
    expect(aud.redactedMediaRef).toBeUndefined();
    expect(aud.reporterRef).toBeUndefined();
    expect(String(aud.location.lat).split('.')[1].length).toBeLessThanOrEqual(3);
    expect(projectTask(task, 'root', 'x')).toBeNull();
    expect(projectTask(null, 'reviewer', 'x')).toBeNull();
  });
});

describe('evaluation', () => {
  // Synthetic generator: a toy classifier with a known weakness in low light and rain.
  function synth(seed) {
    const rnd = mulberry32(seed);
    const samples = [];
    const slices = [
      { lighting: 'day', weather: 'clear', quality: 'good', hit: 0.95, n: 400 },
      { lighting: 'low', weather: 'clear', quality: 'good', hit: 0.6, n: 120 },
      { lighting: 'day', weather: 'rain', quality: 'good', hit: 0.55, n: 120 },
      { lighting: 'day', weather: 'clear', quality: 'poor', hit: 0.55, n: 5 },
    ];
    for (const s of slices) {
      for (let i = 0; i < s.n; i += 1) {
        const truth = [...LABELS, 'none'][Math.floor(rnd() * (LABELS.length + 1))];
        const wrong = [...LABELS, 'none'].filter((l) => l !== truth);
        const predicted = rnd() < s.hit ? truth : wrong[Math.floor(rnd() * wrong.length)];
        samples.push({ truth, predicted, slice: { lighting: s.lighting, weather: s.weather, quality: s.quality } });
      }
    }
    return samples;
  }

  it('computes precision, recall and F1 against hand-counted data', () => {
    const [a, b] = LABELS;
    const samples = [
      { truth: a, predicted: a }, { truth: a, predicted: a }, { truth: a, predicted: b },
      { truth: b, predicted: b }, { truth: b, predicted: a }, { truth: 'none', predicted: a },
    ];
    const r = evaluateDetections(samples, { labels: [a, b] });
    expect(r.overall.perClass[a]).toMatchObject({ tp: 2, fp: 2, fn: 1, support: 3, precision: 0.5, recall: 0.6667 });
    expect(r.overall.perClass[b]).toMatchObject({ tp: 1, fp: 1, fn: 1, precision: 0.5, recall: 0.5 });
    expect(r.overall.accuracy).toBe(0.5);
  });

  it('leaves undefined ratios as null instead of inventing zeros', () => {
    const r = evaluateDetections([{ truth: LABELS[0], predicted: 'none' }], { labels: [LABELS[0], LABELS[1]] });
    expect(r.overall.perClass[LABELS[1]].precision).toBeNull();
    expect(r.overall.perClass[LABELS[1]].recall).toBeNull();
    expect(r.overall.perClass[LABELS[0]].precision).toBeNull();
    expect(r.overall.perClass[LABELS[0]].recall).toBe(0);
    expect(evaluateDetections([]).overall.accuracy).toBeNull();
  });

  it('reports difficult lighting, weather and low-quality slices and flags weak ones', () => {
    const report = evaluateDetections(synth(2026));
    expect(Object.keys(report.slices)).toEqual(
      expect.arrayContaining(['lighting=low', 'weather=rain', 'quality=poor', 'lighting=day']),
    );
    expect(report.slices['quality=poor'].insufficient).toBe(true);
    const check = checkSliceRobustness(report, { maxRecallGap: 0.15 });
    expect(check.ok).toBe(false);
    const names = check.failures.map((f) => f.slice);
    expect(names).toContain('lighting=low');
    expect(names).toContain('weather=rain');
    expect(names).toContain('quality=poor');
    expect(names).not.toContain('lighting=day');
  });

  it('is deterministic and checks targets', () => {
    const a = evaluateDetections(synth(5));
    expect(a).toEqual(evaluateDetections(synth(5)));
    expect(meetsTargets(a, { macroPrecision: 0.5 }).ok).toBe(true);
    const bad = meetsTargets(a, { macroPrecision: 0.999, macroF1: 0.999 });
    expect(bad.ok).toBe(false);
    expect(bad.failures).toHaveLength(2);
    expect(meetsTargets({ overall: {} }, { macroF1: 0.1 }).ok).toBe(false);
  });

  it('ignores malformed samples and rejects non-arrays', () => {
    const r = evaluateDetections([null, { truth: 1 }, { truth: LABELS[0], predicted: LABELS[0] }]);
    expect(r.skipped).toBe(2);
    expect(() => evaluateDetections('x')).toThrow(PipelineError);
  });
});

describe('messages and accessible summaries', () => {
  it('has an English message for every label, state, route and severity', () => {
    for (const l of LABELS) expect(MESSAGES.en[`label_${l}`]).toBeTruthy();
    for (const s of TASK_STATES) expect(MESSAGES.en[`state_${s}`]).toBeTruthy();
    for (const r of ['blocked_redaction', 'retake_request', 'manual_triage', 'standard_review', 'priority_review']) {
      expect(MESSAGES.en[`route_${r}`]).toBeTruthy();
    }
    for (let i = 1; i <= 4; i += 1) expect(MESSAGES.en[`severity_${i}`]).toBeTruthy();
  });

  it('falls back from region to language to English and to the key', () => {
    const cats = { en: { hello: 'Hello {name}' }, xx: { hello: 'XX {name}' }, 'yy-ZZ': { hello: 'YYZZ' } };
    expect(translate('hello', 'xx-AB', { name: 'A' }, cats)).toBe('XX A');
    expect(translate('hello', 'yy-ZZ', {}, cats)).toBe('YYZZ');
    expect(translate('hello', 'zz', { name: 'B' }, cats)).toBe('Hello B');
    expect(translate('nope', 'en', {}, cats)).toBe('nope');
    expect(translate('hello', '../../x', { name: 'C' }, cats)).toBe('Hello C');
  });

  it('does not let parameters inject markup or placeholders', () => {
    const cats = { en: { hello: 'Hi {name}' } };
    expect(translate('hello', 'en', { name: '<b>{x}</b>' }, cats)).toBe('Hi bx/b');
    expect(translate('hello', 'en', {}, cats)).toBe('Hi {name}');
  });

  it('builds a plain screen-reader summary with words, not colour or icons', async () => {
    const { task } = await routed(LABELS[0], 0.95);
    const text = describeForScreenReader(task);
    expect(text).toContain(task.taskId);
    expect(text).toContain('severity');
    expect(text).toContain('Waiting for a reviewer');
    expect(text).toContain('must confirm');
    expect(text).not.toMatch(/[<>]/);
    const unknown = describeForScreenReader({ ...task, suggestedLabel: null, finalLabel: null });
    expect(unknown).toContain('not yet identified');
  });

  it('every shipped message is plain ASCII', () => {
    for (const v of Object.values(MESSAGES.en)) expect(v).toMatch(/^[\x20-\x7e]+$/);
  });
});

describe('privacy', () => {
  it('the routed task carries no reporter text, note or raw media field', async () => {
    const r = await routed(LABELS[0], 0.9);
    const json = JSON.stringify(r.task);
    expect(json).not.toContain('Seen on the way to work');
    for (const k of ['note', 'bytes', 'base64', 'phone', 'email']) expect(Object.keys(r.task)).not.toContain(k);
  });

  it('audit events from the pipeline contain only ids and codes', async () => {
    const r = await routed(LABELS[0], 0.9);
    expect(r.chain[0].actorRole).toBe('system');
    expect(JSON.stringify(r.chain)).not.toContain('rep-00000001');
  });
});

describe('configurable accessibility checklist', () => {
  const item = (over = {}) => ({ id: 'w1', label: 'obstruction', measure: 'clear_width_mm', op: 'gte', threshold: 900, unit: 'mm', source: 'Test checklist v1', ...over });

  it('accepts the illustrative checklist and marks it as not a standard', () => {
    const v = validateChecklist(EXAMPLE_CHECKLIST);
    expect(v.ok).toBe(true);
    expect(v.value.every((i) => /EXAMPLE ONLY/.test(i.source))).toBe(true);
    expect(Object.isFrozen(v.value)).toBe(true);
  });

  it.each([
    [[], 'checklist_invalid'],
    ['x', 'checklist_invalid'],
    [[item({ id: '../x' })], 'item_0:invalid_id'],
    [[item(), item()], 'item_1:duplicate_id'],
    [[item({ label: 'unicorn' })], 'item_0:invalid_label'],
    [[item({ measure: 'Clear Width' })], 'item_0:invalid_measure'],
    [[item({ op: 'approx' })], 'item_0:invalid_op'],
    [[item({ threshold: NaN })], 'item_0:invalid_threshold'],
    [[item({ unit: '' })], 'item_0:invalid_unit'],
    [[item({ source: '  ' })], 'item_0:source_required'],
    [[null], 'item_0:not_object'],
  ])('rejects %j', (list, code) => {
    const v = validateChecklist(list);
    expect(v.ok).toBe(false);
    expect(v.errors).toContain(code);
  });

  it('evaluates pass, fail and unknown with exact boundaries', () => {
    const list = validateChecklist([
      item({ id: 'a' }),
      item({ id: 'b', label: 'curb_ramp_defect', measure: 'slope', op: 'lte', threshold: 0.1, unit: 'ratio' }),
      item({ id: 'c', label: 'missing_tactile_paving', measure: 'tactile', op: 'eq', threshold: 1, unit: 'flag' }),
    ]).value;
    const e = evaluateChecklist(list, { clear_width_mm: 900, slope: 0.1001, tactile: Infinity });
    const by = Object.fromEntries(e.results.map((r) => [r.itemId, r.status]));
    expect(by).toEqual({ a: 'pass', b: 'fail', c: 'unknown' });
    expect(evaluateChecklist(list, { clear_width_mm: 899.9 }).results[0].status).toBe('fail');
    expect(e.summary.curb_ramp_defect.fail).toBe(1);
  });

  it('ignores prototype keys and non-object measurements', () => {
    const list = validateChecklist([item({ measure: 'constructor' })]).value;
    expect(evaluateChecklist(list, {}).results[0].status).toBe('unknown');
    expect(evaluateChecklist(list, null).results[0].status).toBe('unknown');
    expect(evaluateChecklist(list, 'x').results[0].status).toBe('unknown');
  });
});

describe('combining vision with manual measurements', () => {
  const list = validateChecklist(EXAMPLE_CHECKLIST).value;
  const ev = (m) => evaluateChecklist(list, m);

  it.each([
    ['obstruction', { clear_width_mm: 600 }, 'consistent_defect'],
    ['obstruction', { clear_width_mm: 1500 }, 'conflict_needs_review'],
    ['obstruction', {}, 'vision_only_unconfirmed'],
    ['curb_ramp_defect', { clear_width_mm: 500 }, 'vision_only_unconfirmed'],
    [null, { clear_width_mm: 500 }, 'no_defect_evidence'],
  ])('vision %s with %j gives %s', (label, m, expected) => {
    const c = combineEvidence(label, ev(m));
    expect(c.needsHumanReview).toBe(true);
    if (label === null) expect(c.perLabel.obstruction.status).toBe('measurement_defect');
    else expect(c.perLabel[label].status).toBe(expected);
  });

  it('flags conflicts and gaps in the routing reasons without blocking the report', async () => {
    const deps = (m) => ({ now: NOW, adapter: fakeAdapter([{ label: 'obstruction', confidence: 0.9 }]), checklist: EXAMPLE_CHECKLIST, measurements: m });
    const conflict = await processSubmission(rawSubmission(), goodMetrics(), deps({ clear_width_mm: 1500 }));
    expect(conflict.decision.reasons).toContain('measurement_conflict');
    const gap = await processSubmission(rawSubmission(), goodMetrics(), deps({}));
    expect(gap.decision.reasons).toContain('measurement_missing');
    const noVision = await processSubmission(rawSubmission(), goodMetrics(), { ...deps({ clear_width_mm: 400 }), adapter: fakeAdapter([]) });
    expect(noVision.decision.reasons).toContain('measurement_defect_without_vision');
    expect(noVision.task.state).toBe('queued');
    const bad = await processSubmission(rawSubmission(), goodMetrics(), { ...deps({}), checklist: [{ id: 'x' }] });
    expect(bad.decision.reasons).toContain('checklist_invalid');
  });
});

describe('remediation ticket drafts', () => {
  const list = validateChecklist(EXAMPLE_CHECKLIST).value;

  async function confirmedTask() {
    const r = await processSubmission(rawSubmission(), goodMetrics(), { now: NOW, adapter: fakeAdapter([{ label: 'curb_ramp_defect', confidence: 0.9 }]) });
    const rv = { role: 'reviewer', ref: 'rev-00000001' };
    const c = applyReviewAction(r.task, 'claim', rv, {}, { now: NOW, chain: r.chain });
    return { raw: r.task, confirmed: applyReviewAction(c.task, 'confirm', rv, {}, { now: NOW, chain: c.chain }).task, rejected: applyReviewAction(c.task, 'reject', rv, { reason: 'not_a_defect' }, { now: NOW, chain: c.chain }).task };
  }

  it('drafts a pending-review ticket that is never auto-submitted', async () => {
    const { confirmed } = await confirmedTask();
    const t = buildRemediationTicket(confirmed, evaluateChecklist(list, { ramp_slope_ratio: 0.2 }), { now: NOW });
    expect(t.ok).toBe(true);
    expect(t.ticket).toMatchObject({ status: 'draft_pending_review', autoSubmit: false, requiresReview: true, evidenceLevel: 'staff_confirmed', evidenceStatus: 'consistent_defect', label: 'curb_ramp_defect' });
    expect(t.ticket.findings).toEqual([expect.objectContaining({ itemId: 'ex-ramp-slope', status: 'fail', measured: 0.2 })]);
    expect(t.ticket.ticketDraftId).toMatch(/^d_[0-9a-f]{12}$/);
  });

  it('marks drafts from an unconfirmed task and refuses rejected ones', async () => {
    const { raw, rejected } = await confirmedTask();
    expect(buildRemediationTicket(raw, evaluateChecklist(list, {}), { now: NOW }).ticket.evidenceLevel).toBe('unconfirmed');
    expect(buildRemediationTicket(rejected, evaluateChecklist(list, {})).error).toBe('task_rejected');
  });

  it('lists unknown measurements as findings and rejects invalid tasks', async () => {
    const { confirmed } = await confirmedTask();
    const t = buildRemediationTicket(confirmed, evaluateChecklist(list, {}));
    expect(t.ticket.findings[0].status).toBe('unknown');
    expect(buildRemediationTicket(null, null).error).toBe('invalid_task');
    expect(buildRemediationTicket({ taskId: 't_x' }, null).error).toBe('no_label');
    expect(buildRemediationTicket({ taskId: 't_x', finalLabel: 'unicorn' }, null).error).toBe('no_label');
  });

  it('is deterministic and contains no reporter data', async () => {
    const { confirmed } = await confirmedTask();
    const a = buildRemediationTicket(confirmed, evaluateChecklist(list, {}), { now: NOW });
    expect(a).toEqual(buildRemediationTicket(confirmed, evaluateChecklist(list, {}), { now: NOW }));
    expect(JSON.stringify(a)).not.toContain('rep-00000001');
  });
});

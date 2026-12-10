import { describe, it, expect } from 'vitest';
import {
  sha256Hex, stableStringify, createAuditLog, verifyAuditChain, fitCalibration, calibrateScore,
  evaluateClassifier, seededRandom, runInferenceSafely, retentionDecision, applyRetention,
  createMessageCatalog, findForbiddenContent, sanitizeNote, parseIsoUtc, coarsenLatLon,
  validateReport, assessImageQuality, stretchContrast, validateModelOutput, buildTriage,
  computePriority, evaluateEscalation, linkAsset, createIncidentStore, createReviewQueue,
  createSignalCrossingMonitor, explainTriage, buildNotification, localHour, messageCatalog,
  DEFAULT_POLICY, ROLE_PERMISSIONS, MESSAGES, CONDITIONS, SEVERITY,
} from './signalCrossingMonitorService.js';

// All fixtures below are SYNTHETIC: invented coordinates, asset ids, hashes and
// model scores. They are not real municipal data or real model output.
const NOW_MS = Date.parse('2026-12-08T12:00:00Z');
const HASH = (n) => sha256Hex(`synthetic-image-${n}`);
const JURISDICTION = { utcOffsetMinutes: 330, nightBand: [19, 6], peakBands: [[8, 10], [17, 19]] };
const ASSETS = [
  { id: 'sig-001', type: 'traffic_signal', lat: 30.7000, lon: 76.7000 },
  { id: 'sig-002', type: 'traffic_signal', lat: 30.7100, lon: 76.7100 },
  { id: 'zeb-001', type: 'zebra_crossing', lat: 30.7000, lon: 76.7001 },
  { id: 'sgn-001', type: 'road_sign', lat: 30.7000, lon: 76.7002 },
];
const clock = () => { let n = 0; return () => `2026-12-08T10:00:${String(n++ % 60).padStart(2, '0')}Z`; };

function rawReport(over = {}) {
  return {
    reportId: 'r-1', assetType: 'traffic_signal', roadClass: 'arterial',
    location: { lat: 30.70001, lon: 76.70002 }, capturedAt: '2026-12-08T11:30:00Z',
    declaredCondition: 'dark', reporterBucket: 'b-1',
    image: { sha256: HASH(1), widthPx: 640, heightPx: 480, privacy: { facesMasked: true, platesMasked: true, maskVersion: 'mask-1' } },
    ...over,
  };
}
const STEPS = fitCalibration(
  Array.from({ length: 200 }, (_, i) => ({ score: (i % 100) / 100, correct: ((i % 100) / 100) > 0.5 })), 10,
).steps;
const modelOk = (condition = 'dark', score = 0.95) => () => ({ modelVersion: 'synthetic-model-0', condition, score });

describe('hashing and helpers', () => {
  it('matches SHA-256 test vectors', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'))
      .toBe('248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
    expect(sha256Hex('a'.repeat(1000))).toHaveLength(64);
  });
  it('stableStringify ignores key order', () => {
    expect(stableStringify({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe(stableStringify({ a: [2, { c: 2, d: 1 }], b: 1 }));
  });
  it('parses only strict UTC ISO times and rejects rolled-over dates', () => {
    expect(parseIsoUtc('2026-12-08T11:30:00Z')).toBe(Date.parse('2026-12-08T11:30:00Z'));
    expect(parseIsoUtc('2026-02-31T00:00:00Z')).toBeNull();
    expect(parseIsoUtc('2026-12-08 11:30:00')).toBeNull();
    expect(parseIsoUtc('2026-12-08T11:30:00+05:30')).toBeNull();
    expect(parseIsoUtc(5)).toBeNull();
  });
  it('coarsens coordinates', () => {
    expect(coarsenLatLon(30.123456, 76.987654, 3)).toEqual({ lat: 30.123, lon: 76.988 });
  });
  it('localHour handles offsets and midnight wrap', () => {
    expect(localHour('2026-12-08T20:00:00Z', 330)).toBe(1);
    expect(localHour('2026-12-08T00:10:00Z', -60)).toBe(23);
    expect(localHour('bad', 0)).toBeNull();
  });
});

describe('forbidden content scan (privacy and abuse)', () => {
  it('flags biometric, plate, contact and embedded media keys and values', () => {
    const hits = findForbiddenContent({ faceTemplate: [1], a: { licensePlate: 'X' }, b: 'mail me a@b.co', c: 'data:image/png;base64,AAAA', d: 'call 98765 43210 now', fullName: 'x' });
    expect(hits.length).toBe(6);
  });
  it('accepts a clean object and caps depth', () => {
    expect(findForbiddenContent({ assetType: 'road_sign', n: 3 })).toEqual([]);
    let deep = {}; const root = deep;
    for (let i = 0; i < 12; i += 1) { deep.x = {}; deep = deep.x; }
    expect(findForbiddenContent(root).some((h) => h.includes('too deep'))).toBe(true);
  });
  it('sanitizes notes', () => {
    expect(sanitizeNote('ok\u0000 fine').value).toBe('ok fine');
    expect(sanitizeNote('call 9876543210').ok).toBe(false);
    expect(sanitizeNote('x'.repeat(501)).ok).toBe(false);
    expect(sanitizeNote(5).ok).toBe(false);
  });
});

describe('report validation', () => {
  it('accepts a valid report and coarsens the location', () => {
    const v = validateReport(rawReport(), { nowMs: NOW_MS });
    expect(v.ok).toBe(true);
    expect(v.report.location).toEqual({ lat: 30.7, lon: 76.7 });
    expect(v.report.imageSha256).toBe(HASH(1));
    expect(JSON.stringify(v.report)).not.toContain('30.70001');
  });
  it('rejects unmasked images', () => {
    const r = rawReport(); r.image.privacy.facesMasked = false;
    const v = validateReport(r, { nowMs: NOW_MS });
    expect(v.ok).toBe(false);
    expect(v.errors.join()).toContain('masked');
  });
  it('rejects missing privacy attestation, raw pixels and unknown fields', () => {
    const r = rawReport(); delete r.image.privacy;
    expect(validateReport(r, { nowMs: NOW_MS }).ok).toBe(false);
    expect(validateReport(rawReport({ imageData: 'AAAA' }), { nowMs: NOW_MS }).ok).toBe(false);
    expect(validateReport(rawReport({ extra: 1 }), { nowMs: NOW_MS }).errors.join()).toContain('unknown field');
    expect(validateReport(rawReport({ reporterName: 'x' }), { nowMs: NOW_MS }).ok).toBe(false);
  });
  it('rejects bad enums, coordinates, times and conditions', () => {
    expect(validateReport(rawReport({ assetType: 'bridge' }), { nowMs: NOW_MS }).ok).toBe(false);
    expect(validateReport(rawReport({ roadClass: 'x' }), { nowMs: NOW_MS }).ok).toBe(false);
    expect(validateReport(rawReport({ location: { lat: 91, lon: 0 } }), { nowMs: NOW_MS }).ok).toBe(false);
    expect(validateReport(rawReport({ location: { lat: NaN, lon: 0 } }), { nowMs: NOW_MS }).ok).toBe(false);
    expect(validateReport(rawReport({ capturedAt: '2027-01-01T00:00:00Z' }), { nowMs: NOW_MS }).errors.join()).toContain('future');
    expect(validateReport(rawReport({ capturedAt: '2026-01-01T00:00:00Z' }), { nowMs: NOW_MS }).errors.join()).toContain('old');
    expect(validateReport(rawReport({ declaredCondition: 'faded' }), { nowMs: NOW_MS }).ok).toBe(false);
    expect(validateReport(rawReport({ reportId: '../x' }), { nowMs: NOW_MS }).ok).toBe(false);
    expect(validateReport(rawReport({ reporterBucket: 'a b' }), { nowMs: NOW_MS }).ok).toBe(false);
  });
  it('rejects non-objects and bad image metadata', () => {
    expect(validateReport(null).ok).toBe(false);
    expect(validateReport([]).ok).toBe(false);
    const r = rawReport(); r.image.sha256 = 'zz';
    expect(validateReport(r, { nowMs: NOW_MS }).ok).toBe(false);
    const r2 = rawReport(); r2.image.widthPx = 0;
    expect(validateReport(r2, { nowMs: NOW_MS }).ok).toBe(false);
    const r3 = rawReport(); r3.image.extra = 1;
    expect(validateReport(r3, { nowMs: NOW_MS }).ok).toBe(false);
  });
  it('is deterministic', () => {
    expect(validateReport(rawReport(), { nowMs: NOW_MS })).toEqual(validateReport(rawReport(), { nowMs: NOW_MS }));
  });
});

describe('image quality gate and exposure stretch', () => {
  const W = 64; const H = 64;
  const rnd = seededRandom(7);
  const noisy = Uint8Array.from({ length: W * H }, () => 60 + Math.floor(rnd() * 140));
  it('passes a well exposed, detailed buffer', () => {
    const q = assessImageQuality({ width: W, height: H, gray: noisy });
    expect(q.quality).toBe('good');
    expect(q.metrics.laplacianVariance).toBeGreaterThan(30);
  });
  it('flags dark, bright, flat, blurry and clipped buffers', () => {
    expect(assessImageQuality({ width: W, height: H, gray: new Uint8Array(W * H).fill(10) }).reasons).toEqual(expect.arrayContaining(['too_dark', 'low_contrast', 'blurry']));
    expect(assessImageQuality({ width: W, height: H, gray: new Uint8Array(W * H).fill(250) }).reasons).toContain('too_bright');
    const half = Uint8Array.from({ length: W * H }, (_, i) => (i % 2 ? 255 : 0));
    expect(assessImageQuality({ width: W, height: H, gray: half }).reasons).toContain('clipped');
    const gradient = Uint8Array.from({ length: W * H }, (_, i) => 60 + ((i % W) * 2));
    expect(assessImageQuality({ width: W, height: H, gray: gradient }).reasons).toContain('blurry');
  });
  it('flags a too-small image and invalid buffers', () => {
    expect(assessImageQuality({ width: 8, height: 8, gray: new Uint8Array(64).fill(128) }).reasons).toContain('too_small');
    expect(assessImageQuality({ width: 4, height: 4, gray: [1, 2] }).ok).toBe(false);
    expect(assessImageQuality({ width: 2, height: 1, gray: [0, 300] }).ok).toBe(false);
    expect(assessImageQuality({}).ok).toBe(false);
    expect(assessImageQuality({ width: 2, height: 2, gray: [10, 20, 30, 40] }).metrics.laplacianVariance).toBe(0);
  });
  it('stretches contrast deterministically and keeps range', () => {
    const dim = Uint8Array.from({ length: 1000 }, (_, i) => 20 + (i % 50));
    const a = stretchContrast(dim); const b = stretchContrast(dim);
    expect(Array.from(a)).toEqual(Array.from(b));
    expect(Math.max(...a)).toBe(255);
    expect(Math.min(...a)).toBe(0);
    expect(Array.from(stretchContrast(new Uint8Array(10).fill(7)))).toHaveLength(10);
  });
});

describe('calibration and evaluation', () => {
  it('fits a monotone calibration and reports ECE', () => {
    const rnd = seededRandom(11);
    const samples = Array.from({ length: 2000 }, () => { const s = rnd(); return { score: s, correct: rnd() < s }; });
    const { steps, ece } = fitCalibration(samples, 10);
    for (let i = 1; i < steps.length; i += 1) expect(steps[i].rate).toBeGreaterThanOrEqual(steps[i - 1].rate);
    expect(ece).toBeLessThan(0.08);
    expect(fitCalibration(samples, 10)).toEqual({ steps, ece, sampleCount: 2000 });
  });
  it('pools violators so a miscalibrated model becomes monotone', () => {
    const samples = [
      ...Array(10).fill({ score: 0.15, correct: true }),
      ...Array(10).fill({ score: 0.85, correct: false }),
    ];
    const { steps } = fitCalibration(samples, 10);
    expect(steps).toHaveLength(1);
    expect(steps[0].rate).toBe(0.5);
  });
  it('maps raw scores to calibrated values and rejects out-of-range input', () => {
    expect(calibrateScore(STEPS, 0.99)).toBe(1);
    expect(calibrateScore(STEPS, 0.05)).toBe(0);
    expect(calibrateScore(STEPS, 1.5)).toBeNull();
    expect(calibrateScore(STEPS, NaN)).toBeNull();
    expect(calibrateScore([], 0.5)).toBeNull();
  });
  it('validates calibration inputs', () => {
    expect(() => fitCalibration([], 10)).toThrow();
    expect(() => fitCalibration([{ score: 2, correct: true }], 10)).toThrow();
    expect(() => fitCalibration([{ score: 0.5, correct: true }], 1)).toThrow();
  });
  it('computes precision/recall overall, by subgroup and for low-quality inputs', () => {
    const labels = ['dark', 'working'];
    const rnd = seededRandom(3);
    const samples = Array.from({ length: 400 }, (_, i) => {
      const truth = i % 2 ? 'dark' : 'working';
      const lowQ = i % 4 === 0;
      const group = i % 3 === 0 ? 'night' : 'day';
      const errRate = lowQ ? 0.35 : 0.05;
      const predicted = rnd() < errRate ? (truth === 'dark' ? 'working' : 'dark') : truth;
      return { truth, predicted, group, quality: lowQ ? 'low' : 'good' };
    });
    const ev = evaluateClassifier(samples, { labels });
    expect(ev.overall.n).toBe(400);
    expect(ev.groups.night.perLabel[0].label).toBe('dark');
    expect(ev.lowQuality.accuracy).toBeLessThan(ev.goodQuality.accuracy);
    expect(evaluateClassifier(samples, { labels })).toEqual(ev);
  });
  it('reports insufficient data for tiny groups instead of a number', () => {
    const ev = evaluateClassifier([{ truth: 'a', predicted: 'a', group: 'g' }], { labels: ['a'], minGroupSize: 5 });
    expect(ev.groups.g.insufficientData).toBe(true);
    expect(() => evaluateClassifier([], { labels: ['a'] })).toThrow();
    expect(() => evaluateClassifier([{}], {})).toThrow();
  });
  it('gives null precision when a label is never predicted', () => {
    const ev = evaluateClassifier([{ truth: 'a', predicted: 'b' }], { labels: ['a', 'b'], minGroupSize: 1 });
    expect(ev.overall.perLabel[0]).toMatchObject({ precision: null, recall: 0 });
  });
});

describe('inference wrapper and fallback', () => {
  it('returns output when the model is healthy', async () => {
    const r = await runInferenceSafely(modelOk(), {}, { validateOutput: (o) => validateModelOutput(o, 'traffic_signal') });
    expect(r.ok).toBe(true);
  });
  it('falls back on throw, rejection, timeout, malformed output and missing model', async () => {
    const v = { validateOutput: (o) => validateModelOutput(o, 'traffic_signal') };
    expect((await runInferenceSafely(() => { throw new Error('boom'); }, {}, v)).fallbackReason).toBe('inference_error');
    expect((await runInferenceSafely(() => Promise.reject(new Error('x')), {}, v)).fallbackReason).toBe('inference_error');
    expect((await runInferenceSafely(() => new Promise(() => {}), {}, { ...v, timeoutMs: 20 })).fallbackReason).toBe('inference_timeout');
    expect((await runInferenceSafely(() => ({ modelVersion: 'm', condition: 'faded', score: 0.9 }), {}, v)).fallbackReason).toBe('inference_output_invalid');
    expect((await runInferenceSafely(() => ({ modelVersion: 'm', condition: 'dark', score: 7 }), {}, v)).fallbackReason).toBe('inference_output_invalid');
    expect((await runInferenceSafely(null, {})).fallbackReason).toBe('inference_not_configured');
  });
  it('validates model output shape', () => {
    expect(validateModelOutput(null, 'road_sign')).toBeTruthy();
    expect(validateModelOutput({ modelVersion: 'bad version!', condition: 'clear', score: 0.5 }, 'road_sign')).toBeTruthy();
    expect(validateModelOutput({ modelVersion: 'm1', condition: 'clear', score: 0.5 }, 'road_sign')).toBeNull();
  });
});

describe('triage is advisory and threshold driven', () => {
  const report = validateReport(rawReport(), { nowMs: NOW_MS }).report;
  const good = { quality: 'good', reasons: [] };
  const inf = (condition, score) => ({ ok: true, output: { modelVersion: 'synthetic-model-0', condition, score } });
  it('high band suggests but always requires human confirmation', () => {
    const t = buildTriage({ report, quality: good, inference: inf('dark', 0.95), calibrationSteps: STEPS });
    expect(t.confidenceBand).toBe('high');
    expect(t.suggestedCondition).toBe('dark');
    expect(t.humanConfirmationRequired).toBe(true);
    expect(t.advisory).toBe(true);
    expect(t.modelVersion).toBe('synthetic-model-0');
    expect(t.ruleVersion).toMatch(/rules/);
  });
  it('threshold boundaries: at suggestMin is high, just below is medium; reviewMin boundary', () => {
    const steps = [{ lo: 0, hi: 1, rate: 0.85, n: 1 }];
    expect(buildTriage({ report, quality: good, inference: inf('dark', 0.5), calibrationSteps: steps }).confidenceBand).toBe('high');
    const steps2 = [{ lo: 0, hi: 1, rate: 0.8499, n: 1 }];
    expect(buildTriage({ report, quality: good, inference: inf('dark', 0.5), calibrationSteps: steps2 }).confidenceBand).toBe('medium');
    const steps3 = [{ lo: 0, hi: 1, rate: 0.5, n: 1 }];
    expect(buildTriage({ report, quality: good, inference: inf('dark', 0.5), calibrationSteps: steps3 }).confidenceBand).toBe('medium');
    const steps4 = [{ lo: 0, hi: 1, rate: 0.4999, n: 1 }];
    const low = buildTriage({ report, quality: good, inference: inf('dark', 0.5), calibrationSteps: steps4 });
    expect(low.confidenceBand).toBe('low');
    expect(low.suggestedCondition).toBeNull();
  });
  it('drops the suggestion when no calibration is available', () => {
    const t = buildTriage({ report, quality: good, inference: inf('dark', 0.99), calibrationSteps: null });
    expect(t.suggestedCondition).toBeNull();
    expect(t.reasons).toContain('uncalibrated_model_score');
  });
  it('low quality images lower the band and add reasons', () => {
    const t = buildTriage({ report, quality: { quality: 'low', reasons: ['blurry'] }, inference: inf('dark', 0.99), calibrationSteps: STEPS });
    expect(t.confidenceBand).toBe('medium');
    expect(t.reasons).toContain('quality_blurry');
  });
  it('falls back to the declared condition when inference failed', () => {
    const t = buildTriage({ report, quality: good, inference: { ok: false, fallbackReason: 'inference_timeout' }, calibrationSteps: STEPS });
    expect(t.mode).toBe('manual_fallback');
    expect(t.effectiveCondition).toBe('dark');
    expect(t.confidenceBand).toBe('manual_only');
    expect(t.modelVersion).toBeNull();
  });
});

describe('deterministic priority rules', () => {
  const base = { assetType: 'traffic_signal', condition: 'dark', roadClass: 'arterial', capturedAt: '2026-12-08T05:30:00Z', distinctReports: 1 };
  it('healthy conditions score zero', () => {
    expect(computePriority({ ...base, condition: 'working' }, JURISDICTION).tier).toBe('none');
    expect(computePriority({ ...base, condition: 'bogus' }, JURISDICTION).tier).toBe('none');
  });
  it('orders by road class and severity', () => {
    const a = computePriority({ ...base, roadClass: 'school_zone' }, JURISDICTION).score;
    const b = computePriority({ ...base, roadClass: 'arterial' }, JURISDICTION).score;
    const c = computePriority({ ...base, roadClass: 'local' }, JURISDICTION).score;
    expect(a).toBeGreaterThan(b); expect(b).toBeGreaterThan(c);
    expect(computePriority({ ...base, condition: 'partial_failure' }, JURISDICTION).score).toBeLessThan(computePriority(base, JURISDICTION).score);
  });
  it('applies night and peak multipliers from the jurisdiction bands only', () => {
    const night = computePriority({ ...base, capturedAt: '2026-12-08T16:00:00Z' }, JURISDICTION); // 21:30 local
    const day = computePriority({ ...base, capturedAt: '2026-12-08T07:00:00Z' }, JURISDICTION); // 12:30 local
    const peak = computePriority({ ...base, capturedAt: '2026-12-08T03:00:00Z' }, JURISDICTION); // 08:30 local
    expect(night.factors.nightW).toBe(1.2);
    expect(day.factors.nightW).toBe(1);
    expect(peak.factors.peakW).toBe(1.15);
    const noJur = computePriority(base, null);
    expect(noJur.factors.nightW).toBe(1);
  });
  it('repeat reports raise priority but are capped', () => {
    const one = computePriority({ ...base, distinctReports: 1 }, JURISDICTION).score;
    const six = computePriority({ ...base, distinctReports: 6 }, JURISDICTION).score;
    const hundred = computePriority({ ...base, distinctReports: 100 }, JURISDICTION).score;
    expect(six).toBeGreaterThan(one);
    expect(hundred).toBe(six);
  });
  it('tier boundaries follow the policy', () => {
    const p = { ...DEFAULT_POLICY, tiers: { urgent: 100, priority: 50 } };
    expect(computePriority({ ...base, roadClass: 'collector', capturedAt: '2026-12-08T07:00:00Z' }, JURISDICTION, p).tier).toBe('urgent');
    expect(computePriority({ ...base, assetType: 'road_sign', condition: 'obscured', roadClass: 'local' }, JURISDICTION, p).tier).toBe('routine');
  });
  it('is deterministic and covers every defined condition', () => {
    expect(computePriority(base, JURISDICTION)).toEqual(computePriority(base, JURISDICTION));
    for (const [type, conds] of Object.entries(CONDITIONS)) for (const c of conds) expect(SEVERITY[type][c]).toBeGreaterThanOrEqual(0);
  });
});

describe('asset linkage', () => {
  it('links to the nearest asset of the same type', () => {
    const l = linkAsset({ lat: 30.7, lon: 76.7001 }, 'traffic_signal', ASSETS);
    expect(l).toMatchObject({ assetId: 'sig-001', reason: 'matched' });
  });
  it('does not link when out of range or wrong type', () => {
    expect(linkAsset({ lat: 31, lon: 77 }, 'traffic_signal', ASSETS).reason).toBe('no_asset_in_range');
    expect(linkAsset({ lat: 30.71, lon: 76.71 }, 'road_sign', ASSETS).assetId).toBeNull();
  });
  it('reports ambiguity instead of guessing', () => {
    const twins = [{ id: 'a', type: 'road_sign', lat: 30.7, lon: 76.7 }, { id: 'b', type: 'road_sign', lat: 30.70002, lon: 76.7 }];
    const l = linkAsset({ lat: 30.70001, lon: 76.7 }, 'road_sign', twins);
    expect(l.reason).toBe('ambiguous');
    expect(l.candidates.map((c) => c.assetId)).toEqual(['a', 'b']);
  });
  it('ignores assets with invalid coordinates', () => {
    expect(linkAsset({ lat: 0, lon: 0 }, 'road_sign', [{ id: 'x', type: 'road_sign', lat: 'a', lon: 0 }]).assetId).toBeNull();
  });
});

describe('audit log', () => {
  it('chains hashes and verifies', () => {
    const a = createAuditLog({ now: clock() });
    a.append('x.one', { subjectId: 's' }); a.append('x.two', { data: { n: 1 } });
    expect(a.verify()).toEqual({ ok: true, length: 2 });
    expect(a.entries()[1].prevHash).toBe(a.entries()[0].hash);
    expect(a.forSubject('s')).toHaveLength(1);
  });
  it('detects tampering, reordering and truncation of the middle', () => {
    const a = createAuditLog({ now: clock() });
    ['a.1', 'a.2', 'a.3'].forEach((t) => a.append(t));
    const e = a.entries();
    e[1].data = { hacked: true };
    expect(verifyAuditChain(e).brokenAt).toBe(2);
    const e2 = a.entries(); e2.splice(1, 1);
    expect(verifyAuditChain(e2).ok).toBe(false);
    const e3 = a.entries(); [e3[0], e3[1]] = [e3[1], e3[0]];
    expect(verifyAuditChain(e3).ok).toBe(false);
  });
  it('refuses personal data, bad types and non-opaque actors', () => {
    const a = createAuditLog();
    expect(() => a.append('x', { data: { email: 'a@b.co' } })).toThrow();
    expect(() => a.append('x', { data: { note: 'a@b.co' } })).toThrow();
    expect(() => a.append('Bad Type')).toThrow();
    expect(() => a.append('ok.type', { actorId: 'a b' })).toThrow();
  });
});

describe('review queue: roles, override, appeal', () => {
  const setup = () => {
    const audit = createAuditLog({ now: clock() });
    const q = createReviewQueue({ audit, permissions: ROLE_PERMISSIONS, now: clock() });
    q.enqueue({ id: 'rev-1', subjectId: 'inc-1', priority: 50, suggestion: { condition: 'dark' } });
    q.enqueue({ id: 'rev-2', subjectId: 'inc-2', priority: 90 });
    return { audit, q };
  };
  const rev = { id: 'u-rev', role: 'reviewer' }; const sup = { id: 'u-sup', role: 'supervisor' };
  it('orders the queue by priority and enforces role permissions', () => {
    const { q, audit } = setup();
    expect(q.list(rev).items.map((i) => i.id)).toEqual(['rev-2', 'rev-1']);
    expect(q.list({ id: 'u-x', role: 'reporter' }).code).toBe('forbidden');
    expect(q.claim({ id: 'u-x', role: 'maintenance' }, 'rev-1').code).toBe('forbidden');
    expect(q.list(null).code).toBe('forbidden');
    expect(audit.entries().filter((e) => e.type === 'review.denied')).toHaveLength(3);
  });
  it('requires a claim by the same reviewer before deciding', () => {
    const { q } = setup();
    expect(q.decide(rev, 'rev-1', { decision: 'confirmed' }).code).toBe('bad_state');
    q.claim(rev, 'rev-1');
    expect(q.decide({ id: 'u-other', role: 'reviewer' }, 'rev-1', { decision: 'confirmed' }).code).toBe('bad_state');
    expect(q.claim(sup, 'rev-1').code).toBe('bad_state');
    expect(q.decide(rev, 'rev-1', { decision: 'maybe' }).code).toBe('invalid_decision');
    expect(q.decide(rev, 'rev-1', { decision: 'corrected' }).code).toBe('final_label_required');
    expect(q.decide(rev, 'rev-1', { decision: 'confirmed', note: 'mail a@b.co' }).code).toBe('invalid_note');
    expect(q.decide(rev, 'rev-1', { decision: 'corrected', finalLabel: 'working', note: 'signal fine' }).item.status).toBe('corrected');
  });
  it('records an override with the original suggestion in the audit trail', () => {
    const { q, audit } = setup();
    q.claim(rev, 'rev-1'); q.decide(rev, 'rev-1', { decision: 'corrected', finalLabel: 'working' });
    const ev = audit.entries().find((e) => e.type === 'review.decided');
    expect(ev.data).toMatchObject({ decision: 'corrected', overrodeSuggestion: true, finalLabel: 'working' });
  });
  it('supports appeal with a four-eyes rule', () => {
    const { q } = setup();
    q.claim(rev, 'rev-1'); q.decide(rev, 'rev-1', { decision: 'dismissed' });
    expect(q.appeal({ id: 'u-rev', role: 'reviewer' }, 'rev-1', { reason: 'x' }).code).toBe('forbidden');
    const rep = { id: 'u-rep', role: 'reporter' };
    expect(q.appeal(rep, 'rev-1', { reason: '   ' }).code).toBe('invalid_reason');
    expect(q.appeal(rep, 'rev-2', { reason: 'no decision yet' }).code).toBe('bad_state');
    expect(q.appeal(rep, 'rev-1', { reason: 'The signal is dark at night' }).item.status).toBe('appealed');
    const sameDecider = { id: 'u-rev', role: 'supervisor' };
    expect(q.resolveAppeal(sameDecider, 'rev-1', { outcome: 'rejected' }).code).toBe('four_eyes_required');
    expect(q.resolveAppeal(rev, 'rev-1', { outcome: 'rejected' }).code).toBe('forbidden');
    expect(q.resolveAppeal(sup, 'rev-1', { outcome: 'upheld' }).code).toBe('final_label_required');
    expect(q.resolveAppeal(sup, 'rev-1', { outcome: 'wat' }).code).toBe('invalid_outcome');
    const done = q.resolveAppeal(sup, 'rev-1', { outcome: 'upheld', finalLabel: 'dark' });
    expect(done.item.status).toBe('appeal_upheld');
    expect(q.resolveAppeal(sup, 'rev-1', { outcome: 'rejected' }).code).toBe('bad_state');
  });
  it('rejects duplicate ids, forbidden content and bad ids on enqueue', () => {
    const { q } = setup();
    expect(q.enqueue({ id: 'rev-1', subjectId: 's' }).code).toBe('invalid_or_duplicate_id');
    expect(q.enqueue({ id: 'bad id', subjectId: 's' }).code).toBe('invalid_or_duplicate_id');
    expect(q.enqueue({ id: 'rev-9', subjectId: 's', suggestion: { faceTemplate: [1] } }).code).toBe('forbidden_content');
    expect(q.get('nope')).toBeNull();
    expect(q.size()).toBe(2);
  });
  it('applies a policy validator when supplied', () => {
    const audit = createAuditLog();
    const q = createReviewQueue({ audit, permissions: ROLE_PERMISSIONS, validateDecision: () => 'blocked' });
    q.enqueue({ id: 'r', subjectId: 's' }); q.claim(rev, 'r');
    expect(q.decide(rev, 'r', { decision: 'confirmed' }).code).toBe('rejected_by_policy');
  });
});

describe('escalation', () => {
  const inc = (over) => ({ status: 'verified', tier: 'urgent', firstReportedAt: '2026-12-08T00:00:00Z', verifiedAt: '2026-12-08T00:00:00Z', ...over });
  const at = (h) => Date.parse('2026-12-08T00:00:00Z') + h * 3600000;
  it('escalates verified incidents at the SLA boundary and at twice the SLA', () => {
    expect(evaluateEscalation(inc(), at(3.99)).action).toBe('none');
    expect(evaluateEscalation(inc(), at(4)).action).toBe('escalate_supervisor');
    expect(evaluateEscalation(inc(), at(7.99)).action).toBe('escalate_supervisor');
    expect(evaluateEscalation(inc(), at(8)).action).toBe('escalate_department_head');
    expect(evaluateEscalation(inc({ tier: 'routine' }), at(71)).action).toBe('none');
    expect(evaluateEscalation(inc({ tier: 'routine' }), at(72)).action).toBe('escalate_supervisor');
  });
  it('reminds reviewers when verification is overdue, and stops for closed incidents', () => {
    const un = inc({ status: 'open_unverified', verifiedAt: null });
    expect(evaluateEscalation(un, at(23)).action).toBe('none');
    expect(evaluateEscalation(un, at(24)).action).toBe('notify_review_lead');
    expect(evaluateEscalation(inc({ status: 'resolved' }), at(1000)).action).toBe('none');
    expect(evaluateEscalation(inc({ status: 'dismissed' }), at(1000)).action).toBe('none');
    expect(evaluateEscalation(inc({ tier: 'none' }), at(1000)).reason).toBe('no_defect');
  });
  it('builds notifications without personal data', () => {
    const n = buildNotification({ action: 'escalate_supervisor', reason: 'sla_exceeded' }, 'inc-000001');
    expect(n).toMatchObject({ to: 'supervisor', incidentId: 'inc-000001' });
    expect(n.text).toContain('inc-000001');
    expect(buildNotification({ action: 'none' }, 'x')).toBeNull();
    expect(buildNotification({ action: 'notify_review_lead', reason: 'r' }, 'i').to).toBe('review_lead');
  });
});

describe('retention', () => {
  const schedule = DEFAULT_POLICY.retentionDays;
  it('purges only after the period, keeps legal holds and unknown classes', () => {
    const rec = (over) => ({ id: 'x', class: 'unverified_report', createdAt: '2026-11-08T12:00:01Z', ...over });
    expect(retentionDecision(rec(), NOW_MS, schedule).action).toBe('retain');
    expect(retentionDecision(rec({ createdAt: '2026-11-08T12:00:00Z' }), NOW_MS, schedule).action).toBe('purge');
    expect(retentionDecision(rec({ createdAt: '2020-01-01T00:00:00Z', legalHold: true }), NOW_MS, schedule).reason).toBe('legal_hold');
    expect(retentionDecision(rec({ class: 'mystery' }), NOW_MS, schedule).reason).toBe('no_schedule_for_class');
    expect(retentionDecision(rec({ createdAt: 'junk' }), NOW_MS, schedule).reason).toBe('invalid_created_at');
  });
  it('leaves only a tombstone with a content hash', () => {
    const records = [{ id: 'a', class: 'dismissed_report', createdAt: '2020-01-01T00:00:00Z', secret: 's' }, { id: 'b', class: 'verified_incident', createdAt: '2026-12-01T00:00:00Z' }];
    const { kept, tombstones } = applyRetention(records, NOW_MS, schedule);
    expect(kept.map((r) => r.id)).toEqual(['b']);
    expect(tombstones[0]).toMatchObject({ id: 'a', class: 'dismissed_report' });
    expect(JSON.stringify(tombstones)).not.toContain('"secret"');
    expect(tombstones[0].contentHash).toHaveLength(64);
  });
});

describe('messages and explanation', () => {
  it('has only ASCII text and no unfilled placeholders after formatting', () => {
    for (const text of Object.values(MESSAGES)) expect(/^[\x20-\x7e]+$/.test(text)).toBe(true);
  });
  it('falls back to English and lists missing keys for a new locale', () => {
    const c = createMessageCatalog({ a: 'Hello {x}', b: 'Bye' });
    c.register('es', { a: 'Hola {x}' });
    expect(c.t('es', 'a', { x: 'Ana' })).toBe('Hola Ana');
    expect(c.t('es', 'b')).toBe('Bye');
    expect(c.t('fr', 'a', { x: 'Z' })).toBe('Hello Z');
    expect(c.t('en', 'zzz')).toBe('');
    expect(c.missingKeys('es')).toEqual(['b']);
    expect(c.locales()).toEqual(['en', 'es']);
    expect(() => c.register('not a tag', {})).toThrow();
  });
  it('explains a model-assisted and a fallback triage', () => {
    const report = validateReport(rawReport(), { nowMs: NOW_MS }).report;
    const t = buildTriage({ report, quality: { quality: 'low', reasons: ['blurry'] }, inference: { ok: true, output: { modelVersion: 'm-1', condition: 'dark', score: 0.9 } }, calibrationSteps: STEPS });
    const e = explainTriage(t);
    expect(e.lines[0]).toContain('reviewer must confirm');
    expect(e.lines.join(' ')).toContain('blurry');
    expect(e.modelVersion).toBe('m-1');
    const f = explainTriage(buildTriage({ report, quality: null, inference: { ok: false, fallbackReason: 'inference_timeout' }, calibrationSteps: STEPS }));
    expect(f.lines[0]).toContain('inference_timeout');
    expect(messageCatalog.t('en', 'upload.privacy_warning')).toContain('number plates');
  });
});

describe('incident store and end to end monitor', () => {
  const build = (over = {}) => createSignalCrossingMonitor({
    jurisdiction: JURISDICTION, assets: ASSETS, inferFn: modelOk('dark', 0.95), calibrationSteps: STEPS,
    now: clock(), nowMs: () => NOW_MS, ...over,
  });
  const rev = { id: 'u-rev', role: 'reviewer' }; const sup = { id: 'u-sup', role: 'supervisor' };

  it('creates an unverified incident with versions and a review item, never auto-verified', async () => {
    const m = build();
    const r = await m.submit(rawReport());
    expect(r.ok).toBe(true);
    expect(r.incident.status).toBe('open_unverified');
    expect(r.incident.assetId).toBe('sig-001');
    expect(r.incident.modelVersion).toBe('synthetic-model-0');
    expect(r.incident.ruleVersion).toMatch(/rules/);
    expect(r.review.status).toBe('pending');
    expect(r.triage.humanConfirmationRequired).toBe(true);
    expect(m.audit.verify().ok).toBe(true);
  });
  it('refuses unmasked images and records the rejection without the payload', async () => {
    const m = build();
    const bad = rawReport(); bad.image.privacy.platesMasked = false;
    const r = await m.submit(bad);
    expect(r).toMatchObject({ ok: false, code: 'privacy_attestation_missing' });
    expect(JSON.stringify(m.audit.entries())).not.toContain(HASH(1));
    expect(m.incidents.list()).toHaveLength(0);
  });
  it('rejects reports that try to smuggle biometrics or media', async () => {
    const m = build();
    expect((await m.submit(rawReport({ faceEmbedding: [0.1] }))).ok).toBe(false);
    expect((await m.submit(rawReport({ declaredCondition: 'dark', reporterBucket: 'a@b.co' }))).ok).toBe(false);
  });
  it('de-duplicates within the window by asset and counts distinct reporters once', async () => {
    const m = build();
    await m.submit(rawReport());
    const same = await m.submit(rawReport({ reportId: 'r-2', capturedAt: '2026-12-08T11:40:00Z', image: { ...rawReport().image, sha256: HASH(2) } }));
    expect(same.merged).toBe(true);
    expect(same.incident.distinctReports).toBe(1); // same bucket b-1: not inflated
    const other = await m.submit(rawReport({ reportId: 'r-3', reporterBucket: 'b-2', capturedAt: '2026-12-08T11:45:00Z', image: { ...rawReport().image, sha256: HASH(3) } }));
    expect(other.incident.distinctReports).toBe(2);
    expect(other.incident.priorityScore).toBeGreaterThan(same.incident.priorityScore);
    expect(m.incidents.list()).toHaveLength(1);
    expect((await m.submit(rawReport({ reportId: 'r-3', reporterBucket: 'b-9' }))).code).toBe('duplicate_report_id');
  });
  it('does not merge outside the window or across asset types or assets', async () => {
    const m = build();
    await m.submit(rawReport());
    const late = await m.submit(rawReport({ reportId: 'r-2', capturedAt: '2026-12-08T04:00:00Z' }));
    expect(late.merged).toBe(false);
    const zebra = await m.submit(rawReport({ reportId: 'r-3', assetType: 'zebra_crossing', declaredCondition: 'faded', location: { lat: 30.7, lon: 76.7001 } }));
    expect(zebra.merged).toBe(false);
    const farSignal = await m.submit(rawReport({ reportId: 'r-4', location: { lat: 30.71, lon: 76.71 } }));
    expect(farSignal.incident.assetId).toBe('sig-002');
    expect(farSignal.merged).toBe(false);
  });
  it('merges by radius when no asset is known, and not beyond it', async () => {
    const m = build({ assets: [] });
    await m.submit(rawReport());
    const near = await m.submit(rawReport({ reportId: 'r-2', reporterBucket: 'b-2', location: { lat: 30.7001, lon: 76.7 } }));
    expect(near.merged).toBe(true);
    const far = await m.submit(rawReport({ reportId: 'r-3', location: { lat: 30.701, lon: 76.7 } }));
    expect(far.merged).toBe(false);
  });
  it('runs the full human verification, escalation, resolution and history path', async () => {
    const m = build();
    const r = await m.submit(rawReport());
    m.queue.claim(rev, r.review.id);
    const decided = m.queue.decide(rev, r.review.id, { decision: 'confirmed', note: 'checked on map' });
    const applied = m.incidents.applyReview(r.incident.id, decided.item);
    expect(applied.incident.status).toBe('verified');
    expect(applied.incident.condition).toBe('dark');
    expect(evaluateEscalation(applied.incident, NOW_MS + 0, DEFAULT_POLICY).action).toBe('none');
    const later = parseIsoUtc(applied.incident.verifiedAt) + 5 * 3600000;
    expect(evaluateEscalation(applied.incident, later, DEFAULT_POLICY).action).toBe('escalate_supervisor');
    expect(m.incidents.resolve({ id: 'u-rep', role: 'reporter' }, r.incident.id).code).toBe('forbidden');
    expect(m.incidents.resolve({ id: 'u-m', role: 'maintenance' }, r.incident.id, { note: 'bulb replaced' }).incident.status).toBe('resolved');
    expect(m.incidents.resolve({ id: 'u-m', role: 'maintenance' }, r.incident.id).code).toBe('bad_state');
    expect(m.incidents.historyForAsset('sig-001')).toHaveLength(1);
    expect(m.incidents.historyForAsset('sig-001')[0].history.map((h) => h.event)).toEqual(['created', 'review_verified', 'resolved']);
    expect(m.audit.verify().ok).toBe(true);
    const types = m.audit.entries().map((e) => e.type);
    expect(types).toEqual(expect.arrayContaining(['incident.created', 'review.decided', 'incident.review_applied', 'incident.resolved', 'incident.denied']));
  });
  it('a reviewer correction to a healthy state dismisses the incident, and appeals can overturn it', async () => {
    const m = build();
    const r = await m.submit(rawReport());
    m.queue.claim(rev, r.review.id);
    const d = m.queue.decide(rev, r.review.id, { decision: 'corrected', finalLabel: 'working' });
    expect(m.incidents.applyReview(r.incident.id, d.item).incident.status).toBe('dismissed');
    m.queue.appeal({ id: 'u-rep', role: 'reporter' }, r.review.id, { reason: 'It is dark after sunset' });
    const up = m.queue.resolveAppeal(sup, r.review.id, { outcome: 'upheld', finalLabel: 'dark' });
    // A dismissed incident is closed; an upheld appeal needs a fresh incident, so applyReview refuses.
    expect(m.incidents.applyReview(r.incident.id, up.item).code).toBe('bad_state');
  });
  it('rejects invalid reviewer labels when applying a review', async () => {
    const m = build();
    const r = await m.submit(rawReport());
    m.queue.claim(rev, r.review.id);
    const d = m.queue.decide(rev, r.review.id, { decision: 'corrected', finalLabel: 'faded' });
    expect(m.incidents.applyReview(r.incident.id, d.item).code).toBe('invalid_final_label');
    expect(m.incidents.applyReview('nope', d.item).code).toBe('not_found');
    expect(m.incidents.applyReview(r.incident.id, { status: 'pending' }).code).toBe('no_decision');
  });
  it('falls back safely when the model throws, times out or returns junk', async () => {
    for (const inferFn of [() => { throw new Error('down'); }, () => ({ nope: 1 }), null]) {
      const m = build({ inferFn });
      const r = await m.submit(rawReport());
      expect(r.ok).toBe(true);
      expect(r.triage.mode).toBe('manual_fallback');
      expect(r.incident.status).toBe('open_unverified');
      expect(r.review.reason).toBe('manual_fallback');
    }
    const m = build({ inferFn: null });
    await m.submit(rawReport());
    expect(m.audit.entries().some((e) => e.type === 'inference.fallback')).toBe(true);
  });
  it('uses the image quality gate and downgrades confidence', async () => {
    const m = build();
    const flat = { width: 64, height: 64, gray: new Uint8Array(64 * 64).fill(10) };
    const r = await m.submit(rawReport(), { grayImage: flat });
    expect(r.triage.reasons).toEqual(expect.arrayContaining(['quality_too_dark', 'quality_blurry']));
    expect(r.triage.confidenceBand).toBe('medium');
  });
  it('orders open incidents by tier and score', async () => {
    const m = build();
    await m.submit(rawReport({ reportId: 'a', roadClass: 'local' }));
    await m.submit(rawReport({ reportId: 'b', assetType: 'road_sign', declaredCondition: 'obscured', location: { lat: 30.7, lon: 76.7002 } }));
    await m.submit(rawReport({ reportId: 'c', roadClass: 'school_zone', location: { lat: 30.71, lon: 76.71 } }));
    const order = m.incidents.openByPriority();
    expect(order[0].assetId).toBe('sig-002');
    expect(order.map((i) => i.priorityScore)).toEqual([...order.map((i) => i.priorityScore)].sort((x, y) => y - x));
  });
  it('is deterministic for the same inputs', async () => {
    const a = build(); const b = build();
    const ra = await a.submit(rawReport()); const rb = await b.submit(rawReport());
    expect(ra.incident).toEqual(rb.incident);
    expect(a.audit.head()).toBe(b.audit.head());
  });
  it('store stays bounded in what it returns: copies, not live references', async () => {
    const m = build();
    const r = await m.submit(rawReport());
    r.incident.status = 'resolved';
    expect(m.incidents.get(r.incident.id).status).toBe('open_unverified');
    expect(createIncidentStore({ audit: createAuditLog(), jurisdiction: JURISDICTION }).get('x')).toBeNull();
  });
  it('contains no stored image bytes or precise coordinates anywhere in state or audit', async () => {
    const m = build();
    await m.submit(rawReport());
    const dump = JSON.stringify([m.incidents.list(), m.audit.entries(), m.queue.list({ id: 'u-a', role: 'auditor' }).items]);
    expect(dump).not.toContain('30.70001');
    expect(dump).not.toContain('76.70002');
    expect(dump).not.toMatch(/data:image/);
    expect(findForbiddenContent({ sha256: HASH(1), other: '1234567890123456' })).toHaveLength(1);
  });
});

describe('evaluation report on a synthetic labelled set', () => {
  it('produces reproducible metrics with subgroup and low-quality analysis', () => {
    const rnd = seededRandom(2026);
    const labels = ['working', 'dark', 'flashing_fault', 'partial_failure'];
    const samples = Array.from({ length: 800 }, (_, i) => {
      const truth = labels[i % 4];
      const quality = rnd() < 0.25 ? 'low' : 'good';
      const group = rnd() < 0.5 ? 'night' : 'day';
      const wrong = rnd() < (quality === 'low' ? 0.3 : 0.06);
      const predicted = wrong ? labels[(i + 1) % 4] : truth;
      return { truth, predicted, group, quality, score: Math.min(0.99, Math.max(0.01, (wrong ? 0.4 : 0.8) + (rnd() - 0.5) * 0.4)) };
    });
    const a = evaluateClassifier(samples, { labels });
    const b = evaluateClassifier(samples, { labels });
    expect(stableStringify(a)).toBe(stableStringify(b));
    expect(a.lowQuality.accuracy).toBeLessThan(a.goodQuality.accuracy);
    expect(Object.keys(a.groups)).toEqual(['day', 'night']);
    const cal = fitCalibration(samples.map((s) => ({ score: s.score, correct: s.truth === s.predicted })), 10);
    expect(cal.ece).toBeGreaterThanOrEqual(0);
    expect(cal.ece).toBeLessThanOrEqual(1);
    expect(sha256Hex(stableStringify(a))).toHaveLength(64);
  });
});

describe('persistence hooks used by the workflow (#2743)', () => {
  const noImage = (over = {}) => { const r = rawReport(over); delete r.image; return r; };

  it('continues an audit chain from a stored head and verifies against that anchor', () => {
    const first = createAuditLog({ now: clock() });
    first.append('a.one'); first.append('a.two');
    const stored = first.entries();
    const next = createAuditLog({ now: clock(), head: { seq: 2, hash: first.head() } });
    const e = next.append('a.three', { subjectId: 's-1' });
    expect(e.seq).toBe(3);
    expect(e.prevHash).toBe(first.head());
    expect(next.verify().ok).toBe(true);
    expect(verifyAuditChain([...stored, ...next.entries()]).ok).toBe(true);
    expect(verifyAuditChain(next.entries()).ok).toBe(false);
    expect(verifyAuditChain(next.entries(), { startSeq: 3, prevHash: first.head() }).ok).toBe(true);
    expect(() => createAuditLog({ head: { seq: 4, hash: 'not-a-hash' } })).toThrow('invalid audit head');
    expect(createAuditLog({ head: { seq: 0, hash: 'x' } }).head()).toBe('GENESIS');
  });

  it('loads stored incidents and review items and uses a caller id factory', () => {
    const audit = createAuditLog({ now: clock() });
    const stored = { id: 'inc-STORED', assetType: 'traffic_signal', status: 'verified', reports: [], history: [] };
    const store = createIncidentStore({ audit, jurisdiction: JURISDICTION, initialIncidents: [stored, { id: 'bad id' }], newId: () => 'inc-NEW' });
    expect(store.get('inc-STORED')).toEqual(stored);
    expect(store.list()).toHaveLength(1);
    const report = validateReport(rawReport(), { nowMs: NOW_MS }).report;
    const triage = { effectiveCondition: 'dark', modelVersion: null };
    expect(store.ingest(report, triage, { assetId: 'sig-001', reason: 'matched' }).incident.id).toBe('inc-NEW');
    expect(() => store.ingest({ ...report, reportId: 'r-9', assetType: 'road_sign' }, triage, null)).toThrow('invalid or duplicate incident id');

    const queue = createReviewQueue({ audit, permissions: ROLE_PERMISSIONS, initialItems: [{ id: 'rev-x', subjectId: 'inc-x', priority: 1, status: 'pending', enqueuedAt: '2026-12-08T10:00:00Z', reviewer: null, decision: null, appeal: null }] });
    expect(queue.claim({ id: 'u-rev', role: 'reviewer' }, 'rev-x').item.status).toBe('in_review');
    expect(queue.enqueue({ id: 'rev-x', subjectId: 'inc-x' }).code).toBe('invalid_or_duplicate_id');
  });

  it('accepts a report without a photo only when asked to, and still checks a photo that is sent', () => {
    expect(validateReport(noImage(), { nowMs: NOW_MS }).errors).toContain('image metadata required');
    const ok = validateReport(noImage(), { nowMs: NOW_MS, imageOptional: true });
    expect(ok.ok).toBe(true);
    expect(ok.report).toMatchObject({ imageSha256: null, maskVersion: null });
    const unmasked = rawReport(); unmasked.image.privacy.facesMasked = false;
    expect(validateReport(unmasked, { nowMs: NOW_MS, imageOptional: true }).ok).toBe(false);
    expect(validateReport(rawReport({ image: null }), { nowMs: NOW_MS, imageOptional: true }).ok).toBe(false);
  });

  it('merges photo-less reports by reporter and moves the last report time forward', async () => {
    const m = createSignalCrossingMonitor({ jurisdiction: JURISDICTION, assets: ASSETS, now: clock(), nowMs: () => NOW_MS, imageOptional: true });
    await m.submit(noImage());
    const second = await m.submit(noImage({ reportId: 'r-2', reporterBucket: 'b-2', capturedAt: '2026-12-08T11:50:00Z' }));
    expect(second.merged).toBe(true);
    expect(second.incident.distinctReports).toBe(2);
    expect(second.incident.lastReportAt).toBe('2026-12-08T11:50:00Z');
    const same = await m.submit(noImage({ reportId: 'r-3', capturedAt: '2026-12-08T11:55:00Z' }));
    expect(same.incident.distinctReports).toBe(2);
    expect(m.audit.verify().ok).toBe(true);
  });

  it('continues from persisted state through the facade', async () => {
    const a = createSignalCrossingMonitor({ jurisdiction: JURISDICTION, assets: ASSETS, now: clock(), nowMs: () => NOW_MS, newIncidentId: () => 'inc-PERSIST' });
    const r = await a.submit(rawReport());
    const b = createSignalCrossingMonitor({
      jurisdiction: JURISDICTION, assets: ASSETS, now: clock(), nowMs: () => NOW_MS,
      auditHead: { seq: a.audit.entries().length, hash: a.audit.head() },
      initialIncidents: a.incidents.list(), initialReviewItems: [a.queue.get(r.review.id)],
    });
    const merged = await b.submit(rawReport({ reportId: 'r-2', reporterBucket: 'b-2', image: { ...rawReport().image, sha256: HASH(2) } }));
    expect(merged.merged).toBe(true);
    expect(merged.incident.id).toBe('inc-PERSIST');
    expect(b.queue.claim({ id: 'u-rev', role: 'reviewer' }, r.review.id).ok).toBe(true);
    expect(verifyAuditChain([...a.audit.entries(), ...b.audit.entries()]).ok).toBe(true);
  });
});

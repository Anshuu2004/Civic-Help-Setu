import { describe, it, expect } from 'vitest';
import {
  sha256Hex, stableStringify, createAuditLog, verifyAuditChain, fitCalibration, calibrateScore,
  evaluateClassifier, seededRandom, runInferenceSafely, retentionDecision, applyRetention,
  findForbiddenContent, sanitizeNote, parseIsoUtc, createReviewQueue, createMessageCatalog,
  validateReport, normalizeExposure, largestBrightBlobFraction, analyzeNightFrame, validateModelOutput,
  buildTriage, localHour, isNightCapture, matchDarkZone, computeOutageTier, evaluateEscalation,
  matchPole, groupOutages, createOutageStore, outageAnalytics, explainTriage, buildNotification,
  createStreetlightOutageService, DEFAULT_POLICY, ROLE_PERMISSIONS, MESSAGES, SCENE_LABELS,
} from './streetlightOutageService.js';

// All fixtures are SYNTHETIC: invented coordinates, pole ids, zones, hashes and scores.
const NOW_MS = Date.parse('2026-12-08T22:00:00Z');
const HASH = (n) => sha256Hex(`synthetic-night-image-${n}`);
const JUR = { utcOffsetMinutes: 330, nightBand: [19, 5] };
const POLES = [
  { id: 'P-001', lat: 30.7000, lon: 76.7000, feeder: 'F1', ward: 'W1', criticalClass: 'none' },
  { id: 'P-002', lat: 30.7004, lon: 76.7000, feeder: 'F1', ward: 'W1', criticalClass: 'junction' },
  { id: 'P-003', lat: 30.7008, lon: 76.7000, feeder: 'F1', ward: 'W1', criticalClass: 'none' },
  { id: 'P-004', lat: 30.7100, lon: 76.7100, feeder: 'F2', ward: 'W2', criticalClass: 'school' },
  { id: 'P-005', lat: 30.7200, lon: 76.7200, feeder: 'F3', ward: 'W3', criticalClass: 'none' },
];
const ZONES = [{ id: 'Z-1', reason: 'synthetic dark-sky park', center: { lat: 30.7200, lon: 76.7200 }, radiusM: 100, activeBand: null }];
const clock = () => { let n = 0; return () => `2026-12-08T21:00:${String(n++ % 60).padStart(2, '0')}Z`; };
const mk = (over = {}) => ({
  reportId: 'r-1', location: { lat: 30.70001, lon: 76.70001 }, capturedAt: '2026-12-08T18:00:00Z', // 23:30 local
  poleCode: 'P-001', declaredState: 'off', reporterBucket: 'b-1',
  image: { sha256: HASH(1), widthPx: 640, heightPx: 480, privacy: { facesMasked: true, platesMasked: true, maskVersion: 'mask-1' } },
  ...over,
});
const STEPS = fitCalibration(Array.from({ length: 200 }, (_, i) => ({ score: (i % 100) / 100, correct: (i % 100) / 100 > 0.5 })), 10).steps;
const model = (label = 'failed', score = 0.95) => () => ({ modelVersion: 'synthetic-night-model-0', label, score });
const build = (over = {}) => createStreetlightOutageService({ jurisdiction: JUR, poles: POLES, zones: ZONES, inferFn: model(), calibrationSteps: STEPS, now: clock(), nowMs: () => NOW_MS, ...over });
const op = { id: 'u-op', role: 'operator' }; const sup = { id: 'u-sup', role: 'supervisor' }; const rep = { id: 'u-rep', role: 'reporter' };

describe('shared primitives', () => {
  it('SHA-256 vectors and stable stringify', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(stableStringify({ b: 1, a: 2 })).toBe(stableStringify({ a: 2, b: 1 }));
  });
  it('strict ISO parsing and local hour wrap', () => {
    expect(parseIsoUtc('2026-02-30T00:00:00Z')).toBeNull();
    expect(parseIsoUtc('2026-12-08T11:30:00Z')).not.toBeNull();
    expect(localHour('2026-12-08T20:00:00Z', 330)).toBe(1);
    expect(localHour('x', 0)).toBeNull();
  });
  it('forbidden-content scan and notes', () => {
    expect(findForbiddenContent({ faceTemplate: 1, a: 'x@y.co', b: 'data:image/png;base64,AA', ok: HASH(1) })).toHaveLength(3);
    expect(findForbiddenContent({ facesMasked: true })).toEqual([]);
    expect(sanitizeNote('call 9876543210').ok).toBe(false);
    expect(sanitizeNote('fine note').value).toBe('fine note');
  });
  it('audit chain detects tampering and refuses personal data', () => {
    const a = createAuditLog({ now: clock() });
    ['a.1', 'a.2', 'a.3'].forEach((t) => a.append(t));
    expect(a.verify().ok).toBe(true);
    const e = a.entries(); e[1].data = { x: 1 };
    expect(verifyAuditChain(e).brokenAt).toBe(2);
    expect(() => a.append('x', { data: { email: 'a@b.co' } })).toThrow();
    expect(() => a.append('x', { actorId: 'a b' })).toThrow();
  });
  it('calibration is monotone and rejects bad input', () => {
    for (let i = 1; i < STEPS.length; i += 1) expect(STEPS[i].rate).toBeGreaterThanOrEqual(STEPS[i - 1].rate);
    expect(calibrateScore(STEPS, 2)).toBeNull();
    expect(() => fitCalibration([], 5)).toThrow();
  });
  it('retention keeps legal holds and unknown classes, leaves tombstones', () => {
    const s = DEFAULT_POLICY.retentionDays;
    const rec = { id: 'x', class: 'dismissed_report', createdAt: '2026-11-08T12:00:00Z' };
    expect(retentionDecision(rec, NOW_MS, s).action).toBe('purge');
    expect(retentionDecision({ ...rec, legalHold: true }, NOW_MS, s).action).toBe('retain');
    expect(retentionDecision({ ...rec, class: 'zzz' }, NOW_MS, s).reason).toBe('no_schedule_for_class');
    const r = applyRetention([{ ...rec, secret: 'q' }], NOW_MS, s);
    expect(JSON.stringify(r.tombstones)).not.toContain('secret');
  });
  it('inference wrapper never throws', async () => {
    const v = { validateOutput: validateModelOutput };
    expect((await runInferenceSafely(() => { throw new Error('x'); }, {}, v)).fallbackReason).toBe('inference_error');
    expect((await runInferenceSafely(() => new Promise(() => {}), {}, { ...v, timeoutMs: 20 })).fallbackReason).toBe('inference_timeout');
    expect((await runInferenceSafely(() => ({ modelVersion: 'm', label: 'nope', score: 0.5 }), {}, v)).fallbackReason).toBe('inference_output_invalid');
    expect((await runInferenceSafely(null, {})).fallbackReason).toBe('inference_not_configured');
    expect((await runInferenceSafely(model(), {}, v)).ok).toBe(true);
  });
  it('message catalog falls back to English', () => {
    const c = createMessageCatalog({ a: 'Hi {x}' }); c.register('es', {});
    expect(c.t('es', 'a', { x: 'N' })).toBe('Hi N');
    expect(c.missingKeys('es')).toEqual(['a']);
    for (const t of Object.values(MESSAGES)) expect(/^[\x20-\x7e]+$/.test(t)).toBe(true);
  });
});

describe('report validation', () => {
  it('accepts a valid report, coarsens location, keeps hash only', () => {
    const v = validateReport(mk(), { nowMs: NOW_MS });
    expect(v.ok).toBe(true);
    expect(v.report.location).toEqual({ lat: 30.7, lon: 76.7 });
    expect(v.report.imageSha256).toBe(HASH(1));
  });
  it('rejects unmasked images, pixels, biometrics, extras, bad enums and times', () => {
    const bad = mk(); bad.image.privacy.facesMasked = false;
    expect(validateReport(bad, { nowMs: NOW_MS }).errors.join()).toContain('masked');
    const noPriv = mk(); delete noPriv.image.privacy;
    expect(validateReport(noPriv, { nowMs: NOW_MS }).ok).toBe(false);
    expect(validateReport(mk({ imageData: 'AAAA' }), { nowMs: NOW_MS }).ok).toBe(false);
    expect(validateReport(mk({ faceEmbedding: [1] }), { nowMs: NOW_MS }).ok).toBe(false);
    expect(validateReport(mk({ extra: 1 }), { nowMs: NOW_MS }).errors.join()).toContain('unknown field');
    expect(validateReport(mk({ declaredState: 'broken' }), { nowMs: NOW_MS }).ok).toBe(false);
    expect(validateReport(mk({ poleCode: '../etc' }), { nowMs: NOW_MS }).ok).toBe(false);
    expect(validateReport(mk({ location: { lat: 100, lon: 0 } }), { nowMs: NOW_MS }).ok).toBe(false);
    expect(validateReport(mk({ capturedAt: '2027-02-01T00:00:00Z' }), { nowMs: NOW_MS }).errors.join()).toContain('future');
    expect(validateReport(mk({ capturedAt: '2026-01-01T00:00:00Z' }), { nowMs: NOW_MS }).errors.join()).toContain('old');
    expect(validateReport(mk({ reporterBucket: 'a@b.co' }), { nowMs: NOW_MS }).ok).toBe(false);
    expect(validateReport(null).ok).toBe(false);
    const r3 = mk(); r3.image.widthPx = 0;
    expect(validateReport(r3, { nowMs: NOW_MS }).ok).toBe(false);
  });
});

describe('night-frame preprocessing', () => {
  const W = 48; const H = 48;
  const rnd = seededRandom(5);
  const dimScene = Uint8Array.from({ length: W * H }, (_, i) => ((i % W) < 24 ? 5 + Math.floor(rnd() * 15) : 30 + Math.floor(rnd() * 25)));
  it('normalizes a dim frame deterministically and brightens the median', () => {
    const a = normalizeExposure(dimScene); const b = normalizeExposure(dimScene);
    expect(Array.from(a.gray)).toEqual(Array.from(b.gray));
    const med = (g) => Array.from(g).sort((x, y) => x - y)[g.length >> 1];
    expect(med(a.gray)).toBeGreaterThan(med(dimScene));
    expect(a.gamma).toBeGreaterThanOrEqual(0.3);
    expect(a.gamma).toBeLessThanOrEqual(3);
    expect(() => normalizeExposure([])).toThrow();
    expect(normalizeExposure(new Uint8Array(100).fill(0)).gray).toHaveLength(100);
  });
  it('finds the largest bright blob, not scattered pixels', () => {
    const g = new Uint8Array(W * H).fill(10);
    for (let y = 5; y < 15; y += 1) for (let x = 5; x < 15; x += 1) g[y * W + x] = 255;
    for (let i = 0; i < W * H; i += 97) g[i] = 255;
    const f = largestBrightBlobFraction(g, W, H);
    expect(f).toBeGreaterThan(100 / (W * H) - 0.001);
    expect(f).toBeLessThan(0.1);
    expect(largestBrightBlobFraction(new Uint8Array(16).fill(0), 4, 4)).toBe(0);
    expect(largestBrightBlobFraction(new Uint8Array(16).fill(255), 4, 4)).toBe(1);
  });
  it('flags underexposed, glare, flat, overexposed and invalid frames', () => {
    expect(analyzeNightFrame({ width: W, height: H, gray: new Uint8Array(W * H).fill(2) }).flags).toEqual(expect.arrayContaining(['underexposed', 'flat']));
    const glare = new Uint8Array(W * H).fill(40);
    for (let y = 0; y < 20; y += 1) for (let x = 0; x < 20; x += 1) glare[y * W + x] = 255;
    expect(analyzeNightFrame({ width: W, height: H, gray: glare }).flags).toContain('glare');
    expect(analyzeNightFrame({ width: W, height: H, gray: new Uint8Array(W * H).fill(200) }).flags).toContain('overexposed');
    const noise = Uint8Array.from({ length: W * H }, () => Math.floor(rnd() * 256));
    expect(analyzeNightFrame({ width: W, height: H, gray: noise }).flags).toContain('noisy');
    expect(analyzeNightFrame({ width: W, height: H, gray: [1] }).ok).toBe(false);
    expect(analyzeNightFrame({ width: 2, height: 1, gray: [0, 999] }).ok).toBe(false);
    expect(analyzeNightFrame({ width: 4, height: 4, gray: new Uint8Array(16).fill(100) }).flags).toContain('too_small');
    expect(analyzeNightFrame({ width: W, height: H, gray: dimScene }).metrics.meanLuma).toBeGreaterThan(0);
  });
});

describe('triage', () => {
  const report = validateReport(mk(), { nowMs: NOW_MS }).report;
  const inf = (label, score) => ({ ok: true, output: { modelVersion: 'm-1', label, score } });
  it('high band suggests but stays advisory', () => {
    const t = buildTriage({ report, frame: { flags: [] }, inference: inf('failed', 0.9), calibrationSteps: STEPS });
    expect(t).toMatchObject({ confidenceBand: 'high', suggestedLabel: 'failed', advisory: true, humanConfirmationRequired: true, modelVersion: 'm-1' });
  });
  it('threshold boundaries', () => {
    const at = (rate) => buildTriage({ report, frame: null, inference: inf('failed', 0.5), calibrationSteps: [{ lo: 0, hi: 1, rate, n: 1 }] });
    expect(at(0.85).confidenceBand).toBe('high');
    expect(at(0.8499).confidenceBand).toBe('medium');
    expect(at(0.5).confidenceBand).toBe('medium');
    expect(at(0.4999)).toMatchObject({ confidenceBand: 'low', suggestedLabel: null });
  });
  it('glare or other frame flags conflict with a failed suggestion and lower the band', () => {
    const t = buildTriage({ report, frame: { flags: ['glare'] }, inference: inf('failed', 0.99), calibrationSteps: STEPS });
    expect(t.reasons).toContain('failed_suggestion_conflicts_with_frame_flags');
    expect(t.confidenceBand).toBe('medium');
    const w = buildTriage({ report, frame: { flags: ['noisy'] }, inference: inf('working', 0.99), calibrationSteps: STEPS });
    expect(w.reasons).not.toContain('failed_suggestion_conflicts_with_frame_flags');
    expect(w.confidenceBand).toBe('medium');
  });
  it('drops the suggestion without calibration and falls back on failure', () => {
    expect(buildTriage({ report, frame: null, inference: inf('failed', 0.99), calibrationSteps: null }).suggestedLabel).toBeNull();
    const f = buildTriage({ report, frame: null, inference: { ok: false, fallbackReason: 'inference_timeout' }, calibrationSteps: STEPS });
    expect(f).toMatchObject({ mode: 'manual_fallback', effectiveLabel: 'failed', confidenceBand: 'manual_only' });
    expect(buildTriage({ report: { ...report, declaredState: 'on' }, frame: null, inference: null, calibrationSteps: STEPS }).effectiveLabel).toBeNull();
  });
  it('validates model output labels', () => {
    for (const l of SCENE_LABELS) expect(validateModelOutput({ modelVersion: 'm', label: l, score: 0.5 })).toBeNull();
    expect(validateModelOutput({ modelVersion: 'm', label: 'x', score: 0.5 })).toBeTruthy();
    expect(validateModelOutput({ modelVersion: 'm', label: 'failed', score: -1 })).toBeTruthy();
    expect(validateModelOutput(null)).toBeTruthy();
  });
});

describe('night band and intentionally dark zones', () => {
  it('detects night with wrap-around band', () => {
    expect(isNightCapture('2026-12-08T18:00:00Z', JUR)).toBe(true); // 23:30
    expect(isNightCapture('2026-12-08T07:00:00Z', JUR)).toBe(false); // 12:30
    expect(isNightCapture('2026-12-08T13:29:00Z', JUR)).toBe(false); // 18:59 local
  });
  it('matches zones by radius and active band, deterministically', () => {
    const at = (loc, iso, zones = ZONES) => matchDarkZone(loc, iso, zones, JUR);
    expect(at({ lat: 30.7200, lon: 76.7200 }, '2026-12-08T18:00:00Z')).toEqual({ zoneId: 'Z-1', reason: 'synthetic dark-sky park' });
    expect(at({ lat: 30.7300, lon: 76.7200 }, '2026-12-08T18:00:00Z')).toBeNull();
    const timed = [{ ...ZONES[0], activeBand: [22, 5] }];
    expect(at({ lat: 30.7200, lon: 76.7200 }, '2026-12-08T18:00:00Z', timed)).not.toBeNull(); // 23:30 local
    expect(at({ lat: 30.7200, lon: 76.7200 }, '2026-12-08T14:00:00Z', timed)).toBeNull(); // 19:30 local
    expect(at({ lat: 30.7200, lon: 76.7200 }, '2026-12-08T18:00:00Z', [{ id: 'bad', center: { lat: 999, lon: 0 }, radiusM: 5 }])).toBeNull();
  });
});

describe('outage tier and escalation rules', () => {
  const hoursAfter = (h) => Date.parse('2026-12-08T00:00:00Z') + h * 3600000;
  const c = (extra) => ({ confirmedAt: '2026-12-08T00:00:00Z', criticalClass: 'none', distinctReports: 1, ...extra });
  it('age boundaries', () => {
    expect(computeOutageTier(c(), hoursAfter(23.99)).tier).toBe('new');
    expect(computeOutageTier(c(), hoursAfter(24)).tier).toBe('priority');
    expect(computeOutageTier(c(), hoursAfter(71.99)).tier).toBe('priority');
    expect(computeOutageTier(c(), hoursAfter(72)).tier).toBe('urgent');
  });
  it('critical locations use shorter thresholds', () => {
    expect(computeOutageTier(c({ criticalClass: 'school' }), hoursAfter(12)).tier).toBe('priority');
    expect(computeOutageTier(c({ criticalClass: 'hospital_access' }), hoursAfter(36)).tier).toBe('urgent');
    expect(computeOutageTier(c({ criticalClass: 'school' }), hoursAfter(11)).tier).toBe('new');
  });
  it('several distinct reporters bump the tier once, capped at urgent', () => {
    expect(computeOutageTier(c({ distinctReports: 3 }), hoursAfter(1)).tier).toBe('priority');
    expect(computeOutageTier(c({ distinctReports: 50 }), hoursAfter(100)).tier).toBe('urgent');
    expect(computeOutageTier(c({ distinctReports: 2 }), hoursAfter(1)).tier).toBe('new');
  });
  it('unconfirmed outages have no tier and never age', () => {
    expect(computeOutageTier({ confirmedAt: null }, hoursAfter(1000)).tier).toBe('unconfirmed');
    expect(computeOutageTier(c({ confirmedAt: 'junk' }), 0).tier).toBe('unconfirmed');
  });
  it('escalation actions', () => {
    const o = (over) => ({ status: 'confirmed', firstReportedAt: '2026-12-08T00:00:00Z', confirmedAt: '2026-12-08T00:00:00Z', criticalClass: 'none', distinctReports: 1, ...over });
    expect(evaluateEscalation(o(), hoursAfter(1)).action).toBe('none');
    expect(evaluateEscalation(o(), hoursAfter(24)).action).toBe('notify_ward_engineer');
    expect(evaluateEscalation(o(), hoursAfter(72)).action).toBe('escalate_supervisor');
    expect(evaluateEscalation(o({ status: 'open_unconfirmed' }), hoursAfter(23)).action).toBe('none');
    expect(evaluateEscalation(o({ status: 'open_unconfirmed' }), hoursAfter(24)).action).toBe('notify_review_lead');
    expect(evaluateEscalation(o({ status: 'resolved' }), hoursAfter(999)).action).toBe('none');
    expect(buildNotification({ action: 'escalate_supervisor', reason: 'r' }, 'out-1')).toMatchObject({ to: 'supervisor', id: 'out-1' });
    expect(buildNotification({ action: 'none' }, 'x')).toBeNull();
  });
});

describe('pole matching and grouping', () => {
  const base = { location: { lat: 30.7, lon: 76.7 }, poleCode: null };
  it('trusts a scanned code only near that pole', () => {
    expect(matchPole({ ...base, poleCode: 'P-001' }, POLES)).toMatchObject({ poleId: 'P-001', reason: 'pole_code' });
    const far = matchPole({ location: { lat: 30.75, lon: 76.75 }, poleCode: 'P-001' }, POLES);
    expect(far.poleId).toBeNull();
    expect(far.reason).toBe('pole_code_mismatch_no_pole_in_range');
  });
  it('falls back to the nearest pole, reports ambiguity and out of range', () => {
    expect(matchPole(base, POLES)).toMatchObject({ poleId: 'P-001', reason: 'nearest' });
    const twins = [{ id: 'A', lat: 30.7, lon: 76.7 }, { id: 'B', lat: 30.70002, lon: 76.7 }];
    expect(matchPole({ location: { lat: 30.70001, lon: 76.7 } }, twins)).toMatchObject({ poleId: null, reason: 'ambiguous' });
    expect(matchPole({ location: { lat: 31, lon: 77 } }, POLES).reason).toBe('no_pole_in_range');
    expect(matchPole(base, [{ id: 'x', lat: 'a', lon: 1 }]).poleId).toBeNull();
  });
  it('groups adjacent failed poles and flags a possible feeder fault', () => {
    const g = groupOutages([{ poleId: 'P-001' }, { poleId: 'P-002' }, { poleId: 'P-003' }, { poleId: 'P-004' }, { poleId: 'nope' }], POLES);
    expect(g[0]).toMatchObject({ size: 3, feeders: ['F1'], possibleFeederFault: true });
    expect(g[1]).toMatchObject({ size: 1, possibleFeederFault: false });
    expect(g).toHaveLength(2);
    expect(groupOutages([{ poleId: 'P-001' }, { poleId: 'P-002' }], POLES)[0].possibleFeederFault).toBe(false);
    expect(groupOutages([], POLES)).toEqual([]);
  });
  it('does not flag a feeder fault across feeders and is order independent', () => {
    const mixed = POLES.map((p) => (p.id === 'P-002' ? { ...p, feeder: 'F9' } : p));
    expect(groupOutages([{ poleId: 'P-001' }, { poleId: 'P-002' }, { poleId: 'P-003' }], mixed)[0].possibleFeederFault).toBe(false);
    const a = groupOutages([{ poleId: 'P-003' }, { poleId: 'P-001' }, { poleId: 'P-002' }], POLES);
    const b = groupOutages([{ poleId: 'P-001' }, { poleId: 'P-002' }, { poleId: 'P-003' }], POLES);
    expect(a).toEqual(b);
  });
});

describe('review queue basics (operator confirmation)', () => {
  it('enforces roles, claim ownership and four-eyes on appeal', () => {
    const audit = createAuditLog({ now: clock() });
    const q = createReviewQueue({ audit, permissions: ROLE_PERMISSIONS, now: clock() });
    q.enqueue({ id: 'r1', subjectId: 'o1', priority: 1 });
    expect(q.claim(rep, 'r1').code).toBe('forbidden');
    q.claim(op, 'r1');
    expect(q.decide({ id: 'u-o2', role: 'operator' }, 'r1', { decision: 'confirmed' }).code).toBe('bad_state');
    expect(q.decide(op, 'r1', { decision: 'corrected' }).code).toBe('final_label_required');
    q.decide(op, 'r1', { decision: 'dismissed' });
    expect(q.appeal(rep, 'r1', { reason: 'The light is out every night' }).item.status).toBe('appealed');
    expect(q.resolveAppeal({ id: 'u-op', role: 'supervisor' }, 'r1', { outcome: 'rejected' }).code).toBe('four_eyes_required');
    expect(q.resolveAppeal(sup, 'r1', { outcome: 'upheld', finalLabel: 'failed' }).item.status).toBe('appeal_upheld');
    expect(audit.verify().ok).toBe(true);
  });
});

describe('end to end service', () => {
  it('creates an unconfirmed outage with versions, a pole match and a review item', async () => {
    const s = build();
    const r = await s.submit(mk());
    expect(r.ok).toBe(true);
    expect(r.night).toBe(true);
    expect(r.outage).toMatchObject({ poleId: 'P-001', ward: 'W1', status: 'open_unconfirmed', modelVersion: 'synthetic-night-model-0' });
    expect(r.outage.ruleVersion).toMatch(/rules/);
    expect(r.review.status).toBe('pending');
    expect(r.explanation.humanConfirmationRequired).toBe(true);
    expect(s.audit.verify().ok).toBe(true);
  });
  it('rejects unmasked images and smuggled data without storing the payload', async () => {
    const s = build();
    const bad = mk(); bad.image.privacy.platesMasked = false;
    expect(await s.submit(bad)).toMatchObject({ ok: false, code: 'privacy_attestation_missing' });
    expect((await s.submit(mk({ faceTemplate: [1] }))).ok).toBe(false);
    expect(JSON.stringify(s.audit.entries())).not.toContain(HASH(1));
    expect(s.store.list()).toHaveLength(0);
  });
  it('flags daytime captures and notes them in the triage', async () => {
    const s = build();
    const r = await s.submit(mk({ capturedAt: '2026-12-08T07:00:00Z' }));
    expect(r.night).toBe(false);
    expect(r.triage.reasons).toContain('capture_outside_night_band');
  });
  it('holds a failed suggestion inside an intentionally dark zone for confirmation', async () => {
    const s = build();
    const r = await s.submit(mk({ poleCode: 'P-005', location: { lat: 30.72, lon: 76.72 } }));
    expect(r.darkZone.zoneId).toBe('Z-1');
    expect(r.outage.label).toBe('intentionally_dark');
    expect(r.review.reason).toBe('dark_zone_check');
    expect(r.explanation.lines.join(' ')).toContain('intentionally dark');
  });
  it('merges repeat reports on one pole, counting each reporter once', async () => {
    const s = build();
    await s.submit(mk());
    const again = await s.submit(mk({ reportId: 'r-2', image: { ...mk().image, sha256: HASH(2) } }));
    expect(again.merged).toBe(true);
    expect(again.outage.distinctReports).toBe(1);
    const other = await s.submit(mk({ reportId: 'r-3', reporterBucket: 'b-2', image: { ...mk().image, sha256: HASH(3) } }));
    expect(other.outage.distinctReports).toBe(2);
    expect((await s.submit(mk({ reportId: 'r-3', reporterBucket: 'b-9' }))).code).toBe('duplicate_report_id');
    expect(s.store.list()).toHaveLength(1);
  });
  it('does not merge outside the window or across poles', async () => {
    const s = build();
    await s.submit(mk());
    expect((await s.submit(mk({ reportId: 'r-2', capturedAt: '2026-12-07T18:00:00Z' }))).merged).toBe(false);
    expect((await s.submit(mk({ reportId: 'r-3', poleCode: 'P-004', location: { lat: 30.71, lon: 76.71 } }))).merged).toBe(false);
  });
  it('merges unmatched reports by proximity only', async () => {
    const s = build({ poles: [] });
    await s.submit(mk({ poleCode: undefined }));
    expect((await s.submit(mk({ reportId: 'r-2', poleCode: undefined, reporterBucket: 'b-2' }))).merged).toBe(true);
    expect((await s.submit(mk({ reportId: 'r-3', poleCode: undefined, location: { lat: 30.71, lon: 76.7 } }))).merged).toBe(false);
  });
  it('runs confirmation, tiering, escalation, resolution and analytics', async () => {
    const s = build();
    const r = await s.submit(mk({ poleCode: 'P-002', location: { lat: 30.7004, lon: 76.7 } }));
    s.queue.claim(op, r.review.id);
    const d = s.queue.decide(op, r.review.id, { decision: 'confirmed', note: 'verified on map' });
    const applied = s.store.applyReview(r.outage.id, d.item);
    expect(applied.outage.status).toBe('confirmed');
    expect(applied.outage.criticalClass).toBe('junction');
    const t = parseIsoUtc(applied.outage.confirmedAt);
    expect(evaluateEscalation(applied.outage, t + 11 * 3600000).action).toBe('none');
    expect(evaluateEscalation(applied.outage, t + 12 * 3600000).action).toBe('notify_ward_engineer');
    expect(s.store.resolve(rep, r.outage.id).code).toBe('forbidden');
    expect(s.store.resolve(op, r.outage.id, { note: 'lamp replaced' }).outage.status).toBe('resolved');
    expect(s.store.resolve(op, r.outage.id).code).toBe('bad_state');
    expect(s.store.historyForPole('P-002')).toHaveLength(1);
    const a = outageAnalytics(s.store.list(), NOW_MS);
    expect(a.byStatus.resolved).toBe(1);
    expect(a.wards.W1).toBe('<3');
    expect(s.audit.verify().ok).toBe(true);
  });
  it('operator can override a wrong pole match, with audit', async () => {
    const s = build();
    const r = await s.submit(mk());
    expect(s.store.overridePole(rep, r.outage.id, 'P-003').code).toBe('forbidden');
    expect(s.store.overridePole(op, r.outage.id, 'P-999').code).toBe('unknown_pole');
    expect(s.store.overridePole(op, 'nope', 'P-003').code).toBe('not_found');
    const o = s.store.overridePole(op, r.outage.id, 'P-003');
    expect(o.outage).toMatchObject({ poleId: 'P-003', poleMatch: 'operator_override' });
    expect(s.audit.entries().some((e) => e.type === 'outage.pole_override')).toBe(true);
  });
  it('a corrected non-failure label dismisses the outage; invalid labels are refused', async () => {
    const s = build();
    const r = await s.submit(mk());
    s.queue.claim(op, r.review.id);
    const d = s.queue.decide(op, r.review.id, { decision: 'corrected', finalLabel: 'glare_artifact' });
    expect(s.store.applyReview(r.outage.id, d.item).outage).toMatchObject({ status: 'dismissed', label: 'glare_artifact' });
    const r2 = await s.submit(mk({ reportId: 'r-9', poleCode: 'P-004', location: { lat: 30.71, lon: 76.71 } }));
    s.queue.claim(op, r2.review.id);
    const d2 = s.queue.decide(op, r2.review.id, { decision: 'corrected', finalLabel: 'banana' });
    expect(s.store.applyReview(r2.outage.id, d2.item).code).toBe('invalid_final_label');
    expect(s.store.applyReview('nope', d2.item).code).toBe('not_found');
    expect(s.store.applyReview(r2.outage.id, { decision: null }).code).toBe('no_decision');
  });
  it('falls back to manual review when the model fails', async () => {
    for (const inferFn of [() => { throw new Error('down'); }, () => ({ bad: 1 }), null]) {
      const s = build({ inferFn });
      const r = await s.submit(mk());
      expect(r.triage.mode).toBe('manual_fallback');
      expect(r.review.reason).toBe('manual_fallback');
      expect(r.outage.status).toBe('open_unconfirmed');
    }
  });
  it('uses frame analysis: glare lowers confidence and is explained', async () => {
    const s = build();
    const g = new Uint8Array(48 * 48).fill(40);
    for (let y = 0; y < 20; y += 1) for (let x = 0; x < 20; x += 1) g[y * 48 + x] = 255;
    const r = await s.submit(mk(), { grayImage: { width: 48, height: 48, gray: g } });
    expect(r.triage.reasons).toContain('frame_glare');
    expect(r.triage.confidenceBand).toBe('medium');
    expect(r.explanation.lines.join(' ')).toContain('glare');
  });
  it('is deterministic and leaks no precise coordinates, hashes in audit or media', async () => {
    const a = build(); const b = build();
    const ra = await a.submit(mk()); const rb = await b.submit(mk());
    expect(ra.outage).toEqual(rb.outage);
    expect(a.audit.head()).toBe(b.audit.head());
    const dump = JSON.stringify([a.store.list(), a.audit.entries()]);
    expect(dump).not.toContain('30.70001');
    expect(dump).not.toMatch(/data:image/);
    expect(JSON.stringify(a.audit.entries())).not.toContain(HASH(1));
  });
  it('store returns copies', async () => {
    const s = build();
    const r = await s.submit(mk());
    r.outage.status = 'resolved';
    expect(s.store.get(r.outage.id).status).toBe('open_unconfirmed');
    expect(createOutageStore({ audit: createAuditLog(), poles: [], jurisdiction: JUR }).get('x')).toBeNull();
  });
});

describe('analytics', () => {
  const o = (id, ward, status, over = {}) => ({ id, ward, status, firstReportedAt: '2026-12-07T00:00:00Z', confirmedAt: '2026-12-07T02:00:00Z', resolvedAt: '2026-12-07T10:00:00Z', ...over });
  it('suppresses small wards, reports medians and open age', () => {
    const list = [o('1', 'W1', 'resolved'), o('2', 'W1', 'confirmed'), o('3', 'W1', 'confirmed'), o('4', 'W2', 'confirmed'), o('5', null, 'dismissed', { confirmedAt: null })];
    const a = outageAnalytics(list, Date.parse('2026-12-08T02:00:00Z'));
    expect(a.wards).toEqual({ W1: 3, W2: '<3' });
    expect(a.medianHoursToConfirm).toBe(2);
    expect(a.medianHoursToResolve).toBe(8);
    expect(a.meanOpenAgeHours).toBe(24);
    expect(a.byStatus).toEqual({ resolved: 1, confirmed: 3, dismissed: 1 });
    expect(a.total).toBe(5);
  });
  it('handles empty input', () => {
    const a = outageAnalytics([], NOW_MS);
    expect(a).toMatchObject({ total: 0, medianHoursToConfirm: null, meanOpenAgeHours: null });
  });
  it('contains no field about residents or crime', () => {
    expect(JSON.stringify(outageAnalytics([o('1', 'W1', 'confirmed')], NOW_MS))).not.toMatch(/crime|resident|safety/i);
  });
});

describe('night-scene evaluation harness', () => {
  it('reports reproducible per-scene, subgroup and low-quality metrics on synthetic data', () => {
    const rnd = seededRandom(24);
    const labels = SCENE_LABELS;
    const samples = Array.from({ length: 1000 }, (_, i) => {
      const truth = labels[i % labels.length];
      const quality = rnd() < 0.3 ? 'low' : 'good';
      const group = ['lit_street', 'park_edge', 'glare_prone'][i % 3];
      const wrong = rnd() < (quality === 'low' ? 0.35 : 0.08);
      return { truth, predicted: wrong ? labels[(i + 1) % labels.length] : truth, group, quality };
    });
    const a = evaluateClassifier(samples, { labels });
    expect(stableStringify(a)).toBe(stableStringify(evaluateClassifier(samples, { labels })));
    expect(a.lowQuality.accuracy).toBeLessThan(a.goodQuality.accuracy);
    expect(Object.keys(a.groups)).toEqual(['glare_prone', 'lit_street', 'park_edge']);
    expect(a.overall.perLabel.map((p) => p.label)).toEqual(labels);
    expect(explainTriage(buildTriage({ report: { declaredState: 'off' }, frame: null, inference: null, calibrationSteps: null })).lines[0]).toContain('operator');
  });
});

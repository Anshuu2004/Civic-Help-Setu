import { describe, it, expect } from 'vitest';
import {
  sha256Hex, stableStringify, createAuditLog, verifyAuditChain, fitCalibration, calibrateScore,
  evaluateClassifier, seededRandom, runInferenceSafely, retentionDecision, applyRetention,
  findForbiddenContent, sanitizeNote, createMessageCatalog, haversineM,
  validateReport, validateModelOutput, summarizeUncertainty, seasonalAssessability, seasonalValidation,
  activeAlerts, matchTree, computeUrgency, evaluateEscalation, createTreeCaseService, explainTriage,
  createTreeReportingService, DEFAULT_POLICY, ROLE_PERMISSIONS, MESSAGES, CLASSES, ACTIONS, RECOMMENDATIONS,
  createReviewQueue,
} from './treeHealthReportingService.js';

// All fixtures are SYNTHETIC: invented tree ids, species, alerts, hashes and model probabilities.
const NOW_MS = Date.parse('2026-12-08T12:00:00Z');
const HASH = (n) => sha256Hex(`synthetic-tree-photo-${n}`);
const TREES = [
  { id: 'T-1', lat: 30.7000, lon: 76.7000, species: 'sp_oak', ward: 'W1', protected: false },
  { id: 'T-2', lat: 30.7010, lon: 76.7000, species: 'sp_pine', ward: 'W1', protected: true },
  { id: 'T-3', lat: 30.7100, lon: 76.7100, species: 'sp_oak', ward: 'W2', protected: false },
];
const SPECIES = { sp_oak: { canopy: 'deciduous' }, sp_pine: { canopy: 'evergreen' } };
const JUR = { leafOffMonths: [12, 1, 2] };
const ALERTS = [{ id: 'al-1', type: 'wind', severity: 'warning', startsAt: '2026-12-08T06:00:00Z', endsAt: '2026-12-08T18:00:00Z', wards: ['W1'] }];
const STEPS = fitCalibration(Array.from({ length: 200 }, (_, i) => ({ score: (i % 100) / 100, correct: (i % 100) / 100 > 0.4 })), 10).steps;
const clock = () => { let n = 0; return () => `2026-12-08T11:00:${String(n++ % 60).padStart(2, '0')}Z`; };
const mk = (n, over = {}) => ({
  reportId: `r-${n}`, location: { lat: 30.70001, lon: 76.70001 }, capturedAt: '2026-12-08T09:00:00Z', declaredIssue: 'hanging_branch',
  exposure: 'road', treeCode: 'T-1', reporterBucket: `b-${n}`,
  image: { sha256: HASH(n), widthPx: 800, heightPx: 600, privacy: { facesMasked: true, platesMasked: true, maskVersion: 'mask-1' } },
  ...over,
});
const probs = (top, p = 0.9) => { const rest = (1 - p) / (CLASSES.length - 1); return Object.fromEntries(CLASSES.map((c) => [c, c === top ? p : rest])); };
const model = (top = 'hanging_branch', p = 0.9) => () => ({ modelVersion: 'synthetic-tree-model-0', probs: probs(top, p) });
const build = (over = {}) => createTreeReportingService({ trees: TREES, alerts: ALERTS, species: SPECIES, jurisdiction: JUR, inferFn: model(), calibrationSteps: STEPS, now: clock(), nowMs: () => NOW_MS, ...over });
const arb = { id: 'u-arb', role: 'arborist' }; const arb2 = { id: 'u-arb2', role: 'arborist' };
const sup = { id: 'u-sup', role: 'supervisor' }; const sup2 = { id: 'u-sup2', role: 'supervisor' };
const rep = { id: 'u-rep', role: 'reporter' }; const rev = { id: 'u-rev', role: 'reviewer' };

describe('shared primitives', () => {
  it('SHA-256, stable stringify, forbidden scan, notes', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(stableStringify({ b: 1, a: 2 })).toBe(stableStringify({ a: 2, b: 1 }));
    expect(findForbiddenContent({ faceTemplate: 1, a: 'x@y.co', n: 'data:image/png;base64,AA', h: HASH(1) })).toHaveLength(3);
    expect(sanitizeNote('call 9876543210').ok).toBe(false);
    for (const t of Object.values(MESSAGES)) expect(/^[\x20-\x7e]+$/.test(t)).toBe(true);
  });
  it('audit chain, retention, wrapper, catalog, calibration, eval', async () => {
    const a = createAuditLog({ now: clock() }); ['a.1', 'a.2', 'a.3'].forEach((t) => a.append(t));
    const e = a.entries(); e.splice(1, 1);
    expect(verifyAuditChain(e).ok).toBe(false);
    expect(() => a.append('x', { data: { phone: '1' } })).toThrow();
    const s = DEFAULT_POLICY.retentionDays;
    expect(retentionDecision({ id: 'x', class: 'unreviewed_report', createdAt: '2026-11-08T12:00:00Z' }, NOW_MS, s).action).toBe('purge');
    expect(retentionDecision({ id: 'x', class: 'assessed_case', createdAt: '2026-11-08T12:00:00Z' }, NOW_MS, s).action).toBe('retain');
    expect(applyRetention([{ id: 'x', class: 'dismissed_report', createdAt: '2020-01-01T00:00:00Z' }], NOW_MS, s).tombstones).toHaveLength(1);
    expect((await runInferenceSafely(() => new Promise(() => {}), {}, { timeoutMs: 15 })).fallbackReason).toBe('inference_timeout');
    expect(createMessageCatalog({ a: 'x' }).missingKeys('es')).toEqual(['a']);
    expect(calibrateScore(STEPS, 0.99)).toBe(1);
    expect(evaluateClassifier([{ truth: 'a', predicted: 'a' }], { labels: ['a'], minGroupSize: 1 }).overall.accuracy).toBe(1);
    expect(seededRandom(3)()).toBe(seededRandom(3)());
  });
});

describe('report validation', () => {
  const v = (r) => validateReport(r, { nowMs: NOW_MS });
  it('accepts valid reports and coarsens location', () => {
    const r = v(mk(1));
    expect(r.ok).toBe(true);
    expect(r.report.location).toEqual({ lat: 30.7, lon: 76.7 });
    expect(r.report.imageSha256).toBe(HASH(1));
  });
  it('rejects unmasked, pixels, biometrics, extras, bad enums and times', () => {
    const bad = mk(1); bad.image.privacy.platesMasked = false;
    expect(v(bad).errors.join()).toContain('masked');
    expect(v(mk(1, { imageData: 'x' })).ok).toBe(false);
    expect(v(mk(1, { faceEmbedding: [1] })).ok).toBe(false);
    expect(v(mk(1, { extra: 1 })).errors.join()).toContain('unknown field');
    expect(v(mk(1, { exposure: 'sky' })).ok).toBe(false);
    expect(v(mk(1, { declaredIssue: 'tree_removed' })).ok).toBe(false);
    expect(v(mk(1, { treeCode: '../x' })).ok).toBe(false);
    expect(v(mk(1, { location: { lat: 91, lon: 0 } })).ok).toBe(false);
    expect(v(mk(1, { capturedAt: '2026-12-09T00:00:00Z' })).errors.join()).toContain('future');
    expect(v(mk(1, { capturedAt: '2026-11-01T00:00:00Z' })).errors.join()).toContain('old');
    expect(v(mk(1, { reporterBucket: 'a@b.co' })).ok).toBe(false);
    expect(v(null).ok).toBe(false);
    const noPriv = mk(1); delete noPriv.image.privacy;
    expect(v(noPriv).ok).toBe(false);
  });
});

describe('classification contract and uncertainty display', () => {
  it('validates distributions', () => {
    expect(validateModelOutput({ modelVersion: 'm', probs: probs('no_issue') })).toBeNull();
    expect(validateModelOutput({ modelVersion: 'm', probs: { no_issue: 0.5 } })).toBeTruthy();
    expect(validateModelOutput({ modelVersion: 'm', probs: { mystery: 1 } })).toBeTruthy();
    expect(validateModelOutput({ modelVersion: 'm', probs: { no_issue: 1.5 } })).toBeTruthy();
    expect(validateModelOutput({ modelVersion: 'm' })).toBeTruthy();
    expect(validateModelOutput(null)).toBeTruthy();
  });
  it('confident, calibrated predictions give a class and a probability band', () => {
    const u = summarizeUncertainty(probs('hanging_branch', 0.92), { calibrationSteps: STEPS });
    expect(u).toMatchObject({ topClass: 'hanging_branch', abstain: false, reasons: [] });
    expect(u.probabilityBand.high - u.probabilityBand.low).toBeCloseTo(0.1, 6);
    expect(u.entropy).toBeLessThan(0.8);
    expect(u.top).toHaveLength(3);
  });
  it('abstains on high entropy, small margin, low confidence and missing calibration', () => {
    const uniform = Object.fromEntries(CLASSES.map((c) => [c, 1 / CLASSES.length]));
    const a = summarizeUncertainty(uniform, { calibrationSteps: STEPS });
    expect(a).toMatchObject({ topClass: null, abstain: true });
    expect(a.reasons).toEqual(expect.arrayContaining(['high_entropy', 'small_margin']));
    const close = { ...Object.fromEntries(CLASSES.map((c) => [c, 0])), hanging_branch: 0.5, trunk_damage: 0.45, no_issue: 0.05 };
    expect(summarizeUncertainty(close, { calibrationSteps: STEPS }).reasons).toContain('small_margin');
    expect(summarizeUncertainty(probs('hanging_branch', 0.9), { calibrationSteps: null }).reasons).toContain('uncalibrated_model_score');
    const lowSteps = [{ lo: 0, hi: 1, rate: 0.3, n: 1 }];
    expect(summarizeUncertainty(probs('hanging_branch', 0.9), { calibrationSteps: lowSteps }).reasons).toContain('confidence_below_review_threshold');
  });
  it('margin boundary at the policy minimum', () => {
    const mk2 = (m) => ({ ...Object.fromEntries(CLASSES.map((c) => [c, 0])), hanging_branch: 0.5 + m / 2, trunk_damage: 0.5 - m / 2 });
    expect(summarizeUncertainty(mk2(0.15), { calibrationSteps: STEPS }).reasons).not.toContain('small_margin');
    expect(summarizeUncertainty(mk2(0.14), { calibrationSteps: STEPS }).reasons).toContain('small_margin');
  });
});

describe('seasonal gate and validation', () => {
  it('deciduous and unknown species are not assessable in leaf-off months, evergreens are', () => {
    expect(seasonalAssessability('2026-12-08T09:00:00Z', SPECIES.sp_oak, JUR).assessable).toBe(false);
    expect(seasonalAssessability('2026-12-08T09:00:00Z', null, JUR).assessable).toBe(false);
    expect(seasonalAssessability('2026-12-08T09:00:00Z', SPECIES.sp_pine, JUR).assessable).toBe(true);
    expect(seasonalAssessability('2026-07-08T09:00:00Z', SPECIES.sp_oak, JUR).assessable).toBe(true);
    expect(seasonalAssessability('2026-12-31T23:59:59Z', SPECIES.sp_oak, JUR).month).toBe(12);
    expect(seasonalAssessability('2027-01-01T00:00:00Z', SPECIES.sp_oak, JUR).assessable).toBe(false);
    expect(seasonalAssessability('junk', SPECIES.sp_oak, JUR).reason).toBe('invalid_time');
    expect(seasonalAssessability('2026-12-08T09:00:00Z', SPECIES.sp_oak, {}).assessable).toBe(true);
  });
  it('flags seasons with poor accuracy and reports canopy-stress precision per season', () => {
    const rnd = seededRandom(27);
    const samples = Array.from({ length: 600 }, (_, i) => {
      const season = ['monsoon', 'winter', 'summer'][i % 3];
      const truth = CLASSES[i % CLASSES.length];
      const wrongRate = season === 'winter' ? 0.45 : 0.08;
      const predicted = rnd() < wrongRate ? (truth === 'canopy_stress' ? 'no_issue' : 'canopy_stress') : truth;
      return { truth, predicted, season, quality: i % 7 === 0 ? 'low' : 'good' };
    });
    const r = seasonalValidation(samples);
    expect(r.flaggedSeasons).toEqual(['winter']);
    expect(r.canopyStressBySeason.winter.canopyStressPrecision).toBeLessThan(r.canopyStressBySeason.summer.canopyStressPrecision);
    expect(stableStringify(seasonalValidation(samples))).toBe(stableStringify(r));
    expect(r.lowQuality.n).toBeGreaterThan(0);
    const tiny = seasonalValidation([{ truth: 'no_issue', predicted: 'no_issue', season: 'x' }]);
    expect(tiny.groups.x.insufficientData).toBe(true);
    expect(tiny.flaggedSeasons).toEqual([]);
    expect(tiny.canopyStressBySeason.x.canopyStressPrecision).toBeNull();
  });
});

describe('weather, registry and urgency rules', () => {
  it('active alerts respect time window (end exclusive) and ward', () => {
    const at = (iso, ward = 'W1') => activeAlerts(ALERTS, ward, Date.parse(iso)).length;
    expect(at('2026-12-08T05:59:59Z')).toBe(0);
    expect(at('2026-12-08T06:00:00Z')).toBe(1);
    expect(at('2026-12-08T17:59:59Z')).toBe(1);
    expect(at('2026-12-08T18:00:00Z')).toBe(0);
    expect(at('2026-12-08T09:00:00Z', 'W2')).toBe(0);
    expect(activeAlerts([{ id: 'x', severity: 'catastrophe', startsAt: '2026-12-08T00:00:00Z', endsAt: '2026-12-09T00:00:00Z' }], 'W1', NOW_MS)).toEqual([]);
    expect(activeAlerts([{ id: 'x', severity: 'watch', startsAt: 'bad', endsAt: 'bad' }], 'W1', NOW_MS)).toEqual([]);
    expect(activeAlerts(null, 'W1', NOW_MS)).toEqual([]);
  });
  it('matches trees by code, nearest, ambiguity and range', () => {
    const base = { location: { lat: 30.7, lon: 76.7 }, treeCode: null };
    expect(matchTree({ ...base, treeCode: 'T-1' }, TREES)).toMatchObject({ treeId: 'T-1', reason: 'tree_code' });
    expect(matchTree({ location: { lat: 30.75, lon: 76.75 }, treeCode: 'T-1' }, TREES).treeId).toBeNull();
    expect(matchTree(base, TREES)).toMatchObject({ treeId: 'T-1', reason: 'nearest' });
    expect(matchTree({ location: { lat: 31, lon: 77 } }, TREES).reason).toBe('no_tree_in_range');
    const twins = [{ id: 'A', lat: 30.7, lon: 76.7 }, { id: 'B', lat: 30.70001, lon: 76.7 }];
    expect(matchTree({ location: { lat: 30.700005, lon: 76.7 } }, twins).reason).toBe('ambiguous');
    expect(matchTree(base, [{ id: 'x', lat: 'a', lon: 1 }]).treeId).toBeNull();
  });
  it('urgency never authorises removal and only recommends a field inspection', () => {
    for (const issue of CLASSES) for (const exposure of ['none', 'road']) {
      const u = computeUrgency({ issue, exposure, alerts: ALERTS }, DEFAULT_POLICY);
      expect(u.removalAuthorized).toBe(false);
      expect([null, ...RECOMMENDATIONS]).toContain(u.recommendation);
    }
    expect(RECOMMENDATIONS).toEqual(['field_inspection']);
  });
  it('orders by severity, exposure, weather and capped repeats; tier boundaries', () => {
    const u = (o) => computeUrgency({ issue: 'hanging_branch', exposure: 'footpath', ...o });
    expect(u({ exposure: 'playground_or_school' }).score).toBeGreaterThan(u({ exposure: 'road' }).score);
    expect(u({ alerts: ALERTS }).score).toBeGreaterThan(u({}).score);
    expect(u({ distinctReports: 6 }).score).toBeGreaterThan(u({}).score);
    expect(u({ distinctReports: 600 }).score).toBe(u({ distinctReports: 6 }).score);
    expect(computeUrgency({ issue: 'no_issue', exposure: 'road' }).tier).toBe('none');
    expect(computeUrgency({ issue: 'bogus', exposure: 'road' }).tier).toBe('none');
    const p = { ...DEFAULT_POLICY, tiers: { urgent: 96, priority: 50 } };
    expect(computeUrgency({ issue: 'hanging_branch', exposure: 'footpath' }, p).tier).toBe('urgent'); // 80 x 1.2 = 96
    expect(computeUrgency({ issue: 'canopy_stress', exposure: 'none' }, p).tier).toBe('routine');
    expect(u({ alerts: ALERTS }).slaHours).toBe(4);
    expect(computeUrgency({ issue: 'canopy_stress', exposure: 'none' }).slaHours).toBe(120);
  });
  it('escalation for unreviewed cases only', () => {
    const c = (o) => ({ status: 'open_unreviewed', tier: 'urgent', firstReportedAt: '2026-12-08T00:00:00Z', ...o });
    const at = (h) => Date.parse('2026-12-08T00:00:00Z') + h * 3600000;
    expect(evaluateEscalation(c(), at(3.9)).action).toBe('none');
    expect(evaluateEscalation(c(), at(4))).toMatchObject({ action: 'notify_arborist_lead', reason: 'urgent_review_overdue' });
    expect(evaluateEscalation(c({ tier: 'routine' }), at(23)).action).toBe('none');
    expect(evaluateEscalation(c({ tier: 'routine' }), at(24)).reason).toBe('review_overdue');
    expect(evaluateEscalation(c({ status: 'closed' }), at(999)).action).toBe('none');
    expect(evaluateEscalation(c({ status: 'reviewed' }), at(999)).action).toBe('none');
  });
});

describe('end to end', () => {
  it('creates an unreviewed case with weather-boosted urgency, versions and a review item', async () => {
    const s = build();
    const r = await s.submit(mk(1));
    expect(r.ok).toBe(true);
    expect(r.case).toMatchObject({ treeId: 'T-1', ward: 'W1', status: 'open_unreviewed', modelVersion: 'synthetic-tree-model-0', effectiveIssue: 'hanging_branch', tier: 'urgent' });
    expect(r.case.urgency.factors.alertIds).toEqual(['al-1']);
    expect(r.case.urgency.removalAuthorized).toBe(false);
    expect(r.triage.humanConfirmationRequired).toBe(true);
    expect(r.review.reason).toBe('arborist_review');
    expect(r.explanation.lines.join(' ')).toMatch(/between \d+ and \d+ percent/);
    expect(r.explanation.lines.join(' ')).toContain('No tree is removed because of an automatic result');
    expect(s.audit.verify().ok).toBe(true);
  });
  it('shows uncertainty instead of a label and routes to an arborist', async () => {
    const uniform = () => ({ modelVersion: 'm', probs: Object.fromEntries(CLASSES.map((c) => [c, 1 / CLASSES.length])) });
    const s = build({ inferFn: uniform });
    const r = await s.submit(mk(1, { declaredIssue: undefined }));
    expect(r.triage.suggestedIssue).toBeNull();
    expect(r.triage.uncertainty.abstain).toBe(true);
    expect(r.review.reason).toBe('uncertain');
    expect(r.case.provisional).toBe(true);
    expect(r.explanation.lines[0]).toContain('not sure');
  });
  it('suppresses canopy_stress for a deciduous tree in a leaf-off month', async () => {
    const s = build({ inferFn: model('canopy_stress', 0.95) });
    const r = await s.submit(mk(1, { declaredIssue: undefined }));
    expect(r.triage.suggestedIssue).toBeNull();
    expect(r.triage.reasons).toContain('seasonal_not_assessable');
    expect(r.explanation.lines.join(' ')).toContain('time of year');
    const evergreen = await s.submit(mk(2, { treeCode: 'T-2', location: { lat: 30.701, lon: 76.7 }, declaredIssue: undefined }));
    expect(evergreen.triage.suggestedIssue).toBe('canopy_stress');
  });
  it('falls back to manual review on model failure', async () => {
    for (const inferFn of [() => { throw new Error('x'); }, () => ({ bad: 1 }), null]) {
      const s = build({ inferFn });
      const r = await s.submit(mk(1));
      expect(r.triage.mode).toBe('manual_fallback');
      expect(r.review.reason).toBe('manual_fallback');
      expect(r.case.effectiveIssue).toBe('hanging_branch'); // declared issue carried as context
    }
  });
  it('rejects unmasked images and smuggled data without storing payloads', async () => {
    const s = build();
    const bad = mk(1); bad.image.privacy.facesMasked = false;
    expect(await s.submit(bad)).toMatchObject({ ok: false, code: 'privacy_attestation_missing' });
    expect((await s.submit(mk(1, { faceTemplate: [1] }))).ok).toBe(false);
    expect(JSON.stringify(s.audit.entries())).not.toContain(HASH(1));
    expect(s.cases.list()).toHaveLength(0);
  });
  it('merges repeat reports on one tree, counting each reporter once and raising exposure', async () => {
    const s = build();
    await s.submit(mk(1, { exposure: 'footpath' }));
    const same = await s.submit(mk(2, { reporterBucket: 'b-1', exposure: 'road' }));
    expect(same.merged).toBe(true);
    expect(same.case.distinctReports).toBe(1);
    expect(same.case.exposure).toBe('road');
    const other = await s.submit(mk(3));
    expect(other.case.distinctReports).toBe(2);
    expect((await s.submit(mk(3, { reporterBucket: 'b-9' }))).code).toBe('duplicate_report_id');
    expect(s.cases.list()).toHaveLength(1);
    expect((await s.submit(mk(4, { capturedAt: '2026-12-06T09:00:00Z' }))).merged).toBe(false);
  });
  it('arborist review, then assessment; the model cannot assess and reviewers cannot', async () => {
    const s = build();
    const r = await s.submit(mk(1));
    const id = r.case.id;
    expect(s.cases.assess(arb, id, { action: 'prune' }).code).toBe('review_required');
    s.queue.claim(arb, r.review.id);
    expect(s.queue.decide(arb, r.review.id, { decision: 'corrected', finalLabel: 'banana' }).code).toBe('rejected_by_policy');
    const d = s.queue.decide(arb, r.review.id, { decision: 'corrected', finalLabel: 'fallen_branch', note: 'seen from the ground' });
    const rv = s.cases.applyReview(id, d.item, NOW_MS);
    expect(rv.case).toMatchObject({ status: 'reviewed', effectiveIssue: 'fallen_branch' });
    expect(s.cases.assess(rev, id, { action: 'prune' }).code).toBe('forbidden');
    expect(s.cases.assess(rep, id, { action: 'prune' }).code).toBe('forbidden');
    expect(s.cases.assess(arb, id, { action: 'chop' }).code).toBe('invalid_action');
    expect(s.cases.assess(arb, id, { action: 'prune', reason: 'call 9876543210' }).code).toBe('invalid_note');
    const a = s.cases.assess(arb, id, { action: 'prune', reason: 'remove the broken limb' });
    expect(a.case.assessment).toMatchObject({ action: 'prune', status: 'recorded', executedByThisModule: false });
    expect(a.case.status).toBe('assessed');
    expect(s.cases.close(arb, id).case.status).toBe('closed');
    expect(ACTIONS).toContain('remove');
  });
  it('removal needs a reason, and a protected tree needs a different supervisor to approve', async () => {
    const s = build();
    const r = await s.submit(mk(1, { treeCode: 'T-2', location: { lat: 30.701, lon: 76.7 } }));
    expect(r.case.protectedOrUnregistered).toBe(true);
    s.queue.claim(arb, r.review.id);
    s.cases.applyReview(r.case.id, s.queue.decide(arb, r.review.id, { decision: 'confirmed' }).item, NOW_MS);
    expect(s.cases.assess(arb, r.case.id, { action: 'remove' }).code).toBe('reason_required');
    const a = s.cases.assess(arb, r.case.id, { action: 'remove', reason: 'trunk split, unsafe to keep' });
    expect(a.case.status).toBe('awaiting_second_approval');
    expect(a.case.assessment.status).toBe('pending_second_approval');
    expect(s.cases.secondApproval(arb2, r.case.id, { approve: true }).code).toBe('forbidden');
    expect(s.cases.secondApproval({ id: 'u-arb', role: 'supervisor' }, r.case.id, { approve: true }).code).toBe('four_eyes_required');
    expect(s.cases.secondApproval(sup, r.case.id, { approve: true, note: 'mail a@b.co' }).code).toBe('invalid_note');
    const ok = s.cases.secondApproval(sup, r.case.id, { approve: true, note: 'agree after site visit' });
    expect(ok.case).toMatchObject({ status: 'assessed' });
    expect(ok.case.assessment.status).toBe('recorded');
    expect(ok.case.assessment.executedByThisModule).toBe(false);
    expect(s.cases.secondApproval(sup2, r.case.id, { approve: true }).code).toBe('bad_state');
  });
  it('a declined second approval sends the case back to reviewed', async () => {
    const s = build();
    const r = await s.submit(mk(1, { treeCode: 'T-2', location: { lat: 30.701, lon: 76.7 } }));
    s.queue.claim(arb, r.review.id);
    s.cases.applyReview(r.case.id, s.queue.decide(arb, r.review.id, { decision: 'confirmed' }).item, NOW_MS);
    s.cases.assess(arb, r.case.id, { action: 'remove', reason: 'looks unsafe' });
    const no = s.cases.secondApproval(sup, r.case.id, { approve: false });
    expect(no.case.status).toBe('reviewed');
    expect(no.case.assessment.status).toBe('second_approval_declined');
  });
  it('removal of an ordinary registered tree is recorded but still only a human decision', async () => {
    const s = build();
    const r = await s.submit(mk(1));
    s.queue.claim(arb, r.review.id);
    s.cases.applyReview(r.case.id, s.queue.decide(arb, r.review.id, { decision: 'confirmed' }).item, NOW_MS);
    const a = s.cases.assess(arb, r.case.id, { action: 'remove', reason: 'dead and leaning over the road' });
    expect(a.case.assessment).toMatchObject({ status: 'recorded', byRole: 'arborist' });
  });
  it('dismissal sets no_issue and a dismissed case can be closed', async () => {
    const s = build();
    const r = await s.submit(mk(1));
    s.queue.claim(arb, r.review.id);
    const rv = s.cases.applyReview(r.case.id, s.queue.decide(arb, r.review.id, { decision: 'dismissed' }).item, NOW_MS);
    expect(rv.case.effectiveIssue).toBe('no_issue');
    expect(rv.case.tier).toBe('none');
    expect(s.cases.applyReview(r.case.id, { decision: { decision: 'confirmed' } }, NOW_MS).code).toBe('bad_state');
    expect(s.cases.applyReview('nope', {}, NOW_MS).code).toBe('not_found');
    expect(s.cases.applyReview(r.case.id, {}, NOW_MS).code).toBe('bad_state');
  });
  it('geotag correction: bounded move, reviewer approval, re-match, history kept', async () => {
    const s = build();
    const r = await s.submit(mk(1, { treeCode: undefined, location: { lat: 30.7, lon: 76.7 } }));
    const id = r.case.id;
    expect(s.cases.requestGeotagCorrection(arb, id, { lat: 30.7, lon: 76.7 }).code).toBe('forbidden');
    expect(s.cases.requestGeotagCorrection(rep, id, { lat: 99, lon: 0 }).code).toBe('invalid_location');
    expect(s.cases.requestGeotagCorrection(rep, id, { lat: 30.75, lon: 76.7 }).code).toBe('move_too_far');
    expect(s.cases.requestGeotagCorrection(rep, 'nope', { lat: 30.7, lon: 76.7 }).code).toBe('not_found');
    const req = s.cases.requestGeotagCorrection(rep, id, { lat: 30.701, lon: 76.7 });
    expect(req.ok).toBe(true);
    const cid = req.case.geotag.pending[0].id;
    expect(s.cases.resolveGeotagCorrection(rep, id, cid, true, NOW_MS).code).toBe('forbidden');
    expect(s.cases.resolveGeotagCorrection(rev, id, 'geo-99', true, NOW_MS).code).toBe('correction_not_found');
    const acc = s.cases.resolveGeotagCorrection(rev, id, cid, true, NOW_MS);
    expect(acc.case.location).toEqual({ lat: 30.701, lon: 76.7 });
    expect(acc.case.treeId).toBe('T-2');
    expect(acc.case.protectedOrUnregistered).toBe(true);
    expect(acc.case.geotag.history[0]).toMatchObject({ accepted: true, previous: { lat: 30.7, lon: 76.7 } });
    expect(acc.case.geotag.pending).toEqual([]);
    const req2 = s.cases.requestGeotagCorrection(rep, id, { lat: 30.7011, lon: 76.7 });
    const rej = s.cases.resolveGeotagCorrection(arb, id, req2.case.geotag.pending[0].id, false, NOW_MS);
    expect(rej.case.location).toEqual({ lat: 30.701, lon: 76.7 });
    expect(s.audit.entries().map((e) => e.type)).toEqual(expect.arrayContaining(['geotag.requested', 'geotag.resolved']));
  });
  it('limits pending geotag requests', async () => {
    const s = build();
    const r = await s.submit(mk(1));
    for (let i = 0; i < 3; i += 1) expect(s.cases.requestGeotagCorrection(rep, r.case.id, { lat: 30.7001, lon: 76.7 }).ok).toBe(true);
    expect(s.cases.requestGeotagCorrection(rep, r.case.id, { lat: 30.7001, lon: 76.7 }).code).toBe('too_many_pending');
  });
  it('gives a full decision trace tied to a verified audit chain', async () => {
    const s = build();
    const r = await s.submit(mk(1));
    s.queue.claim(arb, r.review.id);
    s.cases.applyReview(r.case.id, s.queue.decide(arb, r.review.id, { decision: 'confirmed' }).item, NOW_MS);
    s.cases.assess(arb, r.case.id, { action: 'monitor', reason: 'recheck next week' });
    const t = s.cases.trace(r.case.id);
    expect(t.steps.map((x) => x.step)).toEqual(['created', 'urgency', 'arborist_review', 'assessment']);
    expect(t.steps[0]).toMatchObject({ modelVersion: 'synthetic-tree-model-0', ruleVersion: expect.stringMatching(/rules/) });
    expect(t.steps[1].factors.alertIds).toEqual(['al-1']);
    expect(t.chainOk).toBe(true);
    expect(t.auditEvents.map((e) => e.type)).toEqual(expect.arrayContaining(['case.created', 'case.reviewed', 'case.assessed']));
    expect(s.cases.trace('nope')).toBeNull();
  });
  it('denied actions are audited and unknown roles hold no rights', async () => {
    const s = build();
    const r = await s.submit(mk(1));
    s.cases.assess({ id: 'u-x', role: 'hacker' }, r.case.id, { action: 'remove' });
    s.cases.assess(null, r.case.id, { action: 'remove' });
    expect(s.audit.entries().filter((e) => e.type === 'access.denied')).toHaveLength(2);
    expect(ROLE_PERMISSIONS.reporter).toEqual(['appeal', 'request_geotag']);
    expect(ROLE_PERMISSIONS.reviewer).not.toContain('assess');
  });
  it('is deterministic and leaks no precise coordinates', async () => {
    const a = build(); const b = build();
    const ra = await a.submit(mk(1)); const rb = await b.submit(mk(1));
    expect(ra.case).toEqual(rb.case);
    expect(a.audit.head()).toBe(b.audit.head());
    const dump = JSON.stringify([a.cases.list(), a.audit.entries()]);
    expect(dump).not.toContain('30.70001');
    expect(dump).not.toMatch(/data:image/);
  });
  it('store returns copies', async () => {
    const s = build();
    const r = await s.submit(mk(1));
    r.case.status = 'closed';
    expect(s.cases.get(r.case.id).status).toBe('open_unreviewed');
    const audit = createAuditLog();
    expect(createTreeCaseService({ audit, trees: [] }).get('x')).toBeNull();
  });
  it('explains with no tree-removal promise even for fallback', () => {
    const e = explainTriage({ mode: 'manual_fallback', reasons: ['inference_timeout'], modelVersion: null, ruleVersion: 'r', seasonal: { assessable: true } });
    expect(e.removalAuthorized).toBe(false);
    expect(e.lines.join(' ')).toContain('inference_timeout');
  });
  it('haversine sanity for the synthetic registry spacing', () => {
    expect(haversineM(TREES[0], TREES[1])).toBeGreaterThan(100);
  });
});

describe('additive hooks for stored cases (#2747)', () => {
  it('validateReport accepts a report without photo metadata only when asked', () => {
    const { image, ...noImage } = mk(1);
    expect(image).toBeTruthy();
    expect(validateReport(noImage, { nowMs: NOW_MS }).errors).toContain('image metadata required');
    const v = validateReport(noImage, { nowMs: NOW_MS, requireImage: false });
    expect(v.ok).toBe(true);
    expect(v.report).toMatchObject({ imageSha256: null, maskVersion: null });
    const unmasked = mk(1, { image: { sha256: HASH(1), widthPx: 8, heightPx: 8, privacy: { facesMasked: false, platesMasked: true, maskVersion: 'm' } } });
    expect(validateReport(unmasked, { nowMs: NOW_MS, requireImage: false }).ok).toBe(false);
  });

  it('createTreeCaseService rehydrates stored cases and uses the supplied case id', () => {
    const audit = createAuditLog({ now: clock() });
    const first = createTreeCaseService({ audit, trees: TREES, now: clock(), newCaseId: (r) => `stored-${r.reportId}` });
    const triage = { suggestedIssue: null, provisionalIssue: null, modelVersion: null, seasonal: { assessable: true } };
    const report = validateReport(mk(1), { nowMs: NOW_MS }).report;
    const created = first.ingest(report, triage, matchTree(report, TREES), NOW_MS);
    expect(created.case.id).toBe('stored-r-1');
    const stored = JSON.parse(JSON.stringify(created.case));
    const second = createTreeCaseService({ audit, trees: TREES, now: clock(), initialCases: [stored], newCaseId: () => 'stored-r-1' });
    const report2 = validateReport(mk(2), { nowMs: NOW_MS }).report;
    const merged = second.ingest(report2, triage, matchTree(report2, TREES), NOW_MS);
    expect(merged).toMatchObject({ ok: true, merged: true });
    expect(merged.case.distinctReports).toBe(2);
    const far = validateReport(mk(3, { treeCode: undefined, location: { lat: 30.75, lon: 76.75 } }), { nowMs: NOW_MS }).report;
    expect(second.ingest(far, triage, matchTree(far, TREES), NOW_MS).code).toBe('invalid_or_duplicate_case_id');
    expect(stored.reports).toHaveLength(1);
  });

  it('createReviewQueue rehydrates items and keeps its permission checks', () => {
    const audit = createAuditLog({ now: clock() });
    const q1 = createReviewQueue({ audit, permissions: ROLE_PERMISSIONS, now: clock() });
    const item = q1.enqueue({ id: 'rev-1', subjectId: 'case-1' }).item;
    const q2 = createReviewQueue({ audit, permissions: ROLE_PERMISSIONS, now: clock(), initialItems: [item] });
    expect(q2.claim(rep, 'rev-1').code).toBe('forbidden');
    expect(q2.claim(arb, 'rev-1').item.status).toBe('in_review');
    expect(q1.get('rev-1').status).toBe('pending');
  });

  it('verifyAuditChain checks a segment that continues a stored chain', () => {
    const a = createAuditLog({ now: clock() });
    ['a.1', 'a.2', 'a.3'].forEach((t) => a.append(t));
    const [first, ...tail] = a.entries();
    expect(verifyAuditChain(tail).ok).toBe(false);
    expect(verifyAuditChain(tail, { prevHash: first.hash, startSeq: 2 })).toEqual({ ok: true, length: 2 });
    expect(verifyAuditChain(tail, { prevHash: 'other', startSeq: 2 })).toEqual({ ok: false, brokenAt: 2 });
  });
});

import { describe, it, expect } from 'vitest';
import {
  DEFAULT_CONFIG,
  ModelRegistryError,
  assessDrift,
  computePsi,
  createModelRegistry,
  evaluateGates,
  fnv1a64,
  sliceGap,
  validateConfig,
  validateModelInput,
  validateObservation,
  validateVersionInput,
} from './modelRegistryService.js';

// All fixtures are SYNTHETIC: invented model ids, digests, slice labels, counts and metrics.
// No real model, dataset, weights or citizen data is represented.
let clockMs = Date.parse('2026-12-08T10:00:00Z');
const now = () => clockMs;
const dev = (id = 'dev-1') => ({ id, role: 'developer' });
const reviewer = (id = 'rev-1') => ({ id, role: 'reviewer' });
const approver = (id = 'app-1') => ({ id, role: 'approver' });
const admin = (id = 'adm-1') => ({ id, role: 'admin' });
const viewer = (id = 'v-1') => ({ id, role: 'viewer' });
const digest = (c) => `sha256:${c.repeat(64)}`;

const model = (over = {}) => ({ id: 'ticket-router', name: 'Synthetic ticket router', purpose: 'Suggest a department for a complaint ticket', riskTier: 'medium', decisionMode: 'advisory', ...over });
const card = (over = {}) => ({
  evaluatedOn: '2026-11-20',
  intendedUse: 'Suggest a routing for staff to confirm',
  limitations: 'Synthetic data only',
  metrics: { accuracy: 0.9 },
  slices: [
    { label: 'slice-a', n: 400, metrics: { accuracy: 0.91 } },
    { label: 'slice-b', n: 350, metrics: { accuracy: 0.88 } },
  ],
  evaluator: 'qa-team',
  ...over,
});
const baseline = () => ({ features: { age_band: [100, 300, 400, 200], text_len: [250, 500, 250] }, metrics: { accuracy: 0.9 } });
const version = (over = {}) => ({
  version: '1.0.0',
  artifact: { digest: digest('a'), sizeBytes: 1234, format: 'onnx' },
  datasets: [{ id: 'synthetic-train-1', digest: digest('b'), license: 'synthetic', synthetic: true, containsPersonalData: false }],
  evaluationCard: card(),
  baseline: baseline(),
  firstProduction: true,
  ...over,
});

const fresh = () => {
  clockMs = Date.parse('2026-12-08T10:00:00Z');
  return createModelRegistry({ now });
};

/** Register model + version and take it to staging. */
const toStaging = (reg, over = {}, modelOver = {}, v = '1.0.0') => {
  if (!over.skipModel) reg.registerModel(dev(), model(modelOver));
  reg.registerVersion(dev(), 'ticket-router', version({ version: v, ...(over.version || {}) }));
  const r = reg.requestPromotion(dev(), 'ticket-router', v, 'staging', 'Ready for shadow traffic');
  reg.decidePromotion(reviewer('stg-rev'), r.id, 'approve');
  return r;
};

const toProduction = (reg, v = '1.0.0', who = ['app-a', 'rev-a', 'adm-a']) => {
  const r = reg.requestPromotion(dev(), 'ticket-router', v, 'production', 'Evaluation passed');
  reg.decidePromotion(reviewer(who[1]), r.id, 'approve');
  reg.decidePromotion(approver(who[0]), r.id, 'approve');
  if (r.needed.length === 3) reg.decidePromotion(admin(who[2]), r.id, 'approve');
  return r;
};

describe('validation', () => {
  it('accepts advisory models only', () => {
    expect(validateModelInput(model()).ok).toBe(true);
    const r = validateModelInput(model({ decisionMode: 'automated' }));
    expect(r.errors).toContainEqual({ field: 'decisionMode', code: 'must_be_advisory' });
    expect(validateModelInput(model({ riskTier: 'extreme', id: 'Bad Id', extra: 1 })).errors.length).toBe(3);
  });

  it('validates versions: semver, digests, datasets, evaluation card', () => {
    expect(validateVersionInput(version()).ok).toBe(true);
    const bad = validateVersionInput(version({ version: 'v1', artifact: { digest: 'md5:xx', sizeBytes: -1, format: 'ONNX' }, datasets: [], evaluationCard: null }));
    const fields = bad.errors.map((e) => e.field);
    expect(fields).toEqual(expect.arrayContaining(['version', 'artifact', 'datasets', 'evaluationCard']));
    expect(validateVersionInput(version({ evaluationCard: card({ metrics: { accuracy: 1.5 } }) })).ok).toBe(false);
    expect(validateVersionInput({ ...version(), weights: 'blob' }).errors).toContainEqual({ field: 'weights', code: 'unknown_field' });
  });

  it('requires a personal-data flag per dataset and bounded baseline histograms', () => {
    expect(validateVersionInput(version({ datasets: [{ id: 'd', digest: digest('c'), license: 'x' }] })).ok).toBe(false);
    expect(validateVersionInput(version({ baseline: { features: { f: [1] } } })).errors).toContainEqual({ field: 'baseline.features', code: 'invalid' });
    expect(validateVersionInput(version({ baseline: { features: { f: [1.5, 2] } } })).ok).toBe(false);
    expect(validateVersionInput(version({ baseline: { features: { f: Array(51).fill(1) } } })).ok).toBe(false);
  });

  it('validates observations and rejects non-aggregate shapes', () => {
    const ok = { windowStart: '2026-12-01', windowEnd: '2026-12-07', n: 500, features: { age_band: [1, 2, 3, 4] }, missingRates: { age_band: 0.01 }, metrics: { accuracy: 0.9 } };
    expect(validateObservation(ok).ok).toBe(true);
    expect(validateObservation({ ...ok, features: { age_band: [{ name: 'a person' }, 2] } }).ok).toBe(false);
    expect(validateObservation({ ...ok, rows: [{ id: 1 }] }).errors).toContainEqual({ field: 'rows', code: 'unknown_field' });
    expect(validateObservation({ ...ok, windowStart: '2026-12-09' }).ok).toBe(false);
    expect(validateObservation({ ...ok, missingRates: { age_band: 2 } }).ok).toBe(false);
  });

  it('strips hidden characters from text fields', () => {
    const r = validateModelInput(model({ name: 'Synth' + String.fromCharCode(0x202e, 0) + 'etic   router' }));
    expect(r.value.name).toBe('Synthetic router');
  });
});

describe('drift maths', () => {
  it('PSI is zero for identical histograms, symmetric in size, and finite with empty bins', () => {
    expect(computePsi([10, 20, 30], [10, 20, 30])).toBe(0);
    expect(computePsi([10, 20, 30], [100, 200, 300])).toBe(0);
    const withZero = computePsi([50, 50, 0], [10, 10, 80]);
    expect(Number.isFinite(withZero)).toBe(true);
    expect(withZero).toBeGreaterThan(0.25);
    expect(computePsi([0, 0], [1, 2])).toBeNull();
    expect(() => computePsi([1, 2], [1, 2, 3])).toThrowError(/same bins/);
  });

  it('classifies ok, warn and alert from PSI, missing rate and metric drop', () => {
    const b = baseline();
    const obs = (features, extra = {}) => ({ n: 1000, features, missingRates: {}, metrics: {}, ...extra });
    expect(assessDrift(b, obs({ age_band: [100, 300, 400, 200] })).status).toBe('ok');
    expect(assessDrift(b, obs({ age_band: [250, 280, 300, 170] })).status).toBe('warn');
    expect(assessDrift(b, obs({ age_band: [500, 300, 150, 50] })).status).toBe('alert');
    expect(assessDrift(b, obs({}, { missingRates: { age_band: 0.2 } })).status).toBe('alert');
    expect(assessDrift(b, obs({}, { metrics: { accuracy: 0.85 } })).status).toBe('warn');
    expect(assessDrift(b, obs({}, { metrics: { accuracy: 0.8 } })).status).toBe('alert');
    expect(assessDrift(b, obs({}, { metrics: { accuracy: 0.95 } })).status).toBe('ok'); // an improvement is not drift
  });

  it('reports insufficient data instead of guessing, and for a missing baseline', () => {
    const small = assessDrift(baseline(), { n: 50, features: { age_band: [1, 1, 1, 1] } });
    expect(small.status).toBe('insufficient_data');
    expect(small.reasons[0]).toMatch(/below the minimum of 200/);
    expect(assessDrift(null, { n: 5000, features: {} }).status).toBe('insufficient_data');
  });

  it('flags an unknown feature and explains each non-ok signal; always advisory', () => {
    const r = assessDrift(baseline(), { n: 1000, features: { new_feature: [1, 2] } });
    expect(r.status).toBe('warn');
    expect(r.reasons[0]).toMatch(/new_feature has no baseline/);
    expect(r.advisory).toBe(true);
  });

  it('is deterministic', () => {
    const o = { n: 1000, features: { age_band: [300, 300, 300, 100], text_len: [100, 400, 500] } };
    expect(assessDrift(baseline(), o)).toEqual(assessDrift(baseline(), o));
  });
});

describe('slice gap and gates', () => {
  it('computes the gap from slice data and ignores underpowered slices', () => {
    const g = sliceGap([{ label: 'a', n: 100, metrics: { accuracy: 0.9 } }, { label: 'b', n: 100, metrics: { accuracy: 0.8 } }, { label: 'c', n: 5, metrics: { accuracy: 0.1 } }], 'accuracy', 30);
    expect(g).toMatchObject({ gap: 0.1, underpowered: ['c'], usable: 2 });
    expect(sliceGap([{ label: 'a', n: 100, metrics: { accuracy: 0.9 } }], 'accuracy', 30).gap).toBeNull();
  });

  const v = (over) => {
    const r = validateVersionInput(version(over));
    expect(r.errors).toEqual([]);
    return r.value;
  };
  const gateOf = (ver, code, opts) => evaluateGates(ver, 'production', now(), DEFAULT_CONFIG, opts).gates.find((g) => g.code === code);

  it('fails on a stale evaluation, a wide slice gap, underpowered slices and missing baseline', () => {
    clockMs = Date.parse('2026-12-08T10:00:00Z');
    expect(gateOf(v({ evaluationCard: card({ evaluatedOn: '2026-01-01' }) }), 'evaluation_fresh').pass).toBe(false);
    const wide = card({ slices: [{ label: 'a', n: 100, metrics: { accuracy: 0.95 } }, { label: 'b', n: 100, metrics: { accuracy: 0.7 } }] });
    expect(gateOf(v({ evaluationCard: wide }), 'slice_gap_within_limit').pass).toBe(false);
    const under = card({ slices: [{ label: 'a', n: 100, metrics: { accuracy: 0.9 } }, { label: 'b', n: 10, metrics: { accuracy: 0.9 } }] });
    expect(gateOf(v({ evaluationCard: under }), 'slices_not_underpowered').pass).toBe(false);
    expect(gateOf(v({ baseline: undefined }), 'baseline_recorded').pass).toBe(false);
  });

  it('blocks personal data without a DPIA reference', () => {
    const pd = [{ id: 'd1', digest: digest('c'), license: 'internal', containsPersonalData: true }];
    expect(gateOf(v({ datasets: pd }), 'no_unreviewed_personal_data').pass).toBe(false);
    const ok = [{ ...pd[0], dpiaRef: 'dpia-synthetic-1' }];
    expect(gateOf(v({ datasets: ok }), 'no_unreviewed_personal_data').pass).toBe(true);
  });

  it('needs a rollback target or a first-production declaration', () => {
    expect(gateOf(v({ firstProduction: false }), 'rollback_target_known').pass).toBe(false);
    expect(gateOf(v({ firstProduction: false }), 'rollback_target_known', { hasRollbackTarget: true }).pass).toBe(true);
  });
});

describe('registry: registration and immutability', () => {
  it('registers a model once and a version once; versions are immutable', () => {
    const reg = fresh();
    reg.registerModel(dev(), model());
    expect(() => reg.registerModel(dev(), model())).toThrowError(/already registered/);
    reg.registerVersion(dev(), 'ticket-router', version());
    expect(() => reg.registerVersion(dev(), 'ticket-router', version({ artifact: { digest: digest('f'), sizeBytes: 1, format: 'onnx' } }))).toThrowError(/can not be changed/);
    expect(() => reg.registerVersion(dev(), 'missing', version())).toThrowError(/not found/);
  });

  it('rejects an automated-decision model and stores no weights or rows', () => {
    const reg = fresh();
    expect(() => reg.registerModel(dev(), model({ decisionMode: 'automated' }))).toThrowError(ModelRegistryError);
    reg.registerModel(dev(), model());
    const view = reg.registerVersion(dev(), 'ticket-router', version());
    expect(JSON.stringify(view)).not.toMatch(/weights|rows|record/i);
    expect(Object.keys(view.artifact).sort()).toEqual(['digest', 'format', 'sizeBytes']);
  });

  it('enforces roles', () => {
    const reg = fresh();
    expect(() => reg.registerModel(viewer(), model())).toThrowError(/may not register/);
    reg.registerModel(dev(), model());
    expect(() => reg.getModel({ id: '', role: 'viewer' }, 'ticket-router')).toThrowError(/valid actor/);
    expect(() => reg.rollback(reviewer(), 'ticket-router', 'x')).toThrowError(/may not rollback/);
    expect(() => reg.exportAudit(dev())).toThrowError(/may not exportAudit/);
    expect(() => reg.setConfig(approver(), { ...DEFAULT_CONFIG, version: '2.0.0' })).toThrowError(/may not configure/);
    expect(reg.getModel(viewer(), 'ticket-router').decisionMode).toBe('advisory');
  });
});

describe('promotion with approval gates', () => {
  it('moves registered to staging with one reviewer, never the requester', () => {
    const reg = fresh();
    reg.registerModel(dev(), model());
    reg.registerVersion(dev(), 'ticket-router', version());
    const r = reg.requestPromotion(dev('d1'), 'ticket-router', '1.0.0', 'staging', 'Shadow run');
    expect(r.status).toBe('pending');
    expect(() => reg.decidePromotion(reviewer('d1'), r.id, 'approve')).toThrowError(/own request/);
    expect(() => reg.decidePromotion(dev('d2'), r.id, 'approve')).toThrowError(/may not approve/);
    reg.decidePromotion(reviewer('r1'), r.id, 'approve');
    expect(reg.getModel(viewer(), 'ticket-router').versions[0].stage).toBe('staging');
  });

  it('does not allow skipping staging or promoting twice', () => {
    const reg = fresh();
    reg.registerModel(dev(), model());
    reg.registerVersion(dev(), 'ticket-router', version());
    expect(() => reg.requestPromotion(dev(), 'ticket-router', '1.0.0', 'production', 'x')).toThrowError(/staging before production/);
    expect(() => reg.requestPromotion(dev(), 'ticket-router', '1.0.0', 'archived', 'x')).toThrowError(/staging or production/);
    expect(() => reg.requestPromotion(dev(), 'ticket-router', '1.0.0', 'staging', '')).toThrowError(/justification/);
  });

  it('medium tier needs a reviewer and an approver; a repeat or wrong role is refused', () => {
    const reg = fresh();
    toStaging(reg);
    const r = reg.requestPromotion(dev(), 'ticket-router', '1.0.0', 'production', 'Passed');
    expect(r.needed).toEqual(['reviewer', 'approver']);
    reg.decidePromotion(reviewer('r1'), r.id, 'approve');
    expect(() => reg.decidePromotion(reviewer('r1'), r.id, 'approve')).toThrowError(/once/);
    expect(() => reg.decidePromotion(reviewer('r2'), r.id, 'approve')).toThrowError(/No open approval slot/);
    expect(reg.getModel(viewer(), 'ticket-router').versions[0].stage).toBe('staging');
    reg.decidePromotion(approver('a1'), r.id, 'approve');
    expect(reg.getModel(viewer(), 'ticket-router').versions[0].stage).toBe('production');
  });

  it('high tier needs reviewer, approver and admin', () => {
    const reg = fresh();
    toStaging(reg, {}, { riskTier: 'high' });
    const r = toProduction(reg);
    expect(r.needed).toEqual(['reviewer', 'approver', 'admin']);
    expect(reg.consoleSummary(viewer()).rows[0].productionVersion).toBe('1.0.0');
  });

  it('a failed gate blocks decisions until fixed, and gates are re-run at decision time', () => {
    const reg = fresh();
    toStaging(reg, { version: { evaluationCard: card({ slices: [{ label: 'a', n: 100, metrics: { accuracy: 0.95 } }, { label: 'b', n: 100, metrics: { accuracy: 0.7 } }] }) } });
    const r = reg.requestPromotion(dev(), 'ticket-router', '1.0.0', 'production', 'Try');
    expect(r.status).toBe('blocked');
    expect(r.gates.gates.find((g) => g.code === 'slice_gap_within_limit').pass).toBe(false);
    expect(() => reg.decidePromotion(reviewer('r9'), r.id, 'approve')).toThrowError(/Gates have not passed/);

    const reg2 = fresh();
    toStaging(reg2);
    const r2 = reg2.requestPromotion(dev(), 'ticket-router', '1.0.0', 'production', 'Passed');
    reg2.decidePromotion(reviewer('r1'), r2.id, 'approve');
    clockMs += 120 * 86400000; // the evaluation goes stale before the second decision
    expect(() => reg2.decidePromotion(approver('a1'), r2.id, 'approve')).toThrowError(/no longer pass/);
    expect(reg2.getModel(viewer(), 'ticket-router').versions[0].stage).toBe('staging');
    expect(reg2.recheck(dev(), r2.id).status).toBe('blocked');
  });

  it('a rejection needs a reason and closes the request', () => {
    const reg = fresh();
    toStaging(reg);
    const r = reg.requestPromotion(dev(), 'ticket-router', '1.0.0', 'production', 'Passed');
    expect(() => reg.decidePromotion(reviewer('r1'), r.id, 'reject')).toThrowError(/reason/);
    expect(reg.decidePromotion(reviewer('r1'), r.id, 'reject', 'Needs a larger slice').status).toBe('rejected');
    expect(() => reg.decidePromotion(approver('a1'), r.id, 'approve')).toThrowError(/Request is rejected/);
  });

  it('replacing production demotes the old version to staging and keeps it as a rollback target', () => {
    const reg = fresh();
    toStaging(reg);
    toProduction(reg);
    toStaging(reg, { skipModel: true, version: { firstProduction: false } }, {}, '1.1.0');
    toProduction(reg, '1.1.0', ['app-b', 'rev-b', 'adm-b']);
    const versions = reg.getModel(viewer(), 'ticket-router').versions;
    expect(versions.map((x) => [x.version, x.stage])).toEqual([['1.0.0', 'staging'], ['1.1.0', 'production']]);
  });
});

describe('drift monitoring, incidents and rollback', () => {
  const setupProd = () => {
    const reg = fresh();
    toStaging(reg);
    toProduction(reg);
    return reg;
  };
  const driftObs = (over = {}) => ({ windowStart: '2026-12-01', windowEnd: '2026-12-07', n: 1000, features: { age_band: [600, 250, 100, 50] }, missingRates: {}, metrics: {}, ...over });

  it('records an ok observation and shows it in the console', () => {
    const reg = setupProd();
    const r = reg.recordObservation(dev(), 'ticket-router', '1.0.0', driftObs({ features: { age_band: [100, 300, 400, 200] } }));
    expect(r.status).toBe('ok');
    expect(reg.consoleSummary(viewer()).rows[0]).toMatchObject({ driftStatus: 'ok', openIncidents: 0, evaluationStale: false });
  });

  it('opens one incident on alert, recommends but does not perform a rollback', () => {
    const reg = setupProd();
    const a = reg.recordObservation(dev(), 'ticket-router', '1.0.0', driftObs());
    expect(a.status).toBe('alert');
    expect(a.incidentId).toBe('INC-00001');
    expect(reg.recordObservation(dev(), 'ticket-router', '1.0.0', driftObs()).incidentId).toBe('INC-00001');
    const inc = reg.listIncidents(viewer())[0];
    expect(inc.recommendation.advisory).toBe(true);
    expect(inc.recommendation.note).toMatch(/Nothing was changed automatically/);
    expect(reg.getModel(viewer(), 'ticket-router').versions[0].stage).toBe('production');
    expect(reg.consoleSummary(viewer()).rows[0]).toMatchObject({ driftStatus: 'alert', openIncidents: 1 });
  });

  it('acknowledges and resolves incidents with the right roles', () => {
    const reg = setupProd();
    const { incidentId } = reg.recordObservation(dev(), 'ticket-router', '1.0.0', driftObs());
    expect(() => reg.acknowledgeIncident(dev(), incidentId, 'x')).toThrowError(/may not incident/);
    expect(reg.acknowledgeIncident(reviewer(), incidentId, 'Looking').state).toBe('acknowledged');
    expect(() => reg.resolveIncident(reviewer(), incidentId, '')).toThrowError(/note/);
    expect(reg.resolveIncident(reviewer(), incidentId, 'Upstream form changed; retraining planned').state).toBe('resolved');
    expect(reg.consoleSummary(viewer()).rows[0].openIncidents).toBe(0);
    expect(reg.recordObservation(dev(), 'ticket-router', '1.0.0', driftObs()).incidentId).toBe('INC-00002');
  });

  it('insufficient data never opens an incident', () => {
    const reg = setupProd();
    const r = reg.recordObservation(dev(), 'ticket-router', '1.0.0', driftObs({ n: 20 }));
    expect(r.status).toBe('insufficient_data');
    expect(r.incidentId).toBeNull();
  });

  it('only monitors live versions and rejects row-like payloads', () => {
    const reg = fresh();
    reg.registerModel(dev(), model());
    reg.registerVersion(dev(), 'ticket-router', version());
    expect(() => reg.recordObservation(dev(), 'ticket-router', '1.0.0', driftObs())).toThrowError(/staging or production/);
    toStaging(reg, { skipModel: true, version: { version: '1.0.1' } }, {}, '1.0.1');
    expect(() => reg.recordObservation(dev(), 'ticket-router', '1.0.1', { ...driftObs(), rows: [{ person: 'x' }] })).toThrowError(/validation/);
  });

  it('rolls back to the previous production version, by a human, with a reason', () => {
    const reg = fresh();
    toStaging(reg);
    toProduction(reg);
    toStaging(reg, { skipModel: true, version: { firstProduction: false } }, {}, '1.1.0');
    toProduction(reg, '1.1.0', ['app-b', 'rev-b', 'adm-b']);
    expect(() => reg.rollback(approver(), 'ticket-router', '')).toThrowError(/reason/);
    expect(reg.rollback(approver(), 'ticket-router', 'Drift alert INC-1 confirmed')).toMatchObject({ from: '1.1.0', restored: '1.0.0', withdrawn: false });
    const versions = reg.getModel(viewer(), 'ticket-router').versions;
    expect(versions.map((x) => [x.version, x.stage])).toEqual([['1.0.0', 'production'], ['1.1.0', 'rejected']]);
  });

  it('withdraws production when there is nothing to roll back to', () => {
    const reg = setupProd();
    expect(reg.rollback(admin(), 'ticket-router', 'Wrong output reported')).toMatchObject({ restored: null, withdrawn: true });
    expect(reg.consoleSummary(viewer()).rows[0].driftStatus).toBe('no_production');
    expect(() => reg.rollback(admin(), 'ticket-router', 'again')).toThrowError(/No production version/);
  });

  it('flags a stale evaluation of the production version in the console', () => {
    const reg = setupProd();
    clockMs += 100 * 86400000;
    expect(reg.consoleSummary(viewer()).rows[0].evaluationStale).toBe(true);
  });
});

describe('versioned configuration and rollback', () => {
  it('validates thresholds and keeps the high tier at three approvals', () => {
    expect(validateConfig(DEFAULT_CONFIG).ok).toBe(true);
    expect(validateConfig({ ...DEFAULT_CONFIG, drift: { ...DEFAULT_CONFIG.drift, psiAlert: 0.05 } }).errors).toContain('psi_thresholds_order');
    expect(validateConfig({ ...DEFAULT_CONFIG, productionApprovals: { ...DEFAULT_CONFIG.productionApprovals, high: ['approver'] } }).errors).toContain('high_tier_needs_three_approvals');
    expect(validateConfig({ ...DEFAULT_CONFIG, minSliceN: 5 }).errors).toContain('minSliceN_min_30');
    expect(() => createModelRegistry({ config: { ...DEFAULT_CONFIG, version: 'x' } })).toThrowError(ModelRegistryError);
  });

  it('changes thresholds by version, is immutable per version and rolls back', () => {
    const reg = fresh();
    reg.setConfig(admin(), { ...DEFAULT_CONFIG, version: '1.1.0', maxSliceGap: 0.02 });
    reg.registerModel(dev(), model());
    reg.registerVersion(dev(), 'ticket-router', version());
    const r = reg.requestPromotion(dev(), 'ticket-router', '1.0.0', 'staging', 'x');
    expect(r.configVersion).toBe('1.1.0');
    expect(() => reg.setConfig(admin(), { ...DEFAULT_CONFIG, version: '1.1.0' })).toThrowError(/immutable/);
    reg.rollbackConfig(admin(), '1.0.0');
    expect(reg.config.maxSliceGap).toBe(0.1);
    expect(reg.configVersions()).toEqual(['1.0.0', '1.1.0']);
    expect(() => reg.rollbackConfig(admin(), '9.0.0')).toThrowError(/No such/);
  });
});

describe('audit history and privacy', () => {
  const run = () => {
    const reg = fresh();
    toStaging(reg);
    return reg;
  };

  it('chains actions, is deterministic and detects edits and deletions', () => {
    const a = run();
    expect(a.verifyAudit()).toMatchObject({ ok: true });
    expect(a.verifyAudit().head).toBe(run().verifyAudit().head);
    a._auditForTest()[0].data.riskTier = 'low';
    expect(a.verifyAudit()).toEqual({ ok: false, brokenAt: 1 });
    const b = run();
    b._auditForTest().splice(1, 1);
    expect(b.verifyAudit().ok).toBe(false);
  });

  it('exports pseudonyms only and no free text', () => {
    const reg = fresh();
    reg.registerModel(dev('raw-dev-id-9'), model());
    reg.registerVersion(dev('raw-dev-id-9'), 'ticket-router', version());
    const r = reg.requestPromotion(dev('raw-dev-id-9'), 'ticket-router', '1.0.0', 'staging', 'private justification text');
    reg.decidePromotion(reviewer('raw-rev-id-3'), r.id, 'reject', 'private rejection text');
    const exp = JSON.stringify(reg.exportAudit(admin()));
    expect(exp).not.toMatch(/raw-dev-id-9|raw-rev-id-3|private justification text|private rejection text/);
    expect(exp).toMatch(/u_[0-9a-f]{12}/);
    expect(exp).toContain('model-registry-audit/1');
  });

  it('the model view exposes no actor references', () => {
    const reg = run();
    expect(JSON.stringify(reg.getModel(viewer(), 'ticket-router'))).not.toMatch(/u_[0-9a-f]{12}|owner|registeredBy/);
  });

  it('fnv helper is stable', () => {
    expect(fnv1a64('abc')).toBe('e71fa2190541574b');
  });
});

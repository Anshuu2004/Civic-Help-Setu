/**
 * Model registry and drift-monitoring core for civic AI modules (#2825).
 *
 * A pure, in-memory, dependency-free engine that tracks model records, immutable version
 * records (artifact digest, datasets, evaluation card, baseline distributions), gated
 * promotion to staging and production with human approvals, drift assessment on aggregate
 * observations, incidents, and human-triggered rollback. Every action is written to a
 * hash-chained audit log.
 *
 * Boundaries (see docs/model-registry-and-drift-monitoring.md):
 *  - The registry stores METADATA and digests only: no model weights, no training rows,
 *    no personal data. Observations are aggregate counts and rates.
 *  - Every registered model must be advisory (`decisionMode: 'advisory'`). A model that
 *    claims to make automated decisions is rejected at registration.
 *  - Drift results are advisory. An alert opens an incident and recommends a rollback; a
 *    human performs it. Nothing is promoted, demoted or rolled back automatically.
 *  - The audit hash is FNV-1a 64 bit: tamper-evident for casual edits, not cryptographic.
 */

export const CONFIG_SCHEMA_VERSION = 1;
export const ROLES = Object.freeze(['viewer', 'developer', 'reviewer', 'approver', 'admin']);
export const RISK_TIERS = Object.freeze(['low', 'medium', 'high']);
export const STAGES = Object.freeze(['registered', 'staging', 'production', 'archived', 'rejected']);

export const DEFAULT_CONFIG = Object.freeze({
  schemaVersion: CONFIG_SCHEMA_VERSION,
  version: '1.0.0',
  pseudonymSalt: 'synthetic-dev-salt-change-in-deployment',
  evaluationMaxAgeDays: 90,
  minSliceN: 30,
  maxSliceGap: 0.1, // largest allowed gap in the gate metric between any two slices
  gateMetric: 'accuracy',
  requireBaselineForProduction: true,
  // Approvals needed for production, by risk tier. Each entry is a list of required roles
  // (one distinct person per entry). The requester can never approve.
  productionApprovals: Object.freeze({
    low: Object.freeze(['approver']),
    medium: Object.freeze(['reviewer', 'approver']),
    high: Object.freeze(['reviewer', 'approver', 'admin']),
  }),
  stagingApprovals: Object.freeze(['reviewer']),
  drift: Object.freeze({
    minSampleSize: 200,
    psiWarn: 0.1,
    psiAlert: 0.25,
    missingRateWarn: 0.05,
    missingRateAlert: 0.15,
    metricDropWarn: 0.03,
    metricDropAlert: 0.08,
    psiEpsilon: 0.0001,
  }),
  maxBins: 50,
  maxFeatures: 200,
  maxTextLength: 300,
});

export class ModelRegistryError extends Error {
  constructor(code, message, details) {
    super(message || code);
    this.name = 'ModelRegistryError';
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const DAY_MS = 86400000;
const round = (n, d = 4) => Math.round(n * 10 ** d) / 10 ** d;
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const ID = /^[a-z0-9][a-z0-9_.-]{0,63}$/;
const SEMVER = /^\d+\.\d+\.\d+$/;
const DIGEST = /^sha256:[0-9a-f]{64}$/;

export function fnv1a64(text) {
  let h = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  for (let i = 0; i < text.length; i += 1) {
    h ^= BigInt(text.charCodeAt(i));
    h = (h * prime) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, '0');
}

export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  return `{${Object.keys(value)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`)
    .join(',')}}`;
}

function cleanText(value, max) {
  if (typeof value !== 'string') return null;
  let out = '';
  for (const ch of value) {
    const c = ch.codePointAt(0);
    const hidden = (c < 32 && c !== 9 && c !== 10 && c !== 13) || c === 127 || (c >= 0x200b && c <= 0x200f) || (c >= 0x202a && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069);
    if (!hidden) out += ch;
  }
  out = out.replace(/\s+/g, ' ').trim();
  return out.length > 0 && out.length <= max ? out : null;
}

const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s));
const isCounts = (a, max) => Array.isArray(a) && a.length >= 2 && a.length <= max && a.every((n) => Number.isInteger(n) && n >= 0);
const isRate = (n) => typeof n === 'number' && n >= 0 && n <= 1;

// ---------------------------------------------------------------------------
// Drift maths (pure)
// ---------------------------------------------------------------------------

/**
 * Population stability index between two histograms with the same bins. Zero cells are
 * smoothed with `epsilon` so the result is finite. Returns null for empty histograms.
 */
export function computePsi(refCounts, curCounts, epsilon = 0.0001) {
  if (refCounts.length !== curCounts.length) throw new ModelRegistryError('bin_mismatch', 'Histograms must have the same bins');
  const rs = refCounts.reduce((a, b) => a + b, 0);
  const cs = curCounts.reduce((a, b) => a + b, 0);
  if (rs === 0 || cs === 0) return null;
  let psi = 0;
  for (let i = 0; i < refCounts.length; i += 1) {
    const r = Math.max(refCounts[i] / rs, epsilon);
    const c = Math.max(curCounts[i] / cs, epsilon);
    psi += (c - r) * Math.log(c / r);
  }
  return round(psi);
}

/**
 * Compare an aggregate observation with a version baseline. Returns status
 * `ok | warn | alert | insufficient_data` with a reason per signal. Advisory only.
 *
 * baseline: { features: { id: [counts] }, metrics: { name: value } }
 * observation: { n, features: { id: [counts] }, missingRates: { id: rate }, metrics: { name: value } }
 */
export function assessDrift(baseline, observation, config = DEFAULT_CONFIG) {
  const d = config.drift;
  if (!baseline) return { advisory: true, status: 'insufficient_data', reasons: ['No baseline recorded for this version.'], signals: [], configVersion: config.version };
  if (observation.n < d.minSampleSize) {
    return { advisory: true, status: 'insufficient_data', reasons: [`Only ${observation.n} records, below the minimum of ${d.minSampleSize}.`], signals: [], configVersion: config.version };
  }
  const signals = [];
  const add = (kind, name, value, warn, alert) => {
    const level = value >= alert ? 'alert' : value >= warn ? 'warn' : 'ok';
    signals.push({ kind, name, value, level, warn, alert });
  };
  for (const id of Object.keys(observation.features || {}).sort()) {
    const ref = baseline.features?.[id];
    if (!ref) {
      signals.push({ kind: 'feature_unknown', name: id, value: null, level: 'warn' });
      continue;
    }
    const psi = computePsi(ref, observation.features[id], d.psiEpsilon);
    if (psi !== null) add('psi', id, psi, d.psiWarn, d.psiAlert);
  }
  for (const id of Object.keys(observation.missingRates || {}).sort()) {
    add('missing_rate', id, observation.missingRates[id], d.missingRateWarn, d.missingRateAlert);
  }
  for (const name of Object.keys(observation.metrics || {}).sort()) {
    if (typeof baseline.metrics?.[name] !== 'number') continue;
    const drop = round(baseline.metrics[name] - observation.metrics[name]);
    add('metric_drop', name, Math.max(drop, 0), d.metricDropWarn, d.metricDropAlert);
  }
  const status = signals.some((s) => s.level === 'alert') ? 'alert' : signals.some((s) => s.level === 'warn') ? 'warn' : 'ok';
  const reasons = signals
    .filter((s) => s.level !== 'ok')
    .map((s) => (s.kind === 'feature_unknown' ? `Feature ${s.name} has no baseline.` : `${s.kind} for ${s.name} is ${s.value} (${s.level}, thresholds ${s.warn}/${s.alert}).`));
  return { advisory: true, status, reasons, signals, configVersion: config.version };
}

// ---------------------------------------------------------------------------
// Evaluation and gates (pure)
// ---------------------------------------------------------------------------

export function validateEvaluationCard(card, config = DEFAULT_CONFIG) {
  const errors = [];
  if (!card || typeof card !== 'object' || Array.isArray(card)) return { ok: false, errors: [{ field: 'evaluationCard', code: 'required' }], value: null };
  const allowed = ['evaluatedOn', 'intendedUse', 'limitations', 'metrics', 'slices', 'evaluator'];
  for (const k of Object.keys(card)) if (!allowed.includes(k)) errors.push({ field: `evaluationCard.${k}`, code: 'unknown_field' });
  if (!isDate(card.evaluatedOn)) errors.push({ field: 'evaluationCard.evaluatedOn', code: 'invalid_date' });
  const intended = cleanText(card.intendedUse, config.maxTextLength);
  const limits = cleanText(card.limitations, config.maxTextLength);
  if (!intended) errors.push({ field: 'evaluationCard.intendedUse', code: 'required' });
  if (!limits) errors.push({ field: 'evaluationCard.limitations', code: 'required' });
  const metrics = {};
  if (!card.metrics || typeof card.metrics !== 'object' || Array.isArray(card.metrics) || Object.keys(card.metrics).length === 0) {
    errors.push({ field: 'evaluationCard.metrics', code: 'required' });
  } else {
    for (const [k, v] of Object.entries(card.metrics)) {
      if (!ID.test(k) || !(typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1)) errors.push({ field: `evaluationCard.metrics.${k}`, code: 'invalid' });
      else metrics[k] = v;
    }
  }
  const slices = [];
  if (!Array.isArray(card.slices)) errors.push({ field: 'evaluationCard.slices', code: 'required' });
  else {
    card.slices.forEach((s, i) => {
      const at = `evaluationCard.slices[${i}]`;
      const label = cleanText(s?.label, 60);
      if (!label || !Number.isInteger(s?.n) || s.n < 0 || !s?.metrics || typeof s.metrics !== 'object') errors.push({ field: at, code: 'invalid' });
      else if (!Object.values(s.metrics).every((v) => typeof v === 'number' && v >= 0 && v <= 1)) errors.push({ field: `${at}.metrics`, code: 'invalid' });
      else slices.push({ label, n: s.n, metrics: { ...s.metrics } });
    });
  }
  const evaluator = cleanText(card.evaluator, 60);
  if (!evaluator) errors.push({ field: 'evaluationCard.evaluator', code: 'required' });
  return errors.length
    ? { ok: false, errors, value: null }
    : { ok: true, errors: [], value: { evaluatedOn: card.evaluatedOn, intendedUse: intended, limitations: limits, metrics, slices, evaluator } };
}

/** Slice gap on the gate metric, computed from slice data and not trusted from the author. */
export function sliceGap(slices, metric, minN) {
  const usable = slices.filter((s) => s.n >= minN && typeof s.metrics[metric] === 'number');
  const underpowered = slices.filter((s) => s.n < minN).map((s) => s.label);
  const missing = slices.filter((s) => s.n >= minN && typeof s.metrics[metric] !== 'number').map((s) => s.label);
  if (usable.length < 2) return { gap: null, underpowered, missing, usable: usable.length };
  const vals = usable.map((s) => s.metrics[metric]);
  return { gap: round(Math.max(...vals) - Math.min(...vals)), underpowered, missing, usable: usable.length };
}

/** Evaluate production gates. Every gate returns a pass flag and a plain reason. */
export function evaluateGates(version, toStage, nowMs, config = DEFAULT_CONFIG, { hasRollbackTarget = false } = {}) {
  const gates = [];
  const gate = (code, pass, why) => gates.push({ code, pass, why });
  const card = version.evaluationCard;
  gate('evaluation_card_present', Boolean(card), card ? 'Evaluation card present.' : 'No evaluation card.');
  if (card) {
    const ageDays = Math.floor((nowMs - Date.parse(card.evaluatedOn)) / DAY_MS);
    gate('evaluation_fresh', ageDays <= config.evaluationMaxAgeDays, `Evaluation is ${ageDays} days old; limit ${config.evaluationMaxAgeDays}.`);
  }
  if (toStage === 'production') {
    const g = card ? sliceGap(card.slices, config.gateMetric, config.minSliceN) : { gap: null, underpowered: [], missing: [], usable: 0 };
    gate('slices_evaluated', g.usable >= 2, g.usable >= 2 ? `${g.usable} slices have enough data.` : 'At least two slices with enough data are required.');
    gate('slices_not_underpowered', g.underpowered.length === 0, g.underpowered.length ? `Underpowered slices (n < ${config.minSliceN}): ${g.underpowered.join(', ')}.` : 'All slices meet the minimum size.');
    gate('slices_have_gate_metric', g.missing.length === 0, g.missing.length ? `Slices missing ${config.gateMetric}: ${g.missing.join(', ')}.` : 'All slices report the gate metric.');
    gate('slice_gap_within_limit', g.gap !== null && g.gap <= config.maxSliceGap, g.gap === null ? 'Gap could not be computed.' : `Largest ${config.gateMetric} gap between slices is ${g.gap}; limit ${config.maxSliceGap}.`);
    const personal = version.datasets.filter((d) => d.containsPersonalData);
    gate('no_unreviewed_personal_data', personal.every((d) => d.dpiaRef), personal.length ? 'Datasets with personal data need a data-protection assessment reference.' : 'No dataset is marked as containing personal data.');
    gate('baseline_recorded', !config.requireBaselineForProduction || Boolean(version.baseline), version.baseline ? 'Baseline distributions recorded for drift monitoring.' : 'No baseline for drift monitoring.');
    gate('rollback_target_known', hasRollbackTarget || version.firstProduction === true, hasRollbackTarget ? 'A previous production version exists to roll back to.' : version.firstProduction === true ? 'Declared as the first production version; rollback means withdrawal.' : 'No previous production version and not declared as first production.');
  }
  return { stage: toStage, passed: gates.every((x) => x.pass), gates };
}

// ---------------------------------------------------------------------------
// Validation of model and version records
// ---------------------------------------------------------------------------

export function validateModelInput(input, config = DEFAULT_CONFIG) {
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, errors: [{ field: 'body', code: 'not_object' }], value: null };
  for (const k of Object.keys(input)) if (!['id', 'name', 'purpose', 'riskTier', 'decisionMode'].includes(k)) errors.push({ field: k, code: 'unknown_field' });
  if (typeof input.id !== 'string' || !ID.test(input.id)) errors.push({ field: 'id', code: 'invalid' });
  const name = cleanText(input.name, 100);
  const purpose = cleanText(input.purpose, config.maxTextLength);
  if (!name) errors.push({ field: 'name', code: 'required' });
  if (!purpose) errors.push({ field: 'purpose', code: 'required' });
  if (!RISK_TIERS.includes(input.riskTier)) errors.push({ field: 'riskTier', code: 'invalid' });
  if (input.decisionMode !== 'advisory') errors.push({ field: 'decisionMode', code: 'must_be_advisory' });
  return errors.length ? { ok: false, errors, value: null } : { ok: true, errors: [], value: { id: input.id, name, purpose, riskTier: input.riskTier, decisionMode: 'advisory' } };
}

export function validateVersionInput(input, config = DEFAULT_CONFIG) {
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, errors: [{ field: 'body', code: 'not_object' }], value: null };
  for (const k of Object.keys(input)) if (!['version', 'artifact', 'datasets', 'evaluationCard', 'baseline', 'firstProduction'].includes(k)) errors.push({ field: k, code: 'unknown_field' });
  if (typeof input.version !== 'string' || !SEMVER.test(input.version)) errors.push({ field: 'version', code: 'invalid' });
  const a = input.artifact;
  let artifact = null;
  if (!a || typeof a !== 'object' || !DIGEST.test(a.digest || '') || !Number.isInteger(a.sizeBytes) || a.sizeBytes < 0 || !ID.test(a.format || '')) errors.push({ field: 'artifact', code: 'invalid' });
  else artifact = { digest: a.digest, sizeBytes: a.sizeBytes, format: a.format };
  const datasets = [];
  if (!Array.isArray(input.datasets) || input.datasets.length === 0) errors.push({ field: 'datasets', code: 'required' });
  else {
    input.datasets.forEach((d, i) => {
      const license = cleanText(d?.license, 60);
      if (!d || !ID.test(d.id || '') || !DIGEST.test(d.digest || '') || !license || typeof d.containsPersonalData !== 'boolean' || (d.dpiaRef !== undefined && !ID.test(d.dpiaRef))) {
        errors.push({ field: `datasets[${i}]`, code: 'invalid' });
      } else datasets.push({ id: d.id, digest: d.digest, license, synthetic: d.synthetic === true, containsPersonalData: d.containsPersonalData, ...(d.dpiaRef ? { dpiaRef: d.dpiaRef } : {}) });
    });
  }
  const card = validateEvaluationCard(input.evaluationCard, config);
  if (!card.ok) errors.push(...card.errors);
  let baseline = null;
  if (input.baseline !== undefined) {
    const b = input.baseline;
    const feats = b && typeof b.features === 'object' && !Array.isArray(b.features) ? Object.entries(b.features) : null;
    if (!feats || feats.length === 0 || feats.length > config.maxFeatures || !feats.every(([k, v]) => ID.test(k) && isCounts(v, config.maxBins))) errors.push({ field: 'baseline.features', code: 'invalid' });
    else if (b.metrics !== undefined && !(typeof b.metrics === 'object' && Object.values(b.metrics).every(isRate))) errors.push({ field: 'baseline.metrics', code: 'invalid' });
    else baseline = { features: Object.fromEntries(feats.map(([k, v]) => [k, [...v]])), metrics: { ...(b.metrics || {}) } };
  }
  return errors.length
    ? { ok: false, errors, value: null }
    : { ok: true, errors: [], value: { version: input.version, artifact, datasets, evaluationCard: card.value, baseline, firstProduction: input.firstProduction === true } };
}

export function validateObservation(input, config = DEFAULT_CONFIG) {
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, errors: [{ field: 'body', code: 'not_object' }], value: null };
  for (const k of Object.keys(input)) if (!['windowStart', 'windowEnd', 'n', 'features', 'missingRates', 'metrics'].includes(k)) errors.push({ field: k, code: 'unknown_field' });
  if (!isDate(input.windowStart) || !isDate(input.windowEnd) || input.windowStart > input.windowEnd) errors.push({ field: 'window', code: 'invalid' });
  if (!Number.isInteger(input.n) || input.n < 0) errors.push({ field: 'n', code: 'invalid' });
  const out = { windowStart: input.windowStart, windowEnd: input.windowEnd, n: input.n, features: {}, missingRates: {}, metrics: {} };
  const mapOf = (field, check, store) => {
    const v = input[field];
    if (v === undefined) return;
    if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length > config.maxFeatures) return errors.push({ field, code: 'invalid' });
    for (const [k, x] of Object.entries(v)) {
      if (!ID.test(k) || !check(x)) errors.push({ field: `${field}.${k.slice(0, 20)}`, code: 'invalid' });
      else store[k] = Array.isArray(x) ? [...x] : x;
    }
  };
  mapOf('features', (x) => isCounts(x, config.maxBins), out.features);
  mapOf('missingRates', isRate, out.missingRates);
  mapOf('metrics', isRate, out.metrics);
  return errors.length ? { ok: false, errors, value: null } : { ok: true, errors: [], value: out };
}

export function validateConfig(cfg) {
  const errors = [];
  if (!cfg || typeof cfg !== 'object') return { ok: false, errors: ['config_not_object'] };
  if (cfg.schemaVersion !== CONFIG_SCHEMA_VERSION) errors.push('schema_version_mismatch');
  if (typeof cfg.version !== 'string' || !SEMVER.test(cfg.version)) errors.push('version_invalid');
  if (typeof cfg.pseudonymSalt !== 'string' || cfg.pseudonymSalt.length < 8) errors.push('pseudonymSalt_short');
  for (const tier of RISK_TIERS) {
    const list = cfg.productionApprovals?.[tier];
    if (!Array.isArray(list) || list.length === 0 || !list.every((r) => ['reviewer', 'approver', 'admin'].includes(r))) errors.push(`productionApprovals_${tier}_invalid`);
  }
  if (cfg.productionApprovals?.high && cfg.productionApprovals.high.length < 3) errors.push('high_tier_needs_three_approvals');
  if (!Array.isArray(cfg.stagingApprovals) || cfg.stagingApprovals.length < 1) errors.push('stagingApprovals_invalid');
  const d = cfg.drift || {};
  if (!(d.psiWarn > 0 && d.psiAlert > d.psiWarn)) errors.push('psi_thresholds_order');
  if (!(d.missingRateWarn >= 0 && d.missingRateAlert > d.missingRateWarn)) errors.push('missing_thresholds_order');
  if (!(d.metricDropWarn >= 0 && d.metricDropAlert > d.metricDropWarn)) errors.push('metric_thresholds_order');
  if (!Number.isInteger(d.minSampleSize) || d.minSampleSize < 30) errors.push('minSampleSize_min_30');
  if (!Number.isInteger(cfg.minSliceN) || cfg.minSliceN < 30) errors.push('minSliceN_min_30');
  if (!(cfg.maxSliceGap > 0 && cfg.maxSliceGap <= 0.3)) errors.push('maxSliceGap_range');
  if (!(cfg.evaluationMaxAgeDays > 0)) errors.push('evaluationMaxAgeDays_positive');
  return { ok: errors.length === 0, errors };
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

const CAPABILITIES = Object.freeze({
  register: ['developer', 'reviewer', 'approver', 'admin'],
  observe: ['developer', 'reviewer', 'approver', 'admin'],
  request: ['developer', 'reviewer', 'approver', 'admin'],
  approve: ['reviewer', 'approver', 'admin'],
  rollback: ['approver', 'admin'],
  incident: ['reviewer', 'approver', 'admin'],
  view: ['viewer', 'developer', 'reviewer', 'approver', 'admin'],
  configure: ['admin'],
  exportAudit: ['approver', 'admin'],
});

export function createModelRegistry({ config = DEFAULT_CONFIG, now = () => Date.now() } = {}) {
  const first = validateConfig(config);
  if (!first.ok) throw new ModelRegistryError('invalid_config', 'Configuration rejected', first.errors);
  let active = config;
  const configHistory = [config];
  const models = new Map();
  const requests = new Map();
  const incidents = new Map();
  const audit = [];
  let reqCounter = 0;
  let incCounter = 0;
  const iso = () => new Date(now()).toISOString();
  const pseudonym = (id) => `u_${fnv1a64(`${active.pseudonymSalt}|${id}`).slice(0, 12)}`;

  const requireRole = (actor, capability) => {
    if (!actor || typeof actor.id !== 'string' || !actor.id || !ROLES.includes(actor.role)) throw new ModelRegistryError('unauthenticated', 'A valid actor is required');
    if (!CAPABILITIES[capability].includes(actor.role)) throw new ModelRegistryError('forbidden', `Role ${actor.role} may not ${capability}`);
  };

  const record = (type, actor, data) => {
    const prev = audit.length ? audit[audit.length - 1].hash : 'genesis';
    const entry = { seq: audit.length + 1, at: iso(), type, actorRef: actor ? pseudonym(actor.id) : 'system', actorRole: actor ? actor.role : 'system', configVersion: active.version, data: data || {}, prevHash: prev };
    entry.hash = fnv1a64(`${prev}|${stableStringify({ ...entry, hash: undefined })}`);
    audit.push(entry);
  };

  const getModel = (id) => {
    const m = models.get(id);
    if (!m) throw new ModelRegistryError('not_found', 'Model not found');
    return m;
  };
  const getVersion = (m, v) => {
    const x = m.versions.get(v);
    if (!x) throw new ModelRegistryError('not_found', 'Version not found');
    return x;
  };

  const viewVersion = (m, v) => ({
    version: v.version,
    stage: v.stage,
    artifact: { ...v.artifact },
    datasets: v.datasets.map((d) => ({ ...d })),
    evaluationCard: JSON.parse(JSON.stringify(v.evaluationCard)),
    hasBaseline: Boolean(v.baseline),
    lastDrift: v.lastDrift ? { status: v.lastDrift.status, at: v.lastDrift.at, reasons: [...v.lastDrift.reasons] } : null,
    registeredAt: v.registeredAt,
    modelId: m.id,
  });

  const productionOf = (m) => [...m.versions.values()].find((v) => v.stage === 'production') || null;

  return {
    get config() {
      return active;
    },

    registerModel(actor, input) {
      requireRole(actor, 'register');
      const c = validateModelInput(input, active);
      if (!c.ok) throw new ModelRegistryError('validation_failed', 'Model rejected by validation', c.errors);
      if (models.has(c.value.id)) throw new ModelRegistryError('exists', 'Model id already registered');
      models.set(c.value.id, { ...c.value, ownerRef: pseudonym(actor.id), versions: new Map(), productionHistory: [], createdAt: iso() });
      record('model.registered', actor, { modelId: c.value.id, riskTier: c.value.riskTier });
      return { id: c.value.id, riskTier: c.value.riskTier };
    },

    registerVersion(actor, modelId, input) {
      requireRole(actor, 'register');
      const m = getModel(modelId);
      const c = validateVersionInput(input, active);
      if (!c.ok) throw new ModelRegistryError('validation_failed', 'Version rejected by validation', c.errors);
      if (m.versions.has(c.value.version)) throw new ModelRegistryError('immutable_version', 'A registered version can not be changed; register a new version');
      m.versions.set(c.value.version, { ...c.value, stage: 'registered', registeredAt: iso(), registeredBy: pseudonym(actor.id), lastDrift: null, observations: [] });
      record('version.registered', actor, { modelId, version: c.value.version, digest: c.value.artifact.digest });
      return viewVersion(m, m.versions.get(c.value.version));
    },

    /** Run the gates and open a promotion request. Blocked requests can be re-checked. */
    requestPromotion(actor, modelId, version, toStage, justification) {
      requireRole(actor, 'request');
      const m = getModel(modelId);
      const v = getVersion(m, version);
      if (!['staging', 'production'].includes(toStage)) throw new ModelRegistryError('invalid_stage', 'Target stage must be staging or production');
      if (toStage === 'staging' && v.stage !== 'registered') throw new ModelRegistryError('invalid_transition', `Cannot move a ${v.stage} version to staging`);
      if (toStage === 'production' && v.stage !== 'staging') throw new ModelRegistryError('invalid_transition', 'A version must be in staging before production');
      const why = cleanText(justification, active.maxTextLength);
      if (!why) throw new ModelRegistryError('note_required', 'A justification is required');
      const gates = evaluateGates(v, toStage, now(), active, { hasRollbackTarget: m.productionHistory.length > 0 || Boolean(productionOf(m)) });
      reqCounter += 1;
      const id = `PR-${String(reqCounter).padStart(5, '0')}`;
      const needed = toStage === 'production' ? [...active.productionApprovals[m.riskTier]] : [...active.stagingApprovals];
      const req = { id, modelId, version, toStage, justification: why, requestedBy: pseudonym(actor.id), requestedAt: iso(), gates, needed, approvals: [], status: gates.passed ? 'pending' : 'blocked', configVersion: active.version };
      requests.set(id, req);
      record('promotion.requested', actor, { id, modelId, version, toStage, gatesPassed: gates.passed });
      return JSON.parse(JSON.stringify(req));
    },

    /** Re-run the gates for a blocked or pending request, for example after a fixed card. */
    recheck(actor, requestId) {
      requireRole(actor, 'request');
      const req = requests.get(requestId);
      if (!req) throw new ModelRegistryError('not_found', 'Request not found');
      if (!['blocked', 'pending'].includes(req.status)) throw new ModelRegistryError('invalid_transition', `Request is ${req.status}`);
      const m = getModel(req.modelId);
      req.gates = evaluateGates(getVersion(m, req.version), req.toStage, now(), active, { hasRollbackTarget: m.productionHistory.length > 0 || Boolean(productionOf(m)) });
      req.status = req.gates.passed ? 'pending' : 'blocked';
      record('promotion.rechecked', actor, { id: requestId, gatesPassed: req.gates.passed });
      return JSON.parse(JSON.stringify(req));
    },

    /** One human decision. Each required role slot needs a different person; never the requester. */
    decidePromotion(actor, requestId, decision, note) {
      requireRole(actor, 'approve');
      const req = requests.get(requestId);
      if (!req) throw new ModelRegistryError('not_found', 'Request not found');
      if (req.status === 'blocked') throw new ModelRegistryError('gates_failed', 'Gates have not passed');
      if (req.status !== 'pending') throw new ModelRegistryError('invalid_transition', `Request is ${req.status}`);
      const ref = pseudonym(actor.id);
      if (ref === req.requestedBy) throw new ModelRegistryError('conflict_of_interest', 'The requester can not decide their own request');
      if (req.approvals.some((a) => a.ref === ref)) throw new ModelRegistryError('duplicate_decision', 'Each person can decide once');
      if (!['approve', 'reject'].includes(decision)) throw new ModelRegistryError('invalid_decision', 'Unknown decision');
      const text = cleanText(typeof note === 'string' ? note : '', active.maxTextLength);
      if (decision === 'reject') {
        if (!text) throw new ModelRegistryError('note_required', 'A reason is required to reject');
        req.status = 'rejected';
        req.decidedAt = iso();
        record('promotion.rejected', actor, { id: requestId });
        return JSON.parse(JSON.stringify(req));
      }
      // Re-check gates at decision time so a stale evaluation can not slip through.
      const m = getModel(req.modelId);
      const v = getVersion(m, req.version);
      const gates = evaluateGates(v, req.toStage, now(), active, { hasRollbackTarget: m.productionHistory.length > 0 || Boolean(productionOf(m)) });
      if (!gates.passed) {
        req.gates = gates;
        req.status = 'blocked';
        record('promotion.blocked_at_decision', actor, { id: requestId });
        throw new ModelRegistryError('gates_failed', 'Gates no longer pass');
      }
      const usedRoles = req.approvals.map((a) => a.role);
      const open = [...req.needed];
      for (const r of usedRoles) open.splice(open.indexOf(r), 1);
      // The most specific open slot this person can fill: their own role, or admin covering any.
      const slot = open.includes(actor.role) ? actor.role : actor.role === 'admin' && open.length ? open[0] : null;
      if (!slot) throw new ModelRegistryError('role_not_needed', 'No open approval slot for this role');
      req.approvals.push({ ref, role: slot, actualRole: actor.role, at: iso() });
      if (req.approvals.length === req.needed.length) {
        req.status = 'approved';
        req.decidedAt = iso();
        if (req.toStage === 'production') {
          const current = productionOf(m);
          if (current) {
            current.stage = 'staging';
            m.productionHistory.push(current.version);
          }
        }
        v.stage = req.toStage;
        v.promotedAt = iso();
        record('promotion.applied', actor, { id: requestId, modelId: req.modelId, version: req.version, toStage: req.toStage });
      } else record('promotion.approval', actor, { id: requestId, slot });
      return JSON.parse(JSON.stringify(req));
    },

    /** Record an aggregate observation, assess drift, and open an incident on alert. */
    recordObservation(actor, modelId, version, input) {
      requireRole(actor, 'observe');
      const m = getModel(modelId);
      const v = getVersion(m, version);
      const c = validateObservation(input, active);
      if (!c.ok) throw new ModelRegistryError('validation_failed', 'Observation rejected by validation', c.errors);
      if (v.stage !== 'production' && v.stage !== 'staging') throw new ModelRegistryError('invalid_transition', 'Only staging or production versions are monitored');
      const result = assessDrift(v.baseline, c.value, active);
      v.lastDrift = { status: result.status, reasons: result.reasons, at: iso() };
      v.observations.push({ windowEnd: c.value.windowEnd, n: c.value.n, status: result.status });
      if (v.observations.length > 100) v.observations.shift();
      record('drift.assessed', actor, { modelId, version, status: result.status, signals: result.signals.filter((s) => s.level !== 'ok').length });
      let incident = null;
      if (result.status === 'alert') {
        const dup = [...incidents.values()].find((i) => i.modelId === modelId && i.version === version && i.state !== 'resolved');
        if (dup) incident = dup.id;
        else {
          incCounter += 1;
          const id = `INC-${String(incCounter).padStart(5, '0')}`;
          incidents.set(id, { id, modelId, version, openedAt: iso(), state: 'open', reasons: result.reasons, recommendation: { advisory: true, action: v.stage === 'production' && m.productionHistory.length ? 'consider_rollback' : 'investigate', note: 'A human decides. Nothing was changed automatically.' }, history: [] });
          incident = id;
          record('incident.opened', null, { id, modelId, version });
        }
      }
      return { ...result, incidentId: incident };
    },

    acknowledgeIncident(actor, id, note) {
      requireRole(actor, 'incident');
      const i = incidents.get(id);
      if (!i) throw new ModelRegistryError('not_found', 'Incident not found');
      if (i.state !== 'open') throw new ModelRegistryError('invalid_transition', `Incident is ${i.state}`);
      i.state = 'acknowledged';
      i.history.push({ at: iso(), by: pseudonym(actor.id), event: 'acknowledged', note: cleanText(note, active.maxTextLength) || null });
      record('incident.acknowledged', actor, { id });
      return JSON.parse(JSON.stringify(i));
    },

    resolveIncident(actor, id, note) {
      requireRole(actor, 'incident');
      const i = incidents.get(id);
      if (!i) throw new ModelRegistryError('not_found', 'Incident not found');
      if (i.state === 'resolved') throw new ModelRegistryError('invalid_transition', 'Incident already resolved');
      const text = cleanText(note, active.maxTextLength);
      if (!text) throw new ModelRegistryError('note_required', 'A resolution note is required');
      i.state = 'resolved';
      i.history.push({ at: iso(), by: pseudonym(actor.id), event: 'resolved', note: text });
      record('incident.resolved', actor, { id });
      return JSON.parse(JSON.stringify(i));
    },

    /** Human rollback: previous production version returns, or production is withdrawn. */
    rollback(actor, modelId, reason) {
      requireRole(actor, 'rollback');
      const m = getModel(modelId);
      const current = productionOf(m);
      if (!current) throw new ModelRegistryError('invalid_transition', 'No production version to roll back');
      const text = cleanText(reason, active.maxTextLength);
      if (!text) throw new ModelRegistryError('note_required', 'A reason is required');
      current.stage = 'rejected';
      let restored = null;
      while (m.productionHistory.length) {
        const prev = m.versions.get(m.productionHistory.pop());
        if (prev && prev.stage === 'staging') {
          prev.stage = 'production';
          restored = prev.version;
          break;
        }
      }
      record('model.rolled_back', actor, { modelId, from: current.version, to: restored });
      return { modelId, from: current.version, restored, withdrawn: restored === null };
    },

    getModel(actor, id) {
      requireRole(actor, 'view');
      const m = getModel(id);
      return { id: m.id, name: m.name, purpose: m.purpose, riskTier: m.riskTier, decisionMode: m.decisionMode, versions: [...m.versions.values()].sort((a, b) => cmp(a.version, b.version)).map((v) => viewVersion(m, v)) };
    },

    /** Everything the console needs, as plain data with text status words. */
    consoleSummary(actor) {
      requireRole(actor, 'view');
      const rows = [...models.values()]
        .sort((a, b) => cmp(a.id, b.id))
        .map((m) => {
          const prod = productionOf(m);
          const ageDays = prod ? Math.floor((now() - Date.parse(prod.evaluationCard.evaluatedOn)) / DAY_MS) : null;
          return {
            modelId: m.id,
            riskTier: m.riskTier,
            productionVersion: prod ? prod.version : null,
            driftStatus: prod?.lastDrift ? prod.lastDrift.status : prod ? 'not_assessed' : 'no_production',
            evaluationAgeDays: ageDays,
            evaluationStale: ageDays !== null && ageDays > active.evaluationMaxAgeDays,
            openIncidents: [...incidents.values()].filter((i) => i.modelId === m.id && i.state !== 'resolved').length,
            pendingRequests: [...requests.values()].filter((r) => r.modelId === m.id && ['pending', 'blocked'].includes(r.status)).length,
          };
        });
      return { configVersion: active.version, rows };
    },

    listIncidents(actor, { state } = {}) {
      requireRole(actor, 'view');
      return [...incidents.values()].filter((i) => !state || i.state === state).sort((a, b) => cmp(a.id, b.id)).map((i) => JSON.parse(JSON.stringify(i)));
    },

    setConfig(actor, next) {
      requireRole(actor, 'configure');
      const c = validateConfig(next);
      if (!c.ok) throw new ModelRegistryError('invalid_config', 'Configuration rejected', c.errors);
      if (configHistory.some((x) => x.version === next.version)) throw new ModelRegistryError('version_exists', 'Configuration versions are immutable; use a new version');
      const from = active.version;
      active = Object.freeze({ ...next });
      configHistory.push(active);
      record('config.changed', actor, { from, to: next.version });
      return active.version;
    },

    rollbackConfig(actor, version) {
      requireRole(actor, 'configure');
      const t = configHistory.find((x) => x.version === version);
      if (!t) throw new ModelRegistryError('unknown_version', 'No such configuration version');
      const from = active.version;
      active = t;
      record('config.rolled_back', actor, { from, to: version });
      return active.version;
    },

    configVersions() {
      return configHistory.map((x) => x.version);
    },

    verifyAudit() {
      let prev = 'genesis';
      for (const e of audit) {
        const expected = fnv1a64(`${prev}|${stableStringify({ ...e, hash: undefined })}`);
        if (e.prevHash !== prev || e.hash !== expected) return { ok: false, brokenAt: e.seq };
        prev = e.hash;
      }
      return { ok: true, entries: audit.length, head: prev };
    },

    exportAudit(actor) {
      requireRole(actor, 'exportAudit');
      const verification = this.verifyAudit();
      record('audit.exported', actor, { entries: audit.length });
      return { schema: 'model-registry-audit/1', exportedAt: iso(), verification, entries: audit.map((e) => JSON.parse(JSON.stringify(e))) };
    },

    _auditForTest() {
      return audit;
    },
  };
}

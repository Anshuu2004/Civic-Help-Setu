/**
 * Privacy-preserving analytics sandbox with synthetic civic datasets (#2827).
 *
 * A pure, in-memory, dependency-free engine that:
 *  - generates SYNTHETIC complaint/service datasets from a declared schema and a seeded
 *    generator (no production rows are ever read);
 *  - builds the generator profile from already-aggregated counts with Laplace noise,
 *    small-cell suppression and a tracked privacy budget;
 *  - tests disclosure risk before release (k-anonymity, uniqueness, l-diversity, and a
 *    copy check against salted reference fingerprints supplied by the data owner);
 *  - serves contributors and analysts only from RELEASED synthetic datasets, and refuses
 *    every role access to production-classified sources, auditing each attempt.
 *
 * Boundaries (see docs/privacy-preserving-analytics-sandbox.md):
 *  - Synthetic generation reduces disclosure risk; it does not prove there is none. The
 *    risk report is evidence for a human steward, who approves release.
 *  - The built-in profile is a hand-written illustration, not a statistic about any place.
 *  - The Laplace mechanism here uses a seeded non-cryptographic generator so tests are
 *    reproducible. A real deployment must draw noise from a secure source.
 *  - The audit hash is FNV-1a 64 bit: tamper-evident for casual edits, not cryptographic.
 */

export const CONFIG_SCHEMA_VERSION = 1;
export const ROLES = Object.freeze(['analyst', 'contributor', 'steward', 'admin']);

/** Synthetic complaint schema. No free text, no names, nothing finer than a ward code. */
export const COMPLAINT_SCHEMA = Object.freeze({
  categories: Object.freeze(['water_supply', 'road_damage', 'street_light', 'waste_collection', 'drainage', 'noise', 'public_toilet', 'other']),
  wards: Object.freeze(['W01', 'W02', 'W03', 'W04', 'W05', 'W06', 'W07', 'W08', 'W09', 'W10', 'W11', 'W12']),
  channels: Object.freeze(['web', 'phone', 'counter', 'app']),
  priorities: Object.freeze(['low', 'normal', 'high']),
  statuses: Object.freeze(['open', 'in_progress', 'resolved', 'closed_no_action']),
  fields: Object.freeze(['record_id', 'category', 'ward_code', 'channel', 'priority', 'status', 'created_minute', 'resolution_days']),
});

const uniform = (list) => Object.fromEntries(list.map((x) => [x, 1 / list.length]));
/** Hand-written illustration. Not a statistic about any real place or service. */
export const DEFAULT_PROFILE = Object.freeze({
  id: 'illustrative-profile-1',
  category: Object.freeze({ water_supply: 0.2, road_damage: 0.18, street_light: 0.14, waste_collection: 0.16, drainage: 0.1, noise: 0.05, public_toilet: 0.07, other: 0.1 }),
  ward_code: Object.freeze(uniform(COMPLAINT_SCHEMA.wards)),
  channel: Object.freeze({ web: 0.3, phone: 0.3, counter: 0.15, app: 0.25 }),
  priority: Object.freeze({ low: 0.3, normal: 0.55, high: 0.15 }),
  status: Object.freeze({ open: 0.2, in_progress: 0.2, resolved: 0.55, closed_no_action: 0.05 }),
  meanResolutionDays: Object.freeze({ water_supply: 5, road_damage: 20, street_light: 7, waste_collection: 3, drainage: 12, noise: 10, public_toilet: 6, other: 8 }),
});

export const DEFAULT_CONFIG = Object.freeze({
  schemaVersion: CONFIG_SCHEMA_VERSION,
  version: '1.0.0',
  pseudonymSalt: 'synthetic-dev-salt-change-in-deployment',
  minRows: 1000,
  maxRows: 50000,
  maxOpenDatasetsPerActor: 5,
  retentionDays: 90,
  minCellSize: 5, // aggregate results and profile cells under this are suppressed
  maxGroupBy: 2,
  maxRecordPage: 500,
  maxQueriesPerActor: 200,
  privacy: Object.freeze({ epsilonTotal: 1.0, minEpsilonPerRelease: 0.1, maxEpsilonPerRelease: 0.5 }),
  risk: Object.freeze({
    quasiIdentifiers: Object.freeze(['ward_code', 'category']),
    sensitiveField: 'status',
    minK: 5,
    maxUniqueRate: 0.01,
    minL: 2,
    maxCopyRate: 0.001,
    fidelityTolerance: 0.05, // max absolute gap between profile and dataset marginals
  }),
  maxTextLength: 200,
});

export class SandboxError extends Error {
  constructor(code, message, details) {
    super(message || code);
    this.name = 'SandboxError';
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

/** Seeded PRNG (mulberry32). */
export function createRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function laplace(rng, scale) {
  let u = rng() - 0.5;
  const limit = 0.5 - 1e-12;
  if (u > limit) u = limit;
  if (u < -limit) u = -limit;
  return -scale * Math.sign(u) * Math.log(1 - 2 * Math.abs(u));
}

function pick(rng, weights, order) {
  const r = rng();
  let acc = 0;
  for (const k of order) {
    acc += weights[k];
    if (r < acc) return k;
  }
  return order[order.length - 1];
}

const DIMENSIONS = Object.freeze([
  ['category', 'categories'],
  ['ward_code', 'wards'],
  ['channel', 'channels'],
  ['priority', 'priorities'],
  ['status', 'statuses'],
]);

// ---------------------------------------------------------------------------
// Profiles (the only thing that may be derived from real aggregates)
// ---------------------------------------------------------------------------

export function validateProfile(profile) {
  const errors = [];
  if (!profile || typeof profile !== 'object') return { ok: false, errors: ['profile_not_object'] };
  for (const [dim, key] of DIMENSIONS) {
    const w = profile[dim];
    const allowed = COMPLAINT_SCHEMA[key];
    if (!w || typeof w !== 'object') {
      errors.push(`${dim}_missing`);
      continue;
    }
    if (Object.keys(w).some((k) => !allowed.includes(k))) errors.push(`${dim}_unknown_value`);
    const sum = allowed.reduce((s, k) => s + (w[k] ?? 0), 0);
    if (allowed.some((k) => !((w[k] ?? 0) >= 0)) || Math.abs(sum - 1) > 1e-4) errors.push(`${dim}_weights_must_sum_to_1`);
  }
  const m = profile.meanResolutionDays;
  if (!m || COMPLAINT_SCHEMA.categories.some((c) => !(m[c] >= 1 && m[c] <= 365))) errors.push('meanResolutionDays_invalid');
  return { ok: errors.length === 0, errors };
}

/**
 * Release a noisy profile from aggregate counts. `counts` has the same dimensions as a
 * profile but holds integer counts that an approved offline job already aggregated. Row-level
 * data, unknown keys and negative or fractional counts are rejected. Each cell gets Laplace
 * noise with scale 5/epsilon (a record changes one cell in each of the five histograms by one,
 * so epsilon is split across them), cells under minCellSize
 * after noise are suppressed to zero, and weights are renormalised. Resolution means are
 * coarsened to 5-day steps but are NOT differentially private: supply only means that the data
 * owner has already approved for release. The caller must spend epsilon from a PrivacyBudget.
 */
export function buildProfile(counts, { epsilon, seed, id }, config = DEFAULT_CONFIG) {
  const p = config.privacy;
  if (!(epsilon >= p.minEpsilonPerRelease && epsilon <= p.maxEpsilonPerRelease)) {
    throw new SandboxError('epsilon_out_of_range', `Epsilon must be between ${p.minEpsilonPerRelease} and ${p.maxEpsilonPerRelease}`);
  }
  if (!Number.isInteger(seed)) throw new SandboxError('invalid_seed', 'An integer seed is required');
  if (typeof id !== 'string' || !ID.test(id)) throw new SandboxError('invalid_id', 'Profile id invalid');
  if (!counts || typeof counts !== 'object' || Array.isArray(counts)) throw new SandboxError('invalid_counts', 'Counts must be an object of aggregates');
  const allowedTop = new Set([...DIMENSIONS.map(([d]) => d), 'meanResolutionDays']);
  for (const k of Object.keys(counts)) if (!allowedTop.has(k)) throw new SandboxError('invalid_counts', 'Unknown aggregate key (row-level data is not accepted)');
  const rng = createRng(seed);
  // Five histograms are released from the same records, so epsilon is split across them
  // (sequential composition): each histogram gets epsilon / 5, and the noise scale is 5 / epsilon.
  const scale = DIMENSIONS.length / epsilon;
  const out = { id };
  const suppressed = {};
  for (const [dim, key] of DIMENSIONS) {
    const allowed = COMPLAINT_SCHEMA[key];
    const c = counts[dim];
    if (!c || typeof c !== 'object' || Array.isArray(c)) throw new SandboxError('invalid_counts', `${dim} counts missing`);
    for (const k of Object.keys(c)) if (!allowed.includes(k)) throw new SandboxError('invalid_counts', `${dim} has an unknown value`);
    const noisy = allowed.map((k) => {
      const v = c[k] ?? 0;
      if (!Number.isInteger(v) || v < 0) throw new SandboxError('invalid_counts', `${dim} counts must be non-negative integers`);
      return [k, Math.max(0, v + laplace(rng, scale))];
    });
    const kept = noisy.map(([k, v]) => [k, v >= config.minCellSize ? v : 0]);
    suppressed[dim] = noisy.filter(([, v]) => v < config.minCellSize).length;
    const total = kept.reduce((s, [, v]) => s + v, 0);
    if (total === 0) throw new SandboxError('insufficient_counts', `${dim} has too few counts to release safely`);
    out[dim] = Object.fromEntries(kept.map(([k, v]) => [k, round(v / total, 6)]));
  }
  const means = counts.meanResolutionDays;
  if (!means || COMPLAINT_SCHEMA.categories.some((c) => !(means[c] >= 1 && means[c] <= 365))) throw new SandboxError('invalid_counts', 'meanResolutionDays must cover every category (1..365)');
  out.meanResolutionDays = Object.fromEntries(COMPLAINT_SCHEMA.categories.map((c) => [c, Math.max(5, Math.round(means[c] / 5) * 5)]));
  const check = validateProfile(out);
  if (!check.ok) throw new SandboxError('profile_invalid', 'Released profile failed validation', check.errors);
  return { profile: out, epsilon, noiseScale: round(scale, 3), suppressedCells: suppressed, mechanism: 'laplace_seeded_non_cryptographic' };
}

/** Tracks epsilon spent across releases (sequential composition). */
export function createPrivacyBudget(total) {
  let spent = 0;
  const ledger = [];
  return {
    get total() {
      return total;
    },
    get spent() {
      return round(spent, 6);
    },
    get remaining() {
      return round(total - spent, 6);
    },
    spend(epsilon, label) {
      if (!(epsilon > 0)) throw new SandboxError('epsilon_out_of_range', 'Epsilon must be positive');
      if (spent + epsilon > total + 1e-9) throw new SandboxError('budget_exhausted', 'Privacy budget exhausted');
      spent += epsilon;
      ledger.push({ label, epsilon });
      return round(total - spent, 6);
    },
    ledger: () => ledger.map((l) => ({ ...l })),
  };
}

// ---------------------------------------------------------------------------
// Generation
// ---------------------------------------------------------------------------

/** Deterministic synthetic dataset. Every record is marked and carries a SYN- id. */
export function generateDataset(profile, { seed, rows }, config = DEFAULT_CONFIG) {
  const check = validateProfile(profile);
  if (!check.ok) throw new SandboxError('profile_invalid', 'Profile rejected', check.errors);
  if (!Number.isInteger(seed)) throw new SandboxError('invalid_seed', 'An integer seed is required');
  if (!Number.isInteger(rows) || rows < config.minRows || rows > config.maxRows) throw new SandboxError('invalid_rows', `Rows must be ${config.minRows}..${config.maxRows}`);
  const rng = createRng(seed);
  const records = [];
  for (let i = 0; i < rows; i += 1) {
    const category = pick(rng, profile.category, COMPLAINT_SCHEMA.categories);
    const ward = pick(rng, profile.ward_code, COMPLAINT_SCHEMA.wards);
    const channel = pick(rng, profile.channel, COMPLAINT_SCHEMA.channels);
    const priority = pick(rng, profile.priority, COMPLAINT_SCHEMA.priorities);
    const status = pick(rng, profile.status, COMPLAINT_SCHEMA.statuses);
    const minute = Math.floor(rng() * 525600); // minute of a 365-day year, so exact matches are meaningful
    // Exponential resolution time around the category mean, independent of ward by design.
    const res = status === 'resolved' ? Math.min(365, Math.max(0, Math.round(-profile.meanResolutionDays[category] * Math.log(1 - rng() * 0.999)))) : null;
    records.push({ record_id: `SYN-${String(i + 1).padStart(6, '0')}`, category, ward_code: ward, channel, priority, status, created_minute: minute, resolution_days: res });
  }
  const profileHash = fnv1a64(stableStringify(profile));
  return {
    synthetic: true,
    generator: 'complaints-synthetic/1',
    seed,
    profileId: profile.id,
    profileHash,
    rows,
    datasetHash: fnv1a64(stableStringify(records)),
    records,
  };
}

/** Largest absolute gap between the profile and the dataset for each marginal. */
export function fidelityReport(dataset, profile) {
  const dims = {};
  let worst = 0;
  for (const [dim, key] of DIMENSIONS) {
    const counts = Object.fromEntries(COMPLAINT_SCHEMA[key].map((k) => [k, 0]));
    for (const r of dataset.records) counts[r[dim]] += 1;
    let max = 0;
    for (const k of COMPLAINT_SCHEMA[key]) max = Math.max(max, Math.abs(counts[k] / dataset.rows - (profile[dim][k] ?? 0)));
    dims[dim] = round(max);
    worst = Math.max(worst, max);
  }
  // Is resolution time unrelated to ward? Compare per-ward mean to overall mean, relative.
  const res = dataset.records.filter((r) => r.resolution_days !== null);
  const overall = res.reduce((s, r) => s + r.resolution_days, 0) / (res.length || 1);
  const byWard = {};
  for (const r of res) (byWard[r.ward_code] ||= []).push(r.resolution_days);
  let wardSpread = 0;
  for (const w of Object.keys(byWard)) {
    if (byWard[w].length < 30) continue;
    wardSpread = Math.max(wardSpread, Math.abs(byWard[w].reduce((s, x) => s + x, 0) / byWard[w].length - overall) / (overall || 1));
  }
  return { marginalMaxGap: round(worst), perDimension: dims, wardResolutionSpread: round(wardSpread), note: 'Ward effects on resolution time are not modelled; a large spread would indicate a generator bug.' };
}

// ---------------------------------------------------------------------------
// Disclosure risk
// ---------------------------------------------------------------------------

/** Salted fingerprints of records for the copy check. Run by the data owner, offline. */
export function fingerprintRecords(records, salt, fields = COMPLAINT_SCHEMA.fields.filter((f) => f !== 'record_id')) {
  return records.map((r) => fnv1a64(`${salt}|${fields.map((f) => String(r[f])).join('|')}`));
}

/**
 * Disclosure-risk evidence for a human steward: k-anonymity over the quasi-identifiers,
 * uniqueness, l-diversity of the sensitive field, and (optionally) the share of records that
 * exactly match a reference fingerprint. The report says whether each threshold is met; it
 * does not prove that no risk exists.
 */
export function assessDisclosureRisk(dataset, { referenceFingerprints = null, salt = null } = {}, config = DEFAULT_CONFIG) {
  const r = config.risk;
  const classes = new Map();
  for (const rec of dataset.records) {
    const key = r.quasiIdentifiers.map((q) => String(rec[q])).join('|');
    const c = classes.get(key) || { n: 0, sens: new Set() };
    c.n += 1;
    c.sens.add(rec[r.sensitiveField]);
    classes.set(key, c);
  }
  const sizes = [...classes.values()].map((c) => c.n);
  const k = Math.min(...sizes);
  const uniqueRate = sizes.filter((n) => n === 1).reduce((s, n) => s + n, 0) / dataset.rows;
  const l = Math.min(...[...classes.values()].map((c) => c.sens.size));
  const checks = [
    { code: 'k_anonymity', pass: k >= r.minK, value: k, threshold: r.minK, why: `Smallest group on ${r.quasiIdentifiers.join(' + ')} has ${k} records.` },
    { code: 'unique_rate', pass: uniqueRate <= r.maxUniqueRate, value: round(uniqueRate), threshold: r.maxUniqueRate, why: `${round(uniqueRate * 100, 2)} percent of records are alone in their group.` },
    { code: 'l_diversity', pass: l >= r.minL, value: l, threshold: r.minL, why: `Every group has at least ${l} distinct ${r.sensitiveField} values.` },
  ];
  if (referenceFingerprints) {
    if (typeof salt !== 'string' || salt.length < 8) throw new SandboxError('salt_required', 'A salt of at least 8 characters is required for the copy check');
    const ref = new Set(referenceFingerprints);
    const mine = fingerprintRecords(dataset.records, salt);
    const copies = mine.filter((f) => ref.has(f)).length;
    const rate = copies / dataset.rows;
    checks.push({ code: 'copy_rate', pass: rate <= r.maxCopyRate, value: round(rate, 6), threshold: r.maxCopyRate, why: `${copies} synthetic records match a reference record exactly.` });
  } else {
    checks.push({ code: 'copy_rate', pass: false, value: null, threshold: r.maxCopyRate, why: 'No reference fingerprints supplied; the copy check was not run.' });
  }
  return { advisory: true, rows: dataset.rows, datasetHash: dataset.datasetHash, passed: checks.every((c) => c.pass), checks, configVersion: config.version, note: 'Passing is evidence for a steward, not a guarantee of safety.' };
}

// ---------------------------------------------------------------------------
// Aggregate queries (analyst surface)
// ---------------------------------------------------------------------------

const METRICS = ['count', 'resolved_share', 'mean_resolution_days'];
const FILTERABLE = ['category', 'ward_code', 'channel', 'priority', 'status'];

export function aggregate(dataset, spec, config = DEFAULT_CONFIG) {
  if (!spec || typeof spec !== 'object') throw new SandboxError('invalid_query', 'Query must be an object');
  for (const k of Object.keys(spec)) if (!['groupBy', 'metric', 'filter'].includes(k)) throw new SandboxError('invalid_query', 'Unknown query key');
  const groupBy = spec.groupBy || [];
  if (!Array.isArray(groupBy) || groupBy.length > config.maxGroupBy || groupBy.some((g) => !FILTERABLE.includes(g)) || new Set(groupBy).size !== groupBy.length) throw new SandboxError('invalid_query', 'groupBy invalid');
  if (!METRICS.includes(spec.metric)) throw new SandboxError('invalid_query', 'Unknown metric');
  const filter = spec.filter || {};
  if (typeof filter !== 'object' || Array.isArray(filter) || Object.keys(filter).some((k) => !FILTERABLE.includes(k) || typeof filter[k] !== 'string')) throw new SandboxError('invalid_query', 'filter invalid');
  const groups = new Map();
  for (const r of dataset.records) {
    if (Object.entries(filter).some(([k, v]) => r[k] !== v)) continue;
    const key = groupBy.map((g) => r[g]).join('|');
    const g = groups.get(key) || { n: 0, resolved: 0, resSum: 0, resN: 0 };
    g.n += 1;
    if (r.status === 'resolved') g.resolved += 1;
    if (r.resolution_days !== null) {
      g.resSum += r.resolution_days;
      g.resN += 1;
    }
    groups.set(key, g);
  }
  let suppressed = 0;
  const rows = [];
  for (const [key, g] of [...groups.entries()].sort((a, b) => cmp(a[0], b[0]))) {
    if (g.n < config.minCellSize) {
      suppressed += 1;
      continue;
    }
    const row = Object.fromEntries(groupBy.map((name, i) => [name, key.split('|')[i]]));
    row.n = g.n;
    if (spec.metric === 'resolved_share') {
      const p = g.resolved / g.n;
      row.value = round(p);
      row.margin95 = round(1.96 * Math.sqrt((p * (1 - p)) / g.n));
    } else if (spec.metric === 'mean_resolution_days') {
      if (g.resN < config.minCellSize) {
        suppressed += 1;
        continue;
      }
      row.value = round(g.resSum / g.resN, 2);
    } else row.value = g.n;
    rows.push(row);
  }
  return { synthetic: true, metric: spec.metric, groupBy, rows, suppressedGroups: suppressed, minCellSize: config.minCellSize, note: 'Synthetic data: results illustrate method and tooling, not real conditions.' };
}

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

export function validateConfig(cfg) {
  const errors = [];
  if (!cfg || typeof cfg !== 'object') return { ok: false, errors: ['config_not_object'] };
  if (cfg.schemaVersion !== CONFIG_SCHEMA_VERSION) errors.push('schema_version_mismatch');
  if (typeof cfg.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(cfg.version)) errors.push('version_invalid');
  if (typeof cfg.pseudonymSalt !== 'string' || cfg.pseudonymSalt.length < 8) errors.push('pseudonymSalt_short');
  if (!Number.isInteger(cfg.minCellSize) || cfg.minCellSize < 5) errors.push('minCellSize_min_5');
  if (!Number.isInteger(cfg.minRows) || cfg.minRows < 500 || cfg.maxRows < cfg.minRows) errors.push('rows_range');
  if (!(cfg.privacy?.epsilonTotal > 0 && cfg.privacy.epsilonTotal <= 2)) errors.push('epsilonTotal_range');
  if (!(cfg.privacy?.minEpsilonPerRelease > 0 && cfg.privacy.maxEpsilonPerRelease >= cfg.privacy.minEpsilonPerRelease && cfg.privacy.maxEpsilonPerRelease <= cfg.privacy.epsilonTotal)) errors.push('epsilon_release_range');
  if (!(cfg.risk?.minK >= 5)) errors.push('minK_min_5');
  if (!(cfg.risk?.maxCopyRate >= 0 && cfg.risk.maxCopyRate <= 0.01)) errors.push('maxCopyRate_range');
  if (!(cfg.risk?.maxUniqueRate >= 0 && cfg.risk.maxUniqueRate <= 0.05)) errors.push('maxUniqueRate_range');
  if (!(cfg.risk?.minL >= 2)) errors.push('minL_min_2');
  if (!Array.isArray(cfg.risk?.quasiIdentifiers) || cfg.risk.quasiIdentifiers.length === 0 || cfg.risk.quasiIdentifiers.some((q) => !FILTERABLE.includes(q))) errors.push('quasiIdentifiers_invalid');
  if (!(cfg.retentionDays > 0 && cfg.retentionDays <= 365)) errors.push('retentionDays_range');
  return { ok: errors.length === 0, errors };
}

// ---------------------------------------------------------------------------
// Sandbox registry
// ---------------------------------------------------------------------------

const CAPABILITIES = Object.freeze({
  request: ['contributor', 'steward', 'admin'],
  riskCheck: ['contributor', 'steward', 'admin'],
  release: ['steward', 'admin'],
  readRecords: ['contributor', 'steward', 'admin'],
  query: ['analyst', 'contributor', 'steward', 'admin'],
  registerSource: ['steward', 'admin'],
  releaseProfile: ['steward', 'admin'],
  configure: ['admin'],
  exportAudit: ['steward', 'admin'],
  list: ['analyst', 'contributor', 'steward', 'admin'],
});

export function createSandbox({ config = DEFAULT_CONFIG, now = () => Date.now() } = {}) {
  const first = validateConfig(config);
  if (!first.ok) throw new SandboxError('invalid_config', 'Configuration rejected', first.errors);
  let active = config;
  const configHistory = [config];
  const datasets = new Map();
  const sources = new Map();
  const profiles = new Map([[DEFAULT_PROFILE.id, DEFAULT_PROFILE]]);
  const budget = createPrivacyBudget(config.privacy.epsilonTotal);
  const queryCounts = new Map();
  const audit = [];
  let counter = 0;
  const iso = () => new Date(now()).toISOString();
  const pseudonym = (id) => `u_${fnv1a64(`${active.pseudonymSalt}|${id}`).slice(0, 12)}`;

  const requireRole = (actor, capability) => {
    if (!actor || typeof actor.id !== 'string' || !actor.id || !ROLES.includes(actor.role)) throw new SandboxError('unauthenticated', 'A valid actor is required');
    if (!CAPABILITIES[capability].includes(actor.role)) throw new SandboxError('forbidden', `Role ${actor.role} may not ${capability}`);
  };
  const record = (type, actor, data) => {
    const prev = audit.length ? audit[audit.length - 1].hash : 'genesis';
    const e = { seq: audit.length + 1, at: iso(), type, actorRef: actor ? pseudonym(actor.id) : 'system', actorRole: actor ? actor.role : 'system', configVersion: active.version, data: data || {}, prevHash: prev };
    e.hash = fnv1a64(`${prev}|${stableStringify({ ...e, hash: undefined })}`);
    audit.push(e);
  };
  const get = (id) => {
    const d = datasets.get(id);
    if (!d) throw new SandboxError('not_found', 'Dataset not found');
    return d;
  };
  const live = (d) => {
    if (d.state === 'released' && now() > Date.parse(d.expiresAt)) d.state = 'expired';
    return d;
  };
  const meta = (d) => ({ id: d.id, name: d.name, state: d.state, rows: d.data.rows, profileId: d.data.profileId, datasetHash: d.data.datasetHash, createdAt: d.createdAt, releasedAt: d.releasedAt || null, expiresAt: d.expiresAt || null, synthetic: true, riskPassed: d.risk ? d.risk.passed : null });
  const countQuery = (actor) => {
    const key = pseudonym(actor.id);
    const n = (queryCounts.get(key) || 0) + 1;
    if (n > active.maxQueriesPerActor) throw new SandboxError('rate_limited', 'Query limit reached');
    queryCounts.set(key, n);
  };

  return {
    get config() {
      return active;
    },
    get privacyBudget() {
      return budget;
    },

    /** Catalogue entry for a data source. Production sources are listed so they can be refused. */
    registerSource(actor, { id, classification, description }) {
      requireRole(actor, 'registerSource');
      if (typeof id !== 'string' || !ID.test(id) || !['synthetic', 'production'].includes(classification)) throw new SandboxError('validation_failed', 'Source rejected by validation');
      const d = cleanText(description, active.maxTextLength);
      if (!d) throw new SandboxError('validation_failed', 'Description required');
      sources.set(id, { id, classification, description: d });
      record('source.registered', actor, { id, classification });
      return { id, classification };
    },

    /** No role, including admin, can open a production-classified source. Every attempt is audited. */
    accessSource(actor, id) {
      requireRole(actor, 'list');
      const s = sources.get(id);
      if (!s) throw new SandboxError('not_found', 'Source not found');
      if (s.classification === 'production') {
        record('source.production_access_denied', actor, { id });
        throw new SandboxError('production_access_denied', 'Production data is not available in the sandbox');
      }
      return { id: s.id, classification: s.classification, description: s.description };
    },

    /** Spend privacy budget and register a noisy profile built from approved aggregate counts. */
    releaseProfile(actor, counts, { epsilon, seed, id }) {
      requireRole(actor, 'releaseProfile');
      const built = buildProfile(counts, { epsilon, seed, id }, active);
      if (profiles.has(id)) throw new SandboxError('exists', 'Profile id already used');
      budget.spend(epsilon, id);
      profiles.set(id, built.profile);
      record('profile.released', actor, { id, epsilon, remaining: budget.remaining });
      return { id, epsilon, noiseScale: built.noiseScale, suppressedCells: built.suppressedCells, remainingBudget: budget.remaining };
    },

    requestDataset(actor, { name, profileId = DEFAULT_PROFILE.id, rows, seed, purpose }) {
      requireRole(actor, 'request');
      const n = cleanText(name, 80);
      const p = cleanText(purpose, active.maxTextLength);
      if (!n || !p) throw new SandboxError('validation_failed', 'Name and purpose are required');
      const profile = profiles.get(profileId);
      if (!profile) throw new SandboxError('not_found', 'Profile not found');
      const mine = [...datasets.values()].filter((d) => d.requestedBy === pseudonym(actor.id) && ['draft', 'checked'].includes(d.state)).length;
      if (mine >= active.maxOpenDatasetsPerActor) throw new SandboxError('rate_limited', 'Too many unreleased datasets');
      const data = generateDataset(profile, { seed, rows }, active);
      counter += 1;
      const id = `DS-${String(counter).padStart(5, '0')}`;
      const d = { id, name: n, purpose: p, state: 'draft', data, fidelity: fidelityReport(data, profile), risk: null, requestedBy: pseudonym(actor.id), createdAt: iso() };
      datasets.set(id, d);
      record('dataset.requested', actor, { id, rows, profileId, datasetHash: data.datasetHash });
      return { ...meta(d), fidelity: d.fidelity };
    },

    runRiskCheck(actor, id, { referenceFingerprints = null, salt = null } = {}) {
      requireRole(actor, 'riskCheck');
      const d = live(get(id));
      if (!['draft', 'checked'].includes(d.state)) throw new SandboxError('invalid_transition', `Dataset is ${d.state}`);
      const report = assessDisclosureRisk(d.data, { referenceFingerprints, salt }, active);
      d.risk = report;
      d.state = 'checked';
      record('dataset.risk_checked', actor, { id, passed: report.passed });
      return report;
    },

    /** Steward approval. The requester can not release their own dataset. */
    release(actor, id) {
      requireRole(actor, 'release');
      const d = live(get(id));
      if (d.state !== 'checked') throw new SandboxError('invalid_transition', 'Run the risk check first');
      if (!d.risk.passed) throw new SandboxError('risk_check_failed', 'The disclosure-risk check did not pass', d.risk.checks.filter((c) => !c.pass).map((c) => c.code));
      if (d.fidelity.marginalMaxGap > active.risk.fidelityTolerance) throw new SandboxError('fidelity_failed', 'Dataset marginals differ from the profile beyond tolerance');
      if (pseudonym(actor.id) === d.requestedBy) throw new SandboxError('conflict_of_interest', 'The requester can not release their own dataset');
      d.state = 'released';
      d.releasedAt = iso();
      d.expiresAt = new Date(now() + active.retentionDays * DAY_MS).toISOString();
      record('dataset.released', actor, { id, expiresAt: d.expiresAt });
      return meta(d);
    },

    revoke(actor, id, reason) {
      requireRole(actor, 'release');
      const d = live(get(id));
      if (!['released', 'checked', 'draft'].includes(d.state)) throw new SandboxError('invalid_transition', `Dataset is ${d.state}`);
      if (!cleanText(reason, active.maxTextLength)) throw new SandboxError('note_required', 'A reason is required');
      d.state = 'revoked';
      d.data = { ...d.data, records: [] };
      record('dataset.revoked', actor, { id });
      return meta(d);
    },

    list(actor) {
      requireRole(actor, 'list');
      return [...datasets.values()].map(live).filter((d) => d.state === 'released' || actor.role === 'steward' || actor.role === 'admin' || d.requestedBy === pseudonym(actor.id)).sort((a, b) => cmp(a.id, b.id)).map(meta);
    },

    /** Record-level access to RELEASED synthetic data, paged. */
    readRecords(actor, id, { offset = 0, limit = 100 } = {}) {
      requireRole(actor, 'readRecords');
      const d = live(get(id));
      if (d.state !== 'released') throw new SandboxError('not_released', `Dataset is ${d.state}`);
      if (!Number.isInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > active.maxRecordPage) throw new SandboxError('invalid_query', 'Paging invalid');
      countQuery(actor);
      record('dataset.read', actor, { id, offset, limit });
      return { synthetic: true, total: d.data.rows, records: d.data.records.slice(offset, offset + limit).map((r) => ({ ...r })) };
    },

    /** Aggregate-only analyst surface with small-cell suppression. */
    query(actor, id, spec) {
      requireRole(actor, 'query');
      const d = live(get(id));
      if (d.state !== 'released') throw new SandboxError('not_released', `Dataset is ${d.state}`);
      const result = aggregate(d.data, spec, active);
      countQuery(actor);
      record('dataset.query', actor, { id, metric: spec.metric, groupBy: spec.groupBy || [] });
      return result;
    },

    setConfig(actor, next) {
      requireRole(actor, 'configure');
      const c = validateConfig(next);
      if (!c.ok) throw new SandboxError('invalid_config', 'Configuration rejected', c.errors);
      if (configHistory.some((x) => x.version === next.version)) throw new SandboxError('version_exists', 'Configuration versions are immutable; use a new version');
      const from = active.version;
      active = Object.freeze({ ...next });
      configHistory.push(active);
      record('config.changed', actor, { from, to: next.version });
      return active.version;
    },

    rollbackConfig(actor, version) {
      requireRole(actor, 'configure');
      const t = configHistory.find((x) => x.version === version);
      if (!t) throw new SandboxError('unknown_version', 'No such configuration version');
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
      return { schema: 'analytics-sandbox-audit/1', exportedAt: iso(), verification, entries: audit.map((e) => JSON.parse(JSON.stringify(e))) };
    },

    _auditForTest() {
      return audit;
    },
  };
}

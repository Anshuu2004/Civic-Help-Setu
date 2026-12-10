/**
 * Water tanker delivery verification and equitable allocation (#2775).
 *
 * A pure, deterministic, dependency-free core (it only reuses sha256Hex and
 * canonicalStringify from privacyIntegrityService). No storage, network or UI. Nothing
 * imports it yet.
 *
 *  - Ward-level requests, dispatches, delivery confirmations and complaints are recorded
 *    with source times. No resident names, phones or addresses are accepted. Vehicle
 *    plates are kept only as a salted hash reference, and complaint reporters only as a
 *    salted hash used to count distinct reporters.
 *  - Allocation is a published rule, not a model: each ward's need is its request capped
 *    at a per-capita entitlement; wards get a weight from a vulnerability index and the
 *    days since their last confirmed delivery; the available water is shared by weighted
 *    water-filling, so no ward gets more than it needs and unused share is redistributed.
 *    Every plan lists each ward's need, weights and result. A draft plan is advisory: a
 *    different officer approves it, and any manual change is bounded, reasoned and kept
 *    next to the computed value.
 *  - Anomaly rules flag unusual patterns for human review (delivery above tanker
 *    capacity, repeated short deliveries by one vehicle, dispatches never confirmed, one
 *    vehicle in two wards at once, too many trips, request surges, clusters of
 *    complaints). Flags are prompts, not findings; a reviewer records the disposition.
 *  - `evaluateAllocationFairness` compares the rule with first-come-first-served and
 *    need-proportional baselines (Jain index, minimum fill, vulnerable-ward fill, with a
 *    seeded bootstrap interval). `evaluateSurgeDetection` compares robust-z surge
 *    detection with a fixed multiplier (precision and recall with Wilson intervals).
 *
 * Per-capita figures, thresholds and weights in DEFAULT_CONFIG are placeholders for
 * tests. They are not an entitlement standard and a deployment must set them from the
 * authority's own policy. Fixtures used by the tests are synthetic.
 */

import { canonicalStringify, sha256Hex } from './privacyIntegrityService.js';

export const SCHEMA_VERSION = 1;
export const RULE_VERSION = 'wta-rules-1';
export const GENESIS_HASH = '0'.repeat(64);
export const REASON_CODES = Object.freeze(['shortage', 'contamination', 'pipeline_break', 'event', 'other']);
export const COMPLAINT_TYPES = Object.freeze(['not_delivered', 'short_quantity', 'quality', 'overcharge']);
export const ROLES = Object.freeze(['public', 'citizen', 'ward_officer', 'dispatcher', 'authority', 'auditor', 'admin']);

const DAY_MS = 86400000;
const HOUR_MS = 3600000;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const WARD_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,15}$/;

export const DEFAULT_CONFIG = Object.freeze({
  perCapitaLitresPerDay: 40,
  vulnerabilityBoost: 1,
  backlogBoost: 0.5,
  backlogCapDays: 7,
  unknownBacklogFactor: 0.5,
  unitLitres: 100,
  maxOverrideShare: 0.5,
  confirmHours: 24,
  shortRatio: 0.8,
  shortMinDeliveries: 3,
  shortShare: 0.6,
  capacityTolerance: 1.02,
  minTravelMinutes: 30,
  maxTripsPerDay: 12,
  surgeWindowDays: 3,
  surgeBaselineWeeks: 4,
  surgeRobustZ: 3.5,
  surgeFixedMultiplier: 2,
  surgeMinBaselinePoints: 4,
  complaintClusterMin: 5,
  anomalyWindowDays: 7,
  staleHours: 48,
  suppressBelow: 5,
  maxWards: 2000,
  maxRecords: 200000,
  sourceTimeoutMs: 5000,
});

export class TankerAllocationError extends Error {
  constructor(message, code = 'invalid_input') {
    super(message);
    this.name = 'TankerAllocationError';
    this.code = code;
  }
}

export function validateConfig(overrides = {}) {
  if (!overrides || typeof overrides !== 'object') throw new TankerAllocationError('config must be an object', 'invalid_config');
  const cfg = { ...DEFAULT_CONFIG, ...overrides };
  const pos = (k) => {
    if (typeof cfg[k] !== 'number' || !Number.isFinite(cfg[k]) || cfg[k] <= 0) throw new TankerAllocationError(`${k} must be a positive number`, 'invalid_config');
  };
  const posInt = (k) => {
    if (!Number.isInteger(cfg[k]) || cfg[k] < 1) throw new TankerAllocationError(`${k} must be a positive integer`, 'invalid_config');
  };
  ['perCapitaLitresPerDay', 'surgeRobustZ', 'surgeFixedMultiplier', 'capacityTolerance'].forEach(pos);
  ['unitLitres', 'backlogCapDays', 'confirmHours', 'shortMinDeliveries', 'minTravelMinutes', 'maxTripsPerDay', 'surgeWindowDays', 'surgeBaselineWeeks', 'surgeMinBaselinePoints', 'complaintClusterMin', 'anomalyWindowDays', 'staleHours', 'suppressBelow', 'maxWards', 'maxRecords', 'sourceTimeoutMs'].forEach(posInt);
  for (const k of ['vulnerabilityBoost', 'backlogBoost']) {
    if (typeof cfg[k] !== 'number' || cfg[k] < 0 || cfg[k] > 10) throw new TankerAllocationError(`${k} must be between 0 and 10`, 'invalid_config');
  }
  for (const k of ['unknownBacklogFactor', 'maxOverrideShare', 'shortRatio', 'shortShare']) {
    if (typeof cfg[k] !== 'number' || !(cfg[k] >= 0 && cfg[k] <= 1)) throw new TankerAllocationError(`${k} must be between 0 and 1`, 'invalid_config');
  }
  return cfg;
}

/* --------------------------------------------------------------- helpers */

const iso = (ms) => new Date(ms).toISOString();
const round = (x, d = 4) => Math.round(x * 10 ** d) / 10 ** d;
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

function parseTime(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(s)) return null;
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : null;
}
function parseDay(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const ms = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(ms) && iso(ms).slice(0, 10) === s ? ms : null;
}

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

export function wilsonInterval(k, n, z = 1.96) {
  if (!Number.isInteger(k) || !Number.isInteger(n) || n <= 0 || k < 0 || k > n) return { low: 0, high: 1, n: Math.max(0, n || 0) };
  const p = k / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return { low: round(Math.max(0, centre - half)), high: round(Math.min(1, centre + half)), n };
}

export function normalizePlate(plate) {
  if (typeof plate !== 'string') return null;
  const p = plate.toUpperCase().replace(/[\s-]/g, '');
  return /^[A-Z0-9]{4,12}$/.test(p) ? p : null;
}

/* ------------------------------------------------------------ allocation */

/**
 * Weighted water-filling. wards: [{ id, needL, weight }]. Gives each ward at most its need,
 * shares the water in proportion to weight, and redistributes what capped wards leave.
 * Results are whole multiples of unitL where possible; the last partial unit goes by
 * largest remainder then ward id, so the total never exceeds availableL.
 */
export function allocateWater(wards, availableL, { unitL = 100 } = {}) {
  if (!Array.isArray(wards)) throw new TankerAllocationError('wards must be an array');
  if (!Number.isFinite(availableL) || availableL < 0) throw new TankerAllocationError('availableL must be a non-negative number');
  const rows = wards
    .map((w) => ({ id: w.id, need: Math.max(0, Math.floor(w.needL)), weight: w.weight > 0 ? w.weight : 1, alloc: 0 }))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  let remaining = Math.floor(availableL);
  let active = rows.filter((r) => r.need > 0);
  while (active.length && remaining > 0) {
    const totalW = active.reduce((s, r) => s + r.weight, 0);
    const capped = active.filter((r) => r.need - r.alloc <= (remaining * r.weight) / totalW + 1e-9);
    if (capped.length) {
      for (const r of capped) {
        remaining -= r.need - r.alloc;
        r.alloc = r.need;
      }
      active = active.filter((r) => r.alloc < r.need);
      continue;
    }
    // Nobody is capped: give whole units by weight, then the leftover by largest remainder.
    const shares = active.map((r) => ({ r, exact: (remaining * r.weight) / totalW }));
    let given = 0;
    for (const s of shares) {
      const units = Math.floor(s.exact / unitL) * unitL;
      s.r.alloc += units;
      s.rem = s.exact - units;
      given += units;
    }
    let left = remaining - given;
    for (const s of [...shares].sort((a, b) => b.rem - a.rem || (a.r.id < b.r.id ? -1 : 1))) {
      if (left <= 0) break;
      const add = Math.min(unitL, left, s.r.need - s.r.alloc);
      s.r.alloc += add;
      left -= add;
    }
    remaining = 0;
    active = [];
  }
  return rows.map((r) => ({ id: r.id, needL: r.need, weight: round(r.weight), allocatedL: r.alloc, fillRatio: r.need ? round(r.alloc / r.need) : null }));
}

/** Baseline: first come, first served in the given order. */
export function allocateFcfs(wardsInOrder, availableL) {
  let remaining = Math.floor(availableL);
  return wardsInOrder.map((w) => {
    const need = Math.max(0, Math.floor(w.needL));
    const give = Math.min(need, remaining);
    remaining -= give;
    return { id: w.id, needL: need, allocatedL: give, fillRatio: need ? round(give / need) : null };
  });
}

/** Baseline: everyone gets the same share of their need. */
export function allocateProportional(wards, availableL) {
  const total = wards.reduce((s, w) => s + Math.max(0, w.needL), 0);
  const ratio = total ? Math.min(1, availableL / total) : 0;
  return wards.map((w) => ({ id: w.id, needL: Math.floor(w.needL), allocatedL: Math.floor(Math.max(0, w.needL) * ratio), fillRatio: w.needL > 0 ? round(ratio) : null }));
}

export function jainIndex(values) {
  const v = values.filter((x) => Number.isFinite(x));
  if (!v.length) return null;
  const s = v.reduce((a, x) => a + x, 0);
  const s2 = v.reduce((a, x) => a + x * x, 0);
  return s2 === 0 ? 1 : round((s * s) / (v.length * s2));
}

/**
 * scenarios: [{ availableL, wards: [{ id, needL, weight, vulnerable }] }] in request order.
 * Compares the rule with first-come-first-served and need-proportional baselines.
 */
export function evaluateAllocationFairness(scenarios, { bootstrap = 400, seed = 3, unitL = 100 } = {}) {
  if (!Array.isArray(scenarios) || !scenarios.length) throw new TankerAllocationError('scenarios must be a non-empty array');
  const metrics = (plan, wards) => {
    const fills = plan.filter((p) => p.fillRatio !== null).map((p) => p.fillRatio);
    const vulnIds = new Set(wards.filter((w) => w.vulnerable).map((w) => w.id));
    const vf = plan.filter((p) => vulnIds.has(p.id) && p.fillRatio !== null).map((p) => p.fillRatio);
    return { jain: jainIndex(fills), minFill: fills.length ? Math.min(...fills) : null, vulnerableMeanFill: vf.length ? round(vf.reduce((a, x) => a + x, 0) / vf.length) : null };
  };
  const rows = scenarios.map((s) => ({
    rule: metrics(allocateWater(s.wards, s.availableL, { unitL }), s.wards),
    fcfs: metrics(allocateFcfs(s.wards, s.availableL), s.wards),
    proportional: metrics(allocateProportional(s.wards, s.availableL), s.wards),
  }));
  const mean = (arr) => (arr.length ? round(arr.reduce((a, x) => a + x, 0) / arr.length) : null);
  const col = (m, k) => rows.map((r) => r[m][k]).filter((x) => x !== null);
  const diffs = rows.filter((r) => r.rule.jain !== null && r.fcfs.jain !== null).map((r) => r.rule.jain - r.fcfs.jain);
  const rnd = mulberry32(seed);
  const boots = [];
  for (let b = 0; b < bootstrap && diffs.length; b += 1) {
    let sum = 0;
    for (let i = 0; i < diffs.length; i += 1) sum += diffs[Math.floor(rnd() * diffs.length)];
    boots.push(sum / diffs.length);
  }
  boots.sort((a, b) => a - b);
  const summary = (m) => ({ meanJain: mean(col(m, 'jain')), meanMinFill: mean(col(m, 'minFill')), meanVulnerableFill: mean(col(m, 'vulnerableMeanFill')) });
  return {
    scenarios: scenarios.length,
    rule: summary('rule'),
    firstComeFirstServed: summary('fcfs'),
    proportionalToNeed: summary('proportional'),
    jainDifferenceVsFcfs: {
      mean: mean(diffs),
      interval95: boots.length ? { low: round(boots[Math.floor(0.025 * (boots.length - 1))]), high: round(boots[Math.ceil(0.975 * (boots.length - 1))]) } : null,
    },
    note: 'Equal fill ratios give a Jain index of 1, so need-proportional scores best on Jain by construction. The rule trades a little of that for a higher fill for vulnerable wards. Synthetic scenarios only.',
  };
}

/* ------------------------------------------------------- surge detection */

/**
 * history: weekly totals of earlier requests for one ward; recent: the latest window's total.
 * method 'fixed' flags recent > multiplier x median(history). 'robust_z' uses median and MAD
 * and falls back to fixed when there are too few points or no spread.
 */
export function detectSurge(history, recent, { method = 'robust_z', config = DEFAULT_CONFIG } = {}) {
  const cfg = { ...DEFAULT_CONFIG, ...config };
  const h = (history || []).filter((x) => Number.isFinite(x) && x >= 0);
  if (!Number.isFinite(recent) || recent < 0) throw new TankerAllocationError('recent must be a non-negative number');
  const med = h.length ? median(h) : 0;
  const mad = h.length ? median(h.map((x) => Math.abs(x - med))) : 0;
  if (method === 'robust_z' && h.length >= cfg.surgeMinBaselinePoints && mad > 0) {
    const z = (0.6745 * (recent - med)) / mad;
    return { flagged: z > cfg.surgeRobustZ, score: round(z, 3), method: 'robust_z', baselineMedian: med };
  }
  const why = method === 'fixed' ? 'requested' : h.length < cfg.surgeMinBaselinePoints ? 'too_little_history' : 'no_spread';
  return { flagged: med > 0 ? recent > cfg.surgeFixedMultiplier * med : false, score: med > 0 ? round(recent / med, 3) : null, method: 'fixed', fallbackReason: why, baselineMedian: med };
}

/** cases: [{ history, recent, surge }] with surge the label. */
export function evaluateSurgeDetection(cases, { config = DEFAULT_CONFIG } = {}) {
  if (!Array.isArray(cases) || !cases.length) throw new TankerAllocationError('cases must be a non-empty array');
  const score = (method) => {
    let tp = 0;
    let fp = 0;
    let fn = 0;
    for (const c of cases) {
      const f = detectSurge(c.history, c.recent, { method, config }).flagged;
      if (f && c.surge) tp += 1;
      else if (f && !c.surge) fp += 1;
      else if (!f && c.surge) fn += 1;
    }
    return {
      tp, fp, fn,
      precision: tp + fp ? round(tp / (tp + fp)) : null,
      recall: tp + fn ? round(tp / (tp + fn)) : null,
      precisionInterval: wilsonInterval(tp, tp + fp),
      recallInterval: wilsonInterval(tp, tp + fn),
    };
  };
  return { cases: cases.length, baselineFixed: score('fixed'), robustZ: score('robust_z'), note: 'Synthetic labelled series only. Intervals describe sampling uncertainty, not real-world accuracy.' };
}

/* ------------------------------------------------------------- the system */

const PERMS = Object.freeze({
  public: ['view_public'],
  citizen: ['view_public', 'complain'],
  ward_officer: ['view_public', 'view_ward', 'request', 'confirm_delivery'],
  dispatcher: ['view_public', 'dispatch'],
  authority: ['view_public', 'view_ward', 'view_all', 'allocate', 'approve_plan', 'review_anomaly', 'export', 'sync_feed'],
  auditor: ['view_public', 'view_ward', 'view_all', 'read_audit', 'export'],
  admin: ['view_public', 'view_ward', 'view_all', 'allocate', 'approve_plan', 'review_anomaly', 'export', 'sync_feed', 'read_audit', 'manage_wards'],
});
const hasPerm = (role, p) => Object.prototype.hasOwnProperty.call(PERMS, role) && PERMS[role].includes(p);

export function createTankerSystem({ config = {}, now = () => Date.now(), salt } = {}) {
  const cfg = validateConfig(config);
  if (typeof salt !== 'string' || salt.length < 16) throw new TankerAllocationError('a salt of at least 16 characters is required', 'invalid_config');
  const wards = new Map();
  const requests = new Map();
  const dispatches = new Map();
  const deliveries = new Map(); // dispatchId -> delivery
  const complaints = [];
  const complaintKeys = new Set();
  const plans = new Map();
  const anomalies = new Map();
  const sources = new Map();
  const audit = [];
  let seq = { req: 0, dis: 0, plan: 0, cmp: 0 };

  const nowMs = () => {
    const v = now();
    if (!Number.isFinite(v)) throw new TankerAllocationError('clock returned an invalid time', 'invalid_clock');
    return v;
  };
  const recordCount = () => requests.size + dispatches.size + complaints.length;

  function record(actor, action, target, detail = {}, outcome = 'ok') {
    const prev = audit.length ? audit[audit.length - 1].hash : GENESIS_HASH;
    const body = {
      seq: audit.length + 1,
      at: iso(nowMs()),
      actorId: actor && typeof actor.id === 'string' && ID_RE.test(actor.id) ? actor.id : 'unknown',
      role: actor && ROLES.includes(actor.role) ? actor.role : 'none',
      action,
      target: target || null,
      outcome,
      detail,
      ruleVersion: RULE_VERSION,
      prevHash: prev,
    };
    audit.push({ ...body, hash: sha256Hex(canonicalStringify(body)) });
  }
  const deny = (actor, action, target, message) => {
    record(actor, action, target, {}, 'denied');
    throw new TankerAllocationError(message, 'forbidden');
  };
  const need = (actor, perm, target = null) => {
    if (!actor || !ROLES.includes(actor.role) || !hasPerm(actor.role, perm)) deny(actor, perm, target, `role cannot perform ${perm}`);
  };
  const ownsWard = (actor, ward) => hasPerm(actor.role, 'view_all') || (Array.isArray(actor.wards) && actor.wards.includes(ward));
  const getWard = (id) => {
    const w = wards.get(id);
    if (!w) throw new TankerAllocationError('unknown ward', 'not_found');
    return w;
  };
  const reasonText = (r, min = 5) => {
    if (typeof r !== 'string' || r.trim().length < min || r.length > 300) throw new TankerAllocationError(`a reason of ${min} to 300 characters is required`);
    return r.trim();
  };
  const hashed = (kind, value) => `${kind}-${sha256Hex(`${salt}|${kind}|${value}`).slice(0, 12)}`;

  /* ------------- wards ------------- */
  function registerWard(actor, w) {
    need(actor, 'manage_wards');
    if (!w || typeof w !== 'object') throw new TankerAllocationError('ward must be an object');
    for (const k of Object.keys(w)) if (!['id', 'population', 'vulnerabilityIndex', 'pipedSupplyHours'].includes(k)) throw new TankerAllocationError(`field ${k} is not allowed`, 'unknown_field');
    if (typeof w.id !== 'string' || !WARD_RE.test(w.id)) throw new TankerAllocationError('bad ward id');
    if (!Number.isInteger(w.population) || w.population < 1 || w.population > 5000000) throw new TankerAllocationError('bad population');
    if (typeof w.vulnerabilityIndex !== 'number' || !(w.vulnerabilityIndex >= 0 && w.vulnerabilityIndex <= 1)) throw new TankerAllocationError('vulnerabilityIndex must be between 0 and 1');
    if (w.pipedSupplyHours !== undefined && !(typeof w.pipedSupplyHours === 'number' && w.pipedSupplyHours >= 0 && w.pipedSupplyHours <= 24)) throw new TankerAllocationError('bad pipedSupplyHours');
    if (wards.has(w.id)) throw new TankerAllocationError('ward already exists', 'duplicate');
    if (wards.size >= cfg.maxWards) throw new TankerAllocationError('ward capacity reached', 'capacity');
    wards.set(w.id, { id: w.id, population: w.population, vulnerabilityIndex: w.vulnerabilityIndex, pipedSupplyHours: w.pipedSupplyHours ?? null });
    record(actor, 'register_ward', w.id);
    return { id: w.id };
  }

  /* ------------- requests, dispatches, deliveries ------------- */
  function submitRequest(actor, r) {
    need(actor, 'request');
    if (!r || typeof r !== 'object') throw new TankerAllocationError('request must be an object');
    for (const k of Object.keys(r)) if (!['ward', 'requestedLitres', 'forDate', 'reasonCode', 'observedAt'].includes(k)) throw new TankerAllocationError(`field ${k} is not allowed`, 'unknown_field');
    getWard(r.ward);
    if (!ownsWard(actor, r.ward)) deny(actor, 'request', r.ward, 'not your ward');
    if (!Number.isInteger(r.requestedLitres) || r.requestedLitres < 1 || r.requestedLitres > 100000000) throw new TankerAllocationError('bad requestedLitres');
    if (parseDay(r.forDate) === null) throw new TankerAllocationError('forDate must be YYYY-MM-DD');
    if (!REASON_CODES.includes(r.reasonCode)) throw new TankerAllocationError('bad reasonCode');
    const observed = r.observedAt === undefined ? nowMs() : parseTime(r.observedAt);
    if (observed === null || observed > nowMs() + 5 * 60000) throw new TankerAllocationError('bad observedAt');
    if (recordCount() >= cfg.maxRecords) throw new TankerAllocationError('record capacity reached', 'capacity');
    seq.req += 1;
    const id = `RQ-${String(seq.req).padStart(6, '0')}`;
    requests.set(id, { id, ward: r.ward, requestedL: r.requestedLitres, forDateMs: parseDay(r.forDate), reasonCode: r.reasonCode, observedMs: observed, by: actor.id });
    record(actor, 'request', id, { ward: r.ward });
    return { id };
  }

  function createDispatch(actor, d) {
    need(actor, 'dispatch');
    if (!d || typeof d !== 'object') throw new TankerAllocationError('dispatch must be an object');
    for (const k of Object.keys(d)) if (!['ward', 'requestId', 'plate', 'tankerCapacityL', 'plannedLitres', 'dispatchedAt'].includes(k)) throw new TankerAllocationError(`field ${k} is not allowed`, 'unknown_field');
    getWard(d.ward);
    if (d.requestId !== undefined) {
      const rq = requests.get(d.requestId);
      if (!rq || rq.ward !== d.ward) throw new TankerAllocationError('requestId does not match this ward', 'not_found');
    }
    const plate = normalizePlate(d.plate);
    if (!plate) throw new TankerAllocationError('plate must be 4 to 12 letters or digits');
    if (!Number.isInteger(d.tankerCapacityL) || d.tankerCapacityL < 500 || d.tankerCapacityL > 50000) throw new TankerAllocationError('bad tankerCapacityL');
    if (!Number.isInteger(d.plannedLitres) || d.plannedLitres < 1 || d.plannedLitres > d.tankerCapacityL) throw new TankerAllocationError('plannedLitres must be between 1 and the tanker capacity');
    const at = parseTime(d.dispatchedAt);
    if (at === null || at > nowMs() + 5 * 60000) throw new TankerAllocationError('bad dispatchedAt');
    if (recordCount() >= cfg.maxRecords) throw new TankerAllocationError('record capacity reached', 'capacity');
    seq.dis += 1;
    const id = `DP-${String(seq.dis).padStart(6, '0')}`;
    dispatches.set(id, { id, ward: d.ward, requestId: d.requestId || null, vehicleRef: hashed('veh', plate), capacityL: d.tankerCapacityL, plannedL: d.plannedLitres, atMs: at, by: actor.id });
    record(actor, 'dispatch', id, { ward: d.ward });
    return { id, vehicleRef: dispatches.get(id).vehicleRef };
  }

  function confirmDelivery(actor, c) {
    need(actor, 'confirm_delivery');
    if (!c || typeof c !== 'object') throw new TankerAllocationError('confirmation must be an object');
    for (const k of Object.keys(c)) if (!['dispatchId', 'deliveredLitres', 'deliveredAt', 'method'].includes(k)) throw new TankerAllocationError(`field ${k} is not allowed`, 'unknown_field');
    const d = dispatches.get(c.dispatchId);
    if (!d) throw new TankerAllocationError('unknown dispatch', 'not_found');
    if (!ownsWard(actor, d.ward)) deny(actor, 'confirm_delivery', c.dispatchId, 'not your ward');
    if (deliveries.has(d.id)) throw new TankerAllocationError('delivery already confirmed', 'duplicate');
    if (!Number.isInteger(c.deliveredLitres) || c.deliveredLitres < 0 || c.deliveredLitres > d.capacityL * 2) throw new TankerAllocationError('bad deliveredLitres');
    const at = parseTime(c.deliveredAt);
    if (at === null || at > nowMs() + 5 * 60000) throw new TankerAllocationError('bad deliveredAt');
    if (at < d.atMs) throw new TankerAllocationError('delivery is dated before the dispatch', 'time_order');
    if (!['ward_officer', 'community_rep'].includes(c.method)) throw new TankerAllocationError('bad method');
    deliveries.set(d.id, { dispatchId: d.id, ward: d.ward, deliveredL: c.deliveredLitres, atMs: at, method: c.method, by: actor.id });
    record(actor, 'confirm_delivery', d.id, { ward: d.ward });
    return { dispatchId: d.id, fillOfPlan: round(c.deliveredLitres / d.plannedL, 3) };
  }

  function submitComplaint(actor, c) {
    need(actor, 'complain');
    if (!c || typeof c !== 'object') throw new TankerAllocationError('complaint must be an object');
    for (const k of Object.keys(c)) if (!['ward', 'type', 'dispatchId', 'reporterKey'].includes(k)) throw new TankerAllocationError(`field ${k} is not allowed`, 'unknown_field');
    getWard(c.ward);
    if (!COMPLAINT_TYPES.includes(c.type)) throw new TankerAllocationError('bad complaint type');
    if (typeof c.reporterKey !== 'string' || c.reporterKey.length < 6 || c.reporterKey.length > 128) throw new TankerAllocationError('reporterKey must be 6 to 128 characters');
    let d = null;
    if (c.dispatchId !== undefined) {
      d = dispatches.get(c.dispatchId);
      if (!d || d.ward !== c.ward) throw new TankerAllocationError('dispatchId does not match this ward', 'not_found');
    }
    const reporter = hashed('rep', c.reporterKey);
    const dedupe = `${reporter}|${c.ward}|${c.type}|${c.dispatchId || ''}|${iso(nowMs()).slice(0, 10)}`;
    if (complaintKeys.has(dedupe)) return { duplicate: true };
    if (recordCount() >= cfg.maxRecords) throw new TankerAllocationError('record capacity reached', 'capacity');
    complaintKeys.add(dedupe);
    seq.cmp += 1;
    complaints.push({ id: `CM-${String(seq.cmp).padStart(6, '0')}`, ward: c.ward, type: c.type, dispatchId: c.dispatchId || null, vehicleRef: d ? d.vehicleRef : null, reporter, atMs: nowMs() });
    record(actor, 'complain', c.ward, { type: c.type });
    return { duplicate: false };
  }

  /* ------------- allocation ------------- */
  function backlogFactor(wardId, periodStartMs) {
    let last = null;
    for (const d of deliveries.values()) if (d.ward === wardId && d.atMs <= periodStartMs && (last === null || d.atMs > last)) last = d.atMs;
    if (last === null) return { factor: cfg.unknownBacklogFactor, days: null };
    const days = (periodStartMs - last) / DAY_MS;
    return { factor: Math.min(1, days / cfg.backlogCapDays), days: round(days, 1) };
  }

  function computeAllocation(actor, { periodStart, periodDays, availableLitres }) {
    need(actor, 'allocate');
    const startMs = parseDay(periodStart);
    if (startMs === null) throw new TankerAllocationError('periodStart must be YYYY-MM-DD');
    if (!Number.isInteger(periodDays) || periodDays < 1 || periodDays > 31) throw new TankerAllocationError('periodDays must be 1 to 31');
    if (!Number.isInteger(availableLitres) || availableLitres < 0 || availableLitres > 10 ** 10) throw new TankerAllocationError('bad availableLitres');
    const endMs = startMs + periodDays * DAY_MS;
    const rows = [];
    for (const w of [...wards.values()].sort((a, b) => (a.id < b.id ? -1 : 1))) {
      const reqs = [...requests.values()].filter((r) => r.ward === w.id && r.forDateMs >= startMs && r.forDateMs < endMs);
      const requestedL = reqs.reduce((s, r) => s + r.requestedL, 0);
      if (!requestedL) continue;
      const capL = Math.floor(w.population * cfg.perCapitaLitresPerDay * periodDays);
      const needL = Math.min(requestedL, capL);
      const bl = backlogFactor(w.id, startMs);
      const weight = 1 + cfg.vulnerabilityBoost * w.vulnerabilityIndex + cfg.backlogBoost * bl.factor;
      const caveats = [];
      if (bl.days === null) caveats.push('no_delivery_history');
      if (needL < requestedL) caveats.push('request_capped_at_entitlement');
      rows.push({ ward: w.id, requestedL, entitlementCapL: capL, needL, weightParts: { base: 1, vulnerability: round(cfg.vulnerabilityBoost * w.vulnerabilityIndex), backlog: round(cfg.backlogBoost * bl.factor) }, daysSinceLastDelivery: bl.days, weight, caveats, firstRequestMs: Math.min(...reqs.map((r) => r.observedMs)) });
    }
    const result = allocateWater(rows.map((r) => ({ id: r.ward, needL: r.needL, weight: r.weight })), availableLitres, { unitL: cfg.unitLitres });
    const byId = new Map(result.map((x) => [x.id, x]));
    const lines = rows.map((r) => ({ ward: r.ward, requestedL: r.requestedL, entitlementCapL: r.entitlementCapL, needL: r.needL, weightParts: r.weightParts, weight: round(r.weight), daysSinceLastDelivery: r.daysSinceLastDelivery, computedL: byId.get(r.ward).allocatedL, finalL: byId.get(r.ward).allocatedL, fillRatio: byId.get(r.ward).fillRatio, override: null, caveats: r.caveats }));
    seq.plan += 1;
    const plan = {
      id: `PL-${String(seq.plan).padStart(4, '0')}`, status: 'draft', ruleVersion: RULE_VERSION, periodStart, periodDays, availableL: availableLitres,
      shortfallL: Math.max(0, rows.reduce((s, r) => s + r.needL, 0) - availableLitres), lines, computedBy: actor.id, computedAt: iso(nowMs()), approval: null,
    };
    plans.set(plan.id, plan);
    record(actor, 'compute_allocation', plan.id, { wards: lines.length, availableL: availableLitres });
    return JSON.parse(JSON.stringify(plan));
  }

  function approvePlan(actor, planId, { overrides = [], reason } = {}) {
    need(actor, 'approve_plan', planId);
    const plan = plans.get(planId);
    if (!plan) throw new TankerAllocationError('unknown plan', 'not_found');
    if (plan.status !== 'draft') throw new TankerAllocationError('plan is not a draft', 'bad_state');
    if (plan.computedBy === actor.id) deny(actor, 'approve_plan', planId, 'a plan must be approved by someone other than the officer who computed it');
    const why = reasonText(reason);
    if (!Array.isArray(overrides)) throw new TankerAllocationError('overrides must be an array');
    const finals = new Map(plan.lines.map((l) => [l.ward, l.computedL]));
    const applied = [];
    for (const o of overrides) {
      const line = plan.lines.find((l) => l.ward === (o && o.ward));
      if (!line) throw new TankerAllocationError('override names a ward that is not in the plan', 'not_found');
      if (applied.some((a) => a.ward === o.ward)) throw new TankerAllocationError('one override per ward');
      if (!Number.isInteger(o.litres) || o.litres < 0 || o.litres > line.needL) throw new TankerAllocationError('override litres must be between 0 and the ward need');
      const limit = Math.max(cfg.unitLitres, Math.floor(line.computedL * cfg.maxOverrideShare));
      if (Math.abs(o.litres - line.computedL) > limit) throw new TankerAllocationError(`override for ${o.ward} moves more than ${Math.round(cfg.maxOverrideShare * 100)}% from the computed value`, 'override_too_large');
      applied.push({ ward: o.ward, litres: o.litres, reason: reasonText(o.reason, 10) });
      finals.set(o.ward, o.litres);
    }
    const total = [...finals.values()].reduce((s, x) => s + x, 0);
    if (total > plan.availableL) throw new TankerAllocationError('overrides push the total above the available water', 'over_budget');
    for (const l of plan.lines) {
      const o = applied.find((a) => a.ward === l.ward);
      l.finalL = finals.get(l.ward);
      l.override = o ? { litres: o.litres, reason: o.reason, by: actor.id, computedL: l.computedL } : null;
    }
    plan.status = 'approved';
    plan.approval = { by: actor.id, at: iso(nowMs()), reason: why, overrides: applied.length };
    record(actor, 'approve_plan', planId, { overrides: applied.length });
    return JSON.parse(JSON.stringify(plan));
  }

  /* ------------- anomalies ------------- */
  function detectAnomalies(actor, { asOf } = {}) {
    need(actor, 'review_anomaly');
    const t = asOf === undefined ? nowMs() : parseTime(asOf);
    if (t === null) throw new TankerAllocationError('asOf must be an ISO time');
    const from = t - cfg.anomalyWindowDays * DAY_MS;
    const found = [];
    const add = (type, subject, detail, evidence) => found.push({ type, subject, detail, evidence: [...evidence].sort() });
    const win = [...dispatches.values()].filter((d) => d.atMs >= from && d.atMs <= t);
    for (const d of win) {
      const del = deliveries.get(d.id);
      if (del && del.deliveredL > d.capacityL * cfg.capacityTolerance) add('over_capacity_delivery', d.ward, `delivered ${del.deliveredL} L from a ${d.capacityL} L tanker`, [d.id]);
      if (!del && t - d.atMs > cfg.confirmHours * HOUR_MS) add('unconfirmed_dispatch', d.ward, `no delivery confirmation ${Math.floor((t - d.atMs) / HOUR_MS)} hours after dispatch`, [d.id]);
    }
    const byVehicle = new Map();
    for (const d of win) {
      if (!byVehicle.has(d.vehicleRef)) byVehicle.set(d.vehicleRef, []);
      byVehicle.get(d.vehicleRef).push(d);
    }
    for (const [veh, list] of [...byVehicle.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
      const confirmed = list.filter((d) => deliveries.has(d.id));
      const short = confirmed.filter((d) => deliveries.get(d.id).deliveredL / d.plannedL < cfg.shortRatio);
      if (confirmed.length >= cfg.shortMinDeliveries && short.length / confirmed.length >= cfg.shortShare) add('short_delivery_pattern', veh, `${short.length} of ${confirmed.length} confirmed deliveries were below ${Math.round(cfg.shortRatio * 100)}% of plan`, short.map((d) => d.id));
      const sorted = [...list].sort((a, b) => a.atMs - b.atMs);
      for (let i = 1; i < sorted.length; i += 1) {
        if (sorted[i].ward !== sorted[i - 1].ward && sorted[i].atMs - sorted[i - 1].atMs < cfg.minTravelMinutes * 60000) add('concurrent_dispatch', veh, `dispatched to two wards ${Math.round((sorted[i].atMs - sorted[i - 1].atMs) / 60000)} minutes apart`, [sorted[i - 1].id, sorted[i].id]);
      }
      const perDay = new Map();
      for (const d of list) perDay.set(iso(d.atMs).slice(0, 10), [...(perDay.get(iso(d.atMs).slice(0, 10)) || []), d.id]);
      for (const [day, ids] of [...perDay.entries()].sort()) if (ids.length > cfg.maxTripsPerDay) add('excess_trips', veh, `${ids.length} dispatches on ${day}`, ids);
    }
    // Request surges against a weekly baseline.
    const windowMs = cfg.surgeWindowDays * DAY_MS;
    for (const w of [...wards.values()].sort((a, b) => (a.id < b.id ? -1 : 1))) {
      const reqs = [...requests.values()].filter((r) => r.ward === w.id);
      const sum = (a, b) => reqs.filter((r) => r.observedMs >= a && r.observedMs < b).reduce((s, r) => s + r.requestedL, 0);
      const recent = sum(t - windowMs, t + 1);
      const history = [];
      for (let k = 1; k <= cfg.surgeBaselineWeeks * Math.ceil(7 / cfg.surgeWindowDays); k += 1) history.push(sum(t - windowMs * (k + 1), t - windowMs * k));
      const s = detectSurge(history, recent, { config: cfg });
      if (s.flagged) add('request_surge', w.id, `requests of ${recent} L in ${cfg.surgeWindowDays} days against a baseline median of ${s.baselineMedian} L (${s.method})`, reqs.filter((r) => r.observedMs >= t - windowMs).map((r) => r.id));
    }
    // Complaint clusters by ward and type (distinct reporters).
    const clusters = new Map();
    for (const c of complaints.filter((x) => x.atMs >= from && x.atMs <= t)) {
      const k = `${c.ward}|${c.type}`;
      if (!clusters.has(k)) clusters.set(k, { reporters: new Set(), ids: [] });
      clusters.get(k).reporters.add(c.reporter);
      clusters.get(k).ids.push(c.id);
    }
    for (const [k, v] of [...clusters.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
      if (v.reporters.size >= cfg.complaintClusterMin) add('complaint_cluster', k.split('|')[0], `${v.reporters.size} distinct reporters filed ${k.split('|')[1]} complaints`, v.ids);
    }
    const out = [];
    for (const f of found) {
      const id = `AN-${sha256Hex(`${f.type}|${f.subject}|${f.evidence.join(',')}`).slice(0, 10)}`;
      if (!anomalies.has(id)) anomalies.set(id, { id, ...f, status: 'open', firstSeenAt: iso(t), advisory: true, disposition: null });
      out.push({ ...anomalies.get(id) });
    }
    record(actor, 'detect_anomalies', null, { found: out.length });
    return { asOf: iso(t), anomalies: out.sort((a, b) => (a.id < b.id ? -1 : 1)), advisory: true, ruleVersion: RULE_VERSION };
  }

  function reviewAnomaly(actor, id, { disposition, note }) {
    need(actor, 'review_anomaly', id);
    const a = anomalies.get(id);
    if (!a) throw new TankerAllocationError('unknown anomaly', 'not_found');
    if (a.status !== 'open') throw new TankerAllocationError('anomaly already reviewed', 'bad_state');
    if (!['explained', 'confirmed', 'dismissed'].includes(disposition)) throw new TankerAllocationError('disposition must be explained, confirmed or dismissed');
    const text = reasonText(note);
    a.status = 'reviewed';
    a.disposition = { value: disposition, by: actor.id, at: iso(nowMs()), note: text };
    record(actor, 'review_anomaly', id, { disposition });
    return { ...a };
  }

  /* ------------- dashboards, reports, feeds ------------- */
  function wardStats(w, asOf) {
    const reqs = [...requests.values()].filter((r) => r.ward === w.id);
    const dis = [...dispatches.values()].filter((d) => d.ward === w.id);
    const dels = [...deliveries.values()].filter((d) => d.ward === w.id);
    const lastObs = Math.max(0, ...reqs.map((r) => r.observedMs), ...dis.map((d) => d.atMs), ...dels.map((d) => d.atMs));
    const ageH = lastObs ? (asOf - lastObs) / HOUR_MS : null;
    const cc = complaints.filter((c) => c.ward === w.id);
    return {
      ward: w.id,
      requestedL: reqs.reduce((s, r) => s + r.requestedL, 0),
      plannedL: dis.reduce((s, d) => s + d.plannedL, 0),
      deliveredL: dels.reduce((s, d) => s + d.deliveredL, 0),
      dispatches: dis.length,
      confirmed: dels.length,
      complaintCount: cc.length,
      lastUpdateAt: lastObs ? iso(lastObs) : null,
      freshness: ageH === null ? 'no_data' : ageH <= cfg.staleHours ? 'current' : 'stale',
    };
  }

  function dashboard(actor, { ward } = {}) {
    const isPublic = !actor || !hasPerm(actor.role, 'view_ward');
    if (actor && !ROLES.includes(actor.role)) deny(actor, 'dashboard', ward, 'unknown role');
    const t = nowMs();
    let list = [...wards.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
    if (ward) list = list.filter((w) => w.id === ward);
    if (!isPublic && !hasPerm(actor.role, 'view_all')) list = list.filter((w) => ownsWard(actor, w.id));
    const rows = list.map((w) => {
      const s = wardStats(w, t);
      const fill = s.plannedL ? round(s.deliveredL / s.plannedL, 3) : null;
      const hide = isPublic && s.complaintCount < cfg.suppressBelow;
      return {
        ward: s.ward, requestedL: s.requestedL, plannedL: s.plannedL, deliveredL: s.deliveredL, deliveredShareOfPlan: fill, dispatches: s.dispatches, confirmed: s.confirmed,
        complaints: hide ? null : s.complaintCount, complaintsDisplay: hide ? `fewer than ${cfg.suppressBelow}` : String(s.complaintCount), lastUpdateAt: s.lastUpdateAt, freshness: s.freshness,
      };
    });
    const notices = rows.filter((r) => r.freshness !== 'current').map((r) => `Ward ${r.ward}: data is ${r.freshness === 'no_data' ? 'missing' : 'more than ' + cfg.staleHours + ' hours old'}.`);
    const degraded = [...sources.values()].filter((s) => !s.ok);
    if (degraded.length) notices.push('A data feed failed its last refresh; showing the last good data.');
    record(actor, 'dashboard', ward || null, { rows: rows.length });
    return {
      title: 'Water tanker deliveries by ward',
      summary: `${rows.length} ward${rows.length === 1 ? '' : 's'} shown. Figures come from confirmed records; allocation plans are advisory.`,
      table: { caption: 'Requested, planned and delivered litres by ward', columns: ['Ward', 'Requested L', 'Planned L', 'Delivered L', 'Delivered share of plan', 'Complaints', 'Data'], rows: rows.map((r) => [r.ward, String(r.requestedL), String(r.plannedL), String(r.deliveredL), r.deliveredShareOfPlan === null ? 'n/a' : String(r.deliveredShareOfPlan), r.complaintsDisplay, r.freshness]) },
      rows,
      notices,
      liveRegionMessage: degraded.length ? 'Some data could not be refreshed. Showing the last good data.' : '',
      colorIndependent: true,
    };
  }

  function getPlan(actor, planId) {
    need(actor, 'view_all', planId);
    const plan = plans.get(planId);
    if (!plan) throw new TankerAllocationError('unknown plan', 'not_found');
    return JSON.parse(JSON.stringify(plan));
  }

  /** Approved plans are public in aggregate: ward, litres and the published rule version. */
  function publishedPlan(planId) {
    const plan = plans.get(planId);
    if (!plan || plan.status !== 'approved') return { found: false };
    return { found: true, id: plan.id, ruleVersion: plan.ruleVersion, periodStart: plan.periodStart, periodDays: plan.periodDays, availableL: plan.availableL, lines: plan.lines.map((l) => ({ ward: l.ward, needL: l.needL, allocatedL: l.finalL, adjustedByOfficer: !!l.override })), advisory: true };
  }

  const csvCell = (v) => {
    let s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  function exportReport(actor, { ward, format = 'json' } = {}) {
    need(actor, 'export', ward || null);
    if (!['json', 'csv'].includes(format)) throw new TankerAllocationError('format must be json or csv');
    const t = nowMs();
    const rows = [...wards.values()].filter((w) => !ward || w.id === ward).sort((a, b) => (a.id < b.id ? -1 : 1)).map((w) => wardStats(w, t));
    record(actor, 'export', ward || null, { format, rows: rows.length });
    if (format === 'json') return { format, body: canonicalStringify({ schemaVersion: SCHEMA_VERSION, ruleVersion: RULE_VERSION, advisory: true, rows }) };
    const cols = ['ward', 'requestedL', 'plannedL', 'deliveredL', 'dispatches', 'confirmed', 'complaintCount', 'lastUpdateAt', 'freshness'];
    return { format, body: [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\n') };
  }

  /** Imports dispatch rows from an injected adapter. A failure keeps the last good data. */
  async function syncDispatchFeed(actor, adapter) {
    need(actor, 'sync_feed');
    const name = adapter && adapter.name;
    if (typeof name !== 'string' || !ID_RE.test(name)) throw new TankerAllocationError('adapter needs a valid name');
    let timer;
    try {
      const rows = await Promise.race([
        Promise.resolve().then(() => adapter.fetch()),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new TankerAllocationError('source timed out', 'timeout')), cfg.sourceTimeoutMs);
        }),
      ]);
      if (!Array.isArray(rows)) throw new TankerAllocationError('adapter returned a non-array', 'bad_source_data');
      let accepted = 0;
      const rejected = [];
      rows.forEach((row, index) => {
        try {
          createDispatch({ id: `feed-${name}`.slice(0, 64), role: 'dispatcher' }, row);
          accepted += 1;
        } catch (e) {
          rejected.push({ index, reason: e.code || 'error' });
        }
      });
      sources.set(name, { ok: true, lastGoodAtMs: nowMs(), errorCode: null });
      record(actor, 'sync_feed', name, { accepted, rejected: rejected.length });
      return { source: name, ok: true, accepted, rejected };
    } catch (e) {
      const prior = sources.get(name) || {};
      sources.set(name, { ...prior, ok: false, errorCode: e.code || 'source_error' });
      record(actor, 'sync_feed', name, { code: e.code || 'source_error' }, 'error');
      return { source: name, ok: false, errorCode: e.code || 'source_error', servingLastGood: !!prior.lastGoodAtMs };
    } finally {
      clearTimeout(timer);
    }
  }

  function exportAudit(actor) {
    need(actor, 'read_audit');
    return audit.map((e) => ({ ...e }));
  }

  return {
    config: cfg,
    registerWard,
    submitRequest,
    createDispatch,
    confirmDelivery,
    submitComplaint,
    computeAllocation,
    approvePlan,
    getPlan,
    publishedPlan,
    detectAnomalies,
    reviewAnomaly,
    dashboard,
    exportReport,
    syncDispatchFeed,
    exportAudit,
  };
}

export function verifyAuditChain(entries) {
  let prev = GENESIS_HASH;
  for (let i = 0; i < entries.length; i += 1) {
    const { hash, ...body } = entries[i];
    if (body.prevHash !== prev || body.seq !== i + 1 || sha256Hex(canonicalStringify(body)) !== hash) return { valid: false, brokenAt: i + 1 };
    prev = hash;
  }
  return { valid: true, brokenAt: null };
}

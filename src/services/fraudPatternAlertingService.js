/**
 * Civic service fraud-pattern alerting with human investigation controls (#2821).
 *
 * A pure, deterministic, dependency-free core.
 *
 *  - Four transparent detectors built on robust statistics (median and MAD, not
 *    mean and standard deviation): amount outliers, per-subject velocity, repeated
 *    identical transactions, and clustering just under a published approval limit.
 *  - Every alert is a confidential LEAD with the numbers behind it, benign
 *    explanations to rule out first, and a score. A lead is not a finding.
 *  - There is no function that denies, penalises, blocks or accuses. The only path
 *    forward is human: triage, an investigator's finding with a reason, a
 *    second-reviewer confirmation by a different person, then a referral to a
 *    human authority. A request for automated action is refused and audited.
 *  - Inputs are opaque pseudonymous references and transaction facts; names,
 *    contact data, IDs and demographics are refused. Alert views are access-logged.
 *    Unconfirmed leads expire.
 *  - An optional model may only re-rank alerts that the rules already produced; it
 *    cannot create one. Errors fall back to the rule score.
 *
 * No storage and no network. State lives in the object returned by createAlertDesk.
 */

export const SCHEMA_VERSION = 1;

export class FraudAlertError extends Error {
  constructor(message, code = 'invalid_input') {
    super(message);
    this.name = 'FraudAlertError';
    this.code = code;
  }
}

/* ------------------------------------------------------------ hashing (audit) */

function primesFirst(n) {
  const out = [];
  for (let c = 2; out.length < n; c += 1) if (out.every((p) => c % p !== 0)) out.push(c);
  return out;
}
const frac32 = (x) => Math.floor((x - Math.floor(x)) * 4294967296) >>> 0;
const SHA_K = primesFirst(64).map((p) => frac32(Math.cbrt(p)));
const SHA_H0 = primesFirst(8).map((p) => frac32(Math.sqrt(p)));
const rotr = (x, n) => (x >>> n) | (x << (32 - n));

function sha256Bytes(bytes) {
  const len = bytes.length;
  const padded = new Uint8Array(((len + 9 + 63) >> 6) << 6);
  padded.set(bytes);
  padded[len] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor((len * 8) / 4294967296));
  view.setUint32(padded.length - 4, (len * 8) >>> 0);
  const h = SHA_H0.slice();
  const w = new Uint32Array(64);
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i += 1) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + SHA_K[i] + w[i]) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    [a, b, c, d, e, f, g, hh].forEach((v, i) => {
      h[i] = (h[i] + v) >>> 0;
    });
  }
  const out = new Uint8Array(32);
  const ov = new DataView(out.buffer);
  h.forEach((v, i) => ov.setUint32(i * 4, v));
  return out;
}

export const sha256Hex = (text) => [...sha256Bytes(new TextEncoder().encode(String(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}


/* ------------------------------------------------------------------- policy */

export const DEFAULT_POLICY = Object.freeze({
  version: 'fraud-1',
  windowMs: 24 * 3600 * 1000,
  minHistory: 30, // transactions needed per service before amount outliers are judged
  amount: Object.freeze({ enabled: true, robustZ: 3.5 }),
  velocity: Object.freeze({ enabled: true, robustZ: 4, minCount: 5 }),
  duplicate: Object.freeze({ enabled: true, minRepeats: 3 }),
  nearLimit: Object.freeze({ enabled: true, bandShare: 0.05, z: 3, minOperatorTxns: 20, minBandTxns: 5, limits: Object.freeze({}) }),
  maxAlertsPerRun: 50,
  retentionDays: 180,
  ml: Object.freeze({ enabled: false, weight: 0.2 }),
});

export function validatePolicy(p) {
  const e = [];
  if (!p || typeof p !== 'object') return ['policy must be an object'];
  if (typeof p.version !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,39}$/i.test(p.version)) e.push('version must be a short identifier');
  const num = (v, lo, hi) => Number.isFinite(v) && v >= lo && v <= hi;
  if (!num(p.windowMs, 60000, 30 * 86400000)) e.push('windowMs must be 1 minute to 30 days');
  if (!Number.isInteger(p.minHistory) || p.minHistory < 10) e.push('minHistory must be an integer of at least 10');
  ['amount', 'velocity', 'duplicate', 'nearLimit'].forEach((k) => {
    if (!p[k] || typeof p[k].enabled !== 'boolean') e.push(`${k}.enabled must be a boolean`);
  });
  if (p.amount && !num(p.amount.robustZ, 2, 20)) e.push('amount.robustZ must be 2..20');
  if (p.velocity && (!num(p.velocity.robustZ, 2, 20) || !Number.isInteger(p.velocity.minCount) || p.velocity.minCount < 2)) e.push('velocity needs robustZ 2..20 and integer minCount >= 2');
  if (p.duplicate && (!Number.isInteger(p.duplicate.minRepeats) || p.duplicate.minRepeats < 2)) e.push('duplicate.minRepeats must be an integer of at least 2');
  if (p.nearLimit) {
    const n = p.nearLimit;
    if (!num(n.bandShare, 0.001, 0.5) || !num(n.z, 2, 20) || !Number.isInteger(n.minOperatorTxns) || n.minOperatorTxns < 10 || !Number.isInteger(n.minBandTxns) || n.minBandTxns < 3) e.push('nearLimit thresholds are out of range');
    if (!n.limits || typeof n.limits !== 'object' || Object.values(n.limits).some((v) => !Number.isFinite(v) || v <= 0)) e.push('nearLimit.limits must map service ids to positive numbers');
  }
  if (!Number.isInteger(p.maxAlertsPerRun) || p.maxAlertsPerRun < 1 || p.maxAlertsPerRun > 1000) e.push('maxAlertsPerRun must be an integer 1..1000');
  if (!Number.isInteger(p.retentionDays) || p.retentionDays < 1 || p.retentionDays > 3650) e.push('retentionDays must be an integer 1..3650');
  if (!p.ml || typeof p.ml.enabled !== 'boolean' || !num(p.ml.weight, 0, 0.5)) e.push('ml must be { enabled, weight 0..0.5 }');
  return e;
}

/* --------------------------------------------------------------- validation */

const SERVICE_RE = /^[a-z][a-z0-9_-]{1,31}$/;
const REF_RE = /^ref_[a-z0-9]{6,32}$/;
const ID_RE = /^[a-z0-9][a-z0-9_-]{1,39}$/i;
const TXN_FIELDS = ['id', 'service', 'office', 'operatorRef', 'subjectRef', 'amount', 'at'];
const FORBIDDEN_RE = /(name|phone|mobile|e-?mail|address|gender|sex|age|dob|birth|religion|caste|aadhaar|aadhar|pan|disab|health|income|ethnic|race|account|card|bank|ip|device|location|geo|lat|lng)/i;

export function validateTransaction(t) {
  if (!t || typeof t !== 'object' || Array.isArray(t)) throw new FraudAlertError('Transaction must be an object.');
  Object.keys(t).forEach((k) => {
    if (TXN_FIELDS.includes(k)) return;
    if (FORBIDDEN_RE.test(k)) throw new FraudAlertError(`Transaction must not contain "${k}" (data minimisation).`, 'forbidden_field');
    throw new FraudAlertError(`Unknown transaction field "${k}".`, 'unknown_field');
  });
  if (typeof t.id !== 'string' || !ID_RE.test(t.id)) throw new FraudAlertError('Transaction id is invalid.');
  if (typeof t.service !== 'string' || !SERVICE_RE.test(t.service)) throw new FraudAlertError('service is invalid.');
  if (t.office !== undefined && (typeof t.office !== 'string' || !SERVICE_RE.test(t.office))) throw new FraudAlertError('office is invalid.');
  if (typeof t.subjectRef !== 'string' || !REF_RE.test(t.subjectRef)) throw new FraudAlertError('subjectRef must be an opaque pseudonymous reference.', 'invalid_ref');
  if (t.operatorRef !== undefined && (typeof t.operatorRef !== 'string' || !REF_RE.test(t.operatorRef))) throw new FraudAlertError('operatorRef must be an opaque pseudonymous reference.', 'invalid_ref');
  if (!Number.isFinite(t.amount) || t.amount < 0 || t.amount > 1e9) throw new FraudAlertError('amount must be between 0 and 1e9.');
  if (!Number.isFinite(t.at) || t.at < 0) throw new FraudAlertError('at must be epoch milliseconds.');
  return { id: t.id, service: t.service, office: t.office || null, operatorRef: t.operatorRef || null, subjectRef: t.subjectRef, amount: t.amount, at: t.at };
}

/* ------------------------------------------------------- robust statistics */

export function median(values) {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (v.length === 0) return NaN;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/** Median absolute deviation. */
export function mad(values, med = median(values)) {
  return median(values.map((x) => Math.abs(x - med)));
}

/** Modified z-score 0.6745 (x - median) / MAD, with a floor so a flat series cannot divide by zero. */
export function robustZ(x, med, madValue, floor = 1e-9) {
  return (0.6745 * (x - med)) / Math.max(madValue, floor);
}

const round6 = (x) => Math.round(x * 1e6) / 1e6;
const groupBy = (items, keyFn) => {
  const m = new Map();
  items.forEach((i) => {
    const k = keyFn(i);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(i);
  });
  return m;
};

const BENIGN = {
  amount: ['legitimately large fee or a data entry slip', 'a rare but valid service variant', 'a currency or unit mix-up in the source data'],
  velocity: ['a family or a representative filing for several people', 'a camp or drive that day', 'a batch import'],
  duplicate: ['a retry after a failed payment', 'a double submit by the front end', 'a genuine repeat of a standing fee'],
  nearLimit: ['a fee schedule that naturally sits just under the limit', 'a popular package price', 'a small sample at this operator'],
};

function makeAlert(detector, key, _policy, score, evidence, txnIds) {
  return {
    id: `alr_${sha256Hex(`${detector}|${key}`).slice(0, 12)}`,
    detector,
    score: round6(Math.min(1, Math.max(0, score))),
    severity: score >= 0.8 ? 'high' : score >= 0.5 ? 'medium' : 'low',
    evidence,
    transactionIds: [...txnIds].sort().slice(0, 50),
    benignExplanations: BENIGN[detector],
    status: 'lead',
    confidential: true,
    note: 'A lead is a pattern to check, not a finding. No denial, penalty or accusation may follow from it without investigation.',
  };
}

/* ---------------------------------------------------------------- detectors */

function detectAmount(txns, policy) {
  const out = [];
  groupBy(txns, (t) => t.service).forEach((rows, service) => {
    if (rows.length < policy.minHistory) return;
    const amounts = rows.map((r) => r.amount);
    const med = median(amounts);
    const m = mad(amounts, med);
    // A flat series has MAD 0: only an exact-equal baseline, so any different value is judged against 1% of the median.
    const scale = m > 0 ? m : Math.max(Math.abs(med) * 0.01, 1e-9);
    rows.forEach((r) => {
      const z = robustZ(r.amount, med, scale);
      if (z >= policy.amount.robustZ) {
        out.push(makeAlert('amount', r.id, policy, z / (2 * policy.amount.robustZ), { service, amount: r.amount, median: round6(med), mad: round6(m), robustZ: round6(z), sample: rows.length }, [r.id]));
      }
    });
  });
  return out;
}

function detectVelocity(txns, policy) {
  const out = [];
  groupBy(txns, (t) => t.service).forEach((rows, service) => {
    const cells = groupBy(rows, (t) => `${t.subjectRef}|${Math.floor(t.at / policy.windowMs)}`);
    const counts = [...cells.values()].map((v) => v.length);
    if (rows.length < policy.minHistory || counts.length < 5) return;
    const med = median(counts);
    const m = Math.max(mad(counts, med), 1); // counts are integers: floor MAD at one event
    cells.forEach((cell, key) => {
      const z = robustZ(cell.length, med, m);
      if (cell.length >= policy.velocity.minCount && z >= policy.velocity.robustZ) {
        out.push(makeAlert('velocity', `${service}|${key}`, policy, z / (2 * policy.velocity.robustZ), { service, countInWindow: cell.length, typicalCount: med, robustZ: round6(z), windows: counts.length }, cell.map((c) => c.id)));
      }
    });
  });
  return out;
}

function detectDuplicates(txns, policy) {
  const out = [];
  groupBy(txns, (t) => `${t.service}|${t.subjectRef}|${t.amount}`).forEach((rows, key) => {
    const sorted = [...rows].sort((a, b) => a.at - b.at);
    let start = 0;
    for (let i = 0; i < sorted.length; i += 1) {
      while (sorted[i].at - sorted[start].at > policy.windowMs) start += 1;
      if (i - start + 1 >= policy.duplicate.minRepeats) {
        const run = sorted.slice(start, i + 1);
        out.push(makeAlert('duplicate', `${key}|${run[0].id}`, policy, run.length / (2 * policy.duplicate.minRepeats), { service: run[0].service, amount: run[0].amount, repeats: run.length, spanMs: run[run.length - 1].at - run[0].at }, run.map((r) => r.id)));
        start = i + 1; // one alert per run
      }
    }
  });
  return out;
}

function detectNearLimit(txns, policy) {
  const out = [];
  const limits = policy.nearLimit.limits;
  groupBy(txns, (t) => t.service).forEach((rows, service) => {
    const limit = limits[service];
    if (!limit) return;
    const inBand = (t) => t.amount >= limit * 0.95 && t.amount < limit;
    const global = rows.filter(inBand).length / rows.length;
    const p0 = Math.max(policy.nearLimit.bandShare, global); // the baseline never falls below the configured share
    groupBy(rows.filter((r) => r.operatorRef), (t) => t.operatorRef).forEach((mine, op) => {
      const n = mine.length;
      const k = mine.filter(inBand).length;
      if (n < policy.nearLimit.minOperatorTxns || k < policy.nearLimit.minBandTxns) return;
      const z = (k - n * p0) / Math.sqrt(n * p0 * (1 - p0));
      if (z >= policy.nearLimit.z) {
        out.push(makeAlert('nearLimit', `${service}|${op}`, policy, z / (2 * policy.nearLimit.z), { service, limit, operatorTxns: n, nearLimitTxns: k, baselineShare: round6(p0), z: round6(z) }, mine.filter(inBand).map((r) => r.id)));
      }
    });
  });
  return out;
}

/**
 * Runs all enabled detectors. Returns alerts ranked by score (then id), limited to
 * `maxAlertsPerRun`; the rest are counted in meta, never silently lost. A model, if
 * enabled, may only re-rank these alerts.
 */
export function detectPatterns(txnInputs, options = {}) {
  const policy = options.policy || DEFAULT_POLICY;
  const problems = validatePolicy(policy);
  if (problems.length) throw new FraudAlertError(`Invalid policy: ${problems.join('; ')}`, 'invalid_policy');
  if (!Array.isArray(txnInputs) || txnInputs.length > 200000) throw new FraudAlertError('transactions must be a list of up to 200000.');
  const seen = new Set();
  const txns = txnInputs.map((x) => {
    const t = validateTransaction(x);
    if (seen.has(t.id)) throw new FraudAlertError('Duplicate transaction id.', 'duplicate_id');
    seen.add(t.id);
    return t;
  });
  let alerts = [
    ...(policy.amount.enabled ? detectAmount(txns, policy) : []),
    ...(policy.velocity.enabled ? detectVelocity(txns, policy) : []),
    ...(policy.duplicate.enabled ? detectDuplicates(txns, policy) : []),
    ...(policy.nearLimit.enabled ? detectNearLimit(txns, policy) : []),
  ];
  let modelFailures = 0;
  if (policy.ml.enabled && options.model) {
    alerts = alerts.map((a) => {
      try {
        const s = options.model.score({ detector: a.detector, ruleScore: a.score });
        if (!Number.isFinite(s) || s < 0 || s > 1) throw new Error('out of range');
        return { ...a, ruleScore: a.score, mlScore: round6(s), score: round6((1 - policy.ml.weight) * a.score + policy.ml.weight * s) };
      } catch {
        modelFailures += 1;
        return a;
      }
    });
  }
  alerts.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const kept = alerts.slice(0, policy.maxAlertsPerRun);
  return {
    policyVersion: policy.version,
    alerts: kept,
    meta: { transactions: txns.length, raised: alerts.length, kept: kept.length, suppressedByBudget: alerts.length - kept.length, modelFailures, byDetector: Object.fromEntries(['amount', 'velocity', 'duplicate', 'nearLimit'].map((d) => [d, alerts.filter((a) => a.detector === d).length])) },
  };
}

/** Evaluator tool: alert rate per group (group is supplied by the evaluator, never read by detectors). */
export function alertRateByGroup(txns, alerts, groupOfSubject) {
  const flagged = new Set(alerts.flatMap((a) => a.transactionIds));
  const groups = new Map();
  txns.forEach((t) => {
    const g = groupOfSubject(t.subjectRef);
    const row = groups.get(g) || { group: g, transactions: 0, flagged: 0 };
    row.transactions += 1;
    if (flagged.has(t.id)) row.flagged += 1;
    groups.set(g, row);
  });
  const rows = [...groups.values()].map((r) => ({ ...r, rate: round6(r.flagged / r.transactions) })).sort((a, b) => (a.group < b.group ? -1 : 1));
  const rates = rows.map((r) => r.rate);
  const hi = Math.max(0, ...rates);
  const lo = Math.min(...rates);
  const ratio = hi === 0 ? 1 : round6(lo / hi);
  return { rows, ratio, flagForReview: rows.length > 1 && hi > 0 && ratio < 0.5 };
}

/* ------------------------------------------------------------ synthetic data */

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

/**
 * Seeded synthetic transactions with injected patterns and the ids that were
 * injected, so detector recall can be measured. Nothing describes a real person.
 */
export function buildSyntheticTransactions(seed = 1, count = 600) {
  const rnd = mulberry32(seed);
  const day = 24 * 3600 * 1000;
  const ref = (p, i) => `ref_${p}${String(i).padStart(4, '0')}`;
  const txns = [];
  for (let i = 0; i < count; i += 1) {
    txns.push({ id: `syn-t-${String(i).padStart(5, '0')}`, service: 'syn-permit', office: 'syn-office-a', operatorRef: ref('op', Math.floor(rnd() * 8)), subjectRef: ref('sb', Math.floor(rnd() * 400)), amount: 300 + Math.floor(rnd() * 150), at: Math.floor(rnd() * 30) * day + Math.floor(rnd() * day) });
  }
  const injected = { amount: [], velocity: [], duplicate: [], nearLimit: [] };
  txns.push({ id: 'syn-inj-amount', service: 'syn-permit', office: 'syn-office-a', operatorRef: ref('op', 1), subjectRef: ref('sb', 9001), amount: 9500, at: 3 * day });
  injected.amount.push('syn-inj-amount');
  for (let i = 0; i < 12; i += 1) {
    const id = `syn-inj-vel-${i}`;
    txns.push({ id, service: 'syn-permit', office: 'syn-office-a', operatorRef: ref('op', 2), subjectRef: ref('sb', 9002), amount: 300 + i, at: 10 * day + i * 1000 });
    injected.velocity.push(id);
  }
  for (let i = 0; i < 3; i += 1) {
    const id = `syn-inj-dup-${i}`;
    txns.push({ id, service: 'syn-permit', office: 'syn-office-a', operatorRef: ref('op', 3), subjectRef: ref('sb', 9003), amount: 400, at: 15 * day + i * 60000 });
    injected.duplicate.push(id);
  }
  for (let i = 0; i < 30; i += 1) {
    const id = `syn-inj-lim-${i}`;
    txns.push({ id, service: 'syn-permit', office: 'syn-office-a', operatorRef: ref('op', 7), subjectRef: ref('sb', 9100 + i), amount: 497 + (i % 3), at: 5 * day + i * 100000 });
    injected.nearLimit.push(id);
  }
  return { txns, injected, limits: { 'syn-permit': 500 } };
}

/* ------------------------------------------------------------------ the desk */

const ROLE_PERMISSIONS = Object.freeze({
  admin: ['policy:write', 'policy:activate', 'audit:read', 'detect:run', 'retention:purge', 'report:read'],
  analyst: ['detect:run'],
  investigator: ['lead:view', 'lead:triage', 'lead:finding'],
  supervisor: ['lead:view', 'lead:review', 'appeal:resolve', 'notify:record', 'report:read'],
  auditor: ['audit:read'],
  subject: ['appeal:file'],
});
export const can = (role, permission) => Boolean(ROLE_PERMISSIONS[role] && ROLE_PERMISSIONS[role].includes(permission));

const MIN_REASON = 10;
const DAY_MS = 86400000;

export function createAlertDesk(options = {}) {
  const now = options.now || (() => Date.now());
  const model = options.model || null;
  const policies = new Map();
  const active = [];
  const audit = [];
  const leads = new Map();
  let seq = 0;
  const activePolicy = () => (active.length ? policies.get(active[active.length - 1]) : DEFAULT_POLICY);

  function log(actor, action, subject, detail = {}) {
    seq += 1;
    const prev = audit.length ? audit[audit.length - 1].hash : 'genesis';
    const body = { seq, at: new Date(now()).toISOString(), actorId: actor.id, actorRole: actor.role, action, subject: subject || null, detail };
    audit.push({ ...body, prev, hash: sha256Hex(`${prev}|${canonicalJson(body)}`) });
  }
  const need = (actor, permission) => {
    if (!actor || typeof actor.id !== 'string' || !can(actor.role, permission)) throw new FraudAlertError(`Role is not allowed to perform ${permission}.`, 'forbidden');
  };
  const reasonOf = (reason) => {
    if (typeof reason !== 'string' || reason.trim().length < MIN_REASON || reason.length > 500) throw new FraudAlertError(`A reason of ${MIN_REASON} to 500 characters is required.`, 'reason_required');
    return reason.trim();
  };
  const lead = (id) => {
    const l = leads.get(id);
    if (!l) throw new FraudAlertError('Unknown lead.', 'unknown_lead');
    return l;
  };
  const view = (l) => JSON.parse(JSON.stringify({ ...l, history: undefined, findingBy: undefined, confirmedBy: undefined }));

  return {
    registerPolicy(actor, policy, reason) {
      need(actor, 'policy:write');
      const why = reasonOf(reason);
      const problems = validatePolicy(policy);
      if (problems.length) throw new FraudAlertError(`Invalid policy: ${problems.join('; ')}`, 'invalid_policy');
      if (policies.has(policy.version)) throw new FraudAlertError('Policy version already exists; versions are immutable.', 'version_exists');
      policies.set(policy.version, JSON.parse(JSON.stringify(policy)));
      log(actor, 'policy.register', policy.version, { reason: why, digest: sha256Hex(canonicalJson(policy)).slice(0, 16) });
    },
    activatePolicy(actor, version, reason) {
      need(actor, 'policy:activate');
      const why = reasonOf(reason);
      if (!policies.has(version)) throw new FraudAlertError('Unknown policy version.', 'unknown_version');
      active.push(version);
      log(actor, 'policy.activate', version, { reason: why });
    },
    rollbackPolicy(actor, reason) {
      need(actor, 'policy:activate');
      const why = reasonOf(reason);
      if (!active.length) throw new FraudAlertError('Nothing to roll back.', 'nothing_to_rollback');
      const from = active.pop();
      log(actor, 'policy.rollback', from, { reason: why });
      return activePolicy().version;
    },
    activePolicyVersion: () => activePolicy().version,

    /** Analysts run detection. They get counts only: lead details stay with investigators. */
    run(actor, txns) {
      need(actor, 'detect:run');
      const res = detectPatterns(txns, { policy: activePolicy(), model });
      let added = 0;
      res.alerts.forEach((a) => {
        if (!leads.has(a.id)) {
          leads.set(a.id, { ...a, createdAt: now(), history: [], triage: null, finding: null, review: null, referral: null, notified: false, appeal: null });
          added += 1;
        }
      });
      log(actor, 'detect.run', null, { policyVersion: res.policyVersion, ...res.meta, newLeads: added });
      return { policyVersion: res.policyVersion, newLeads: added, ...res.meta };
    },
    listLeads(actor) {
      need(actor, 'lead:view');
      const rows = [...leads.values()].sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1)).map(view);
      log(actor, 'lead.list', null, { count: rows.length });
      return rows;
    },
    viewLead(actor, id) {
      need(actor, 'lead:view');
      const l = lead(id);
      log(actor, 'lead.view', id, { detector: l.detector });
      return view(l);
    },
    triage(actor, id, decision, reason) {
      need(actor, 'lead:triage');
      const why = reasonOf(reason);
      const l = lead(id);
      if (l.status !== 'lead') throw new FraudAlertError('Lead is not awaiting triage.', 'invalid_state');
      if (!['investigate', 'dismiss'].includes(decision)) throw new FraudAlertError('Decision must be investigate or dismiss.', 'invalid_decision');
      l.status = decision === 'investigate' ? 'investigating' : 'dismissed';
      l.triage = { by: actor.id, decision };
      log(actor, `lead.${l.status === 'dismissed' ? 'dismiss' : 'investigate'}`, id, { detector: l.detector, reason: why });
    },
    recordFinding(actor, id, finding, reason) {
      need(actor, 'lead:finding');
      const why = reasonOf(reason);
      const l = lead(id);
      if (l.status !== 'investigating') throw new FraudAlertError('Lead is not under investigation.', 'invalid_state');
      if (!['substantiated', 'unfounded', 'inconclusive'].includes(finding)) throw new FraudAlertError('Unknown finding.', 'invalid_finding');
      l.finding = { by: actor.id, finding };
      l.status = finding === 'substantiated' ? 'pending_second_review' : finding === 'unfounded' ? 'closed_unfounded' : 'closed_inconclusive';
      log(actor, 'lead.finding', id, { detector: l.detector, finding, reason: why });
    },
    /** A different person confirms before any referral exists. */
    secondReview(actor, id, decision, reason) {
      need(actor, 'lead:review');
      const why = reasonOf(reason);
      const l = lead(id);
      if (l.status !== 'pending_second_review') throw new FraudAlertError('Lead is not awaiting second review.', 'invalid_state');
      if (l.finding.by === actor.id) throw new FraudAlertError('The second reviewer must be a different person.', 'same_reviewer');
      if (!['confirm', 'reject'].includes(decision)) throw new FraudAlertError('Decision must be confirm or reject.', 'invalid_decision');
      l.review = { by: actor.id, decision };
      if (decision === 'confirm') {
        l.status = 'referred';
        l.referral = { to: 'human_authority', automated: false, at: now() };
      } else l.status = 'closed_unfounded';
      log(actor, `lead.review.${decision}`, id, { detector: l.detector, reason: why });
    },
    recordNotification(actor, id) {
      need(actor, 'notify:record');
      const l = lead(id);
      if (l.status !== 'referred') throw new FraudAlertError('Only a referred lead can be notified.', 'invalid_state');
      l.notified = true;
      log(actor, 'lead.notified', id, {});
    },
    fileAppeal(actor, id, text) {
      need(actor, 'appeal:file');
      const l = lead(id);
      if (l.status !== 'referred' || !l.notified) throw new FraudAlertError('An appeal is possible once the subject has been notified of a referral.', 'invalid_state');
      if (typeof text !== 'string' || text.trim().length < 10 || text.length > 1000) throw new FraudAlertError('Appeal text must be 10 to 1000 characters.');
      l.appeal = { status: 'open' };
      log({ id: 'subject', role: 'subject' }, 'appeal.file', id, {});
    },
    resolveAppeal(actor, id, outcome, reason) {
      need(actor, 'appeal:resolve');
      const why = reasonOf(reason);
      const l = lead(id);
      if (!l.appeal || l.appeal.status !== 'open') throw new FraudAlertError('No open appeal.', 'invalid_state');
      if (actor.id === l.finding.by || actor.id === l.review.by) throw new FraudAlertError('An appeal must be decided by someone who did not decide the finding.', 'same_reviewer');
      if (!['upheld', 'dismissed'].includes(outcome)) throw new FraudAlertError('Outcome must be upheld or dismissed.', 'invalid_outcome');
      l.appeal.status = outcome;
      if (outcome === 'upheld') l.status = 'closed_overturned';
      log(actor, 'appeal.resolve', id, { outcome, reason: why });
    },
    /** Always refused and always audited: this system never acts on a lead by itself. */
    requestAutomatedAction(actor, id, action) {
      if (!actor || typeof actor.id !== 'string') throw new FraudAlertError('An actor is required.', 'forbidden');
      log(actor, 'automation.refused', id || null, { action: String(action).slice(0, 40) });
      throw new FraudAlertError('Automated denial, penalty, accusation or enforcement is not supported. Leads go to human investigation.', 'enforcement_blocked');
    },
    /** Removes leads past retention unless they were referred. */
    purgeExpired(actor) {
      need(actor, 'retention:purge');
      const cutoff = now() - activePolicy().retentionDays * DAY_MS;
      let purged = 0;
      [...leads.entries()].forEach(([id, l]) => {
        if (l.createdAt < cutoff && !['referred', 'pending_second_review'].includes(l.status)) {
          leads.delete(id);
          purged += 1;
        }
      });
      log(actor, 'retention.purge', null, { purged });
      return purged;
    },
    /** Per-detector outcomes, so thresholds can be reviewed by people. Never changes them. */
    precisionReport(actor) {
      need(actor, 'report:read');
      const rows = {};
      [...leads.values()].forEach((l) => {
        const r = rows[l.detector] || { detector: l.detector, leads: 0, dismissed: 0, unfounded: 0, referred: 0 };
        r.leads += 1;
        if (l.status === 'dismissed') r.dismissed += 1;
        if (['closed_unfounded', 'closed_overturned'].includes(l.status)) r.unfounded += 1;
        if (l.status === 'referred') r.referred += 1;
        rows[l.detector] = r;
      });
      return Object.values(rows).sort((a, b) => (a.detector < b.detector ? -1 : 1)).map((r) => ({ ...r, flagThresholdReview: r.leads >= 10 && (r.dismissed + r.unfounded) / r.leads > 0.8 }));
    },
    leadCount: () => leads.size,
    exportAudit(actor) {
      need(actor, 'audit:read');
      return audit.map((e) => JSON.parse(JSON.stringify(e)));
    },
    exportAggregate(actor, k = 5) {
      need(actor, 'audit:read');
      if (!Number.isInteger(k) || k < 2) throw new FraudAlertError('k must be an integer of at least 2.', 'invalid_k');
      const counts = new Map();
      audit.forEach((e) => counts.set(e.action, (counts.get(e.action) || 0) + 1));
      return [...counts.entries()].sort().map(([action, n]) => ({ action, count: n >= k ? n : null, suppressed: n < k }));
    },
    verifyAuditChain(entries = audit) {
      let prev = 'genesis';
      for (const e of entries) {
        const { prev: p, hash, ...body } = e;
        if (p !== prev || sha256Hex(`${prev}|${canonicalJson(body)}`) !== hash) return { ok: false, brokenAt: e.seq };
        prev = hash;
      }
      return { ok: true, brokenAt: null };
    },
  };
}

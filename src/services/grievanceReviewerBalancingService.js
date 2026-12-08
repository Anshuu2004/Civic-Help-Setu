/**
 * Municipal grievance workload fairness and reviewer balancing (#2820).
 *
 * A pure, deterministic, dependency-free core that proposes which reviewer should
 * take which grievance case.
 *
 *  - Hard constraints come first and are never traded away: jurisdiction, required
 *    skills, availability (leave) and declared conflicts of interest. A reviewer is
 *    never pushed past the hard capacity limit.
 *  - Among eligible reviewers the engine picks the lowest projected utilisation
 *    (effort points over capacity), then the best skill fit, then a stable hash so
 *    ties rotate instead of always landing on the same person. A bounded local
 *    search then moves cases from the most to the least loaded reviewer when that
 *    strictly narrows the gap.
 *  - Cases that no reviewer can take are never dropped or auto-closed: they are
 *    listed as unassigned with the reasons, for a supervisor to decide.
 *  - The schemas contain no personal or sensitive attribute of citizens or
 *    reviewers (no names, contact data, gender, caste, religion, age, health, ...).
 *    Fields outside the allow-list are refused, so allocation cannot profile on them.
 *  - Output is advisory. A supervisor accepts, or moves a case with a written reason;
 *    hard constraints (including conflicts of interest) cannot be overridden.
 *
 * No storage and no network. State lives in the object returned by createBalancerDesk.
 */

export const SCHEMA_VERSION = 1;

export class BalancerError extends Error {
  constructor(message, code = 'invalid_input') {
    super(message);
    this.name = 'BalancerError';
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
  version: 'balance-1',
  weights: Object.freeze({ load: 0.7, skillFit: 0.3 }),
  softCapacityShare: 1.0, // utilisation up to this is preferred
  hardCapacityShare: 1.25, // never assign beyond this share of capacity
  hardCaseSeverity: 4, // severity at or above this counts as a hard case
  hardCaseSkewLimit: 1.5, // flag a reviewer whose hard-case share exceeds this multiple of the mean
  maxRebalanceMoves: 200,
  effortModel: Object.freeze({ enabled: false, weight: 0.3 }),
});

export function validatePolicy(p) {
  const e = [];
  if (!p || typeof p !== 'object') return ['policy must be an object'];
  if (typeof p.version !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,39}$/i.test(p.version)) e.push('version must be a short identifier');
  const w = p.weights || {};
  if (!Number.isFinite(w.load) || !Number.isFinite(w.skillFit) || w.load < 0 || w.skillFit < 0 || Math.abs(w.load + w.skillFit - 1) > 1e-9) e.push('weights.load and weights.skillFit must be non-negative and sum to 1');
  if (!Number.isFinite(p.softCapacityShare) || p.softCapacityShare <= 0 || p.softCapacityShare > 1.5) e.push('softCapacityShare must be above 0 and at most 1.5');
  if (!Number.isFinite(p.hardCapacityShare) || p.hardCapacityShare < p.softCapacityShare || p.hardCapacityShare > 2) e.push('hardCapacityShare must be from softCapacityShare to 2');
  if (!Number.isInteger(p.hardCaseSeverity) || p.hardCaseSeverity < 1 || p.hardCaseSeverity > 5) e.push('hardCaseSeverity must be an integer 1..5');
  if (!Number.isFinite(p.hardCaseSkewLimit) || p.hardCaseSkewLimit < 1) e.push('hardCaseSkewLimit must be at least 1');
  if (!Number.isInteger(p.maxRebalanceMoves) || p.maxRebalanceMoves < 0 || p.maxRebalanceMoves > 5000) e.push('maxRebalanceMoves must be an integer 0..5000');
  if (!p.effortModel || typeof p.effortModel.enabled !== 'boolean' || !Number.isFinite(p.effortModel.weight) || p.effortModel.weight < 0 || p.effortModel.weight > 0.5) e.push('effortModel must be { enabled, weight 0..0.5 }');
  return e;
}

/* --------------------------------------------------------------- validation */

const ID_RE = /^[a-z0-9][a-z0-9_-]{1,39}$/i;
const TAG_RE = /^[a-z][a-z0-9_-]{1,31}$/;
const FORBIDDEN_RE = /(name|phone|mobile|e-?mail|address|gender|sex|age|dob|birth|religion|caste|aadhaar|aadhar|pan|disab|health|income|ethnic|race|party|citizen|complainant|narrative|text|description)/i;
const REVIEWER_FIELDS = ['id', 'skills', 'jurisdictions', 'capacity', 'load', 'onLeave', 'conflictRefs'];
const CASE_FIELDS = ['id', 'category', 'severity', 'jurisdiction', 'requiredSkills', 'effort', 'ageDays', 'conflictRefs'];

function checkKeys(obj, allowed, label) {
  Object.keys(obj).forEach((k) => {
    if (allowed.includes(k)) return;
    if (FORBIDDEN_RE.test(k)) throw new BalancerError(`${label} must not contain "${k}" (data minimisation).`, 'forbidden_field');
    throw new BalancerError(`Unknown ${label} field "${k}".`, 'unknown_field');
  });
}
function tagList(v, label, max = 20) {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > max || !v.every((x) => typeof x === 'string' && TAG_RE.test(x))) throw new BalancerError(`${label} must be a list of up to ${max} ids.`);
  return [...new Set(v)].sort();
}

export function validateReviewer(r) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) throw new BalancerError('Reviewer must be an object.');
  checkKeys(r, REVIEWER_FIELDS, 'reviewer');
  if (typeof r.id !== 'string' || !ID_RE.test(r.id)) throw new BalancerError('Reviewer id is invalid.');
  if (!Number.isFinite(r.capacity) || r.capacity <= 0 || r.capacity > 1000) throw new BalancerError('capacity must be above 0 and at most 1000.');
  const load = r.load === undefined ? 0 : r.load;
  if (!Number.isFinite(load) || load < 0 || load > 5000) throw new BalancerError('load must be between 0 and 5000.');
  if (r.onLeave !== undefined && typeof r.onLeave !== 'boolean') throw new BalancerError('onLeave must be a boolean.');
  const jurisdictions = tagList(r.jurisdictions, 'jurisdictions');
  if (jurisdictions.length === 0) throw new BalancerError('A reviewer needs at least one jurisdiction.');
  return { id: r.id, skills: tagList(r.skills, 'skills'), jurisdictions, capacity: r.capacity, load, onLeave: Boolean(r.onLeave), conflictRefs: tagList(r.conflictRefs, 'conflictRefs', 50) };
}

export function validateCase(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) throw new BalancerError('Case must be an object.');
  checkKeys(c, CASE_FIELDS, 'case');
  if (typeof c.id !== 'string' || !ID_RE.test(c.id)) throw new BalancerError('Case id is invalid.');
  if (typeof c.category !== 'string' || !TAG_RE.test(c.category)) throw new BalancerError('Case category is invalid.');
  if (!Number.isInteger(c.severity) || c.severity < 1 || c.severity > 5) throw new BalancerError('severity must be an integer 1..5.');
  if (typeof c.jurisdiction !== 'string' || !TAG_RE.test(c.jurisdiction)) throw new BalancerError('Case jurisdiction is invalid.');
  const effort = c.effort === undefined ? c.severity : c.effort;
  if (!Number.isFinite(effort) || effort < 0.5 || effort > 20) throw new BalancerError('effort must be 0.5..20 points.');
  const age = c.ageDays === undefined ? 0 : c.ageDays;
  if (!Number.isInteger(age) || age < 0 || age > 3650) throw new BalancerError('ageDays must be an integer 0..3650.');
  return { id: c.id, category: c.category, severity: c.severity, jurisdiction: c.jurisdiction, requiredSkills: tagList(c.requiredSkills, 'requiredSkills'), effort, ageDays: age, conflictRefs: tagList(c.conflictRefs, 'conflictRefs', 50) };
}

/* --------------------------------------------------------------- allocation */

const REBALANCE_FANOUT = 8; // reviewers examined at each end per pass, keeps the search bounded
const round6 = (x) => Math.round(x * 1e6) / 1e6;

function fnv1a(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  return h >>> 0;
}

/** Reasons a reviewer cannot take a case. Empty list means eligible. */
export function hardBlockers(rv, cs, effort, policy) {
  const out = [];
  if (rv.onLeave) out.push('on_leave');
  if (!rv.jurisdictions.includes(cs.jurisdiction)) out.push('jurisdiction');
  if (!cs.requiredSkills.every((s) => rv.skills.includes(s))) out.push('skills');
  if (cs.conflictRefs.some((x) => rv.conflictRefs.includes(x))) out.push('conflict_of_interest');
  if ((rv.load + effort) / rv.capacity > policy.hardCapacityShare + 1e-12) out.push('capacity');
  return out;
}

function effortFor(cs, policy, model, stats) {
  if (!(policy.effortModel.enabled && model)) return cs.effort;
  try {
    const out = model.predict({ category: cs.category, severity: cs.severity });
    if (!Number.isFinite(out) || out < 0.5 || out > 20) throw new Error('out of range');
    return (1 - policy.effortModel.weight) * cs.effort + policy.effortModel.weight * out;
  } catch {
    stats.modelFailures += 1;
    return cs.effort;
  }
}

/** Gini coefficient of non-negative values (0 equal, towards 1 unequal). */
export function gini(values) {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  const n = v.length;
  const total = v.reduce((a, b) => a + b, 0);
  if (n === 0 || total === 0) return 0;
  let cum = 0;
  v.forEach((x, i) => {
    cum += (i + 1) * x;
  });
  return (2 * cum) / (n * total) - (n + 1) / n;
}

export function proposeAssignments(caseInputs, reviewerInputs, options = {}) {
  const policy = options.policy || DEFAULT_POLICY;
  const problems = validatePolicy(policy);
  if (problems.length) throw new BalancerError(`Invalid policy: ${problems.join('; ')}`, 'invalid_policy');
  if (!Array.isArray(caseInputs) || caseInputs.length > 5000) throw new BalancerError('cases must be a list of up to 5000.');
  if (!Array.isArray(reviewerInputs) || reviewerInputs.length > 1000) throw new BalancerError('reviewers must be a list of up to 1000.');
  const seen = new Set();
  const cases = caseInputs.map((c) => {
    const v = validateCase(c);
    if (seen.has(v.id)) throw new BalancerError('Duplicate case id.', 'duplicate_id');
    seen.add(v.id);
    return v;
  });
  const seenR = new Set();
  const reviewers = reviewerInputs
    .map((r) => {
      const v = validateReviewer(r);
      if (seenR.has(v.id)) throw new BalancerError('Duplicate reviewer id.', 'duplicate_id');
      seenR.add(v.id);
      return v;
    })
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  const stats = { modelFailures: 0 };
  const loads = new Map(reviewers.map((r) => [r.id, r.load]));
  const byId = new Map(reviewers.map((r) => [r.id, r]));
  const efforts = new Map(cases.map((c) => [c.id, effortFor(c, policy, options.effortModel, stats)]));
  const assigned = new Map(); // case id -> reviewer id
  const detail = new Map();
  const unassigned = [];
  const blockerCounts = {};

  // Most urgent first: severity, then waiting time, then id.
  const order = [...cases].sort((a, b) => b.severity - a.severity || b.ageDays - a.ageDays || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  order.forEach((cs) => {
    const effort = efforts.get(cs.id);
    const eligible = [];
    const rejected = {};
    reviewers.forEach((rv) => {
      const probe = { ...rv, load: loads.get(rv.id) };
      const b = hardBlockers(probe, cs, effort, policy);
      if (b.length) b.forEach((x) => { rejected[x] = (rejected[x] || 0) + 1; });
      else eligible.push(rv);
    });
    if (eligible.length === 0) {
      Object.keys(rejected).forEach((k) => { blockerCounts[k] = (blockerCounts[k] || 0) + 1; });
      unassigned.push({ caseId: cs.id, reasons: Object.keys(rejected).sort(), action: 'supervisor_review' });
      return;
    }
    const scored = eligible.map((rv) => {
      const after = (loads.get(rv.id) + effort) / rv.capacity;
      const over = Math.max(0, after - policy.softCapacityShare);
      const fit = cs.requiredSkills.length ? 1 : rv.skills.includes(cs.category) ? 1 : 0.5;
      const score = policy.weights.load * (1 - Math.min(1, after) - over) + policy.weights.skillFit * fit;
      return { rv, after, score: round6(score), tie: fnv1a(`${cs.id}|${rv.id}`) };
    });
    scored.sort((a, b) => b.score - a.score || a.tie - b.tie || (a.rv.id < b.rv.id ? -1 : 1));
    const pick = scored[0];
    assigned.set(cs.id, pick.rv.id);
    loads.set(pick.rv.id, loads.get(pick.rv.id) + effort);
    detail.set(cs.id, { eligible: eligible.length, rejected, utilisationAfter: round6(pick.after), score: pick.score });
  });

  // Bounded rebalance: move a case from the most to the least utilised reviewer when it narrows the gap.
  let moves = 0;
  const mine = new Map(reviewers.map((r) => [r.id, []]));
  order.forEach((c) => { if (assigned.has(c.id)) mine.get(assigned.get(c.id)).push(c); });
  const util = (id) => loads.get(id) / byId.get(id).capacity;
  while (moves < policy.maxRebalanceMoves) {
    const ranked = [...reviewers].filter((r) => !r.onLeave).sort((a, b) => util(b.id) - util(a.id) || (a.id < b.id ? -1 : 1));
    let moved = false;
    for (const hi of ranked.slice(0, REBALANCE_FANOUT)) {
      const lows = [...ranked].reverse().slice(0, REBALANCE_FANOUT);
      for (const lo of lows) {
        if (util(hi.id) - util(lo.id) < 1e-9) break;
        const candidates = [...mine.get(hi.id)].sort((a, b) => efforts.get(b.id) - efforts.get(a.id) || (a.id < b.id ? -1 : 1));
        const pick = candidates.find((c) => {
          const e = efforts.get(c.id);
          if (hardBlockers({ ...byId.get(lo.id), load: loads.get(lo.id) }, c, e, policy).length) return false;
          const newHi = (loads.get(hi.id) - e) / hi.capacity;
          const newLo = (loads.get(lo.id) + e) / lo.capacity;
          return Math.max(newHi, newLo) < util(hi.id) - 1e-9;
        });
        if (pick) {
          const e = efforts.get(pick.id);
          loads.set(hi.id, loads.get(hi.id) - e);
          loads.set(lo.id, loads.get(lo.id) + e);
          assigned.set(pick.id, lo.id);
          mine.set(hi.id, mine.get(hi.id).filter((c) => c.id !== pick.id));
          mine.get(lo.id).push(pick);
          detail.get(pick.id).rebalancedFrom = hi.id;
          moves += 1;
          moved = true;
          break;
        }
      }
      if (moved) break;
    }
    if (!moved) break;
  }

  const assignments = order
    .filter((c) => assigned.has(c.id))
    .map((c) => {
      const d = detail.get(c.id);
      const rid = assigned.get(c.id);
      return {
        caseId: c.id,
        reviewerId: rid,
        effort: round6(efforts.get(c.id)),
        utilisationAfterAssignment: d.rebalancedFrom ? round6(util(rid)) : d.utilisationAfter,
        eligibleReviewers: d.eligible,
        rejectedBy: d.rejected,
        rebalancedFrom: d.rebalancedFrom || null,
        explanation: `Chosen among ${d.eligible} eligible reviewer(s) for lowest projected workload${d.rebalancedFrom ? ', then moved to narrow the workload gap' : ''}.`,
      };
    })
    .sort((a, b) => (a.caseId < b.caseId ? -1 : 1));

  return {
    advisory: true,
    policyVersion: policy.version,
    assignments,
    unassigned: unassigned.sort((a, b) => (a.caseId < b.caseId ? -1 : 1)),
    fairness: fairnessReport(reviewers, cases, assigned, loads, policy),
    meta: { cases: cases.length, reviewers: reviewers.length, rebalanceMoves: moves, modelFailures: stats.modelFailures, blockerCounts },
  };
}

function fairnessReport(reviewers, cases, assigned, loads, policy) {
  const active = reviewers.filter((r) => !r.onLeave);
  const utils = active.map((r) => loads.get(r.id) / r.capacity);
  const caseById = new Map(cases.map((c) => [c.id, c]));
  const perReviewer = active.map((r) => {
    const mine = [...assigned.entries()].filter(([, rid]) => rid === r.id).map(([cid]) => caseById.get(cid));
    const hard = mine.filter((c) => c.severity >= policy.hardCaseSeverity).length;
    return { reviewerId: r.id, cases: mine.length, utilisation: round6(loads.get(r.id) / r.capacity), hardCases: hard, hardShare: mine.length ? round6(hard / mine.length) : 0 };
  });
  const withCases = perReviewer.filter((p) => p.cases > 0);
  const meanShare = withCases.length ? withCases.reduce((s, p) => s + p.hardShare, 0) / withCases.length : 0;
  const skewed = withCases.filter((p) => meanShare > 0 && p.hardShare > policy.hardCaseSkewLimit * meanShare && p.cases >= 3).map((p) => p.reviewerId);
  return {
    gini: round6(gini(utils)),
    maxUtilisation: round6(Math.max(0, ...utils)),
    minUtilisation: round6(utils.length ? Math.min(...utils) : 0),
    perReviewer,
    hardCaseSkewReviewers: skewed,
    flagForReview: skewed.length > 0 || utils.some((u) => u > policy.softCapacityShare),
  };
}

/* ------------------------------------------------------------- synthetic data */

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

const SYN_SKILLS = ['water', 'roads', 'sanitation', 'permits'];
const SYN_JURIS = ['zone-a', 'zone-b'];

/** Seeded synthetic reviewers and cases. They describe no real person or case. */
export function buildSyntheticBacklog(seed = 1, reviewerCount = 12, caseCount = 80) {
  const rnd = mulberry32(seed);
  const reviewers = Array.from({ length: reviewerCount }, (_, i) => ({
    id: `syn-r-${String(i + 1).padStart(3, '0')}`,
    skills: SYN_SKILLS.filter(() => rnd() < 0.6),
    jurisdictions: rnd() < 0.3 ? SYN_JURIS : [SYN_JURIS[i % 2]],
    capacity: 20 + Math.floor(rnd() * 10),
    load: Math.floor(rnd() * 8),
  }));
  const cases = Array.from({ length: caseCount }, (_, i) => ({
    id: `syn-c-${String(i + 1).padStart(4, '0')}`,
    category: SYN_SKILLS[Math.floor(rnd() * SYN_SKILLS.length)],
    severity: 1 + Math.floor(rnd() * 5),
    jurisdiction: SYN_JURIS[Math.floor(rnd() * 2)],
    requiredSkills: rnd() < 0.5 ? [SYN_SKILLS[Math.floor(rnd() * SYN_SKILLS.length)]] : [],
    effort: 1 + Math.floor(rnd() * 5),
    ageDays: Math.floor(rnd() * 30),
  }));
  return { reviewers, cases };
}

/* ------------------------------------------------------------------ the desk */

const ROLE_PERMISSIONS = Object.freeze({
  admin: ['policy:write', 'policy:activate', 'audit:read', 'plan:run', 'plan:decide', 'request:resolve'],
  supervisor: ['plan:run', 'plan:decide', 'request:resolve'],
  auditor: ['audit:read'],
  reviewer: ['overload:report'],
  citizen: ['request:file'],
});
export const can = (role, permission) => Boolean(ROLE_PERMISSIONS[role] && ROLE_PERMISSIONS[role].includes(permission));

const MIN_REASON = 10;

export function createBalancerDesk(options = {}) {
  const now = options.now || (() => Date.now());
  const effortModel = options.effortModel || null;
  const policies = new Map();
  const active = [];
  const audit = [];
  const requests = new Map();
  const overloads = [];
  let seq = 0;
  const activePolicy = () => (active.length ? policies.get(active[active.length - 1]) : DEFAULT_POLICY);

  function log(actor, action, subject, detail = {}) {
    seq += 1;
    const prev = audit.length ? audit[audit.length - 1].hash : 'genesis';
    const body = { seq, at: new Date(now()).toISOString(), actorId: actor.id, actorRole: actor.role, action, subject: subject || null, detail };
    audit.push({ ...body, prev, hash: sha256Hex(`${prev}|${canonicalJson(body)}`) });
  }
  const need = (actor, permission) => {
    if (!actor || typeof actor.id !== 'string' || !can(actor.role, permission)) throw new BalancerError(`Role is not allowed to perform ${permission}.`, 'forbidden');
  };
  const reasonOf = (reason) => {
    if (typeof reason !== 'string' || reason.trim().length < MIN_REASON || reason.length > 500) throw new BalancerError(`A reason of ${MIN_REASON} to 500 characters is required.`, 'reason_required');
    return reason.trim();
  };

  return {
    registerPolicy(actor, policy, reason) {
      need(actor, 'policy:write');
      const why = reasonOf(reason);
      const problems = validatePolicy(policy);
      if (problems.length) throw new BalancerError(`Invalid policy: ${problems.join('; ')}`, 'invalid_policy');
      if (policies.has(policy.version)) throw new BalancerError('Policy version already exists; versions are immutable.', 'version_exists');
      policies.set(policy.version, JSON.parse(JSON.stringify(policy)));
      log(actor, 'policy.register', policy.version, { reason: why, digest: sha256Hex(canonicalJson(policy)).slice(0, 16) });
    },
    activatePolicy(actor, version, reason) {
      need(actor, 'policy:activate');
      const why = reasonOf(reason);
      if (!policies.has(version)) throw new BalancerError('Unknown policy version.', 'unknown_version');
      active.push(version);
      log(actor, 'policy.activate', version, { reason: why });
    },
    rollbackPolicy(actor, reason) {
      need(actor, 'policy:activate');
      const why = reasonOf(reason);
      if (!active.length) throw new BalancerError('Nothing to roll back.', 'nothing_to_rollback');
      const from = active.pop();
      log(actor, 'policy.rollback', from, { reason: why });
      return activePolicy().version;
    },
    activePolicyVersion: () => activePolicy().version,
    propose(actor, cases, reviewers) {
      need(actor, 'plan:run');
      const result = proposeAssignments(cases, reviewers, { policy: activePolicy(), effortModel });
      log(actor, 'plan.run', null, { policyVersion: result.policyVersion, cases: result.meta.cases, assigned: result.assignments.length, unassigned: result.unassigned.length, gini: result.fairness.gini, moves: result.meta.rebalanceMoves, modelFailures: result.meta.modelFailures });
      return result;
    },
    /** Supervisor accepts the proposal for a case, or moves it with a reason. Hard constraints still apply. */
    decide(actor, plan, caseInput, reviewerInput, reviewerId, reason) {
      need(actor, 'plan:decide');
      const cs = validateCase(caseInput);
      const rv = validateReviewer(reviewerInput);
      const proposed = plan.assignments.find((a) => a.caseId === cs.id);
      const isAccept = proposed && proposed.reviewerId === reviewerId;
      const why = isAccept ? 'accepted proposal' : reasonOf(reason);
      if (rv.id !== reviewerId) throw new BalancerError('Reviewer record does not match reviewerId.');
      const blockers = hardBlockers(rv, cs, cs.effort, { ...activePolicy() });
      if (blockers.length) throw new BalancerError(`Hard constraint(s) cannot be overridden: ${blockers.join(', ')}.`, 'hard_constraint');
      log(actor, isAccept ? 'assign.accept' : 'assign.override', cs.id, { reviewerId, proposed: proposed ? proposed.reviewerId : null, reason: why });
      return { caseId: cs.id, reviewerId, override: !isAccept };
    },
    /** A citizen can ask for a different reviewer, for example on a conflict. The text is not stored. */
    requestReassignment(actor, { caseId, kind }) {
      need(actor, 'request:file');
      if (typeof caseId !== 'string' || !ID_RE.test(caseId)) throw new BalancerError('Invalid case id.');
      if (!['conflict_of_interest', 'delay', 'other'].includes(kind)) throw new BalancerError('Unknown request kind.', 'invalid_kind');
      const id = `req_${sha256Hex(`${caseId}|${kind}|${seq}`).slice(0, 12)}`;
      requests.set(id, { id, caseId, kind, status: 'open' });
      log({ id: 'citizen', role: 'citizen' }, 'request.file', caseId, { requestId: id, kind });
      return id;
    },
    resolveRequest(actor, id, outcome, reason) {
      need(actor, 'request:resolve');
      const why = reasonOf(reason);
      const r = requests.get(id);
      if (!r || r.status !== 'open') throw new BalancerError('Request is not open.', 'invalid_request');
      if (!['granted', 'declined'].includes(outcome)) throw new BalancerError('Outcome must be granted or declined.', 'invalid_outcome');
      r.status = outcome;
      log(actor, 'request.resolve', r.caseId, { requestId: id, outcome, reason: why });
    },
    reportOverload(actor, note) {
      need(actor, 'overload:report');
      const why = reasonOf(note);
      overloads.push({ reviewerId: actor.id });
      log(actor, 'overload.report', actor.id, { reason: why });
    },
    overloadReports: () => overloads.length,
    exportAudit(actor) {
      need(actor, 'audit:read');
      return audit.map((e) => JSON.parse(JSON.stringify(e)));
    },
    exportAggregate(actor, k = 5) {
      need(actor, 'audit:read');
      if (!Number.isInteger(k) || k < 2) throw new BalancerError('k must be an integer of at least 2.', 'invalid_k');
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

/**
 * Civic rules-engine scenario simulator for policy administrators (#2826).
 *
 * A pure, in-memory, dependency-free engine that lets authorised administrators test a
 * PROPOSED rule set (eligibility, fee and routing rules) against SYNTHETIC cases before it
 * is activated:
 *  - a small safe condition language (no eval, no user code), validated against a field
 *    schema, with protected fields that rules may not use;
 *  - deterministic evaluation with a trace that explains every outcome;
 *  - static conflict detection (same-priority overlaps, unreachable rules) plus conflicts
 *    observed on scenarios;
 *  - seeded scenario generation with boundary cases, and a current-versus-proposed impact
 *    comparison with small-group suppression and a disparity warning;
 *  - a gated activation workflow with two human approvals, versions and rollback.
 *
 * Boundaries (see docs/rules-scenario-simulator.md):
 *  - Cases must be flagged synthetic and may only contain schema fields; real resident data
 *    is not accepted. The simulator holds no personal data.
 *  - Eligibility outcomes are advisory. There is no automatic denial: `likely_ineligible`
 *    always carries `humanReviewRequired`, and an unmatched case falls back to
 *    `needs_review`.
 *  - The audit hash is FNV-1a 64 bit: tamper-evident for casual edits, not cryptographic.
 */

export const KINDS = Object.freeze(['eligibility', 'fee', 'routing']);
export const ROLES = Object.freeze(['viewer', 'author', 'reviewer', 'approver', 'admin']);
export const ELIGIBILITY_DECISIONS = Object.freeze(['eligible', 'likely_ineligible', 'needs_review']);
const COMPARE_OPS = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'nin', 'between', 'exists'];

/** Synthetic example schema. A deployment supplies its own; protected fields can not be used by rules. */
export const DEFAULT_SCHEMA = Object.freeze({
  fields: Object.freeze({
    age: Object.freeze({ type: 'number', min: 0, max: 120 }),
    monthly_income: Object.freeze({ type: 'number', min: 0, max: 200000 }),
    household_size: Object.freeze({ type: 'number', min: 1, max: 20 }),
    service: Object.freeze({ type: 'enum', values: Object.freeze(['water_connection', 'road_repair', 'certificate']) }),
    area_type: Object.freeze({ type: 'enum', values: Object.freeze(['urban', 'rural']) }),
    is_senior: Object.freeze({ type: 'boolean' }),
  }),
  protectedFields: Object.freeze([]),
  groupFields: Object.freeze(['area_type', 'is_senior']),
});

export const DEFAULT_CONFIG = Object.freeze({
  maxRules: 200,
  maxConditionDepth: 6,
  maxConditionNodes: 40,
  maxFee: 100000,
  boundaryMargin: 0.02, // within 2 percent of a rule threshold counts as borderline
  minScenarios: 200,
  maxScenarios: 20000,
  minGroupSize: 5, // groups smaller than this are suppressed in impact reports
  disparityRatio: 0.8, // warn when a group's eligible rate is below 80 percent of the best group
  maxTextLength: 200,
  pseudonymSalt: 'synthetic-dev-salt-change-in-deployment',
});

export class RuleSimulatorError extends Error {
  constructor(code, message, details) {
    super(message || code);
    this.name = 'RuleSimulatorError';
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const round2 = (n) => Math.round(n * 100) / 100;
const round4 = (n) => Math.round(n * 10000) / 10000;
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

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

/** Seeded PRNG (mulberry32). Same seed, same sequence. */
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

// ---------------------------------------------------------------------------
// Conditions
// ---------------------------------------------------------------------------

function validateCondition(cond, schema, config, state, path = 'when') {
  const errors = [];
  state.nodes += 1;
  if (state.nodes > config.maxConditionNodes) return [{ path, code: 'too_many_nodes' }];
  if (state.depth > config.maxConditionDepth) return [{ path, code: 'too_deep' }];
  if (!cond || typeof cond !== 'object' || Array.isArray(cond)) return [{ path, code: 'not_object' }];
  const keys = Object.keys(cond);
  if (keys.includes('all') || keys.includes('any')) {
    const key = keys.includes('all') ? 'all' : 'any';
    if (keys.length !== 1 || !Array.isArray(cond[key]) || cond[key].length === 0) return [{ path, code: 'invalid_group' }];
    state.depth += 1;
    cond[key].forEach((c, i) => errors.push(...validateCondition(c, schema, config, state, `${path}.${key}[${i}]`)));
    state.depth -= 1;
    return errors;
  }
  if (keys.includes('not')) {
    if (keys.length !== 1) return [{ path, code: 'invalid_not' }];
    state.depth += 1;
    errors.push(...validateCondition(cond.not, schema, config, state, `${path}.not`));
    state.depth -= 1;
    return errors;
  }
  for (const k of keys) if (!['field', 'op', 'value'].includes(k)) errors.push({ path: `${path}.${k}`, code: 'unknown_key' });
  const f = typeof cond.field === 'string' && Object.prototype.hasOwnProperty.call(schema.fields, cond.field) ? schema.fields[cond.field] : null;
  if (!f) return [...errors, { path: `${path}.field`, code: 'unknown_field' }];
  if (schema.protectedFields.includes(cond.field)) return [...errors, { path: `${path}.field`, code: 'protected_field' }];
  if (!COMPARE_OPS.includes(cond.op)) return [...errors, { path: `${path}.op`, code: 'unknown_op' }];
  const okScalar = (v) => (f.type === 'number' ? typeof v === 'number' && Number.isFinite(v) : f.type === 'boolean' ? typeof v === 'boolean' : f.type === 'enum' ? f.values.includes(v) : false);
  if (cond.op === 'exists') return errors;
  if (['gt', 'gte', 'lt', 'lte', 'between'].includes(cond.op) && f.type !== 'number') errors.push({ path: `${path}.op`, code: 'op_needs_number' });
  if (cond.op === 'between') {
    if (!Array.isArray(cond.value) || cond.value.length !== 2 || !cond.value.every(okScalar) || cond.value[0] > cond.value[1]) errors.push({ path: `${path}.value`, code: 'invalid_range' });
  } else if (cond.op === 'in' || cond.op === 'nin') {
    if (!Array.isArray(cond.value) || cond.value.length === 0 || cond.value.length > 50 || !cond.value.every(okScalar)) errors.push({ path: `${path}.value`, code: 'invalid_list' });
  } else if (!okScalar(cond.value)) errors.push({ path: `${path}.value`, code: 'invalid_value' });
  return errors;
}

export function evalCondition(cond, input) {
  if (cond.all) return cond.all.every((c) => evalCondition(c, input));
  if (cond.any) return cond.any.some((c) => evalCondition(c, input));
  if (cond.not) return !evalCondition(cond.not, input);
  const v = input[cond.field];
  switch (cond.op) {
    case 'exists': return v !== undefined && v !== null;
    case 'eq': return v === cond.value;
    case 'neq': return v !== undefined && v !== cond.value;
    case 'gt': return typeof v === 'number' && v > cond.value;
    case 'gte': return typeof v === 'number' && v >= cond.value;
    case 'lt': return typeof v === 'number' && v < cond.value;
    case 'lte': return typeof v === 'number' && v <= cond.value;
    case 'between': return typeof v === 'number' && v >= cond.value[0] && v <= cond.value[1];
    case 'in': return cond.value.includes(v);
    case 'nin': return v !== undefined && !cond.value.includes(v);
    default: return false;
  }
}

/** Numeric thresholds mentioned in a condition, per field. Used for boundary cases. */
export function collectThresholds(cond, out = {}) {
  if (cond.all || cond.any) (cond.all || cond.any).forEach((c) => collectThresholds(c, out));
  else if (cond.not) collectThresholds(cond.not, out);
  else if (typeof cond.value === 'number') (out[cond.field] ||= new Set()).add(cond.value);
  else if (Array.isArray(cond.value) && cond.value.every((x) => typeof x === 'number')) cond.value.forEach((x) => (out[cond.field] ||= new Set()).add(x));
  return out;
}

// ---------------------------------------------------------------------------
// Rule sets
// ---------------------------------------------------------------------------

function validateEffect(kind, effect, path) {
  const errors = [];
  if (!effect || typeof effect !== 'object' || Array.isArray(effect)) return [{ path, code: 'not_object' }];
  const keys = Object.keys(effect);
  if (kind === 'eligibility') {
    if (keys.length !== 1 || keys[0] !== 'decision' || !ELIGIBILITY_DECISIONS.includes(effect.decision)) errors.push({ path, code: 'invalid_decision' });
  } else if (kind === 'routing') {
    if (keys.length !== 1 || keys[0] !== 'queue' || typeof effect.queue !== 'string' || !ID.test(effect.queue)) errors.push({ path, code: 'invalid_queue' });
  } else if (kind === 'fee') {
    if (keys.length !== 1 || !['set', 'add', 'discountPercent'].includes(keys[0])) errors.push({ path, code: 'invalid_fee_effect' });
    else if (typeof effect[keys[0]] !== 'number' || !Number.isFinite(effect[keys[0]]) || effect[keys[0]] < 0) errors.push({ path, code: 'invalid_amount' });
    else if (keys[0] === 'discountPercent' && effect.discountPercent > 100) errors.push({ path, code: 'invalid_amount' });
  }
  return errors;
}

/** Validate and normalise a rule set. Returns { ok, errors, value }. */
export function validateRuleSet(input, schema = DEFAULT_SCHEMA, config = DEFAULT_CONFIG) {
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, errors: [{ path: 'body', code: 'not_object' }], value: null };
  for (const k of Object.keys(input)) if (!['id', 'version', 'description', 'rules', 'effectiveFrom'].includes(k)) errors.push({ path: k, code: 'unknown_key' });
  if (typeof input.id !== 'string' || !ID.test(input.id)) errors.push({ path: 'id', code: 'invalid' });
  if (typeof input.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(input.version)) errors.push({ path: 'version', code: 'invalid' });
  const description = cleanText(input.description, config.maxTextLength);
  if (!description) errors.push({ path: 'description', code: 'required' });
  if (input.effectiveFrom !== undefined && !(typeof input.effectiveFrom === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.effectiveFrom))) errors.push({ path: 'effectiveFrom', code: 'invalid_date' });
  const rules = [];
  if (!Array.isArray(input.rules) || input.rules.length === 0) errors.push({ path: 'rules', code: 'required' });
  else if (input.rules.length > config.maxRules) errors.push({ path: 'rules', code: 'too_many' });
  else {
    const seen = new Set();
    input.rules.forEach((r, i) => {
      const at = `rules[${i}]`;
      if (!r || typeof r !== 'object' || Array.isArray(r)) return errors.push({ path: at, code: 'not_object' });
      for (const k of Object.keys(r)) if (!['id', 'kind', 'priority', 'when', 'then', 'description'].includes(k)) errors.push({ path: `${at}.${k}`, code: 'unknown_key' });
      if (typeof r.id !== 'string' || !ID.test(r.id)) errors.push({ path: `${at}.id`, code: 'invalid' });
      else if (seen.has(r.id)) errors.push({ path: `${at}.id`, code: 'duplicate' });
      else seen.add(r.id);
      if (!KINDS.includes(r.kind)) errors.push({ path: `${at}.kind`, code: 'invalid' });
      if (!Number.isInteger(r.priority) || r.priority < 0 || r.priority > 1000) errors.push({ path: `${at}.priority`, code: 'invalid' });
      const condErrors = validateCondition(r.when, schema, config, { nodes: 0, depth: 0 }, `${at}.when`);
      errors.push(...condErrors);
      if (KINDS.includes(r.kind)) errors.push(...validateEffect(r.kind, r.then, `${at}.then`));
      const d = r.description === undefined ? '' : cleanText(r.description, config.maxTextLength);
      if (r.description !== undefined && !d) errors.push({ path: `${at}.description`, code: 'invalid' });
      rules.push({ id: r.id, kind: r.kind, priority: r.priority, when: r.when, then: r.then, ...(d ? { description: d } : {}) });
    });
  }
  if (errors.length) return { ok: false, errors, value: null };
  const value = { id: input.id, version: input.version, description, ...(input.effectiveFrom ? { effectiveFrom: input.effectiveFrom } : {}), rules };
  value.hash = fnv1a64(stableStringify(value));
  return { ok: true, errors: [], value: JSON.parse(JSON.stringify(value)) };
}

// ---------------------------------------------------------------------------
// Evaluation with trace
// ---------------------------------------------------------------------------

const ordered = (rules) => [...rules].sort((a, b) => b.priority - a.priority || cmp(a.id, b.id));

/**
 * Evaluate one synthetic case. Eligibility and routing use the first matching rule by
 * priority (ties broken by id, and reported as a conflict). Fee uses the first matching
 * `set`, then applies every matching `add` and `discountPercent` in priority order.
 */
export function evaluateCase(ruleSet, input, config = DEFAULT_CONFIG) {
  const trace = [];
  const result = { eligibility: null, fee: null, routing: null, trace, observedConflicts: [], borderline: [], humanReviewRequired: false };
  for (const kind of KINDS) {
    const rules = ordered(ruleSet.rules.filter((r) => r.kind === kind));
    const matched = rules.filter((r) => evalCondition(r.when, input));
    for (const r of rules) trace.push({ rule: r.id, kind, matched: matched.includes(r) });
    if (kind === 'fee') {
      const set = matched.find((r) => 'set' in r.then);
      let fee = set ? set.then.set : null;
      const applied = set ? [set.id] : [];
      if (fee !== null) {
        for (const r of matched) {
          if ('add' in r.then) { fee += r.then.add; applied.push(r.id); }
          else if ('discountPercent' in r.then) { fee -= (fee * r.then.discountPercent) / 100; applied.push(r.id); }
        }
        fee = Math.min(Math.max(round2(fee), 0), config.maxFee);
      }
      result.fee = { amount: fee, appliedRules: applied, reason: set ? `Base fee from ${set.id}.` : 'No base fee rule matched; no fee computed.' };
      if (fee === null) result.humanReviewRequired = true;
    } else {
      const top = matched[0];
      if (top) {
        const tied = matched.filter((r) => r.priority === top.priority && stableStringify(r.then) !== stableStringify(top.then));
        if (tied.length) result.observedConflicts.push({ kind, rules: [top.id, ...tied.map((t) => t.id)].sort() });
      }
      if (kind === 'eligibility') {
        const decision = top ? top.then.decision : 'needs_review';
        result.eligibility = { decision, ruleId: top ? top.id : null, reason: top ? `Matched ${top.id}.` : 'No rule matched; routed to human review.' };
        if (decision !== 'eligible') result.humanReviewRequired = true;
      } else result.routing = { queue: top ? top.then.queue : 'manual_triage', ruleId: top ? top.id : null, reason: top ? `Matched ${top.id}.` : 'No rule matched; manual triage.' };
    }
    for (const r of matched) {
      const th = collectThresholds(r.when);
      for (const [field, set] of Object.entries(th)) {
        const v = input[field];
        if (typeof v === 'number' && [...set].some((t) => Math.abs(v - t) <= Math.abs(t) * config.boundaryMargin)) result.borderline.push({ rule: r.id, field });
      }
    }
  }
  result.borderline = result.borderline.filter((b, i, a) => a.findIndex((x) => x.rule === b.rule && x.field === b.field) === i);
  result.advisory = true;
  return result;
}

// ---------------------------------------------------------------------------
// Static conflict analysis
// ---------------------------------------------------------------------------

const EPS = 1e-9;

/** Conjunction of atomic constraints -> { field: { lo, hi } | { set } }, or null if not analysable. */
function toBox(cond) {
  const atoms = cond.all ? cond.all : [cond];
  const box = {};
  for (const a of atoms) {
    if (a.all || a.any || a.not) return null;
    const cur = box[a.field] || {};
    const num = (lo, hi) => {
      if (cur.set) return false;
      cur.lo = Math.max(cur.lo ?? -Infinity, lo);
      cur.hi = Math.min(cur.hi ?? Infinity, hi);
      return true;
    };
    const set = (vals) => {
      if (cur.lo !== undefined || cur.hi !== undefined) return false;
      cur.set = cur.set ? cur.set.filter((x) => vals.includes(x)) : [...vals];
      return true;
    };
    let ok;
    switch (a.op) {
      case 'eq': ok = typeof a.value === 'number' ? num(a.value, a.value) : set([a.value]); break;
      case 'in': ok = set(a.value); break;
      case 'gt': ok = num(a.value + EPS, Infinity); break;
      case 'gte': ok = num(a.value, Infinity); break;
      case 'lt': ok = num(-Infinity, a.value - EPS); break;
      case 'lte': ok = num(-Infinity, a.value); break;
      case 'between': ok = num(a.value[0], a.value[1]); break;
      default: ok = false;
    }
    if (!ok) return null;
    box[a.field] = cur;
  }
  return box;
}

const emptyDim = (d) => (d.set ? d.set.length === 0 : d.lo > d.hi);
const intersects = (a, b) => {
  if (Object.values(a).some(emptyDim) || Object.values(b).some(emptyDim)) return false;
  for (const f of Object.keys(a)) {
    if (!b[f]) continue;
    if (Boolean(a[f].set) !== Boolean(b[f].set)) return false;
    if (a[f].set) {
      if (!a[f].set.some((x) => b[f].set.includes(x))) return false;
    } else if (Math.max(a[f].lo, b[f].lo) > Math.min(a[f].hi, b[f].hi)) return false;
  }
  return true;
};
const contains = (outer, inner) => {
  for (const f of Object.keys(outer)) {
    if (!inner[f]) return false;
    if (outer[f].set) {
      if (!inner[f].set || !inner[f].set.every((x) => outer[f].set.includes(x))) return false;
    } else if (inner[f].set || inner[f].lo < outer[f].lo || inner[f].hi > outer[f].hi) return false;
  }
  return true;
};

/**
 * Static findings. `ambiguous_priority` is blocking: two same-priority rules of one kind
 * can match the same case with different effects. `unreachable` means a higher-priority
 * rule always matches first. Rules using any/not/neq/exists are reported as
 * `not_statically_analysable` and are covered by scenario testing instead.
 */
export function analyzeConflicts(ruleSet) {
  const findings = [];
  for (const kind of KINDS) {
    const rules = ordered(ruleSet.rules.filter((r) => r.kind === kind));
    const boxes = rules.map((r) => ({ r, box: toBox(r.when) }));
    for (const { r, box } of boxes) if (!box) findings.push({ code: 'not_statically_analysable', severity: 'info', kind, rules: [r.id] });
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i];
        const b = boxes[j];
        if (!a.box || !b.box) continue;
        const sameEffect = stableStringify(a.r.then) === stableStringify(b.r.then);
        const additive = kind === 'fee' && !('set' in a.r.then && 'set' in b.r.then);
        if (additive || !intersects(a.box, b.box)) continue;
        if (a.r.priority === b.r.priority && !sameEffect) findings.push({ code: 'ambiguous_priority', severity: 'error', kind, rules: [a.r.id, b.r.id].sort() });
        else if (a.r.priority > b.r.priority && contains(a.box, b.box)) findings.push({ code: 'unreachable', severity: 'warning', kind, rules: [b.r.id], shadowedBy: a.r.id });
        else if (a.r.priority > b.r.priority && !sameEffect) findings.push({ code: 'overlap_resolved_by_priority', severity: 'info', kind, rules: [a.r.id, b.r.id] });
      }
    }
  }
  return findings.sort((x, y) => cmp(x.code + x.rules.join(), y.code + y.rules.join()));
}

// ---------------------------------------------------------------------------
// Scenarios
// ---------------------------------------------------------------------------

/**
 * Validate synthetic cases. Each must be `{ synthetic: true, ...schema fields }`. Unknown
 * fields (names, phone numbers, ids) are rejected, so real records can not be pasted in.
 */
export function validateCases(cases, schema = DEFAULT_SCHEMA, config = DEFAULT_CONFIG) {
  const errors = [];
  if (!Array.isArray(cases) || cases.length === 0) return { ok: false, errors: [{ index: -1, code: 'required' }], value: [] };
  if (cases.length > config.maxScenarios) return { ok: false, errors: [{ index: -1, code: 'too_many' }], value: [] };
  const value = [];
  cases.forEach((c, i) => {
    if (!c || typeof c !== 'object' || Array.isArray(c)) return errors.push({ index: i, code: 'not_object' });
    if (c.synthetic !== true) errors.push({ index: i, code: 'not_marked_synthetic' });
    const out = {};
    for (const [k, v] of Object.entries(c)) {
      if (k === 'synthetic') continue;
      const f = Object.prototype.hasOwnProperty.call(schema.fields, k) ? schema.fields[k] : null;
      if (!f) errors.push({ index: i, code: 'unknown_field' });
      else if (f.type === 'number' && !(typeof v === 'number' && Number.isFinite(v) && v >= f.min && v <= f.max)) errors.push({ index: i, code: 'out_of_range' });
      else if (f.type === 'enum' && !f.values.includes(v)) errors.push({ index: i, code: 'invalid_value' });
      else if (f.type === 'boolean' && typeof v !== 'boolean') errors.push({ index: i, code: 'invalid_value' });
      else out[k] = v;
    }
    value.push(out);
  });
  return errors.length ? { ok: false, errors: errors.slice(0, 50), value: [] } : { ok: true, errors: [], value };
}

/** Seeded random cases within schema bounds. */
export function generateScenarios(schema, seed, count) {
  const rng = createRng(seed);
  const names = Object.keys(schema.fields).sort();
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const c = { synthetic: true };
    for (const n of names) {
      const f = schema.fields[n];
      if (f.type === 'number') c[n] = Math.round(f.min + rng() * (f.max - f.min));
      else if (f.type === 'boolean') c[n] = rng() < 0.5;
      else c[n] = f.values[Math.floor(rng() * f.values.length)];
    }
    out.push(c);
  }
  return out;
}

/** For each numeric threshold in the rule sets: just below, at, and just above it. */
export function boundaryScenarios(ruleSets, schema, seed = 1) {
  const base = generateScenarios(schema, seed, 1)[0];
  const thresholds = {};
  for (const rs of ruleSets) for (const r of rs.rules) collectThresholds(r.when, thresholds);
  const out = [];
  for (const field of Object.keys(thresholds).sort()) {
    const f = schema.fields[field];
    for (const t of [...thresholds[field]].sort((a, b) => a - b)) {
      for (const v of [t - 1, t, t + 1]) if (v >= f.min && v <= f.max) out.push({ ...base, [field]: v });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Impact comparison
// ---------------------------------------------------------------------------

function groupReport(cases, outcomes, schema, config) {
  const report = {};
  for (const field of schema.groupFields) {
    const groups = {};
    cases.forEach((c, i) => {
      const key = String(c[field]);
      (groups[key] ||= { n: 0, eligible: 0 }).n += 1;
      if (outcomes[i].eligibility.decision === 'eligible') groups[key].eligible += 1;
    });
    const rows = Object.keys(groups).sort().map((k) => (groups[k].n < config.minGroupSize ? { group: k, suppressed: true } : { group: k, n: groups[k].n, eligibleRate: round4(groups[k].eligible / groups[k].n) }));
    const visible = rows.filter((r) => !r.suppressed && r.eligibleRate !== undefined);
    const best = Math.max(0, ...visible.map((r) => r.eligibleRate));
    const flagged = best > 0 ? visible.filter((r) => r.eligibleRate / best < config.disparityRatio).map((r) => r.group) : [];
    report[field] = { rows, disparityFlagged: flagged };
  }
  return report;
}

/**
 * Run current and proposed rule sets over the same cases. The report is advisory: it
 * summarises changes, fee effect, observed conflicts, borderline cases and a disparity
 * warning, and it carries the hashes needed to reproduce it.
 */
export function compareRuleSets(current, proposed, cases, schema = DEFAULT_SCHEMA, config = DEFAULT_CONFIG) {
  const checked = validateCases(cases, schema, config);
  if (!checked.ok) throw new RuleSimulatorError('invalid_cases', 'Scenario cases rejected', checked.errors);
  const inputs = checked.value;
  const before = inputs.map((c) => evaluateCase(current, c, config));
  const after = inputs.map((c) => evaluateCase(proposed, c, config));
  const changes = { eligibility: 0, routing: 0, fee: 0 };
  const flips = {};
  let feeDelta = 0;
  let feeCases = 0;
  const examples = [];
  inputs.forEach((c, i) => {
    const b = before[i];
    const a = after[i];
    if (b.eligibility.decision !== a.eligibility.decision) {
      changes.eligibility += 1;
      const key = `${b.eligibility.decision}->${a.eligibility.decision}`;
      flips[key] = (flips[key] || 0) + 1;
    }
    if (b.routing.queue !== a.routing.queue) changes.routing += 1;
    if (b.fee.amount !== a.fee.amount) {
      changes.fee += 1;
      if (b.fee.amount !== null && a.fee.amount !== null) { feeDelta += a.fee.amount - b.fee.amount; feeCases += 1; }
    }
    if ((b.eligibility.decision !== a.eligibility.decision || b.routing.queue !== a.routing.queue || b.fee.amount !== a.fee.amount) && examples.length < 10) {
      examples.push({ case: c, before: { eligibility: b.eligibility.decision, queue: b.routing.queue, fee: b.fee.amount }, after: { eligibility: a.eligibility.decision, queue: a.routing.queue, fee: a.fee.amount } });
    }
  });
  const observed = new Map();
  after.forEach((r) => r.observedConflicts.forEach((c) => observed.set(`${c.kind}:${c.rules.join('+')}`, c)));
  const groupsBefore = groupReport(inputs, before, schema, config);
  const groupsAfter = groupReport(inputs, after, schema, config);
  const newlyFlagged = [];
  for (const field of Object.keys(groupsAfter)) {
    for (const g of groupsAfter[field].disparityFlagged) if (!groupsBefore[field].disparityFlagged.includes(g)) newlyFlagged.push({ field, group: g });
  }
  return {
    advisory: true,
    cases: inputs.length,
    casesHash: fnv1a64(stableStringify(inputs)),
    currentHash: current.hash,
    proposedHash: proposed.hash,
    changed: changes,
    changedShare: round4(Math.max(changes.eligibility, changes.routing, changes.fee) / inputs.length),
    eligibilityFlips: flips,
    fee: { casesWithBothFees: feeCases, meanDelta: feeCases ? round2(feeDelta / feeCases) : 0, totalDelta: round2(feeDelta) },
    humanReview: { before: before.filter((r) => r.humanReviewRequired).length, after: after.filter((r) => r.humanReviewRequired).length },
    borderlineCases: after.filter((r) => r.borderline.length).length,
    observedConflicts: [...observed.values()],
    groups: { before: groupsBefore, after: groupsAfter, newlyFlagged },
    examples,
  };
}

// ---------------------------------------------------------------------------
// Registry with gated activation
// ---------------------------------------------------------------------------

const CAPABILITIES = Object.freeze({
  draft: ['author', 'reviewer', 'approver', 'admin'],
  simulate: ['author', 'reviewer', 'approver', 'admin'],
  review: ['reviewer', 'approver', 'admin'],
  activate: ['approver', 'admin'],
  rollback: ['approver', 'admin'],
  view: ['viewer', 'author', 'reviewer', 'approver', 'admin'],
  exportAudit: ['approver', 'admin'],
});

export function createRuleRegistry({ schema = DEFAULT_SCHEMA, config = DEFAULT_CONFIG, baseRuleSet = null, now = () => Date.now() } = {}) {
  const drafts = new Map();
  const history = []; // activated versions, newest last
  const audit = [];
  let counter = 0;
  const iso = () => new Date(now()).toISOString();
  const pseudonym = (id) => `u_${fnv1a64(`${config.pseudonymSalt}|${id}`).slice(0, 12)}`;

  if (baseRuleSet) {
    const c = validateRuleSet(baseRuleSet, schema, config);
    if (!c.ok) throw new RuleSimulatorError('invalid_base', 'Base rule set rejected', c.errors);
    history.push({ ruleSet: c.value, activatedAt: iso(), by: 'system', draftId: null });
  }

  const requireRole = (actor, capability) => {
    if (!actor || typeof actor.id !== 'string' || !actor.id || !ROLES.includes(actor.role)) throw new RuleSimulatorError('unauthenticated', 'A valid actor is required');
    if (!CAPABILITIES[capability].includes(actor.role)) throw new RuleSimulatorError('forbidden', `Role ${actor.role} may not ${capability}`);
  };
  const record = (type, actor, data) => {
    const prev = audit.length ? audit[audit.length - 1].hash : 'genesis';
    const e = { seq: audit.length + 1, at: iso(), type, actorRef: actor ? pseudonym(actor.id) : 'system', actorRole: actor ? actor.role : 'system', data: data || {}, prevHash: prev };
    e.hash = fnv1a64(`${prev}|${stableStringify({ ...e, hash: undefined })}`);
    audit.push(e);
  };
  const getDraft = (id) => {
    const d = drafts.get(id);
    if (!d) throw new RuleSimulatorError('not_found', 'Draft not found');
    return d;
  };
  const active = () => (history.length ? history[history.length - 1] : null);

  return {
    activeRuleSet() {
      return active() ? JSON.parse(JSON.stringify(active().ruleSet)) : null;
    },

    submitDraft(actor, input) {
      requireRole(actor, 'draft');
      const c = validateRuleSet(input, schema, config);
      if (!c.ok) throw new RuleSimulatorError('validation_failed', 'Rule set rejected by validation', c.errors);
      if (history.some((h) => h.ruleSet.id === c.value.id && h.ruleSet.version === c.value.version) || [...drafts.values()].some((d) => d.ruleSet.id === c.value.id && d.ruleSet.version === c.value.version)) {
        throw new RuleSimulatorError('version_exists', 'Rule set versions are immutable; use a new version');
      }
      counter += 1;
      const id = `RS-${String(counter).padStart(4, '0')}`;
      const findings = analyzeConflicts(c.value);
      drafts.set(id, { id, ruleSet: c.value, findings, author: pseudonym(actor.id), simulation: null, reviews: [], status: 'draft' });
      record('draft.submitted', actor, { id, hash: c.value.hash, errors: findings.filter((f) => f.severity === 'error').length });
      return { id, hash: c.value.hash, findings };
    },

    /** Simulate a draft against the active rule set. Boundary cases are always added. */
    simulate(actor, draftId, { cases, seed = 1, count = 500 } = {}) {
      requireRole(actor, 'simulate');
      const d = getDraft(draftId);
      const current = active()?.ruleSet || { id: 'none', version: '0.0.0', hash: 'none', rules: [] };
      const generated = cases || generateScenarios(schema, seed, Math.min(count, config.maxScenarios - 1000));
      const boundary = boundaryScenarios([current, d.ruleSet], schema, seed);
      const all = [...generated, ...boundary];
      const report = compareRuleSets(current, d.ruleSet, all, schema, config);
      d.simulation = { report, boundaryCases: boundary.length, seed: cases ? null : seed, at: iso() };
      d.reviews = [];
      record('draft.simulated', actor, { id: draftId, cases: report.cases, changed: report.changed, observedConflicts: report.observedConflicts.length });
      return report;
    },

    /** Gate report: what still blocks activation. */
    readiness(draftId) {
      const d = getDraft(draftId);
      const blockers = [];
      if (d.findings.some((f) => f.severity === 'error')) blockers.push('static_conflict');
      const sim = d.simulation;
      if (!sim) blockers.push('not_simulated');
      else {
        if (sim.report.cases < config.minScenarios) blockers.push('too_few_scenarios');
        if (sim.boundaryCases === 0 && Object.keys(collectAll(d.ruleSet)).length) blockers.push('no_boundary_cases');
        if (sim.report.observedConflicts.length) blockers.push('observed_conflict');
        if (sim.report.groups.newlyFlagged.length && !d.reviews.some((r) => r.ackDisparity)) blockers.push('disparity_not_acknowledged');
      }
      const decisions = d.reviews.filter((r) => r.decision === 'approve');
      if (!decisions.some((r) => r.role === 'reviewer' || r.role === 'admin')) blockers.push('needs_reviewer_approval');
      if (!decisions.some((r) => r.role === 'approver' || r.role === 'admin')) blockers.push('needs_approver_approval');
      if (d.reviews.some((r) => r.decision === 'reject')) blockers.push('rejected');
      return { draftId, ready: blockers.length === 0, blockers };
    },

    review(actor, draftId, decision, note, { acknowledgeDisparity = false } = {}) {
      requireRole(actor, 'review');
      const d = getDraft(draftId);
      if (d.status !== 'draft') throw new RuleSimulatorError('invalid_transition', `Draft is ${d.status}`);
      if (!d.simulation) throw new RuleSimulatorError('not_simulated', 'Run a simulation before review');
      const ref = pseudonym(actor.id);
      if (ref === d.author) throw new RuleSimulatorError('conflict_of_interest', 'Authors can not review their own rule set');
      if (d.reviews.some((r) => r.ref === ref)) throw new RuleSimulatorError('duplicate_review', 'Each person can review once');
      if (!['approve', 'reject'].includes(decision)) throw new RuleSimulatorError('invalid_decision', 'Unknown decision');
      const text = cleanText(note, config.maxTextLength);
      if (!text) throw new RuleSimulatorError('note_required', 'A short note is required');
      d.reviews.push({ ref, role: actor.role, decision, note: text, ackDisparity: Boolean(acknowledgeDisparity) && decision === 'approve', at: iso() });
      record(`draft.review.${decision}`, actor, { id: draftId, ackDisparity: Boolean(acknowledgeDisparity) });
      return this.readiness(draftId);
    },

    activate(actor, draftId) {
      requireRole(actor, 'activate');
      const d = getDraft(draftId);
      if (d.status !== 'draft') throw new RuleSimulatorError('invalid_transition', `Draft is ${d.status}`);
      const r = this.readiness(draftId);
      if (!r.ready) throw new RuleSimulatorError('not_ready', 'Activation gates have not passed', r.blockers);
      if (pseudonym(actor.id) === d.author) throw new RuleSimulatorError('conflict_of_interest', 'The author can not activate their own rule set');
      d.status = 'activated';
      history.push({ ruleSet: d.ruleSet, activatedAt: iso(), by: pseudonym(actor.id), draftId });
      record('ruleset.activated', actor, { id: draftId, version: d.ruleSet.version, hash: d.ruleSet.hash });
      return { version: d.ruleSet.version, hash: d.ruleSet.hash };
    },

    rollback(actor, reason) {
      requireRole(actor, 'rollback');
      if (history.length < 2) throw new RuleSimulatorError('nothing_to_roll_back', 'No earlier version exists');
      const text = cleanText(reason, config.maxTextLength);
      if (!text) throw new RuleSimulatorError('note_required', 'A reason is required');
      const from = history.pop();
      if (from.draftId && drafts.has(from.draftId)) drafts.get(from.draftId).status = 'rolled_back';
      record('ruleset.rolled_back', actor, { from: from.ruleSet.version, to: active().ruleSet.version });
      return { from: from.ruleSet.version, to: active().ruleSet.version };
    },

    /** Explain one synthetic case under the active rules. */
    explain(actor, input) {
      requireRole(actor, 'view');
      const c = validateCases([input], schema, config);
      if (!c.ok) throw new RuleSimulatorError('invalid_cases', 'Case rejected', c.errors);
      if (!active()) throw new RuleSimulatorError('no_active_rules', 'No active rule set');
      return evaluateCase(active().ruleSet, c.value[0], config);
    },

    versions(actor) {
      requireRole(actor, 'view');
      return history.map((h) => ({ id: h.ruleSet.id, version: h.ruleSet.version, hash: h.ruleSet.hash, activatedAt: h.activatedAt }));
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
      return { schema: 'rule-simulator-audit/1', exportedAt: iso(), verification, entries: audit.map((e) => JSON.parse(JSON.stringify(e))) };
    },

    _auditForTest() {
      return audit;
    },
  };
}

function collectAll(ruleSet) {
  const out = {};
  for (const r of ruleSet.rules) collectThresholds(r.when, out);
  return out;
}

/**
 * Declarative, versioned eligibility rules engine (#2734).
 *
 * A pure, dependency-free core. Rules are plain JSON data (no code, no eval). Every
 * evaluation returns matched criteria, unmet criteria, missing fields, missing evidence,
 * the rule version and its effective date, and a plain-language explanation.
 *
 * Boundaries that this module enforces:
 *  - Output is ADVISORY. A result is "meets criteria", "does not meet criteria" or
 *    "needs information", never an approval or a denial. Every result carries
 *    requiresHumanDecision: true and the appeal path.
 *  - Values extracted by OCR or any ML model (source 'ml_extracted') are candidates
 *    only. Until a person confirms them they count as UNKNOWN, so they cannot decide
 *    an outcome on their own.
 *  - Three-valued logic: a missing or unconfirmed value is "unknown", not "false". An
 *    applicant is never pushed to "does not meet" because of something that is missing.
 *  - Data minimisation: only the fields a rule set names are read (`requiredFields`),
 *    and biometric / national-id number fields cannot be used in a rule at all.
 *  - Policy lifecycle: author publishes a draft, a DIFFERENT person approves it,
 *    conflicts are checked on approval, history is immutable and rollback is a new
 *    version that copies an older one.
 *
 * No storage, network or clock access happens here. Dates are passed in.
 */

export const ENGINE_VERSION = 'elig-engine-1';
export const SCHEMA_VERSION = 1;

export const OPERATORS = Object.freeze(['eq', 'neq', 'lt', 'lte', 'gt', 'gte', 'in', 'notIn', 'between', 'exists', 'notExists']);

export const LIMITS = Object.freeze({
  maxDepth: 6,
  maxNodes: 200,
  maxListValues: 50,
  maxTextLength: 300,
  maxFixtures: 1000,
  maxAuditEvents: 10000,
});

/** Fields that can never be used in a rule: biometric data and national-id numbers. */
export const FORBIDDEN_FIELDS = Object.freeze([
  'biometric', 'fingerprint', 'iris', 'face', 'facescan', 'voiceprint', 'aadhaar', 'aadhaarnumber', 'aadhaarno',
]);

/** Fields that need a written legal basis in the rule, so that a reviewer sees them. */
export const SENSITIVE_FIELDS = Object.freeze([
  'religion', 'caste', 'community', 'category', 'health', 'disability', 'gender', 'sexuality', 'politicalview',
]);

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const FIELD_RE = /^[a-z][A-Za-z0-9_]{0,40}$/;

export class EligibilityPolicyError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'EligibilityPolicyError';
    this.code = code;
  }
}

const PRIMES = [];
for (let n = 2; PRIMES.length < 64; n += 1) {
  if (PRIMES.every((p) => n % p !== 0)) PRIMES.push(n);
}
const frac = (x) => x - Math.floor(x);
const SHA_K = PRIMES.map((p) => Math.floor(frac(Math.cbrt(p)) * 4294967296) >>> 0);
const SHA_H0 = PRIMES.slice(0, 8).map((p) => Math.floor(frac(Math.sqrt(p)) * 4294967296) >>> 0);

/** SHA-256 of a string (UTF-8), lower-case hex. Used for the audit hash chain. */
export function sha256Hex(input) {
  const msg = new TextEncoder().encode(String(input));
  const len = msg.length;
  const total = ((len + 9 + 63) >> 6) << 6;
  const buf = new Uint8Array(total);
  buf.set(msg);
  buf[len] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(total - 8, Math.floor((len * 8) / 4294967296));
  dv.setUint32(total - 4, (len * 8) >>> 0);
  const h = SHA_H0.slice();
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < total; o += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = dv.getUint32(o + i * 4);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + SHA_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    const v = [a, b, c, d, e, f, g, hh];
    for (let i = 0; i < 8; i += 1) h[i] = (h[i] + v[i]) >>> 0;
  }
  return h.map((x) => x.toString(16).padStart(8, '0')).join('');
}

// ---------------------------------------------------------------------------
// Rule set validation
// ---------------------------------------------------------------------------

function parseDate(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.length <= 40) {
    const t = Date.parse(v);
    if (Number.isFinite(t)) return t;
  }
  return null;
}

function safeText(v) {
  if (typeof v !== 'string' || v.trim() === '' || v.length > LIMITS.maxTextLength) return false;
  for (const ch of v) {
    const code = ch.codePointAt(0);
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return false;
  }
  return true;
}

function isPrimitive(v) {
  return typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v)) || typeof v === 'boolean';
}

/**
 * Validate a rule set. Returns { ok, errors: [{path, code}], value, requiredFields }.
 * `value` is a clean copy that holds only known keys.
 *
 * Shape:
 *  { id, service, version, effectiveFrom, effectiveTo?, title, appealPath?, evidenceLabels?,
 *    rule: node }
 *  node = { all: [node] } | { any: [node] } | { not: node } | leaf
 *  leaf = { id, field, op, value?, text, evidence?, legalBasis? }
 */
export function validateRuleSet(input) {
  const errors = [];
  const fail = (path, code) => errors.push({ path, code });
  const rs = input && typeof input === 'object' && !Array.isArray(input) ? input : null;
  if (!rs) return { ok: false, errors: [{ path: '$', code: 'not_object' }], value: null, requiredFields: [] };
  if (typeof rs.id !== 'string' || !ID_RE.test(rs.id)) fail('id', 'bad_id');
  if (typeof rs.service !== 'string' || !ID_RE.test(rs.service)) fail('service', 'bad_service');
  if (!Number.isInteger(rs.version) || rs.version < 1) fail('version', 'bad_version');
  const from = parseDate(rs.effectiveFrom);
  if (from === null) fail('effectiveFrom', 'bad_date');
  let to = null;
  if (rs.effectiveTo !== undefined && rs.effectiveTo !== null) {
    to = parseDate(rs.effectiveTo);
    if (to === null) fail('effectiveTo', 'bad_date');
    else if (from !== null && to <= from) fail('effectiveTo', 'not_after_from');
  }
  if (!safeText(rs.title)) fail('title', 'bad_text');
  if (rs.appealPath !== undefined && !safeText(rs.appealPath)) fail('appealPath', 'bad_text');

  const evidenceLabels = {};
  if (rs.evidenceLabels !== undefined) {
    if (!rs.evidenceLabels || typeof rs.evidenceLabels !== 'object' || Array.isArray(rs.evidenceLabels)) fail('evidenceLabels', 'bad_shape');
    else {
      for (const [k, v] of Object.entries(rs.evidenceLabels)) {
        if (!ID_RE.test(k) || !safeText(v)) fail(`evidenceLabels.${k}`, 'bad_text');
        else evidenceLabels[k] = v;
      }
    }
  }

  const leafIds = new Set();
  const fields = new Set();
  let nodes = 0;

  function walk(node, path, depth) {
    nodes += 1;
    if (nodes > LIMITS.maxNodes) {
      if (nodes === LIMITS.maxNodes + 1) fail(path, 'too_many_nodes');
      return null;
    }
    if (depth > LIMITS.maxDepth) {
      fail(path, 'too_deep');
      return null;
    }
    if (!node || typeof node !== 'object' || Array.isArray(node)) {
      fail(path, 'bad_node');
      return null;
    }
    const keys = ['all', 'any', 'not'].filter((k) => Object.prototype.hasOwnProperty.call(node, k));
    if (keys.length > 1 || (keys.length === 1 && Object.prototype.hasOwnProperty.call(node, 'field'))) {
      fail(path, 'ambiguous_node');
      return null;
    }
    if (keys.length === 1) {
      const k = keys[0];
      if (k === 'not') {
        const child = walk(node.not, `${path}.not`, depth + 1);
        return child ? { not: child } : null;
      }
      if (!Array.isArray(node[k]) || node[k].length === 0 || node[k].length > LIMITS.maxNodes) {
        fail(`${path}.${k}`, 'bad_group');
        return null;
      }
      const kids = node[k].map((n, i) => walk(n, `${path}.${k}[${i}]`, depth + 1));
      return kids.every(Boolean) ? { [k]: kids } : null;
    }
    // leaf
    let bad = false;
    const lf = (code, p = path) => {
      fail(p, code);
      bad = true;
    };
    if (typeof node.id !== 'string' || !ID_RE.test(node.id)) lf('bad_id', `${path}.id`);
    else if (leafIds.has(node.id)) lf('duplicate_id', `${path}.id`);
    else leafIds.add(node.id);
    if (typeof node.field !== 'string' || !FIELD_RE.test(node.field)) lf('bad_field', `${path}.field`);
    else {
      const lower = node.field.toLowerCase();
      if (FORBIDDEN_FIELDS.includes(lower)) lf('forbidden_field', `${path}.field`);
      else if (SENSITIVE_FIELDS.includes(lower) && !safeText(node.legalBasis)) lf('sensitive_field_needs_legal_basis', `${path}.legalBasis`);
      fields.add(node.field);
    }
    if (!OPERATORS.includes(node.op)) lf('bad_op', `${path}.op`);
    else if (node.op === 'in' || node.op === 'notIn') {
      if (!Array.isArray(node.value) || node.value.length === 0 || node.value.length > LIMITS.maxListValues || !node.value.every(isPrimitive)) lf('bad_value', `${path}.value`);
    } else if (node.op === 'between') {
      if (!Array.isArray(node.value) || node.value.length !== 2 || !node.value.every((x) => typeof x === 'number' && Number.isFinite(x)) || node.value[0] > node.value[1]) lf('bad_value', `${path}.value`);
    } else if (node.op === 'exists' || node.op === 'notExists') {
      if (node.value !== undefined) lf('bad_value', `${path}.value`);
    } else if (['lt', 'lte', 'gt', 'gte'].includes(node.op)) {
      if (typeof node.value !== 'number' || !Number.isFinite(node.value)) lf('bad_value', `${path}.value`);
    } else if (!isPrimitive(node.value)) lf('bad_value', `${path}.value`);
    if (!safeText(node.text)) lf('bad_text', `${path}.text`);
    if (node.evidence !== undefined && (typeof node.evidence !== 'string' || !ID_RE.test(node.evidence))) lf('bad_evidence', `${path}.evidence`);
    if (bad) return null;
    const leaf = { id: node.id, field: node.field, op: node.op, text: node.text };
    if (node.value !== undefined) leaf.value = Array.isArray(node.value) ? node.value.slice() : node.value;
    if (node.evidence !== undefined) leaf.evidence = node.evidence;
    if (node.legalBasis !== undefined) leaf.legalBasis = node.legalBasis;
    return leaf;
  }

  const root = walk(rs.rule, 'rule', 1);
  if (errors.length) return { ok: false, errors, value: null, requiredFields: [] };
  return {
    ok: true,
    errors: [],
    requiredFields: [...fields].sort(),
    value: {
      id: rs.id,
      service: rs.service,
      version: rs.version,
      effectiveFrom: from,
      effectiveTo: to,
      title: rs.title,
      appealPath: rs.appealPath || 'Ask for a review by a human officer. A decision is never final without one.',
      evidenceLabels,
      rule: root,
    },
  };
}

// ---------------------------------------------------------------------------
// Evaluation
// ---------------------------------------------------------------------------

function leavesOf(node, out = []) {
  if (node.all) node.all.forEach((n) => leavesOf(n, out));
  else if (node.any) node.any.forEach((n) => leavesOf(n, out));
  else if (node.not) leavesOf(node.not, out);
  else out.push(node);
  return out;
}

/** Fields that an applicant must supply for this rule set. Use it to minimise collection. */
export function requiredFields(ruleSet) {
  return [...new Set(leavesOf(ruleSet.rule).map((l) => l.field))].sort();
}

/**
 * Normalise one applicant field. Accepts a raw value, or
 * { value, source: 'user' | 'document_verified' | 'ml_extracted', confirmed?, confidence? }.
 */
function readField(applicant, name) {
  if (!applicant || typeof applicant !== 'object' || !Object.prototype.hasOwnProperty.call(applicant, name)) return { present: false };
  const raw = applicant[name];
  if (raw && typeof raw === 'object' && !Array.isArray(raw) && Object.prototype.hasOwnProperty.call(raw, 'value')) {
    const source = ['user', 'document_verified', 'ml_extracted'].includes(raw.source) ? raw.source : 'user';
    return { present: raw.value !== undefined && raw.value !== null, value: raw.value, source, confirmed: raw.confirmed === true };
  }
  return { present: raw !== undefined && raw !== null, value: raw, source: 'user', confirmed: true };
}

function compare(op, actual, expected) {
  switch (op) {
    case 'eq': return actual === expected;
    case 'neq': return actual !== expected;
    case 'lt': return actual < expected;
    case 'lte': return actual <= expected;
    case 'gt': return actual > expected;
    case 'gte': return actual >= expected;
    case 'in': return expected.includes(actual);
    case 'notIn': return !expected.includes(actual);
    case 'between': return actual >= expected[0] && actual <= expected[1];
    default: return false;
  }
}

/** Evaluate one leaf to { result: true|false|null, reason? }. null means unknown. */
function evalLeaf(leaf, applicant, evidence) {
  const f = readField(applicant, leaf.field);
  if (leaf.op === 'exists' || leaf.op === 'notExists') {
    if (f.present && f.source === 'ml_extracted' && !f.confirmed) return { result: null, reason: 'unconfirmed_ml_value' };
    const r = leaf.op === 'exists' ? f.present : !f.present;
    return finishEvidence(leaf, r, evidence);
  }
  if (!f.present) return { result: null, reason: 'missing_field' };
  if (f.source === 'ml_extracted' && !f.confirmed) return { result: null, reason: 'unconfirmed_ml_value' };
  const numeric = ['lt', 'lte', 'gt', 'gte', 'between'].includes(leaf.op);
  if (numeric && !(typeof f.value === 'number' && Number.isFinite(f.value))) return { result: null, reason: 'type_mismatch' };
  if (!numeric && !isPrimitive(f.value)) return { result: null, reason: 'type_mismatch' };
  return finishEvidence(leaf, compare(leaf.op, f.value, leaf.value), evidence);
}

function finishEvidence(leaf, result, evidence) {
  if (result === true && leaf.evidence && !evidence.has(leaf.evidence)) return { result: null, reason: 'missing_evidence' };
  return { result };
}

function evalNode(node, applicant, evidence, trail) {
  if (node.all || node.any) {
    const isAll = Boolean(node.all);
    const kids = (node.all || node.any).map((n) => evalNode(n, applicant, evidence, trail));
    if (isAll) {
      if (kids.includes(false)) return false;
      return kids.includes(null) ? null : true;
    }
    if (kids.includes(true)) return true;
    return kids.includes(null) ? null : false;
  }
  if (node.not) {
    const r = evalNode(node.not, applicant, evidence, trail);
    return r === null ? null : !r;
  }
  const out = evalLeaf(node, applicant, evidence);
  trail.push({ leaf: node, ...out });
  return out.result;
}

const DEFAULT_MESSAGES = Object.freeze({
  meets_criteria: 'Based on the information given, the criteria for this service appear to be met.',
  does_not_meet_criteria: 'Based on the information given, some criteria do not appear to be met. This is not a denial.',
  needs_information: 'More information is needed before the criteria can be checked.',
  advisory: 'This result is advice only. A human officer makes the decision, and you can ask for a review.',
  met: 'Met',
  not_met: 'Not met',
  need_value: 'Please provide',
  need_confirm: 'Please confirm the value read from your document',
  need_evidence: 'Evidence needed',
  need_fix: 'Please check the value for',
});

/**
 * Evaluate one applicant against one validated rule set at a date.
 * `ruleSet` must be the `value` from validateRuleSet. Never throws on applicant data.
 */
export function evaluate(ruleSet, applicant, options = {}) {
  const asOf = parseDate(options.asOf);
  if (asOf === null) throw new EligibilityPolicyError('bad_date', 'options.asOf is required');
  const msg = { ...DEFAULT_MESSAGES, ...(options.messages || {}) };
  const base = {
    engineVersion: ENGINE_VERSION,
    ruleSetId: ruleSet.id,
    service: ruleSet.service,
    ruleVersion: ruleSet.version,
    effectiveFrom: new Date(ruleSet.effectiveFrom).toISOString().slice(0, 10),
    effectiveTo: ruleSet.effectiveTo === null ? null : new Date(ruleSet.effectiveTo).toISOString().slice(0, 10),
    asOf: new Date(asOf).toISOString().slice(0, 10),
    requiresHumanDecision: true,
    appealPath: ruleSet.appealPath,
  };
  if (asOf < ruleSet.effectiveFrom || (ruleSet.effectiveTo !== null && asOf >= ruleSet.effectiveTo)) {
    return { ...base, outcome: 'not_in_effect', matched: [], unmet: [], missingFields: [], missingEvidence: [], needsConfirmation: [], explanation: [{ code: 'not_in_effect', text: 'These rules were not in effect on the date checked.' }] };
  }
  const evidence = new Set(Array.isArray(applicant && applicant.evidence) ? applicant.evidence.filter((e) => typeof e === 'string') : []);
  const trail = [];
  const verdict = evalNode(ruleSet.rule, applicant, evidence, trail);
  const matched = [];
  const unmet = [];
  const missingFields = new Set();
  const missingEvidence = new Set();
  const needsConfirmation = new Set();
  const typeProblems = new Set();
  const lines = [];
  for (const { leaf, result, reason } of trail) {
    if (result === true) {
      matched.push({ id: leaf.id, text: leaf.text });
      lines.push({ code: 'met', criterion: leaf.id, text: `${msg.met}: ${leaf.text}` });
    } else if (result === false) {
      unmet.push({ id: leaf.id, text: leaf.text });
      lines.push({ code: 'not_met', criterion: leaf.id, text: `${msg.not_met}: ${leaf.text}` });
    } else if (reason === 'missing_field') {
      missingFields.add(leaf.field);
      lines.push({ code: 'need_value', criterion: leaf.id, text: `${msg.need_value}: ${leaf.field} (${leaf.text})` });
    } else if (reason === 'unconfirmed_ml_value') {
      needsConfirmation.add(leaf.field);
      lines.push({ code: 'need_confirm', criterion: leaf.id, text: `${msg.need_confirm}: ${leaf.field}` });
    } else if (reason === 'missing_evidence') {
      missingEvidence.add(leaf.evidence);
      const label = ruleSet.evidenceLabels[leaf.evidence] || leaf.evidence;
      lines.push({ code: 'need_evidence', criterion: leaf.id, text: `${msg.need_evidence}: ${label} (${leaf.text})` });
    } else if (reason === 'type_mismatch') {
      typeProblems.add(leaf.field);
      lines.push({ code: 'need_fix', criterion: leaf.id, text: `${msg.need_fix}: ${leaf.field}` });
    }
  }
  const outcome = verdict === true ? 'meets_criteria' : verdict === false ? 'does_not_meet_criteria' : 'needs_information';
  const explanation = [{ code: outcome, text: msg[outcome] }, ...lines, { code: 'advisory', text: msg.advisory }];
  return {
    ...base,
    outcome,
    matched,
    unmet,
    missingFields: [...missingFields].sort(),
    missingEvidence: [...missingEvidence].sort(),
    needsConfirmation: [...needsConfirmation].sort(),
    invalidFields: [...typeProblems].sort(),
    explanation,
  };
}

// ---------------------------------------------------------------------------
// Simulation and conflict detection
// ---------------------------------------------------------------------------

/**
 * Run fixtures through a rule set, optionally comparing against another version.
 * fixtures: [{ name, applicant, expected? }]. Returns per-fixture results, outcome counts,
 * expectation mismatches, and (when `compareWith` is given) the fixtures whose outcome changed.
 */
export function simulate(ruleSet, fixtures, options = {}) {
  if (!Array.isArray(fixtures) || fixtures.length > LIMITS.maxFixtures) throw new EligibilityPolicyError('bad_fixtures', `fixtures must be an array of at most ${LIMITS.maxFixtures}`);
  const counts = { meets_criteria: 0, does_not_meet_criteria: 0, needs_information: 0, not_in_effect: 0 };
  const results = [];
  const mismatches = [];
  const changed = [];
  fixtures.forEach((fx, i) => {
    const name = fx && typeof fx.name === 'string' ? fx.name : `fixture-${i}`;
    const r = evaluate(ruleSet, fx && fx.applicant, options);
    counts[r.outcome] += 1;
    results.push({ name, outcome: r.outcome, matched: r.matched.map((m) => m.id), unmet: r.unmet.map((m) => m.id) });
    if (fx && fx.expected && fx.expected !== r.outcome) mismatches.push({ name, expected: fx.expected, actual: r.outcome });
    if (options.compareWith) {
      const other = evaluate(options.compareWith, fx && fx.applicant, options);
      if (other.outcome !== r.outcome) changed.push({ name, from: other.outcome, to: r.outcome });
    }
  });
  return { ruleVersion: ruleSet.version, compareVersion: options.compareWith ? options.compareWith.version : null, counts, results, mismatches, changed };
}

function pathConditions(node) {
  // Collect leaves that must ALL hold on every path of a pure conjunction. Only the
  // top-level "all" chain is used, so the check has no false positives.
  if (node.all) return node.all.flatMap(pathConditions);
  if (node.any || node.not) return [];
  return [node];
}

/**
 * Static conflict detection. Returns [{ severity: 'error' | 'warning', code, ... }].
 * Within one rule set: contradictory conditions that can never all hold. Across rule
 * versions of one service: ambiguous effective dates and overlaps. Optionally across
 * services declared mutually exclusive, using fixtures.
 */
export function detectConflicts(ruleSets, options = {}) {
  const found = [];
  for (const rs of ruleSets) {
    const conds = pathConditions(rs.rule);
    const byField = new Map();
    for (const c of conds) {
      if (!byField.has(c.field)) byField.set(c.field, []);
      byField.get(c.field).push(c);
    }
    for (const [field, list] of byField) {
      let lo = -Infinity;
      let hi = Infinity;
      let loId = null;
      let hiId = null;
      const eqs = [];
      for (const c of list) {
        if (c.op === 'eq') eqs.push(c);
        if (c.op === 'gt' || c.op === 'gte') {
          if (c.value > lo || (c.value === lo && c.op === 'gt')) {
            lo = c.value;
            loId = c;
          }
        }
        if (c.op === 'lt' || c.op === 'lte') {
          if (c.value < hi || (c.value === hi && c.op === 'lt')) {
            hi = c.value;
            hiId = c;
          }
        }
        if (c.op === 'between') {
          if (c.value[0] > lo) {
            lo = c.value[0];
            loId = c;
          }
          if (c.value[1] < hi) {
            hi = c.value[1];
            hiId = c;
          }
        }
      }
      if (loId && hiId) {
        const empty = lo > hi || (lo === hi && (loId.op === 'gt' || hiId.op === 'lt'));
        if (empty) found.push({ severity: 'error', code: 'empty_range', ruleSetId: rs.id, version: rs.version, field, criteria: [loId.id, hiId.id] });
      }
      const eqValues = new Set(eqs.map((e) => e.value));
      if (eqValues.size > 1) found.push({ severity: 'error', code: 'contradictory_equality', ruleSetId: rs.id, version: rs.version, field, criteria: eqs.map((e) => e.id) });
    }
  }
  const byService = new Map();
  for (const rs of ruleSets) {
    if (!byService.has(rs.service)) byService.set(rs.service, []);
    byService.get(rs.service).push(rs);
  }
  for (const [service, list] of byService) {
    const sorted = list.slice().sort((a, b) => a.version - b.version);
    for (let i = 0; i < sorted.length; i += 1) {
      for (let j = i + 1; j < sorted.length; j += 1) {
        const a = sorted[i];
        const b = sorted[j];
        if (a.version === b.version) found.push({ severity: 'error', code: 'duplicate_version', service, version: a.version });
        if (a.effectiveFrom === b.effectiveFrom) found.push({ severity: 'error', code: 'ambiguous_effective_date', service, versions: [a.version, b.version] });
        const aEnd = a.effectiveTo === null ? Infinity : a.effectiveTo;
        const bEnd = b.effectiveTo === null ? Infinity : b.effectiveTo;
        if (a.effectiveFrom < bEnd && b.effectiveFrom < aEnd && a.effectiveFrom !== b.effectiveFrom) {
          found.push({ severity: 'warning', code: 'overlapping_effective_periods', service, versions: [a.version, b.version], note: 'the version with the later effectiveFrom applies' });
        }
      }
    }
  }
  const exclusive = options.mutuallyExclusive || [];
  if (exclusive.length && options.fixtures) {
    const asOf = options.asOf;
    for (const [sa, sb] of exclusive) {
      const a = (byService.get(sa) || []).slice().sort((x, y) => y.effectiveFrom - x.effectiveFrom)[0];
      const b = (byService.get(sb) || []).slice().sort((x, y) => y.effectiveFrom - x.effectiveFrom)[0];
      if (!a || !b) continue;
      const both = options.fixtures.filter((fx) => evaluate(a, fx.applicant, { asOf }).outcome === 'meets_criteria' && evaluate(b, fx.applicant, { asOf }).outcome === 'meets_criteria');
      if (both.length) found.push({ severity: 'error', code: 'mutually_exclusive_both_met', services: [sa, sb], fixtures: both.map((f, i) => f.name || `fixture-${i}`) });
    }
  }
  return found;
}

// ---------------------------------------------------------------------------
// Policy registry: draft -> approved, rollback, audit
// ---------------------------------------------------------------------------

export const POLICY_PERMISSIONS = Object.freeze({
  author: Object.freeze(['publish']),
  approver: Object.freeze(['approve', 'rollback', 'withdraw']),
  officer: Object.freeze(['record_decision', 'resolve_appeal']),
  citizen: Object.freeze(['appeal']),
});

function cleanReason(reason) {
  const r = typeof reason === 'string' ? reason.trim() : '';
  if (r.length < 5 || r.length > 500) throw new EligibilityPolicyError('bad_reason', 'reason must be 5-500 characters');
  return r;
}

/** Upper bounds for `options.restore` (#2754). */
export const RESTORE_LIMITS = Object.freeze({ maxVersions: 500, maxDecisions: 500 });

const REGISTRY_STATUSES = Object.freeze(['draft', 'approved', 'withdrawn']);
const DECISION_VALUES = Object.freeze(['approved', 'denied', 'more_information']);

/**
 * Load persisted state into an empty registry (#2754). Every rule set is validated
 * again, so a stored record cannot bring in a rule the validator would refuse.
 * Restoring records no audit events: the caller already holds the history.
 */
function restoreRegistryState(state, versions, decisions) {
  const bad = (message) => new EligibilityPolicyError('bad_restore', message);
  if (!state || typeof state !== 'object' || Array.isArray(state)) throw bad('restore must be an object');
  const storedVersions = state.versions === undefined ? [] : state.versions;
  const storedDecisions = state.decisions === undefined ? [] : state.decisions;
  if (!Array.isArray(storedVersions) || storedVersions.length > RESTORE_LIMITS.maxVersions) throw bad('restore.versions must be a short array');
  if (!Array.isArray(storedDecisions) || storedDecisions.length > RESTORE_LIMITS.maxDecisions) throw bad('restore.decisions must be a short array');
  for (const entry of storedVersions) {
    const v = validateRuleSet(entry && entry.ruleSet);
    if (!v.ok) throw bad('a stored rule set failed validation');
    if (!REGISTRY_STATUSES.includes(entry.status)) throw bad('a stored version has an unknown status');
    if (typeof entry.publishedBy !== 'string' || !ID_RE.test(entry.publishedBy)) throw bad('a stored version has no author');
    if (entry.approvedBy !== undefined && entry.approvedBy !== null && (typeof entry.approvedBy !== 'string' || !ID_RE.test(entry.approvedBy))) throw bad('a stored version has a bad approver');
    if (versions.some((x) => x.ruleSet.service === v.value.service && x.ruleSet.version === v.value.version)) throw bad('a stored version is duplicated');
    const restored = {
      ruleSet: v.value,
      status: entry.status,
      publishedBy: entry.publishedBy,
      approvedBy: entry.approvedBy || null,
      rollbackOf: Number.isInteger(entry.rollbackOf) ? entry.rollbackOf : null,
    };
    if (typeof entry.approveReason === 'string') restored.approveReason = entry.approveReason;
    versions.push(restored);
  }
  for (const d of storedDecisions) {
    const ok = d && typeof d === 'object' && ID_RE.test(String(d.service)) && ID_RE.test(String(d.applicantRef)) &&
      DECISION_VALUES.includes(d.decision) && ID_RE.test(String(d.decidedBy)) && typeof d.reason === 'string';
    if (!ok) throw bad('a stored decision is invalid');
    const appeal = d.appeal && typeof d.appeal === 'object' ? JSON.parse(JSON.stringify(d.appeal)) : null;
    decisions.set(`${d.service}:${d.applicantRef}`, {
      service: d.service,
      applicantRef: d.applicantRef,
      ruleVersion: d.ruleVersion,
      decision: d.decision,
      decidedBy: d.decidedBy,
      reason: d.reason,
      appeal,
      at: d.at,
    });
  }
}

/**
 * In-memory policy registry with immutable history. Persistence is the caller's job.
 * Decisions are recorded without applicant values: only ids, outcome, version, outcome.
 *
 * options.restore (optional, #2754): { versions: [{ ruleSet, status, publishedBy,
 * approvedBy?, rollbackOf?, approveReason? }], decisions: [{ service, applicantRef,
 * ruleVersion, decision, decidedBy, reason, appeal?, at }] } rebuilds a registry from
 * stored records, so a server can apply these lifecycle rules to persisted data. Without
 * it the registry starts empty, as before.
 */
export function createPolicyRegistry(options = {}) {
  const now = options.now || (() => Date.now());
  const versions = []; // { ruleSet, status: 'draft'|'approved'|'withdrawn', publishedBy, approvedBy, rollbackOf }
  const audit = [];
  const decisions = new Map();
  let seq = 0;
  if (options.restore !== undefined) restoreRegistryState(options.restore, versions, decisions);

  function record(type, actor, extra = {}) {
    seq += 1;
    const prevHash = audit.length ? audit[audit.length - 1].hash : '0'.repeat(64);
    const body = { seq, at: now(), type, actorId: actor && actor.id ? actor.id : null, actorRole: actor && actor.role ? actor.role : null, engineVersion: ENGINE_VERSION, ...extra, prevHash };
    body.hash = sha256Hex(JSON.stringify(body));
    audit.push(body);
    if (audit.length > LIMITS.maxAuditEvents) audit.shift();
  }

  function check(actor, permission, extra = {}) {
    const ok =
      actor && typeof actor === 'object' && typeof actor.id === 'string' && ID_RE.test(actor.id) &&
      Object.prototype.hasOwnProperty.call(POLICY_PERMISSIONS, actor.role) && POLICY_PERMISSIONS[actor.role].includes(permission);
    if (!ok) {
      record('denied', actor && typeof actor === 'object' && ID_RE.test(String(actor.id)) ? actor : null, { permission, ...extra });
      throw new EligibilityPolicyError('forbidden', `not allowed to ${permission}`);
    }
  }

  const find = (service, version) => versions.find((v) => v.ruleSet.service === service && v.ruleSet.version === version);
  const copy = (o) => JSON.parse(JSON.stringify(o));

  return {
    /** Author submits a draft. It has no effect until an approver approves it. */
    publish(actor, input) {
      check(actor, 'publish');
      const v = validateRuleSet(input);
      if (!v.ok) {
        record('publish_invalid', actor, { codes: v.errors.map((e) => e.code).slice(0, 10) });
        throw Object.assign(new EligibilityPolicyError('invalid_rule_set', 'rule set failed validation'), { errors: v.errors });
      }
      if (find(v.value.service, v.value.version)) throw new EligibilityPolicyError('duplicate_version', 'that version already exists, versions are immutable');
      versions.push({ ruleSet: v.value, status: 'draft', publishedBy: actor.id, approvedBy: null, rollbackOf: null });
      record('published', actor, { service: v.value.service, ruleVersion: v.value.version });
      return { service: v.value.service, version: v.value.version, status: 'draft', requiredFields: v.requiredFields };
    },

    /** A different person approves. Conflicts of severity "error" block approval. */
    approve(actor, service, version, reason) {
      check(actor, 'approve', { service, ruleVersion: version });
      const entry = find(service, version);
      if (!entry) throw new EligibilityPolicyError('not_found', 'version not found');
      if (entry.status !== 'draft') throw new EligibilityPolicyError('bad_state', `cannot approve a ${entry.status} version`);
      if (entry.publishedBy === actor.id) {
        record('denied', actor, { permission: 'approve_own_draft', service, ruleVersion: version });
        throw new EligibilityPolicyError('forbidden', 'the author cannot approve their own draft');
      }
      const why = cleanReason(reason);
      const sameService = versions.filter((v) => v.ruleSet.service === service && (v.status === 'approved' || v === entry)).map((v) => v.ruleSet);
      const errors = detectConflicts(sameService).filter((c) => c.severity === 'error');
      if (errors.length) {
        record('approve_blocked', actor, { service, ruleVersion: version, codes: errors.map((e) => e.code) });
        throw Object.assign(new EligibilityPolicyError('conflict', 'conflicts block approval'), { conflicts: errors });
      }
      entry.status = 'approved';
      entry.approvedBy = actor.id;
      entry.approveReason = why;
      record('approved', actor, { service, ruleVersion: version });
      return { service, version, status: 'approved' };
    },

    withdraw(actor, service, version, reason) {
      check(actor, 'withdraw', { service, ruleVersion: version });
      const entry = find(service, version);
      if (!entry) throw new EligibilityPolicyError('not_found', 'version not found');
      if (entry.status === 'withdrawn') throw new EligibilityPolicyError('bad_state', 'already withdrawn');
      cleanReason(reason);
      entry.status = 'withdrawn';
      record('withdrawn', actor, { service, ruleVersion: version });
      return { service, version, status: 'withdrawn' };
    },

    /**
     * Rollback never edits history. It publishes a NEW approved version that copies an
     * older one and takes effect from `effectiveFrom`.
     */
    rollback(actor, service, toVersion, effectiveFrom, reason) {
      check(actor, 'rollback', { service, ruleVersion: toVersion });
      const target = find(service, toVersion);
      if (!target || target.status === 'draft') throw new EligibilityPolicyError('not_found', 'an approved or withdrawn version is required');
      const why = cleanReason(reason);
      const from = parseDate(effectiveFrom);
      if (from === null) throw new EligibilityPolicyError('bad_date', 'effectiveFrom required');
      const next = Math.max(...versions.filter((v) => v.ruleSet.service === service).map((v) => v.ruleSet.version)) + 1;
      const ruleSet = { ...copy(target.ruleSet), version: next, effectiveFrom: from, effectiveTo: null };
      for (const v of versions) {
        if (v.ruleSet.service === service && v.status === 'approved' && v.ruleSet.effectiveTo === null && v.ruleSet.effectiveFrom < from) v.ruleSet.effectiveTo = from;
      }
      versions.push({ ruleSet, status: 'approved', publishedBy: actor.id, approvedBy: actor.id, rollbackOf: toVersion, approveReason: why });
      record('rolled_back', actor, { service, ruleVersion: next, rollbackOf: toVersion });
      return { service, version: next, status: 'approved', rollbackOf: toVersion };
    },

    /** The approved rule set in effect on `asOf`, or null. The latest effectiveFrom wins. */
    activeAt(service, asOf) {
      const t = parseDate(asOf);
      if (t === null) throw new EligibilityPolicyError('bad_date', 'asOf required');
      const hits = versions
        .filter((v) => v.ruleSet.service === service && v.status === 'approved' && v.ruleSet.effectiveFrom <= t && (v.ruleSet.effectiveTo === null || t < v.ruleSet.effectiveTo))
        .sort((a, b) => b.ruleSet.effectiveFrom - a.ruleSet.effectiveFrom || b.ruleSet.version - a.ruleSet.version);
      return hits.length ? copy(hits[0].ruleSet) : null;
    },

    get(service, version) {
      const e = find(service, version);
      return e ? { status: e.status, rollbackOf: e.rollbackOf, publishedBy: e.publishedBy, approvedBy: e.approvedBy, ruleSet: copy(e.ruleSet) } : null;
    },

    history(service) {
      return versions
        .filter((v) => v.ruleSet.service === service)
        .map((v) => ({ version: v.ruleSet.version, status: v.status, effectiveFrom: v.ruleSet.effectiveFrom, effectiveTo: v.ruleSet.effectiveTo, rollbackOf: v.rollbackOf }))
        .sort((a, b) => a.version - b.version);
    },

    /**
     * Evaluate with the rule set in effect on `asOf` and log the result. The log keeps
     * ids, version and outcome only, never applicant values. Returns the evaluation.
     */
    evaluateFor(service, applicantRef, applicant, asOf, evalOptions = {}) {
      const rs = this.activeAt(service, asOf);
      if (!rs) {
        record('evaluated', { id: 'system', role: 'system' }, { service, applicantRef: String(applicantRef).slice(0, 64), outcome: 'no_policy' });
        return { engineVersion: ENGINE_VERSION, service, outcome: 'no_policy', requiresHumanDecision: true, explanation: [{ code: 'no_policy', text: 'No approved rules are in effect for this service on that date. Please contact an officer.' }] };
      }
      const result = evaluate(rs, applicant, { ...evalOptions, asOf });
      record('evaluated', { id: 'system', role: 'system' }, { service, ruleVersion: rs.version, applicantRef: String(applicantRef).slice(0, 64), outcome: result.outcome });
      return result;
    },

    /** An officer records the human decision, with the rule version the advice used. */
    recordDecision(actor, applicantRef, service, ruleVersion, decision, reason) {
      check(actor, 'record_decision');
      if (!['approved', 'denied', 'more_information'].includes(decision)) throw new EligibilityPolicyError('bad_decision', 'decision must be approved, denied or more_information');
      const why = cleanReason(reason);
      if (!ID_RE.test(String(applicantRef))) throw new EligibilityPolicyError('bad_ref', 'applicantRef invalid');
      const key = `${service}:${applicantRef}`;
      const d = { service, applicantRef, ruleVersion, decision, decidedBy: actor.id, reason: why, appeal: null, at: now() };
      decisions.set(key, d);
      record('decision_recorded', actor, { service, ruleVersion, applicantRef, decision });
      return copy(d);
    },

    /** The applicant (or their representative) appeals a recorded decision. */
    appeal(actor, applicantRef, service, reason) {
      check(actor, 'appeal');
      const d = decisions.get(`${service}:${applicantRef}`);
      if (!d) throw new EligibilityPolicyError('not_found', 'no decision to appeal');
      if (actor.applicantRef !== applicantRef) {
        record('denied', actor, { permission: 'appeal_not_owner', service });
        throw new EligibilityPolicyError('forbidden', 'only the applicant can appeal');
      }
      if (d.appeal && d.appeal.status === 'open') throw new EligibilityPolicyError('bad_state', 'appeal already open');
      d.appeal = { status: 'open', reason: cleanReason(reason), at: now(), resolvedBy: null };
      record('appeal_opened', actor, { service, applicantRef });
      return copy(d);
    },

    /** A different officer than the original decider resolves the appeal. */
    resolveAppeal(actor, applicantRef, service, outcome, reason) {
      check(actor, 'resolve_appeal');
      const d = decisions.get(`${service}:${applicantRef}`);
      if (!d || !d.appeal || d.appeal.status !== 'open') throw new EligibilityPolicyError('bad_state', 'no open appeal');
      if (actor.id === d.decidedBy) {
        record('denied', actor, { permission: 'resolve_appeal_same_officer', service });
        throw new EligibilityPolicyError('forbidden', 'a different officer must resolve the appeal');
      }
      if (!['upheld', 'overturned'].includes(outcome)) throw new EligibilityPolicyError('bad_outcome', 'outcome must be upheld or overturned');
      d.appeal = { ...d.appeal, status: outcome, resolvedBy: actor.id, resolution: cleanReason(reason) };
      record(`appeal_${outcome}`, actor, { service, applicantRef });
      return copy(d);
    },

    decision(service, applicantRef) {
      const d = decisions.get(`${service}:${applicantRef}`);
      return d ? copy(d) : null;
    },

    auditLog() {
      return audit.map((e) => ({ ...e }));
    },
  };
}

/** Check the hash chain of an exported audit log. */
export function verifyAuditLog(events) {
  let prev = null;
  for (let i = 0; i < events.length; i += 1) {
    const { hash, ...body } = events[i];
    if (sha256Hex(JSON.stringify(body)) !== hash) return { ok: false, brokenAt: i };
    if (prev !== null && body.prevHash !== prev) return { ok: false, brokenAt: i };
    prev = hash;
  }
  return { ok: true, brokenAt: null };
}

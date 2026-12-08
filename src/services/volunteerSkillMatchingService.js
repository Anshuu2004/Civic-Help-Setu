/**
 * Volunteer skill matching and verified task credential wallet (#2818).
 *
 * A pure, deterministic, dependency-free core. It does three things:
 *
 *  1. Ranks volunteers for a ward task with transparent, versioned rules
 *     (skills, availability overlap, ward proximity, capped experience). An
 *     optional ML scorer can be injected; it only ever sees the four factor
 *     scores, is blended with a small configurable weight and is dropped on any
 *     error (the rules still produce a ranking).
 *  2. Records coordinator actions (confirm, override with a reason, appeal) in a
 *     hash-chained audit log. Rankings are advisory: nobody is denied, penalised
 *     or accused by a score. "Not suggested" only means "not in the top list".
 *  3. Issues signed task-completion credentials that hold a pseudonymous
 *     volunteer reference, never a name, phone, e-mail or address.
 *
 * Signatures are HMAC-SHA256 over a canonical JSON payload with a keyring (key id
 * plus rotation). That is a symmetric scheme: a verifier needs the key. A public
 * offline verifier would need an asymmetric scheme, which is out of scope here.
 *
 * No storage and no network access. State lives in the object returned by
 * createVolunteerDesk and can be exported as plain data.
 */

export const SCHEMA_VERSION = 1;
export const CREDENTIAL_VERSION = 1;

/* ------------------------------------------------------------------ errors */

export class VolunteerMatchError extends Error {
  constructor(message, code = 'invalid_input') {
    super(message);
    this.name = 'VolunteerMatchError';
    this.code = code;
  }
}

/* ------------------------------------------------------------ SHA-256/HMAC */

function primesFirst(n) {
  const out = [];
  for (let c = 2; out.length < n; c += 1) {
    if (out.every((p) => c % p !== 0)) out.push(c);
  }
  return out;
}
const frac32 = (x) => Math.floor((x - Math.floor(x)) * 4294967296) >>> 0;
const SHA_K = primesFirst(64).map((p) => frac32(Math.cbrt(p)));
const SHA_H0 = primesFirst(8).map((p) => frac32(Math.sqrt(p)));
const rotr = (x, n) => (x >>> n) | (x << (32 - n));

/** SHA-256 of a Uint8Array, returns a Uint8Array of 32 bytes. */
export function sha256Bytes(bytes) {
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

const utf8 = (s) => new TextEncoder().encode(String(s));
const toHex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

export const sha256Hex = (text) => toHex(sha256Bytes(utf8(text)));

export function hmacSha256Hex(key, message) {
  let k = utf8(key);
  if (k.length > 64) k = sha256Bytes(k);
  const ipad = new Uint8Array(64).fill(0x36);
  const opad = new Uint8Array(64).fill(0x5c);
  k.forEach((b, i) => {
    ipad[i] ^= b;
    opad[i] ^= b;
  });
  const m = utf8(message);
  const inner = new Uint8Array(64 + m.length);
  inner.set(ipad);
  inner.set(m, 64);
  const outer = new Uint8Array(96);
  outer.set(opad);
  outer.set(sha256Bytes(inner), 64);
  return toHex(sha256Bytes(outer));
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** JSON with sorted keys, so a signature does not depend on key order. */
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

/* ------------------------------------------------------------------- rules */

export const DEFAULT_RULES = Object.freeze({
  version: 'rules-1',
  weights: Object.freeze({ skills: 0.5, availability: 0.3, proximity: 0.1, experience: 0.1 }),
  minSkillCoverage: 0.5,
  optionalSkillShare: 0.2,
  experienceCap: 10,
  maxActiveAssignments: 3,
  maxSuggestions: 10,
  ml: Object.freeze({ enabled: false, weight: 0.2 }),
});

export function validateRules(rules) {
  const errors = [];
  if (!rules || typeof rules !== 'object') return ['rules must be an object'];
  if (typeof rules.version !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,39}$/i.test(rules.version)) {
    errors.push('version must be a short identifier');
  }
  const w = rules.weights || {};
  const keys = ['skills', 'availability', 'proximity', 'experience'];
  keys.forEach((k) => {
    if (!Number.isFinite(w[k]) || w[k] < 0 || w[k] > 1) errors.push(`weights.${k} must be between 0 and 1`);
  });
  const total = keys.reduce((s, k) => s + (Number.isFinite(w[k]) ? w[k] : 0), 0);
  if (Math.abs(total - 1) > 1e-9) errors.push('weights must sum to 1');
  const inRange = (v, lo, hi) => Number.isFinite(v) && v >= lo && v <= hi;
  if (!inRange(rules.minSkillCoverage, 0, 1)) errors.push('minSkillCoverage must be between 0 and 1');
  if (!inRange(rules.optionalSkillShare, 0, 1)) errors.push('optionalSkillShare must be between 0 and 1');
  if (!Number.isInteger(rules.experienceCap) || rules.experienceCap < 1 || rules.experienceCap > 1000) {
    errors.push('experienceCap must be an integer from 1 to 1000');
  }
  if (!Number.isInteger(rules.maxActiveAssignments) || rules.maxActiveAssignments < 1) {
    errors.push('maxActiveAssignments must be a positive integer');
  }
  if (!Number.isInteger(rules.maxSuggestions) || rules.maxSuggestions < 1 || rules.maxSuggestions > 100) {
    errors.push('maxSuggestions must be an integer from 1 to 100');
  }
  if (!rules.ml || typeof rules.ml.enabled !== 'boolean' || !inRange(rules.ml.weight, 0, 0.5)) {
    errors.push('ml must be { enabled: boolean, weight: 0..0.5 }');
  }
  return errors;
}

/* -------------------------------------------------------------- validation */

const ID_RE = /^[a-z0-9][a-z0-9_-]{1,39}$/i;
const SKILL_RE = /^[a-z][a-z0-9_-]{1,31}$/;
const WARD_RE = /^[a-z0-9][a-z0-9_-]{0,23}$/i;
const PROFILE_FIELDS = ['id', 'skills', 'availability', 'ward', 'zone', 'completedTasks', 'activeAssignments'];
const TASK_FIELDS = ['id', 'category', 'requiredSkills', 'optionalSkills', 'window', 'ward', 'zone', 'hours'];
// Field names that must never be stored in a matching profile.
const FORBIDDEN_FIELD_RE =
  /(name|phone|mobile|e-?mail|address|gender|sex|age|dob|birth|religion|caste|aadhaar|aadhar|pan|disab|photo|face|biometric|income|language)/i;

function checkFields(obj, allowed, label) {
  Object.keys(obj).forEach((k) => {
    if (FORBIDDEN_FIELD_RE.test(k)) {
      throw new VolunteerMatchError(`${label} must not contain "${k}" (data minimisation).`, 'forbidden_field');
    }
    if (!allowed.includes(k)) throw new VolunteerMatchError(`Unknown ${label} field "${k}".`, 'unknown_field');
  });
}

function checkSkillList(list, label, required) {
  if (!Array.isArray(list) || (required && list.length === 0) || list.length > 20) {
    throw new VolunteerMatchError(`${label} must be a list of up to 20 skill ids.`);
  }
  list.forEach((s) => {
    if (typeof s !== 'string' || !SKILL_RE.test(s)) throw new VolunteerMatchError(`Invalid skill id in ${label}.`);
  });
  return [...new Set(list)].sort();
}

function checkWindow(w, label) {
  if (!w || !Number.isInteger(w.day) || w.day < 0 || w.day > 6) {
    throw new VolunteerMatchError(`${label}.day must be an integer 0..6.`);
  }
  if (!Number.isInteger(w.startMin) || !Number.isInteger(w.endMin) || w.startMin < 0 || w.endMin > 1440 || w.startMin >= w.endMin) {
    throw new VolunteerMatchError(`${label} must have 0 <= startMin < endMin <= 1440.`);
  }
  return { day: w.day, startMin: w.startMin, endMin: w.endMin };
}

export function validateVolunteerProfile(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw new VolunteerMatchError('Profile must be an object.');
  checkFields(p, PROFILE_FIELDS, 'profile');
  if (typeof p.id !== 'string' || !ID_RE.test(p.id)) throw new VolunteerMatchError('Profile id is invalid.');
  const availability = p.availability === undefined ? [] : p.availability;
  if (!Array.isArray(availability) || availability.length > 28) {
    throw new VolunteerMatchError('availability must be a list of up to 28 slots.');
  }
  const completed = p.completedTasks === undefined ? 0 : p.completedTasks;
  const active = p.activeAssignments === undefined ? 0 : p.activeAssignments;
  if (!Number.isInteger(completed) || completed < 0 || completed > 100000) throw new VolunteerMatchError('completedTasks is invalid.');
  if (!Number.isInteger(active) || active < 0 || active > 1000) throw new VolunteerMatchError('activeAssignments is invalid.');
  const ward = p.ward === undefined ? null : p.ward;
  const zone = p.zone === undefined ? null : p.zone;
  [ward, zone].forEach((v) => {
    if (v !== null && (typeof v !== 'string' || !WARD_RE.test(v))) throw new VolunteerMatchError('ward/zone id is invalid.');
  });
  return {
    id: p.id,
    skills: checkSkillList(p.skills === undefined ? [] : p.skills, 'skills', false),
    availability: availability.map((s, i) => checkWindow(s, `availability[${i}]`)),
    ward,
    zone,
    completedTasks: completed,
    activeAssignments: active,
  };
}

export function validateTask(t) {
  if (!t || typeof t !== 'object' || Array.isArray(t)) throw new VolunteerMatchError('Task must be an object.');
  checkFields(t, TASK_FIELDS, 'task');
  if (typeof t.id !== 'string' || !ID_RE.test(t.id)) throw new VolunteerMatchError('Task id is invalid.');
  if (typeof t.category !== 'string' || !SKILL_RE.test(t.category)) throw new VolunteerMatchError('Task category is invalid.');
  const window = checkWindow(t.window, 'window');
  [t.ward, t.zone].forEach((v) => {
    if (v !== undefined && v !== null && (typeof v !== 'string' || !WARD_RE.test(v))) throw new VolunteerMatchError('ward/zone id is invalid.');
  });
  const hours = t.hours === undefined ? Math.round(((window.endMin - window.startMin) / 60) * 100) / 100 : t.hours;
  if (!Number.isFinite(hours) || hours <= 0 || hours > 12) throw new VolunteerMatchError('hours must be above 0 and at most 12.');
  return {
    id: t.id,
    category: t.category,
    requiredSkills: checkSkillList(t.requiredSkills === undefined ? [] : t.requiredSkills, 'requiredSkills', false),
    optionalSkills: checkSkillList(t.optionalSkills === undefined ? [] : t.optionalSkills, 'optionalSkills', false),
    window,
    ward: t.ward || null,
    zone: t.zone || null,
    hours,
  };
}

/* ----------------------------------------------------------------- scoring */

const round6 = (x) => Math.round(x * 1e6) / 1e6;

function availabilityOverlap(slots, window) {
  const same = slots.filter((s) => s.day === window.day).sort((a, b) => a.startMin - b.startMin);
  let covered = 0;
  let cursor = window.startMin;
  same.forEach((s) => {
    const lo = Math.max(s.startMin, cursor);
    const hi = Math.min(s.endMin, window.endMin);
    if (hi > lo) {
      covered += hi - lo;
      cursor = hi;
    }
  });
  return covered / (window.endMin - window.startMin);
}

/** Pseudonymous reference for a volunteer id. Same id and salt give the same ref. */
export function pseudonym(id, salt) {
  if (typeof salt !== 'string' || salt.length < 8) throw new VolunteerMatchError('A salt of at least 8 characters is required.', 'invalid_config');
  return `vref_${hmacSha256Hex(salt, `vref|${id}`).slice(0, 20)}`;
}

function factorScores(task, vol, rules) {
  const required = task.requiredSkills;
  const have = new Set(vol.skills);
  const reqCovered = required.length === 0 ? 1 : required.filter((s) => have.has(s)).length / required.length;
  const opt = task.optionalSkills;
  const optCovered = opt.length === 0 ? 0 : opt.filter((s) => have.has(s)).length / opt.length;
  const share = opt.length === 0 ? 0 : rules.optionalSkillShare;
  const skills = (1 - share) * reqCovered + share * optCovered;
  const availability = availabilityOverlap(vol.availability, task.window);
  let proximity = 0;
  if (task.ward && vol.ward === task.ward) proximity = 1;
  else if (task.zone && vol.zone === task.zone) proximity = 0.5;
  const experience = Math.min(vol.completedTasks, rules.experienceCap) / rules.experienceCap;
  return { reqCovered, factors: { skills, availability, proximity, experience } };
}

function completeness(vol) {
  const parts = [vol.skills.length > 0, vol.availability.length > 0, vol.ward !== null || vol.zone !== null];
  return parts.filter(Boolean).length / parts.length;
}

/**
 * Ranks volunteers for one task. Pure and deterministic for the same inputs.
 * Result: { rulesVersion, suggested[], notSuggested[], meta }.
 * Every entry has a pseudonymous ref, the factor breakdown, an uncertainty
 * range and plain-language reasons. Nobody is denied: `notSuggested` entries
 * can still be assigned by a coordinator through confirmAssignment.
 */
export function rankVolunteers(taskInput, volunteerInputs, options = {}) {
  const rules = options.rules || DEFAULT_RULES;
  const problems = validateRules(rules);
  if (problems.length) throw new VolunteerMatchError(`Invalid rules: ${problems.join('; ')}`, 'invalid_rules');
  const salt = options.salt || 'synthetic-dev-salt';
  const task = validateTask(taskInput);
  if (!Array.isArray(volunteerInputs) || volunteerInputs.length > 20000) {
    throw new VolunteerMatchError('volunteers must be a list of up to 20000 profiles.');
  }
  const seen = new Set();
  const volunteers = volunteerInputs.map((v) => {
    const p = validateVolunteerProfile(v);
    if (seen.has(p.id)) throw new VolunteerMatchError('Duplicate volunteer id.', 'duplicate_id');
    seen.add(p.id);
    return p;
  });

  const model = rules.ml.enabled && options.model ? options.model : null;
  let modelFailures = 0;
  const entries = volunteers.map((vol) => {
    const { reqCovered, factors } = factorScores(task, vol, rules);
    const w = rules.weights;
    const ruleScore = w.skills * factors.skills + w.availability * factors.availability + w.proximity * factors.proximity + w.experience * factors.experience;
    let score = ruleScore;
    let mlScore = null;
    let disagreement = 0;
    if (model) {
      try {
        const out = model.predict({ ...factors });
        if (!Number.isFinite(out) || out < 0 || out > 1) throw new Error('out of range');
        mlScore = out;
        score = (1 - rules.ml.weight) * ruleScore + rules.ml.weight * out;
        disagreement = Math.abs(out - ruleScore);
      } catch {
        modelFailures += 1;
      }
    }
    const reasons = [];
    if (reqCovered < rules.minSkillCoverage) reasons.push('covers fewer required skills than the configured minimum');
    if (factors.availability === 0) reasons.push('no declared availability in the task window');
    if (vol.activeAssignments >= rules.maxActiveAssignments) reasons.push('already at the active-assignment limit');
    const half = (1 - completeness(vol)) * 0.15 + disagreement * rules.ml.weight;
    const confidence = half <= 0.02 ? 'high' : half <= 0.08 ? 'medium' : 'low';
    return {
      ref: pseudonym(vol.id, salt),
      volunteerId: vol.id,
      score: round6(score),
      scoreRange: [round6(Math.max(0, score - half)), round6(Math.min(1, score + half))],
      confidence,
      factors: Object.fromEntries(Object.entries(factors).map(([k, v]) => [k, round6(v)])),
      contributions: Object.fromEntries(Object.entries(factors).map(([k, v]) => [k, round6(w[k] * v)])),
      mlScore: mlScore === null ? null : round6(mlScore),
      suggested: reasons.length === 0,
      reasons: reasons.length ? reasons : ['meets skill, availability and load rules'],
    };
  });
  entries.sort((a, b) => b.score - a.score || (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0));
  const suggested = entries.filter((e) => e.suggested).slice(0, rules.maxSuggestions);
  const suggestedIds = new Set(suggested.map((e) => e.ref));
  return {
    rulesVersion: rules.version,
    taskId: task.id,
    advisory: true,
    suggested,
    notSuggested: entries.filter((e) => !suggestedIds.has(e.ref)),
    meta: {
      considered: entries.length,
      modelUsed: Boolean(model) && modelFailures < entries.length,
      modelFailures,
      fallback: model && modelFailures > 0 ? 'rules_only_for_failed_scores' : null,
    },
  };
}

/* ------------------------------------------------------------------ fairness */

/**
 * Selection-rate audit. `groupOf(volunteerId)` is supplied by the evaluator and
 * is never read by the ranking. Returns per-group rates and the lowest/highest
 * ratio; a ratio under 0.8 is flagged for human review, not acted on.
 */
export function selectionRateReport(result, groupOf, eligibleIds) {
  const picked = new Set(result.suggested.map((e) => e.volunteerId));
  const groups = new Map();
  eligibleIds.forEach((id) => {
    const g = groupOf(id);
    const row = groups.get(g) || { group: g, eligible: 0, selected: 0 };
    row.eligible += 1;
    if (picked.has(id)) row.selected += 1;
    groups.set(g, row);
  });
  const rows = [...groups.values()].map((r) => ({ ...r, rate: r.eligible ? round6(r.selected / r.eligible) : 0 })).sort((a, b) => (a.group < b.group ? -1 : 1));
  const rates = rows.map((r) => r.rate);
  const hi = Math.max(...rates, 0);
  const lo = Math.min(...rates, 0);
  const ratio = hi === 0 ? 1 : round6(lo / hi);
  return { rows, ratio, flagForReview: ratio < 0.8 };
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

export const SYNTHETIC_SKILLS = Object.freeze(['first-aid', 'tree-care', 'data-entry', 'translation', 'driving', 'teaching', 'cleanup', 'repair']);

/** Seeded, clearly synthetic volunteers. Nothing here describes a real person. */
export function buildSyntheticVolunteers(seed = 1, count = 50) {
  const rnd = mulberry32(seed);
  const wards = ['w01', 'w02', 'w03', 'w04'];
  return Array.from({ length: count }, (_, i) => {
    const skills = SYNTHETIC_SKILLS.filter(() => rnd() < 0.35);
    const start = Math.floor(rnd() * 8) * 60 + 360;
    return {
      id: `syn-v-${String(i + 1).padStart(4, '0')}`,
      skills,
      availability: [{ day: Math.floor(rnd() * 7), startMin: start, endMin: start + 120 + Math.floor(rnd() * 4) * 60 }],
      ward: wards[Math.floor(rnd() * wards.length)],
      zone: 'z1',
      completedTasks: Math.floor(rnd() * 20),
      activeAssignments: Math.floor(rnd() * 4),
    };
  });
}

/* ---------------------------------------------------------------- the desk */

const ROLE_PERMISSIONS = Object.freeze({
  admin: ['rules:write', 'rules:activate', 'credential:revoke', 'audit:read', 'appeal:resolve', 'match:run', 'assign:confirm', 'credential:issue'],
  coordinator: ['match:run', 'assign:confirm', 'credential:issue', 'appeal:resolve'],
  auditor: ['audit:read'],
  volunteer: ['appeal:file', 'wallet:read'],
});

export function can(role, permission) {
  return Boolean(ROLE_PERMISSIONS[role] && ROLE_PERMISSIONS[role].includes(permission));
}

const MIN_REASON = 10;

export function createVolunteerDesk(options = {}) {
  const now = options.now || (() => Date.now());
  const salt = options.salt || 'synthetic-dev-salt';
  const keyring = { ...(options.keys || { k1: 'synthetic-dev-signing-key-not-for-production' }) };
  let activeKeyId = options.activeKeyId || Object.keys(keyring)[0];
  const credentialTtlDays = options.credentialTtlDays || 365;
  const model = options.model || null;
  if (!keyring[activeKeyId] || String(keyring[activeKeyId]).length < 16) {
    throw new VolunteerMatchError('A signing key of at least 16 characters is required.', 'invalid_config');
  }

  const ruleSets = new Map();
  const activation = []; // stack of activated versions, last is active
  const audit = [];
  const assignments = new Map();
  const credentials = new Map();
  const revoked = new Map();
  const appeals = new Map();
  let seq = 0;

  const iso = () => new Date(now()).toISOString();

  function logEvent(actor, action, subjectRef, detail = {}) {
    seq += 1;
    const prev = audit.length ? audit[audit.length - 1].hash : 'genesis';
    const body = { seq, at: iso(), actorId: actor.id, actorRole: actor.role, action, subjectRef: subjectRef || null, detail };
    const hash = sha256Hex(`${prev}|${canonicalJson(body)}`);
    audit.push({ ...body, prev, hash });
  }

  function need(actor, permission) {
    if (!actor || typeof actor.id !== 'string' || !can(actor.role, permission)) {
      throw new VolunteerMatchError(`Role is not allowed to perform ${permission}.`, 'forbidden');
    }
  }
  function needReason(reason) {
    if (typeof reason !== 'string' || reason.trim().length < MIN_REASON || reason.length > 500) {
      throw new VolunteerMatchError(`A reason of ${MIN_REASON} to 500 characters is required.`, 'reason_required');
    }
    return reason.trim();
  }

  function activeRules() {
    const v = activation[activation.length - 1];
    return v ? ruleSets.get(v) : DEFAULT_RULES;
  }

  const desk = {
    /* versioned rules: register, activate, roll back */
    registerRules(actor, rules, reason) {
      need(actor, 'rules:write');
      const why = needReason(reason);
      const problems = validateRules(rules);
      if (problems.length) throw new VolunteerMatchError(`Invalid rules: ${problems.join('; ')}`, 'invalid_rules');
      if (ruleSets.has(rules.version)) throw new VolunteerMatchError('Rule version already exists; versions are immutable.', 'version_exists');
      ruleSets.set(rules.version, JSON.parse(JSON.stringify(rules)));
      logEvent(actor, 'rules.register', rules.version, { reason: why, digest: sha256Hex(canonicalJson(rules)).slice(0, 16) });
      return rules.version;
    },
    activateRules(actor, version, reason) {
      need(actor, 'rules:activate');
      const why = needReason(reason);
      if (!ruleSets.has(version)) throw new VolunteerMatchError('Unknown rule version.', 'unknown_version');
      activation.push(version);
      logEvent(actor, 'rules.activate', version, { reason: why });
      return version;
    },
    rollbackRules(actor, reason) {
      need(actor, 'rules:activate');
      const why = needReason(reason);
      if (activation.length === 0) throw new VolunteerMatchError('Nothing to roll back.', 'nothing_to_rollback');
      const from = activation.pop();
      const to = activation.length ? activation[activation.length - 1] : DEFAULT_RULES.version;
      logEvent(actor, 'rules.rollback', from, { reason: why, to });
      return to;
    },
    activeRulesVersion: () => activeRules().version,

    /* advisory ranking */
    recommend(actor, task, volunteers) {
      need(actor, 'match:run');
      const result = rankVolunteers(task, volunteers, { rules: activeRules(), model, salt });
      logEvent(actor, 'match.run', task.id, {
        rulesVersion: result.rulesVersion,
        considered: result.meta.considered,
        suggested: result.suggested.length,
        modelUsed: result.meta.modelUsed,
        modelFailures: result.meta.modelFailures,
      });
      return result;
    },

    /* human decision: confirm a recommendation or override it with a reason */
    confirmAssignment(actor, result, volunteerId, reason) {
      need(actor, 'assign:confirm');
      const entry = [...result.suggested, ...result.notSuggested].find((e) => e.volunteerId === volunteerId);
      if (!entry) throw new VolunteerMatchError('Volunteer was not part of this ranking.', 'unknown_volunteer');
      const override = !entry.suggested;
      const why = override || reason ? needReason(reason) : 'accepted recommendation';
      const key = `${result.taskId}|${entry.ref}`;
      if (assignments.has(key)) throw new VolunteerMatchError('Already assigned.', 'already_assigned');
      assignments.set(key, { taskId: result.taskId, ref: entry.ref, override, status: 'assigned' });
      logEvent(actor, override ? 'assign.override' : 'assign.confirm', entry.ref, { taskId: result.taskId, reason: why, rulesVersion: result.rulesVersion, score: entry.score });
      return { taskId: result.taskId, ref: entry.ref, override };
    },

    /* credentials */
    issueCredential(actor, { task, volunteerId, hoursVerified, completedOn }) {
      need(actor, 'credential:issue');
      const t = validateTask(task);
      if (actor.id === volunteerId) throw new VolunteerMatchError('A credential cannot be issued by its own subject.', 'self_issue');
      const ref = pseudonym(volunteerId, salt);
      if (!assignments.has(`${t.id}|${ref}`)) throw new VolunteerMatchError('Credential needs a confirmed assignment.', 'no_assignment');
      if (!Number.isFinite(hoursVerified) || hoursVerified <= 0 || hoursVerified > t.hours) {
        throw new VolunteerMatchError('Verified hours must be above 0 and at most the task hours.', 'invalid_hours');
      }
      if (typeof completedOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(completedOn) || Number.isNaN(Date.parse(completedOn))) {
        throw new VolunteerMatchError('completedOn must be YYYY-MM-DD.', 'invalid_date');
      }
      const dup = [...credentials.values()].find((c) => c.payload.taskId === t.id && c.payload.volunteerRef === ref);
      if (dup) throw new VolunteerMatchError('Credential already issued for this task.', 'duplicate_credential');
      const issuedMs = now();
      const payload = {
        v: CREDENTIAL_VERSION,
        credentialId: `cred_${sha256Hex(`${t.id}|${ref}|${issuedMs}`).slice(0, 16)}`,
        keyId: activeKeyId,
        volunteerRef: ref,
        taskId: t.id,
        category: t.category,
        ward: t.ward,
        hours: hoursVerified,
        completedOn,
        issuedAt: new Date(issuedMs).toISOString(),
        expiresAt: new Date(issuedMs + credentialTtlDays * 86400000).toISOString(),
      };
      const credential = { payload, signature: hmacSha256Hex(keyring[activeKeyId], canonicalJson(payload)) };
      credentials.set(payload.credentialId, credential);
      logEvent(actor, 'credential.issue', ref, { credentialId: payload.credentialId, taskId: t.id, hours: hoursVerified });
      return credential;
    },
    verifyCredential(credential) {
      const p = credential && credential.payload;
      if (!p || typeof credential.signature !== 'string' || p.v !== CREDENTIAL_VERSION) return { valid: false, reason: 'malformed' };
      const key = keyring[p.keyId];
      if (!key) return { valid: false, reason: 'unknown_key' };
      if (!safeEqual(hmacSha256Hex(key, canonicalJson(p)), credential.signature)) return { valid: false, reason: 'bad_signature' };
      if (revoked.has(p.credentialId)) return { valid: false, reason: 'revoked' };
      if (Date.parse(p.expiresAt) <= now()) return { valid: false, reason: 'expired' };
      return { valid: true, reason: 'ok', claims: { category: p.category, ward: p.ward, hours: p.hours, completedOn: p.completedOn } };
    },
    revokeCredential(actor, credentialId, reason) {
      need(actor, 'credential:revoke');
      const why = needReason(reason);
      const c = credentials.get(credentialId);
      if (!c) throw new VolunteerMatchError('Unknown credential.', 'unknown_credential');
      revoked.set(credentialId, { at: iso() });
      logEvent(actor, 'credential.revoke', c.payload.volunteerRef, { credentialId, reason: why });
    },
    rotateSigningKey(actor, keyId, secret, reason) {
      need(actor, 'rules:activate');
      const why = needReason(reason);
      if (!/^[a-z0-9_-]{1,16}$/i.test(keyId) || keyring[keyId]) throw new VolunteerMatchError('Key id is invalid or already used.', 'invalid_key');
      if (typeof secret !== 'string' || secret.length < 16) throw new VolunteerMatchError('Key must be at least 16 characters.', 'invalid_key');
      keyring[keyId] = secret;
      const previous = activeKeyId;
      activeKeyId = keyId; // old key stays in the ring so older credentials still verify
      logEvent(actor, 'key.rotate', keyId, { previous, reason: why });
    },
    wallet(actor, volunteerId) {
      need(actor, 'wallet:read');
      if (actor.id !== volunteerId) throw new VolunteerMatchError('A wallet can only be read by its owner.', 'forbidden');
      const ref = pseudonym(volunteerId, salt);
      return JSON.parse(JSON.stringify([...credentials.values()].filter((c) => c.payload.volunteerRef === ref)));
    },

    /* appeal and review */
    fileAppeal(actor, { subject, credentialId, text }) {
      need(actor, 'appeal:file');
      if (!['assignment', 'credential_hours', 'ranking'].includes(subject)) throw new VolunteerMatchError('Unknown appeal subject.', 'invalid_subject');
      if (typeof text !== 'string' || text.trim().length < 10 || text.length > 1000) throw new VolunteerMatchError('Appeal text must be 10 to 1000 characters.', 'invalid_text');
      const ref = pseudonym(actor.id, salt);
      const id = `appeal_${sha256Hex(`${ref}|${subject}|${seq}`).slice(0, 12)}`;
      appeals.set(id, { id, ref, subject, credentialId: credentialId || null, status: 'open' });
      logEvent(actor, 'appeal.file', ref, { appealId: id, subject });
      return id;
    },
    resolveAppeal(actor, appealId, outcome, reason) {
      need(actor, 'appeal:resolve');
      const why = needReason(reason);
      const a = appeals.get(appealId);
      if (!a || a.status !== 'open') throw new VolunteerMatchError('Appeal is not open.', 'invalid_appeal');
      if (!['upheld', 'dismissed'].includes(outcome)) throw new VolunteerMatchError('Outcome must be upheld or dismissed.', 'invalid_outcome');
      if (pseudonym(actor.id, salt) === a.ref) throw new VolunteerMatchError('Reviewer conflict.', 'forbidden');
      a.status = outcome;
      logEvent(actor, 'appeal.resolve', a.ref, { appealId, outcome, reason: why });
    },

    /* audit */
    exportAudit(actor) {
      need(actor, 'audit:read');
      return audit.map((e) => JSON.parse(JSON.stringify(e)));
    },
    /** Counts by action, with cells below k suppressed (small-count re-identification guard). */
    exportAggregate(actor, k = 5) {
      need(actor, 'audit:read');
      if (!Number.isInteger(k) || k < 2) throw new VolunteerMatchError('k must be an integer of at least 2.', 'invalid_k');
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
    stats: () => ({ auditEvents: audit.length, assignments: assignments.size, credentials: credentials.size, revoked: revoked.size, appeals: appeals.size }),
  };
  return desk;
}

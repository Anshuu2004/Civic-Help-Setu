/**
 * Senior-citizen doorstep service request and visit verification (#2813).
 *
 * A pure, dependency-free, in-memory engine for an OPTIONAL doorstep service
 * (for example form help or document pick-up for older residents). It covers:
 *
 *  - a configurable workflow (states, transitions, which role may take each one);
 *  - consent capture, data minimisation and rejection of biometric fields;
 *  - deterministic eligibility and routing that can only APPROVE or SEND TO A
 *    HUMAN. No rule or score in this module can decline a request;
 *  - appointment-window validation and slot capacity;
 *  - signed visit events (HMAC-SHA256, pure JS) with replay protection and
 *    non-biometric check-in methods;
 *  - duplicate detection (flag only), an explainable scheduling-priority score
 *    (ordering only, never a gate), human review, correction and appeal with a
 *    four-eyes rule;
 *  - a hash-chained audit trail, an outbox for notifications that survives an
 *    unavailable notifier, offline / counter-assisted batches, retention, and a
 *    public status projection with locale fallback.
 *
 * No storage, network or UI lives here. Official-source references are supplied
 * by the deployer through `sources`; this module ships only clearly marked
 * placeholders and never invents a law, scheme, URL or statistic.
 */

export const SCHEMA_VERSION = 1;

export const STATES = Object.freeze({
  SUBMITTED: 'submitted',
  NEEDS_REVIEW: 'needs_review',
  APPROVED: 'approved',
  SCHEDULED: 'scheduled',
  VISITED: 'visited',
  COMPLETED: 'completed',
  MISSED: 'missed',
  DECLINED: 'declined',
  APPEAL_OPEN: 'appeal_open',
  CANCELLED: 'cancelled',
  CLOSED: 'closed',
});

export const ROLES = Object.freeze({
  SYSTEM: 'system',
  CITIZEN: 'citizen',
  COUNTER_STAFF: 'counter_staff',
  FIELD_STAFF: 'field_staff',
  REVIEWER: 'reviewer',
  AUDITOR: 'auditor',
});

/** state -> { target state -> roles allowed to take that step } */
export const TRANSITIONS = Object.freeze({
  submitted: { needs_review: ['system', 'counter_staff', 'reviewer'], approved: ['system', 'reviewer'], cancelled: ['citizen', 'counter_staff'] },
  needs_review: { approved: ['reviewer'], declined: ['reviewer'], cancelled: ['citizen', 'counter_staff'] },
  approved: { scheduled: ['counter_staff', 'reviewer', 'system'], cancelled: ['citizen', 'counter_staff'] },
  scheduled: { scheduled: ['counter_staff', 'reviewer', 'citizen'], visited: ['field_staff'], missed: ['field_staff', 'system'], cancelled: ['citizen', 'counter_staff'] },
  visited: { completed: ['field_staff', 'reviewer'], needs_review: ['field_staff', 'system'] },
  missed: { scheduled: ['counter_staff', 'reviewer', 'citizen'], cancelled: ['citizen', 'counter_staff'], needs_review: ['system', 'counter_staff'] },
  declined: { appeal_open: ['citizen', 'counter_staff'], closed: ['reviewer'] },
  appeal_open: { approved: ['reviewer'], closed: ['reviewer'] },
  completed: { closed: ['system', 'reviewer'], needs_review: ['reviewer'] },
  cancelled: { closed: ['system', 'reviewer'] },
  closed: {},
});

export const TERMINAL_STATES = Object.freeze(['closed']);

export const SERVICE_TYPES = Object.freeze({
  form_assistance: { label: 'Help filling in a municipal form', needsDocuments: false },
  document_pickup: { label: 'Collect documents at the door', needsDocuments: true },
  information_visit: { label: 'Explain available services at home', needsDocuments: false },
  grievance_intake: { label: 'Record a grievance at home', needsDocuments: false },
});

export const CHANNELS = Object.freeze(['online', 'counter', 'phone', 'paper', 'proxy']);

/** Check-in methods. None of them uses biometrics. */
export const CHECKIN_METHODS = Object.freeze(['resident_code', 'witness_name', 'counter_signature', 'paper_receipt']);

/** Fields that must never be stored by this module. */
export const FORBIDDEN_FIELDS = Object.freeze([
  'fingerprint', 'iris', 'face', 'faceimage', 'photo', 'selfie', 'biometric', 'voiceprint',
  'aadhaar', 'aadhar', 'dob', 'dateofbirth', 'fullname', 'name', 'address', 'phone', 'email', 'rawdocument', 'documentimage',
]);

export const DEFAULT_CONFIG = Object.freeze({
  minAge: 60, // configurable; deployers must set it from the official scheme text
  maxAge: 120,
  languages: ['en'],
  openHour: 9, // local hour, inclusive
  closeHour: 17, // local hour, exclusive
  maxLeadDays: 30,
  minWindowMinutes: 30,
  maxWindowMinutes: 240,
  slotCapacity: 4,
  checkinToleranceMinutes: 60,
  duplicateWindowDays: 30,
  retentionDaysAfterClose: 365,
  maxFreeTextLength: 280,
  priorityWeights: { ageBand: 0.25, mobilityLimited: 0.3, livesAlone: 0.2, waitingDays: 0.25 },
});

/** Placeholder source registry. Replace with verified official references. */
export const DEFAULT_SOURCES = Object.freeze({
  workflow: { id: 'workflow', title: 'Local doorstep-service procedure (placeholder)', url: null, status: 'unverified-placeholder', lastVerified: '2026-12-08' },
  eligibility: { id: 'eligibility', title: 'Local age and eligibility rule (placeholder)', url: null, status: 'unverified-placeholder', lastVerified: '2026-12-08' },
  appeal: { id: 'appeal', title: 'Local appeal and correction route (placeholder)', url: null, status: 'unverified-placeholder', lastVerified: '2026-12-08' },
});

export class DoorstepError extends Error {
  constructor(code, message, details) {
    super(message);
    this.name = 'DoorstepError';
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

/* ------------------------------------------------------------------ */
/* Hashing, HMAC and audit chain                                       */
/* ------------------------------------------------------------------ */

const K256 = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function utf8Bytes(text) {
  const out = [];
  for (let i = 0; i < text.length; i += 1) {
    let c = text.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const d = text.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00);
        i += 1;
      }
    }
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}

function sha256Bytes(bytes) {
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const len = bytes.length;
  const padded = bytes.slice();
  padded.push(0x80);
  while (padded.length % 64 !== 56) padded.push(0);
  const bitLenHi = Math.floor((len * 8) / 4294967296);
  const bitLenLo = (len * 8) >>> 0;
  for (let i = 3; i >= 0; i -= 1) padded.push((bitLenHi >>> (i * 8)) & 255);
  for (let i = 3; i >= 0; i -= 1) padded.push((bitLenLo >>> (i * 8)) & 255);
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i += 1) {
      const j = off + i * 4;
      w[i] = ((padded[j] << 24) | (padded[j + 1] << 16) | (padded[j + 2] << 8) | padded[j + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + K256[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0; h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0; h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + hh) >>> 0;
  }
  return Array.from(h);
}

function wordsToBytes(words) {
  const out = [];
  for (const word of words) out.push((word >>> 24) & 255, (word >>> 16) & 255, (word >>> 8) & 255, word & 255);
  return out;
}

const toHex = (bytes) => bytes.map((b) => b.toString(16).padStart(2, '0')).join('');

/** SHA-256 of a string (UTF-8), lowercase hex. */
export function sha256Hex(text) {
  return toHex(wordsToBytes(sha256Bytes(utf8Bytes(String(text)))));
}

/** HMAC-SHA256 of a string with a string key, lowercase hex. */
export function hmacSha256Hex(key, message) {
  let k = utf8Bytes(String(key));
  if (k.length > 64) k = wordsToBytes(sha256Bytes(k));
  while (k.length < 64) k.push(0);
  const inner = k.map((b) => b ^ 0x36).concat(utf8Bytes(String(message)));
  const outer = k.map((b) => b ^ 0x5c).concat(wordsToBytes(sha256Bytes(inner)));
  return toHex(wordsToBytes(sha256Bytes(outer)));
}

/** Constant-time-ish string comparison for signatures. */
export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** JSON with sorted keys so equal values always serialise identically. */
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value === undefined ? null : value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  return `{${Object.keys(value).sort().filter((k) => value[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}

const GENESIS = '0'.repeat(64);

function chainEvent(prevHash, body) {
  const hash = sha256Hex(`${prevHash}|${canonicalJson(body)}`);
  return { ...body, prevHash, hash };
}

/** Recompute the audit chain of a case. Returns { ok, brokenAt }. */
export function verifyAuditChain(caseRecord) {
  let prev = GENESIS;
  const events = caseRecord?.audit || [];
  for (let i = 0; i < events.length; i += 1) {
    const { prevHash, hash, ...body } = events[i];
    if (prevHash !== prev || sha256Hex(`${prev}|${canonicalJson(body)}`) !== hash) return { ok: false, brokenAt: i };
    prev = hash;
  }
  return { ok: true, brokenAt: -1 };
}

/* ------------------------------------------------------------------ */
/* Validation and minimisation                                         */
/* ------------------------------------------------------------------ */

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const LONG_DIGITS_RE = /\d[\d\s-]{9,}\d/; // 11+ digits: phone, national id, card
const TAG_RE = /[<>]/;

function hasControlChars(text) {
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    if ((c < 32 && c !== 9 && c !== 10 && c !== 13) || c === 127) return true;
  }
  return false;
}

function normaliseKey(key) {
  return String(key).toLowerCase().replace(/[^a-z]/g, '');
}

/** Walk any object and list the paths of forbidden (biometric / identity) keys. */
export function findForbiddenFields(value, path = '', found = [], depth = 0) {
  if (value === null || typeof value !== 'object' || depth > 6) return found;
  for (const key of Object.keys(value)) {
    const here = path ? `${path}.${key}` : key;
    if (FORBIDDEN_FIELDS.includes(normaliseKey(key))) found.push(here);
    findForbiddenFields(value[key], here, found, depth + 1);
  }
  return found;
}

/** Clean a free-text field: trim, cap, and refuse markup, control chars and long digit runs. */
export function cleanText(text, max, field = 'text') {
  if (text === undefined || text === null) return '';
  if (typeof text !== 'string') throw new DoorstepError('invalid_text', `${field} must be a string`);
  const t = text.trim();
  if (t.length > max) throw new DoorstepError('text_too_long', `${field} is longer than ${max} characters`);
  if (hasControlChars(t) || TAG_RE.test(t)) throw new DoorstepError('unsafe_text', `${field} contains markup or control characters`);
  if (LONG_DIGITS_RE.test(t)) throw new DoorstepError('sensitive_number', `${field} appears to contain a phone, card or identity number; do not enter it`);
  return t;
}

/** Age band, so the exact age or birth date is never stored. */
export function ageBandOf(age) {
  if (!Number.isInteger(age) || age < 0) return null;
  if (age < 60) return 'under60';
  if (age < 70) return '60-69';
  if (age < 80) return '70-79';
  if (age < 90) return '80-89';
  return '90plus';
}

/** Keep only the last 2 digits of a contact number as a masked hint. */
export function maskContact(contact) {
  const digits = String(contact || '').replace(/\D/g, '');
  if (digits.length < 6) return null;
  return `****${digits.slice(-2)}`;
}

const parseTime = (value) => {
  const t = typeof value === 'number' ? value : Date.parse(value);
  return Number.isFinite(t) ? t : null;
};

const MIN = 60000;
const DAY = 86400000;

/* ------------------------------------------------------------------ */
/* Locale catalogue and status projection                              */
/* ------------------------------------------------------------------ */

export const STATUS_MESSAGES = Object.freeze({
  en: {
    submitted: ['Request received', 'We will check your request. You do not need to do anything else.'],
    needs_review: ['Being checked by a person', 'A staff member is looking at your request. This is not a refusal.'],
    approved: ['Approved for a home visit', 'We will offer you a time window for the visit.'],
    scheduled: ['Visit scheduled', 'A staff member will visit in the time window shown. You can reschedule or cancel.'],
    visited: ['Visit done, being confirmed', 'Staff are confirming the visit record.'],
    completed: ['Service completed', 'The service is complete. You can ask for a correction if something is wrong.'],
    missed: ['Visit did not happen', 'We will offer a new time. You can also visit the counter.'],
    declined: ['Not approved by a reviewer', 'You can ask for an appeal, a correction, or visit the counter. Help is free.'],
    appeal_open: ['Appeal being reviewed', 'A different reviewer is looking at your appeal.'],
    cancelled: ['Cancelled', 'The request was cancelled. You can make a new request at any time.'],
    closed: ['Closed', 'This request is closed.'],
  },
  'x-pseudo': Object.fromEntries(
    // ASCII pseudo-locale used to prove every state has a translation slot.
    Object.keys(STATES).map((k) => [STATES[k], [`[!! ${STATES[k]} !!]`, `[!! ${STATES[k]} next !!]`]]),
  ),
});

/** Names of states missing from a locale table. Empty list means complete. */
export function missingLocaleKeys(table) {
  return Object.values(STATES).filter((s) => !Array.isArray(table?.[s]) || table[s].length !== 2 || table[s].some((v) => typeof v !== 'string' || !v));
}

/* ------------------------------------------------------------------ */
/* Factory                                                             */
/* ------------------------------------------------------------------ */

/**
 * Create a service instance.
 * @param {object} options
 * @param {() => number} [options.now]            clock in ms (injectable)
 * @param {string} [options.signingKey]           HMAC key for visit events
 * @param {object} [options.config]               overrides of DEFAULT_CONFIG
 * @param {object} [options.sources]              official-source registry
 * @param {(msg: object) => (void|Promise<void>)} [options.notify]  notifier
 * @param {object} [options.locales]              extra locale tables
 */
export function createDoorstepService(options = {}) {
  const config = { ...DEFAULT_CONFIG, ...(options.config || {}) };
  config.priorityWeights = { ...DEFAULT_CONFIG.priorityWeights, ...((options.config || {}).priorityWeights || {}) };
  const sources = { ...DEFAULT_SOURCES, ...(options.sources || {}) };
  const clock = typeof options.now === 'function' ? options.now : () => Date.now();
  const signingKey = typeof options.signingKey === 'string' && options.signingKey.length >= 16 ? options.signingKey : null;
  const locales = { ...STATUS_MESSAGES, ...(options.locales || {}) };
  const notifier = typeof options.notify === 'function' ? options.notify : null;

  const cases = new Map();
  const seenEventIds = new Set();
  const seenOps = new Map();
  let counter = 0;

  const iso = (ms) => new Date(ms).toISOString();

  function nextId() {
    counter += 1;
    return `sd-${String(counter).padStart(6, '0')}`;
  }

  function publicRef(id) {
    return `SDS-${sha256Hex(`ref|${id}`).slice(0, 8).toUpperCase()}`;
  }

  function getCase(id) {
    const rec = cases.get(id);
    if (!rec) throw new DoorstepError('not_found', 'No such request');
    return rec;
  }

  function appendAudit(rec, body) {
    const prev = rec.audit.length ? rec.audit[rec.audit.length - 1].hash : GENESIS;
    rec.audit.push(chainEvent(prev, { seq: rec.audit.length, at: iso(clock()), ...body }));
  }

  /* ---------------- eligibility and routing ---------------- */

  /**
   * Deterministic eligibility. Outcomes: `eligible` or `needs_human_review`.
   * There is intentionally no `ineligible` outcome: only a person may decline.
   */
  function evaluateEligibility(input) {
    const reasons = [];
    let eligible = true;
    const age = input?.age;
    if (!Number.isInteger(age)) {
      eligible = false;
      reasons.push({ code: 'age_missing', text: 'Age was not given as a whole number, so a person must check.', source: 'eligibility' });
    } else if (age < config.minAge) {
      eligible = false;
      reasons.push({ code: 'below_min_age', text: `Age is below the configured minimum of ${config.minAge}; a person decides whether an exception applies.`, source: 'eligibility' });
    } else if (age > config.maxAge) {
      eligible = false;
      reasons.push({ code: 'age_implausible', text: 'Age looks like a typing error; a person must check.', source: 'eligibility' });
    } else {
      reasons.push({ code: 'age_ok', text: `Age meets the configured minimum of ${config.minAge}.`, source: 'eligibility' });
    }
    if (!SERVICE_TYPES[input?.serviceType]) {
      eligible = false;
      reasons.push({ code: 'service_unknown', text: 'The service type is not in the configured list.', source: 'workflow' });
    }
    if (!input?.consent?.granted) {
      eligible = false;
      reasons.push({ code: 'consent_missing', text: 'Consent for the visit was not recorded.', source: 'workflow' });
    }
    if (input?.proxy && !input?.proxy?.confirmedByResident) {
      eligible = false;
      reasons.push({ code: 'proxy_unconfirmed', text: 'A request made for someone else needs the resident to confirm it.', source: 'workflow' });
    }
    return {
      outcome: eligible ? 'eligible' : 'needs_human_review',
      route: eligible ? 'auto_approve_candidate' : 'human_review',
      reasons,
      // Rule-based: confidence is 1 for the rule outcome and says nothing about the person.
      confidence: 1,
      method: 'deterministic_rules',
      advisory: true,
    };
  }

  /* ---------------- duplicate detection ---------------- */

  function findDuplicates(candidate, excludeId = null) {
    const out = [];
    for (const rec of cases.values()) {
      if (rec.id === excludeId || rec.state === STATES.CLOSED) continue;
      if (rec.applicant.contactHash !== candidate.contactHash || !candidate.contactHash) continue;
      if (rec.serviceType !== candidate.serviceType) continue;
      const gap = Math.abs(parseTime(rec.createdAt) - candidate.createdMs);
      if (gap <= config.duplicateWindowDays * DAY) out.push({ id: rec.id, ref: rec.ref, state: rec.state, daysApart: Math.round(gap / DAY) });
    }
    return out.sort((a, b) => a.id.localeCompare(b.id));
  }

  /* ---------------- priority (ordering only) ---------------- */

  /**
   * Explainable priority for ORDERING visits. It is never used to refuse a
   * service: every request still gets a visit, this only decides who is offered
   * the earliest slot. Each factor is shown with its contribution.
   */
  function priorityOf(rec, atMs = clock()) {
    const w = config.priorityWeights;
    const bandScore = { 'under60': 0.2, '60-69': 0.2, '70-79': 0.5, '80-89': 0.8, '90plus': 1 }[rec.applicant.ageBand] ?? 0;
    const waitDays = Math.max(0, (atMs - parseTime(rec.createdAt)) / DAY);
    const factors = [
      { factor: 'ageBand', value: rec.applicant.ageBand, contribution: round3(w.ageBand * bandScore) },
      { factor: 'mobilityLimited', value: !!rec.applicant.mobilityLimited, contribution: round3(w.mobilityLimited * (rec.applicant.mobilityLimited ? 1 : 0)) },
      { factor: 'livesAlone', value: !!rec.applicant.livesAlone, contribution: round3(w.livesAlone * (rec.applicant.livesAlone ? 1 : 0)) },
      { factor: 'waitingDays', value: Math.floor(waitDays), contribution: round3(w.waitingDays * Math.min(1, waitDays / 14)) },
    ];
    const score = round3(factors.reduce((s, f) => s + f.contribution, 0));
    const known = [rec.applicant.ageBand, rec.applicant.mobilityLimited, rec.applicant.livesAlone].filter((v) => v !== undefined && v !== null).length;
    return { score, factors, confidence: round3(0.4 + 0.2 * known), use: 'ordering_only', cannotDeny: true };
  }

  function rankForScheduling(ids, atMs = clock()) {
    return ids
      .map((id) => ({ id, priority: priorityOf(getCase(id), atMs) }))
      .sort((a, b) => b.priority.score - a.priority.score || a.id.localeCompare(b.id));
  }

  /* ---------------- intake ---------------- */

  function submitRequest(input, actor = { id: 'anonymous', role: ROLES.CITIZEN }) {
    if (!input || typeof input !== 'object') throw new DoorstepError('invalid_input', 'Request must be an object');
    const forbidden = findForbiddenFields(input);
    if (forbidden.length) throw new DoorstepError('forbidden_field', 'Biometric or identity fields are not accepted', { fields: forbidden });
    if (!SERVICE_TYPES[input.serviceType]) throw new DoorstepError('invalid_service', 'Unknown service type');
    const channel = input.channel || 'online';
    if (!CHANNELS.includes(channel)) throw new DoorstepError('invalid_channel', 'Unknown channel');
    if (!input.consent || input.consent.granted !== true) throw new DoorstepError('consent_required', 'Explicit consent is required before a visit can be requested');
    if (!Number.isInteger(input.age) || input.age < 0 || input.age > 130) throw new DoorstepError('invalid_age', 'Age must be a whole number');
    const ward = cleanText(input.ward, 40, 'ward');
    const addressRef = typeof input.addressRef === 'string' ? input.addressRef.trim() : '';
    if (!ID_RE.test(addressRef)) throw new DoorstepError('invalid_address_ref', 'addressRef must be an opaque reference held by the municipal system, not an address');
    const language = input.language || 'en';
    if (!/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(language)) throw new DoorstepError('invalid_language', 'Language must be a language tag');
    const accessNeeds = Array.isArray(input.accessNeeds) ? input.accessNeeds.slice(0, 6).map((n) => cleanText(n, 40, 'accessNeeds')) : [];
    const note = cleanText(input.note, config.maxFreeTextLength, 'note');
    const nowMs = clock();
    const id = nextId();
    const contactHash = input.contact ? sha256Hex(`contact|${String(input.contact).replace(/\D/g, '')}`) : null;
    const rec = {
      id,
      ref: publicRef(id),
      schemaVersion: SCHEMA_VERSION,
      state: STATES.SUBMITTED,
      serviceType: input.serviceType,
      channel,
      createdAt: iso(nowMs),
      updatedAt: iso(nowMs),
      consent: { granted: true, scope: 'doorstep_visit', recordedAt: iso(nowMs), by: input.proxy ? 'proxy' : 'self', withdrawnAt: null },
      applicant: {
        ageBand: ageBandOf(input.age),
        language,
        accessNeeds,
        contactHint: maskContact(input.contact),
        contactHash,
        mobilityLimited: input.mobilityLimited === true,
        livesAlone: input.livesAlone === true,
        ward,
        addressRef,
        proxy: input.proxy ? { relationship: cleanText(input.proxy.relationship, 40, 'proxy.relationship'), confirmedByResident: input.proxy.confirmedByResident === true } : null,
      },
      note,
      eligibility: null,
      flags: [],
      appointment: null,
      visit: null,
      decisions: [],
      corrections: [],
      appeals: [],
      outbox: [],
      audit: [],
    };
    rec.eligibility = evaluateEligibility({ ...input, consent: input.consent });
    const dups = findDuplicates({ contactHash, serviceType: input.serviceType, createdMs: nowMs });
    if (dups.length) rec.flags.push({ code: 'possible_duplicate', matches: dups, advisory: true });
    cases.set(id, rec);
    appendAudit(rec, { type: 'submitted', actorId: actor.id, role: actor.role, channel, eligibility: rec.eligibility.outcome, flags: rec.flags.map((f) => f.code), provenance: { source: channel, schemaVersion: SCHEMA_VERSION } });
    // Route: eligible and not a possible duplicate -> approve candidate; else human.
    const route = rec.eligibility.outcome === 'eligible' && !rec.flags.length ? STATES.APPROVED : STATES.NEEDS_REVIEW;
    transition(id, route, { actor: { id: 'rules', role: ROLES.SYSTEM }, reasonCode: route === STATES.APPROVED ? 'rules_eligible' : 'routed_to_human' });
    return view(id, ROLES.COUNTER_STAFF);
  }

  /* ---------------- transitions ---------------- */

  function transition(id, to, { actor, reasonCode, reason = '', evidence = null } = {}) {
    const rec = getCase(id);
    if (!actor || !actor.role || !actor.id) throw new DoorstepError('actor_required', 'An actor with id and role is required');
    const from = rec.state;
    const allowed = TRANSITIONS[from]?.[to];
    if (!allowed) throw new DoorstepError('invalid_transition', `Cannot move from ${from} to ${to}`);
    if (!allowed.includes(actor.role)) throw new DoorstepError('forbidden', `Role ${actor.role} may not move ${from} to ${to}`);
    if (to === STATES.DECLINED) {
      // Only a person may decline, and the decision must carry a reason and the way back.
      if (actor.role === ROLES.SYSTEM) throw new DoorstepError('automation_cannot_decline', 'Automated rules and scores cannot decline a request');
      if (!reasonCode || !cleanText(reason, config.maxFreeTextLength, 'reason')) throw new DoorstepError('reason_required', 'A decline needs a reason code and a plain-language reason');
      rec.decisions.push({ kind: 'decline', byId: actor.id, at: iso(clock()), reasonCode, appealRouteShown: true, nonDigitalAlternativeShown: true });
    }
    if (to === STATES.APPROVED && from === STATES.APPEAL_OPEN) {
      const declined = [...rec.decisions].reverse().find((d) => d.kind === 'decline');
      if (declined && declined.byId === actor.id) throw new DoorstepError('four_eyes', 'An appeal must be decided by a different reviewer than the one who declined');
    }
    if (to === STATES.APPROVED && actor.role === ROLES.SYSTEM) {
      if (rec.eligibility?.outcome !== 'eligible' || rec.flags.length) throw new DoorstepError('automation_limit', 'Automation may only approve clean, eligible requests');
    }
    if (to === STATES.CLOSED && from === STATES.APPEAL_OPEN) {
      const declined = [...rec.decisions].reverse().find((d) => d.kind === 'decline');
      if (declined && declined.byId === actor.id) throw new DoorstepError('four_eyes', 'An appeal must be decided by a different reviewer than the one who declined');
    }
    if (to === STATES.COMPLETED && actor.role !== ROLES.REVIEWER) {
      if (!rec.visit || rec.visit.verification !== 'verified') throw new DoorstepError('visit_unverified', 'Completion needs a verified visit event, or a reviewer override');
    }
    if (to === STATES.CLOSED) rec.closedAt = iso(clock());
    rec.state = to;
    rec.updatedAt = iso(clock());
    appendAudit(rec, { type: 'transition', from, to, actorId: actor.id, role: actor.role, reasonCode: reasonCode || null, evidence: evidence ? canonicalJson(evidence).slice(0, 200) : null });
    queueNotification(rec, to);
    return view(id, actor.role);
  }

  /* ---------------- appointments ---------------- */

  function validateWindow(start, end, atMs = clock(), slotId = null, excludeId = null) {
    const errors = [];
    const s = parseTime(start);
    const e = parseTime(end);
    if (s === null || e === null) return { ok: false, errors: [{ code: 'window_invalid', text: 'Start and end must be valid times.' }] };
    if (e <= s) errors.push({ code: 'window_order', text: 'End must be after start.' });
    const minutes = (e - s) / MIN;
    if (minutes < config.minWindowMinutes) errors.push({ code: 'window_short', text: `Window is shorter than ${config.minWindowMinutes} minutes.` });
    if (minutes > config.maxWindowMinutes) errors.push({ code: 'window_long', text: `Window is longer than ${config.maxWindowMinutes} minutes.` });
    if (s < atMs) errors.push({ code: 'window_past', text: 'Window starts in the past.' });
    if (s > atMs + config.maxLeadDays * DAY) errors.push({ code: 'window_far', text: `Window is more than ${config.maxLeadDays} days ahead.` });
    const sd = new Date(s);
    const ed = new Date(e);
    if (sd.getUTCDate() !== ed.getUTCDate()) errors.push({ code: 'window_overnight', text: 'Window must be within one day.' });
    // Hours are evaluated in UTC; deployers should pass times already shifted to local office time.
    if (sd.getUTCHours() < config.openHour || ed.getUTCHours() * 60 + ed.getUTCMinutes() > config.closeHour * 60) errors.push({ code: 'window_hours', text: `Window must be between ${config.openHour}:00 and ${config.closeHour}:00.` });
    if (slotId) {
      let used = 0;
      for (const rec of cases.values()) {
        if (rec.id !== excludeId && rec.appointment?.slotId === slotId && [STATES.SCHEDULED, STATES.VISITED].includes(rec.state)) used += 1;
      }
      if (used >= config.slotCapacity) errors.push({ code: 'slot_full', text: 'This slot is full; choose another.' });
    }
    return { ok: errors.length === 0, errors };
  }

  function scheduleVisit(id, { start, end, slotId = null, staffId = null }, actor) {
    const rec = getCase(id);
    const check = validateWindow(start, end, clock(), slotId, id);
    if (!check.ok) throw new DoorstepError('invalid_window', 'Appointment window rejected', check.errors);
    const reschedule = rec.state === STATES.SCHEDULED;
    rec.appointment = { start: iso(parseTime(start)), end: iso(parseTime(end)), slotId, staffId, rescheduledCount: (rec.appointment?.rescheduledCount || 0) + (reschedule ? 1 : 0) };
    rec.visit = null;
    return transition(id, STATES.SCHEDULED, { actor, reasonCode: reschedule ? 'rescheduled' : 'scheduled' });
  }

  /* ---------------- signed visit events ---------------- */

  function visitPayload(e) {
    return canonicalJson({ eventId: e.eventId, caseId: e.caseId, staffId: e.staffId, method: e.method, at: e.at, appointmentStart: e.appointmentStart });
  }

  /** Staff-device side helper: build and sign a check-in event. */
  function signVisitEvent({ caseId, staffId, method, at }) {
    if (!signingKey) throw new DoorstepError('no_signing_key', 'A signing key of at least 16 characters is required');
    const rec = getCase(caseId);
    const event = {
      eventId: `ve-${sha256Hex(`${caseId}|${staffId}|${at}|${method}`).slice(0, 16)}`,
      caseId,
      staffId,
      method,
      at: iso(parseTime(at)),
      appointmentStart: rec.appointment?.start || null,
    };
    return { ...event, signature: hmacSha256Hex(signingKey, visitPayload(event)) };
  }

  /**
   * Verify a signed check-in and attach it to the case. Never throws away a visit
   * silently: a bad signature, replay or out-of-window time is recorded as
   * `needs_review` for a person, not as a refusal of service.
   */
  function recordVisit(event, actor) {
    if (!event || typeof event !== 'object') throw new DoorstepError('invalid_event', 'Visit event must be an object');
    const rec = getCase(event.caseId);
    if (rec.state !== STATES.SCHEDULED) throw new DoorstepError('not_scheduled', 'Visit events can only be recorded for a scheduled request');
    if (!CHECKIN_METHODS.includes(event.method)) throw new DoorstepError('invalid_method', 'Unsupported check-in method; biometric methods are not allowed');
    const problems = [];
    if (!signingKey) problems.push('no_signing_key');
    else if (!safeEqual(hmacSha256Hex(signingKey, visitPayload(event)), String(event.signature || ''))) problems.push('bad_signature');
    if (seenEventIds.has(event.eventId)) problems.push('replayed_event');
    const at = parseTime(event.at);
    const startMs = parseTime(rec.appointment?.start);
    const endMs = parseTime(rec.appointment?.end);
    const tol = config.checkinToleranceMinutes * MIN;
    if (at === null || at < startMs - tol || at > endMs + tol) problems.push('outside_window');
    if (event.staffId !== rec.appointment?.staffId && rec.appointment?.staffId) problems.push('different_staff');
    const verified = problems.length === 0;
    if (verified) seenEventIds.add(event.eventId);
    rec.visit = { eventId: event.eventId, method: event.method, at: event.at, staffId: event.staffId, verification: verified ? 'verified' : 'needs_review', problems };
    appendAudit(rec, { type: 'visit_event', actorId: actor.id, role: actor.role, method: event.method, verification: rec.visit.verification, problems });
    transition(rec.id, STATES.VISITED, { actor, reasonCode: verified ? 'visit_verified' : 'visit_needs_review' });
    if (!verified) transition(rec.id, STATES.NEEDS_REVIEW, { actor: { id: 'rules', role: ROLES.SYSTEM }, reasonCode: 'visit_event_problem' });
    return view(rec.id, actor.role);
  }

  /* ---------------- correction and appeal ---------------- */

  function fileCorrection(id, { field, requestedValueNote }, actor) {
    const rec = getCase(id);
    const allowedFields = ['ward', 'language', 'accessNeeds', 'serviceType', 'appointment', 'visit', 'note'];
    if (!allowedFields.includes(field)) throw new DoorstepError('invalid_field', 'That field cannot be corrected here');
    const text = cleanText(requestedValueNote, config.maxFreeTextLength, 'requestedValueNote');
    rec.corrections.push({ id: `c-${rec.corrections.length + 1}`, field, note: text, filedAt: iso(clock()), byRole: actor.role, status: 'open' });
    appendAudit(rec, { type: 'correction_filed', actorId: actor.id, role: actor.role, field });
    return view(id, actor.role);
  }

  function resolveCorrection(id, correctionId, { accepted, note }, actor) {
    if (actor.role !== ROLES.REVIEWER) throw new DoorstepError('forbidden', 'Only a reviewer can resolve a correction');
    const rec = getCase(id);
    const c = rec.corrections.find((x) => x.id === correctionId);
    if (!c || c.status !== 'open') throw new DoorstepError('not_found', 'No open correction with that id');
    c.status = accepted ? 'accepted' : 'rejected';
    c.resolvedAt = iso(clock());
    c.resolutionNote = cleanText(note, config.maxFreeTextLength, 'note');
    appendAudit(rec, { type: 'correction_resolved', actorId: actor.id, role: actor.role, correctionId, accepted: !!accepted });
    return view(id, actor.role);
  }

  function fileAppeal(id, { grounds }, actor) {
    const rec = getCase(id);
    if (rec.state !== STATES.DECLINED) throw new DoorstepError('appeal_not_allowed', 'Only a declined request can be appealed');
    const text = cleanText(grounds, config.maxFreeTextLength, 'grounds');
    rec.appeals.push({ id: `a-${rec.appeals.length + 1}`, grounds: text, filedAt: iso(clock()), status: 'open' });
    return transition(id, STATES.APPEAL_OPEN, { actor, reasonCode: 'appeal_filed' });
  }

  /* ---------------- notifications ---------------- */

  function queueNotification(rec, state) {
    // Only the public reference and the state are sent: no name, address or contact.
    rec.outbox.push({ id: `n-${rec.outbox.length + 1}`, ref: rec.ref, state, status: 'pending', attempts: 0 });
  }

  /** Try to deliver pending notifications. A failing notifier never blocks the case. */
  async function flushNotifications(id) {
    const rec = getCase(id);
    let sent = 0;
    let failed = 0;
    for (const n of rec.outbox) {
      if (n.status === 'sent') continue;
      n.attempts += 1;
      try {
        if (!notifier) throw new Error('notifier_unavailable');
        await notifier({ ref: n.ref, state: n.state, language: rec.applicant.language });
        n.status = 'sent';
        sent += 1;
      } catch {
        n.status = n.attempts >= 5 ? 'gave_up_use_counter_or_phone' : 'pending';
        failed += 1;
      }
    }
    return { sent, failed };
  }

  /* ---------------- offline / counter-assisted batches ---------------- */

  /**
   * Apply operations captured offline. Each op carries a client `opId`, so
   * re-sending a batch is safe. Invalid ops are reported, never dropped silently.
   * `capturedAt` is stored as provenance; ordering follows `clientSeq`.
   */
  function applyOfflineBatch(ops, actor) {
    const results = [];
    const sorted = [...ops].sort((a, b) => (a.clientSeq ?? 0) - (b.clientSeq ?? 0));
    for (const op of sorted) {
      if (!op?.opId || !ID_RE.test(String(op.opId))) {
        results.push({ opId: op?.opId ?? null, status: 'rejected', code: 'invalid_op_id' });
        continue;
      }
      if (seenOps.has(op.opId)) {
        results.push({ opId: op.opId, status: 'duplicate', caseId: seenOps.get(op.opId) });
        continue;
      }
      try {
        let caseId;
        if (op.kind === 'submit') {
          const v = submitRequest({ ...op.payload, channel: op.payload?.channel || 'counter' }, actor);
          caseId = v.id;
          appendAudit(getCase(caseId), { type: 'offline_capture', actorId: actor.id, role: actor.role, capturedAt: op.capturedAt ? iso(parseTime(op.capturedAt) ?? 0) : null, opId: op.opId });
        } else if (op.kind === 'cancel') {
          transition(op.caseId, STATES.CANCELLED, { actor, reasonCode: 'cancelled_offline' });
          caseId = op.caseId;
        } else if (op.kind === 'correction') {
          fileCorrection(op.caseId, op.payload, actor);
          caseId = op.caseId;
        } else {
          throw new DoorstepError('unknown_op', 'Unsupported offline operation');
        }
        seenOps.set(op.opId, caseId);
        results.push({ opId: op.opId, status: 'applied', caseId });
      } catch (err) {
        results.push({ opId: op.opId, status: 'rejected', code: err.code || 'error', message: err.message });
      }
    }
    return results;
  }

  /* ---------------- retention ---------------- */

  function retentionDue(atMs = clock()) {
    const due = [];
    for (const rec of cases.values()) {
      if (rec.state === STATES.CLOSED && parseTime(rec.closedAt) + config.retentionDaysAfterClose * DAY <= atMs) due.push(rec.id);
    }
    return due.sort();
  }

  /** Remove personal data but keep the audit skeleton (state counts and hashes). */
  function purgeDue(atMs = clock()) {
    const ids = retentionDue(atMs);
    for (const id of ids) {
      const rec = cases.get(id);
      rec.applicant = { ageBand: rec.applicant.ageBand, redacted: true };
      rec.note = '';
      rec.corrections = rec.corrections.map((c) => ({ id: c.id, field: c.field, status: c.status }));
      rec.appeals = rec.appeals.map((a) => ({ id: a.id, status: a.status }));
      rec.purgedAt = iso(atMs);
      appendAudit(rec, { type: 'retention_purge', actorId: 'retention', role: ROLES.SYSTEM });
    }
    return ids;
  }

  function withdrawConsent(id, actor) {
    const rec = getCase(id);
    rec.consent.withdrawnAt = iso(clock());
    appendAudit(rec, { type: 'consent_withdrawn', actorId: actor.id, role: actor.role });
    if (TRANSITIONS[rec.state]?.cancelled?.includes(actor.role)) return transition(id, STATES.CANCELLED, { actor, reasonCode: 'consent_withdrawn' });
    return view(id, actor.role);
  }

  /* ---------------- views (role-based projections) ---------------- */

  const ROLE_FIELDS = {
    [ROLES.COUNTER_STAFF]: ['id', 'ref', 'state', 'serviceType', 'channel', 'createdAt', 'updatedAt', 'consent', 'applicant', 'appointment', 'eligibility', 'flags', 'corrections', 'appeals'],
    [ROLES.FIELD_STAFF]: ['id', 'ref', 'state', 'serviceType', 'appointment', 'applicant', 'visit'],
    [ROLES.REVIEWER]: ['id', 'ref', 'state', 'serviceType', 'channel', 'createdAt', 'updatedAt', 'consent', 'applicant', 'note', 'appointment', 'visit', 'eligibility', 'flags', 'decisions', 'corrections', 'appeals', 'audit'],
    [ROLES.AUDITOR]: ['id', 'ref', 'state', 'serviceType', 'createdAt', 'updatedAt', 'eligibility', 'flags', 'visit', 'decisions', 'audit'],
    [ROLES.CITIZEN]: ['ref', 'state', 'serviceType', 'appointment', 'corrections', 'appeals'],
    [ROLES.SYSTEM]: ['id', 'ref', 'state', 'serviceType', 'eligibility', 'flags'],
  };

  function view(id, role) {
    const rec = getCase(id);
    const fields = ROLE_FIELDS[role];
    if (!fields) throw new DoorstepError('forbidden', 'Unknown role');
    const out = {};
    for (const f of fields) out[f] = JSON.parse(JSON.stringify(rec[f] ?? null));
    // The contact hash is only for duplicate detection; no role reads it.
    if (out.applicant) delete out.applicant.contactHash;
    if (out.applicant && (role === ROLES.FIELD_STAFF || role === ROLES.AUDITOR)) {
      // Field staff need to find the home, not read the contact hint or note.
      delete out.applicant.contactHint;
    }
    return out;
  }

  /**
   * Public, mobile-friendly status for the resident. Short strings, no identity,
   * a source citation for the procedure, and the non-digital alternative.
   */
  function statusView(ref, language = 'en') {
    const rec = [...cases.values()].find((c) => c.ref === ref);
    if (!rec) throw new DoorstepError('not_found', 'No request with that reference');
    const table = locales[language] && missingLocaleKeys(locales[language]).length === 0 ? locales[language] : locales.en;
    const [headline, next] = table[rec.state];
    return {
      ref: rec.ref,
      state: rec.state,
      language: table === locales.en ? 'en' : language,
      headline,
      nextStep: next,
      window: rec.appointment ? { start: rec.appointment.start, end: rec.appointment.end } : null,
      canAppeal: rec.state === STATES.DECLINED,
      canCancel: !!TRANSITIONS[rec.state]?.cancelled,
      nonDigitalOptions: nonDigitalOptions(),
      citations: ['workflow', 'eligibility', 'appeal'].map((k) => ({ id: sources[k].id, title: sources[k].title, url: sources[k].url, status: sources[k].status, lastVerified: sources[k].lastVerified })),
      updatedAt: rec.updatedAt,
    };
  }

  function nonDigitalOptions() {
    return [
      { channel: 'counter', text: 'Visit the municipal counter; staff will fill in the request with you.' },
      { channel: 'phone', text: 'Ask a family member or neighbour to call the helpline on your behalf, with your consent.' },
      { channel: 'paper', text: 'Use the paper form; counter staff will enter it and give you the reference.' },
    ];
  }

  function listIds() {
    return [...cases.keys()].sort();
  }

  return {
    config,
    evaluateEligibility,
    submitRequest,
    transition,
    validateWindow,
    scheduleVisit,
    signVisitEvent,
    recordVisit,
    fileCorrection,
    resolveCorrection,
    fileAppeal,
    flushNotifications,
    applyOfflineBatch,
    retentionDue,
    purgeDue,
    withdrawConsent,
    priorityOf,
    rankForScheduling,
    view,
    statusView,
    nonDigitalOptions,
    listIds,
    getRaw: (id) => JSON.parse(JSON.stringify(getCase(id))),
  };
}

function round3(n) {
  return Math.round(n * 1000) / 1000;
}

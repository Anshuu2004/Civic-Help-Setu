/**
 * Relief distribution duplicate-claim review with appeal safeguards (#2817).
 *
 * A pure, dependency-free, in-memory engine that spots POSSIBLE duplicate relief
 * claims from non-sensitive, program-issued case references and routes them to
 * people. It is built so that a flag can never stop relief by itself:
 *
 *  - matching uses opaque references only (claimant ref, household ref, program,
 *    event, relief type). Names, phone, identity and bank numbers, biometrics and
 *    addresses are rejected, and reference strings that look like such numbers
 *    are refused;
 *  - deterministic eligibility returns only `eligible` or `needs_human_review`;
 *  - while a claim is flagged, proposed, noticed or under appeal, distribution
 *    stays ALLOWED (provisional, with an in-person check at the counter);
 *  - a hold needs a reviewer's proposal, a different senior reviewer's approval,
 *    a written notice, a response window with an appeal route, and then it can
 *    only start if nothing is pending. Holds expire automatically (fail open);
 *  - an appeal is decided by a third person who took no part in the hold;
 *  - registry or network failure never blocks distribution;
 *  - third-party tips are pseudonymous, never create a hold, and only prompt a
 *    human look.
 *
 * No storage, network or UI lives here. Programs, windows and official-source
 * references are configuration; shipped values are placeholders.
 */

export const SCHEMA_VERSION = 1;

export const STATES = Object.freeze({
  SUBMITTED: 'submitted',
  CLEARED: 'cleared',
  REVIEW_PENDING: 'review_pending',
  HOLD_PROPOSED: 'hold_proposed',
  HOLD_NOTICE_SENT: 'hold_notice_sent',
  HOLD_EFFECTIVE: 'hold_effective',
  APPEAL_OPEN: 'appeal_open',
  RELEASED: 'released',
  CLOSED: 'closed',
});

export const ROLES = Object.freeze({
  SYSTEM: 'system',
  CLAIMANT: 'claimant',
  COUNTER_STAFF: 'counter_staff',
  REVIEWER: 'reviewer',
  SENIOR_REVIEWER: 'senior_reviewer',
  APPEAL_REVIEWER: 'appeal_reviewer',
  AUDITOR: 'auditor',
});

export const TRANSITIONS = Object.freeze({
  submitted: { cleared: ['system', 'reviewer'], review_pending: ['system', 'counter_staff'] },
  review_pending: { cleared: ['reviewer', 'senior_reviewer'], hold_proposed: ['reviewer'] },
  hold_proposed: { hold_notice_sent: ['senior_reviewer'], cleared: ['senior_reviewer'] },
  hold_notice_sent: { hold_effective: ['system'], appeal_open: ['claimant', 'counter_staff'], cleared: ['senior_reviewer'] },
  hold_effective: { released: ['system', 'senior_reviewer'], appeal_open: ['claimant', 'counter_staff'] },
  appeal_open: { released: ['appeal_reviewer'], hold_effective: ['appeal_reviewer'] },
  cleared: { closed: ['system', 'reviewer'], review_pending: ['system', 'reviewer'] },
  released: { closed: ['system', 'reviewer'] },
  closed: {},
});

export const CHANNELS = Object.freeze(['counter', 'field_camp', 'helpline', 'online', 'proxy']);
export const MATCH_RULES = Object.freeze({
  same_household: { weight: 0.9, text: 'Another claim for the same household reference, program, event and relief type.' },
  same_claimant_other_household: { weight: 0.6, text: 'The same claimant reference appears under a different household reference for the same program, event and relief type.' },
});

export const FORBIDDEN_FIELDS = Object.freeze([
  'name', 'fullname', 'claimantname', 'phone', 'mobile', 'email', 'address', 'aadhaar', 'aadhar', 'pan', 'dob', 'bank', 'bankaccount', 'account', 'accountnumber', 'ifsc', 'upi',
  'fingerprint', 'iris', 'face', 'faceimage', 'photo', 'image', 'biometric', 'selfie', 'caste', 'religion', 'rawdocument', 'documentimage', 'gps', 'deviceid', 'ip',
]);

export const DEFAULT_CONFIG = Object.freeze({
  // Placeholder program rules. Deployers replace them from the official relief order.
  programs: {},
  responseWindowHours: 72,
  holdMaxDays: 14,
  maxFreeTextLength: 280,
  minReportCount: 5,
  disparityRatio: 2,
  disparityMinClaims: 20,
  retentionDaysAfterClose: 365,
  secretMinLength: 8,
  maxBatch: 500,
});

export const DEFAULT_SOURCES = Object.freeze({
  workflow: { id: 'workflow', title: 'Local relief claim review procedure (placeholder)', url: null, status: 'unverified-placeholder', lastVerified: '2026-12-08' },
  eligibility: { id: 'eligibility', title: 'Relief order eligibility rules for the program (placeholder)', url: null, status: 'unverified-placeholder', lastVerified: '2026-12-08' },
  appeal: { id: 'appeal', title: 'Local appeal and correction route (placeholder)', url: null, status: 'unverified-placeholder', lastVerified: '2026-12-08' },
});

export class ReliefReviewError extends Error {
  constructor(code, message, details) {
    super(message);
    this.name = 'ReliefReviewError';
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
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const REF_RE = /^[A-Za-z0-9_-]{6,64}$/;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const TAG_RE = /[<>]/;
const LONG_DIGITS_RE = /\d[\d\s-]{9,}\d/;
const HOUR = 3600000;
const DAY = 86400000;

function hasControlChars(text) {
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    if ((c < 32 && c !== 9 && c !== 10 && c !== 13) || c === 127) return true;
  }
  return false;
}

const normaliseKey = (key) => String(key).toLowerCase().replace(/[^a-z0-9]/g, '');

export function findForbiddenFields(value, path = '', found = [], depth = 0) {
  if (value === null || typeof value !== 'object' || depth > 6) return found;
  for (const key of Object.keys(value)) {
    const here = path ? `${path}.${key}` : key;
    if (FORBIDDEN_FIELDS.includes(normaliseKey(key))) found.push(here);
    findForbiddenFields(value[key], here, found, depth + 1);
  }
  return found;
}

/** An opaque reference must not be, or contain, a phone, bank or national identity number. */
export function checkOpaqueRef(value, field) {
  if (typeof value !== 'string' || !REF_RE.test(value)) throw new ReliefReviewError('invalid_ref', `${field} must be an opaque reference of 6 to 64 letters, digits, - or _`);
  const digits = value.replace(/\D/g, '');
  if (/^\d+$/.test(value) && digits.length >= 9) throw new ReliefReviewError('sensitive_ref', `${field} looks like a phone, bank or identity number; use the program-issued opaque reference`);
  return value;
}

export function cleanText(text, max, field = 'text') {
  if (text === undefined || text === null || text === '') return '';
  if (typeof text !== 'string') throw new ReliefReviewError('invalid_text', `${field} must be a string`);
  const t = text.trim();
  if (t.length > max) throw new ReliefReviewError('text_too_long', `${field} is longer than ${max} characters`);
  if (hasControlChars(t) || TAG_RE.test(t)) throw new ReliefReviewError('unsafe_text', `${field} contains markup or control characters`);
  if (LONG_DIGITS_RE.test(t)) throw new ReliefReviewError('sensitive_number', `${field} appears to contain a phone, bank or identity number`);
  return t;
}

const parseTime = (value) => {
  const t = typeof value === 'number' ? value : Date.parse(value);
  return Number.isFinite(t) ? t : null;
};
const round3 = (n) => Math.round(n * 1000) / 1000;

export const STATUS_MESSAGES = Object.freeze({
  en: {
    submitted: ['Claim received', 'We are checking your claim. Relief is not delayed by this check.'],
    cleared: ['Claim cleared', 'Your claim is cleared for distribution.'],
    review_pending: ['Being checked by a person', 'A staff member is checking your claim. You can still collect relief; staff may ask to see you in person.'],
    hold_proposed: ['Under senior review', 'A senior reviewer is looking at this. You can still collect relief while this is pending.'],
    hold_notice_sent: ['Notice sent to you', 'You have time to reply or appeal. You can still collect relief until a hold starts.'],
    hold_effective: ['Distribution paused', 'Distribution is paused for a short time. You can appeal now or visit the counter. The pause ends automatically.'],
    appeal_open: ['Appeal being reviewed', 'A different reviewer is looking at your appeal.'],
    released: ['Released', 'Any pause has ended. You can collect relief.'],
    closed: ['Closed', 'This claim is closed.'],
  },
  'x-pseudo': Object.fromEntries(Object.values(STATES).map((s) => [s, [`[!! ${s} !!]`, `[!! ${s} next !!]`]])),
});

export function missingLocaleKeys(table) {
  return Object.values(STATES).filter((s) => !Array.isArray(table?.[s]) || table[s].length !== 2 || table[s].some((v) => typeof v !== 'string' || !v));
}

/* ------------------------------------------------------------------ */
/* Factory                                                             */
/* ------------------------------------------------------------------ */

/**
 * @param {object} options
 * @param {() => number} [options.now]
 * @param {string} options.salt                 >= 16 chars, for secrets and tipster tokens
 * @param {object} [options.config]             programs: { [programId]: { eventId -> { reliefTypes, wardCells, claimFrom, claimTo } } }
 * @param {(claimantRef: string) => ({valid: boolean}|Promise)} [options.lookupRegistry]
 * @param {(msg: object) => (void|Promise<void>)} [options.notify]
 */
export function createReliefReviewService(options = {}) {
  const config = { ...DEFAULT_CONFIG, ...(options.config || {}) };
  const sources = { ...DEFAULT_SOURCES, ...(options.sources || {}) };
  const clock = typeof options.now === 'function' ? options.now : () => Date.now();
  const salt = typeof options.salt === 'string' && options.salt.length >= 16 ? options.salt : null;
  const locales = { ...STATUS_MESSAGES, ...(options.locales || {}) };
  const notifier = typeof options.notify === 'function' ? options.notify : null;
  const lookupRegistry = typeof options.lookupRegistry === 'function' ? options.lookupRegistry : null;

  const claims = new Map();
  const seenOps = new Map();
  let counter = 0;
  const iso = (ms) => new Date(ms).toISOString();
  const token = (id) => `ut-${hmacSha256Hex(salt, `user|${id}`).slice(0, 10)}`;
  const secretHash = (ref, secret) => sha256Hex(`${salt}|${ref}|${secret}`);

  function getClaim(id) {
    const c = claims.get(id);
    if (!c) throw new ReliefReviewError('not_found', 'No such claim');
    return c;
  }

  function appendAudit(rec, body) {
    const prev = rec.audit.length ? rec.audit[rec.audit.length - 1].hash : GENESIS;
    rec.audit.push(chainEvent(prev, { seq: rec.audit.length, at: iso(clock()), ...body }));
  }

  /* ---------------- deterministic eligibility ---------------- */

  /** Only `eligible` or `needs_human_review`; no rule can reject a claim. */
  function evaluateEligibility(claim) {
    const reasons = [];
    let ok = true;
    const program = config.programs[claim.programId];
    const event = program?.[claim.eventId];
    if (!event) { ok = false; reasons.push({ code: 'program_not_configured', text: 'The program or event is not configured here; a person must check.', source: 'eligibility' }); }
    else {
      if (!event.reliefTypes.includes(claim.reliefType)) { ok = false; reasons.push({ code: 'relief_type_not_listed', text: 'This relief type is not listed for the event; a person must check.', source: 'eligibility' }); }
      else reasons.push({ code: 'relief_type_ok', text: 'Relief type is listed for the event.', source: 'eligibility' });
      if (Array.isArray(event.wardCells) && !event.wardCells.includes(claim.wardCell)) { ok = false; reasons.push({ code: 'ward_not_listed', text: 'The ward is not on the affected list; a person must check.', source: 'eligibility' }); }
      const t = parseTime(claim.requestedAt);
      if (t === null || t < parseTime(event.claimFrom) || t > parseTime(event.claimTo)) { ok = false; reasons.push({ code: 'outside_claim_window', text: 'The claim time is outside the configured claim window; a person must check.', source: 'eligibility' }); }
      else reasons.push({ code: 'inside_claim_window', text: 'The claim time is inside the claim window.', source: 'eligibility' });
    }
    return { outcome: ok ? 'eligible' : 'needs_human_review', reasons, confidence: 1, method: 'deterministic_rules', advisory: true };
  }

  /* ---------------- duplicate detection ---------------- */

  function findMatches(candidate) {
    const out = [];
    for (const c of claims.values()) {
      if (c.id === candidate.id || c.state === STATES.CLOSED) continue;
      if (c.programId !== candidate.programId || c.eventId !== candidate.eventId || c.reliefType !== candidate.reliefType) continue;
      if (candidate.clearedAgainst?.includes(c.id) || c.clearedAgainst?.includes(candidate.id)) continue;
      const rules = [];
      if (c.householdRef && c.householdRef === candidate.householdRef) rules.push('same_household');
      else if (c.claimantRef && c.claimantRef === candidate.claimantRef) rules.push('same_claimant_other_household');
      if (!rules.length) continue;
      const confidence = round3(Math.max(...rules.map((r) => MATCH_RULES[r].weight)));
      out.push({ claimId: c.id, claimRef: c.ref, rules, confidence, explanation: rules.map((r) => MATCH_RULES[r].text).join(' '), earlierClaim: parseTime(c.createdAt) <= parseTime(candidate.createdAt) });
    }
    return out.sort((a, b) => b.confidence - a.confidence || a.claimId.localeCompare(b.claimId));
  }

  /* ---------------- intake ---------------- */

  async function lookup(claimantRef) {
    if (!lookupRegistry) return { checked: false, reason: 'no_registry_configured' };
    try {
      const r = await lookupRegistry(claimantRef);
      return { checked: true, valid: r?.valid === true };
    } catch {
      return { checked: false, reason: 'registry_unavailable' };
    }
  }

  function submitClaim(input, actor = { id: 'anonymous', role: ROLES.CLAIMANT }, registryResult = null) {
    if (!input || typeof input !== 'object') throw new ReliefReviewError('invalid_input', 'Claim must be an object');
    const forbidden = findForbiddenFields(input);
    if (forbidden.length) throw new ReliefReviewError('forbidden_field', 'Names, contact, identity, bank, biometric and address fields are not accepted', { fields: forbidden });
    if (!salt) throw new ReliefReviewError('no_salt', 'A salt of at least 16 characters is required');
    const claimantRef = checkOpaqueRef(input.claimantRef, 'claimantRef');
    const householdRef = input.householdRef === undefined ? null : checkOpaqueRef(input.householdRef, 'householdRef');
    if (!ID_RE.test(String(input.programId))) throw new ReliefReviewError('invalid_program', 'programId must be a short id');
    if (!ID_RE.test(String(input.eventId))) throw new ReliefReviewError('invalid_event', 'eventId must be a short id');
    if (!ID_RE.test(String(input.reliefType))) throw new ReliefReviewError('invalid_relief_type', 'reliefType must be a short id');
    if (input.wardCell !== undefined && !ID_RE.test(String(input.wardCell))) throw new ReliefReviewError('invalid_ward', 'wardCell must be a short id');
    const channel = input.channel || 'counter';
    if (!CHANNELS.includes(channel)) throw new ReliefReviewError('invalid_channel', 'Unknown channel');
    const requestedMs = parseTime(input.requestedAt);
    if (requestedMs === null) throw new ReliefReviewError('invalid_time', 'requestedAt must be a valid time');
    const nowMs = clock();
    if (requestedMs > nowMs + 5 * 60000) throw new ReliefReviewError('future_time', 'requestedAt is in the future');
    const secret = input.followUpSecret;
    if (secret !== undefined && (typeof secret !== 'string' || secret.length < config.secretMinLength || secret.length > 64)) throw new ReliefReviewError('weak_secret', `followUpSecret must be ${config.secretMinLength} to 64 characters`);
    const evidenceRefs = Array.isArray(input.evidenceRefs) ? input.evidenceRefs.slice(0, 5).map((r) => checkOpaqueRef(r, 'evidenceRefs')) : [];
    counter += 1;
    const id = `rc-${String(counter).padStart(6, '0')}`;
    const ref = `RDC-${sha256Hex(`ref|${id}|${salt}`).slice(0, 8).toUpperCase()}`;
    const trackingSecret = secret === undefined ? sha256Hex(`secret|${id}|${salt}`).slice(0, 10) : secret;
    const rec = {
      id, ref, schemaVersion: SCHEMA_VERSION, state: STATES.SUBMITTED,
      programId: input.programId, eventId: input.eventId, reliefType: input.reliefType, wardCell: input.wardCell || null, channel,
      claimantRef, householdRef, evidenceRefs,
      requestedAt: iso(requestedMs), createdAt: iso(nowMs), updatedAt: iso(nowMs),
      secretHash: secretHash(ref, trackingSecret), language: /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(input.language || '') ? input.language : 'en',
      eligibility: null, matches: [], flags: [], tips: [], clearedAgainst: [],
      registry: registryResult || { checked: false, reason: 'not_checked' },
      hold: null, appeals: [], corrections: [], decisions: [], outbox: [], audit: [],
    };
    rec.eligibility = evaluateEligibility({ ...input, requestedAt: requestedMs });
    rec.matches = findMatches(rec);
    if (rec.matches.length) rec.flags.push({ code: 'possible_duplicate', advisory: true });
    if (rec.registry.checked === false && rec.registry.reason === 'registry_unavailable') rec.flags.push({ code: 'registry_unavailable', advisory: true });
    if (rec.registry.checked && rec.registry.valid === false) rec.flags.push({ code: 'registry_no_match', advisory: true });
    claims.set(id, rec);
    appendAudit(rec, { type: 'submitted', actorId: actor.id, role: actor.role, channel, eligibility: rec.eligibility.outcome, matches: rec.matches.map((m) => m.claimId), flags: rec.flags.map((f) => f.code), provenance: { source: channel, schemaVersion: SCHEMA_VERSION, evidenceCount: evidenceRefs.length } });
    queueNotification(rec, STATES.SUBMITTED);
    const clean = rec.eligibility.outcome === 'eligible' && rec.flags.length === 0;
    transition(id, clean ? STATES.CLEARED : STATES.REVIEW_PENDING, { actor: { id: 'rules', role: ROLES.SYSTEM }, reasonCode: clean ? 'rules_clear' : 'routed_to_human' });
    return { ref, followUpSecret: trackingSecret, state: rec.state, distribution: distributionDecision(id) };
  }

  /** Async wrapper that consults the registry first; a failing registry never blocks. */
  async function submitClaimWithRegistry(input, actor) {
    const r = await lookup(input?.claimantRef);
    return submitClaim(input, actor, r);
  }

  /* ---------------- distribution decision ---------------- */

  /**
   * Whether relief may be handed over. It is `allowed: true` in EVERY state except
   * an effective, unexpired hold. Pending review is provisional and may ask for an
   * in-person check at the counter; it is never a reason to refuse.
   */
  function distributionDecision(id, atMs = clock()) {
    const c = getClaim(id);
    if (c.state === STATES.HOLD_EFFECTIVE && c.hold && atMs < parseTime(c.hold.expiresAt)) {
      return { allowed: false, provisional: false, reason: 'hold_in_effect', until: c.hold.expiresAt, appealAvailable: true, counterAlternative: 'Visit the counter; a senior reviewer can release the hold.' };
    }
    const provisional = [STATES.REVIEW_PENDING, STATES.HOLD_PROPOSED, STATES.HOLD_NOTICE_SENT, STATES.APPEAL_OPEN].includes(c.state);
    return { allowed: true, provisional, requiresInPersonCheck: provisional, reason: provisional ? 'review_pending_distribution_continues' : 'clear' };
  }

  /* ---------------- transitions ---------------- */

  function transition(id, to, { actor, reasonCode, reason = '', details = {} } = {}) {
    const rec = getClaim(id);
    if (!actor || !actor.role || !actor.id) throw new ReliefReviewError('actor_required', 'An actor with id and role is required');
    const from = rec.state;
    const allowed = TRANSITIONS[from]?.[to];
    if (!allowed) throw new ReliefReviewError('invalid_transition', `Cannot move from ${from} to ${to}`);
    if (!allowed.includes(actor.role)) throw new ReliefReviewError('forbidden', `Role ${actor.role} may not move ${from} to ${to}`);
    const nowMs = clock();
    if (to === STATES.CLEARED && actor.role !== ROLES.SYSTEM) {
      const text = cleanText(reason, config.maxFreeTextLength, 'reason');
      if (!reasonCode || !text) throw new ReliefReviewError('reason_required', 'Clearing a flagged claim needs a reason code and a plain reason');
      for (const m of rec.matches) { rec.clearedAgainst.push(m.claimId); const other = claims.get(m.claimId); if (other) other.clearedAgainst.push(rec.id); }
      rec.decisions.push({ kind: 'cleared', byId: token(actor.id), at: iso(nowMs), reasonCode });
    }
    if (to === STATES.HOLD_PROPOSED) {
      const text = cleanText(reason, config.maxFreeTextLength, 'reason');
      if (!reasonCode || !text) throw new ReliefReviewError('reason_required', 'A hold proposal needs a reason code and a plain reason');
      if (!rec.matches.length) throw new ReliefReviewError('no_basis', 'A hold needs a recorded duplicate match as its basis');
      if (!details.duplicateOf || !rec.matches.some((m) => m.claimId === details.duplicateOf)) throw new ReliefReviewError('basis_required', 'duplicateOf must be one of the matched claims');
      rec.hold = { duplicateOf: details.duplicateOf, proposedById: token(actor.id), proposedAt: iso(nowMs), reasonCode, reason: text, approvedById: null, noticeAt: null, windowEndsAt: null, effectiveAt: null, expiresAt: null };
      rec.decisions.push({ kind: 'hold_proposed', byId: rec.hold.proposedById, at: iso(nowMs), reasonCode });
    }
    if (to === STATES.HOLD_NOTICE_SENT) {
      if (token(actor.id) === rec.hold.proposedById) throw new ReliefReviewError('four_eyes', 'A hold must be approved by a different person than the proposer');
      rec.hold.approvedById = token(actor.id);
      rec.hold.noticeAt = iso(nowMs);
      rec.hold.windowEndsAt = iso(nowMs + config.responseWindowHours * HOUR);
      rec.decisions.push({ kind: 'hold_approved_notice_sent', byId: rec.hold.approvedById, at: iso(nowMs), appealRouteShown: true, nonDigitalAlternativeShown: true });
      rec.noticeText = 'This claim may be a duplicate. You can reply, correct it or appeal within the response window, and you can still collect relief until a hold starts. Counter staff can help for free.';
    }
    if (to === STATES.HOLD_EFFECTIVE) {
      if (from === STATES.HOLD_NOTICE_SENT) {
        if (nowMs < parseTime(rec.hold.windowEndsAt)) throw new ReliefReviewError('window_open', 'The response window has not ended');
        if (rec.corrections.some((c) => c.status === 'open')) throw new ReliefReviewError('correction_pending', 'An open correction must be reviewed first');
        rec.hold.effectiveAt = iso(nowMs);
        rec.hold.expiresAt = iso(nowMs + config.holdMaxDays * DAY);
      } else if (from === STATES.APPEAL_OPEN) {
        const a = rec.appeals[rec.appeals.length - 1];
        if (!reasonCode || !cleanText(reason, config.maxFreeTextLength, 'reason')) throw new ReliefReviewError('reason_required', 'Upholding a hold on appeal needs a reason');
        if ([rec.hold.proposedById, rec.hold.approvedById].includes(token(actor.id))) throw new ReliefReviewError('four_eyes', 'An appeal must be decided by someone who took no part in the hold');
        a.status = 'upheld'; a.decidedById = token(actor.id); a.decidedAt = iso(nowMs);
        if (!rec.hold.effectiveAt) { rec.hold.effectiveAt = iso(nowMs); rec.hold.expiresAt = iso(nowMs + config.holdMaxDays * DAY); }
      }
    }
    if (to === STATES.RELEASED) {
      if (from === STATES.APPEAL_OPEN) {
        if ([rec.hold.proposedById, rec.hold.approvedById].includes(token(actor.id))) throw new ReliefReviewError('four_eyes', 'An appeal must be decided by someone who took no part in the hold');
        const a = rec.appeals[rec.appeals.length - 1];
        a.status = 'overturned'; a.decidedById = token(actor.id); a.decidedAt = iso(nowMs);
      }
      rec.hold.releasedAt = iso(nowMs);
    }
    if (to === STATES.APPEAL_OPEN && ![STATES.HOLD_NOTICE_SENT, STATES.HOLD_EFFECTIVE].includes(from)) throw new ReliefReviewError('invalid_transition', 'Appeal is only possible against a proposed or active hold');
    if (to === STATES.CLOSED) rec.closedAt = iso(nowMs);
    rec.state = to;
    rec.updatedAt = iso(nowMs);
    appendAudit(rec, { type: 'transition', from, to, actorId: actor.id === 'rules' ? 'rules' : token(actor.id), role: actor.role, reasonCode: reasonCode || null });
    queueNotification(rec, to);
    return view(id, actor.role);
  }

  /** Start holds whose response window ended with nothing pending. Idempotent. */
  function activateDueHolds(atMs = clock()) {
    const started = [];
    for (const c of claims.values()) {
      if (c.state !== STATES.HOLD_NOTICE_SENT || atMs < parseTime(c.hold.windowEndsAt)) continue;
      if (c.corrections.some((x) => x.status === 'open')) continue;
      transition(c.id, STATES.HOLD_EFFECTIVE, { actor: { id: 'rules', role: ROLES.SYSTEM }, reasonCode: 'window_elapsed' });
      started.push(c.id);
    }
    return started.sort();
  }

  /** Fail-open: every hold lapses on its own at `expiresAt`. */
  function expireHolds(atMs = clock()) {
    const released = [];
    for (const c of claims.values()) {
      if (c.state === STATES.HOLD_EFFECTIVE && atMs >= parseTime(c.hold.expiresAt)) {
        transition(c.id, STATES.RELEASED, { actor: { id: 'rules', role: ROLES.SYSTEM }, reasonCode: 'hold_expired' });
        released.push(c.id);
      }
    }
    return released.sort();
  }

  /* ---------------- claimant access, correction, appeal ---------------- */

  function authenticate(ref, secret) {
    const rec = [...claims.values()].find((c) => c.ref === ref);
    const expected = rec ? rec.secretHash : '0'.repeat(64);
    const given = secret ? secretHash(ref, secret) : '1'.repeat(64);
    if (!rec || !safeEqual(expected, given)) throw new ReliefReviewError('not_found', 'No claim matches that reference and code');
    return rec;
  }

  function fileCorrection(ref, secret, { explanation, evidenceRef }) {
    const rec = authenticate(ref, secret);
    const text = cleanText(explanation, config.maxFreeTextLength, 'explanation');
    if (!text) throw new ReliefReviewError('reason_required', 'Please say what is different, for example a different household');
    const e = evidenceRef === undefined ? null : checkOpaqueRef(evidenceRef, 'evidenceRef');
    rec.corrections.push({ id: `c-${rec.corrections.length + 1}`, explanation: text, evidenceRef: e, filedAt: iso(clock()), status: 'open' });
    appendAudit(rec, { type: 'correction_filed', actorId: 'claimant', role: ROLES.CLAIMANT });
    return { ref: rec.ref, state: rec.state, openCorrections: rec.corrections.filter((c) => c.status === 'open').length };
  }

  function resolveCorrection(id, correctionId, { accepted, note }, actor) {
    if (![ROLES.REVIEWER, ROLES.SENIOR_REVIEWER].includes(actor?.role)) throw new ReliefReviewError('forbidden', 'Only a reviewer can resolve a correction');
    const rec = getClaim(id);
    const c = rec.corrections.find((x) => x.id === correctionId);
    if (!c || c.status !== 'open') throw new ReliefReviewError('not_found', 'No open correction with that id');
    c.status = accepted ? 'accepted' : 'rejected';
    c.resolutionNote = cleanText(note, config.maxFreeTextLength, 'note');
    c.resolvedAt = iso(clock());
    appendAudit(rec, { type: 'correction_resolved', actorId: token(actor.id), role: actor.role, accepted: !!accepted });
    return view(id, actor.role);
  }

  function fileAppeal(ref, secret, { grounds }) {
    const rec = authenticate(ref, secret);
    const text = cleanText(grounds, config.maxFreeTextLength, 'grounds');
    if (!text) throw new ReliefReviewError('reason_required', 'Please say why you are appealing');
    rec.appeals.push({ id: `a-${rec.appeals.length + 1}`, grounds: text, filedAt: iso(clock()), status: 'open' });
    return transition(rec.id, STATES.APPEAL_OPEN, { actor: { id: 'claimant', role: ROLES.CLAIMANT }, reasonCode: 'appeal_filed' });
  }

  /* ---------------- tips (third-party) ---------------- */

  /**
   * A tip adds a flag that prompts a human look. It never creates a hold, and the
   * tipster is stored only as a salted token that no view exposes.
   */
  function fileTip(claimRef, { note }, tipster) {
    const rec = [...claims.values()].find((c) => c.ref === claimRef);
    if (!rec) throw new ReliefReviewError('not_found', 'No such claim');
    if (!tipster || !ID_RE.test(String(tipster.id))) throw new ReliefReviewError('invalid_tipster', 'A tipster id is required');
    const text = cleanText(note, config.maxFreeTextLength, 'note');
    rec.tips.push({ id: `t-${rec.tips.length + 1}`, by: token(tipster.id), note: text, at: iso(clock()) });
    if (!rec.flags.some((f) => f.code === 'third_party_tip')) rec.flags.push({ code: 'third_party_tip', advisory: true, countsAsEvidence: false });
    appendAudit(rec, { type: 'tip_received', actorId: 'tipster', role: 'tipster' });
    if ([STATES.CLEARED].includes(rec.state)) transition(rec.id, STATES.REVIEW_PENDING, { actor: { id: 'rules', role: ROLES.SYSTEM }, reasonCode: 'tip_reopen' });
    return { ref: rec.ref, accepted: true };
  }

  /* ---------------- offline / counter batches ---------------- */

  function applyOfflineBatch(ops, actor) {
    if (!Array.isArray(ops)) throw new ReliefReviewError('invalid_input', 'ops must be a list');
    if (ops.length > config.maxBatch) throw new ReliefReviewError('batch_too_large', `At most ${config.maxBatch} operations per batch`);
    const results = [];
    const sorted = [...ops].sort((a, b) => (a?.clientSeq ?? 0) - (b?.clientSeq ?? 0));
    for (const op of sorted) {
      if (!op?.opId || !ID_RE.test(String(op.opId))) { results.push({ opId: op?.opId ?? null, status: 'rejected', code: 'invalid_op_id' }); continue; }
      if (seenOps.has(op.opId)) { results.push({ opId: op.opId, status: 'duplicate', ref: seenOps.get(op.opId) }); continue; }
      try {
        if (op.kind !== 'submit') throw new ReliefReviewError('unknown_op', 'Unsupported offline operation');
        const out = submitClaim({ ...op.payload, channel: op.payload?.channel || 'field_camp' }, actor, { checked: false, reason: 'offline_capture' });
        const rec = [...claims.values()].find((c) => c.ref === out.ref);
        appendAudit(rec, { type: 'offline_capture', actorId: token(actor.id), role: actor.role, capturedAt: parseTime(op.capturedAt) === null ? null : iso(parseTime(op.capturedAt)), opId: op.opId });
        seenOps.set(op.opId, out.ref);
        results.push({ opId: op.opId, status: 'applied', ref: out.ref, followUpSecret: out.followUpSecret, state: out.state });
      } catch (err) {
        results.push({ opId: op.opId, status: 'rejected', code: err.code || 'error', message: err.message });
      }
    }
    return results;
  }

  /* ---------------- monitoring for fairness ---------------- */

  /**
   * Aggregate review outcomes per ward and channel so reviewers can see whether
   * flags, holds or overturned appeals concentrate anywhere. Small groups are
   * hidden. A disparity note is advisory and prompts a process review, never a
   * decision about a person.
   */
  function fairnessReport() {
    const make = () => ({ claims: 0, flagged: 0, holdsProposed: 0, holdsEffective: 0, appeals: 0, overturned: 0 });
    const byWard = new Map();
    const byChannel = new Map();
    const total = make();
    for (const c of claims.values()) {
      const parts = [byWard.get(c.wardCell || 'unknown') || make(), byChannel.get(c.channel) || make(), total];
      byWard.set(c.wardCell || 'unknown', parts[0]);
      byChannel.set(c.channel, parts[1]);
      for (const p of parts) {
        p.claims += 1;
        if (c.matches.length) p.flagged += 1;
        if (c.hold) p.holdsProposed += 1;
        if (c.hold?.effectiveAt) p.holdsEffective += 1;
        p.appeals += c.appeals.length;
        p.overturned += c.appeals.filter((a) => a.status === 'overturned').length;
      }
    }
    const finish = (map) => [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([key, v]) => (v.claims < config.minReportCount
      ? { key, suppressed: true, note: `fewer than ${config.minReportCount} claims` }
      : { key, ...v, flagRate: round3(v.flagged / v.claims), overturnRate: v.appeals ? round3(v.overturned / v.appeals) : null }));
    const wards = finish(byWard);
    const overall = total.claims ? total.flagged / total.claims : 0;
    const notes = [];
    for (const w of wards) {
      if (!w.suppressed && w.claims >= config.disparityMinClaims && overall > 0 && w.flagRate > config.disparityRatio * overall) notes.push({ key: w.key, note: `Flag rate ${w.flagRate} is more than ${config.disparityRatio} times the overall rate ${round3(overall)}. Review the matching and field practices; this is not a finding about any person.`, advisory: true });
    }
    return { schemaVersion: SCHEMA_VERSION, overall: { ...total, flagRate: total.claims ? round3(overall) : null, overturnRate: total.appeals ? round3(total.overturned / total.appeals) : null }, wards, channels: finish(byChannel), disparityNotes: notes };
  }

  /* ---------------- notifications ---------------- */

  function queueNotification(rec, state) {
    // Reference, state and language only: no refs to a household, no match details.
    rec.outbox.push({ id: `n-${rec.outbox.length + 1}`, ref: rec.ref, state, status: 'pending', attempts: 0 });
  }

  async function flushNotifications(id) {
    const rec = getClaim(id);
    let sent = 0;
    let failed = 0;
    for (const n of rec.outbox) {
      if (n.status === 'sent' || n.status === 'gave_up_use_counter_or_phone') continue;
      n.attempts += 1;
      try {
        if (!notifier) throw new Error('notifier_unavailable');
        await notifier({ ref: n.ref, state: n.state, language: rec.language });
        n.status = 'sent';
        sent += 1;
      } catch {
        n.status = n.attempts >= 5 ? 'gave_up_use_counter_or_phone' : 'pending';
        failed += 1;
      }
    }
    return { sent, failed };
  }

  /* ---------------- retention ---------------- */

  function retentionDue(atMs = clock()) {
    return [...claims.values()].filter((c) => c.state === STATES.CLOSED && !c.purgedAt && parseTime(c.closedAt) + config.retentionDaysAfterClose * DAY <= atMs).map((c) => c.id).sort();
  }

  function purgeDue(atMs = clock()) {
    const ids = retentionDue(atMs);
    for (const id of ids) {
      const c = claims.get(id);
      c.claimantRef = null; c.householdRef = null; c.evidenceRefs = []; c.secretHash = null;
      c.tips = c.tips.map((t) => ({ id: t.id })); c.corrections = c.corrections.map((x) => ({ id: x.id, status: x.status }));
      c.appeals = c.appeals.map((a) => ({ id: a.id, status: a.status })); c.matches = c.matches.map((m) => ({ claimId: m.claimId, confidence: m.confidence }));
      c.purgedAt = iso(atMs);
      appendAudit(c, { type: 'retention_purge', actorId: 'retention', role: ROLES.SYSTEM });
    }
    return ids;
  }

  /* ---------------- views ---------------- */

  const ROLE_FIELDS = {
    [ROLES.COUNTER_STAFF]: ['id', 'ref', 'state', 'programId', 'eventId', 'reliefType', 'wardCell', 'channel', 'createdAt', 'updatedAt', 'eligibility', 'flags', 'corrections', 'appeals', 'hold'],
    [ROLES.REVIEWER]: ['id', 'ref', 'state', 'programId', 'eventId', 'reliefType', 'wardCell', 'channel', 'claimantRef', 'householdRef', 'evidenceRefs', 'createdAt', 'updatedAt', 'eligibility', 'matches', 'flags', 'registry', 'hold', 'decisions', 'corrections', 'appeals', 'audit'],
    [ROLES.SENIOR_REVIEWER]: ['id', 'ref', 'state', 'programId', 'eventId', 'reliefType', 'wardCell', 'channel', 'claimantRef', 'householdRef', 'evidenceRefs', 'createdAt', 'updatedAt', 'eligibility', 'matches', 'flags', 'registry', 'hold', 'decisions', 'corrections', 'appeals', 'audit'],
    [ROLES.APPEAL_REVIEWER]: ['id', 'ref', 'state', 'programId', 'eventId', 'reliefType', 'wardCell', 'matches', 'flags', 'hold', 'decisions', 'corrections', 'appeals'],
    [ROLES.AUDITOR]: ['id', 'ref', 'state', 'programId', 'eventId', 'wardCell', 'channel', 'createdAt', 'eligibility', 'flags', 'hold', 'decisions', 'audit'],
    [ROLES.SYSTEM]: ['id', 'ref', 'state', 'eligibility', 'flags', 'hold'],
    [ROLES.CLAIMANT]: ['ref', 'state'],
  };

  function view(id, role) {
    const rec = getClaim(id);
    const fields = ROLE_FIELDS[role];
    if (!fields) throw new ReliefReviewError('forbidden', 'Unknown role');
    const out = {};
    for (const f of fields) out[f] = JSON.parse(JSON.stringify(rec[f] ?? null));
    // Tipster tokens and tip text are never exposed in any view.
    return out;
  }

  function statusView(ref, secret, language = 'en') {
    const rec = authenticate(ref, secret);
    const table = locales[language] && missingLocaleKeys(locales[language]).length === 0 ? locales[language] : locales.en;
    const [headline, next] = table[rec.state];
    const d = distributionDecision(rec.id);
    return {
      ref: rec.ref, state: rec.state, language: table === locales.en ? 'en' : language, headline, nextStep: next,
      distribution: { allowed: d.allowed, provisional: d.provisional, until: d.until || null },
      responseWindowEndsAt: rec.hold?.windowEndsAt && rec.state === STATES.HOLD_NOTICE_SENT ? rec.hold.windowEndsAt : null,
      canAppeal: [STATES.HOLD_NOTICE_SENT, STATES.HOLD_EFFECTIVE].includes(rec.state),
      canCorrect: ![STATES.CLOSED].includes(rec.state),
      nonDigitalOptions: nonDigitalOptions(),
      citations: ['workflow', 'eligibility', 'appeal'].map((k) => ({ id: sources[k].id, title: sources[k].title, url: sources[k].url, status: sources[k].status, lastVerified: sources[k].lastVerified })),
      updatedAt: rec.updatedAt,
    };
  }

  function nonDigitalOptions() {
    return [
      { channel: 'counter', text: 'Visit the relief counter; staff will check your claim with you in person and can accept a correction or appeal.' },
      { channel: 'helpline', text: 'Call the relief helpline; staff will read back your reference and code.' },
      { channel: 'field_camp', text: 'Ask the field camp team to record your reply or appeal on paper.' },
    ];
  }

  return {
    config, evaluateEligibility, submitClaim, submitClaimWithRegistry, distributionDecision, transition, activateDueHolds, expireHolds,
    fileCorrection, resolveCorrection, fileAppeal, fileTip, applyOfflineBatch, fairnessReport, flushNotifications, retentionDue, purgeDue,
    view, statusView, nonDigitalOptions,
    listIds: () => [...claims.keys()].sort(),
    getRaw: (id) => JSON.parse(JSON.stringify(getClaim(id))),
  };
}

/**
 * Women-safety infrastructure reporting with privacy-safe evidence (#2814).
 *
 * A pure, dependency-free, in-memory engine for reporting INFRASTRUCTURE
 * problems that affect safety and access: lights that are out, dark stretches,
 * blocked or broken footpaths, missing ramps, overgrown sightlines.
 *
 * Hard rules built into the code, not only the docs:
 *  - infrastructure only: there is no field for a person, a suspect, a vehicle
 *    or a personal incident. Text that reads like a personal incident is NOT
 *    stored; the caller gets a redirect to the incident / emergency route;
 *  - no individual risk scoring, and no area "danger score": the trend map only
 *    counts OPEN INFRASTRUCTURE ISSUES per coarse cell, with small cells hidden;
 *  - reporter identity is protected: anonymous by default, only a salted hash of
 *    a follow-up secret is kept, status needs reference + secret;
 *  - evidence is photo metadata only (hash, capture time, a declaration that no
 *    people are visible); raw images never enter this module;
 *  - automation orders and routes work; only a person can mark a report not
 *    actionable, and the reporter can ask for review and correction.
 *
 * No storage, network or UI lives here. Official-source references and
 * department names are configuration; shipped values are placeholders.
 */

export const SCHEMA_VERSION = 1;

export const STATES = Object.freeze({
  RECEIVED: 'received',
  TRIAGE: 'triage',
  VERIFIED: 'verified',
  ASSIGNED: 'assigned',
  IN_PROGRESS: 'in_progress',
  RESOLVED: 'resolved',
  NOT_ACTIONABLE: 'not_actionable',
  REVIEW_REQUESTED: 'review_requested',
  MERGED: 'merged',
  CLOSED: 'closed',
});

export const ROLES = Object.freeze({
  SYSTEM: 'system',
  REPORTER: 'reporter',
  COUNTER_STAFF: 'counter_staff',
  TRIAGE_OFFICER: 'triage_officer',
  FIELD_CREW: 'field_crew',
  ANALYST: 'analyst',
  AUDITOR: 'auditor',
});

export const TRANSITIONS = Object.freeze({
  received: { triage: ['system', 'counter_staff'], verified: ['triage_officer'], merged: ['triage_officer'] },
  triage: { verified: ['triage_officer'], not_actionable: ['triage_officer'], merged: ['triage_officer'] },
  verified: { assigned: ['triage_officer', 'system'], merged: ['triage_officer'] },
  assigned: { in_progress: ['field_crew'], verified: ['triage_officer'] },
  in_progress: { resolved: ['field_crew', 'triage_officer'], assigned: ['triage_officer'] },
  resolved: { closed: ['triage_officer'], review_requested: ['reporter', 'counter_staff'] },
  not_actionable: { review_requested: ['reporter', 'counter_staff'], closed: ['triage_officer'] },
  review_requested: { verified: ['triage_officer'], closed: ['triage_officer'] },
  merged: { closed: ['triage_officer', 'system'] },
  closed: {},
});

/** Category -> default routing key and base tier. Department keys are placeholders. */
export const CATEGORIES = Object.freeze({
  street_light_out: { label: 'Street light not working', department: 'electrical', baseTier: 1 },
  dark_stretch: { label: 'Long dark stretch with no working lights', department: 'electrical', baseTier: 2 },
  underpass_lighting: { label: 'Underpass or subway lighting', department: 'electrical', baseTier: 2 },
  transit_stop_lighting: { label: 'Bus stop or station approach lighting', department: 'electrical', baseTier: 2 },
  damaged_footpath: { label: 'Damaged or missing footpath', department: 'roads', baseTier: 1 },
  blocked_path: { label: 'Footpath or crossing blocked', department: 'roads', baseTier: 1 },
  sightline_obstruction: { label: 'Overgrown plants blocking sightlines', department: 'parks', baseTier: 0 },
  accessibility_barrier: { label: 'Missing ramp, rail or tactile paving', department: 'accessibility_cell', baseTier: 1 },
});

export const CHANNELS = Object.freeze(['online', 'counter', 'phone', 'paper']);
export const TIER_NAMES = Object.freeze(['routine', 'soon', 'urgent']);

/** Fields that must never be stored. */
export const FORBIDDEN_FIELDS = Object.freeze([
  'name', 'fullname', 'phone', 'email', 'address', 'aadhaar', 'aadhar', 'dob', 'face', 'faceimage', 'selfie',
  'suspect', 'perpetrator', 'accused', 'victim', 'vehicle', 'vehiclenumber', 'licenseplate', 'platenumber',
  'photo', 'image', 'imagedata', 'rawimage', 'base64', 'riskscore', 'dangerscore', 'personrisk', 'gps', 'exactlocation', 'deviceid', 'ip', 'ipaddress',
]);

/** Words that mark a personal incident rather than an infrastructure fault. */
export const INCIDENT_TERMS = Object.freeze([
  'followed me', 'following me', 'stalk', 'harass', 'assault', 'attack', 'grope', 'molest', 'rape', 'abuse', 'threaten', 'chased', 'eve teas',
]);

export const DEFAULT_CONFIG = Object.freeze({
  siteCellDecimals: 3, // about 110 m
  trendCellDecimals: 2, // about 1.1 km
  trendMinReports: 3, // cells below this are hidden
  duplicateWindowDays: 45,
  maxEvidencePerReport: 4,
  evidenceMaxAgeDays: 14,
  maxFreeTextLength: 280,
  slaHours: { 0: 240, 1: 120, 2: 48 },
  retentionDaysAfterClose: 365,
  trackingSecretMinLength: 8,
  languages: ['en'],
});

export const DEFAULT_SOURCES = Object.freeze({
  workflow: { id: 'workflow', title: 'Local infrastructure complaint procedure (placeholder)', url: null, status: 'unverified-placeholder', lastVerified: '2026-12-08' },
  routing: { id: 'routing', title: 'Local department and ward routing table (placeholder)', url: null, status: 'unverified-placeholder', lastVerified: '2026-12-08' },
  review: { id: 'review', title: 'Local review and correction route (placeholder)', url: null, status: 'unverified-placeholder', lastVerified: '2026-12-08' },
});

export class SafetyReportError extends Error {
  constructor(code, message, details) {
    super(message);
    this.name = 'SafetyReportError';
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
/* Validation helpers                                                  */
/* ------------------------------------------------------------------ */

const LONG_DIGITS_RE = /\d[\d\s-]{9,}\d/;
const TAG_RE = /[<>]/;
const REF_RE = /^[A-Za-z0-9_-]{1,64}$/;
const HASH_RE = /^[0-9a-f]{64}$/;
const DAY = 86400000;
const HOUR = 3600000;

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

/** True when text reads like a personal incident rather than an infrastructure fault. */
export function looksLikePersonalIncident(text) {
  const t = String(text || '').toLowerCase();
  return INCIDENT_TERMS.some((term) => t.includes(term));
}

/**
 * Clean the description. Personal-incident wording is refused with a redirect
 * code and the text is never kept.
 */
export function cleanDescription(text, max) {
  if (text === undefined || text === null) return '';
  if (typeof text !== 'string') throw new SafetyReportError('invalid_text', 'description must be a string');
  const t = text.trim();
  if (t.length > max) throw new SafetyReportError('text_too_long', `description is longer than ${max} characters`);
  if (hasControlChars(t) || TAG_RE.test(t)) throw new SafetyReportError('unsafe_text', 'description contains markup or control characters');
  if (looksLikePersonalIncident(t)) {
    throw new SafetyReportError('incident_redirect', 'This form is for infrastructure problems only. For a personal incident, use the incident or emergency route; nothing you typed was saved.');
  }
  if (LONG_DIGITS_RE.test(t)) throw new SafetyReportError('sensitive_number', 'description appears to contain a phone, card or identity number; do not enter it');
  return t;
}

/** Round a coordinate pair into a coarse cell id. The exact point is never kept. */
export function cellOf(lat, lng, decimals) {
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    throw new SafetyReportError('invalid_location', 'lat and lng must be valid numbers');
  }
  const f = 10 ** decimals;
  const la = Math.round(lat * f);
  const ln = Math.round(lng * f);
  return { id: `${la}:${ln}`, la, ln };
}

/** Ids of the cell and its 8 neighbours. */
export function neighbourCellIds(cell) {
  const out = [];
  for (let a = -1; a <= 1; a += 1) for (let b = -1; b <= 1; b += 1) out.push(`${cell.la + a}:${cell.ln + b}`);
  return out;
}

const parseTime = (value) => {
  const t = typeof value === 'number' ? value : Date.parse(value);
  return Number.isFinite(t) ? t : null;
};

const round3 = (n) => Math.round(n * 1000) / 1000;

/* ------------------------------------------------------------------ */
/* Locale catalogue                                                    */
/* ------------------------------------------------------------------ */

export const STATUS_MESSAGES = Object.freeze({
  en: {
    received: ['Report received', 'Thank you. A staff member will check it. Keep your reference and code.'],
    triage: ['Being checked', 'A person is checking the location and details.'],
    verified: ['Confirmed as a fault', 'The fault is confirmed and will be sent to the right team.'],
    assigned: ['Sent to a repair team', 'A repair team has the job.'],
    in_progress: ['Repair under way', 'Work has started at the site.'],
    resolved: ['Marked as fixed', 'Please tell us if it is still a problem. You can ask for a review.'],
    not_actionable: ['Not taken up', 'A reviewer could not take this up. You can ask for a review or visit the counter.'],
    review_requested: ['Review requested', 'A reviewer will look at this again.'],
    merged: ['Joined with an earlier report', 'The same fault was already reported; both are handled together.'],
    closed: ['Closed', 'This report is closed.'],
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
 * @param {string} options.salt                    secret salt for follow-up secrets (>= 16 chars)
 * @param {object} [options.config]
 * @param {object} [options.sources]
 * @param {(cellId: string, category: string) => string} [options.lookupDepartment]  external routing lookup
 * @param {(msg: object) => (void|Promise<void>)} [options.notify]
 * @param {object} [options.locales]
 */
export function createSafetyReportService(options = {}) {
  const config = { ...DEFAULT_CONFIG, ...(options.config || {}) };
  config.slaHours = { ...DEFAULT_CONFIG.slaHours, ...((options.config || {}).slaHours || {}) };
  const sources = { ...DEFAULT_SOURCES, ...(options.sources || {}) };
  const clock = typeof options.now === 'function' ? options.now : () => Date.now();
  const salt = typeof options.salt === 'string' && options.salt.length >= 16 ? options.salt : null;
  const locales = { ...STATUS_MESSAGES, ...(options.locales || {}) };
  const notifier = typeof options.notify === 'function' ? options.notify : null;
  const lookupDepartment = typeof options.lookupDepartment === 'function' ? options.lookupDepartment : null;

  const reports = new Map();
  const seenOps = new Map();
  let counter = 0;

  const iso = (ms) => new Date(ms).toISOString();

  function getReport(id) {
    const r = reports.get(id);
    if (!r) throw new SafetyReportError('not_found', 'No such report');
    return r;
  }

  function appendAudit(rec, body) {
    const prev = rec.audit.length ? rec.audit[rec.audit.length - 1].hash : GENESIS;
    rec.audit.push(chainEvent(prev, { seq: rec.audit.length, at: iso(clock()), ...body }));
  }

  const secretHash = (ref, secret) => sha256Hex(`${salt}|${ref}|${secret}`);

  /* ---------------- evidence ---------------- */

  /**
   * Evidence is metadata about a photo of INFRASTRUCTURE. The raw image never
   * enters this module. A declaration that no people are visible is required.
   */
  function checkEvidence(items, receivedMs) {
    if (items === undefined) return [];
    if (!Array.isArray(items)) throw new SafetyReportError('invalid_evidence', 'evidence must be a list');
    if (items.length > config.maxEvidencePerReport) throw new SafetyReportError('too_much_evidence', `At most ${config.maxEvidencePerReport} evidence items are allowed`);
    return items.map((e, i) => {
      if (!e || typeof e !== 'object') throw new SafetyReportError('invalid_evidence', `evidence[${i}] must be an object`);
      if (e.kind !== 'infrastructure_photo') throw new SafetyReportError('invalid_evidence', 'Only infrastructure photos are accepted');
      if (e.noPeopleVisible !== true) throw new SafetyReportError('people_in_evidence', 'Evidence must be declared free of people, faces and vehicle plates');
      if (typeof e.contentHash !== 'string' || !HASH_RE.test(e.contentHash)) throw new SafetyReportError('invalid_evidence', 'contentHash must be a SHA-256 hex string');
      const captured = parseTime(e.capturedAt);
      const problems = [];
      if (captured === null) problems.push('capture_time_missing');
      else if (captured > receivedMs + 5 * 60000) problems.push('capture_time_in_future');
      else if (receivedMs - captured > config.evidenceMaxAgeDays * DAY) problems.push('evidence_stale');
      return { kind: e.kind, contentHash: e.contentHash, capturedAt: captured === null ? null : iso(captured), receivedAt: iso(receivedMs), source: e.source === 'counter_scan' ? 'counter_scan' : 'reporter_device', problems };
    });
  }

  /* ---------------- urgency (advisory, ordering only) ---------------- */

  function assessUrgency(input, corroboration = 0) {
    const cat = CATEGORIES[input.category];
    const factors = [{ factor: 'category_base', value: input.category, points: cat.baseTier }];
    let points = cat.baseTier;
    const add = (factor, value, p) => { factors.push({ factor, value, points: p }); points += p; };
    if (input.nearTransitOrCrossing === true) add('near_transit_or_crossing', true, 1);
    if (Number.isInteger(input.lightsOutCount) && input.lightsOutCount >= 3) add('three_or_more_lights_out', input.lightsOutCount, 1);
    if (input.affectsAccessibleRoute === true) add('affects_accessible_route', true, 1);
    if (corroboration >= 2) add('corroborated_by_other_reports', corroboration, 1);
    const tier = points >= 4 ? 2 : points >= 2 ? 1 : 0;
    const known = ['nearTransitOrCrossing', 'lightsOutCount', 'affectsAccessibleRoute'].filter((k) => input[k] !== undefined).length;
    return { tier, tierName: TIER_NAMES[tier], points, factors, confidence: round3(0.5 + 0.1 * known + (corroboration >= 2 ? 0.1 : 0)), method: 'deterministic_rules', use: 'ordering_only', reviewRequired: tier === 2 };
  }

  /* ---------------- intake ---------------- */

  function submitReport(input, actor = { id: 'anonymous', role: ROLES.REPORTER }) {
    if (!input || typeof input !== 'object') throw new SafetyReportError('invalid_input', 'Report must be an object');
    const forbidden = findForbiddenFields(input);
    if (forbidden.length) throw new SafetyReportError('forbidden_field', 'Personal, incident or exact-location fields are not accepted', { fields: forbidden });
    if (!salt) throw new SafetyReportError('no_salt', 'A salt of at least 16 characters is required');
    if (!CATEGORIES[input.category]) throw new SafetyReportError('invalid_category', 'Unknown category');
    const channel = input.channel || 'online';
    if (!CHANNELS.includes(channel)) throw new SafetyReportError('invalid_channel', 'Unknown channel');
    const secret = input.followUpSecret;
    if (secret !== undefined && (typeof secret !== 'string' || secret.length < config.trackingSecretMinLength || secret.length > 64)) {
      throw new SafetyReportError('weak_secret', `followUpSecret must be ${config.trackingSecretMinLength} to 64 characters`);
    }
    const description = cleanDescription(input.description, config.maxFreeTextLength);
    const nowMs = clock();
    const site = cellOf(input.lat, input.lng, config.siteCellDecimals);
    const evidence = checkEvidence(input.evidence, nowMs);
    counter += 1;
    const id = `sr-${String(counter).padStart(6, '0')}`;
    const ref = `SAF-${sha256Hex(`ref|${id}|${salt}`).slice(0, 8).toUpperCase()}`;
    const generated = secret === undefined ? sha256Hex(`secret|${id}|${salt}`).slice(0, 10) : null;
    const trackingSecret = secret === undefined ? generated : secret;

    // Duplicates: same category in this or a neighbouring cell inside the window.
    const near = new Set(neighbourCellIds(site));
    const matches = [];
    for (const r of reports.values()) {
      if (r.category !== input.category || ![STATES.RECEIVED, STATES.TRIAGE, STATES.VERIFIED, STATES.ASSIGNED, STATES.IN_PROGRESS].includes(r.state)) continue;
      if (!near.has(r.site.id)) continue;
      if (Math.abs(nowMs - parseTime(r.createdAt)) > config.duplicateWindowDays * DAY) continue;
      matches.push(r.id);
    }
    matches.sort();

    const rec = {
      id,
      ref,
      schemaVersion: SCHEMA_VERSION,
      state: STATES.RECEIVED,
      category: input.category,
      channel,
      createdAt: iso(nowMs),
      updatedAt: iso(nowMs),
      site: { id: site.id, la: site.la, ln: site.ln },
      description,
      details: { lightsOutCount: Number.isInteger(input.lightsOutCount) ? input.lightsOutCount : null, nearTransitOrCrossing: input.nearTransitOrCrossing === true, affectsAccessibleRoute: input.affectsAccessibleRoute === true },
      reporter: { anonymous: true, secretHash: secretHash(ref, trackingSecret), language: /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(input.language || '') ? input.language : 'en' },
      evidence,
      urgency: null,
      routing: null,
      duplicates: matches,
      flags: [],
      decisions: [],
      reviews: [],
      resolution: null,
      outbox: [],
      audit: [],
    };
    rec.urgency = assessUrgency(input, matches.length);
    if (matches.length) rec.flags.push({ code: 'possible_duplicate', matches, advisory: true });
    for (const e of evidence) for (const p of e.problems) rec.flags.push({ code: p, advisory: true });
    reports.set(id, rec);
    appendAudit(rec, { type: 'received', actorId: actor.id, role: actor.role, channel, category: rec.category, tier: rec.urgency.tier, flags: rec.flags.map((f) => f.code), provenance: { source: channel, schemaVersion: SCHEMA_VERSION, evidenceCount: evidence.length } });
    queueNotification(rec, STATES.RECEIVED);
    transition(id, STATES.TRIAGE, { actor: { id: 'rules', role: ROLES.SYSTEM }, reasonCode: 'auto_triage' });
    // The follow-up secret is returned once and never stored in clear.
    return { ref, followUpSecret: trackingSecret, state: STATES.TRIAGE, tier: rec.urgency.tierName };
  }

  /* ---------------- routing with external lookup fallback ---------------- */

  function routeReport(id, actor) {
    const rec = getReport(id);
    const cat = CATEGORIES[rec.category];
    let department = cat.department;
    let degraded = false;
    if (lookupDepartment) {
      try {
        const d = lookupDepartment(rec.site.id, rec.category);
        if (typeof d === 'string' && /^[a-z0-9_]{1,40}$/.test(d)) department = d;
        else degraded = true;
      } catch {
        degraded = true;
      }
    }
    rec.routing = { department, degraded, dueAt: iso(parseTime(rec.createdAt) + config.slaHours[rec.urgency.tier] * HOUR), source: degraded ? 'category_default_after_lookup_failure' : 'routing' };
    if (degraded) rec.flags.push({ code: 'routing_lookup_failed', advisory: true });
    appendAudit(rec, { type: 'routed', actorId: actor.id, role: actor.role, department, degraded });
    return transition(id, STATES.ASSIGNED, { actor, reasonCode: degraded ? 'routed_default' : 'routed' });
  }

  /* ---------------- transitions ---------------- */

  function transition(id, to, { actor, reasonCode, reason = '', evidence } = {}) {
    const rec = getReport(id);
    if (!actor || !actor.role || !actor.id) throw new SafetyReportError('actor_required', 'An actor with id and role is required');
    const from = rec.state;
    const allowed = TRANSITIONS[from]?.[to];
    if (!allowed) throw new SafetyReportError('invalid_transition', `Cannot move from ${from} to ${to}`);
    if (!allowed.includes(actor.role)) throw new SafetyReportError('forbidden', `Role ${actor.role} may not move ${from} to ${to}`);
    if (to === STATES.NOT_ACTIONABLE) {
      if (!reasonCode || !cleanDescription(reason, config.maxFreeTextLength)) throw new SafetyReportError('reason_required', 'Marking a report not actionable needs a reason code and a plain reason');
      rec.decisions.push({ kind: 'not_actionable', byId: actor.id, at: iso(clock()), reasonCode, reviewRouteShown: true, nonDigitalAlternativeShown: true });
    }
    if (to === STATES.VERIFIED && from === STATES.REVIEW_REQUESTED) {
      const last = [...rec.decisions].reverse().find((d) => d.kind === 'not_actionable');
      if (last && last.byId === actor.id) throw new SafetyReportError('four_eyes', 'A review must be done by a different officer than the one who decided');
    }
    if (to === STATES.CLOSED && from === STATES.REVIEW_REQUESTED) {
      const last = [...rec.decisions].reverse().find((d) => d.kind === 'not_actionable');
      if (last && last.byId === actor.id) throw new SafetyReportError('four_eyes', 'A review must be done by a different officer than the one who decided');
    }
    if (to === STATES.RESOLVED) {
      const w = evidence || {};
      if (typeof w.workOrderRef !== 'string' || !REF_RE.test(w.workOrderRef)) throw new SafetyReportError('work_order_required', 'Resolving needs a work order reference');
      rec.resolution = { workOrderRef: w.workOrderRef, resolvedAt: iso(clock()), byId: actor.id, afterEvidence: checkEvidence(w.afterEvidence, clock()) };
    }
    rec.state = to;
    rec.updatedAt = iso(clock());
    appendAudit(rec, { type: 'transition', from, to, actorId: actor.id, role: actor.role, reasonCode: reasonCode || null });
    queueNotification(rec, to);
    return view(id, actor.role);
  }

  /** Merge a report into an existing one. A person decides; counts carry over. */
  function mergeInto(id, targetId, actor) {
    const rec = getReport(id);
    const target = getReport(targetId);
    if (id === targetId) throw new SafetyReportError('invalid_merge', 'A report cannot merge into itself');
    if (rec.category !== target.category) throw new SafetyReportError('invalid_merge', 'Only reports of the same category can be merged');
    transition(id, STATES.MERGED, { actor, reasonCode: 'merged_duplicate' });
    rec.mergedInto = targetId;
    target.mergedCount = (target.mergedCount || 0) + 1;
    target.urgency = assessUrgency({ category: target.category, ...target.details }, (target.duplicates?.length || 0) + target.mergedCount);
    appendAudit(target, { type: 'merge_received', actorId: actor.id, role: actor.role, from: id });
    return view(id, actor.role);
  }

  /* ---------------- reporter access and review ---------------- */

  function authenticate(ref, secret) {
    const rec = [...reports.values()].find((r) => r.ref === ref);
    // Compare even when missing, so timing does not reveal which references exist.
    const expected = rec ? rec.reporter.secretHash : '0'.repeat(64);
    const given = secret ? secretHash(ref, secret) : '1'.repeat(64);
    if (!rec || !safeEqual(expected, given)) throw new SafetyReportError('not_found', 'No report matches that reference and code');
    return rec;
  }

  function requestReview(ref, secret, { reason }) {
    const rec = authenticate(ref, secret);
    const text = cleanDescription(reason, config.maxFreeTextLength);
    if (!text) throw new SafetyReportError('reason_required', 'Please say what should be looked at again');
    rec.reviews.push({ id: `rv-${rec.reviews.length + 1}`, reason: text, filedAt: iso(clock()), status: 'open' });
    return transition(rec.id, STATES.REVIEW_REQUESTED, { actor: { id: 'reporter', role: ROLES.REPORTER }, reasonCode: 'review_requested' });
  }

  function addCorrection(ref, secret, { note }) {
    const rec = authenticate(ref, secret);
    const text = cleanDescription(note, config.maxFreeTextLength);
    rec.reviews.push({ id: `rv-${rec.reviews.length + 1}`, reason: text, kind: 'correction', filedAt: iso(clock()), status: 'open' });
    appendAudit(rec, { type: 'correction_filed', actorId: 'reporter', role: ROLES.REPORTER });
    return { ref: rec.ref, state: rec.state, openReviews: rec.reviews.filter((r) => r.status === 'open').length };
  }

  /* ---------------- SLA ---------------- */

  function overdue(atMs = clock()) {
    const out = [];
    for (const r of reports.values()) {
      if (!r.routing || [STATES.RESOLVED, STATES.CLOSED, STATES.MERGED, STATES.NOT_ACTIONABLE].includes(r.state)) continue;
      if (parseTime(r.routing.dueAt) < atMs) out.push({ id: r.id, ref: r.ref, tier: r.urgency.tierName, dueAt: r.routing.dueAt, hoursLate: Math.floor((atMs - parseTime(r.routing.dueAt)) / HOUR) });
    }
    return out.sort((a, b) => b.hoursLate - a.hoursLate || a.id.localeCompare(b.id));
  }

  /** Reports resolved but never confirmed are flagged, never auto-closed. */
  function staleResolved(days = 14, atMs = clock()) {
    return [...reports.values()].filter((r) => r.state === STATES.RESOLVED && atMs - parseTime(r.resolution.resolvedAt) > days * DAY).map((r) => r.id).sort();
  }

  /* ---------------- infrastructure-only trend map ---------------- */

  /**
   * Counts of OPEN INFRASTRUCTURE ISSUES per coarse cell and category. Cells with
   * fewer than `trendMinReports` are hidden (small-number suppression). The map has
   * no per-person data, no time-of-day, no "danger" label and no ranking of areas.
   */
  function trendMap({ sinceMs = 0, untilMs = clock() } = {}) {
    const cells = new Map();
    for (const r of reports.values()) {
      const t = parseTime(r.createdAt);
      if (t < sinceMs || t > untilMs || r.state === STATES.MERGED) continue;
      const tc = cellOf(r.site.la / 10 ** config.siteCellDecimals, r.site.ln / 10 ** config.siteCellDecimals, config.trendCellDecimals);
      const key = `${tc.id}|${r.category}`;
      const entry = cells.get(key) || { cell: tc.id, category: r.category, total: 0, open: 0, resolved: 0 };
      entry.total += 1 + (r.mergedCount || 0);
      if ([STATES.RESOLVED, STATES.CLOSED].includes(r.state)) entry.resolved += 1 + (r.mergedCount || 0);
      else entry.open += 1 + (r.mergedCount || 0);
      cells.set(key, entry);
    }
    const shown = [];
    let suppressed = 0;
    for (const e of [...cells.values()].sort((a, b) => a.cell.localeCompare(b.cell) || a.category.localeCompare(b.category))) {
      if (e.total < config.trendMinReports) { suppressed += 1; continue; }
      shown.push({ ...e, confidence: round3(Math.min(1, 0.4 + 0.1 * e.total)), explanation: `${e.open} open and ${e.resolved} resolved ${e.category} reports in this cell; counts of reported faults, not a measure of danger.` });
    }
    return { schemaVersion: SCHEMA_VERSION, kind: 'infrastructure_issue_counts', minReports: config.trendMinReports, cells: shown, suppressedCells: suppressed, notice: 'Counts of reported infrastructure faults only. Not a safety score for any place or person.' };
  }

  /* ---------------- notifications ---------------- */

  function queueNotification(rec, state) {
    rec.outbox.push({ id: `n-${rec.outbox.length + 1}`, ref: rec.ref, state, status: 'pending', attempts: 0 });
  }

  async function flushNotifications(id) {
    const rec = getReport(id);
    let sent = 0;
    let failed = 0;
    for (const n of rec.outbox) {
      if (n.status === 'sent' || n.status === 'gave_up_use_counter_or_phone') continue;
      n.attempts += 1;
      try {
        if (!notifier) throw new Error('notifier_unavailable');
        await notifier({ ref: n.ref, state: n.state, language: rec.reporter.language });
        n.status = 'sent';
        sent += 1;
      } catch {
        n.status = n.attempts >= 5 ? 'gave_up_use_counter_or_phone' : 'pending';
        failed += 1;
      }
    }
    return { sent, failed };
  }

  /* ---------------- offline / counter batches ---------------- */

  function applyOfflineBatch(ops, actor) {
    const results = [];
    const sorted = [...ops].sort((a, b) => (a.clientSeq ?? 0) - (b.clientSeq ?? 0));
    for (const op of sorted) {
      if (!op?.opId || !REF_RE.test(String(op.opId))) { results.push({ opId: op?.opId ?? null, status: 'rejected', code: 'invalid_op_id' }); continue; }
      if (seenOps.has(op.opId)) { results.push({ opId: op.opId, status: 'duplicate', ref: seenOps.get(op.opId) }); continue; }
      try {
        if (op.kind !== 'submit') throw new SafetyReportError('unknown_op', 'Unsupported offline operation');
        const out = submitReport({ ...op.payload, channel: op.payload?.channel || 'counter' }, actor);
        const rec = [...reports.values()].find((r) => r.ref === out.ref);
        appendAudit(rec, { type: 'offline_capture', actorId: actor.id, role: actor.role, capturedAt: parseTime(op.capturedAt) === null ? null : iso(parseTime(op.capturedAt)), opId: op.opId });
        seenOps.set(op.opId, out.ref);
        results.push({ opId: op.opId, status: 'applied', ref: out.ref, followUpSecret: out.followUpSecret });
      } catch (err) {
        results.push({ opId: op.opId, status: 'rejected', code: err.code || 'error', message: err.message });
      }
    }
    return results;
  }

  /* ---------------- retention ---------------- */

  function retentionDue(atMs = clock()) {
    return [...reports.values()].filter((r) => r.state === STATES.CLOSED && r.closedAt && parseTime(r.closedAt) + config.retentionDaysAfterClose * DAY <= atMs && !r.purgedAt).map((r) => r.id).sort();
  }

  function purgeDue(atMs = clock()) {
    const ids = retentionDue(atMs);
    for (const id of ids) {
      const r = reports.get(id);
      r.description = '';
      r.evidence = r.evidence.map((e) => ({ kind: e.kind, problems: e.problems }));
      r.reporter = { anonymous: true, purged: true };
      r.reviews = r.reviews.map((x) => ({ id: x.id, status: x.status }));
      r.purgedAt = iso(atMs);
      appendAudit(r, { type: 'retention_purge', actorId: 'retention', role: ROLES.SYSTEM });
    }
    return ids;
  }

  function closeReport(id, actor, reasonCode = 'closed') {
    const out = transition(id, STATES.CLOSED, { actor, reasonCode });
    getReport(id).closedAt = iso(clock());
    return out;
  }

  /* ---------------- views ---------------- */

  const ROLE_FIELDS = {
    [ROLES.COUNTER_STAFF]: ['id', 'ref', 'state', 'category', 'channel', 'createdAt', 'updatedAt', 'description', 'urgency', 'routing', 'flags', 'reviews'],
    [ROLES.TRIAGE_OFFICER]: ['id', 'ref', 'state', 'category', 'channel', 'createdAt', 'updatedAt', 'site', 'description', 'details', 'evidence', 'urgency', 'routing', 'duplicates', 'flags', 'decisions', 'reviews', 'resolution', 'audit'],
    [ROLES.FIELD_CREW]: ['id', 'ref', 'state', 'category', 'site', 'description', 'details', 'urgency', 'routing'],
    [ROLES.AUDITOR]: ['id', 'ref', 'state', 'category', 'createdAt', 'urgency', 'routing', 'flags', 'decisions', 'audit'],
    [ROLES.SYSTEM]: ['id', 'ref', 'state', 'category', 'urgency', 'routing', 'flags'],
    [ROLES.REPORTER]: ['ref', 'state', 'category'],
  };

  function view(id, role) {
    const rec = getReport(id);
    const fields = ROLE_FIELDS[role];
    if (!fields) throw new SafetyReportError('forbidden', 'Unknown role or no per-report access for this role');
    const out = {};
    for (const f of fields) out[f] = JSON.parse(JSON.stringify(rec[f] ?? null));
    return out;
  }

  function statusView(ref, secret, language = 'en') {
    const rec = authenticate(ref, secret);
    const table = locales[language] && missingLocaleKeys(locales[language]).length === 0 ? locales[language] : locales.en;
    const [headline, next] = table[rec.state];
    return {
      ref: rec.ref,
      state: rec.state,
      language: table === locales.en ? 'en' : language,
      headline,
      nextStep: next,
      canRequestReview: [STATES.RESOLVED, STATES.NOT_ACTIONABLE].includes(rec.state),
      expectedBy: rec.routing ? rec.routing.dueAt : null,
      nonDigitalOptions: nonDigitalOptions(),
      citations: ['workflow', 'routing', 'review'].map((k) => ({ id: sources[k].id, title: sources[k].title, url: sources[k].url, status: sources[k].status, lastVerified: sources[k].lastVerified })),
      updatedAt: rec.updatedAt,
    };
  }

  function nonDigitalOptions() {
    return [
      { channel: 'counter', text: 'Tell staff at the municipal counter; they will enter the report and give you a reference and code.' },
      { channel: 'phone', text: 'Report by phone to the helpline; staff will read back the reference and code.' },
      { channel: 'paper', text: 'Use the paper form at the counter or ward office.' },
    ];
  }

  return {
    config,
    submitReport,
    routeReport,
    transition,
    mergeInto,
    closeReport,
    requestReview,
    addCorrection,
    overdue,
    staleResolved,
    trendMap,
    flushNotifications,
    applyOfflineBatch,
    retentionDue,
    purgeDue,
    view,
    statusView,
    nonDigitalOptions,
    assessUrgency,
    listIds: () => [...reports.keys()].sort(),
    getRaw: (id) => JSON.parse(JSON.stringify(getReport(id))),
  };
}

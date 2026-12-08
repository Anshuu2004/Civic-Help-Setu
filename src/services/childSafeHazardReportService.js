/**
 * Child-safe public-space hazard reporting and escalation (#2815).
 *
 * A pure, dependency-free, in-memory engine that lets ADULTS report hazards in
 * public spaces (exposed wires, unsafe crossings, broken playground assets,
 * open drains, damaged railings) and makes sure serious ones reach a person fast.
 *
 * Built-in rules:
 *  - no child data: there is no field for a child's name, age, school or image.
 *    Evidence must be a photo of the hazard declared free of people AND children;
 *    only metadata (hash and times) is kept. Reporters self-declare they are adults;
 *    no age or identity check is made and none is stored;
 *  - text about a child being hurt or at risk is NOT stored: the caller gets a
 *    `safeguarding_redirect` or `emergency_redirect` code with advice to use the
 *    safeguarding route or emergency services first;
 *  - critical hazards open an URGENT HUMAN REVIEW with an acknowledgement
 *    deadline and an escalation ladder; automation can raise severity but can
 *    never lower it or close a report;
 *  - interim protection (cordon, sign, isolate power) is tracked separately from
 *    the permanent repair, and urgent repairs need a second person to sign off.
 *
 * No storage, network or UI lives here. Official sources, department names and
 * deadlines are configuration; shipped values are placeholders.
 */

export const SCHEMA_VERSION = 1;

export const STATES = Object.freeze({
  RECEIVED: 'received',
  URGENT_REVIEW: 'urgent_review',
  TRIAGE: 'triage',
  CONFIRMED: 'confirmed',
  ASSIGNED: 'assigned',
  IN_REPAIR: 'in_repair',
  INSPECTION: 'inspection',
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
  DUTY_OFFICER: 'duty_officer',
  SUPERVISOR: 'supervisor',
  FIELD_CREW: 'field_crew',
  INSPECTOR: 'inspector',
  AUDITOR: 'auditor',
});

export const TRANSITIONS = Object.freeze({
  received: { urgent_review: ['system'], triage: ['system', 'counter_staff'] },
  urgent_review: { confirmed: ['duty_officer', 'supervisor'], not_actionable: ['supervisor'], merged: ['duty_officer', 'supervisor'] },
  triage: { confirmed: ['duty_officer', 'supervisor'], not_actionable: ['duty_officer', 'supervisor'], merged: ['duty_officer', 'supervisor'] },
  confirmed: { assigned: ['duty_officer', 'supervisor', 'system'], merged: ['duty_officer', 'supervisor'] },
  assigned: { in_repair: ['field_crew'], confirmed: ['duty_officer', 'supervisor'] },
  in_repair: { inspection: ['field_crew'], assigned: ['duty_officer', 'supervisor'] },
  inspection: { resolved: ['inspector', 'supervisor'], in_repair: ['inspector', 'supervisor'] },
  resolved: { closed: ['duty_officer', 'supervisor'], review_requested: ['reporter', 'counter_staff'] },
  not_actionable: { review_requested: ['reporter', 'counter_staff'], closed: ['supervisor'] },
  review_requested: { confirmed: ['supervisor'], closed: ['supervisor'] },
  merged: { closed: ['duty_officer', 'supervisor', 'system'] },
  closed: {},
});

/** Category -> base severity (0 low .. 3 critical) and default department (placeholders). */
export const CATEGORIES = Object.freeze({
  exposed_wires: { label: 'Exposed or hanging electrical wires', department: 'electrical', base: 3 },
  open_drain_or_manhole: { label: 'Open drain, manhole or deep hole', department: 'drainage', base: 3 },
  unsafe_crossing: { label: 'Unsafe road crossing near a school or park', department: 'traffic', base: 2 },
  broken_playground_asset: { label: 'Broken or sharp playground equipment', department: 'parks', base: 2 },
  damaged_railing: { label: 'Damaged railing, fence or barrier', department: 'roads', base: 2 },
  missing_signage: { label: 'Missing or damaged safety sign', department: 'traffic', base: 1 },
  unlit_approach: { label: 'Unlit approach to a school or playground', department: 'electrical', base: 1 },
  debris_or_glass: { label: 'Broken glass or debris on a play or walking area', department: 'sanitation', base: 1 },
});

export const SITE_TYPES = Object.freeze(['school_approach', 'playground', 'park', 'crossing', 'street', 'other']);
export const CHANNELS = Object.freeze(['online', 'counter', 'phone', 'paper']);
export const SEVERITY_NAMES = Object.freeze(['low', 'medium', 'high', 'critical']);
export const INTERIM_MEASURES = Object.freeze(['cordon', 'warning_sign', 'power_isolated', 'area_closed', 'guard_posted']);

export const FORBIDDEN_FIELDS = Object.freeze([
  'name', 'fullname', 'phone', 'email', 'address', 'aadhaar', 'aadhar', 'dob', 'face', 'faceimage', 'selfie',
  'child', 'childname', 'childage', 'children', 'student', 'studentname', 'studentid', 'school', 'schoolname', 'class', 'guardian', 'parent',
  'photo', 'image', 'imagedata', 'rawimage', 'base64', 'gps', 'exactlocation', 'deviceid', 'ip', 'ipaddress', 'riskscore',
]);

/** Text about a child being harmed or at risk: not stored, routed to safeguarding. */
export const SAFEGUARDING_TERMS = Object.freeze([
  'abuse', 'molest', 'kidnap', 'abduct', 'trafficking', 'beaten', 'being hit', 'neglect', 'grooming', 'harass', 'exploit',
]);
/** Text about an injury or emergency happening now: not stored, routed to emergency services first. */
export const EMERGENCY_TERMS = Object.freeze([
  'electrocuted', 'unconscious', 'bleeding', 'drowning', 'fell in', 'trapped', 'injured child', 'child is hurt', 'child got hurt', 'badly hurt', 'on fire',
]);

export const DEFAULT_CONFIG = Object.freeze({
  siteCellDecimals: 3,
  trendCellDecimals: 2,
  trendMinReports: 3,
  duplicateWindowDays: 30,
  maxEvidencePerReport: 3,
  evidenceMaxAgeDays: 7,
  maxFreeTextLength: 280,
  // Minutes to first human acknowledgement, and to repair, by severity (placeholders).
  ackMinutes: { 0: 2880, 1: 1440, 2: 240, 3: 30 },
  repairHours: { 0: 480, 1: 240, 2: 72, 3: 24 },
  escalationStepMinutes: 30, // each missed step moves one level up the ladder
  escalationLadder: ['duty_officer', 'supervisor', 'department_head', 'senior_management'],
  interimDueMinutes: 120,
  retentionDaysAfterClose: 365,
  secretMinLength: 8,
});

export const DEFAULT_SOURCES = Object.freeze({
  workflow: { id: 'workflow', title: 'Local public-space hazard procedure (placeholder)', url: null, status: 'unverified-placeholder', lastVerified: '2026-12-08' },
  safeguarding: { id: 'safeguarding', title: 'Local child safeguarding protocol (placeholder)', url: null, status: 'unverified-placeholder', lastVerified: '2026-12-08' },
  review: { id: 'review', title: 'Local review and correction route (placeholder)', url: null, status: 'unverified-placeholder', lastVerified: '2026-12-08' },
});

export class HazardReportError extends Error {
  constructor(code, message, details) {
    super(message);
    this.name = 'HazardReportError';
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
const MIN = 60000;
const OPEN_STATES = [STATES.RECEIVED, STATES.URGENT_REVIEW, STATES.TRIAGE, STATES.CONFIRMED, STATES.ASSIGNED, STATES.IN_REPAIR, STATES.INSPECTION];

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

const hasTerm = (text, terms) => {
  const t = String(text || '').toLowerCase();
  return terms.some((term) => t.includes(term));
};

export const mentionsSafeguardingConcern = (text) => hasTerm(text, SAFEGUARDING_TERMS);
export const mentionsEmergency = (text) => hasTerm(text, EMERGENCY_TERMS);

/** Clean the description. Safeguarding or emergency wording is refused and never stored. */
export function cleanDescription(text, max) {
  if (text === undefined || text === null) return '';
  if (typeof text !== 'string') throw new HazardReportError('invalid_text', 'description must be a string');
  const t = text.trim();
  if (t.length > max) throw new HazardReportError('text_too_long', `description is longer than ${max} characters`);
  if (hasControlChars(t) || TAG_RE.test(t)) throw new HazardReportError('unsafe_text', 'description contains markup or control characters');
  if (mentionsEmergency(t)) {
    throw new HazardReportError('emergency_redirect', 'If someone is hurt or in danger now, contact emergency services first. Nothing you typed was saved. You can file the hazard report afterwards without describing the injury.');
  }
  if (mentionsSafeguardingConcern(t)) {
    throw new HazardReportError('safeguarding_redirect', 'Concerns about a child being harmed go to the child-safeguarding route, not this form. Nothing you typed was saved.');
  }
  if (LONG_DIGITS_RE.test(t)) throw new HazardReportError('sensitive_number', 'description appears to contain a phone, card or identity number; do not enter it');
  return t;
}

export function cellOf(lat, lng, decimals) {
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    throw new HazardReportError('invalid_location', 'lat and lng must be valid numbers');
  }
  const f = 10 ** decimals;
  const la = Math.round(lat * f);
  const ln = Math.round(lng * f);
  return { id: `${la}:${ln}`, la, ln };
}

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
    urgent_review: ['Urgent review', 'This was marked serious. A duty officer is reviewing it now.'],
    triage: ['Being checked', 'A person is checking the location and details.'],
    confirmed: ['Confirmed as a hazard', 'The hazard is confirmed. Protection and repair are being arranged.'],
    assigned: ['Sent to a repair team', 'A repair team has the job.'],
    in_repair: ['Repair under way', 'Work has started at the site.'],
    inspection: ['Being inspected', 'The repair is being checked before it is marked fixed.'],
    resolved: ['Marked as fixed', 'Please tell us if it is still a problem. You can ask for a review.'],
    not_actionable: ['Not taken up', 'A senior officer could not take this up. You can ask for a review or visit the counter.'],
    review_requested: ['Review requested', 'A supervisor will look at this again.'],
    merged: ['Joined with an earlier report', 'The same hazard was already reported; both are handled together.'],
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

export function createHazardService(options = {}) {
  const config = { ...DEFAULT_CONFIG, ...(options.config || {}) };
  config.ackMinutes = { ...DEFAULT_CONFIG.ackMinutes, ...((options.config || {}).ackMinutes || {}) };
  config.repairHours = { ...DEFAULT_CONFIG.repairHours, ...((options.config || {}).repairHours || {}) };
  const sources = { ...DEFAULT_SOURCES, ...(options.sources || {}) };
  const clock = typeof options.now === 'function' ? options.now : () => Date.now();
  const salt = typeof options.salt === 'string' && options.salt.length >= 16 ? options.salt : null;
  const locales = { ...STATUS_MESSAGES, ...(options.locales || {}) };
  const notifier = typeof options.notify === 'function' ? options.notify : null;
  const pager = typeof options.page === 'function' ? options.page : null;

  const reports = new Map();
  const seenOps = new Map();
  let counter = 0;
  const iso = (ms) => new Date(ms).toISOString();

  function getReport(id) {
    const r = reports.get(id);
    if (!r) throw new HazardReportError('not_found', 'No such report');
    return r;
  }

  function appendAudit(rec, body) {
    const prev = rec.audit.length ? rec.audit[rec.audit.length - 1].hash : GENESIS;
    rec.audit.push(chainEvent(prev, { seq: rec.audit.length, at: iso(clock()), ...body }));
  }

  const secretHash = (ref, secret) => sha256Hex(`${salt}|${ref}|${secret}`);

  function checkEvidence(items, receivedMs) {
    if (items === undefined) return [];
    if (!Array.isArray(items)) throw new HazardReportError('invalid_evidence', 'evidence must be a list');
    if (items.length > config.maxEvidencePerReport) throw new HazardReportError('too_much_evidence', `At most ${config.maxEvidencePerReport} evidence items are allowed`);
    return items.map((e, i) => {
      if (!e || typeof e !== 'object') throw new HazardReportError('invalid_evidence', `evidence[${i}] must be an object`);
      if (e.kind !== 'hazard_photo') throw new HazardReportError('invalid_evidence', 'Only photos of the hazard itself are accepted');
      if (e.noPeopleVisible !== true || e.noChildrenVisible !== true) throw new HazardReportError('people_in_evidence', 'Evidence must be declared free of people and children; retake the photo without anyone in it');
      if (typeof e.contentHash !== 'string' || !HASH_RE.test(e.contentHash)) throw new HazardReportError('invalid_evidence', 'contentHash must be a SHA-256 hex string');
      const captured = parseTime(e.capturedAt);
      const problems = [];
      if (captured === null) problems.push('capture_time_missing');
      else if (captured > receivedMs + 5 * MIN) problems.push('capture_time_in_future');
      else if (receivedMs - captured > config.evidenceMaxAgeDays * DAY) problems.push('evidence_stale');
      // The reviewer must still look: a declaration is not a detector.
      return { kind: e.kind, contentHash: e.contentHash, capturedAt: captured === null ? null : iso(captured), receivedAt: iso(receivedMs), source: e.source === 'counter_scan' ? 'counter_scan' : 'reporter_device', reviewerCheckedNoPeople: false, problems };
    });
  }

  /* ---------------- severity (advisory; may only be raised by automation) ---------------- */

  function assessSeverity(input, corroboration = 0) {
    const cat = CATEGORIES[input.category];
    const factors = [{ factor: 'category_base', value: input.category, points: cat.base }];
    let level = cat.base;
    const raise = (factor, value) => { factors.push({ factor, value, points: 1 }); level += 1; };
    if (['school_approach', 'playground'].includes(input.siteType)) raise('child_use_site', input.siteType);
    if (input.category === 'exposed_wires' && input.wetConditions === true) raise('wet_conditions_with_wires', true);
    if (input.category === 'unsafe_crossing' && input.highTrafficRoad === true) raise('high_traffic_road', true);
    if (corroboration >= 2) raise('corroborated_by_other_reports', corroboration);
    if (input.immediateDangerNow === true) { factors.push({ factor: 'reporter_says_danger_now', value: true, points: 3 }); level = 3; }
    level = Math.min(3, level);
    const known = ['siteType', 'wetConditions', 'highTrafficRoad'].filter((k) => input[k] !== undefined).length;
    return { severity: level, severityName: SEVERITY_NAMES[level], factors, confidence: round3(0.5 + 0.1 * known + (corroboration >= 2 ? 0.1 : 0)), method: 'deterministic_rules', use: 'ordering_and_escalation_only', urgentReview: level >= 3, canBeLoweredBy: 'a duty officer with a recorded reason' };
  }

  /* ---------------- intake ---------------- */

  function submitReport(input, actor = { id: 'anonymous', role: ROLES.REPORTER }) {
    if (!input || typeof input !== 'object') throw new HazardReportError('invalid_input', 'Report must be an object');
    const forbidden = findForbiddenFields(input);
    if (forbidden.length) throw new HazardReportError('forbidden_field', 'Child, personal, image-data or exact-location fields are not accepted', { fields: forbidden });
    if (!salt) throw new HazardReportError('no_salt', 'A salt of at least 16 characters is required');
    if (input.reporterIsAdult !== true) throw new HazardReportError('adult_declaration_required', 'This form is for adults. A child should ask a trusted adult or visit the counter with one.');
    if (!CATEGORIES[input.category]) throw new HazardReportError('invalid_category', 'Unknown category');
    const siteType = input.siteType || 'other';
    if (!SITE_TYPES.includes(siteType)) throw new HazardReportError('invalid_site_type', 'Unknown site type');
    const channel = input.channel || 'online';
    if (!CHANNELS.includes(channel)) throw new HazardReportError('invalid_channel', 'Unknown channel');
    const secret = input.followUpSecret;
    if (secret !== undefined && (typeof secret !== 'string' || secret.length < config.secretMinLength || secret.length > 64)) throw new HazardReportError('weak_secret', `followUpSecret must be ${config.secretMinLength} to 64 characters`);
    const description = cleanDescription(input.description, config.maxFreeTextLength);
    const nowMs = clock();
    const site = cellOf(input.lat, input.lng, config.siteCellDecimals);
    const evidence = checkEvidence(input.evidence, nowMs);
    counter += 1;
    const id = `hz-${String(counter).padStart(6, '0')}`;
    const ref = `HAZ-${sha256Hex(`ref|${id}|${salt}`).slice(0, 8).toUpperCase()}`;
    const trackingSecret = secret === undefined ? sha256Hex(`secret|${id}|${salt}`).slice(0, 10) : secret;

    const near = new Set(neighbourCellIds(site));
    const matches = [];
    for (const r of reports.values()) {
      if (r.category !== input.category || !OPEN_STATES.includes(r.state) || !near.has(r.site.id)) continue;
      if (Math.abs(nowMs - parseTime(r.createdAt)) > config.duplicateWindowDays * DAY) continue;
      matches.push(r.id);
    }
    matches.sort();

    const details = { siteType, wetConditions: input.wetConditions === true, highTrafficRoad: input.highTrafficRoad === true, immediateDangerNow: input.immediateDangerNow === true };
    const rec = {
      id, ref, schemaVersion: SCHEMA_VERSION, state: STATES.RECEIVED, category: input.category, channel,
      createdAt: iso(nowMs), updatedAt: iso(nowMs), site: { id: site.id, la: site.la, ln: site.ln },
      description, details,
      reporter: { adultDeclared: true, secretHash: secretHash(ref, trackingSecret), language: /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(input.language || '') ? input.language : 'en' },
      evidence, severity: null, ack: null, escalation: { level: 0, history: [] }, interim: [], routing: null, duplicates: matches,
      flags: [], decisions: [], reviews: [], resolution: null, outbox: [], audit: [],
    };
    rec.severity = assessSeverity({ category: input.category, ...details }, matches.length);
    rec.ack = { dueAt: iso(nowMs + config.ackMinutes[rec.severity.severity] * MIN), acknowledgedAt: null, byId: null };
    if (matches.length) rec.flags.push({ code: 'possible_duplicate', matches, advisory: true });
    for (const e of evidence) {
      rec.flags.push({ code: 'reviewer_must_confirm_no_people_in_photo', advisory: true });
      for (const p of e.problems) rec.flags.push({ code: p, advisory: true });
    }
    reports.set(id, rec);
    appendAudit(rec, { type: 'received', actorId: actor.id, role: actor.role, channel, category: rec.category, severity: rec.severity.severity, flags: rec.flags.map((f) => f.code), provenance: { source: channel, schemaVersion: SCHEMA_VERSION, evidenceCount: evidence.length } });
    queueNotification(rec, STATES.RECEIVED);
    const urgent = rec.severity.urgentReview;
    transition(id, urgent ? STATES.URGENT_REVIEW : STATES.TRIAGE, { actor: { id: 'rules', role: ROLES.SYSTEM }, reasonCode: urgent ? 'critical_severity' : 'auto_triage' });
    if (urgent) pageOnCall(rec, 0);
    const advice = urgent ? 'If anyone is at risk right now, contact emergency services. Keep people away from the hazard.' : null;
    return { ref, followUpSecret: trackingSecret, state: rec.state, severity: rec.severity.severityName, advice };
  }

  /** Page the on-call role; a failing pager never blocks the report. */
  function pageOnCall(rec, level) {
    const role = config.escalationLadder[Math.min(level, config.escalationLadder.length - 1)];
    let delivered = false;
    if (pager) {
      try { pager({ ref: rec.ref, role, severity: rec.severity.severityName, category: rec.category, ackDueAt: rec.ack.dueAt }); delivered = true; } catch { delivered = false; }
    }
    rec.escalation.history.push({ level, role, at: iso(clock()), delivered });
    if (!delivered) rec.flags.push({ code: 'page_not_delivered_use_phone_tree', level, advisory: true });
    appendAudit(rec, { type: 'paged', actorId: 'rules', role: ROLES.SYSTEM, level, target: role, delivered });
  }

  /* ---------------- acknowledgement and escalation ---------------- */

  function acknowledge(id, actor) {
    const rec = getReport(id);
    if (![ROLES.DUTY_OFFICER, ROLES.SUPERVISOR].includes(actor.role)) throw new HazardReportError('forbidden', 'Only a duty officer or supervisor can acknowledge');
    if (rec.ack.acknowledgedAt) return view(id, actor.role);
    rec.ack.acknowledgedAt = iso(clock());
    rec.ack.byId = actor.id;
    appendAudit(rec, { type: 'acknowledged', actorId: actor.id, role: actor.role, late: clock() > parseTime(rec.ack.dueAt) });
    return view(id, actor.role);
  }

  /**
   * Escalate every unacknowledged report whose deadline has passed, one ladder
   * step per `escalationStepMinutes` missed. Idempotent for a given time.
   */
  function runEscalation(atMs = clock()) {
    const out = [];
    for (const rec of reports.values()) {
      if (rec.ack.acknowledgedAt || !OPEN_STATES.includes(rec.state)) continue;
      const late = atMs - parseTime(rec.ack.dueAt);
      if (late < 0) continue;
      const target = Math.min(config.escalationLadder.length - 1, 1 + Math.floor(late / (config.escalationStepMinutes * MIN)));
      if (target > rec.escalation.level) {
        for (let l = rec.escalation.level + 1; l <= target; l += 1) { rec.escalation.level = l; pageOnCall(rec, l); }
        out.push({ id: rec.id, ref: rec.ref, level: target, role: config.escalationLadder[target], minutesLate: Math.floor(late / MIN) });
      }
    }
    return out.sort((a, b) => b.level - a.level || a.id.localeCompare(b.id));
  }

  /* ---------------- interim protection ---------------- */

  function recordInterim(id, { measure, note }, actor) {
    const rec = getReport(id);
    if (![ROLES.DUTY_OFFICER, ROLES.SUPERVISOR, ROLES.FIELD_CREW].includes(actor.role)) throw new HazardReportError('forbidden', 'Only staff or crew can record interim protection');
    if (!INTERIM_MEASURES.includes(measure)) throw new HazardReportError('invalid_measure', 'Unknown interim measure');
    rec.interim.push({ measure, note: cleanDescription(note, config.maxFreeTextLength), at: iso(clock()), byId: actor.id });
    appendAudit(rec, { type: 'interim_recorded', actorId: actor.id, role: actor.role, measure });
    return view(id, actor.role);
  }

  /** Critical or high hazards without interim protection after the deadline. */
  function interimOverdue(atMs = clock()) {
    return [...reports.values()]
      .filter((r) => OPEN_STATES.includes(r.state) && r.severity.severity >= 2 && r.interim.length === 0 && atMs - parseTime(r.createdAt) > config.interimDueMinutes * MIN)
      .map((r) => ({ id: r.id, ref: r.ref, severity: r.severity.severityName, minutesWithoutProtection: Math.floor((atMs - parseTime(r.createdAt)) / MIN) }))
      .sort((a, b) => b.minutesWithoutProtection - a.minutesWithoutProtection || a.id.localeCompare(b.id));
  }

  /* ---------------- severity change ---------------- */

  function changeSeverity(id, newLevel, { reason }, actor) {
    const rec = getReport(id);
    if (!Number.isInteger(newLevel) || newLevel < 0 || newLevel > 3) throw new HazardReportError('invalid_severity', 'Severity must be 0 to 3');
    const raising = newLevel > rec.severity.severity;
    if (actor.role === ROLES.SYSTEM) {
      if (!raising) throw new HazardReportError('automation_cannot_lower', 'Automation may raise severity but never lower it');
    } else if (![ROLES.DUTY_OFFICER, ROLES.SUPERVISOR].includes(actor.role)) {
      throw new HazardReportError('forbidden', 'Only a duty officer or supervisor can change severity');
    } else if (!raising && rec.severity.severity === 3 && actor.role !== ROLES.SUPERVISOR) {
      throw new HazardReportError('supervisor_required', 'Lowering a critical hazard needs a supervisor');
    }
    const text = cleanDescription(reason, config.maxFreeTextLength);
    if (!text) throw new HazardReportError('reason_required', 'A reason is required');
    const from = rec.severity.severity;
    rec.severity = { ...rec.severity, severity: newLevel, severityName: SEVERITY_NAMES[newLevel], urgentReview: newLevel >= 3, overriddenBy: actor.id };
    rec.decisions.push({ kind: 'severity_change', from, to: newLevel, byId: actor.id, reason: text, at: iso(clock()) });
    appendAudit(rec, { type: 'severity_changed', actorId: actor.id, role: actor.role, from, to: newLevel });
    return view(id, actor.role);
  }

  /* ---------------- transitions ---------------- */

  function transition(id, to, { actor, reasonCode, reason = '', evidence } = {}) {
    const rec = getReport(id);
    if (!actor || !actor.role || !actor.id) throw new HazardReportError('actor_required', 'An actor with id and role is required');
    const from = rec.state;
    const allowed = TRANSITIONS[from]?.[to];
    if (!allowed) throw new HazardReportError('invalid_transition', `Cannot move from ${from} to ${to}`);
    if (!allowed.includes(actor.role)) throw new HazardReportError('forbidden', `Role ${actor.role} may not move ${from} to ${to}`);
    if (to === STATES.NOT_ACTIONABLE) {
      if (!reasonCode || !cleanDescription(reason, config.maxFreeTextLength)) throw new HazardReportError('reason_required', 'Marking a report not actionable needs a reason code and a plain reason');
      if (rec.severity.severity >= 3 && actor.role !== ROLES.SUPERVISOR) throw new HazardReportError('supervisor_required', 'A critical hazard can only be set aside by a supervisor');
      rec.decisions.push({ kind: 'not_actionable', byId: actor.id, at: iso(clock()), reasonCode, reviewRouteShown: true, nonDigitalAlternativeShown: true });
    }
    if (to === STATES.CONFIRMED || to === STATES.URGENT_REVIEW) {
      // Confirming by a human counts as acknowledgement.
      if (actor.role !== ROLES.SYSTEM && !rec.ack.acknowledgedAt) { rec.ack.acknowledgedAt = iso(clock()); rec.ack.byId = actor.id; }
    }
    if ((to === STATES.CONFIRMED || to === STATES.CLOSED) && from === STATES.REVIEW_REQUESTED) {
      const last = [...rec.decisions].reverse().find((d) => d.kind === 'not_actionable');
      if (last && last.byId === actor.id) throw new HazardReportError('four_eyes', 'A review must be done by a different officer than the one who decided');
    }
    if (to === STATES.INSPECTION) {
      const w = evidence || {};
      if (typeof w.workOrderRef !== 'string' || !REF_RE.test(w.workOrderRef)) throw new HazardReportError('work_order_required', 'Sending for inspection needs a work order reference');
      rec.resolution = { workOrderRef: w.workOrderRef, repairedById: actor.id, repairedAt: iso(clock()), inspectedById: null, afterEvidence: checkEvidence(w.afterEvidence, clock()) };
    }
    if (to === STATES.RESOLVED) {
      if (rec.resolution && rec.resolution.repairedById === actor.id) throw new HazardReportError('four_eyes', 'The person who repaired it cannot sign off the inspection');
      rec.resolution.inspectedById = actor.id;
      rec.resolution.inspectedAt = iso(clock());
      rec.resolution.resolvedAt = iso(clock());
    }
    if (to === STATES.CLOSED) rec.closedAt = iso(clock());
    rec.state = to;
    rec.updatedAt = iso(clock());
    appendAudit(rec, { type: 'transition', from, to, actorId: actor.id, role: actor.role, reasonCode: reasonCode || null });
    queueNotification(rec, to);
    return view(id, actor.role);
  }

  function mergeInto(id, targetId, actor) {
    const rec = getReport(id);
    const target = getReport(targetId);
    if (id === targetId) throw new HazardReportError('invalid_merge', 'A report cannot merge into itself');
    if (rec.category !== target.category) throw new HazardReportError('invalid_merge', 'Only reports of the same category can be merged');
    transition(id, STATES.MERGED, { actor, reasonCode: 'merged_duplicate' });
    rec.mergedInto = targetId;
    target.mergedCount = (target.mergedCount || 0) + 1;
    // A merge can only raise the target's severity, never lower it.
    const re = assessSeverity({ category: target.category, ...target.details }, (target.duplicates?.length || 0) + target.mergedCount);
    if (re.severity > target.severity.severity) { target.severity = { ...re, urgentReview: re.severity >= 3 }; }
    appendAudit(target, { type: 'merge_received', actorId: actor.id, role: actor.role, from: id });
    return view(id, actor.role);
  }

  /* ---------------- reporter access ---------------- */

  function authenticate(ref, secret) {
    const rec = [...reports.values()].find((r) => r.ref === ref);
    const expected = rec ? rec.reporter.secretHash : '0'.repeat(64);
    const given = secret ? secretHash(ref, secret) : '1'.repeat(64);
    if (!rec || !safeEqual(expected, given)) throw new HazardReportError('not_found', 'No report matches that reference and code');
    return rec;
  }

  function requestReview(ref, secret, { reason }) {
    const rec = authenticate(ref, secret);
    const text = cleanDescription(reason, config.maxFreeTextLength);
    if (!text) throw new HazardReportError('reason_required', 'Please say what should be looked at again');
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

  function repairOverdue(atMs = clock()) {
    return [...reports.values()]
      .filter((r) => OPEN_STATES.includes(r.state) && atMs - parseTime(r.createdAt) > config.repairHours[r.severity.severity] * HOUR)
      .map((r) => ({ id: r.id, ref: r.ref, severity: r.severity.severityName, hoursLate: Math.floor((atMs - parseTime(r.createdAt)) / HOUR - config.repairHours[r.severity.severity]) }))
      .sort((a, b) => b.hoursLate - a.hoursLate || a.id.localeCompare(b.id));
  }

  /* ---------------- hazard counts (no children, no people) ---------------- */

  function hazardSummary({ sinceMs = 0, untilMs = clock() } = {}) {
    const cells = new Map();
    for (const r of reports.values()) {
      const t = parseTime(r.createdAt);
      if (t < sinceMs || t > untilMs || r.state === STATES.MERGED) continue;
      const tc = cellOf(r.site.la / 10 ** config.siteCellDecimals, r.site.ln / 10 ** config.siteCellDecimals, config.trendCellDecimals);
      const key = `${tc.id}|${r.category}`;
      const e = cells.get(key) || { cell: tc.id, category: r.category, total: 0, open: 0, resolved: 0 };
      const n = 1 + (r.mergedCount || 0);
      e.total += n;
      if ([STATES.RESOLVED, STATES.CLOSED].includes(r.state)) e.resolved += n; else e.open += n;
      cells.set(key, e);
    }
    const shown = [];
    let suppressed = 0;
    for (const e of [...cells.values()].sort((a, b) => a.cell.localeCompare(b.cell) || a.category.localeCompare(b.category))) {
      if (e.total < config.trendMinReports) { suppressed += 1; continue; }
      shown.push({ ...e, confidence: round3(Math.min(1, 0.4 + 0.1 * e.total)), explanation: `${e.open} open and ${e.resolved} resolved ${e.category} reports in this cell; counts of reported hazards only.` });
    }
    return { schemaVersion: SCHEMA_VERSION, kind: 'hazard_report_counts', minReports: config.trendMinReports, cells: shown, suppressedCells: suppressed, notice: 'Counts of reported public-space hazards only. No information about any child or any person is held.' };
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

  function applyOfflineBatch(ops, actor) {
    const results = [];
    const sorted = [...ops].sort((a, b) => (a.clientSeq ?? 0) - (b.clientSeq ?? 0));
    for (const op of sorted) {
      if (!op?.opId || !REF_RE.test(String(op.opId))) { results.push({ opId: op?.opId ?? null, status: 'rejected', code: 'invalid_op_id' }); continue; }
      if (seenOps.has(op.opId)) { results.push({ opId: op.opId, status: 'duplicate', ref: seenOps.get(op.opId) }); continue; }
      try {
        if (op.kind !== 'submit') throw new HazardReportError('unknown_op', 'Unsupported offline operation');
        const out = submitReport({ ...op.payload, channel: op.payload?.channel || 'counter' }, actor);
        const rec = [...reports.values()].find((r) => r.ref === out.ref);
        appendAudit(rec, { type: 'offline_capture', actorId: actor.id, role: actor.role, capturedAt: parseTime(op.capturedAt) === null ? null : iso(parseTime(op.capturedAt)), opId: op.opId });
        seenOps.set(op.opId, out.ref);
        results.push({ opId: op.opId, status: 'applied', ref: out.ref, followUpSecret: out.followUpSecret, advice: out.advice });
      } catch (err) {
        results.push({ opId: op.opId, status: 'rejected', code: err.code || 'error', message: err.message });
      }
    }
    return results;
  }

  function retentionDue(atMs = clock()) {
    return [...reports.values()].filter((r) => r.state === STATES.CLOSED && r.closedAt && !r.purgedAt && parseTime(r.closedAt) + config.retentionDaysAfterClose * DAY <= atMs).map((r) => r.id).sort();
  }

  function purgeDue(atMs = clock()) {
    const ids = retentionDue(atMs);
    for (const id of ids) {
      const r = reports.get(id);
      r.description = '';
      r.evidence = r.evidence.map((e) => ({ kind: e.kind, problems: e.problems }));
      r.reporter = { adultDeclared: true, purged: true };
      r.reviews = r.reviews.map((x) => ({ id: x.id, status: x.status }));
      r.purgedAt = iso(atMs);
      appendAudit(r, { type: 'retention_purge', actorId: 'retention', role: ROLES.SYSTEM });
    }
    return ids;
  }

  /* ---------------- views ---------------- */

  const ROLE_FIELDS = {
    [ROLES.COUNTER_STAFF]: ['id', 'ref', 'state', 'category', 'channel', 'createdAt', 'updatedAt', 'description', 'severity', 'ack', 'flags', 'reviews'],
    [ROLES.DUTY_OFFICER]: ['id', 'ref', 'state', 'category', 'channel', 'createdAt', 'updatedAt', 'site', 'description', 'details', 'evidence', 'severity', 'ack', 'escalation', 'interim', 'routing', 'duplicates', 'flags', 'decisions', 'reviews', 'resolution', 'audit'],
    [ROLES.SUPERVISOR]: ['id', 'ref', 'state', 'category', 'channel', 'createdAt', 'updatedAt', 'site', 'description', 'details', 'evidence', 'severity', 'ack', 'escalation', 'interim', 'routing', 'duplicates', 'flags', 'decisions', 'reviews', 'resolution', 'audit'],
    [ROLES.FIELD_CREW]: ['id', 'ref', 'state', 'category', 'site', 'description', 'details', 'severity', 'interim'],
    [ROLES.INSPECTOR]: ['id', 'ref', 'state', 'category', 'site', 'severity', 'interim', 'resolution'],
    [ROLES.AUDITOR]: ['id', 'ref', 'state', 'category', 'createdAt', 'severity', 'ack', 'escalation', 'flags', 'decisions', 'audit'],
    [ROLES.SYSTEM]: ['id', 'ref', 'state', 'category', 'severity', 'ack', 'flags'],
    [ROLES.REPORTER]: ['ref', 'state', 'category'],
  };

  function view(id, role) {
    const rec = getReport(id);
    const fields = ROLE_FIELDS[role];
    if (!fields) throw new HazardReportError('forbidden', 'Unknown role');
    const out = {};
    for (const f of fields) out[f] = JSON.parse(JSON.stringify(rec[f] ?? null));
    return out;
  }

  function statusView(ref, secret, language = 'en') {
    const rec = authenticate(ref, secret);
    const table = locales[language] && missingLocaleKeys(locales[language]).length === 0 ? locales[language] : locales.en;
    const [headline, next] = table[rec.state];
    return {
      ref: rec.ref, state: rec.state, language: table === locales.en ? 'en' : language, headline, nextStep: next,
      protectionInPlace: rec.interim.length > 0,
      canRequestReview: [STATES.RESOLVED, STATES.NOT_ACTIONABLE].includes(rec.state),
      nonDigitalOptions: nonDigitalOptions(),
      citations: ['workflow', 'safeguarding', 'review'].map((k) => ({ id: sources[k].id, title: sources[k].title, url: sources[k].url, status: sources[k].status, lastVerified: sources[k].lastVerified })),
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
    config, submitReport, acknowledge, runEscalation, recordInterim, interimOverdue, changeSeverity, transition, mergeInto,
    requestReview, addCorrection, repairOverdue, hazardSummary, flushNotifications, applyOfflineBatch, retentionDue, purgeDue,
    view, statusView, nonDigitalOptions, assessSeverity,
    listIds: () => [...reports.keys()].sort(),
    getRaw: (id) => JSON.parse(JSON.stringify(getReport(id))),
  };
}

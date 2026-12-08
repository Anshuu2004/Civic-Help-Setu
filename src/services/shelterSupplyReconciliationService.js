/**
 * Civic disaster shelter capacity and supply reconciliation (#2816).
 *
 * A pure, dependency-free, in-memory engine that combines timestamped updates
 * about shelter capacity, occupancy, stock, volunteers and services from several
 * sources, reconciles them with documented deterministic rules, and flags
 * shortages, over-capacity, conflicts and stale reports for FIELD VALIDATION by a
 * person. It produces the data a dashboard needs; it ships no UI.
 *
 * Rules built into the code:
 *  - aggregates only: shelters report counts, never names, identity numbers or
 *    medical details of residents. Such fields are rejected. Small public counts
 *    are suppressed;
 *  - every report keeps its provenance (source tier, pseudonymous reporter token,
 *    reported and received time) and is never edited or deleted; the reconciled
 *    value is derived and explains which reports it used;
 *  - flags and suggestions are ADVISORY. Nothing here closes, denies or reduces
 *    service to a shelter or a person; flags are cleared only by a validation
 *    from a person, and stale data is shown as stale, never silently trusted;
 *  - a shelter can dispute a flag and a reviewer decides (four eyes).
 *
 * Reporter identities are hashed with a deployer-supplied salt. Official-source
 * references, per-person consumption rates and thresholds are configuration;
 * shipped values are placeholders and must be set from the responsible
 * authority's guidance.
 */

export const SCHEMA_VERSION = 1;

export const SOURCE_TIERS = Object.freeze({ public_tip: 0, volunteer: 1, shelter_manager: 2, official_system: 3, validator: 4 });

export const ROLES = Object.freeze({
  SYSTEM: 'system',
  PUBLIC_TIP: 'public_tip',
  VOLUNTEER: 'volunteer',
  SHELTER_MANAGER: 'shelter_manager',
  OFFICIAL_SYSTEM: 'official_system',
  VALIDATOR: 'validator',
  COORDINATOR: 'coordinator',
  REVIEWER: 'reviewer',
  AUDITOR: 'auditor',
});

/** kind: gauge (number), enum. maxAgeMinutes: how long a report stays fresh. */
export const METRICS = Object.freeze({
  capacity: { kind: 'gauge', unit: 'people', maxAgeMinutes: 43200, consumable: false },
  occupancy: { kind: 'gauge', unit: 'people', maxAgeMinutes: 360, consumable: false },
  volunteers_on_duty: { kind: 'gauge', unit: 'people', maxAgeMinutes: 360, consumable: false },
  water_litres: { kind: 'gauge', unit: 'litres', maxAgeMinutes: 720, consumable: true },
  food_meals: { kind: 'gauge', unit: 'meals', maxAgeMinutes: 720, consumable: true },
  blankets: { kind: 'gauge', unit: 'items', maxAgeMinutes: 1440, consumable: true },
  medical_kits: { kind: 'gauge', unit: 'kits', maxAgeMinutes: 720, consumable: true },
  sanitary_kits: { kind: 'gauge', unit: 'kits', maxAgeMinutes: 1440, consumable: true },
  power_status: { kind: 'enum', values: ['up', 'partial', 'down'], maxAgeMinutes: 360 },
  water_service: { kind: 'enum', values: ['up', 'partial', 'down'], maxAgeMinutes: 360 },
  sanitation_service: { kind: 'enum', values: ['up', 'partial', 'down'], maxAgeMinutes: 360 },
  medical_desk: { kind: 'enum', values: ['up', 'partial', 'down'], maxAgeMinutes: 360 },
});

export const FORBIDDEN_FIELDS = Object.freeze([
  'name', 'fullname', 'residentname', 'phone', 'email', 'address', 'aadhaar', 'aadhar', 'dob', 'age', 'religion', 'caste',
  'diagnosis', 'condition', 'disease', 'medicalrecord', 'photo', 'image', 'face', 'gps', 'deviceid', 'ip', 'residentlist', 'resident', 'residents', 'family',
]);

export const DEFAULT_CONFIG = Object.freeze({
  toleranceRelative: 0.1,
  toleranceAbsolute: 2,
  clockSkewMinutes: 5,
  jumpRelative: 0.5, // occupancy change above this inside jumpWindowMinutes is questioned
  jumpWindowMinutes: 60,
  overCapacityWarn: 1.0,
  overCapacityCritical: 1.1,
  coverCriticalDays: 1,
  coverWarnDays: 2,
  peoplePerVolunteerWarn: 25, // placeholder
  // Placeholder per-person-per-day consumption. Set these from official guidance.
  perPersonPerDay: { water_litres: 15, food_meals: 3, medical_kits: 0.02, sanitary_kits: 0.1 },
  perPersonOnce: { blankets: 1 },
  minPublicCount: 5,
  maxNoteLength: 200,
  validationDueMinutes: 120,
  duplicateWindowMinutes: 10,
  retentionDaysAfterClose: 180,
  maxBatch: 500,
});

export const DEFAULT_SOURCES = Object.freeze({
  workflow: { id: 'workflow', title: 'Local shelter reporting and validation procedure (placeholder)', url: null, status: 'unverified-placeholder', lastVerified: '2026-12-08' },
  standards: { id: 'standards', title: 'Local shelter supply and capacity guidance (placeholder)', url: null, status: 'unverified-placeholder', lastVerified: '2026-12-08' },
  dispute: { id: 'dispute', title: 'Local dispute and correction route (placeholder)', url: null, status: 'unverified-placeholder', lastVerified: '2026-12-08' },
});

export class ShelterReconError extends Error {
  constructor(code, message, details) {
    super(message);
    this.name = 'ShelterReconError';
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

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const TAG_RE = /[<>]/;
const LONG_DIGITS_RE = /\d[\d\s-]{9,}\d/;
const MIN = 60000;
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

export function cleanNote(text, max) {
  if (text === undefined || text === null || text === '') return '';
  if (typeof text !== 'string') throw new ShelterReconError('invalid_text', 'note must be a string');
  const t = text.trim();
  if (t.length > max) throw new ShelterReconError('text_too_long', `note is longer than ${max} characters`);
  if (hasControlChars(t) || TAG_RE.test(t)) throw new ShelterReconError('unsafe_text', 'note contains markup or control characters');
  if (LONG_DIGITS_RE.test(t)) throw new ShelterReconError('sensitive_number', 'note appears to contain a phone, card or identity number');
  return t;
}

const parseTime = (value) => {
  const t = typeof value === 'number' ? value : Date.parse(value);
  return Number.isFinite(t) ? t : null;
};
const round3 = (n) => Math.round(n * 1000) / 1000;

/** True when a and b agree within the relative or absolute tolerance. */
export function withinTolerance(a, b, rel, abs) {
  return Math.abs(a - b) <= Math.max(abs, rel * Math.max(Math.abs(a), Math.abs(b)));
}

/** Show small counts as a band so a tiny group cannot be singled out. */
export function suppressSmall(n, min) {
  if (!Number.isFinite(n)) return null;
  return n > 0 && n < min ? `fewer than ${min}` : n;
}

export const STATUS_MESSAGES = Object.freeze({
  en: {
    has_space: ['Space available', 'This shelter reports space. Please check by phone if you can.'],
    nearly_full: ['Nearly full', 'This shelter is close to capacity. Ask staff about nearby options.'],
    full: ['Full', 'This shelter reports it is full. Staff can direct you to another shelter.'],
    unknown: ['Not known', 'We do not have a recent update. Please call or ask at the counter.'],
  },
  'x-pseudo': Object.fromEntries(['has_space', 'nearly_full', 'full', 'unknown'].map((s) => [s, [`[!! ${s} !!]`, `[!! ${s} next !!]`]])),
});

export const PUBLIC_BANDS = Object.freeze(['has_space', 'nearly_full', 'full', 'unknown']);

export function missingLocaleKeys(table) {
  return PUBLIC_BANDS.filter((s) => !Array.isArray(table?.[s]) || table[s].length !== 2 || table[s].some((v) => typeof v !== 'string' || !v));
}

/* ------------------------------------------------------------------ */
/* Factory                                                             */
/* ------------------------------------------------------------------ */

/**
 * @param {object} options
 * @param {() => number} [options.now]
 * @param {string} options.salt                         for pseudonymous reporter tokens (>= 16 chars)
 * @param {object} [options.assignments]                shelterId -> [reporter ids allowed as shelter_manager]
 * @param {() => (Array|Promise<Array>)} [options.fetchOfficialFeed]  external feed of report objects
 * @param {object} [options.config] @param {object} [options.sources] @param {object} [options.locales]
 * @param {(msg: object) => (void|Promise<void>)} [options.notify]
 */
export function createShelterReconService(options = {}) {
  const config = { ...DEFAULT_CONFIG, ...(options.config || {}) };
  config.perPersonPerDay = { ...DEFAULT_CONFIG.perPersonPerDay, ...((options.config || {}).perPersonPerDay || {}) };
  config.perPersonOnce = { ...DEFAULT_CONFIG.perPersonOnce, ...((options.config || {}).perPersonOnce || {}) };
  const sources = { ...DEFAULT_SOURCES, ...(options.sources || {}) };
  const clock = typeof options.now === 'function' ? options.now : () => Date.now();
  const salt = typeof options.salt === 'string' && options.salt.length >= 16 ? options.salt : null;
  const assignments = options.assignments || {};
  const locales = { ...STATUS_MESSAGES, ...(options.locales || {}) };
  const notifier = typeof options.notify === 'function' ? options.notify : null;
  const feed = typeof options.fetchOfficialFeed === 'function' ? options.fetchOfficialFeed : null;

  const shelters = new Map();
  const reports = [];
  const reportKeys = new Set();
  const flags = new Map();
  const tasks = new Map();
  const disputes = new Map();
  const outbox = [];
  const audit = [];
  const seenOps = new Map();
  const feedState = { lastOkAt: null, lastError: null, degraded: false };
  let taskCounter = 0;
  let disputeCounter = 0;

  const iso = (ms) => new Date(ms).toISOString();
  const token = (id) => `rt-${hmacSha256Hex(salt, `reporter|${id}`).slice(0, 10)}`;

  function log(body) {
    const prev = audit.length ? audit[audit.length - 1].hash : GENESIS;
    audit.push(chainEvent(prev, { seq: audit.length, at: iso(clock()), ...body }));
  }

  function getShelter(id) {
    const s = shelters.get(id);
    if (!s) throw new ShelterReconError('unknown_shelter', 'No such shelter');
    return s;
  }

  function registerShelter({ id, label, zone, wardCell, capacity, accessibleCapacity }) {
    if (!ID_RE.test(String(id))) throw new ShelterReconError('invalid_id', 'Shelter id must be a short opaque id');
    if (shelters.has(id)) throw new ShelterReconError('duplicate_shelter', 'Shelter already registered');
    if (!ID_RE.test(String(zone))) throw new ShelterReconError('invalid_zone', 'zone must be a short id');
    if (!Number.isInteger(capacity) || capacity < 0 || capacity > 100000) throw new ShelterReconError('invalid_capacity', 'capacity must be a whole number');
    if (accessibleCapacity !== undefined && (!Number.isInteger(accessibleCapacity) || accessibleCapacity < 0 || accessibleCapacity > capacity)) throw new ShelterReconError('invalid_capacity', 'accessibleCapacity must be between 0 and capacity');
    const s = { id, label: cleanNote(label, 60), zone, wardCell: ID_RE.test(String(wardCell || '')) ? wardCell : null, registeredAt: iso(clock()) };
    shelters.set(id, s);
    submitReport({ shelterId: id, metric: 'capacity', value: capacity, reportedAt: clock(), source: { role: ROLES.OFFICIAL_SYSTEM, id: 'registry' }, opId: `reg-${id}-cap` });
    if (accessibleCapacity !== undefined) s.accessibleCapacity = accessibleCapacity;
    return { ...s };
  }

  /* ---------------- ingest ---------------- */

  function validateValue(metric, value) {
    const m = METRICS[metric];
    if (!m) throw new ShelterReconError('unknown_metric', 'Unknown metric');
    if (m.kind === 'gauge') {
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1e7 || (m.unit === 'people' && !Number.isInteger(value))) throw new ShelterReconError('invalid_value', `${metric} must be a non-negative ${m.unit === 'people' ? 'whole ' : ''}number`);
    } else if (!m.values.includes(value)) throw new ShelterReconError('invalid_value', `${metric} must be one of ${m.values.join(', ')}`);
  }

  function submitReport(input, actor = null) {
    if (!input || typeof input !== 'object') throw new ShelterReconError('invalid_input', 'Report must be an object');
    const forbidden = findForbiddenFields(input);
    if (forbidden.length) throw new ShelterReconError('forbidden_field', 'Resident, personal or medical fields are not accepted; report counts only', { fields: forbidden });
    if (!salt) throw new ShelterReconError('no_salt', 'A salt of at least 16 characters is required');
    getShelter(input.shelterId);
    validateValue(input.metric, input.value);
    const role = input.source?.role;
    if (!Object.prototype.hasOwnProperty.call(SOURCE_TIERS, role)) throw new ShelterReconError('invalid_source', 'Unknown source role');
    if (!ID_RE.test(String(input.source?.id))) throw new ShelterReconError('invalid_source', 'source.id must be a short opaque id');
    if (role === ROLES.SHELTER_MANAGER && !(assignments[input.shelterId] || []).includes(input.source.id)) throw new ShelterReconError('not_assigned', 'This reporter is not assigned to that shelter');
    if (actor && actor.role !== role && actor.role !== ROLES.SYSTEM) throw new ShelterReconError('role_mismatch', 'Source role must match the acting role');
    const reportedMs = parseTime(input.reportedAt);
    if (reportedMs === null) throw new ShelterReconError('invalid_time', 'reportedAt must be a valid time');
    const nowMs = clock();
    const note = cleanNote(input.note, config.maxNoteLength);
    const key = canonicalJson({ s: input.shelterId, m: input.metric, v: input.value, t: token(input.source.id), at: Math.floor(reportedMs / (config.duplicateWindowMinutes * MIN)) });
    if (input.opId !== undefined) {
      if (!ID_RE.test(String(input.opId))) throw new ShelterReconError('invalid_op_id', 'opId must be a short id');
      if (seenOps.has(input.opId)) return { id: seenOps.get(input.opId), duplicate: true };
    }
    if (reportKeys.has(key)) return { id: null, duplicate: true };
    reportKeys.add(key);
    const problems = [];
    if (reportedMs > nowMs + config.clockSkewMinutes * MIN) problems.push('future_timestamp');
    const rec = {
      id: `r-${String(reports.length + 1).padStart(6, '0')}`,
      shelterId: input.shelterId,
      metric: input.metric,
      value: input.value,
      reportedAt: iso(reportedMs),
      receivedAt: iso(nowMs),
      source: { tier: role, rank: SOURCE_TIERS[role], reporter: token(input.source.id) },
      channel: input.channel === 'offline_batch' ? 'offline_batch' : 'direct',
      note,
      problems,
    };
    reports.push(rec);
    if (input.opId !== undefined) seenOps.set(input.opId, rec.id);
    log({ type: 'report', reportId: rec.id, shelterId: rec.shelterId, metric: rec.metric, tier: role, reporter: rec.source.reporter, problems });
    return { id: rec.id, duplicate: false, problems };
  }

  /** Offline / counter-assisted batch: bad items are reported, never dropped silently. */
  function ingestBatch(items, actor = null) {
    if (!Array.isArray(items)) throw new ShelterReconError('invalid_input', 'items must be a list');
    if (items.length > config.maxBatch) throw new ShelterReconError('batch_too_large', `At most ${config.maxBatch} items per batch`);
    return items.map((item, i) => {
      try {
        const out = submitReport({ ...item, channel: 'offline_batch' }, actor);
        return { index: i, opId: item?.opId ?? null, status: out.duplicate ? 'duplicate' : 'applied', id: out.id, problems: out.problems || [] };
      } catch (err) {
        return { index: i, opId: item?.opId ?? null, status: 'rejected', code: err.code || 'error', message: err.message };
      }
    });
  }

  /** Pull the official feed. A failing feed degrades the dashboard; it never blocks it. */
  async function syncOfficialFeed() {
    if (!feed) { feedState.degraded = true; feedState.lastError = 'no_feed_configured'; return { ok: false, applied: 0, error: feedState.lastError }; }
    try {
      const items = await feed();
      const res = ingestBatch((items || []).map((x) => ({ ...x, source: { role: ROLES.OFFICIAL_SYSTEM, id: x?.source?.id || 'feed' } })), { role: ROLES.SYSTEM });
      feedState.lastOkAt = iso(clock());
      feedState.degraded = false;
      feedState.lastError = null;
      return { ok: true, applied: res.filter((r) => r.status === 'applied').length, rejected: res.filter((r) => r.status === 'rejected').length };
    } catch (err) {
      feedState.degraded = true;
      feedState.lastError = String(err?.message || 'feed_error').slice(0, 80);
      log({ type: 'feed_failed', error: feedState.lastError });
      return { ok: false, applied: 0, error: feedState.lastError };
    }
  }

  /* ---------------- reconciliation ---------------- */

  const BASE_CONFIDENCE = [0.3, 0.5, 0.7, 0.8, 0.95];

  /**
   * Reconcile one metric of one shelter. Returns the derived value, its status,
   * a confidence, a plain explanation and the ids of the reports it used.
   */
  function reconcile(shelterId, metric, atMs = clock()) {
    getShelter(shelterId);
    const m = METRICS[metric];
    if (!m) throw new ShelterReconError('unknown_metric', 'Unknown metric');
    const all = reports.filter((r) => r.shelterId === shelterId && r.metric === metric && !r.problems.includes('future_timestamp'));
    if (all.length === 0) return { shelterId, metric, value: null, status: 'no_data', confidence: 0, explanation: 'No report has been received.', used: [], lastKnownAt: null };
    const ageMin = (r) => (atMs - parseTime(r.reportedAt)) / MIN;
    const fresh = all.filter((r) => ageMin(r) <= m.maxAgeMinutes);
    if (fresh.length === 0) {
      const last = [...all].sort((a, b) => parseTime(b.reportedAt) - parseTime(a.reportedAt) || b.id.localeCompare(a.id))[0];
      return { shelterId, metric, value: last.value, status: 'stale', confidence: round3(0.1), explanation: `Last report is ${Math.floor(ageMin(last))} minutes old, older than the ${m.maxAgeMinutes} minute freshness limit; field validation is needed.`, used: [last.id], lastKnownAt: last.reportedAt };
    }
    // Choose by tier, then recency, then id (deterministic).
    const ranked = [...fresh].sort((a, b) => b.source.rank - a.source.rank || parseTime(b.reportedAt) - parseTime(a.reportedAt) || b.id.localeCompare(a.id));
    const best = ranked[0];
    const same = (a, b) => (m.kind === 'gauge' ? withinTolerance(a, b, config.toleranceRelative, config.toleranceAbsolute) : a === b);
    const agreeing = new Set([best.source.reporter]);
    const disagreeing = [];
    for (const r of ranked.slice(1)) {
      if (r.source.reporter === best.source.reporter) continue;
      if (same(r.value, best.value)) agreeing.add(r.source.reporter);
      else if (r.source.rank >= 1 || r.source.rank === best.source.rank) disagreeing.push(r);
    }
    const corroborations = agreeing.size - 1;
    const conflict = disagreeing.length > 0 && (best.source.rank < SOURCE_TIERS.validator);
    const freshness = Math.min(1, ageMin(best) / m.maxAgeMinutes);
    let confidence = BASE_CONFIDENCE[best.source.rank] + 0.1 * corroborations - 0.2 * freshness - (conflict ? 0.2 : 0);
    confidence = round3(Math.max(0.05, Math.min(1, confidence)));
    const status = conflict ? 'conflict' : corroborations >= 1 ? 'confirmed' : 'single_source';
    const bits = [`Used the ${best.source.tier} report from ${Math.floor(ageMin(best))} minutes ago`];
    if (corroborations) bits.push(`${corroborations} other independent source(s) agree`);
    if (conflict) bits.push(`${disagreeing.length} fresh report(s) disagree: ${disagreeing.map((d) => d.value).join(', ')}`);
    return { shelterId, metric, value: best.value, status, confidence, explanation: `${bits.join('; ')}.`, used: [best.id, ...ranked.slice(1).filter((r) => same(r.value, best.value) && r.source.reporter !== best.source.reporter).map((r) => r.id)], lastKnownAt: best.reportedAt, ...(conflict ? { conflictingValues: disagreeing.map((d) => ({ id: d.id, value: d.value, tier: d.source.tier })) } : {}) };
  }

  /* ---------------- rules and flags ---------------- */

  function coverDays(shelterId, metric, atMs) {
    const stock = reconcile(shelterId, metric, atMs);
    const occ = reconcile(shelterId, 'occupancy', atMs);
    if (stock.value === null || occ.value === null) return null;
    const people = occ.value;
    const perDay = config.perPersonPerDay[metric];
    if (perDay !== undefined) {
      if (people === 0) return { days: Infinity, stock, occ };
      return { days: stock.value / (people * perDay), stock, occ };
    }
    const once = config.perPersonOnce[metric];
    if (once !== undefined) return { ratio: people === 0 ? Infinity : stock.value / (people * once), stock, occ };
    return null;
  }

  function evaluate(atMs = clock()) {
    const found = [];
    const add = (shelterId, rule, metric, severity, explanation, evidence) => found.push({ id: `${shelterId}:${rule}:${metric || '-'}`, shelterId, rule, metric: metric || null, severity, explanation, evidence });
    for (const s of [...shelters.values()].sort((a, b) => a.id.localeCompare(b.id))) {
      const cap = reconcile(s.id, 'capacity', atMs);
      const occ = reconcile(s.id, 'occupancy', atMs);
      for (const metric of Object.keys(METRICS)) {
        const r = metric === 'capacity' ? cap : metric === 'occupancy' ? occ : reconcile(s.id, metric, atMs);
        if (r.status === 'stale') add(s.id, 'stale_report', metric, 'warning', r.explanation, r.used);
        if (r.status === 'conflict') add(s.id, 'conflicting_reports', metric, 'warning', r.explanation, r.used.concat((r.conflictingValues || []).map((c) => c.id)));
        if (r.status === 'no_data' && ['occupancy', 'water_litres', 'food_meals'].includes(metric)) add(s.id, 'no_report', metric, 'warning', 'No report has ever been received for this metric.', []);
      }
      if (occ.value !== null && cap.value !== null && cap.value > 0 && occ.status !== 'stale') {
        const ratio = occ.value / cap.value;
        if (ratio > config.overCapacityCritical) add(s.id, 'over_capacity', 'occupancy', 'critical', `Occupancy ${occ.value} is ${Math.round(ratio * 100)}% of capacity ${cap.value}.`, occ.used);
        else if (ratio > config.overCapacityWarn) add(s.id, 'over_capacity', 'occupancy', 'warning', `Occupancy ${occ.value} is above capacity ${cap.value}.`, occ.used);
      }
      // Sudden occupancy jump between consecutive reports inside the jump window.
      const occReports = reports.filter((r) => r.shelterId === s.id && r.metric === 'occupancy' && !r.problems.length).sort((a, b) => parseTime(a.reportedAt) - parseTime(b.reportedAt));
      for (let i = 1; i < occReports.length; i += 1) {
        const a = occReports[i - 1];
        const b = occReports[i];
        const gap = (parseTime(b.reportedAt) - parseTime(a.reportedAt)) / MIN;
        if (gap <= config.jumpWindowMinutes && atMs - parseTime(b.reportedAt) <= METRICS.occupancy.maxAgeMinutes * MIN && a.value > 0 && Math.abs(b.value - a.value) / a.value > config.jumpRelative && !withinTolerance(a.value, b.value, config.toleranceRelative, config.toleranceAbsolute)) {
          add(s.id, 'implausible_jump', 'occupancy', 'warning', `Occupancy went from ${a.value} to ${b.value} in ${Math.round(gap)} minutes.`, [a.id, b.id]);
        }
      }
      for (const metric of Object.keys(config.perPersonPerDay)) {
        const c = coverDays(s.id, metric, atMs);
        if (!c || c.stock.status === 'stale' || c.occ.status === 'stale') continue;
        if (c.days < config.coverCriticalDays) add(s.id, 'shortage', metric, 'critical', `${metric} cover is about ${round3(c.days)} days at the current occupancy (placeholder consumption rate).`, c.stock.used.concat(c.occ.used));
        else if (c.days < config.coverWarnDays) add(s.id, 'shortage', metric, 'warning', `${metric} cover is about ${round3(c.days)} days at the current occupancy (placeholder consumption rate).`, c.stock.used.concat(c.occ.used));
      }
      for (const metric of Object.keys(config.perPersonOnce)) {
        const c = coverDays(s.id, metric, atMs);
        if (c && c.stock.status !== 'stale' && c.occ.status !== 'stale' && c.ratio < 1) add(s.id, 'shortage', metric, 'warning', `${metric}: ${c.stock.value} items for ${c.occ.value} people.`, c.stock.used.concat(c.occ.used));
      }
      for (const metric of ['power_status', 'water_service', 'sanitation_service', 'medical_desk']) {
        const r = reconcile(s.id, metric, atMs);
        if (r.status !== 'stale' && r.value === 'down') add(s.id, 'service_down', metric, 'critical', `${metric} reported down.`, r.used);
      }
      const vol = reconcile(s.id, 'volunteers_on_duty', atMs);
      if (vol.value !== null && occ.value !== null && vol.status !== 'stale' && occ.status !== 'stale') {
        if (vol.value === 0 && occ.value > 0) add(s.id, 'volunteer_gap', 'volunteers_on_duty', 'warning', 'No volunteers on duty while people are sheltered.', vol.used.concat(occ.used));
        else if (vol.value > 0 && occ.value / vol.value > config.peoplePerVolunteerWarn) add(s.id, 'volunteer_gap', 'volunteers_on_duty', 'warning', `${round3(occ.value / vol.value)} people per volunteer (placeholder threshold ${config.peoplePerVolunteerWarn}).`, vol.used.concat(occ.used));
      }
    }
    const activeIds = new Set();
    const created = [];
    for (const f of found) {
      activeIds.add(f.id);
      const existing = flags.get(f.id);
      if (existing) { existing.active = true; existing.severity = f.severity; existing.explanation = f.explanation; existing.evidence = f.evidence; continue; }
      const flag = { ...f, active: true, raisedAt: iso(atMs), advisory: true, taskId: null };
      flags.set(f.id, flag);
      created.push(f.id);
      log({ type: 'flag_raised', flagId: f.id, severity: f.severity });
      queue({ kind: 'flag', flagId: f.id, shelterId: f.shelterId, severity: f.severity });
      if (['stale_report', 'conflicting_reports', 'over_capacity', 'shortage', 'implausible_jump', 'service_down', 'no_report'].includes(f.rule)) openTask(flag, atMs);
    }
    for (const flag of flags.values()) if (flag.active && !activeIds.has(flag.id)) { flag.active = false; flag.clearedAt = iso(atMs); log({ type: 'flag_condition_cleared', flagId: flag.id }); }
    return { raised: created.sort(), active: [...flags.values()].filter((f) => f.active).length };
  }

  /* ---------------- field validation tasks ---------------- */

  function openTask(flag, atMs) {
    taskCounter += 1;
    const t = { id: `vt-${String(taskCounter).padStart(5, '0')}`, flagId: flag.id, shelterId: flag.shelterId, metric: flag.metric, state: 'open', dueAt: iso(atMs + config.validationDueMinutes * MIN), assignedTo: null, history: [] };
    tasks.set(t.id, t);
    flag.taskId = t.id;
    log({ type: 'validation_task_opened', taskId: t.id, flagId: flag.id });
  }

  function assignTask(taskId, validatorId, actor) {
    if (![ROLES.COORDINATOR, ROLES.REVIEWER].includes(actor?.role)) throw new ShelterReconError('forbidden', 'Only a coordinator or reviewer can assign validation');
    if (!ID_RE.test(String(validatorId))) throw new ShelterReconError('invalid_id', 'validatorId must be a short id');
    const t = tasks.get(taskId);
    if (!t) throw new ShelterReconError('not_found', 'No such task');
    if (t.state !== 'open' && t.state !== 'assigned') throw new ShelterReconError('invalid_state', 'Task is not open');
    t.state = 'assigned';
    t.assignedTo = token(validatorId);
    t.history.push({ at: iso(clock()), event: 'assigned', byRole: actor.role });
    log({ type: 'validation_assigned', taskId, to: t.assignedTo, byRole: actor.role });
    return { ...t };
  }

  /** A validator's on-site observation is a new top-tier report; the flag is re-evaluated, never closed by hand. */
  function completeTask(taskId, { value, note }, validator) {
    const t = tasks.get(taskId);
    if (!t) throw new ShelterReconError('not_found', 'No such task');
    if (t.state !== 'assigned') throw new ShelterReconError('invalid_state', 'Task must be assigned first');
    if (token(validator.id) !== t.assignedTo) throw new ShelterReconError('forbidden', 'Only the assigned validator can complete this task');
    if (!t.metric) throw new ShelterReconError('invalid_state', 'Task has no metric');
    const out = submitReport({ shelterId: t.shelterId, metric: t.metric, value, reportedAt: clock(), source: { role: ROLES.VALIDATOR, id: validator.id }, note });
    t.state = 'validated';
    t.completedAt = iso(clock());
    t.reportId = out.id;
    t.history.push({ at: iso(clock()), event: 'validated', reportId: out.id });
    log({ type: 'validation_completed', taskId, reportId: out.id });
    evaluate();
    return { ...t };
  }

  /** Only a reviewer can dismiss a task, with a reason. */
  function dismissTask(taskId, reason, actor) {
    if (actor?.role !== ROLES.REVIEWER) throw new ShelterReconError('forbidden', 'Only a reviewer can dismiss a task');
    const t = tasks.get(taskId);
    if (!t) throw new ShelterReconError('not_found', 'No such task');
    const text = cleanNote(reason, config.maxNoteLength);
    if (!text) throw new ShelterReconError('reason_required', 'A reason is required');
    t.state = 'dismissed';
    t.history.push({ at: iso(clock()), event: 'dismissed', reason: text, byId: token(actor.id || 'reviewer') });
    log({ type: 'validation_dismissed', taskId, byRole: actor.role });
    return { ...t };
  }

  function overdueTasks(atMs = clock()) {
    return [...tasks.values()].filter((t) => ['open', 'assigned'].includes(t.state) && parseTime(t.dueAt) < atMs).map((t) => ({ id: t.id, flagId: t.flagId, minutesLate: Math.floor((atMs - parseTime(t.dueAt)) / MIN) })).sort((a, b) => b.minutesLate - a.minutesLate || a.id.localeCompare(b.id));
  }

  /* ---------------- disputes (correction / appeal) ---------------- */

  function fileDispute(flagId, { reason }, reporter) {
    const flag = flags.get(flagId);
    if (!flag) throw new ShelterReconError('not_found', 'No such flag');
    if (!reporter || !ID_RE.test(String(reporter.id))) throw new ShelterReconError('forbidden', 'A reporter id is required');
    if (reporter.role === ROLES.SHELTER_MANAGER && !(assignments[flag.shelterId] || []).includes(reporter.id)) throw new ShelterReconError('not_assigned', 'Not assigned to that shelter');
    if (![ROLES.SHELTER_MANAGER, ROLES.COORDINATOR].includes(reporter.role)) throw new ShelterReconError('forbidden', 'Only the shelter manager or a coordinator can dispute a flag');
    const text = cleanNote(reason, config.maxNoteLength);
    if (!text) throw new ShelterReconError('reason_required', 'A reason is required');
    disputeCounter += 1;
    const d = { id: `d-${String(disputeCounter).padStart(4, '0')}`, flagId, reason: text, filedBy: token(reporter.id), filedAt: iso(clock()), state: 'open', decidedBy: null };
    disputes.set(d.id, d);
    log({ type: 'dispute_filed', disputeId: d.id, flagId });
    return { ...d };
  }

  function decideDispute(disputeId, { upheld, note }, reviewer) {
    if (reviewer?.role !== ROLES.REVIEWER) throw new ShelterReconError('forbidden', 'Only a reviewer can decide a dispute');
    const d = disputes.get(disputeId);
    if (!d || d.state !== 'open') throw new ShelterReconError('not_found', 'No open dispute with that id');
    if (token(reviewer.id) === d.filedBy) throw new ShelterReconError('four_eyes', 'A reviewer cannot decide their own dispute');
    d.state = upheld ? 'upheld' : 'rejected';
    d.note = cleanNote(note, config.maxNoteLength);
    d.decidedBy = token(reviewer.id);
    d.decidedAt = iso(clock());
    // An upheld dispute marks the flag as under review; it still needs a validation to clear.
    if (upheld) flags.get(d.flagId).disputeUpheld = true;
    log({ type: 'dispute_decided', disputeId, upheld: !!upheld });
    return { ...d };
  }

  /* ---------------- dashboard ---------------- */

  function shelterStatus(shelterId, atMs = clock()) {
    const s = getShelter(shelterId);
    const metrics = {};
    for (const m of Object.keys(METRICS)) metrics[m] = reconcile(shelterId, m, atMs);
    const myFlags = [...flags.values()].filter((f) => f.shelterId === shelterId && f.active).sort((a, b) => a.id.localeCompare(b.id));
    return { shelter: { id: s.id, label: s.label, zone: s.zone, wardCell: s.wardCell }, metrics, flags: myFlags.map((f) => ({ id: f.id, rule: f.rule, metric: f.metric, severity: f.severity, explanation: f.explanation, taskId: f.taskId, disputeUpheld: !!f.disputeUpheld, advisory: true })) };
  }

  /**
   * Advisory redistribution hints: surplus shelters in the same zone that could
   * cover a deficit. A coordinator decides; nothing is moved or reserved here.
   */
  function suggestRedistribution(atMs = clock()) {
    const out = [];
    for (const metric of Object.keys(config.perPersonPerDay)) {
      const rows = [...shelters.values()].map((s) => ({ s, c: coverDays(s.id, metric, atMs) })).filter((x) => x.c && x.c.stock.status !== 'stale' && x.c.occ.status !== 'stale' && Number.isFinite(x.c.days));
      for (const needy of rows.filter((x) => x.c.days < config.coverWarnDays).sort((a, b) => a.s.id.localeCompare(b.s.id))) {
        const needPerDay = needy.c.occ.value * config.perPersonPerDay[metric];
        const deficit = Math.ceil(needPerDay * config.coverWarnDays - needy.c.stock.value);
        const donors = rows.filter((x) => x.s.zone === needy.s.zone && x.s.id !== needy.s.id && x.c.days > config.coverWarnDays * 2).sort((a, b) => b.c.days - a.c.days || a.s.id.localeCompare(b.s.id));
        for (const d of donors) {
          const spare = Math.floor(d.c.stock.value - d.c.occ.value * config.perPersonPerDay[metric] * config.coverWarnDays * 2);
          if (spare <= 0 || deficit <= 0) continue;
          out.push({ metric, from: d.s.id, to: needy.s.id, quantity: Math.min(spare, deficit), basis: `Donor has about ${round3(d.c.days)} days of cover, recipient about ${round3(needy.c.days)} days.`, advisory: true, needsHumanApproval: true, confidence: round3(Math.min(d.c.stock.confidence, needy.c.stock.confidence, d.c.occ.confidence, needy.c.occ.confidence)) });
          break;
        }
      }
    }
    return out.sort((a, b) => a.metric.localeCompare(b.metric) || a.to.localeCompare(b.to));
  }

  function dashboard(atMs = clock()) {
    const list = [...shelters.values()].sort((a, b) => a.id.localeCompare(b.id)).map((s) => shelterStatus(s.id, atMs));
    const zones = {};
    for (const x of list) {
      const z = zones[x.shelter.zone] || { zone: x.shelter.zone, shelters: 0, capacity: 0, occupancy: 0, unknownOccupancy: 0, criticalFlags: 0, warningFlags: 0 };
      z.shelters += 1;
      z.capacity += x.metrics.capacity.value || 0;
      if (x.metrics.occupancy.value === null || x.metrics.occupancy.status === 'stale') z.unknownOccupancy += 1; else z.occupancy += x.metrics.occupancy.value;
      for (const f of x.flags) { if (f.severity === 'critical') z.criticalFlags += 1; else z.warningFlags += 1; }
      zones[x.shelter.zone] = z;
    }
    return {
      schemaVersion: SCHEMA_VERSION,
      generatedAt: iso(atMs),
      feed: { ...feedState },
      note: 'Flags and suggestions are advisory. Figures marked stale or conflict need field validation.',
      zones: Object.values(zones).sort((a, b) => a.zone.localeCompare(b.zone)),
      shelters: list,
      suggestions: suggestRedistribution(atMs),
      openTasks: [...tasks.values()].filter((t) => ['open', 'assigned'].includes(t.state)).length,
      overdueTasks: overdueTasks(atMs),
    };
  }

  /** Public view: bands and service states only, small counts suppressed, with staleness. */
  function publicStatus(shelterId, language = 'en', atMs = clock()) {
    const s = getShelter(shelterId);
    const occ = reconcile(shelterId, 'occupancy', atMs);
    const cap = reconcile(shelterId, 'capacity', atMs);
    let band = 'unknown';
    if (occ.value !== null && cap.value && occ.status !== 'stale') {
      const ratio = occ.value / cap.value;
      band = ratio >= 1 ? 'full' : ratio >= 0.8 ? 'nearly_full' : 'has_space';
    }
    const table = locales[language] && missingLocaleKeys(locales[language]).length === 0 ? locales[language] : locales.en;
    const [headline, next] = table[band];
    const services = {};
    for (const m of ['power_status', 'water_service', 'sanitation_service', 'medical_desk']) {
      const r = reconcile(shelterId, m, atMs);
      services[m] = r.value === null || r.status === 'stale' ? 'unknown' : r.value;
    }
    return {
      shelter: { id: s.id, label: s.label, zone: s.zone },
      band, headline, nextStep: next, language: table === locales.en ? 'en' : language,
      peopleSheltered: occ.status === 'stale' ? null : suppressSmall(occ.value, config.minPublicCount),
      services,
      lastUpdated: occ.lastKnownAt,
      mayBeOutOfDate: occ.status === 'stale' || occ.status === 'no_data',
      nonDigitalOptions: [
        { channel: 'phone', text: 'Call the shelter helpline; staff can confirm space and direct you.' },
        { channel: 'counter', text: 'Ask at the nearest municipal counter or ward office.' },
        { channel: 'in_person', text: 'Go to the shelter; staff will not turn anyone away because of a dashboard figure.' },
      ],
      citations: ['workflow', 'standards', 'dispute'].map((k) => ({ id: sources[k].id, title: sources[k].title, url: sources[k].url, status: sources[k].status, lastVerified: sources[k].lastVerified })),
    };
  }

  /* ---------------- notifications ---------------- */

  function queue(body) {
    outbox.push({ id: `n-${outbox.length + 1}`, ...body, status: 'pending', attempts: 0 });
  }

  async function flushNotifications() {
    let sent = 0;
    let failed = 0;
    for (const n of outbox) {
      if (n.status === 'sent' || n.status === 'gave_up_use_phone_tree') continue;
      n.attempts += 1;
      try {
        if (!notifier) throw new Error('notifier_unavailable');
        await notifier({ kind: n.kind, flagId: n.flagId, shelterId: n.shelterId, severity: n.severity });
        n.status = 'sent';
        sent += 1;
      } catch {
        n.status = n.attempts >= 5 ? 'gave_up_use_phone_tree' : 'pending';
        failed += 1;
      }
    }
    return { sent, failed };
  }

  /* ---------------- retention ---------------- */

  /** Drop pseudonymous reporter tokens and notes from old reports; counts stay. */
  function purgeOldReports(atMs = clock()) {
    let n = 0;
    for (const r of reports) {
      if (atMs - parseTime(r.receivedAt) > config.retentionDaysAfterClose * DAY && !r.purged) { r.source = { tier: r.source.tier, rank: r.source.rank, reporter: null }; r.note = ''; r.purged = true; n += 1; }
    }
    if (n) log({ type: 'retention_purge', count: n });
    return n;
  }

  return {
    config, registerShelter, submitReport, ingestBatch, syncOfficialFeed, reconcile, evaluate, shelterStatus, dashboard, publicStatus,
    suggestRedistribution, assignTask, completeTask, dismissTask, overdueTasks, fileDispute, decideDispute, flushNotifications, purgeOldReports,
    listFlags: () => [...flags.values()].map((f) => ({ ...f })).sort((a, b) => a.id.localeCompare(b.id)),
    listTasks: () => [...tasks.values()].map((t) => ({ ...t })).sort((a, b) => a.id.localeCompare(b.id)),
    getReports: () => JSON.parse(JSON.stringify(reports)),
    getAudit: () => JSON.parse(JSON.stringify(audit)),
    verifyAudit: () => verifyAuditChain({ audit }),
    outboxSnapshot: () => JSON.parse(JSON.stringify(outbox)),
  };
}

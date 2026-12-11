/**
 * Government-form OCR review and correction workflow (#2735).
 *
 * A pure, dependency-free core that sits AFTER an OCR / layout engine. It never sees an
 * image or a document: it accepts the engine's extracted text and confidence per field,
 * and turns it into a reviewable, correctable form. The OCR engine itself is replaceable
 * and is not part of this module.
 *
 * What it guarantees:
 *  - Every value is shown with its confidence band and can be corrected. Low-confidence
 *    values cannot be bulk-confirmed. A person confirms or corrects each of them.
 *  - Format and cross-field checks only produce ISSUES. They never reject or block an
 *    applicant. The applicant can keep their value and acknowledge the issue.
 *  - Nothing is retained by default. A session is transient (TTL), values are wiped on
 *    submit, cancel or expiry, and only metadata and value-free analytics remain.
 *  - Identity numbers are masked on display and in logs. Biometric fields and raw
 *    image data are rejected on input. Aadhaar numbers get a checksum check only, never
 *    a lookup or a scrape.
 *  - Audit events and analytics carry field keys, bands, counts and edit-distance
 *    buckets, never field values.
 *  - If the OCR engine failed, `createManualSession` gives the same form with empty
 *    fields, so the applicant can still complete it.
 *
 * No storage, network or clock access happens here. Time is passed in.
 */

export const SERVICE_VERSION = 'form-ocr-review-1';
export const SCHEMA_VERSION = 1;

export const FIELD_TYPES = Object.freeze(['text', 'date', 'phone', 'pincode', 'email', 'aadhaar', 'number', 'enum']);

export const DEFAULT_CONFIG = Object.freeze({
  highMin: 0.9,
  mediumMin: 0.7,
  ttlMs: 15 * 60 * 1000,
  maxFields: 100,
  maxValueLength: 500,
  maxAuditEvents: 5000,
  minAnalyticsCount: 5,
});

const KEY_RE = /^[a-z][A-Za-z0-9_]{0,40}$/;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const BLOCKED_KEY_RE = /biometric|fingerprint|iris|faceimage|facescan|voiceprint|photo|image|selfie|signature/i;
const SCRIPT_RE = /^[A-Za-z]{3,12}$/;

export class FormOcrError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'FormOcrError';
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// Hashing (audit chain)
// ---------------------------------------------------------------------------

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
// Text helpers
// ---------------------------------------------------------------------------

// First code point of each Unicode decimal-digit block we map to ASCII (Latin, Arabic-Indic,
// Extended Arabic-Indic, Devanagari, Bengali, Gurmukhi, Gujarati, Odia, Tamil, Telugu,
// Kannada, Malayalam).
const DIGIT_ZEROS = [0x30, 0x660, 0x6f0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66];

/** Map native-script digits to ASCII digits. Other characters are kept. */
export function toAsciiDigits(text) {
  let out = '';
  for (const ch of String(text ?? '')) {
    const cp = ch.codePointAt(0);
    const zero = DIGIT_ZEROS.find((z) => cp >= z && cp <= z + 9);
    out += zero === undefined ? ch : String(cp - zero);
  }
  return out;
}

function stripControl(str) {
  let out = '';
  for (const ch of str) {
    const code = ch.codePointAt(0);
    const control = code < 0x20 || (code >= 0x7f && code <= 0x9f) || (code >= 0x200b && code <= 0x200f) || (code >= 0x2028 && code <= 0x202e) || code === 0xfeff;
    out += control ? ' ' : ch;
  }
  return out;
}

export function normalizeValue(text, type) {
  let v = stripControl(String(text ?? '').normalize('NFKC')).replace(/\s+/g, ' ').trim();
  if (['date', 'phone', 'pincode', 'aadhaar', 'number'].includes(type)) v = toAsciiDigits(v);
  if (type === 'phone' || type === 'aadhaar' || type === 'pincode') v = v.replace(/[\s-]/g, '');
  if (type === 'email') v = v.toLowerCase();
  return v;
}

/** Levenshtein distance, capped for safety. */
export function editDistance(a, b, cap = 200) {
  const x = [...String(a)].slice(0, cap);
  const y = [...String(b)].slice(0, cap);
  let prev = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i += 1) {
    const cur = [i];
    for (let j = 1; j <= y.length; j += 1) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[y.length];
}

function distanceBucket(d) {
  if (d === 0) return 'none';
  if (d <= 2) return 'small';
  if (d <= 6) return 'medium';
  return 'large';
}

// ---------------------------------------------------------------------------
// Verhoeff checksum (used for the 12-digit identity number format check)
// ---------------------------------------------------------------------------

const V_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5], [2, 3, 4, 0, 1, 7, 8, 9, 5, 6], [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1], [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4], [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const V_P = [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4]];
for (let i = 2; i < 8; i += 1) V_P.push(V_P[1].map((_, j) => V_P[i - 1][V_P[1][j]]));
const V_INV = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9];

/** True if the digit string passes the Verhoeff check. This is a format check only. */
export function verhoeffValid(digits) {
  if (!/^\d+$/.test(digits)) return false;
  let c = 0;
  const rev = [...digits].reverse();
  for (let i = 0; i < rev.length; i += 1) c = V_D[c][V_P[i % 8][Number(rev[i])]];
  return c === 0;
}

/** Check digit for a digit string (test helper and form-design helper). */
export function verhoeffCheckDigit(digits) {
  let c = 0;
  const rev = [...digits].reverse();
  for (let i = 0; i < rev.length; i += 1) c = V_D[c][V_P[(i + 1) % 8][Number(rev[i])]];
  return V_INV[c];
}

// ---------------------------------------------------------------------------
// Parsing and validation of single values (issues, never rejections)
// ---------------------------------------------------------------------------

/** Parse dd/mm/yyyy, dd-mm-yyyy, dd.mm.yyyy or yyyy-mm-dd to ISO yyyy-mm-dd, or null. */
export function parseDate(text) {
  const s = toAsciiDigits(String(text ?? '')).trim();
  let y;
  let m;
  let d;
  let r = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (r) {
    d = Number(r[1]);
    m = Number(r[2]);
    y = Number(r[3]);
  } else {
    r = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
    if (!r) return null;
    y = Number(r[1]);
    m = Number(r[2]);
    d = Number(r[3]);
  }
  if (m < 1 || m > 12 || d < 1 || y < 1000) return null;
  const dim = [31, y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
  if (d > dim) return null;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Issues for one normalised value. Each issue: { code, severity: 'check' | 'info' }. */
export function checkValue(def, value, nowMs) {
  const issues = [];
  if (value === '') {
    if (def.required) issues.push({ code: 'required_empty', severity: 'check' });
    return issues;
  }
  switch (def.type) {
    case 'date': {
      const iso = parseDate(value);
      if (!iso) issues.push({ code: 'date_format', severity: 'check' });
      else if (Date.parse(iso) > nowMs) issues.push({ code: 'date_in_future', severity: 'check' });
      break;
    }
    case 'phone':
      if (!/^(\+91)?[6-9]\d{9}$/.test(value)) issues.push({ code: 'phone_format', severity: 'check' });
      break;
    case 'pincode':
      if (!/^[1-9]\d{5}$/.test(value)) issues.push({ code: 'pincode_format', severity: 'check' });
      break;
    case 'email':
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) issues.push({ code: 'email_format', severity: 'check' });
      break;
    case 'aadhaar':
      if (!/^[2-9]\d{11}$/.test(value)) issues.push({ code: 'id_number_format', severity: 'check' });
      else if (!verhoeffValid(value)) issues.push({ code: 'id_number_checksum', severity: 'check' });
      break;
    case 'number':
      if (!/^-?\d+(\.\d+)?$/.test(value)) issues.push({ code: 'number_format', severity: 'check' });
      break;
    case 'enum':
      if (!def.options.includes(value)) issues.push({ code: 'not_in_list', severity: 'check' });
      break;
    default:
      break;
  }
  if (def.maxLength && [...value].length > def.maxLength) issues.push({ code: 'too_long', severity: 'check' });
  return issues;
}

const MASKED_TYPES = ['aadhaar'];

/** Display form: identity numbers are masked to the last four digits. */
export function maskForDisplay(def, value) {
  if (!MASKED_TYPES.includes(def.type) || value === '') return value;
  const tail = value.slice(-4);
  return `${'X'.repeat(Math.max(0, value.length - 4))}${tail}`;
}

// ---------------------------------------------------------------------------
// Schema validation
// ---------------------------------------------------------------------------

/**
 * Validate a form schema:
 *  { id, version, title, fields: [{ key, label, type, required?, options?, maxLength? }],
 *    crossChecks?: [{ id, type: 'order', a, b } | { id, type: 'age_matches_dob', dob, age }] }
 */
export function validateSchema(input, config = DEFAULT_CONFIG) {
  const errors = [];
  const s = input && typeof input === 'object' ? input : {};
  if (typeof s.id !== 'string' || !ID_RE.test(s.id)) errors.push('id');
  if (!Number.isInteger(s.version) || s.version < 1) errors.push('version');
  if (!Array.isArray(s.fields) || s.fields.length === 0 || s.fields.length > config.maxFields) errors.push('fields');
  const fields = [];
  const keys = new Set();
  for (const f of Array.isArray(s.fields) ? s.fields : []) {
    const ok =
      f && typeof f.key === 'string' && KEY_RE.test(f.key) && !BLOCKED_KEY_RE.test(f.key) && !keys.has(f.key) &&
      typeof f.label === 'string' && f.label.trim() !== '' && f.label.length <= 120 && FIELD_TYPES.includes(f.type) &&
      (f.type !== 'enum' || (Array.isArray(f.options) && f.options.length > 0 && f.options.length <= 100 && f.options.every((o) => typeof o === 'string')));
    if (!ok) {
      errors.push(`field:${f && f.key}`);
      continue;
    }
    keys.add(f.key);
    fields.push({ key: f.key, label: f.label, type: f.type, required: f.required === true, options: f.type === 'enum' ? f.options.slice() : undefined, maxLength: Number.isInteger(f.maxLength) && f.maxLength > 0 ? f.maxLength : undefined });
  }
  const crossChecks = [];
  for (const c of Array.isArray(s.crossChecks) ? s.crossChecks : []) {
    const typeOk = c && (c.type === 'order' ? keys.has(c.a) && keys.has(c.b) : c.type === 'age_matches_dob' ? keys.has(c.dob) && keys.has(c.age) : false);
    if (!typeOk || typeof c.id !== 'string' || !ID_RE.test(c.id)) errors.push(`crossCheck:${c && c.id}`);
    else crossChecks.push({ ...c });
  }
  if (errors.length) return { ok: false, errors, value: null };
  return { ok: true, errors: [], value: { id: s.id, version: s.version, title: typeof s.title === 'string' ? s.title.slice(0, 200) : s.id, fields, crossChecks } };
}

// ---------------------------------------------------------------------------
// Session
// ---------------------------------------------------------------------------

function looksLikeRawMedia(v) {
  if (typeof v === 'string') return /^data:[^,]{0,80};base64,/i.test(v) || v.length > 5000;
  return ArrayBuffer.isView(v) || v instanceof ArrayBuffer || (typeof Blob !== 'undefined' && v instanceof Blob);
}

/**
 * Create a transient review session.
 *  schema         validated schema (from validateSchema().value) or a raw schema
 *  ocr            { engine: { name, version }, fields: [{ key, text, confidence (0-1), script? }] } or null
 *  options        { now, config, bandsByScript: { Deva: { highMin, mediumMin } } }
 * If `ocr` is null or unusable the session is in manual mode and every field is empty.
 */
export function createReviewSession(schemaInput, ocr, options = {}) {
  const config = { ...DEFAULT_CONFIG, ...(options.config || {}) };
  if (!(config.mediumMin >= 0 && config.mediumMin <= config.highMin && config.highMin <= 1)) throw new FormOcrError('bad_config', 'mediumMin <= highMin within 0..1 required');
  const vs = validateSchema(schemaInput, config);
  if (!vs.ok) throw Object.assign(new FormOcrError('bad_schema', 'schema failed validation'), { errors: vs.errors });
  const schema = vs.value;
  const now = options.now || (() => Date.now());
  const startedAt = now();
  const audit = [];
  let seq = 0;
  let wiped = false;
  let state = 'open'; // open | submitted | cancelled | expired
  const fields = new Map();
  const defs = new Map(schema.fields.map((f) => [f.key, f]));
  const sessionId = `ocr-${sha256Hex(`${schema.id}:${startedAt}:${options.sessionSalt || ''}`).slice(0, 16)}`;

  function record(type, extra = {}) {
    seq += 1;
    const prevHash = audit.length ? audit[audit.length - 1].hash : '0'.repeat(64);
    const body = { seq, at: now(), type, sessionId, serviceVersion: SERVICE_VERSION, schemaId: schema.id, schemaVersion: schema.version, ...extra, prevHash };
    body.hash = sha256Hex(JSON.stringify(body));
    audit.push(body);
    if (audit.length > config.maxAuditEvents) audit.shift();
  }

  function bandFor(confidence, script) {
    const b = (options.bandsByScript && options.bandsByScript[script]) || config;
    if (confidence >= b.highMin) return 'high';
    if (confidence >= b.mediumMin) return 'medium';
    return 'low';
  }

  function live() {
    if (state === 'open' && now() - startedAt > config.ttlMs) {
      wipe();
      state = 'expired';
      record('expired');
    }
    if (state !== 'open') throw new FormOcrError(state === 'expired' ? 'expired' : 'closed', `session is ${state}`);
  }

  function wipe() {
    for (const f of fields.values()) {
      f.value = '';
      f.original = '';
    }
    wiped = true;
  }

  // Engine info and field intake.
  const engine = { name: 'none', version: 'none' };
  let mode = 'manual';
  let ingestedCount = 0;
  let droppedCount = 0;
  const valid =
    ocr && typeof ocr === 'object' && Array.isArray(ocr.fields) && ocr.engine && typeof ocr.engine.name === 'string' && typeof ocr.engine.version === 'string' && ocr.fields.length <= config.maxFields * 4;
  if (valid) {
    engine.name = ocr.engine.name.slice(0, 40);
    engine.version = ocr.engine.version.slice(0, 40);
    mode = 'ocr';
  }
  for (const def of schema.fields) {
    fields.set(def.key, { def, value: '', original: '', confidence: null, band: 'none', script: null, status: 'pending', source: 'manual', issues: [], acknowledged: [], editDistance: 0 });
  }
  if (valid) {
    for (const item of ocr.fields) {
      const okItem =
        item && typeof item.key === 'string' && defs.has(item.key) && typeof item.text === 'string' && !looksLikeRawMedia(item.text) &&
        typeof item.confidence === 'number' && item.confidence >= 0 && item.confidence <= 1 && (item.script === undefined || (typeof item.script === 'string' && SCRIPT_RE.test(item.script)));
      if (!okItem || fields.get(item.key).source === 'ocr') {
        droppedCount += 1;
        continue;
      }
      const f = fields.get(item.key);
      const text = normalizeValue(item.text.slice(0, config.maxValueLength), f.def.type);
      f.value = text;
      f.original = text;
      f.confidence = Math.round(item.confidence * 1000) / 1000;
      f.script = item.script || null;
      f.band = bandFor(item.confidence, item.script);
      f.source = 'ocr';
      f.status = 'needs_review';
      ingestedCount += 1;
    }
  }
  for (const f of fields.values()) f.issues = checkValue(f.def, f.value, now());
  record('session_started', { mode, engineName: engine.name, engineVersion: engine.version, ingested: ingestedCount, dropped: droppedCount });

  function crossIssues() {
    const out = [];
    for (const c of schema.crossChecks) {
      if (c.type === 'order') {
        const a = parseDate(fields.get(c.a).value);
        const b = parseDate(fields.get(c.b).value);
        if (a && b && a > b) out.push({ id: c.id, code: 'dates_out_of_order', fields: [c.a, c.b], severity: 'check' });
      } else {
        const dob = parseDate(fields.get(c.dob).value);
        const ageText = fields.get(c.age).value;
        if (dob && /^\d{1,3}$/.test(ageText)) {
          const nowD = new Date(now());
          const [y, m, d] = dob.split('-').map(Number);
          let age = nowD.getUTCFullYear() - y;
          if (nowD.getUTCMonth() + 1 < m || (nowD.getUTCMonth() + 1 === m && nowD.getUTCDate() < d)) age -= 1;
          if (Math.abs(age - Number(ageText)) > 1) out.push({ id: c.id, code: 'age_dob_mismatch', fields: [c.dob, c.age], severity: 'check' });
        }
      }
    }
    return out;
  }

  const get = (key) => {
    const f = fields.get(key);
    if (!f) throw new FormOcrError('unknown_field', 'unknown field');
    return f;
  };

  function fieldView(f) {
    return {
      key: f.def.key,
      label: f.def.label,
      type: f.def.type,
      required: f.def.required,
      displayValue: maskForDisplay(f.def, f.value),
      masked: MASKED_TYPES.includes(f.def.type) && f.value !== '',
      confidence: f.confidence,
      band: f.band,
      script: f.script,
      source: f.source,
      status: f.status,
      issues: f.issues.map((i) => ({ ...i, acknowledged: f.acknowledged.includes(i.code) })),
    };
  }

  const api = {
    sessionId,
    get mode() {
      return mode;
    },
    get state() {
      return state;
    },

    /** Field list for the UI. Identity numbers are masked. */
    view() {
      live();
      return { sessionId, schemaId: schema.id, mode, engine: { ...engine }, expiresAt: startedAt + config.ttlMs, fields: schema.fields.map((d) => fieldView(fields.get(d.key))), crossIssues: crossIssues() };
    },

    /** The unmasked value, for the one field the person is currently editing. */
    reveal(key) {
      live();
      record('revealed', { field: key });
      return get(key).value;
    },

    /** Confirm a value as shown. Low-confidence values are confirmed one by one. */
    confirm(key) {
      live();
      const f = get(key);
      f.status = 'confirmed';
      record('confirmed', { field: key, band: f.band });
      return fieldView(f);
    },

    /** Confirm all fields in the high band in one step. Medium and low are never included. */
    confirmHighConfidence() {
      live();
      const keys = [];
      for (const f of fields.values()) {
        if (f.source === 'ocr' && f.band === 'high' && f.status === 'needs_review' && f.issues.length === 0) {
          f.status = 'confirmed';
          keys.push(f.def.key);
        }
      }
      record('bulk_confirmed_high', { count: keys.length });
      return keys;
    },

    /** Replace a value. Works for OCR fields and for fields the engine missed. */
    correct(key, text) {
      live();
      const f = get(key);
      if (typeof text !== 'string' || looksLikeRawMedia(text)) throw new FormOcrError('bad_value', 'text required');
      const next = normalizeValue(text.slice(0, config.maxValueLength), f.def.type);
      const dist = editDistance(f.original, next);
      f.value = next;
      f.status = 'corrected';
      f.editDistance = dist;
      f.acknowledged = [];
      f.issues = checkValue(f.def, next, now());
      record('corrected', { field: key, band: f.band, source: f.source, distance: distanceBucket(dist) });
      return fieldView(f);
    },

    /** Keep a value despite a format issue. Issues never block, they only need a look. */
    acknowledge(key, code) {
      live();
      const f = get(key);
      if (!f.issues.some((i) => i.code === code)) throw new FormOcrError('no_such_issue', 'no such issue on this field');
      if (!f.acknowledged.includes(code)) f.acknowledged.push(code);
      record('acknowledged', { field: key, issue: code });
      return fieldView(f);
    },

    /** What still needs a person before submit. Empty lists mean ready. */
    readiness() {
      live();
      const unreviewed = [];
      const unacknowledged = [];
      for (const f of fields.values()) {
        if (f.status === 'needs_review' || (f.status === 'pending' && f.def.required)) unreviewed.push(f.def.key);
        for (const i of f.issues) if (!f.acknowledged.includes(i.code) && f.status !== 'pending') unacknowledged.push({ field: f.def.key, code: i.code });
      }
      const cross = crossIssues();
      return { ready: unreviewed.length === 0 && unacknowledged.length === 0, unreviewed, unacknowledged, crossIssues: cross };
    },

    /**
     * Submit. Returns the values for the caller to hand to the application backend, then
     * wipes the session. Cross-field issues are returned as notes and do not block.
     * An empty required field is allowed only after its "required_empty" issue is
     * acknowledged, so the applicant is never silently rejected or silently passed.
     */
    submit() {
      live();
      const r = api.readiness();
      if (!r.ready) throw Object.assign(new FormOcrError('not_ready', 'every field needs a person to confirm or correct it'), { readiness: r });
      const values = {};
      for (const f of fields.values()) values[f.def.key] = f.value;
      const stats = api.analytics();
      record('submitted', { fields: schema.fields.length, corrected: stats.totals.corrected, mode });
      const notes = r.crossIssues;
      wipe();
      state = 'submitted';
      return { values, notes, analytics: stats };
    },

    cancel() {
      if (state !== 'open') return;
      wipe();
      state = 'cancelled';
      record('cancelled');
    },

    /** Value-free correction analytics for this session. */
    analytics() {
      const perField = {};
      const totals = { shown: 0, corrected: 0 };
      for (const f of fields.values()) {
        if (f.source !== 'ocr') continue;
        const corrected = f.status === 'corrected' && f.value !== f.original ? 1 : 0;
        perField[f.def.key] = { band: f.band, script: f.script, corrected, distance: distanceBucket(f.editDistance) };
        totals.shown += 1;
        totals.corrected += corrected;
      }
      return { schemaId: schema.id, schemaVersion: schema.version, engineName: engine.name, engineVersion: engine.version, mode, perField, totals };
    },

    /**
     * Spoken or screen-reader text for one field, from a replaceable catalog. `value` and
     * `empty` (#2755) are optional catalog keys so the whole sentence can be translated;
     * their defaults give the same English text as before.
     */
    announce(key, catalog = {}) {
      live();
      const f = get(key);
      const c = { read: 'Read from your document', manual: 'Not read, please type it', high: 'high confidence', medium: 'medium confidence, please check', low: 'low confidence, please check carefully', value: 'Value', empty: 'empty', ...catalog };
      const how = f.source === 'ocr' ? `${c.read}, ${c[f.band]}.` : `${c.manual}.`;
      const shown = f.value === '' ? c.empty : maskForDisplay(f.def, f.value);
      return `${f.def.label}. ${how} ${c.value}: ${shown}.`;
    },

    auditLog() {
      return audit.map((e) => ({ ...e }));
    },

    get wiped() {
      return wiped;
    },
  };
  return api;
}

/** Manual-entry session for when the OCR engine failed or is unavailable. */
export function createManualSession(schema, options = {}) {
  return createReviewSession(schema, null, options);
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

/**
 * Merge session analytics into per-field, per-band, per-script correction rates. Groups
 * smaller than `minCount` are suppressed so a small group cannot identify a person.
 */
export function aggregateAnalytics(list, { minCount = DEFAULT_CONFIG.minAnalyticsCount } = {}) {
  const groups = new Map();
  for (const a of list) {
    for (const [field, p] of Object.entries(a.perField || {})) {
      const key = `${a.schemaId}|${a.engineName}@${a.engineVersion}|${field}|${p.band}|${p.script || 'unknown'}`;
      const g = groups.get(key) || { schemaId: a.schemaId, engine: `${a.engineName}@${a.engineVersion}`, field, band: p.band, script: p.script || 'unknown', shown: 0, corrected: 0 };
      g.shown += 1;
      g.corrected += p.corrected;
      groups.set(key, g);
    }
  }
  const rows = [];
  let suppressed = 0;
  for (const g of [...groups.values()].sort((x, y) => (`${x.schemaId}${x.engine}${x.field}${x.band}${x.script}` < `${y.schemaId}${y.engine}${y.field}${y.band}${y.script}` ? -1 : 1))) {
    if (g.shown < minCount) suppressed += 1;
    else rows.push({ ...g, correctionRate: Math.round((g.corrected / g.shown) * 1000) / 1000 });
  }
  return { rows, suppressedGroups: suppressed };
}

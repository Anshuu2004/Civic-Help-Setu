/**
 * Accessible-footpath obstruction and broken-ramp audit (#2722): obstruction, missing
 * tactile paving, ramp defect and encroachment suggestions from photos taken by
 * residents and trained auditors, combined with a rules checklist against a
 * configurable accessibility profile and optional manual measurements. The output is
 * a reviewable record and a remediation ticket, never a legal finding.
 *
 * What this module is: the deterministic core between an upload/segmentation step and
 * a human review queue. It validates and minimises a submission, gates on image
 * quality and privacy redaction, calibrates and thresholds model output, evaluates the
 * checklist (manual measurements decide pass or fail, model estimates can only ask for
 * a review), routes to the ward, groups duplicates, keeps a hash-chained audit trail
 * and supports reviewer override and appeal.
 *
 * What it is not: it contains no image processing, no segmentation model and no
 * accessibility standard. The profile with the numeric limits is supplied by the
 * deploying authority, with its source; this module ships none. Wheelchair-user
 * testing has not been done.
 *
 * Wiring to the app (routes, queue, map and ticket screens) is a follow-up; this file
 * is not imported by any existing page.
 */

export const MODULE_VERSION = '1.0.0';

export const DOMAIN = Object.freeze({
  id: 'footpath_access',
  issue: 2722,
  rulesetVersion: 'footpath-access-rules-1',
  classes: Object.freeze({
    obstruction: Object.freeze({ label: 'Obstruction on the footpath', threshold: 0.6 }),
    missing_tactile: Object.freeze({ label: 'Missing or broken tactile paving', threshold: 0.55 }),
    ramp_defect: Object.freeze({ label: 'Steep or broken curb ramp', threshold: 0.55 }),
    encroachment: Object.freeze({ label: 'Encroachment on the walking space', threshold: 0.6 }),
  }),
  extraSubmissionKeys: Object.freeze(['measurements', 'submitterKind']),
  // Placeholders to be set by the owning authority after legal review.
  retention: Object.freeze({ rejectedDays: 7, mediaDays: 180, recordDays: 1095 }),
  // Checklist items. The limits come from the supplied profile, never from this file.
  checklistItems: Object.freeze({
    rampSlopePct: Object.freeze({ kind: 'max', label: 'Ramp slope (percent)', min: 0, max: 100 }),
    clearWidthMm: Object.freeze({ kind: 'min', label: 'Clear walking width (mm)', min: 0, max: 10000 }),
    curbLipMm: Object.freeze({ kind: 'max', label: 'Curb lip height at the ramp foot (mm)', min: 0, max: 500 }),
    tactileCoveragePct: Object.freeze({ kind: 'min', label: 'Tactile paving coverage (percent)', min: 0, max: 100 }),
  }),
  measurementMethods: Object.freeze(['tape', 'inclinometer', 'app_assisted']),
  duplicateRadiusM: 15,
  autoSeverityCap: 3,
});
/* ====================================================================
 * Shared triage core (identical in each vision-triage module; the domain
 * section above and below it is what differs).
 *
 * Everything here is pure and deterministic: callers pass `now`, an audit log
 * and (optionally) an inference result. Nothing reads a clock, a network or a
 * file. Image pixels never reach this module: an OpenCV step outside it supplies
 * quality metrics and the redaction status, and a replaceable model supplies
 * predictions.
 * ==================================================================== */

export const SCHEMA_VERSION = 1;
export const SEVERITY_LABELS = Object.freeze({ 1: 'low', 2: 'moderate', 3: 'high', 4: 'critical' });

export class TriageError extends Error {
  constructor(message, code = 'invalid_input') {
    super(message);
    this.name = 'TriageError';
    this.code = code;
  }
}

const RAD = Math.PI / 180;
const EARTH_RADIUS_M = 6371000;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
const clone = (v) => JSON.parse(JSON.stringify(v));
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

export function toMs(now) {
  const ms = now instanceof Date ? now.getTime() : typeof now === 'string' ? Date.parse(now) : now;
  if (!isNum(ms)) throw new TriageError('A valid `now` time is required.', 'invalid_time');
  return ms;
}
const iso = (ms) => new Date(ms).toISOString();

export function haversineMeters(lat1, lng1, lat2, lng2) {
  const dLat = (lat2 - lat1) * RAD;
  const dLng = (lng2 - lng1) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/* ----------------------------------------------------------------- hashing */

const K256 = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function utf8Bytes(text) {
  const out = [];
  for (const ch of String(text)) {
    let c = ch.codePointAt(0);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}

/** SHA-256 of a string (UTF-8), lowercase hex. Pure JS so it also runs in tests and workers. */
export function sha256Hex(text) {
  const bytes = utf8Bytes(text);
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  const hi = Math.floor(bitLen / 2 ** 32);
  const lo = bitLen >>> 0;
  bytes.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255, (lo >>> 24) & 255, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255);
  const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const w = new Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < bytes.length; off += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = ((bytes[off + 4 * i] << 24) | (bytes[off + 4 * i + 1] << 16) | (bytes[off + 4 * i + 2] << 8) | bytes[off + 4 * i + 3]) >>> 0;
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
  return h.map((x) => x.toString(16).padStart(8, '0')).join('');
}

/** JSON with sorted keys, so a hash does not depend on property order. */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value === undefined ? null : value);
}

/* ------------------------------------------------------------- privacy gate */

const IDENTITY_KEY = /(face|plate|licen[sc]e|biometric|embedding|identity|person|people|aadhaar|passport|phone|mobile|email|fullname|reportername|username|ssn|fingerprint|gait)/i;
const OPAQUE_ID = /^[A-Za-z0-9_-]{6,64}$/;
const HEX64 = /^[0-9a-f]{64}$/;

/** Free text is capped and stripped of anything that looks like contact data. */
export function sanitizeNote(text, max = 280) {
  if (text === undefined || text === null) return '';
  if (typeof text !== 'string') throw new TriageError('note must be text.', 'invalid_note');
  let out = Array.from(text, (ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? ' ' : ch)).join('');
  out = out.replace(/[<>]/g, '');
  out = out.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[removed]');
  out = out.replace(/(?:\+?\d[\d\s().-]{7,}\d)/g, '[removed]');
  return out.replace(/\s+/g, ' ').trim().slice(0, max);
}

const MAGIC = [
  { mime: 'image/jpeg', ext: 'jpg', kind: 'photo', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/png', ext: 'png', kind: 'photo', test: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  { mime: 'image/webp', ext: 'webp', kind: 'photo', test: (b) => b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 },
  { mime: 'video/mp4', ext: 'mp4', kind: 'video', test: (b) => b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70 },
];
export const UPLOAD_LIMITS = Object.freeze({ photoBytes: 10 * 1024 * 1024, videoBytes: 50 * 1024 * 1024 });

/**
 * Safe upload check: the declared type must match the file signature (first 12
 * bytes), size is capped, and the stored name is derived from the content hash,
 * never from the client file name.
 */
export function validateUpload(file) {
  const errors = [];
  if (!file || typeof file !== 'object') return { ok: false, errors: ['upload_missing'] };
  const head = Array.isArray(file.headBytes) || file.headBytes instanceof Uint8Array ? Array.from(file.headBytes) : null;
  if (!head || head.length < 12 || !head.every((b) => Number.isInteger(b) && b >= 0 && b <= 255)) errors.push('signature_missing');
  const kindInfo = head && head.length >= 12 ? MAGIC.find((m) => m.test(head)) : null;
  if (head && !kindInfo) errors.push('unsupported_file_type');
  if (kindInfo && file.declaredMime !== kindInfo.mime) errors.push('mime_mismatch');
  if (!isNum(file.sizeBytes) || file.sizeBytes <= 0) errors.push('size_invalid');
  else if (kindInfo) {
    const limit = kindInfo.kind === 'video' ? UPLOAD_LIMITS.videoBytes : UPLOAD_LIMITS.photoBytes;
    if (file.sizeBytes > limit) errors.push('file_too_large');
  }
  if (!HEX64.test(String(file.sha256 || ''))) errors.push('hash_invalid');
  if (errors.length) return { ok: false, errors };
  return { ok: true, errors: [], mime: kindInfo.mime, kind: kindInfo.kind, storageName: `${file.sha256.slice(0, 32)}.${kindInfo.ext}` };
}

/* --------------------------------------------------------------- audit log */

const AUDIT_DETAIL_KEY = /^[a-z][a-zA-Z0-9_]{0,40}$/;

/**
 * Append-only, hash-chained audit log. Each entry hashes the previous one, so
 * editing or deleting an entry is detectable with `verifyAuditChain`. Details are
 * limited to short scalar values and may not carry identity fields.
 */
export function createAuditLog() {
  const entries = [];
  const api = {
    append(event, now) {
      if (!event || typeof event.type !== 'string' || !/^[a-z][a-z0-9_.]{2,60}$/.test(event.type)) {
        throw new TriageError('Audit event needs a type like "review.confirmed".', 'invalid_audit_event');
      }
      const details = {};
      for (const [k, v] of Object.entries(event.details || {})) {
        if (!AUDIT_DETAIL_KEY.test(k) || IDENTITY_KEY.test(k)) throw new TriageError(`Audit detail key "${k}" is not allowed.`, 'invalid_audit_event');
        if (!(typeof v === 'boolean' || isNum(v) || (typeof v === 'string' && v.length <= 120))) {
          throw new TriageError(`Audit detail "${k}" must be a short scalar.`, 'invalid_audit_event');
        }
        details[k] = typeof v === 'string' ? sanitizeNote(v, 120) : v;
      }
      const actor = event.actor || { role: 'system' };
      const body = {
        seq: entries.length + 1,
        at: iso(toMs(now)),
        type: event.type,
        recordId: event.recordId || null,
        actorRole: String(actor.role || 'system'),
        actorId: actor.id ? String(actor.id).slice(0, 64) : null,
        details,
        prevHash: entries.length ? entries[entries.length - 1].hash : '0'.repeat(64),
      };
      const entry = { ...body, hash: sha256Hex(canonicalJson(body)) };
      entries.push(entry);
      return clone(entry);
    },
    entries: () => clone(entries),
    head: () => (entries.length ? entries[entries.length - 1].hash : '0'.repeat(64)),
    verify: () => verifyAuditChain(entries),
  };
  return api;
}

export function verifyAuditChain(entries) {
  let prev = '0'.repeat(64);
  for (let i = 0; i < entries.length; i += 1) {
    const { hash, ...body } = entries[i];
    if (body.seq !== i + 1 || body.prevHash !== prev || sha256Hex(canonicalJson(body)) !== hash) return { valid: false, brokenAt: i + 1 };
    prev = hash;
  }
  return { valid: true, brokenAt: null };
}

function audit(auditLog, event, now) {
  if (auditLog) auditLog.append(event, now);
}

/* ---------------------------------------------------------- image quality */

export const QUALITY_POLICY = Object.freeze({
  minWidth: 480,
  minHeight: 480,
  hardBlur: 20, // variance of the Laplacian below this: reject
  softBlur: 60, // below this: usable but flagged and penalised
  hardDark: 15, // mean luma 0-255
  softDark: 50, // night or low light
  hardOverexposed: 0.6,
  softOverexposed: 0.3,
  rainStreak: 0.3,
  maxPenalty: 0.5,
  maxCaptureSpeedMps: 3, // above walking-to-jogging pace: probably captured while moving or driving
});

/**
 * Gate on precomputed image metrics (the OpenCV step supplies them). Hard failures
 * reject the upload and say how to retake it. Soft problems (night, rain, glare,
 * mild blur) keep the upload but lower confidence and force human review.
 */
export function assessQuality(q, capture = {}, policy = QUALITY_POLICY) {
  const reject = [];
  const flags = [];
  let penalty = 0;
  const need = ['width', 'height', 'laplacianVariance', 'meanLuma'];
  if (!q || typeof q !== 'object' || need.some((k) => !isNum(q[k]))) {
    return { usable: false, rejectReasons: ['quality_metrics_missing'], flags: [], confidencePenalty: 0, conditions: {}, forceReview: true };
  }
  const over = isNum(q.overExposedFraction) ? q.overExposedFraction : 0;
  const rain = isNum(q.rainStreakScore) ? q.rainStreakScore : 0;
  if (q.width < policy.minWidth || q.height < policy.minHeight) reject.push('resolution_too_low');
  if (q.laplacianVariance < policy.hardBlur) reject.push('too_blurry');
  if (q.meanLuma < policy.hardDark) reject.push('too_dark');
  if (over > policy.hardOverexposed) reject.push('overexposed');
  if (capture && isNum(capture.speedMps) && capture.speedMps > policy.maxCaptureSpeedMps) reject.push('unsafe_capture_moving');
  if (capture && capture.hazardousPosition === true) reject.push('unsafe_capture_position');
  if (!reject.includes('too_blurry') && q.laplacianVariance < policy.softBlur) { flags.push('soft_blur'); penalty += 0.15; }
  if (!reject.includes('too_dark') && q.meanLuma < policy.softDark) { flags.push('low_light_or_night'); penalty += 0.1; }
  if (!reject.includes('overexposed') && over > policy.softOverexposed) { flags.push('glare'); penalty += 0.1; }
  if (rain > policy.rainStreak) { flags.push('rain'); penalty += 0.1; }
  return {
    usable: reject.length === 0,
    rejectReasons: reject,
    flags,
    confidencePenalty: round(Math.min(policy.maxPenalty, penalty), 3),
    conditions: { night: flags.includes('low_light_or_night'), rain: flags.includes('rain'), lowQuality: flags.length > 0 },
    forceReview: flags.length > 0,
  };
}

/* ------------------------------------------------------------ calibration */

const logit = (p) => { const x = clamp(p, 1e-6, 1 - 1e-6); return Math.log(x / (1 - x)); };
const sigmoid = (z) => 1 / (1 + Math.exp(-z));

/** Platt scaling: calibrated = sigmoid(a * logit(raw) + b). Identity when a=1, b=0. */
export function applyCalibration(raw, params = { a: 1, b: 0 }) {
  if (!isNum(raw) || raw < 0 || raw > 1) throw new TriageError('Score must be a number from 0 to 1.', 'invalid_score');
  const a = isNum(params.a) ? params.a : 1;
  const b = isNum(params.b) ? params.b : 0;
  return sigmoid(a * logit(raw) + b);
}

/**
 * Fits Platt parameters by fixed-step gradient descent on log loss. Deterministic:
 * same samples, same parameters. samples: [{ score, correct: 0|1 }].
 */
export function fitPlatt(samples, { iterations = 3000, learningRate = 0.05 } = {}) {
  if (!Array.isArray(samples) || samples.length < 20) throw new TriageError('At least 20 labelled samples are needed to fit calibration.', 'insufficient_samples');
  const xs = samples.map((s) => clamp(logit(s.score), -13.8, 13.8));
  const ys = samples.map((s) => (s.correct ? 1 : 0));
  let a = 1;
  let b = 0;
  for (let it = 0; it < iterations; it += 1) {
    let ga = 0;
    let gb = 0;
    for (let i = 0; i < xs.length; i += 1) {
      const err = sigmoid(a * xs[i] + b) - ys[i];
      ga += err * xs[i];
      gb += err;
    }
    a -= (learningRate * ga) / xs.length;
    b -= (learningRate * gb) / xs.length;
  }
  return { a: round(a, 6), b: round(b, 6) };
}

/** Expected calibration error with equal-width bins. */
export function expectedCalibrationError(samples, bins = 10) {
  if (!samples.length) return 0;
  const acc = Array.from({ length: bins }, () => ({ n: 0, conf: 0, hit: 0 }));
  for (const s of samples) {
    const i = Math.min(bins - 1, Math.floor(s.score * bins));
    acc[i].n += 1; acc[i].conf += s.score; acc[i].hit += s.correct ? 1 : 0;
  }
  let ece = 0;
  for (const b of acc) if (b.n) ece += (b.n / samples.length) * Math.abs(b.hit / b.n - b.conf / b.n);
  return round(ece, 6);
}

/* -------------------------------------------------------------- model card */

/** A model may only produce suggestions if its card says it was evaluated. */
export function validateModelCard(card) {
  const errors = [];
  if (!card || typeof card !== 'object') return { ok: false, errors: ['model_card_missing'] };
  if (typeof card.modelId !== 'string' || !/^[a-z0-9][a-z0-9._-]{1,60}$/.test(card.modelId)) errors.push('model_id_invalid');
  if (typeof card.version !== 'string' || !/^[0-9A-Za-z][0-9A-Za-z._-]{0,40}$/.test(card.version)) errors.push('model_version_invalid');
  if (card.evaluated !== true) errors.push('model_not_evaluated');
  if (typeof card.evaluationRef !== 'string' || card.evaluationRef.length < 3) errors.push('evaluation_ref_missing');
  if (card.calibration !== undefined && (typeof card.calibration !== 'object' || card.calibration === null)) errors.push('calibration_invalid');
  return { ok: errors.length === 0, errors };
}

/* --------------------------------------------------- submission validation */

const BASE_KEYS = ['submissionId', 'reporterRef', 'capturedAt', 'location', 'media', 'quality', 'capture', 'note', 'locale'];
const REDACTION_OK = ['done', 'none_detected'];
export const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;
export const MAX_CAPTURE_AGE_MS = 48 * 3600 * 1000;

/**
 * Validates and minimises a submission. Unknown fields are refused, identity-like
 * fields are refused by name, free text is stripped of contact data and location is
 * rounded to 5 decimals (about 1 m). Location is optional.
 */
export function validateSubmission(input, now, extraKeys = DOMAIN.extraSubmissionKeys || []) {
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, errors: ['submission_invalid'] };
  const nowMs = toMs(now);
  const allowed = new Set([...BASE_KEYS, ...extraKeys]);
  for (const key of Object.keys(input)) {
    if (IDENTITY_KEY.test(key)) errors.push(`forbidden_identity_field:${key}`);
    else if (!allowed.has(key)) errors.push(`unknown_field:${key}`);
  }
  if (typeof input.submissionId !== 'string' || !OPAQUE_ID.test(input.submissionId)) errors.push('submission_id_invalid');
  if (typeof input.reporterRef !== 'string' || !OPAQUE_ID.test(input.reporterRef)) errors.push('reporter_ref_invalid');
  const capturedMs = typeof input.capturedAt === 'string' ? Date.parse(input.capturedAt) : NaN;
  if (!isNum(capturedMs)) errors.push('captured_at_invalid');
  else if (capturedMs > nowMs + MAX_CLOCK_SKEW_MS) errors.push('captured_at_in_future');
  else if (nowMs - capturedMs > MAX_CAPTURE_AGE_MS) errors.push('captured_at_too_old');

  let location = null;
  if (input.location !== undefined && input.location !== null) {
    const l = input.location;
    if (!l || !isNum(l.lat) || !isNum(l.lng) || l.lat < -90 || l.lat > 90 || l.lng < -180 || l.lng > 180) errors.push('location_invalid');
    else if (!isNum(l.accuracyM) || l.accuracyM < 0 || l.accuracyM > 100000) errors.push('location_accuracy_invalid');
    else location = { lat: round(l.lat, 5), lng: round(l.lng, 5), accuracyM: round(l.accuracyM, 1) };
  }

  const m = input.media;
  let media = null;
  if (!m || typeof m !== 'object') errors.push('media_missing');
  else {
    if (!HEX64.test(String(m.evidenceSha256 || ''))) errors.push('evidence_hash_invalid');
    if (!MAGIC.some((x) => x.mime === m.mime)) errors.push('media_type_unsupported');
    const red = m.redaction || {};
    media = {
      evidenceSha256: m.evidenceSha256,
      mime: m.mime,
      kind: MAGIC.find((x) => x.mime === m.mime)?.kind || 'photo',
      redaction: { faces: red.faces, plates: red.plates },
    };
  }

  const note = sanitizeNote(input.note);
  const locale = typeof input.locale === 'string' && /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(input.locale) ? input.locale : 'en';
  const extras = {};
  for (const k of extraKeys) if (has(input, k)) extras[k] = input[k];

  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    errors: [],
    value: {
      submissionId: input.submissionId,
      reporterRef: input.reporterRef,
      capturedAt: iso(capturedMs),
      location,
      media,
      quality: input.quality,
      capture: input.capture || {},
      note,
      locale,
      extras,
    },
  };
}

export function redactionComplete(media) {
  return !!media && REDACTION_OK.includes(media.redaction?.faces) && REDACTION_OK.includes(media.redaction?.plates);
}

/** Simple per-reporter rate limit over existing records, to blunt report flooding. */
export function checkSubmissionRate(records, reporterRef, now, { max = 10, windowMs = 3600 * 1000 } = {}) {
  const nowMs = toMs(now);
  const recent = records.filter((r) => r.reporterRef === reporterRef && nowMs - Date.parse(r.createdAt) < windowMs).length;
  return { allowed: recent < max, recent, max };
}

/* ------------------------------------------------------------ predictions */

const CONFIDENCE_BANDS = Object.freeze({ high: 0.85, medium: 0.6 });

export function confidenceBand(score) {
  return score >= CONFIDENCE_BANDS.high ? 'high' : score >= CONFIDENCE_BANDS.medium ? 'medium' : 'low';
}

/**
 * Turns raw model output into advisory suggestions. Classes outside the domain list
 * are dropped (a person or vehicle class can never become a suggestion), scores are
 * calibrated, reduced by the image-quality penalty and compared with the class's own
 * threshold. Returns suggestions plus a list of what was dropped and why.
 */
export function interpretPredictions(predictions, modelCard, qualityPenalty = 0) {
  const suggestions = [];
  const dropped = [];
  if (!Array.isArray(predictions)) return { suggestions, dropped: [{ reason: 'predictions_not_a_list' }] };
  for (const p of predictions.slice(0, 50)) {
    if (!p || typeof p.class !== 'string' || !has(DOMAIN.classes, p.class)) { dropped.push({ class: String(p && p.class).slice(0, 40), reason: 'class_not_allowed' }); continue; }
    if (!isNum(p.score) || p.score < 0 || p.score > 1) { dropped.push({ class: p.class, reason: 'score_invalid' }); continue; }
    const params = (modelCard.calibration && (modelCard.calibration[p.class] || modelCard.calibration.default)) || { a: 1, b: 0 };
    const calibrated = applyCalibration(p.score, params);
    const adjusted = round(calibrated * (1 - qualityPenalty), 4);
    const threshold = DOMAIN.classes[p.class].threshold;
    if (adjusted < threshold) { dropped.push({ class: p.class, reason: 'below_class_threshold', adjusted }); continue; }
    suggestions.push({
      class: p.class,
      label: DOMAIN.classes[p.class].label,
      rawScore: round(p.score, 4),
      calibratedScore: round(calibrated, 4),
      adjustedScore: adjusted,
      threshold,
      band: confidenceBand(adjusted),
      areaFraction: isNum(p.areaFraction) ? round(clamp(p.areaFraction, 0, 1), 4) : null,
      extra: p.extra && typeof p.extra === 'object' ? clone(p.extra) : undefined,
    });
  }
  suggestions.sort((x, y) => y.adjustedScore - x.adjustedScore || (x.class < y.class ? -1 : 1));
  return { suggestions: suggestions.slice(0, 5), dropped };
}

/** Calls an inference function and turns any failure into an "unavailable" result. */
export function safeInfer(inferFn, input) {
  try {
    const out = inferFn(input);
    if (!out || typeof out !== 'object' || out.status !== 'ok' || !Array.isArray(out.predictions)) return { status: 'unavailable', reason: 'inference_output_invalid' };
    return out;
  } catch {
    return { status: 'unavailable', reason: 'inference_error' };
  }
}

/* ----------------------------------------------------------------- triage */

export const TRIAGE_STATUS = Object.freeze({
  REJECTED: 'rejected_quality',
  BLOCKED: 'blocked_pending_redaction',
  MANUAL: 'needs_manual_review',
  PENDING: 'pending_review',
  CONFIRMED: 'confirmed',
  CORRECTED: 'corrected',
  DISMISSED: 'dismissed',
  APPEAL: 'appeal_pending',
});

/**
 * Runs the pipeline for one submission. The result is always an advisory record
 * that needs a human decision. Order: validation, redaction gate, quality gate,
 * model gate, suggestions, deterministic domain rules.
 *
 * args: { submission, inference, modelCard, context, now, auditLog }
 */
export function triageReport({ submission, inference = null, modelCard = null, context = {}, now, auditLog = null }) {
  const nowMs = toMs(now);
  const checked = validateSubmission(submission, nowMs);
  if (!checked.ok) {
    audit(auditLog, { type: 'submission.rejected', details: { codes: checked.errors.slice(0, 5).join(',').slice(0, 110) } }, nowMs);
    return { ok: false, errors: checked.errors, record: null };
  }
  const sub = checked.value;
  const recordId = `rec-${sha256Hex(`${DOMAIN.id}|${sub.submissionId}`).slice(0, 16)}`;
  const record = {
    schemaVersion: SCHEMA_VERSION,
    recordId,
    domain: DOMAIN.id,
    submissionId: sub.submissionId,
    reporterRef: sub.reporterRef,
    createdAt: iso(nowMs),
    capturedAt: sub.capturedAt,
    locale: sub.locale,
    advisory: true,
    humanConfirmationRequired: true,
    status: TRIAGE_STATUS.PENDING,
    versions: { module: MODULE_VERSION, ruleset: DOMAIN.rulesetVersion, schema: SCHEMA_VERSION, model: null },
    location: sub.location,
    evidence: { sha256: sub.media.evidenceSha256, mime: sub.media.mime, kind: sub.media.kind, redaction: sub.media.redaction },
    note: sub.note,
    quality: null,
    suggestions: [],
    dropped: [],
    fallback: null,
    assessment: null,
    routing: null,
    flags: [],
    review: null,
    appeal: null,
    final: null,
    legalHold: false,
  };

  if (!redactionComplete(sub.media)) {
    record.status = TRIAGE_STATUS.BLOCKED;
    record.flags.push('redaction_incomplete');
    audit(auditLog, { type: 'record.blocked', recordId, details: { reason: 'redaction_incomplete' } }, nowMs);
    return { ok: true, record };
  }

  const quality = assessQuality(sub.quality, sub.capture);
  record.quality = { usable: quality.usable, rejectReasons: quality.rejectReasons, flags: quality.flags, conditions: quality.conditions, confidencePenalty: quality.confidencePenalty };
  if (!quality.usable) {
    record.status = TRIAGE_STATUS.REJECTED;
    record.flags.push(...quality.rejectReasons);
    audit(auditLog, { type: 'record.rejected', recordId, details: { reasons: quality.rejectReasons.join(',') } }, nowMs);
    return { ok: true, record };
  }
  if (quality.forceReview) record.flags.push('quality_degraded');

  const cardCheck = modelCard ? validateModelCard(modelCard) : { ok: false, errors: ['model_card_missing'] };
  let fallbackReason = null;
  if (!inference || inference.status !== 'ok') fallbackReason = (inference && inference.reason) || 'inference_unavailable';
  else if (!cardCheck.ok) fallbackReason = cardCheck.errors[0];
  else if (inference.modelVersion !== modelCard.version) fallbackReason = 'model_version_mismatch';

  if (fallbackReason) {
    record.fallback = { used: true, reason: fallbackReason };
    record.status = TRIAGE_STATUS.MANUAL;
  } else {
    record.versions.model = { id: modelCard.modelId, version: modelCard.version };
    const { suggestions, dropped } = interpretPredictions(inference.predictions, modelCard, quality.confidencePenalty);
    record.suggestions = suggestions;
    record.dropped = dropped;
    if (!suggestions.length) { record.status = TRIAGE_STATUS.MANUAL; record.flags.push('no_confident_suggestion'); }
  }

  const domain = assessDomain({ submission: sub, record, suggestions: record.suggestions, quality, context, now: nowMs });
  record.assessment = domain.assessment;
  record.routing = domain.routing;
  record.flags.push(...(domain.flags || []));
  if (domain.status) record.status = domain.status;
  if (!record.location) record.flags.push('location_missing');
  audit(auditLog, {
    type: 'record.created',
    recordId,
    details: { status: record.status, model: record.versions.model ? record.versions.model.version : 'none', ruleset: DOMAIN.rulesetVersion, fallback: !!record.fallback, suggestions: record.suggestions.length },
  }, nowMs);
  return { ok: true, record };
}

/* ----------------------------------------------------------------- review */

export const ROLE_PERMISSIONS = Object.freeze({
  citizen: Object.freeze(['submit', 'appeal']),
  reviewer: Object.freeze(['review', 'create_work_order']),
  supervisor: Object.freeze(['review', 'create_work_order', 'resolve_appeal']),
  auditor: Object.freeze(['read_audit']),
  system: Object.freeze(['submit', 'expire']),
});
export const APPEAL_WINDOW_DAYS = 30;
export const APPEAL_REASONS = Object.freeze(['wrong_class', 'wrong_location', 'wrong_severity', 'new_evidence', 'other']);

function can(actor, permission) {
  return !!actor && typeof actor.id === 'string' && OPAQUE_ID.test(actor.id) && Array.isArray(ROLE_PERMISSIONS[actor.role]) && ROLE_PERMISSIONS[actor.role].includes(permission);
}

function deny(code, message) {
  throw new TriageError(message, code);
}

/**
 * Human decision. confirm: accept the top suggestion. correct: override class and/or
 * severity (a reason is required). dismiss: close without work. A model suggestion is
 * never final without this step, and a reporter cannot review their own report.
 */
export function applyReview(record, { actor, action, corrections = {}, reason = '' }, { now, auditLog = null }) {
  const nowMs = toMs(now);
  if (!can(actor, 'review')) deny('forbidden', 'This role may not review records.');
  if (actor.id === record.reporterRef) deny('forbidden', 'A reporter may not review their own report.');
  if (![TRIAGE_STATUS.PENDING, TRIAGE_STATUS.MANUAL].includes(record.status)) deny('invalid_state', `A record in state "${record.status}" cannot be reviewed.`);
  if (!['confirm', 'correct', 'dismiss'].includes(action)) deny('invalid_action', 'Action must be confirm, correct or dismiss.');
  const text = sanitizeNote(reason, 280);
  if (action !== 'confirm' && text.length < 5) deny('reason_required', 'A reason of at least 5 characters is required.');
  const next = clone(record);
  const top = next.suggestions[0] || null;
  let final = null;
  let status;
  if (action === 'dismiss') {
    status = TRIAGE_STATUS.DISMISSED;
  } else {
    const cls = corrections.class || (top && top.class);
    if (!cls || !has(DOMAIN.classes, cls)) deny('class_required', 'A valid class is required (no model suggestion to confirm).');
    const sev = corrections.severity ?? (next.assessment && next.assessment.severity) ?? null;
    if (sev !== null && !(Number.isInteger(sev) && sev >= 1 && sev <= 4)) deny('severity_invalid', 'Severity must be an integer from 1 to 4.');
    if (action === 'confirm' && next.status === TRIAGE_STATUS.MANUAL && !corrections.class) deny('class_required', 'Manual-review records need the reviewer to choose a class.');
    if (action === 'correct' && !corrections.class && corrections.severity === undefined && !corrections.routingOverride) deny('correction_empty', 'A correction must change something.');
    const reroute = corrections.routingOverride ? sanitizeNote(String(corrections.routingOverride), 60) : null;
    final = { class: cls, severity: sev, routing: reroute ? { target: reroute, category: 'reviewer_override', basis: 'human_override' } : next.routing };
    status = action === 'confirm' ? TRIAGE_STATUS.CONFIRMED : TRIAGE_STATUS.CORRECTED;
  }
  next.review = { decision: action, byRole: actor.role, byId: actor.id, at: iso(nowMs), reason: text, suggestedClass: top ? top.class : null, overrode: action === 'correct' };
  next.final = final;
  next.status = status;
  audit(auditLog, { type: `review.${status}`, recordId: record.recordId, actor, details: { action, overrode: action === 'correct', hadSuggestion: !!top } }, nowMs);
  return next;
}

/**
 * A work order exists only after a human confirmed or corrected the record. Orders
 * carry no personal data: the evidence hash, class, severity and routing only.
 */
export function createWorkOrder(record, { actor }, { now, auditLog = null }) {
  const nowMs = toMs(now);
  if (!can(actor, 'create_work_order')) deny('forbidden', 'This role may not create work orders.');
  if (![TRIAGE_STATUS.CONFIRMED, TRIAGE_STATUS.CORRECTED].includes(record.status) || !record.final) deny('not_confirmed', 'A human must confirm the record before a work order is created.');
  const routing = record.final.routing;
  if (!routing || !routing.target) deny('routing_unresolved', 'Routing is unresolved; a reviewer must set a destination first.');
  const order = {
    workOrderId: `wo-${sha256Hex(`${record.recordId}|${record.review.at}`).slice(0, 14)}`,
    recordId: record.recordId,
    domain: DOMAIN.id,
    class: record.final.class,
    severity: record.final.severity,
    routeTo: routing.target,
    routeCategory: routing.category,
    deadlineHours: routing.deadlineHours ?? null,
    evidenceSha256: record.evidence.sha256,
    location: record.location ? { lat: record.location.lat, lng: record.location.lng } : null,
    createdAt: iso(nowMs),
    basis: 'human_confirmed_review',
    advisoryNote: 'Created from a human decision. Model output is a suggestion only.',
  };
  audit(auditLog, { type: 'workorder.created', recordId: record.recordId, actor, details: { workOrderId: order.workOrderId, severity: order.severity ?? 0 } }, nowMs);
  return order;
}

/** Reporter appeal of a dismissed or corrected record, within the appeal window. */
export function submitAppeal(record, { actor, reasonCode, text = '' }, { now, auditLog = null }) {
  const nowMs = toMs(now);
  if (!can(actor, 'appeal') || actor.id !== record.reporterRef) deny('forbidden', 'Only the original reporter may appeal.');
  if (![TRIAGE_STATUS.DISMISSED, TRIAGE_STATUS.CORRECTED].includes(record.status)) deny('invalid_state', 'Only dismissed or corrected records can be appealed.');
  if (!APPEAL_REASONS.includes(reasonCode)) deny('reason_invalid', 'Unknown appeal reason.');
  if (nowMs - Date.parse(record.review.at) > APPEAL_WINDOW_DAYS * 86400000) deny('window_closed', 'The appeal window has closed.');
  const next = clone(record);
  next.appeal = { reasonCode, text: sanitizeNote(text, 280), at: iso(nowMs), previousStatus: record.status, outcome: null };
  next.status = TRIAGE_STATUS.APPEAL;
  audit(auditLog, { type: 'appeal.submitted', recordId: record.recordId, actor, details: { reasonCode } }, nowMs);
  return next;
}

/** A different staff member resolves the appeal (four-eyes). */
export function resolveAppeal(record, { actor, decision, corrections = {}, reason = '' }, { now, auditLog = null }) {
  const nowMs = toMs(now);
  if (!can(actor, 'resolve_appeal')) deny('forbidden', 'Only a supervisor may resolve appeals.');
  if (record.status !== TRIAGE_STATUS.APPEAL) deny('invalid_state', 'Record has no open appeal.');
  if (actor.id === record.review.byId || actor.id === record.reporterRef) deny('forbidden', 'The original reviewer or reporter may not resolve the appeal.');
  if (!['uphold', 'overturn'].includes(decision)) deny('invalid_action', 'Decision must be uphold or overturn.');
  const text = sanitizeNote(reason, 280);
  if (text.length < 5) deny('reason_required', 'A reason of at least 5 characters is required.');
  const next = clone(record);
  if (decision === 'uphold') {
    next.status = record.appeal.previousStatus;
  } else {
    const cls = corrections.class || (record.final && record.final.class) || (record.suggestions[0] && record.suggestions[0].class);
    if (!cls || !has(DOMAIN.classes, cls)) deny('class_required', 'Overturning needs a valid class.');
    const sev = corrections.severity ?? (record.final && record.final.severity) ?? (record.assessment && record.assessment.severity) ?? null;
    if (sev !== null && !(Number.isInteger(sev) && sev >= 1 && sev <= 4)) deny('severity_invalid', 'Severity must be an integer from 1 to 4.');
    next.final = { class: cls, severity: sev, routing: record.final ? record.final.routing : record.routing };
    next.status = TRIAGE_STATUS.CORRECTED;
  }
  next.appeal = { ...next.appeal, outcome: decision, resolvedAt: iso(nowMs), resolvedByRole: actor.role, resolutionReason: text };
  audit(auditLog, { type: `appeal.${decision}`, recordId: record.recordId, actor, details: { decision } }, nowMs);
  return next;
}

/* ------------------------------------------------------ duplicate grouping */

/**
 * Deterministic greedy clustering. Records are visited in (createdAt, recordId)
 * order and join the first earlier cluster with the same group key whose leader is
 * within `radiusM` plus the location uncertainty (capped at 2 x radiusM) and within
 * `windowMs`. Records without a location stay on their own. Input order never
 * changes the result.
 */
export function clusterReports(records, { radiusM, windowMs = 30 * 86400000, groupKey = defaultGroupKey } = {}) {
  if (!isNum(radiusM) || radiusM <= 0) throw new TriageError('radiusM must be positive.', 'invalid_config');
  const ordered = [...records].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.recordId < b.recordId ? -1 : 1));
  const clusters = [];
  for (const rec of ordered) {
    const key = groupKey(rec);
    let target = null;
    if (rec.location) {
      for (const c of clusters) {
        if (c.key !== key || !c.leader.location) continue;
        if (Math.abs(Date.parse(rec.createdAt) - Date.parse(c.leader.createdAt)) > windowMs) continue;
        const slack = Math.min(2 * radiusM, radiusM + Math.max(rec.location.accuracyM, c.leader.location.accuracyM));
        if (haversineMeters(rec.location.lat, rec.location.lng, c.leader.location.lat, c.leader.location.lng) <= slack) { target = c; break; }
      }
    }
    if (target) target.members.push(rec); else clusters.push({ key, leader: rec, members: [rec] });
  }
  return clusters.map((c) => {
    const located = c.members.filter((m) => m.location);
    const sevs = c.members.map((m) => recordSeverity(m)).filter((s) => s !== null);
    return {
      clusterId: `cl-${sha256Hex(c.leader.recordId).slice(0, 12)}`,
      key: c.key,
      leaderId: c.leader.recordId,
      memberIds: c.members.map((m) => m.recordId),
      size: c.members.length,
      class: recordClass(c.leader),
      centroid: located.length ? { lat: round(located.reduce((s, m) => s + m.location.lat, 0) / located.length, 5), lng: round(located.reduce((s, m) => s + m.location.lng, 0) / located.length, 5) } : null,
      maxSeverity: sevs.length ? Math.max(...sevs) : null,
      firstSeenAt: c.members.reduce((m, r) => (r.createdAt < m ? r.createdAt : m), c.members[0].createdAt),
      lastSeenAt: c.members.reduce((m, r) => (r.createdAt > m ? r.createdAt : m), c.members[0].createdAt),
      status: c.leader.status,
    };
  });
}

export function recordClass(record) {
  return (record.final && record.final.class) || (record.suggestions[0] && record.suggestions[0].class) || null;
}
export function recordSeverity(record) {
  if (record.final && record.final.severity) return record.final.severity;
  return record.assessment && record.assessment.severity ? record.assessment.severity : null;
}
function defaultGroupKey(record) {
  return recordClass(record) || 'unclassified';
}

/** True when another record already holds the same evidence hash (re-upload or replay). */
export function findDuplicateEvidence(records, evidenceSha256) {
  return records.find((r) => r.evidence && r.evidence.sha256 === evidenceSha256) || null;
}

/** Map features for a clusters list. Public output: no evidence, no reporter, rounded location. */
export function toMapFeatures(clusters, { precision = 4 } = {}) {
  return {
    type: 'FeatureCollection',
    features: clusters
      .filter((c) => c.centroid)
      .map((c) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [round(c.centroid.lng, precision), round(c.centroid.lat, precision)] },
        properties: {
          clusterId: c.clusterId,
          class: c.class,
          reports: c.size,
          severity: c.maxSeverity,
          status: c.status,
          label: `${c.class ? (DOMAIN.classes[c.class] || {}).label || c.class : 'Unclassified'}, ${c.size} report${c.size === 1 ? '' : 's'}${c.maxSeverity ? `, severity ${SEVERITY_LABELS[c.maxSeverity]}` : ''}, ${STATUS_TEXT[c.status] || c.status}`,
        },
      })),
  };
}

/** Mean-confidence grid over suggestions: a coarse confidence map, cells keyed by rounded corner. */
export function buildConfidenceMap(records, { cellDeg = 0.001 } = {}) {
  if (!isNum(cellDeg) || cellDeg <= 0) throw new TriageError('cellDeg must be positive.', 'invalid_config');
  const cells = new Map();
  for (const r of records) {
    if (!r.location || !r.suggestions.length) continue;
    const ix = Math.floor(r.location.lng / cellDeg);
    const iy = Math.floor(r.location.lat / cellDeg);
    const key = `${iy}:${ix}`;
    const c = cells.get(key) || { iy, ix, n: 0, sum: 0, max: 0 };
    c.n += 1; c.sum += r.suggestions[0].adjustedScore; c.max = Math.max(c.max, r.suggestions[0].adjustedScore);
    cells.set(key, c);
  }
  return [...cells.values()]
    .sort((a, b) => a.iy - b.iy || a.ix - b.ix)
    .map((c) => ({ cellId: `${c.iy}:${c.ix}`, south: round(c.iy * cellDeg, 6), west: round(c.ix * cellDeg, 6), sizeDeg: cellDeg, reports: c.n, meanConfidence: round(c.sum / c.n, 4), maxConfidence: round(c.max, 4) }));
}

/* ------------------------------------------------------------- evaluation */

/**
 * Picks the predicted class for scored samples: the highest score at or above that
 * class's threshold, else "none". samples: [{ truth, scores: {class: score}, ... }].
 */
export function predictWithThresholds(sample, thresholds = Object.fromEntries(Object.entries(DOMAIN.classes).map(([k, v]) => [k, v.threshold]))) {
  let best = 'none';
  let bestScore = -1;
  for (const [cls, score] of Object.entries(sample.scores || {})) {
    if (has(thresholds, cls) && score >= thresholds[cls] && score > bestScore) { best = cls; bestScore = score; }
  }
  return best;
}

function prf(samples, classes) {
  const per = {};
  for (const cls of classes) {
    let tp = 0; let fp = 0; let fn = 0; let support = 0;
    for (const s of samples) {
      if (s.truth === cls) support += 1;
      if (s.predicted === cls && s.truth === cls) tp += 1;
      else if (s.predicted === cls) fp += 1;
      else if (s.truth === cls) fn += 1;
    }
    per[cls] = { tp, fp, fn, support, precision: tp + fp ? round(tp / (tp + fp), 4) : null, recall: tp + fn ? round(tp / (tp + fn), 4) : null };
    per[cls].f1 = per[cls].precision && per[cls].recall ? round((2 * per[cls].precision * per[cls].recall) / (per[cls].precision + per[cls].recall), 4) : per[cls].precision === null || per[cls].recall === null ? null : 0;
  }
  const recalls = Object.values(per).map((p) => p.recall).filter((r) => r !== null);
  return { perClass: per, macroRecall: recalls.length ? round(recalls.reduce((a, b) => a + b, 0) / recalls.length, 4) : null, n: samples.length };
}

/**
 * Precision/recall per class, plus slices by subgroup (for example lighting and
 * weather) and for low-quality inputs. A slice is flagged when its macro recall is
 * more than `maxGap` below the overall figure, and listed under `insufficientSupport`
 * when it has fewer than `minSupport` samples (so no conclusion should be drawn).
 * samples: [{ truth, predicted, subgroup: {dim: value}, lowQuality: boolean }].
 */
export function evaluatePredictions(samples, { classes = Object.keys(DOMAIN.classes), minSupport = 20, maxGap = 0.1 } = {}) {
  if (!Array.isArray(samples) || !samples.length) throw new TriageError('Evaluation needs samples.', 'insufficient_samples');
  const overall = prf(samples, classes);
  const slices = {};
  const push = (key, s) => { (slices[key] = slices[key] || []).push(s); };
  for (const s of samples) {
    for (const [dim, val] of Object.entries(s.subgroup || {})) push(`${dim}=${val}`, s);
    push(s.lowQuality ? 'quality=low' : 'quality=ok', s);
  }
  const bySlice = {};
  const biasFlags = [];
  const insufficientSupport = [];
  for (const key of Object.keys(slices).sort()) {
    const res = prf(slices[key], classes);
    bySlice[key] = res;
    if (res.n < minSupport) { insufficientSupport.push({ slice: key, n: res.n }); continue; }
    if (overall.macroRecall !== null && res.macroRecall !== null && overall.macroRecall - res.macroRecall > maxGap) {
      biasFlags.push({ slice: key, metric: 'macroRecall', value: res.macroRecall, overall: overall.macroRecall, gap: round(overall.macroRecall - res.macroRecall, 4), n: res.n });
    }
  }
  return { overall, bySlice, biasFlags, insufficientSupport, thresholds: { minSupport, maxGap } };
}

/* ---------------------------------------------------- retention and timing */

export function retentionDecision(record, now, policy = DOMAIN.retention) {
  const nowMs = toMs(now);
  const created = Date.parse(record.createdAt);
  const day = 86400000;
  if (record.legalHold) return { action: 'retain', reason: 'legal_hold', dueAt: null };
  if (record.status === TRIAGE_STATUS.REJECTED || record.status === TRIAGE_STATUS.BLOCKED) {
    const due = created + policy.rejectedDays * day;
    return nowMs >= due ? { action: 'delete_record_and_media', reason: 'rejected_retention_elapsed', dueAt: iso(due) } : { action: 'retain', reason: 'within_rejected_retention', dueAt: iso(due) };
  }
  const closed = [TRIAGE_STATUS.CONFIRMED, TRIAGE_STATUS.CORRECTED, TRIAGE_STATUS.DISMISSED].includes(record.status);
  if (record.status === TRIAGE_STATUS.APPEAL) return { action: 'retain', reason: 'appeal_open', dueAt: null };
  if (!closed) return { action: 'retain', reason: 'open_case', dueAt: null };
  const base = Date.parse(record.review.at);
  const mediaDue = base + policy.mediaDays * day;
  const recordDue = base + policy.recordDays * day;
  if (nowMs >= recordDue) return { action: 'delete_record_and_media', reason: 'record_retention_elapsed', dueAt: iso(recordDue) };
  if (nowMs >= mediaDue) return { action: 'delete_media_keep_record', reason: 'media_retention_elapsed', dueAt: iso(mediaDue) };
  return { action: 'retain', reason: 'within_retention', dueAt: iso(mediaDue) };
}

/* ---------------------------------------------------------- explanation UI */

const STATUS_TEXT = Object.freeze({
  rejected_quality: 'photo not usable, please retake',
  blocked_pending_redaction: 'waiting for privacy blurring',
  needs_manual_review: 'waiting for a person to look at it',
  pending_review: 'waiting for review',
  confirmed: 'confirmed by staff',
  corrected: 'reviewed and corrected by staff',
  dismissed: 'reviewed and closed',
  appeal_pending: 'appeal under review',
});

const MESSAGES = Object.freeze({
  en: Object.freeze({
    advisory: 'This is a suggestion from an automated tool. A staff member decides what happens next.',
    model: 'Suggested by model {id} version {version}, rules {ruleset}.',
    suggestion: '{label}: confidence {pct} percent ({band}); the threshold for this class is {threshold} percent.',
    none: 'The tool could not suggest a class with enough confidence.',
    fallback: 'The automatic check was not available ({reason}), so this report goes straight to a person.',
    quality: 'Photo conditions noted: {flags}. Confidence was lowered and a person will check it.',
    reject: 'This photo cannot be used: {reasons}. Please retake it from a safe spot.',
    blocked: 'Faces and vehicle plates must be blurred before this report can be stored.',
    review: 'Reviewed by staff: {decision}. Reason: {reason}',
    appeal: 'You can ask for another review within {days} days.',
    limits: 'The tool can be wrong, especially at night, in rain or in poor light. It never decides on penalties or enforcement.',
  }),
});

export const SUPPORTED_LOCALES = Object.freeze(Object.keys(MESSAGES));

function fill(tpl, vars) {
  return tpl.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
}

/**
 * Plain-language explanation of a record. Locale falls back to English and says so,
 * so a UI never shows a half-translated page without knowing. Only English text is
 * shipped; further locales are added by extending MESSAGES.
 */
export function explainRecord(record, locale = 'en') {
  const lang = String(locale).split('-')[0];
  const cat = MESSAGES[lang] || MESSAGES.en;
  const lines = [];
  const add = (code, key, vars = {}) => lines.push({ code, text: fill(cat[key], vars) });
  add('advisory', 'advisory');
  if (record.status === TRIAGE_STATUS.REJECTED) add('reject', 'reject', { reasons: record.quality.rejectReasons.join(', ') });
  if (record.status === TRIAGE_STATUS.BLOCKED) add('blocked', 'blocked');
  if (record.versions.model) add('model', 'model', { id: record.versions.model.id, version: record.versions.model.version, ruleset: record.versions.ruleset });
  for (const s of record.suggestions) add('suggestion', 'suggestion', { label: s.label, pct: round(s.adjustedScore * 100, 0), band: s.band, threshold: round(s.threshold * 100, 0) });
  if (record.fallback) add('fallback', 'fallback', { reason: record.fallback.reason });
  else if (!record.suggestions.length && ![TRIAGE_STATUS.REJECTED, TRIAGE_STATUS.BLOCKED].includes(record.status)) add('none', 'none');
  if (record.quality && record.quality.flags.length) add('quality', 'quality', { flags: record.quality.flags.join(', ') });
  if (record.review) add('review', 'review', { decision: record.review.decision, reason: record.review.reason || 'none given' });
  if (record.status === TRIAGE_STATUS.DISMISSED || record.status === TRIAGE_STATUS.CORRECTED) add('appeal', 'appeal', { days: APPEAL_WINDOW_DAYS });
  add('limits', 'limits');
  return { locale: MESSAGES[lang] ? lang : 'en', localeFallback: !MESSAGES[lang], lines, summary: `${record.domain} report, ${STATUS_TEXT[record.status] || record.status}`, assessmentRules: record.assessment ? record.assessment.rules || [] : [] };
}

/**
 * Status tracking for a reporter. Short steps with plain text and a state flag, so a
 * screen reader can announce "step 2 of 4, current".
 */
export function statusTimeline(record) {
  const order = ['received', 'checked', 'reviewed', 'closed'];
  const closed = [TRIAGE_STATUS.CONFIRMED, TRIAGE_STATUS.CORRECTED, TRIAGE_STATUS.DISMISSED].includes(record.status);
  let current = 'checked';
  if (record.status === TRIAGE_STATUS.PENDING || record.status === TRIAGE_STATUS.MANUAL || record.status === TRIAGE_STATUS.APPEAL) current = 'reviewed';
  if (closed) current = 'closed';
  if (record.status === TRIAGE_STATUS.REJECTED || record.status === TRIAGE_STATUS.BLOCKED) current = 'checked';
  const text = {
    received: 'Report received.',
    checked: record.status === TRIAGE_STATUS.REJECTED ? 'The photo could not be used. Please retake it.' : record.status === TRIAGE_STATUS.BLOCKED ? 'Waiting for faces and plates to be blurred.' : 'Photo checked.',
    reviewed: 'A staff member is reviewing the report.',
    closed: 'Review finished. See the outcome.',
  };
  const idx = order.indexOf(current);
  return order.map((step, i) => ({
    step,
    position: i + 1,
    of: order.length,
    state: i < idx ? 'done' : i === idx ? 'current' : 'upcoming',
    text: text[step],
    ariaLabel: `Step ${i + 1} of ${order.length}: ${text[step]} ${i < idx ? 'Done.' : i === idx ? 'Current step.' : 'Not started.'}`,
  }));
}

/* ====================================================================
 * Accessible-footpath rules
 * ==================================================================== */

const inBox = (b, lat, lng) => lat >= b.minLat && lat <= b.maxLat && lng >= b.minLng && lng <= b.maxLng;

/**
 * Validates the accessibility profile supplied by the deploying authority. It must
 * name itself and its source, so a record can always say which limits it was checked
 * against. Item values must be numbers inside the allowed range.
 */
export function validateStandardProfile(profile) {
  const errors = [];
  if (!profile || typeof profile !== 'object') return { ok: false, errors: ['profile_missing'] };
  for (const k of ['profileId', 'version', 'name', 'source']) if (typeof profile[k] !== 'string' || !profile[k].trim()) errors.push(`profile_${k}_missing`);
  const items = profile.items;
  if (!items || typeof items !== 'object') errors.push('profile_items_missing');
  else {
    for (const [k, v] of Object.entries(items)) {
      const spec = has(DOMAIN.checklistItems, k) ? DOMAIN.checklistItems[k] : null;
      if (!spec) errors.push(`profile_item_unknown:${k}`);
      else if (!isNum(v) || v < spec.min || v > spec.max) errors.push(`profile_item_out_of_range:${k}`);
    }
    if (!Object.keys(items).length) errors.push('profile_items_empty');
  }
  return { ok: errors.length === 0, errors };
}

/** Validates a manual or estimated measurement set. Unknown keys and out-of-range numbers are refused. */
export function validateMeasurements(m) {
  if (m === undefined || m === null) return { ok: true, errors: [], value: {}, method: null };
  if (typeof m !== 'object' || Array.isArray(m)) return { ok: false, errors: ['measurements_invalid'], value: {}, method: null };
  const errors = [];
  const value = {};
  let method = null;
  for (const [k, v] of Object.entries(m)) {
    if (k === 'method') {
      if (!DOMAIN.measurementMethods.includes(v)) errors.push('measurement_method_invalid'); else method = v;
      continue;
    }
    const spec = has(DOMAIN.checklistItems, k) ? DOMAIN.checklistItems[k] : null;
    if (!spec) errors.push(`measurement_unknown:${k}`);
    else if (!isNum(v) || v < spec.min || v > spec.max) errors.push(`measurement_out_of_range:${k}`);
    else value[k] = round(v, 2);
  }
  return { ok: errors.length === 0, errors, value: errors.length ? {} : value, method };
}

/**
 * Checklist against the profile. A manual measurement decides pass or fail. A model
 * estimate can only mark an item `review_suggested` (never pass, never fail), and the
 * visual classes (obstruction, encroachment, missing tactile paving) can only ask for
 * a review. Missing data is `unknown`. The result is never a legal finding.
 */
export function evaluateChecklist(manual, suggestions, profile) {
  const est = validateMeasurements(suggestions[0] && suggestions[0].extra && suggestions[0].extra.estimates).value;
  const items = Object.entries(DOMAIN.checklistItems).map(([key, spec]) => {
    const limit = profile.items[key];
    const base = { item: key, label: spec.label, rule: spec.kind, limit: isNum(limit) ? limit : null };
    if (!isNum(limit)) return { ...base, source: 'none', value: null, result: 'not_in_profile' };
    if (has(manual, key)) {
      const ok = spec.kind === 'max' ? manual[key] <= limit : manual[key] >= limit;
      return { ...base, source: 'manual', value: manual[key], result: ok ? 'pass' : 'fail', shortfall: ok ? 0 : round(Math.abs(manual[key] - limit), 2) };
    }
    if (has(est, key)) {
      const bad = spec.kind === 'max' ? est[key] > limit : est[key] < limit;
      return { ...base, source: 'model_estimate', value: est[key], result: bad ? 'review_suggested' : 'unknown' };
    }
    return { ...base, source: 'none', value: null, result: 'unknown' };
  });
  const has2 = (c) => suggestions.some((s) => s.class === c);
  const visual = (item, label, cls, coveredBy) => {
    const manualCovered = coveredBy && has(manual, coveredBy);
    return { item, label, rule: 'visual', limit: null, source: has2(cls) && !manualCovered ? 'model_suggestion' : 'none', value: null, result: has2(cls) && !manualCovered ? 'review_suggested' : 'unknown' };
  };
  items.push(visual('clear_path_visual', 'Clear path free of obstruction', 'obstruction'));
  items.push(visual('encroachment_visual', 'Walking space free of encroachment', 'encroachment'));
  items.push(visual('tactile_visual', 'Tactile paving present and intact', 'missing_tactile', 'tactileCoveragePct'));
  const count = (r) => items.filter((i) => i.result === r).length;
  return {
    profileId: profile.profileId,
    profileVersion: profile.version,
    profileSource: profile.source,
    items,
    summary: { passed: count('pass'), failed: count('fail'), reviewSuggested: count('review_suggested'), unknown: count('unknown'), notInProfile: count('not_in_profile') },
    legalFinding: false,
    note: 'Checklist result for remediation planning. It is not a finding of non-compliance with any law or standard.',
  };
}

/** Plain-language lines for a checklist, for the confidence and explanation display. */
export function explainChecklist(checklist) {
  return checklist.items.map((i) => {
    if (i.result === 'pass') return { item: i.item, text: `${i.label}: measured by hand ${i.value}, limit in the profile ${i.limit}. Within the limit.` };
    if (i.result === 'fail') return { item: i.item, text: `${i.label}: measured by hand ${i.value}, limit in the profile ${i.limit}. Outside the limit by ${i.shortfall}.` };
    if (i.result === 'review_suggested') return { item: i.item, text: `${i.label}: the tool suggests a problem${i.value !== null ? ` (estimate ${i.value}, limit ${i.limit})` : ''}. Please measure or check it on site.` };
    if (i.result === 'not_in_profile') return { item: i.item, text: `${i.label}: the profile in use has no limit for this item.` };
    return { item: i.item, text: `${i.label}: not checked yet.` };
  });
}

const BASE_SEVERITY = Object.freeze({ obstruction: 2, missing_tactile: 2, ramp_defect: 3, encroachment: 2 });

/**
 * Severity for remediation priority (1 to 4): base by class (ramp defect 3, others 2),
 * +1 when a manual measurement fails its limit. Automatic severity is capped at 3; level
 * 4 only comes from a reviewer. This ranks work, it does not rate compliance.
 */
export function scoreSeverity(suggestions, checklist) {
  const top = suggestions[0];
  if (!top) return { severity: null, rules: [{ rule: 'no_suggestion', fired: true, effect: 'severity left for the reviewer' }] };
  let sev = BASE_SEVERITY[top.class];
  const rules = [{ rule: `base_${top.class}`, fired: true, effect: `start at ${sev}` }];
  const failed = !!checklist && checklist.summary.failed > 0;
  rules.push({ rule: 'manual_measurement_outside_limit', fired: failed, effect: failed ? '+1' : 'no change' });
  if (failed) sev += 1;
  const capped = sev > DOMAIN.autoSeverityCap;
  rules.push({ rule: 'automatic_severity_cap', fired: capped, effect: capped ? `capped at ${DOMAIN.autoSeverityCap}` : 'no change' });
  return { severity: Math.min(DOMAIN.autoSeverityCap, sev), rules };
}

function assessDomain({ submission, suggestions, context }) {
  const flags = [];
  const ex = submission.extras;
  const meas = validateMeasurements(ex.measurements);
  if (!meas.ok) flags.push('measurements_invalid');
  const profileCheck = validateStandardProfile(context && context.standard);
  let checklist = null;
  if (profileCheck.ok) checklist = evaluateChecklist(meas.value, suggestions, context.standard);
  else flags.push('standard_profile_missing');
  const registry = (context && context.auditorRegistry) || [];
  const auditorVerified = registry.includes(submission.reporterRef);
  if (ex.submitterKind !== undefined && !['citizen', 'trained_auditor'].includes(ex.submitterKind)) flags.push('submitter_kind_invalid');
  if (ex.submitterKind === 'trained_auditor' && !auditorVerified) flags.push('auditor_not_in_registry');
  if (Object.keys(meas.value).length && !auditorVerified) flags.push('measurements_from_unverified_submitter');
  const sev = scoreSeverity(suggestions, checklist && auditorVerified ? checklist : null);
  let routing = null;
  const wards = submission.location ? ((context && context.wards) || []).filter((w) => inBox(w.bbox, submission.location.lat, submission.location.lng)) : [];
  if (!submission.location) flags.push('routing_no_location');
  else if (wards.length === 1) routing = { target: wards[0].desk, category: 'ward_office', basis: 'ward_boundary', wardId: wards[0].wardId, deadlineHours: null };
  else flags.push(wards.length ? 'routing_ward_ambiguous' : 'routing_outside_known_wards');
  return {
    assessment: {
      severity: sev.severity,
      severityLabel: sev.severity ? SEVERITY_LABELS[sev.severity] : null,
      rules: sev.rules,
      checklist,
      measurementSource: Object.keys(meas.value).length ? { method: meas.method, verifiedSubmitter: auditorVerified } : null,
      legalFinding: false,
    },
    routing,
    flags,
  };
}

/**
 * Remediation ticket for a human-confirmed record. It lists measured shortfalls and
 * items to verify on site, names the profile used and says it is not a legal finding.
 * No personal data and no media are included.
 */
export function buildRemediationTicket(record, { now }) {
  const nowMs = toMs(now);
  if (![TRIAGE_STATUS.CONFIRMED, TRIAGE_STATUS.CORRECTED].includes(record.status) || !record.final) throw new TriageError('A human must confirm the record before a ticket is created.', 'not_confirmed');
  const routing = record.final.routing;
  if (!routing || !routing.target) throw new TriageError('Routing is unresolved; a reviewer must set a ward office first.', 'routing_unresolved');
  const cl = record.assessment && record.assessment.checklist;
  const items = cl ? cl.items.filter((i) => ['fail', 'review_suggested'].includes(i.result)) : [];
  return {
    ticketId: `tk-${sha256Hex(`${record.recordId}|${record.review.at}`).slice(0, 14)}`,
    recordId: record.recordId,
    createdAt: iso(nowMs),
    wardOffice: routing.target,
    class: record.final.class,
    severity: record.final.severity,
    measuredShortfalls: items.filter((i) => i.result === 'fail').map((i) => ({ item: i.item, measured: i.value, limit: i.limit, shortfall: i.shortfall })),
    toVerifyOnSite: items.filter((i) => i.result === 'review_suggested').map((i) => i.item),
    standardRef: cl ? { profileId: cl.profileId, version: cl.profileVersion, source: cl.profileSource } : null,
    evidenceSha256: record.evidence.sha256,
    location: record.location ? { lat: record.location.lat, lng: record.location.lng } : null,
    legalFinding: false,
    disclaimer: 'Remediation ticket from a reviewed report. It is not a legal finding of non-compliance.',
  };
}

/** Reports of the same class in the same ward at the same spot are one problem. */
export function accessGroupKey(record) {
  return `${recordClass(record) || 'unclassified'}|${(record.routing && record.routing.wardId) || 'no_ward'}`;
}
export function clusterAccessReports(records, options = {}) {
  return clusterReports(records, { radiusM: DOMAIN.duplicateRadiusM, groupKey: accessGroupKey, ...options });
}

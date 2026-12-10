/**
 * Assisted digitisation of handwritten applications at offline civic counters (#2736).
 *
 * A pure, dependency-free core for the parts around a handwriting recogniser:
 *  1. Deterministic image preprocessing on plain grayscale pixel arrays: 3x3 median
 *     denoise, Otsu threshold, skew estimation by projection profile, and deskew.
 *     (This is a small pure-JS stand-in. A deployment can swap in OpenCV for speed.)
 *  2. Script detection and language-aware post-processing of recogniser text.
 *  3. A counter record where STAFF must verify every field, one by one, before it can
 *     be completed. Every completed record carries a non-eligibility disclaimer.
 *  4. Uncertainty descriptions for a review screen, worst fields first.
 *  5. An offline queue with sealed (encrypted by an injected function) payloads, retry
 *     with backoff, idempotency keys, and wipe-after-sync.
 *  6. Benchmark by script (character error rate per script, never one pooled number)
 *     and value-free correction analytics.
 *
 * The handwriting recogniser is NOT part of this module. It is replaceable, and none
 * is bundled. Nothing here decides eligibility. Output is a data-entry aid only.
 *
 * No storage, network, crypto or clock access happens here. Time and sealing functions
 * are injected.
 */

export const SERVICE_VERSION = 'counter-intake-1';
export const PREPROCESS_VERSION = 'preprocess-js-1';

export const DISCLAIMER =
  'This digitised form is a data-entry copy checked by counter staff. It does not decide, promise or imply eligibility for any service or benefit.';

export const DEFAULT_CONFIG = Object.freeze({
  highMin: 0.9,
  mediumMin: 0.7,
  maxPixels: 4000000,
  maxDim: 4096,
  maxFields: 100,
  maxValueLength: 500,
  maxQueue: 500,
  maxAttempts: 8,
  baseBackoffMs: 30000,
  maxBackoffMs: 6 * 3600 * 1000,
  maxAgeMs: 14 * 24 * 3600 * 1000,
  maxAuditEvents: 5000,
  minAnalyticsCount: 5,
  minBenchmarkSamples: 30,
});

const KEY_RE = /^[a-z][A-Za-z0-9_]{0,40}$/;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const BLOCKED_KEY_RE = /biometric|fingerprint|iris|faceimage|facescan|voiceprint|photo|image|selfie/i;

export class CounterIntakeError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'CounterIntakeError';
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
// Image preprocessing (grayscale, 0 = black ink, 255 = white paper)
// ---------------------------------------------------------------------------

function checkImage(img, config = DEFAULT_CONFIG) {
  const ok =
    img && Number.isInteger(img.width) && Number.isInteger(img.height) && img.width >= 1 && img.height >= 1 &&
    img.width <= config.maxDim && img.height <= config.maxDim && img.width * img.height <= config.maxPixels &&
    (img.data instanceof Uint8Array || img.data instanceof Uint8ClampedArray) && img.data.length === img.width * img.height;
  if (!ok) throw new CounterIntakeError('bad_image', 'image must be {width, height, data} grayscale within size limits');
}

/** 3x3 median filter with clamped edges. Removes isolated salt-and-pepper noise. */
export function medianFilter3(img, config = DEFAULT_CONFIG) {
  checkImage(img, config);
  const { width: w, height: h, data } = img;
  const out = new Uint8Array(w * h);
  const win = new Array(9);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let n = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        const yy = Math.min(h - 1, Math.max(0, y + dy));
        for (let dx = -1; dx <= 1; dx += 1) {
          win[n] = data[yy * w + Math.min(w - 1, Math.max(0, x + dx))];
          n += 1;
        }
      }
      win.sort((a, b) => a - b);
      out[y * w + x] = win[4];
    }
  }
  return { width: w, height: h, data: out };
}

/** Otsu threshold. Returns 0..255. A flat image returns 128. */
export function otsuThreshold(img, config = DEFAULT_CONFIG) {
  checkImage(img, config);
  const hist = new Array(256).fill(0);
  for (const v of img.data) hist[v] += 1;
  const total = img.data.length;
  let sum = 0;
  for (let i = 0; i < 256; i += 1) sum += i * hist[i];
  let wB = 0;
  let sumB = 0;
  let best = -1;
  let threshold = 128;
  for (let t = 0; t < 256; t += 1) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      threshold = t;
    }
  }
  return threshold;
}

/** Pixels at or below the threshold become ink (0), the rest paper (255). */
export function binarize(img, threshold, config = DEFAULT_CONFIG) {
  checkImage(img, config);
  const t = threshold === undefined ? otsuThreshold(img, config) : threshold;
  const out = new Uint8Array(img.data.length);
  for (let i = 0; i < out.length; i += 1) out[i] = img.data[i] <= t ? 0 : 255;
  return { width: img.width, height: img.height, data: out };
}

/**
 * Estimate text-line tilt in degrees by projection profile on a binarised image.
 * Positive means lines descend to the right (image y grows downward). The search is
 * limited to +-maxAngle. Returns { angleDeg, confident } where confident is false when
 * there is too little ink or no angle stands out.
 */
export function estimateSkew(img, { maxAngle = 15, step = 0.5, maxPoints = 20000 } = {}, config = DEFAULT_CONFIG) {
  checkImage(img, config);
  if (!(maxAngle > 0 && maxAngle <= 45 && step > 0 && step <= 5)) throw new CounterIntakeError('bad_config', 'maxAngle in (0,45], step in (0,5]');
  const bin = binarize(img, undefined, config);
  const pts = [];
  for (let i = 0; i < bin.data.length; i += 1) if (bin.data[i] === 0) pts.push(i);
  if (pts.length < 50) return { angleDeg: 0, confident: false };
  const stride = Math.max(1, Math.ceil(pts.length / maxPoints));
  const xs = [];
  const ys = [];
  for (let i = 0; i < pts.length; i += stride) {
    xs.push(pts[i] % bin.width);
    ys.push(Math.floor(pts[i] / bin.width));
  }
  const rows = bin.height + bin.width + 2;
  const offset = bin.width;
  let bestAngle = 0;
  let bestScore = -1;
  let sumScore = 0;
  let count = 0;
  const n = Math.round(maxAngle / step);
  for (let k = -n; k <= n; k += 1) {
    const a = k * step;
    const rad = (a * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const hist = new Float64Array(rows);
    for (let i = 0; i < xs.length; i += 1) hist[Math.round(ys[i] * c - xs[i] * s) + offset] += 1;
    let score = 0;
    for (const v of hist) score += v * v;
    sumScore += score;
    count += 1;
    if (score > bestScore + 1e-9 || (Math.abs(score - bestScore) <= 1e-9 && Math.abs(a) < Math.abs(bestAngle))) {
      bestScore = score;
      bestAngle = a;
    }
  }
  const mean = sumScore / count;
  return { angleDeg: bestAngle, confident: bestScore > mean * 1.05 };
}

/** Rotate by -angleDeg about the centre (nearest neighbour, paper-white fill). */
export function deskew(img, angleDeg, config = DEFAULT_CONFIG) {
  checkImage(img, config);
  if (typeof angleDeg !== 'number' || !Number.isFinite(angleDeg) || Math.abs(angleDeg) > 45) throw new CounterIntakeError('bad_angle', 'angle must be within +-45 degrees');
  const { width: w, height: h, data } = img;
  const rad = (angleDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  const out = new Uint8Array(w * h).fill(255);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      const sx = Math.round(cx + dx * c - dy * s);
      const sy = Math.round(cy + dx * s + dy * c);
      if (sx >= 0 && sx < w && sy >= 0 && sy < h) out[y * w + x] = data[sy * w + sx];
    }
  }
  return { width: w, height: h, data: out };
}

/**
 * Standard pipeline: median denoise, estimate skew, deskew when the estimate is
 * confident and non-zero. The original is never modified. Returns the cleaned image and
 * a record of what was done (for the audit trail).
 */
export function preprocessPage(img, options = {}) {
  const clean = medianFilter3(img);
  const skew = estimateSkew(clean, options.skew);
  const apply = skew.confident && skew.angleDeg !== 0;
  const out = apply ? deskew(clean, skew.angleDeg) : clean;
  return { image: out, steps: { version: PREPROCESS_VERSION, denoise: 'median3', skewDeg: skew.angleDeg, skewConfident: skew.confident, deskewed: apply } };
}

// ---------------------------------------------------------------------------
// Script detection and post-processing
// ---------------------------------------------------------------------------

const SCRIPT_RANGES = [
  ['Deva', 0x900, 0x97f], ['Beng', 0x980, 0x9ff], ['Guru', 0xa00, 0xa7f], ['Gujr', 0xa80, 0xaff], ['Orya', 0xb00, 0xb7f],
  ['Taml', 0xb80, 0xbff], ['Telu', 0xc00, 0xc7f], ['Knda', 0xc80, 0xcff], ['Mlym', 0xd00, 0xd7f], ['Arab', 0x600, 0x6ff],
];
export const SUPPORTED_SCRIPTS = Object.freeze(['Latn', ...SCRIPT_RANGES.map((r) => r[0])]);

const DIGIT_ZEROS = [0x30, 0x660, 0x6f0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66];

export function toAsciiDigits(text) {
  let out = '';
  for (const ch of String(text ?? '')) {
    const cp = ch.codePointAt(0);
    const zero = DIGIT_ZEROS.find((z) => cp >= z && cp <= z + 9);
    out += zero === undefined ? ch : String(cp - zero);
  }
  return out;
}

/** Count letters per script. Returns { dominant, scripts: {Deva: n, ...}, mixed }. */
export function detectScript(text) {
  const counts = {};
  for (const ch of String(text ?? '')) {
    const cp = ch.codePointAt(0);
    let script = null;
    const hit = SCRIPT_RANGES.find((r) => cp >= r[1] && cp <= r[2]);
    if (hit && /\p{L}|\p{M}/u.test(ch)) script = hit[0];
    else if (/[A-Za-z]/.test(ch)) script = 'Latn';
    if (script) counts[script] = (counts[script] || 0) + 1;
  }
  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return { dominant: entries.length ? entries[0][0] : null, scripts: counts, mixed: entries.length > 1 };
}

const CONFUSABLE_DIGITS = { O: '0', o: '0', Q: '0', D: '0', I: '1', l: '1', '|': '1', Z: '2', S: '5', s: '5', B: '8', G: '6' };

function stripControl(str) {
  let out = '';
  for (const ch of str) {
    const code = ch.codePointAt(0);
    const control = code < 0x20 || (code >= 0x7f && code <= 0x9f) || code === 0x200b || code === 0x200e || code === 0x200f || (code >= 0x2028 && code <= 0x202e) || code === 0xfeff;
    out += control ? ' ' : ch;
  }
  return out;
}

/**
 * Post-process recogniser text for a field type ('text' | 'digits' | 'date' | 'phone').
 * Returns { text, flags[] }. Flags say what was changed or looks wrong, so the review
 * screen can show it. Changes are conservative and only touch digit-like field types.
 */
export function postProcess(raw, fieldType = 'text') {
  const flags = [];
  let text = stripControl(String(raw ?? '').normalize('NFC')).replace(/\s+/g, ' ').trim();
  const detected = detectScript(text);
  if (detected.mixed) flags.push('mixed_script');
  if (['digits', 'date', 'phone'].includes(fieldType)) {
    const native = toAsciiDigits(text);
    if (native !== text) flags.push('native_digits_converted');
    text = native;
    let swapped = 0;
    text = [...text].map((ch) => {
      if (Object.prototype.hasOwnProperty.call(CONFUSABLE_DIGITS, ch)) {
        swapped += 1;
        return CONFUSABLE_DIGITS[ch];
      }
      return ch;
    }).join('');
    if (swapped) flags.push('look_alike_letters_replaced');
    if (fieldType !== 'date') text = text.replace(/[\s-]/g, '');
    if (fieldType === 'phone' && !/^(\+91)?[6-9]\d{9}$/.test(text)) flags.push('phone_shape');
    if (fieldType === 'digits' && !/^\d+$/.test(text)) flags.push('not_all_digits');
  }
  if (text === '') flags.push('empty');
  return { text, flags, script: detected.dominant };
}

// ---------------------------------------------------------------------------
// Counter record: staff verify every field
// ---------------------------------------------------------------------------

export const STAFF_ROLES = Object.freeze(['counter_staff', 'supervisor']);

function bandFor(conf, cfg) {
  if (conf >= cfg.highMin) return 'high';
  if (conf >= cfg.mediumMin) return 'medium';
  return 'low';
}

export function editDistance(a, b, cap = 200) {
  const x = [...String(a)].slice(0, cap);
  const y = [...String(b)].slice(0, cap);
  let prev = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i += 1) {
    const cur = [i];
    for (let j = 1; j <= y.length; j += 1) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[y.length];
}

const bucket = (d) => (d === 0 ? 'none' : d <= 2 ? 'small' : d <= 6 ? 'medium' : 'large');

/** Describe the uncertainty of one field for a review screen. */
export function describeUncertainty(field) {
  const reasons = [];
  if (field.band === 'low') reasons.push('low_confidence');
  else if (field.band === 'medium') reasons.push('medium_confidence');
  for (const f of field.flags) reasons.push(f);
  if (field.expectedScript && field.script && field.script !== field.expectedScript) reasons.push('unexpected_script');
  const level = reasons.some((r) => ['low_confidence', 'unexpected_script', 'mixed_script', 'empty'].includes(r)) ? 'high_uncertainty' : reasons.length ? 'some_uncertainty' : 'low_uncertainty';
  return { level, reasons };
}

/**
 * Create a counter record from recogniser output.
 *  schema: { id, version, fields: [{ key, label, type: 'text'|'digits'|'date'|'phone', expectedScript? }] }
 *  recognised: { engine: { name, version }, preprocess?, fields: [{ key, text, confidence }] } | null
 * With null or malformed recogniser output, the record opens with empty fields for typing.
 */
export function createCounterRecord(schema, recognised, options = {}) {
  const cfg = { ...DEFAULT_CONFIG, ...(options.config || {}) };
  const now = options.now || (() => Date.now());
  if (!schema || typeof schema.id !== 'string' || !ID_RE.test(schema.id) || !Number.isInteger(schema.version) || !Array.isArray(schema.fields) || schema.fields.length === 0 || schema.fields.length > cfg.maxFields) {
    throw new CounterIntakeError('bad_schema', 'schema invalid');
  }
  const defs = new Map();
  for (const d of schema.fields) {
    const ok = d && typeof d.key === 'string' && KEY_RE.test(d.key) && !BLOCKED_KEY_RE.test(d.key) && !defs.has(d.key) && typeof d.label === 'string' && d.label.trim() !== '' && ['text', 'digits', 'date', 'phone'].includes(d.type) && (d.expectedScript === undefined || SUPPORTED_SCRIPTS.includes(d.expectedScript));
    if (!ok) throw new CounterIntakeError('bad_schema', `bad field ${d && d.key}`);
    defs.set(d.key, d);
  }
  const audit = [];
  let seq = 0;
  function record(type, extra = {}) {
    seq += 1;
    const prevHash = audit.length ? audit[audit.length - 1].hash : '0'.repeat(64);
    const body = { seq, at: now(), type, serviceVersion: SERVICE_VERSION, schemaId: schema.id, schemaVersion: schema.version, ...extra, prevHash };
    body.hash = sha256Hex(JSON.stringify(body));
    audit.push(body);
    if (audit.length > cfg.maxAuditEvents) audit.shift();
  }
  const valid = recognised && typeof recognised === 'object' && Array.isArray(recognised.fields) && recognised.engine && typeof recognised.engine.name === 'string' && typeof recognised.engine.version === 'string';
  const engine = valid ? { name: recognised.engine.name.slice(0, 40), version: recognised.engine.version.slice(0, 40) } : { name: 'none', version: 'none' };
  const fields = new Map();
  for (const [key, d] of defs) fields.set(key, { key, label: d.label, type: d.type, expectedScript: d.expectedScript || null, text: '', original: '', confidence: null, band: 'none', flags: ['empty'], script: null, originalScript: null, source: 'manual', verified: false, verifiedBy: null, editedBy: null, distance: 0 });
  let dropped = 0;
  if (valid) {
    for (const item of recognised.fields) {
      const ok = item && typeof item.key === 'string' && fields.has(item.key) && typeof item.text === 'string' && item.text.length <= cfg.maxValueLength && typeof item.confidence === 'number' && item.confidence >= 0 && item.confidence <= 1 && fields.get(item.key).source === 'manual';
      if (!ok) {
        dropped += 1;
        continue;
      }
      const f = fields.get(item.key);
      const pp = postProcess(item.text, f.type);
      f.text = pp.text;
      f.original = pp.text;
      f.flags = pp.flags;
      f.script = pp.script;
      f.originalScript = pp.script;
      f.confidence = Math.round(item.confidence * 1000) / 1000;
      f.band = bandFor(item.confidence, cfg);
      f.source = 'recogniser';
    }
  }
  record('record_started', { mode: valid ? 'recogniser' : 'manual', engineName: engine.name, engineVersion: engine.version, preprocessVersion: recognised && recognised.preprocess && typeof recognised.preprocess.version === 'string' ? recognised.preprocess.version.slice(0, 40) : null, dropped });
  let closed = false;

  function staffOk(staff, action) {
    const ok = staff && typeof staff === 'object' && typeof staff.id === 'string' && ID_RE.test(staff.id) && STAFF_ROLES.includes(staff.role);
    if (!ok) {
      record('denied', { action });
      throw new CounterIntakeError('forbidden', 'a counter staff member must do this');
    }
  }
  const get = (key) => {
    if (closed) throw new CounterIntakeError('closed', 'record is closed');
    const f = fields.get(key);
    if (!f) throw new CounterIntakeError('unknown_field', 'unknown field');
    return f;
  };
  const view = (f) => ({ key: f.key, label: f.label, type: f.type, text: f.text, confidence: f.confidence, band: f.band, script: f.script, source: f.source, verified: f.verified, uncertainty: describeUncertainty(f) });

  const api = {
    disclaimer: DISCLAIMER,
    /** Fields, least certain first, so staff look at the risky ones first. */
    reviewList() {
      const rank = { high_uncertainty: 0, some_uncertainty: 1, low_uncertainty: 2 };
      return [...fields.values()].map(view).sort((a, b) => rank[a.uncertainty.level] - rank[b.uncertainty.level] || (a.confidence ?? -1) - (b.confidence ?? -1) || (a.key < b.key ? -1 : 1));
    },
    /** Staff change a value. This clears any earlier verification of the field. */
    edit(staff, key, text) {
      staffOk(staff, 'edit');
      const f = get(key);
      if (typeof text !== 'string' || text.length > cfg.maxValueLength) throw new CounterIntakeError('bad_value', 'text required');
      const pp = postProcess(text, f.type);
      f.distance = editDistance(f.original, pp.text);
      f.text = pp.text;
      f.flags = pp.flags;
      f.script = pp.script;
      f.verified = false;
      f.editedBy = staff.id;
      record('edited', { field: key, staffId: staff.id, band: f.band, script: f.script, distance: bucket(f.distance) });
      return view(f);
    },
    /** Staff verify one field. There is deliberately no verify-all. */
    verify(staff, key) {
      staffOk(staff, 'verify');
      const f = get(key);
      f.verified = true;
      f.verifiedBy = staff.id;
      record('verified', { field: key, staffId: staff.id, band: f.band });
      return view(f);
    },
    status() {
      const unverified = [...fields.values()].filter((f) => !f.verified).map((f) => f.key);
      return { complete: unverified.length === 0, unverified };
    },
    /**
     * Complete the record. Every field must be verified. Returns the data to queue,
     * the disclaimer and version info. The record is closed afterwards.
     */
    complete(staff) {
      staffOk(staff, 'complete');
      if (closed) throw new CounterIntakeError('closed', 'record is closed');
      const st = api.status();
      if (!st.complete) throw Object.assign(new CounterIntakeError('not_verified', 'staff must verify every field'), { unverified: st.unverified });
      const values = {};
      for (const f of fields.values()) values[f.key] = f.text;
      const analytics = api.analytics();
      record('completed', { staffId: staff.id, corrected: analytics.totals.corrected });
      closed = true;
      const result = { schemaId: schema.id, schemaVersion: schema.version, values, verifiedBy: [...new Set([...fields.values()].map((f) => f.verifiedBy))].sort(), disclaimer: DISCLAIMER, serviceVersion: SERVICE_VERSION, engine, analytics };
      for (const f of fields.values()) {
        f.text = '';
        f.original = '';
      }
      return result;
    },
    /** Value-free correction analytics. */
    analytics() {
      const perField = {};
      const totals = { shown: 0, corrected: 0 };
      for (const f of fields.values()) {
        if (f.source !== 'recogniser') continue;
        const corrected = f.editedBy && f.distance > 0 ? 1 : 0;
        perField[f.key] = { band: f.band, script: f.originalScript || 'unknown', corrected, distance: bucket(f.distance) };
        totals.shown += 1;
        totals.corrected += corrected;
      }
      return { schemaId: schema.id, engineName: engine.name, engineVersion: engine.version, perField, totals };
    },
    auditLog() {
      return audit.map((e) => ({ ...e }));
    },
  };
  return api;
}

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

/** Merge analytics into per-field, band and script correction rates, hiding small groups. */
export function aggregateAnalytics(list, { minCount = DEFAULT_CONFIG.minAnalyticsCount } = {}) {
  const groups = new Map();
  for (const a of list) {
    for (const [field, p] of Object.entries(a.perField || {})) {
      const key = [a.schemaId, `${a.engineName}@${a.engineVersion}`, field, p.band, p.script].join('|');
      const g = groups.get(key) || { schemaId: a.schemaId, engine: `${a.engineName}@${a.engineVersion}`, field, band: p.band, script: p.script, shown: 0, corrected: 0 };
      g.shown += 1;
      g.corrected += p.corrected;
      groups.set(key, g);
    }
  }
  const rows = [];
  let suppressed = 0;
  for (const [, g] of [...groups.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1))) {
    if (g.shown < minCount) suppressed += 1;
    else rows.push({ ...g, correctionRate: Math.round((g.corrected / g.shown) * 1000) / 1000 });
  }
  return { rows, suppressedGroups: suppressed };
}

// ---------------------------------------------------------------------------
// Benchmark by script
// ---------------------------------------------------------------------------

/**
 * Benchmark recogniser output against ground truth, per script. Samples:
 * [{ script, expected, actual }]. Character error rate (CER) is edit distance over
 * expected length, summed per script. There is NO pooled headline number: `worst` names
 * the weakest script, and scripts with fewer than `minSamples` samples are flagged
 * `lowSample` so a small group cannot look better than it is.
 */
export function benchmarkByScript(samples, { minSamples = DEFAULT_CONFIG.minBenchmarkSamples, maxCer } = {}) {
  const by = {};
  let skipped = 0;
  for (const s of samples) {
    if (!s || typeof s.script !== 'string' || !SUPPORTED_SCRIPTS.includes(s.script) || typeof s.expected !== 'string' || typeof s.actual !== 'string' || s.expected.length === 0) {
      skipped += 1;
      continue;
    }
    const g = by[s.script] || { n: 0, exact: 0, distance: 0, chars: 0 };
    const exp = s.expected.normalize('NFC');
    const act = s.actual.normalize('NFC');
    g.n += 1;
    g.exact += exp === act ? 1 : 0;
    g.distance += editDistance(exp, act);
    g.chars += [...exp].length;
    by[s.script] = g;
  }
  const scripts = {};
  let worst = null;
  for (const script of Object.keys(by).sort()) {
    const g = by[script];
    const cer = Math.round((g.distance / g.chars) * 10000) / 10000;
    scripts[script] = { n: g.n, cer, exactMatchRate: Math.round((g.exact / g.n) * 1000) / 1000, lowSample: g.n < minSamples, meetsTarget: maxCer === undefined ? null : cer <= maxCer && g.n >= minSamples };
    if (worst === null || cer > scripts[worst].cer) worst = script;
  }
  return { scripts, worst, skipped };
}

// ---------------------------------------------------------------------------
// Offline queue
// ---------------------------------------------------------------------------

const QUEUE_STATUSES = ['pending', 'failed', 'synced', 'needs_attention'];

/** True for one persisted queue item as returned by `snapshot()`. */
function isRestorableItem(i) {
  if (!i || typeof i !== 'object' || typeof i.id !== 'string' || !ID_RE.test(i.id) || !QUEUE_STATUSES.includes(i.status)) return false;
  if (!Number.isInteger(i.attempts) || i.attempts < 0 || !Number.isFinite(i.createdAt) || !Number.isFinite(i.nextAttemptAt)) return false;
  if (i.lastError !== null && typeof i.lastError !== 'string') return false;
  // A synced item has no payload left; every other item must still hold its sealed payload.
  return i.status === 'synced' ? i.sealed === null : i.sealed !== null && i.sealed !== undefined;
}

/**
 * Offline queue for completed records. Payloads are sealed by the injected `seal`
 * function (use real encryption in production). Without `seal` and `unseal` the queue
 * refuses to start, so plaintext never lands in a store by accident.
 * Items are never dropped silently: stale items turn into `needs_attention`.
 *
 * Optional additions for persistent storage (#2756). Callers that do not use them get
 * the original behaviour:
 *  - `seal(text, id)` and `unseal(sealed, id)` also receive the item id, so a sealing
 *    function can bind the ciphertext to its item. `unseal` may return a promise.
 *  - `enqueueAsync` for a `seal` that returns a promise (for example Web Crypto).
 *  - `snapshot()` returns the items in their sealed form for a device store, and
 *    `options.restore` loads them again. Entries that fail validation are not loaded and
 *    are counted in `restored().rejected`, so the caller can tell staff about them.
 *  - `remove(id)` deletes a synced item, or an item a person has looked at
 *    (`needs_attention`). Pending and failed items cannot be removed.
 *  - `sync(send, { ignoreBackoff: true })` sends items whose backoff has not ended (a
 *    person pressed "send now"), and a sender result with `permanent: true` moves the
 *    item straight to `needs_attention` (for example the server refused it).
 */
export function createOfflineQueue(options = {}) {
  const { seal, unseal } = options;
  if (typeof seal !== 'function' || typeof unseal !== 'function') throw new CounterIntakeError('no_seal', 'seal and unseal functions are required');
  const cfg = { ...DEFAULT_CONFIG, ...(options.config || {}) };
  const now = options.now || (() => Date.now());
  const items = new Map();
  const restoreReport = { loaded: 0, rejected: 0 };
  for (const entry of Array.isArray(options.restore) ? options.restore : []) {
    if (isRestorableItem(entry) && !items.has(entry.id) && items.size < cfg.maxQueue) {
      items.set(entry.id, { id: entry.id, status: entry.status, attempts: entry.attempts, createdAt: entry.createdAt, nextAttemptAt: entry.nextAttemptAt, lastError: entry.lastError, sealed: entry.sealed });
      restoreReport.loaded += 1;
    } else {
      restoreReport.rejected += 1;
    }
  }

  const meta = (i) => ({ id: i.id, status: i.status, attempts: i.attempts, createdAt: i.createdAt, nextAttemptAt: i.nextAttemptAt, lastError: i.lastError });
  const checkEnqueue = (completed, idempotencyKey) => {
    if (!completed || !completed.values || completed.disclaimer !== DISCLAIMER) throw new CounterIntakeError('bad_record', 'a completed, verified record is required');
    if (typeof idempotencyKey !== 'string' || !ID_RE.test(idempotencyKey)) throw new CounterIntakeError('bad_key', 'idempotency key required');
  };
  const isThenable = (v) => v !== null && (typeof v === 'object' || typeof v === 'function') && typeof v.then === 'function';

  return {
    /** Queue a completed record. Same idempotency key returns the existing item. */
    enqueue(completed, idempotencyKey) {
      checkEnqueue(completed, idempotencyKey);
      if (items.has(idempotencyKey)) return meta(items.get(idempotencyKey));
      if (items.size >= cfg.maxQueue) throw new CounterIntakeError('queue_full', 'offline queue is full, sync before adding more');
      const sealed = seal(JSON.stringify(completed), idempotencyKey);
      if (isThenable(sealed)) throw new CounterIntakeError('async_seal', 'this seal function is asynchronous, use enqueueAsync');
      const item = { id: idempotencyKey, status: 'pending', attempts: 0, createdAt: now(), nextAttemptAt: now(), lastError: null, sealed };
      items.set(idempotencyKey, item);
      return meta(item);
    },
    /** Same as `enqueue`, for a `seal` function that returns a promise. */
    async enqueueAsync(completed, idempotencyKey) {
      checkEnqueue(completed, idempotencyKey);
      if (items.has(idempotencyKey)) return meta(items.get(idempotencyKey));
      if (items.size >= cfg.maxQueue) throw new CounterIntakeError('queue_full', 'offline queue is full, sync before adding more');
      const sealed = await seal(JSON.stringify(completed), idempotencyKey);
      if (sealed === null || sealed === undefined) throw new CounterIntakeError('no_seal', 'seal returned nothing');
      // Another call may have queued the same key while this one was sealing.
      if (items.has(idempotencyKey)) return meta(items.get(idempotencyKey));
      if (items.size >= cfg.maxQueue) throw new CounterIntakeError('queue_full', 'offline queue is full, sync before adding more');
      const item = { id: idempotencyKey, status: 'pending', attempts: 0, createdAt: now(), nextAttemptAt: now(), lastError: null, sealed };
      items.set(idempotencyKey, item);
      return meta(item);
    },
    /** Items in their sealed form, oldest first, for a device store. Never plaintext. */
    snapshot() {
      return [...items.values()].sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1)).map((i) => ({ ...meta(i), sealed: i.sealed }));
    },
    /** What `options.restore` loaded and how many entries it could not use. */
    restored() {
      return { ...restoreReport };
    },
    /** Delete a synced item, or one a person dealt with (`needs_attention`). */
    remove(id) {
      const i = items.get(id);
      if (!i || (i.status !== 'synced' && i.status !== 'needs_attention')) throw new CounterIntakeError('bad_state', 'only synced or needs_attention items can be removed');
      items.delete(id);
      return meta(i);
    },
    /** Move stale unsynced items to needs_attention (never deleted without a person). */
    sweep() {
      const t = now();
      let moved = 0;
      for (const i of items.values()) {
        if ((i.status === 'pending' || i.status === 'failed') && t - i.createdAt > cfg.maxAgeMs) {
          i.status = 'needs_attention';
          moved += 1;
        }
      }
      return moved;
    },
    /**
     * Try to send due items, oldest first, one at a time. `send(payload, key)` returns a
     * promise of { ok: boolean, error?: string }. A thrown error counts as a failure.
     * Successful items have their payload wiped.
     */
    async sync(send, syncOptions = {}) {
      if (typeof send !== 'function') throw new CounterIntakeError('bad_sender', 'send function required');
      this.sweep();
      const t = now();
      const ignoreBackoff = Boolean(syncOptions && syncOptions.ignoreBackoff);
      const due = [...items.values()].filter((i) => (i.status === 'pending' || i.status === 'failed') && (ignoreBackoff || i.nextAttemptAt <= t)).sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
      const result = { synced: [], failed: [] };
      for (const i of due) {
        // The item may have been removed or settled while an earlier send was awaited.
        if (items.get(i.id) !== i || (i.status !== 'pending' && i.status !== 'failed')) continue;
        let res;
        try {
          res = await send(JSON.parse(await unseal(i.sealed, i.id)), i.id);
        } catch {
          res = { ok: false, error: 'send_threw' };
        }
        i.attempts += 1;
        if (res && res.ok === true) {
          i.status = 'synced';
          i.sealed = null;
          i.lastError = null;
          result.synced.push(i.id);
        } else {
          i.lastError = res && typeof res.error === 'string' ? res.error.slice(0, 60) : 'unknown';
          i.status = i.attempts >= cfg.maxAttempts || (res && res.permanent === true) ? 'needs_attention' : 'failed';
          i.nextAttemptAt = now() + Math.min(cfg.maxBackoffMs, cfg.baseBackoffMs * 2 ** (i.attempts - 1));
          result.failed.push(i.id);
        }
      }
      return result;
    },
    /** A person resets an item that needs attention so it is tried again. */
    retry(id) {
      const i = items.get(id);
      if (!i || i.status !== 'needs_attention') throw new CounterIntakeError('bad_state', 'only needs_attention items can be retried');
      i.status = 'pending';
      i.attempts = 0;
      i.nextAttemptAt = now();
      return meta(i);
    },
    list() {
      return [...items.values()].map(meta).sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
    },
    stats() {
      const s = { pending: 0, failed: 0, synced: 0, needs_attention: 0 };
      for (const i of items.values()) s[i.status] += 1;
      return s;
    },
    /** Drop synced items' metadata older than maxAgeMs. Unsynced items are kept. */
    purgeSynced() {
      let n = 0;
      for (const [k, i] of items) {
        if (i.status === 'synced' && now() - i.createdAt > cfg.maxAgeMs) {
          items.delete(k);
          n += 1;
        }
      }
      return n;
    },
  };
}

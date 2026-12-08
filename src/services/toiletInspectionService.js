/**
 * Public toilet cleanliness and facility-condition inspection assistant (#2726).
 *
 * A pure, dependency-free core for a structured photo-checklist inspection of a
 * public toilet: water availability, fixtures, cleanliness, accessibility and
 * lighting. It does NOT include a camera app, a trained vision model, storage, HTTP
 * routes or UI.
 *
 * Sections:
 *   1. Capture safety: allowed photo areas (never stall interiors), strict upload
 *      warnings, "person in frame" rejection and a deterministic redaction helper.
 *   2. Inspection draft schema and validation (closed schema, no personal data).
 *   3. Replaceable vision contract per checklist item, with fallback and calibration.
 *      Suggestions never change a state by themselves.
 *   4. Configurable, validated, hashed scoring config and a transparent score with a
 *      per-item breakdown and explicit critical failures.
 *   5. Role-based access, staff confirmation with overrides, and maintenance tickets
 *      that exist only after confirmation.
 *   6. Offline inspection: idempotent batch sync with conflict detection and a
 *      deterministic retry schedule.
 *   7. Audit chain, retention, messages.
 *
 * Scores and grades are advisory summaries for maintenance planning. They are not
 * used for penalties, and no user of a facility is ever identified or recorded.
 */
// ---------------------------------------------------------------------------
// Shared building blocks (self-contained copy; no cross-module import so this
// module can be wired or removed on its own).
// ---------------------------------------------------------------------------

const SHA_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

/** Pure SHA-256 of a string (UTF-8), lower-case hex. Used for audit-chain integrity. */
export function sha256Hex(text) {
  const data = new TextEncoder().encode(String(text));
  const bitLen = data.length * 8;
  const padded = new Uint8Array(((data.length + 9 + 63) >> 6) << 6);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bitLen / 0x100000000));
  view.setUint32(padded.length - 4, bitLen >>> 0);
  const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(off + i * 4);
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
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0; h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0; h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + hh) >>> 0;
  }
  return h.map((x) => x.toString(16).padStart(8, '0')).join('');
}

/** JSON with sorted keys, so hashes do not depend on property order. */
export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
}

const EARTH_RADIUS_M = 6371000;
const RAD = Math.PI / 180;

export function haversineM(a, b) {
  const dLat = (b.lat - a.lat) * RAD;
  const dLon = (b.lon - a.lon) * RAD;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function isValidLatLon(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
}

/** Round a coordinate. 3 decimals is about 110 m: enough for asset matching, not for a doorstep. */
export function coarsenLatLon(lat, lon, decimals = 3) {
  const f = 10 ** decimals;
  return { lat: Math.round(lat * f) / f, lon: Math.round(lon * f) / f };
}

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

/** Strict UTC ISO-8601 parser. Returns epoch ms or null. */
export function parseIsoUtc(value) {
  if (typeof value !== 'string' || !ISO_RE.test(value)) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  // Reject rolled-over dates such as 2026-02-31.
  if (new Date(ms).toISOString().slice(0, 10) !== value.slice(0, 10)) return null;
  return ms;
}

const FORBIDDEN_KEY_RE =
  /(face|biometric|plate|licen[cs]e|fingerprint|iris|embedding|selfie|rawimage|imagedata|base64|^name$|fullname|firstname|lastname|^phone|mobile|^email|^address|aadhaa?r|passport|^ssn$|^dob$|birthdate|vehicleno|registrationno)/i;
// Attestation flags such as facesMasked say that data was removed; they hold no data.
const MASK_ATTESTATION_KEY_RE = /^(faces|plates|persons|people)Masked$/;
const EMAIL_RE = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const PHONE_RE = /(?:\+?\d[\s-]?){10,}/;
const DATA_URI_RE = /^data:/i;
// A hex digest (for example a SHA-256) is not a phone number even if it has a run of digits.
const HEX_DIGEST_RE = /^[0-9a-f]{32,128}$/;

/**
 * Walk any value and return the paths of keys or values that look like personal
 * data, biometrics or embedded media. The reports in this module carry metadata
 * and hashes only, so anything in this list is rejected, not stored.
 */
export function findForbiddenContent(value, path = '$', out = [], depth = 0) {
  if (depth > 8) { out.push(`${path} (too deep)`); return out; }
  if (typeof value === 'string') {
    if (HEX_DIGEST_RE.test(value)) return out;
    if (DATA_URI_RE.test(value) || value.length > 2000) out.push(`${path} (embedded media or oversized string)`);
    else if (EMAIL_RE.test(value) || PHONE_RE.test(value)) out.push(`${path} (contact detail in value)`);
    return out;
  }
  if (Array.isArray(value)) {
    value.forEach((v, i) => findForbiddenContent(v, `${path}[${i}]`, out, depth + 1));
    return out;
  }
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      if (FORBIDDEN_KEY_RE.test(key) && !MASK_ATTESTATION_KEY_RE.test(key)) out.push(`${path}.${key}`);
      else findForbiddenContent(value[key], `${path}.${key}`, out, depth + 1);
    }
  }
  return out;
}

/** Clean a free-text note: no control characters, bounded, no contact details. */
export function sanitizeNote(text, max = 500) {
  if (typeof text !== 'string') return { ok: false, error: 'note must be a string' };
  // eslint-disable-next-line no-control-regex
  const cleaned = text.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (cleaned.length > max) return { ok: false, error: `note longer than ${max} characters` };
  if (EMAIL_RE.test(cleaned) || PHONE_RE.test(cleaned)) return { ok: false, error: 'note must not contain contact details' };
  return { ok: true, value: cleaned };
}

const OPAQUE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
export function isOpaqueId(value) {
  return typeof value === 'string' && OPAQUE_ID_RE.test(value);
}

// ---- audit log (hash chained) ---------------------------------------------

/**
 * Append-only, hash-chained audit log. Tamper evidence only: it is not a
 * signature, and the chain head should be anchored off-box (signed record or a
 * non-identifying hash) in a real deployment.
 */
export function createAuditLog({ now = () => new Date().toISOString() } = {}) {
  const entries = [];
  const hashOf = (e) => sha256Hex(stableStringify({ ...e, hash: undefined }));
  return {
    append(type, { actorId = 'system', actorRole = 'system', subjectId = null, data = {} } = {}) {
      if (typeof type !== 'string' || !/^[a-z0-9_.]{1,64}$/.test(type)) throw new Error('invalid audit type');
      if (!isOpaqueId(actorId)) throw new Error('actorId must be an opaque id');
      const bad = findForbiddenContent(data);
      if (bad.length) throw new Error(`audit data rejected: ${bad[0]}`);
      const entry = {
        seq: entries.length + 1,
        at: now(),
        type,
        actorId,
        actorRole,
        subjectId,
        data: JSON.parse(JSON.stringify(data)),
        prevHash: entries.length ? entries[entries.length - 1].hash : 'GENESIS',
      };
      entry.hash = hashOf(entry);
      entries.push(entry);
      return entry;
    },
    entries: () => entries.map((e) => JSON.parse(JSON.stringify(e))),
    forSubject: (id) => entries.filter((e) => e.subjectId === id).map((e) => JSON.parse(JSON.stringify(e))),
    head: () => (entries.length ? entries[entries.length - 1].hash : 'GENESIS'),
    /** Returns { ok } or { ok:false, brokenAt } for a copied list of entries. */
    verify: (list = entries) => verifyAuditChain(list),
  };
}

export function verifyAuditChain(list) {
  let prev = 'GENESIS';
  for (let i = 0; i < list.length; i += 1) {
    const e = list[i];
    const expected = sha256Hex(stableStringify({ ...e, hash: undefined }));
    if (e.seq !== i + 1 || e.prevHash !== prev || e.hash !== expected) return { ok: false, brokenAt: i + 1 };
    prev = e.hash;
  }
  return { ok: true, length: list.length };
}

// ---- confidence calibration -------------------------------------------------

/**
 * Fit an isotonic (monotone) step calibration from { score, correct } samples.
 * Equal-width bins on [0,1], pool-adjacent-violators, deterministic. Also
 * returns the expected calibration error (ECE) on the same samples.
 */
export function fitCalibration(samples, binCount = 10) {
  if (!Array.isArray(samples) || samples.length === 0) throw new Error('samples required');
  if (!Number.isInteger(binCount) || binCount < 2 || binCount > 50) throw new Error('binCount must be 2..50');
  let blocks = Array.from({ length: binCount }, (_, i) => ({ lo: i / binCount, hi: (i + 1) / binCount, n: 0, pos: 0, sum: 0 }));
  for (const s of samples) {
    if (!Number.isFinite(s.score) || s.score < 0 || s.score > 1) throw new Error('score must be within 0..1');
    const i = Math.min(binCount - 1, Math.floor(s.score * binCount));
    blocks[i].n += 1;
    blocks[i].sum += s.score;
    if (s.correct) blocks[i].pos += 1;
  }
  const raw = blocks.map((b) => ({ ...b }));
  blocks = blocks.filter((b) => b.n > 0);
  // Pool adjacent violators on the non-empty bins.
  const stack = [];
  for (const b of blocks) {
    stack.push({ lo: b.lo, hi: b.hi, n: b.n, pos: b.pos });
    while (stack.length > 1) {
      const top = stack[stack.length - 1];
      const prev = stack[stack.length - 2];
      if (prev.pos / prev.n <= top.pos / top.n) break;
      stack.splice(stack.length - 2, 2, { lo: prev.lo, hi: top.hi, n: prev.n + top.n, pos: prev.pos + top.pos });
    }
  }
  const steps = stack.map((b) => ({ lo: b.lo, hi: b.hi, rate: Math.round((b.pos / b.n) * 1e6) / 1e6, n: b.n }));
  let ece = 0;
  for (const b of raw) {
    if (!b.n) continue;
    const meanScore = b.sum / b.n;
    ece += (b.n / samples.length) * Math.abs(b.pos / b.n - meanScore);
  }
  return { steps, ece: Math.round(ece * 1e6) / 1e6, sampleCount: samples.length };
}

/** Map a raw model score to a calibrated probability using fitCalibration().steps. */
export function calibrateScore(steps, score) {
  if (!Number.isFinite(score) || score < 0 || score > 1) return null;
  if (!Array.isArray(steps) || steps.length === 0) return null;
  let chosen = steps[0];
  for (const s of steps) {
    if (score >= s.lo) chosen = s;
  }
  return chosen.rate;
}

// ---- evaluation metrics -------------------------------------------------------

function prf(samples, label) {
  let tp = 0; let fp = 0; let fn = 0;
  for (const s of samples) {
    if (s.predicted === label && s.truth === label) tp += 1;
    else if (s.predicted === label) fp += 1;
    else if (s.truth === label) fn += 1;
  }
  const r6 = (x) => Math.round(x * 1e6) / 1e6;
  return {
    label, tp, fp, fn,
    precision: tp + fp ? r6(tp / (tp + fp)) : null,
    recall: tp + fn ? r6(tp / (tp + fn)) : null,
  };
}

/**
 * Per-label precision/recall overall, per subgroup (e.g. lighting, camera
 * class) and for low-quality inputs. Groups smaller than `minGroupSize` are
 * reported as insufficient data instead of a misleading number.
 */
export function evaluateClassifier(samples, { labels, groupBy = 'group', minGroupSize = 20 } = {}) {
  if (!Array.isArray(samples) || samples.length === 0) throw new Error('samples required');
  if (!Array.isArray(labels) || labels.length === 0) throw new Error('labels required');
  const block = (list) => (list.length < minGroupSize
    ? { n: list.length, insufficientData: true }
    : {
      n: list.length,
      accuracy: Math.round((list.filter((s) => s.truth === s.predicted).length / list.length) * 1e6) / 1e6,
      perLabel: labels.map((l) => prf(list, l)),
    });
  const groups = {};
  for (const g of [...new Set(samples.map((s) => s[groupBy] ?? 'unknown'))].sort()) {
    groups[g] = block(samples.filter((s) => (s[groupBy] ?? 'unknown') === g));
  }
  return {
    overall: block(samples),
    groups,
    lowQuality: block(samples.filter((s) => s.quality === 'low')),
    goodQuality: block(samples.filter((s) => s.quality !== 'low')),
  };
}

/** Small seeded PRNG (mulberry32) so synthetic test fixtures are reproducible. */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- safe inference wrapper -------------------------------------------------------

/**
 * Run a replaceable inference function. Any throw, rejection, timeout or
 * malformed output becomes a fallback result: the caller then routes the item to
 * manual review. Never throws.
 */
export async function runInferenceSafely(inferFn, input, { validateOutput, timeoutMs = 3000 } = {}) {
  if (typeof inferFn !== 'function') return { ok: false, fallbackReason: 'inference_not_configured' };
  let timer;
  try {
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), timeoutMs); });
    const output = await Promise.race([Promise.resolve().then(() => inferFn(input)), timeout]);
    const problem = validateOutput ? validateOutput(output) : null;
    if (problem) return { ok: false, fallbackReason: 'inference_output_invalid', detail: problem };
    return { ok: true, output };
  } catch (err) {
    return { ok: false, fallbackReason: err && err.message === 'timeout' ? 'inference_timeout' : 'inference_error' };
  } finally {
    clearTimeout(timer);
  }
}

// ---- retention --------------------------------------------------------------------

/**
 * Decide whether a stored record is past its retention period. `schedule` maps a
 * record class to a number of days. A legal hold keeps a record. Unknown classes
 * are kept and flagged so a missing schedule never silently deletes data.
 */
export function retentionDecision(record, nowMs, schedule) {
  if (record.legalHold === true) return { action: 'retain', reason: 'legal_hold' };
  const days = schedule[record.class];
  if (!Number.isFinite(days) || days < 0) return { action: 'retain', reason: 'no_schedule_for_class' };
  const created = parseIsoUtc(record.createdAt);
  if (created === null) return { action: 'retain', reason: 'invalid_created_at' };
  return nowMs - created >= days * 86400000
    ? { action: 'purge', reason: 'retention_expired' }
    : { action: 'retain', reason: 'within_retention' };
}

/** Split records into kept and purged. Purged records leave only a tombstone. */
export function applyRetention(records, nowMs, schedule) {
  const kept = []; const tombstones = [];
  for (const r of records) {
    const d = retentionDecision(r, nowMs, schedule);
    if (d.action === 'purge') {
      tombstones.push({ id: r.id, class: r.class, purgedAt: new Date(nowMs).toISOString(), contentHash: sha256Hex(stableStringify(r)) });
    } else kept.push(r);
  }
  return { kept, tombstones };
}

// ---- message catalog (multilingual hook) ----------------------------------------------

/**
 * Message catalog with English as the required base. Other locales are added by
 * translators; `missingKeys` lists what a locale still lacks and lookups fall
 * back to English, never to a raw key.
 */
export function createMessageCatalog(base) {
  const locales = { en: { ...base } };
  return {
    register(locale, messages) {
      if (!/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(locale)) throw new Error('invalid locale tag');
      locales[locale] = { ...messages };
    },
    t(locale, key, params = {}) {
      const text = (locales[locale] && locales[locale][key]) ?? locales.en[key];
      if (text === undefined) return '';
      return text.replace(/\{(\w+)\}/g, (_, p) => (params[p] === undefined ? '' : String(params[p])));
    },
    missingKeys: (locale) => Object.keys(locales.en).filter((k) => !(locales[locale] && locales[locale][k])),
    locales: () => Object.keys(locales).sort(),
  };
}

// ---- human review queue ---------------------------------------------------------------

const REVIEW_STATUS = Object.freeze(['pending', 'in_review', 'confirmed', 'corrected', 'dismissed', 'appealed', 'appeal_upheld', 'appeal_rejected']);

/**
 * Human-review queue with role-based permissions, correction, appeal and a
 * four-eyes rule on appeals (the appeal reviewer must differ from the original
 * reviewer). Every transition writes an audit event. `permissions` maps a role to
 * the list of actions it may perform: list, claim, decide, appeal, resolve_appeal.
 */
export function createReviewQueue({ audit, permissions, now = () => new Date().toISOString(), validateDecision }) {
  const items = new Map();
  const can = (actor, action) => !!actor && isOpaqueId(actor.id) && (permissions[actor.role] || []).includes(action);
  const deny = (action, actor, id) => {
    audit.append('review.denied', { actorId: isOpaqueId(actor && actor.id) ? actor.id : 'unknown', actorRole: (actor && actor.role) || 'none', subjectId: id ?? null, data: { action } });
    return { ok: false, code: 'forbidden' };
  };
  const copy = (it) => JSON.parse(JSON.stringify(it));
  return {
    enqueue({ id, subjectId, priority = 0, suggestion = null, reason = 'review_required' }) {
      if (!isOpaqueId(id) || items.has(id)) return { ok: false, code: 'invalid_or_duplicate_id' };
      const bad = findForbiddenContent({ suggestion, reason });
      if (bad.length) return { ok: false, code: 'forbidden_content', detail: bad[0] };
      const item = { id, subjectId, priority, suggestion, reason, status: 'pending', enqueuedAt: now(), reviewer: null, decision: null, appeal: null };
      items.set(id, item);
      audit.append('review.enqueued', { subjectId, data: { itemId: id, reason, priority } });
      return { ok: true, item: copy(item) };
    },
    list(actor, { status } = {}) {
      if (!can(actor, 'list')) return deny('list', actor, null);
      const out = [...items.values()].filter((i) => !status || i.status === status)
        .sort((a, b) => b.priority - a.priority || (a.enqueuedAt < b.enqueuedAt ? -1 : a.enqueuedAt > b.enqueuedAt ? 1 : 0) || (a.id < b.id ? -1 : 1));
      return { ok: true, items: out.map(copy) };
    },
    claim(actor, id) {
      if (!can(actor, 'claim')) return deny('claim', actor, id);
      const it = items.get(id);
      if (!it) return { ok: false, code: 'not_found' };
      if (it.status !== 'pending') return { ok: false, code: 'bad_state' };
      it.status = 'in_review'; it.reviewer = actor.id;
      audit.append('review.claimed', { actorId: actor.id, actorRole: actor.role, subjectId: it.subjectId, data: { itemId: id } });
      return { ok: true, item: copy(it) };
    },
    /** decision: confirmed (suggestion accepted), corrected (reviewer label differs) or dismissed. */
    decide(actor, id, { decision, finalLabel = null, note = '' }) {
      if (!can(actor, 'decide')) return deny('decide', actor, id);
      const it = items.get(id);
      if (!it) return { ok: false, code: 'not_found' };
      if (it.status !== 'in_review' || it.reviewer !== actor.id) return { ok: false, code: 'bad_state' };
      if (!['confirmed', 'corrected', 'dismissed'].includes(decision)) return { ok: false, code: 'invalid_decision' };
      if (decision === 'corrected' && !finalLabel) return { ok: false, code: 'final_label_required' };
      if (validateDecision) {
        const problem = validateDecision({ decision, finalLabel, item: copy(it), actor });
        if (problem) return { ok: false, code: 'rejected_by_policy', detail: problem };
      }
      const n = sanitizeNote(note);
      if (!n.ok) return { ok: false, code: 'invalid_note', detail: n.error };
      it.status = decision;
      it.decision = { decision, finalLabel, note: n.value, by: actor.id, at: now() };
      audit.append('review.decided', { actorId: actor.id, actorRole: actor.role, subjectId: it.subjectId, data: { itemId: id, decision, finalLabel, overrodeSuggestion: decision !== 'confirmed' } });
      return { ok: true, item: copy(it) };
    },
    /** The affected party (or their representative) contests a decision. */
    appeal(actor, id, { reason }) {
      if (!can(actor, 'appeal')) return deny('appeal', actor, id);
      const it = items.get(id);
      if (!it) return { ok: false, code: 'not_found' };
      if (!['confirmed', 'corrected', 'dismissed'].includes(it.status)) return { ok: false, code: 'bad_state' };
      const n = sanitizeNote(reason, 1000);
      if (!n.ok || !n.value) return { ok: false, code: 'invalid_reason' };
      it.status = 'appealed';
      it.appeal = { reason: n.value, at: now(), outcome: null };
      audit.append('review.appealed', { actorId: actor.id, actorRole: actor.role, subjectId: it.subjectId, data: { itemId: id } });
      return { ok: true, item: copy(it) };
    },
    resolveAppeal(actor, id, { outcome, finalLabel = null, note = '' }) {
      if (!can(actor, 'resolve_appeal')) return deny('resolve_appeal', actor, id);
      const it = items.get(id);
      if (!it) return { ok: false, code: 'not_found' };
      if (it.status !== 'appealed') return { ok: false, code: 'bad_state' };
      if (it.decision && it.decision.by === actor.id) return { ok: false, code: 'four_eyes_required' };
      if (!['upheld', 'rejected'].includes(outcome)) return { ok: false, code: 'invalid_outcome' };
      if (outcome === 'upheld' && !finalLabel) return { ok: false, code: 'final_label_required' };
      const n = sanitizeNote(note);
      if (!n.ok) return { ok: false, code: 'invalid_note', detail: n.error };
      it.status = outcome === 'upheld' ? 'appeal_upheld' : 'appeal_rejected';
      it.appeal.outcome = { outcome, finalLabel, note: n.value, by: actor.id, at: now() };
      audit.append('review.appeal_resolved', { actorId: actor.id, actorRole: actor.role, subjectId: it.subjectId, data: { itemId: id, outcome, finalLabel } });
      return { ok: true, item: copy(it) };
    },
    get: (id) => (items.has(id) ? copy(items.get(id)) : null),
    size: () => items.size,
  };
}

export { REVIEW_STATUS };

// ===========================================================================
// Domain: toilet inspection
// ===========================================================================

export const SCHEMA_VERSION = 'toilet-inspection/1';
export const MODEL_CONTRACT_VERSION = 'toilet-model-contract/1';

export const ITEM_IDS = Object.freeze(['water_availability', 'fixtures', 'cleanliness', 'accessibility', 'lighting']);

/** Photo areas. Stall interiors are deliberately not allowed. */
export const PHOTO_AREAS = Object.freeze(['entrance', 'washbasin', 'common_fixtures', 'corridor', 'signage', 'exterior']);
export const ITEM_AREAS = Object.freeze({
  water_availability: ['washbasin', 'common_fixtures'],
  fixtures: ['common_fixtures', 'washbasin'],
  cleanliness: ['corridor', 'entrance', 'washbasin', 'common_fixtures'],
  accessibility: ['entrance', 'signage', 'corridor'],
  lighting: ['corridor', 'entrance'],
});

/** Placeholder scoring configuration. A jurisdiction replaces it; it is validated and hashed. */
export const DEFAULT_SCORING = Object.freeze({
  version: 'toilet-scoring/1',
  items: {
    water_availability: { weight: 0.25, states: { available: 1, intermittent: 0.5, none: 0 }, critical: ['none'] },
    fixtures: { weight: 0.2, states: { intact: 1, minor_damage: 0.6, broken: 0.1 }, critical: [] },
    cleanliness: { weight: 0.3, states: { clean: 1, acceptable: 0.6, dirty: 0.1 }, critical: [] },
    accessibility: { weight: 0.15, states: { accessible: 1, partial: 0.5, not_accessible: 0 }, critical: ['not_accessible'] },
    lighting: { weight: 0.1, states: { good: 1, dim: 0.5, none: 0 }, critical: [] },
  },
  grades: { good: 75, fair: 50 },
  ticketAtOrBelow: 0.5,
});

export const DEFAULT_POLICY = Object.freeze({
  thresholds: { suggestMin: 0.85, reviewMin: 0.5 },
  maxDraftAgeDays: 14,
  maxBatch: 50,
  maxPhotosPerItem: 4,
  retryBaseSeconds: 30,
  retryMaxSeconds: 3600,
  retentionDays: { draft_inspection: 30, confirmed_inspection: 730, ticket: 1095, audit_event: 1095 },
});

export const ROLE_PERMISSIONS = Object.freeze({
  inspector: ['submit', 'view_own'],
  supervisor: ['submit', 'view_own', 'view_all', 'confirm', 'create_ticket'],
  maintenance: ['view_tickets', 'update_ticket'],
  auditor: ['view_all', 'view_audit'],
});

const HEX64_RE = /^[0-9a-f]{64}$/;
const DRAFT_KEYS = new Set(['inspectionId', 'facilityId', 'startedAt', 'items', 'schemaVersion', 'deviceClockOffsetSeconds']);
const ITEM_KEYS = new Set(['observedState', 'photos']);
const PHOTO_KEYS = new Set(['sha256', 'widthPx', 'heightPx', 'area', 'personDetectedBeforeMask', 'privacy']);
const PRIVACY_KEYS = new Set(['facesMasked', 'personsMasked', 'maskVersion']);

// ---- 1. capture safety ---------------------------------------------------------------------

/** Data for a capture screen: ordered steps, allowed areas and the warnings to show first. */
export function captureChecklist(config = DEFAULT_SCORING) {
  return {
    warnings: [
      'Do not photograph people. If anyone is in view, wait and retake the photo.',
      'Never photograph the inside of a stall or any person using the facility.',
      'Photos are checked and masked before upload. Photos that show a person are rejected.',
    ],
    steps: Object.keys(config.items).map((id, i) => ({ step: i + 1, itemId: id, allowedAreas: ITEM_AREAS[id] || [], states: Object.keys(config.items[id].states) })),
  };
}

/**
 * Deterministic redaction helper. `boxes` come from a replaceable detector as
 * [{ x, y, w, h }]. The function blacks the boxes out and returns a new buffer. It
 * does not detect anything itself. A detector that finds nothing proves nothing,
 * which is why photos that report a person before masking are rejected anyway.
 */
export function redactRegions({ width, height, gray }, boxes) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || !gray || gray.length !== width * height) throw new Error('invalid buffer');
  const out = Uint8Array.from(gray);
  const mark = new Uint8Array(out.length);
  let covered = 0;
  for (const b of boxes) {
    if (![b.x, b.y, b.w, b.h].every(Number.isInteger) || b.w < 1 || b.h < 1 || b.x < 0 || b.y < 0 || b.x + b.w > width || b.y + b.h > height) throw new Error('box out of bounds');
    for (let y = b.y; y < b.y + b.h; y += 1) {
      for (let x = b.x; x < b.x + b.w; x += 1) {
        const i = y * width + x;
        out[i] = 0;
        if (!mark[i]) { mark[i] = 1; covered += 1; }
      }
    }
  }
  return { gray: out, coveredPixels: covered, coveredFraction: Math.round((covered / out.length) * 1e6) / 1e6 };
}

function validatePhoto(p, itemId, path, errors) {
  if (!p || typeof p !== 'object') { errors.push(`${path} must be an object`); return; }
  for (const k of Object.keys(p)) if (!PHOTO_KEYS.has(k)) errors.push(`${path}: unknown field ${k}`);
  if (!HEX64_RE.test(p.sha256 || '')) errors.push(`${path}.sha256 must be 64 hex characters`);
  if (!Number.isInteger(p.widthPx) || !Number.isInteger(p.heightPx) || p.widthPx < 1 || p.heightPx < 1 || p.widthPx > 16384 || p.heightPx > 16384) errors.push(`${path} size invalid`);
  if (p.area === 'stall_interior') errors.push(`${path}: stall interiors must never be photographed`);
  else if (!PHOTO_AREAS.includes(p.area)) errors.push(`${path}.area invalid`);
  else if (!(ITEM_AREAS[itemId] || []).includes(p.area)) errors.push(`${path}.area not allowed for ${itemId}`);
  if (p.personDetectedBeforeMask !== false) errors.push(`${path}: photo showed a person or detection result missing; retake without anyone in view`);
  const pr = p.privacy;
  if (!pr || typeof pr !== 'object') errors.push(`${path}.privacy attestation required`);
  else {
    for (const k of Object.keys(pr)) if (!PRIVACY_KEYS.has(k)) errors.push(`${path}: unknown privacy field ${k}`);
    if (pr.facesMasked !== true || pr.personsMasked !== true) errors.push(`${path}: image must be masked before upload`);
    if (typeof pr.maskVersion !== 'string' || !/^[A-Za-z0-9._-]{1,40}$/.test(pr.maskVersion)) errors.push(`${path}.privacy.maskVersion invalid`);
  }
}

// ---- 2. draft validation ----------------------------------------------------------------------

export function validateInspectionDraft(draft, { facilities, config = DEFAULT_SCORING, nowMs = Date.now(), policy = DEFAULT_POLICY, maxFutureMs = 5 * 60000 } = {}) {
  const errors = [];
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) return { ok: false, errors: ['draft must be an object'] };
  const forbidden = findForbiddenContent(draft);
  if (forbidden.length) errors.push(`forbidden content at ${forbidden.slice(0, 3).join(', ')}`);
  for (const k of Object.keys(draft)) if (!DRAFT_KEYS.has(k)) errors.push(`unknown field: ${k}`);
  if (draft.schemaVersion !== undefined && draft.schemaVersion !== SCHEMA_VERSION) errors.push('unsupported schemaVersion');
  if (!isOpaqueId(draft.inspectionId)) errors.push('inspectionId must be an opaque id');
  if (!isOpaqueId(draft.facilityId) || (Array.isArray(facilities) && !facilities.some((f) => f.id === draft.facilityId))) errors.push('facilityId unknown');
  const t = parseIsoUtc(draft.startedAt);
  if (t === null) errors.push('startedAt must be UTC ISO-8601');
  else if (t > nowMs + maxFutureMs) errors.push('startedAt is in the future');
  else if (nowMs - t > policy.maxDraftAgeDays * 86400000) errors.push('draft is too old to sync');
  if (draft.deviceClockOffsetSeconds !== undefined && !(Number.isFinite(draft.deviceClockOffsetSeconds) && Math.abs(draft.deviceClockOffsetSeconds) <= 86400)) errors.push('deviceClockOffsetSeconds invalid');
  const items = draft.items;
  if (!items || typeof items !== 'object' || Array.isArray(items)) errors.push('items required');
  else {
    for (const id of Object.keys(items)) if (!config.items[id]) errors.push(`unknown item: ${id}`);
    for (const id of Object.keys(config.items)) {
      const it = items[id];
      if (!it) { errors.push(`item missing: ${id}`); continue; }
      for (const k of Object.keys(it)) if (!ITEM_KEYS.has(k)) errors.push(`${id}: unknown field ${k}`);
      if (it.observedState !== undefined && config.items[id].states[it.observedState] === undefined) errors.push(`${id}.observedState invalid`);
      if (!Array.isArray(it.photos) || it.photos.length < 1) errors.push(`${id}: at least one photo required`);
      else if (it.photos.length > policy.maxPhotosPerItem) errors.push(`${id}: too many photos`);
      else it.photos.forEach((p, i) => validatePhoto(p, id, `${id}.photos[${i}]`, errors));
    }
  }
  return errors.length ? { ok: false, errors } : { ok: true, errors: [] };
}

// ---- 3. vision contract ------------------------------------------------------------------------------

export function validateModelOutput(o, itemId, config = DEFAULT_SCORING) {
  if (!o || typeof o !== 'object') return 'output must be an object';
  if (typeof o.modelVersion !== 'string' || !/^[A-Za-z0-9._-]{1,60}$/.test(o.modelVersion)) return 'modelVersion invalid';
  if (!config.items[itemId] || config.items[itemId].states[o.state] === undefined) return 'state invalid for item';
  if (!Number.isFinite(o.score) || o.score < 0 || o.score > 1) return 'score must be within 0..1';
  return null;
}

/** Advisory suggestion for one item. It never sets a state. */
export function buildItemSuggestion({ inference, calibrationSteps, policy = DEFAULT_POLICY }) {
  if (!inference || !inference.ok) return { mode: 'manual_fallback', state: null, band: 'manual_only', confidence: null, modelVersion: null, reason: (inference && inference.fallbackReason) || 'inference_not_configured', advisory: true };
  const c = calibrateScore(calibrationSteps, inference.output.score);
  if (c === null) return { mode: 'model_assisted', state: null, band: 'uncalibrated', confidence: null, modelVersion: inference.output.modelVersion, reason: 'uncalibrated_model_score', advisory: true };
  const band = c >= policy.thresholds.suggestMin ? 'high' : c >= policy.thresholds.reviewMin ? 'medium' : 'low';
  return { mode: 'model_assisted', state: band === 'low' ? null : inference.output.state, band, confidence: c, modelVersion: inference.output.modelVersion, reason: band === 'low' ? 'confidence_below_review_threshold' : null, advisory: true };
}

// ---- 4. scoring ------------------------------------------------------------------------------------------

export function validateScoringConfig(cfg) {
  const errors = [];
  if (!cfg || typeof cfg !== 'object' || typeof cfg.version !== 'string' || !/^[A-Za-z0-9._/-]{1,40}$/.test(cfg.version)) return { ok: false, errors: ['version invalid'] };
  const ids = Object.keys(cfg.items || {});
  if (!ids.length) errors.push('items required');
  let sum = 0;
  for (const id of ids) {
    const it = cfg.items[id];
    if (!ITEM_IDS.includes(id)) errors.push(`unknown item: ${id}`);
    if (!Number.isFinite(it.weight) || it.weight < 0 || it.weight > 1) errors.push(`${id}.weight invalid`); else sum += it.weight;
    const states = it.states || {};
    if (!Object.keys(states).length) errors.push(`${id}.states required`);
    for (const [s, v] of Object.entries(states)) {
      if (!/^[a-z_]{1,32}$/.test(s)) errors.push(`${id}.states.${s} name invalid`);
      if (!Number.isFinite(v) || v < 0 || v > 1) errors.push(`${id}.states.${s} must be within 0..1`);
    }
    for (const c of it.critical || []) if (states[c] === undefined) errors.push(`${id}.critical refers to unknown state ${c}`);
  }
  if (ids.length && Math.abs(sum - 1) > 1e-9) errors.push('weights must sum to 1');
  const g = cfg.grades;
  if (!g || !(g.good <= 100 && g.fair >= 0 && g.fair < g.good)) errors.push('grades must satisfy 0 <= fair < good <= 100');
  if (!Number.isFinite(cfg.ticketAtOrBelow) || cfg.ticketAtOrBelow < 0 || cfg.ticketAtOrBelow >= 1) errors.push('ticketAtOrBelow must be within 0..1 (exclusive of 1)');
  return { ok: errors.length === 0, errors };
}

export function scoringConfigHash(cfg) { return sha256Hex(stableStringify(cfg)); }

/**
 * Transparent score from CONFIRMED states. Every item contributes weight x state
 * value; the breakdown lists each contribution. Missing items give `incomplete`.
 * Critical states force the grade `critical_attention` whatever the number says.
 */
export function computeScore(states, cfg = DEFAULT_SCORING) {
  const v = validateScoringConfig(cfg);
  if (!v.ok) throw new Error(`invalid scoring config: ${v.errors[0]}`);
  const configHash = scoringConfigHash(cfg);
  const ids = Object.keys(cfg.items).sort();
  const missing = ids.filter((id) => !states || cfg.items[id].states[states[id]] === undefined);
  if (missing.length) return { complete: false, score: null, grade: 'incomplete', missing, breakdown: [], criticalFailures: [], configVersion: cfg.version, configHash };
  const breakdown = ids.map((id) => {
    const value = cfg.items[id].states[states[id]];
    return { itemId: id, state: states[id], value, weight: cfg.items[id].weight, points: Math.round(cfg.items[id].weight * value * 100 * 100) / 100 };
  });
  const score = Math.round(breakdown.reduce((a, b) => a + b.points, 0) * 100) / 100;
  const criticalFailures = ids.filter((id) => (cfg.items[id].critical || []).includes(states[id])).map((id) => ({ itemId: id, state: states[id] }));
  const grade = criticalFailures.length ? 'critical_attention' : score >= cfg.grades.good ? 'good' : score >= cfg.grades.fair ? 'fair' : 'poor';
  return { complete: true, score, grade, missing: [], breakdown, criticalFailures, configVersion: cfg.version, configHash };
}

// ---- 5 and 6. service: access, confirmation, tickets, offline sync --------------------------------------------------

/** Deterministic exponential backoff for an offline client. */
export function nextRetryDelaySeconds(attempt, policy = DEFAULT_POLICY) {
  if (!Number.isInteger(attempt) || attempt < 0) throw new Error('attempt must be a non-negative integer');
  return Math.min(policy.retryMaxSeconds, policy.retryBaseSeconds * 2 ** Math.min(attempt, 20));
}

/** Client-side queue for drafts captured offline. Pure data: persistence is the caller's job. */
export function createOfflineQueue() {
  const entries = new Map();
  return {
    enqueue(draft) {
      if (!draft || !isOpaqueId(draft.inspectionId)) throw new Error('draft needs an inspectionId');
      if (!entries.has(draft.inspectionId)) entries.set(draft.inspectionId, { draft: JSON.parse(JSON.stringify(draft)), attempts: 0, status: 'pending' });
      return entries.get(draft.inspectionId).status;
    },
    pending: () => [...entries.values()].filter((e) => e.status === 'pending').map((e) => e.draft),
    markResult(inspectionId, result) {
      const e = entries.get(inspectionId); if (!e) return false;
      if (['accepted', 'duplicate'].includes(result)) e.status = 'synced';
      else if (result === 'conflict') e.status = 'conflict';
      else if (result === 'rejected') e.status = 'rejected';
      else { e.attempts += 1; }
      return true;
    },
    retryDelay: (inspectionId) => { const e = entries.get(inspectionId); return e ? nextRetryDelaySeconds(e.attempts) : null; },
    status: (inspectionId) => (entries.has(inspectionId) ? entries.get(inspectionId).status : null),
  };
}

export function createInspectionService({ facilities, inferFn = null, calibrationSteps = null, scoring = DEFAULT_SCORING, policy = DEFAULT_POLICY, permissions = ROLE_PERMISSIONS, now = () => new Date().toISOString(), nowMs = () => Date.now() } = {}) {
  const sv = validateScoringConfig(scoring);
  if (!sv.ok) throw new Error(`invalid scoring config: ${sv.errors[0]}`);
  const audit = createAuditLog({ now });
  const inspections = new Map(); const tickets = new Map(); let ticketCounter = 0;
  const copy = (x) => JSON.parse(JSON.stringify(x));
  const can = (actor, a) => !!actor && isOpaqueId(actor.id) && (permissions[actor.role] || []).includes(a);
  const deny = (actor, action, subjectId) => {
    audit.append('access.denied', { actorId: actor && isOpaqueId(actor.id) ? actor.id : 'unknown', actorRole: (actor && actor.role) || 'none', subjectId: subjectId ?? null, data: { action } });
    return { ok: false, code: 'forbidden' };
  };
  const contentHash = (d) => sha256Hex(stableStringify({ ...d, deviceClockOffsetSeconds: undefined }));

  async function submit(actor, draft) {
    if (!can(actor, 'submit')) return deny(actor, 'submit', draft && isOpaqueId(draft.inspectionId) ? draft.inspectionId : null);
    const v = validateInspectionDraft(draft, { facilities, config: scoring, nowMs: nowMs(), policy });
    if (!v.ok) {
      audit.append('inspection.rejected', { actorId: actor.id, actorRole: actor.role, data: { errorCount: v.errors.length, personOrMask: v.errors.some((e) => e.includes('person') || e.includes('masked') || e.includes('stall')) } });
      return { ok: false, code: 'invalid_draft', errors: v.errors };
    }
    const hash = contentHash(draft);
    const existing = inspections.get(draft.inspectionId);
    if (existing) return existing.contentHash === hash ? { ok: true, duplicate: true, inspection: copy(existing) } : { ok: false, code: 'conflict', existingHash: existing.contentHash, incomingHash: hash };
    const suggestions = {};
    for (const id of Object.keys(scoring.items)) {
      const photo = draft.items[id].photos[0];
      const inference = await runInferenceSafely(inferFn, { itemId: id, imageSha256: photo.sha256 }, { validateOutput: (o) => validateModelOutput(o, id, scoring) });
      if (!inference.ok) audit.append('inference.fallback', { subjectId: draft.inspectionId, data: { itemId: id, reason: inference.fallbackReason } });
      suggestions[id] = buildItemSuggestion({ inference, calibrationSteps, policy });
    }
    const rec = {
      inspectionId: draft.inspectionId, facilityId: draft.facilityId, inspectorId: actor.id, startedAt: draft.startedAt, submittedAt: now(),
      status: 'submitted', contentHash: hash, schemaVersion: SCHEMA_VERSION,
      items: Object.fromEntries(Object.keys(scoring.items).map((id) => [id, {
        observedState: draft.items[id].observedState ?? null,
        photoHashes: draft.items[id].photos.map((p) => p.sha256), areas: draft.items[id].photos.map((p) => p.area),
        suggestion: suggestions[id],
      }])),
      confirmed: null, tickets: [],
    };
    inspections.set(rec.inspectionId, rec);
    audit.append('inspection.submitted', { actorId: actor.id, actorRole: actor.role, subjectId: rec.inspectionId, data: { facilityId: rec.facilityId, contentHash: hash, scoringVersion: scoring.version } });
    return { ok: true, duplicate: false, inspection: copy(rec) };
  }

  return {
    audit,
    submit,
    /** Role-based read: inspectors see their own, supervisors and auditors see all. */
    get(actor, id) {
      const rec = inspections.get(id);
      if (!rec) return can(actor, 'view_all') || can(actor, 'view_own') ? { ok: false, code: 'not_found' } : deny(actor, 'view', id);
      if (can(actor, 'view_all') || (can(actor, 'view_own') && rec.inspectorId === actor.id)) return { ok: true, inspection: copy(rec) };
      return deny(actor, 'view', id);
    },
    /** Idempotent offline batch sync; each draft gets its own result. */
    async syncOfflineBatch(actor, drafts) {
      if (!can(actor, 'submit')) return deny(actor, 'sync', null);
      if (!Array.isArray(drafts) || drafts.length === 0 || drafts.length > policy.maxBatch) return { ok: false, code: 'invalid_batch' };
      const results = [];
      for (const d of drafts) {
        const r = await submit(actor, d);
        const id = d && isOpaqueId(d.inspectionId) ? d.inspectionId : null;
        results.push({ inspectionId: id, result: r.ok ? (r.duplicate ? 'duplicate' : 'accepted') : r.code === 'conflict' ? 'conflict' : r.code === 'forbidden' ? 'forbidden' : 'rejected', ...(r.ok ? {} : { code: r.code }) });
      }
      audit.append('inspection.batch_synced', { actorId: actor.id, actorRole: actor.role, data: { count: drafts.length, accepted: results.filter((x) => x.result === 'accepted').length, conflicts: results.filter((x) => x.result === 'conflict').length } });
      return { ok: true, results };
    },
    /** Staff confirmation: final states for every item. Overrides of the model are recorded. */
    confirm(actor, id, finalStates, { note = '' } = {}) {
      if (!can(actor, 'confirm')) return deny(actor, 'confirm', id);
      const rec = inspections.get(id); if (!rec) return { ok: false, code: 'not_found' };
      if (rec.status !== 'submitted') return { ok: false, code: 'bad_state' };
      const n = sanitizeNote(note); if (!n.ok) return { ok: false, code: 'invalid_note' };
      const score = computeScore(finalStates, scoring);
      if (!score.complete) return { ok: false, code: 'incomplete_states', missing: score.missing };
      const overrides = Object.keys(scoring.items).filter((i) => rec.items[i].suggestion.state && rec.items[i].suggestion.state !== finalStates[i]).map((i) => ({ itemId: i, suggested: rec.items[i].suggestion.state, final: finalStates[i] }));
      rec.status = 'confirmed';
      rec.confirmed = { by: actor.id, at: now(), states: Object.fromEntries(Object.keys(scoring.items).map((i) => [i, finalStates[i]])), overrides, note: n.value, score };
      audit.append('inspection.confirmed', { actorId: actor.id, actorRole: actor.role, subjectId: id, data: { score: score.score, grade: score.grade, configHash: score.configHash, overrides: overrides.length } });
      return { ok: true, inspection: copy(rec) };
    },
    /** Tickets exist only after staff confirmation. Idempotent per inspection. */
    createTickets(actor, id) {
      if (!can(actor, 'create_ticket')) return deny(actor, 'create_ticket', id);
      const rec = inspections.get(id); if (!rec) return { ok: false, code: 'not_found' };
      if (rec.status !== 'confirmed') return { ok: false, code: 'not_confirmed' };
      if (rec.tickets.length) return { ok: true, created: false, tickets: rec.tickets.map((t) => copy(tickets.get(t))) };
      const made = [];
      for (const itemId of Object.keys(scoring.items).sort()) {
        const state = rec.confirmed.states[itemId];
        if (scoring.items[itemId].states[state] <= scoring.ticketAtOrBelow) {
          ticketCounter += 1;
          const t = { id: `tkt-${String(ticketCounter).padStart(5, '0')}`, inspectionId: id, facilityId: rec.facilityId, itemId, state, status: 'open', createdBy: actor.id, createdAt: now(), evidencePhotoHashes: rec.items[itemId].photoHashes, scoringConfigHash: rec.confirmed.score.configHash };
          tickets.set(t.id, t); rec.tickets.push(t.id); made.push(copy(t));
          audit.append('ticket.created', { actorId: actor.id, actorRole: actor.role, subjectId: t.id, data: { inspectionId: id, itemId, state } });
        }
      }
      return { ok: true, created: true, tickets: made };
    },
    updateTicket(actor, ticketId, status, note = '') {
      if (!can(actor, 'update_ticket')) return deny(actor, 'update_ticket', ticketId);
      const t = tickets.get(ticketId); if (!t) return { ok: false, code: 'not_found' };
      if (!['in_progress', 'done'].includes(status)) return { ok: false, code: 'invalid_status' };
      if (t.status === 'done') return { ok: false, code: 'bad_state' };
      const n = sanitizeNote(note); if (!n.ok) return { ok: false, code: 'invalid_note' };
      t.status = status; audit.append('ticket.updated', { actorId: actor.id, actorRole: actor.role, subjectId: ticketId, data: { status } });
      return { ok: true, ticket: copy(t) };
    },
    listTickets(actor) {
      if (!can(actor, 'view_tickets') && !can(actor, 'view_all')) return deny(actor, 'view_tickets', null);
      return { ok: true, tickets: [...tickets.values()].map(copy) };
    },
    /** Confirmed score history for a facility, oldest first. */
    facilityHistory(actor, facilityId) {
      if (!can(actor, 'view_all')) return deny(actor, 'facility_history', facilityId);
      const list = [...inspections.values()].filter((r) => r.facilityId === facilityId && r.status === 'confirmed').sort((a, b) => (a.confirmed.at < b.confirmed.at ? -1 : 1));
      return { ok: true, history: list.map((r) => ({ inspectionId: r.inspectionId, at: r.confirmed.at, score: r.confirmed.score.score, grade: r.confirmed.score.grade, configVersion: r.confirmed.score.configVersion })) };
    },
    auditView(actor) {
      if (!can(actor, 'view_audit')) return deny(actor, 'view_audit', null);
      return { ok: true, entries: audit.entries(), verify: audit.verify() };
    },
  };
}

// ---- 7. messages --------------------------------------------------------------------------------------------------------

export const MESSAGES = Object.freeze({
  'capture.warning_people': 'Do not photograph people. If anyone is in view, wait and retake the photo.',
  'capture.warning_stall': 'Never photograph the inside of a stall or any person using the facility.',
  'capture.rejected_person': 'This photo was not accepted because a person may be visible. Please retake it with nobody in view.',
  'result.suggestion': 'The assistant suggests "{state}" for {item} ({band} confidence). Staff confirm the final state.',
  'result.manual': 'No automatic suggestion for {item} ({reason}). Please choose the state yourself.',
  'ticket.after_confirmation': 'Maintenance tickets are created only after staff confirm an inspection.',
  'offline.saved': 'Saved on this device. It will be sent when you are online again.',
  'offline.conflict': 'This inspection was already sent with different content. A supervisor will resolve it.',
});
export const messageCatalog = createMessageCatalog(MESSAGES);

export function explainSuggestion(itemId, suggestion, { locale = 'en', catalog = messageCatalog } = {}) {
  return suggestion.state
    ? catalog.t(locale, 'result.suggestion', { state: suggestion.state, item: itemId, band: suggestion.band })
    : catalog.t(locale, 'result.manual', { item: itemId, reason: suggestion.reason || 'unavailable' });
}

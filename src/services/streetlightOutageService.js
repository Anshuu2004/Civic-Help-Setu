/**
 * Streetlight outage detection with night-image enhancement (#2724).
 *
 * A pure, dependency-free core for a night-time streetlight reporting workflow.
 * It does NOT include a camera pipeline, OpenCV, a trained model, storage, HTTP
 * routes or UI. It defines the contracts, deterministic image preprocessing,
 * rules, pole matching, grouping, analytics and human-review workflow around
 * those pieces so they can be wired in later.
 *
 * Sections:
 *   1. Report intake: strict schema, masking attestation, forbidden-content scan.
 *   2. Night-frame preprocessing on a grayscale buffer: percentile stretch, gamma
 *      normalisation, glare blob detection, flat-frame and noise flags
 *      (deterministic equivalents of what an OpenCV step would do).
 *   3. Replaceable inference contract (failed / working / intentionally_dark /
 *      glare_artifact / camera_artifact) with a safe fallback to manual review.
 *   4. Deterministic rules kept apart from the model: intentionally-dark zones,
 *      outage-age tiers, critical locations, repeat-report bump.
 *   5. Pole inventory matching, geospatial grouping into possible feeder faults.
 *   6. Operator confirmation queue with manual override and appeal, audit chain.
 *   7. Outage analytics with small-cell suppression, retention, messages.
 *
 * The module infers nothing about crime, safety perception or resident behaviour:
 * the schema has no field for them and analytics are per asset or per ward only.
 * Images are never stored (hash plus masking attestation). Output is advisory; an
 * operator confirms every outage before any work order or escalation.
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
// Domain: streetlight outages
// ===========================================================================

export const SCHEMA_VERSION = 'streetlight-report/1';
export const RULE_VERSION = 'streetlight-rules/1.0.0';
export const MODEL_CONTRACT_VERSION = 'streetlight-model-contract/1';

/** What a night frame can show. Only `failed` creates an outage candidate. */
export const SCENE_LABELS = Object.freeze(['failed', 'working', 'intentionally_dark', 'glare_artifact', 'camera_artifact']);
export const CRITICAL_CLASSES = Object.freeze(['none', 'junction', 'crossing', 'school', 'hospital_access', 'underpass']);

/** Placeholder policy values, all overridable. Not engineering or legal standards. */
export const DEFAULT_POLICY = Object.freeze({
  thresholds: { suggestMin: 0.85, reviewMin: 0.5 },
  ageHours: { priority: 24, urgent: 72 },
  criticalAgeFactor: 0.5,
  repeatBumpAt: 3,
  verificationSlaHours: 24,
  dedupeWindowHours: 12,
  poleMatchMaxM: 25,
  poleAmbiguityM: 4,
  poleCodeMaxM: 150,
  groupLinkM: 60,
  groupMinPoles: 3,
  minCellSize: 3,
  retentionDays: { unconfirmed_report: 30, dismissed_report: 30, confirmed_outage: 1095, audit_event: 1095 },
});

export const ROLE_PERMISSIONS = Object.freeze({
  reviewer: ['list', 'claim', 'decide'],
  operator: ['list', 'claim', 'decide', 'resolve_outage'],
  supervisor: ['list', 'claim', 'decide', 'resolve_appeal', 'resolve_outage'],
  reporter: ['appeal'],
  auditor: ['list'],
});

const HEX64_RE = /^[0-9a-f]{64}$/;
const REPORT_KEYS = new Set(['reportId', 'location', 'capturedAt', 'poleCode', 'declaredState', 'image', 'reporterBucket', 'schemaVersion']);
const IMAGE_KEYS = new Set(['sha256', 'widthPx', 'heightPx', 'privacy']);
const PRIVACY_KEYS = new Set(['facesMasked', 'platesMasked', 'maskVersion']);
const DECLARED = ['off', 'flickering', 'dim', 'on'];

// ---- 1. intake -------------------------------------------------------------------------

export function validateReport(input, { nowMs = Date.now(), maxFutureMs = 5 * 60000, maxAgeDays = 14 } = {}) {
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, errors: ['report must be an object'] };
  const forbidden = findForbiddenContent(input);
  if (forbidden.length) errors.push(`forbidden content at ${forbidden.slice(0, 3).join(', ')}`);
  for (const k of Object.keys(input)) if (!REPORT_KEYS.has(k)) errors.push(`unknown field: ${k}`);
  if (input.schemaVersion !== undefined && input.schemaVersion !== SCHEMA_VERSION) errors.push('unsupported schemaVersion');
  if (!isOpaqueId(input.reportId)) errors.push('reportId must be an opaque id');
  const loc = input.location;
  if (!loc || typeof loc !== 'object' || !isValidLatLon(loc.lat, loc.lon)) errors.push('location invalid');
  const t = parseIsoUtc(input.capturedAt);
  if (t === null) errors.push('capturedAt must be UTC ISO-8601');
  else if (t > nowMs + maxFutureMs) errors.push('capturedAt is in the future');
  else if (nowMs - t > maxAgeDays * 86400000) errors.push('capturedAt is too old');
  if (input.poleCode !== undefined && !(typeof input.poleCode === 'string' && /^[A-Za-z0-9-]{1,24}$/.test(input.poleCode))) errors.push('poleCode invalid');
  if (input.declaredState !== undefined && !DECLARED.includes(input.declaredState)) errors.push('declaredState invalid');
  if (input.reporterBucket !== undefined && !isOpaqueId(input.reporterBucket)) errors.push('reporterBucket must be an opaque id');
  const img = input.image;
  if (!img || typeof img !== 'object') errors.push('image metadata required');
  else {
    for (const k of Object.keys(img)) if (!IMAGE_KEYS.has(k)) errors.push(`unknown image field: ${k}`);
    if (!HEX64_RE.test(img.sha256 || '')) errors.push('image.sha256 must be 64 hex characters');
    if (!Number.isInteger(img.widthPx) || !Number.isInteger(img.heightPx) || img.widthPx < 1 || img.heightPx < 1 || img.widthPx > 16384 || img.heightPx > 16384) errors.push('image size invalid');
    const p = img.privacy;
    if (!p || typeof p !== 'object') errors.push('image.privacy attestation required');
    else {
      for (const k of Object.keys(p)) if (!PRIVACY_KEYS.has(k)) errors.push(`unknown privacy field: ${k}`);
      if (p.facesMasked !== true || p.platesMasked !== true) errors.push('image must be masked for faces and plates before submission');
      if (typeof p.maskVersion !== 'string' || !/^[A-Za-z0-9._-]{1,40}$/.test(p.maskVersion)) errors.push('privacy.maskVersion invalid');
    }
  }
  if (errors.length) return { ok: false, errors };
  return {
    ok: true, errors: [],
    report: {
      reportId: input.reportId, location: coarsenLatLon(loc.lat, loc.lon, 4), capturedAt: input.capturedAt,
      poleCode: input.poleCode ?? null, declaredState: input.declaredState ?? null,
      imageSha256: img.sha256, reporterBucket: input.reporterBucket ?? null, maskVersion: img.privacy.maskVersion,
    },
  };
}

// ---- 2. night-frame preprocessing ---------------------------------------------------------

/** Percentile stretch followed by a gamma that moves the median towards mid-grey. */
export function normalizeExposure(gray, { lowPct = 1, highPct = 99, targetMedian = 110 } = {}) {
  if (!gray || gray.length === 0) throw new Error('gray buffer required');
  const hist = new Array(256).fill(0);
  for (const v of gray) hist[v] += 1;
  const cut = (pct, fromTop) => {
    const target = (gray.length * pct) / 100;
    let acc = 0;
    for (let k = 0; k < 256; k += 1) { const i = fromTop ? 255 - k : k; acc += hist[i]; if (acc >= target) return i; }
    return fromTop ? 0 : 255;
  };
  const lo = cut(lowPct, false); const hi = Math.max(lo + 1, cut(100 - highPct, true));
  const stretched = new Uint8Array(gray.length);
  for (let i = 0; i < gray.length; i += 1) stretched[i] = Math.max(0, Math.min(255, Math.round(((gray[i] - lo) * 255) / (hi - lo))));
  const sorted = Uint8Array.from(stretched).sort();
  const median = sorted[sorted.length >> 1] || 1;
  const gamma = Math.max(0.3, Math.min(3, Math.log(targetMedian / 255) / Math.log(median / 255)));
  const out = new Uint8Array(gray.length);
  for (let i = 0; i < gray.length; i += 1) out[i] = Math.round(255 * ((stretched[i] / 255) ** (1 / gamma)));
  return { gray: out, low: lo, high: hi, gamma: Math.round(gamma * 1000) / 1000 };
}

/** Fraction of the frame covered by the largest 4-connected bright blob (glare / lamp bloom). */
export function largestBrightBlobFraction(gray, width, height, threshold = 245) {
  const seen = new Uint8Array(gray.length); const queue = new Int32Array(gray.length);
  let best = 0;
  for (let s = 0; s < gray.length; s += 1) {
    if (seen[s] || gray[s] < threshold) continue;
    let head = 0; let tail = 0; queue[tail++] = s; seen[s] = 1;
    while (head < tail) {
      const p = queue[head++]; const x = p % width; const y = (p - x) / width;
      if (x > 0 && !seen[p - 1] && gray[p - 1] >= threshold) { seen[p - 1] = 1; queue[tail++] = p - 1; }
      if (x < width - 1 && !seen[p + 1] && gray[p + 1] >= threshold) { seen[p + 1] = 1; queue[tail++] = p + 1; }
      if (y > 0 && !seen[p - width] && gray[p - width] >= threshold) { seen[p - width] = 1; queue[tail++] = p - width; }
      if (y < height - 1 && !seen[p + width] && gray[p + width] >= threshold) { seen[p + width] = 1; queue[tail++] = p + width; }
    }
    if (tail > best) best = tail;
  }
  return best / gray.length;
}

/**
 * Deterministic analysis of a night frame. Flags: `underexposed`, `overexposed`,
 * `glare` (large bright blob), `flat` (almost no structure, typical of a covered
 * lens), `noisy` (high pixel-to-neighbour variation with little structure).
 * The flags feed the model and the reviewer; they do not decide anything.
 */
export function analyzeNightFrame({ width, height, gray }, limits = {}) {
  const L = { underMean: 20, overMean: 170, glareBlob: 0.02, flatStd: 6, noisyRatio: 0.9, minSide: 32, ...limits };
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || !gray || gray.length !== width * height) {
    return { ok: false, flags: ['invalid_buffer'], metrics: null };
  }
  let sum = 0;
  for (let i = 0; i < gray.length; i += 1) {
    const v = gray[i];
    if (!(v >= 0 && v <= 255)) return { ok: false, flags: ['invalid_buffer'], metrics: null };
    sum += v;
  }
  const mean = sum / gray.length;
  let vs = 0; for (let i = 0; i < gray.length; i += 1) vs += (gray[i] - mean) ** 2;
  const std = Math.sqrt(vs / gray.length);
  let diff = 0; let n = 0;
  for (let y = 0; y < height; y += 1) for (let x = 1; x < width; x += 1) { diff += Math.abs(gray[y * width + x] - gray[y * width + x - 1]); n += 1; }
  const meanStep = n ? diff / n : 0;
  const blob = largestBrightBlobFraction(gray, width, height);
  const flags = [];
  if (Math.min(width, height) < L.minSide) flags.push('too_small');
  if (mean < L.underMean) flags.push('underexposed');
  if (mean > L.overMean) flags.push('overexposed');
  if (blob > L.glareBlob) flags.push('glare');
  if (std < L.flatStd) flags.push('flat');
  else if (meanStep / std > L.noisyRatio) flags.push('noisy');
  const r3 = (x) => Math.round(x * 1000) / 1000;
  return { ok: true, flags, metrics: { meanLuma: r3(mean), std: r3(std), meanStep: r3(meanStep), brightBlobFraction: r3(blob) } };
}

// ---- 3. inference contract and triage ---------------------------------------------------------

export function validateModelOutput(o) {
  if (!o || typeof o !== 'object') return 'output must be an object';
  if (typeof o.modelVersion !== 'string' || !/^[A-Za-z0-9._-]{1,60}$/.test(o.modelVersion)) return 'modelVersion invalid';
  if (!SCENE_LABELS.includes(o.label)) return 'label invalid';
  if (!Number.isFinite(o.score) || o.score < 0 || o.score > 1) return 'score must be within 0..1';
  return null;
}

/** Advisory triage. Frame flags such as glare veto a `failed` suggestion into review. */
export function buildTriage({ report, frame, inference, calibrationSteps, policy = DEFAULT_POLICY }) {
  const reasons = []; let suggested = null; let calibrated = null; let band = 'manual_only';
  if (!inference || !inference.ok) reasons.push(inference && inference.fallbackReason ? inference.fallbackReason : 'inference_not_configured');
  else {
    suggested = inference.output.label;
    calibrated = calibrateScore(calibrationSteps, inference.output.score);
    if (calibrated === null) { reasons.push('uncalibrated_model_score'); suggested = null; }
    else if (calibrated >= policy.thresholds.suggestMin) band = 'high';
    else if (calibrated >= policy.thresholds.reviewMin) band = 'medium';
    else { band = 'low'; reasons.push('confidence_below_review_threshold'); suggested = null; }
  }
  const flags = frame && frame.flags ? frame.flags : [];
  for (const f of flags) reasons.push(`frame_${f}`);
  if (suggested === 'failed' && flags.some((f) => ['glare', 'overexposed', 'flat', 'noisy'].includes(f))) {
    reasons.push('failed_suggestion_conflicts_with_frame_flags');
    if (band === 'high') band = 'medium';
  }
  if (flags.length && band === 'high') band = 'medium';
  return {
    advisory: true, humanConfirmationRequired: true,
    suggestedLabel: suggested, effectiveLabel: suggested || (report.declaredState === 'off' ? 'failed' : null),
    calibratedConfidence: calibrated, confidenceBand: band,
    modelVersion: inference && inference.ok ? inference.output.modelVersion : null,
    ruleVersion: RULE_VERSION, modelContractVersion: MODEL_CONTRACT_VERSION, reasons,
    mode: inference && inference.ok ? 'model_assisted' : 'manual_fallback',
  };
}

// ---- 4. deterministic rules ----------------------------------------------------------------------

export function localHour(isoUtc, utcOffsetMinutes) {
  const ms = parseIsoUtc(isoUtc);
  if (ms === null || !Number.isFinite(utcOffsetMinutes)) return null;
  return Math.floor((((ms + utcOffsetMinutes * 60000) % 86400000) + 86400000) % 86400000 / 3600000);
}
const inBand = (h, [a, b]) => (a <= b ? h >= a && h < b : h >= a || h < b);

/** True if the capture time falls inside the jurisdiction's night band. */
export function isNightCapture(capturedAt, jurisdiction) {
  const h = localHour(capturedAt, jurisdiction && jurisdiction.utcOffsetMinutes);
  return h !== null && Array.isArray(jurisdiction.nightBand) && inBand(h, jurisdiction.nightBand);
}

/**
 * Intentionally dark zones are supplied by the jurisdiction:
 * { id, reason, center {lat, lon}, radiusM, activeBand [fromHour, toHour] | null }.
 * A deterministic match overrides a `failed` suggestion: the outage is held for a
 * human to confirm against the zone rather than created.
 */
export function matchDarkZone(location, capturedAt, zones, jurisdiction) {
  const h = localHour(capturedAt, jurisdiction && jurisdiction.utcOffsetMinutes);
  for (const z of [...zones].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (!isValidLatLon(z.center && z.center.lat, z.center && z.center.lon) || !(z.radiusM > 0)) continue;
    if (haversineM(location, z.center) > z.radiusM) continue;
    if (z.activeBand && (h === null || !inBand(h, z.activeBand))) continue;
    return { zoneId: z.id, reason: z.reason };
  }
  return null;
}

/**
 * Outage tier from age. Critical locations use shorter thresholds, and several
 * distinct reporters bump the tier by one (capped at urgent). Age counts from the
 * operator confirmation time, never from an unconfirmed report.
 */
export function computeOutageTier({ confirmedAt, criticalClass = 'none', distinctReports = 1 }, nowMs, policy = DEFAULT_POLICY) {
  const t = parseIsoUtc(confirmedAt);
  if (t === null) return { tier: 'unconfirmed', ageHours: null, thresholds: null };
  const ageHours = Math.max(0, (nowMs - t) / 3600000);
  const f = criticalClass && criticalClass !== 'none' ? policy.criticalAgeFactor : 1;
  const thresholds = { priority: policy.ageHours.priority * f, urgent: policy.ageHours.urgent * f };
  let rank = ageHours >= thresholds.urgent ? 2 : ageHours >= thresholds.priority ? 1 : 0;
  if (distinctReports >= policy.repeatBumpAt) rank = Math.min(2, rank + 1);
  return { tier: ['new', 'priority', 'urgent'][rank], ageHours: Math.round(ageHours * 100) / 100, thresholds };
}

export function evaluateEscalation(incident, nowMs, policy = DEFAULT_POLICY) {
  if (incident.status === 'resolved' || incident.status === 'dismissed') return { action: 'none', reason: 'closed' };
  if (incident.status === 'open_unconfirmed') {
    const since = nowMs - parseIsoUtc(incident.firstReportedAt);
    return since >= policy.verificationSlaHours * 3600000 ? { action: 'notify_review_lead', reason: 'confirmation_overdue' } : { action: 'none', reason: 'within_confirmation_sla' };
  }
  const t = computeOutageTier(incident, nowMs, policy);
  if (t.tier === 'urgent') return { action: 'escalate_supervisor', reason: 'outage_age_urgent', tier: t.tier };
  if (t.tier === 'priority') return { action: 'notify_ward_engineer', reason: 'outage_age_priority', tier: t.tier };
  return { action: 'none', reason: 'new', tier: t.tier };
}

// ---- 5. pole inventory and grouping -------------------------------------------------------------------

/**
 * Match a report to a pole. Poles: { id, lat, lon, feeder, ward, criticalClass }.
 * A scanned `poleCode` is trusted only if that pole is within `poleCodeMaxM`.
 * Otherwise the nearest pole within `poleMatchMaxM` is used; near-ties are
 * reported as ambiguous for an operator to resolve.
 */
export function matchPole(report, poles, policy = DEFAULT_POLICY) {
  const valid = poles.filter((p) => isValidLatLon(p.lat, p.lon));
  if (report.poleCode) {
    const p = valid.find((x) => x.id === report.poleCode);
    if (p) {
      const d = haversineM(report.location, p);
      if (d <= policy.poleCodeMaxM) return { poleId: p.id, distanceM: Math.round(d * 10) / 10, reason: 'pole_code', candidates: [] };
    }
  }
  const c = valid.map((p) => ({ poleId: p.id, distanceM: Math.round(haversineM(report.location, p) * 10) / 10 }))
    .filter((x) => x.distanceM <= policy.poleMatchMaxM)
    .sort((a, b) => a.distanceM - b.distanceM || (a.poleId < b.poleId ? -1 : 1));
  if (!c.length) return { poleId: null, reason: report.poleCode ? 'pole_code_mismatch_no_pole_in_range' : 'no_pole_in_range', candidates: [] };
  if (c.length > 1 && c[1].distanceM - c[0].distanceM < policy.poleAmbiguityM) return { poleId: null, reason: 'ambiguous', candidates: c.slice(0, 5) };
  return { poleId: c[0].poleId, distanceM: c[0].distanceM, reason: 'nearest', candidates: [] };
}

/**
 * Group outages (objects with poleId) into connected clusters: poles closer than
 * `groupLinkM` are linked. A cluster of at least `groupMinPoles` poles on one
 * feeder is flagged as a possible feeder fault for an operator to inspect.
 */
export function groupOutages(outages, poles, policy = DEFAULT_POLICY) {
  const byId = new Map(poles.map((p) => [p.id, p]));
  const items = [...new Set(outages.map((o) => o.poleId).filter((id) => byId.has(id)))].sort();
  const parent = new Map(items.map((id) => [id, id]));
  const find = (x) => { let r = x; while (parent.get(r) !== r) r = parent.get(r); parent.set(x, r); return r; };
  for (let i = 0; i < items.length; i += 1) {
    for (let j = i + 1; j < items.length; j += 1) {
      if (haversineM(byId.get(items[i]), byId.get(items[j])) <= policy.groupLinkM) {
        const a = find(items[i]); const b = find(items[j]);
        if (a !== b) parent.set(a < b ? b : a, a < b ? a : b);
      }
    }
  }
  const groups = new Map();
  for (const id of items) { const r = find(id); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(id); }
  return [...groups.values()].map((ids) => {
    const feeders = [...new Set(ids.map((id) => byId.get(id).feeder).filter(Boolean))].sort();
    const centre = coarsenLatLon(ids.reduce((a, id) => a + byId.get(id).lat, 0) / ids.length, ids.reduce((a, id) => a + byId.get(id).lon, 0) / ids.length, 4);
    return {
      poleIds: ids, size: ids.length, feeders, centre,
      possibleFeederFault: ids.length >= policy.groupMinPoles && feeders.length === 1,
    };
  }).sort((a, b) => b.size - a.size || (a.poleIds[0] < b.poleIds[0] ? -1 : 1));
}

// ---- 6. outage store -------------------------------------------------------------------------------------

const DEFECT_LABELS = ['failed'];

export function createOutageStore({ audit, poles, jurisdiction, zones = [], policy = DEFAULT_POLICY, permissions = ROLE_PERMISSIONS, now = () => new Date().toISOString() }) {
  const outages = new Map(); let counter = 0;
  const copy = (x) => JSON.parse(JSON.stringify(x));
  const poleById = new Map(poles.map((p) => [p.id, p]));
  const canDo = (actor, action) => !!actor && isOpaqueId(actor.id) && (permissions[actor.role] || []).includes(action);
  const findOpen = (report, poleId) => {
    const windowMs = policy.dedupeWindowHours * 3600000; const t = parseIsoUtc(report.capturedAt);
    for (const o of outages.values()) {
      if (o.status === 'resolved' || o.status === 'dismissed') continue;
      if (Math.abs(t - parseIsoUtc(o.lastReportAt)) > windowMs) continue;
      if (poleId && o.poleId === poleId) return o;
      if (!poleId && !o.poleId && haversineM(report.location, o.location) <= 20) return o;
    }
    return null;
  };
  return {
    ingest(report, triage, match) {
      if (outages.size > 100000) throw new Error('outage store full');
      const poleId = match && match.poleId ? match.poleId : null;
      let o = findOpen(report, poleId);
      if (o) {
        if (o.reports.some((r) => r.reportId === report.reportId)) return { ok: false, code: 'duplicate_report_id' };
        o.reports.push({ reportId: report.reportId, at: report.capturedAt, bucket: report.reporterBucket, imageSha256: report.imageSha256 });
        o.distinctReports = new Set(o.reports.map((r) => r.bucket || `h:${r.imageSha256}`)).size;
        if (report.capturedAt > o.lastReportAt) o.lastReportAt = report.capturedAt;
        o.history.push({ at: now(), event: 'report_merged', reportId: report.reportId });
        audit.append('outage.merged', { subjectId: o.id, data: { reportId: report.reportId, distinctReports: o.distinctReports } });
        return { ok: true, merged: true, outage: copy(o) };
      }
      counter += 1;
      const pole = poleId ? poleById.get(poleId) : null;
      o = {
        id: `out-${String(counter).padStart(6, '0')}`, poleId, ward: pole ? pole.ward : null, feeder: pole ? pole.feeder : null,
        criticalClass: pole ? pole.criticalClass || 'none' : 'none', location: report.location,
        label: triage.effectiveLabel || 'unknown', status: 'open_unconfirmed',
        firstReportedAt: report.capturedAt, lastReportAt: report.capturedAt, confirmedAt: null, resolvedAt: null,
        reports: [{ reportId: report.reportId, at: report.capturedAt, bucket: report.reporterBucket, imageSha256: report.imageSha256 }],
        distinctReports: 1, modelVersion: triage.modelVersion, ruleVersion: RULE_VERSION, poleMatch: match ? match.reason : 'not_matched',
        darkZone: null, history: [{ at: now(), event: 'created', reportId: report.reportId }],
      };
      outages.set(o.id, o);
      audit.append('outage.created', { subjectId: o.id, data: { poleId, modelVersion: triage.modelVersion, ruleVersion: RULE_VERSION } });
      return { ok: true, merged: false, outage: copy(o) };
    },
    /** Operator assigns or corrects the pole (manual override of the automatic match). */
    overridePole(actor, id, poleId) {
      if (!canDo(actor, 'decide')) return { ok: false, code: 'forbidden' };
      const o = outages.get(id); if (!o) return { ok: false, code: 'not_found' };
      const p = poleById.get(poleId); if (!p) return { ok: false, code: 'unknown_pole' };
      const before = o.poleId;
      Object.assign(o, { poleId, ward: p.ward, feeder: p.feeder, criticalClass: p.criticalClass || 'none', poleMatch: 'operator_override' });
      o.history.push({ at: now(), event: 'pole_override', by: actor.id, from: before, to: poleId });
      audit.append('outage.pole_override', { actorId: actor.id, actorRole: actor.role, subjectId: id, data: { from: before, to: poleId } });
      return { ok: true, outage: copy(o) };
    },
    applyReview(id, reviewItem) {
      const o = outages.get(id); if (!o) return { ok: false, code: 'not_found' };
      if (o.status !== 'open_unconfirmed') return { ok: false, code: 'bad_state' };
      const d = reviewItem && reviewItem.decision; if (!d) return { ok: false, code: 'no_decision' };
      let label = o.label;
      if (d.decision === 'corrected') label = d.finalLabel;
      else if (d.decision === 'confirmed' && reviewItem.suggestion && reviewItem.suggestion.label) label = reviewItem.suggestion.label;
      if (d.decision !== 'dismissed' && !SCENE_LABELS.includes(label)) return { ok: false, code: 'invalid_final_label' };
      if (d.decision === 'dismissed' || !DEFECT_LABELS.includes(label)) {
        o.status = 'dismissed'; if (d.decision !== 'dismissed') o.label = label;
      } else { o.status = 'confirmed'; o.label = label; o.confirmedAt = now(); }
      o.history.push({ at: now(), event: `review_${o.status}`, label: o.label });
      audit.append('outage.review_applied', { subjectId: id, data: { status: o.status, label: o.label } });
      return { ok: true, outage: copy(o) };
    },
    resolve(actor, id, { note = '' } = {}) {
      if (!canDo(actor, 'resolve_outage')) {
        audit.append('outage.denied', { actorId: actor && isOpaqueId(actor.id) ? actor.id : 'unknown', actorRole: (actor && actor.role) || 'none', subjectId: id, data: { action: 'resolve_outage' } });
        return { ok: false, code: 'forbidden' };
      }
      const o = outages.get(id); if (!o) return { ok: false, code: 'not_found' };
      if (o.status !== 'confirmed') return { ok: false, code: 'bad_state' };
      const n = sanitizeNote(note); if (!n.ok) return { ok: false, code: 'invalid_note' };
      o.status = 'resolved'; o.resolvedAt = now();
      o.history.push({ at: o.resolvedAt, event: 'resolved', by: actor.id, note: n.value });
      audit.append('outage.resolved', { actorId: actor.id, actorRole: actor.role, subjectId: id, data: {} });
      return { ok: true, outage: copy(o) };
    },
    markDarkZone(id, zone) { const o = outages.get(id); if (o) o.darkZone = zone; },
    get: (id) => (outages.has(id) ? copy(outages.get(id)) : null),
    list: () => [...outages.values()].map(copy),
    historyForPole: (poleId) => [...outages.values()].filter((o) => o.poleId === poleId).sort((a, b) => (a.firstReportedAt < b.firstReportedAt ? -1 : 1)).map(copy),
    zones, jurisdiction,
  };
}

// ---- 7. analytics, messages ------------------------------------------------------------------------------------

/**
 * Aggregate outage analytics. Ward counts below `minCellSize` are reported as
 * "<k" so a single household's report cannot be singled out. Only asset-level
 * facts are used; nothing about residents is computed.
 */
export function outageAnalytics(outageList, nowMs, policy = DEFAULT_POLICY) {
  const k = policy.minCellSize;
  const confirmed = outageList.filter((o) => ['confirmed', 'resolved'].includes(o.status));
  const open = outageList.filter((o) => o.status === 'confirmed');
  const median = (arr) => { if (!arr.length) return null; const s = [...arr].sort((a, b) => a - b); const m = s.length >> 1; return Math.round((s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) * 100) / 100; };
  const hrs = (a, b) => (parseIsoUtc(b) - parseIsoUtc(a)) / 3600000;
  const byWard = {};
  for (const o of confirmed) { const w = o.ward || 'unassigned'; byWard[w] = (byWard[w] || 0) + 1; }
  const wards = Object.fromEntries(Object.keys(byWard).sort().map((w) => [w, byWard[w] < k ? `<${k}` : byWard[w]]));
  const byStatus = {}; for (const o of outageList) byStatus[o.status] = (byStatus[o.status] || 0) + 1;
  return {
    total: outageList.length, byStatus, wards,
    medianHoursToConfirm: median(confirmed.map((o) => hrs(o.firstReportedAt, o.confirmedAt))),
    medianHoursToResolve: median(outageList.filter((o) => o.status === 'resolved').map((o) => hrs(o.confirmedAt, o.resolvedAt))),
    meanOpenAgeHours: open.length ? Math.round((open.reduce((a, o) => a + (nowMs - parseIsoUtc(o.confirmedAt)) / 3600000, 0) / open.length) * 100) / 100 : null,
    suppressedBelow: k,
  };
}

export const MESSAGES = Object.freeze({
  'result.model_assisted': 'A model suggested "{label}" with {confidence} calibrated confidence. An operator must confirm it.',
  'result.manual_fallback': 'Automatic analysis was not used ({reason}). An operator will check this report.',
  'result.frame_flags': 'The photo may be hard to read ({reason}). An operator will check it.',
  'result.dark_zone': 'This place is marked as intentionally dark ({reason}). An operator will confirm before any repair is planned.',
  'upload.privacy_warning': 'Photograph the streetlight only. Do not include people, faces or vehicle number plates.',
  'rejected.privacy': 'This report was not accepted because the image was not marked as masked for faces and number plates.',
  'appeal.how': 'If you think a decision is wrong you can appeal. A different reviewer will look at it.',
  'notify.escalate_supervisor': 'Outage {id} has been open a long time and needs a supervisor.',
  'notify.notify_ward_engineer': 'Outage {id} is past its first target and needs the ward engineer.',
  'notify.notify_review_lead': 'Report {id} is waiting for operator confirmation.',
});
export const messageCatalog = createMessageCatalog(MESSAGES);

export function explainTriage(triage, { locale = 'en', catalog = messageCatalog, darkZone = null } = {}) {
  const lines = [];
  lines.push(triage.mode === 'model_assisted'
    ? catalog.t(locale, 'result.model_assisted', { label: triage.suggestedLabel ?? 'no label', confidence: triage.calibratedConfidence === null ? 'unknown' : triage.calibratedConfidence.toFixed(2) })
    : catalog.t(locale, 'result.manual_fallback', { reason: triage.reasons[0] || 'unavailable' }));
  const f = triage.reasons.filter((r) => r.startsWith('frame_'));
  if (f.length) lines.push(catalog.t(locale, 'result.frame_flags', { reason: f.map((r) => r.slice(6)).join(', ') }));
  if (darkZone) lines.push(catalog.t(locale, 'result.dark_zone', { reason: darkZone.reason }));
  lines.push(catalog.t(locale, 'appeal.how'));
  return { lines, modelVersion: triage.modelVersion, ruleVersion: triage.ruleVersion, confidenceBand: triage.confidenceBand, humanConfirmationRequired: true };
}

export function buildNotification(action, id, { locale = 'en', catalog = messageCatalog } = {}) {
  if (!action || action.action === 'none') return null;
  const to = { escalate_supervisor: 'supervisor', notify_ward_engineer: 'ward_engineer', notify_review_lead: 'review_lead' }[action.action];
  return { to, id, text: catalog.t(locale, `notify.${action.action}`, { id }), reason: action.reason };
}

// ---- facade ---------------------------------------------------------------------------------------------------------

/**
 * `inferFn({ imageSha256, frame })` returns { modelVersion, label, score }. Only the
 * hash and the numeric frame analysis are passed: never pixels.
 */
export function createStreetlightOutageService({ jurisdiction, poles = [], zones = [], inferFn = null, calibrationSteps = null, policy = DEFAULT_POLICY, now = () => new Date().toISOString(), nowMs = () => Date.now() } = {}) {
  const audit = createAuditLog({ now });
  const store = createOutageStore({ audit, poles, jurisdiction, zones, policy, now });
  const queue = createReviewQueue({ audit, permissions: ROLE_PERMISSIONS, now });
  return {
    audit, store, queue,
    async submit(rawReport, { grayImage = null } = {}) {
      const v = validateReport(rawReport, { nowMs: nowMs() });
      if (!v.ok) {
        const privacy = v.errors.some((e) => e.includes('masked'));
        audit.append('report.rejected', { data: { privacy, errorCount: v.errors.length } });
        return { ok: false, code: privacy ? 'privacy_attestation_missing' : 'invalid_report', errors: v.errors };
      }
      const report = v.report;
      const night = isNightCapture(report.capturedAt, jurisdiction);
      const frame = grayImage ? analyzeNightFrame(grayImage) : { ok: true, flags: [], metrics: null };
      const inference = await runInferenceSafely(inferFn, { imageSha256: report.imageSha256, frame }, { validateOutput: validateModelOutput });
      if (!inference.ok) audit.append('inference.fallback', { subjectId: report.reportId, data: { reason: inference.fallbackReason } });
      const triage = buildTriage({ report, frame, inference, calibrationSteps, policy });
      if (!night) triage.reasons.push('capture_outside_night_band');
      const zone = matchDarkZone(report.location, report.capturedAt, zones, jurisdiction);
      if (zone) { triage.reasons.push('inside_intentionally_dark_zone'); if (triage.effectiveLabel === 'failed') triage.effectiveLabel = 'intentionally_dark'; }
      const match = matchPole(report, poles, policy);
      const res = store.ingest(report, triage, match);
      if (!res.ok) return res;
      if (zone) store.markDarkZone(res.outage.id, zone);
      let review = null;
      if (!res.merged) {
        review = queue.enqueue({
          id: `rev-${res.outage.id}`, subjectId: res.outage.id,
          priority: (res.outage.criticalClass !== 'none' ? 50 : 0) + (triage.confidenceBand === 'high' ? 10 : 0),
          suggestion: { label: triage.suggestedLabel, declared: report.declaredState },
          reason: zone ? 'dark_zone_check' : triage.mode === 'manual_fallback' ? 'manual_fallback' : 'confirmation_required',
        });
      }
      return { ok: true, outage: store.get(res.outage.id), merged: res.merged, triage, poleMatch: match, darkZone: zone, night, review: review && review.item, explanation: explainTriage(triage, { darkZone: zone }) };
    },
  };
}

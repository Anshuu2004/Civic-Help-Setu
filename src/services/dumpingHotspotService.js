/**
 * Illegal-dumping hotspot discovery with human-reviewed evidence (#2725).
 *
 * A pure, dependency-free core that turns time-bounded, privacy-redacted dumping
 * reports into SUGGESTED hotspots, routes every suggestion through human review,
 * and only then allows an INSPECTION task. It does not include a camera pipeline,
 * a trained vision model, storage, HTTP routes or UI.
 *
 * Application integration (#2745) adds, without changing the rules above: a citizen
 * form report (`validateCitizenReport`, `submitCitizenReport`), persistence hooks
 * (`state`, `exportState`, audit `head`), a rule re-check before task approval and
 * inspection status tracking. Storage, routes and UI live in
 * src/services/illegalDumpingWorkflowService.js, api/_lib/illegalDumpingHotspotStore.js,
 * api/_lib/handlers/illegal-dumping-hotspots.js and src/pages/IllegalDumpingHotspotWorkspace.jsx.
 *
 * Sections:
 *   1. Report intake: strict schema, masking attestation, forbidden-content scan.
 *   2. Replaceable vision-classification contract (dumping / clean / not_waste /
 *      unclear) with safe fallback, calibration and threshold bands.
 *   3. Evidence provenance: every evidence item has a hash-chained event trail.
 *   4. Deterministic density clustering (DBSCAN over haversine distance) and a
 *      convex-hull boundary suggestion.
 *   5. Rule thresholds (distinct reporters, distinct days, strong evidence) that can
 *      propose a hotspot. A task needs a human-confirmed hotspot.
 *   6. False-positive review, boundary correction, appeal, auditable task creation.
 *   7. Ward heatmap with small-cell suppression, metrics, retention, messages.
 *
 * Tasks are inspection tasks only. The module has no fine, penalty or
 * identification path, and the privacy rules forbid faces, plates and personal
 * data in any input.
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

/**
 * A `length`-character window of a hex digest that the contact-detail scan cannot mistake for a phone
 * number (10 or more digits in a row). Ids built from digests end up in audit data, which is scanned;
 * a key such as `hs-0123456789ab` would make the audit log throw. The first window is used whenever it
 * is safe, so most keys are unchanged (#2745).
 */
export function safeHexKey(digest, length = 12) {
  for (let i = 0; i + length <= digest.length; i += 1) {
    const k = digest.slice(i, i + length);
    if (!PHONE_RE.test(k)) return k;
  }
  return digest.slice(0, length);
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
export function createAuditLog({ now = () => new Date().toISOString(), head = null } = {}) {
  const entries = [];
  // `head` ({ seq, hash } of the last stored entry) lets a persistence adapter continue a chain that
  // is kept in storage. Without it the log starts at GENESIS, as before (#2745).
  const base = head && Number.isInteger(head.seq) && head.seq > 0 && /^[0-9a-f]{64}$/.test(head.hash || '')
    ? { seq: head.seq, hash: head.hash } : { seq: 0, hash: 'GENESIS' };
  const hashOf = (e) => sha256Hex(stableStringify({ ...e, hash: undefined }));
  return {
    append(type, { actorId = 'system', actorRole = 'system', subjectId = null, data = {} } = {}) {
      if (typeof type !== 'string' || !/^[a-z0-9_.]{1,64}$/.test(type)) throw new Error('invalid audit type');
      if (!isOpaqueId(actorId)) throw new Error('actorId must be an opaque id');
      const bad = findForbiddenContent(data);
      if (bad.length) throw new Error(`audit data rejected: ${bad[0]}`);
      const entry = {
        seq: base.seq + entries.length + 1,
        at: now(),
        type,
        actorId,
        actorRole,
        subjectId,
        data: JSON.parse(JSON.stringify(data)),
        prevHash: entries.length ? entries[entries.length - 1].hash : base.hash,
      };
      entry.hash = hashOf(entry);
      entries.push(entry);
      return entry;
    },
    entries: () => entries.map((e) => JSON.parse(JSON.stringify(e))),
    forSubject: (id) => entries.filter((e) => e.subjectId === id).map((e) => JSON.parse(JSON.stringify(e))),
    head: () => (entries.length ? entries[entries.length - 1].hash : base.hash),
    /** Returns { ok } or { ok:false, brokenAt } for a copied list of entries. */
    verify: (list) => (list === undefined ? verifyAuditChain(entries, base) : verifyAuditChain(list)),
  };
}

/** `start` is the entry before the list ({ seq, hash }); the default is a chain that starts at GENESIS. */
export function verifyAuditChain(list, start = { seq: 0, hash: 'GENESIS' }) {
  let prev = start.hash;
  for (let i = 0; i < list.length; i += 1) {
    const e = list[i];
    const expected = sha256Hex(stableStringify({ ...e, hash: undefined }));
    if (e.seq !== start.seq + i + 1 || e.prevHash !== prev || e.hash !== expected) return { ok: false, brokenAt: i + 1 };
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
export function createReviewQueue({ audit, permissions, now = () => new Date().toISOString(), validateDecision, initialItems = [] }) {
  const items = new Map();
  // Stored items from a persistence adapter (#2745). They are loaded as they are; no audit event.
  for (const it of Array.isArray(initialItems) ? initialItems : []) {
    if (it && isOpaqueId(it.id) && REVIEW_STATUS.includes(it.status)) items.set(it.id, JSON.parse(JSON.stringify(it)));
  }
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
    /** Every item, for a persistence adapter. Not an actor-facing listing (use `list`). */
    snapshot: () => [...items.values()].map(copy),
  };
}

export { REVIEW_STATUS };

// ===========================================================================
// Domain: illegal-dumping hotspots
// ===========================================================================

export const SCHEMA_VERSION = 'dumping-report/1';
export const RULE_VERSION = 'dumping-hotspot-rules/1.0.0';
export const MODEL_CONTRACT_VERSION = 'dumping-model-contract/1';

export const WASTE_TYPES = Object.freeze(['bulk', 'construction_debris', 'household_bags', 'green_waste', 'suspected_hazardous', 'unknown']);
export const VISION_LABELS = Object.freeze(['dumping', 'clean', 'not_waste', 'unclear']);
/** The only task type this module can create. There is deliberately no fine or penalty type. */
export const TASK_TYPES = Object.freeze(['site_inspection']);

/** Placeholder policy values, all overridable. Not legal or operational standards. */
export const DEFAULT_POLICY = Object.freeze({
  thresholds: { suggestMin: 0.85, reviewMin: 0.5 },
  windowDays: 30,
  cluster: { epsM: 150, minPts: 3, maxPoints: 5000 },
  hotspot: { minDistinctReporters: 3, minDistinctDays: 2, minStrongReports: 2 },
  heatmap: { decimals: 3, minDistinctReporters: 3 },
  maxBoundaryVertices: 12,
  maxBoundaryAreaM2: 500000,
  retentionDays: { raw_report: 60, dismissed_report: 30, hotspot_record: 365, inspection_task: 1095, audit_event: 1095 },
});

export const ROLE_PERMISSIONS = Object.freeze({
  reviewer: ['list', 'claim', 'decide', 'review_report'],
  supervisor: ['list', 'claim', 'decide', 'review_report', 'resolve_appeal', 'create_task', 'edit_boundary', 'update_task'],
  reporter: ['appeal'],
  community_rep: ['appeal'],
  auditor: ['list'],
  // Field staff who visit the site and record the inspection status (#2745).
  inspector: ['update_task'],
});

/**
 * Inspection task status flow (#2745). A task starts `open` when a supervisor approves it. There is no
 * fine or penalty status, and an outcome describes the site, never a person.
 */
export const INSPECTION_STATUS_FLOW = Object.freeze({
  open: Object.freeze(['scheduled', 'in_progress', 'cancelled']),
  scheduled: Object.freeze(['in_progress', 'cancelled']),
  in_progress: Object.freeze(['completed', 'cancelled']),
  completed: Object.freeze([]),
  cancelled: Object.freeze([]),
});
export const INSPECTION_OUTCOMES = Object.freeze(['site_cleared', 'cleanup_requested', 'no_dumping_found']);

const HEX64_RE = /^[0-9a-f]{64}$/;
const REPORT_KEYS = new Set(['reportId', 'wardId', 'location', 'capturedAt', 'wasteType', 'image', 'reporterBucket', 'schemaVersion']);
const IMAGE_KEYS = new Set(['sha256', 'widthPx', 'heightPx', 'privacy']);
const PRIVACY_KEYS = new Set(['facesMasked', 'platesMasked', 'maskVersion']);

// ---- 1. intake -------------------------------------------------------------------------------

/**
 * Validate a report. `wards` is the list of valid ward ids supplied by the caller
 * (no ward boundaries are invented here). Location is coarsened to 3 decimals
 * (about 110 m): enough for hotspot discovery, not enough to point at a doorstep.
 */
export function validateReport(input, { wards, nowMs = Date.now(), maxFutureMs = 5 * 60000, maxAgeDays = 30 } = {}) {
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, errors: ['report must be an object'] };
  const forbidden = findForbiddenContent(input);
  if (forbidden.length) errors.push(`forbidden content at ${forbidden.slice(0, 3).join(', ')}`);
  for (const k of Object.keys(input)) if (!REPORT_KEYS.has(k)) errors.push(`unknown field: ${k}`);
  if (input.schemaVersion !== undefined && input.schemaVersion !== SCHEMA_VERSION) errors.push('unsupported schemaVersion');
  if (!isOpaqueId(input.reportId)) errors.push('reportId must be an opaque id');
  if (!isOpaqueId(input.wardId) || (Array.isArray(wards) && !wards.includes(input.wardId))) errors.push('wardId unknown');
  const loc = input.location;
  if (!loc || typeof loc !== 'object' || !isValidLatLon(loc.lat, loc.lon)) errors.push('location invalid');
  const t = parseIsoUtc(input.capturedAt);
  if (t === null) errors.push('capturedAt must be UTC ISO-8601');
  else if (t > nowMs + maxFutureMs) errors.push('capturedAt is in the future');
  else if (nowMs - t > maxAgeDays * 86400000) errors.push('capturedAt is too old');
  if (!WASTE_TYPES.includes(input.wasteType)) errors.push('wasteType invalid');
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
      reportId: input.reportId, wardId: input.wardId, location: coarsenLatLon(loc.lat, loc.lon, 3), capturedAt: input.capturedAt,
      wasteType: input.wasteType, imageSha256: img.sha256, reporterBucket: input.reporterBucket ?? null, maskVersion: img.privacy.maskVersion,
    },
  };
}

export const CITIZEN_REPORT_SCHEMA_VERSION = 'dumping-citizen-report/1';
const CITIZEN_REPORT_KEYS = new Set(['reportId', 'wardId', 'location', 'observedOn', 'wasteType', 'description', 'schemaVersion']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Validate a report typed into the citizen form (#2745): place, waste category, the date it was seen
 * and a short description. There is no photo and no model: the report is manual evidence that a
 * reviewer confirms. The same privacy rules apply as for `validateReport` (closed schema, no contact
 * details or identifiers, location coarsened to 3 decimals). `observedOn` is a calendar date; it may
 * be up to 14 hours ahead of the UTC date so that a reporter in a time zone ahead of UTC can pick
 * their own "today".
 */
export function validateCitizenReport(input, { wards, nowMs = Date.now(), maxAgeDays = 30, descriptionMin = 10, descriptionMax = 500 } = {}) {
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, errors: ['report must be an object'] };
  const forbidden = findForbiddenContent(input);
  if (forbidden.length) errors.push(`forbidden content at ${forbidden.slice(0, 3).join(', ')}`);
  for (const k of Object.keys(input)) if (!CITIZEN_REPORT_KEYS.has(k)) errors.push(`unknown field: ${k}`);
  if (input.schemaVersion !== undefined && input.schemaVersion !== CITIZEN_REPORT_SCHEMA_VERSION) errors.push('unsupported schemaVersion');
  if (!isOpaqueId(input.reportId)) errors.push('reportId must be an opaque id');
  if (!isOpaqueId(input.wardId) || (Array.isArray(wards) && !wards.includes(input.wardId))) errors.push('wardId unknown');
  const loc = input.location;
  if (!loc || typeof loc !== 'object' || !isValidLatLon(loc.lat, loc.lon)) errors.push('location invalid');
  const day = typeof input.observedOn === 'string' && DATE_RE.test(input.observedOn) ? parseIsoUtc(`${input.observedOn}T00:00:00Z`) : null;
  if (day === null) errors.push('observedOn must be a date (YYYY-MM-DD)');
  else if (day > Date.parse(`${new Date(nowMs + 14 * 3600000).toISOString().slice(0, 10)}T00:00:00Z`)) errors.push('observedOn is in the future');
  else if (nowMs - day > maxAgeDays * 86400000) errors.push('observedOn is too old');
  if (!WASTE_TYPES.includes(input.wasteType)) errors.push('wasteType invalid');
  let description = '';
  if (typeof input.description !== 'string') errors.push('description required');
  else {
    const n = sanitizeNote(input.description, descriptionMax);
    if (!n.ok) errors.push(`description: ${n.error}`);
    else if (n.value.length < descriptionMin) errors.push(`description shorter than ${descriptionMin} characters`);
    else description = n.value;
  }
  if (errors.length) return { ok: false, errors };
  return {
    ok: true, errors: [],
    report: {
      reportId: input.reportId, wardId: input.wardId, location: coarsenLatLon(loc.lat, loc.lon, 3),
      capturedAt: `${input.observedOn}T00:00:00Z`, observedOn: input.observedOn, wasteType: input.wasteType, description,
    },
  };
}

// ---- 2. vision contract and triage -------------------------------------------------------------

export function validateModelOutput(o) {
  if (!o || typeof o !== 'object') return 'output must be an object';
  if (typeof o.modelVersion !== 'string' || !/^[A-Za-z0-9._-]{1,60}$/.test(o.modelVersion)) return 'modelVersion invalid';
  if (!VISION_LABELS.includes(o.label)) return 'label invalid';
  if (!Number.isFinite(o.score) || o.score < 0 || o.score > 1) return 'score must be within 0..1';
  return null;
}

/** Advisory per-report triage. `strong` means the model is confident it sees dumping. */
export function buildTriage({ inference, calibrationSteps, policy = DEFAULT_POLICY }) {
  const reasons = []; let label = null; let calibrated = null; let band = 'manual_only';
  if (!inference || !inference.ok) reasons.push(inference && inference.fallbackReason ? inference.fallbackReason : 'inference_not_configured');
  else {
    label = inference.output.label;
    calibrated = calibrateScore(calibrationSteps, inference.output.score);
    if (calibrated === null) { reasons.push('uncalibrated_model_score'); label = null; }
    else if (calibrated >= policy.thresholds.suggestMin) band = 'high';
    else if (calibrated >= policy.thresholds.reviewMin) band = 'medium';
    else { band = 'low'; reasons.push('confidence_below_review_threshold'); label = null; }
  }
  return {
    advisory: true, humanConfirmationRequired: true, suggestedLabel: label, calibratedConfidence: calibrated, confidenceBand: band,
    strong: label === 'dumping' && band === 'high',
    modelVersion: inference && inference.ok ? inference.output.modelVersion : null,
    ruleVersion: RULE_VERSION, modelContractVersion: MODEL_CONTRACT_VERSION, reasons,
    mode: inference && inference.ok ? 'model_assisted' : 'manual_fallback',
  };
}

// ---- 3. evidence provenance -----------------------------------------------------------------------

/**
 * Evidence provenance trail kept in the audit chain: captured, masked, received,
 * triaged, reviewed, used_in_hotspot, used_in_task. `provenanceFor` returns the
 * trail for one evidence id together with the chain verification result.
 */
export function createProvenance(audit) {
  const EVENTS = ['captured_masked', 'received', 'triaged', 'human_reviewed', 'used_in_hotspot', 'used_in_task', 'purged'];
  return {
    record(evidenceId, event, { actorId = 'system', actorRole = 'system', data = {} } = {}) {
      if (!EVENTS.includes(event)) throw new Error('unknown provenance event');
      return audit.append(`evidence.${event}`, { actorId, actorRole, subjectId: evidenceId, data });
    },
    provenanceFor(evidenceId) {
      const trail = audit.forSubject(evidenceId).filter((e) => e.type.startsWith('evidence.'));
      return { evidenceId, trail, chainOk: audit.verify().ok };
    },
    EVENTS,
  };
}

// ---- 4. clustering and boundary -------------------------------------------------------------------------

/**
 * Deterministic DBSCAN. Points: [{ id, lat, lon }]. Points are processed in id
 * order so the same input always gives the same clusters. Returns arrays of ids,
 * largest first, plus the noise ids.
 */
export function dbscan(points, { epsM, minPts, maxPoints = 5000 }) {
  if (points.length > maxPoints) throw new Error('too many points');
  const pts = [...points].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const n = pts.length;
  const neigh = (i) => { const out = []; for (let j = 0; j < n; j += 1) if (haversineM(pts[i], pts[j]) <= epsM) out.push(j); return out; };
  const label = new Array(n).fill(0); // 0 unvisited, -1 noise, k>0 cluster
  let k = 0;
  for (let i = 0; i < n; i += 1) {
    if (label[i] !== 0) continue;
    const nb = neigh(i);
    if (nb.length < minPts) { label[i] = -1; continue; }
    k += 1; label[i] = k;
    const queue = nb.filter((j) => j !== i);
    for (let q = 0; q < queue.length; q += 1) {
      const j = queue[q];
      if (label[j] === -1) label[j] = k;
      if (label[j] !== 0) continue;
      label[j] = k;
      const nb2 = neigh(j);
      if (nb2.length >= minPts) for (const m of nb2) if (label[m] <= 0 && !queue.includes(m)) queue.push(m);
    }
  }
  const clusters = [];
  for (let c = 1; c <= k; c += 1) clusters.push(pts.filter((_, i) => label[i] === c).map((p) => p.id));
  clusters.sort((a, b) => b.length - a.length || (a[0] < b[0] ? -1 : 1));
  return { clusters, noise: pts.filter((_, i) => label[i] === -1).map((p) => p.id) };
}

/** Convex hull boundary (monotone chain) in local metres; returns coarse lat/lon vertices and area. */
export function convexBoundary(points, bufferM = 25) {
  if (!points.length) return { vertices: [], areaM2: 0, centroid: null };
  const lat0 = points.reduce((a, p) => a + p.lat, 0) / points.length;
  const lon0 = points.reduce((a, p) => a + p.lon, 0) / points.length;
  const mx = 111320 * Math.cos(lat0 * RAD); const my = 110540;
  const xy = points.map((p) => [(p.lon - lon0) * mx, (p.lat - lat0) * my]);
  // Pad each point with a small square so one or two points still give a polygon.
  const padded = [];
  for (const [x, y] of xy) for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) padded.push([x + dx * bufferM, y + dy * bufferM]);
  padded.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = []; for (const p of padded) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
  const upper = []; for (const p of [...padded].reverse()) { while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
  const hull = lower.slice(0, -1).concat(upper.slice(0, -1));
  let area = 0; for (let i = 0; i < hull.length; i += 1) { const [x1, y1] = hull[i]; const [x2, y2] = hull[(i + 1) % hull.length]; area += x1 * y2 - x2 * y1; }
  return {
    vertices: hull.map(([x, y]) => coarsenLatLon(lat0 + y / my, lon0 + x / mx, 4)),
    areaM2: Math.round(Math.abs(area) / 2),
    centroid: coarsenLatLon(lat0, lon0, 4),
  };
}

// ---- 5. rules ------------------------------------------------------------------------------------------------

/**
 * Threshold rule for a candidate cluster of reports. A report is "strong" when the
 * model was confident or a human confirmed dumping. Meeting the thresholds only
 * PROPOSES a hotspot for human review; it never creates a task by itself.
 */
export function evaluateHotspotRule(members, policy = DEFAULT_POLICY) {
  const reporters = new Set(members.map((m) => m.reporterBucket || `h:${m.imageSha256}`));
  const days = new Set(members.map((m) => m.capturedAt.slice(0, 10)));
  const strong = members.filter((m) => m.strong || m.humanLabel === 'dumping').length;
  const t = policy.hotspot;
  const failures = [];
  if (reporters.size < t.minDistinctReporters) failures.push('too_few_distinct_reporters');
  if (days.size < t.minDistinctDays) failures.push('too_few_distinct_days');
  if (strong < t.minStrongReports) failures.push('too_few_strong_reports');
  return { meets: failures.length === 0, failures, distinctReporters: reporters.size, distinctDays: days.size, strongReports: strong, ruleVersion: RULE_VERSION };
}

/** Reports eligible for analysis: inside the time window and not rejected by a human. */
export function eligibleReports(reports, nowMs, policy = DEFAULT_POLICY) {
  const cutoff = nowMs - policy.windowDays * 86400000;
  return reports.filter((r) => {
    const t = parseIsoUtc(r.capturedAt);
    return t !== null && t >= cutoff && t <= nowMs && r.humanLabel !== 'not_dumping' && r.suggestedLabel !== 'clean' && r.suggestedLabel !== 'not_waste';
  });
}

/** Ward heatmap on a coarse grid. Cells with fewer distinct reporters than k are withheld. */
export function wardHeatmap(reports, nowMs, policy = DEFAULT_POLICY) {
  const k = policy.heatmap.minDistinctReporters; const d = policy.heatmap.decimals;
  const cells = new Map();
  for (const r of eligibleReports(reports, nowMs, policy)) {
    const c = coarsenLatLon(r.location.lat, r.location.lon, d);
    const key = `${r.wardId}|${c.lat.toFixed(d)}|${c.lon.toFixed(d)}`;
    if (!cells.has(key)) cells.set(key, { wardId: r.wardId, lat: c.lat, lon: c.lon, count: 0, reporters: new Set() });
    const cell = cells.get(key); cell.count += 1; cell.reporters.add(r.reporterBucket || `h:${r.imageSha256}`);
  }
  const shown = []; let suppressed = 0;
  for (const c of [...cells.values()].sort((a, b) => (a.wardId < b.wardId ? -1 : a.wardId > b.wardId ? 1 : a.lat - b.lat || a.lon - b.lon))) {
    if (c.reporters.size < k) { suppressed += 1; continue; }
    shown.push({ wardId: c.wardId, lat: c.lat, lon: c.lon, count: c.count });
  }
  const max = Math.max(1, ...shown.map((c) => c.count));
  const wards = {};
  for (const c of shown) wards[c.wardId] = (wards[c.wardId] || 0) + c.count;
  return { cells: shown.map((c) => ({ ...c, intensity: Math.round((c.count / max) * 1000) / 1000 })), wards, suppressedCells: suppressed, minDistinctReporters: k };
}

// ---- 6. hotspot registry, review and tasks -----------------------------------------------------------------------

/**
 * Hotspot registry. `analyze` proposes hotspots from eligible reports; each
 * proposal gets a human review item. Statuses: proposed, confirmed,
 * false_positive, appealed, task_created.
 */
export function createHotspotRegistry({
  audit, provenance, policy = DEFAULT_POLICY, permissions = ROLE_PERMISSIONS, now = () => new Date().toISOString(),
  // Persistence hooks (#2745): stored hotspots and tasks, and a stable task id so ids do not depend on
  // how many tasks one process has created. All optional; the defaults keep the in-memory behaviour.
  initialHotspots = [], initialTasks = [], taskIdFor = null,
}) {
  const hotspots = new Map(); const tasks = new Map(); let taskCounter = 0;
  for (const h of Array.isArray(initialHotspots) ? initialHotspots : []) if (h && typeof h.key === 'string') hotspots.set(h.key, JSON.parse(JSON.stringify(h)));
  for (const t of Array.isArray(initialTasks) ? initialTasks : []) if (t && typeof t.id === 'string') tasks.set(t.id, JSON.parse(JSON.stringify(t)));
  taskCounter = tasks.size;
  const copy = (x) => JSON.parse(JSON.stringify(x));
  const canDo = (actor, action) => !!actor && isOpaqueId(actor.id) && (permissions[actor.role] || []).includes(action);
  const deny = (actor, action, subjectId) => {
    audit.append('hotspot.denied', { actorId: actor && isOpaqueId(actor.id) ? actor.id : 'unknown', actorRole: (actor && actor.role) || 'none', subjectId, data: { action } });
    return { ok: false, code: 'forbidden' };
  };
  return {
    /** Returns the hotspots newly proposed in this run. */
    analyze(reports, nowMs) {
      const elig = eligibleReports(reports, nowMs, policy);
      const { clusters } = dbscan(elig.map((r) => ({ id: r.reportId, lat: r.location.lat, lon: r.location.lon })), policy.cluster);
      const byId = new Map(elig.map((r) => [r.reportId, r]));
      const proposed = [];
      for (const ids of clusters) {
        const members = ids.map((id) => byId.get(id));
        const rule = evaluateHotspotRule(members, policy);
        if (!rule.meets) continue;
        const b = convexBoundary(members.map((m) => m.location));
        let existing = null;
        for (const h of hotspots.values()) if (haversineM(h.centroid, b.centroid) <= policy.cluster.epsM) { existing = h; break; }
        const wardCounts = {}; for (const m of members) wardCounts[m.wardId] = (wardCounts[m.wardId] || 0) + 1;
        const wardId = Object.keys(wardCounts).sort((x, y) => wardCounts[y] - wardCounts[x] || (x < y ? -1 : 1))[0];
        if (existing) {
          if (existing.status === 'proposed' || existing.status === 'confirmed') {
            existing.memberReportIds = ids; existing.rule = rule;
            if (!existing.boundaryOverridden) { existing.boundary = b.vertices; existing.areaM2 = b.areaM2; }
          }
          continue;
        }
        const key = `hs-${safeHexKey(sha256Hex(`${b.centroid.lat}|${b.centroid.lon}`))}`;
        const h = {
          key, wardId, status: 'proposed', centroid: b.centroid, boundary: b.vertices, areaM2: b.areaM2, boundaryOverridden: false,
          memberReportIds: ids, rule, createdAt: now(), review: null, ruleVersion: RULE_VERSION, taskId: null,
        };
        hotspots.set(key, h); proposed.push(copy(h));
        audit.append('hotspot.proposed', { subjectId: key, data: { members: ids.length, distinctReporters: rule.distinctReporters, distinctDays: rule.distinctDays, strongReports: rule.strongReports, ruleVersion: RULE_VERSION } });
        for (const m of members) provenance.record(m.reportId, 'used_in_hotspot', { data: { hotspot: key } });
      }
      return proposed;
    },
    applyReview(key, reviewItem) {
      const h = hotspots.get(key); if (!h) return { ok: false, code: 'not_found' };
      if (!['proposed', 'appealed'].includes(h.status)) return { ok: false, code: 'bad_state' };
      const item = reviewItem || {};
      let outcome = null;
      if (item.status === 'appeal_upheld') outcome = item.appeal.outcome.finalLabel;
      else if (item.status === 'appeal_rejected') outcome = h.review ? h.review.outcome : null;
      else if (item.decision) outcome = item.decision.decision === 'confirmed' ? 'confirmed' : item.decision.decision === 'dismissed' ? 'false_positive' : item.decision.finalLabel;
      if (!['confirmed', 'false_positive'].includes(outcome)) return { ok: false, code: 'invalid_outcome' };
      h.status = outcome; h.review = { outcome, at: now(), via: item.status };
      audit.append('hotspot.review_applied', { subjectId: key, data: { outcome, via: item.status } });
      return { ok: true, hotspot: copy(h) };
    },
    /** Supervisors may redraw a boundary. It is validated and audited; the old one is kept in the audit data. */
    correctBoundary(actor, key, vertices) {
      if (!canDo(actor, 'edit_boundary')) return deny(actor, 'edit_boundary', key);
      const h = hotspots.get(key); if (!h) return { ok: false, code: 'not_found' };
      if (!['proposed', 'confirmed'].includes(h.status)) return { ok: false, code: 'bad_state' };
      if (!Array.isArray(vertices) || vertices.length < 3 || vertices.length > policy.maxBoundaryVertices) return { ok: false, code: 'invalid_boundary' };
      if (!vertices.every((v) => v && isValidLatLon(v.lat, v.lon))) return { ok: false, code: 'invalid_boundary' };
      const b = convexBoundary(vertices, 0.0001);
      if (b.areaM2 <= 0 || b.areaM2 > policy.maxBoundaryAreaM2) return { ok: false, code: 'boundary_area_out_of_range' };
      const before = h.boundary;
      h.boundary = vertices.map((v) => coarsenLatLon(v.lat, v.lon, 4)); h.areaM2 = b.areaM2; h.boundaryOverridden = true;
      audit.append('hotspot.boundary_corrected', { actorId: actor.id, actorRole: actor.role, subjectId: key, data: { beforeVertices: before.length, afterVertices: h.boundary.length, areaM2: h.areaM2 } });
      return { ok: true, hotspot: copy(h) };
    },
    markAppealed(key) {
      const h = hotspots.get(key); if (!h || !['confirmed', 'false_positive'].includes(h.status)) return { ok: false, code: 'bad_state' };
      h.status = 'appealed'; audit.append('hotspot.appealed', { subjectId: key, data: {} });
      return { ok: true, hotspot: copy(h) };
    },
    /**
     * Create an inspection task. Requires a supervisor, a human-confirmed hotspot that
     * still meets the rule, and no existing task. The task stores the rule inputs and
     * a hash of the hotspot snapshot so the decision can be audited later.
     */
    createTask(actor, key, { taskType = 'site_inspection', note = '' } = {}) {
      if (!canDo(actor, 'create_task')) return deny(actor, 'create_task', key);
      if (!TASK_TYPES.includes(taskType)) return { ok: false, code: 'task_type_not_allowed' };
      const h = hotspots.get(key); if (!h) return { ok: false, code: 'not_found' };
      if (h.status === 'task_created') return { ok: false, code: 'task_exists' };
      if (h.status !== 'confirmed') return { ok: false, code: 'hotspot_not_confirmed' };
      if (!h.rule.meets) return { ok: false, code: 'rule_not_met' };
      const n = sanitizeNote(note); if (!n.ok) return { ok: false, code: 'invalid_note' };
      taskCounter += 1;
      const snapshotHash = sha256Hex(stableStringify({ key, boundary: h.boundary, rule: h.rule, members: [...h.memberReportIds].sort() }));
      const taskId = typeof taskIdFor === 'function' ? taskIdFor(key, taskCounter) : `task-${String(taskCounter).padStart(5, '0')}`;
      if (!isOpaqueId(taskId) || tasks.has(taskId)) return { ok: false, code: 'task_id_conflict' };
      const task = { id: taskId, type: taskType, hotspotKey: key, wardId: h.wardId, createdBy: actor.id, createdAt: now(), ruleVersion: RULE_VERSION, ruleInputs: h.rule, snapshotHash, note: n.value, status: 'open' };
      tasks.set(task.id, task); h.status = 'task_created'; h.taskId = task.id;
      audit.append('task.created', { actorId: actor.id, actorRole: actor.role, subjectId: task.id, data: { hotspotKey: key, type: taskType, snapshotHash, ruleVersion: RULE_VERSION, distinctReporters: h.rule.distinctReporters } });
      for (const id of h.memberReportIds) provenance.record(id, 'used_in_task', { actorId: actor.id, actorRole: actor.role, data: { task: task.id } });
      return { ok: true, task: copy(task) };
    },
    /**
     * Re-evaluate the threshold rule of a hotspot on its current members (#2745). Called just before a
     * supervisor approves a task, so a task is only created if the rule is still met when a person
     * approves it (reports rejected since the proposal no longer count). Proposed, confirmed and
     * appealed hotspots only.
     */
    recheckRule(key, members) {
      const h = hotspots.get(key); if (!h) return { ok: false, code: 'not_found' };
      if (!['proposed', 'confirmed', 'appealed'].includes(h.status)) return { ok: false, code: 'bad_state' };
      const rule = evaluateHotspotRule(Array.isArray(members) ? members : [], policy);
      const changed = stableStringify(rule) !== stableStringify(h.rule);
      h.rule = rule;
      if (changed) audit.append('hotspot.rule_rechecked', { subjectId: key, data: { meets: rule.meets, failures: rule.failures, distinctReporters: rule.distinctReporters, ruleVersion: RULE_VERSION } });
      return { ok: true, rule: copy(rule), changed };
    },
    /**
     * Record the progress of an inspection task (#2745): supervisors and inspectors only, legal moves
     * from INSPECTION_STATUS_FLOW, an outcome from INSPECTION_OUTCOMES when completed, a reason when
     * cancelled. Every change is kept in the task history and audited.
     */
    updateTaskStatus(actor, taskId, { status, outcome = null, scheduledFor = null, note = '' } = {}) {
      if (!canDo(actor, 'update_task')) return deny(actor, 'update_task', taskId);
      const t = tasks.get(taskId); if (!t) return { ok: false, code: 'not_found' };
      const allowed = INSPECTION_STATUS_FLOW[t.status] || [];
      if (!allowed.includes(status)) return { ok: false, code: 'invalid_transition' };
      if (status === 'completed' && !INSPECTION_OUTCOMES.includes(outcome)) return { ok: false, code: 'outcome_required' };
      if (status !== 'completed' && outcome !== null) return { ok: false, code: 'outcome_not_allowed' };
      if (scheduledFor !== null && (status !== 'scheduled' || typeof scheduledFor !== 'string' || !DATE_RE.test(scheduledFor) || parseIsoUtc(`${scheduledFor}T00:00:00Z`) === null)) {
        return { ok: false, code: 'invalid_schedule_date' };
      }
      const n = sanitizeNote(note); if (!n.ok) return { ok: false, code: 'invalid_note' };
      if (status === 'cancelled' && !n.value) return { ok: false, code: 'reason_required' };
      const from = t.status; const at = now();
      t.status = status;
      if (outcome) t.outcome = outcome;
      if (scheduledFor) t.scheduledFor = scheduledFor;
      t.updatedAt = at;
      t.history = [...(Array.isArray(t.history) ? t.history : []), { from, to: status, at, by: actor.id, byRole: actor.role, outcome, note: n.value }];
      audit.append('task.status_changed', { actorId: actor.id, actorRole: actor.role, subjectId: taskId, data: { from, to: status, outcome, hotspotKey: t.hotspotKey } });
      return { ok: true, task: copy(t) };
    },
    getTask: (id) => (tasks.has(id) ? copy(tasks.get(id)) : null),
    get: (key) => (hotspots.has(key) ? copy(hotspots.get(key)) : null),
    list: () => [...hotspots.values()].map(copy),
    tasks: () => [...tasks.values()].map(copy),
    /** Review outcome statistics; the false-positive rate is a quality signal, not a target. */
    reviewStats() {
      const all = [...hotspots.values()];
      const decided = all.filter((h) => h.review);
      const fp = decided.filter((h) => h.review.outcome === 'false_positive').length;
      return { proposed: all.length, decided: decided.length, falsePositives: fp, falsePositiveRate: decided.length ? Math.round((fp / decided.length) * 1e4) / 1e4 : null };
    },
  };
}

// ---- 7. messages ------------------------------------------------------------------------------------------------------

export const MESSAGES = Object.freeze({
  'upload.privacy_warning': 'Photograph the dumped waste only. Do not include people, faces or vehicle number plates. Images must be masked before upload.',
  'result.model_assisted': 'A model suggested "{label}" with {confidence} calibrated confidence. A reviewer must confirm before anything is acted on.',
  'result.manual_fallback': 'Automatic analysis was not used ({reason}). A reviewer will check this report.',
  'hotspot.proposed': 'A possible dumping hotspot was found. It is a suggestion and needs human review. It is not a finding about any person.',
  'hotspot.task': 'An inspection task was created. Inspection is a site visit; it does not assign blame or penalties.',
  'appeal.how': 'If you think a hotspot or a decision is wrong you can appeal. A different reviewer will look at it.',
});
export const messageCatalog = createMessageCatalog(MESSAGES);

export function explainTriage(triage, { locale = 'en', catalog = messageCatalog } = {}) {
  const lines = [triage.mode === 'model_assisted'
    ? catalog.t(locale, 'result.model_assisted', { label: triage.suggestedLabel ?? 'no label', confidence: triage.calibratedConfidence === null ? 'unknown' : triage.calibratedConfidence.toFixed(2) })
    : catalog.t(locale, 'result.manual_fallback', { reason: triage.reasons[0] || 'unavailable' }), catalog.t(locale, 'appeal.how')];
  return { lines, modelVersion: triage.modelVersion, ruleVersion: triage.ruleVersion, confidenceBand: triage.confidenceBand, humanConfirmationRequired: true };
}

/** Fingerprint of an evaluation run so metrics can be reproduced and compared. */
export function metricsFingerprint(samples, labels, extra = {}) {
  const report = evaluateClassifier(samples, { labels, minGroupSize: 1 });
  return { report, fingerprint: sha256Hex(stableStringify({ report, extra, ruleVersion: RULE_VERSION, contract: MODEL_CONTRACT_VERSION })) };
}

// ---- facade ----------------------------------------------------------------------------------------------------------------

/**
 * `inferFn({ imageSha256, wasteType })` returns { modelVersion, label, score }. The
 * model gets a hash and the declared waste type, never pixels.
 */
export function createDumpingHotspotService({
  wards, inferFn = null, calibrationSteps = null, policy = DEFAULT_POLICY, now = () => new Date().toISOString(), nowMs = () => Date.now(),
  // Persistence hooks (#2745). `state` is what a store loaded: { auditHead: { seq, hash }, reports,
  // hotspots, tasks, reviewItems }. `exportState()` returns the same shape plus the new audit entries.
  state = null, taskIdFor = null,
} = {}) {
  const audit = createAuditLog({ now, head: state && state.auditHead });
  const provenance = createProvenance(audit);
  const registry = createHotspotRegistry({ audit, provenance, policy, now, initialHotspots: state && state.hotspots, initialTasks: state && state.tasks, taskIdFor });
  const queue = createReviewQueue({ audit, permissions: ROLE_PERMISSIONS, now, initialItems: state && state.reviewItems });
  const reports = new Map();
  for (const r of (state && Array.isArray(state.reports)) ? state.reports : []) if (r && isOpaqueId(r.reportId)) reports.set(r.reportId, JSON.parse(JSON.stringify(r)));
  const can = (actor, a) => !!actor && isOpaqueId(actor.id) && (ROLE_PERMISSIONS[actor.role] || []).includes(a);
  return {
    audit, registry, queue, provenance,
    /**
     * Accept a report typed into the citizen form (#2745). `reporterBucket` is an opaque pseudonym the
     * caller derives from the signed-in account; it is used to count distinct reporters, never shown.
     * There is no model: the report is triaged as manual and needs a reviewer before it is strong evidence.
     */
    submitCitizenReport(raw, { reporterBucket } = {}) {
      if (!isOpaqueId(reporterBucket)) return { ok: false, code: 'reporter_bucket_required' };
      const v = validateCitizenReport(raw, { wards, nowMs: nowMs(), maxAgeDays: policy.windowDays });
      if (!v.ok) {
        audit.append('report.rejected', { data: { privacy: v.errors.some((e) => e.startsWith('forbidden') || e.includes('contact')), errorCount: v.errors.length } });
        return { ok: false, code: 'invalid_report', errors: v.errors };
      }
      const r = { ...v.report, imageSha256: null, maskVersion: null, reporterBucket, source: 'citizen_form' };
      if (reports.has(r.reportId)) return { ok: false, code: 'duplicate_report_id' };
      for (const o of reports.values()) {
        if (o.reporterBucket === reporterBucket && o.capturedAt === r.capturedAt && o.wasteType === r.wasteType
          && o.location.lat === r.location.lat && o.location.lon === r.location.lon) return { ok: false, code: 'duplicate_report' };
      }
      provenance.record(r.reportId, 'received', { data: { source: 'citizen_form', wasteType: r.wasteType } });
      const triage = buildTriage({ inference: { ok: false, fallbackReason: 'manual_report' }, calibrationSteps, policy });
      provenance.record(r.reportId, 'triaged', { data: { band: triage.confidenceBand, modelVersion: null } });
      const stored = { ...r, suggestedLabel: null, strong: false, humanLabel: null, modelVersion: null };
      reports.set(r.reportId, stored);
      return { ok: true, report: JSON.parse(JSON.stringify(stored)), triage, explanation: explainTriage(triage) };
    },
    /**
     * Supervisor approval of an inspection task (#2745). The threshold rule is re-checked on the members
     * that are still eligible, then `registry.createTask` applies its own guards (supervisor, confirmed
     * hotspot, rule met, allow-listed task type).
     */
    createInspectionTask(actor, key, opts = {}) {
      const h = registry.get(key);
      if (h && can(actor, 'create_task')) {
        const eligible = new Set(eligibleReports([...reports.values()], nowMs(), policy).map((r) => r.reportId));
        registry.recheckRule(key, h.memberReportIds.filter((id) => eligible.has(id)).map((id) => reports.get(id)));
      }
      return registry.createTask(actor, key, opts);
    },
    /** Everything a store needs to persist after an operation; `auditEntries` holds only the new entries. */
    exportState() {
      const added = audit.entries();
      const last = added.length ? added[added.length - 1] : null;
      return {
        auditEntries: added,
        auditHead: last ? { seq: last.seq, hash: last.hash } : (state && state.auditHead) || null,
        reports: [...reports.values()].map((r) => JSON.parse(JSON.stringify(r))),
        hotspots: registry.list(),
        tasks: registry.tasks(),
        reviewItems: queue.snapshot(),
      };
    },
    async submit(raw) {
      const v = validateReport(raw, { wards, nowMs: nowMs(), maxAgeDays: policy.windowDays });
      if (!v.ok) {
        const privacy = v.errors.some((e) => e.includes('masked'));
        audit.append('report.rejected', { data: { privacy, errorCount: v.errors.length } });
        return { ok: false, code: privacy ? 'privacy_attestation_missing' : 'invalid_report', errors: v.errors };
      }
      const r = v.report;
      if (reports.has(r.reportId)) return { ok: false, code: 'duplicate_report_id' };
      for (const o of reports.values()) if (o.imageSha256 === r.imageSha256 && o.reporterBucket === r.reporterBucket) return { ok: false, code: 'duplicate_image' };
      provenance.record(r.reportId, 'captured_masked', { data: { maskVersion: r.maskVersion } });
      provenance.record(r.reportId, 'received', { data: { imageSha256: r.imageSha256 } });
      const inference = await runInferenceSafely(inferFn, { imageSha256: r.imageSha256, wasteType: r.wasteType }, { validateOutput: validateModelOutput });
      if (!inference.ok) audit.append('inference.fallback', { subjectId: r.reportId, data: { reason: inference.fallbackReason } });
      const triage = buildTriage({ inference, calibrationSteps, policy });
      provenance.record(r.reportId, 'triaged', { data: { band: triage.confidenceBand, modelVersion: triage.modelVersion } });
      const stored = { ...r, suggestedLabel: triage.suggestedLabel, strong: triage.strong, humanLabel: null, modelVersion: triage.modelVersion };
      reports.set(r.reportId, stored);
      return { ok: true, report: JSON.parse(JSON.stringify(stored)), triage, explanation: explainTriage(triage) };
    },
    /** A reviewer spot-checks one report's evidence: confirmed dumping or not dumping (false positive). */
    reviewReport(actor, reportId, label, note = '') {
      if (!can(actor, 'review_report')) {
        audit.append('report.review_denied', { actorId: actor && isOpaqueId(actor.id) ? actor.id : 'unknown', actorRole: (actor && actor.role) || 'none', subjectId: reportId, data: {} });
        return { ok: false, code: 'forbidden' };
      }
      const r = reports.get(reportId); if (!r) return { ok: false, code: 'not_found' };
      if (!['dumping', 'not_dumping'].includes(label)) return { ok: false, code: 'invalid_label' };
      const n = sanitizeNote(note); if (!n.ok) return { ok: false, code: 'invalid_note' };
      const modelWrong = (r.suggestedLabel === 'dumping' && label === 'not_dumping') || (r.suggestedLabel && r.suggestedLabel !== 'dumping' && label === 'dumping');
      r.humanLabel = label;
      provenance.record(reportId, 'human_reviewed', { actorId: actor.id, actorRole: actor.role, data: { label, modelDisagreed: modelWrong } });
      return { ok: true, report: JSON.parse(JSON.stringify(r)), modelDisagreed: modelWrong };
    },
    /** Run the analysis and queue every new hotspot proposal for human review. */
    analyze() {
      const list = [...reports.values()];
      const proposed = registry.analyze(list, nowMs());
      const items = proposed.map((h) => queue.enqueue({ id: `rev-${h.key}`, subjectId: h.key, priority: h.rule.distinctReporters, suggestion: { label: 'hotspot' }, reason: 'hotspot_review' }));
      return { proposed, reviewItems: items.map((i) => i.item).filter(Boolean) };
    },
    heatmap: () => wardHeatmap([...reports.values()], nowMs(), policy),
    reports: () => [...reports.values()].map((r) => JSON.parse(JSON.stringify(r))),
  };
}

/**
 * Traffic-signal outage and pedestrian-crossing visibility monitor (#2723).
 *
 * A pure, dependency-free core for an evidence workflow about infrastructure
 * condition: non-working signals, obscured or damaged signs and faded or missing
 * zebra crossings. It does NOT include a camera pipeline, an ML model, storage,
 * HTTP routes or UI. It defines the contracts, validation, deterministic rules and
 * human-review workflow around those pieces so they can be wired in later.
 *
 * Modules (all in this file, separated by section):
 *   1. Report intake: strict schema, privacy attestation, forbidden-content scan.
 *   2. Deterministic image quality gate and exposure stretch on a grayscale buffer
 *      (the same operations an OpenCV preprocessing step would do; no OpenCV needed).
 *   3. Replaceable inference contract with a safe fallback to manual review.
 *   4. Confidence calibration (isotonic) and thresholds. Probabilistic output only
 *      ever SUGGESTS; the rules below are separate and deterministic.
 *   5. Rules: priority score from condition, road class, time and repeat reports,
 *      plus SLA based escalation.
 *   6. Municipal asset linkage, temporal and spatial de-duplication, incident history.
 *   7. Human review queue, correction, appeal, audit chain, retention, messages.
 *
 * Nothing here identifies a road user. Images are never stored: a report carries a
 * SHA-256 of the already-masked image plus an attestation that faces and number
 * plates were masked upstream. Output is advisory; a person confirms every incident
 * before escalation.
 *
 * Wiring (#2743): signalOutageWorkflowService.js, api/_lib/signalOutageStore.js and
 * api/_lib/handlers/signal-outage-reports.js use this module as their rule engine. The
 * optional `head`, `initialIncidents`, `initialItems`, `newId` and `imageOptional`
 * hooks below let a caller load persisted state into it; without them it behaves as before.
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
 *
 * `head` ({ seq, hash } of the last stored entry) continues a chain that was
 * persisted elsewhere: new entries get the next sequence numbers and link to that
 * hash, and verify() checks them against it.
 */
export function createAuditLog({ now = () => new Date().toISOString(), head = null } = {}) {
  const entries = [];
  const baseSeq = head && Number.isInteger(head.seq) && head.seq > 0 ? head.seq : 0;
  const baseHash = baseSeq ? head.hash : 'GENESIS';
  if (baseSeq && !/^[0-9a-f]{64}$/.test(String(baseHash))) throw new Error('invalid audit head');
  const hashOf = (e) => sha256Hex(stableStringify({ ...e, hash: undefined }));
  return {
    append(type, { actorId = 'system', actorRole = 'system', subjectId = null, data = {} } = {}) {
      if (typeof type !== 'string' || !/^[a-z0-9_.]{1,64}$/.test(type)) throw new Error('invalid audit type');
      if (!isOpaqueId(actorId)) throw new Error('actorId must be an opaque id');
      const bad = findForbiddenContent(data);
      if (bad.length) throw new Error(`audit data rejected: ${bad[0]}`);
      const entry = {
        seq: baseSeq + entries.length + 1,
        at: now(),
        type,
        actorId,
        actorRole,
        subjectId,
        data: JSON.parse(JSON.stringify(data)),
        prevHash: entries.length ? entries[entries.length - 1].hash : baseHash,
      };
      entry.hash = hashOf(entry);
      entries.push(entry);
      return entry;
    },
    entries: () => entries.map((e) => JSON.parse(JSON.stringify(e))),
    forSubject: (id) => entries.filter((e) => e.subjectId === id).map((e) => JSON.parse(JSON.stringify(e))),
    head: () => (entries.length ? entries[entries.length - 1].hash : baseHash),
    /** Returns { ok } or { ok:false, brokenAt } for a copied list of entries. */
    verify: (list = entries) => verifyAuditChain(list, { startSeq: baseSeq + 1, prevHash: baseHash }),
  };
}

/**
 * Verify a list of audit entries. By default the list must start at the genesis
 * entry; `startSeq` and `prevHash` check a later window against a known anchor.
 */
export function verifyAuditChain(list, { startSeq = 1, prevHash = 'GENESIS' } = {}) {
  let prev = prevHash;
  for (let i = 0; i < list.length; i += 1) {
    const e = list[i];
    const expected = sha256Hex(stableStringify({ ...e, hash: undefined }));
    if (e.seq !== startSeq + i || e.prevHash !== prev || e.hash !== expected) return { ok: false, brokenAt: i + 1 };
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
 * `initialItems` loads items that were persisted earlier (same shape as get()).
 */
export function createReviewQueue({ audit, permissions, now = () => new Date().toISOString(), validateDecision, initialItems = [] }) {
  const items = new Map();
  const can = (actor, action) => !!actor && isOpaqueId(actor.id) && (permissions[actor.role] || []).includes(action);
  const deny = (action, actor, id) => {
    audit.append('review.denied', { actorId: isOpaqueId(actor && actor.id) ? actor.id : 'unknown', actorRole: (actor && actor.role) || 'none', subjectId: id ?? null, data: { action } });
    return { ok: false, code: 'forbidden' };
  };
  const copy = (it) => JSON.parse(JSON.stringify(it));
  for (const it of initialItems) {
    if (it && isOpaqueId(it.id) && !items.has(it.id)) items.set(it.id, copy(it));
  }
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
// Domain: signals, signs and crossings
// ===========================================================================

export const SCHEMA_VERSION = 'signal-crossing-report/1';
export const RULE_VERSION = 'signal-crossing-rules/1.0.0';
export const MODEL_CONTRACT_VERSION = 'signal-crossing-model-contract/1';

export const ASSET_TYPES = Object.freeze(['traffic_signal', 'zebra_crossing', 'road_sign']);
export const ROAD_CLASSES = Object.freeze(['school_zone', 'arterial', 'collector', 'local']);
export const CONDITIONS = Object.freeze({
  traffic_signal: Object.freeze(['working', 'dark', 'flashing_fault', 'partial_failure']),
  zebra_crossing: Object.freeze(['clear', 'faded', 'missing']),
  road_sign: Object.freeze(['clear', 'obscured', 'damaged']),
});
export const HEALTHY_CONDITION = Object.freeze({ traffic_signal: 'working', zebra_crossing: 'clear', road_sign: 'clear' });

/** Base severity per condition (0 means no defect). Placeholders for a jurisdiction to tune. */
export const SEVERITY = Object.freeze({
  traffic_signal: { working: 0, dark: 100, flashing_fault: 70, partial_failure: 60 },
  zebra_crossing: { clear: 0, faded: 30, missing: 50 },
  road_sign: { clear: 0, obscured: 35, damaged: 40 },
});

export const ROAD_CLASS_WEIGHT = Object.freeze({ school_zone: 1.5, arterial: 1.3, collector: 1, local: 0.8 });

/** Placeholder policy values, all overridable. They are not legal or engineering standards. */
export const DEFAULT_POLICY = Object.freeze({
  thresholds: { suggestMin: 0.85, reviewMin: 0.5 },
  tiers: { urgent: 120, priority: 60 },
  slaHours: { urgent: 4, priority: 24, routine: 72 },
  verificationSlaHours: 24,
  dedupe: { radiusM: 30, windowHours: 6 },
  assetMatchMaxM: 40,
  assetAmbiguityM: 5,
  repeatBonusPerReport: 0.1,
  repeatBonusCap: 5,
  nightMultiplier: 1.2,
  peakMultiplier: 1.15,
  retentionDays: { unverified_report: 30, dismissed_report: 30, verified_incident: 1095, audit_event: 1095 },
});

export const ROLE_PERMISSIONS = Object.freeze({
  reviewer: ['list', 'claim', 'decide'],
  supervisor: ['list', 'claim', 'decide', 'resolve_appeal', 'resolve_incident'],
  maintenance: ['list', 'resolve_incident'],
  reporter: ['appeal'],
  auditor: ['list'],
});

const HEX64_RE = /^[0-9a-f]{64}$/;
const REPORT_KEYS = new Set(['reportId', 'assetType', 'roadClass', 'location', 'capturedAt', 'declaredCondition', 'image', 'reporterBucket', 'schemaVersion']);
const IMAGE_KEYS = new Set(['sha256', 'widthPx', 'heightPx', 'privacy']);
const PRIVACY_KEYS = new Set(['facesMasked', 'platesMasked', 'maskVersion']);

// ---- 1. intake ---------------------------------------------------------------------------

/**
 * Strictly validate a report. Unknown keys are rejected (not ignored) so that a
 * client cannot smuggle identifying data into storage. The image must be
 * represented by a hash plus a masking attestation, never by pixels.
 * With `imageOptional`, a report without any `image` field is accepted (a text and
 * location report from a form, #2743); an image that is present is still checked.
 */
export function validateReport(input, { nowMs = Date.now(), maxFutureMs = 5 * 60000, maxAgeDays = 14, imageOptional = false } = {}) {
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, errors: ['report must be an object'] };
  const forbidden = findForbiddenContent(input);
  if (forbidden.length) errors.push(`forbidden content at ${forbidden.slice(0, 3).join(', ')}`);
  for (const k of Object.keys(input)) if (!REPORT_KEYS.has(k)) errors.push(`unknown field: ${k}`);
  if (input.schemaVersion !== undefined && input.schemaVersion !== SCHEMA_VERSION) errors.push('unsupported schemaVersion');
  if (!isOpaqueId(input.reportId)) errors.push('reportId must be an opaque id');
  if (!ASSET_TYPES.includes(input.assetType)) errors.push('assetType invalid');
  if (!ROAD_CLASSES.includes(input.roadClass)) errors.push('roadClass invalid');
  const loc = input.location;
  if (!loc || typeof loc !== 'object' || !isValidLatLon(loc.lat, loc.lon)) errors.push('location invalid');
  const t = parseIsoUtc(input.capturedAt);
  if (t === null) errors.push('capturedAt must be UTC ISO-8601');
  else if (t > nowMs + maxFutureMs) errors.push('capturedAt is in the future');
  else if (nowMs - t > maxAgeDays * 86400000) errors.push('capturedAt is too old');
  if (input.declaredCondition !== undefined && !(CONDITIONS[input.assetType] || []).includes(input.declaredCondition)) errors.push('declaredCondition invalid for assetType');
  if (input.reporterBucket !== undefined && !isOpaqueId(input.reporterBucket)) errors.push('reporterBucket must be an opaque id');
  const img = input.image;
  if (img === undefined && imageOptional) {
    // No photo was sent; nothing image-related to check or store.
  } else if (!img || typeof img !== 'object') errors.push('image metadata required');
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
    ok: true,
    errors: [],
    report: {
      reportId: input.reportId,
      assetType: input.assetType,
      roadClass: input.roadClass,
      location: coarsenLatLon(loc.lat, loc.lon, 4),
      capturedAt: input.capturedAt,
      declaredCondition: input.declaredCondition ?? null,
      imageSha256: img ? img.sha256 : null,
      reporterBucket: input.reporterBucket ?? null,
      maskVersion: img ? img.privacy.maskVersion : null,
    },
  };
}

// ---- 2. image quality gate (deterministic, OpenCV-equivalent operations) ------------------

/**
 * Deterministic quality metrics on an 8-bit grayscale buffer (row-major).
 * - meanLuma: exposure; contrast: standard deviation of luma;
 * - laplacianVariance: focus measure (same definition as cv2.Laplacian(...).var()
 *   with a 4-neighbour kernel, borders skipped);
 * - saturatedFraction: share of pixels at 0 or 255.
 */
export function assessImageQuality({ width, height, gray }, limits = {}) {
  const L = { minMean: 35, maxMean: 225, minContrast: 12, minFocus: 30, maxSaturated: 0.4, minSide: 64, ...limits };
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || !gray || gray.length !== width * height) {
    return { ok: false, quality: 'low', reasons: ['invalid_buffer'], metrics: null };
  }
  let sum = 0; let sat = 0;
  for (let i = 0; i < gray.length; i += 1) {
    const v = gray[i];
    if (!(v >= 0 && v <= 255)) return { ok: false, quality: 'low', reasons: ['invalid_buffer'], metrics: null };
    sum += v;
    if (v === 0 || v === 255) sat += 1;
  }
  const mean = sum / gray.length;
  let varSum = 0;
  for (let i = 0; i < gray.length; i += 1) varSum += (gray[i] - mean) ** 2;
  const contrast = Math.sqrt(varSum / gray.length);
  let focus = 0;
  if (width >= 3 && height >= 3) {
    let n = 0; let s = 0; let s2 = 0;
    for (let y = 1; y < height - 1; y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        const i = y * width + x;
        const lap = gray[i - 1] + gray[i + 1] + gray[i - width] + gray[i + width] - 4 * gray[i];
        s += lap; s2 += lap * lap; n += 1;
      }
    }
    focus = s2 / n - (s / n) ** 2;
  }
  const r3 = (x) => Math.round(x * 1000) / 1000;
  const metrics = { meanLuma: r3(mean), contrast: r3(contrast), laplacianVariance: r3(focus), saturatedFraction: r3(sat / gray.length) };
  const reasons = [];
  if (Math.min(width, height) < L.minSide) reasons.push('too_small');
  if (mean < L.minMean) reasons.push('too_dark');
  if (mean > L.maxMean) reasons.push('too_bright');
  if (contrast < L.minContrast) reasons.push('low_contrast');
  if (focus < L.minFocus) reasons.push('blurry');
  if (metrics.saturatedFraction > L.maxSaturated) reasons.push('clipped');
  return { ok: true, quality: reasons.length ? 'low' : 'good', reasons, metrics };
}

/** Percentile contrast stretch to 0..255 (deterministic exposure normalisation). */
export function stretchContrast(gray, lowPct = 1, highPct = 99) {
  const hist = new Array(256).fill(0);
  for (const v of gray) hist[v] += 1;
  const cut = (pct) => {
    const target = (gray.length * pct) / 100;
    let acc = 0;
    for (let i = 0; i < 256; i += 1) { acc += hist[i]; if (acc >= target) return i; }
    return 255;
  };
  const lo = cut(lowPct); const hi = Math.max(lo + 1, cut(highPct));
  const out = new Uint8Array(gray.length);
  for (let i = 0; i < gray.length; i += 1) out[i] = Math.max(0, Math.min(255, Math.round(((gray[i] - lo) * 255) / (hi - lo))));
  return out;
}

// ---- 3 and 4. inference contract, calibration and thresholds ------------------------------

/** Contract a replaceable model must satisfy: { modelVersion, condition, score }. */
export function validateModelOutput(output, assetType) {
  if (!output || typeof output !== 'object') return 'output must be an object';
  if (typeof output.modelVersion !== 'string' || !/^[A-Za-z0-9._-]{1,60}$/.test(output.modelVersion)) return 'modelVersion invalid';
  if (!(CONDITIONS[assetType] || []).includes(output.condition)) return 'condition not valid for assetType';
  if (!Number.isFinite(output.score) || output.score < 0 || output.score > 1) return 'score must be within 0..1';
  return null;
}

/**
 * Combine the (optional) model suggestion with quality and calibration into an
 * ADVISORY triage. It never decides: humanConfirmationRequired is always true.
 */
export function buildTriage({ report, quality, inference, calibrationSteps, policy = DEFAULT_POLICY }) {
  const reasons = [];
  let suggested = null; let calibrated = null; let band = 'manual_only';
  const modelVersion = inference && inference.ok ? inference.output.modelVersion : null;
  if (!inference || !inference.ok) {
    reasons.push(inference && inference.fallbackReason ? inference.fallbackReason : 'inference_not_configured');
  } else {
    suggested = inference.output.condition;
    calibrated = calibrateScore(calibrationSteps, inference.output.score);
    if (calibrated === null) { reasons.push('uncalibrated_model_score'); suggested = null; }
    else if (calibrated >= policy.thresholds.suggestMin) band = 'high';
    else if (calibrated >= policy.thresholds.reviewMin) band = 'medium';
    else { band = 'low'; reasons.push('confidence_below_review_threshold'); suggested = null; }
  }
  if (quality && quality.quality === 'low') {
    reasons.push(...quality.reasons.map((r) => `quality_${r}`));
    if (band === 'high') band = 'medium';
  }
  const effective = suggested || report.declaredCondition || null;
  return {
    advisory: true,
    humanConfirmationRequired: true,
    suggestedCondition: suggested,
    effectiveCondition: effective,
    calibratedConfidence: calibrated,
    confidenceBand: band,
    modelVersion,
    ruleVersion: RULE_VERSION,
    modelContractVersion: MODEL_CONTRACT_VERSION,
    reasons,
    mode: inference && inference.ok ? 'model_assisted' : 'manual_fallback',
  };
}

// ---- 5. deterministic rules ----------------------------------------------------------------

/**
 * Local-hour helper. The jurisdiction must supply its own UTC offset and hour bands;
 * nothing is assumed here.
 */
export function localHour(isoUtc, utcOffsetMinutes) {
  const ms = parseIsoUtc(isoUtc);
  if (ms === null || !Number.isFinite(utcOffsetMinutes)) return null;
  return Math.floor((((ms + utcOffsetMinutes * 60000) % 86400000) + 86400000) % 86400000 / 3600000);
}

function inBand(hour, [from, to]) {
  return from <= to ? hour >= from && hour < to : hour >= from || hour < to;
}

/** Priority score and tier from condition, road class, local time and repeat reports. */
export function computePriority({ assetType, condition, roadClass, capturedAt, distinctReports = 1 }, jurisdiction, policy = DEFAULT_POLICY) {
  const base = (SEVERITY[assetType] || {})[condition];
  if (base === undefined) return { score: 0, tier: 'none', factors: { error: 'unknown condition' } };
  if (base === 0) return { score: 0, tier: 'none', factors: { base: 0 } };
  const hour = jurisdiction ? localHour(capturedAt, jurisdiction.utcOffsetMinutes) : null;
  const night = hour !== null && jurisdiction.nightBand ? inBand(hour, jurisdiction.nightBand) : false;
  const peak = hour !== null && Array.isArray(jurisdiction.peakBands) ? jurisdiction.peakBands.some((b) => inBand(hour, b)) : false;
  const roadW = ROAD_CLASS_WEIGHT[roadClass] ?? 1;
  const nightW = night && assetType !== 'road_sign' ? policy.nightMultiplier : 1;
  const peakW = peak && assetType === 'traffic_signal' ? policy.peakMultiplier : 1;
  const repeats = Math.min(Math.max(distinctReports - 1, 0), policy.repeatBonusCap);
  const repeatW = 1 + policy.repeatBonusPerReport * repeats;
  const score = Math.round(base * roadW * nightW * peakW * repeatW * 100) / 100;
  const tier = score >= policy.tiers.urgent ? 'urgent' : score >= policy.tiers.priority ? 'priority' : 'routine';
  return { score, tier, factors: { base, roadW, nightW, peakW, repeatW, localHour: hour } };
}

/**
 * SLA based escalation for a VERIFIED incident, and a separate reminder when
 * verification itself is overdue. Returns the action a notifier should take.
 */
export function evaluateEscalation(incident, nowMs, policy = DEFAULT_POLICY) {
  if (incident.status === 'resolved' || incident.status === 'dismissed') return { action: 'none', reason: 'closed' };
  if (incident.status === 'open_unverified') {
    const since = nowMs - parseIsoUtc(incident.firstReportedAt);
    return since >= policy.verificationSlaHours * 3600000
      ? { action: 'notify_review_lead', reason: 'verification_overdue', overdueHours: Math.floor(since / 3600000) }
      : { action: 'none', reason: 'within_verification_sla' };
  }
  const sla = policy.slaHours[incident.tier];
  if (!sla) return { action: 'none', reason: 'no_defect' };
  const since = nowMs - parseIsoUtc(incident.verifiedAt);
  if (since >= sla * 2 * 3600000) return { action: 'escalate_department_head', reason: 'sla_exceeded_twice', overdueHours: Math.floor(since / 3600000) - sla };
  if (since >= sla * 3600000) return { action: 'escalate_supervisor', reason: 'sla_exceeded', overdueHours: Math.floor(since / 3600000) - sla };
  return { action: 'none', reason: 'within_sla' };
}

// ---- 6. asset linkage, de-duplication, incidents -----------------------------------------------

/**
 * Link a report to a municipal asset of the same type. Assets are
 * { id, type, lat, lon }. If two assets are nearly equally close the link is
 * ambiguous and a human must choose; the result lists the candidates.
 */
export function linkAsset(location, assetType, assets, policy = DEFAULT_POLICY) {
  const cand = assets
    .filter((a) => a.type === assetType && isValidLatLon(a.lat, a.lon))
    .map((a) => ({ assetId: a.id, distanceM: Math.round(haversineM(location, a) * 10) / 10 }))
    .filter((c) => c.distanceM <= policy.assetMatchMaxM)
    .sort((a, b) => a.distanceM - b.distanceM || (a.assetId < b.assetId ? -1 : 1));
  if (!cand.length) return { assetId: null, reason: 'no_asset_in_range', candidates: [] };
  if (cand.length > 1 && cand[1].distanceM - cand[0].distanceM < policy.assetAmbiguityM) {
    return { assetId: null, reason: 'ambiguous', candidates: cand.slice(0, 5) };
  }
  return { assetId: cand[0].assetId, distanceM: cand[0].distanceM, reason: 'matched', candidates: cand.slice(0, 1) };
}

const TIER_RANK = { none: 0, routine: 1, priority: 2, urgent: 3 };

/**
 * In-memory incident store. Reports for the same asset (or the same place when the
 * asset is unknown) inside the de-duplication window merge into one incident;
 * distinct reporters are counted once each, identical image hashes count once, so
 * repeating a report cannot inflate priority.
 * `initialIncidents` loads incidents persisted earlier (same shape as get()), and
 * `newId` replaces the in-process counter so ids stay unique across processes.
 */
export function createIncidentStore({ audit, jurisdiction, policy = DEFAULT_POLICY, permissions = ROLE_PERMISSIONS, now = () => new Date().toISOString(), initialIncidents = [], newId = null }) {
  const incidents = new Map();
  let counter = 0;
  const copy = (x) => JSON.parse(JSON.stringify(x));
  for (const inc of initialIncidents) {
    if (inc && isOpaqueId(inc.id) && !incidents.has(inc.id)) incidents.set(inc.id, copy(inc));
  }
  const canDo = (actor, action) => !!actor && isOpaqueId(actor.id) && (permissions[actor.role] || []).includes(action);

  const reprioritise = (inc) => {
    const p = computePriority({ assetType: inc.assetType, condition: inc.condition, roadClass: inc.roadClass, capturedAt: inc.lastReportAt, distinctReports: inc.distinctReports }, jurisdiction, policy);
    inc.priorityScore = p.score; inc.tier = p.tier; inc.priorityFactors = p.factors;
  };

  const findOpen = (report, assetId) => {
    const windowMs = policy.dedupe.windowHours * 3600000;
    const t = parseIsoUtc(report.capturedAt);
    for (const inc of incidents.values()) {
      if (inc.assetType !== report.assetType || inc.status === 'resolved' || inc.status === 'dismissed') continue;
      if (Math.abs(t - parseIsoUtc(inc.lastReportAt)) > windowMs) continue;
      if (assetId && inc.assetId === assetId) return inc;
      if (!assetId && !inc.assetId && haversineM(report.location, inc.location) <= policy.dedupe.radiusM) return inc;
    }
    return null;
  };

  return {
    ingest(report, triage, link) {
      if (incidents.size > 100000) throw new Error('incident store full');
      const assetId = link && link.assetId ? link.assetId : null;
      let inc = findOpen(report, assetId);
      if (inc) {
        // A report without a photo has no image hash, so it never counts as an already-seen image.
        const seenImage = !!report.imageSha256 && inc.reports.some((r) => r.imageSha256 === report.imageSha256);
        const seenReport = inc.reports.some((r) => r.reportId === report.reportId);
        if (seenReport) return { ok: false, code: 'duplicate_report_id' };
        inc.reports.push({ reportId: report.reportId, at: report.capturedAt, bucket: report.reporterBucket, imageSha256: report.imageSha256 });
        const buckets = new Set(inc.reports.filter((r) => r.bucket).map((r) => r.bucket));
        const anonymous = new Set(inc.reports.filter((r) => !r.bucket).map((r) => r.imageSha256));
        inc.distinctReports = buckets.size + anonymous.size;
        if (!seenImage && parseIsoUtc(report.capturedAt) > parseIsoUtc(inc.lastReportAt)) inc.lastReportAt = report.capturedAt;
        if (inc.status === 'open_unverified' && triage.effectiveCondition) inc.condition = triage.effectiveCondition;
        reprioritise(inc);
        inc.history.push({ at: now(), event: 'report_merged', reportId: report.reportId, distinctReports: inc.distinctReports });
        audit.append('incident.merged', { subjectId: inc.id, data: { reportId: report.reportId, distinctReports: inc.distinctReports } });
        return { ok: true, merged: true, incident: copy(inc) };
      }
      counter += 1;
      const id = newId ? newId() : `inc-${String(counter).padStart(6, '0')}`;
      if (!isOpaqueId(id) || incidents.has(id)) throw new Error('invalid or duplicate incident id');
      inc = {
        id,
        assetType: report.assetType, assetId, roadClass: report.roadClass, location: report.location,
        condition: triage.effectiveCondition || 'unknown',
        status: 'open_unverified',
        firstReportedAt: report.capturedAt, lastReportAt: report.capturedAt, verifiedAt: null,
        reports: [{ reportId: report.reportId, at: report.capturedAt, bucket: report.reporterBucket, imageSha256: report.imageSha256 }],
        distinctReports: 1, priorityScore: 0, tier: 'none', priorityFactors: {},
        modelVersion: triage.modelVersion, ruleVersion: RULE_VERSION,
        linkReason: link ? link.reason : 'not_linked',
        history: [{ at: now(), event: 'created', reportId: report.reportId }],
      };
      reprioritise(inc);
      incidents.set(inc.id, inc);
      audit.append('incident.created', { subjectId: inc.id, data: { assetType: inc.assetType, assetId, tier: inc.tier, modelVersion: triage.modelVersion, ruleVersion: RULE_VERSION } });
      return { ok: true, merged: false, incident: copy(inc) };
    },
    /** Apply a human review outcome (an item decided in the review queue). */
    applyReview(id, reviewItem) {
      const inc = incidents.get(id);
      if (!inc) return { ok: false, code: 'not_found' };
      if (inc.status !== 'open_unverified' && inc.status !== 'verified') return { ok: false, code: 'bad_state' };
      const d = reviewItem && (reviewItem.status === 'appeal_upheld' ? { decision: 'corrected', finalLabel: reviewItem.appeal.outcome.finalLabel } : reviewItem.decision);
      if (!d) return { ok: false, code: 'no_decision' };
      if (d.decision === 'dismissed') {
        inc.status = 'dismissed';
      } else {
        const label = d.decision === 'corrected' ? d.finalLabel : (reviewItem.suggestion && reviewItem.suggestion.condition) || inc.condition;
        if (!(CONDITIONS[inc.assetType] || []).includes(label)) return { ok: false, code: 'invalid_final_label' };
        inc.condition = label;
        inc.status = label === HEALTHY_CONDITION[inc.assetType] ? 'dismissed' : 'verified';
        if (inc.status === 'verified') inc.verifiedAt = now();
        reprioritise(inc);
      }
      inc.history.push({ at: now(), event: `review_${inc.status}`, condition: inc.condition });
      audit.append('incident.review_applied', { subjectId: id, data: { status: inc.status, condition: inc.condition } });
      return { ok: true, incident: copy(inc) };
    },
    resolve(actor, id, { note = '' } = {}) {
      if (!canDo(actor, 'resolve_incident')) {
        audit.append('incident.denied', { actorId: actor && isOpaqueId(actor.id) ? actor.id : 'unknown', actorRole: (actor && actor.role) || 'none', subjectId: id, data: { action: 'resolve_incident' } });
        return { ok: false, code: 'forbidden' };
      }
      const inc = incidents.get(id);
      if (!inc) return { ok: false, code: 'not_found' };
      if (inc.status !== 'verified') return { ok: false, code: 'bad_state' };
      const n = sanitizeNote(note);
      if (!n.ok) return { ok: false, code: 'invalid_note' };
      inc.status = 'resolved';
      inc.history.push({ at: now(), event: 'resolved', by: actor.id, note: n.value });
      audit.append('incident.resolved', { actorId: actor.id, actorRole: actor.role, subjectId: id, data: {} });
      return { ok: true, incident: copy(inc) };
    },
    get: (id) => (incidents.has(id) ? copy(incidents.get(id)) : null),
    /** Incident history for one asset, oldest first. */
    historyForAsset: (assetId) => [...incidents.values()].filter((i) => i.assetId === assetId)
      .sort((a, b) => (a.firstReportedAt < b.firstReportedAt ? -1 : 1)).map(copy),
    list: () => [...incidents.values()].map(copy),
    /** Open incidents ordered by tier then score, for dashboards. */
    openByPriority: () => [...incidents.values()].filter((i) => i.status === 'open_unverified' || i.status === 'verified')
      .sort((a, b) => TIER_RANK[b.tier] - TIER_RANK[a.tier] || b.priorityScore - a.priorityScore || (a.id < b.id ? -1 : 1)).map(copy),
    all: () => incidents,
  };
}

// ---- 7. messages ----------------------------------------------------------------------------------

export const MESSAGES = Object.freeze({
  'result.model_assisted': 'A model suggested "{condition}" with {confidence} calibrated confidence. A reviewer must confirm it.',
  'result.manual_fallback': 'Automatic analysis was not used ({reason}). A reviewer will check this report.',
  'result.low_quality': 'The photo may be hard to assess ({reason}). A reviewer will check it.',
  'upload.privacy_warning': 'Do not include people or vehicle number plates in the photo. Images must be masked before upload.',
  'rejected.privacy': 'This report was not accepted because the image was not marked as masked for faces and number plates.',
  'rejected.invalid': 'This report could not be accepted. Please check the details and try again.',
  'appeal.how': 'If you think a decision is wrong you can appeal. A different reviewer will look at it.',
  'notify.escalate_supervisor': 'Incident {incident} has passed its service target and needs a supervisor.',
  'notify.escalate_department_head': 'Incident {incident} is well past its service target and needs the department head.',
  'notify.verification_overdue': 'Incident {incident} is waiting for human verification.',
});

export const messageCatalog = createMessageCatalog(MESSAGES);

/** Transparent explanation of one triage result for a reviewer or a reporter. */
export function explainTriage(triage, { locale = 'en', catalog = messageCatalog } = {}) {
  const lines = [];
  if (triage.mode === 'model_assisted') {
    lines.push(catalog.t(locale, 'result.model_assisted', { condition: triage.suggestedCondition ?? 'no condition', confidence: triage.calibratedConfidence === null ? 'unknown' : triage.calibratedConfidence.toFixed(2) }));
  } else {
    lines.push(catalog.t(locale, 'result.manual_fallback', { reason: triage.reasons[0] || 'unavailable' }));
  }
  const q = triage.reasons.filter((r) => r.startsWith('quality_'));
  if (q.length) lines.push(catalog.t(locale, 'result.low_quality', { reason: q.map((r) => r.slice(8)).join(', ') }));
  lines.push(catalog.t(locale, 'appeal.how'));
  return {
    lines,
    modelVersion: triage.modelVersion,
    ruleVersion: triage.ruleVersion,
    confidenceBand: triage.confidenceBand,
    humanConfirmationRequired: true,
  };
}

/** Notification payload for an escalation action. No personal data, only the incident id. */
export function buildNotification(action, incidentId, { locale = 'en', catalog = messageCatalog } = {}) {
  if (!action || action.action === 'none') return null;
  const key = action.action === 'notify_review_lead' ? 'notify.verification_overdue' : `notify.${action.action}`;
  return { to: action.action === 'escalate_department_head' ? 'department_head' : action.action === 'escalate_supervisor' ? 'supervisor' : 'review_lead', incidentId, text: catalog.t(locale, key, { incident: incidentId }), reason: action.reason };
}

// ---- facade -----------------------------------------------------------------------------------------------

/**
 * Wire the pieces together. `inferFn(input)` is the replaceable model: it gets only
 * { assetType, imageSha256, quality } and returns { modelVersion, condition, score }.
 * Everything is in memory; persistence and transport are left to the caller. A
 * caller that persists state passes it back in through `auditHead`,
 * `initialIncidents`, `initialReviewItems` and `newIncidentId` (see
 * signalOutageWorkflowService.js); `imageOptional` accepts reports without a photo.
 */
export function createSignalCrossingMonitor({
  jurisdiction, assets = [], inferFn = null, calibrationSteps = null, policy = DEFAULT_POLICY,
  now = () => new Date().toISOString(), nowMs = () => Date.now(),
  auditHead = null, initialIncidents = [], initialReviewItems = [], newIncidentId = null, imageOptional = false,
} = {}) {
  const audit = createAuditLog({ now, head: auditHead });
  const incidents = createIncidentStore({ audit, jurisdiction, policy, now, initialIncidents, newId: newIncidentId });
  const queue = createReviewQueue({ audit, permissions: ROLE_PERMISSIONS, now, initialItems: initialReviewItems });
  return {
    audit, incidents, queue,
    async submit(rawReport, { grayImage = null } = {}) {
      const v = validateReport(rawReport, { nowMs: nowMs(), imageOptional });
      if (!v.ok) {
        const privacy = v.errors.some((e) => e.includes('masked'));
        audit.append('report.rejected', { data: { privacy, errorCount: v.errors.length } });
        return { ok: false, code: privacy ? 'privacy_attestation_missing' : 'invalid_report', errors: v.errors };
      }
      const report = v.report;
      const quality = grayImage ? assessImageQuality(grayImage) : { ok: true, quality: 'good', reasons: [], metrics: null };
      const inference = await runInferenceSafely(inferFn, { assetType: report.assetType, imageSha256: report.imageSha256, quality }, { validateOutput: (o) => validateModelOutput(o, report.assetType) });
      if (!inference.ok) audit.append('inference.fallback', { subjectId: report.reportId, data: { reason: inference.fallbackReason } });
      const triage = buildTriage({ report, quality, inference, calibrationSteps, policy });
      const link = linkAsset(report.location, report.assetType, assets, policy);
      const res = incidents.ingest(report, triage, link);
      if (!res.ok) return res;
      const inc = res.incident;
      let review = null;
      if (!res.merged) {
        review = queue.enqueue({
          id: `rev-${inc.id}`, subjectId: inc.id, priority: inc.priorityScore,
          suggestion: { condition: triage.suggestedCondition, declared: report.declaredCondition },
          reason: triage.mode === 'manual_fallback' ? 'manual_fallback' : 'verification_required',
        });
      }
      return { ok: true, incident: inc, merged: res.merged, triage, link, review: review && review.item, explanation: explainTriage(triage) };
    },
  };
}

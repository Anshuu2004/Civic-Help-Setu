/**
 * Tree-health and dangerous-branch citizen reporting (#2727).
 *
 * A pure, dependency-free core for triaging citizen reports of visible tree damage,
 * fallen or hanging branches and canopy stress. It does NOT include an image
 * segmentation model, a camera pipeline, storage, HTTP routes or UI.
 *
 * Sections:
 *   1. Report intake: strict schema, masking attestation, forbidden-content scan.
 *   2. Replaceable classification contract that returns a probability distribution,
 *      with an uncertainty display (entropy, margin, probability band, abstain).
 *   3. Seasonal gate: canopy-stress suggestions are not assessable for deciduous
 *      species in leaf-off months, plus a per-season validation report.
 *   4. Deterministic rules: tree registry matching, weather alerts, exposure, urgency
 *      tier and inspection SLA. The only recommendation is a field inspection.
 *   5. Geotag correction with reviewer approval.
 *   6. Arborist review, assessment (monitor, prune, remove) with a second approval
 *      for protected or unregistered trees, and a traceable decision record.
 *   7. Audit chain, retention, messages.
 *
 * Model output can never authorise tree removal. Removal is only ever recorded as a
 * human decision by an arborist (and a supervisor where required); this module
 * carries out nothing.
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

/**
 * Verify a hash chain. By default the list must start at the genesis entry. A stored log
 * read in pages can be checked segment by segment by passing the hash and sequence number
 * the segment continues from (#2747, additive).
 */
export function verifyAuditChain(list, { prevHash = 'GENESIS', startSeq = 1 } = {}) {
  let prev = prevHash;
  for (let i = 0; i < list.length; i += 1) {
    const e = list[i];
    const expected = sha256Hex(stableStringify({ ...e, hash: undefined }));
    if (e.seq !== startSeq + i || e.prevHash !== prev || e.hash !== expected) return { ok: false, brokenAt: startSeq + i };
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
  // Rehydrate items read back from storage (#2747, additive). Copies, so the caller's objects are not changed.
  for (const it of initialItems) if (it && isOpaqueId(it.id)) items.set(it.id, JSON.parse(JSON.stringify(it)));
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
// Domain: tree health and dangerous branches
// ===========================================================================

export const SCHEMA_VERSION = 'tree-report/1';
export const RULE_VERSION = 'tree-rules/1.0.0';
export const MODEL_CONTRACT_VERSION = 'tree-model-contract/1';

export const CLASSES = Object.freeze(['no_issue', 'fallen_branch', 'hanging_branch', 'trunk_damage', 'leaning_tree', 'canopy_stress']);
export const EXPOSURES = Object.freeze(['none', 'footpath', 'road', 'playground_or_school']);
export const ACTIONS = Object.freeze(['no_action', 'monitor', 'prune', 'remove']);
/** The only thing the rules ever recommend. */
export const RECOMMENDATIONS = Object.freeze(['field_inspection']);

export const SEVERITY = Object.freeze({ no_issue: 0, fallen_branch: 60, hanging_branch: 80, trunk_damage: 90, leaning_tree: 70, canopy_stress: 20 });
export const EXPOSURE_WEIGHT = Object.freeze({ none: 1, footpath: 1.2, road: 1.4, playground_or_school: 1.6 });
export const ALERT_WEIGHT = Object.freeze({ advisory: 1.1, watch: 1.25, warning: 1.5 });

/** Placeholder policy values, all overridable. Not arboricultural or legal standards. */
export const DEFAULT_POLICY = Object.freeze({
  uncertainty: { maxEntropy: 0.8, minMargin: 0.15 },
  thresholds: { reviewMin: 0.5 },
  tiers: { urgent: 120, priority: 60 },
  slaHours: { urgent: 4, priority: 24, routine: 120 },
  reviewSlaHours: 24,
  treeMatchMaxM: 15,
  treeAmbiguityM: 3,
  dedupe: { radiusM: 15, windowHours: 24 },
  geotagMaxMoveM: 150,
  maxPendingCorrections: 3,
  repeatBonusPerReport: 0.1,
  repeatBonusCap: 5,
  retentionDays: { unreviewed_report: 30, dismissed_report: 30, assessed_case: 1825, audit_event: 1825 },
});

export const ROLE_PERMISSIONS = Object.freeze({
  reviewer: ['list', 'claim', 'decide', 'resolve_geotag'],
  arborist: ['list', 'claim', 'decide', 'resolve_geotag', 'assess'],
  supervisor: ['list', 'claim', 'decide', 'resolve_geotag', 'assess', 'resolve_appeal', 'second_approval'],
  reporter: ['appeal', 'request_geotag'],
  auditor: ['list'],
});

const HEX64_RE = /^[0-9a-f]{64}$/;
const REPORT_KEYS = new Set(['reportId', 'location', 'capturedAt', 'declaredIssue', 'exposure', 'treeCode', 'image', 'reporterBucket', 'schemaVersion']);
const IMAGE_KEYS = new Set(['sha256', 'widthPx', 'heightPx', 'privacy']);
const PRIVACY_KEYS = new Set(['facesMasked', 'platesMasked', 'maskVersion']);

// ---- 1. intake ----------------------------------------------------------------------------

/**
 * `requireImage: false` (#2747, additive) accepts a structured report without photo metadata,
 * for the manual citizen form. The default still requires the hash and masking attestation.
 */
export function validateReport(input, { nowMs = Date.now(), maxFutureMs = 5 * 60000, maxAgeDays = 14, requireImage = true } = {}) {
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
  if (input.declaredIssue !== undefined && !CLASSES.includes(input.declaredIssue)) errors.push('declaredIssue invalid');
  if (!EXPOSURES.includes(input.exposure)) errors.push('exposure invalid');
  if (input.treeCode !== undefined && !(typeof input.treeCode === 'string' && /^[A-Za-z0-9-]{1,24}$/.test(input.treeCode))) errors.push('treeCode invalid');
  if (input.reporterBucket !== undefined && !isOpaqueId(input.reporterBucket)) errors.push('reporterBucket must be an opaque id');
  const img = input.image;
  const imageSkipped = !requireImage && img === undefined;
  if (imageSkipped) { /* structured report without a photo */ }
  else if (!img || typeof img !== 'object') errors.push('image metadata required');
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
      declaredIssue: input.declaredIssue ?? null, exposure: input.exposure, treeCode: input.treeCode ?? null,
      imageSha256: imageSkipped ? null : img.sha256, reporterBucket: input.reporterBucket ?? null, maskVersion: imageSkipped ? null : img.privacy.maskVersion,
    },
  };
}

// ---- 2. classification contract and uncertainty ---------------------------------------------------

/** Model contract: { modelVersion, probs } with probs over CLASSES summing to about 1. */
export function validateModelOutput(o) {
  if (!o || typeof o !== 'object') return 'output must be an object';
  if (typeof o.modelVersion !== 'string' || !/^[A-Za-z0-9._-]{1,60}$/.test(o.modelVersion)) return 'modelVersion invalid';
  if (!o.probs || typeof o.probs !== 'object') return 'probs required';
  let sum = 0;
  for (const [k, v] of Object.entries(o.probs)) {
    if (!CLASSES.includes(k)) return `unknown class: ${k}`;
    if (!Number.isFinite(v) || v < 0 || v > 1) return 'probability out of range';
    sum += v;
  }
  if (Math.abs(sum - 1) > 0.01) return 'probabilities must sum to 1';
  return null;
}

/**
 * Uncertainty summary of a distribution: top class, margin to the runner-up, normalised
 * entropy (0 certain, 1 uniform), a 10-point probability band for display (calibrated
 * when calibration steps exist) and an `abstain` flag. An abstaining result suggests no
 * class at all and routes to an arborist.
 */
export function summarizeUncertainty(probs, { calibrationSteps = null, policy = DEFAULT_POLICY } = {}) {
  const entries = CLASSES.map((c) => [c, probs[c] || 0]).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const [topClass, topP] = entries[0]; const secondP = entries[1][1];
  const ent = -entries.reduce((a, [, p]) => a + (p > 0 ? p * Math.log(p) : 0), 0) / Math.log(CLASSES.length);
  const calibrated = calibrationSteps ? calibrateScore(calibrationSteps, topP) : null;
  const basis = calibrated === null ? topP : calibrated;
  const lo = Math.min(0.9, Math.floor(basis * 10 + 1e-9) / 10);
  const reasons = [];
  if (calibrated === null) reasons.push('uncalibrated_model_score');
  if (ent > policy.uncertainty.maxEntropy) reasons.push('high_entropy');
  if (Math.round((topP - secondP) * 1e9) / 1e9 < policy.uncertainty.minMargin) reasons.push('small_margin');
  if (basis < policy.thresholds.reviewMin) reasons.push('confidence_below_review_threshold');
  const abstain = reasons.length > 0;
  return {
    topClass: abstain ? null : topClass, rawTopClass: topClass, rawTopProbability: Math.round(topP * 1e4) / 1e4,
    margin: Math.round((topP - secondP) * 1e4) / 1e4, entropy: Math.round(ent * 1e4) / 1e4,
    probabilityBand: { low: lo, high: Math.round((lo + 0.1) * 10) / 10 }, abstain, reasons,
    top: entries.slice(0, 3).map(([c, p]) => ({ class: c, probability: Math.round(p * 1e4) / 1e4 })),
  };
}

// ---- 3. seasonal gate and validation ----------------------------------------------------------------

/**
 * Canopy stress cannot be judged from a bare deciduous tree. `jurisdiction.leafOffMonths`
 * (1 to 12) is supplied by the caller; species carry `canopy: 'deciduous' | 'evergreen'`.
 */
export function seasonalAssessability(isoUtc, species, jurisdiction) {
  const ms = parseIsoUtc(isoUtc);
  if (ms === null) return { assessable: false, reason: 'invalid_time' };
  const month = new Date(ms).getUTCMonth() + 1;
  const off = (jurisdiction && jurisdiction.leafOffMonths) || [];
  const deciduous = !species || species.canopy === 'deciduous' || species.canopy === undefined;
  if (off.includes(month) && deciduous) return { assessable: false, reason: 'leaf_off_season_for_deciduous_or_unknown_species', month };
  return { assessable: true, month };
}

/**
 * Validation by season: classification quality for each season label, with a flag on
 * seasons whose accuracy is below `minAccuracy`. Groups below `minGroupSize` are reported
 * as insufficient data.
 */
export function seasonalValidation(samples, { labels = CLASSES, minAccuracy = 0.8, minGroupSize = 20 } = {}) {
  const ev = evaluateClassifier(samples, { labels, groupBy: 'season', minGroupSize });
  const flagged = Object.entries(ev.groups).filter(([, g]) => !g.insufficientData && g.accuracy < minAccuracy).map(([s]) => s);
  const stress = {};
  for (const season of Object.keys(ev.groups)) {
    const sub = samples.filter((s) => (s.season ?? 'unknown') === season);
    const tp = sub.filter((s) => s.truth === 'canopy_stress' && s.predicted === 'canopy_stress').length;
    const fp = sub.filter((s) => s.truth !== 'canopy_stress' && s.predicted === 'canopy_stress').length;
    stress[season] = { canopyStressPrecision: tp + fp ? Math.round((tp / (tp + fp)) * 1e4) / 1e4 : null, predicted: tp + fp };
  }
  return { ...ev, flaggedSeasons: flagged, canopyStressBySeason: stress, minAccuracy };
}

// ---- 4. rules ---------------------------------------------------------------------------------------------

/** Active weather alerts for a ward at a time. Alerts: { id, type, severity, startsAt, endsAt, wards }. */
export function activeAlerts(alerts, wardId, atMs) {
  return (alerts || []).filter((a) => {
    const s = parseIsoUtc(a.startsAt); const e = parseIsoUtc(a.endsAt);
    return s !== null && e !== null && atMs >= s && atMs < e && ALERT_WEIGHT[a.severity] !== undefined && (!Array.isArray(a.wards) || a.wards.includes(wardId));
  }).sort((x, y) => (x.id < y.id ? -1 : 1));
}

/**
 * Match a report to the tree registry. Trees: { id, lat, lon, species, ward }. A scanned
 * `treeCode` is trusted only within 60 m of that tree. Otherwise the nearest tree within
 * the match distance; near ties are ambiguous.
 */
export function matchTree(report, trees, policy = DEFAULT_POLICY) {
  const valid = trees.filter((t) => isValidLatLon(t.lat, t.lon));
  if (report.treeCode) {
    const t = valid.find((x) => x.id === report.treeCode);
    if (t) { const d = haversineM(report.location, t); if (d <= 60) return { treeId: t.id, distanceM: Math.round(d * 10) / 10, reason: 'tree_code', candidates: [] }; }
  }
  const c = valid.map((t) => ({ treeId: t.id, distanceM: Math.round(haversineM(report.location, t) * 10) / 10 }))
    .filter((x) => x.distanceM <= policy.treeMatchMaxM).sort((a, b) => a.distanceM - b.distanceM || (a.treeId < b.treeId ? -1 : 1));
  if (!c.length) return { treeId: null, reason: 'no_tree_in_range', candidates: [] };
  if (c.length > 1 && c[1].distanceM - c[0].distanceM < policy.treeAmbiguityM) return { treeId: null, reason: 'ambiguous', candidates: c.slice(0, 5) };
  return { treeId: c[0].treeId, distanceM: c[0].distanceM, reason: 'nearest', candidates: [] };
}

/** Urgency for a case. The result can only recommend a field inspection; it never authorises works. */
export function computeUrgency({ issue, exposure, alerts = [], distinctReports = 1 }, policy = DEFAULT_POLICY) {
  const base = SEVERITY[issue];
  if (base === undefined) return { score: 0, tier: 'none', recommendation: null, removalAuthorized: false, factors: { error: 'unknown issue' } };
  if (base === 0) return { score: 0, tier: 'none', recommendation: null, removalAuthorized: false, factors: { base: 0 } };
  const exposureW = EXPOSURE_WEIGHT[exposure] ?? 1;
  const alertW = alerts.reduce((m, a) => Math.max(m, ALERT_WEIGHT[a.severity] || 1), 1);
  const repeats = Math.min(Math.max(distinctReports - 1, 0), policy.repeatBonusCap);
  const repeatW = 1 + policy.repeatBonusPerReport * repeats;
  const score = Math.round(base * exposureW * alertW * repeatW * 100) / 100;
  const tier = score >= policy.tiers.urgent ? 'urgent' : score >= policy.tiers.priority ? 'priority' : 'routine';
  return { score, tier, recommendation: 'field_inspection', slaHours: policy.slaHours[tier], removalAuthorized: false, factors: { base, exposureW, alertW, repeatW, alertIds: alerts.map((a) => a.id) } };
}

export function evaluateEscalation(caseRec, nowMs, policy = DEFAULT_POLICY) {
  if (caseRec.status === 'closed') return { action: 'none', reason: 'closed' };
  if (caseRec.status === 'open_unreviewed') {
    const since = nowMs - parseIsoUtc(caseRec.firstReportedAt);
    const limit = (caseRec.tier === 'urgent' ? policy.slaHours.urgent : policy.reviewSlaHours) * 3600000;
    return since >= limit ? { action: 'notify_arborist_lead', reason: caseRec.tier === 'urgent' ? 'urgent_review_overdue' : 'review_overdue' } : { action: 'none', reason: 'within_review_sla' };
  }
  return { action: 'none', reason: 'under_assessment_or_assessed' };
}

// ---- 5 and 6. case store, geotag correction, assessment -----------------------------------------------------

/**
 * `initialCases` rehydrates cases read back from storage and `newCaseId(report)` supplies ids
 * that stay unique across processes (#2747, additive). Without them the service behaves as before.
 */
export function createTreeCaseService({ audit, trees, alerts = [], species = {}, policy = DEFAULT_POLICY, now = () => new Date().toISOString(), permissions = ROLE_PERMISSIONS, initialCases = [], newCaseId = null }) {
  const cases = new Map(); let counter = 0;
  for (const c of initialCases) if (c && isOpaqueId(c.id)) cases.set(c.id, JSON.parse(JSON.stringify(c)));
  const treeById = new Map(trees.map((t) => [t.id, t]));
  const copy = (x) => JSON.parse(JSON.stringify(x));
  const can = (actor, a) => !!actor && isOpaqueId(actor.id) && (permissions[actor.role] || []).includes(a);
  const deny = (actor, action, id) => { audit.append('access.denied', { actorId: actor && isOpaqueId(actor.id) ? actor.id : 'unknown', actorRole: (actor && actor.role) || 'none', subjectId: id ?? null, data: { action } }); return { ok: false, code: 'forbidden' }; };
  const speciesOf = (treeId) => (treeId && treeById.get(treeId) ? species[treeById.get(treeId).species] || null : null);
  const protectedTree = (c) => !c.treeId || !!(treeById.get(c.treeId) && treeById.get(c.treeId).protected);
  const reprioritise = (c, atMs) => {
    const ward = c.treeId && treeById.get(c.treeId) ? treeById.get(c.treeId).ward : c.ward;
    const u = computeUrgency({ issue: c.effectiveIssue, exposure: c.exposure, alerts: activeAlerts(alerts, ward, atMs), distinctReports: c.distinctReports }, policy);
    c.urgency = u; c.tier = u.tier;
  };
  return {
    ingest(report, triage, match, atMs) {
      if (cases.size > 100000) throw new Error('case store full');
      const treeId = match.treeId;
      const windowMs = policy.dedupe.windowHours * 3600000; const t = parseIsoUtc(report.capturedAt);
      let c = null;
      for (const x of cases.values()) {
        if (x.status === 'closed') continue;
        if (Math.abs(t - parseIsoUtc(x.lastReportAt)) > windowMs) continue;
        if ((treeId && x.treeId === treeId) || (!treeId && !x.treeId && haversineM(report.location, x.location) <= policy.dedupe.radiusM)) { c = x; break; }
      }
      if (c) {
        if (c.reports.some((r) => r.reportId === report.reportId)) return { ok: false, code: 'duplicate_report_id' };
        c.reports.push({ reportId: report.reportId, at: report.capturedAt, bucket: report.reporterBucket, imageSha256: report.imageSha256 });
        c.distinctReports = new Set(c.reports.map((r) => r.bucket || `h:${r.imageSha256}`)).size;
        if (report.capturedAt > c.lastReportAt) c.lastReportAt = report.capturedAt;
        if (c.status === 'open_unreviewed') c.exposure = EXPOSURES.indexOf(report.exposure) > EXPOSURES.indexOf(c.exposure) ? report.exposure : c.exposure;
        reprioritise(c, atMs);
        c.trace.push({ at: now(), step: 'report_merged', reportId: report.reportId });
        audit.append('case.merged', { subjectId: c.id, data: { reportId: report.reportId, distinctReports: c.distinctReports } });
        return { ok: true, merged: true, case: copy(c) };
      }
      const caseId = newCaseId ? newCaseId(report) : `case-${String(counter + 1).padStart(6, '0')}`;
      if (!isOpaqueId(caseId) || cases.has(caseId)) return { ok: false, code: 'invalid_or_duplicate_case_id' };
      counter += 1;
      const tree = treeId ? treeById.get(treeId) : null;
      c = {
        id: caseId, treeId, species: tree ? tree.species : null, ward: tree ? tree.ward : null,
        location: report.location, exposure: report.exposure, suggestedIssue: triage.suggestedIssue, declaredIssue: report.declaredIssue,
        effectiveIssue: triage.suggestedIssue || report.declaredIssue || triage.provisionalIssue || 'no_issue', provisional: !triage.suggestedIssue, status: 'open_unreviewed', geotag: { pending: [], history: [] },
        firstReportedAt: report.capturedAt, lastReportAt: report.capturedAt, distinctReports: 1,
        reports: [{ reportId: report.reportId, at: report.capturedAt, bucket: report.reporterBucket, imageSha256: report.imageSha256 }],
        modelVersion: triage.modelVersion, ruleVersion: RULE_VERSION, treeMatch: match.reason, protectedOrUnregistered: !tree || !!tree.protected,
        assessment: null, urgency: null, tier: 'none',
        trace: [{ at: now(), step: 'created', reportId: report.reportId, modelVersion: triage.modelVersion, ruleVersion: RULE_VERSION, seasonal: triage.seasonal, uncertainty: triage.uncertainty ? { abstain: triage.uncertainty.abstain, reasons: triage.uncertainty.reasons } : null }],
      };
      reprioritise(c, atMs);
      c.trace.push({ at: now(), step: 'urgency', tier: c.tier, score: c.urgency.score, factors: c.urgency.factors });
      cases.set(c.id, c);
      audit.append('case.created', { subjectId: c.id, data: { treeId, tier: c.tier, modelVersion: triage.modelVersion, ruleVersion: RULE_VERSION } });
      return { ok: true, merged: false, case: copy(c) };
    },
    /** Apply the arborist label decided in the review queue. Does not authorise any work. */
    applyReview(id, reviewItem, atMs) {
      const c = cases.get(id); if (!c) return { ok: false, code: 'not_found' };
      if (c.status !== 'open_unreviewed') return { ok: false, code: 'bad_state' };
      const d = reviewItem && reviewItem.decision; if (!d) return { ok: false, code: 'no_decision' };
      let issue = c.effectiveIssue;
      if (d.decision === 'corrected') issue = d.finalLabel;
      if (d.decision === 'dismissed') issue = 'no_issue';
      if (!CLASSES.includes(issue)) return { ok: false, code: 'invalid_final_label' };
      c.effectiveIssue = issue; c.status = 'reviewed';
      reprioritise(c, atMs);
      c.trace.push({ at: now(), step: 'arborist_review', decision: d.decision, issue, by: d.by, tier: c.tier });
      audit.append('case.reviewed', { subjectId: id, data: { decision: d.decision, issue, tier: c.tier } });
      return { ok: true, case: copy(c) };
    },
    /** A reporter asks to move the pin. A reviewer or arborist decides. */
    requestGeotagCorrection(actor, id, loc) {
      if (!can(actor, 'request_geotag')) return deny(actor, 'request_geotag', id);
      const c = cases.get(id); if (!c) return { ok: false, code: 'not_found' };
      if (c.status === 'closed') return { ok: false, code: 'bad_state' };
      if (!loc || !isValidLatLon(loc.lat, loc.lon)) return { ok: false, code: 'invalid_location' };
      const moved = haversineM(c.location, loc);
      if (moved > policy.geotagMaxMoveM) return { ok: false, code: 'move_too_far', movedM: Math.round(moved) };
      if (c.geotag.pending.length >= policy.maxPendingCorrections) return { ok: false, code: 'too_many_pending' };
      const proposed = coarsenLatLon(loc.lat, loc.lon, 4);
      c.geotag.pending.push({ id: `geo-${c.geotag.pending.length + c.geotag.history.length + 1}`, proposed, by: actor.id, at: now(), movedM: Math.round(moved) });
      audit.append('geotag.requested', { actorId: actor.id, actorRole: actor.role, subjectId: id, data: { movedM: Math.round(moved) } });
      return { ok: true, case: copy(c) };
    },
    resolveGeotagCorrection(actor, id, correctionId, accept, atMs) {
      if (!can(actor, 'resolve_geotag')) return deny(actor, 'resolve_geotag', id);
      const c = cases.get(id); if (!c) return { ok: false, code: 'not_found' };
      const i = c.geotag.pending.findIndex((p) => p.id === correctionId); if (i < 0) return { ok: false, code: 'correction_not_found' };
      const [p] = c.geotag.pending.splice(i, 1);
      c.geotag.history.push({ ...p, accepted: !!accept, resolvedBy: actor.id, resolvedAt: now(), previous: c.location });
      if (accept) {
        c.location = p.proposed;
        const m = matchTree({ location: c.location, treeCode: null }, trees, policy);
        c.treeId = m.treeId; c.treeMatch = m.reason === 'nearest' ? 'nearest_after_correction' : m.reason;
        const tree = m.treeId ? treeById.get(m.treeId) : null;
        c.species = tree ? tree.species : null; c.ward = tree ? tree.ward : c.ward; c.protectedOrUnregistered = !tree || !!tree.protected;
        reprioritise(c, atMs);
      }
      c.trace.push({ at: now(), step: 'geotag_resolved', accepted: !!accept, by: actor.id });
      audit.append('geotag.resolved', { actorId: actor.id, actorRole: actor.role, subjectId: id, data: { accepted: !!accept } });
      return { ok: true, case: copy(c) };
    },
    /**
     * Arborist assessment after review. `remove` is a human decision only: it needs an
     * arborist or supervisor, a written reason, and a second approval by a different
     * supervisor when the tree is protected or not in the registry. Nothing is executed.
     */
    assess(actor, id, { action, reason = '' }) {
      if (!can(actor, 'assess')) return deny(actor, 'assess', id);
      const c = cases.get(id); if (!c) return { ok: false, code: 'not_found' };
      if (c.status !== 'reviewed') return { ok: false, code: 'review_required' };
      if (!ACTIONS.includes(action)) return { ok: false, code: 'invalid_action' };
      const n = sanitizeNote(reason, 1000); if (!n.ok) return { ok: false, code: 'invalid_note' };
      if (action === 'remove' && !n.value) return { ok: false, code: 'reason_required' };
      const needsSecond = action === 'remove' && protectedTree(c);
      c.assessment = { action, reason: n.value, by: actor.id, byRole: actor.role, at: now(), status: needsSecond ? 'pending_second_approval' : 'recorded', secondApproval: null, executedByThisModule: false };
      c.status = needsSecond ? 'awaiting_second_approval' : 'assessed';
      c.trace.push({ at: now(), step: 'assessment', action, status: c.assessment.status, by: actor.id, protectedOrUnregistered: protectedTree(c) });
      audit.append('case.assessed', { actorId: actor.id, actorRole: actor.role, subjectId: id, data: { action, status: c.assessment.status, protectedOrUnregistered: protectedTree(c) } });
      return { ok: true, case: copy(c) };
    },
    secondApproval(actor, id, { approve, note = '' }) {
      if (!can(actor, 'second_approval')) return deny(actor, 'second_approval', id);
      const c = cases.get(id); if (!c) return { ok: false, code: 'not_found' };
      if (c.status !== 'awaiting_second_approval') return { ok: false, code: 'bad_state' };
      if (c.assessment.by === actor.id) return { ok: false, code: 'four_eyes_required' };
      const n = sanitizeNote(note); if (!n.ok) return { ok: false, code: 'invalid_note' };
      c.assessment.secondApproval = { by: actor.id, approve: !!approve, note: n.value, at: now() };
      c.assessment.status = approve ? 'recorded' : 'second_approval_declined';
      c.status = approve ? 'assessed' : 'reviewed';
      c.trace.push({ at: now(), step: 'second_approval', approve: !!approve, by: actor.id });
      audit.append('case.second_approval', { actorId: actor.id, actorRole: actor.role, subjectId: id, data: { approve: !!approve } });
      return { ok: true, case: copy(c) };
    },
    close(actor, id) {
      if (!can(actor, 'assess')) return deny(actor, 'close', id);
      const c = cases.get(id); if (!c) return { ok: false, code: 'not_found' };
      if (!['assessed', 'reviewed'].includes(c.status)) return { ok: false, code: 'bad_state' };
      c.status = 'closed'; audit.append('case.closed', { actorId: actor.id, actorRole: actor.role, subjectId: id, data: {} });
      return { ok: true, case: copy(c) };
    },
    /** Step-by-step trace of how a case reached its current state. */
    trace: (id) => (cases.has(id) ? { caseId: id, steps: copy(cases.get(id).trace), auditEvents: audit.forSubject(id).map((e) => ({ seq: e.seq, type: e.type })), chainOk: audit.verify().ok } : null),
    speciesOf, get: (id) => (cases.has(id) ? copy(cases.get(id)) : null), list: () => [...cases.values()].map(copy),
  };
}

// ---- 7. messages ---------------------------------------------------------------------------------------------------

export const MESSAGES = Object.freeze({
  'upload.privacy_warning': 'Photograph the tree or branch only. Do not include people, faces or vehicle number plates. Keep a safe distance from damaged trees and power lines.',
  'result.suggestion': 'The assistant thinks this may be "{label}" (between {low} and {high} percent likely). An arborist will check it. This is not a decision.',
  'result.uncertain': 'The assistant is not sure ({reason}). An arborist will look at the photos.',
  'result.fallback': 'Automatic analysis was not used ({reason}). An arborist will check this report.',
  'result.seasonal': 'Canopy condition cannot be judged from this photo at this time of year. An arborist will decide.',
  'removal.never_automatic': 'No tree is removed because of an automatic result. Only a qualified arborist can recommend removal, and protected trees need a second approval.',
  'appeal.how': 'If you think a decision is wrong you can appeal. A different reviewer will look at it.',
  'geotag.how': 'If the pin is in the wrong place you can ask for a correction. A reviewer confirms it.',
});
export const messageCatalog = createMessageCatalog(MESSAGES);

export function explainTriage(triage, { locale = 'en', catalog = messageCatalog } = {}) {
  const lines = [];
  if (triage.mode === 'manual_fallback') lines.push(catalog.t(locale, 'result.fallback', { reason: triage.reasons[0] || 'unavailable' }));
  else if (triage.uncertainty && triage.uncertainty.abstain) lines.push(catalog.t(locale, 'result.uncertain', { reason: triage.uncertainty.reasons.join(', ') }));
  else lines.push(catalog.t(locale, 'result.suggestion', { label: triage.suggestedIssue, low: Math.round(triage.uncertainty.probabilityBand.low * 100), high: Math.round(triage.uncertainty.probabilityBand.high * 100) }));
  if (triage.seasonal && !triage.seasonal.assessable) lines.push(catalog.t(locale, 'result.seasonal'));
  lines.push(catalog.t(locale, 'removal.never_automatic'), catalog.t(locale, 'appeal.how'));
  return { lines, modelVersion: triage.modelVersion, ruleVersion: triage.ruleVersion, humanConfirmationRequired: true, removalAuthorized: false };
}

// ---- facade ------------------------------------------------------------------------------------------------------------

/**
 * `inferFn({ imageSha256 })` returns { modelVersion, probs }. The model receives a hash,
 * never pixels. Weather alerts and the tree registry are supplied by the caller.
 */
export function createTreeReportingService({ trees = [], alerts = [], species = {}, jurisdiction = {}, inferFn = null, calibrationSteps = null, policy = DEFAULT_POLICY, now = () => new Date().toISOString(), nowMs = () => Date.now() } = {}) {
  const audit = createAuditLog({ now });
  const cases = createTreeCaseService({ audit, trees, alerts, species, policy, now });
  const queue = createReviewQueue({ audit, permissions: ROLE_PERMISSIONS, now, validateDecision: ({ decision, finalLabel }) => (decision === 'corrected' && !CLASSES.includes(finalLabel) ? 'finalLabel must be a known class' : null) });
  const treeById = new Map(trees.map((t) => [t.id, t]));
  return {
    audit, cases, queue,
    async submit(raw) {
      const v = validateReport(raw, { nowMs: nowMs() });
      if (!v.ok) {
        const privacy = v.errors.some((e) => e.includes('masked'));
        audit.append('report.rejected', { data: { privacy, errorCount: v.errors.length } });
        return { ok: false, code: privacy ? 'privacy_attestation_missing' : 'invalid_report', errors: v.errors };
      }
      const report = v.report;
      const inference = await runInferenceSafely(inferFn, { imageSha256: report.imageSha256 }, { validateOutput: validateModelOutput });
      if (!inference.ok) audit.append('inference.fallback', { subjectId: report.reportId, data: { reason: inference.fallbackReason } });
      const match = matchTree(report, trees, policy);
      const tree = match.treeId ? treeById.get(match.treeId) : null;
      const sp = tree ? species[tree.species] || null : null;
      const seasonal = seasonalAssessability(report.capturedAt, sp, jurisdiction);
      const triage = { advisory: true, humanConfirmationRequired: true, ruleVersion: RULE_VERSION, modelContractVersion: MODEL_CONTRACT_VERSION, modelVersion: null, suggestedIssue: null, provisionalIssue: null, uncertainty: null, reasons: [], mode: 'manual_fallback', seasonal };
      if (!inference.ok) triage.reasons.push(inference.fallbackReason);
      else {
        triage.mode = 'model_assisted'; triage.modelVersion = inference.output.modelVersion;
        triage.uncertainty = summarizeUncertainty(inference.output.probs, { calibrationSteps, policy });
        triage.suggestedIssue = triage.uncertainty.topClass;
        // An unsure model still orders the queue conservatively: the raw top hazard class sets a provisional priority only.
        triage.provisionalIssue = triage.uncertainty.rawTopClass;
        if (triage.suggestedIssue === 'canopy_stress' && !seasonal.assessable) { triage.suggestedIssue = null; triage.reasons.push('seasonal_not_assessable'); }
        triage.reasons.push(...triage.uncertainty.reasons);
      }
      const res = cases.ingest(report, triage, match, nowMs());
      if (!res.ok) return res;
      let review = null;
      if (!res.merged) {
        review = queue.enqueue({ id: `rev-${res.case.id}`, subjectId: res.case.id, priority: Math.round(res.case.urgency.score), suggestion: { issue: triage.suggestedIssue, declared: report.declaredIssue }, reason: triage.mode === 'manual_fallback' ? 'manual_fallback' : triage.uncertainty.abstain ? 'uncertain' : 'arborist_review' });
      }
      return { ok: true, case: cases.get(res.case.id), merged: res.merged, triage, treeMatch: match, review: review && review.item, explanation: explainTriage(triage) };
    },
  };
}

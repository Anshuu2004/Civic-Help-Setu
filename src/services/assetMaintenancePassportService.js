/**
 * Public asset QR/NFC maintenance passport (#2822).
 *
 * A pure, deterministic, dependency-free core.
 *
 *  - A tag (QR code or NFC record) carries only an asset id, a tag serial and a short
 *    checksum: `CHS1:<assetId>:<serial>:<check>`. The checksum catches typos and
 *    damaged reads; it is not a secret. Authenticity comes from the signed records,
 *    not from the tag, so a copied tag shows the same public data and nothing more.
 *    A lost or cloned tag is retired by issuing a new serial.
 *  - Each asset has an append-only passport: inspection, repair, warranty, safety and
 *    correction entries. Staff devices sign entries (HMAC-SHA256 with their own key id)
 *    and may do so offline. On sync the desk verifies the signature, the key's role,
 *    the date window and key revocation, then appends the entry to a hash chain.
 *    Retries are idempotent and entries made against an older head are accepted but
 *    marked `rebased`; nothing is silently dropped or overwritten.
 *  - The public view shows asset type, ward, last inspection date and outcome, safety
 *    status, warranty state and next due date. It never shows staff ids, key ids or
 *    free-text summaries. Offline scanners can carry a signed, expiring snapshot.
 *  - A maintenance priority score ranks assets for staff. It is a transparent rule
 *    score with an optional bounded model; it is advisory and never changes an
 *    asset's recorded safety status, which only a signed staff entry can do.
 *
 * Signatures are symmetric (a verifier needs the keys). A deployment that wants public
 * offline verification of staff records needs asymmetric signatures; that is out of
 * scope here. No storage and no network access.
 */

export const SCHEMA_VERSION = 1;
export const TAG_PREFIX = 'CHS1';

export class PassportError extends Error {
  constructor(message, code = 'invalid_input') {
    super(message);
    this.name = 'PassportError';
    this.code = code;
  }
}

/* ------------------------------------------------------------ hashing (audit) */

function primesFirst(n) {
  const out = [];
  for (let c = 2; out.length < n; c += 1) if (out.every((p) => c % p !== 0)) out.push(c);
  return out;
}
const frac32 = (x) => Math.floor((x - Math.floor(x)) * 4294967296) >>> 0;
const SHA_K = primesFirst(64).map((p) => frac32(Math.cbrt(p)));
const SHA_H0 = primesFirst(8).map((p) => frac32(Math.sqrt(p)));
const rotr = (x, n) => (x >>> n) | (x << (32 - n));

function sha256Bytes(bytes) {
  const len = bytes.length;
  const padded = new Uint8Array(((len + 9 + 63) >> 6) << 6);
  padded.set(bytes);
  padded[len] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor((len * 8) / 4294967296));
  view.setUint32(padded.length - 4, (len * 8) >>> 0);
  const h = SHA_H0.slice();
  const w = new Uint32Array(64);
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i += 1) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + SHA_K[i] + w[i]) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    [a, b, c, d, e, f, g, hh].forEach((v, i) => {
      h[i] = (h[i] + v) >>> 0;
    });
  }
  const out = new Uint8Array(32);
  const ov = new DataView(out.buffer);
  h.forEach((v, i) => ov.setUint32(i * 4, v));
  return out;
}

export const sha256Hex = (text) => [...sha256Bytes(new TextEncoder().encode(String(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}


/* ------------------------------------------------------------------- hmac */

function hmacSha256Hex(key, message) {
  const enc = new TextEncoder();
  let k = enc.encode(String(key));
  if (k.length > 64) k = sha256Bytes(k);
  const ipad = new Uint8Array(64).fill(0x36);
  const opad = new Uint8Array(64).fill(0x5c);
  k.forEach((b, i) => {
    ipad[i] ^= b;
    opad[i] ^= b;
  });
  const m = enc.encode(String(message));
  const inner = new Uint8Array(64 + m.length);
  inner.set(ipad);
  inner.set(m, 64);
  const outer = new Uint8Array(96);
  outer.set(opad);
  outer.set(sha256Bytes(inner), 64);
  return [...sha256Bytes(outer)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export { hmacSha256Hex };

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/* -------------------------------------------------------------------- dates */

const DAY_MS = 86400000;
export function parseDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const ms = Date.parse(`${s}T00:00:00Z`);
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== s) return null;
  return ms;
}
const dateOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const round6 = (x) => Math.round(x * 1e6) / 1e6;

/* --------------------------------------------------------------------- tags */

const ASSET_ID_RE = /^[a-z0-9][a-z0-9-]{2,31}$/i;
const SERIAL_RE = /^[0-9a-f]{8}$/;
const checksum = (assetId, serial) => sha256Hex(`${TAG_PREFIX}|${assetId}|${serial}`).slice(0, 6);

export function encodeTagPayload(assetId, serial) {
  if (typeof assetId !== 'string' || !ASSET_ID_RE.test(assetId)) throw new PassportError('Invalid asset id.');
  if (typeof serial !== 'string' || !SERIAL_RE.test(serial)) throw new PassportError('Invalid tag serial.');
  return `${TAG_PREFIX}:${assetId}:${serial}:${checksum(assetId, serial)}`;
}

/** Parses scanned text. Never throws: damaged or hostile input returns { ok: false, reason }. */
export function parseTagPayload(text) {
  if (typeof text !== 'string' || text.length > 100) return { ok: false, reason: 'malformed' };
  const parts = text.trim().split(':');
  if (parts.length !== 4 || parts[0] !== TAG_PREFIX) return { ok: false, reason: 'malformed' };
  const [, assetId, serial, check] = parts;
  if (!ASSET_ID_RE.test(assetId) || !SERIAL_RE.test(serial)) return { ok: false, reason: 'malformed' };
  if (!safeEqual(check, checksum(assetId, serial))) return { ok: false, reason: 'bad_checksum' };
  return { ok: true, assetId, serial };
}

/* ------------------------------------------------------------------- policy */

export const DEFAULT_POLICY = Object.freeze({
  version: 'passport-1',
  inspectionIntervalDays: Object.freeze({ default: 365 }),
  warrantyWarnDays: 60,
  snapshotTtlDays: 30,
  weights: Object.freeze({ overdue: 0.4, failures: 0.2, safety: 0.3, warranty: 0.1 }),
  ml: Object.freeze({ enabled: false, weight: 0.2 }),
});

export function validatePolicy(p) {
  const e = [];
  if (!p || typeof p !== 'object') return ['policy must be an object'];
  if (typeof p.version !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,39}$/i.test(p.version)) e.push('version must be a short identifier');
  const iv = p.inspectionIntervalDays;
  if (!iv || typeof iv !== 'object' || !Number.isInteger(iv.default) || Object.entries(iv).some(([k, v]) => !/^[a-z][a-z0-9_-]{1,31}$|^default$/.test(k) || !Number.isInteger(v) || v < 7 || v > 3650)) e.push('inspectionIntervalDays needs a default and integer days 7..3650 per type');
  if (!Number.isInteger(p.warrantyWarnDays) || p.warrantyWarnDays < 0 || p.warrantyWarnDays > 365) e.push('warrantyWarnDays must be an integer 0..365');
  if (!Number.isInteger(p.snapshotTtlDays) || p.snapshotTtlDays < 1 || p.snapshotTtlDays > 365) e.push('snapshotTtlDays must be an integer 1..365');
  const w = p.weights || {};
  const keys = ['overdue', 'failures', 'safety', 'warranty'];
  if (keys.some((k) => !Number.isFinite(w[k]) || w[k] < 0) || Math.abs(keys.reduce((s, k) => s + (w[k] || 0), 0) - 1) > 1e-9) e.push('weights must be non-negative and sum to 1');
  if (!p.ml || typeof p.ml.enabled !== 'boolean' || !Number.isFinite(p.ml.weight) || p.ml.weight < 0 || p.ml.weight > 0.5) e.push('ml must be { enabled, weight 0..0.5 }');
  return e;
}

/* ------------------------------------------------------------ entry payloads */

export const ENTRY_KINDS = Object.freeze(['inspection', 'repair', 'warranty', 'safety', 'correction']);
const OUTCOMES = Object.freeze({
  inspection: ['pass', 'fail', 'needs_repair'],
  repair: ['completed', 'partial'],
  warranty: ['registered', 'claim_filed', 'claim_settled', 'claim_rejected'],
});
export const SAFETY_STATUSES = Object.freeze(['ok', 'restricted', 'unsafe']);
const KIND_BY_ROLE = Object.freeze({
  inspector: ['inspection', 'safety', 'correction'],
  technician: ['repair', 'correction'],
  admin: ENTRY_KINDS,
});
const KEY_ID_RE = /^[a-z0-9][a-z0-9_-]{1,23}$/i;
const PAYLOAD_FIELDS = ['assetId', 'kind', 'at', 'summary', 'outcome', 'safetyStatus', 'warrantyUntil', 'corrects', 'deviceSeq', 'keyId', 'baseHash'];

/** Free text is for staff only and must not carry personal data. */
export function checkSummary(s) {
  if (typeof s !== 'string' || s.length > 200 || !/^[\x20-\x7e]*$/.test(s)) throw new PassportError('summary must be printable ASCII up to 200 characters.');
  if (/[^\s@]+@[^\s@]+\.[^\s@]+/.test(s)) throw new PassportError('summary must not contain an e-mail address.', 'personal_data');
  if (/(\+?\d[\s-]?){10,}/.test(s)) throw new PassportError('summary must not contain a phone-like number.', 'personal_data');
  return s.trim();
}

export function validateEntryPayload(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw new PassportError('Entry must be an object.');
  Object.keys(p).forEach((k) => {
    if (!PAYLOAD_FIELDS.includes(k)) throw new PassportError(`Unknown entry field "${k}".`, 'unknown_field');
  });
  if (typeof p.assetId !== 'string' || !ASSET_ID_RE.test(p.assetId)) throw new PassportError('Invalid asset id.');
  if (!ENTRY_KINDS.includes(p.kind)) throw new PassportError('Unknown entry kind.', 'invalid_kind');
  if (parseDate(p.at) === null) throw new PassportError('at must be a valid YYYY-MM-DD date.', 'invalid_date');
  if (typeof p.keyId !== 'string' || !KEY_ID_RE.test(p.keyId)) throw new PassportError('Invalid key id.');
  if (!Number.isInteger(p.deviceSeq) || p.deviceSeq < 0 || p.deviceSeq > 1e9) throw new PassportError('deviceSeq must be a non-negative integer.');
  if (p.baseHash !== null && p.baseHash !== undefined && !/^[0-9a-f]{64}$|^genesis$/.test(p.baseHash)) throw new PassportError('baseHash is invalid.');
  const out = {
    assetId: p.assetId,
    kind: p.kind,
    at: p.at,
    summary: checkSummary(p.summary === undefined ? '' : p.summary),
    outcome: p.outcome === undefined ? null : p.outcome,
    safetyStatus: p.safetyStatus === undefined ? null : p.safetyStatus,
    warrantyUntil: p.warrantyUntil === undefined ? null : p.warrantyUntil,
    corrects: p.corrects === undefined ? null : p.corrects,
    deviceSeq: p.deviceSeq,
    keyId: p.keyId,
    baseHash: p.baseHash === undefined ? null : p.baseHash,
  };
  if (OUTCOMES[out.kind]) {
    if (!OUTCOMES[out.kind].includes(out.outcome)) throw new PassportError(`outcome for ${out.kind} must be one of ${OUTCOMES[out.kind].join(', ')}.`, 'invalid_outcome');
  } else if (out.outcome !== null) throw new PassportError(`${out.kind} entries take no outcome.`, 'invalid_outcome');
  if (out.kind === 'safety' && !SAFETY_STATUSES.includes(out.safetyStatus)) throw new PassportError('safety entries need a safetyStatus.', 'invalid_safety');
  if (out.kind === 'inspection' && out.safetyStatus !== null && !SAFETY_STATUSES.includes(out.safetyStatus)) throw new PassportError('Invalid safetyStatus.', 'invalid_safety');
  if (!['safety', 'inspection'].includes(out.kind) && out.safetyStatus !== null) throw new PassportError(`${out.kind} entries take no safetyStatus.`, 'invalid_safety');
  if (out.warrantyUntil !== null && (out.kind !== 'warranty' || parseDate(out.warrantyUntil) === null)) throw new PassportError('warrantyUntil is only valid on warranty entries and must be a date.', 'invalid_date');
  if (out.kind === 'correction') {
    if (!Number.isInteger(out.corrects) || out.corrects < 1) throw new PassportError('correction entries need the sequence number they correct.', 'invalid_correction');
    if (out.summary.length < 5) throw new PassportError('correction entries need a summary.', 'invalid_correction');
  } else if (out.corrects !== null) throw new PassportError('Only correction entries may set corrects.', 'invalid_correction');
  return out;
}

/** What a staff device runs, online or offline. Returns the signed entry to store and send later. */
export function signEntry(secret, payload) {
  if (typeof secret !== 'string' || secret.length < 16) throw new PassportError('A signing key of at least 16 characters is required.', 'invalid_config');
  const clean = validateEntryPayload(payload);
  return { payload: clean, signature: hmacSha256Hex(secret, canonicalJson(clean)) };
}

/* ----------------------------------------------------------------- snapshot */

export function verifySnapshot(snapshot, key, nowMs) {
  if (!snapshot || typeof snapshot !== 'object' || !snapshot.body || typeof snapshot.signature !== 'string') return { valid: false, stale: false, reason: 'malformed' };
  if (!safeEqual(hmacSha256Hex(key, canonicalJson(snapshot.body)), snapshot.signature)) return { valid: false, stale: false, reason: 'bad_signature' };
  const stale = Date.parse(snapshot.body.expiresAt) <= nowMs;
  return { valid: true, stale, reason: stale ? 'expired' : 'ok', asOf: snapshot.body.generatedAt };
}

/* ------------------------------------------------------------ priority score */

export function maintenancePriority(asset, entries, policy, todayMs, model, stats = { modelFailures: 0 }) {
  const interval = policy.inspectionIntervalDays[asset.type] || policy.inspectionIntervalDays.default;
  const inspections = entries.filter((e) => e.payload.kind === 'inspection');
  const last = inspections.length ? Math.max(...inspections.map((e) => parseDate(e.payload.at))) : null;
  const sinceMs = last === null ? parseDate(asset.installedOn) : last;
  const days = Math.max(0, Math.round((todayMs - sinceMs) / DAY_MS));
  const overdue = Math.min(1, Math.max(0, days - interval) / interval);
  const recent = inspections.slice(-5);
  const failures = recent.length ? recent.filter((e) => e.payload.outcome !== 'pass').length / recent.length : 0;
  const status = currentSafety(entries);
  const safety = status === 'unsafe' ? 1 : status === 'restricted' ? 0.6 : 0;
  const w = warrantyState(asset, entries, todayMs);
  const warranty = w.state === 'active' && w.daysLeft <= policy.warrantyWarnDays ? 1 : 0;
  const factors = { overdue, failures, safety, warranty };
  const wt = policy.weights;
  let score = wt.overdue * overdue + wt.failures * failures + wt.safety * safety + wt.warranty * warranty;
  let mlScore = null;
  if (policy.ml.enabled && model) {
    try {
      const out = model.predict({ ...factors });
      if (!Number.isFinite(out) || out < 0 || out > 1) throw new Error('out of range');
      mlScore = out;
      score = (1 - policy.ml.weight) * score + policy.ml.weight * out;
    } catch {
      stats.modelFailures += 1;
    }
  }
  const reasons = [];
  if (last === null) reasons.push('never inspected');
  else if (days > interval) reasons.push(`last inspection ${days} days ago, interval ${interval}`);
  if (failures > 0) reasons.push('recent inspections not passed');
  if (safety > 0) reasons.push(`recorded safety status is ${status}`);
  if (warranty) reasons.push(`warranty ends in ${w.daysLeft} days`);
  return { assetId: asset.id, score: round6(score), mlScore: mlScore === null ? null : round6(mlScore), factors: Object.fromEntries(Object.entries(factors).map(([k, v]) => [k, round6(v)])), reasons: reasons.length ? reasons : ['no maintenance concern recorded'], intervalDays: interval, advisory: true };
}

function currentSafety(entries) {
  const corrected = new Set(entries.filter((e) => e.payload.kind === 'correction').map((e) => e.payload.corrects));
  let status = 'unknown';
  entries.forEach((e) => {
    if (corrected.has(e.serverSeq)) return;
    if (e.payload.safetyStatus) status = e.payload.safetyStatus;
  });
  return status;
}

function warrantyState(asset, entries, todayMs) {
  let until = asset.warrantyUntil || null;
  const corrected = new Set(entries.filter((e) => e.payload.kind === 'correction').map((e) => e.payload.corrects));
  entries.forEach((e) => {
    if (e.payload.warrantyUntil && !corrected.has(e.serverSeq)) until = e.payload.warrantyUntil;
  });
  if (!until) return { state: 'none', until: null, daysLeft: null };
  const left = Math.round((parseDate(until) - todayMs) / DAY_MS);
  return { state: left >= 0 ? 'active' : 'expired', until, daysLeft: left };
}

/* --------------------------------------------------------------------- desk */

const ROLE_PERMISSIONS = Object.freeze({
  admin: ['asset:register', 'tag:replace', 'key:manage', 'policy:write', 'policy:activate', 'entries:sync', 'passport:read', 'audit:read', 'dispute:resolve', 'dispute:file', 'rank:read'],
  inspector: ['entries:sync', 'passport:read', 'dispute:file', 'rank:read'],
  technician: ['entries:sync', 'passport:read', 'dispute:file'],
  auditor: ['audit:read', 'passport:read'],
});
export const can = (role, permission) => Boolean(ROLE_PERMISSIONS[role] && ROLE_PERMISSIONS[role].includes(permission));
const MIN_REASON = 10;
const ASSET_TYPE_RE = /^[a-z][a-z0-9_-]{1,31}$/;
const WARD_RE = /^[a-z0-9][a-z0-9_-]{0,23}$/i;
const ASSET_FIELDS = ['id', 'type', 'ward', 'installedOn', 'warrantyUntil'];
const FORBIDDEN_RE = /(name|phone|mobile|e-?mail|address|owner|contact|donor|photo|aadhaar|aadhar)/i;
const PUBLIC_ADVICE = 'Follow on-site signs. Report concerns to the municipal office.';

export function createPassportDesk(options = {}) {
  const now = options.now || (() => Date.now());
  const tagSalt = options.tagSalt || 'synthetic-tag-salt';
  const snapshotKey = options.snapshotKey || 'synthetic-snapshot-key-not-for-production';
  if (typeof tagSalt !== 'string' || tagSalt.length < 8) throw new PassportError('tagSalt must be at least 8 characters.', 'invalid_config');
  if (typeof snapshotKey !== 'string' || snapshotKey.length < 16) throw new PassportError('snapshotKey must be at least 16 characters.', 'invalid_config');
  const model = options.model || null;
  const staffKeys = new Map();
  const policies = new Map();
  const active = [];
  const assets = new Map(); // id -> record
  const audit = [];
  const disputes = new Map();
  let seq = 0;

  const activePolicy = () => (active.length ? policies.get(active[active.length - 1]) : DEFAULT_POLICY);
  const todayMs = () => parseDate(dateOf(now()));

  function log(actor, action, subject, detail = {}) {
    seq += 1;
    const prev = audit.length ? audit[audit.length - 1].hash : 'genesis';
    const body = { seq, at: new Date(now()).toISOString(), actorId: actor.id, actorRole: actor.role, action, subject: subject || null, detail };
    audit.push({ ...body, prev, hash: sha256Hex(`${prev}|${canonicalJson(body)}`) });
  }
  const need = (actor, permission) => {
    if (!actor || typeof actor.id !== 'string' || !can(actor.role, permission)) throw new PassportError(`Role is not allowed to perform ${permission}.`, 'forbidden');
  };
  const reasonOf = (reason) => {
    if (typeof reason !== 'string' || reason.trim().length < MIN_REASON || reason.length > 500) throw new PassportError(`A reason of ${MIN_REASON} to 500 characters is required.`, 'reason_required');
    return reason.trim();
  };
  const rec = (id) => {
    const r = assets.get(id);
    if (!r) throw new PassportError('Unknown asset.', 'unknown_asset');
    return r;
  };
  const head = (r) => (r.entries.length ? r.entries[r.entries.length - 1].hash : 'genesis');
  const serialFor = (id, n) => sha256Hex(`${tagSalt}|${id}|${n}`).slice(0, 8);

  function publicViewOf(r) {
    const policy = activePolicy();
    const inspections = r.entries.filter((e) => e.payload.kind === 'inspection');
    const last = inspections.length ? inspections.reduce((a, b) => (parseDate(b.payload.at) >= parseDate(a.payload.at) ? b : a)) : null;
    const interval = policy.inspectionIntervalDays[r.asset.type] || policy.inspectionIntervalDays.default;
    const w = warrantyState(r.asset, r.entries, todayMs());
    const base = last ? parseDate(last.payload.at) : parseDate(r.asset.installedOn);
    return {
      assetId: r.asset.id,
      type: r.asset.type,
      ward: r.asset.ward,
      lastInspection: last ? { date: last.payload.at, outcome: last.payload.outcome } : null,
      safetyStatus: currentSafety(r.entries),
      warranty: { state: w.state, until: w.until },
      nextInspectionDue: dateOf(base + interval * DAY_MS),
      recordCount: r.entries.length,
      asOf: dateOf(now()),
      advice: PUBLIC_ADVICE,
    };
  }

  function revokedAt(keyId) {
    const k = staffKeys.get(keyId);
    return k && k.revokedFrom ? k.revokedFrom : null;
  }

  return {
    /* configuration */
    addStaffKey(actor, keyId, secret, role, reason) {
      need(actor, 'key:manage');
      const why = reasonOf(reason);
      if (!KEY_ID_RE.test(keyId) || staffKeys.has(keyId)) throw new PassportError('Key id is invalid or already used.', 'invalid_key');
      if (typeof secret !== 'string' || secret.length < 16) throw new PassportError('Key must be at least 16 characters.', 'invalid_key');
      if (!KIND_BY_ROLE[role]) throw new PassportError('Unknown staff key role.', 'invalid_key');
      staffKeys.set(keyId, { secret, role, revokedFrom: null });
      log(actor, 'key.add', keyId, { role, reason: why });
    },
    revokeStaffKey(actor, keyId, effectiveDate, reason) {
      need(actor, 'key:manage');
      const why = reasonOf(reason);
      const k = staffKeys.get(keyId);
      if (!k) throw new PassportError('Unknown key.', 'unknown_key');
      if (parseDate(effectiveDate) === null) throw new PassportError('effectiveDate must be YYYY-MM-DD.', 'invalid_date');
      k.revokedFrom = effectiveDate;
      log(actor, 'key.revoke', keyId, { effectiveDate, reason: why });
    },
    registerPolicy(actor, policy, reason) {
      need(actor, 'policy:write');
      const why = reasonOf(reason);
      const problems = validatePolicy(policy);
      if (problems.length) throw new PassportError(`Invalid policy: ${problems.join('; ')}`, 'invalid_policy');
      if (policies.has(policy.version)) throw new PassportError('Policy version already exists; versions are immutable.', 'version_exists');
      policies.set(policy.version, JSON.parse(JSON.stringify(policy)));
      log(actor, 'policy.register', policy.version, { reason: why });
    },
    activatePolicy(actor, version, reason) {
      need(actor, 'policy:activate');
      const why = reasonOf(reason);
      if (!policies.has(version)) throw new PassportError('Unknown policy version.', 'unknown_version');
      active.push(version);
      log(actor, 'policy.activate', version, { reason: why });
    },
    rollbackPolicy(actor, reason) {
      need(actor, 'policy:activate');
      const why = reasonOf(reason);
      if (!active.length) throw new PassportError('Nothing to roll back.', 'nothing_to_rollback');
      const from = active.pop();
      log(actor, 'policy.rollback', from, { reason: why });
      return activePolicy().version;
    },
    activePolicyVersion: () => activePolicy().version,

    /* assets and tags */
    registerAsset(actor, a) {
      need(actor, 'asset:register');
      if (!a || typeof a !== 'object') throw new PassportError('Asset must be an object.');
      Object.keys(a).forEach((k) => {
        if (ASSET_FIELDS.includes(k)) return;
        if (FORBIDDEN_RE.test(k)) throw new PassportError(`Asset must not contain "${k}" (data minimisation).`, 'forbidden_field');
        throw new PassportError(`Unknown asset field "${k}".`, 'unknown_field');
      });
      if (typeof a.id !== 'string' || !ASSET_ID_RE.test(a.id)) throw new PassportError('Invalid asset id.');
      if (assets.has(a.id)) throw new PassportError('Asset already registered.', 'duplicate_id');
      if (typeof a.type !== 'string' || !ASSET_TYPE_RE.test(a.type)) throw new PassportError('Invalid asset type.');
      if (typeof a.ward !== 'string' || !WARD_RE.test(a.ward)) throw new PassportError('Invalid ward.');
      if (parseDate(a.installedOn) === null) throw new PassportError('installedOn must be YYYY-MM-DD.', 'invalid_date');
      if (a.warrantyUntil !== undefined && a.warrantyUntil !== null && parseDate(a.warrantyUntil) === null) throw new PassportError('warrantyUntil must be YYYY-MM-DD.', 'invalid_date');
      const asset = { id: a.id, type: a.type, ward: a.ward, installedOn: a.installedOn, warrantyUntil: a.warrantyUntil || null };
      const serial = serialFor(a.id, 0);
      assets.set(a.id, { asset, serials: [serial], current: serial, entries: [], seen: new Set() });
      log(actor, 'asset.register', a.id, { type: a.type, ward: a.ward });
      return { assetId: a.id, tag: encodeTagPayload(a.id, serial) };
    },
    replaceTag(actor, assetId, reason) {
      need(actor, 'tag:replace');
      const why = reasonOf(reason);
      const r = rec(assetId);
      const serial = serialFor(assetId, r.serials.length);
      r.serials.push(serial);
      r.current = serial;
      log(actor, 'tag.replace', assetId, { reason: why, generation: r.serials.length });
      return encodeTagPayload(assetId, serial);
    },
    /** Public scan. Unknown, damaged and retired tags all get a neutral answer. */
    scan(text) {
      const p = parseTagPayload(text);
      if (!p.ok) return { found: false, reason: p.reason };
      const r = assets.get(p.assetId);
      if (!r) return { found: false, reason: 'not_found' };
      if (p.serial !== r.current) return { found: false, reason: 'tag_retired' };
      return { found: true, view: publicViewOf(r) };
    },
    snapshot(assetId) {
      const r = rec(assetId);
      const policy = activePolicy();
      const body = { v: SCHEMA_VERSION, view: publicViewOf(r), headHash: head(r), generatedAt: new Date(now()).toISOString(), expiresAt: new Date(now() + policy.snapshotTtlDays * DAY_MS).toISOString() };
      return { body, signature: hmacSha256Hex(snapshotKey, canonicalJson(body)) };
    },

    /* signed entries */
    syncEntries(actor, signedEntries) {
      need(actor, 'entries:sync');
      if (!Array.isArray(signedEntries) || signedEntries.length > 500) throw new PassportError('entries must be a list of up to 500.');
      const results = signedEntries.map((se) => {
        const reject = (reason) => ({ status: 'rejected', reason });
        let payload;
        try {
          payload = validateEntryPayload(se && se.payload);
        } catch (e) {
          return reject(e.code || 'invalid');
        }
        const key = staffKeys.get(payload.keyId);
        if (!key) return reject('unknown_key');
        if (typeof se.signature !== 'string' || !safeEqual(hmacSha256Hex(key.secret, canonicalJson(payload)), se.signature)) return reject('bad_signature');
        const r = assets.get(payload.assetId);
        if (!r) return reject('unknown_asset');
        if (!KIND_BY_ROLE[key.role].includes(payload.kind)) return reject('kind_not_permitted');
        const dedupe = `${payload.keyId}|${payload.deviceSeq}`;
        if (r.seen.has(dedupe)) return { status: 'duplicate', reason: 'already_recorded' };
        const at = parseDate(payload.at);
        if (at < parseDate(r.asset.installedOn)) return reject('before_installation');
        if (at > todayMs() + DAY_MS) return reject('future_date');
        const rv = revokedAt(payload.keyId);
        if (rv && payload.at >= rv) return reject('key_revoked');
        if (payload.kind === 'correction') {
          const target = r.entries.find((e) => e.serverSeq === payload.corrects);
          if (!target || target.payload.kind === 'correction') return reject('invalid_correction_target');
        }
        const rebased = payload.baseHash !== null && payload.baseHash !== head(r);
        const body = { serverSeq: r.entries.length + 1, payload, signature: se.signature, receivedAt: new Date(now()).toISOString(), rebased };
        const prev = head(r);
        const entry = { ...body, prev, hash: sha256Hex(`${prev}|${canonicalJson(body)}`) };
        r.entries.push(entry);
        r.seen.add(dedupe);
        log(actor, 'entry.accept', payload.assetId, { kind: payload.kind, serverSeq: entry.serverSeq, keyId: payload.keyId, rebased });
        return { status: 'accepted', serverSeq: entry.serverSeq, rebased };
      });
      const rejected = results.filter((x) => x.status === 'rejected').length;
      if (rejected) log(actor, 'entry.reject', null, { count: rejected, reasons: [...new Set(results.filter((x) => x.status === 'rejected').map((x) => x.reason))].sort() });
      return results;
    },
    headHash: (assetId) => head(rec(assetId)),
    /** Staff view: full entries. Marks entries signed by a key revoked from that date. */
    passport(actor, assetId) {
      need(actor, 'passport:read');
      const r = rec(assetId);
      return {
        asset: { ...r.asset },
        headHash: head(r),
        entries: r.entries.map((e) => {
          const rv = revokedAt(e.payload.keyId);
          const d = [...disputes.values()].filter((x) => x.assetId === assetId && x.serverSeq === e.serverSeq);
          return { ...JSON.parse(JSON.stringify(e)), trustworthy: !(rv && e.payload.at >= rv), disputes: d.map((x) => ({ id: x.id, status: x.status })) };
        }),
      };
    },
    /** Re-verifies every hash link and signature. */
    verifyPassport(assetId) {
      const r = rec(assetId);
      let prev = 'genesis';
      const flagged = [];
      for (const e of r.entries) {
        const { prev: p, hash, ...body } = e;
        if (p !== prev || sha256Hex(`${prev}|${canonicalJson(body)}`) !== hash) return { ok: false, brokenAt: e.serverSeq, reason: 'chain', flagged };
        const key = staffKeys.get(e.payload.keyId);
        if (!key || !safeEqual(hmacSha256Hex(key.secret, canonicalJson(e.payload)), e.signature)) return { ok: false, brokenAt: e.serverSeq, reason: 'signature', flagged };
        const rv = revokedAt(e.payload.keyId);
        if (rv && e.payload.at >= rv) flagged.push(e.serverSeq);
        prev = hash;
      }
      return { ok: true, brokenAt: null, reason: null, flagged };
    },
    disputeEntry(actor, assetId, serverSeq, reason) {
      need(actor, 'dispute:file');
      const why = reasonOf(reason);
      const r = rec(assetId);
      if (!r.entries.some((e) => e.serverSeq === serverSeq)) throw new PassportError('Unknown entry.', 'unknown_entry');
      const id = `dsp_${sha256Hex(`${assetId}|${serverSeq}|${seq}`).slice(0, 10)}`;
      disputes.set(id, { id, assetId, serverSeq, status: 'open' });
      log(actor, 'dispute.file', assetId, { disputeId: id, serverSeq, reason: why });
      return id;
    },
    resolveDispute(actor, id, outcome, reason) {
      need(actor, 'dispute:resolve');
      const why = reasonOf(reason);
      const d = disputes.get(id);
      if (!d || d.status !== 'open') throw new PassportError('Dispute is not open.', 'invalid_dispute');
      if (!['upheld', 'dismissed'].includes(outcome)) throw new PassportError('Outcome must be upheld or dismissed.', 'invalid_outcome');
      d.status = outcome;
      log(actor, 'dispute.resolve', d.assetId, { disputeId: id, outcome, reason: why });
    },

    /* advisory ranking */
    rankMaintenance(actor, limit = 20) {
      need(actor, 'rank:read');
      if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw new PassportError('limit must be 1..1000.');
      const stats = { modelFailures: 0 };
      const rows = [...assets.values()].map((r) => maintenancePriority(r.asset, r.entries, activePolicy(), todayMs(), model, stats));
      rows.sort((a, b) => b.score - a.score || (a.assetId < b.assetId ? -1 : 1));
      log(actor, 'rank.run', null, { assets: rows.length, modelFailures: stats.modelFailures, policyVersion: activePolicy().version });
      return { advisory: true, policyVersion: activePolicy().version, modelFailures: stats.modelFailures, items: rows.slice(0, limit) };
    },

    /* audit */
    exportAudit(actor) {
      need(actor, 'audit:read');
      return audit.map((e) => JSON.parse(JSON.stringify(e)));
    },
    exportAggregate(actor, k = 5) {
      need(actor, 'audit:read');
      if (!Number.isInteger(k) || k < 2) throw new PassportError('k must be an integer of at least 2.', 'invalid_k');
      const counts = new Map();
      audit.forEach((e) => counts.set(e.action, (counts.get(e.action) || 0) + 1));
      return [...counts.entries()].sort().map(([action, n]) => ({ action, count: n >= k ? n : null, suppressed: n < k }));
    },
    verifyAuditChain(entries = audit) {
      let prev = 'genesis';
      for (const e of entries) {
        const { prev: p, hash, ...body } = e;
        if (p !== prev || sha256Hex(`${prev}|${canonicalJson(body)}`) !== hash) return { ok: false, brokenAt: e.seq };
        prev = hash;
      }
      return { ok: true, brokenAt: null };
    },
    assetCount: () => assets.size,
  };
}

/**
 * Secure evidence vault: per-case keys, expiring reviewer grants, access log, deletion
 * workflow and redacted public derivatives (#2830).
 *
 * A dependency-free core on top of the standard Web Crypto API (AES-256-GCM). It has no
 * UI, network or storage; objects live in memory so the rules can be tested and later
 * wired to a real store. The clock and the random source are injectable.
 *
 *  - Each case gets its own random 256-bit data key. The data key is stored only wrapped
 *    (AES-GCM) under a key-encryption key (KEK) that the caller supplies. Key versions
 *    allow rotation: rotating re-encrypts every object and destroys the old wrapped key.
 *  - Evidence bytes and the original file name are encrypted together. Plaintext metadata
 *    is only id, case id, mime type, size, timestamps and state.
 *  - AAD binds each ciphertext to (case id, evidence id, key version), so moving a blob to
 *    another case or id fails authentication.
 *  - A reviewer can read only through a grant: created by the evidence owner, with a
 *    purpose, a bounded lifetime, a read budget and a scope. Grants can be revoked.
 *  - Every access, denial and state change appends a SHA-256 hash-chained log event.
 *  - Deletion is a workflow: owner request, grace period, then crypto-shred (ciphertext
 *    removed). A legal hold from a custodian blocks it. Retention expiry uses the same path.
 *  - Public derivatives (redacted copies) need a different person to approve than the one
 *    who drafted them, and only approved ones are publicly readable.
 *
 * Honest limits: the KEK is held by the caller; this module does not manage it, back it
 * up, or protect memory. Client-side means the caller runs this in the client with the
 * owner's key material; if a server runs it with the KEK, the server can read evidence.
 */

export const SCHEMA_VERSION = 1;

export const DEFAULT_CONFIG = Object.freeze({
  maxBytes: 5 * 1024 * 1024,
  maxObjectsPerCase: 50,
  maxObjectsPerKeyVersion: 100000,
  maxGrantTtlMs: 72 * 3600 * 1000,
  maxGrantReads: 10,
  deletionGraceMs: 7 * 24 * 3600 * 1000,
  retentionDays: 365,
  maxDerivativeBytes: 5 * 1024 * 1024,
});

export const ALLOWED_MIME = Object.freeze(['image/png', 'image/jpeg', 'application/pdf', 'text/plain']);
export const GRANT_PURPOSES = Object.freeze(['case_review', 'appeal', 'legal_request']);
export const GRANT_SCOPES = Object.freeze(['view']);

const PERMISSIONS = {
  citizen: ['put', 'grant', 'revoke', 'request_deletion', 'cancel_deletion', 'read_own', 'view_log_own'],
  reviewer: ['read_granted', 'draft_derivative'],
  supervisor: ['break_glass', 'approve_derivative', 'draft_derivative'],
  custodian: ['rotate_key', 'execute_deletion', 'legal_hold', 'sweep'],
  auditor: ['view_log_any'],
};

export function can(actor, permission) {
  return Boolean(
    actor &&
      typeof actor.role === 'string' &&
      Object.hasOwn(PERMISSIONS, actor.role) &&
      PERMISSIONS[actor.role].includes(permission),
  );
}

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{5,63}$/;
const fail = (error, detail) => ({ ok: false, error, ...(detail !== undefined ? { detail } : {}) });

/* ---------------------------------------------------------------- hashing */

const K = new Uint32Array(64);
{
  const primes = [];
  for (let n = 2; primes.length < 64; n += 1) if (primes.every((p) => n % p)) primes.push(n);
  primes.forEach((p, i) => {
    K[i] = Math.floor((Math.cbrt(p) % 1) * 0x100000000);
  });
}

/** SHA-256 of a string or Uint8Array as lower-case hex. Sync, no dependencies. */
export function sha256Hex(input) {
  const bytes = typeof input === 'string' ? [...new TextEncoder().encode(input)] : [...input];
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  for (const v of [Math.floor(bitLen / 0x100000000), bitLen >>> 0]) {
    bytes.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
  }
  const h = new Uint32Array(8);
  [2, 3, 5, 7, 11, 13, 17, 19].forEach((p, i) => {
    h[i] = Math.floor((Math.sqrt(p) % 1) * 0x100000000);
  });
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < bytes.length; off += 64) {
    for (let i = 0; i < 16; i += 1) {
      const j = off + i * 4;
      w[i] = (bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3];
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i += 1) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
  }
  return [...h].map((x) => x.toString(16).padStart(8, '0')).join('');
}

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  return `{${Object.keys(value)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`)
    .join(',')}}`;
}

const GENESIS = '0'.repeat(64);

export function hashLogEvent(event, prevHash) {
  const body = { ...event };
  delete body.hash;
  return sha256Hex(`${prevHash}|${canonicalJson(body)}`);
}

export function verifyLogChain(events) {
  let prev = GENESIS;
  for (let i = 0; i < events.length; i += 1) {
    const e = events[i];
    if (e.prevHash !== prev || e.seq !== i + 1 || e.hash !== hashLogEvent(e, prev)) return { ok: false, brokenAt: i + 1 };
    prev = e.hash;
  }
  return { ok: true, brokenAt: null };
}

/* ------------------------------------------------------- file validation */

const startsWith = (b, sig) => sig.every((x, i) => b[i] === x);

/** Detect a mime type from content for the allowed set, or null. */
export function sniffMime(bytes) {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf';
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    // eslint-disable-next-line no-control-regex
    if (!/[\u0000-\u0008\u000e-\u001f]/.test(text)) return 'text/plain';
  } catch {
    /* not utf-8 */
  }
  return null;
}

const EXT = { 'image/png': ['png'], 'image/jpeg': ['jpg', 'jpeg'], 'application/pdf': ['pdf'], 'text/plain': ['txt'] };

/** Safe display name: no path parts, no control characters, extension must match the type. */
export function sanitizeFileName(name, mime) {
  const base = String(name ?? '')
    .split(/[\\/]/)
    .pop()
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 100);
  const ext = base.includes('.') ? base.split('.').pop().toLowerCase() : '';
  if (!base || !EXT[mime]?.includes(ext)) return null;
  return base;
}

const PII_TEXT = [
  [/[^\s@,;]+@[^\s@,;]+\.[A-Za-z]{2,}/g, '[email]'],
  [/\b\d{4}\s?\d{4}\s?\d{4}\b/g, '[id]'],
  [/(?:\+?\d[\s().-]*){10,}/g, '[number]'],
];

/** Mask email, phone and long id shapes in text. A helper for drafting text derivatives. */
export function redactText(text, extraTerms = []) {
  let out = String(text ?? '');
  for (const [re, mask] of PII_TEXT) out = out.replace(re, mask);
  for (const term of extraTerms) {
    if (typeof term === 'string' && term.trim().length >= 2) {
      out = out.split(term).join('[redacted]');
    }
  }
  return out;
}

/* ----------------------------------------------------------------- vault */

const subtle = () => globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();

const defaultRandom = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

const aadFor = (caseId, evidenceId, keyVersion) => enc.encode(`vault|${SCHEMA_VERSION}|${caseId}|${evidenceId}|${keyVersion}`);

async function importAes(raw, usages) {
  return subtle().importKey('raw', raw, 'AES-GCM', false, usages);
}

async function seal(rawKey, iv, aad, plain) {
  const key = await importAes(rawKey, ['encrypt']);
  return new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, plain));
}

async function open(rawKey, iv, aad, cipher) {
  const key = await importAes(rawKey, ['decrypt']);
  return new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, cipher));
}

function pack(name, bytes) {
  const header = enc.encode(JSON.stringify({ name }));
  const out = new Uint8Array(4 + header.length + bytes.length);
  new DataView(out.buffer).setUint32(0, header.length);
  out.set(header, 4);
  out.set(bytes, 4 + header.length);
  return out;
}

function unpack(plain) {
  const len = new DataView(plain.buffer, plain.byteOffset, plain.byteLength).getUint32(0);
  const header = JSON.parse(dec.decode(plain.subarray(4, 4 + len)));
  return { name: header.name, bytes: plain.slice(4 + len) };
}

/**
 * options: { kek: Uint8Array(32), now, randomBytes, config, onEvent }
 * The KEK stays inside this closure.
 */
export function createEvidenceVault(options = {}) {
  if (!(options.kek instanceof Uint8Array) || options.kek.length !== 32) {
    throw new TypeError('kek must be a 32-byte Uint8Array');
  }
  const kek = Uint8Array.from(options.kek);
  const config = { ...DEFAULT_CONFIG, ...(options.config || {}) };
  const now = options.now || (() => Date.now());
  const random = options.randomBytes || defaultRandom;
  const cases = new Map();
  const objects = new Map();
  const grants = new Map();
  const derivatives = new Map();
  const log = [];
  const metrics = { stored: 0, reads: 0, denied: 0, grants: 0, revoked: 0, deleted: 0, integrityFailures: 0, breakGlass: 0 };
  let counter = 0;

  const nextId = (p) => {
    counter += 1;
    return `${p}_${sha256Hex(`${p}|${counter}|${now()}`).slice(0, 14)}`;
  };
  const ref = (actor) => (actor?.id ? sha256Hex(`actor|${actor.id}`).slice(0, 12) : null);

  const emit = (type, actor, targetId, data = {}) => {
    const prevHash = log.length ? log[log.length - 1].hash : GENESIS;
    const e = {
      seq: log.length + 1, schema: SCHEMA_VERSION, at: now(), type,
      actorRole: actor?.role || 'unknown', actorRef: ref(actor), targetId, data, prevHash,
    };
    e.hash = hashLogEvent(e, prevHash);
    log.push(e);
    if (typeof options.onEvent === 'function') {
      try {
        options.onEvent({ type, at: e.at, role: e.actorRole });
      } catch {
        /* observers must not break the vault */
      }
    }
  };

  const deny = (actor, action, targetId, error = 'forbidden') => {
    metrics.denied += 1;
    emit('access_denied', actor, targetId, { action, error });
    return fail(error);
  };

  const isOwner = (actor, c) => actor?.role === 'citizen' && typeof actor.subjectRef === 'string' && actor.subjectRef === c.ownerRef;

  async function wrapKey(caseId, version, rawKey) {
    const iv = random(12);
    const ct = await seal(kek, iv, enc.encode(`kek|${caseId}|${version}`), rawKey);
    return { iv, ct };
  }

  async function unwrapKey(caseId, version) {
    const c = cases.get(caseId);
    const w = c?.keys.get(version);
    if (!w) throw new Error('key_unavailable');
    return open(kek, w.iv, enc.encode(`kek|${caseId}|${version}`), w.ct);
  }

  const meta = (o) => ({
    id: o.id, caseId: o.caseId, mime: o.mime, size: o.size, createdAt: o.createdAt,
    keyVersion: o.keyVersion, state: o.state, deleteAt: o.deleteAt ?? null, hold: Boolean(o.hold),
    retentionUntil: o.retentionUntil,
  });

  /** Store a new evidence file. Only the owner of the case can add to it. */
  async function put(actor, caseId, file) {
    if (!can(actor, 'put') || typeof actor.subjectRef !== 'string') return deny(actor, 'put', caseId ?? null);
    if (typeof caseId !== 'string' || !ID_RE.test(caseId)) return fail('invalid_case_id');
    if (!file || !(file.bytes instanceof Uint8Array) || file.bytes.length === 0) return fail('invalid_file');
    if (file.bytes.length > config.maxBytes) return fail('file_too_large');
    const sniffed = sniffMime(file.bytes);
    if (!sniffed || !ALLOWED_MIME.includes(sniffed)) return fail('unsupported_type');
    if (file.mimeType !== sniffed) return fail('type_mismatch');
    const name = sanitizeFileName(file.name, sniffed);
    if (!name) return fail('invalid_file_name');
    let c = cases.get(caseId);
    if (c && c.ownerRef !== actor.subjectRef) return deny(actor, 'put', caseId);
    if (c && c.objectCount >= config.maxObjectsPerCase) return fail('case_full');
    if (!c) {
      c = { id: caseId, ownerRef: actor.subjectRef, keys: new Map(), currentVersion: 0, objectCount: 0, versionUses: 0 };
      cases.set(caseId, c);
    }
    if (c.currentVersion === 0 || c.versionUses >= config.maxObjectsPerKeyVersion) {
      if (c.currentVersion !== 0) return fail('key_exhausted');
      c.currentVersion = 1;
      c.keys.set(1, await wrapKey(caseId, 1, random(32)));
      emit('case_key_created', actor, caseId, { version: 1 });
    }
    const id = nextId('ev');
    const iv = random(12);
    const raw = await unwrapKey(caseId, c.currentVersion);
    const ct = await seal(raw, iv, aadFor(caseId, id, c.currentVersion), pack(name, file.bytes));
    const at = now();
    objects.set(id, {
      id, caseId, mime: sniffed, size: file.bytes.length, createdAt: at, keyVersion: c.currentVersion,
      iv, ct, ctHash: sha256Hex(ct), state: 'active', retentionUntil: at + config.retentionDays * 86400000,
    });
    c.objectCount += 1;
    c.versionUses += 1;
    metrics.stored += 1;
    emit('evidence_stored', actor, id, { caseId, size: file.bytes.length, mime: sniffed });
    return { ok: true, evidence: meta(objects.get(id)) };
  }

  /** Owner grants a reviewer time-limited access to one evidence item. */
  function grantAccess(actor, evidenceId, { granteeId, purpose, ttlMs, maxReads = 3, scope = 'view' } = {}) {
    const o = objects.get(evidenceId);
    if (!can(actor, 'grant')) return deny(actor, 'grant', evidenceId ?? null);
    if (!o) return fail('not_found');
    if (!isOwner(actor, cases.get(o.caseId))) return deny(actor, 'grant', evidenceId);
    if (o.state !== 'active') return fail('not_active');
    if (typeof granteeId !== 'string' || !ID_RE.test(granteeId)) return fail('invalid_grantee');
    if (!GRANT_PURPOSES.includes(purpose)) return fail('invalid_purpose');
    if (!GRANT_SCOPES.includes(scope)) return fail('invalid_scope');
    if (!Number.isInteger(ttlMs) || ttlMs <= 0 || ttlMs > config.maxGrantTtlMs) return fail('invalid_ttl');
    if (!Number.isInteger(maxReads) || maxReads < 1 || maxReads > config.maxGrantReads) return fail('invalid_max_reads');
    const id = nextId('gr');
    const at = now();
    grants.set(id, {
      id, evidenceId, granteeId, purpose, scope, createdAt: at, expiresAt: at + ttlMs,
      readsLeft: maxReads, revoked: false,
    });
    metrics.grants += 1;
    emit('grant_created', actor, id, { evidenceId, purpose, expiresAt: at + ttlMs, maxReads, granteeRef: sha256Hex(`actor|${granteeId}`).slice(0, 12) });
    return { ok: true, grantId: id, expiresAt: at + ttlMs };
  }

  function revokeGrant(actor, grantId) {
    const g = grants.get(grantId);
    if (!can(actor, 'revoke')) return deny(actor, 'revoke', grantId ?? null);
    if (!g) return fail('not_found');
    const o = objects.get(g.evidenceId);
    if (!isOwner(actor, cases.get(o.caseId))) return deny(actor, 'revoke', grantId);
    if (g.revoked) return fail('already_revoked');
    g.revoked = true;
    metrics.revoked += 1;
    emit('grant_revoked', actor, grantId, { evidenceId: g.evidenceId });
    return { ok: true };
  }

  async function decryptObject(o) {
    try {
      const raw = await unwrapKey(o.caseId, o.keyVersion);
      if (sha256Hex(o.ct) !== o.ctHash) throw new Error('hash');
      return unpack(await open(raw, o.iv, aadFor(o.caseId, o.id, o.keyVersion), o.ct));
    } catch {
      metrics.integrityFailures += 1;
      emit('integrity_failure', null, o.id, { caseId: o.caseId });
      return null;
    }
  }

  /**
   * Read evidence. Owner reads directly. A reviewer needs a valid grant (right grantee,
   * not expired, not revoked, reads left, evidence still active). Each read is logged.
   */
  async function read(actor, evidenceId, { grantId } = {}) {
    const o = objects.get(evidenceId);
    if (!o) return fail('not_found');
    const c = cases.get(o.caseId);
    let via;
    if (can(actor, 'read_own') && isOwner(actor, c)) {
      via = 'owner';
    } else if (can(actor, 'read_granted')) {
      const g = grants.get(grantId);
      if (!g || g.evidenceId !== evidenceId || g.granteeId !== actor.id) return deny(actor, 'read', evidenceId, 'no_grant');
      if (g.revoked) return deny(actor, 'read', evidenceId, 'grant_revoked');
      if (now() >= g.expiresAt) return deny(actor, 'read', evidenceId, 'grant_expired');
      if (g.readsLeft < 1) return deny(actor, 'read', evidenceId, 'grant_exhausted');
      if (o.state !== 'active') return fail('not_active');
      g.readsLeft -= 1;
      via = `grant:${g.id}`;
    } else {
      return deny(actor, 'read', evidenceId);
    }
    if (o.state === 'deleted') return fail('deleted');
    if (via !== 'owner' && o.state !== 'active') return fail('not_active');
    const opened = await decryptObject(o);
    if (!opened) return fail('integrity_failure');
    metrics.reads += 1;
    emit('evidence_read', actor, evidenceId, { via: via === 'owner' ? 'owner' : 'grant', grantId: via === 'owner' ? null : grantId });
    return { ok: true, name: opened.name, mime: o.mime, bytes: opened.bytes };
  }

  /** Emergency read by a supervisor with a second supervisor named. Always logged and visible to the owner. */
  async function breakGlassRead(actor, evidenceId, { approverId, reason } = {}) {
    if (!can(actor, 'break_glass')) return deny(actor, 'break_glass', evidenceId ?? null);
    const o = objects.get(evidenceId);
    if (!o) return fail('not_found');
    if (typeof reason !== 'string' || reason.trim().length < 10) return fail('reason_required');
    if (typeof approverId !== 'string' || !approverId || approverId === actor.id) return deny(actor, 'break_glass', evidenceId, 'separation_of_duties');
    if (o.state !== 'active') return fail('not_active');
    const opened = await decryptObject(o);
    if (!opened) return fail('integrity_failure');
    metrics.breakGlass += 1;
    emit('break_glass_read', actor, evidenceId, { approverRef: sha256Hex(`actor|${approverId}`).slice(0, 12), reasonLength: reason.trim().length });
    return { ok: true, name: opened.name, mime: o.mime, bytes: opened.bytes };
  }

  /** Rotate a case key: re-encrypt every live object under a new key version. */
  async function rotateCaseKey(actor, caseId) {
    if (!can(actor, 'rotate_key')) return deny(actor, 'rotate_key', caseId ?? null);
    const c = cases.get(caseId);
    if (!c) return fail('not_found');
    const from = c.currentVersion;
    const to = from + 1;
    const rawNew = random(32);
    const wrappedNew = await wrapKey(caseId, to, rawNew);
    const staged = [];
    for (const o of objects.values()) {
      if (o.caseId !== caseId || o.state === 'deleted') continue;
      const opened = await decryptObject(o);
      if (!opened) return fail('integrity_failure', o.id);
      const iv = random(12);
      const ct = await seal(rawNew, iv, aadFor(caseId, o.id, to), pack(opened.name, opened.bytes));
      staged.push([o, iv, ct]);
    }
    // Commit only after every object was re-encrypted, so a failure leaves the old state intact.
    c.keys.set(to, wrappedNew);
    for (const [o, iv, ct] of staged) {
      o.iv = iv; o.ct = ct; o.ctHash = sha256Hex(ct); o.keyVersion = to;
    }
    c.keys.delete(from);
    c.currentVersion = to;
    c.versionUses = staged.length;
    emit('case_key_rotated', actor, caseId, { from, to, objects: staged.length });
    return { ok: true, from, to, objects: staged.length };
  }

  /* ---- deletion ---- */

  function requestDeletion(actor, evidenceId) {
    if (!can(actor, 'request_deletion')) return deny(actor, 'request_deletion', evidenceId ?? null);
    const o = objects.get(evidenceId);
    if (!o) return fail('not_found');
    if (!isOwner(actor, cases.get(o.caseId))) return deny(actor, 'request_deletion', evidenceId);
    if (o.state !== 'active') return fail('not_active');
    o.state = 'pending_deletion';
    o.deleteAt = now() + config.deletionGraceMs;
    for (const g of grants.values()) if (g.evidenceId === evidenceId) g.revoked = true;
    emit('deletion_requested', actor, evidenceId, { deleteAt: o.deleteAt, holdActive: Boolean(o.hold) });
    return { ok: true, deleteAt: o.deleteAt };
  }

  function cancelDeletion(actor, evidenceId) {
    if (!can(actor, 'cancel_deletion')) return deny(actor, 'cancel_deletion', evidenceId ?? null);
    const o = objects.get(evidenceId);
    if (!o) return fail('not_found');
    if (!isOwner(actor, cases.get(o.caseId))) return deny(actor, 'cancel_deletion', evidenceId);
    if (o.state !== 'pending_deletion') return fail('not_pending');
    o.state = 'active';
    o.deleteAt = null;
    emit('deletion_cancelled', actor, evidenceId);
    return { ok: true };
  }

  /** Custodian places or lifts a legal hold. A hold blocks deletion and retention expiry. */
  function setLegalHold(actor, evidenceId, on, reason) {
    if (!can(actor, 'legal_hold')) return deny(actor, 'legal_hold', evidenceId ?? null);
    const o = objects.get(evidenceId);
    if (!o) return fail('not_found');
    if (typeof reason !== 'string' || reason.trim().length < 5) return fail('reason_required');
    o.hold = on ? { at: now(), by: ref(actor) } : null;
    emit(on ? 'legal_hold_set' : 'legal_hold_lifted', actor, evidenceId, { reasonLength: reason.trim().length });
    return { ok: true };
  }

  function shred(o) {
    o.ct = new Uint8Array(0);
    o.iv = new Uint8Array(0);
    o.ctHash = null;
    o.state = 'deleted';
    for (const d of derivatives.values()) if (d.sourceId === o.id) d.status = 'withdrawn';
    cases.get(o.caseId).objectCount -= 1;
    metrics.deleted += 1;
  }

  /** Run due deletions and retention expiry. Held items are skipped. Returns counts. */
  function sweep(actor) {
    if (!can(actor, 'sweep') && !can(actor, 'execute_deletion')) return deny(actor, 'sweep', null);
    const t = now();
    let deleted = 0;
    let held = 0;
    for (const o of objects.values()) {
      if (o.state === 'deleted') continue;
      const due = (o.state === 'pending_deletion' && t >= o.deleteAt) || (o.state === 'active' && t >= o.retentionUntil);
      if (!due) continue;
      if (o.hold) { held += 1; continue; }
      const why = o.state === 'pending_deletion' ? 'owner_request' : 'retention_expired';
      shred(o);
      deleted += 1;
      emit('evidence_shredded', actor, o.id, { why });
    }
    // Drop the key of a case once nothing is left in it.
    for (const c of cases.values()) {
      if (c.objectCount === 0 && c.keys.size) {
        c.keys.clear();
        emit('case_key_destroyed', actor, c.id);
      }
    }
    return { ok: true, deleted, held };
  }

  /* ---- redacted public derivatives ---- */

  /** A reviewer or supervisor drafts a redacted copy. The bytes are made by the caller. */
  function draftDerivative(actor, evidenceId, { bytes, mimeType, redactionCodes } = {}) {
    if (!can(actor, 'draft_derivative')) return deny(actor, 'draft_derivative', evidenceId ?? null);
    const o = objects.get(evidenceId);
    if (!o) return fail('not_found');
    if (o.state !== 'active') return fail('not_active');
    if (!(bytes instanceof Uint8Array) || bytes.length === 0 || bytes.length > config.maxDerivativeBytes) return fail('invalid_file');
    if (sniffMime(bytes) !== mimeType || !ALLOWED_MIME.includes(mimeType)) return fail('type_mismatch');
    const codes = Array.isArray(redactionCodes) ? redactionCodes : [];
    const allowedCodes = ['face', 'name', 'address', 'phone', 'id_number', 'other'];
    if (codes.length === 0 || !codes.every((x) => allowedCodes.includes(x))) return fail('invalid_redaction_codes');
    if (mimeType === 'text/plain' && redactText(dec.decode(bytes)) !== dec.decode(bytes)) return fail('pii_remaining');
    const id = nextId('pd');
    derivatives.set(id, {
      id, sourceId: evidenceId, mime: mimeType, bytes: Uint8Array.from(bytes), hash: sha256Hex(bytes),
      redactionCodes: [...new Set(codes)].sort(), draftedBy: actor.id, approvedBy: null, ownerConsent: false, status: 'draft', createdAt: now(),
    });
    emit('derivative_drafted', actor, id, { sourceId: evidenceId, hash: sha256Hex(bytes) });
    return { ok: true, derivativeId: id };
  }

  /** The evidence owner must consent before a derivative can be approved for publication. */
  function consentDerivative(actor, derivativeId) {
    if (!can(actor, 'grant')) return deny(actor, 'consent_derivative', derivativeId ?? null);
    const d = derivatives.get(derivativeId);
    if (!d) return fail('not_found');
    if (!isOwner(actor, cases.get(objects.get(d.sourceId).caseId))) return deny(actor, 'consent_derivative', derivativeId);
    if (d.status !== 'draft') return fail('not_draft');
    d.ownerConsent = true;
    emit('derivative_consent', actor, derivativeId);
    return { ok: true };
  }

  /** A different supervisor approves, after the owner consented. */
  function approveDerivative(actor, derivativeId) {
    if (!can(actor, 'approve_derivative')) return deny(actor, 'approve_derivative', derivativeId ?? null);
    const d = derivatives.get(derivativeId);
    if (!d) return fail('not_found');
    if (d.status !== 'draft') return fail('not_draft');
    if (d.draftedBy === actor.id) return deny(actor, 'approve_derivative', derivativeId, 'separation_of_duties');
    if (!d.ownerConsent) return fail('owner_consent_required');
    d.status = 'approved';
    d.approvedBy = actor.id;
    emit('derivative_approved', actor, derivativeId, { sourceId: d.sourceId });
    return { ok: true };
  }

  /** The evidence owner can withdraw a published derivative at any time. */
  function withdrawDerivative(actor, derivativeId) {
    if (!can(actor, 'revoke')) return deny(actor, 'withdraw_derivative', derivativeId ?? null);
    const d = derivatives.get(derivativeId);
    if (!d) return fail('not_found');
    if (!isOwner(actor, cases.get(objects.get(d.sourceId).caseId))) return deny(actor, 'withdraw_derivative', derivativeId);
    d.status = 'withdrawn';
    emit('derivative_withdrawn', actor, derivativeId);
    return { ok: true };
  }

  /** Public read: only approved derivatives, with provenance and no source details. */
  function getPublicDerivative(derivativeId) {
    const d = derivatives.get(derivativeId);
    if (!d || d.status !== 'approved') return fail('not_found');
    return {
      ok: true, id: d.id, mime: d.mime, bytes: Uint8Array.from(d.bytes), hash: d.hash,
      redactionCodes: [...d.redactionCodes], redacted: true,
    };
  }

  /* ---- log and metrics ---- */

  /** Owner sees the access log of their own evidence; auditors see any. IDs are hashed. */
  function accessLog(actor, evidenceId) {
    const o = objects.get(evidenceId);
    if (!o) return fail('not_found');
    const ok = can(actor, 'view_log_any') || (can(actor, 'view_log_own') && isOwner(actor, cases.get(o.caseId)));
    if (!ok) return deny(actor, 'view_log', evidenceId);
    const grantIds = new Set([...grants.values()].filter((g) => g.evidenceId === evidenceId).map((g) => g.id));
    const rows = log.filter((e) => e.targetId === evidenceId || grantIds.has(e.targetId));
    return { ok: true, chainOk: verifyLogChain(log).ok, events: JSON.parse(JSON.stringify(rows)) };
  }

  return {
    config, put, grantAccess, revokeGrant, read, breakGlassRead, rotateCaseKey, requestDeletion, cancelDeletion,
    setLegalHold, sweep, draftDerivative, consentDerivative, approveDerivative, withdrawDerivative, getPublicDerivative, accessLog,
    getMetadata: (id) => (objects.has(id) ? meta(objects.get(id)) : null),
    /** For tests and storage adapters: the stored ciphertext record (no plaintext). */
    _exportCiphertext: (id) => {
      const o = objects.get(id);
      return o ? { iv: Uint8Array.from(o.iv), ct: Uint8Array.from(o.ct), keyVersion: o.keyVersion } : null;
    },
    /** Test hook: flips one ciphertext bit to simulate storage corruption. */
    _tamper: (id, index) => { const o = objects.get(id); if (o?.ct.length) o.ct[index % o.ct.length] ^= 1; },
    verifyLog: () => verifyLogChain(log),
    auditLog: () => JSON.parse(JSON.stringify(log)),
    getMetrics: () => ({ ...metrics }),
  };
}

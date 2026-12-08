/**
 * Tamper-evident civic document verification with an append-only transparency log (#2737).
 *
 * A pure core (plus optional WebCrypto Ed25519 helpers) for an OPTIONAL permissioned
 * registry of document fingerprints. It is not a blockchain and needs none. It stores
 * only: a document fingerprint (SHA-256 hex), the issuer id, a timestamp, an optional
 * opaque reference, and revocation or replacement records with a coded, traceable reason.
 * It never stores document contents or personal data, and it rejects fields it does not
 * know.
 *
 *  - Log: append-only Merkle tree (domain-separated SHA-256, RFC 6962 style shape, but
 *    NOT byte-compatible with RFC 6962), with inclusion proofs and consistency proofs.
 *  - Signed tree heads: signing is injected (`signer.sign`). Ed25519 helpers using
 *    WebCrypto are included. Keys live in a keyring with validity periods, rotation and
 *    compromise handling.
 *  - Independent verifier: `verifyProofBundle` needs only the document (or its hash), a
 *    proof bundle, a signed head and the public keyring. The citizen's file is hashed
 *    locally. Nothing is uploaded.
 *  - Auditor: `auditExport` replays an exported log from nothing and checks every signed
 *    head, so a log operator cannot silently rewrite history.
 *  - Fallback: every result that is not a clean "valid" carries conventional-channel
 *    guidance. "Unknown" never means "forged".
 *
 * Limits that matter: a log can still hide a revocation from a single client by serving
 * an old head. Freshness checks and independent monitors reduce this. They do not remove
 * it. See docs/document-transparency-log.md.
 *
 * No storage, network or clock access happens here. Time is passed in.
 */

export const SERVICE_VERSION = 'doc-transparency-1';
export const EXPORT_VERSION = 1;

export const REASON_CODES = Object.freeze(['issued_in_error', 'superseded', 'fraud_suspected', 'holder_request', 'court_or_legal_order', 'other']);

export const DEFAULT_CONFIG = Object.freeze({
  maxEntries: 100000,
  maxReasonText: 200,
  maxHeadAgeMs: 24 * 3600 * 1000,
  maxCheckpoints: 10000,
});

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const HASH_RE = /^[0-9a-f]{64}$/;
const HEX_RE = /^[0-9a-f]+$/;

export class TransparencyError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'TransparencyError';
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
  const msg = input instanceof Uint8Array ? input : new TextEncoder().encode(String(input));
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

/** SHA-256 of raw bytes or a string, as lower-case hex. Hash a citizen's file locally with this. */
export const fingerprint = (bytesOrText) => sha256Hex(bytesOrText);

// ---------------------------------------------------------------------------
// Entries
// ---------------------------------------------------------------------------

function toMs(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.length <= 40) {
    const t = Date.parse(v);
    if (Number.isFinite(t)) return t;
  }
  return null;
}

function cleanText(v, max) {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (t.length === 0 || t.length > max) return null;
  for (const ch of t) {
    const c = ch.codePointAt(0);
    if (c < 0x20 || (c >= 0x7f && c <= 0x9f) || (c >= 0x202a && c <= 0x202e)) return null;
  }
  return t;
}

/** Opaque references must not look like a phone or national-id number or an e-mail address. */
function opaqueRef(v) {
  return typeof v === 'string' && ID_RE.test(v) && !/^\d{10,12}$/.test(v);
}

/** Validate an entry. Returns { ok, errors[], value } and drops unknown fields. */
export function validateEntry(input, config = DEFAULT_CONFIG) {
  const errors = [];
  const e = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const allowed = {
    issue: ['type', 'docHash', 'issuer', 'issuedAt', 'docType', 'ref'],
    revoke: ['type', 'docHash', 'reasonCode', 'reasonText'],
    replace: ['type', 'docHash', 'newDocHash', 'reasonCode', 'reasonText'],
    key_rotation: ['type', 'oldKeyId', 'newKeyId', 'newPublicKey'],
  };
  if (!Object.prototype.hasOwnProperty.call(allowed, e.type)) return { ok: false, errors: ['type'], value: null };
  const extra = Object.keys(e).filter((k) => !allowed[e.type].includes(k));
  if (extra.length) errors.push(`unknown_field:${extra.slice(0, 3).join(',')}`);
  const v = { type: e.type };
  const hash = (k) => {
    if (typeof e[k] !== 'string' || !HASH_RE.test(e[k])) errors.push(k);
    else v[k] = e[k];
  };
  if (e.type === 'issue') {
    hash('docHash');
    if (typeof e.issuer !== 'string' || !ID_RE.test(e.issuer)) errors.push('issuer');
    else v.issuer = e.issuer;
    const t = toMs(e.issuedAt);
    if (t === null) errors.push('issuedAt');
    else v.issuedAt = t;
    if (e.docType !== undefined) {
      if (typeof e.docType !== 'string' || !ID_RE.test(e.docType)) errors.push('docType');
      else v.docType = e.docType;
    }
    if (e.ref !== undefined) {
      if (!opaqueRef(e.ref)) errors.push('ref');
      else v.ref = e.ref;
    }
  } else if (e.type === 'revoke' || e.type === 'replace') {
    hash('docHash');
    if (e.type === 'replace') hash('newDocHash');
    if (!REASON_CODES.includes(e.reasonCode)) errors.push('reasonCode');
    else v.reasonCode = e.reasonCode;
    const text = cleanText(e.reasonText, config.maxReasonText);
    if (text === null) errors.push('reasonText');
    else v.reasonText = text;
    if (e.type === 'replace' && e.docHash === e.newDocHash) errors.push('same_hash');
  } else {
    for (const k of ['oldKeyId', 'newKeyId']) {
      if (typeof e[k] !== 'string' || !ID_RE.test(e[k])) errors.push(k);
      else v[k] = e[k];
    }
    if (typeof e.newPublicKey !== 'string' || !HEX_RE.test(e.newPublicKey) || e.newPublicKey.length < 32 || e.newPublicKey.length > 200) errors.push('newPublicKey');
    else v.newPublicKey = e.newPublicKey;
  }
  return errors.length ? { ok: false, errors, value: null } : { ok: true, errors: [], value: v };
}

/** Canonical JSON: keys sorted, no whitespace. The leaf hash covers exactly this string. */
export function canonicalize(obj) {
  if (Array.isArray(obj)) return `[${obj.map(canonicalize).join(',')}]`;
  if (obj && typeof obj === 'object') {
    return `{${Object.keys(obj).sort().map((k) => `${JSON.stringify(k)}:${canonicalize(obj[k])}`).join(',')}}`;
  }
  return JSON.stringify(obj);
}

// ---------------------------------------------------------------------------
// Merkle tree
// ---------------------------------------------------------------------------

export const leafHash = (canonical) => sha256Hex(`leaf:${canonical}`);
export const nodeHash = (left, right) => sha256Hex(`node:${left}${right}`);
export const EMPTY_ROOT = sha256Hex('empty');

function pow2Below(n) {
  let k = 1;
  while (k * 2 < n) k *= 2;
  return k;
}

function makeTree() {
  const leaves = [];
  const cache = new Map();
  function mth(lo, hi) {
    if (hi - lo === 0) return EMPTY_ROOT;
    if (hi - lo === 1) return leaves[lo];
    const key = `${lo}:${hi}`;
    if (cache.has(key)) return cache.get(key);
    const k = pow2Below(hi - lo);
    const h = nodeHash(mth(lo, lo + k), mth(lo + k, hi));
    cache.set(key, h);
    return h;
  }
  function path(m, lo, hi) {
    if (hi - lo === 1) return [];
    const k = pow2Below(hi - lo);
    return m < k ? [...path(m, lo, lo + k), mth(lo + k, hi)] : [...path(m - k, lo + k, hi), mth(lo, lo + k)];
  }
  function sub(m, lo, hi, complete) {
    const n = hi - lo;
    if (m === n) return complete ? [] : [mth(lo, hi)];
    const k = pow2Below(n);
    return m <= k ? [...sub(m, lo, lo + k, complete), mth(lo + k, hi)] : [...sub(m - k, lo + k, hi, false), mth(lo, lo + k)];
  }
  return {
    add: (h) => leaves.push(h),
    size: () => leaves.length,
    root: (n = leaves.length) => mth(0, n),
    leaf: (i) => leaves[i],
    inclusion: (idx, size) => path(idx, 0, size),
    consistency: (m, n) => (m === n || m === 0 ? [] : sub(m, 0, n, true)),
  };
}

/** Verify an inclusion proof (RFC 9162 section 2.1.3.2 algorithm shape). */
export function verifyInclusion(leaf, index, size, proof, root) {
  if (!Number.isInteger(index) || !Number.isInteger(size) || index < 0 || index >= size || !Array.isArray(proof)) return false;
  let fn = index;
  let sn = size - 1;
  let r = leaf;
  for (const p of proof) {
    if (sn === 0) return false;
    if (fn % 2 === 1 || fn === sn) {
      r = nodeHash(p, r);
      while (fn % 2 === 0 && fn !== 0) {
        fn = Math.floor(fn / 2);
        sn = Math.floor(sn / 2);
      }
    } else {
      r = nodeHash(r, p);
    }
    fn = Math.floor(fn / 2);
    sn = Math.floor(sn / 2);
  }
  return sn === 0 && r === root;
}

/** Verify that the tree of `firstSize` is a prefix of the tree of `secondSize`. */
export function verifyConsistency(firstSize, secondSize, firstRoot, secondRoot, proof) {
  if (!Number.isInteger(firstSize) || !Number.isInteger(secondSize) || firstSize < 0 || secondSize < firstSize || !Array.isArray(proof)) return false;
  if (firstSize === secondSize) return proof.length === 0 && firstRoot === secondRoot;
  if (firstSize === 0) return proof.length === 0 && firstRoot === EMPTY_ROOT;
  const nodes = firstSize > 0 && (firstSize & (firstSize - 1)) === 0 ? [firstRoot, ...proof] : proof.slice();
  if (nodes.length === 0) return false;
  let fn = firstSize - 1;
  let sn = secondSize - 1;
  while (fn % 2 === 1) {
    fn = Math.floor(fn / 2);
    sn = Math.floor(sn / 2);
  }
  let fr = nodes[0];
  let sr = nodes[0];
  for (const c of nodes.slice(1)) {
    if (sn === 0) return false;
    if (fn % 2 === 1 || fn === sn) {
      fr = nodeHash(c, fr);
      sr = nodeHash(c, sr);
      while (fn % 2 === 0 && fn !== 0) {
        fn = Math.floor(fn / 2);
        sn = Math.floor(sn / 2);
      }
    } else {
      sr = nodeHash(sr, c);
    }
    fn = Math.floor(fn / 2);
    sn = Math.floor(sn / 2);
  }
  return fr === firstRoot && sr === secondRoot && sn === 0;
}

// ---------------------------------------------------------------------------
// Keys, signing, signed tree heads
// ---------------------------------------------------------------------------

const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (hex) => new Uint8Array((hex.match(/../g) || []).map((h) => parseInt(h, 16)));

function subtle() {
  const s = globalThis.crypto && globalThis.crypto.subtle;
  if (!s) throw new TransparencyError('no_webcrypto', 'WebCrypto is not available in this runtime');
  return s;
}

/** Generate an Ed25519 key pair. Returns { keyId, publicKeyHex, signer }. For tests and tooling. */
export async function generateEd25519Key(keyId) {
  if (typeof keyId !== 'string' || !ID_RE.test(keyId)) throw new TransparencyError('bad_key_id', 'keyId invalid');
  const pair = await subtle().generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const publicKeyHex = toHex(await subtle().exportKey('raw', pair.publicKey));
  return { keyId, publicKeyHex, signer: { keyId, sign: async (message) => toHex(await subtle().sign({ name: 'Ed25519' }, pair.privateKey, new TextEncoder().encode(message))) } };
}

/** Verify an Ed25519 signature (hex) over a string with a raw public key (hex). Never throws. */
export async function ed25519Verify(publicKeyHex, message, signatureHex) {
  try {
    if (!HEX_RE.test(publicKeyHex) || !HEX_RE.test(signatureHex)) return false;
    const key = await subtle().importKey('raw', fromHex(publicKeyHex), { name: 'Ed25519' }, false, ['verify']);
    return await subtle().verify({ name: 'Ed25519' }, key, fromHex(signatureHex), new TextEncoder().encode(message));
  } catch {
    return false;
  }
}

/**
 * Keyring: public keys with validity windows. `compromisedFrom` marks heads signed at or
 * after that time as untrustworthy even if the signature checks out.
 * keys: [{ keyId, publicKeyHex, validFrom, validTo?, compromisedFrom? }]
 */
export function createKeyring(keys = []) {
  const list = [];
  const add = (k) => {
    const ok = k && typeof k.keyId === 'string' && ID_RE.test(k.keyId) && typeof k.publicKeyHex === 'string' && HEX_RE.test(k.publicKeyHex) && toMs(k.validFrom) !== null && !list.some((x) => x.keyId === k.keyId);
    if (!ok) throw new TransparencyError('bad_key', 'key invalid or duplicate');
    list.push({ keyId: k.keyId, publicKeyHex: k.publicKeyHex, validFrom: toMs(k.validFrom), validTo: k.validTo == null ? null : toMs(k.validTo), compromisedFrom: k.compromisedFrom == null ? null : toMs(k.compromisedFrom) });
  };
  keys.forEach(add);
  return {
    add,
    /** Retire the active key at `atMs` and add the new one valid from then. */
    rotate(oldKeyId, newKey, atMs) {
      const old = list.find((k) => k.keyId === oldKeyId);
      if (!old) throw new TransparencyError('unknown_key', 'old key not found');
      if (old.validTo !== null && old.validTo < atMs) throw new TransparencyError('bad_state', 'old key already retired');
      old.validTo = atMs;
      add({ ...newKey, validFrom: atMs });
    },
    /** Mark a key compromised from a time. Heads signed at or after it stop being trusted. */
    markCompromised(keyId, fromMs) {
      const k = list.find((x) => x.keyId === keyId);
      if (!k) throw new TransparencyError('unknown_key', 'key not found');
      k.compromisedFrom = fromMs;
    },
    get(keyId) {
      const k = list.find((x) => x.keyId === keyId);
      return k ? { ...k } : null;
    },
    /** Is this key acceptable for a head made at time `at`? Returns { ok, reason }. */
    check(keyId, at) {
      const k = list.find((x) => x.keyId === keyId);
      if (!k) return { ok: false, reason: 'unknown_key' };
      if (at < k.validFrom) return { ok: false, reason: 'key_not_yet_valid' };
      if (k.validTo !== null && at >= k.validTo) return { ok: false, reason: 'key_expired' };
      if (k.compromisedFrom !== null && at >= k.compromisedFrom) return { ok: false, reason: 'key_compromised' };
      return { ok: true, reason: null };
    },
    list: () => list.map((k) => ({ ...k })),
  };
}

const headMessage = (h) => `${SERVICE_VERSION}|${h.logId}|${h.size}|${h.rootHash}|${h.at}|${h.keyId}`;

/** Verify a signed tree head against a keyring. Returns { ok, reason }. */
export async function verifySignedHead(signed, keyring, verifier = ed25519Verify) {
  const h = signed && signed.head;
  const ok = h && typeof h.logId === 'string' && Number.isInteger(h.size) && h.size >= 0 && typeof h.rootHash === 'string' && HASH_RE.test(h.rootHash) && Number.isFinite(h.at) && typeof h.keyId === 'string' && typeof signed.signature === 'string';
  if (!ok) return { ok: false, reason: 'malformed_head' };
  const k = keyring.check(h.keyId, h.at);
  if (!k.ok) return { ok: false, reason: k.reason };
  const key = keyring.get(h.keyId);
  return (await verifier(key.publicKeyHex, headMessage(h), signed.signature)) ? { ok: true, reason: null } : { ok: false, reason: 'bad_signature' };
}

// ---------------------------------------------------------------------------
// Status derivation (shared by the log and the verifier)
// ---------------------------------------------------------------------------

/** Derive the status of one document from ordered entries (each { seq, entry }). */
export function deriveStatus(docHash, ordered) {
  let status = 'unknown';
  let issuer = null;
  let issuedAt = null;
  let reason = null;
  let replacedBy = null;
  let replaces = null;
  for (const { entry: e } of ordered) {
    if (e.type === 'issue' && e.docHash === docHash && status === 'unknown') {
      status = 'valid';
      issuer = e.issuer;
      issuedAt = e.issuedAt;
    } else if (e.type === 'revoke' && e.docHash === docHash && (status === 'valid' || status === 'replaced')) {
      status = 'revoked';
      reason = { code: e.reasonCode, text: e.reasonText };
    } else if (e.type === 'replace' && e.docHash === docHash && status === 'valid') {
      status = 'replaced';
      replacedBy = e.newDocHash;
      reason = { code: e.reasonCode, text: e.reasonText };
    } else if (e.type === 'replace' && e.newDocHash === docHash && status === 'unknown') {
      status = 'valid';
      const prior = ordered.find((x) => x.entry.type === 'issue' && x.entry.docHash === e.docHash);
      issuer = prior ? prior.entry.issuer : null;
      replaces = e.docHash;
    }
  }
  return { status, issuer, issuedAt, reason, replacedBy, replaces };
}

const FALLBACK_TEXT =
  'This check could not confirm the document. That does not mean it is false. Please confirm with the issuing office through its usual channel (in person, by its published phone number or by its official website).';

// ---------------------------------------------------------------------------
// The log
// ---------------------------------------------------------------------------

export const LOG_ROLES = Object.freeze({ issuer: ['issue', 'revoke', 'replace'], admin: ['revoke', 'replace', 'key_rotation'] });

/**
 * Create an append-only log.
 * actor: { id, role: 'issuer' | 'admin', issuerId? }.
 *  - issuer: may add `issue` entries for its own issuerId, and revoke or replace its own documents.
 *  - admin: may revoke or replace any document and record key rotations. Every such entry
 *    carries the actor id in the log record (`by`), so the action is traceable.
 */
export function createTransparencyLog(options = {}) {
  const logId = options.logId;
  if (typeof logId !== 'string' || !ID_RE.test(logId)) throw new TransparencyError('bad_log_id', 'logId required');
  const cfg = { ...DEFAULT_CONFIG, ...(options.config || {}) };
  const now = options.now || (() => Date.now());
  const tree = makeTree();
  const records = []; // { seq, entry, by, loggedAt, leafHash }
  const byDoc = new Map(); // docHash -> [seq]
  const issuedBy = new Map(); // docHash -> issuer
  const checkpoints = [];
  const denials = [];

  const deny = (actor, action, why) => {
    denials.push({ at: now(), actorId: actor && typeof actor.id === 'string' && ID_RE.test(actor.id) ? actor.id : null, action, why });
    if (denials.length > 1000) denials.shift();
    throw new TransparencyError('forbidden', why);
  };

  const view = (r) => ({ seq: r.seq, entry: JSON.parse(JSON.stringify(r.entry)), by: r.by, loggedAt: r.loggedAt, leafHash: r.leafHash });
  // Entries about a document, plus entries about the documents it replaced (so the issuer can be found).
  function docOrdered(docHash) {
    const set = new Set([docHash]);
    const queue = [docHash];
    const seqs = new Set();
    while (queue.length) {
      const h = queue.shift();
      for (const sq of byDoc.get(h) || []) {
        seqs.add(sq);
        const e = records[sq].entry;
        if (e.type === 'replace' && e.newDocHash === h && !set.has(e.docHash)) {
          set.add(e.docHash);
          queue.push(e.docHash);
        }
      }
    }
    return [...seqs].sort((a, b) => a - b).map((sq) => records[sq]);
  }

  const api = {
    logId,
    size: () => tree.size(),

    append(actor, input) {
      const okActor = actor && typeof actor === 'object' && typeof actor.id === 'string' && ID_RE.test(actor.id) && Object.prototype.hasOwnProperty.call(LOG_ROLES, actor.role);
      const v = validateEntry(input, cfg);
      if (!okActor) deny(actor, String(input && input.type), 'unknown or missing role');
      if (!v.ok) throw Object.assign(new TransparencyError('invalid_entry', 'entry failed validation'), { errors: v.errors });
      const e = v.value;
      if (!LOG_ROLES[actor.role].includes(e.type)) deny(actor, e.type, `${actor.role} cannot add ${e.type}`);
      if (tree.size() >= cfg.maxEntries) throw new TransparencyError('log_full', 'log is full');
      if (e.type === 'issue') {
        if (actor.role === 'issuer' && actor.issuerId !== e.issuer) deny(actor, 'issue', 'an issuer can only issue under its own id');
        if (issuedBy.has(e.docHash)) throw new TransparencyError('already_issued', 'this fingerprint is already in the log');
        if (e.issuedAt > now() + 5 * 60 * 1000) throw new TransparencyError('future_timestamp', 'issuedAt is in the future');
      }
      if (e.type === 'revoke' || e.type === 'replace') {
        if (!issuedBy.has(e.docHash)) throw new TransparencyError('unknown_document', 'document is not in the log');
        const st = deriveStatus(e.docHash, docOrdered(e.docHash)).status;
        if (e.type === 'revoke' && st !== 'valid' && st !== 'replaced') throw new TransparencyError('bad_state', `cannot revoke a ${st} document`);
        if (e.type === 'replace' && st !== 'valid') throw new TransparencyError('bad_state', `cannot replace a ${st} document`);
        if (actor.role === 'issuer' && issuedBy.get(e.docHash) !== actor.issuerId) deny(actor, e.type, 'an issuer can only change its own documents');
        if (e.type === 'replace' && (issuedBy.has(e.newDocHash) || byDoc.has(e.newDocHash))) throw new TransparencyError('already_issued', 'replacement fingerprint is already in the log');
      }
      if (e.type === 'key_rotation' && options.keyring) {
        const k = options.keyring.get(e.oldKeyId);
        if (!k) throw new TransparencyError('unknown_key', 'old key is not in the keyring');
      }
      const last = records.length ? records[records.length - 1].loggedAt : 0;
      const loggedAt = Math.max(now(), last);
      const seq = records.length;
      const record = { seq, entry: e, by: actor.id, loggedAt };
      record.leafHash = leafHash(canonicalize({ seq, by: record.by, loggedAt, entry: e }));
      tree.add(record.leafHash);
      records.push(record);
      for (const h of [e.docHash, e.newDocHash].filter(Boolean)) {
        if (!byDoc.has(h)) byDoc.set(h, []);
        byDoc.get(h).push(seq);
      }
      if (e.type === 'issue') issuedBy.set(e.docHash, e.issuer);
      if (e.type === 'replace') issuedBy.set(e.newDocHash, issuedBy.get(e.docHash));
      return { seq, leafHash: record.leafHash, loggedAt };
    },

    treeHead(size = tree.size()) {
      if (!Number.isInteger(size) || size < 0 || size > tree.size()) throw new TransparencyError('bad_size', 'size out of range');
      return { logId, size, rootHash: tree.root(size), at: now() };
    },

    inclusionProof(seq, size = tree.size()) {
      if (!Number.isInteger(seq) || !Number.isInteger(size) || seq < 0 || seq >= size || size > tree.size()) throw new TransparencyError('bad_index', 'index out of range');
      return { seq, treeSize: size, leafHash: records[seq].leafHash, path: tree.inclusion(seq, size) };
    },

    consistencyProof(oldSize, newSize = tree.size()) {
      if (!Number.isInteger(oldSize) || !Number.isInteger(newSize) || oldSize < 0 || oldSize > newSize || newSize > tree.size()) throw new TransparencyError('bad_size', 'sizes out of range');
      return { oldSize, newSize, path: tree.consistency(oldSize, newSize) };
    },

    entry: (seq) => (records[seq] ? view(records[seq]) : null),
    entries: (from = 0, to = records.length) => records.slice(Math.max(0, from), Math.min(records.length, to)).map(view),

    statusOf(docHash) {
      if (typeof docHash !== 'string' || !HASH_RE.test(docHash)) throw new TransparencyError('bad_hash', 'docHash must be 64 hex characters');
      return deriveStatus(docHash, docOrdered(docHash));
    },

    /** Everything a verifier needs about one document: its entries with proofs and a head. */
    proofBundle(docHash, size = tree.size()) {
      if (typeof docHash !== 'string' || !HASH_RE.test(docHash)) throw new TransparencyError('bad_hash', 'docHash must be 64 hex characters');
      const recs = docOrdered(docHash).filter((r) => r.seq < size);
      return { docHash, head: api.treeHead(size), items: recs.map((r) => ({ ...view(r), proof: api.inclusionProof(r.seq, size) })) };
    },

    /** Sign the current head with an injected signer and keep it as a checkpoint. */
    async checkpoint(signer) {
      if (!signer || typeof signer.sign !== 'function' || typeof signer.keyId !== 'string') throw new TransparencyError('bad_signer', 'signer with keyId and sign() required');
      const head = { ...api.treeHead(), keyId: signer.keyId };
      const signature = await signer.sign(headMessage(head));
      const signed = { head, signature };
      checkpoints.push(signed);
      if (checkpoints.length > cfg.maxCheckpoints) checkpoints.shift();
      return signed;
    },

    checkpoints: () => checkpoints.map((c) => JSON.parse(JSON.stringify(c))),
    denials: () => denials.map((d) => ({ ...d })),

    /** Deterministic export. The same entries always give the same root. */
    exportLog() {
      return { exportVersion: EXPORT_VERSION, serviceVersion: SERVICE_VERSION, logId, entries: records.map(view), checkpoints: api.checkpoints() };
    },
  };
  return api;
}

// ---------------------------------------------------------------------------
// Independent verifier (citizen side) and auditor
// ---------------------------------------------------------------------------

/**
 * Verify a document against a proof bundle and a signed head. Needs no access to the log.
 * input: { bytes?: Uint8Array | string, docHash?: string }  (bytes are hashed locally)
 * Returns { valid, status, reasons[], issuer, issuedAt, reason, replacedBy, fallback?, advisory }.
 * `valid` is true only for status 'valid' with every check passed.
 * options: { now, maxHeadAgeMs, expectedIssuer, verifier }
 */
export async function verifyProofBundle(input, bundle, signedHead, keyring, options = {}) {
  const now = options.now ?? Date.now();
  const maxAge = options.maxHeadAgeMs ?? DEFAULT_CONFIG.maxHeadAgeMs;
  const reasons = [];
  const result = (status, extra = {}) => ({
    valid: status === 'valid' && reasons.length === 0,
    status,
    reasons,
    issuer: null,
    issuedAt: null,
    reason: null,
    replacedBy: null,
    advisory: 'This result is a technical check of a record. It is not a legal decision about the document.',
    ...(status === 'valid' && reasons.length === 0 ? {} : { fallback: FALLBACK_TEXT }),
    ...extra,
  });
  let docHash = input && input.docHash;
  if (input && input.bytes !== undefined) docHash = fingerprint(input.bytes);
  if (typeof docHash !== 'string' || !HASH_RE.test(docHash)) {
    reasons.push('bad_input');
    return result('invalid');
  }
  const sig = await verifySignedHead(signedHead, keyring, options.verifier);
  if (!sig.ok) {
    reasons.push(`head_${sig.reason}`);
    return result('invalid');
  }
  const head = signedHead.head;
  if (!bundle || bundle.docHash !== docHash || !Array.isArray(bundle.items) || !bundle.head || bundle.head.rootHash !== head.rootHash || bundle.head.size !== head.size) {
    reasons.push('bundle_mismatch');
    return result('invalid');
  }
  const ordered = [];
  const allowed = new Set([docHash]);
  for (let grew = true; grew;) {
    grew = false;
    for (const item of bundle.items) {
      const e = item && item.entry;
      if (e && e.type === 'replace' && allowed.has(e.newDocHash) && !allowed.has(e.docHash)) {
        allowed.add(e.docHash);
        grew = true;
      }
    }
  }
  let prevSeq = -1;
  for (const item of bundle.items) {
    const e = item && item.entry;
    const p = item && item.proof;
    const record = { seq: item.seq, by: item.by, loggedAt: item.loggedAt, entry: e };
    const lh = leafHash(canonicalize(record));
    const ok = e && Number.isInteger(item.seq) && item.seq > prevSeq && p && p.seq === item.seq && p.treeSize === head.size && p.leafHash === lh && item.leafHash === lh && verifyInclusion(lh, item.seq, head.size, p.path, head.rootHash);
    if (!ok) {
      reasons.push('inclusion_proof_failed');
      return result('invalid');
    }
    if (!allowed.has(e.docHash) && !allowed.has(e.newDocHash)) {
      reasons.push('entry_not_about_document');
      return result('invalid');
    }
    prevSeq = item.seq;
    ordered.push({ seq: item.seq, entry: e });
  }
  const d = deriveStatus(docHash, ordered);
  if (d.status === 'unknown') {
    reasons.push('not_found_in_bundle');
    return result('unknown');
  }
  if (options.expectedIssuer && d.issuer !== options.expectedIssuer) reasons.push('issuer_mismatch');
  const age = now - head.at;
  if (age > maxAge) reasons.push('stale_head');
  if (age < -5 * 60 * 1000) reasons.push('head_from_future');
  return result(d.status, { issuer: d.issuer, issuedAt: d.issuedAt, reason: d.reason, replacedBy: d.replacedBy, headAgeMs: age });
}

/**
 * Replay an exported log from nothing: rebuild the tree, recompute every leaf, check each
 * signed checkpoint (signature, key validity, root equals the recomputed root for that
 * size, and consistency between consecutive checkpoints). Returns { ok, problems[] }.
 */
export async function auditExport(exported, keyring, options = {}) {
  const problems = [];
  if (!exported || exported.exportVersion !== EXPORT_VERSION || !Array.isArray(exported.entries) || typeof exported.logId !== 'string') return { ok: false, problems: ['malformed_export'], size: 0, rootHash: null };
  const tree = makeTree();
  let lastLogged = 0;
  const seen = new Set();
  exported.entries.forEach((r, i) => {
    const v = validateEntry(r.entry);
    if (r.seq !== i) problems.push(`seq_gap:${i}`);
    if (!v.ok) problems.push(`invalid_entry:${i}`);
    if (r.loggedAt < lastLogged) problems.push(`time_goes_back:${i}`);
    lastLogged = Math.max(lastLogged, r.loggedAt);
    const lh = leafHash(canonicalize({ seq: r.seq, by: r.by, loggedAt: r.loggedAt, entry: r.entry }));
    if (lh !== r.leafHash) problems.push(`leaf_hash:${i}`);
    if (r.entry && r.entry.type === 'issue') {
      if (seen.has(r.entry.docHash)) problems.push(`duplicate_issue:${i}`);
      seen.add(r.entry.docHash);
    }
    tree.add(lh);
  });
  let prev = null;
  for (const [i, cp] of (exported.checkpoints || []).entries()) {
    const h = cp && cp.head;
    if (!h || h.logId !== exported.logId) {
      problems.push(`checkpoint_log_id:${i}`);
      continue;
    }
    const sig = await verifySignedHead(cp, keyring, options.verifier);
    if (!sig.ok) problems.push(`checkpoint_${sig.reason}:${i}`);
    if (h.size > tree.size() || tree.root(h.size) !== h.rootHash) problems.push(`checkpoint_root:${i}`);
    if (prev && h.size >= prev.size && h.size <= tree.size() && prev.size <= tree.size()) {
      const proof = tree.consistency(prev.size, h.size);
      if (!verifyConsistency(prev.size, h.size, prev.rootHash, h.rootHash, proof)) problems.push(`checkpoint_consistency:${i}`);
    } else if (prev && h.size < prev.size) problems.push(`checkpoint_shrank:${i}`);
    prev = h;
  }
  return { ok: problems.length === 0, problems, size: tree.size(), rootHash: tree.root() };
}

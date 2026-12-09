/**
 * Municipal certificate issuance with QR verification and revocation (#2758)
 *
 * A pure, in-process, dependency-free engine. It is not wired to any page, API route or
 * ledger yet; callers inject the clock and the key ring, so every result is deterministic.
 *
 * - Minimal certificates: an allow-listed claim set per certificate type, an opaque subject
 *   commitment (no name, no identifier, no document, no biometric) and a validity window.
 * - Signed tokens that fit in a QR code and can be checked offline against a key ring and a
 *   signed revocation list snapshot. The reference signer is HMAC-SHA256 with versioned keys;
 *   the key ring is the seam where a production asymmetric signer would be plugged in.
 * - Human review: the engine only gives an advisory recommendation. A reviewer who is not the
 *   submitter decides. A rejection always carries a plain explanation and an appeal path, and
 *   an appeal is decided by a third person.
 * - Idempotent submission, retry-safe review, degraded mode when no signing key is usable,
 *   notification outbox with acknowledgement, hash-chained audit trail with provenance and
 *   operator overrides, role-based permissions, retention purge.
 * - Ledger anchoring produces only a Merkle root over certificate digests; it contains no
 *   subject commitment, no claim and no token.
 *
 * Outputs are advisory until a person confirms them. See docs/municipal-certificate-issuance.md.
 */

/* ------------------------------------------------------------------ */
/* SHA-256, HMAC and canonical JSON (self-contained, synchronous)      */
/* ------------------------------------------------------------------ */

const K256 = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function utf8Bytes(text) {
  const out = [];
  for (let i = 0; i < text.length; i += 1) {
    let c = text.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const d = text.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00);
        i += 1;
      }
    }
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}

function sha256Bytes(bytes) {
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const len = bytes.length;
  const padded = bytes.slice();
  padded.push(0x80);
  while (padded.length % 64 !== 56) padded.push(0);
  const bitLenHi = Math.floor((len * 8) / 4294967296);
  const bitLenLo = (len * 8) >>> 0;
  for (let i = 3; i >= 0; i -= 1) padded.push((bitLenHi >>> (i * 8)) & 255);
  for (let i = 3; i >= 0; i -= 1) padded.push((bitLenLo >>> (i * 8)) & 255);
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i += 1) {
      const j = off + i * 4;
      w[i] = ((padded[j] << 24) | (padded[j + 1] << 16) | (padded[j + 2] << 8) | padded[j + 3]) >>> 0;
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
  return Array.from(h);
}

function wordsToBytes(words) {
  const out = [];
  for (const word of words) out.push((word >>> 24) & 255, (word >>> 16) & 255, (word >>> 8) & 255, word & 255);
  return out;
}

const toHex = (bytes) => bytes.map((b) => b.toString(16).padStart(2, '0')).join('');

/** SHA-256 of a string (UTF-8), lowercase hex. */
export function sha256Hex(text) {
  return toHex(wordsToBytes(sha256Bytes(utf8Bytes(String(text)))));
}

/** HMAC-SHA256 of a string with a string key, lowercase hex. */
export function hmacSha256Hex(key, message) {
  let k = utf8Bytes(String(key));
  if (k.length > 64) k = wordsToBytes(sha256Bytes(k));
  while (k.length < 64) k.push(0);
  const inner = k.map((b) => b ^ 0x36).concat(utf8Bytes(String(message)));
  const outer = k.map((b) => b ^ 0x5c).concat(wordsToBytes(sha256Bytes(inner)));
  return toHex(wordsToBytes(sha256Bytes(outer)));
}

/** Constant-time-ish string comparison for signatures. */
export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** JSON with sorted keys so equal values always serialise identically. */
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value === undefined ? null : value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  return `{${Object.keys(value).sort().filter((k) => value[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}


/* ------------------------------------------------------------------ */
/* Constants and schemas                                               */
/* ------------------------------------------------------------------ */

export const CERTIFICATE_SCHEMA_VERSION = 'mcert-1';
export const REVOCATION_LIST_VERSION = 'rl-1';
export const POLICY_VERSION = 'cert-policy-2026.12.1';
export const TOKEN_PREFIX = 'MC1';
export const MAX_TOKEN_LENGTH = 900;

export const ROLES = Object.freeze({
  CLERK: 'clerk',
  REVIEWER: 'reviewer',
  ISSUER_ADMIN: 'issuer_admin',
  AUDITOR: 'auditor',
  CITIZEN: 'citizen',
});

const PERMISSIONS = Object.freeze({
  submit: ['clerk', 'citizen'],
  review: ['reviewer'],
  appeal: ['citizen', 'clerk'],
  resolveAppeal: ['reviewer'],
  revoke: ['issuer_admin'],
  publishRevocationList: ['issuer_admin'],
  anchor: ['issuer_admin', 'auditor'],
  readAudit: ['auditor', 'issuer_admin'],
  retention: ['issuer_admin'],
});

export const STATUS = Object.freeze({
  PENDING_REVIEW: 'PENDING_REVIEW',
  NEEDS_INFO: 'NEEDS_INFO',
  ISSUED: 'ISSUED',
  REJECTED: 'REJECTED',
  APPEAL_OPEN: 'APPEAL_OPEN',
  REVOKED: 'REVOKED',
});

export const VERIFY_STATUS = Object.freeze({
  VALID: 'VALID',
  VALID_UNCONFIRMED: 'VALID_UNCONFIRMED',
  EXPIRED: 'EXPIRED',
  NOT_YET_VALID: 'NOT_YET_VALID',
  REVOKED: 'REVOKED',
  INVALID_SIGNATURE: 'INVALID_SIGNATURE',
  UNKNOWN_KEY: 'UNKNOWN_KEY',
  KEY_REVOKED: 'KEY_REVOKED',
  MALFORMED: 'MALFORMED',
  UNSUPPORTED_VERSION: 'UNSUPPORTED_VERSION',
});

export const REJECT_REASONS = Object.freeze({
  EVIDENCE_INCOMPLETE: 'The supporting checks are incomplete.',
  EVIDENCE_MISMATCH: 'The supporting checks do not match the request.',
  OUTSIDE_JURISDICTION: 'The request belongs to a different ward or office.',
  DUPLICATE_ACTIVE: 'An active certificate of this type already exists.',
  OTHER_REVIEWED: 'A reviewer could not approve the request. See the office for details.',
});

export const REVOKE_REASONS = Object.freeze({
  ISSUED_IN_ERROR: 'Issued in error',
  DETAILS_CHANGED: 'Underlying details changed',
  HOLDER_REQUEST: 'Requested by the holder',
  KEY_COMPROMISE: 'Signing key compromised',
  FRAUD_CONFIRMED: 'Fraud confirmed by a reviewer',
});

/** Synthetic certificate catalogue. A real deployment loads the notified list of its office. */
export const CERTIFICATE_TYPES = Object.freeze({
  RESIDENCE_ATTESTATION: Object.freeze({
    label: 'Residence attestation',
    validityDays: 365,
    claims: Object.freeze({ wardCode: /^[A-Z0-9-]{1,12}$/, residencyBand: ['LT_1Y', '1_TO_5Y', 'GT_5Y'] }),
  }),
  TRADE_LICENCE_NOTICE: Object.freeze({
    label: 'Trade licence notice',
    validityDays: 365,
    claims: Object.freeze({ wardCode: /^[A-Z0-9-]{1,12}$/, categoryCode: /^[A-Z]{2,6}$/ }),
  }),
  PROPERTY_TAX_CLEARANCE: Object.freeze({
    label: 'Property tax clearance',
    validityDays: 90,
    claims: Object.freeze({ wardCode: /^[A-Z0-9-]{1,12}$/, taxYear: /^20\d\d$/, cleared: 'boolean' }),
  }),
});

export const DEFAULT_POLICY = Object.freeze({
  reviewSlaHours: 72,
  appealWindowDays: 30,
  retentionDaysAfterExpiry: 365,
  rejectedRetentionDays: 90,
  revocationListTtlHours: 24,
  maxPendingQueue: 1000,
  overrideMinLength: 10,
});

const DAY_MS = 86400000;
const HOUR_MS = 3600000;
const GENESIS = '0'.repeat(64);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const PII_TOKENS = new Set([
  'aadhaar', 'aadhar', 'pan', 'passport', 'biometric', 'fingerprint', 'iris', 'face', 'selfie', 'name',
  'phone', 'mobile', 'email', 'address', 'dob', 'birth', 'photo', 'voter', 'account', 'licence', 'license',
]);

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

function fail(code, message, extra = {}) {
  return { ok: false, code, message, ...extra };
}

function b64urlEncode(ascii) {
  return btoa(ascii).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(text) {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new Error('bad base64url');
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
  return atob(padded);
}

const isPrintableAscii = (s) => /^[\x20-\x7e]*$/.test(s);
const iso = (ms) => new Date(ms).toISOString();

function keyTokens(key) {
  return String(key)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** Finds identifying keys or values anywhere in a payload. Returns a list of paths. */
export function findIdentifyingFields(value, path = '', depth = 0, out = []) {
  if (depth > 6 || out.length > 20) return out;
  if (typeof value === 'string') {
    if (/\b\d{12}\b/.test(value) || /\b\d{10}\b/.test(value) || /[^\s@]+@[^\s@]+\.[^\s@]+/.test(value)) out.push(path || '(value)');
    return out;
  }
  if (Array.isArray(value)) {
    value.forEach((v, i) => findIdentifyingFields(v, `${path}[${i}]`, depth + 1, out));
    return out;
  }
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      const here = path ? `${path}.${key}` : key;
      if (FORBIDDEN_KEYS.has(key) || keyTokens(key).some((t) => PII_TOKENS.has(t))) out.push(here);
      else findIdentifyingFields(value[key], here, depth + 1, out);
    }
  }
  return out;
}

/** Opaque subject commitment. The holder keeps the salt; the registry never sees the identity. */
export function makeSubjectCommitment(subjectId, salt) {
  if (typeof salt !== 'string' || salt.length < 16) throw new Error('salt must be at least 16 characters');
  return sha256Hex(`subj|${salt}|${subjectId}`);
}

function validateClaims(type, claims) {
  const schema = CERTIFICATE_TYPES[type].claims;
  const errors = [];
  if (!claims || typeof claims !== 'object' || Array.isArray(claims)) return ['claims must be an object'];
  for (const key of Object.keys(claims)) if (!(key in schema)) errors.push(`claim not allowed: ${key}`);
  for (const [key, rule] of Object.entries(schema)) {
    const v = claims[key];
    if (v === undefined) { errors.push(`claim missing: ${key}`); continue; }
    if (rule === 'boolean') { if (typeof v !== 'boolean') errors.push(`claim must be boolean: ${key}`); }
    else if (Array.isArray(rule)) { if (!rule.includes(v)) errors.push(`claim not in allowed values: ${key}`); }
    else if (typeof v !== 'string' || !rule.test(v)) errors.push(`claim has invalid format: ${key}`);
  }
  return errors;
}

/* ------------------------------------------------------------------ */
/* Key ring (versioned signing keys)                                   */
/* ------------------------------------------------------------------ */

/**
 * keys: [{ keyId, secret, status: 'active'|'retired'|'revoked', notBefore, notAfter }]
 * Secrets are held in memory only and never listed or logged.
 */
export function createKeyRing(keys = []) {
  const map = new Map();
  const add = (k) => {
    if (!k || !/^k-[a-z0-9-]{1,24}$/.test(k.keyId || '')) throw new Error('invalid keyId');
    if (typeof k.secret !== 'string' || k.secret.length < 32) throw new Error('key secret must be at least 32 characters');
    if (!['active', 'retired', 'revoked'].includes(k.status)) throw new Error('invalid key status');
    if (map.has(k.keyId)) throw new Error('duplicate keyId');
    const nb = Date.parse(k.notBefore);
    const na = Date.parse(k.notAfter);
    if (!Number.isFinite(nb) || !Number.isFinite(na) || na <= nb) throw new Error('invalid key window');
    map.set(k.keyId, { keyId: k.keyId, secret: k.secret, status: k.status, notBefore: nb, notAfter: na });
  };
  keys.forEach(add);
  return {
    add,
    get: (id) => map.get(id) || null,
    setStatus(keyId, status) {
      const k = map.get(keyId);
      if (!k || !['active', 'retired', 'revoked'].includes(status)) return false;
      k.status = status;
      return true;
    },
    /** Newest active key whose window covers `nowMs`, or null (degraded mode). */
    signingKey(nowMs) {
      let best = null;
      for (const k of map.values()) {
        if (k.status === 'active' && k.notBefore <= nowMs && nowMs <= k.notAfter && (!best || k.notBefore > best.notBefore)) best = k;
      }
      return best;
    },
    describe: () => [...map.values()].map(({ keyId, status, notBefore, notAfter }) => ({ keyId, status, notBefore: iso(notBefore), notAfter: iso(notAfter) })),
  };
}

const signBody = (secret, body) => hmacSha256Hex(secret, `${CERTIFICATE_SCHEMA_VERSION}|${body}`);

/* ------------------------------------------------------------------ */
/* Tokens, QR payloads and verification                                */
/* ------------------------------------------------------------------ */

export function signCertificate(payload, key) {
  const body = b64urlEncode(canonicalJson(payload));
  const token = `${TOKEN_PREFIX}.${body}.${key.keyId}.${signBody(key.secret, body)}`;
  if (token.length > MAX_TOKEN_LENGTH) throw new Error('token too long for a QR code');
  return token;
}

/** The QR carries the token itself so that it can be verified without a network. */
export const buildQrPayload = (token) => token;

const EXPLANATIONS = Object.freeze({
  VALID: ['This certificate is genuine and in force.', 'No action needed.'],
  VALID_UNCONFIRMED: [
    'The signature is genuine, but the revocation list on this device is missing or out of date, so the certificate could have been revoked since.',
    'Connect and check again, or ask the issuing office to confirm the certificate ID.',
  ],
  EXPIRED: ['This certificate has passed its expiry date.', 'Ask the holder to apply for a new certificate.'],
  NOT_YET_VALID: ['This certificate is not valid yet.', 'Check the start date with the issuing office.'],
  REVOKED: ['The issuing office has withdrawn this certificate.', 'Do not rely on it. The holder can ask the office why, and can appeal.'],
  INVALID_SIGNATURE: ['The signature does not match, so this code may have been altered or copied wrongly.', 'Do not rely on it. Ask the issuing office to check the certificate ID, if one is printed.'],
  UNKNOWN_KEY: ['The code was signed with a key this device does not know.', 'Update the verifier or ask the issuing office to confirm.'],
  KEY_REVOKED: ['The signing key for this code was withdrawn.', 'Do not rely on it. Ask the issuing office for a re-issued certificate.'],
  MALFORMED: ['This is not a certificate code from this system.', 'Scan again or use the manual check at the ward office.'],
  UNSUPPORTED_VERSION: ['This certificate uses a format this verifier does not support.', 'Update the verifier or use the manual check at the ward office.'],
});

function verdict(status, extra = {}) {
  const [explanation, nextStep] = EXPLANATIONS[status];
  return {
    status,
    trusted: status === 'VALID',
    explanation,
    nextStep,
    screenReaderText: `${status.replace(/_/g, ' ').toLowerCase()}. ${explanation} ${nextStep}`,
    manualFallback: 'Quote the certificate ID at the issuing ward office for a manual check.',
    ...extra,
  };
}

export function parseToken(token) {
  if (typeof token !== 'string' || token.length > MAX_TOKEN_LENGTH || !isPrintableAscii(token)) return null;
  const parts = token.split('.');
  if (parts.length !== 4 || parts[0] !== TOKEN_PREFIX || !/^[0-9a-f]{64}$/.test(parts[3])) return null;
  let payload;
  try { payload = JSON.parse(b64urlDecode(parts[1])); } catch { return null; }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  return { body: parts[1], keyId: parts[2], sig: parts[3], payload };
}

/** Checks a revocation list snapshot signature and freshness. */
export function verifyRevocationList(list, keyRing, nowMs) {
  if (!list || list.v !== REVOCATION_LIST_VERSION || !Array.isArray(list.entries)) return { ok: false, reason: 'MALFORMED' };
  const key = keyRing.get(list.keyId);
  if (!key) return { ok: false, reason: 'UNKNOWN_KEY' };
  if (key.status === 'revoked') return { ok: false, reason: 'KEY_REVOKED' };
  const { sig, ...rest } = list;
  if (!safeEqual(hmacSha256Hex(key.secret, `${REVOCATION_LIST_VERSION}|${canonicalJson(rest)}`), String(sig))) return { ok: false, reason: 'INVALID_SIGNATURE' };
  const fresh = Date.parse(list.nextUpdate) >= nowMs;
  return { ok: true, fresh };
}

/**
 * Verifies a QR token. Works offline with a key ring and an optional revocation list snapshot.
 * With no usable snapshot a signature-valid certificate is VALID_UNCONFIRMED, never VALID.
 */
export function verifyCertificateToken(token, { keyRing, revocationList = null, now = Date.now } = {}) {
  const nowMs = typeof now === 'function' ? now() : now;
  const parsed = parseToken(token);
  if (!parsed) return verdict(VERIFY_STATUS.MALFORMED);
  const { payload, keyId, sig, body } = parsed;
  if (payload.v !== CERTIFICATE_SCHEMA_VERSION) return verdict(VERIFY_STATUS.UNSUPPORTED_VERSION);
  const key = keyRing.get(keyId);
  if (!key) return verdict(VERIFY_STATUS.UNKNOWN_KEY);
  if (!safeEqual(signBody(key.secret, body), sig)) return verdict(VERIFY_STATUS.INVALID_SIGNATURE);
  if (key.status === 'revoked') return verdict(VERIFY_STATUS.KEY_REVOKED);
  const iat = Date.parse(payload.iat);
  const exp = Date.parse(payload.exp);
  if (!Number.isFinite(iat) || !Number.isFinite(exp) || typeof payload.id !== 'string' || !CERTIFICATE_TYPES[payload.t]) return verdict(VERIFY_STATUS.MALFORMED);
  if (iat < key.notBefore || iat > key.notAfter) return verdict(VERIFY_STATUS.INVALID_SIGNATURE);
  const view = {
    certificateId: payload.id,
    type: payload.t,
    typeLabel: CERTIFICATE_TYPES[payload.t].label,
    issuer: payload.iss,
    issuedAt: payload.iat,
    expiresAt: payload.exp,
    claims: payload.c,
    keyId,
  };
  if (nowMs < iat) return verdict(VERIFY_STATUS.NOT_YET_VALID, { certificate: view });
  if (nowMs > exp) return verdict(VERIFY_STATUS.EXPIRED, { certificate: view });
  let listState = { ok: false };
  if (revocationList) listState = verifyRevocationList(revocationList, keyRing, nowMs);
  if (listState.ok) {
    const hit = revocationList.entries.find((e) => e.id === payload.id);
    if (hit) return verdict(VERIFY_STATUS.REVOKED, { certificate: view, revokedAt: hit.at, reasonCode: hit.rc });
  }
  if (!listState.ok || !listState.fresh) return verdict(VERIFY_STATUS.VALID_UNCONFIRMED, { certificate: view });
  return verdict(VERIFY_STATUS.VALID, { certificate: view });
}

/** Simple fixed-window limiter for public verification endpoints. */
export function createVerificationLimiter({ max = 30, windowMs = 60000, now = Date.now } = {}) {
  const buckets = new Map();
  return {
    allow(clientKey) {
      const t = now();
      const k = String(clientKey).slice(0, 64);
      const b = buckets.get(k);
      if (!b || t - b.start >= windowMs) { buckets.set(k, { start: t, count: 1 }); return true; }
      b.count += 1;
      return b.count <= max;
    },
  };
}

/* ------------------------------------------------------------------ */
/* Merkle commitments for optional ledger anchoring                    */
/* ------------------------------------------------------------------ */

const leafHash = (x) => sha256Hex(`L|${x}`);
const nodeHash = (l, r) => sha256Hex(`N|${l}|${r}`);

export function merkleRoot(items) {
  if (!items.length) return sha256Hex('empty');
  let level = items.map(leafHash);
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) next.push(i + 1 < level.length ? nodeHash(level[i], level[i + 1]) : level[i]);
    level = next;
  }
  return level[0];
}

export function merkleProof(items, index) {
  if (!Number.isInteger(index) || index < 0 || index >= items.length) return null;
  let level = items.map(leafHash);
  let idx = index;
  const proof = [];
  while (level.length > 1) {
    const sibling = idx % 2 === 0 ? idx + 1 : idx - 1;
    if (sibling < level.length) proof.push({ side: idx % 2 === 0 ? 'R' : 'L', hash: level[sibling] });
    const next = [];
    for (let i = 0; i < level.length; i += 2) next.push(i + 1 < level.length ? nodeHash(level[i], level[i + 1]) : level[i]);
    level = next;
    idx = Math.floor(idx / 2);
  }
  return proof;
}

export function verifyMerkleProof(item, proof, root) {
  if (!Array.isArray(proof)) return false;
  let h = leafHash(item);
  for (const step of proof) h = step.side === 'R' ? nodeHash(h, step.hash) : nodeHash(step.hash, h);
  return h === root;
}

/* ------------------------------------------------------------------ */
/* Audit chain                                                         */
/* ------------------------------------------------------------------ */

/** Recomputes an audit chain. Returns { ok, brokenAt }. */
export function verifyAuditChain(events) {
  let prev = GENESIS;
  for (let i = 0; i < (events || []).length; i += 1) {
    const { prevHash, hash, ...body } = events[i];
    if (prevHash !== prev || sha256Hex(`${prev}|${canonicalJson(body)}`) !== hash) return { ok: false, brokenAt: i };
    prev = hash;
  }
  return { ok: true, brokenAt: -1 };
}

/* ------------------------------------------------------------------ */
/* Registry                                                            */
/* ------------------------------------------------------------------ */

export class CertificateRegistry {
  constructor({ issuerCode, keyRing, now = Date.now, policy = {} } = {}) {
    if (!/^[A-Z0-9-]{2,16}$/.test(issuerCode || '')) throw new Error('issuerCode must be 2-16 chars of A-Z, 0-9, -');
    if (!keyRing) throw new Error('keyRing is required');
    this.issuerCode = issuerCode;
    this.keyRing = keyRing;
    this.clock = now;
    this.policy = { ...DEFAULT_POLICY, ...policy };
    this.requests = new Map();
    this.certs = new Map();
    this.revocations = new Map();
    this.idempotency = new Map();
    this.audit = [];
    this.outbox = [];
    this.seq = 0;
    this.listVersion = 0;
    this.outboxSeq = 0;
  }

  now() { return typeof this.clock === 'function' ? this.clock() : this.clock; }

  can(actor, permission) {
    return !!actor && typeof actor.id === 'string' && actor.id.length > 0 && (PERMISSIONS[permission] || []).includes(actor.role);
  }

  actorRef(actor) { return actor.role === 'citizen' ? `c-${sha256Hex(actor.id).slice(0, 12)}` : actor.id; }

  record(action, actor, target, detail = {}) {
    const body = {
      seq: this.audit.length + 1,
      at: iso(this.now()),
      action,
      actorRole: actor ? actor.role : 'system',
      actorRef: actor ? this.actorRef(actor) : 'system',
      target,
      policyVersion: POLICY_VERSION,
      detail,
    };
    const prev = this.audit.length ? this.audit[this.audit.length - 1].hash : GENESIS;
    this.audit.push({ ...body, prevHash: prev, hash: sha256Hex(`${prev}|${canonicalJson(body)}`) });
  }

  notify(requestId, template) {
    this.outboxSeq += 1;
    this.outbox.push({ id: `n-${this.outboxSeq}`, requestId, template, delivered: false });
  }

  /* ---- submission ---- */

  submitRequest(input, actor) {
    if (!this.can(actor, 'submit')) return fail('FORBIDDEN', 'Role may not submit requests.');
    if (!input || typeof input !== 'object') return fail('INVALID_INPUT', 'Request body is required.');
    const { idempotencyKey, type, subjectCommitment, claims, checks = [] } = input;
    if (typeof idempotencyKey !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(idempotencyKey)) return fail('INVALID_INPUT', 'idempotencyKey must be 8-64 URL-safe characters.');
    if (!CERTIFICATE_TYPES[type]) return fail('INVALID_TYPE', 'Unknown certificate type.');
    if (typeof subjectCommitment !== 'string' || !/^[0-9a-f]{64}$/.test(subjectCommitment)) return fail('INVALID_INPUT', 'subjectCommitment must be a 64-character hex commitment.');
    const identifying = findIdentifyingFields({ claims, checks });
    if (identifying.length) return fail('IDENTIFYING_DATA_REJECTED', 'Remove identifying fields; only allow-listed minimal claims are accepted.', { paths: identifying });
    const claimErrors = validateClaims(type, claims);
    if (claimErrors.length) return fail('INVALID_CLAIMS', 'Claims do not match the certificate type.', { errors: claimErrors });
    if (!Array.isArray(checks) || checks.length > 20 || checks.some((c) => !c || !/^[A-Z_]{2,32}$/.test(c.code || '') || typeof c.passed !== 'boolean')) return fail('INVALID_INPUT', 'checks must be up to 20 { code, passed } items.');
    const digest = sha256Hex(canonicalJson({ type, subjectCommitment, claims, checks, by: actor.id }));
    const prior = this.idempotency.get(`${actor.id}|${idempotencyKey}`);
    if (prior) {
      if (prior.digest !== digest) return fail('IDEMPOTENCY_CONFLICT', 'This key was already used with a different request.');
      return { ok: true, duplicate: true, requestId: prior.requestId, status: this.requests.get(prior.requestId).status };
    }
    const pending = [...this.requests.values()].filter((r) => r.status === STATUS.PENDING_REVIEW).length;
    if (pending >= this.policy.maxPendingQueue) return fail('QUEUE_FULL', 'The review queue is full. Retry later or use the manual counter.', { retryable: true });
    const failed = checks.filter((c) => !c.passed).map((c) => c.code);
    const advisory = {
      recommendation: failed.length ? 'REFER_FOR_CLOSE_REVIEW' : 'RECOMMEND_APPROVE',
      failedChecks: failed,
      note: 'Advisory only. A reviewer decides.',
    };
    this.seq += 1;
    const requestId = `RQ-${sha256Hex(`${this.issuerCode}|${this.seq}|${digest}`).slice(0, 12).toUpperCase()}`;
    const t = this.now();
    this.requests.set(requestId, {
      requestId, type, subjectCommitment, claims: { ...claims }, checks: checks.map((c) => ({ ...c })), advisory,
      status: STATUS.PENDING_REVIEW, submittedBy: actor.id, submittedAt: t, dueBy: t + this.policy.reviewSlaHours * HOUR_MS,
      decidedBy: null, decision: null, certificateId: null, token: null, appeal: null, purged: false,
    });
    this.idempotency.set(`${actor.id}|${idempotencyKey}`, { digest, requestId });
    this.record('REQUEST_SUBMITTED', actor, requestId, { type, recommendation: advisory.recommendation });
    this.notify(requestId, 'REQUEST_RECEIVED');
    return { ok: true, duplicate: false, requestId, status: STATUS.PENDING_REVIEW, advisory, dueBy: iso(t + this.policy.reviewSlaHours * HOUR_MS) };
  }

  /* ---- review ---- */

  issue(request, actor, via) {
    const t = this.now();
    const key = this.keyRing.signingKey(t);
    if (!key) {
      this.record('SIGNING_UNAVAILABLE', actor, request.requestId, { via });
      return fail('SIGNING_UNAVAILABLE', 'No valid signing key. The request stays in the queue; retry after a key is activated, or use the manual fallback.', { retryable: true });
    }
    const certificateId = `MC-${sha256Hex(`${this.issuerCode}|${request.requestId}`).slice(0, 16).toUpperCase()}`;
    const payload = {
      v: CERTIFICATE_SCHEMA_VERSION,
      id: certificateId,
      t: request.type,
      iss: this.issuerCode,
      sub: request.subjectCommitment,
      c: request.claims,
      iat: iso(t),
      exp: iso(t + CERTIFICATE_TYPES[request.type].validityDays * DAY_MS),
      pol: POLICY_VERSION,
    };
    const token = signCertificate(payload, key);
    this.certs.set(certificateId, { certificateId, requestId: request.requestId, type: request.type, issuedAt: t, expiresAt: Date.parse(payload.exp), keyId: key.keyId, tokenDigest: sha256Hex(token), status: STATUS.ISSUED, token });
    request.status = STATUS.ISSUED;
    request.certificateId = certificateId;
    request.token = token;
    this.record('CERTIFICATE_ISSUED', actor, certificateId, { requestId: request.requestId, keyId: key.keyId, via });
    this.notify(request.requestId, 'CERTIFICATE_READY');
    return { ok: true, certificateId, token, qrPayload: buildQrPayload(token), keyId: key.keyId };
  }

  reviewRequest(requestId, decisionInput, actor) {
    if (!this.can(actor, 'review')) return fail('FORBIDDEN', 'Role may not review requests.');
    const request = this.requests.get(requestId);
    if (!request) return fail('NOT_FOUND', 'Unknown request.');
    const { decision, reasonCode, override } = decisionInput || {};
    if (!['approve', 'reject', 'needs_info'].includes(decision)) return fail('INVALID_INPUT', 'decision must be approve, reject or needs_info.');
    if (request.submittedBy === actor.id) return fail('SELF_REVIEW_FORBIDDEN', 'A reviewer cannot decide a request they submitted.');
    if (request.decision) {
      if (request.decision === decision && request.status === STATUS.ISSUED) return { ok: true, duplicate: true, certificateId: request.certificateId, token: request.token };
      if (request.decision === decision) return { ok: true, duplicate: true, status: request.status };
      return fail('ALREADY_DECIDED', 'This request already has a different decision. Use the appeal path.');
    }
    if (![STATUS.PENDING_REVIEW, STATUS.NEEDS_INFO].includes(request.status)) return fail('INVALID_STATE', 'Request is not awaiting review.');
    if (decision === 'needs_info') {
      request.status = STATUS.NEEDS_INFO;
      this.record('INFO_REQUESTED', actor, requestId, {});
      this.notify(requestId, 'MORE_INFORMATION_NEEDED');
      return { ok: true, status: STATUS.NEEDS_INFO, userMessage: 'The office needs more information to continue. You will be told what to add.' };
    }
    if (decision === 'reject') {
      if (!REJECT_REASONS[reasonCode]) return fail('INVALID_INPUT', 'A rejection needs a reasonCode from REJECT_REASONS.');
      request.status = STATUS.REJECTED;
      request.decision = 'reject';
      request.decidedBy = actor.id;
      request.decidedAt = this.now();
      request.rejectReason = reasonCode;
      this.record('REQUEST_REJECTED', actor, requestId, { reasonCode });
      this.notify(requestId, 'REQUEST_REJECTED');
      return { ok: true, status: STATUS.REJECTED, userMessage: this.explainRejection(request) };
    }
    const needsOverride = request.advisory.recommendation !== 'RECOMMEND_APPROVE';
    let overrideNote = null;
    if (needsOverride) {
      const reason = override && typeof override.reason === 'string' ? override.reason.trim() : '';
      if (reason.length < this.policy.overrideMinLength || findIdentifyingFields({ reason }).length) return fail('OVERRIDE_REQUIRED', 'Approving against the advisory needs a written reason without personal data.');
      overrideNote = reason;
    }
    const issued = this.issue(request, actor, 'review');
    if (!issued.ok) return issued;
    request.decision = 'approve';
    request.decidedBy = actor.id;
    request.decidedAt = this.now();
    if (overrideNote) this.record('OPERATOR_OVERRIDE', actor, requestId, { advisory: request.advisory.recommendation, reason: overrideNote });
    return { ...issued, status: STATUS.ISSUED };
  }

  explainRejection(request) {
    return `Your request was not approved. Reason: ${REJECT_REASONS[request.rejectReason]} `
      + `You can correct the request and apply again, or file an appeal within ${this.policy.appealWindowDays} days. A different officer will review the appeal.`;
  }

  /* ---- appeal ---- */

  fileAppeal(requestId, input, actor) {
    if (!this.can(actor, 'appeal')) return fail('FORBIDDEN', 'Role may not file appeals.');
    const request = this.requests.get(requestId);
    if (!request) return fail('NOT_FOUND', 'Unknown request.');
    if (actor.role === 'citizen' && request.submittedBy !== actor.id) return fail('FORBIDDEN', 'Only the requester can appeal.');
    if (request.status === STATUS.APPEAL_OPEN) return { ok: true, duplicate: true, status: STATUS.APPEAL_OPEN };
    if (request.status !== STATUS.REJECTED) return fail('INVALID_STATE', 'Only a rejected request can be appealed.');
    if (this.now() - request.decidedAt > this.policy.appealWindowDays * DAY_MS) return fail('APPEAL_WINDOW_CLOSED', 'The appeal window has closed. Submit a new request.');
    const grounds = input && typeof input.grounds === 'string' ? input.grounds.trim() : '';
    if (grounds.length < 10 || grounds.length > 500 || !isPrintableAscii(grounds) || findIdentifyingFields({ grounds }).length) return fail('INVALID_INPUT', 'Grounds must be 10-500 plain characters without personal identifiers.');
    request.status = STATUS.APPEAL_OPEN;
    request.appeal = { filedAt: this.now(), filedBy: actor.id, grounds, resolution: null };
    this.record('APPEAL_FILED', actor, requestId, { groundsDigest: sha256Hex(grounds) });
    this.notify(requestId, 'APPEAL_RECEIVED');
    return { ok: true, status: STATUS.APPEAL_OPEN };
  }

  resolveAppeal(requestId, input, actor) {
    if (!this.can(actor, 'resolveAppeal')) return fail('FORBIDDEN', 'Role may not resolve appeals.');
    const request = this.requests.get(requestId);
    if (!request || request.status !== STATUS.APPEAL_OPEN) return fail('INVALID_STATE', 'No open appeal for this request.');
    if (actor.id === request.decidedBy || actor.id === request.submittedBy) return fail('CONFLICT_OF_INTEREST', 'The appeal must be decided by someone who did not submit or decide the request.');
    const outcome = input && input.outcome;
    if (!['uphold', 'overturn'].includes(outcome)) return fail('INVALID_INPUT', 'outcome must be uphold or overturn.');
    if (outcome === 'overturn') {
      const issued = this.issue(request, actor, 'appeal');
      if (!issued.ok) return issued;
      request.appeal.resolution = 'overturned';
      request.decision = 'approve';
      this.record('APPEAL_OVERTURNED', actor, requestId, {});
      return { ...issued, status: STATUS.ISSUED };
    }
    request.status = STATUS.REJECTED;
    request.appeal.resolution = 'upheld';
    request.decidedAt = this.now();
    this.record('APPEAL_UPHELD', actor, requestId, {});
    this.notify(requestId, 'APPEAL_DECIDED');
    return { ok: true, status: STATUS.REJECTED, userMessage: 'The appeal was reviewed by a different officer and the decision stands. You may submit a new request with corrected details.' };
  }

  /* ---- citizen view ---- */

  getRequestView(requestId, actor) {
    const r = this.requests.get(requestId);
    if (!r || !actor || (actor.role === 'citizen' && r.submittedBy !== actor.id)) return fail('NOT_FOUND', 'Unknown request.');
    const messages = {
      PENDING_REVIEW: `Received. A person will review it by ${iso(r.dueBy)}.`,
      NEEDS_INFO: 'The office needs more information. Visit the counter or reply through the helpline.',
      ISSUED: 'Your certificate is ready. Show the QR code, or quote the certificate ID at the ward office.',
      REJECTED: r.rejectReason ? this.explainRejection(r) : 'Not approved.',
      APPEAL_OPEN: 'Your appeal is with a different officer.',
      REVOKED: 'This certificate was withdrawn. Ask the issuing office for the reason.',
    };
    return { ok: true, requestId, status: r.status, message: messages[r.status], certificateId: r.certificateId, appealAvailable: r.status === STATUS.REJECTED };
  }

  /* ---- revocation ---- */

  revokeCertificate(certificateId, input, actor) {
    if (!this.can(actor, 'revoke')) return fail('FORBIDDEN', 'Role may not revoke certificates.');
    const cert = this.certs.get(certificateId);
    if (!cert) return fail('NOT_FOUND', 'Unknown certificate.');
    const reasonCode = input && input.reasonCode;
    if (!REVOKE_REASONS[reasonCode]) return fail('INVALID_INPUT', 'reasonCode must be one of REVOKE_REASONS.');
    if (this.revocations.has(certificateId)) return { ok: true, duplicate: true, revokedAt: iso(this.revocations.get(certificateId).at) };
    const at = this.now();
    this.revocations.set(certificateId, { id: certificateId, at, rc: reasonCode });
    cert.status = STATUS.REVOKED;
    const request = this.requests.get(cert.requestId);
    if (request) request.status = STATUS.REVOKED;
    this.record('CERTIFICATE_REVOKED', actor, certificateId, { reasonCode });
    if (request) this.notify(request.requestId, 'CERTIFICATE_REVOKED');
    return { ok: true, duplicate: false, revokedAt: iso(at) };
  }

  /** Signed snapshot for offline verifiers. */
  publishRevocationList(actor) {
    if (!this.can(actor, 'publishRevocationList')) return fail('FORBIDDEN', 'Role may not publish the list.');
    const t = this.now();
    const key = this.keyRing.signingKey(t);
    if (!key) return fail('SIGNING_UNAVAILABLE', 'No valid signing key.', { retryable: true });
    this.listVersion += 1;
    const entries = [...this.revocations.values()].sort((a, b) => (a.id < b.id ? -1 : 1)).map((e) => ({ id: e.id, at: iso(e.at), rc: e.rc }));
    const body = { v: REVOCATION_LIST_VERSION, issuer: this.issuerCode, version: this.listVersion, thisUpdate: iso(t), nextUpdate: iso(t + this.policy.revocationListTtlHours * HOUR_MS), keyId: key.keyId, entries };
    const list = { ...body, sig: hmacSha256Hex(key.secret, `${REVOCATION_LIST_VERSION}|${canonicalJson(body)}`) };
    this.record('REVOCATION_LIST_PUBLISHED', actor, `rl-${this.listVersion}`, { entries: entries.length, keyId: key.keyId });
    return { ok: true, list };
  }

  /** Online verification against live state (no snapshot needed). */
  verify(token) {
    const result = verifyCertificateToken(token, { keyRing: this.keyRing, revocationList: null, now: this.now() });
    if (result.status !== VERIFY_STATUS.VALID_UNCONFIRMED) return result;
    const rev = this.revocations.get(result.certificate.certificateId);
    if (rev) return verdict(VERIFY_STATUS.REVOKED, { certificate: result.certificate, revokedAt: iso(rev.at), reasonCode: rev.rc });
    return verdict(VERIFY_STATUS.VALID, { certificate: result.certificate });
  }

  /* ---- anchoring ---- */

  /** Merkle root over certificate digests. Contains no subject, claim or token. */
  buildAnchorCommitment(actor) {
    if (!this.can(actor, 'anchor')) return fail('FORBIDDEN', 'Role may not build anchors.');
    const ids = [...this.certs.keys()].sort();
    const items = ids.map((id) => `${id}|${this.certs.get(id).tokenDigest}`);
    const anchor = { schema: 'anchor-1', issuer: this.issuerCode, leafCount: items.length, root: merkleRoot(items), at: iso(this.now()) };
    this.record('ANCHOR_BUILT', actor, anchor.root, { leafCount: items.length });
    return { ok: true, anchor, items };
  }

  inclusionProof(certificateId) {
    const ids = [...this.certs.keys()].sort();
    const index = ids.indexOf(certificateId);
    if (index < 0) return null;
    const items = ids.map((id) => `${id}|${this.certs.get(id).tokenDigest}`);
    return { item: items[index], proof: merkleProof(items, index), root: merkleRoot(items) };
  }

  /* ---- notifications ---- */

  pullNotifications(limit = 50) { return this.outbox.filter((n) => !n.delivered).slice(0, limit).map((n) => ({ ...n })); }

  ackNotifications(ids) {
    const set = new Set(ids);
    let count = 0;
    for (const n of this.outbox) if (set.has(n.id) && !n.delivered) { n.delivered = true; count += 1; }
    return count;
  }

  /* ---- audit and retention ---- */

  exportAudit(actor) {
    if (!this.can(actor, 'readAudit')) return fail('FORBIDDEN', 'Role may not read the audit trail.');
    return { ok: true, events: this.audit.map((e) => ({ ...e })), chain: verifyAuditChain(this.audit) };
  }

  /** Removes claims and commitments of old rejected requests and expired certificates. Keeps digests and status. */
  applyRetention(actor) {
    if (!this.can(actor, 'retention')) return fail('FORBIDDEN', 'Role may not run retention.');
    const t = this.now();
    let requests = 0;
    let certificates = 0;
    for (const r of this.requests.values()) {
      if (r.purged) continue;
      const cert = r.certificateId ? this.certs.get(r.certificateId) : null;
      const rejectedOld = r.status === STATUS.REJECTED && t - r.decidedAt > this.policy.rejectedRetentionDays * DAY_MS;
      const expiredOld = cert && t - cert.expiresAt > this.policy.retentionDaysAfterExpiry * DAY_MS;
      if (rejectedOld || expiredOld) {
        r.claims = null; r.subjectCommitment = null; r.checks = []; r.token = null; r.purged = true;
        if (r.appeal) r.appeal.grounds = null;
        requests += 1;
        if (cert) { cert.token = null; this.revocations.delete(cert.certificateId); certificates += 1; }
      }
    }
    this.record('RETENTION_PURGE', actor, 'registry', { requests, certificates });
    return { ok: true, requests, certificates };
  }
}

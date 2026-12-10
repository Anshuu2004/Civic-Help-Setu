/* global process */
/**
 * api/_lib/documentLogSigning.js
 *
 * Signing-key custody for the document transparency log (#2757).
 *
 * - The private key lives only on the server: DOCUMENT_LOG_SIGNING_KEY holds an Ed25519
 *   private key as a JWK (`{"kty":"OKP","crv":"Ed25519","d":"...","x":"...","kid":"..."}`),
 *   set in the hosting provider's secret store. It is imported as a non-extractable
 *   WebCrypto key and never returned, logged or written anywhere.
 * - The public keyring (DOCUMENT_LOG_PUBLIC_KEYRING, a JSON array of
 *   { keyId, publicKeyHex, validFrom, validTo?, compromisedFrom? }) is what verifiers
 *   trust. GET /api/document-verification/keys publishes it read-only.
 * - On load the signing key must be in the keyring with the same public key, and a probe
 *   signature must verify; otherwise the server refuses to sign (fail closed).
 * - Production and preview without a signing key: no writes (503 signing_unavailable).
 *   Reads keep working with the stored heads, which age into "stale" for verifiers.
 * - Local development and tests without a key: one ephemeral key per process, reported
 *   as `ephemeral: true`. It is never used when the environment is deployed.
 * - A key held in a KMS or HSM is plugged in through `createSigner` (see the doc): the
 *   workflow only needs { keyId, sign(message) -> hex }.
 *
 * Rotation and recovery procedures: docs/document-verification-workflow.md.
 * Generate a key pair offline with: node scripts/document-log-keygen.mjs <keyId>
 */
import { createKeyring, ed25519Verify, generateEd25519Key, sha256Hex } from '../../src/services/documentTransparencyLogService.js';
import { isDeployedEnv } from './documentTransparencyLogStore.js';

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

function base64UrlToHex(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  const b64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const bin = globalThis.atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return toHex(Uint8Array.from(bin, (ch) => ch.charCodeAt(0)));
}

/** Short fingerprint of a public key, for people to compare against a published copy. */
export const keyFingerprint = (publicKeyHex) => sha256Hex(`doc-log-key|${publicKeyHex}`).slice(0, 32).match(/.{4}/g).join(' ');

/** Parse DOCUMENT_LOG_PUBLIC_KEYRING. Returns { ok, keys, error }. */
export function parsePublicKeyring(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return { ok: true, keys: [], error: null };
  try {
    const keys = JSON.parse(String(raw));
    if (!Array.isArray(keys) || keys.length > 50) return { ok: false, keys: [], error: 'keyring_invalid' };
    createKeyring(keys); // throws on a malformed or duplicate key
    return { ok: true, keys: keys.map((k) => ({ keyId: k.keyId, publicKeyHex: k.publicKeyHex, validFrom: k.validFrom, validTo: k.validTo ?? null, compromisedFrom: k.compromisedFrom ?? null })), error: null };
  } catch {
    return { ok: false, keys: [], error: 'keyring_invalid' };
  }
}

/** Import a server signing key from its JWK. Returns { signer, publicKeyHex } or throws { code }. */
export async function signerFromJwk(rawJwk, keyIdOverride = null, subtle = globalThis.crypto && globalThis.crypto.subtle) {
  let jwk;
  try {
    jwk = typeof rawJwk === 'string' ? JSON.parse(rawJwk) : rawJwk;
  } catch {
    throw Object.assign(new Error('signing_key_invalid'), { code: 'signing_key_invalid' });
  }
  const keyId = keyIdOverride || (jwk && jwk.kid);
  if (!jwk || jwk.kty !== 'OKP' || jwk.crv !== 'Ed25519' || typeof jwk.d !== 'string' || typeof keyId !== 'string' || !ID_RE.test(keyId)) {
    throw Object.assign(new Error('signing_key_invalid'), { code: 'signing_key_invalid' });
  }
  const publicKeyHex = base64UrlToHex(jwk.x);
  if (!publicKeyHex) throw Object.assign(new Error('signing_key_invalid'), { code: 'signing_key_invalid' });
  let key;
  try {
    key = await subtle.importKey('jwk', { kty: 'OKP', crv: 'Ed25519', d: jwk.d, x: jwk.x }, { name: 'Ed25519' }, false, ['sign']);
  } catch {
    throw Object.assign(new Error('signing_key_invalid'), { code: 'signing_key_invalid' });
  }
  const signer = { keyId, sign: async (message) => toHex(await subtle.sign({ name: 'Ed25519' }, key, new TextEncoder().encode(message))) };
  return { signer, publicKeyHex };
}

let ephemeral = null;
let cached = { fingerprint: null, value: null };

/**
 * Load the signer and the public keyring from the environment.
 * Returns { signer|null, keyring, keys, ephemeral, error|null, mode }.
 * `error` is a code that the API reports as 503 for writes (reads still work).
 */
export async function loadDocumentLogKeys({ env = process.env || {}, nowMs = () => Date.now(), createSigner = null } = {}) {
  const mode = env.DOCUMENT_LOG_MODE === 'mirror' ? 'mirror' : 'primary';
  const cacheKey = sha256Hex(`${mode}|${env.DOCUMENT_LOG_SIGNING_KEY || ''}|${env.DOCUMENT_LOG_SIGNING_KEY_ID || ''}|${env.DOCUMENT_LOG_PUBLIC_KEYRING || ''}|${isDeployedEnv(env)}|${createSigner ? 'custom' : ''}`);
  if (cached.fingerprint === cacheKey && cached.value) return cached.value;

  const parsed = parsePublicKeyring(env.DOCUMENT_LOG_PUBLIC_KEYRING);
  const result = (value) => {
    cached = { fingerprint: cacheKey, value };
    return value;
  };
  if (!parsed.ok) return result({ signer: null, keyring: createKeyring([]), keys: [], ephemeral: false, error: parsed.error, mode });

  if (mode === 'mirror') {
    // A mirror never signs. It serves the primary's heads, checked against the same keyring.
    return result({ signer: null, keyring: createKeyring(parsed.keys), keys: parsed.keys, ephemeral: false, error: parsed.keys.length ? null : 'keyring_missing', mode });
  }

  let loaded = null;
  try {
    if (createSigner) loaded = await createSigner(env);
    else if (env.DOCUMENT_LOG_SIGNING_KEY) loaded = await signerFromJwk(env.DOCUMENT_LOG_SIGNING_KEY, env.DOCUMENT_LOG_SIGNING_KEY_ID || null);
  } catch (err) {
    return result({ signer: null, keyring: createKeyring(parsed.keys), keys: parsed.keys, ephemeral: false, error: (err && err.code) || 'signing_key_invalid', mode });
  }

  if (loaded) {
    const entry = parsed.keys.find((k) => k.keyId === loaded.signer.keyId);
    if (!entry || entry.publicKeyHex !== loaded.publicKeyHex) {
      return result({ signer: null, keyring: createKeyring(parsed.keys), keys: parsed.keys, ephemeral: false, error: 'signing_key_not_in_keyring', mode });
    }
    const probe = `doc-log-probe|${loaded.signer.keyId}`;
    const good = await ed25519Verify(entry.publicKeyHex, probe, await loaded.signer.sign(probe));
    if (!good) return result({ signer: null, keyring: createKeyring(parsed.keys), keys: parsed.keys, ephemeral: false, error: 'signing_key_probe_failed', mode });
    return result({ signer: loaded.signer, keyring: createKeyring(parsed.keys), keys: parsed.keys, ephemeral: false, error: null, mode });
  }

  if (isDeployedEnv(env)) {
    return result({ signer: null, keyring: createKeyring(parsed.keys), keys: parsed.keys, ephemeral: false, error: 'signing_unavailable', mode });
  }

  // Development only: an ephemeral key for this process. Heads signed with it mean nothing elsewhere.
  if (!ephemeral) {
    const key = await generateEd25519Key(`dev-ephemeral-${toHex(globalThis.crypto.getRandomValues(new Uint8Array(4)))}`);
    ephemeral = { keyId: key.keyId, publicKeyHex: key.publicKeyHex, signer: key.signer, validFrom: nowMs() - 60 * 1000 };
  }
  const keys = [...parsed.keys.filter((k) => k.keyId !== ephemeral.keyId), { keyId: ephemeral.keyId, publicKeyHex: ephemeral.publicKeyHex, validFrom: ephemeral.validFrom, validTo: null, compromisedFrom: null }];
  return result({ signer: ephemeral.signer, keyring: createKeyring(keys), keys, ephemeral: true, error: null, mode });
}

export function resetDocumentLogKeysForTests() {
  ephemeral = null;
  cached = { fingerprint: null, value: null };
}

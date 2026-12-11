/* global process */
/**
 * Generate an Ed25519 signing key for the document transparency log (#2757).
 *
 * Run it on a trusted machine, not in CI:
 *   node scripts/document-log-keygen.mjs <keyId> [validFromIso]
 *
 * It prints two things and writes nothing to disk:
 *   1. the PRIVATE key as a JWK: store it as DOCUMENT_LOG_SIGNING_KEY in the hosting
 *      provider's secret store (or import it into a KMS/HSM). Never commit it, never paste
 *      it into a ticket or chat, never prefix it with VITE_.
 *   2. the PUBLIC keyring entry: add it to DOCUMENT_LOG_PUBLIC_KEYRING (and to
 *      VITE_DOCUMENT_LOG_PUBLIC_KEYS if the app pins keys), and publish it with its
 *      fingerprint on the issuer's official channel.
 *
 * Rotation and recovery: docs/document-verification-workflow.md.
 */
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const keyId = process.argv[2];
const validFrom = process.argv[3] || new Date().toISOString();
if (!keyId || !ID_RE.test(keyId) || !Number.isFinite(Date.parse(validFrom))) {
  console.error('Usage: node scripts/document-log-keygen.mjs <keyId> [validFromIso]   (keyId: letters, digits, _ . -)');
  process.exit(64);
}

const { subtle } = globalThis.crypto;
const pair = await subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
const jwk = await subtle.exportKey('jwk', pair.privateKey);
const publicKeyHex = [...new Uint8Array(await subtle.exportKey('raw', pair.publicKey))].map((b) => b.toString(16).padStart(2, '0')).join('');
const { keyFingerprint } = await import('../api/_lib/documentLogSigning.js');

console.log('# 1. PRIVATE signing key. Secret store only (DOCUMENT_LOG_SIGNING_KEY). Do not commit or share.');
console.log(JSON.stringify({ kty: 'OKP', crv: 'Ed25519', d: jwk.d, x: jwk.x, kid: keyId }));
console.log('');
console.log('# 2. PUBLIC keyring entry. Add to DOCUMENT_LOG_PUBLIC_KEYRING and publish.');
console.log(JSON.stringify({ keyId, publicKeyHex, validFrom: new Date(Date.parse(validFrom)).toISOString() }));
console.log(`# Fingerprint to publish next to it: ${keyFingerprint(publicKeyHex)}`);

/* global process, Buffer */
/**
 * api/_lib/formOcrReviewSecrets.js
 *
 * Keys for the government-form OCR review API (#2755). One server secret,
 * FORM_OCR_REVIEW_SECRET (at least 32 characters), is split with HMAC-SHA256 into:
 *   - a hashing key: pseudonymous account references (`act-...`), submission ids and the
 *     hashes of receipt codes. The account id and the receipt code are never stored.
 *   - an encryption key: AES-256-GCM sealing of the stored form values. The submission id is
 *     bound as additional authenticated data, so sealed values cannot be moved to another record.
 *
 * Fail closed: in production and preview (NODE_ENV=production or VERCEL_ENV=production|preview)
 * a missing or short secret makes the API answer 503 and store nothing. In local development
 * and tests an ephemeral random secret is used per process (values cannot be read after a
 * restart, which matches the in-memory store used there).
 */
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

export const MIN_SECRET_LENGTH = 32;
export const SEALED_VERSION = 1;
const ALG = 'aes-256-gcm';

export const isDeployedEnv = (env) => env.NODE_ENV === 'production' || env.VERCEL_ENV === 'production' || env.VERCEL_ENV === 'preview';

let developmentSecret = null;

/** { ok:true, secret, ephemeral } or { ok:false } when the deployment has no usable secret. */
export function resolveFormReviewSecret(env = process.env || {}) {
  const raw = typeof env.FORM_OCR_REVIEW_SECRET === 'string' ? env.FORM_OCR_REVIEW_SECRET.trim() : '';
  if (raw.length >= MIN_SECRET_LENGTH) return { ok: true, secret: raw, ephemeral: false };
  if (isDeployedEnv(env)) return { ok: false };
  if (!developmentSecret) developmentSecret = randomBytes(32).toString('hex');
  return { ok: true, secret: developmentSecret, ephemeral: true };
}

export function createServerFormReviewCrypto(secret) {
  if (typeof secret !== 'string' || secret.length < MIN_SECRET_LENGTH) throw new Error('secret too short');
  const derive = (label) => createHmac('sha256', secret).update(`form-ocr-review:${label}:v1`).digest();
  const hashKey = derive('hash');
  const encKey = derive('enc');

  const keyedHash = (purpose, input) => createHmac('sha256', hashKey).update(`${purpose}:${input}`).digest('hex');

  return {
    keyedHash,
    actorRef: (actorId) => `act-${keyedHash('actor', actorId).slice(0, 24)}`,
    randomBytes: (n) => new Uint8Array(randomBytes(n)),
    sealer: {
      mode: ALG,
      seal(value, aad) {
        const iv = randomBytes(12);
        const cipher = createCipheriv(ALG, encKey, iv);
        cipher.setAAD(Buffer.from(String(aad), 'utf8'));
        const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
        return { v: SEALED_VERSION, alg: ALG, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') };
      },
      open(sealed, aad) {
        if (!sealed || sealed.v !== SEALED_VERSION || sealed.alg !== ALG) throw new Error('unsupported sealed value');
        const decipher = createDecipheriv(ALG, encKey, Buffer.from(String(sealed.iv), 'base64'));
        decipher.setAAD(Buffer.from(String(aad), 'utf8'));
        decipher.setAuthTag(Buffer.from(String(sealed.tag), 'base64'));
        const plain = Buffer.concat([decipher.update(Buffer.from(String(sealed.data), 'base64')), decipher.final()]);
        return JSON.parse(plain.toString('utf8'));
      },
    },
  };
}

export function resetDevelopmentFormReviewSecretForTests() {
  developmentSecret = null;
}

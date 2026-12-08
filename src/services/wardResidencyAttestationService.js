/**
 * Selective-disclosure ward residency attestation engine (#2761).
 *
 * A pure, in-process, dependency-free engine that lets an authorised issuer attest
 * ward/zone membership for local-service routing WITHOUT any identity document,
 * name, address or ID number entering the system.
 *
 *  - Issuer side: `issue` signs a credential that holds only salted commitments to
 *    the ward and zone, an opaque holder anchor (hash-chain tip) and a status index.
 *    The engine does NOT retain the claim values or salts; they go to the holder.
 *  - Holder side (client): `createHolderWallet` and `buildPresentation` reveal only
 *    the claims the verifier asked for, bound to a single-use verifier challenge and
 *    to a one-time hash-chain element (so a copied credential cannot be presented).
 *  - Verifier side: `verify` checks signature, key status, expiry, revocation list
 *    freshness, challenge, holder proof and commitments, and returns an ADVISORY
 *    result. Every failure becomes "refer_to_counter" and a human review item. This
 *    module never returns a denial and never penalises anyone on its own.
 *  - Non-digital alternative: `recordCounterVerification` gives a clerk-confirmed
 *    outcome with the same standing as a digital proof.
 *  - Review, correction and appeal: queue, resolution, appeal with separation of
 *    duties, user-facing explanations.
 *  - Governance: role-based access, versioned policy and signing keys with rotation,
 *    hash-chained audit events (no personal data), retention purge, erasure by holder
 *    anchor, retries with injectable transport, degraded mode when the revocation
 *    list is stale.
 *
 * PROTOTYPE NOTICE: the signature is a nested keyed SHA-256 digest (HMAC-style)
 * using a shared secret per issuer key. It shows the data flow and failure handling.
 * A real deployment must replace `keyedDigest` with asymmetric signatures held in an
 * HSM/KMS. Nothing here grants statutory authority, and no data touches a chain.
 */

import { sha256Hex, canonicalStringify } from './privacyIntegrityService.js';

export const ATTESTATION_SCHEMA_VERSION = 'ward-residency-attestation/1';
export const POLICY_VERSION = 'residency-policy/2026-12-08';
export const AUDIT_GENESIS = '0'.repeat(64);

export const ROLES = Object.freeze({
  ISSUER_OFFICER: 'issuer_officer',
  KEY_CUSTODIAN: 'key_custodian',
  VERIFIER_SERVICE: 'verifier_service',
  COUNTER_CLERK: 'counter_clerk',
  REVIEWER: 'reviewer',
  APPEALS_OFFICER: 'appeals_officer',
  APPLICANT: 'applicant',
  AUDITOR: 'auditor',
});

const PERMISSIONS = Object.freeze({
  issue: [ROLES.ISSUER_OFFICER],
  revoke: [ROLES.ISSUER_OFFICER],
  rotateKey: [ROLES.KEY_CUSTODIAN],
  revokeKey: [ROLES.KEY_CUSTODIAN],
  createChallenge: [ROLES.VERIFIER_SERVICE],
  verify: [ROLES.VERIFIER_SERVICE],
  counterVerify: [ROLES.COUNTER_CLERK],
  listReviews: [ROLES.REVIEWER, ROLES.APPEALS_OFFICER],
  resolveReview: [ROLES.REVIEWER],
  fileAppeal: [ROLES.APPLICANT],
  decideAppeal: [ROLES.APPEALS_OFFICER],
  readAudit: [ROLES.AUDITOR],
  purge: [ROLES.KEY_CUSTODIAN],
  erase: [ROLES.KEY_CUSTODIAN],
});

export const REASONS = Object.freeze({
  OK: 'ok',
  BAD_SCHEMA: 'bad_schema',
  CHALLENGE_UNKNOWN: 'challenge_unknown',
  CHALLENGE_EXPIRED: 'challenge_expired',
  CHALLENGE_REUSED: 'challenge_reused',
  VERIFIER_MISMATCH: 'verifier_mismatch',
  CREDENTIAL_UNKNOWN: 'credential_unknown',
  SIGNATURE_INVALID: 'signature_invalid',
  KEY_UNKNOWN: 'key_unknown',
  KEY_REVOKED: 'key_revoked',
  KEY_EXPIRED: 'key_expired',
  EXPIRED: 'credential_expired',
  NOT_YET_VALID: 'credential_not_yet_valid',
  REVOKED: 'credential_revoked',
  STATUS_STALE: 'status_list_stale',
  HOLDER_PROOF_INVALID: 'holder_proof_invalid',
  CLAIM_NOT_DISCLOSED: 'claim_not_disclosed',
  CLAIM_MISMATCH: 'claim_mismatch',
  WARD_MISMATCH: 'ward_mismatch',
  RATE_LIMITED: 'rate_limited',
});

export const OUTCOMES = Object.freeze({
  VERIFIED: 'verified',
  VERIFIED_AT_COUNTER: 'verified_at_counter',
  REFER_TO_COUNTER: 'refer_to_counter',
});

export const DEFAULT_POLICY = Object.freeze({
  maxValidityDays: 365,
  defaultValidityDays: 180,
  challengeTtlMs: 5 * 60 * 1000,
  statusMaxAgeMs: 24 * 60 * 60 * 1000,
  maxChallengesPerMinutePerVerifier: 60,
  maxFailuresPerCredentialPerHour: 5,
  maxChainSkip: 4,
  chainLength: 32,
  expiredCredentialRetentionDays: 30,
  resolvedReviewRetentionDays: 90,
  auditMaxEvents: 10000,
  maxReviews: 10000,
  appealMessageMax: 500,
  noteMax: 500,
});

const DAY_MS = 24 * 60 * 60 * 1000;
const HEX64 = /^[0-9a-f]{64}$/;
const CODE = /^[A-Z0-9][A-Z0-9-]{1,15}$/;
const ID = /^[A-Za-z0-9_.:-]{1,64}$/;
const CLAIM_NAMES = Object.freeze(['ward', 'zone']);

export class AttestationError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'AttestationError';
    this.code = code;
  }
}

/** Synthetic, clearly labelled prototype keys. Not real secrets. */
export const SYNTHETIC_ISSUER_KEYS = Object.freeze([
  Object.freeze({
    issuerId: 'issuer-synthetic-ward-office-a',
    keyId: 'key-synthetic-a-v1',
    version: 1,
    secret: 'synthetic-prototype-secret-a-v1-not-a-real-key',
    status: 'active',
    wardScope: Object.freeze(['W-01', 'W-02', 'W-03']),
  }),
]);

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

function toHexKeyBlock(secret, padByte) {
  const base = sha256Hex(`key-block:${secret}`);
  let out = '';
  for (let i = 0; i < base.length; i += 2) {
    out += (parseInt(base.slice(i, i + 2), 16) ^ padByte).toString(16).padStart(2, '0');
  }
  return out;
}

/** HMAC-style nested keyed digest (prototype MAC, see PROTOTYPE NOTICE). */
export function keyedDigest(secret, message) {
  const inner = sha256Hex(toHexKeyBlock(secret, 0x36) + String(message));
  return sha256Hex(toHexKeyBlock(secret, 0x5c) + inner);
}

function commit(kind, value, salt) {
  return sha256Hex(`claim:${kind}:${salt}:${value}`);
}

function constantTimeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function hashTimes(value, times) {
  let v = value;
  for (let i = 0; i < times; i += 1) v = sha256Hex(v);
  return v;
}

function defaultRandomHex(bytes = 16) {
  const c = globalThis.crypto;
  if (!c || typeof c.getRandomValues !== 'function') {
    throw new AttestationError('no_random_source', 'A random source is required');
  }
  const arr = new Uint8Array(bytes);
  c.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------------------------------------------------------------------------
// Holder (client-side) helpers
// ---------------------------------------------------------------------------

/**
 * Creates a holder wallet from a secret seed that never leaves the device.
 * The anchor is the tip of a one-time hash chain; each presentation reveals the
 * next element toward the seed, so copying a presentation or a credential file is
 * useless. Presentations of the same credential are linkable by anchor (documented).
 */
export function createHolderWallet({ seed, chainLength = DEFAULT_POLICY.chainLength } = {}) {
  if (typeof seed !== 'string' || seed.length < 16) {
    throw new AttestationError('bad_seed', 'seed must be a string of at least 16 characters');
  }
  if (!Number.isInteger(chainLength) || chainLength < 2 || chainLength > 256) {
    throw new AttestationError('bad_chain_length', 'chainLength must be an integer in 2..256');
  }
  const chain = [sha256Hex(`holder-chain:${seed}`)];
  for (let i = 1; i <= chainLength; i += 1) chain.push(sha256Hex(chain[i - 1]));
  const anchor = chain[chainLength];
  let used = 0;
  return Object.freeze({
    anchor,
    chainLength,
    /** Returns the next one-time reveal, or throws when the chain is exhausted. */
    nextReveal() {
      if (used >= chainLength) throw new AttestationError('chain_exhausted', 'Wallet chain used up; request a new credential');
      used += 1;
      return { index: used, value: chain[chainLength - used] };
    },
    remaining() {
      return chainLength - used;
    },
  });
}

/**
 * Builds a presentation that discloses only the requested claims.
 * `holderPackage` is what `issue` returned for the holder: { claims, salts }.
 */
export function buildPresentation({ credential, holderPackage, wallet, disclose, challenge }) {
  if (!credential || !holderPackage || !wallet || !challenge) {
    throw new AttestationError(REASONS.BAD_SCHEMA, 'credential, holderPackage, wallet and challenge are required');
  }
  if (!Array.isArray(disclose) || disclose.some((c) => !CLAIM_NAMES.includes(c))) {
    throw new AttestationError(REASONS.BAD_SCHEMA, `disclose must list claims from ${CLAIM_NAMES.join(', ')}`);
  }
  const disclosed = {};
  for (const name of new Set(disclose)) {
    disclosed[name] = { value: holderPackage.claims[name], salt: holderPackage.salts[name] };
  }
  return {
    schemaVersion: ATTESTATION_SCHEMA_VERSION,
    credential,
    disclosed,
    challengeId: challenge.challengeId,
    verifierId: challenge.verifierId,
    nonce: challenge.nonce,
    chainReveal: wallet.nextReveal(),
  };
}

// ---------------------------------------------------------------------------
// User-facing explanations (plain language, non-accusatory, always with next step)
// ---------------------------------------------------------------------------

const EXPLANATIONS = Object.freeze({
  [REASONS.OK]: 'Your ward was confirmed. Nothing else about you was shared.',
  [REASONS.BAD_SCHEMA]: 'We could not read the proof from your device. Please try again or visit the service counter, where staff can confirm your ward in person.',
  [REASONS.CHALLENGE_UNKNOWN]: 'This check was not started in the normal way. Please start again or visit the service counter.',
  [REASONS.CHALLENGE_EXPIRED]: 'The check took too long and timed out. Please try again, or visit the service counter.',
  [REASONS.CHALLENGE_REUSED]: 'This check was already used once. Please start a new one, or visit the service counter.',
  [REASONS.VERIFIER_MISMATCH]: 'The proof was prepared for a different service. Please start again from this service, or visit the service counter.',
  [REASONS.CREDENTIAL_UNKNOWN]: 'We do not have a record of this proof. A staff member can check it with you at the service counter.',
  [REASONS.SIGNATURE_INVALID]: 'We could not confirm that the issuing office signed this proof. A staff member can check it with you at the service counter.',
  [REASONS.KEY_UNKNOWN]: 'We could not match this proof to an issuing office key. A staff member can check it with you at the service counter.',
  [REASONS.KEY_REVOKED]: 'The signing key for this proof was withdrawn by the issuing office. Please ask the issuing office for a new proof, or visit the service counter.',
  [REASONS.KEY_EXPIRED]: 'The signing key for this proof is no longer valid. Please ask the issuing office for a new proof, or visit the service counter.',
  [REASONS.EXPIRED]: 'This proof has expired. Please ask the issuing office for a new one, or visit the service counter.',
  [REASONS.NOT_YET_VALID]: 'This proof is not valid yet. Please try again later, or visit the service counter.',
  [REASONS.REVOKED]: 'The issuing office has withdrawn this proof. This may be a correction, not a finding about you. You can ask for a review or visit the service counter.',
  [REASONS.STATUS_STALE]: 'Our list of withdrawn proofs is temporarily out of date, so we cannot rely on automatic checking right now. Please visit the service counter; your request has been queued for staff.',
  [REASONS.HOLDER_PROOF_INVALID]: 'We could not confirm the proof came from your device. Please try again, or visit the service counter.',
  [REASONS.CLAIM_NOT_DISCLOSED]: 'The proof did not include the detail this service needs. Please try again and allow sharing your ward only, or visit the service counter.',
  [REASONS.CLAIM_MISMATCH]: 'The shared detail did not match the proof. Please try again, or visit the service counter.',
  [REASONS.WARD_MISMATCH]: 'The ward on your proof differs from the ward this service covers. This is not a penalty; a staff member can confirm the right office for you.',
  [REASONS.RATE_LIMITED]: 'There were several unsuccessful tries in a short time. Please wait a little or visit the service counter.',
});

const APPEAL_PATH = 'You can ask for a human review at any time. Visit the service counter or file an appeal with the reference shown. A different officer will look at it.';

export function explainOutcome(reasonCode) {
  const text = EXPLANATIONS[reasonCode] || EXPLANATIONS[REASONS.BAD_SCHEMA];
  return reasonCode === REASONS.OK ? text : `${text} ${APPEAL_PATH}`;
}

// ---------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------

function assertId(value, field) {
  if (typeof value !== 'string' || !ID.test(value)) {
    throw new AttestationError(REASONS.BAD_SCHEMA, `${field} must match ${ID}`);
  }
}

function assertCode(value, field) {
  if (typeof value !== 'string' || !CODE.test(value)) {
    throw new AttestationError(REASONS.BAD_SCHEMA, `${field} must be an upper-case code such as W-01`);
  }
}

function rejectUnknownFields(obj, allowed, label) {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) {
      throw new AttestationError('unknown_field', `${label} does not accept field "${key}" (data minimisation)`);
    }
  }
}

export function createResidencyAttestationEngine({
  issuerKeys = SYNTHETIC_ISSUER_KEYS,
  policy = {},
  now = () => Date.now(),
  randomHex = defaultRandomHex,
  onEvent = null,
} = {}) {
  const cfg = { ...DEFAULT_POLICY, ...policy };
  const keys = new Map();
  for (const k of issuerKeys) {
    keys.set(k.keyId, { ...k, wardScope: [...(k.wardScope || [])], notAfter: k.notAfter ?? null });
  }

  const credentials = new Map(); // credentialId -> { credential, createdAt }
  const idempotency = new Map(); // `${issuerActor}:${key}` -> credentialId
  const revoked = new Set(); // status indexes
  const chainState = new Map(); // credentialId -> { index, value }
  const challenges = new Map(); // challengeId -> challenge
  const challengeRate = new Map(); // verifierId -> [timestamps]
  const failures = new Map(); // credentialId -> [timestamps]
  const reviews = new Map(); // reviewId -> item
  const appeals = new Map(); // appealId -> item
  const audit = [];
  let statusIndexCounter = 0;
  let seq = 0;
  let statusListVersion = 1;
  let statusSyncedAt = now();
  let degraded = false;

  function emit(type, fields = {}) {
    const prevHash = audit.length ? audit[audit.length - 1].hash : AUDIT_GENESIS;
    seq += 1;
    const body = { seq, at: now(), type, policyVersion: POLICY_VERSION, ...fields };
    const entry = { ...body, prevHash, hash: sha256Hex(prevHash + canonicalStringify(body)) };
    audit.push(entry);
    if (audit.length > cfg.auditMaxEvents) audit.shift();
    if (typeof onEvent === 'function') {
      try {
        onEvent({ ...entry });
      } catch {
        // observers must never break the engine
      }
    }
    return entry;
  }

  function authorize(actor, action) {
    if (!actor || typeof actor !== 'object' || !ID.test(String(actor.id || ''))) {
      throw new AttestationError('unauthenticated', 'actor.id is required');
    }
    if (!PERMISSIONS[action].includes(actor.role)) {
      emit('access_denied', { action, actorId: actor.id, role: String(actor.role).slice(0, 32) });
      throw new AttestationError('forbidden', `role ${actor.role} may not ${action}`);
    }
  }

  function signableBody(c) {
    return canonicalStringify({
      schemaVersion: c.schemaVersion,
      credentialId: c.credentialId,
      issuerId: c.issuerId,
      keyId: c.keyId,
      issuedAt: c.issuedAt,
      expiresAt: c.expiresAt,
      statusIndex: c.statusIndex,
      holderAnchor: c.holderAnchor,
      chainLength: c.chainLength,
      claimCommitments: c.claimCommitments,
    });
  }

  // -------------------------------------------------------------------- issue
  function issue(actor, input) {
    authorize(actor, 'issue');
    if (!input || typeof input !== 'object') throw new AttestationError(REASONS.BAD_SCHEMA, 'input required');
    rejectUnknownFields(input, ['issuerId', 'keyId', 'holderAnchor', 'chainLength', 'wardCode', 'zoneCode', 'validityDays', 'idempotencyKey'], 'issue');
    assertId(input.issuerId, 'issuerId');
    assertId(input.keyId, 'keyId');
    assertId(input.idempotencyKey, 'idempotencyKey');
    assertCode(input.wardCode, 'wardCode');
    assertCode(input.zoneCode, 'zoneCode');
    if (!HEX64.test(String(input.holderAnchor))) {
      throw new AttestationError(REASONS.BAD_SCHEMA, 'holderAnchor must be a 64 character lowercase hex digest');
    }
    const chainLength = input.chainLength ?? cfg.chainLength;
    if (!Number.isInteger(chainLength) || chainLength < 2 || chainLength > 256) {
      throw new AttestationError(REASONS.BAD_SCHEMA, 'chainLength must be an integer in 2..256');
    }
    const validityDays = input.validityDays ?? cfg.defaultValidityDays;
    if (!Number.isInteger(validityDays) || validityDays < 1 || validityDays > cfg.maxValidityDays) {
      throw new AttestationError(REASONS.BAD_SCHEMA, `validityDays must be an integer in 1..${cfg.maxValidityDays}`);
    }
    const key = keys.get(input.keyId);
    if (!key || key.issuerId !== input.issuerId) throw new AttestationError(REASONS.KEY_UNKNOWN, 'unknown issuer key');
    if (key.status !== 'active') throw new AttestationError(REASONS.KEY_REVOKED, 'issuer key is not active');
    if (key.wardScope.length && !key.wardScope.includes(input.wardCode)) {
      emit('issue_out_of_scope', { actorId: actor.id, keyId: key.keyId });
      throw new AttestationError('out_of_scope', 'issuer key is not authorised for this ward');
    }

    const idemKey = `${actor.id}:${input.idempotencyKey}`;
    const existingId = idempotency.get(idemKey);
    if (existingId) {
      const prior = credentials.get(existingId);
      if (prior) return { credential: prior.credential, holderPackage: null, replayed: true };
    }

    const t = now();
    const credentialId = `cred-${sha256Hex(`${input.holderAnchor}:${input.idempotencyKey}:${key.keyId}`).slice(0, 24)}`;
    const salts = { ward: randomHex(16), zone: randomHex(16) };
    const claims = { ward: input.wardCode, zone: input.zoneCode };
    const credential = {
      schemaVersion: ATTESTATION_SCHEMA_VERSION,
      credentialId,
      issuerId: key.issuerId,
      keyId: key.keyId,
      issuedAt: t,
      expiresAt: t + validityDays * DAY_MS,
      statusIndex: statusIndexCounter,
      holderAnchor: input.holderAnchor,
      chainLength,
      claimCommitments: {
        ward: commit('ward', claims.ward, salts.ward),
        zone: commit('zone', claims.zone, salts.zone),
      },
    };
    statusIndexCounter += 1;
    credential.mac = keyedDigest(key.secret, signableBody(credential));
    credentials.set(credentialId, { credential, createdAt: t });
    idempotency.set(idemKey, credentialId);
    chainState.set(credentialId, { index: 0, value: input.holderAnchor });
    emit('credential_issued', { actorId: actor.id, credentialId, keyId: key.keyId, keyVersion: key.version });
    // The claims and salts are returned once for the holder and never stored here.
    return { credential, holderPackage: { claims, salts }, replayed: false };
  }

  // ------------------------------------------------------------------- revoke
  function revoke(actor, credentialId, { reason = 'issuer_correction' } = {}) {
    authorize(actor, 'revoke');
    const rec = credentials.get(credentialId);
    if (!rec) throw new AttestationError(REASONS.CREDENTIAL_UNKNOWN, 'unknown credential');
    if (revoked.has(rec.credential.statusIndex)) return { changed: false, statusListVersion };
    revoked.add(rec.credential.statusIndex);
    statusListVersion += 1;
    statusSyncedAt = now();
    emit('credential_revoked', { actorId: actor.id, credentialId, reason: String(reason).slice(0, 64) });
    return { changed: true, statusListVersion };
  }

  // ----------------------------------------------------------------- key mgmt
  function rotateKey(actor, { issuerId, newKeyId, secret, wardScope = [] }) {
    authorize(actor, 'rotateKey');
    assertId(issuerId, 'issuerId');
    assertId(newKeyId, 'newKeyId');
    if (typeof secret !== 'string' || secret.length < 16) throw new AttestationError(REASONS.BAD_SCHEMA, 'secret too short');
    if (keys.has(newKeyId)) throw new AttestationError(REASONS.BAD_SCHEMA, 'keyId already exists');
    let version = 1;
    for (const k of keys.values()) {
      if (k.issuerId === issuerId) {
        version = Math.max(version, k.version + 1);
        if (k.status === 'active') k.status = 'retired';
      }
    }
    wardScope.forEach((w) => assertCode(w, 'wardScope'));
    keys.set(newKeyId, { issuerId, keyId: newKeyId, version, secret, status: 'active', wardScope: [...wardScope], notAfter: null });
    emit('key_rotated', { actorId: actor.id, issuerId, keyId: newKeyId, keyVersion: version });
    return { keyId: newKeyId, version };
  }

  function revokeKey(actor, keyId) {
    authorize(actor, 'revokeKey');
    const k = keys.get(keyId);
    if (!k) throw new AttestationError(REASONS.KEY_UNKNOWN, 'unknown key');
    k.status = 'revoked';
    emit('key_revoked', { actorId: actor.id, keyId });
    return { keyId, status: 'revoked' };
  }

  // ------------------------------------------------------------ status / sync
  /**
   * Refreshes the revocation list from an injectable transport with bounded retries.
   * On failure the previous list is kept and degraded mode is switched on.
   */
  async function syncStatusList(fetchStatus, { retries = 2, sleep = async () => {} } = {}) {
    let lastError = null;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        const result = await fetchStatus();
        if (!result || !Array.isArray(result.revokedIndexes) || !result.revokedIndexes.every((n) => Number.isInteger(n) && n >= 0)) {
          throw new Error('malformed status list');
        }
        for (const n of result.revokedIndexes) revoked.add(n);
        statusListVersion += 1;
        statusSyncedAt = now();
        degraded = false;
        emit('status_synced', { attempt, count: revoked.size });
        return { ok: true, attempts: attempt + 1, degraded };
      } catch (err) {
        lastError = err;
        if (attempt < retries) await sleep(100 * 2 ** attempt);
      }
    }
    degraded = true;
    emit('status_sync_failed', { attempts: retries + 1, error: String(lastError && lastError.message).slice(0, 80) });
    return { ok: false, attempts: retries + 1, degraded };
  }

  function isStatusStale() {
    return degraded || now() - statusSyncedAt > cfg.statusMaxAgeMs;
  }

  // --------------------------------------------------------------- challenges
  function createChallenge(actor, { verifierId, purpose = 'ward_routing', expectedWard = null }) {
    authorize(actor, 'createChallenge');
    assertId(verifierId, 'verifierId');
    if (purpose !== 'ward_routing') throw new AttestationError('purpose_not_allowed', 'purpose limitation: only ward_routing is supported');
    if (expectedWard !== null) assertCode(expectedWard, 'expectedWard');
    const t = now();
    const recent = (challengeRate.get(verifierId) || []).filter((x) => t - x < 60000);
    if (recent.length >= cfg.maxChallengesPerMinutePerVerifier) {
      emit('challenge_rate_limited', { verifierId });
      throw new AttestationError(REASONS.RATE_LIMITED, 'too many challenges');
    }
    recent.push(t);
    challengeRate.set(verifierId, recent);
    const nonce = randomHex(16);
    const challengeId = `chal-${sha256Hex(`${verifierId}:${nonce}:${t}`).slice(0, 24)}`;
    const challenge = { challengeId, verifierId, nonce, purpose, expectedWard, createdAt: t, expiresAt: t + cfg.challengeTtlMs, used: false };
    challenges.set(challengeId, challenge);
    return { challengeId, verifierId, nonce, expiresAt: challenge.expiresAt, requestedClaims: ['ward'] };
  }

  // ------------------------------------------------------------------- verify
  function recordFailure(credentialId) {
    const t = now();
    if (!credentials.has(credentialId)) return; // never key memory by attacker-supplied ids
    const list = (failures.get(credentialId) || []).filter((x) => t - x < 3600000);
    list.push(t);
    failures.set(credentialId, list);
  }

  function referral(reasonCode, { credentialId = null, verifierId = null, decisionSeed }) {
    const decisionId = `dec-${sha256Hex(`${decisionSeed}:${reasonCode}:${seq}`).slice(0, 20)}`;
    const reviewId = `rev-${sha256Hex(decisionId).slice(0, 20)}`;
    const queueFull = reviews.size >= cfg.maxReviews;
    if (queueFull) emit('review_queue_full', { reviewId });
    else reviews.set(reviewId, {
      reviewId,
      decisionId,
      credentialId,
      verifierId,
      reasonCode,
      status: 'open',
      createdAt: now(),
      resolvedAt: null,
      resolution: null,
      resolverId: null,
      note: null,
    });
    emit('referred_to_counter', { decisionId, reviewId, credentialId, reasonCode });
    return {
      outcome: OUTCOMES.REFER_TO_COUNTER,
      advisory: true,
      reasonCode,
      decisionId,
      reviewId,
      explanation: explainOutcome(reasonCode),
      policyVersion: POLICY_VERSION,
      disclosed: {},
    };
  }

  /** Verifies a presentation. Returns an advisory result; never a denial. */
  function verify(actor, presentation) {
    authorize(actor, 'verify');
    const p = presentation;
    if (!p || typeof p !== 'object' || p.schemaVersion !== ATTESTATION_SCHEMA_VERSION || !p.credential || typeof p.credential !== 'object') {
      return referral(REASONS.BAD_SCHEMA, { decisionSeed: 'bad-schema' });
    }
    const c = p.credential;
    const credentialId = typeof c.credentialId === 'string' ? c.credentialId : null;
    const seed = `${p.challengeId}:${credentialId}`;
    const fail = (reason) => {
      if (credentialId) recordFailure(credentialId);
      return referral(reason, { credentialId, verifierId: p.verifierId || null, decisionSeed: seed });
    };

    // Challenge checks: consumed on first sight so a replayed or failed attempt cannot be retried.
    const ch = challenges.get(p.challengeId);
    if (!ch) return fail(REASONS.CHALLENGE_UNKNOWN);
    if (ch.used) return fail(REASONS.CHALLENGE_REUSED);
    ch.used = true;
    if (ch.verifierId !== p.verifierId || !constantTimeEqual(ch.nonce, String(p.nonce))) return fail(REASONS.VERIFIER_MISMATCH);
    const t = now();
    if (t > ch.expiresAt) return fail(REASONS.CHALLENGE_EXPIRED);

    if (credentialId && (failures.get(credentialId) || []).filter((x) => t - x < 3600000).length >= cfg.maxFailuresPerCredentialPerHour) {
      return fail(REASONS.RATE_LIMITED);
    }

    const stored = credentialId ? credentials.get(credentialId) : null;
    if (!stored) return fail(REASONS.CREDENTIAL_UNKNOWN);
    const key = keys.get(c.keyId);
    if (!key || key.issuerId !== c.issuerId) return fail(REASONS.KEY_UNKNOWN);
    if (key.status === 'revoked') return fail(REASONS.KEY_REVOKED);
    if (key.notAfter !== null && t > key.notAfter) return fail(REASONS.KEY_EXPIRED);
    if (!constantTimeEqual(keyedDigest(key.secret, signableBody(c)), String(c.mac))) return fail(REASONS.SIGNATURE_INVALID);
    if (canonicalStringify(stored.credential) !== canonicalStringify(c)) return fail(REASONS.SIGNATURE_INVALID);
    if (t < c.issuedAt) return fail(REASONS.NOT_YET_VALID);
    if (t > c.expiresAt) return fail(REASONS.EXPIRED);
    if (revoked.has(c.statusIndex)) return fail(REASONS.REVOKED);
    if (isStatusStale()) return fail(REASONS.STATUS_STALE);

    // Holder proof: one-time hash chain element.
    const state = chainState.get(credentialId);
    const reveal = p.chainReveal;
    if (!reveal || !Number.isInteger(reveal.index) || !HEX64.test(String(reveal.value))) return fail(REASONS.HOLDER_PROOF_INVALID);
    const steps = reveal.index - state.index;
    if (steps < 1 || steps > cfg.maxChainSkip || reveal.index > c.chainLength) return fail(REASONS.HOLDER_PROOF_INVALID);
    if (!constantTimeEqual(hashTimes(reveal.value, steps), state.value)) return fail(REASONS.HOLDER_PROOF_INVALID);

    // Selective disclosure: check only what was disclosed, require ward.
    const disclosed = p.disclosed && typeof p.disclosed === 'object' ? p.disclosed : {};
    if (!disclosed.ward) return fail(REASONS.CLAIM_NOT_DISCLOSED);
    const out = {};
    for (const name of Object.keys(disclosed)) {
      if (!CLAIM_NAMES.includes(name)) return fail(REASONS.BAD_SCHEMA);
      const d = disclosed[name];
      if (!d || typeof d.value !== 'string' || typeof d.salt !== 'string' || d.salt.length > 64 || d.value.length > 16) return fail(REASONS.BAD_SCHEMA);
      if (!constantTimeEqual(commit(name, d.value, d.salt), String(c.claimCommitments[name]))) return fail(REASONS.CLAIM_MISMATCH);
      out[name] = d.value;
    }
    if (ch.expectedWard && out.ward !== ch.expectedWard) {
      // Advance the chain: the proof itself was valid, the ward just differs.
      chainState.set(credentialId, { index: reveal.index, value: reveal.value });
      return fail(REASONS.WARD_MISMATCH);
    }

    chainState.set(credentialId, { index: reveal.index, value: reveal.value });
    const decisionId = `dec-${sha256Hex(`${seed}:ok:${seq}`).slice(0, 20)}`;
    emit('verified', { decisionId, credentialId, verifierId: p.verifierId, disclosedClaims: Object.keys(out) });
    return {
      outcome: OUTCOMES.VERIFIED,
      advisory: true,
      reasonCode: REASONS.OK,
      decisionId,
      reviewId: null,
      explanation: explainOutcome(REASONS.OK),
      policyVersion: POLICY_VERSION,
      disclosed: out,
    };
  }

  // --------------------------------------------------- non-digital alternative
  /** A clerk confirms ward in person. Same standing as a digital proof; no document is stored. */
  function recordCounterVerification(actor, { wardCode, method = 'in_person_check', reviewId = null }) {
    authorize(actor, 'counterVerify');
    assertCode(wardCode, 'wardCode');
    if (!['in_person_check', 'phone_call_back', 'ward_office_register'].includes(method)) {
      throw new AttestationError(REASONS.BAD_SCHEMA, 'unsupported counter method');
    }
    const decisionId = `dec-${sha256Hex(`counter:${actor.id}:${wardCode}:${seq}`).slice(0, 20)}`;
    if (reviewId) {
      const r = reviews.get(reviewId);
      if (!r) throw new AttestationError('review_unknown', 'unknown review');
      if (r.status === 'open') {
        r.status = 'resolved';
        r.resolution = 'confirmed_at_counter';
        r.resolverId = actor.id;
        r.resolvedAt = now();
      }
    }
    emit('counter_verified', { decisionId, actorId: actor.id, wardCode, method, reviewId });
    return { outcome: OUTCOMES.VERIFIED_AT_COUNTER, advisory: false, decisionId, disclosed: { ward: wardCode }, explanation: 'Your ward was confirmed by staff at the counter. No document copy was kept.' };
  }

  // ------------------------------------------------------- review and appeals
  function listReviews(actor, { status = 'open' } = {}) {
    authorize(actor, 'listReviews');
    return [...reviews.values()].filter((r) => r.status === status).sort((a, b) => a.createdAt - b.createdAt || a.reviewId.localeCompare(b.reviewId)).map((r) => ({ ...r }));
  }

  function resolveReview(actor, reviewId, { resolution, note = '' }) {
    authorize(actor, 'resolveReview');
    const r = reviews.get(reviewId);
    if (!r) throw new AttestationError('review_unknown', 'unknown review');
    if (!['confirmed', 'corrected', 'dismissed'].includes(resolution)) throw new AttestationError(REASONS.BAD_SCHEMA, 'resolution must be confirmed, corrected or dismissed');
    if (typeof note !== 'string' || note.length > cfg.noteMax) throw new AttestationError(REASONS.BAD_SCHEMA, `note must be a string up to ${cfg.noteMax} characters`);
    if (r.status !== 'open') return { ...r, replayed: true };
    r.status = 'resolved';
    r.resolution = resolution;
    r.resolverId = actor.id;
    r.resolvedAt = now();
    r.note = note ? sha256Hex(note) : null; // only a digest is kept; free text may hold personal data
    emit('review_resolved', { reviewId, actorId: actor.id, resolution, override: resolution !== 'dismissed' });
    return { ...r, replayed: false };
  }

  function fileAppeal(actor, reviewId, { message = '' } = {}) {
    authorize(actor, 'fileAppeal');
    const r = reviews.get(reviewId);
    if (!r) throw new AttestationError('review_unknown', 'unknown review');
    if (typeof message !== 'string' || message.length > cfg.appealMessageMax) throw new AttestationError(REASONS.BAD_SCHEMA, `message must be a string up to ${cfg.appealMessageMax} characters`);
    const appealId = `app-${sha256Hex(`${reviewId}:${actor.id}`).slice(0, 20)}`;
    if (appeals.has(appealId)) return { ...appeals.get(appealId), replayed: true };
    const appeal = { appealId, reviewId, status: 'open', filedAt: now(), messageDigest: message ? sha256Hex(message) : null, deciderId: null, decision: null, decidedAt: null };
    appeals.set(appealId, appeal);
    emit('appeal_filed', { appealId, reviewId, actorId: actor.id });
    return { ...appeal, replayed: false };
  }

  function decideAppeal(actor, appealId, { decision }) {
    authorize(actor, 'decideAppeal');
    const a = appeals.get(appealId);
    if (!a) throw new AttestationError('appeal_unknown', 'unknown appeal');
    if (!['upheld', 'rejected'].includes(decision)) throw new AttestationError(REASONS.BAD_SCHEMA, 'decision must be upheld or rejected');
    const r = reviews.get(a.reviewId);
    if (r && r.resolverId === actor.id) {
      emit('appeal_conflict_blocked', { appealId, actorId: actor.id });
      throw new AttestationError('separation_of_duties', 'the original reviewer cannot decide the appeal');
    }
    if (a.status !== 'open') return { ...a, replayed: true };
    a.status = 'decided';
    a.decision = decision;
    a.deciderId = actor.id;
    a.decidedAt = now();
    emit('appeal_decided', { appealId, actorId: actor.id, decision });
    return { ...a, replayed: false };
  }

  // -------------------------------------------------------- audit / retention
  function getAuditLog(actor) {
    authorize(actor, 'readAudit');
    return audit.map((e) => ({ ...e }));
  }

  function verifyAuditChain(entries = audit) {
    let prev = entries.length ? entries[0].prevHash : AUDIT_GENESIS;
    for (const e of entries) {
      const { prevHash, hash, ...body } = e;
      if (prevHash !== prev || sha256Hex(prevHash + canonicalStringify(body)) !== hash) return { ok: false, brokenAtSeq: e.seq };
      prev = hash;
    }
    return { ok: true, brokenAtSeq: null };
  }

  /** Deletes expired credentials, stale challenges and old resolved reviews. */
  function purge(actor) {
    authorize(actor, 'purge');
    const t = now();
    let credentialsRemoved = 0;
    let reviewsRemoved = 0;
    for (const [id, rec] of credentials) {
      if (t - rec.credential.expiresAt > cfg.expiredCredentialRetentionDays * DAY_MS) {
        credentials.delete(id);
        chainState.delete(id);
        failures.delete(id);
        credentialsRemoved += 1;
      }
    }
    for (const [id, r] of reviews) {
      if (r.status === 'resolved' && t - r.resolvedAt > cfg.resolvedReviewRetentionDays * DAY_MS) {
        reviews.delete(id);
        reviewsRemoved += 1;
      }
    }
    for (const [id, ch] of challenges) if (t > ch.expiresAt + cfg.challengeTtlMs) challenges.delete(id);
    emit('retention_purge', { actorId: actor.id, credentialsRemoved, reviewsRemoved });
    return { credentialsRemoved, reviewsRemoved };
  }

  /** Erasure on request: removes everything keyed to a holder anchor. Audit keeps only ids. */
  function eraseByAnchor(actor, holderAnchor) {
    authorize(actor, 'erase');
    if (!HEX64.test(String(holderAnchor))) throw new AttestationError(REASONS.BAD_SCHEMA, 'holderAnchor must be a 64 character hex digest');
    let removed = 0;
    for (const [id, rec] of credentials) {
      if (rec.credential.holderAnchor === holderAnchor) {
        for (const [rid, r] of reviews) if (r.credentialId === id) reviews.delete(rid);
        credentials.delete(id);
        chainState.delete(id);
        failures.delete(id);
        removed += 1;
      }
    }
    for (const [k, id] of idempotency) if (!credentials.has(id)) idempotency.delete(k);
    emit('erasure', { actorId: actor.id, removed });
    return { removed };
  }

  return Object.freeze({
    issue,
    revoke,
    rotateKey,
    revokeKey,
    syncStatusList,
    createChallenge,
    verify,
    recordCounterVerification,
    listReviews,
    resolveReview,
    fileAppeal,
    decideAppeal,
    getAuditLog,
    verifyAuditChain,
    purge,
    eraseByAnchor,
    stats() {
      return { credentials: credentials.size, openReviews: [...reviews.values()].filter((r) => r.status === 'open').length, statusListVersion, degraded: isStatusStale(), policyVersion: POLICY_VERSION };
    },
  });
}

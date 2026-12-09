/**
 * Consent-based liveness orchestration for assisted-kiosk account recovery (#2762).
 *
 * A pure, in-process, dependency-free engine that decides WHEN an optional liveness
 * check may run, WHAT it may record, and WHO must confirm the outcome. It never sees
 * or stores a face image, video, template, embedding or any other biometric data.
 *
 *  - The liveness check itself runs on the kiosk device (ephemeral, in memory there).
 *    The device sends this engine only a small signed envelope: outcome, a coarse
 *    score band, the model id and version, and the engine-issued nonce.
 *  - Consent comes first: versioned notice, explicit grant, decline or withdraw at
 *    any time with no penalty. A non-biometric path (staff assisted, one-time code to
 *    the registered contact, in-person document sighting) has equal standing.
 *  - Liveness only supports "a live person is present". It is NOT an identity match:
 *    there is no face search and no reference template, so recovery always needs a
 *    human to confirm at least one non-biometric identity check.
 *  - No automated denial: every non-pass, retry exhaustion, model outage or rate limit
 *    becomes a human review item or an alternative route with a plain-language reason.
 *  - Model governance: a model version can only go live after a measured evaluation
 *    (`evaluateLivenessSamples`) passes a gate and a second person approves it.
 *  - Review queue, appeals with separation of duties, role table, hash-chained audit
 *    events without personal data, idempotent retries, degraded mode, retention purge,
 *    erasure by account reference, and a neutral notification outbox.
 *
 * PROTOTYPE NOTICE: device envelopes are authenticated with a nested keyed SHA-256
 * digest (HMAC-style) using synthetic shared secrets. A real deployment needs
 * asymmetric device attestation held in secure hardware, a certified presentation
 * attack detection model with independent test results, and legal review. Nothing
 * here claims a real model, real accuracy figures or statutory authority.
 */

import { sha256Hex, canonicalStringify } from './privacyIntegrityService.js';
import { keyedDigest } from './wardResidencyAttestationService.js';

export const LIVENESS_SCHEMA_VERSION = 'kiosk-liveness-recovery/1';
export const POLICY_VERSION = 'liveness-policy/2026-12-08';
export const NOTICE_VERSION = 'liveness-notice/1';
export const AUDIT_GENESIS = '0'.repeat(64);

export const ROLES = Object.freeze({
  STAFF_AGENT: 'staff_agent',
  KIOSK_DEVICE: 'kiosk_device',
  APPLICANT: 'applicant',
  REVIEWER: 'reviewer',
  APPEALS_OFFICER: 'appeals_officer',
  MODEL_OWNER: 'model_owner',
  MODEL_APPROVER: 'model_approver',
  KEY_CUSTODIAN: 'key_custodian',
  RETENTION_OFFICER: 'retention_officer',
  NOTIFIER: 'notifier',
  AUDITOR: 'auditor',
});

const PERMISSIONS = Object.freeze({
  startSession: [ROLES.STAFF_AGENT],
  consent: [ROLES.APPLICANT],
  chooseAlternative: [ROLES.APPLICANT],
  issueChallenge: [ROLES.KIOSK_DEVICE],
  submitResult: [ROLES.KIOSK_DEVICE],
  registerModel: [ROLES.MODEL_OWNER],
  suspendModel: [ROLES.MODEL_OWNER, ROLES.MODEL_APPROVER],
  approveModel: [ROLES.MODEL_APPROVER],
  rotateKey: [ROLES.KEY_CUSTODIAN],
  revokeKey: [ROLES.KEY_CUSTODIAN],
  listReviews: [ROLES.REVIEWER, ROLES.APPEALS_OFFICER],
  resolveReview: [ROLES.REVIEWER],
  fileAppeal: [ROLES.APPLICANT],
  decideAppeal: [ROLES.APPEALS_OFFICER],
  readSession: [ROLES.APPLICANT, ROLES.STAFF_AGENT, ROLES.REVIEWER],
  readAudit: [ROLES.AUDITOR],
  purge: [ROLES.RETENTION_OFFICER],
  erase: [ROLES.RETENTION_OFFICER],
  drainNotifications: [ROLES.NOTIFIER],
});

export const METHODS = Object.freeze({
  LIVENESS: 'liveness',
  STAFF_ASSISTED: 'staff_assisted',
  REGISTERED_CONTACT_CODE: 'registered_contact_code',
  IN_PERSON_DOCUMENT_SIGHTING: 'in_person_document_sighting',
});

export const NON_BIOMETRIC_METHODS = Object.freeze([
  METHODS.STAFF_ASSISTED,
  METHODS.REGISTERED_CONTACT_CODE,
  METHODS.IN_PERSON_DOCUMENT_SIGHTING,
]);

export const IDENTITY_CHECKS = Object.freeze([
  'registered_contact_code',
  'staff_knowledge_questions',
  'in_person_document_sighted',
]);

export const STATES = Object.freeze({
  AWAITING_CONSENT: 'awaiting_consent',
  CONSENT_GRANTED: 'consent_granted',
  CHALLENGE_ISSUED: 'challenge_issued',
  RETRY_OFFERED: 'retry_offered',
  LIVENESS_SUPPORTED: 'liveness_supported',
  ALTERNATIVE_ROUTE: 'alternative_route',
  RECOVERY_APPROVED: 'recovery_approved',
  RECOVERY_NOT_APPROVED: 'recovery_not_approved',
  APPEAL_OPEN: 'appeal_open',
  EXPIRED: 'expired',
});

export const REASONS = Object.freeze({
  OK: 'ok',
  BAD_SCHEMA: 'bad_schema',
  CONSENT_DECLINED: 'consent_declined',
  CONSENT_WITHDRAWN: 'consent_withdrawn',
  CONSENT_REQUIRED: 'consent_required',
  NOTICE_MISMATCH: 'notice_mismatch',
  CHALLENGE_UNKNOWN: 'challenge_unknown',
  CHALLENGE_EXPIRED: 'challenge_expired',
  CHALLENGE_REUSED: 'challenge_reused',
  MODEL_UNAVAILABLE: 'model_unavailable',
  MODEL_MISMATCH: 'model_mismatch',
  NOT_CONFIRMED: 'liveness_not_confirmed',
  INCONCLUSIVE: 'liveness_inconclusive',
  ATTEMPTS_EXHAUSTED: 'attempts_exhausted',
  RATE_LIMITED: 'rate_limited',
  SESSION_EXPIRED: 'session_expired',
  KIOSK_KEY_INVALID: 'kiosk_key_invalid',
});

export const DEFAULT_POLICY = Object.freeze({
  sessionTtlMs: 30 * 60 * 1000,
  challengeTtlMs: 2 * 60 * 1000,
  maxChallengesPerSession: 3,
  maxSessionsPerAccountPerDay: 5,
  maxChallengesPerMinutePerKiosk: 30,
  reviewDueMs: 24 * 60 * 60 * 1000,
  livenessResultRetentionMs: 24 * 60 * 60 * 1000,
  closedSessionRetentionDays: 30,
  resolvedReviewRetentionDays: 90,
  auditMaxEvents: 10000,
  maxSessions: 10000,
  maxReviews: 10000,
  appealMessageMax: 500,
  noteMax: 500,
  supportBand: 'high',
});

export const DEFAULT_EVALUATION_GATE = Object.freeze({
  minSamplesTotal: 200,
  minSamplesPerGroup: 40,
  maxAttackAcceptRate: 0.05,
  maxLiveRejectRate: 0.1,
  maxInconclusiveRate: 0.15,
  maxGroupLiveRejectGap: 0.05,
});

const DAY_MS = 24 * 60 * 60 * 1000;
const ID = /^[A-Za-z0-9_.:-]{1,64}$/;
const BANDS = Object.freeze(['low', 'medium', 'high']);
const OUTCOME_VALUES = Object.freeze(['live', 'not_live', 'inconclusive']);
const RESULT_FIELDS = Object.freeze(['outcome', 'scoreBand', 'modelId', 'modelVersion', 'nonce', 'capturedAt']);
const PAYLOAD_FIELDS = Object.freeze(['sessionId', 'challengeId', 'kioskId', 'idempotencyKey', 'result']);
const BIOMETRIC_KEY = /(image|img|frame|photo|face|facial|selfie|template|embedding|vector|video|landmark|biometric|fingerprint|iris|voice|raw|blob|pixel)/i;

export class LivenessError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'LivenessError';
    this.code = code;
  }
}

/** Synthetic, clearly labelled prototype kiosk keys. Not real secrets. */
export const SYNTHETIC_KIOSK_KEYS = Object.freeze([
  Object.freeze({
    kioskId: 'kiosk-synthetic-01',
    keyId: 'kkey-synthetic-01-v1',
    version: 1,
    secret: 'synthetic-kiosk-secret-01-v1-not-a-real-key',
    status: 'active',
  }),
]);

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

function constantTimeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function defaultRandomHex(bytes = 16) {
  const c = globalThis.crypto;
  if (!c || typeof c.getRandomValues !== 'function') {
    throw new LivenessError('no_random_source', 'A random source is required');
  }
  const arr = new Uint8Array(bytes);
  c.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

function assertId(value, field) {
  if (typeof value !== 'string' || !ID.test(value)) {
    throw new LivenessError(REASONS.BAD_SCHEMA, `${field} must match ${ID}`);
  }
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function rejectUnknownFields(obj, allowed, label) {
  if (!isPlainObject(obj)) throw new LivenessError(REASONS.BAD_SCHEMA, `${label} must be an object`);
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) {
      const code = BIOMETRIC_KEY.test(key) ? 'biometric_data_rejected' : 'unknown_field';
      throw new LivenessError(code, `${label} does not accept field "${key}" (data minimisation)`);
    }
  }
}

function bandRank(band) {
  return BANDS.indexOf(band);
}

function boundedText(value, max, field) {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > max) {
    throw new LivenessError(REASONS.BAD_SCHEMA, `${field} must be 1..${max} characters`);
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) {
    throw new LivenessError(REASONS.BAD_SCHEMA, `${field} contains control characters`);
  }
  return value.trim();
}

function rate(num, den) {
  return den === 0 ? 0 : Math.round((num / den) * 10000) / 10000;
}

/**
 * Measured evaluation of a liveness model from labelled, synthetic or lab results.
 * Each sample: { label: 'live' | 'attack', predicted: 'live' | 'not_live' | 'inconclusive',
 * group: string } where group is an aggregate cohort label (never a person).
 *  - attackAcceptRate: share of attack samples predicted "live" (security error).
 *  - liveRejectRate: share of genuine live samples not predicted "live" (usability error).
 *  - per-group live reject gap guards against uneven burden across cohorts.
 * Fewer samples than the gate requires fails the gate: small samples prove nothing.
 */
export function evaluateLivenessSamples(samples, gateOverride = {}) {
  const gate = { ...DEFAULT_EVALUATION_GATE, ...gateOverride };
  if (!Array.isArray(samples)) throw new LivenessError(REASONS.BAD_SCHEMA, 'samples must be an array');
  const tally = { live: 0, attack: 0, liveRejected: 0, attackAccepted: 0, inconclusive: 0 };
  const groups = new Map();
  for (const s of samples) {
    if (!isPlainObject(s) || !['live', 'attack'].includes(s.label) || !OUTCOME_VALUES.includes(s.predicted)) {
      throw new LivenessError(REASONS.BAD_SCHEMA, 'each sample needs label (live|attack) and predicted (live|not_live|inconclusive)');
    }
    const group = typeof s.group === 'string' && ID.test(s.group) ? s.group : 'ungrouped';
    if (s.label === 'live') {
      if (!groups.has(group)) groups.set(group, { live: 0, liveRejected: 0 });
      const g = groups.get(group);
      tally.live += 1;
      g.live += 1;
      if (s.predicted !== 'live') {
        tally.liveRejected += 1;
        g.liveRejected += 1;
      }
    } else {
      tally.attack += 1;
      if (s.predicted === 'live') tally.attackAccepted += 1;
    }
    if (s.predicted === 'inconclusive') tally.inconclusive += 1;
  }
  const total = samples.length;
  const attackAcceptRate = rate(tally.attackAccepted, tally.attack);
  const liveRejectRate = rate(tally.liveRejected, tally.live);
  const inconclusiveRate = rate(tally.inconclusive, total);
  const perGroup = {};
  const groupRates = [];
  const failures = [];
  for (const [name, g] of [...groups.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const r = rate(g.liveRejected, g.live);
    perGroup[name] = { liveSamples: g.live, liveRejectRate: r };
    if (g.live < gate.minSamplesPerGroup) failures.push(`group_too_small:${name}`);
    else groupRates.push(r);
  }
  const groupLiveRejectGap = groupRates.length > 1 ? Math.round((Math.max(...groupRates) - Math.min(...groupRates)) * 10000) / 10000 : 0;
  if (total < gate.minSamplesTotal) failures.push('too_few_samples');
  if (tally.attack === 0) failures.push('no_attack_samples');
  if (tally.live === 0) failures.push('no_live_samples');
  if (attackAcceptRate > gate.maxAttackAcceptRate) failures.push('attack_accept_rate_too_high');
  if (liveRejectRate > gate.maxLiveRejectRate) failures.push('live_reject_rate_too_high');
  if (inconclusiveRate > gate.maxInconclusiveRate) failures.push('inconclusive_rate_too_high');
  if (groupLiveRejectGap > gate.maxGroupLiveRejectGap) failures.push('group_gap_too_high');
  return {
    total,
    liveSamples: tally.live,
    attackSamples: tally.attack,
    attackAcceptRate,
    liveRejectRate,
    inconclusiveRate,
    groupLiveRejectGap,
    perGroup,
    gate,
    passes: failures.length === 0,
    failures,
  };
}

// ---------------------------------------------------------------------------
// User-facing explanations (plain language, non-accusatory, always a next step)
// ---------------------------------------------------------------------------

const EXPLANATIONS = Object.freeze({
  [REASONS.OK]: 'The camera check went well. A staff member will now confirm your recovery with you.',
  [REASONS.BAD_SCHEMA]: 'We could not read the request. Please try again or ask the staff member to help you another way.',
  [REASONS.CONSENT_DECLINED]: 'You chose not to use the camera check. That is fine. A staff member will help you recover your account another way, with the same standing.',
  [REASONS.CONSENT_WITHDRAWN]: 'You withdrew your consent. Nothing from the camera check is kept. A staff member will help you another way.',
  [REASONS.CONSENT_REQUIRED]: 'The camera check only runs after you agree to it. You can agree, or choose a different way to recover your account.',
  [REASONS.NOTICE_MISMATCH]: 'The information notice you were shown has changed. Please read the current notice before deciding.',
  [REASONS.CHALLENGE_UNKNOWN]: 'This camera check was not started in the normal way. Please start again, or ask for another way.',
  [REASONS.CHALLENGE_EXPIRED]: 'The camera check took too long and timed out. You can try again, or ask for another way.',
  [REASONS.CHALLENGE_REUSED]: 'This camera check was already used once. You can start a new one, or ask for another way.',
  [REASONS.MODEL_UNAVAILABLE]: 'The camera check is not available right now. This is not about you. A staff member will help you another way.',
  [REASONS.MODEL_MISMATCH]: 'The camera check could not be matched to the approved version. A staff member will help you another way.',
  [REASONS.NOT_CONFIRMED]: 'The camera check could not be completed this time. This is not a finding about you. You can try again or choose another way.',
  [REASONS.INCONCLUSIVE]: 'The camera check was not clear enough this time. You can try again or choose another way.',
  [REASONS.ATTEMPTS_EXHAUSTED]: 'We have stopped the camera check after several tries. Your request is with a staff member, who will help you another way.',
  [REASONS.RATE_LIMITED]: 'There were several requests in a short time. A staff member will help you another way.',
  [REASONS.SESSION_EXPIRED]: 'This session timed out. Please start again with a staff member. Nothing from the camera check is kept.',
  [REASONS.KIOSK_KEY_INVALID]: 'This kiosk could not be verified, so the camera check was not used. A staff member will help you another way.',
});

const APPEAL_PATH = 'You can ask for a human review at any time with the reference shown. A different officer will look at it.';

export function explainOutcome(reasonCode) {
  const text = EXPLANATIONS[reasonCode] || EXPLANATIONS[REASONS.BAD_SCHEMA];
  return reasonCode === REASONS.OK ? text : `${text} ${APPEAL_PATH}`;
}

export const CONSENT_NOTICE = Object.freeze({
  version: NOTICE_VERSION,
  purpose: 'Check that a live person is at the kiosk, only to help recover a service account.',
  whatIsKept: 'Only the result (live, not live or unclear), a coarse score band and the model version. No image, video or face data leaves the kiosk or is stored.',
  howLong: 'The result is deleted within 24 hours of the session closing.',
  yourChoices: 'Using the camera check is optional. You can say no, or stop at any time, and a staff member will help you another way with the same standing. Saying no has no penalty.',
  humanDecision: 'The check never decides on its own. A staff member confirms every recovery.',
});

// ---------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------

export function createKioskLivenessRecoveryEngine({
  kioskKeys = SYNTHETIC_KIOSK_KEYS,
  policy = {},
  now = () => Date.now(),
  randomHex = defaultRandomHex,
  onEvent = null,
} = {}) {
  const cfg = { ...DEFAULT_POLICY, ...policy };
  const keys = new Map();
  for (const k of kioskKeys) keys.set(k.keyId, { ...k });

  const models = new Map(); // `${modelId}@${version}` -> model
  const sessions = new Map();
  const accountSessions = new Map(); // accountRef -> [startedAt]
  const sessionIdem = new Map(); // `${actor}:${key}` -> sessionId
  const challenges = new Map();
  const kioskRate = new Map(); // kioskId -> [timestamps]
  const resultIdem = new Map(); // `${kioskId}:${key}` -> { payloadHash, response }
  const reviews = new Map();
  const appeals = new Map();
  const outbox = [];
  const audit = [];
  let seq = 0;

  const t = () => now();

  function assertRole(actor, action) {
    if (!isPlainObject(actor) || typeof actor.id !== 'string' || !ID.test(actor.id)) {
      throw new LivenessError('unauthorized', 'actor with id and role is required');
    }
    if (!PERMISSIONS[action].includes(actor.role)) {
      emit('access_denied', actor, { action });
      throw new LivenessError('forbidden', `role ${actor.role} may not ${action}`);
    }
  }

  /** Applicants are logged by a one-way short digest so the account reference never enters the log. */
  function auditActorId(actor) {
    if (!actor || !actor.id) return 'system';
    return actor.role === ROLES.APPLICANT ? `applicant-${sha256Hex(`audit-actor:${actor.id}`).slice(0, 12)}` : String(actor.id);
  }

  function emit(type, actor, detail = {}) {
    seq += 1;
    const prevHash = audit.length ? audit[audit.length - 1].hash : AUDIT_GENESIS;
    const body = {
      seq,
      at: t(),
      type,
      actorRole: actor && actor.role ? String(actor.role) : 'system',
      actorId: auditActorId(actor),
      policyVersion: POLICY_VERSION,
      detail,
      prevHash,
    };
    const event = { ...body, hash: sha256Hex(canonicalStringify(body)) };
    audit.push(event);
    if (audit.length > cfg.auditMaxEvents) audit.shift();
    if (typeof onEvent === 'function') {
      try {
        onEvent(event);
      } catch {
        // A failing observer must never break the engine.
      }
    }
    return event;
  }

  function notify(sessionId, template) {
    outbox.push({ notificationId: `n-${randomHex(8)}`, sessionId, template, createdAt: t() });
  }

  function getSession(sessionId) {
    assertId(sessionId, 'sessionId');
    const s = sessions.get(sessionId);
    if (!s) throw new LivenessError('session_unknown', 'No such session');
    const interactive = [STATES.AWAITING_CONSENT, STATES.CONSENT_GRANTED, STATES.CHALLENGE_ISSUED, STATES.RETRY_OFFERED];
    if (interactive.includes(s.state) && t() > s.expiresAt) {
      closeLivenessData(s);
      s.state = STATES.EXPIRED;
      emit('session_expired', null, { sessionId });
    }
    return s;
  }

  function closeLivenessData(s) {
    s.livenessResult = null;
    s.closedAt = s.closedAt || t();
  }

  function publicSession(s) {
    return {
      sessionId: s.sessionId,
      state: s.state,
      methods: [...s.methods],
      chosenAlternative: s.chosenAlternative,
      challengesIssued: s.challengesIssued,
      attemptsLeft: Math.max(0, cfg.maxChallengesPerSession - s.challengesIssued),
      consent: s.consent ? { decision: s.consent.decision, noticeVersion: s.consent.noticeVersion } : null,
      livenessSummary: s.livenessResult
        ? { outcome: s.livenessResult.outcome, scoreBand: s.livenessResult.scoreBand, modelVersion: s.livenessResult.modelVersion }
        : null,
      reviewId: s.reviewId || null,
      appealId: s.appealId || null,
      expiresAt: s.expiresAt,
      policyVersion: POLICY_VERSION,
    };
  }

  function openReview(s, type, reason) {
    if (reviews.size >= cfg.maxReviews) throw new LivenessError('capacity', 'Review queue is full; use the manual fallback runbook');
    const reviewId = `rv-${randomHex(8)}`;
    reviews.set(reviewId, {
      reviewId,
      sessionId: s.sessionId,
      type,
      reason,
      status: 'open',
      priority: type === 'appeal' ? 1 : 2,
      createdAt: t(),
      dueAt: t() + cfg.reviewDueMs,
      resolvedAt: null,
      resolvedBy: null,
      decision: null,
    });
    s.reviewId = reviewId;
    emit('review_opened', null, { reviewId, sessionId: s.sessionId, type, reason });
    return reviewId;
  }

  function routeToStaff(s, reason, method = METHODS.STAFF_ASSISTED) {
    closeLivenessData(s);
    s.state = STATES.ALTERNATIVE_ROUTE;
    s.chosenAlternative = method;
    openReview(s, 'alternative_route', reason);
    notify(s.sessionId, 'staff_will_help');
    return {
      accepted: false,
      reason,
      route: method,
      state: s.state,
      reviewId: s.reviewId,
      explanation: explainOutcome(reason),
    };
  }

  function activeModel() {
    let best = null;
    for (const m of models.values()) {
      if (m.status === 'active' && (!best || m.approvedAt > best.approvedAt)) best = m;
    }
    return best;
  }

  function kioskKey(kioskId) {
    for (const k of keys.values()) if (k.kioskId === kioskId && k.status === 'active') return k;
    return null;
  }

  function limit(map, id, perMinute) {
    const cutoff = t() - 60 * 1000;
    const list = (map.get(id) || []).filter((x) => x > cutoff);
    if (list.length >= perMinute) {
      map.set(id, list);
      return false;
    }
    list.push(t());
    map.set(id, list);
    return true;
  }

  // ----- model governance -------------------------------------------------

  function registerModel(actor, { modelId, version, evaluation, supportBand } = {}) {
    assertRole(actor, 'registerModel');
    assertId(modelId, 'modelId');
    if (!Number.isInteger(version) || version < 1) throw new LivenessError(REASONS.BAD_SCHEMA, 'version must be a positive integer');
    const mkey = `${modelId}@${version}`;
    if (models.has(mkey)) throw new LivenessError('model_exists', 'Model version already registered; versions are immutable');
    if (!isPlainObject(evaluation) || typeof evaluation.passes !== 'boolean') {
      throw new LivenessError('evaluation_required', 'Attach the result of evaluateLivenessSamples');
    }
    if (!evaluation.passes) {
      emit('model_rejected', actor, { modelId, version, failures: evaluation.failures });
      throw new LivenessError('evaluation_failed', `Evaluation gate failed: ${(evaluation.failures || []).join(', ')}`);
    }
    const band = supportBand || cfg.supportBand;
    if (!BANDS.includes(band)) throw new LivenessError(REASONS.BAD_SCHEMA, 'supportBand must be low, medium or high');
    const model = {
      modelId,
      version,
      status: 'pending_approval',
      registeredBy: actor.id,
      supportBand: band,
      evaluation: {
        total: evaluation.total,
        attackAcceptRate: evaluation.attackAcceptRate,
        liveRejectRate: evaluation.liveRejectRate,
        inconclusiveRate: evaluation.inconclusiveRate,
        groupLiveRejectGap: evaluation.groupLiveRejectGap,
      },
      registeredAt: t(),
      approvedAt: null,
      approvedBy: null,
    };
    models.set(mkey, model);
    emit('model_registered', actor, { modelId, version });
    return { ...model };
  }

  function approveModel(actor, { modelId, version } = {}) {
    assertRole(actor, 'approveModel');
    const model = models.get(`${modelId}@${version}`);
    if (!model) throw new LivenessError('model_unknown', 'No such model version');
    if (model.status !== 'pending_approval') throw new LivenessError('bad_state', `Model is ${model.status}`);
    if (model.registeredBy === actor.id) throw new LivenessError('separation_of_duties', 'The approver must differ from the registrant');
    model.status = 'active';
    model.approvedBy = actor.id;
    model.approvedAt = t();
    emit('model_approved', actor, { modelId, version });
    return { ...model };
  }

  function suspendModel(actor, { modelId, version, reason } = {}) {
    assertRole(actor, 'suspendModel');
    const model = models.get(`${modelId}@${version}`);
    if (!model) throw new LivenessError('model_unknown', 'No such model version');
    model.status = 'suspended';
    emit('model_suspended', actor, { modelId, version, reason: boundedText(reason || 'unspecified', 120, 'reason') });
    return { ...model };
  }

  // ----- key management ---------------------------------------------------

  function rotateKey(actor, { kioskId, newKeyId, newSecret } = {}) {
    assertRole(actor, 'rotateKey');
    assertId(kioskId, 'kioskId');
    assertId(newKeyId, 'newKeyId');
    if (typeof newSecret !== 'string' || newSecret.length < 16) throw new LivenessError(REASONS.BAD_SCHEMA, 'newSecret too short');
    if (keys.has(newKeyId)) throw new LivenessError('key_exists', 'Key id already used');
    let version = 1;
    for (const k of keys.values()) {
      if (k.kioskId === kioskId) {
        version = Math.max(version, k.version + 1);
        if (k.status === 'active') k.status = 'retired';
      }
    }
    keys.set(newKeyId, { kioskId, keyId: newKeyId, version, secret: newSecret, status: 'active' });
    emit('kiosk_key_rotated', actor, { kioskId, newKeyId, version });
    return { kioskId, keyId: newKeyId, version };
  }

  function revokeKey(actor, { keyId, reason } = {}) {
    assertRole(actor, 'revokeKey');
    const k = keys.get(keyId);
    if (!k) throw new LivenessError('key_unknown', 'No such key');
    k.status = 'revoked';
    emit('kiosk_key_revoked', actor, { keyId, kioskId: k.kioskId, reason: boundedText(reason || 'unspecified', 120, 'reason') });
    return { keyId, status: k.status };
  }

  // ----- session and consent ----------------------------------------------

  function startSession(actor, { kioskId, accountRef, idempotencyKey } = {}) {
    assertRole(actor, 'startSession');
    assertId(kioskId, 'kioskId');
    assertId(accountRef, 'accountRef');
    assertId(idempotencyKey, 'idempotencyKey');
    const idemKey = `${actor.id}:${idempotencyKey}`;
    if (sessionIdem.has(idemKey)) {
      const existing = sessions.get(sessionIdem.get(idemKey));
      if (existing && existing.accountRef === accountRef && existing.kioskId === kioskId) {
        return { ...publicSession(existing), notice: CONSENT_NOTICE, replayed: true };
      }
      throw new LivenessError('idempotency_conflict', 'Idempotency key was used with different input');
    }
    if (sessions.size >= cfg.maxSessions) throw new LivenessError('capacity', 'Session store is full; use the manual fallback runbook');
    const cutoff = t() - DAY_MS;
    const recent = (accountSessions.get(accountRef) || []).filter((x) => x > cutoff);
    const limited = recent.length >= cfg.maxSessionsPerAccountPerDay;
    recent.push(t());
    accountSessions.set(accountRef, recent);
    const s = {
      sessionId: `s-${randomHex(8)}`,
      accountRef,
      kioskId,
      startedBy: actor.id,
      state: STATES.AWAITING_CONSENT,
      methods: [METHODS.LIVENESS, ...NON_BIOMETRIC_METHODS],
      chosenAlternative: null,
      consent: null,
      challengesIssued: 0,
      livenessResult: null,
      reviewId: null,
      appealId: null,
      resolvedBy: null,
      createdAt: t(),
      expiresAt: t() + cfg.sessionTtlMs,
      closedAt: null,
    };
    sessions.set(s.sessionId, s);
    sessionIdem.set(idemKey, s.sessionId);
    emit('session_started', actor, { sessionId: s.sessionId, kioskId });
    if (limited) {
      const routed = routeToStaff(s, REASONS.RATE_LIMITED);
      return { ...publicSession(s), notice: CONSENT_NOTICE, routed };
    }
    return { ...publicSession(s), notice: CONSENT_NOTICE };
  }

  function ownApplicantSession(actor, sessionId, action) {
    assertRole(actor, action);
    const s = getSession(sessionId);
    if (actor.id !== s.accountRef) {
      emit('access_denied', actor, { action, sessionId });
      throw new LivenessError('forbidden', 'Only the account holder in this session may do this');
    }
    return s;
  }

  function recordConsent(actor, { sessionId, decision, noticeVersion } = {}) {
    const s = ownApplicantSession(actor, sessionId, 'consent');
    if (!['granted', 'declined', 'withdrawn'].includes(decision)) {
      throw new LivenessError(REASONS.BAD_SCHEMA, 'decision must be granted, declined or withdrawn');
    }
    if (s.state === STATES.EXPIRED) {
      return { accepted: false, reason: REASONS.SESSION_EXPIRED, explanation: explainOutcome(REASONS.SESSION_EXPIRED) };
    }
    if (decision === 'withdrawn') {
      if (!s.consent || s.consent.decision !== 'granted') throw new LivenessError('bad_state', 'No active consent to withdraw');
      if ([STATES.RECOVERY_APPROVED, STATES.RECOVERY_NOT_APPROVED, STATES.APPEAL_OPEN].includes(s.state)) {
        throw new LivenessError('bad_state', 'Session is already closed');
      }
      s.consent = { decision: 'withdrawn', noticeVersion: s.consent.noticeVersion, at: t() };
      emit('consent_withdrawn', actor, { sessionId });
      return routeToStaff(s, REASONS.CONSENT_WITHDRAWN);
    }
    if (s.state !== STATES.AWAITING_CONSENT) throw new LivenessError('bad_state', `Consent cannot be recorded in state ${s.state}`);
    if (noticeVersion !== NOTICE_VERSION) {
      return { accepted: false, reason: REASONS.NOTICE_MISMATCH, notice: CONSENT_NOTICE, explanation: explainOutcome(REASONS.NOTICE_MISMATCH) };
    }
    s.consent = { decision, noticeVersion, at: t() };
    if (decision === 'declined') {
      emit('consent_declined', actor, { sessionId });
      return routeToStaff(s, REASONS.CONSENT_DECLINED);
    }
    s.state = STATES.CONSENT_GRANTED;
    emit('consent_granted', actor, { sessionId, noticeVersion });
    return { accepted: true, session: publicSession(s) };
  }

  function chooseAlternative(actor, { sessionId, method } = {}) {
    const s = ownApplicantSession(actor, sessionId, 'chooseAlternative');
    if (!NON_BIOMETRIC_METHODS.includes(method)) {
      throw new LivenessError(REASONS.BAD_SCHEMA, `method must be one of ${NON_BIOMETRIC_METHODS.join(', ')}`);
    }
    if ([STATES.RECOVERY_APPROVED, STATES.RECOVERY_NOT_APPROVED, STATES.APPEAL_OPEN, STATES.EXPIRED].includes(s.state)) {
      throw new LivenessError('bad_state', `Alternative cannot be chosen in state ${s.state}`);
    }
    if (s.reviewId && reviews.get(s.reviewId)?.status === 'open') {
      s.chosenAlternative = method;
      emit('alternative_changed', actor, { sessionId, method });
      return { accepted: true, route: method, reviewId: s.reviewId, session: publicSession(s) };
    }
    emit('alternative_chosen', actor, { sessionId, method });
    return routeToStaff(s, REASONS.OK, method);
  }

  // ----- liveness challenge and result ------------------------------------

  function issueChallenge(actor, { sessionId } = {}) {
    assertRole(actor, 'issueChallenge');
    const s = getSession(sessionId);
    if (actor.id !== s.kioskId) {
      emit('access_denied', actor, { action: 'issueChallenge', sessionId });
      throw new LivenessError('forbidden', 'This kiosk does not own the session');
    }
    if (s.state === STATES.EXPIRED) return { accepted: false, reason: REASONS.SESSION_EXPIRED, explanation: explainOutcome(REASONS.SESSION_EXPIRED) };
    if (!s.consent || s.consent.decision !== 'granted') {
      return { accepted: false, reason: REASONS.CONSENT_REQUIRED, explanation: explainOutcome(REASONS.CONSENT_REQUIRED) };
    }
    if (![STATES.CONSENT_GRANTED, STATES.RETRY_OFFERED, STATES.CHALLENGE_ISSUED].includes(s.state)) {
      throw new LivenessError('bad_state', `Challenge cannot be issued in state ${s.state}`);
    }
    if (!kioskKey(actor.id)) return routeToStaff(s, REASONS.KIOSK_KEY_INVALID);
    if (!limit(kioskRate, actor.id, cfg.maxChallengesPerMinutePerKiosk)) return routeToStaff(s, REASONS.RATE_LIMITED);
    if (s.challengesIssued >= cfg.maxChallengesPerSession) return routeToStaff(s, REASONS.ATTEMPTS_EXHAUSTED);
    const model = activeModel();
    if (!model) return routeToStaff(s, REASONS.MODEL_UNAVAILABLE);
    s.challengesIssued += 1;
    const challenge = {
      challengeId: `c-${randomHex(8)}`,
      sessionId,
      kioskId: actor.id,
      nonce: randomHex(16),
      modelId: model.modelId,
      modelVersion: model.version,
      issuedAt: t(),
      expiresAt: t() + cfg.challengeTtlMs,
      used: false,
    };
    challenges.set(challenge.challengeId, challenge);
    s.state = STATES.CHALLENGE_ISSUED;
    emit('challenge_issued', actor, { sessionId, challengeId: challenge.challengeId, modelId: model.modelId, modelVersion: model.version });
    return {
      accepted: true,
      challengeId: challenge.challengeId,
      nonce: challenge.nonce,
      modelId: challenge.modelId,
      modelVersion: challenge.modelVersion,
      expiresAt: challenge.expiresAt,
      attemptsLeft: cfg.maxChallengesPerSession - s.challengesIssued,
    };
  }

  /** The MAC input is the canonical form of the payload (everything but the mac). */
  function signPayload(secret, payload) {
    return keyedDigest(secret, canonicalStringify(payload));
  }

  function submitLivenessResult(actor, payload, mac) {
    assertRole(actor, 'submitResult');
    rejectUnknownFields(payload, PAYLOAD_FIELDS, 'payload');
    rejectUnknownFields(payload.result, RESULT_FIELDS, 'result');
    assertId(payload.sessionId, 'sessionId');
    assertId(payload.challengeId, 'challengeId');
    assertId(payload.kioskId, 'kioskId');
    assertId(payload.idempotencyKey, 'idempotencyKey');
    const r = payload.result;
    if (!OUTCOME_VALUES.includes(r.outcome) || !BANDS.includes(r.scoreBand)) {
      throw new LivenessError(REASONS.BAD_SCHEMA, 'outcome or scoreBand is not an allowed value');
    }
    assertId(r.modelId, 'modelId');
    if (!Number.isInteger(r.modelVersion)) throw new LivenessError(REASONS.BAD_SCHEMA, 'modelVersion must be an integer');
    assertId(r.nonce, 'nonce');
    if (!Number.isFinite(r.capturedAt)) throw new LivenessError(REASONS.BAD_SCHEMA, 'capturedAt must be a number');
    if (actor.id !== payload.kioskId) {
      emit('access_denied', actor, { action: 'submitResult', sessionId: payload.sessionId });
      throw new LivenessError('forbidden', 'Envelope kiosk differs from the calling kiosk');
    }
    const key = kioskKey(payload.kioskId);
    if (!key || typeof mac !== 'string' || !constantTimeEqual(signPayload(key.secret, payload), mac)) {
      emit('result_rejected', actor, { sessionId: payload.sessionId, reason: 'bad_device_signature' });
      throw new LivenessError(REASONS.KIOSK_KEY_INVALID, 'Device signature is not valid');
    }
    const payloadHash = sha256Hex(canonicalStringify(payload));
    const idemKey = `${payload.kioskId}:${payload.idempotencyKey}`;
    const prior = resultIdem.get(idemKey);
    if (prior) {
      if (prior.payloadHash !== payloadHash) throw new LivenessError('idempotency_conflict', 'Idempotency key was used with a different envelope');
      return { ...prior.response, replayed: true };
    }
    const remember = (response) => {
      resultIdem.set(idemKey, { payloadHash, response });
      return response;
    };

    const s = getSession(payload.sessionId);
    if (s.kioskId !== payload.kioskId) throw new LivenessError('forbidden', 'This kiosk does not own the session');
    if (s.state === STATES.EXPIRED) {
      return remember({ accepted: false, reason: REASONS.SESSION_EXPIRED, explanation: explainOutcome(REASONS.SESSION_EXPIRED) });
    }
    if (!s.consent || s.consent.decision !== 'granted') {
      return remember({ accepted: false, reason: REASONS.CONSENT_REQUIRED, explanation: explainOutcome(REASONS.CONSENT_REQUIRED) });
    }
    const c = challenges.get(payload.challengeId);
    if (!c || c.sessionId !== s.sessionId || c.kioskId !== payload.kioskId) {
      return remember({ accepted: false, reason: REASONS.CHALLENGE_UNKNOWN, explanation: explainOutcome(REASONS.CHALLENGE_UNKNOWN) });
    }
    if (c.used) return remember({ accepted: false, reason: REASONS.CHALLENGE_REUSED, explanation: explainOutcome(REASONS.CHALLENGE_REUSED) });
    if (t() > c.expiresAt) {
      c.used = true;
      s.state = STATES.RETRY_OFFERED;
      return remember({ accepted: false, reason: REASONS.CHALLENGE_EXPIRED, state: s.state, explanation: explainOutcome(REASONS.CHALLENGE_EXPIRED) });
    }
    c.used = true;
    const model = models.get(`${c.modelId}@${c.modelVersion}`);
    if (r.nonce !== c.nonce || r.modelId !== c.modelId || r.modelVersion !== c.modelVersion || !model) {
      emit('result_rejected', actor, { sessionId: s.sessionId, reason: 'nonce_or_model_mismatch' });
      s.state = STATES.RETRY_OFFERED;
      return remember({ accepted: false, reason: REASONS.MODEL_MISMATCH, state: s.state, explanation: explainOutcome(REASONS.MODEL_MISMATCH) });
    }
    if (model.status !== 'active') {
      return remember(routeToStaff(s, REASONS.MODEL_UNAVAILABLE));
    }
    const supported = r.outcome === 'live' && bandRank(r.scoreBand) >= bandRank(model.supportBand);
    emit('liveness_result_recorded', actor, {
      sessionId: s.sessionId,
      outcome: r.outcome,
      scoreBand: r.scoreBand,
      modelVersion: r.modelVersion,
      supported,
    });
    if (supported) {
      s.livenessResult = {
        outcome: r.outcome,
        scoreBand: r.scoreBand,
        modelId: r.modelId,
        modelVersion: r.modelVersion,
        recordedAt: t(),
        deleteAfter: t() + cfg.livenessResultRetentionMs,
      };
      s.state = STATES.LIVENESS_SUPPORTED;
      openReview(s, 'confirm_recovery', REASONS.OK);
      notify(s.sessionId, 'staff_will_confirm');
      return remember({ accepted: true, reason: REASONS.OK, state: s.state, reviewId: s.reviewId, advisory: true, explanation: explainOutcome(REASONS.OK) });
    }
    const reason = r.outcome === 'not_live' ? REASONS.NOT_CONFIRMED : REASONS.INCONCLUSIVE;
    if (s.challengesIssued >= cfg.maxChallengesPerSession) {
      return remember(routeToStaff(s, REASONS.ATTEMPTS_EXHAUSTED));
    }
    s.state = STATES.RETRY_OFFERED;
    return remember({
      accepted: false,
      reason,
      state: s.state,
      attemptsLeft: cfg.maxChallengesPerSession - s.challengesIssued,
      alternatives: [...NON_BIOMETRIC_METHODS],
      explanation: explainOutcome(reason),
    });
  }

  // ----- review, appeal ---------------------------------------------------

  function listReviews(actor, { status = 'open' } = {}) {
    assertRole(actor, 'listReviews');
    return [...reviews.values()]
      .filter((r) => status === 'all' || r.status === status)
      .sort((a, b) => a.priority - b.priority || a.dueAt - b.dueAt || (a.reviewId < b.reviewId ? -1 : 1))
      .map((r) => ({ ...r, overdue: r.status === 'open' && t() > r.dueAt }));
  }

  function resolveReview(actor, { reviewId, decision, identityChecks, note } = {}) {
    assertRole(actor, 'resolveReview');
    const review = reviews.get(reviewId);
    if (!review) throw new LivenessError('review_unknown', 'No such review');
    if (review.status !== 'open') throw new LivenessError('bad_state', 'Review is already resolved');
    if (!['approve_recovery', 'not_approved'].includes(decision)) throw new LivenessError(REASONS.BAD_SCHEMA, 'decision must be approve_recovery or not_approved');
    const cleanNote = boundedText(note, cfg.noteMax, 'note');
    const s = sessions.get(review.sessionId);
    if (!s) throw new LivenessError('session_unknown', 'Session was erased');
    if (decision === 'approve_recovery') {
      if (!Array.isArray(identityChecks) || identityChecks.length === 0 || identityChecks.some((c) => !IDENTITY_CHECKS.includes(c))) {
        throw new LivenessError('identity_check_required', `Approval needs at least one non-biometric identity check from ${IDENTITY_CHECKS.join(', ')}`);
      }
    }
    review.status = 'resolved';
    review.resolvedAt = t();
    review.resolvedBy = actor.id;
    review.decision = decision;
    s.resolvedBy = actor.id;
    closeLivenessData(s);
    if (decision === 'approve_recovery') {
      s.state = STATES.RECOVERY_APPROVED;
      notify(s.sessionId, 'recovery_approved');
    } else {
      s.state = STATES.RECOVERY_NOT_APPROVED;
      notify(s.sessionId, 'recovery_not_approved_with_appeal_path');
    }
    emit('review_resolved', actor, {
      reviewId,
      sessionId: s.sessionId,
      decision,
      identityChecks: decision === 'approve_recovery' ? [...new Set(identityChecks)].sort() : [],
      noteLength: cleanNote.length,
    });
    return {
      sessionId: s.sessionId,
      state: s.state,
      decision,
      explanation: decision === 'approve_recovery'
        ? 'A staff member confirmed your account recovery.'
        : `Your account recovery was not approved yet; more checks are needed. This is not a penalty and you can start again. ${APPEAL_PATH}`,
    };
  }

  function fileAppeal(actor, { sessionId, message } = {}) {
    const s = ownApplicantSession(actor, sessionId, 'fileAppeal');
    if (s.state !== STATES.RECOVERY_NOT_APPROVED) throw new LivenessError('bad_state', 'An appeal can be filed after a recovery was not approved');
    const text = boundedText(message, cfg.appealMessageMax, 'message');
    const appealId = `ap-${randomHex(8)}`;
    appeals.set(appealId, {
      appealId,
      sessionId,
      status: 'open',
      messageLength: text.length,
      excludedOfficer: s.resolvedBy,
      createdAt: t(),
      decidedBy: null,
      decision: null,
    });
    s.appealId = appealId;
    s.state = STATES.APPEAL_OPEN;
    emit('appeal_filed', actor, { appealId, sessionId });
    notify(sessionId, 'appeal_received');
    return { appealId, state: s.state, explanation: 'Your appeal was received. A different officer will review it.' };
  }

  function decideAppeal(actor, { appealId, decision, identityChecks, note } = {}) {
    assertRole(actor, 'decideAppeal');
    const a = appeals.get(appealId);
    if (!a) throw new LivenessError('appeal_unknown', 'No such appeal');
    if (a.status !== 'open') throw new LivenessError('bad_state', 'Appeal is already decided');
    if (a.excludedOfficer === actor.id) throw new LivenessError('separation_of_duties', 'The appeal must be decided by someone who did not make the original decision');
    if (!['overturn', 'uphold'].includes(decision)) throw new LivenessError(REASONS.BAD_SCHEMA, 'decision must be overturn or uphold');
    const cleanNote = boundedText(note, cfg.noteMax, 'note');
    if (decision === 'overturn' && (!Array.isArray(identityChecks) || identityChecks.length === 0 || identityChecks.some((c) => !IDENTITY_CHECKS.includes(c)))) {
      throw new LivenessError('identity_check_required', 'Overturning needs at least one non-biometric identity check');
    }
    const s = sessions.get(a.sessionId);
    a.status = 'decided';
    a.decision = decision;
    a.decidedBy = actor.id;
    if (s) {
      s.state = decision === 'overturn' ? STATES.RECOVERY_APPROVED : STATES.RECOVERY_NOT_APPROVED;
      notify(s.sessionId, decision === 'overturn' ? 'recovery_approved' : 'appeal_upheld_with_next_steps');
    }
    emit('appeal_decided', actor, { appealId, decision, noteLength: cleanNote.length });
    return { appealId, decision, state: s ? s.state : null };
  }

  // ----- reads, retention, notifications ----------------------------------

  function getSessionView(actor, { sessionId } = {}) {
    assertRole(actor, 'readSession');
    const s = getSession(sessionId);
    if (actor.role === ROLES.APPLICANT && actor.id !== s.accountRef) throw new LivenessError('forbidden', 'Not your session');
    return publicSession(s);
  }

  function readAudit(actor) {
    assertRole(actor, 'readAudit');
    return audit.map((e) => ({ ...e }));
  }

  function purge(actor) {
    assertRole(actor, 'purge');
    const stats = { livenessResults: 0, sessions: 0, reviews: 0 };
    for (const s of sessions.values()) {
      if (s.livenessResult && t() >= s.livenessResult.deleteAfter) {
        s.livenessResult = null;
        stats.livenessResults += 1;
      }
    }
    const closedCut = t() - cfg.closedSessionRetentionDays * DAY_MS;
    for (const [id, s] of sessions) {
      const closed = [STATES.RECOVERY_APPROVED, STATES.RECOVERY_NOT_APPROVED, STATES.EXPIRED].includes(s.state);
      if (closed && (s.closedAt || s.createdAt) < closedCut) {
        sessions.delete(id);
        stats.sessions += 1;
      }
    }
    const reviewCut = t() - cfg.resolvedReviewRetentionDays * DAY_MS;
    for (const [id, r] of reviews) {
      if (r.status === 'resolved' && r.resolvedAt < reviewCut) {
        reviews.delete(id);
        stats.reviews += 1;
      }
    }
    for (const [id, c] of challenges) if (c.expiresAt < t() - DAY_MS) challenges.delete(id);
    emit('retention_purge', actor, stats);
    return stats;
  }

  function erase(actor, { accountRef } = {}) {
    assertRole(actor, 'erase');
    assertId(accountRef, 'accountRef');
    let erased = 0;
    for (const [id, s] of sessions) {
      if (s.accountRef !== accountRef) continue;
      for (const [rid, r] of reviews) if (r.sessionId === id) reviews.delete(rid);
      for (const [aid, a] of appeals) if (a.sessionId === id) appeals.delete(aid);
      for (const [cid, c] of challenges) if (c.sessionId === id) challenges.delete(cid);
      for (let i = outbox.length - 1; i >= 0; i -= 1) if (outbox[i].sessionId === id) outbox.splice(i, 1);
      for (const [k, v] of sessionIdem) if (v === id) sessionIdem.delete(k);
      sessions.delete(id);
      erased += 1;
    }
    accountSessions.delete(accountRef);
    emit('erasure', actor, { erasedSessions: erased });
    return { erasedSessions: erased };
  }

  function drainNotifications(actor) {
    assertRole(actor, 'drainNotifications');
    return outbox.splice(0, outbox.length);
  }

  return Object.freeze({
    registerModel,
    approveModel,
    suspendModel,
    rotateKey,
    revokeKey,
    startSession,
    recordConsent,
    chooseAlternative,
    issueChallenge,
    submitLivenessResult,
    listReviews,
    resolveReview,
    fileAppeal,
    decideAppeal,
    getSessionView,
    readAudit,
    purge,
    erase,
    drainNotifications,
    /** Device-side helper kept here so tests and kiosks share one MAC definition. */
    signEnvelope: signPayload,
  });
}

/** Verifies the hash chain of an exported audit log. Returns { ok, brokenAt }. */
export function verifyAuditChain(events) {
  if (!Array.isArray(events)) return { ok: false, brokenAt: 0 };
  let prev = AUDIT_GENESIS;
  for (let i = 0; i < events.length; i += 1) {
    const { hash, ...body } = events[i];
    if (body.prevHash !== prev || sha256Hex(canonicalStringify(body)) !== hash) return { ok: false, brokenAt: i };
    prev = hash;
  }
  return { ok: true, brokenAt: null };
}

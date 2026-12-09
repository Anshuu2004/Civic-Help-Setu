/**
 * Device-local fingerprint attendance adapter for authorised civic help camps (#2763).
 *
 * A pure, in-process, dependency-free adapter and rules engine for opt-in attendance
 * of camp STAFF and VOLUNTEERS. Fingerprint templates are created, stored and matched
 * only inside the protected device (secure element or OS keystore). This engine never
 * receives, stores or logs a fingerprint, minutiae, image or template. It receives a
 * small signed envelope from the device: participant reference, camp, method, a local
 * result (verified, not_verified, unavailable, locked), a device sequence number and time.
 *
 *  - Scope: only registered staff and volunteers of a camp. Citizens and beneficiaries
 *    are excluded in code (`registerParticipant` refuses them), so no citizen ever
 *    needs, or is offered, a fingerprint.
 *  - Opt-in: fingerprint use needs a granted, versioned consent. Declining or
 *    withdrawing has no penalty. PIN, card and supervisor-entered attendance have the
 *    same standing and are always available; the code has no way to require a fingerprint.
 *  - No automated penalty: a failed, locked or unavailable attempt is NEVER recorded as
 *    absence. After repeated failures the person is offered the alternatives and a human
 *    assist item is opened. Odd records (duplicates, clock skew, late sync) are flagged for
 *    a supervisor, never rejected silently and never penalised by the engine.
 *  - Withdrawal and erasure issue `delete_local_template` commands to the device that must
 *    be acknowledged; unacknowledged deletions are listed as overdue.
 *  - Disputes and corrections with separation of duties, append-only corrections, role
 *    table, hash-chained audit events without personal data, idempotent retries, replay
 *    protection by device sequence number, offline store-and-forward, retention purge and
 *    erasure, and a measured method-parity report.
 *
 * PROTOTYPE NOTICE: envelopes use a nested keyed SHA-256 digest (HMAC-style) with synthetic
 * shared secrets. A real deployment needs asymmetric device attestation, a vetted fingerprint
 * SDK and sensor, and legal review. No real sensor, SDK, accuracy figure or law is claimed.
 */

import { sha256Hex, canonicalStringify } from './privacyIntegrityService.js';
import { keyedDigest } from './wardResidencyAttestationService.js';

export const ATTENDANCE_SCHEMA_VERSION = 'device-local-attendance/1';
export const POLICY_VERSION = 'attendance-policy/2026-12-08';
export const NOTICE_VERSION = 'fingerprint-notice/1';
export const AUDIT_GENESIS = '0'.repeat(64);

export const ROLES = Object.freeze({
  CAMP_ADMIN: 'camp_admin',
  STAFF_MEMBER: 'staff_member',
  DEVICE: 'device',
  SUPERVISOR: 'supervisor',
  APPEALS_OFFICER: 'appeals_officer',
  KEY_CUSTODIAN: 'key_custodian',
  RETENTION_OFFICER: 'retention_officer',
  NOTIFIER: 'notifier',
  AUDITOR: 'auditor',
});

const PERMISSIONS = Object.freeze({
  openCamp: [ROLES.CAMP_ADMIN],
  registerParticipant: [ROLES.CAMP_ADMIN],
  consent: [ROLES.STAFF_MEMBER],
  reportEnrollment: [ROLES.DEVICE],
  recordAttendance: [ROLES.DEVICE],
  recordManual: [ROLES.SUPERVISOR],
  deviceCommands: [ROLES.DEVICE],
  listReviews: [ROLES.SUPERVISOR, ROLES.APPEALS_OFFICER],
  resolveReview: [ROLES.SUPERVISOR],
  fileDispute: [ROLES.STAFF_MEMBER],
  decideDispute: [ROLES.APPEALS_OFFICER],
  summary: [ROLES.STAFF_MEMBER, ROLES.SUPERVISOR],
  report: [ROLES.SUPERVISOR, ROLES.AUDITOR],
  pendingDeletions: [ROLES.SUPERVISOR, ROLES.AUDITOR],
  rotateKey: [ROLES.KEY_CUSTODIAN],
  revokeKey: [ROLES.KEY_CUSTODIAN],
  readAudit: [ROLES.AUDITOR],
  purge: [ROLES.RETENTION_OFFICER],
  erase: [ROLES.RETENTION_OFFICER],
  drainNotifications: [ROLES.NOTIFIER],
});

export const METHODS = Object.freeze({
  FINGERPRINT_LOCAL: 'fingerprint_local',
  PIN: 'pin',
  CARD: 'card',
  MANUAL_SUPERVISOR: 'manual_supervisor',
});

/** All methods that mark attendance with the same standing. */
export const EQUIVALENT_METHODS = Object.freeze(Object.values(METHODS));
const DEVICE_METHODS = Object.freeze([METHODS.FINGERPRINT_LOCAL, METHODS.PIN, METHODS.CARD]);
const LOCAL_RESULTS = Object.freeze(['verified', 'not_verified', 'unavailable', 'locked']);
const EVENT_TYPES = Object.freeze(['check_in', 'check_out']);
const CATEGORIES = Object.freeze(['staff', 'volunteer']);

export const REASONS = Object.freeze({
  OK: 'ok',
  BAD_SCHEMA: 'bad_schema',
  NOT_REGISTERED: 'not_registered',
  CAMP_CLOSED: 'camp_closed',
  FINGERPRINT_NOT_ENABLED: 'fingerprint_not_enabled',
  NOT_VERIFIED: 'not_verified',
  SENSOR_UNAVAILABLE: 'sensor_unavailable',
  DEVICE_LOCKED: 'device_locked',
  CONSENT_REQUIRED: 'consent_required',
  NOTICE_MISMATCH: 'notice_mismatch',
  DEVICE_KEY_INVALID: 'device_key_invalid',
  FLAGGED: 'flagged_for_supervisor',
});

export const DEFAULT_POLICY = Object.freeze({
  clockSkewMs: 5 * 60 * 1000,
  offlineMaxAgeMs: 24 * 60 * 60 * 1000,
  assistAfterFailures: 3,
  reviewDueMs: 24 * 60 * 60 * 1000,
  deletionAckDueMs: 24 * 60 * 60 * 1000,
  recordRetentionDays: 90,
  resolvedReviewRetentionDays: 90,
  auditMaxEvents: 10000,
  maxRecords: 100000,
  maxReviews: 10000,
  messageMax: 500,
  noteMax: 500,
  parityMinAttempts: 30,
  parityMaxFailureGap: 0.2,
});

const DAY_MS = 24 * 60 * 60 * 1000;
const ID = /^[A-Za-z0-9_.:-]{1,64}$/;
const BIOMETRIC_KEY = /(finger|minutia|template|image|img|frame|photo|face|iris|embedding|vector|biometric|print|raw|blob|pixel|palm)/i;
const ENVELOPE_FIELDS = Object.freeze(['deviceId', 'campId', 'participantRef', 'eventType', 'method', 'localResult', 'deviceSeq', 'deviceTime', 'offline', 'idempotencyKey']);
const ENROLL_FIELDS = Object.freeze(['deviceId', 'campId', 'participantRef', 'deviceSeq', 'idempotencyKey']);
const ACK_FIELDS = Object.freeze(['deviceId', 'commandId', 'deviceSeq', 'idempotencyKey']);

export class AttendanceError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'AttendanceError';
    this.code = code;
  }
}

/** Synthetic, clearly labelled prototype device keys. Not real secrets. */
export const SYNTHETIC_DEVICE_KEYS = Object.freeze([
  Object.freeze({
    deviceId: 'device-synthetic-01',
    keyId: 'dkey-synthetic-01-v1',
    version: 1,
    secret: 'synthetic-device-secret-01-v1-not-a-real-key',
    status: 'active',
  }),
]);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function constantTimeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function defaultRandomHex(bytes = 16) {
  const c = globalThis.crypto;
  if (!c || typeof c.getRandomValues !== 'function') throw new AttendanceError('no_random_source', 'A random source is required');
  const arr = new Uint8Array(bytes);
  c.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function assertId(value, field) {
  if (typeof value !== 'string' || !ID.test(value)) throw new AttendanceError(REASONS.BAD_SCHEMA, `${field} must match ${ID}`);
}

function rejectUnknownFields(obj, allowed, label) {
  if (!isPlainObject(obj)) throw new AttendanceError(REASONS.BAD_SCHEMA, `${label} must be an object`);
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) {
      const code = BIOMETRIC_KEY.test(key) ? 'biometric_data_rejected' : 'unknown_field';
      throw new AttendanceError(code, `${label} does not accept field "${key}" (data minimisation)`);
    }
  }
}

function boundedText(value, max, field) {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > max) {
    throw new AttendanceError(REASONS.BAD_SCHEMA, `${field} must be 1..${max} characters`);
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) throw new AttendanceError(REASONS.BAD_SCHEMA, `${field} contains control characters`);
  return value.trim();
}

function rate(num, den) {
  return den === 0 ? 0 : Math.round((num / den) * 10000) / 10000;
}

// ---------------------------------------------------------------------------
// User-facing explanations
// ---------------------------------------------------------------------------

const ALT = 'You can mark attendance with your PIN, your card, or by asking the supervisor. All of these count the same.';
const EXPLANATIONS = Object.freeze({
  [REASONS.OK]: 'Your attendance was recorded. No fingerprint left this device.',
  [REASONS.BAD_SCHEMA]: `We could not read that request. ${ALT}`,
  [REASONS.NOT_REGISTERED]: `You are not on this camp's staff or volunteer list yet. Please ask the camp administrator. ${ALT}`,
  [REASONS.CAMP_CLOSED]: `The camp is not open at this time, so the entry was not recorded. This is not a penalty; the supervisor can add it if you were on duty. ${ALT}`,
  [REASONS.FINGERPRINT_NOT_ENABLED]: `Fingerprint use is optional and is not switched on for you. ${ALT}`,
  [REASONS.NOT_VERIFIED]: `The fingerprint did not match this time. This is not recorded as absence. ${ALT}`,
  [REASONS.SENSOR_UNAVAILABLE]: `The fingerprint reader is not working right now. Nothing is recorded against you. ${ALT}`,
  [REASONS.DEVICE_LOCKED]: `The fingerprint reader is locked after several tries. Nothing is recorded against you. ${ALT}`,
  [REASONS.CONSENT_REQUIRED]: `Fingerprint use needs your consent first. You can say no at any time with no penalty. ${ALT}`,
  [REASONS.NOTICE_MISMATCH]: 'The information notice has changed. Please read the current notice before deciding. You can use your PIN, card or the supervisor meanwhile.',
  [REASONS.DEVICE_KEY_INVALID]: `This device could not be verified, so the entry was not accepted. ${ALT}`,
  [REASONS.FLAGGED]: 'Your attendance was recorded and a supervisor will look at one detail. This is routine and not a finding about you.',
});
const APPEAL_PATH = 'You can ask for a correction at any time; a different officer will review it.';

export function explainOutcome(reasonCode) {
  const text = EXPLANATIONS[reasonCode] || EXPLANATIONS[REASONS.BAD_SCHEMA];
  return reasonCode === REASONS.OK ? text : `${text} ${APPEAL_PATH}`;
}

export const CONSENT_NOTICE = Object.freeze({
  version: NOTICE_VERSION,
  purpose: 'Mark your attendance at this help camp using the fingerprint reader on the camp device. Only camp staff and volunteers may use it.',
  whereItStays: 'Your fingerprint is stored and matched only inside the device. It is never sent to this system, never shared and never searched against any other list.',
  whatIsKept: 'This system keeps only the time, the camp and the method used for each check in or out.',
  yourChoices: 'It is optional. You can use a PIN, a card or the supervisor instead, with identical standing and no penalty. You can withdraw consent at any time and the device will delete your fingerprint.',
  noAutomaticPenalty: 'A failed or unavailable reader is never recorded as absence.',
});

// ---------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------

export function createDeviceLocalAttendanceEngine({
  deviceKeys = SYNTHETIC_DEVICE_KEYS,
  policy = {},
  now = () => Date.now(),
  randomHex = defaultRandomHex,
  onEvent = null,
} = {}) {
  if (policy && Object.prototype.hasOwnProperty.call(policy, 'requireFingerprint')) {
    throw new AttendanceError('biometric_mandatory_not_allowed', 'Fingerprint use can never be made mandatory');
  }
  const cfg = { ...DEFAULT_POLICY, ...policy };
  const keys = new Map();
  for (const k of deviceKeys) keys.set(k.keyId, { ...k });

  const camps = new Map();
  const participants = new Map(); // `${campId}:${ref}` -> { campId, participantRef, category, consent, enrolledDevices:Set }
  const records = new Map();
  const reviews = new Map();
  const disputes = new Map();
  const commands = new Map();
  const lastSeq = new Map(); // deviceId -> number
  const idem = new Map(); // `${deviceId}:${key}` -> { hash, response }
  const failures = new Map(); // `${deviceId}:${ref}` -> consecutive count
  const stats = new Map(); // `${method}|${deviceId}` -> { attempts, verified }
  const outbox = [];
  const audit = [];
  let seq = 0;
  let recordOrder = 0;

  const t = () => now();
  const pkey = (campId, ref) => `${campId}:${ref}`;

  function auditActorId(actor) {
    if (!actor || !actor.id) return 'system';
    return actor.role === ROLES.STAFF_MEMBER ? `member-${sha256Hex(`audit-actor:${actor.id}`).slice(0, 12)}` : String(actor.id);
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

  function assertRole(actor, action) {
    if (!isPlainObject(actor) || typeof actor.id !== 'string' || !ID.test(actor.id)) throw new AttendanceError('unauthorized', 'actor with id and role is required');
    if (!PERMISSIONS[action].includes(actor.role)) {
      emit('access_denied', actor, { action });
      throw new AttendanceError('forbidden', `role ${actor.role} may not ${action}`);
    }
  }

  function notify(participantRef, template) {
    outbox.push({ notificationId: `n-${randomHex(8)}`, participantRef, template, createdAt: t() });
  }

  function deviceKey(deviceId) {
    for (const k of keys.values()) if (k.deviceId === deviceId && k.status === 'active') return k;
    return null;
  }

  function signEnvelope(secret, payload) {
    return keyedDigest(secret, canonicalStringify(payload));
  }

  function authenticate(actor, payload, mac, allowed, action) {
    assertRole(actor, action);
    rejectUnknownFields(payload, allowed, 'payload');
    assertId(payload.deviceId, 'deviceId');
    assertId(payload.idempotencyKey, 'idempotencyKey');
    if (!Number.isInteger(payload.deviceSeq) || payload.deviceSeq < 1) throw new AttendanceError(REASONS.BAD_SCHEMA, 'deviceSeq must be a positive integer');
    if (actor.id !== payload.deviceId) {
      emit('access_denied', actor, { action });
      throw new AttendanceError('forbidden', 'Envelope device differs from the calling device');
    }
    const key = deviceKey(payload.deviceId);
    if (!key || typeof mac !== 'string' || !constantTimeEqual(signEnvelope(key.secret, payload), mac)) {
      emit('envelope_rejected', actor, { action, reason: 'bad_device_signature' });
      throw new AttendanceError(REASONS.DEVICE_KEY_INVALID, 'Device signature is not valid');
    }
    const payloadHash = sha256Hex(canonicalStringify(payload));
    const idemKey = `${payload.deviceId}:${payload.idempotencyKey}`;
    const prior = idem.get(idemKey);
    if (prior) {
      if (prior.hash !== payloadHash) throw new AttendanceError('idempotency_conflict', 'Idempotency key was used with a different envelope');
      return { replay: { ...prior.response, replayed: true } };
    }
    if (payload.deviceSeq <= (lastSeq.get(payload.deviceId) || 0)) {
      emit('envelope_rejected', actor, { action, reason: 'sequence_replay' });
      throw new AttendanceError('replay_rejected', 'deviceSeq must increase');
    }
    lastSeq.set(payload.deviceId, payload.deviceSeq);
    return {
      remember: (response) => {
        idem.set(idemKey, { hash: payloadHash, response });
        return response;
      },
    };
  }

  function openReview(type, recordId, reason, participantRef, campId) {
    if (reviews.size >= cfg.maxReviews) throw new AttendanceError('capacity', 'Review queue is full; use the manual fallback runbook');
    const reviewId = `rv-${randomHex(8)}`;
    reviews.set(reviewId, { reviewId, type, recordId, reason, participantRef, campId, status: 'open', createdAt: t(), dueAt: t() + cfg.reviewDueMs, resolvedBy: null, resolvedAt: null, decision: null });
    emit('review_opened', null, { reviewId, type, reason, recordId });
    return reviewId;
  }

  function bump(method, deviceId, verified) {
    const k = `${method}|${deviceId}`;
    const s = stats.get(k) || { attempts: 0, verified: 0 };
    s.attempts += 1;
    if (verified) s.verified += 1;
    stats.set(k, s);
  }

  function alternatives() {
    return [METHODS.PIN, METHODS.CARD, METHODS.MANUAL_SUPERVISOR];
  }

  function notRecorded(reason, extra = {}) {
    return { recorded: false, reason, alternatives: alternatives(), explanation: explainOutcome(reason), ...extra };
  }

  // ----- camp and participants --------------------------------------------

  function openCamp(actor, { campId, startsAt, endsAt, purpose } = {}) {
    assertRole(actor, 'openCamp');
    assertId(campId, 'campId');
    if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt) || endsAt <= startsAt) throw new AttendanceError(REASONS.BAD_SCHEMA, 'startsAt and endsAt must be numbers with endsAt after startsAt');
    if (camps.has(campId)) throw new AttendanceError('camp_exists', 'Camp already exists');
    camps.set(campId, { campId, startsAt, endsAt, purpose: boundedText(purpose || 'staff and volunteer attendance', 120, 'purpose') });
    emit('camp_opened', actor, { campId });
    return { campId, startsAt, endsAt };
  }

  function registerParticipant(actor, { campId, participantRef, category } = {}) {
    assertRole(actor, 'registerParticipant');
    assertId(campId, 'campId');
    assertId(participantRef, 'participantRef');
    if (!camps.has(campId)) throw new AttendanceError('camp_unknown', 'No such camp');
    if (!CATEGORIES.includes(category)) {
      throw new AttendanceError('citizens_excluded', `category must be one of ${CATEGORIES.join(', ')}; citizens and beneficiaries are never enrolled`);
    }
    const k = pkey(campId, participantRef);
    if (participants.has(k)) return { campId, participantRef, category: participants.get(k).category, replayed: true };
    participants.set(k, { campId, participantRef, category, consent: null, enrolledDevices: new Set(), registeredAt: t() });
    emit('participant_registered', actor, { campId, category });
    return { campId, participantRef, category };
  }

  function recordConsent(actor, { campId, decision, noticeVersion } = {}) {
    assertRole(actor, 'consent');
    assertId(campId, 'campId');
    const p = participants.get(pkey(campId, actor.id));
    if (!p) return { accepted: false, reason: REASONS.NOT_REGISTERED, explanation: explainOutcome(REASONS.NOT_REGISTERED) };
    if (!['granted', 'declined', 'withdrawn'].includes(decision)) throw new AttendanceError(REASONS.BAD_SCHEMA, 'decision must be granted, declined or withdrawn');
    if (decision === 'granted' && noticeVersion !== NOTICE_VERSION) {
      return { accepted: false, reason: REASONS.NOTICE_MISMATCH, notice: CONSENT_NOTICE, explanation: explainOutcome(REASONS.NOTICE_MISMATCH) };
    }
    if (decision === 'withdrawn' && (!p.consent || p.consent.decision !== 'granted')) throw new AttendanceError('bad_state', 'No active consent to withdraw');
    p.consent = { decision, noticeVersion: noticeVersion || p.consent?.noticeVersion || null, at: t() };
    emit(`consent_${decision}`, actor, { campId });
    let deletionCommands = [];
    if (decision !== 'granted') deletionCommands = queueDeletions(p, actor);
    notify(actor.id, decision === 'granted' ? 'consent_recorded' : 'fingerprint_off_alternatives_available');
    return { accepted: true, decision, fingerprintEnabled: decision === 'granted', alternatives: alternatives(), deletionCommands };
  }

  function queueDeletions(p, actor) {
    const out = [];
    for (const deviceId of p.enrolledDevices) {
      const commandId = `cmd-${randomHex(8)}`;
      commands.set(commandId, { commandId, deviceId, participantRef: p.participantRef, campId: p.campId, type: 'delete_local_template', status: 'pending', createdAt: t(), dueAt: t() + cfg.deletionAckDueMs, confirmedAt: null });
      out.push(commandId);
      emit('deletion_requested', actor, { commandId, deviceId });
    }
    p.enrolledDevices.clear();
    if (out.length) notify(p.participantRef, 'template_deletion_requested');
    return out;
  }

  // ----- device envelopes -------------------------------------------------

  function reportEnrollment(actor, payload, mac) {
    const auth = authenticate(actor, payload, mac, ENROLL_FIELDS, 'reportEnrollment');
    if (auth.replay) return auth.replay;
    assertId(payload.campId, 'campId');
    assertId(payload.participantRef, 'participantRef');
    const p = participants.get(pkey(payload.campId, payload.participantRef));
    if (!p) return auth.remember(notRecorded(REASONS.NOT_REGISTERED, { enrolled: false }));
    if (!p.consent || p.consent.decision !== 'granted') {
      const commandId = `cmd-${randomHex(8)}`;
      commands.set(commandId, { commandId, deviceId: payload.deviceId, participantRef: p.participantRef, campId: p.campId, type: 'delete_local_template', status: 'pending', createdAt: t(), dueAt: t() + cfg.deletionAckDueMs, confirmedAt: null });
      emit('enrollment_rejected', actor, { reason: 'consent_required', commandId });
      return auth.remember(notRecorded(REASONS.CONSENT_REQUIRED, { enrolled: false, deletionCommand: commandId }));
    }
    p.enrolledDevices.add(payload.deviceId);
    emit('enrollment_recorded', actor, { campId: payload.campId });
    return auth.remember({ recorded: true, enrolled: true, explanation: 'Fingerprint attendance is switched on for you on this device. You can switch it off at any time.' });
  }

  function lastOpen(p, campId) {
    let latest = null;
    for (const r of records.values()) {
      if (r.campId === campId && r.participantRef === p.participantRef && r.status !== 'voided' && (!latest || r.deviceTime > latest.deviceTime || (r.deviceTime === latest.deviceTime && r.order > latest.order))) latest = r;
    }
    return latest;
  }

  function addRecord({ campId, participantRef, eventType, method, deviceId, deviceTime, source, flags }) {
    if (records.size >= cfg.maxRecords) throw new AttendanceError('capacity', 'Record store is full; use the manual fallback runbook');
    const recordId = `rec-${randomHex(8)}`;
    const rec = {
      recordId,
      order: ++recordOrder,
      campId,
      participantRef,
      eventType,
      method,
      deviceId,
      deviceTime,
      receivedAt: t(),
      source,
      flags: [...flags],
      status: flags.length ? 'flagged' : 'recorded',
      standing: 'full',
      handledBy: null,
    };
    records.set(recordId, rec);
    if (flags.length) rec.reviewId = openReview('flagged_record', recordId, flags.join(','), participantRef, campId);
    return rec;
  }

  function sequenceFlags(p, campId, eventType) {
    const prev = lastOpen(p, campId);
    const flags = [];
    if (eventType === 'check_in' && prev && prev.eventType === 'check_in') flags.push('duplicate_check_in');
    if (eventType === 'check_out' && (!prev || prev.eventType === 'check_out')) flags.push('check_out_without_check_in');
    return flags;
  }

  function recordAttendance(actor, payload, mac) {
    const auth = authenticate(actor, payload, mac, ENVELOPE_FIELDS, 'recordAttendance');
    if (auth.replay) return auth.replay;
    assertId(payload.campId, 'campId');
    assertId(payload.participantRef, 'participantRef');
    if (!EVENT_TYPES.includes(payload.eventType)) throw new AttendanceError(REASONS.BAD_SCHEMA, 'eventType must be check_in or check_out');
    if (!DEVICE_METHODS.includes(payload.method)) throw new AttendanceError(REASONS.BAD_SCHEMA, `method must be one of ${DEVICE_METHODS.join(', ')}`);
    if (!LOCAL_RESULTS.includes(payload.localResult)) throw new AttendanceError(REASONS.BAD_SCHEMA, `localResult must be one of ${LOCAL_RESULTS.join(', ')}`);
    if (!Number.isFinite(payload.deviceTime)) throw new AttendanceError(REASONS.BAD_SCHEMA, 'deviceTime must be a number');
    if (payload.offline !== undefined && typeof payload.offline !== 'boolean') throw new AttendanceError(REASONS.BAD_SCHEMA, 'offline must be a boolean');
    const camp = camps.get(payload.campId);
    const p = participants.get(pkey(payload.campId, payload.participantRef));
    if (!camp || !p) return auth.remember(notRecorded(REASONS.NOT_REGISTERED));
    if (payload.deviceTime < camp.startsAt || payload.deviceTime > camp.endsAt) return auth.remember(notRecorded(REASONS.CAMP_CLOSED));
    if (payload.method === METHODS.FINGERPRINT_LOCAL && (!p.consent || p.consent.decision !== 'granted' || !p.enrolledDevices.has(payload.deviceId))) {
      return auth.remember(notRecorded(REASONS.FINGERPRINT_NOT_ENABLED));
    }
    const verified = payload.localResult === 'verified';
    bump(payload.method, payload.deviceId, verified);
    const fkey = `${payload.deviceId}:${payload.participantRef}`;
    if (!verified) {
      const n = (failures.get(fkey) || 0) + 1;
      failures.set(fkey, n);
      const reason = payload.localResult === 'unavailable' ? REASONS.SENSOR_UNAVAILABLE : payload.localResult === 'locked' ? REASONS.DEVICE_LOCKED : REASONS.NOT_VERIFIED;
      let reviewId = null;
      if (n === cfg.assistAfterFailures) reviewId = openReview('assist', null, `repeated_${payload.localResult}`, payload.participantRef, payload.campId);
      emit('attempt_not_verified', actor, { campId: payload.campId, method: payload.method, localResult: payload.localResult, consecutive: n });
      return auth.remember(notRecorded(reason, { absenceRecorded: false, assistReviewId: reviewId }));
    }
    failures.delete(fkey);
    const flags = sequenceFlags(p, payload.campId, payload.eventType);
    const skew = Math.abs(payload.deviceTime - t());
    if (payload.offline === true) {
      if (skew > cfg.offlineMaxAgeMs) flags.push('stale_offline_entry');
      else if (skew > cfg.clockSkewMs) flags.push('late_sync');
    } else if (skew > cfg.clockSkewMs) flags.push('clock_skew');
    const rec = addRecord({ campId: payload.campId, participantRef: payload.participantRef, eventType: payload.eventType, method: payload.method, deviceId: payload.deviceId, deviceTime: payload.deviceTime, source: 'device', flags });
    emit('attendance_recorded', actor, { recordId: rec.recordId, campId: rec.campId, method: rec.method, eventType: rec.eventType, flags });
    return auth.remember({
      recorded: true,
      recordId: rec.recordId,
      status: rec.status,
      flags: [...rec.flags],
      reason: flags.length ? REASONS.FLAGGED : REASONS.OK,
      explanation: explainOutcome(flags.length ? REASONS.FLAGGED : REASONS.OK),
    });
  }

  function recordManual(actor, { campId, participantRef, eventType, occurredAt, reason, idempotencyKey } = {}) {
    assertRole(actor, 'recordManual');
    assertId(campId, 'campId');
    assertId(participantRef, 'participantRef');
    assertId(idempotencyKey, 'idempotencyKey');
    if (!EVENT_TYPES.includes(eventType)) throw new AttendanceError(REASONS.BAD_SCHEMA, 'eventType must be check_in or check_out');
    if (!Number.isFinite(occurredAt)) throw new AttendanceError(REASONS.BAD_SCHEMA, 'occurredAt must be a number');
    const why = boundedText(reason, cfg.noteMax, 'reason');
    const ikey = `manual:${actor.id}:${idempotencyKey}`;
    if (idem.has(ikey)) return { ...idem.get(ikey).response, replayed: true };
    const camp = camps.get(campId);
    const p = participants.get(pkey(campId, participantRef));
    if (!camp || !p) throw new AttendanceError('not_registered', 'Participant is not registered for this camp');
    if (occurredAt < camp.startsAt || occurredAt > camp.endsAt) throw new AttendanceError('camp_closed', 'occurredAt is outside the camp window');
    const rec = addRecord({ campId, participantRef, eventType, method: METHODS.MANUAL_SUPERVISOR, deviceId: null, deviceTime: occurredAt, source: 'supervisor', flags: sequenceFlags(p, campId, eventType) });
    rec.handledBy = actor.id;
    emit('manual_attendance_recorded', actor, { recordId: rec.recordId, campId, eventType, reasonLength: why.length });
    const response = { recorded: true, recordId: rec.recordId, status: rec.status, flags: [...rec.flags] };
    idem.set(ikey, { hash: ikey, response });
    return response;
  }

  // ----- device commands --------------------------------------------------

  function drainDeviceCommands(actor) {
    assertRole(actor, 'deviceCommands');
    return [...commands.values()].filter((c) => c.deviceId === actor.id && c.status === 'pending').map((c) => ({ commandId: c.commandId, type: c.type, participantRef: c.participantRef, campId: c.campId }));
  }

  function ackDeviceCommand(actor, payload, mac) {
    const auth = authenticate(actor, payload, mac, ACK_FIELDS, 'deviceCommands');
    if (auth.replay) return auth.replay;
    assertId(payload.commandId, 'commandId');
    const c = commands.get(payload.commandId);
    if (!c || c.deviceId !== payload.deviceId) throw new AttendanceError('command_unknown', 'No such command for this device');
    c.status = 'confirmed';
    c.confirmedAt = t();
    emit('deletion_confirmed', actor, { commandId: c.commandId });
    return auth.remember({ confirmed: true, commandId: c.commandId });
  }

  function pendingDeletions(actor) {
    assertRole(actor, 'pendingDeletions');
    return [...commands.values()].filter((c) => c.status === 'pending').map((c) => ({ commandId: c.commandId, deviceId: c.deviceId, createdAt: c.createdAt, overdue: t() > c.dueAt }));
  }

  // ----- review, correction, dispute --------------------------------------

  function listReviews(actor, { status = 'open' } = {}) {
    assertRole(actor, 'listReviews');
    return [...reviews.values()]
      .filter((r) => status === 'all' || r.status === status)
      .sort((a, b) => a.dueAt - b.dueAt || (a.reviewId < b.reviewId ? -1 : 1))
      .map((r) => ({ ...r, overdue: r.status === 'open' && t() > r.dueAt }));
  }

  function resolveReview(actor, { reviewId, decision, note } = {}) {
    assertRole(actor, 'resolveReview');
    const r = reviews.get(reviewId);
    if (!r) throw new AttendanceError('review_unknown', 'No such review');
    if (r.status !== 'open') throw new AttendanceError('bad_state', 'Review is already resolved');
    if (!['confirm', 'void', 'assisted'].includes(decision)) throw new AttendanceError(REASONS.BAD_SCHEMA, 'decision must be confirm, void or assisted');
    const text = boundedText(note, cfg.noteMax, 'note');
    const rec = r.recordId ? records.get(r.recordId) : null;
    if (decision === 'void' && !rec) throw new AttendanceError(REASONS.BAD_SCHEMA, 'Only a record review can be voided');
    if (rec) {
      rec.status = decision === 'void' ? 'voided' : 'confirmed';
      rec.handledBy = actor.id;
    }
    r.status = 'resolved';
    r.resolvedBy = actor.id;
    r.resolvedAt = t();
    r.decision = decision;
    emit('review_resolved', actor, { reviewId, decision, noteLength: text.length });
    return { reviewId, decision, recordStatus: rec ? rec.status : null };
  }

  function fileDispute(actor, { campId, recordId = null, message } = {}) {
    assertRole(actor, 'fileDispute');
    assertId(campId, 'campId');
    if (!participants.has(pkey(campId, actor.id))) throw new AttendanceError('not_registered', 'Not registered for this camp');
    let excluded = null;
    if (recordId !== null) {
      assertId(recordId, 'recordId');
      const rec = records.get(recordId);
      if (!rec || rec.participantRef !== actor.id) throw new AttendanceError('forbidden', 'That record is not yours');
      excluded = rec.handledBy;
    }
    const text = boundedText(message, cfg.messageMax, 'message');
    const disputeId = `dp-${randomHex(8)}`;
    disputes.set(disputeId, { disputeId, campId, participantRef: actor.id, recordId, messageLength: text.length, excludedOfficer: excluded, status: 'open', createdAt: t(), decidedBy: null, decision: null });
    emit('dispute_filed', actor, { disputeId, campId });
    notify(actor.id, 'dispute_received');
    return { disputeId, explanation: 'Your request was received. A different officer will look at it.' };
  }

  function decideDispute(actor, { disputeId, decision, note, correction } = {}) {
    assertRole(actor, 'decideDispute');
    const d = disputes.get(disputeId);
    if (!d) throw new AttendanceError('dispute_unknown', 'No such dispute');
    if (d.status !== 'open') throw new AttendanceError('bad_state', 'Dispute is already decided');
    if (d.excludedOfficer === actor.id) throw new AttendanceError('separation_of_duties', 'The dispute must be decided by someone who did not handle the record');
    if (!['accept', 'decline'].includes(decision)) throw new AttendanceError(REASONS.BAD_SCHEMA, 'decision must be accept or decline');
    const text = boundedText(note, cfg.noteMax, 'note');
    let recordId = null;
    if (decision === 'accept') {
      rejectUnknownFields(correction, ['eventType', 'occurredAt'], 'correction');
      if (!EVENT_TYPES.includes(correction.eventType) || !Number.isFinite(correction.occurredAt)) throw new AttendanceError(REASONS.BAD_SCHEMA, 'correction needs eventType and occurredAt');
      const camp = camps.get(d.campId);
      if (correction.occurredAt < camp.startsAt || correction.occurredAt > camp.endsAt) throw new AttendanceError('camp_closed', 'occurredAt is outside the camp window');
      const rec = addRecord({ campId: d.campId, participantRef: d.participantRef, eventType: correction.eventType, method: METHODS.MANUAL_SUPERVISOR, deviceId: null, deviceTime: correction.occurredAt, source: 'dispute_correction', flags: [] });
      rec.handledBy = actor.id;
      rec.corrects = d.recordId;
      recordId = rec.recordId;
    }
    d.status = 'decided';
    d.decision = decision;
    d.decidedBy = actor.id;
    emit('dispute_decided', actor, { disputeId, decision, noteLength: text.length, correctionRecordId: recordId });
    notify(d.participantRef, decision === 'accept' ? 'correction_made' : 'dispute_declined_with_next_steps');
    return { disputeId, decision, correctionRecordId: recordId };
  }

  // ----- reads and reports ------------------------------------------------

  function attendanceSummary(actor, { campId, participantRef } = {}) {
    assertRole(actor, 'summary');
    assertId(campId, 'campId');
    assertId(participantRef, 'participantRef');
    if (actor.role === ROLES.STAFF_MEMBER && actor.id !== participantRef) throw new AttendanceError('forbidden', 'Not your record');
    const mine = [...records.values()].filter((r) => r.campId === campId && r.participantRef === participantRef && r.status !== 'voided');
    const ordered = mine.slice().sort((a, b) => a.deviceTime - b.deviceTime || a.order - b.order);
    const last = ordered[ordered.length - 1] || null;
    // Method is intentionally not part of the summary: every method has the same standing.
    return {
      checkIns: mine.filter((r) => r.eventType === 'check_in').length,
      checkOuts: mine.filter((r) => r.eventType === 'check_out').length,
      openCheckIn: !!last && last.eventType === 'check_in',
      flagged: mine.filter((r) => r.status === 'flagged').length,
    };
  }

  /** Aggregate-only measurement of how each method performs, to catch an unfair fingerprint burden. */
  function methodPerformance(actor) {
    assertRole(actor, 'report');
    const byMethod = {};
    const byDevice = {};
    for (const [k, s] of stats) {
      const [method, deviceId] = k.split('|');
      byMethod[method] = byMethod[method] || { attempts: 0, verified: 0 };
      byMethod[method].attempts += s.attempts;
      byMethod[method].verified += s.verified;
      const dk = `${deviceId}|${method}`;
      byDevice[dk] = { deviceId, method, attempts: s.attempts, verifiedRate: rate(s.verified, s.attempts) };
    }
    const methods = {};
    for (const [m, s] of Object.entries(byMethod)) methods[m] = { attempts: s.attempts, verifiedRate: rate(s.verified, s.attempts) };
    const alerts = [];
    const fp = methods[METHODS.FINGERPRINT_LOCAL];
    if (fp && fp.attempts >= cfg.parityMinAttempts) {
      for (const m of [METHODS.PIN, METHODS.CARD]) {
        const o = methods[m];
        if (o && o.attempts >= cfg.parityMinAttempts && o.verifiedRate - fp.verifiedRate > cfg.parityMaxFailureGap) alerts.push(`fingerprint_burden_vs_${m}`);
      }
    }
    return { methods, devices: Object.values(byDevice).sort((a, b) => (a.deviceId + a.method < b.deviceId + b.method ? -1 : 1)), alerts, note: 'Aggregate counts only. No ML runs in this module; matching happens in the device.' };
  }

  function rotateKey(actor, { deviceId, newKeyId, newSecret } = {}) {
    assertRole(actor, 'rotateKey');
    assertId(deviceId, 'deviceId');
    assertId(newKeyId, 'newKeyId');
    if (typeof newSecret !== 'string' || newSecret.length < 16) throw new AttendanceError(REASONS.BAD_SCHEMA, 'newSecret too short');
    if (keys.has(newKeyId)) throw new AttendanceError('key_exists', 'Key id already used');
    let version = 1;
    for (const k of keys.values()) {
      if (k.deviceId === deviceId) {
        version = Math.max(version, k.version + 1);
        if (k.status === 'active') k.status = 'retired';
      }
    }
    keys.set(newKeyId, { deviceId, keyId: newKeyId, version, secret: newSecret, status: 'active' });
    emit('device_key_rotated', actor, { deviceId, newKeyId, version });
    return { deviceId, keyId: newKeyId, version };
  }

  function revokeKey(actor, { keyId, reason } = {}) {
    assertRole(actor, 'revokeKey');
    const k = keys.get(keyId);
    if (!k) throw new AttendanceError('key_unknown', 'No such key');
    k.status = 'revoked';
    emit('device_key_revoked', actor, { keyId, deviceId: k.deviceId, reason: boundedText(reason || 'unspecified', 120, 'reason') });
    return { keyId, status: k.status };
  }

  function readAudit(actor) {
    assertRole(actor, 'readAudit');
    return audit.map((e) => ({ ...e }));
  }

  function purge(actor) {
    assertRole(actor, 'purge');
    const out = { records: 0, reviews: 0, disputes: 0 };
    const recCut = t() - cfg.recordRetentionDays * DAY_MS;
    for (const [id, r] of records) {
      if (r.receivedAt < recCut) {
        records.delete(id);
        out.records += 1;
      }
    }
    const revCut = t() - cfg.resolvedReviewRetentionDays * DAY_MS;
    for (const [id, r] of reviews) {
      if (r.status === 'resolved' && r.resolvedAt < revCut) {
        reviews.delete(id);
        out.reviews += 1;
      }
    }
    for (const [id, d] of disputes) {
      if (d.status === 'decided' && d.createdAt < revCut) {
        disputes.delete(id);
        out.disputes += 1;
      }
    }
    emit('retention_purge', actor, out);
    return out;
  }

  function erase(actor, { participantRef } = {}) {
    assertRole(actor, 'erase');
    assertId(participantRef, 'participantRef');
    const out = { participants: 0, records: 0, deletionCommands: 0 };
    for (const [k, p] of participants) {
      if (p.participantRef !== participantRef) continue;
      out.deletionCommands += queueDeletions(p, actor).length;
      participants.delete(k);
      out.participants += 1;
    }
    for (const [id, r] of records) if (r.participantRef === participantRef) { records.delete(id); out.records += 1; }
    for (const [id, r] of reviews) if (r.participantRef === participantRef) reviews.delete(id);
    for (const [id, d] of disputes) if (d.participantRef === participantRef) disputes.delete(id);
    for (const k of [...failures.keys()]) if (k.endsWith(`:${participantRef}`)) failures.delete(k);
    for (let i = outbox.length - 1; i >= 0; i -= 1) if (outbox[i].participantRef === participantRef) outbox.splice(i, 1);
    emit('erasure', actor, out);
    return out;
  }

  function drainNotifications(actor) {
    assertRole(actor, 'drainNotifications');
    return outbox.splice(0, outbox.length);
  }

  return Object.freeze({
    openCamp,
    registerParticipant,
    recordConsent,
    reportEnrollment,
    recordAttendance,
    recordManual,
    drainDeviceCommands,
    ackDeviceCommand,
    pendingDeletions,
    listReviews,
    resolveReview,
    fileDispute,
    decideDispute,
    attendanceSummary,
    methodPerformance,
    rotateKey,
    revokeKey,
    readAudit,
    purge,
    erase,
    drainNotifications,
    /** Device-side helper kept here so tests and devices share one MAC definition. */
    signEnvelope,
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

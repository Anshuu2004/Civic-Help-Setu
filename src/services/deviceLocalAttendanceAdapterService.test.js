import { describe, it, expect } from 'vitest';
import {
  CONSENT_NOTICE,
  EQUIVALENT_METHODS,
  METHODS,
  NOTICE_VERSION,
  REASONS,
  ROLES,
  SYNTHETIC_DEVICE_KEYS,
  createDeviceLocalAttendanceEngine,
  explainOutcome,
  verifyAuditChain,
} from './deviceLocalAttendanceAdapterService.js';

// Every identity, key, device and camp below is a synthetic test fixture.
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const T0 = Date.UTC(2026, 11, 8, 9, 0, 0);
const DEV = SYNTHETIC_DEVICE_KEYS[0];

const admin = { id: 'admin-1', role: ROLES.CAMP_ADMIN };
const device = { id: DEV.deviceId, role: ROLES.DEVICE };
const member = { id: 'staff-ref-001', role: ROLES.STAFF_MEMBER };
const member2 = { id: 'volunteer-ref-002', role: ROLES.STAFF_MEMBER };
const supervisor = { id: 'supervisor-1', role: ROLES.SUPERVISOR };
const appealsOfficer = { id: 'appeals-1', role: ROLES.APPEALS_OFFICER };
const custodian = { id: 'custodian-1', role: ROLES.KEY_CUSTODIAN };
const retention = { id: 'retention-1', role: ROLES.RETENTION_OFFICER };
const notifier = { id: 'notifier-1', role: ROLES.NOTIFIER };
const auditor = { id: 'auditor-1', role: ROLES.AUDITOR };

function makeRandom() {
  let n = 0;
  return (bytes = 16) => {
    n += 1;
    return n.toString(16).padStart(bytes * 2, '0');
  };
}

function setup(over = {}) {
  const clock = { t: T0 };
  const events = [];
  const engine = createDeviceLocalAttendanceEngine({ now: () => clock.t, randomHex: makeRandom(), onEvent: (e) => events.push(e), ...over });
  let seq = 0;
  let idemN = 0;
  const send = (fn, fields, secret = DEV.secret) => {
    seq += 1;
    idemN += 1;
    const payload = { deviceId: DEV.deviceId, deviceSeq: seq, idempotencyKey: `i-${idemN}`, ...fields };
    return engine[fn](device, payload, engine.signEnvelope(secret, payload));
  };
  const open = () => {
    engine.openCamp(admin, { campId: 'camp-1', startsAt: T0 - HOUR, endsAt: T0 + 12 * HOUR, purpose: 'synthetic help camp' });
    engine.registerParticipant(admin, { campId: 'camp-1', participantRef: member.id, category: 'staff' });
    engine.registerParticipant(admin, { campId: 'camp-1', participantRef: member2.id, category: 'volunteer' });
  };
  const optIn = (who = member) => {
    engine.recordConsent(who, { campId: 'camp-1', decision: 'granted', noticeVersion: NOTICE_VERSION });
    return send('reportEnrollment', { campId: 'camp-1', participantRef: who.id });
  };
  const attend = (fields = {}) =>
    send('recordAttendance', { campId: 'camp-1', participantRef: member.id, eventType: 'check_in', method: METHODS.PIN, localResult: 'verified', deviceTime: clock.t, ...fields });
  return { engine, clock, events, send, open, optIn, attend };
}

describe('camp, scope and citizens', () => {
  it('registers only staff and volunteers and refuses citizens', () => {
    const { engine } = setup();
    engine.openCamp(admin, { campId: 'camp-1', startsAt: T0, endsAt: T0 + DAY });
    expect(engine.registerParticipant(admin, { campId: 'camp-1', participantRef: 'p1', category: 'staff' }).category).toBe('staff');
    for (const category of ['citizen', 'beneficiary', 'visitor', undefined]) {
      expect(() => engine.registerParticipant(admin, { campId: 'camp-1', participantRef: 'p2', category })).toThrow(/citizens and beneficiaries are never enrolled/);
    }
  });

  it('is idempotent on re-registration and validates input', () => {
    const { engine } = setup();
    engine.openCamp(admin, { campId: 'camp-1', startsAt: T0, endsAt: T0 + DAY });
    engine.registerParticipant(admin, { campId: 'camp-1', participantRef: 'p1', category: 'staff' });
    expect(engine.registerParticipant(admin, { campId: 'camp-1', participantRef: 'p1', category: 'staff' }).replayed).toBe(true);
    expect(() => engine.registerParticipant(admin, { campId: 'nope', participantRef: 'p1', category: 'staff' })).toThrow(/No such camp/);
    expect(() => engine.registerParticipant(admin, { campId: 'camp-1', participantRef: 'a b', category: 'staff' })).toThrow(/participantRef/);
    expect(() => engine.openCamp(admin, { campId: 'c2', startsAt: 5, endsAt: 4 })).toThrow(/endsAt/);
    expect(() => engine.openCamp(admin, { campId: 'camp-1', startsAt: 1, endsAt: 2 })).toThrow(/already exists/);
  });

  it('enforces roles', () => {
    const { engine } = setup();
    expect(() => engine.openCamp(member, { campId: 'c', startsAt: 1, endsAt: 2 })).toThrow(/may not/);
    expect(() => engine.registerParticipant(supervisor, { campId: 'c', participantRef: 'p', category: 'staff' })).toThrow(/may not/);
    expect(() => engine.openCamp(null, {})).toThrow(/actor/);
  });

  it('refuses a policy that would make fingerprint mandatory', () => {
    expect(() => createDeviceLocalAttendanceEngine({ policy: { requireFingerprint: true } })).toThrow(/never be made mandatory/);
    expect(() => createDeviceLocalAttendanceEngine({ policy: { requireFingerprint: false } })).toThrow(/never be made mandatory/);
  });
});

describe('consent and enrollment', () => {
  it('shows a notice that says the fingerprint stays on the device and use is optional', () => {
    expect(CONSENT_NOTICE.whereItStays).toMatch(/only inside the device/);
    expect(CONSENT_NOTICE.yourChoices).toMatch(/PIN, a card or the supervisor/);
    expect(CONSENT_NOTICE.noAutomaticPenalty).toMatch(/never recorded as absence/);
  });

  it('enrolls only after consent and rejects enrollment without it, ordering deletion', () => {
    const { engine, open, send } = setup();
    open();
    const r = send('reportEnrollment', { campId: 'camp-1', participantRef: member.id });
    expect(r.enrolled).toBe(false);
    expect(r.reason).toBe(REASONS.CONSENT_REQUIRED);
    expect(r.deletionCommand).toMatch(/^cmd-/);
    expect(engine.drainDeviceCommands(device)).toHaveLength(1);
  });

  it('records consent with a current notice and rejects a stale one', () => {
    const { engine, open } = setup();
    open();
    const stale = engine.recordConsent(member, { campId: 'camp-1', decision: 'granted', noticeVersion: 'fingerprint-notice/0' });
    expect(stale.accepted).toBe(false);
    expect(stale.reason).toBe(REASONS.NOTICE_MISMATCH);
    expect(engine.recordConsent(member, { campId: 'camp-1', decision: 'granted', noticeVersion: NOTICE_VERSION }).fingerprintEnabled).toBe(true);
  });

  it('declining has no penalty and alternatives stay available', () => {
    const { engine, open, attend } = setup();
    open();
    const r = engine.recordConsent(member, { campId: 'camp-1', decision: 'declined' });
    expect(r.fingerprintEnabled).toBe(false);
    expect(r.alternatives).toEqual([METHODS.PIN, METHODS.CARD, METHODS.MANUAL_SUPERVISOR]);
    expect(attend({ method: METHODS.CARD }).recorded).toBe(true);
  });

  it('only registered members can consent, and only for themselves', () => {
    const { engine, open } = setup();
    open();
    expect(engine.recordConsent({ id: 'stranger-1', role: ROLES.STAFF_MEMBER }, { campId: 'camp-1', decision: 'granted', noticeVersion: NOTICE_VERSION }).reason).toBe(REASONS.NOT_REGISTERED);
    expect(() => engine.recordConsent(supervisor, { campId: 'camp-1', decision: 'granted', noticeVersion: NOTICE_VERSION })).toThrow(/may not/);
    expect(() => engine.recordConsent(member, { campId: 'camp-1', decision: 'maybe' })).toThrow(/decision/);
    expect(() => engine.recordConsent(member, { campId: 'camp-1', decision: 'withdrawn' })).toThrow(/No active consent/);
  });

  it('withdrawal turns fingerprint off, orders template deletion and needs an acknowledgement', () => {
    const { engine, clock, open, optIn, send, attend } = setup();
    open();
    expect(optIn().enrolled).toBe(true);
    expect(attend({ method: METHODS.FINGERPRINT_LOCAL }).recorded).toBe(true);
    const w = engine.recordConsent(member, { campId: 'camp-1', decision: 'withdrawn' });
    expect(w.deletionCommands).toHaveLength(1);
    expect(attend({ method: METHODS.FINGERPRINT_LOCAL, eventType: 'check_out' }).reason).toBe(REASONS.FINGERPRINT_NOT_ENABLED);
    expect(attend({ method: METHODS.PIN, eventType: 'check_out' }).recorded).toBe(true);
    const [cmd] = engine.drainDeviceCommands(device);
    expect(cmd.type).toBe('delete_local_template');
    expect(engine.pendingDeletions(supervisor)[0].overdue).toBe(false);
    clock.t += 25 * HOUR;
    expect(engine.pendingDeletions(auditor)[0].overdue).toBe(true);
    expect(send('ackDeviceCommand', { commandId: cmd.commandId }).confirmed).toBe(true);
    expect(engine.pendingDeletions(supervisor)).toEqual([]);
    expect(engine.drainDeviceCommands(device)).toEqual([]);
  });

  it('refuses to acknowledge a command that belongs to another device', () => {
    const { send, open, optIn, engine } = setup();
    open();
    optIn();
    engine.recordConsent(member, { campId: 'camp-1', decision: 'withdrawn' });
    expect(() => send('ackDeviceCommand', { commandId: 'cmd-unknown' })).toThrow(/No such command/);
  });
});

describe('attendance recording', () => {
  it('records a verified fingerprint, PIN and card attempt with identical standing', () => {
    const { open, optIn, attend, engine } = setup();
    open();
    optIn();
    const a = attend({ method: METHODS.FINGERPRINT_LOCAL, eventType: 'check_in' });
    const b = attend({ method: METHODS.PIN, eventType: 'check_out' });
    expect(a.recorded && b.recorded).toBe(true);
    expect(a.status).toBe('recorded');
    expect(b.status).toBe('recorded');
    expect(EQUIVALENT_METHODS).toEqual(expect.arrayContaining([METHODS.PIN, METHODS.CARD, METHODS.MANUAL_SUPERVISOR, METHODS.FINGERPRINT_LOCAL]));
    expect(engine.attendanceSummary(supervisor, { campId: 'camp-1', participantRef: member.id })).toMatchObject({ checkIns: 1, checkOuts: 1, openCheckIn: false });
  });

  it('gives the same summary whichever method was used', () => {
    const run = (method, fingerprint) => {
      const { open, optIn, attend, engine } = setup();
      open();
      if (fingerprint) optIn();
      attend({ method, eventType: 'check_in' });
      attend({ method, eventType: 'check_out' });
      return engine.attendanceSummary(supervisor, { campId: 'camp-1', participantRef: member.id });
    };
    expect(run(METHODS.FINGERPRINT_LOCAL, true)).toEqual(run(METHODS.PIN, false));
    expect(run(METHODS.CARD, false)).toEqual(run(METHODS.PIN, false));
  });

  it('does not accept fingerprint without consent or enrollment', () => {
    const { open, attend, engine } = setup();
    open();
    const r = attend({ method: METHODS.FINGERPRINT_LOCAL });
    expect(r.recorded).toBe(false);
    expect(r.reason).toBe(REASONS.FINGERPRINT_NOT_ENABLED);
    expect(r.alternatives).toContain(METHODS.PIN);
    expect(engine.attendanceSummary(supervisor, { campId: 'camp-1', participantRef: member.id }).checkIns).toBe(0);
  });

  it('never records absence or a penalty for a failed, unavailable or locked reader', () => {
    const { open, optIn, attend, engine } = setup();
    open();
    optIn();
    for (const [localResult, reason] of [['not_verified', REASONS.NOT_VERIFIED], ['unavailable', REASONS.SENSOR_UNAVAILABLE], ['locked', REASONS.DEVICE_LOCKED]]) {
      const r = attend({ method: METHODS.FINGERPRINT_LOCAL, localResult });
      expect(r.recorded).toBe(false);
      expect(r.absenceRecorded).toBe(false);
      expect(r.reason).toBe(reason);
      expect(r.explanation).toMatch(/PIN, your card, or by asking the supervisor/);
      expect(r.explanation).toMatch(/(not recorded as absence|Nothing is recorded against you)/);
    }
    expect(engine.attendanceSummary(supervisor, { campId: 'camp-1', participantRef: member.id })).toMatchObject({ checkIns: 0, checkOuts: 0 });
  });

  it('opens a human assist item after repeated failures and resets on success', () => {
    const { open, optIn, attend, engine } = setup();
    open();
    optIn();
    attend({ method: METHODS.FINGERPRINT_LOCAL, localResult: 'not_verified' });
    attend({ method: METHODS.FINGERPRINT_LOCAL, localResult: 'not_verified' });
    attend({ method: METHODS.FINGERPRINT_LOCAL, localResult: 'verified' });
    attend({ method: METHODS.FINGERPRINT_LOCAL, localResult: 'not_verified', eventType: 'check_out' });
    expect(engine.listReviews(supervisor)).toHaveLength(0);
    attend({ method: METHODS.FINGERPRINT_LOCAL, localResult: 'not_verified', eventType: 'check_out' });
    const r = attend({ method: METHODS.FINGERPRINT_LOCAL, localResult: 'not_verified', eventType: 'check_out' });
    expect(r.assistReviewId).toMatch(/^rv-/);
    const list = engine.listReviews(supervisor);
    expect(list).toHaveLength(1);
    expect(list[0].type).toBe('assist');
    expect(engine.resolveReview(supervisor, { reviewId: list[0].reviewId, decision: 'assisted', note: 'Helped to use PIN.' }).recordStatus).toBeNull();
  });

  it('rejects entries for unregistered people and outside the camp window without penalty', () => {
    const { open, attend } = setup();
    open();
    expect(attend({ participantRef: 'unknown-ref' }).reason).toBe(REASONS.NOT_REGISTERED);
    const late = attend({ deviceTime: T0 + 20 * HOUR });
    expect(late.recorded).toBe(false);
    expect(late.reason).toBe(REASONS.CAMP_CLOSED);
    expect(late.explanation).toMatch(/not a penalty/);
    expect(attend({ campId: 'camp-none' }).reason).toBe(REASONS.NOT_REGISTERED);
  });

  it('flags duplicates, orphan check-outs and clock skew for a supervisor instead of rejecting', () => {
    const { open, attend, engine, clock } = setup();
    open();
    expect(attend({ eventType: 'check_out' }).flags).toContain('check_out_without_check_in');
    attend({ eventType: 'check_in', deviceTime: clock.t + 1 });
    const dup = attend({ eventType: 'check_in', deviceTime: clock.t + 2 });
    expect(dup.flags).toContain('duplicate_check_in');
    expect(dup.status).toBe('flagged');
    expect(dup.reason).toBe(REASONS.FLAGGED);
    expect(dup.explanation).toMatch(/not a finding about you/);
    const skew = attend({ eventType: 'check_out', deviceTime: clock.t + 10 * 60 * 1000 });
    expect(skew.flags).toContain('clock_skew');
    expect(engine.listReviews(supervisor).length).toBeGreaterThanOrEqual(3);
  });

  it('accepts offline entries, flags late sync and very old entries', () => {
    const { open, attend, clock } = setup();
    open();
    clock.t = T0 + 2 * HOUR;
    const late = attend({ offline: true, deviceTime: T0 + 1 * HOUR });
    expect(late.recorded).toBe(true);
    expect(late.flags).toEqual(['late_sync']);
    const stale = setup({ policy: { offlineMaxAgeMs: 1000 } });
    stale.open();
    stale.clock.t = T0 + HOUR;
    expect(stale.attend({ offline: true, deviceTime: T0 }).flags).toEqual(['stale_offline_entry']);
  });
});

describe('device authenticity, replay and abuse', () => {
  it('rejects a forged or tampered signature', () => {
    const { open, send, engine } = setup();
    open();
    const fields = { campId: 'camp-1', participantRef: member.id, eventType: 'check_in', method: METHODS.PIN, localResult: 'verified', deviceTime: T0 };
    expect(() => send('recordAttendance', fields, 'wrong-secret-not-the-device-key')).toThrow(/signature/);
    const payload = { deviceId: DEV.deviceId, deviceSeq: 50, idempotencyKey: 'x1', ...fields };
    const mac = engine.signEnvelope(DEV.secret, payload);
    expect(() => engine.recordAttendance(device, { ...payload, localResult: 'verified', eventType: 'check_out' }, mac)).toThrow(/signature/);
    expect(() => engine.recordAttendance(device, payload, undefined)).toThrow(/signature/);
  });

  it('rejects another device identity', () => {
    const { open, engine } = setup();
    open();
    const payload = { deviceId: 'device-other', deviceSeq: 1, idempotencyKey: 'x1', campId: 'camp-1', participantRef: member.id, eventType: 'check_in', method: METHODS.PIN, localResult: 'verified', deviceTime: T0 };
    expect(() => engine.recordAttendance(device, payload, 'x')).toThrow(/differs from the calling device/);
    expect(() => engine.recordAttendance(member, payload, 'x')).toThrow(/may not/);
  });

  it('rejects any biometric-looking field instead of storing it', () => {
    const { open, send } = setup();
    open();
    for (const field of ['fingerprintTemplate', 'minutiae', 'templateBytes', 'faceImage', 'rawSample', 'irisCode', 'embedding']) {
      let err = null;
      try {
        send('recordAttendance', { campId: 'camp-1', participantRef: member.id, eventType: 'check_in', method: METHODS.FINGERPRINT_LOCAL, localResult: 'verified', deviceTime: T0, [field]: 'AAAA' });
      } catch (e) {
        err = e;
      }
      expect(err && err.code).toBe('biometric_data_rejected');
    }
    expect(() => send('recordAttendance', { campId: 'camp-1', participantRef: member.id, eventType: 'check_in', method: METHODS.PIN, localResult: 'verified', deviceTime: T0, name: 'A Person' })).toThrow(/data minimisation/);
  });

  it('rejects prototype pollution payloads and invalid values', () => {
    const { open, engine, send } = setup();
    open();
    const polluted = JSON.parse(`{"deviceId":"${DEV.deviceId}","deviceSeq":9,"idempotencyKey":"p","__proto__":{"x":1}}`);
    expect(() => engine.recordAttendance(device, polluted, 'x')).toThrow(/does not accept/);
    const base = { campId: 'camp-1', participantRef: member.id, eventType: 'check_in', method: METHODS.PIN, localResult: 'verified', deviceTime: T0 };
    expect(() => send('recordAttendance', { ...base, eventType: 'lunch' })).toThrow(/eventType/);
    expect(() => send('recordAttendance', { ...base, method: 'face' })).toThrow(/method/);
    expect(() => send('recordAttendance', { ...base, method: METHODS.MANUAL_SUPERVISOR })).toThrow(/method/);
    expect(() => send('recordAttendance', { ...base, localResult: 'yes' })).toThrow(/localResult/);
    expect(() => send('recordAttendance', { ...base, deviceTime: 'now' })).toThrow(/deviceTime/);
    expect(() => send('recordAttendance', { ...base, offline: 'yes' })).toThrow(/offline/);
    expect(() => send('recordAttendance', { ...base, participantRef: '<x>' })).toThrow(/participantRef/);
    expect(({}).x).toBeUndefined();
  });

  it('blocks sequence replay and keeps retries idempotent', () => {
    const { open, engine } = setup();
    open();
    const payload = { deviceId: DEV.deviceId, deviceSeq: 5, idempotencyKey: 'k1', campId: 'camp-1', participantRef: member.id, eventType: 'check_in', method: METHODS.PIN, localResult: 'verified', deviceTime: T0 };
    const mac = engine.signEnvelope(DEV.secret, payload);
    const first = engine.recordAttendance(device, payload, mac);
    const again = engine.recordAttendance(device, payload, mac);
    expect(again.replayed).toBe(true);
    expect(again.recordId).toBe(first.recordId);
    const reuse = { ...payload, deviceSeq: 6, idempotencyKey: 'k2' };
    engine.recordAttendance(device, reuse, engine.signEnvelope(DEV.secret, reuse));
    const old = { ...payload, deviceSeq: 4, idempotencyKey: 'k3' };
    expect(() => engine.recordAttendance(device, old, engine.signEnvelope(DEV.secret, old))).toThrow(/must increase/);
    const clash = { ...payload, deviceSeq: 7, localResult: 'not_verified' };
    expect(() => engine.recordAttendance(device, clash, engine.signEnvelope(DEV.secret, clash))).toThrow(/Idempotency/);
    expect(engine.attendanceSummary(supervisor, { campId: 'camp-1', participantRef: member.id }).checkIns).toBe(2);
  });

  it('supports device key rotation and revocation', () => {
    const eng = setup();
    eng.open();
    eng.engine.rotateKey(custodian, { deviceId: DEV.deviceId, newKeyId: 'dkey-synthetic-01-v2', newSecret: 'synthetic-device-secret-01-v2-not-real' });
    expect(() => eng.attend()).toThrow(/signature/);
    expect(eng.send('recordAttendance', { campId: 'camp-1', participantRef: member.id, eventType: 'check_in', method: METHODS.PIN, localResult: 'verified', deviceTime: T0 }, 'synthetic-device-secret-01-v2-not-real').recorded).toBe(true);
    eng.engine.revokeKey(custodian, { keyId: 'dkey-synthetic-01-v2', reason: 'device lost' });
    expect(() => eng.send('recordAttendance', { campId: 'camp-1', participantRef: member.id, eventType: 'check_out', method: METHODS.PIN, localResult: 'verified', deviceTime: T0 }, 'synthetic-device-secret-01-v2-not-real')).toThrow(/signature/);
    expect(() => eng.engine.revokeKey(custodian, { keyId: 'nope' })).toThrow(/No such key/);
    expect(() => eng.engine.rotateKey(supervisor, { deviceId: 'd', newKeyId: 'k', newSecret: 'x'.repeat(20) })).toThrow(/may not/);
  });
});

describe('manual alternative, review and disputes', () => {
  it('lets a supervisor enter attendance with the same standing and a reason', () => {
    const { open, engine } = setup();
    open();
    const r = engine.recordManual(supervisor, { campId: 'camp-1', participantRef: member.id, eventType: 'check_in', occurredAt: T0, reason: 'Reader offline.', idempotencyKey: 'm1' });
    expect(r.recorded).toBe(true);
    expect(engine.recordManual(supervisor, { campId: 'camp-1', participantRef: member.id, eventType: 'check_in', occurredAt: T0, reason: 'Reader offline.', idempotencyKey: 'm1' }).replayed).toBe(true);
    expect(engine.attendanceSummary(supervisor, { campId: 'camp-1', participantRef: member.id }).checkIns).toBe(1);
    expect(() => engine.recordManual(supervisor, { campId: 'camp-1', participantRef: member.id, eventType: 'check_in', occurredAt: T0 + 40 * HOUR, reason: 'x', idempotencyKey: 'm2' })).toThrow(/outside the camp window/);
    expect(() => engine.recordManual(supervisor, { campId: 'camp-1', participantRef: member.id, eventType: 'check_in', occurredAt: T0, idempotencyKey: 'm3' })).toThrow(/reason/);
    expect(() => engine.recordManual(member, { campId: 'camp-1', participantRef: member.id, eventType: 'check_in', occurredAt: T0, reason: 'x', idempotencyKey: 'm4' })).toThrow(/may not/);
  });

  it('resolves flagged records by confirming or voiding, with a note', () => {
    const { open, attend, engine } = setup();
    open();
    attend({ eventType: 'check_out' });
    const [rv] = engine.listReviews(supervisor);
    expect(() => engine.resolveReview(supervisor, { reviewId: rv.reviewId, decision: 'confirm' })).toThrow(/note/);
    expect(() => engine.resolveReview(supervisor, { reviewId: rv.reviewId, decision: 'delete', note: 'x' })).toThrow(/decision/);
    expect(engine.resolveReview(supervisor, { reviewId: rv.reviewId, decision: 'void', note: 'Tapped by mistake.' }).recordStatus).toBe('voided');
    expect(() => engine.resolveReview(supervisor, { reviewId: rv.reviewId, decision: 'confirm', note: 'again' })).toThrow(/already resolved/);
    expect(engine.attendanceSummary(supervisor, { campId: 'camp-1', participantRef: member.id }).checkOuts).toBe(0);
  });

  it('sorts the queue by due date and flags overdue items', () => {
    const { open, attend, engine, clock } = setup();
    open();
    attend({ eventType: 'check_out' });
    clock.t += 30 * HOUR;
    expect(engine.listReviews(supervisor)[0].overdue).toBe(true);
    expect(() => engine.listReviews(member)).toThrow(/may not/);
  });

  it('handles disputes with separation of duties and append-only corrections', () => {
    const { open, attend, engine } = setup();
    open();
    const rec = attend({ eventType: 'check_out' });
    const [rv] = engine.listReviews(supervisor);
    engine.resolveReview(supervisor, { reviewId: rv.reviewId, decision: 'void', note: 'Voided.' });
    expect(() => engine.fileDispute(member2, { campId: 'camp-1', recordId: rec.recordId, message: 'not mine' })).toThrow(/not yours/);
    const filed = engine.fileDispute(member, { campId: 'camp-1', recordId: rec.recordId, message: 'I did check out at the end of the day.' });
    const sameOfficer = { id: supervisor.id, role: ROLES.APPEALS_OFFICER };
    expect(() => engine.decideDispute(sameOfficer, { disputeId: filed.disputeId, decision: 'decline', note: 'n' })).toThrow(/did not handle/);
    expect(() => engine.decideDispute(appealsOfficer, { disputeId: filed.disputeId, decision: 'accept', note: 'ok' })).toThrow(/correction/);
    const out = engine.decideDispute(appealsOfficer, { disputeId: filed.disputeId, decision: 'accept', note: 'Confirmed with supervisor.', correction: { eventType: 'check_out', occurredAt: T0 + HOUR } });
    expect(out.correctionRecordId).toMatch(/^rec-/);
    expect(engine.attendanceSummary(member, { campId: 'camp-1', participantRef: member.id }).checkOuts).toBe(1);
    expect(() => engine.decideDispute(appealsOfficer, { disputeId: filed.disputeId, decision: 'decline', note: 'n' })).toThrow(/already decided/);
  });

  it('allows a missing-attendance claim without a record and a decline with next steps', () => {
    const { open, engine } = setup();
    open();
    const filed = engine.fileDispute(member, { campId: 'camp-1', message: 'My check in was not recorded.' });
    const out = engine.decideDispute(appealsOfficer, { disputeId: filed.disputeId, decision: 'decline', note: 'No supporting evidence yet.' });
    expect(out.decision).toBe('decline');
    expect(engine.drainNotifications(notifier).map((n) => n.template)).toContain('dispute_declined_with_next_steps');
    expect(() => engine.fileDispute(member, { campId: 'camp-1', message: 'a'.repeat(501) })).toThrow(/1\.\.500/);
    expect(() => engine.fileDispute({ id: 'stranger', role: ROLES.STAFF_MEMBER }, { campId: 'camp-1', message: 'hi' })).toThrow(/Not registered/);
  });

  it('shows members only their own summary', () => {
    const { open, engine } = setup();
    open();
    expect(engine.attendanceSummary(member, { campId: 'camp-1', participantRef: member.id }).checkIns).toBe(0);
    expect(() => engine.attendanceSummary(member, { campId: 'camp-1', participantRef: member2.id })).toThrow(/Not your record/);
  });
});

describe('method parity report', () => {
  it('measures per-method verified rates and alerts when fingerprint burdens people more', () => {
    const { open, optIn, attend, engine } = setup({ policy: { parityMinAttempts: 10 } });
    open();
    optIn();
    for (let i = 0; i < 10; i += 1) attend({ method: METHODS.PIN, eventType: i % 2 ? 'check_out' : 'check_in' });
    for (let i = 0; i < 10; i += 1) attend({ method: METHODS.FINGERPRINT_LOCAL, localResult: i < 5 ? 'not_verified' : 'verified', eventType: i % 2 ? 'check_out' : 'check_in' });
    const rep = engine.methodPerformance(auditor);
    expect(rep.methods.pin.verifiedRate).toBe(1);
    expect(rep.methods.fingerprint_local.verifiedRate).toBe(0.5);
    expect(rep.alerts).toContain('fingerprint_burden_vs_pin');
    expect(rep.devices[0].deviceId).toBe(DEV.deviceId);
    expect(rep.note).toMatch(/No ML runs/);
    expect(() => engine.methodPerformance(member)).toThrow(/may not/);
  });

  it('does not alert on small samples', () => {
    const { open, optIn, attend, engine } = setup();
    open();
    optIn();
    attend({ method: METHODS.PIN });
    attend({ method: METHODS.FINGERPRINT_LOCAL, localResult: 'not_verified', eventType: 'check_out' });
    expect(engine.methodPerformance(supervisor).alerts).toEqual([]);
  });
});

describe('audit, privacy and retention', () => {
  it('writes a verifiable hash chain and detects tampering', () => {
    const { open, optIn, attend, engine } = setup();
    open();
    optIn();
    attend({ method: METHODS.FINGERPRINT_LOCAL });
    const log = engine.readAudit(auditor);
    expect(verifyAuditChain(log)).toEqual({ ok: true, brokenAt: null });
    const forged = log.map((e) => ({ ...e }));
    forged[2].detail = { ...forged[2].detail, method: 'edited' };
    expect(verifyAuditChain(forged).ok).toBe(false);
    expect(verifyAuditChain(log.slice(1)).ok).toBe(false);
    expect(verifyAuditChain(null).ok).toBe(false);
    expect(() => engine.readAudit(supervisor)).toThrow(/may not/);
  });

  it('keeps member references and biometric words out of the audit log', () => {
    const { open, optIn, attend, engine, events } = setup();
    open();
    optIn();
    attend({ method: METHODS.FINGERPRINT_LOCAL });
    engine.recordConsent(member, { campId: 'camp-1', decision: 'withdrawn' });
    const text = JSON.stringify(events);
    expect(text).not.toContain(member.id);
    expect(text).not.toContain(member2.id);
    expect(text).not.toMatch(/minutiae|embedding|templateBytes|faceImage/i);
  });

  it('survives a throwing observer and logs denied access', () => {
    const { engine } = setup({ onEvent: () => { throw new Error('observer down'); } });
    expect(() => engine.readAudit(supervisor)).toThrow(/may not/);
    expect(engine.readAudit(auditor).some((e) => e.type === 'access_denied')).toBe(true);
  });

  it('purges old records and resolved reviews and keeps recent ones', () => {
    const { open, attend, engine, clock } = setup();
    open();
    attend({ eventType: 'check_out' });
    engine.resolveReview(supervisor, { reviewId: engine.listReviews(supervisor)[0].reviewId, decision: 'confirm', note: 'Fine.' });
    clock.t += 30 * DAY;
    expect(engine.purge(retention).records).toBe(0);
    clock.t += 100 * DAY;
    const out = engine.purge(retention);
    expect(out.records).toBe(1);
    expect(out.reviews).toBe(1);
    expect(() => engine.purge(supervisor)).toThrow(/may not/);
  });

  it('erases one person completely, orders template deletion, and leaves others', () => {
    const { open, optIn, attend, engine } = setup();
    open();
    optIn();
    attend({ method: METHODS.FINGERPRINT_LOCAL });
    attend({ participantRef: member2.id });
    engine.fileDispute(member, { campId: 'camp-1', message: 'check please' });
    const out = engine.erase(retention, { participantRef: member.id });
    expect(out).toMatchObject({ participants: 1, records: 1, deletionCommands: 1 });
    expect(engine.attendanceSummary(supervisor, { campId: 'camp-1', participantRef: member2.id }).checkIns).toBe(1);
    expect(engine.attendanceSummary(supervisor, { campId: 'camp-1', participantRef: member.id }).checkIns).toBe(0);
    expect(engine.drainDeviceCommands(device)).toHaveLength(1);
    expect(engine.drainNotifications(notifier).every((n) => n.participantRef !== member.id)).toBe(true);
    expect(() => engine.erase(retention, { participantRef: 'bad ref' })).toThrow(/participantRef/);
  });

  it('caps record and review capacity with an explicit manual-fallback error', () => {
    const a = setup({ policy: { maxRecords: 1 } });
    a.open();
    a.attend();
    expect(() => a.attend({ eventType: 'check_out' })).toThrow(/manual fallback/);
    const b = setup({ policy: { maxReviews: 1 } });
    b.open();
    b.attend({ eventType: 'check_out' });
    expect(() => b.attend({ eventType: 'check_out', deviceTime: T0 + 5 })).toThrow(/manual fallback/);
  });

  it('is deterministic for the same inputs', () => {
    const run = () => {
      const { open, optIn, attend, engine } = setup();
      open();
      optIn();
      attend({ method: METHODS.FINGERPRINT_LOCAL });
      return engine.readAudit(auditor).map((e) => e.hash);
    };
    expect(run()).toEqual(run());
  });
});

describe('explanations', () => {
  it('has plain-language ASCII text for every reason and names a next step', () => {
    for (const code of Object.values(REASONS)) {
      const text = explainOutcome(code);
      expect(text.length).toBeGreaterThan(20);
      expect(text).toMatch(/^[\x20-\x7e]+$/);
      if (code !== REASONS.OK) expect(text).toMatch(/PIN|different officer|supervisor|Please read/);
    }
    expect(explainOutcome('mystery')).toMatch(/PIN/);
  });
});

import { describe, expect, it } from 'vitest';
import { createHash, createHmac } from 'node:crypto';
import {
  CHECKIN_METHODS,
  DEFAULT_SOURCES,
  DoorstepError,
  STATES,
  STATUS_MESSAGES,
  TRANSITIONS,
  ageBandOf,
  canonicalJson,
  cleanText,
  createDoorstepService,
  findForbiddenFields,
  hmacSha256Hex,
  maskContact,
  missingLocaleKeys,
  safeEqual,
  sha256Hex,
  verifyAuditChain,
} from './seniorDoorstepServiceRequestService';

// All fixtures here are SYNTHETIC. No real person, address, scheme or office is used.
const NOW = Date.UTC(2026, 11, 8, 6, 0, 0);
const DAY = 86400000;
const KEY = 'synthetic-test-signing-key-0001';
const CITIZEN = { id: 'resident-1', role: 'citizen' };
const COUNTER = { id: 'counter-1', role: 'counter_staff' };
const FIELD = { id: 'field-1', role: 'field_staff' };
const REVIEWER_A = { id: 'rev-a', role: 'reviewer' };
const REVIEWER_B = { id: 'rev-b', role: 'reviewer' };
const SYSTEM = { id: 'rules', role: 'system' };

const WINDOW = { start: Date.UTC(2026, 11, 9, 10, 0, 0), end: Date.UTC(2026, 11, 9, 12, 0, 0) };

function make(extra = {}) {
  let t = NOW;
  const clock = { now: () => t, set: (v) => { t = v; }, advance: (ms) => { t += ms; } };
  const svc = createDoorstepService({ now: clock.now, signingKey: KEY, ...extra });
  return { svc, clock };
}

const baseRequest = (over = {}) => ({
  serviceType: 'form_assistance',
  age: 72,
  ward: 'Ward 7',
  addressRef: 'addr-ref-0001',
  contact: '9876543210',
  consent: { granted: true },
  mobilityLimited: true,
  livesAlone: false,
  ...over,
});

function toScheduled(svc, over = {}) {
  const v = svc.submitRequest(baseRequest(over), CITIZEN);
  expect(v.state).toBe(STATES.APPROVED);
  svc.scheduleVisit(v.id, { ...WINDOW, slotId: 'slot-a', staffId: 'field-1' }, COUNTER);
  return v.id;
}

describe('crypto helpers', () => {
  it('sha256 matches published vectors and node crypto', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    for (const s of ['a', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(64), 'x'.repeat(1000), 'caf' + String.fromCharCode(233, 32, 8364, 32, 55357, 56832)]) {
      expect(sha256Hex(s)).toBe(createHash('sha256').update(s, 'utf8').digest('hex'));
    }
  });

  it('hmac matches RFC 4231 case 2 and node crypto, including long keys', () => {
    expect(hmacSha256Hex('Jefe', 'what do ya want for nothing?')).toBe('5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843');
    const longKey = 'k'.repeat(100);
    expect(hmacSha256Hex(longKey, 'msg')).toBe(createHmac('sha256', longKey).update('msg').digest('hex'));
  });

  it('canonicalJson ignores key order and safeEqual rejects length mismatch', () => {
    expect(canonicalJson({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe(canonicalJson({ a: [2, { c: 2, d: 1 }], b: 1 }));
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'ab')).toBe(false);
    expect(safeEqual(null, 'x')).toBe(false);
  });
});

describe('minimisation and input safety', () => {
  it('stores an age band, a masked hint and no raw contact or birth data', () => {
    const { svc } = make();
    const v = svc.submitRequest(baseRequest(), CITIZEN);
    const raw = JSON.stringify(svc.getRaw(v.id));
    expect(raw).not.toContain('9876543210');
    expect(raw).not.toContain('"age"');
    expect(v.applicant.ageBand).toBe('70-79');
    expect(v.applicant.contactHint).toBe('****10');
    expect(v.applicant.contactHash).toBeUndefined();
  });

  it('rejects biometric and identity fields at any depth', () => {
    const { svc } = make();
    for (const bad of [{ fingerprint: 'x' }, { photo: 'x' }, { Aadhaar: '1' }, { applicant: { faceImage: 'x' } }, { dob: '1950-01-01' }, { 'full_name': 'A' }, { address: '1 Road' }]) {
      expect(() => svc.submitRequest(baseRequest(bad), CITIZEN)).toThrow(DoorstepError);
    }
    expect(findForbiddenFields({ a: { b: { iris: 1 } } })).toEqual(['a.b.iris']);
  });

  it('rejects markup, control characters and long digit runs in free text', () => {
    const { svc } = make();
    expect(() => svc.submitRequest(baseRequest({ note: '<script>x</script>' }), CITIZEN)).toThrow(/markup/);
    expect(() => svc.submitRequest(baseRequest({ note: 'call 98765 43210 now' }), CITIZEN)).toThrow(/phone|identity/);
    expect(() => svc.submitRequest(baseRequest({ note: 'a\u0000b' }), CITIZEN)).toThrow(DoorstepError);
    expect(() => svc.submitRequest(baseRequest({ note: 'x'.repeat(281) }), CITIZEN)).toThrow(/longer/);
    expect(cleanText('  ok  ', 10)).toBe('ok');
    expect(cleanText(undefined, 10)).toBe('');
    expect(() => cleanText(5, 10)).toThrow(DoorstepError);
  });

  it('requires consent, a valid age, an opaque address reference and a known service', () => {
    const { svc } = make();
    expect(() => svc.submitRequest(baseRequest({ consent: { granted: false } }), CITIZEN)).toThrow(/consent/i);
    expect(() => svc.submitRequest(baseRequest({ consent: undefined }), CITIZEN)).toThrow(DoorstepError);
    expect(() => svc.submitRequest(baseRequest({ age: 'seventy' }), CITIZEN)).toThrow(/Age/);
    expect(() => svc.submitRequest(baseRequest({ age: -1 }), CITIZEN)).toThrow(DoorstepError);
    expect(() => svc.submitRequest(baseRequest({ addressRef: '12, Some Road, Town' }), CITIZEN)).toThrow(/addressRef/);
    expect(() => svc.submitRequest(baseRequest({ serviceType: 'unknown' }), CITIZEN)).toThrow(/service/);
    expect(() => svc.submitRequest(baseRequest({ channel: 'fax' }), CITIZEN)).toThrow(/channel/);
    expect(() => svc.submitRequest(null, CITIZEN)).toThrow(DoorstepError);
    expect(() => svc.submitRequest(baseRequest({ language: 'not a tag!' }), CITIZEN)).toThrow(/Language/);
  });

  it('helper functions behave at their boundaries', () => {
    expect(ageBandOf(59)).toBe('under60');
    expect(ageBandOf(60)).toBe('60-69');
    expect(ageBandOf(79)).toBe('70-79');
    expect(ageBandOf(80)).toBe('80-89');
    expect(ageBandOf(90)).toBe('90plus');
    expect(ageBandOf(-1)).toBeNull();
    expect(ageBandOf(70.5)).toBeNull();
    expect(maskContact('12345')).toBeNull();
    expect(maskContact('+91 98765 43210')).toBe('****10');
  });
});

describe('eligibility and routing (advisory, never a denial)', () => {
  it('approves a clean eligible request by rules and records the explanation', () => {
    const { svc } = make();
    const v = svc.submitRequest(baseRequest(), CITIZEN);
    expect(v.state).toBe(STATES.APPROVED);
    expect(v.eligibility.outcome).toBe('eligible');
    expect(v.eligibility.reasons.map((r) => r.code)).toContain('age_ok');
    expect(v.eligibility.advisory).toBe(true);
    expect(v.eligibility.method).toBe('deterministic_rules');
  });

  it('sends under-age, implausible age and unconfirmed proxy requests to a person, not to a refusal', () => {
    const { svc } = make();
    const young = svc.submitRequest(baseRequest({ age: 59 }), CITIZEN);
    expect(young.state).toBe(STATES.NEEDS_REVIEW);
    expect(young.eligibility.reasons.map((r) => r.code)).toContain('below_min_age');
    const odd = svc.submitRequest(baseRequest({ age: 125 }), CITIZEN);
    expect(odd.state).toBe(STATES.NEEDS_REVIEW);
    const proxy = svc.submitRequest(baseRequest({ proxy: { relationship: 'neighbour', confirmedByResident: false } }), COUNTER);
    expect(proxy.state).toBe(STATES.NEEDS_REVIEW);
    expect(proxy.eligibility.reasons.map((r) => r.code)).toContain('proxy_unconfirmed');
    expect(['declined']).not.toContain(young.state);
  });

  it('boundary: exactly the configured minimum age is eligible, and the minimum is configurable', () => {
    const { svc } = make();
    expect(svc.evaluateEligibility({ age: 60, serviceType: 'form_assistance', consent: { granted: true } }).outcome).toBe('eligible');
    expect(svc.evaluateEligibility({ age: 59, serviceType: 'form_assistance', consent: { granted: true } }).outcome).toBe('needs_human_review');
    const { svc: svc2 } = make({ config: { minAge: 65 } });
    expect(svc2.evaluateEligibility({ age: 62, serviceType: 'form_assistance', consent: { granted: true } }).outcome).toBe('needs_human_review');
  });

  it('automation can never decline, and may only approve clean eligible requests', () => {
    const { svc } = make();
    const v = svc.submitRequest(baseRequest({ age: 50 }), CITIZEN);
    expect(() => svc.transition(v.id, STATES.DECLINED, { actor: SYSTEM, reasonCode: 'x', reason: 'auto' })).toThrow(/may not move/);
    expect(() => svc.transition(v.id, STATES.APPROVED, { actor: SYSTEM })).toThrow(/may not move/);
    expect(svc.getRaw(v.id).state).toBe(STATES.NEEDS_REVIEW);
  });

  it('the transition table has no path where the system role reaches declined', () => {
    for (const targets of Object.values(TRANSITIONS)) {
      if (targets.declined) expect(targets.declined).not.toContain('system');
    }
  });
});

describe('workflow, review, correction and appeal', () => {
  it('a reviewer decline needs a reason and exposes appeal and non-digital routes', () => {
    const { svc } = make();
    const v = svc.submitRequest(baseRequest({ age: 55 }), CITIZEN);
    expect(() => svc.transition(v.id, STATES.DECLINED, { actor: REVIEWER_A })).toThrow(/reason/);
    expect(() => svc.transition(v.id, STATES.DECLINED, { actor: COUNTER, reasonCode: 'r', reason: 'x' })).toThrow(/may not/);
    svc.transition(v.id, STATES.DECLINED, { actor: REVIEWER_A, reasonCode: 'outside_scope', reason: 'Service covers older residents only; counter can suggest another route.' });
    const status = svc.statusView(v.ref);
    expect(status.canAppeal).toBe(true);
    expect(status.nonDigitalOptions.length).toBeGreaterThanOrEqual(3);
    expect(status.nextStep).toMatch(/appeal/i);
  });

  it('appeal is decided by a different reviewer than the one who declined (four eyes)', () => {
    const { svc } = make();
    const v = svc.submitRequest(baseRequest({ age: 55 }), CITIZEN);
    svc.transition(v.id, STATES.DECLINED, { actor: REVIEWER_A, reasonCode: 'outside_scope', reason: 'Not within the configured age rule.' });
    expect(() => svc.fileAppeal(v.id, { grounds: '<b>help</b>' }, CITIZEN)).toThrow(/markup/);
    svc.fileAppeal(v.id, { grounds: 'I have a medical letter at the counter.' }, CITIZEN);
    expect(svc.getRaw(v.id).state).toBe(STATES.APPEAL_OPEN);
    expect(() => svc.transition(v.id, STATES.APPROVED, { actor: REVIEWER_A, reasonCode: 'upheld' })).toThrow(/different reviewer/);
    expect(() => svc.transition(v.id, STATES.CLOSED, { actor: REVIEWER_A, reasonCode: 'x' })).toThrow(/different reviewer/);
    svc.transition(v.id, STATES.APPROVED, { actor: REVIEWER_B, reasonCode: 'appeal_allowed' });
    expect(svc.getRaw(v.id).state).toBe(STATES.APPROVED);
  });

  it('appeal is only possible after a decline', () => {
    const { svc } = make();
    const v = svc.submitRequest(baseRequest(), CITIZEN);
    expect(() => svc.fileAppeal(v.id, { grounds: 'x' }, CITIZEN)).toThrow(/declined/);
  });

  it('corrections are limited to known fields and resolved only by a reviewer', () => {
    const { svc } = make();
    const v = svc.submitRequest(baseRequest(), CITIZEN);
    expect(() => svc.fileCorrection(v.id, { field: 'consent', requestedValueNote: 'x' }, CITIZEN)).toThrow(/cannot be corrected/);
    svc.fileCorrection(v.id, { field: 'ward', requestedValueNote: 'Should be Ward 8' }, CITIZEN);
    expect(() => svc.resolveCorrection(v.id, 'c-1', { accepted: true, note: 'ok' }, COUNTER)).toThrow(/reviewer/);
    const after = svc.resolveCorrection(v.id, 'c-1', { accepted: true, note: 'Updated' }, REVIEWER_A);
    expect(after.corrections[0].status).toBe('accepted');
    expect(() => svc.resolveCorrection(v.id, 'c-1', { accepted: false, note: 'again' }, REVIEWER_A)).toThrow(/open correction/);
  });

  it('rejects illegal transitions and missing actors', () => {
    const { svc } = make();
    const v = svc.submitRequest(baseRequest(), CITIZEN);
    expect(() => svc.transition(v.id, STATES.COMPLETED, { actor: FIELD })).toThrow(/Cannot move/);
    expect(() => svc.transition(v.id, STATES.CANCELLED, {})).toThrow(/actor/);
    expect(() => svc.transition('nope', STATES.CANCELLED, { actor: CITIZEN })).toThrow(/No such/);
    svc.transition(v.id, STATES.CANCELLED, { actor: CITIZEN });
    svc.transition(v.id, STATES.CLOSED, { actor: SYSTEM });
    expect(() => svc.transition(v.id, STATES.APPROVED, { actor: REVIEWER_A })).toThrow(/Cannot move/);
  });
});

describe('appointments', () => {
  it('accepts a valid window and rejects invalid ones with explained errors', () => {
    const { svc } = make();
    expect(svc.validateWindow(WINDOW.start, WINDOW.end, NOW).ok).toBe(true);
    const codes = (s, e) => svc.validateWindow(s, e, NOW).errors.map((x) => x.code);
    expect(codes(WINDOW.end, WINDOW.start)).toContain('window_order');
    expect(codes(WINDOW.start, WINDOW.start + 10 * 60000)).toContain('window_short');
    expect(codes(WINDOW.start, WINDOW.start + 5 * 3600000)).toContain('window_long');
    expect(codes(NOW - 3600000, NOW + 3600000)).toContain('window_past');
    expect(codes(NOW + 40 * DAY, NOW + 40 * DAY + 3600000)).toContain('window_far');
    expect(codes(Date.UTC(2026, 11, 9, 7, 0), Date.UTC(2026, 11, 9, 9, 0))).toContain('window_hours');
    expect(codes(Date.UTC(2026, 11, 9, 16, 0), Date.UTC(2026, 11, 9, 18, 0))).toContain('window_hours');
    expect(codes(Date.UTC(2026, 11, 9, 16, 0), Date.UTC(2026, 11, 10, 10, 0))).toContain('window_overnight');
    expect(codes('garbage', 'nonsense')).toEqual(['window_invalid']);
  });

  it('enforces slot capacity and allows rescheduling into a free slot', () => {
    const { svc } = make({ config: { slotCapacity: 2 } });
    const ids = [1, 2, 3].map(() => svc.submitRequest(baseRequest({ contact: undefined }), CITIZEN).id);
    svc.scheduleVisit(ids[0], { ...WINDOW, slotId: 's1' }, COUNTER);
    svc.scheduleVisit(ids[1], { ...WINDOW, slotId: 's1' }, COUNTER);
    expect(() => svc.scheduleVisit(ids[2], { ...WINDOW, slotId: 's1' }, COUNTER)).toThrow(/rejected/);
    svc.scheduleVisit(ids[2], { ...WINDOW, slotId: 's2' }, COUNTER);
    // Rescheduling a booked case into its own slot is not blocked by itself.
    const again = svc.scheduleVisit(ids[0], { ...WINDOW, slotId: 's1' }, CITIZEN);
    expect(again.appointment.rescheduledCount).toBe(1);
  });
});

describe('signed visit events', () => {
  const at = Date.UTC(2026, 11, 9, 10, 30, 0);

  it('verifies a correctly signed in-window event and allows completion', () => {
    const { svc } = make();
    const id = toScheduled(svc);
    const ev = svc.signVisitEvent({ caseId: id, staffId: 'field-1', method: 'resident_code', at });
    const v = svc.recordVisit(ev, FIELD);
    expect(v.state).toBe(STATES.VISITED);
    expect(v.visit.verification).toBe('verified');
    svc.transition(id, STATES.COMPLETED, { actor: FIELD, reasonCode: 'done' });
    expect(svc.getRaw(id).state).toBe(STATES.COMPLETED);
  });

  it('a tampered or wrongly signed event goes to human review, not to refusal', () => {
    const { svc } = make();
    const id = toScheduled(svc);
    const ev = svc.signVisitEvent({ caseId: id, staffId: 'field-1', method: 'witness_name', at });
    const v = svc.recordVisit({ ...ev, at: new Date(at + 60000).toISOString() }, FIELD);
    expect(svc.getRaw(id).state).toBe(STATES.NEEDS_REVIEW);
    expect(v.visit.problems).toContain('bad_signature');
    expect(() => svc.transition(id, STATES.COMPLETED, { actor: FIELD })).toThrow(/Cannot move/);
    // A reviewer can still bring it to approval and re-schedule; service is not lost.
    svc.transition(id, STATES.APPROVED, { actor: REVIEWER_A, reasonCode: 'review_ok' });
  });

  it('an event signed with another key fails', () => {
    const { svc } = make();
    const { svc: other } = make({ signingKey: 'different-synthetic-key-0002' });
    const id = toScheduled(svc);
    const ev = other.getRaw ? { eventId: 've-x', caseId: id, staffId: 'field-1', method: 'resident_code', at: new Date(at).toISOString(), appointmentStart: svc.getRaw(id).appointment.start } : null;
    ev.signature = hmacSha256Hex('different-synthetic-key-0002', canonicalJson({ eventId: ev.eventId, caseId: ev.caseId, staffId: ev.staffId, method: ev.method, at: ev.at, appointmentStart: ev.appointmentStart }));
    expect(svc.recordVisit(ev, FIELD).visit.problems).toContain('bad_signature');
  });

  it('out-of-window check-ins are flagged; the tolerance edge is inclusive', () => {
    const { svc } = make();
    const id = toScheduled(svc);
    const early = svc.signVisitEvent({ caseId: id, staffId: 'field-1', method: 'counter_signature', at: WINDOW.start - 61 * 60000 });
    expect(svc.recordVisit(early, FIELD).visit.problems).toContain('outside_window');

    const { svc: s2 } = make();
    const id2 = toScheduled(s2);
    const edge = s2.signVisitEvent({ caseId: id2, staffId: 'field-1', method: 'paper_receipt', at: WINDOW.start - 60 * 60000 });
    expect(s2.recordVisit(edge, FIELD).visit.verification).toBe('verified');
  });

  it('a different staff member is flagged; unsupported (biometric) methods are refused', () => {
    const { svc } = make();
    const id = toScheduled(svc);
    const ev = svc.signVisitEvent({ caseId: id, staffId: 'field-9', method: 'resident_code', at });
    expect(svc.recordVisit(ev, { id: 'field-9', role: 'field_staff' }).visit.problems).toContain('different_staff');
    const { svc: s2 } = make();
    const id2 = toScheduled(s2);
    const bio = { eventId: 've-1', caseId: id2, staffId: 'field-1', method: 'fingerprint', at: new Date(at).toISOString(), signature: 'x' };
    expect(() => s2.recordVisit(bio, FIELD)).toThrow(/biometric/);
    expect(CHECKIN_METHODS.some((m) => /finger|face|iris|bio/.test(m))).toBe(false);
  });

  it('a replayed event is rejected and cannot verify a rescheduled visit', () => {
    const { svc } = make();
    const id = toScheduled(svc);
    const ev = svc.signVisitEvent({ caseId: id, staffId: 'field-1', method: 'resident_code', at });
    svc.recordVisit(ev, FIELD);
    expect(() => svc.recordVisit(ev, FIELD)).toThrow(/scheduled/);
  });

  it('refuses to sign without a strong key and refuses events for unscheduled cases', () => {
    const svc = createDoorstepService({ now: () => NOW, signingKey: 'short' });
    const v = svc.submitRequest(baseRequest(), CITIZEN);
    expect(() => svc.signVisitEvent({ caseId: v.id, staffId: 'f', method: 'resident_code', at: NOW })).toThrow(/signing key/);
    expect(() => svc.recordVisit({ caseId: v.id, method: 'resident_code' }, FIELD)).toThrow(/scheduled/);
    expect(() => svc.recordVisit(null, FIELD)).toThrow(DoorstepError);
  });

  it('completion without a verified visit needs a reviewer override', () => {
    const { svc } = make();
    const id = toScheduled(svc);
    svc.transition(id, STATES.VISITED, { actor: FIELD });
    expect(() => svc.transition(id, STATES.COMPLETED, { actor: FIELD })).toThrow(/verified visit/);
    svc.transition(id, STATES.COMPLETED, { actor: REVIEWER_A, reasonCode: 'manual_override' });
    expect(svc.getRaw(id).state).toBe(STATES.COMPLETED);
  });
});

describe('duplicate detection', () => {
  it('flags the same contact and service within the window and routes to a person', () => {
    const { svc } = make();
    const first = svc.submitRequest(baseRequest(), CITIZEN);
    const second = svc.submitRequest(baseRequest(), CITIZEN);
    expect(first.state).toBe(STATES.APPROVED);
    expect(second.state).toBe(STATES.NEEDS_REVIEW);
    expect(second.flags[0].code).toBe('possible_duplicate');
    expect(second.flags[0].matches[0].id).toBe(first.id);
  });

  it('does not flag a different service, a different contact, a request outside the window or no contact', () => {
    const { svc, clock } = make();
    svc.submitRequest(baseRequest(), CITIZEN);
    expect(svc.submitRequest(baseRequest({ serviceType: 'document_pickup' }), CITIZEN).flags).toEqual([]);
    expect(svc.submitRequest(baseRequest({ contact: '9000000000' }), CITIZEN).flags).toEqual([]);
    expect(svc.submitRequest(baseRequest({ contact: undefined }), CITIZEN).flags).toEqual([]);
    clock.advance(31 * DAY);
    expect(svc.submitRequest(baseRequest(), CITIZEN).flags).toEqual([]);
  });
});

describe('explainable priority (ordering only)', () => {
  it('lists each factor with its contribution and a bounded confidence', () => {
    const { svc, clock } = make();
    const a = svc.submitRequest(baseRequest({ age: 91, mobilityLimited: true, livesAlone: true, contact: undefined }), CITIZEN);
    clock.advance(14 * DAY);
    const p = svc.priorityOf(svc.getRaw(a.id));
    expect(p.factors.map((f) => f.factor)).toEqual(['ageBand', 'mobilityLimited', 'livesAlone', 'waitingDays']);
    expect(p.score).toBeCloseTo(p.factors.reduce((s, f) => s + f.contribution, 0), 3);
    expect(p.score).toBeLessThanOrEqual(1);
    expect(p.confidence).toBeGreaterThan(0);
    expect(p.confidence).toBeLessThanOrEqual(1);
    expect(p.use).toBe('ordering_only');
    expect(p.cannotDeny).toBe(true);
  });

  it('ranks deterministically with ties broken by id and never changes a case state', () => {
    const { svc } = make();
    const ids = [60, 85, 85].map((age) => svc.submitRequest(baseRequest({ age, contact: undefined, mobilityLimited: false }), CITIZEN).id);
    const ranked = svc.rankForScheduling([...ids].reverse()).map((r) => r.id);
    expect(ranked).toEqual([ids[1], ids[2], ids[0]]);
    expect(svc.rankForScheduling(ids)).toEqual(svc.rankForScheduling(ids));
    for (const id of ids) expect(svc.getRaw(id).state).toBe(STATES.APPROVED);
  });
});

describe('audit trail', () => {
  it('chains every event and detects tampering', () => {
    const { svc } = make();
    const id = toScheduled(svc);
    const raw = svc.getRaw(id);
    expect(raw.audit.length).toBeGreaterThanOrEqual(3);
    expect(verifyAuditChain(raw)).toEqual({ ok: true, brokenAt: -1 });
    const forged = JSON.parse(JSON.stringify(raw));
    forged.audit[1].actorId = 'someone-else';
    expect(verifyAuditChain(forged)).toEqual({ ok: false, brokenAt: 1 });
    const dropped = JSON.parse(JSON.stringify(raw));
    dropped.audit.splice(1, 1);
    expect(verifyAuditChain(dropped).ok).toBe(false);
  });

  it('is deterministic for a fixed clock', () => {
    const run = () => {
      const { svc } = make();
      const v = svc.submitRequest(baseRequest(), CITIZEN);
      return svc.getRaw(v.id).audit.map((e) => e.hash);
    };
    expect(run()).toEqual(run());
  });
});

describe('role-based views and privacy', () => {
  it('limits fields per role and never exposes the contact hash', () => {
    const { svc } = make();
    const v = svc.submitRequest(baseRequest({ note: 'prefers morning visits' }), CITIZEN);
    const citizen = svc.view(v.id, 'citizen');
    expect(citizen.applicant).toBeUndefined();
    expect(citizen.audit).toBeUndefined();
    const field = svc.view(v.id, 'field_staff');
    expect(field.applicant.contactHint).toBeUndefined();
    expect(field.note).toBeUndefined();
    const reviewer = svc.view(v.id, 'reviewer');
    expect(reviewer.audit.length).toBeGreaterThan(0);
    for (const role of ['citizen', 'counter_staff', 'field_staff', 'reviewer', 'auditor', 'system']) {
      expect(JSON.stringify(svc.view(v.id, role))).not.toMatch(/contactHash|9876543210/);
    }
    expect(() => svc.view(v.id, 'visitor')).toThrow(/Unknown role/);
  });

  it('public status carries no identity and cites sources with a verification date', () => {
    const { svc } = make();
    const v = svc.submitRequest(baseRequest({ note: 'prefers morning visits' }), CITIZEN);
    const status = svc.statusView(v.ref);
    const text = JSON.stringify(status);
    expect(text).not.toMatch(/Ward 7|addr-ref|prefers|\*\*\*\*10|hash/);
    expect(status.citations.length).toBe(3);
    for (const c of status.citations) {
      expect(c.lastVerified).toBe('2026-12-08');
      expect(c.url).toBeNull();
      expect(c.status).toBe('unverified-placeholder');
    }
    expect(Object.keys(DEFAULT_SOURCES)).toEqual(['workflow', 'eligibility', 'appeal']);
    expect(() => svc.statusView('SDS-NOPE0000')).toThrow(/No request/);
  });
});

describe('multilingual status and fallback', () => {
  it('every state has a headline and next step in the default catalogue', () => {
    expect(missingLocaleKeys(STATUS_MESSAGES.en)).toEqual([]);
    expect(missingLocaleKeys(STATUS_MESSAGES['x-pseudo'])).toEqual([]);
    expect(missingLocaleKeys({})).toHaveLength(Object.keys(STATES).length);
  });

  it('uses a complete locale, and falls back to English for unknown or incomplete ones', () => {
    const { svc } = make({ locales: { 'xx-bad': { submitted: ['only', 'one'] } } });
    const v = svc.submitRequest(baseRequest(), CITIZEN);
    expect(svc.statusView(v.ref, 'x-pseudo').headline).toMatch(/^\[!!/);
    expect(svc.statusView(v.ref, 'x-pseudo').language).toBe('x-pseudo');
    expect(svc.statusView(v.ref, 'fr').language).toBe('en');
    expect(svc.statusView(v.ref, 'xx-bad').language).toBe('en');
  });

  it('status strings are short enough for a phone screen and ASCII', () => {
    for (const [headline, next] of Object.values(STATUS_MESSAGES.en)) {
      expect(headline.length).toBeLessThanOrEqual(40);
      expect(next.length).toBeLessThanOrEqual(120);
      expect(/^[\x20-\x7e]+$/.test(headline + next)).toBe(true);
    }
  });
});

describe('failure modes and offline use', () => {
  it('a notifier outage never blocks the case; messages are retried and carry no personal data', async () => {
    let down = true;
    const sent = [];
    const { svc } = make({ notify: async (m) => { if (down) throw new Error('503'); sent.push(m); } });
    const v = svc.submitRequest(baseRequest(), CITIZEN);
    expect(svc.getRaw(v.id).state).toBe(STATES.APPROVED);
    expect((await svc.flushNotifications(v.id)).failed).toBeGreaterThan(0);
    down = false;
    const r = await svc.flushNotifications(v.id);
    expect(r.failed).toBe(0);
    expect(sent.length).toBeGreaterThan(0);
    expect(JSON.stringify(sent)).not.toMatch(/9876543210|Ward 7|addr-ref/);
    expect(Object.keys(sent[0]).sort()).toEqual(['language', 'ref', 'state']);
  });

  it('gives up after 5 attempts and points to the counter or phone', async () => {
    const { svc } = make();
    const v = svc.submitRequest(baseRequest(), CITIZEN);
    for (let i = 0; i < 6; i += 1) await svc.flushNotifications(v.id);
    expect(svc.getRaw(v.id).outbox.every((n) => n.status === 'gave_up_use_counter_or_phone')).toBe(true);
  });

  it('applies an offline counter batch idempotently, in order, and reports bad ops', () => {
    const { svc } = make();
    const ops = [
      { opId: 'op-2', clientSeq: 2, kind: 'submit', capturedAt: '2026-12-07T09:00:00Z', payload: baseRequest({ contact: undefined, channel: 'paper' }) },
      { opId: 'op-1', clientSeq: 1, kind: 'submit', capturedAt: '2026-12-07T08:00:00Z', payload: baseRequest({ contact: undefined }) },
      { opId: 'op-3', clientSeq: 3, kind: 'submit', payload: baseRequest({ photo: 'x' }) },
      { opId: 'op-4', clientSeq: 4, kind: 'nonsense' },
      { opId: 'bad id!', clientSeq: 5, kind: 'submit', payload: baseRequest() },
    ];
    const first = svc.applyOfflineBatch(ops, COUNTER);
    expect(first.map((r) => `${r.opId}:${r.status}`)).toEqual(['op-1:applied', 'op-2:applied', 'op-3:rejected', 'op-4:rejected', 'bad id!:rejected']);
    expect(svc.listIds()).toHaveLength(2);
    const again = svc.applyOfflineBatch(ops, COUNTER);
    expect(again.filter((r) => r.status === 'duplicate')).toHaveLength(2);
    expect(svc.listIds()).toHaveLength(2);
    const stored = svc.getRaw(first[0].caseId);
    expect(stored.channel).toBe('counter');
    expect(stored.audit.some((e) => e.type === 'offline_capture' && e.capturedAt === '2026-12-07T08:00:00.000Z')).toBe(true);
    const cancel = svc.applyOfflineBatch([{ opId: 'op-9', kind: 'cancel', caseId: first[0].caseId }], COUNTER);
    expect(cancel[0].status).toBe('applied');
  });
});

describe('retention and consent withdrawal', () => {
  it('purges personal data after the retention period and keeps a valid audit chain', () => {
    const { svc, clock } = make({ config: { retentionDaysAfterClose: 10 } });
    const v = svc.submitRequest(baseRequest({ note: 'private note' }), CITIZEN);
    svc.transition(v.id, STATES.CANCELLED, { actor: CITIZEN });
    svc.transition(v.id, STATES.CLOSED, { actor: SYSTEM });
    expect(svc.retentionDue()).toEqual([]);
    clock.advance(10 * DAY);
    expect(svc.retentionDue()).toEqual([v.id]);
    expect(svc.purgeDue()).toEqual([v.id]);
    const raw = svc.getRaw(v.id);
    expect(raw.applicant).toEqual({ ageBand: '70-79', redacted: true });
    expect(raw.note).toBe('');
    expect(verifyAuditChain(raw).ok).toBe(true);
    expect(svc.retentionDue()).toEqual([v.id]);
  });

  it('withdrawing consent cancels a cancellable request', () => {
    const { svc } = make();
    const v = svc.submitRequest(baseRequest(), CITIZEN);
    const out = svc.withdrawConsent(v.id, CITIZEN);
    expect(out.state).toBe(STATES.CANCELLED);
    expect(svc.getRaw(v.id).consent.withdrawnAt).not.toBeNull();
  });
});

describe('abuse and injection', () => {
  it('treats prototype-pollution keys and oversized lists as inert', () => {
    const { svc } = make();
    const evil = JSON.parse('{"serviceType":"form_assistance","age":70,"ward":"W1","addressRef":"a1","consent":{"granted":true},"__proto__":{"polluted":true},"accessNeeds":["a","b","c","d","e","f","g","h"]}');
    const v = svc.submitRequest(evil, CITIZEN);
    expect({}.polluted).toBeUndefined();
    expect(svc.getRaw(v.id).applicant.accessNeeds).toHaveLength(6);
  });

  it('keeps references unguessable-looking and unique across many requests', () => {
    const { svc } = make();
    const refs = new Set();
    for (let i = 0; i < 200; i += 1) refs.add(svc.submitRequest(baseRequest({ contact: undefined }), CITIZEN).ref);
    expect(refs.size).toBe(200);
    for (const r of refs) expect(r).toMatch(/^SDS-[0-9A-F]{8}$/);
  });
});

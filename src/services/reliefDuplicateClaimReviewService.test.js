import { describe, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';
import {
  FORBIDDEN_FIELDS,
  ReliefReviewError,
  ROLES,
  STATES,
  STATUS_MESSAGES,
  TRANSITIONS,
  checkOpaqueRef,
  cleanText,
  createReliefReviewService,
  findForbiddenFields,
  hmacSha256Hex,
  missingLocaleKeys,
  sha256Hex,
  verifyAuditChain,
} from './reliefDuplicateClaimReviewService';

// All fixtures are SYNTHETIC: made-up program, event, references and wards.
const NOW = Date.UTC(2026, 11, 8, 6, 0, 0);
const HOUR = 3600000;
const DAY = 86400000;
const SALT = 'synthetic-test-salt-0001';
const PROGRAMS = { P1: { E1: { reliefTypes: ['dry_ration', 'cash_support'], wardCells: ['w1', 'w2', 'w3'], claimFrom: '2026-12-01T00:00:00Z', claimTo: '2026-12-31T00:00:00Z' } } };
const REV_A = { id: 'rev-a', role: 'reviewer' };
const REV_B = { id: 'rev-b', role: 'reviewer' };
const SEN_A = { id: 'sen-a', role: 'senior_reviewer' };
const SEN_B = { id: 'sen-b', role: 'senior_reviewer' };
const APP_A = { id: 'app-a', role: 'appeal_reviewer' };
const APP_B = { id: 'app-b', role: 'appeal_reviewer' };
const COUNTER = { id: 'counter-1', role: 'counter_staff' };
const CLAIMANT = { id: 'claimant-x', role: 'claimant' };

function make(extra = {}) {
  let t = NOW;
  const clock = { advance: (ms) => { t += ms; } };
  const svc = createReliefReviewService({ now: () => t, salt: SALT, config: { programs: PROGRAMS, ...(extra.config || {}) }, ...Object.fromEntries(Object.entries(extra).filter(([k]) => k !== 'config')) });
  return { svc, clock };
}

let n = 0;
const claim = (over = {}) => {
  n += 1;
  return { claimantRef: `claimant-${String(n).padStart(6, '0')}`, householdRef: `house-${String(n).padStart(6, '0')}`, programId: 'P1', eventId: 'E1', reliefType: 'dry_ration', wardCell: 'w1', channel: 'counter', requestedAt: NOW - HOUR, ...over };
};
const idOf = (svc, out) => svc.listIds().find((id) => svc.getRaw(id).ref === out.ref);

// Two claims for the same household: the second is flagged.
function flaggedPair(svc) {
  const a = svc.submitClaim(claim({ claimantRef: 'claimant-dup001', householdRef: 'house-dup001' }), CLAIMANT);
  const b = svc.submitClaim(claim({ claimantRef: 'claimant-dup002', householdRef: 'house-dup001', channel: 'field_camp' }), CLAIMANT);
  return { a, b, aId: idOf(svc, a), bId: idOf(svc, b) };
}

// Walk a flagged claim to hold_notice_sent.
function toNotice(svc, bId, aId) {
  svc.transition(bId, STATES.HOLD_PROPOSED, { actor: REV_A, reasonCode: 'same_household', reason: 'Same household reference as an earlier claim.', details: { duplicateOf: aId } });
  svc.transition(bId, STATES.HOLD_NOTICE_SENT, { actor: SEN_A, reasonCode: 'approved' });
}

describe('crypto helpers (shared block)', () => {
  it('sha256 and hmac match node crypto', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(hmacSha256Hex('key', 'msg')).toBe(createHmac('sha256', 'key').update('msg').digest('hex'));
  });
});

describe('non-sensitive references only', () => {
  it('rejects names, contact, identity, bank, biometric and address fields at any depth', () => {
    const { svc } = make();
    for (const bad of [{ name: 'x' }, { phone: '1' }, { aadhaar: '1' }, { bankAccount: '1' }, { ifsc: 'x' }, { upi: 'x' }, { fingerprint: 'x' }, { photo: 'x' }, { address: 'x' }, { meta: { dob: 'x' } }, { caste: 'x' }]) {
      expect(() => svc.submitClaim(claim(bad), CLAIMANT)).toThrow(ReliefReviewError);
    }
    expect(findForbiddenFields({ a: { account_number: 1 } })).toEqual(['a.account_number']);
    expect(FORBIDDEN_FIELDS).toContain('biometric');
  });

  it('refuses references that look like phone, bank or identity numbers, and malformed ones', () => {
    const { svc } = make();
    expect(() => svc.submitClaim(claim({ claimantRef: '9876543210' }), CLAIMANT)).toThrow(/phone, bank or identity/);
    expect(() => svc.submitClaim(claim({ householdRef: '123456789012' }), CLAIMANT)).toThrow(/phone, bank or identity/);
    expect(() => svc.submitClaim(claim({ claimantRef: 'ab' }), CLAIMANT)).toThrow(/opaque/);
    expect(() => svc.submitClaim(claim({ claimantRef: 'has space 1' }), CLAIMANT)).toThrow(/opaque/);
    expect(() => svc.submitClaim(claim({ claimantRef: undefined }), CLAIMANT)).toThrow(/claimantRef/);
    expect(checkOpaqueRef('hh-12345678', 'x')).toBe('hh-12345678');
    expect(checkOpaqueRef('12345678', 'x')).toBe('12345678'); // 8 digits: below the 9 digit threshold
    expect(() => checkOpaqueRef('123456789', 'x')).toThrow(/looks like/);
  });

  it('validates program, event, type, ward, channel, time, secret and evidence refs', () => {
    const { svc } = make();
    expect(() => svc.submitClaim(claim({ programId: 'bad id' }), CLAIMANT)).toThrow(/programId/);
    expect(() => svc.submitClaim(claim({ eventId: 'bad id' }), CLAIMANT)).toThrow(/eventId/);
    expect(() => svc.submitClaim(claim({ reliefType: 'bad id' }), CLAIMANT)).toThrow(/reliefType/);
    expect(() => svc.submitClaim(claim({ wardCell: 'bad id' }), CLAIMANT)).toThrow(/wardCell/);
    expect(() => svc.submitClaim(claim({ channel: 'fax' }), CLAIMANT)).toThrow(/channel/);
    expect(() => svc.submitClaim(claim({ requestedAt: 'x' }), CLAIMANT)).toThrow(/requestedAt/);
    expect(() => svc.submitClaim(claim({ requestedAt: NOW + DAY }), CLAIMANT)).toThrow(/future/);
    expect(() => svc.submitClaim(claim({ followUpSecret: 'short' }), CLAIMANT)).toThrow(/followUpSecret/);
    expect(() => svc.submitClaim(claim({ evidenceRefs: ['9876543210'] }), CLAIMANT)).toThrow(/evidenceRefs/);
    expect(() => svc.submitClaim(null, CLAIMANT)).toThrow(ReliefReviewError);
    expect(() => createReliefReviewService({ salt: 'x' }).submitClaim(claim(), CLAIMANT)).toThrow(/salt/);
    expect(() => cleanText('<i>x</i>', 10)).toThrow(/markup/);
    expect(() => cleanText('call 98765 43210', 20)).toThrow(/phone|identity/);
    expect(() => cleanText(4, 10)).toThrow(ReliefReviewError);
  });

  it('never stores the raw follow-up secret', () => {
    const { svc } = make();
    const out = svc.submitClaim(claim({ followUpSecret: 'my-own-secret-1' }), CLAIMANT);
    expect(JSON.stringify(svc.getRaw(idOf(svc, out)))).not.toContain('my-own-secret-1');
  });
});

describe('deterministic eligibility (never a rejection)', () => {
  it('a clean in-window listed claim is cleared by rules with an explanation', () => {
    const { svc } = make();
    const out = svc.submitClaim(claim(), CLAIMANT);
    expect(out.state).toBe(STATES.CLEARED);
    const raw = svc.getRaw(idOf(svc, out));
    expect(raw.eligibility).toMatchObject({ outcome: 'eligible', method: 'deterministic_rules', advisory: true });
    expect(raw.eligibility.reasons.map((r) => r.code)).toEqual(['relief_type_ok', 'inside_claim_window']);
  });

  it('unlisted program, relief type, ward or time goes to a person, never to a refusal', () => {
    const { svc } = make();
    for (const over of [{ programId: 'P9' }, { reliefType: 'other' }, { wardCell: 'w9' }, { requestedAt: Date.UTC(2026, 10, 1) }]) {
      const out = svc.submitClaim(claim(over), CLAIMANT);
      expect(out.state).toBe(STATES.REVIEW_PENDING);
      expect(out.distribution).toMatchObject({ allowed: true, provisional: true });
    }
    expect(Object.keys(TRANSITIONS.submitted)).toEqual(['cleared', 'review_pending']);
  });

  it('claim window boundaries are inclusive', () => {
    const { svc } = make();
    expect(svc.evaluateEligibility({ ...claim({ requestedAt: Date.UTC(2026, 11, 1) }), requestedAt: Date.UTC(2026, 11, 1) }).outcome).toBe('eligible');
    expect(svc.evaluateEligibility({ ...claim(), requestedAt: Date.UTC(2026, 10, 30, 23, 59, 59) }).outcome).toBe('needs_human_review');
    expect(svc.evaluateEligibility({ ...claim(), requestedAt: Date.UTC(2026, 11, 31) }).outcome).toBe('eligible');
    expect(svc.evaluateEligibility({ ...claim(), requestedAt: Date.UTC(2026, 11, 31, 0, 0, 1) }).outcome).toBe('needs_human_review');
  });
});

describe('duplicate detection (flag only, explained)', () => {
  it('flags the same household with a rule, confidence and explanation, and distribution continues', () => {
    const { svc } = make();
    const { b, bId, aId } = flaggedPair(svc);
    const raw = svc.getRaw(bId);
    expect(b.state).toBe(STATES.REVIEW_PENDING);
    expect(raw.matches[0]).toMatchObject({ claimId: aId, rules: ['same_household'], confidence: 0.9, earlierClaim: true });
    expect(raw.matches[0].explanation).toMatch(/same household/);
    expect(b.distribution).toEqual({ allowed: true, provisional: true, requiresInPersonCheck: true, reason: 'review_pending_distribution_continues' });
  });

  it('flags the same claimant under another household with lower confidence', () => {
    const { svc } = make();
    svc.submitClaim(claim({ claimantRef: 'claimant-same01', householdRef: 'house-aaa001' }), CLAIMANT);
    const b = svc.submitClaim(claim({ claimantRef: 'claimant-same01', householdRef: 'house-bbb001' }), CLAIMANT);
    expect(svc.getRaw(idOf(svc, b)).matches[0]).toMatchObject({ rules: ['same_claimant_other_household'], confidence: 0.6 });
  });

  it('does not flag different program, event, relief type, or unrelated references', () => {
    const { svc } = make({ config: { programs: { P1: { E1: PROGRAMS.P1.E1, E2: PROGRAMS.P1.E1 } } } });
    svc.submitClaim(claim({ claimantRef: 'claimant-x00001', householdRef: 'house-x00001' }), CLAIMANT);
    for (const over of [{ reliefType: 'cash_support' }, { eventId: 'E2' }, { programId: 'P2' }]) {
      const out = svc.submitClaim(claim({ claimantRef: 'claimant-x00001', householdRef: 'house-x00001', ...over }), CLAIMANT);
      expect(svc.getRaw(idOf(svc, out)).matches).toEqual([]);
    }
    expect(svc.submitClaim(claim(), CLAIMANT).state).toBe(STATES.CLEARED);
  });

  it('offline camps submitting the same household twice are caught at merge time', () => {
    const { svc } = make();
    const ops = [
      { opId: 'camp1-1', clientSeq: 1, kind: 'submit', capturedAt: NOW - 5 * HOUR, payload: claim({ claimantRef: 'claimant-camp01', householdRef: 'house-camp01', channel: 'field_camp' }) },
      { opId: 'camp2-1', clientSeq: 2, kind: 'submit', capturedAt: NOW - 4 * HOUR, payload: claim({ claimantRef: 'claimant-camp02', householdRef: 'house-camp01', channel: 'field_camp' }) },
    ];
    const res = svc.applyOfflineBatch(ops, COUNTER);
    expect(res.map((r) => r.state)).toEqual([STATES.CLEARED, STATES.REVIEW_PENDING]);
  });

  it('a cleared pair is remembered, and a new claim is still checked against both', () => {
    const { svc } = make();
    const { aId, bId } = flaggedPair(svc);
    expect(() => svc.transition(bId, STATES.CLEARED, { actor: REV_A })).toThrow(/reason/);
    svc.transition(bId, STATES.CLEARED, { actor: REV_A, reasonCode: 'different_household', reason: 'Counter confirmed two separate families share one building.' });
    const c = svc.submitClaim(claim({ claimantRef: 'claimant-dup003', householdRef: 'house-dup001' }), CLAIMANT);
    expect(svc.getRaw(bId).clearedAgainst).toEqual([aId]);
    expect(svc.getRaw(aId).clearedAgainst).toEqual([bId]);
    expect(svc.getRaw(idOf(svc, c)).matches.map((m) => m.claimId)).toEqual([aId, bId]);
  });
});

describe('hold safeguards', () => {
  it('a hold needs a duplicate match as basis, a reason, a reviewer proposer and a different senior approver', () => {
    const { svc } = make();
    const clean = idOf(svc, svc.submitClaim(claim(), CLAIMANT));
    const { bId, aId } = flaggedPair(svc);
    expect(() => svc.transition(clean, STATES.HOLD_PROPOSED, { actor: REV_A })).toThrow(/Cannot move/);
    expect(() => svc.transition(bId, STATES.HOLD_PROPOSED, { actor: COUNTER })).toThrow(/may not/);
    expect(() => svc.transition(bId, STATES.HOLD_PROPOSED, { actor: REV_A })).toThrow(/reason/);
    expect(() => svc.transition(bId, STATES.HOLD_PROPOSED, { actor: REV_A, reasonCode: 'x', reason: 'r' })).toThrow(/duplicateOf/);
    expect(() => svc.transition(bId, STATES.HOLD_PROPOSED, { actor: REV_A, reasonCode: 'x', reason: 'r', details: { duplicateOf: clean } })).toThrow(/duplicateOf/);
    svc.transition(bId, STATES.HOLD_PROPOSED, { actor: REV_A, reasonCode: 'same_household', reason: 'Same household reference.', details: { duplicateOf: aId } });
    expect(() => svc.transition(bId, STATES.HOLD_NOTICE_SENT, { actor: REV_A })).toThrow(/may not/);
    expect(() => svc.transition(bId, STATES.HOLD_NOTICE_SENT, { actor: { id: 'rev-a', role: 'senior_reviewer' } })).toThrow(/different person/);
    svc.transition(bId, STATES.HOLD_NOTICE_SENT, { actor: SEN_A });
    const raw = svc.getRaw(bId);
    expect(Date.parse(raw.hold.windowEndsAt) - Date.parse(raw.hold.noticeAt)).toBe(72 * HOUR);
    expect(raw.decisions.at(-1)).toMatchObject({ kind: 'hold_approved_notice_sent', appealRouteShown: true, nonDigitalAlternativeShown: true });
  });

  it('the system role cannot propose, approve or apply a hold except by the elapsed window', () => {
    for (const [from, targets] of Object.entries(TRANSITIONS)) {
      for (const [to, roles] of Object.entries(targets)) {
        if (['hold_proposed', 'hold_notice_sent'].includes(to)) expect(roles, `${from}->${to}`).not.toContain('system');
        if (to === 'hold_effective' && from !== 'hold_notice_sent') expect(roles).not.toContain('system');
      }
    }
  });

  it('distribution stays allowed through proposal, notice and the response window', () => {
    const { svc, clock } = make();
    const { bId, aId } = flaggedPair(svc);
    toNotice(svc, bId, aId);
    expect(svc.distributionDecision(bId)).toMatchObject({ allowed: true, provisional: true });
    clock.advance(71 * HOUR);
    expect(svc.activateDueHolds()).toEqual([]);
    expect(svc.distributionDecision(bId).allowed).toBe(true);
    expect(() => svc.transition(bId, STATES.HOLD_EFFECTIVE, { actor: { id: 'rules', role: 'system' } })).toThrow(/window/);
  });

  it('a hold starts only after the window, pauses distribution, and expires on its own (fail open)', () => {
    const { svc, clock } = make();
    const { bId, aId } = flaggedPair(svc);
    toNotice(svc, bId, aId);
    clock.advance(72 * HOUR);
    expect(svc.activateDueHolds()).toEqual([bId]);
    expect(svc.activateDueHolds()).toEqual([]);
    const d = svc.distributionDecision(bId);
    expect(d).toMatchObject({ allowed: false, reason: 'hold_in_effect', appealAvailable: true });
    expect(d.counterAlternative).toMatch(/counter/);
    clock.advance(14 * DAY - HOUR);
    expect(svc.expireHolds()).toEqual([]);
    expect(svc.distributionDecision(bId).allowed).toBe(false);
    clock.advance(HOUR);
    expect(svc.expireHolds()).toEqual([bId]);
    expect(svc.getRaw(bId).state).toBe(STATES.RELEASED);
    expect(svc.distributionDecision(bId).allowed).toBe(true);
  });

  it('a hold lapses by time even if nobody runs the expiry job', () => {
    const { svc, clock } = make();
    const { bId, aId } = flaggedPair(svc);
    toNotice(svc, bId, aId);
    clock.advance(72 * HOUR);
    svc.activateDueHolds();
    clock.advance(15 * DAY);
    expect(svc.distributionDecision(bId).allowed).toBe(true);
  });

  it('an open correction prevents the hold from starting until a reviewer resolves it', () => {
    const { svc, clock } = make();
    const { b, bId, aId } = flaggedPair(svc);
    toNotice(svc, bId, aId);
    svc.fileCorrection(b.ref, b.followUpSecret, { explanation: 'We are a different family in the same building.', evidenceRef: 'paper-doc-0001' });
    clock.advance(73 * HOUR);
    expect(svc.activateDueHolds()).toEqual([]);
    expect(() => svc.transition(bId, STATES.HOLD_EFFECTIVE, { actor: { id: 'rules', role: 'system' } })).toThrow(/correction/);
    expect(() => svc.resolveCorrection(bId, 'c-1', { accepted: false, note: 'x' }, COUNTER)).toThrow(/reviewer/);
    svc.resolveCorrection(bId, 'c-1', { accepted: false, note: 'Counter visit found the same family.' }, REV_B);
    expect(svc.activateDueHolds()).toEqual([bId]);
    expect(() => svc.resolveCorrection(bId, 'c-1', { accepted: true, note: 'x' }, REV_B)).toThrow(/open correction/);
  });

  it('a senior reviewer can clear a proposed or noticed hold and release an active one', () => {
    const { svc, clock } = make();
    const { bId, aId } = flaggedPair(svc);
    svc.transition(bId, STATES.HOLD_PROPOSED, { actor: REV_A, reasonCode: 'same_household', reason: 'Same household reference.', details: { duplicateOf: aId } });
    svc.transition(bId, STATES.CLEARED, { actor: SEN_A, reasonCode: 'not_dup', reason: 'Checked at the counter.' });
    expect(svc.getRaw(bId).state).toBe(STATES.CLEARED);
    const p = make();
    const f = flaggedPair(p.svc);
    toNotice(p.svc, f.bId, f.aId);
    p.clock.advance(73 * HOUR);
    p.svc.activateDueHolds();
    p.svc.transition(f.bId, STATES.RELEASED, { actor: SEN_B, reasonCode: 'verified_in_person' });
    expect(p.svc.distributionDecision(f.bId).allowed).toBe(true);
    clock.advance(1);
  });
});

describe('appeals', () => {
  it('can only be filed against a proposed-and-noticed or active hold', () => {
    const { svc } = make();
    const { b, bId } = flaggedPair(svc);
    expect(() => svc.fileAppeal(b.ref, b.followUpSecret, { grounds: 'x' })).toThrow(/Appeal is only possible|Cannot move/);
    expect(svc.getRaw(bId).state).toBe(STATES.REVIEW_PENDING);
    expect(() => svc.fileAppeal(b.ref, b.followUpSecret, { grounds: '' })).toThrow(/why/);
  });

  it('is decided by someone who took no part in the hold; overturning releases immediately', () => {
    const { svc, clock } = make();
    const { b, bId, aId } = flaggedPair(svc);
    toNotice(svc, bId, aId);
    clock.advance(73 * HOUR);
    svc.activateDueHolds();
    expect(svc.distributionDecision(bId).allowed).toBe(false);
    svc.fileAppeal(b.ref, b.followUpSecret, { grounds: 'Different family, same building.' });
    expect(svc.getRaw(bId).state).toBe(STATES.APPEAL_OPEN);
    expect(svc.distributionDecision(bId)).toMatchObject({ allowed: true, provisional: true });
    expect(() => svc.transition(bId, STATES.RELEASED, { actor: REV_A, reasonCode: 'x' })).toThrow(/may not/);
    expect(() => svc.transition(bId, STATES.RELEASED, { actor: { id: 'rev-a', role: 'appeal_reviewer' }, reasonCode: 'x' })).toThrow(/took no part/);
    expect(() => svc.transition(bId, STATES.RELEASED, { actor: { id: 'sen-a', role: 'appeal_reviewer' }, reasonCode: 'x' })).toThrow(/took no part/);
    svc.transition(bId, STATES.RELEASED, { actor: APP_A, reasonCode: 'overturned' });
    const raw = svc.getRaw(bId);
    expect(raw.appeals[0].status).toBe('overturned');
    expect(svc.distributionDecision(bId).allowed).toBe(true);
  });

  it('upholding needs a reason, reinstates the hold without extending its end date', () => {
    const { svc, clock } = make();
    const { b, bId, aId } = flaggedPair(svc);
    toNotice(svc, bId, aId);
    svc.fileAppeal(b.ref, b.followUpSecret, { grounds: 'I disagree with this decision.' });
    expect(() => svc.transition(bId, STATES.HOLD_EFFECTIVE, { actor: APP_B })).toThrow(/reason/);
    svc.transition(bId, STATES.HOLD_EFFECTIVE, { actor: APP_B, reasonCode: 'upheld', reason: 'Matching reference confirmed at counter.' });
    const raw = svc.getRaw(bId);
    expect(raw.appeals[0].status).toBe('upheld');
    expect(svc.distributionDecision(bId).allowed).toBe(false);
    const until = raw.hold.expiresAt;
    svc.fileAppeal(b.ref, b.followUpSecret, { grounds: 'Second appeal with new paper evidence.' });
    svc.transition(bId, STATES.HOLD_EFFECTIVE, { actor: APP_B, reasonCode: 'upheld_again', reason: 'Still the same.' });
    expect(svc.getRaw(bId).hold.expiresAt).toBe(until);
    clock.advance(15 * DAY);
    expect(svc.distributionDecision(bId).allowed).toBe(true);
  });
});

describe('tips, registry failure and claimant access', () => {
  it('a tip only adds a flag and reopens a cleared claim for a human; it never holds', () => {
    const { svc } = make();
    const out = svc.submitClaim(claim(), CLAIMANT);
    const id = idOf(svc, out);
    expect(svc.getRaw(id).state).toBe(STATES.CLEARED);
    expect(() => svc.fileTip('RDC-NOPE0000', { note: 'x' }, { id: 't1' })).toThrow(/No such claim/);
    expect(() => svc.fileTip(out.ref, { note: 'x' }, { id: 'bad id' })).toThrow(/tipster/);
    svc.fileTip(out.ref, { note: 'This looks like a repeat claim.' }, { id: 'neighbour-tip-77' });
    const raw = svc.getRaw(id);
    expect(raw.state).toBe(STATES.REVIEW_PENDING);
    expect(raw.flags.find((f) => f.code === 'third_party_tip')).toMatchObject({ countsAsEvidence: false });
    expect(svc.distributionDecision(id).allowed).toBe(true);
    expect(() => svc.transition(id, STATES.HOLD_PROPOSED, { actor: REV_A, reasonCode: 'x', reason: 'r', details: { duplicateOf: id } })).toThrow(/no recorded duplicate|duplicate match/i);
    for (const role of ['claimant', 'counter_staff', 'reviewer', 'senior_reviewer', 'appeal_reviewer', 'auditor', 'system']) {
      expect(JSON.stringify(svc.view(id, role))).not.toMatch(/neighbour-tip-77|looks like a repeat|ut-/);
    }
    expect(JSON.stringify(svc.statusView(out.ref, out.followUpSecret))).not.toMatch(/tip|neighbour/i);
  });

  it('a registry outage never blocks the claim or distribution', async () => {
    const { svc } = make({ lookupRegistry: async () => { throw new Error('down'); } });
    const out = await svc.submitClaimWithRegistry(claim(), CLAIMANT);
    expect(out.state).toBe(STATES.REVIEW_PENDING);
    expect(svc.getRaw(idOf(svc, out)).flags.map((f) => f.code)).toContain('registry_unavailable');
    expect(out.distribution.allowed).toBe(true);
  });

  it('registry says unknown: flagged for a person, still not a refusal; valid: cleared', async () => {
    const unknown = make({ lookupRegistry: async () => ({ valid: false }) });
    const a = await unknown.svc.submitClaimWithRegistry(claim(), CLAIMANT);
    expect(a.state).toBe(STATES.REVIEW_PENDING);
    expect(a.distribution.allowed).toBe(true);
    const ok = make({ lookupRegistry: async () => ({ valid: true }) });
    expect((await ok.svc.submitClaimWithRegistry(claim(), CLAIMANT)).state).toBe(STATES.CLEARED);
    const none = make();
    expect((await none.svc.submitClaimWithRegistry(claim(), CLAIMANT)).state).toBe(STATES.CLEARED);
  });

  it('claimant access needs reference and secret and every miss looks the same', () => {
    const { svc } = make();
    const out = svc.submitClaim(claim({ followUpSecret: 'my-own-secret-1' }), CLAIMANT);
    expect(svc.statusView(out.ref, 'my-own-secret-1').state).toBe(STATES.CLEARED);
    const msgs = new Set();
    for (const [r, s] of [[out.ref, 'wrong-secret-11'], ['RDC-00000000', 'my-own-secret-1'], [out.ref, undefined]]) {
      try { svc.statusView(r, s); } catch (e) { msgs.add(e.code + e.message); }
    }
    expect(msgs.size).toBe(1);
  });

  it('role views limit fields; claimants see reference and state only', () => {
    const { svc } = make();
    const { bId } = flaggedPair(svc);
    expect(Object.keys(svc.view(bId, 'claimant')).sort()).toEqual(['ref', 'state']);
    expect(svc.view(bId, 'counter_staff').claimantRef).toBeUndefined();
    expect(svc.view(bId, 'reviewer').claimantRef).toMatch(/^claimant-/);
    expect(svc.view(bId, 'auditor').claimantRef).toBeUndefined();
    for (const r of Object.values(ROLES)) expect(JSON.stringify(svc.view(bId, r))).not.toMatch(/secretHash/);
    expect(() => svc.view(bId, 'visitor')).toThrow(/Unknown role/);
  });

  it('public status shows distribution state, window and options, with source citations', () => {
    const { svc } = make();
    const { b, bId, aId } = flaggedPair(svc);
    toNotice(svc, bId, aId);
    const s = svc.statusView(b.ref, b.followUpSecret);
    expect(s).toMatchObject({ state: STATES.HOLD_NOTICE_SENT, canAppeal: true, distribution: { allowed: true, provisional: true } });
    expect(s.responseWindowEndsAt).not.toBeNull();
    expect(s.nonDigitalOptions.map((o) => o.channel)).toEqual(['counter', 'helpline', 'field_camp']);
    for (const c of s.citations) expect(c).toMatchObject({ url: null, status: 'unverified-placeholder', lastVerified: '2026-12-08' });
    expect(JSON.stringify(s)).not.toMatch(/house-dup|claimant-dup|matches/);
  });
});

describe('fairness monitoring', () => {
  it('suppresses small groups and reports rates for large ones', () => {
    const { svc } = make();
    for (let i = 0; i < 6; i += 1) svc.submitClaim(claim({ wardCell: 'w1' }), CLAIMANT);
    svc.submitClaim(claim({ wardCell: 'w2' }), CLAIMANT);
    const r = svc.fairnessReport();
    expect(r.wards.find((w) => w.key === 'w2')).toMatchObject({ suppressed: true });
    expect(r.wards.find((w) => w.key === 'w1')).toMatchObject({ claims: 6, flagged: 0, flagRate: 0 });
    expect(JSON.stringify(r)).not.toMatch(/claimant-|house-|RDC-|rc-0/);
    expect(JSON.stringify(r)).toBe(JSON.stringify(svc.fairnessReport()));
  });

  it('notes a ward whose flag rate is more than twice the overall rate, as advisory only', () => {
    const { svc } = make({ config: { disparityMinClaims: 5 } });
    for (let i = 0; i < 10; i += 1) svc.submitClaim(claim({ wardCell: 'w1' }), CLAIMANT);
    for (let i = 0; i < 6; i += 1) svc.submitClaim(claim({ wardCell: 'w2', householdRef: 'house-shared1' }), CLAIMANT);
    const r = svc.fairnessReport();
    const note = r.disparityNotes.find((x) => x.key === 'w2');
    expect(note).toBeDefined();
    expect(note.advisory).toBe(true);
    expect(note.note).toMatch(/not a finding about any person/);
  });

  it('counts appeals and overturns', () => {
    const { svc, clock } = make();
    for (let i = 0; i < 5; i += 1) svc.submitClaim(claim({ wardCell: 'w3' }), CLAIMANT);
    const a = svc.submitClaim(claim({ claimantRef: 'claimant-fair01', householdRef: 'house-fair01', wardCell: 'w3' }), CLAIMANT);
    const b = svc.submitClaim(claim({ claimantRef: 'claimant-fair02', householdRef: 'house-fair01', wardCell: 'w3' }), CLAIMANT);
    const aId = idOf(svc, a);
    const bId = idOf(svc, b);
    toNotice(svc, bId, aId);
    svc.fileAppeal(b.ref, b.followUpSecret, { grounds: 'Different family.' });
    svc.transition(bId, STATES.RELEASED, { actor: APP_A, reasonCode: 'overturned' });
    clock.advance(1);
    const w = svc.fairnessReport().wards.find((x) => x.key === 'w3');
    expect(w).toMatchObject({ appeals: 1, overturned: 1, overturnRate: 1, holdsProposed: 1 });
  });
});

describe('audit, notifications, offline, retention', () => {
  it('chains every action and detects tampering', () => {
    const { svc } = make();
    const { bId, aId } = flaggedPair(svc);
    toNotice(svc, bId, aId);
    const raw = svc.getRaw(bId);
    expect(verifyAuditChain(raw).ok).toBe(true);
    raw.audit[1].reasonCode = 'edited';
    expect(verifyAuditChain(raw)).toEqual({ ok: false, brokenAt: 1 });
  });

  it('a notifier outage never blocks a claim; messages carry only reference, state and language', async () => {
    let down = true;
    const sent = [];
    const { svc } = make({ notify: async (m) => { if (down) throw new Error('503'); sent.push(m); } });
    const { bId, aId } = flaggedPair(svc);
    toNotice(svc, bId, aId);
    expect((await svc.flushNotifications(bId)).failed).toBeGreaterThan(0);
    down = false;
    expect((await svc.flushNotifications(bId)).failed).toBe(0);
    expect(Object.keys(sent[0]).sort()).toEqual(['language', 'ref', 'state']);
    expect(JSON.stringify(sent)).not.toMatch(/house-|claimant-|duplicate/);
  });

  it('gives up after 5 attempts and points to the counter or phone', async () => {
    const { svc } = make();
    const id = idOf(svc, svc.submitClaim(claim(), CLAIMANT));
    for (let i = 0; i < 6; i += 1) await svc.flushNotifications(id);
    expect(svc.getRaw(id).outbox.every((n) => n.status === 'gave_up_use_counter_or_phone')).toBe(true);
  });

  it('offline batch is ordered, idempotent and reports bad items', () => {
    const { svc } = make();
    const ops = [
      { opId: 'op-2', clientSeq: 2, kind: 'submit', payload: claim() },
      { opId: 'op-1', clientSeq: 1, kind: 'submit', capturedAt: '2026-12-07T08:00:00Z', payload: claim() },
      { opId: 'op-3', clientSeq: 3, kind: 'submit', payload: claim({ name: 'x' }) },
      { opId: 'op-4', clientSeq: 4, kind: 'zzz' },
      { opId: 'bad id', clientSeq: 5, kind: 'submit', payload: claim() },
    ];
    const first = svc.applyOfflineBatch(ops, COUNTER);
    expect(first.map((r) => `${r.opId}:${r.status}`)).toEqual(['op-1:applied', 'op-2:applied', 'op-3:rejected', 'op-4:rejected', 'bad id:rejected']);
    expect(first.find((r) => r.opId === 'op-3').code).toBe('forbidden_field');
    expect(svc.applyOfflineBatch(ops, COUNTER).filter((r) => r.status === 'duplicate')).toHaveLength(2);
    expect(svc.listIds()).toHaveLength(2);
    expect(() => svc.applyOfflineBatch('x', COUNTER)).toThrow(/list/);
    expect(() => svc.applyOfflineBatch(new Array(501).fill({}), COUNTER)).toThrow(/At most/);
    expect(svc.getRaw(svc.listIds()[0]).audit.some((e) => e.type === 'offline_capture')).toBe(true);
  });

  it('purges references and secrets after retention and keeps the chain valid', () => {
    const { svc, clock } = make({ config: { retentionDaysAfterClose: 10 } });
    const out = svc.submitClaim(claim(), CLAIMANT);
    const id = idOf(svc, out);
    svc.transition(id, STATES.CLOSED, { actor: { id: 'rules', role: 'system' } });
    expect(svc.retentionDue()).toEqual([]);
    clock.advance(10 * DAY);
    expect(svc.purgeDue()).toEqual([id]);
    const raw = svc.getRaw(id);
    expect(raw).toMatchObject({ claimantRef: null, householdRef: null, secretHash: null });
    expect(verifyAuditChain(raw).ok).toBe(true);
    expect(() => svc.statusView(out.ref, out.followUpSecret)).toThrow(/No claim/);
    expect(svc.purgeDue()).toEqual([]);
  });
});

describe('locale and abuse', () => {
  it('has complete catalogues, falls back to English and keeps text short ASCII', () => {
    expect(missingLocaleKeys(STATUS_MESSAGES.en)).toEqual([]);
    expect(missingLocaleKeys(STATUS_MESSAGES['x-pseudo'])).toEqual([]);
    const { svc } = make({ locales: { 'xx-bad': { submitted: ['a', 'b'] } } });
    const out = svc.submitClaim(claim(), CLAIMANT);
    expect(svc.statusView(out.ref, out.followUpSecret, 'x-pseudo').language).toBe('x-pseudo');
    expect(svc.statusView(out.ref, out.followUpSecret, 'xx-bad').language).toBe('en');
    expect(svc.statusView(out.ref, out.followUpSecret, 'fr').language).toBe('en');
    for (const [h, nx] of Object.values(STATUS_MESSAGES.en)) {
      expect(h.length).toBeLessThanOrEqual(40);
      expect(nx.length).toBeLessThanOrEqual(160);
      expect(/^[\x20-\x7e]+$/.test(h + nx)).toBe(true);
    }
  });

  it('prototype-pollution keys are inert and references are unique', () => {
    const { svc } = make();
    svc.submitClaim(JSON.parse('{"claimantRef":"claimant-pp0001","programId":"P1","eventId":"E1","reliefType":"dry_ration","requestedAt":1780000000000,"__proto__":{"polluted":true}}'), CLAIMANT);
    expect({}.polluted).toBeUndefined();
    const refs = new Set();
    for (let i = 0; i < 100; i += 1) refs.add(svc.submitClaim(claim(), CLAIMANT).ref);
    expect(refs.size).toBe(100);
  });
});

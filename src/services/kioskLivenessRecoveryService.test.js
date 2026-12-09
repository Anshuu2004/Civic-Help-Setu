import { describe, it, expect } from 'vitest';
import {
  CONSENT_NOTICE,
  IDENTITY_CHECKS,
  METHODS,
  NOTICE_VERSION,
  REASONS,
  ROLES,
  STATES,
  SYNTHETIC_KIOSK_KEYS,
  createKioskLivenessRecoveryEngine,
  evaluateLivenessSamples,
  explainOutcome,
  verifyAuditChain,
} from './kioskLivenessRecoveryService.js';

// Every identity, key, model and sample below is a synthetic test fixture.
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const T0 = Date.UTC(2026, 11, 8, 9, 0, 0);
const KIOSK = SYNTHETIC_KIOSK_KEYS[0];

const staff = { id: 'staff-1', role: ROLES.STAFF_AGENT };
const kiosk = { id: KIOSK.kioskId, role: ROLES.KIOSK_DEVICE };
const applicant = { id: 'acct-ref-001', role: ROLES.APPLICANT };
const otherApplicant = { id: 'acct-ref-002', role: ROLES.APPLICANT };
const reviewer = { id: 'reviewer-1', role: ROLES.REVIEWER };
const appealsOfficer = { id: 'appeals-1', role: ROLES.APPEALS_OFFICER };
const modelOwner = { id: 'owner-1', role: ROLES.MODEL_OWNER };
const modelApprover = { id: 'approver-1', role: ROLES.MODEL_APPROVER };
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

/** Builds labelled synthetic results that pass or fail the default gate. */
function syntheticSamples({ liveRejectInGroupB = 0.04, attackAccepted = 4 } = {}) {
  const out = [];
  for (const group of ['group-a', 'group-b']) {
    const rejects = group === 'group-a' ? 4 : Math.round(liveRejectInGroupB * 100);
    for (let i = 0; i < 100; i += 1) out.push({ label: 'live', predicted: i < rejects ? 'not_live' : 'live', group });
  }
  for (let i = 0; i < 100; i += 1) out.push({ label: 'attack', predicted: i < attackAccepted ? 'live' : 'not_live', group: 'attack-set' });
  return out;
}

function setup(over = {}) {
  const clock = { t: T0 };
  const events = [];
  const engine = createKioskLivenessRecoveryEngine({
    now: () => clock.t,
    randomHex: makeRandom(),
    onEvent: (e) => events.push(e),
    ...over,
  });
  return { engine, clock, events };
}

function activateModel(engine, version = 1) {
  const evaluation = evaluateLivenessSamples(syntheticSamples());
  engine.registerModel(modelOwner, { modelId: 'model-synthetic', version, evaluation });
  engine.approveModel(modelApprover, { modelId: 'model-synthetic', version });
}

function begin(engine, key = 'idem-1', acct = applicant) {
  const view = engine.startSession(staff, { kioskId: kiosk.id, accountRef: acct.id, idempotencyKey: key });
  return view.sessionId;
}

function consented(engine, key = 'idem-1') {
  const sessionId = begin(engine, key);
  engine.recordConsent(applicant, { sessionId, decision: 'granted', noticeVersion: NOTICE_VERSION });
  return sessionId;
}

function envelope(engine, sessionId, challenge, over = {}, resultOver = {}, idem = 'res-1') {
  const payload = {
    sessionId,
    challengeId: challenge.challengeId,
    kioskId: kiosk.id,
    idempotencyKey: idem,
    result: {
      outcome: 'live',
      scoreBand: 'high',
      modelId: challenge.modelId,
      modelVersion: challenge.modelVersion,
      nonce: challenge.nonce,
      capturedAt: T0,
      ...resultOver,
    },
    ...over,
  };
  return { payload, mac: engine.signEnvelope(KIOSK.secret, payload) };
}

function runLiveness(engine, sessionId, resultOver = {}, idem = 'res-1') {
  const challenge = engine.issueChallenge(kiosk, { sessionId });
  const { payload, mac } = envelope(engine, sessionId, challenge, {}, resultOver, idem);
  return { challenge, response: engine.submitLivenessResult(kiosk, payload, mac) };
}

describe('evaluateLivenessSamples', () => {
  it('passes the gate for acceptable synthetic data and reports measured rates', () => {
    const ev = evaluateLivenessSamples(syntheticSamples());
    expect(ev.passes).toBe(true);
    expect(ev.attackAcceptRate).toBe(0.04);
    expect(ev.liveRejectRate).toBe(0.04);
    expect(ev.groupLiveRejectGap).toBe(0);
    expect(ev.perGroup['group-a'].liveSamples).toBe(100);
  });

  it('fails when attacks are accepted too often', () => {
    const ev = evaluateLivenessSamples(syntheticSamples({ attackAccepted: 12 }));
    expect(ev.passes).toBe(false);
    expect(ev.failures).toContain('attack_accept_rate_too_high');
  });

  it('fails when one cohort is burdened more than another', () => {
    const ev = evaluateLivenessSamples(syntheticSamples({ liveRejectInGroupB: 0.1 }));
    expect(ev.failures).toContain('group_gap_too_high');
    expect(ev.passes).toBe(false);
  });

  it('fails small samples instead of trusting them', () => {
    const ev = evaluateLivenessSamples([{ label: 'live', predicted: 'live', group: 'g1' }, { label: 'attack', predicted: 'not_live', group: 'g2' }]);
    expect(ev.passes).toBe(false);
    expect(ev.failures).toContain('too_few_samples');
    expect(ev.failures).toContain('group_too_small:g1');
  });

  it('fails when there are no attack samples', () => {
    const live = syntheticSamples().filter((s) => s.label === 'live');
    expect(evaluateLivenessSamples(live).failures).toContain('no_attack_samples');
  });

  it('rejects malformed samples and is deterministic', () => {
    expect(() => evaluateLivenessSamples('x')).toThrow(/array/);
    expect(() => evaluateLivenessSamples([{ label: 'maybe', predicted: 'live' }])).toThrow(/label/);
    expect(evaluateLivenessSamples(syntheticSamples())).toEqual(evaluateLivenessSamples(syntheticSamples()));
  });
});

describe('model governance', () => {
  it('requires a passing evaluation and a different approver', () => {
    const { engine } = setup();
    expect(() => engine.registerModel(modelOwner, { modelId: 'm1', version: 1 })).toThrow(/evaluateLivenessSamples/);
    const bad = evaluateLivenessSamples(syntheticSamples({ attackAccepted: 20 }));
    expect(() => engine.registerModel(modelOwner, { modelId: 'm1', version: 1, evaluation: bad })).toThrow(/gate failed/);
    const good = evaluateLivenessSamples(syntheticSamples());
    engine.registerModel(modelOwner, { modelId: 'm1', version: 1, evaluation: good });
    expect(() => engine.approveModel({ id: modelOwner.id, role: ROLES.MODEL_APPROVER }, { modelId: 'm1', version: 1 })).toThrow(/approver must differ/);
    const approved = engine.approveModel(modelApprover, { modelId: 'm1', version: 1 });
    expect(approved.status).toBe('active');
  });

  it('keeps model versions immutable and stores only aggregate evaluation numbers', () => {
    const { engine } = setup();
    activateModel(engine);
    const good = evaluateLivenessSamples(syntheticSamples());
    expect(() => engine.registerModel(modelOwner, { modelId: 'model-synthetic', version: 1, evaluation: good })).toThrow(/immutable/);
    const m = engine.registerModel(modelOwner, { modelId: 'model-synthetic', version: 2, evaluation: good });
    expect(Object.keys(m.evaluation).sort()).toEqual(['attackAcceptRate', 'groupLiveRejectGap', 'inconclusiveRate', 'liveRejectRate', 'total']);
  });

  it('enforces roles on model actions', () => {
    const { engine } = setup();
    const good = evaluateLivenessSamples(syntheticSamples());
    expect(() => engine.registerModel(staff, { modelId: 'm1', version: 1, evaluation: good })).toThrow(/may not/);
    expect(() => engine.approveModel(modelOwner, { modelId: 'm1', version: 1 })).toThrow(/may not/);
  });

  it('suspending the model sends a challenge request to staff instead of failing', () => {
    const { engine } = setup();
    activateModel(engine);
    engine.suspendModel(modelApprover, { modelId: 'model-synthetic', version: 1, reason: 'drift alert' });
    const sessionId = consented(engine);
    const r = engine.issueChallenge(kiosk, { sessionId });
    expect(r.accepted).toBe(false);
    expect(r.reason).toBe(REASONS.MODEL_UNAVAILABLE);
    expect(r.route).toBe(METHODS.STAFF_ASSISTED);
    expect(r.explanation).toMatch(/not about you/);
  });
});

describe('consent', () => {
  it('shows a versioned notice and a non-biometric list of equal alternatives', () => {
    const { engine } = setup();
    const view = engine.startSession(staff, { kioskId: kiosk.id, accountRef: applicant.id, idempotencyKey: 'i1' });
    expect(view.notice.version).toBe(NOTICE_VERSION);
    expect(view.notice.yourChoices).toMatch(/no penalty/);
    expect(view.methods).toEqual(expect.arrayContaining([METHODS.STAFF_ASSISTED, METHODS.REGISTERED_CONTACT_CODE, METHODS.IN_PERSON_DOCUMENT_SIGHTING]));
    expect(CONSENT_NOTICE.whatIsKept).toMatch(/No image/);
  });

  it('does not issue a challenge before consent', () => {
    const { engine } = setup();
    activateModel(engine);
    const sessionId = begin(engine);
    const r = engine.issueChallenge(kiosk, { sessionId });
    expect(r.reason).toBe(REASONS.CONSENT_REQUIRED);
  });

  it('declining routes to staff with the same standing and no penalty', () => {
    const { engine } = setup();
    const sessionId = begin(engine);
    const r = engine.recordConsent(applicant, { sessionId, decision: 'declined', noticeVersion: NOTICE_VERSION });
    expect(r.route).toBe(METHODS.STAFF_ASSISTED);
    expect(r.reason).toBe(REASONS.CONSENT_DECLINED);
    expect(r.explanation).toMatch(/same standing/);
    expect(engine.listReviews(reviewer)).toHaveLength(1);
  });

  it('rejects a stale notice version', () => {
    const { engine } = setup();
    const sessionId = begin(engine);
    const r = engine.recordConsent(applicant, { sessionId, decision: 'granted', noticeVersion: 'liveness-notice/0' });
    expect(r.accepted).toBe(false);
    expect(r.reason).toBe(REASONS.NOTICE_MISMATCH);
  });

  it('lets only the account holder consent', () => {
    const { engine } = setup();
    const sessionId = begin(engine);
    expect(() => engine.recordConsent(otherApplicant, { sessionId, decision: 'granted', noticeVersion: NOTICE_VERSION })).toThrow(/Only the account holder/);
    expect(() => engine.recordConsent(staff, { sessionId, decision: 'granted', noticeVersion: NOTICE_VERSION })).toThrow(/may not/);
  });

  it('withdrawal removes the stored liveness summary and routes to staff', () => {
    const { engine } = setup();
    activateModel(engine);
    const sessionId = consented(engine);
    const { response } = runLiveness(engine, sessionId);
    expect(response.state).toBe(STATES.LIVENESS_SUPPORTED);
    expect(engine.getSessionView(applicant, { sessionId }).livenessSummary).not.toBeNull();
    const w = engine.recordConsent(applicant, { sessionId, decision: 'withdrawn' });
    expect(w.reason).toBe(REASONS.CONSENT_WITHDRAWN);
    expect(engine.getSessionView(applicant, { sessionId }).livenessSummary).toBeNull();
    expect(() => engine.recordConsent(applicant, { sessionId, decision: 'withdrawn' })).toThrow(/No active consent/);
  });

  it('validates the decision value', () => {
    const { engine } = setup();
    const sessionId = begin(engine);
    expect(() => engine.recordConsent(applicant, { sessionId, decision: 'yes' })).toThrow(/decision/);
  });
});

describe('alternatives', () => {
  it('accepts each non-biometric method and rejects liveness as an alternative', () => {
    const { engine } = setup();
    for (const [i, method] of [METHODS.STAFF_ASSISTED, METHODS.REGISTERED_CONTACT_CODE, METHODS.IN_PERSON_DOCUMENT_SIGHTING].entries()) {
      const sessionId = begin(engine, `alt-${i}`);
      const r = engine.chooseAlternative(applicant, { sessionId, method });
      expect(r.route).toBe(method);
      expect(r.reviewId).toMatch(/^rv-/);
    }
    const sessionId = begin(engine, 'alt-x');
    expect(() => engine.chooseAlternative(applicant, { sessionId, method: METHODS.LIVENESS })).toThrow(/method must be/);
  });

  it('works without any model or kiosk key (full degraded mode)', () => {
    const { engine } = setup({ kioskKeys: [] });
    const sessionId = begin(engine);
    const r = engine.chooseAlternative(applicant, { sessionId, method: METHODS.STAFF_ASSISTED });
    expect(r.accepted).toBe(false);
    const rv = engine.listReviews(reviewer)[0];
    const done = engine.resolveReview(reviewer, { reviewId: rv.reviewId, decision: 'approve_recovery', identityChecks: ['staff_knowledge_questions'], note: 'Checked in person.' });
    expect(done.state).toBe(STATES.RECOVERY_APPROVED);
  });

  it('changing the alternative twice keeps a single review', () => {
    const { engine } = setup();
    const sessionId = begin(engine);
    engine.chooseAlternative(applicant, { sessionId, method: METHODS.STAFF_ASSISTED });
    const r = engine.chooseAlternative(applicant, { sessionId, method: METHODS.REGISTERED_CONTACT_CODE });
    expect(r.accepted).toBe(true);
    expect(engine.listReviews(reviewer)).toHaveLength(1);
  });
});

describe('liveness challenge and result', () => {
  it('supports a live high-band result as advisory and queues a human confirmation', () => {
    const { engine } = setup();
    activateModel(engine);
    const sessionId = consented(engine);
    const { response } = runLiveness(engine, sessionId);
    expect(response.accepted).toBe(true);
    expect(response.advisory).toBe(true);
    expect(response.state).toBe(STATES.LIVENESS_SUPPORTED);
    const view = engine.getSessionView(applicant, { sessionId });
    expect(view.state).not.toBe(STATES.RECOVERY_APPROVED);
    expect(engine.listReviews(reviewer)[0].type).toBe('confirm_recovery');
  });

  it('never approves recovery on liveness alone: a non-biometric check is required', () => {
    const { engine } = setup();
    activateModel(engine);
    const sessionId = consented(engine);
    const { response } = runLiveness(engine, sessionId);
    expect(() => engine.resolveReview(reviewer, { reviewId: response.reviewId, decision: 'approve_recovery', note: 'looks fine' })).toThrow(/non-biometric identity check/);
    expect(() => engine.resolveReview(reviewer, { reviewId: response.reviewId, decision: 'approve_recovery', identityChecks: ['face_match'], note: 'x' })).toThrow(/non-biometric/);
    const ok = engine.resolveReview(reviewer, { reviewId: response.reviewId, decision: 'approve_recovery', identityChecks: [IDENTITY_CHECKS[0]], note: 'Code confirmed.' });
    expect(ok.state).toBe(STATES.RECOVERY_APPROVED);
    expect(engine.getSessionView(staff, { sessionId }).livenessSummary).toBeNull();
  });

  it('treats a medium band or not_live as non-support and offers retry plus alternatives', () => {
    const { engine } = setup();
    activateModel(engine);
    const s1 = consented(engine, 'a');
    const r1 = runLiveness(engine, s1, { scoreBand: 'medium' }).response;
    expect(r1.accepted).toBe(false);
    expect(r1.state).toBe(STATES.RETRY_OFFERED);
    expect(r1.alternatives).toEqual(expect.arrayContaining([METHODS.STAFF_ASSISTED]));
    const s2 = consented(engine, 'b');
    const r2 = runLiveness(engine, s2, { outcome: 'not_live', scoreBand: 'low' }, 'res-b').response;
    expect(r2.reason).toBe(REASONS.NOT_CONFIRMED);
    expect(r2.explanation).toMatch(/not a finding about you/);
    expect(r2.explanation).not.toMatch(/spoof|fake|fraud|attack/i);
  });

  it('escalates to a human after the attempt limit and never denies', () => {
    const { engine } = setup();
    activateModel(engine);
    const sessionId = consented(engine);
    let last;
    for (let i = 0; i < 3; i += 1) last = runLiveness(engine, sessionId, { outcome: 'inconclusive', scoreBand: 'low' }, `res-${i}`).response;
    expect(last.reason).toBe(REASONS.ATTEMPTS_EXHAUSTED);
    expect(last.route).toBe(METHODS.STAFF_ASSISTED);
    expect(engine.listReviews(reviewer)).toHaveLength(1);
  });

  it('stops issuing challenges once attempts are used', () => {
    const { engine } = setup({ policy: { maxChallengesPerSession: 1 } });
    activateModel(engine);
    const sessionId = consented(engine);
    runLiveness(engine, sessionId, { outcome: 'inconclusive', scoreBand: 'low' });
    expect(engine.getSessionView(staff, { sessionId }).state).toBe(STATES.ALTERNATIVE_ROUTE);
    expect(() => engine.issueChallenge(kiosk, { sessionId })).toThrow(/state alternative_route/);
  });

  it('rejects a forged or tampered device signature', () => {
    const { engine } = setup();
    activateModel(engine);
    const sessionId = consented(engine);
    const challenge = engine.issueChallenge(kiosk, { sessionId });
    const { payload, mac } = envelope(engine, sessionId, challenge);
    const tampered = { ...payload, result: { ...payload.result, outcome: 'live', scoreBand: 'high', capturedAt: T0 + 1 } };
    expect(() => engine.submitLivenessResult(kiosk, tampered, mac)).toThrow(/signature/);
    expect(() => engine.submitLivenessResult(kiosk, payload, 'f'.repeat(64))).toThrow(/signature/);
    expect(() => engine.submitLivenessResult(kiosk, payload, undefined)).toThrow(/signature/);
    expect(engine.getSessionView(staff, { sessionId }).state).toBe(STATES.CHALLENGE_ISSUED);
  });

  it('rejects any biometric-looking field instead of storing it', () => {
    const { engine } = setup();
    activateModel(engine);
    const sessionId = consented(engine);
    const challenge = engine.issueChallenge(kiosk, { sessionId });
    for (const field of ['faceImage', 'embedding', 'templateBytes', 'videoFrame', 'selfie', 'fingerprint']) {
      const { payload } = envelope(engine, sessionId, challenge, {}, { [field]: 'AAAA' });
      const err = (() => {
        try {
          engine.submitLivenessResult(kiosk, payload, engine.signEnvelope(KIOSK.secret, payload));
        } catch (e) {
          return e;
        }
        return null;
      })();
      expect(err && err.code).toBe('biometric_data_rejected');
    }
    const { payload } = envelope(engine, sessionId, challenge, { rawImage: 'AAAA' });
    expect(() => engine.submitLivenessResult(kiosk, payload, 'x')).toThrow(/data minimisation/);
    const unknown = envelope(engine, sessionId, challenge, {}, { colour: 'red' });
    expect(() => engine.submitLivenessResult(kiosk, unknown.payload, unknown.mac)).toThrow(/unknown|minimisation/);
  });

  it('rejects prototype-pollution payloads and bad values', () => {
    const { engine } = setup();
    activateModel(engine);
    const sessionId = consented(engine);
    const challenge = engine.issueChallenge(kiosk, { sessionId });
    const polluted = JSON.parse(`{"sessionId":"${sessionId}","challengeId":"${challenge.challengeId}","kioskId":"${kiosk.id}","idempotencyKey":"p1","__proto__":{"x":1},"result":{}}`);
    expect(() => engine.submitLivenessResult(kiosk, polluted, 'x')).toThrow(/does not accept/);
    const bad = envelope(engine, sessionId, challenge, {}, { outcome: 'maybe' });
    expect(() => engine.submitLivenessResult(kiosk, bad.payload, bad.mac)).toThrow(/allowed value/);
    const bad2 = envelope(engine, sessionId, challenge, {}, { scoreBand: { toString: 'x' } });
    expect(() => engine.submitLivenessResult(kiosk, bad2.payload, bad2.mac)).toThrow();
    expect(({}).x).toBeUndefined();
  });

  it('blocks replay of the same challenge and keeps retries idempotent', () => {
    const { engine } = setup();
    activateModel(engine);
    const sessionId = consented(engine);
    const challenge = engine.issueChallenge(kiosk, { sessionId });
    const first = envelope(engine, sessionId, challenge, {}, {}, 'same');
    const r1 = engine.submitLivenessResult(kiosk, first.payload, first.mac);
    const r2 = engine.submitLivenessResult(kiosk, first.payload, first.mac);
    expect(r2.replayed).toBe(true);
    expect(r2.reviewId).toBe(r1.reviewId);
    expect(engine.listReviews(reviewer)).toHaveLength(1);
    const other = envelope(engine, sessionId, challenge, {}, {}, 'different-key');
    const r3 = engine.submitLivenessResult(kiosk, other.payload, other.mac);
    expect(r3.reason).toBe(REASONS.CHALLENGE_REUSED);
  });

  it('rejects the same idempotency key with a different envelope', () => {
    const { engine } = setup();
    activateModel(engine);
    const sessionId = consented(engine);
    const challenge = engine.issueChallenge(kiosk, { sessionId });
    const a = envelope(engine, sessionId, challenge, {}, {}, 'k');
    engine.submitLivenessResult(kiosk, a.payload, a.mac);
    const b = envelope(engine, sessionId, challenge, {}, { capturedAt: T0 + 5 }, 'k');
    expect(() => engine.submitLivenessResult(kiosk, b.payload, b.mac)).toThrow(/Idempotency/);
  });

  it('handles expired challenges and wrong nonces without counting against the person', () => {
    const { engine, clock } = setup();
    activateModel(engine);
    const sessionId = consented(engine);
    const c1 = engine.issueChallenge(kiosk, { sessionId });
    clock.t += 3 * 60 * 1000;
    const e1 = envelope(engine, sessionId, c1, {}, {}, 'e1');
    expect(engine.submitLivenessResult(kiosk, e1.payload, e1.mac).reason).toBe(REASONS.CHALLENGE_EXPIRED);
    const c2 = engine.issueChallenge(kiosk, { sessionId });
    const e2 = envelope(engine, sessionId, c2, {}, { nonce: 'wrong-nonce' }, 'e2');
    const r2 = engine.submitLivenessResult(kiosk, e2.payload, e2.mac);
    expect(r2.reason).toBe(REASONS.MODEL_MISMATCH);
    expect(r2.state).toBe(STATES.RETRY_OFFERED);
  });

  it('refuses results for another kiosk, an unknown challenge, or a session without consent', () => {
    const { engine } = setup();
    activateModel(engine);
    const sessionId = consented(engine);
    const challenge = engine.issueChallenge(kiosk, { sessionId });
    const other = envelope(engine, sessionId, challenge, { kioskId: 'kiosk-other' });
    expect(() => engine.submitLivenessResult(kiosk, other.payload, other.mac)).toThrow(/differs from the calling kiosk/);
    const unknown = envelope(engine, sessionId, { ...challenge, challengeId: 'c-unknown' }, {}, {}, 'u1');
    expect(engine.submitLivenessResult(kiosk, unknown.payload, unknown.mac).reason).toBe(REASONS.CHALLENGE_UNKNOWN);
    expect(() => engine.issueChallenge({ id: 'kiosk-other', role: ROLES.KIOSK_DEVICE }, { sessionId })).toThrow(/does not own/);
  });

  it('routes to staff when the kiosk key is revoked or rotated away', () => {
    const { engine } = setup();
    activateModel(engine);
    const sessionId = consented(engine);
    engine.revokeKey(custodian, { keyId: KIOSK.keyId, reason: 'device lost' });
    const r = engine.issueChallenge(kiosk, { sessionId });
    expect(r.reason).toBe(REASONS.KIOSK_KEY_INVALID);
    expect(r.route).toBe(METHODS.STAFF_ASSISTED);
  });

  it('supports key rotation: new key works, old key signatures fail', () => {
    const { engine } = setup();
    activateModel(engine);
    engine.rotateKey(custodian, { kioskId: kiosk.id, newKeyId: 'kkey-synthetic-01-v2', newSecret: 'synthetic-kiosk-secret-01-v2-not-real' });
    const sessionId = consented(engine);
    const challenge = engine.issueChallenge(kiosk, { sessionId });
    const { payload } = envelope(engine, sessionId, challenge);
    expect(() => engine.submitLivenessResult(kiosk, payload, engine.signEnvelope(KIOSK.secret, payload))).toThrow(/signature/);
    expect(engine.submitLivenessResult(kiosk, payload, engine.signEnvelope('synthetic-kiosk-secret-01-v2-not-real', payload)).accepted).toBe(true);
  });

  it('result is rejected as unavailable if the model is suspended after the challenge', () => {
    const { engine } = setup();
    activateModel(engine);
    const sessionId = consented(engine);
    const challenge = engine.issueChallenge(kiosk, { sessionId });
    engine.suspendModel(modelOwner, { modelId: 'model-synthetic', version: 1, reason: 'alert' });
    const e = envelope(engine, sessionId, challenge);
    const r = engine.submitLivenessResult(kiosk, e.payload, e.mac);
    expect(r.reason).toBe(REASONS.MODEL_UNAVAILABLE);
    expect(r.route).toBe(METHODS.STAFF_ASSISTED);
  });
});

describe('abuse and limits', () => {
  it('rate limits sessions per account and routes the person to staff', () => {
    const { engine } = setup({ policy: { maxSessionsPerAccountPerDay: 2 } });
    begin(engine, 'r1');
    begin(engine, 'r2');
    const view = engine.startSession(staff, { kioskId: kiosk.id, accountRef: applicant.id, idempotencyKey: 'r3' });
    expect(view.routed.reason).toBe(REASONS.RATE_LIMITED);
    expect(view.routed.explanation).toMatch(/staff member/);
  });

  it('rate limits challenges per kiosk per minute', () => {
    const { engine } = setup({ policy: { maxChallengesPerMinutePerKiosk: 1 } });
    activateModel(engine);
    const s1 = consented(engine, 'a');
    expect(engine.issueChallenge(kiosk, { sessionId: s1 }).accepted).toBe(true);
    const s2 = consented(engine, 'b');
    expect(engine.issueChallenge(kiosk, { sessionId: s2 }).reason).toBe(REASONS.RATE_LIMITED);
  });

  it('validates identifiers and rejects injection-style input', () => {
    const { engine } = setup();
    expect(() => engine.startSession(staff, { kioskId: kiosk.id, accountRef: '<script>', idempotencyKey: 'a' })).toThrow(/accountRef/);
    expect(() => engine.startSession(staff, { kioskId: '../x', accountRef: 'a1', idempotencyKey: 'a' })).toThrow(/kioskId/);
    expect(() => engine.startSession(staff, { kioskId: kiosk.id, accountRef: 'a1' })).toThrow(/idempotencyKey/);
    expect(() => engine.startSession(null, {})).toThrow(/actor/);
  });

  it('start-session retries are idempotent and conflicting reuse is refused', () => {
    const { engine } = setup();
    const a = engine.startSession(staff, { kioskId: kiosk.id, accountRef: applicant.id, idempotencyKey: 'same' });
    const b = engine.startSession(staff, { kioskId: kiosk.id, accountRef: applicant.id, idempotencyKey: 'same' });
    expect(b.sessionId).toBe(a.sessionId);
    expect(b.replayed).toBe(true);
    expect(() => engine.startSession(staff, { kioskId: kiosk.id, accountRef: otherApplicant.id, idempotencyKey: 'same' })).toThrow(/Idempotency/);
  });

  it('interactive sessions expire and wipe liveness data, but open reviews do not expire', () => {
    const { engine, clock } = setup();
    activateModel(engine);
    const s1 = consented(engine, 'a');
    clock.t += 31 * 60 * 1000;
    const r = engine.issueChallenge(kiosk, { sessionId: s1 });
    expect(r.reason).toBe(REASONS.SESSION_EXPIRED);
    clock.t = T0;
    const s2 = consented(engine, 'b');
    const done = runLiveness(engine, s2, {}, 'b1').response;
    clock.t += 10 * HOUR;
    expect(engine.getSessionView(staff, { sessionId: s2 }).state).toBe(STATES.LIVENESS_SUPPORTED);
    expect(engine.resolveReview(reviewer, { reviewId: done.reviewId, decision: 'approve_recovery', identityChecks: ['in_person_document_sighted'], note: 'Seen in person.' }).state).toBe(STATES.RECOVERY_APPROVED);
  });

  it('caps queue capacity with an explicit manual-fallback error', () => {
    const { engine } = setup({ policy: { maxReviews: 1 } });
    const s1 = begin(engine, 'a');
    engine.chooseAlternative(applicant, { sessionId: s1, method: METHODS.STAFF_ASSISTED });
    const s2 = begin(engine, 'b');
    expect(() => engine.chooseAlternative(applicant, { sessionId: s2, method: METHODS.STAFF_ASSISTED })).toThrow(/manual fallback/);
  });
});

describe('review, correction and appeal', () => {
  function notApproved(engine) {
    const sessionId = begin(engine);
    engine.chooseAlternative(applicant, { sessionId, method: METHODS.STAFF_ASSISTED });
    const rv = engine.listReviews(reviewer)[0];
    engine.resolveReview(reviewer, { reviewId: rv.reviewId, decision: 'not_approved', note: 'More checks needed.' });
    return sessionId;
  }

  it('sorts the queue by priority and due date and flags overdue items', () => {
    const { engine, clock } = setup();
    const a = begin(engine, 'a');
    engine.chooseAlternative(applicant, { sessionId: a, method: METHODS.STAFF_ASSISTED });
    clock.t += HOUR;
    const b = begin(engine, 'b');
    engine.chooseAlternative(applicant, { sessionId: b, method: METHODS.STAFF_ASSISTED });
    clock.t += 26 * HOUR;
    const list = engine.listReviews(reviewer);
    expect(list[0].sessionId).toBe(a);
    expect(list.every((r) => r.overdue)).toBe(true);
    expect(() => engine.listReviews(applicant)).toThrow(/may not/);
  });

  it('requires a note and valid decision to resolve and blocks double resolution', () => {
    const { engine } = setup();
    const sessionId = begin(engine);
    engine.chooseAlternative(applicant, { sessionId, method: METHODS.STAFF_ASSISTED });
    const rv = engine.listReviews(reviewer)[0];
    expect(() => engine.resolveReview(reviewer, { reviewId: rv.reviewId, decision: 'approve_recovery', identityChecks: [IDENTITY_CHECKS[1]] })).toThrow(/note/);
    expect(() => engine.resolveReview(reviewer, { reviewId: rv.reviewId, decision: 'deny', note: 'x' })).toThrow(/decision/);
    engine.resolveReview(reviewer, { reviewId: rv.reviewId, decision: 'not_approved', note: 'Needs more checks.' });
    expect(() => engine.resolveReview(reviewer, { reviewId: rv.reviewId, decision: 'not_approved', note: 'again' })).toThrow(/already resolved/);
  });

  it('explains a not-approved outcome without blame and with the appeal path', () => {
    const { engine } = setup();
    const sessionId = begin(engine);
    engine.chooseAlternative(applicant, { sessionId, method: METHODS.STAFF_ASSISTED });
    const rv = engine.listReviews(reviewer)[0];
    const r = engine.resolveReview(reviewer, { reviewId: rv.reviewId, decision: 'not_approved', note: 'Needs more checks.' });
    expect(r.explanation).toMatch(/not a penalty/);
    expect(r.explanation).toMatch(/different officer/);
  });

  it('applies separation of duties on appeals and requires an identity check to overturn', () => {
    const { engine } = setup();
    const sessionId = notApproved(engine);
    expect(() => engine.fileAppeal(otherApplicant, { sessionId, message: 'please check' })).toThrow(/Only the account holder/);
    const filed = engine.fileAppeal(applicant, { sessionId, message: 'I have my documents now.' });
    expect(filed.state).toBe(STATES.APPEAL_OPEN);
    const sameOfficer = { id: reviewer.id, role: ROLES.APPEALS_OFFICER };
    expect(() => engine.decideAppeal(sameOfficer, { appealId: filed.appealId, decision: 'uphold', note: 'n' })).toThrow(/did not make/);
    expect(() => engine.decideAppeal(appealsOfficer, { appealId: filed.appealId, decision: 'overturn', note: 'n' })).toThrow(/identity check/);
    const out = engine.decideAppeal(appealsOfficer, { appealId: filed.appealId, decision: 'overturn', identityChecks: ['registered_contact_code'], note: 'Code confirmed.' });
    expect(out.state).toBe(STATES.RECOVERY_APPROVED);
    expect(() => engine.decideAppeal(appealsOfficer, { appealId: filed.appealId, decision: 'uphold', note: 'n' })).toThrow(/already decided/);
  });

  it('an upheld appeal returns to not approved with next steps', () => {
    const { engine } = setup();
    const sessionId = notApproved(engine);
    const filed = engine.fileAppeal(applicant, { sessionId, message: 'Please look again.' });
    const out = engine.decideAppeal(appealsOfficer, { appealId: filed.appealId, decision: 'uphold', note: 'Still missing checks.' });
    expect(out.state).toBe(STATES.RECOVERY_NOT_APPROVED);
    expect(engine.drainNotifications(notifier).map((n) => n.template)).toContain('appeal_upheld_with_next_steps');
  });

  it('limits appeal text and rejects appeals in the wrong state', () => {
    const { engine } = setup();
    const open = begin(engine, 'x');
    expect(() => engine.fileAppeal(applicant, { sessionId: open, message: 'hello' })).toThrow(/after a recovery/);
    const sessionId = notApproved(engine);
    expect(() => engine.fileAppeal(applicant, { sessionId, message: 'a'.repeat(501) })).toThrow(/1\.\.500/);
    expect(() => engine.fileAppeal(applicant, { sessionId, message: 'bad\u0007text' })).toThrow(/control/);
  });
});

describe('audit, privacy, retention', () => {
  it('writes a verifiable hash chain and detects tampering', () => {
    const { engine } = setup();
    activateModel(engine);
    const sessionId = consented(engine);
    runLiveness(engine, sessionId);
    const log = engine.readAudit(auditor);
    expect(log.length).toBeGreaterThan(5);
    expect(verifyAuditChain(log)).toEqual({ ok: true, brokenAt: null });
    const forged = log.map((e) => ({ ...e }));
    forged[3].detail = { ...forged[3].detail, outcome: 'edited' };
    expect(verifyAuditChain(forged).ok).toBe(false);
    expect(verifyAuditChain(log.slice(1)).ok).toBe(false);
    expect(verifyAuditChain('x').ok).toBe(false);
    expect(() => engine.readAudit(staff)).toThrow(/may not/);
  });

  it('keeps account references and biometric terms out of audit events and notifications', () => {
    const { engine, events } = setup();
    activateModel(engine);
    const sessionId = consented(engine);
    runLiveness(engine, sessionId);
    const text = JSON.stringify(events) + JSON.stringify(engine.drainNotifications(notifier));
    expect(text).not.toContain(applicant.id);
    expect(text).not.toMatch(/embedding|selfie|faceImage|fingerprint/i);
    expect(engine.drainNotifications(notifier)).toEqual([]);
  });

  it('logs denied access attempts and never throws from a broken observer', () => {
    const { engine } = setup({ onEvent: () => { throw new Error('observer down'); } });
    expect(() => engine.readAudit(staff)).toThrow(/may not/);
    expect(engine.readAudit(auditor).some((e) => e.type === 'access_denied')).toBe(true);
  });

  it('purges expired liveness summaries, old sessions and old reviews', () => {
    const { engine, clock } = setup();
    activateModel(engine);
    const sessionId = consented(engine);
    const done = runLiveness(engine, sessionId).response;
    clock.t += 25 * HOUR;
    expect(engine.purge(retention).livenessResults).toBe(1);
    expect(engine.getSessionView(staff, { sessionId }).livenessSummary).toBeNull();
    engine.resolveReview(reviewer, { reviewId: done.reviewId, decision: 'approve_recovery', identityChecks: ['staff_knowledge_questions'], note: 'Confirmed.' });
    clock.t += 100 * DAY;
    const stats = engine.purge(retention);
    expect(stats.sessions).toBe(1);
    expect(stats.reviews).toBe(1);
    expect(() => engine.getSessionView(staff, { sessionId })).toThrow(/No such session/);
    expect(() => engine.purge(reviewer)).toThrow(/may not/);
  });

  it('erases everything held for one account reference', () => {
    const { engine } = setup();
    const a = begin(engine, 'a');
    engine.chooseAlternative(applicant, { sessionId: a, method: METHODS.STAFF_ASSISTED });
    const b = begin(engine, 'b', otherApplicant);
    expect(engine.erase(retention, { accountRef: applicant.id })).toEqual({ erasedSessions: 1 });
    expect(engine.listReviews(reviewer)).toHaveLength(0);
    expect(engine.drainNotifications(notifier).every((n) => n.sessionId !== a)).toBe(true);
    expect(engine.getSessionView(staff, { sessionId: b }).sessionId).toBe(b);
    expect(() => engine.erase(retention, { accountRef: 'bad ref' })).toThrow(/accountRef/);
  });

  it('is deterministic for the same inputs', () => {
    const run = () => {
      const { engine } = setup();
      activateModel(engine);
      const sessionId = consented(engine);
      runLiveness(engine, sessionId);
      return engine.readAudit(auditor).map((e) => e.hash);
    };
    expect(run()).toEqual(run());
  });

  it('applicants can only read their own session', () => {
    const { engine } = setup();
    const sessionId = begin(engine);
    expect(engine.getSessionView(applicant, { sessionId }).sessionId).toBe(sessionId);
    expect(() => engine.getSessionView(otherApplicant, { sessionId })).toThrow(/Not your session/);
  });
});

describe('explanations', () => {
  it('has plain-language text for every reason and always names a human path on non-ok results', () => {
    for (const code of Object.values(REASONS)) {
      const text = explainOutcome(code);
      expect(text.length).toBeGreaterThan(20);
      expect(text).toMatch(/^[\x20-\x7e]+$/);
      if (code !== REASONS.OK) expect(text).toMatch(/human review|staff member|different officer/);
    }
    expect(explainOutcome('unknown_code')).toMatch(/try again/);
  });
});

import { describe, it, expect, beforeEach } from 'vitest';
import {
  ATTESTATION_SCHEMA_VERSION,
  OUTCOMES,
  REASONS,
  ROLES,
  SYNTHETIC_ISSUER_KEYS,
  createHolderWallet,
  buildPresentation,
  createResidencyAttestationEngine,
  explainOutcome,
  keyedDigest,
} from './wardResidencyAttestationService.js';

// All identities, seeds, keys and ward codes below are synthetic test fixtures.
const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2026, 11, 8, 9, 0, 0);

const officer = { id: 'officer-1', role: ROLES.ISSUER_OFFICER };
const verifierActor = { id: 'svc-routing', role: ROLES.VERIFIER_SERVICE };
const custodian = { id: 'custodian-1', role: ROLES.KEY_CUSTODIAN };
const clerk = { id: 'clerk-1', role: ROLES.COUNTER_CLERK };
const reviewer = { id: 'reviewer-1', role: ROLES.REVIEWER };
const reviewer2 = { id: 'reviewer-2', role: ROLES.REVIEWER };
const appealsOfficer = { id: 'appeals-1', role: ROLES.APPEALS_OFFICER };
const applicant = { id: 'applicant-ref-1', role: ROLES.APPLICANT };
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
  const engine = createResidencyAttestationEngine({
    now: () => clock.t,
    randomHex: makeRandom(),
    onEvent: (e) => events.push(e),
    ...over,
  });
  return { engine, clock, events };
}

function issueFor(engine, seed = 'synthetic-holder-seed-0001', extra = {}) {
  const wallet = createHolderWallet({ seed });
  const res = engine.issue(officer, {
    issuerId: SYNTHETIC_ISSUER_KEYS[0].issuerId,
    keyId: SYNTHETIC_ISSUER_KEYS[0].keyId,
    holderAnchor: wallet.anchor,
    wardCode: 'W-01',
    zoneCode: 'Z-A',
    idempotencyKey: `idem-${seed}`,
    ...extra,
  });
  return { wallet, ...res };
}

function present(engine, issued, { disclose = ['ward'], expectedWard = null, verifierId = 'svc-routing' } = {}) {
  const challenge = engine.createChallenge(verifierActor, { verifierId, expectedWard });
  return {
    challenge,
    presentation: buildPresentation({
      credential: issued.credential,
      holderPackage: issued.holderPackage,
      wallet: issued.wallet,
      disclose,
      challenge,
    }),
  };
}

describe('issuance', () => {
  let ctx;
  beforeEach(() => {
    ctx = setup();
  });

  it('issues a credential holding commitments only, no claim values', () => {
    const issued = issueFor(ctx.engine);
    const text = JSON.stringify(issued.credential);
    expect(text).not.toContain('W-01');
    expect(text).not.toContain('Z-A');
    expect(issued.credential.schemaVersion).toBe(ATTESTATION_SCHEMA_VERSION);
    expect(issued.holderPackage.claims).toEqual({ ward: 'W-01', zone: 'Z-A' });
    expect(issued.credential.expiresAt - issued.credential.issuedAt).toBe(180 * DAY);
  });

  it('is idempotent per actor and key and does not re-issue holder secrets', () => {
    const first = issueFor(ctx.engine);
    const second = issueFor(ctx.engine);
    expect(second.replayed).toBe(true);
    expect(second.holderPackage).toBeNull();
    expect(second.credential.credentialId).toBe(first.credential.credentialId);
    expect(ctx.engine.stats().credentials).toBe(1);
  });

  it('is deterministic for fixed time and random source', () => {
    const a = issueFor(setup().engine);
    const b = issueFor(setup().engine);
    expect(a.credential).toEqual(b.credential);
  });

  it('rejects roles without permission and audits the denial', () => {
    expect(() => ctx.engine.issue(clerk, {})).toThrow(/may not issue/);
    const log = ctx.engine.getAuditLog(auditor);
    expect(log.some((e) => e.type === 'access_denied' && e.action === 'issue')).toBe(true);
  });

  it('rejects unauthenticated actors', () => {
    expect(() => ctx.engine.issue(null, {})).toThrow(/actor.id/);
    expect(() => ctx.engine.issue({ id: 'bad id!', role: ROLES.ISSUER_OFFICER }, {})).toThrow(/actor.id/);
  });

  it('refuses personal-data fields (data minimisation)', () => {
    const wallet = createHolderWallet({ seed: 'synthetic-holder-seed-0002' });
    const base = {
      issuerId: SYNTHETIC_ISSUER_KEYS[0].issuerId,
      keyId: SYNTHETIC_ISSUER_KEYS[0].keyId,
      holderAnchor: wallet.anchor,
      wardCode: 'W-01',
      zoneCode: 'Z-A',
      idempotencyKey: 'idem-x',
    };
    for (const extra of [{ name: 'A B' }, { address: 'street' }, { aadhaar: '123412341234' }, { documentNumber: 'X1' }, { phone: '9999999999' }]) {
      expect(() => ctx.engine.issue(officer, { ...base, ...extra })).toThrow(/data minimisation/);
    }
  });

  it('rejects malformed anchors, codes, validity and chain length', () => {
    const wallet = createHolderWallet({ seed: 'synthetic-holder-seed-0003' });
    const base = {
      issuerId: SYNTHETIC_ISSUER_KEYS[0].issuerId,
      keyId: SYNTHETIC_ISSUER_KEYS[0].keyId,
      holderAnchor: wallet.anchor,
      wardCode: 'W-01',
      zoneCode: 'Z-A',
      idempotencyKey: 'idem-y',
    };
    expect(() => ctx.engine.issue(officer, { ...base, holderAnchor: '123412341234' })).toThrow(/holderAnchor/);
    expect(() => ctx.engine.issue(officer, { ...base, holderAnchor: 'user@example.test' })).toThrow(/holderAnchor/);
    expect(() => ctx.engine.issue(officer, { ...base, wardCode: 'w-01' })).toThrow(/wardCode/);
    expect(() => ctx.engine.issue(officer, { ...base, wardCode: "W-01'; DROP" })).toThrow(/wardCode/);
    expect(() => ctx.engine.issue(officer, { ...base, validityDays: 0 })).toThrow(/validityDays/);
    expect(() => ctx.engine.issue(officer, { ...base, validityDays: 366 })).toThrow(/validityDays/);
    expect(() => ctx.engine.issue(officer, { ...base, validityDays: 1.5 })).toThrow(/validityDays/);
    expect(() => ctx.engine.issue(officer, { ...base, chainLength: 1 })).toThrow(/chainLength/);
    expect(() => ctx.engine.issue(officer, { ...base, keyId: 'nope' })).toThrow(/unknown issuer key/);
    expect(() => ctx.engine.issue(officer, { ...base, idempotencyKey: '' })).toThrow(/idempotencyKey/);
  });

  it('enforces issuer ward scope', () => {
    const wallet = createHolderWallet({ seed: 'synthetic-holder-seed-0004' });
    expect(() =>
      ctx.engine.issue(officer, {
        issuerId: SYNTHETIC_ISSUER_KEYS[0].issuerId,
        keyId: SYNTHETIC_ISSUER_KEYS[0].keyId,
        holderAnchor: wallet.anchor,
        wardCode: 'W-99',
        zoneCode: 'Z-A',
        idempotencyKey: 'idem-scope',
      }),
    ).toThrow(/not authorised for this ward/);
  });
});

describe('selective-disclosure verification', () => {
  let ctx;
  beforeEach(() => {
    ctx = setup();
  });

  it('verifies a ward-only presentation and discloses nothing else', () => {
    const issued = issueFor(ctx.engine);
    const { presentation } = present(ctx.engine, issued);
    expect(presentation.disclosed).toHaveProperty('ward');
    expect(presentation.disclosed).not.toHaveProperty('zone');
    const result = ctx.engine.verify(verifierActor, presentation);
    expect(result.outcome).toBe(OUTCOMES.VERIFIED);
    expect(result.disclosed).toEqual({ ward: 'W-01' });
    expect(result.advisory).toBe(true);
    expect(JSON.stringify(result)).not.toContain('Z-A');
  });

  it('supports several presentations from one wallet, each with a fresh challenge', () => {
    const issued = issueFor(ctx.engine);
    for (let i = 0; i < 3; i += 1) {
      const { presentation } = present(ctx.engine, issued);
      expect(ctx.engine.verify(verifierActor, presentation).outcome).toBe(OUTCOMES.VERIFIED);
    }
  });

  it('accepts a matching expected ward and refers a different one without denial', () => {
    const issued = issueFor(ctx.engine);
    const ok = present(ctx.engine, issued, { expectedWard: 'W-01' });
    expect(ctx.engine.verify(verifierActor, ok.presentation).outcome).toBe(OUTCOMES.VERIFIED);
    const other = present(ctx.engine, issued, { expectedWard: 'W-02' });
    const res = ctx.engine.verify(verifierActor, other.presentation);
    expect(res.outcome).toBe(OUTCOMES.REFER_TO_COUNTER);
    expect(res.reasonCode).toBe(REASONS.WARD_MISMATCH);
    expect(res.explanation).toMatch(/not a penalty/);
    expect(res.disclosed).toEqual({});
  });

  it('never emits a denial outcome: every failure refers to the counter with an appeal path', () => {
    const issued = issueFor(ctx.engine);
    ctx.engine.revoke(officer, issued.credential.credentialId);
    const { presentation } = present(ctx.engine, issued);
    const res = ctx.engine.verify(verifierActor, presentation);
    expect(Object.values(OUTCOMES)).not.toContain('denied');
    expect(res.outcome).toBe(OUTCOMES.REFER_TO_COUNTER);
    expect(res.reviewId).toBeTruthy();
    expect(res.explanation).toMatch(/human review/);
  });

  it('refuses a presentation that omits the ward', () => {
    const issued = issueFor(ctx.engine);
    const { presentation } = present(ctx.engine, issued, { disclose: ['zone'] });
    expect(ctx.engine.verify(verifierActor, presentation).reasonCode).toBe(REASONS.CLAIM_NOT_DISCLOSED);
  });

  it('detects a forged claim value or salt', () => {
    const issued = issueFor(ctx.engine);
    const { presentation } = present(ctx.engine, issued);
    presentation.disclosed.ward.value = 'W-02';
    expect(ctx.engine.verify(verifierActor, presentation).reasonCode).toBe(REASONS.CLAIM_MISMATCH);
  });

  it('detects a tampered credential (changed expiry or commitments)', () => {
    const issued = issueFor(ctx.engine);
    const { presentation } = present(ctx.engine, issued);
    presentation.credential = { ...presentation.credential, expiresAt: presentation.credential.expiresAt + 10 * DAY };
    expect(ctx.engine.verify(verifierActor, presentation).reasonCode).toBe(REASONS.SIGNATURE_INVALID);
  });

  it('detects a credential signed with a different secret', () => {
    const issued = issueFor(ctx.engine);
    const { presentation } = present(ctx.engine, issued);
    presentation.credential = { ...presentation.credential, mac: keyedDigest('some-other-secret-value', 'x') };
    expect(ctx.engine.verify(verifierActor, presentation).reasonCode).toBe(REASONS.SIGNATURE_INVALID);
  });

  it('rejects a copied presentation replayed under the same challenge', () => {
    const issued = issueFor(ctx.engine);
    const { presentation } = present(ctx.engine, issued);
    expect(ctx.engine.verify(verifierActor, presentation).outcome).toBe(OUTCOMES.VERIFIED);
    expect(ctx.engine.verify(verifierActor, presentation).reasonCode).toBe(REASONS.CHALLENGE_REUSED);
  });

  it('rejects a captured presentation replayed with a new challenge (hash-chain holder proof)', () => {
    const issued = issueFor(ctx.engine);
    const first = present(ctx.engine, issued);
    ctx.engine.verify(verifierActor, first.presentation);
    const challenge2 = ctx.engine.createChallenge(verifierActor, { verifierId: 'svc-routing' });
    const stolen = { ...first.presentation, challengeId: challenge2.challengeId, nonce: challenge2.nonce };
    expect(ctx.engine.verify(verifierActor, stolen).reasonCode).toBe(REASONS.HOLDER_PROOF_INVALID);
  });

  it('rejects a credential file without the holder wallet', () => {
    const issued = issueFor(ctx.engine);
    const attackerWallet = createHolderWallet({ seed: 'attacker-synthetic-seed-xyz' });
    const challenge = ctx.engine.createChallenge(verifierActor, { verifierId: 'svc-routing' });
    const presentation = buildPresentation({
      credential: issued.credential,
      holderPackage: issued.holderPackage,
      wallet: attackerWallet,
      disclose: ['ward'],
      challenge,
    });
    expect(ctx.engine.verify(verifierActor, presentation).reasonCode).toBe(REASONS.HOLDER_PROOF_INVALID);
  });

  it('tolerates a lost presentation (small chain gap) but not a large one', () => {
    const issued = issueFor(ctx.engine);
    issued.wallet.nextReveal();
    issued.wallet.nextReveal();
    const { presentation } = present(ctx.engine, issued);
    expect(ctx.engine.verify(verifierActor, presentation).outcome).toBe(OUTCOMES.VERIFIED);
    for (let i = 0; i < 6; i += 1) issued.wallet.nextReveal();
    const far = present(ctx.engine, issued);
    expect(ctx.engine.verify(verifierActor, far.presentation).reasonCode).toBe(REASONS.HOLDER_PROOF_INVALID);
  });

  it('checks challenges: unknown, expired, wrong verifier, wrong nonce', () => {
    const issued = issueFor(ctx.engine);
    const a = present(ctx.engine, issued);
    expect(ctx.engine.verify(verifierActor, { ...a.presentation, challengeId: 'chal-unknown' }).reasonCode).toBe(REASONS.CHALLENGE_UNKNOWN);
    const b = present(ctx.engine, issued);
    expect(ctx.engine.verify(verifierActor, { ...b.presentation, nonce: 'f'.repeat(32) }).reasonCode).toBe(REASONS.VERIFIER_MISMATCH);
    const c = present(ctx.engine, issued);
    ctx.clock.t += 6 * 60 * 1000;
    expect(ctx.engine.verify(verifierActor, c.presentation).reasonCode).toBe(REASONS.CHALLENGE_EXPIRED);
    const d = present(ctx.engine, issued);
    expect(ctx.engine.verify(verifierActor, { ...d.presentation, verifierId: 'svc-other' }).reasonCode).toBe(REASONS.VERIFIER_MISMATCH);
  });

  it('handles malformed input without throwing', () => {
    for (const bad of [null, undefined, 42, 'x', {}, { schemaVersion: ATTESTATION_SCHEMA_VERSION }, { schemaVersion: 'old', credential: {} }]) {
      const res = ctx.engine.verify(verifierActor, bad);
      expect(res.outcome).toBe(OUTCOMES.REFER_TO_COUNTER);
      expect(res.reasonCode).toBe(REASONS.BAD_SCHEMA);
    }
  });

  it('is safe against prototype-pollution style payloads', () => {
    const issued = issueFor(ctx.engine);
    const { presentation } = present(ctx.engine, issued);
    const evil = JSON.parse('{"__proto__":{"polluted":true},"ward":{"value":"W-01","salt":"x"}}');
    presentation.disclosed = evil;
    const res = ctx.engine.verify(verifierActor, presentation);
    expect(res.outcome).toBe(OUTCOMES.REFER_TO_COUNTER);
    expect({}.polluted).toBeUndefined();
  });

  it('rejects oversize claim values and salts', () => {
    const issued = issueFor(ctx.engine);
    const { presentation } = present(ctx.engine, issued);
    presentation.disclosed.ward = { value: 'W'.repeat(1000), salt: 's'.repeat(1000) };
    expect(ctx.engine.verify(verifierActor, presentation).reasonCode).toBe(REASONS.BAD_SCHEMA);
  });

  it('only verifier services may verify', () => {
    const issued = issueFor(ctx.engine);
    const { presentation } = present(ctx.engine, issued);
    expect(() => ctx.engine.verify(reviewer, presentation)).toThrow(/may not verify/);
  });

  it('applies purpose limitation to challenges', () => {
    expect(() => ctx.engine.createChallenge(verifierActor, { verifierId: 'svc-routing', purpose: 'marketing' })).toThrow(/purpose limitation/);
  });

  it('rate limits challenge creation per verifier', () => {
    const { engine } = setup({ policy: { maxChallengesPerMinutePerVerifier: 3 } });
    for (let i = 0; i < 3; i += 1) engine.createChallenge(verifierActor, { verifierId: 'svc-routing' });
    expect(() => engine.createChallenge(verifierActor, { verifierId: 'svc-routing' })).toThrow(/too many/);
    engine.createChallenge(verifierActor, { verifierId: 'svc-other' });
  });

  it('limits repeated failures per credential and does not grow state for unknown ids', () => {
    const { engine } = setup({ policy: { maxFailuresPerCredentialPerHour: 2 } });
    const issued = issueFor(engine);
    for (let i = 0; i < 2; i += 1) {
      const { presentation } = present(engine, issued);
      presentation.disclosed.ward.value = 'W-02';
      expect(engine.verify(verifierActor, presentation).reasonCode).toBe(REASONS.CLAIM_MISMATCH);
    }
    const last = present(engine, issued);
    expect(engine.verify(verifierActor, last.presentation).reasonCode).toBe(REASONS.RATE_LIMITED);
    const ghost = present(engine, issued);
    ghost.presentation.credential = { ...ghost.presentation.credential, credentialId: 'cred-ghost' };
    expect(engine.verify(verifierActor, ghost.presentation).reasonCode).toBe(REASONS.CREDENTIAL_UNKNOWN);
  });
});

describe('expiry, revocation, keys and degraded mode', () => {
  it('refers expired credentials', () => {
    const { engine, clock } = setup({ policy: { statusMaxAgeMs: 400 * DAY } });
    const issued = issueFor(engine, 'synthetic-holder-seed-0010', { validityDays: 10 });
    clock.t += 11 * DAY;
    const { presentation } = present(engine, issued);
    expect(engine.verify(verifierActor, presentation).reasonCode).toBe(REASONS.EXPIRED);
  });

  it('refers a revoked credential, and revocation is idempotent', () => {
    const { engine } = setup();
    const issued = issueFor(engine);
    expect(engine.revoke(officer, issued.credential.credentialId).changed).toBe(true);
    expect(engine.revoke(officer, issued.credential.credentialId).changed).toBe(false);
    const { presentation } = present(engine, issued);
    const res = engine.verify(verifierActor, presentation);
    expect(res.reasonCode).toBe(REASONS.REVOKED);
    expect(res.explanation).toMatch(/correction/);
  });

  it('cannot revoke an unknown credential or with the wrong role', () => {
    const { engine } = setup();
    expect(() => engine.revoke(officer, 'cred-none')).toThrow(/unknown credential/);
    expect(() => engine.revoke(clerk, 'cred-none')).toThrow(/may not revoke/);
  });

  it('rotates keys: old credentials still verify, new issues use the new key', () => {
    const { engine } = setup();
    const oldIssued = issueFor(engine, 'synthetic-holder-seed-0011');
    const rotated = engine.rotateKey(custodian, {
      issuerId: SYNTHETIC_ISSUER_KEYS[0].issuerId,
      newKeyId: 'key-synthetic-a-v2',
      secret: 'synthetic-prototype-secret-a-v2-not-real',
      wardScope: ['W-01'],
    });
    expect(rotated.version).toBe(2);
    expect(engine.verify(verifierActor, present(engine, oldIssued).presentation).outcome).toBe(OUTCOMES.VERIFIED);
    const wallet = createHolderWallet({ seed: 'synthetic-holder-seed-0012' });
    const base = { issuerId: SYNTHETIC_ISSUER_KEYS[0].issuerId, holderAnchor: wallet.anchor, wardCode: 'W-01', zoneCode: 'Z-A', idempotencyKey: 'idem-rot' };
    expect(() => engine.issue(officer, { ...base, keyId: SYNTHETIC_ISSUER_KEYS[0].keyId })).toThrow(/not active/);
    expect(engine.issue(officer, { ...base, keyId: 'key-synthetic-a-v2' }).credential.keyId).toBe('key-synthetic-a-v2');
  });

  it('refers credentials signed by a revoked key', () => {
    const { engine } = setup();
    const issued = issueFor(engine);
    engine.revokeKey(custodian, SYNTHETIC_ISSUER_KEYS[0].keyId);
    expect(engine.verify(verifierActor, present(engine, issued).presentation).reasonCode).toBe(REASONS.KEY_REVOKED);
  });

  it('only a key custodian can manage keys and duplicate key ids are rejected', () => {
    const { engine } = setup();
    expect(() => engine.rotateKey(officer, { issuerId: 'i', newKeyId: 'k', secret: 'x'.repeat(20) })).toThrow(/may not rotateKey/);
    expect(() => engine.rotateKey(custodian, { issuerId: 'i', newKeyId: SYNTHETIC_ISSUER_KEYS[0].keyId, secret: 'x'.repeat(20) })).toThrow(/already exists/);
    expect(() => engine.rotateKey(custodian, { issuerId: 'i', newKeyId: 'k2', secret: 'short' })).toThrow(/too short/);
    expect(() => engine.revokeKey(custodian, 'missing')).toThrow(/unknown key/);
  });

  it('fails safe when the revocation list is stale', () => {
    const { engine, clock } = setup();
    const issued = issueFor(engine);
    clock.t += 25 * 60 * 60 * 1000;
    const res = engine.verify(verifierActor, present(engine, issued).presentation);
    expect(res.reasonCode).toBe(REASONS.STATUS_STALE);
    expect(res.outcome).toBe(OUTCOMES.REFER_TO_COUNTER);
    expect(engine.stats().degraded).toBe(true);
  });

  it('syncs the status list with retries and recovers from degraded mode', async () => {
    const { engine, clock } = setup();
    const issued = issueFor(engine);
    clock.t += 25 * 60 * 60 * 1000;
    let calls = 0;
    const sleeps = [];
    const result = await engine.syncStatusList(
      async () => {
        calls += 1;
        if (calls < 3) throw new Error('network down');
        return { revokedIndexes: [] };
      },
      { retries: 2, sleep: async (ms) => sleeps.push(ms) },
    );
    expect(result).toMatchObject({ ok: true, attempts: 3, degraded: false });
    expect(sleeps).toEqual([100, 200]);
    expect(engine.verify(verifierActor, present(engine, issued).presentation).outcome).toBe(OUTCOMES.VERIFIED);
  });

  it('stays degraded when every sync attempt fails and keeps the old list', async () => {
    const { engine } = setup();
    const issued = issueFor(engine);
    engine.revoke(officer, issued.credential.credentialId);
    const result = await engine.syncStatusList(async () => { throw new Error('down'); }, { retries: 1 });
    expect(result).toMatchObject({ ok: false, attempts: 2, degraded: true });
    expect(engine.verify(verifierActor, present(engine, issued).presentation).outcome).toBe(OUTCOMES.REFER_TO_COUNTER);
  });

  it('rejects malformed status lists and applies remote revocations', async () => {
    const { engine } = setup();
    const issued = issueFor(engine);
    const bad = await engine.syncStatusList(async () => ({ revokedIndexes: ['x'] }), { retries: 0 });
    expect(bad.ok).toBe(false);
    const good = await engine.syncStatusList(async () => ({ revokedIndexes: [issued.credential.statusIndex] }), { retries: 0 });
    expect(good.ok).toBe(true);
    expect(engine.verify(verifierActor, present(engine, issued).presentation).reasonCode).toBe(REASONS.REVOKED);
  });
});

describe('human review, counter alternative and appeals', () => {
  function failedReview(engine) {
    const issued = issueFor(engine);
    engine.revoke(officer, issued.credential.credentialId);
    return engine.verify(verifierActor, present(engine, issued).presentation);
  }

  it('queues failures for human review in stable order', () => {
    const { engine, clock } = setup();
    const a = failedReview(engine);
    clock.t += 1000;
    const wallet = createHolderWallet({ seed: 'synthetic-holder-seed-0020' });
    const issued2 = { wallet, ...engine.issue(officer, { issuerId: SYNTHETIC_ISSUER_KEYS[0].issuerId, keyId: SYNTHETIC_ISSUER_KEYS[0].keyId, holderAnchor: wallet.anchor, wardCode: 'W-02', zoneCode: 'Z-B', idempotencyKey: 'idem-20' }) };
    engine.revoke(officer, issued2.credential.credentialId);
    const b = engine.verify(verifierActor, present(engine, issued2).presentation);
    const queue = engine.listReviews(reviewer);
    expect(queue.map((r) => r.reviewId)).toEqual([a.reviewId, b.reviewId]);
    expect(() => engine.listReviews(clerk)).toThrow(/may not listReviews/);
  });

  it('lets a reviewer resolve once, logs an override and keeps only a note digest', () => {
    const { engine } = setup();
    const res = failedReview(engine);
    const resolved = engine.resolveReview(reviewer, res.reviewId, { resolution: 'corrected', note: 'phone 9999999999 mentioned' });
    expect(resolved.status).toBe('resolved');
    expect(resolved.note).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(engine.getAuditLog(auditor))).not.toContain('9999999999');
    expect(engine.resolveReview(reviewer2, res.reviewId, { resolution: 'dismissed' }).replayed).toBe(true);
    const log = engine.getAuditLog(auditor);
    expect(log.find((e) => e.type === 'review_resolved')).toMatchObject({ override: true, actorId: 'reviewer-1' });
  });

  it('validates review resolution input', () => {
    const { engine } = setup();
    const res = failedReview(engine);
    expect(() => engine.resolveReview(reviewer, res.reviewId, { resolution: 'deny' })).toThrow(/resolution/);
    expect(() => engine.resolveReview(reviewer, res.reviewId, { resolution: 'confirmed', note: 'x'.repeat(501) })).toThrow(/note/);
    expect(() => engine.resolveReview(reviewer, 'rev-none', { resolution: 'confirmed' })).toThrow(/unknown review/);
  });

  it('gives the counter route the same standing and closes the review', () => {
    const { engine } = setup();
    const res = failedReview(engine);
    const counter = engine.recordCounterVerification(clerk, { wardCode: 'W-01', reviewId: res.reviewId });
    expect(counter.outcome).toBe(OUTCOMES.VERIFIED_AT_COUNTER);
    expect(counter.disclosed).toEqual({ ward: 'W-01' });
    expect(counter.explanation).toMatch(/No document copy was kept/);
    expect(engine.listReviews(reviewer)).toHaveLength(0);
    expect(() => engine.recordCounterVerification(clerk, { wardCode: 'W-01', method: 'photocopy' })).toThrow(/unsupported/);
    expect(() => engine.recordCounterVerification(officer, { wardCode: 'W-01' })).toThrow(/may not counterVerify/);
  });

  it('supports appeals with separation of duties', () => {
    const { engine } = setup();
    const res = failedReview(engine);
    engine.resolveReview(reviewer, res.reviewId, { resolution: 'dismissed' });
    const appeal = engine.fileAppeal(applicant, res.reviewId, { message: 'please recheck my ward' });
    expect(appeal.status).toBe('open');
    expect(engine.fileAppeal(applicant, res.reviewId, {}).replayed).toBe(true);
    expect(() => engine.decideAppeal(reviewer, appeal.appealId, { decision: 'upheld' })).toThrow(/may not decideAppeal/);
    const decided = engine.decideAppeal(appealsOfficer, appeal.appealId, { decision: 'upheld' });
    expect(decided).toMatchObject({ status: 'decided', decision: 'upheld' });
    expect(engine.decideAppeal(appealsOfficer, appeal.appealId, { decision: 'rejected' }).replayed).toBe(true);
  });

  it('blocks the original reviewer from deciding the appeal in a dual-role setup', () => {
    const { engine } = setup();
    const res = failedReview(engine);
    const dual = { id: 'appeals-1', role: ROLES.APPEALS_OFFICER };
    // Same person resolved the review earlier under the reviewer role.
    engine.resolveReview({ id: 'appeals-1', role: ROLES.REVIEWER }, res.reviewId, { resolution: 'dismissed' });
    const appeal = engine.fileAppeal(applicant, res.reviewId, {});
    expect(() => engine.decideAppeal(dual, appeal.appealId, { decision: 'upheld' })).toThrow(/original reviewer/);
  });

  it('validates appeal input', () => {
    const { engine } = setup();
    const res = failedReview(engine);
    expect(() => engine.fileAppeal(applicant, 'rev-none', {})).toThrow(/unknown review/);
    expect(() => engine.fileAppeal(applicant, res.reviewId, { message: 'x'.repeat(501) })).toThrow(/message/);
    const appeal = engine.fileAppeal(applicant, res.reviewId, {});
    expect(() => engine.decideAppeal(appealsOfficer, appeal.appealId, { decision: 'maybe' })).toThrow(/decision/);
    expect(() => engine.decideAppeal(appealsOfficer, 'app-none', { decision: 'upheld' })).toThrow(/unknown appeal/);
  });

  it('caps the review queue without breaking the referral response', () => {
    const { engine } = setup({ policy: { maxReviews: 1 } });
    failedReview(engine);
    const second = engine.verify(verifierActor, { schemaVersion: 'x' });
    expect(second.outcome).toBe(OUTCOMES.REFER_TO_COUNTER);
    expect(engine.listReviews(reviewer)).toHaveLength(1);
    expect(engine.getAuditLog(auditor).some((e) => e.type === 'review_queue_full')).toBe(true);
  });
});

describe('audit, retention and erasure', () => {
  it('keeps a verifiable hash-chained audit trail and detects tampering', () => {
    const { engine } = setup();
    const issued = issueFor(engine);
    engine.verify(verifierActor, present(engine, issued).presentation);
    engine.revoke(officer, issued.credential.credentialId);
    const log = engine.getAuditLog(auditor);
    expect(log.length).toBeGreaterThanOrEqual(3);
    expect(engine.verifyAuditChain(log).ok).toBe(true);
    const tampered = log.map((e) => ({ ...e }));
    tampered[1].type = 'something_else';
    expect(engine.verifyAuditChain(tampered)).toEqual({ ok: false, brokenAtSeq: tampered[1].seq });
    expect(() => engine.getAuditLog(clerk)).toThrow(/may not readAudit/);
  });

  it('audit events and observer events contain no claim values, salts, secrets or anchors', () => {
    const { engine, events } = setup();
    const issued = issueFor(engine);
    engine.verify(verifierActor, present(engine, issued).presentation);
    const text = JSON.stringify([engine.getAuditLog(auditor), events]);
    expect(text).not.toContain(issued.holderPackage.salts.ward);
    expect(text).not.toContain(SYNTHETIC_ISSUER_KEYS[0].secret);
    expect(text).not.toContain(issued.credential.holderAnchor);
    expect(text).not.toContain('W-01');
    expect(text).not.toContain('Z-A');
  });

  it('survives a throwing observer', () => {
    const { engine } = setup({ onEvent: () => { throw new Error('boom'); } });
    expect(() => issueFor(engine)).not.toThrow();
  });

  it('purges expired credentials and old resolved reviews only after retention', () => {
    const { engine, clock } = setup();
    const issued = issueFor(engine, 'synthetic-holder-seed-0030', { validityDays: 1 });
    engine.revoke(officer, issued.credential.credentialId);
    const res = engine.verify(verifierActor, present(engine, issued).presentation);
    engine.resolveReview(reviewer, res.reviewId, { resolution: 'confirmed' });
    clock.t += 10 * DAY;
    expect(engine.purge(custodian)).toEqual({ credentialsRemoved: 0, reviewsRemoved: 0 });
    clock.t += 100 * DAY;
    expect(engine.purge(custodian)).toEqual({ credentialsRemoved: 1, reviewsRemoved: 1 });
    expect(engine.stats().credentials).toBe(0);
    expect(() => engine.purge(clerk)).toThrow(/may not purge/);
  });

  it('erases everything linked to a holder anchor and allows a clean re-issue', () => {
    const { engine } = setup();
    const issued = issueFor(engine);
    engine.revoke(officer, issued.credential.credentialId);
    engine.verify(verifierActor, present(engine, issued).presentation);
    expect(engine.eraseByAnchor(custodian, issued.credential.holderAnchor)).toEqual({ removed: 1 });
    expect(engine.stats()).toMatchObject({ credentials: 0, openReviews: 0 });
    expect(issueFor(engine).replayed).toBe(false);
    expect(() => engine.eraseByAnchor(custodian, 'not-hex')).toThrow(/64 character/);
  });
});

describe('holder wallet and explanations', () => {
  it('validates wallet inputs and exhausts cleanly', () => {
    expect(() => createHolderWallet({ seed: 'short' })).toThrow(/seed/);
    expect(() => createHolderWallet({ seed: 'long-enough-synthetic-seed', chainLength: 1 })).toThrow(/chainLength/);
    const w = createHolderWallet({ seed: 'long-enough-synthetic-seed', chainLength: 2 });
    w.nextReveal();
    w.nextReveal();
    expect(w.remaining()).toBe(0);
    expect(() => w.nextReveal()).toThrow(/used up/);
  });

  it('same seed gives the same anchor (deterministic) and different seeds differ', () => {
    expect(createHolderWallet({ seed: 'long-enough-synthetic-seed' }).anchor).toBe(createHolderWallet({ seed: 'long-enough-synthetic-seed' }).anchor);
    expect(createHolderWallet({ seed: 'long-enough-synthetic-seed' }).anchor).not.toBe(createHolderWallet({ seed: 'another-long-synthetic-seed' }).anchor);
  });

  it('buildPresentation rejects bad disclosure lists', () => {
    const { engine } = setup();
    const issued = issueFor(engine);
    const challenge = engine.createChallenge(verifierActor, { verifierId: 'svc-routing' });
    const args = { credential: issued.credential, holderPackage: issued.holderPackage, wallet: issued.wallet, challenge };
    expect(() => buildPresentation({ ...args, disclose: ['name'] })).toThrow(/disclose/);
    expect(() => buildPresentation({ ...args, disclose: 'ward' })).toThrow(/disclose/);
    expect(() => buildPresentation({ disclose: ['ward'] })).toThrow(/required/);
  });

  it('every reason has a plain-language explanation with a next step, no jargon codes or emojis', () => {
    for (const code of Object.values(REASONS)) {
      const text = explainOutcome(code);
      expect(text.length).toBeGreaterThan(30);
      expect(text).toMatch(/^[\x20-\x7E]+$/);
      if (code !== REASONS.OK) expect(text).toMatch(/counter|review|try again|wait/i);
    }
    expect(explainOutcome('nonsense')).toMatch(/service counter/);
  });
});

/**
 * Tests for the governance additions to the custody ledger (#2766): one block per item in the
 * maintainer's list on the issue. Everything runs on the existing ledger, hashing and bundle
 * service; all data is SYNTHETIC.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  CUSTODY_EVENT_TYPES,
  CUSTODY_STATUS,
  CONSENT_PURPOSES,
  CONSENT_SCOPES,
  CONSENT_STATUS,
  CUSTODY_ROLES,
  REVIEW_DECISIONS,
  APPEAL_OUTCOMES,
  DELETABLE_ARTIFACTS,
  SIGNATURE_STATUS,
  LEDGER_RELATIONS,
  CUSTODY_PERSISTENCE_MODES,
  CustodyPersistenceError,
  canRolePerform,
  clearCustodyLedgers,
  getCustodyLedger,
  recordCustodyEvent,
  verifyCustodyLedger,
  verifyCustodyGovernance,
  grantEvidenceConsent,
  withdrawEvidenceConsent,
  getConsentHistory,
  getActiveConsent,
  exportBundleForPurpose,
  exportBundleWithCustody,
  importBundleWithCustodyVerification,
  recordReviewDecision,
  recordReviewOverride,
  fileEvidenceAppeal,
  recordAppealOutcome,
  getReviewState,
  recordEvidenceCorrection,
  getEntryVersionHistory,
  getEffectiveEntries,
  applySelectiveRedaction,
  createTrustedSignerRegistry,
  rotateTrustedSigningKey,
  revokeTrustedSigningKey,
  verifyCustodyEventSignature,
  verifyCustodyLedgerSignatures,
  getCustodyPersistenceStatus,
  createCustodyLedgerBackup,
  restoreCustodyLedgerFromBackup,
  compareCustodyLedgers,
  getCustodyLedgerForActor,
  deleteEvidenceArtifact,
  deleteBundleWithCustodyRecord,
  getCustodyDeletionRecords,
  verifyDeletionTombstone,
  evaluateRetention,
  applyRetentionPolicy,
  verifyBundleWithServerFallback,
  recordManualCustodyEntry,
  detectForbiddenPII,
} from './evidenceCustodyLedgerExtension.js';
import { createNewBundle, addEvidenceEntry, getBundle, verifyExistingBundle } from './verifiableEvidenceBundleService.js';
import { clearAllEvidenceData, getAttachmentFile, getAuditVerifications } from './verifiableEvidenceBundleStorage.js';
import {
  EVIDENCE_SOURCE_TYPES,
  PROVENANCE_TIERS,
  IDENTITY_AND_AUTHENTICITY_NOTICE,
  generateCustodySigningKeyPair,
} from '../data/verifiableEvidenceBundleContract.js';

const OWNER = 'citizen-syn-1';

async function setupBundle({ owner = OWNER, withFile = true } = {}) {
  const bundle = createNewBundle({ id: 'GRV-SYN-2766', title: 'Synthetic streetlight complaint' }, owner);
  const { addedEntry } = await addEvidenceEntry(
    bundle.bundleId,
    {
      title: 'Pole photo',
      source: EVIDENCE_SOURCE_TYPES.CITIZEN_PHOTO,
      provenanceTier: PROVENANCE_TIERS.CITIZEN_ASSERTION,
      userAnnotation: 'Light off near the ward office',
    },
    owner,
    withFile ? 'synthetic-photo-bytes' : null
  );
  await recordCustodyEvent({
    bundleId: bundle.bundleId,
    entryId: addedEntry.entryId,
    eventType: CUSTODY_EVENT_TYPES.CAPTURED,
    actorId: owner,
    rationale: 'Captured pole photo',
    originalHash: addedEntry.entryHash,
    resultingHash: addedEntry.entryHash,
  });
  return { bundleId: bundle.bundleId, entry: addedEntry };
}

const consentFor = (bundleId, extra = {}) =>
  grantEvidenceConsent({ bundleId, ownerId: OWNER, purpose: CONSENT_PURPOSES.REVIEWER_VERIFICATION, ...extra });

const review = (bundleId, entryId, extra) =>
  recordReviewDecision({ bundleId, entryId, scopeUserId: OWNER, reviewerId: 'reviewer-a', ...extra });

const verifyAll = async (bundleId) => {
  const ledger = getCustodyLedger(bundleId);
  const bundle = getBundle(bundleId, OWNER);
  return { chain: await verifyCustodyLedger(bundle, ledger), governance: verifyCustodyGovernance(bundle, ledger) };
};

beforeEach(() => {
  clearAllEvidenceData();
  clearCustodyLedgers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('1. consent lifecycle: versioned records with withdrawal history', () => {
  it('records purpose, scope, time, actor and version, supersedes on re-grant and keeps withdrawal history', async () => {
    const { bundleId } = await setupBundle();
    const first = await consentFor(bundleId);
    expect(first.consent).toMatchObject({
      purpose: CONSENT_PURPOSES.REVIEWER_VERIFICATION,
      scope: [CONSENT_SCOPES.MANIFEST_AND_CUSTODY],
      consentVersion: 1,
      status: CONSENT_STATUS.ACTIVE,
      grantedBy: OWNER,
      policyVersion: expect.any(String),
    });
    expect(Date.parse(first.consent.grantedAt)).not.toBeNaN();

    const second = await consentFor(bundleId, { scope: [CONSENT_SCOPES.MANIFEST_AND_CUSTODY, CONSENT_SCOPES.ATTACHMENT_FILES] });
    expect(second.consent.consentVersion).toBe(2);
    expect(second.consent.supersedesConsentId).toBe(first.consent.consentId);

    await withdrawEvidenceConsent({ bundleId, ownerId: OWNER, purpose: CONSENT_PURPOSES.REVIEWER_VERIFICATION, reason: 'No longer want a review' });

    const history = getConsentHistory(getCustodyLedger(bundleId), { purpose: CONSENT_PURPOSES.REVIEWER_VERIFICATION });
    expect(history.map((r) => [r.consentVersion, r.status])).toEqual([
      [1, CONSENT_STATUS.SUPERSEDED],
      [2, CONSENT_STATUS.WITHDRAWN],
    ]);
    expect(history[1]).toMatchObject({ withdrawnBy: OWNER, withdrawalReason: 'No longer want a review' });
    expect(getActiveConsent(getCustodyLedger(bundleId), CONSENT_PURPOSES.REVIEWER_VERIFICATION)).toBeNull();

    const { chain, governance } = await verifyAll(bundleId);
    expect(chain.status).toBe(CUSTODY_STATUS.VERIFIED);
    expect(governance.isValid).toBe(true);
    expect(getCustodyLedger(bundleId).map((e) => e.eventType)).toEqual([
      'CAPTURED',
      'CONSENT_GRANTED',
      'CONSENT_GRANTED',
      'CONSENT_WITHDRAWN',
    ]);
  });

  it('refuses bad purposes and scopes, withdrawal without consent, other people and personal data', async () => {
    const { bundleId } = await setupBundle();
    await expect(grantEvidenceConsent({ bundleId, ownerId: OWNER, purpose: 'MARKETING' })).rejects.toMatchObject({ code: 'INVALID_PURPOSE' });
    await expect(consentFor(bundleId, { scope: [CONSENT_SCOPES.ATTACHMENT_FILES] })).rejects.toMatchObject({ code: 'INVALID_SCOPE' });
    await expect(
      withdrawEvidenceConsent({ bundleId, ownerId: OWNER, purpose: CONSENT_PURPOSES.REVIEWER_VERIFICATION })
    ).rejects.toMatchObject({ code: 'NO_ACTIVE_CONSENT' });
    await expect(
      grantEvidenceConsent({ bundleId, ownerId: 'someone-else', scopeUserId: OWNER, purpose: CONSENT_PURPOSES.REVIEWER_VERIFICATION })
    ).rejects.toThrow(/only the person who owns the evidence/i);
    await expect(consentFor(bundleId, { rationale: 'Call me on 9876543210' })).rejects.toThrow(/forbidden personal data/);
    expect(getCustodyLedger(bundleId)).toHaveLength(1);
  });

  it('treats an expired consent as inactive', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T10:00:00.000Z'));
    const { bundleId, entry } = await setupBundle();
    await consentFor(bundleId, { expiresAt: '2026-12-31T00:00:00.000Z' });
    vi.setSystemTime(new Date('2027-01-02T10:00:00.000Z'));
    const [record] = getConsentHistory(getCustodyLedger(bundleId));
    expect(record.status).toBe(CONSENT_STATUS.EXPIRED);
    await expect(review(bundleId, entry.entryId, { decision: REVIEW_DECISIONS.APPROVED })).rejects.toThrow(/no active consent/i);
  });

  it('limits exports to the consented purpose and scope and records both in the custody event', async () => {
    const { bundleId, entry } = await setupBundle();
    await expect(
      exportBundleForPurpose({ bundleId, ownerId: OWNER, purpose: CONSENT_PURPOSES.AUTHORITY_SUBMISSION })
    ).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' });

    await grantEvidenceConsent({ bundleId, ownerId: OWNER, purpose: CONSENT_PURPOSES.AUTHORITY_SUBMISSION });
    const withoutFiles = await exportBundleForPurpose({ bundleId, ownerId: OWNER, purpose: CONSENT_PURPOSES.AUTHORITY_SUBMISSION });
    expect(withoutFiles.includeFiles).toBe(false);
    expect(JSON.parse(withoutFiles.jsonString).enclosedFiles).toEqual({});
    const exported = getCustodyLedger(bundleId).at(-1);
    expect(exported.eventType).toBe(CUSTODY_EVENT_TYPES.EXPORTED);
    expect(exported.metadata).toMatchObject({ includeFiles: false, purpose: CONSENT_PURPOSES.AUTHORITY_SUBMISSION, consentVersion: 1 });

    await grantEvidenceConsent({
      bundleId,
      ownerId: OWNER,
      purpose: CONSENT_PURPOSES.AUTHORITY_SUBMISSION,
      scope: [CONSENT_SCOPES.MANIFEST_AND_CUSTODY, CONSENT_SCOPES.ATTACHMENT_FILES],
    });
    const withFiles = await exportBundleForPurpose({ bundleId, ownerId: OWNER, purpose: CONSENT_PURPOSES.AUTHORITY_SUBMISSION });
    expect(Object.keys(JSON.parse(withFiles.jsonString).enclosedFiles)).toEqual([entry.entryId]);
    expect(JSON.parse(withFiles.jsonString).identityNotice).toBe(IDENTITY_AND_AUTHENTICITY_NOTICE);
  });
});

describe('2. human review decisions, overrides and appeal outcomes as custody events', () => {
  it('records a rejection, an appeal and a reversal, and keeps the full decision history', async () => {
    const { bundleId, entry } = await setupBundle();
    await consentFor(bundleId);
    const rejection = await review(bundleId, entry.entryId, {
      decision: REVIEW_DECISIONS.REJECTED,
      reason: 'Photo does not show the pole number',
    });
    expect(rejection.metadata.governance).toMatchObject({ actorRole: CUSTODY_ROLES.REVIEWER, decidedBy: 'HUMAN' });

    await fileEvidenceAppeal({ bundleId, entryId: entry.entryId, appellantId: OWNER, reason: 'Pole number is in the second photo' });
    let state = getReviewState(getBundle(bundleId, OWNER), getCustodyLedger(bundleId), entry.entryId);
    expect(state.status).toBe(REVIEW_DECISIONS.REJECTED);
    expect(state.appeal.status).toBe('PENDING');

    await recordAppealOutcome({
      bundleId,
      entryId: entry.entryId,
      scopeUserId: OWNER,
      officerId: 'appeal-officer-c',
      outcome: APPEAL_OUTCOMES.DECISION_REVERSED,
      reason: 'Second photo shows the pole number clearly',
    });
    state = getReviewState(getBundle(bundleId, OWNER), getCustodyLedger(bundleId), entry.entryId);
    expect(state.status).toBe(REVIEW_DECISIONS.APPROVED);
    expect(state.decidedBy).toBe('appeal-officer-c');
    expect(state.appeal).toMatchObject({ status: 'DECIDED', outcome: APPEAL_OUTCOMES.DECISION_REVERSED });
    expect(state.history.map((h) => h.eventType)).toEqual(['REVIEW_DECISION', 'APPEAL_FILED', 'APPEAL_DECISION']);

    const { chain, governance } = await verifyAll(bundleId);
    expect(chain.isValid).toBe(true);
    expect(governance.isValid).toBe(true);
    expect(governance.unsignedDecisionCount).toBe(2);
    expect(governance.warnings.join(' ')).toMatch(/not signed/);
  });

  it('lets a different supervisor override a decision, with a reason, keeping the overridden one', async () => {
    const { bundleId, entry } = await setupBundle();
    await consentFor(bundleId);
    const approval = await review(bundleId, entry.entryId, { decision: REVIEW_DECISIONS.APPROVED });
    await expect(
      recordReviewOverride({ bundleId, entryId: entry.entryId, scopeUserId: OWNER, supervisorId: 'supervisor-b', decision: REVIEW_DECISIONS.REJECTED })
    ).rejects.toThrow(/needs a reason/);
    const override = await recordReviewOverride({
      bundleId,
      entryId: entry.entryId,
      scopeUserId: OWNER,
      supervisorId: 'supervisor-b',
      decision: REVIEW_DECISIONS.REJECTED,
      reason: 'Photo is from a different ward',
    });
    expect(override.metadata.governance.review.overridesEventHash).toBe(approval.custodyEventHash);
    const state = getReviewState(getBundle(bundleId, OWNER), getCustodyLedger(bundleId), entry.entryId);
    expect(state).toMatchObject({ status: REVIEW_DECISIONS.REJECTED, decidedBy: 'supervisor-b', decidedByRole: CUSTODY_ROLES.SUPERVISOR });
    expect(state.history.map((h) => h.decision)).toEqual([REVIEW_DECISIONS.APPROVED, REVIEW_DECISIONS.REJECTED]);
  });

  it('refuses self-review, system ids, missing consent or reason, double decisions and role misuse', async () => {
    const { bundleId, entry } = await setupBundle();
    await expect(review(bundleId, entry.entryId, { decision: REVIEW_DECISIONS.APPROVED })).rejects.toThrow(/no active consent/i);
    await consentFor(bundleId);
    await expect(review(bundleId, entry.entryId, { reviewerId: OWNER, decision: REVIEW_DECISIONS.APPROVED })).rejects.toThrow(
      /cannot review it/
    );
    await expect(review(bundleId, entry.entryId, { reviewerId: 'system', decision: REVIEW_DECISIONS.APPROVED })).rejects.toThrow(
      /name the person/
    );
    await expect(review(bundleId, entry.entryId, { reviewerId: 'Asha Rao', decision: REVIEW_DECISIONS.APPROVED })).rejects.toMatchObject({
      code: 'INVALID_ACTOR',
    });
    await expect(review(bundleId, entry.entryId, { decision: REVIEW_DECISIONS.REJECTED })).rejects.toThrow(/needs a reason/);
    await expect(
      review(bundleId, entry.entryId, { decision: REVIEW_DECISIONS.APPROVED, reviewerRole: CUSTODY_ROLES.APPEAL_OFFICER })
    ).rejects.toThrow(/may not record REVIEW_DECISION/);

    await review(bundleId, entry.entryId, { decision: REVIEW_DECISIONS.APPROVED });
    await expect(review(bundleId, entry.entryId, { reviewerId: 'reviewer-z', decision: REVIEW_DECISIONS.REJECTED, reason: 'Second look' })).rejects.toThrow(
      /already has a decision/
    );
    await expect(
      recordReviewOverride({ bundleId, entryId: entry.entryId, scopeUserId: OWNER, supervisorId: 'reviewer-a', decision: REVIEW_DECISIONS.REJECTED, reason: 'Changed my mind' })
    ).rejects.toThrow(/own decision/);
    await expect(fileEvidenceAppeal({ bundleId, entryId: entry.entryId, appellantId: OWNER, reason: 'Appeal an approval' })).rejects.toThrow(
      /only a rejection or a correction request/i
    );
  });

  it('keeps appeal decisions independent and allows one appeal per decision', async () => {
    const { bundleId, entry } = await setupBundle();
    await consentFor(bundleId);
    await review(bundleId, entry.entryId, { decision: REVIEW_DECISIONS.REJECTED, reason: 'Blurred photo' });
    await expect(
      fileEvidenceAppeal({ bundleId, entryId: entry.entryId, appellantId: 'neighbour-x', scopeUserId: OWNER, reason: 'I disagree' })
    ).rejects.toThrow(/only the person who owns the evidence can appeal/i);
    await fileEvidenceAppeal({ bundleId, entryId: entry.entryId, appellantId: OWNER, reason: 'The photo is readable' });

    const outcome = (officerId) =>
      recordAppealOutcome({ bundleId, entryId: entry.entryId, scopeUserId: OWNER, officerId, outcome: APPEAL_OUTCOMES.DECISION_CONFIRMED, reason: 'Still blurred' });
    await expect(outcome('reviewer-a')).rejects.toThrow(/took the appealed decision/);
    await expect(outcome(OWNER)).rejects.toThrow(/appellant cannot decide/);
    await outcome('appeal-officer-c');

    expect(getReviewState(getBundle(bundleId, OWNER), getCustodyLedger(bundleId), entry.entryId).status).toBe(REVIEW_DECISIONS.REJECTED);
    await expect(fileEvidenceAppeal({ bundleId, entryId: entry.entryId, appellantId: OWNER, reason: 'Trying again' })).rejects.toThrow(
      /already appealed/
    );
  });

  it('flags rule breaks written straight into the ledger even though the hash chain is intact', async () => {
    const { bundleId, entry } = await setupBundle();
    await recordCustodyEvent({
      bundleId,
      entryId: entry.entryId,
      eventType: CUSTODY_EVENT_TYPES.REVIEW_DECISION,
      actorId: OWNER,
      rationale: 'Approving my own evidence',
      originalHash: entry.entryHash,
      resultingHash: entry.entryHash,
      metadata: {
        governance: { schemaVersion: '1.0.0', actorRole: CUSTODY_ROLES.REVIEWER, decidedBy: 'MODEL', review: { decision: REVIEW_DECISIONS.APPROVED, purpose: CONSENT_PURPOSES.REVIEWER_VERIFICATION } },
      },
    });
    const { chain, governance } = await verifyAll(bundleId);
    expect(chain.isValid).toBe(true);
    expect(governance.isValid).toBe(false);
    const problems = governance.errors.join(' ');
    expect(problems).toMatch(/cannot review it/);
    expect(problems).toMatch(/decidedBy must be HUMAN/);
    expect(problems).toMatch(/no active consent/);
  });
});

describe('3. corrections and supersession that preserve earlier evidence', () => {
  it('appends a corrected version, keeps the original untouched and credits the reviewer who asked', async () => {
    const { bundleId, entry } = await setupBundle();
    await consentFor(bundleId);
    const request = await review(bundleId, entry.entryId, {
      decision: REVIEW_DECISIONS.CORRECTION_REQUESTED,
      reason: 'Add the pole number to the note',
    });

    const { custodyEvent, correctedEntry } = await recordEvidenceCorrection({
      bundleId,
      originalEntryId: entry.entryId,
      actorId: OWNER,
      correction: { userAnnotation: 'Light off near the ward office, pole SL-14' },
      reason: 'Added the pole number as asked',
      reviewEventHash: request.custodyEventHash,
    });

    const bundle = getBundle(bundleId, OWNER);
    const original = bundle.entries.find((e) => e.entryId === entry.entryId);
    expect(original.entryHash).toBe(entry.entryHash);
    expect(original.attachment.sha256).toBe(entry.attachment.sha256);
    expect(original.userAnnotation).toBe('Light off near the ward office');
    expect(correctedEntry.metadata).toMatchObject({ correctionOf: entry.entryId, correctionVersion: 2, attachmentCarriedFrom: entry.entryId });
    expect(correctedEntry.attachment.sha256).toBe(entry.attachment.sha256);
    expect(custodyEvent).toMatchObject({ eventType: 'SUPERSEDED', originalHash: entry.entryHash, resultingHash: correctedEntry.entryHash });
    expect(custodyEvent.metadata.governance.correction.requestedBy).toEqual({ actorId: 'reviewer-a', actorRole: CUSTODY_ROLES.REVIEWER });

    const history = getEntryVersionHistory(bundle, getCustodyLedger(bundleId), correctedEntry.entryId);
    expect(history.versions.map((v) => [v.version, v.entryId, v.isCurrent])).toEqual([
      [1, entry.entryId, false],
      [2, correctedEntry.entryId, true],
    ]);
    expect(history.versions[0]).toMatchObject({ correctionReason: 'Added the pole number as asked', correctedBy: OWNER });
    expect(getEffectiveEntries(bundle, getCustodyLedger(bundleId)).map((e) => e.entryId)).toEqual([correctedEntry.entryId]);

    expect((await verifyExistingBundle(bundleId, OWNER)).isValid).toBe(true);
    const { chain, governance } = await verifyAll(bundleId);
    expect(chain.isValid).toBe(true);
    expect(governance.isValid).toBe(true);
    await expect(review(bundleId, entry.entryId, { reviewerId: 'reviewer-z', decision: REVIEW_DECISIONS.APPROVED })).rejects.toThrow(
      /review the corrected entry/
    );
  });

  it('refuses forks, missing reasons and wrong review links without appending an entry', async () => {
    const { bundleId, entry } = await setupBundle();
    const first = await recordEvidenceCorrection({ bundleId, originalEntryId: entry.entryId, actorId: OWNER, correction: { title: 'Pole photo (night)' }, reason: 'Clarified the time' });
    const count = () => getBundle(bundleId, OWNER).entries.length;
    expect(count()).toBe(2);

    await expect(
      recordEvidenceCorrection({ bundleId, originalEntryId: entry.entryId, actorId: OWNER, correction: { title: 'Fork' }, reason: 'Second branch' })
    ).rejects.toThrow(/already corrected/);
    await expect(
      recordEvidenceCorrection({ bundleId, originalEntryId: first.correctedEntry.entryId, actorId: OWNER, correction: { title: 'x' }, reason: '' })
    ).rejects.toThrow(/needs a reason/);
    await expect(
      recordEvidenceCorrection({ bundleId, originalEntryId: first.correctedEntry.entryId, actorId: OWNER, correction: { title: 'x' }, reason: 'Phone 9876543210' })
    ).rejects.toMatchObject({ code: 'PERSONAL_DATA_REJECTED' });
    await expect(
      recordEvidenceCorrection({
        bundleId,
        originalEntryId: first.correctedEntry.entryId,
        actorId: OWNER,
        correction: { title: 'x' },
        reason: 'Linked to nothing',
        reviewEventHash: 'f'.repeat(64),
      })
    ).rejects.toThrow(/not a correction request/);
    expect(count()).toBe(2);

    const second = await recordEvidenceCorrection({
      bundleId,
      originalEntryId: first.correctedEntry.entryId,
      actorId: OWNER,
      correction: { title: 'Pole photo (night, pole SL-14)' },
      reason: 'Added the pole number',
    });
    expect(getEntryVersionHistory(getBundle(bundleId, OWNER), getCustodyLedger(bundleId), entry.entryId).currentEntryId).toBe(
      second.correctedEntry.entryId
    );
  });
});

describe('4. signatures and key governance', () => {
  async function signedSetup() {
    const { bundleId, entry } = await setupBundle();
    await consentFor(bundleId);
    const keyV1 = await generateCustodySigningKeyPair();
    const registry = createTrustedSignerRegistry([
      {
        keyId: 'reviewer-a-key',
        keyVersion: 1,
        actorId: 'reviewer-a',
        roles: [CUSTODY_ROLES.REVIEWER],
        publicKeyJwk: keyV1.publicKeyJwk,
        validFrom: '2020-01-01T00:00:00.000Z',
      },
    ]);
    return { bundleId, entry, keyV1, registry };
  }

  it('verifies a signed decision against a trusted key without changing the hash chain', async () => {
    const { bundleId, entry, keyV1, registry } = await signedSetup();
    const signed = await review(bundleId, entry.entryId, {
      decision: REVIEW_DECISIONS.APPROVED,
      signer: { keyId: 'reviewer-a-key', keyVersion: 1, privateKey: keyV1.privateKey },
    });
    expect(signed.signature).toMatchObject({ algorithm: 'ECDSA_P256_SHA256', keyId: 'reviewer-a-key', keyVersion: 1, signedDigest: signed.custodyEventHash });

    const ledger = getCustodyLedger(bundleId);
    const result = await verifyCustodyLedger(getBundle(bundleId, OWNER), ledger, { trustedSigners: registry, includeGovernance: true });
    expect(result.isValid).toBe(true);
    expect(result.signatureVerification).toMatchObject({ isValid: true, trustedCount: 1, unsignedCount: 2 });
    expect(result.governance.unsignedDecisionCount).toBe(0);
    expect(result.identityNotice).toMatch(/does not show who recorded it/);
    expect(IDENTITY_AND_AUTHENTICITY_NOTICE).toMatch(/not proof of legal identity or of the facts/);

    const strict = await verifyCustodyLedgerSignatures(ledger, registry, { requireSignedEventTypes: [CUSTODY_EVENT_TYPES.CONSENT_GRANTED] });
    expect(strict.isValid).toBe(false);
  });

  it('rejects forged, moved, unknown, mismatched and wrong-role signatures', async () => {
    const { bundleId, entry, keyV1, registry } = await signedSetup();
    const signer = { keyId: 'reviewer-a-key', keyVersion: 1, privateKey: keyV1.privateKey };
    const event = await review(bundleId, entry.entryId, { decision: REVIEW_DECISIONS.APPROVED, signer });
    const consentEvent = getCustodyLedger(bundleId)[1];

    const flip = event.signature.value.startsWith('A') ? 'B' : 'A';
    const forged = { ...event, signature: { ...event.signature, value: flip + event.signature.value.slice(1) } };
    expect((await verifyCustodyEventSignature(forged, registry)).status).toBe(SIGNATURE_STATUS.INVALID_SIGNATURE);
    expect((await verifyCustodyEventSignature({ ...consentEvent, signature: event.signature }, registry)).status).toBe(
      SIGNATURE_STATUS.DIGEST_MISMATCH
    );
    expect((await verifyCustodyEventSignature(event, createTrustedSignerRegistry([]))).status).toBe(SIGNATURE_STATUS.UNKNOWN_KEY);

    const otherActor = createTrustedSignerRegistry([{ ...registry.keys[0], actorId: 'reviewer-q' }]);
    expect((await verifyCustodyEventSignature(event, otherActor)).status).toBe(SIGNATURE_STATUS.SIGNER_MISMATCH);
    const otherRole = createTrustedSignerRegistry([{ ...registry.keys[0], roles: [CUSTODY_ROLES.AUDITOR] }]);
    expect((await verifyCustodyEventSignature(event, otherRole)).status).toBe(SIGNATURE_STATUS.ROLE_NOT_ALLOWED);
    expect((await verifyCustodyEventSignature(consentEvent, registry)).status).toBe(SIGNATURE_STATUS.UNSIGNED);
  });

  it('rotates and revokes keys with versioned registries', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T10:00:00.000Z'));
    const { bundleId, entry, keyV1, registry } = await signedSetup();
    const before = await review(bundleId, entry.entryId, {
      decision: REVIEW_DECISIONS.CORRECTION_REQUESTED,
      reason: 'Add the pole number',
      signer: { keyId: 'reviewer-a-key', keyVersion: 1, privateKey: keyV1.privateKey },
    });

    const keyV2 = await generateCustodySigningKeyPair();
    const rotated = rotateTrustedSigningKey(registry, { keyId: 'reviewer-a-key', publicKeyJwk: keyV2.publicKeyJwk, rotatedAt: '2026-12-05T00:00:00.000Z' });
    expect(rotated.registryVersion).toBe(2);
    expect(rotated.keys.map((k) => [k.keyVersion, k.status])).toEqual([
      [1, 'ROTATED'],
      [2, 'ACTIVE'],
    ]);
    expect((await verifyCustodyEventSignature(before, rotated)).status).toBe(SIGNATURE_STATUS.TRUSTED);

    vi.setSystemTime(new Date('2026-12-06T10:00:00.000Z'));
    const { correctedEntry } = await recordEvidenceCorrection({ bundleId, originalEntryId: entry.entryId, actorId: OWNER, correction: { title: 'Pole SL-14' }, reason: 'Added pole number' });
    const staleKey = await review(bundleId, correctedEntry.entryId, {
      decision: REVIEW_DECISIONS.APPROVED,
      signer: { keyId: 'reviewer-a-key', keyVersion: 1, privateKey: keyV1.privateKey },
    });
    expect((await verifyCustodyEventSignature(staleKey, rotated)).status).toBe(SIGNATURE_STATUS.KEY_NOT_VALID_AT_EVENT_TIME);

    const revoked = revokeTrustedSigningKey(rotated, { keyId: 'reviewer-a-key', keyVersion: 1, reason: 'Laptop lost' });
    expect(revoked.registryVersion).toBe(3);
    expect((await verifyCustodyEventSignature(before, revoked)).status).toBe(SIGNATURE_STATUS.REVOKED_KEY);
  });

  it('refuses private keys and duplicate key versions in a trusted list', async () => {
    const pair = await generateCustodySigningKeyPair();
    const key = { keyId: 'k-1', keyVersion: 1, actorId: 'reviewer-a', roles: ['REVIEWER'], validFrom: '2026-01-01T00:00:00Z' };
    expect(() => createTrustedSignerRegistry([{ ...key, publicKeyJwk: { ...pair.publicKeyJwk, d: 'secret' } }])).toThrow(/private key/);
    expect(() => createTrustedSignerRegistry([{ ...key, publicKeyJwk: pair.publicKeyJwk }, { ...key, publicKeyJwk: pair.publicKeyJwk }])).toThrow(/twice/);
  });
});

describe('5. durable storage, degraded mode and recovery', () => {
  function memoryStorage({ failWritesFor = null } = {}) {
    const data = new Map();
    return {
      getItem: (k) => (data.has(k) ? data.get(k) : null),
      setItem: (k, v) => {
        if (failWritesFor && k === failWritesFor) throw new Error('QuotaExceededError');
        data.set(k, String(v));
      },
      removeItem: (k) => data.delete(k),
    };
  }

  it('reports durable and degraded storage modes', () => {
    expect(getCustodyPersistenceStatus(memoryStorage())).toMatchObject({ mode: CUSTODY_PERSISTENCE_MODES.CUSTOM_STORAGE, durable: true });
    const broken = { getItem: () => null, setItem: () => { throw new Error('blocked'); }, removeItem: () => {} };
    expect(getCustodyPersistenceStatus(broken)).toMatchObject({ mode: CUSTODY_PERSISTENCE_MODES.MEMORY_ONLY, durable: false });
  });

  it('fails loudly instead of silently losing an event when storage refuses the write', async () => {
    const storage = memoryStorage({ failWritesFor: 'civic_evidence_custody_ledgers_v1' });
    await expect(
      recordCustodyEvent({ bundleId: 'VEB-SYN-1', eventType: CUSTODY_EVENT_TYPES.ANNOTATED, rationale: 'Note', customStorage: storage })
    ).rejects.toBeInstanceOf(CustodyPersistenceError);
  });

  it('does not lose events when two are recorded at the same time', async () => {
    const { bundleId } = await setupBundle();
    await Promise.all([
      recordCustodyEvent({ bundleId, eventType: CUSTODY_EVENT_TYPES.ANNOTATED, actorId: OWNER, rationale: 'First note' }),
      recordCustodyEvent({ bundleId, eventType: CUSTODY_EVENT_TYPES.ANNOTATED, actorId: OWNER, rationale: 'Second note' }),
    ]);
    const ledger = getCustodyLedger(bundleId);
    expect(ledger.map((e) => e.sequence)).toEqual([1, 2, 3]);
    expect((await verifyCustodyLedger(getBundle(bundleId, OWNER), ledger)).isValid).toBe(true);
  });

  it('restores a verified backup and refuses tampered, newer-local and forked cases', async () => {
    const { bundleId } = await setupBundle();
    await consentFor(bundleId);
    const { jsonString, backup } = createCustodyLedgerBackup(bundleId);
    expect(backup).toMatchObject({ eventCount: 2, headHash: getCustodyLedger(bundleId)[1].custodyEventHash });

    clearCustodyLedgers();
    const restored = await restoreCustodyLedgerFromBackup(jsonString, { actorId: OWNER });
    expect(restored).toMatchObject({ restored: true, comparison: { relation: LEDGER_RELATIONS.LOCAL_EMPTY } });
    expect(getCustodyLedger(bundleId).map((e) => e.eventType)).toEqual(['CAPTURED', 'CONSENT_GRANTED', 'VERIFIED']);

    expect(await restoreCustodyLedgerFromBackup(jsonString, { actorId: OWNER })).toMatchObject({ restored: false, reason: 'LOCAL_IS_NEWER' });

    const tampered = JSON.parse(jsonString);
    tampered.ledger[1].rationale = 'Changed after backup';
    expect(await restoreCustodyLedgerFromBackup(JSON.stringify(tampered), { actorId: OWNER })).toMatchObject({
      restored: false,
      reason: 'BACKUP_FAILED_VERIFICATION',
    });

    const forkLocal = getCustodyLedger(bundleId).slice(0, 2);
    const forkIncoming = [...forkLocal.slice(0, 1), { ...forkLocal[1], custodyEventHash: 'a'.repeat(64) }];
    expect(compareCustodyLedgers(forkLocal, forkIncoming)).toMatchObject({ relation: LEDGER_RELATIONS.FORKED, forkAtSequence: 2 });
  });

  it('can refuse an import that would drop newer local custody events', async () => {
    const { bundleId } = await setupBundle();
    const exported = await exportBundleWithCustody(bundleId, OWNER, true);
    await recordCustodyEvent({ bundleId, eventType: CUSTODY_EVENT_TYPES.ANNOTATED, actorId: OWNER, rationale: 'Added after export' });

    const refused = await importBundleWithCustodyVerification(exported.jsonString, OWNER, null, { rejectLedgerConflicts: true });
    expect(refused).toMatchObject({ success: false, reason: 'LEDGER_CONFLICT', ledgerComparison: { relation: LEDGER_RELATIONS.LOCAL_IS_NEWER } });
    expect(getCustodyLedger(bundleId)).toHaveLength(3);

    const legacy = await importBundleWithCustodyVerification(exported.jsonString, OWNER);
    expect(legacy.success).toBe(true);
    expect(legacy.ledgerComparison.relation).toBe(LEDGER_RELATIONS.LOCAL_IS_NEWER);
  });
});

describe('6. role-based access, purpose limitation, retention and auditable deletion', () => {
  it('has a role permission matrix and keeps ledgers to the bundle owner on this device', async () => {
    expect(canRolePerform(CUSTODY_ROLES.OWNER, CUSTODY_EVENT_TYPES.CONSENT_GRANTED)).toBe(true);
    expect(canRolePerform(CUSTODY_ROLES.REVIEWER, CUSTODY_EVENT_TYPES.REVIEW_OVERRIDE)).toBe(false);
    expect(canRolePerform(CUSTODY_ROLES.SUPERVISOR, CUSTODY_EVENT_TYPES.REVIEW_OVERRIDE)).toBe(true);
    expect(canRolePerform(CUSTODY_ROLES.APPEAL_OFFICER, CUSTODY_EVENT_TYPES.APPEAL_DECISION)).toBe(true);
    expect(canRolePerform(CUSTODY_ROLES.AUDITOR, CUSTODY_EVENT_TYPES.DELETED)).toBe(false);

    const { bundleId } = await setupBundle();
    expect(getCustodyLedgerForActor(bundleId, OWNER)).toHaveLength(1);
    expect(() => getCustodyLedgerForActor(bundleId, 'someone-else')).toThrow(/not stored for this user/);
  });

  it('deletes attachment bytes and redacted views with a DELETED event and keeps the bundle verifiable', async () => {
    const { bundleId, entry } = await setupBundle();
    await expect(
      deleteEvidenceArtifact({ bundleId, entryId: entry.entryId, artifact: DELETABLE_ARTIFACTS.ATTACHMENT_FILE, actorId: OWNER, reason: '' })
    ).rejects.toThrow(/needs a reason/);
    expect(getAttachmentFile(entry.entryId)).toBe('synthetic-photo-bytes');

    const { custodyEvent } = await deleteEvidenceArtifact({
      bundleId,
      entryId: entry.entryId,
      artifact: DELETABLE_ARTIFACTS.ATTACHMENT_FILE,
      actorId: OWNER,
      reason: 'Complaint resolved, photo no longer needed',
    });
    expect(custodyEvent).toMatchObject({ eventType: 'DELETED', originalHash: entry.entryHash, resultingHash: entry.attachment.sha256 });
    expect(getAttachmentFile(entry.entryId)).toBeNull();
    expect(getBundle(bundleId, OWNER).entries[0].attachment.sha256).toBe(entry.attachment.sha256);
    expect((await verifyExistingBundle(bundleId, OWNER)).isValid).toBe(true);
    await expect(
      deleteEvidenceArtifact({ bundleId, entryId: entry.entryId, artifact: DELETABLE_ARTIFACTS.ATTACHMENT_FILE, actorId: OWNER, reason: 'Again' })
    ).rejects.toMatchObject({ code: 'NOTHING_TO_DELETE' });

    await applySelectiveRedaction({ bundleId, entryId: entry.entryId, redactFields: ['userAnnotation'], actorId: OWNER });
    await deleteEvidenceArtifact({ bundleId, entryId: entry.entryId, artifact: DELETABLE_ARTIFACTS.REDACTED_VIEW, actorId: OWNER, reason: 'Shared copy withdrawn' });
    expect(getBundle(bundleId, OWNER).redactedViews[entry.entryId]).toBeUndefined();

    const { chain, governance } = await verifyAll(bundleId);
    expect(chain.isValid).toBe(true);
    expect(governance.deletions.map((d) => d.artifact)).toEqual([DELETABLE_ARTIFACTS.ATTACHMENT_FILE, DELETABLE_ARTIFACTS.REDACTED_VIEW]);
  });

  it('holds evidence under a pending appeal and applies a retention policy with audit events', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-01T10:00:00.000Z'));
    const { bundleId, entry } = await setupBundle();
    const policy = { policyVersion: 'test-30d', attachmentFileDays: 30, redactedViewDays: null };

    const bundle = getBundle(bundleId, OWNER);
    expect(evaluateRetention({ bundle, ledger: getCustodyLedger(bundleId) }).due).toEqual([]);
    const later = new Date('2026-11-15T10:00:00.000Z');
    expect(evaluateRetention({ bundle, ledger: getCustodyLedger(bundleId), policy, now: later }).due).toEqual([
      { entryId: entry.entryId, artifact: DELETABLE_ARTIFACTS.ATTACHMENT_FILE, ageDays: 45, limitDays: 30 },
    ]);

    await consentFor(bundleId);
    await review(bundleId, entry.entryId, { decision: REVIEW_DECISIONS.REJECTED, reason: 'Wrong street' });
    await fileEvidenceAppeal({ bundleId, entryId: entry.entryId, appellantId: OWNER, reason: 'It is the right street' });
    const held = await applyRetentionPolicy({ bundleId, actorId: OWNER, policy, now: later });
    expect(held.deleted).toEqual([]);
    expect(held.held).toHaveLength(1);
    await expect(
      deleteEvidenceArtifact({ bundleId, entryId: entry.entryId, artifact: DELETABLE_ARTIFACTS.ATTACHMENT_FILE, actorId: OWNER, reason: 'Clean up' })
    ).rejects.toThrow(/pending appeal/);
    await expect(deleteBundleWithCustodyRecord({ bundleId, actorId: OWNER })).rejects.toMatchObject({ code: 'LEGAL_HOLD' });

    await recordAppealOutcome({ bundleId, entryId: entry.entryId, scopeUserId: OWNER, officerId: 'appeal-officer-c', outcome: APPEAL_OUTCOMES.DECISION_REVERSED, reason: 'Street confirmed' });
    const applied = await applyRetentionPolicy({ bundleId, actorId: OWNER, policy, now: later });
    expect(applied.deleted).toHaveLength(1);
    expect(applied.deleted[0].metadata.governance.deletion).toEqual({ artifact: DELETABLE_ARTIFACTS.ATTACHMENT_FILE, retentionPolicyVersion: 'test-30d' });
    expect(applied.deleted[0].rationale).toMatch(/Retention limit reached: 45 days old, limit 30 days/);
  });

  it('deletes a whole bundle, its ledger and audits, and leaves a verifiable tombstone', async () => {
    const { bundleId, entry } = await setupBundle();
    await verifyExistingBundle(bundleId, OWNER);
    expect(getAuditVerifications(bundleId).length).toBeGreaterThan(0);
    const head = getCustodyLedger(bundleId).at(-1).custodyEventHash;

    const { tombstone, bundleDeleted } = await deleteBundleWithCustodyRecord({ bundleId, actorId: OWNER, reason: 'Issue fixed' });
    expect(bundleDeleted).toBe(true);
    expect(getBundle(bundleId, OWNER)).toBeNull();
    expect(getAttachmentFile(entry.entryId)).toBeNull();
    expect(getCustodyLedger(bundleId)).toEqual([]);
    expect(getAuditVerifications(bundleId)).toEqual([]);
    expect(tombstone).toMatchObject({ bundleId, deletedBy: OWNER, reason: 'Issue fixed', eventCount: 1, entryCount: 1, finalCustodyHash: head });
    expect(getCustodyDeletionRecords()).toEqual([tombstone]);
    expect(await verifyDeletionTombstone(tombstone)).toBe(true);
    expect(await verifyDeletionTombstone({ ...tombstone, reason: 'Edited' })).toBe(false);
  });
});

describe('7. retry, idempotency, degraded mode and manual custody fallback', () => {
  it('turns a retried request with the same idempotency key into one event', async () => {
    const { bundleId, entry } = await setupBundle();
    await consentFor(bundleId);
    const key = 'review-click-0001';
    const first = await review(bundleId, entry.entryId, { decision: REVIEW_DECISIONS.APPROVED, idempotencyKey: key });
    const retry = await review(bundleId, entry.entryId, { decision: REVIEW_DECISIONS.APPROVED, idempotencyKey: key });
    expect(retry.custodyEventHash).toBe(first.custodyEventHash);
    expect(getCustodyLedger(bundleId)).toHaveLength(3);
    await expect(
      recordCustodyEvent({ bundleId, eventType: CUSTODY_EVENT_TYPES.ANNOTATED, rationale: 'Other step', idempotencyKey: key })
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
    await expect(recordCustodyEvent({ bundleId, eventType: CUSTODY_EVENT_TYPES.ANNOTATED, idempotencyKey: 'bad key!' })).rejects.toThrow(/idempotencyKey/);
  });

  it('retries the server with backoff and Retry-After, then falls back to checking on the device', async () => {
    const { bundleId } = await setupBundle();
    const manifest = getBundle(bundleId, OWNER);
    const custodyLedger = getCustodyLedger(bundleId);
    const sleep = vi.fn(async () => {});
    const reply = (status, body, headers = {}) => ({ status, json: async () => body, headers: { get: (h) => headers[h] ?? null } });

    const flaky = vi
      .fn()
      .mockResolvedValueOnce(reply(503, { error: 'busy' }))
      .mockResolvedValueOnce(reply(429, { error: 'slow down' }, { 'Retry-After': '2' }))
      .mockResolvedValueOnce(reply(200, { verified: true }));
    const ok = await verifyBundleWithServerFallback({ manifest, custodyLedger, fetchImpl: flaky, sleep });
    expect(ok).toMatchObject({ mode: 'SERVER', degraded: false, httpStatus: 200 });
    expect(ok.attempts.map((a) => a.outcome)).toEqual(['HTTP_503', 'HTTP_429', 'HTTP_200']);
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([500, 2000]);
    expect(JSON.parse(flaky.mock.calls[0][1].body)).toMatchObject({ manifest: { bundleId }, custodyLedger });

    const final422 = vi.fn().mockResolvedValue(reply(422, { verified: false }));
    expect(await verifyBundleWithServerFallback({ manifest, custodyLedger, fetchImpl: final422, sleep })).toMatchObject({ mode: 'SERVER', httpStatus: 422 });
    expect(final422).toHaveBeenCalledTimes(1);

    const offline = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    const fallback = await verifyBundleWithServerFallback({ manifest, custodyLedger, fetchImpl: offline, sleep });
    expect(offline).toHaveBeenCalledTimes(3);
    expect(fallback).toMatchObject({ mode: 'LOCAL_FALLBACK', degraded: true });
    expect(fallback.result).toMatchObject({ verified: true, governanceVerification: { isValid: true } });
  });

  it('copies paper custody records into the ledger, marked as manual and only once', async () => {
    const { bundleId, entry } = await setupBundle();
    const paper = {
      bundleId,
      entryId: entry.entryId,
      eventType: CUSTODY_EVENT_TYPES.TRANSFORMED,
      actorId: OWNER,
      rationale: 'Printed the photo for the ward office during an outage',
      paperReference: 'CF/2026/0042',
      observedAt: '2026-12-01T09:30:00.000Z',
    };
    const first = await recordManualCustodyEntry(paper);
    expect(first.metadata.manualFallback).toMatchObject({ paperReference: 'CF/2026/0042', observedAt: '2026-12-01T09:30:00.000Z', transcribedBy: OWNER });
    expect((await recordManualCustodyEntry(paper)).custodyEventHash).toBe(first.custodyEventHash);

    await expect(recordManualCustodyEntry({ ...paper, observedAt: '2999-01-01T00:00:00.000Z' })).rejects.toMatchObject({ code: 'INVALID_OBSERVED_AT' });
    await expect(recordManualCustodyEntry({ ...paper, eventType: CUSTODY_EVENT_TYPES.REVIEW_DECISION })).rejects.toMatchObject({ code: 'INVALID_EVENT_TYPE' });
    await expect(recordManualCustodyEntry({ ...paper, paperReference: 'x' })).rejects.toMatchObject({ code: 'INVALID_PAPER_REFERENCE' });

    const { chain, governance } = await verifyAll(bundleId);
    expect(chain.isValid).toBe(true);
    expect(governance.manualEvents).toHaveLength(1);
    expect(governance.warnings.join(' ')).toMatch(/copied from paper/);
  });

  it('no longer mistakes SHA-256 digests for phone numbers, but still catches real ones', () => {
    const digestWithDigitRun = 'abcdef9876543210abcdef0123456789abcdef0123456789abcdef01234567ab'.slice(0, 64);
    expect(digestWithDigitRun).toMatch(/^[a-f0-9]{64}$/);
    expect(detectForbiddenPII({ originalHash: digestWithDigitRun })).toBeNull();
    expect(detectForbiddenPII({ rationale: 'call 9876543210' })).toEqual(['phone']);
  });
});

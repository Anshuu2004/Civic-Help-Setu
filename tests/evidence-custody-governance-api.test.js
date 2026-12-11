/**
 * tests/evidence-custody-governance-api.test.js
 *
 * API tests for the governance, signature and concurrency additions to the
 * verifiable-evidence-bundles handler (#2766). All data is SYNTHETIC.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  createVerifiableEvidenceBundlesHandler,
  loadTrustedSigners,
  TRUSTED_SIGNERS_ENV,
} from '../api/_lib/handlers/verifiable-evidence-bundles.js';
import { createNewBundle, addEvidenceEntry, getBundle } from '../src/services/verifiableEvidenceBundleService.js';
import { clearAllEvidenceData } from '../src/services/verifiableEvidenceBundleStorage.js';
import {
  CUSTODY_EVENT_TYPES,
  CUSTODY_ROLES,
  CONSENT_PURPOSES,
  REVIEW_DECISIONS,
  clearCustodyLedgers,
  getCustodyLedger,
  recordCustodyEvent,
  grantEvidenceConsent,
  recordReviewDecision,
} from '../src/services/evidenceCustodyLedgerExtension.js';
import {
  EVIDENCE_SOURCE_TYPES,
  PROVENANCE_TIERS,
  IDENTITY_AND_AUTHENTICITY_NOTICE,
  generateCustodySigningKeyPair,
} from '../src/data/verifiableEvidenceBundleContract.js';

const OWNER = 'api-citizen-syn';

function createMockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) {
      this.headers[k] = v;
      return this;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
    end() {
      return this;
    },
  };
}

async function setupBundle() {
  const bundle = createNewBundle({ id: 'GRV-API-2766', title: 'Synthetic drain complaint' }, OWNER);
  const { addedEntry } = await addEvidenceEntry(
    bundle.bundleId,
    { title: 'Drain photo', source: EVIDENCE_SOURCE_TYPES.CITIZEN_PHOTO, provenanceTier: PROVENANCE_TIERS.CITIZEN_ASSERTION },
    OWNER,
    'synthetic-drain-bytes'
  );
  await recordCustodyEvent({
    bundleId: bundle.bundleId,
    entryId: addedEntry.entryId,
    eventType: CUSTODY_EVENT_TYPES.CAPTURED,
    actorId: OWNER,
    rationale: 'Captured drain photo',
    originalHash: addedEntry.entryHash,
    resultingHash: addedEntry.entryHash,
  });
  await grantEvidenceConsent({ bundleId: bundle.bundleId, ownerId: OWNER, purpose: CONSENT_PURPOSES.REVIEWER_VERIFICATION });
  return { bundleId: bundle.bundleId, entry: addedEntry };
}

const postBody = (bundleId) => ({ manifest: getBundle(bundleId, OWNER), custodyLedger: getCustodyLedger(bundleId) });

async function post(handler, body) {
  const res = createMockRes();
  await handler({ method: 'POST', headers: {}, body }, res);
  return res;
}

beforeEach(() => {
  clearAllEvidenceData();
  clearCustodyLedgers();
});

describe('verifiable-evidence-bundles API governance additions (#2766)', () => {
  it('GET reports the governance schema, event types, signer status and identity notice', async () => {
    const handler = createVerifiableEvidenceBundlesHandler({ env: {} });
    const res = createMockRes();
    await handler({ method: 'GET', headers: {} }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({
      custodySchemaVersion: '1.0.0',
      governanceSchemaVersion: '1.0.0',
      trustedSigners: 'NOT_CONFIGURED',
      identityNotice: IDENTITY_AND_AUTHENTICITY_NOTICE,
    });
    expect(res.body.custodyEventTypes).toEqual(
      expect.arrayContaining(['CONSENT_GRANTED', 'CONSENT_WITHDRAWN', 'REVIEW_DECISION', 'REVIEW_OVERRIDE', 'APPEAL_FILED', 'APPEAL_DECISION', 'SUPERSEDED', 'DELETED'])
    );
  });

  it('POST reports governance and leaves signatures untrusted when no signer list is configured', async () => {
    const { bundleId, entry } = await setupBundle();
    await recordReviewDecision({ bundleId, entryId: entry.entryId, scopeUserId: OWNER, reviewerId: 'reviewer-a', decision: REVIEW_DECISIONS.APPROVED });
    const res = await post(createVerifiableEvidenceBundlesHandler({ env: {} }), postBody(bundleId));
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ verified: true, governanceValid: true, identityNotice: IDENTITY_AND_AUTHENTICITY_NOTICE });
    expect(res.body.governanceVerification.reviewStates[entry.entryId].status).toBe(REVIEW_DECISIONS.APPROVED);
    expect(res.body.signatureVerification).toMatchObject({ trustedSigners: 'NOT_CONFIGURED', isValid: null, signedCount: 0, unsignedCount: 3 });
  });

  it('keeps verified (integrity) separate from governanceValid (rules) for a self-approved entry', async () => {
    const { bundleId, entry } = await setupBundle();
    await recordCustodyEvent({
      bundleId,
      entryId: entry.entryId,
      eventType: CUSTODY_EVENT_TYPES.REVIEW_DECISION,
      actorId: OWNER,
      rationale: 'Approving my own photo',
      originalHash: entry.entryHash,
      resultingHash: entry.entryHash,
      metadata: {
        governance: {
          schemaVersion: '1.0.0',
          actorRole: CUSTODY_ROLES.REVIEWER,
          decidedBy: 'HUMAN',
          review: { decision: REVIEW_DECISIONS.APPROVED, purpose: CONSENT_PURPOSES.REVIEWER_VERIFICATION },
        },
      },
    });
    const res = await post(createVerifiableEvidenceBundlesHandler({ env: {} }), postBody(bundleId));
    expect(res.statusCode).toBe(200);
    expect(res.body.verified).toBe(true);
    expect(res.body.governanceValid).toBe(false);
    expect(res.body.governanceVerification.errors.join(' ')).toMatch(/cannot review it/);
  });

  it('checks signatures against a configured trusted signer list', async () => {
    const { bundleId, entry } = await setupBundle();
    const pair = await generateCustodySigningKeyPair();
    const key = {
      keyId: 'reviewer-a-key',
      keyVersion: 1,
      actorId: 'reviewer-a',
      roles: [CUSTODY_ROLES.REVIEWER],
      publicKeyJwk: pair.publicKeyJwk,
      validFrom: '2020-01-01T00:00:00.000Z',
    };
    await recordReviewDecision({
      bundleId,
      entryId: entry.entryId,
      scopeUserId: OWNER,
      reviewerId: 'reviewer-a',
      decision: REVIEW_DECISIONS.APPROVED,
      signer: { keyId: 'reviewer-a-key', keyVersion: 1, privateKey: pair.privateKey },
    });

    const trusted = await post(createVerifiableEvidenceBundlesHandler({ trustedSigners: [key] }), postBody(bundleId));
    expect(trusted.body.signatureVerification).toMatchObject({ trustedSigners: 'CONFIGURED', isValid: true, trustedCount: 1 });
    expect(trusted.body.governanceVerification.unsignedDecisionCount).toBe(0);

    const viaEnv = await post(
      createVerifiableEvidenceBundlesHandler({ env: { [TRUSTED_SIGNERS_ENV]: JSON.stringify({ registryVersion: 4, keys: [key] }) } }),
      postBody(bundleId)
    );
    expect(viaEnv.body.signatureVerification).toMatchObject({ isValid: true, trustedCount: 1 });

    const other = await generateCustodySigningKeyPair();
    const wrongKey = await post(
      createVerifiableEvidenceBundlesHandler({ trustedSigners: [{ ...key, publicKeyJwk: other.publicKeyJwk }] }),
      postBody(bundleId)
    );
    expect(wrongKey.statusCode).toBe(200);
    expect(wrongKey.body.verified).toBe(true);
    expect(wrongKey.body.signatureVerification.isValid).toBe(false);
  });

  it('treats a broken or private-key signer list as INVALID and trusts nothing', async () => {
    expect(loadTrustedSigners({ env: { [TRUSTED_SIGNERS_ENV]: '{not json' } }).status).toBe('INVALID');
    const pair = await generateCustodySigningKeyPair();
    const leaked = JSON.stringify([
      { keyId: 'k-1', keyVersion: 1, actorId: 'reviewer-a', roles: ['REVIEWER'], validFrom: '2026-01-01T00:00:00Z', publicKeyJwk: { ...pair.publicKeyJwk, d: 'x' } },
    ]);
    expect(loadTrustedSigners({ env: { [TRUSTED_SIGNERS_ENV]: leaked } })).toEqual({ status: 'INVALID', registry: null });
    expect(loadTrustedSigners({ env: {} }).status).toBe('NOT_CONFIGURED');
  });

  it('answers every caller when identical requests arrive together, and does not merge different ones', async () => {
    const { bundleId } = await setupBundle();
    const handler = createVerifiableEvidenceBundlesHandler({ env: {} });
    const body = postBody(bundleId);
    const tampered = structuredClone(body);
    tampered.custodyLedger[1].rationale = 'Edited after the fact';

    const [a, b, c] = await Promise.all([post(handler, body), post(handler, structuredClone(body)), post(handler, tampered)]);
    expect(a.body).not.toBeNull();
    expect(b.body).not.toBeNull();
    expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
    expect(b.body.verified).toBe(true);
    expect(c.statusCode).toBe(422);
    expect(c.body.verified).toBe(false);
  });
});

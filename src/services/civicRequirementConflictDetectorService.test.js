import { describe, it, expect, beforeEach } from 'vitest';
import {
  CivicRequirementConflictDetectorService,
  CONFLICT_STATUS
} from './civicRequirementConflictDetectorService';

describe('CivicRequirementConflictDetectorService', () => {
  let service;

  beforeEach(() => {
    service = new CivicRequirementConflictDetectorService();
  });

  const sourcePortalA = {
    sourceUrl: 'https://state-edistrict.gov.in/caste',
    fee: 20,
    mandatoryDocuments: ['Aadhaar Card', 'Ration Card', 'Self Declaration']
  };

  const sourceGazetteB = {
    sourceUrl: 'https://gazette.gov.in/notif-2026-caste.pdf',
    fee: 50, // Conflict! ₹50 vs ₹20
    mandatoryDocuments: ['Aadhaar Card', 'Ration Card', 'Gram Pradhan Affidavit'] // Conflict in doc 3
  };

  it('detects statutory discrepancies across fee tariffs and mandatory documents', () => {
    const res = service.detectConflicts('IN-CASTE-CERT', sourcePortalA, sourceGazetteB);
    expect(res.success).toBe(true);
    expect(res.hasConflicts).toBe(true);
    expect(res.discrepanciesCount).toBe(2);

    const feeMismatch = res.discrepancies.find(d => d.discrepancyType === 'FEE_MISMATCH');
    expect(feeMismatch.valueA).toBe(20);
    expect(feeMismatch.valueB).toBe(50);
  });

  it('reports concordance when sources match', () => {
    const matchingSource = { ...sourcePortalA };
    const res = service.detectConflicts('IN-CASTE-CERT', sourcePortalA, matchingSource);
    expect(res.success).toBe(true);
    expect(res.hasConflicts).toBe(false);
  });

  it('allows policy reviewers to resolve conflict with rationale and preserves audit trail', () => {
    const det = service.detectConflicts('IN-CASTE-CERT', sourcePortalA, sourceGazetteB);

    const resolution = service.resolveConflict(
      det.conflictId,
      {
        action: 'RESOLVE',
        canonicalSourceUrl: sourceGazetteB.sourceUrl,
        rationale: 'Gazette notification 2026 supersedes the older district web portal guidelines.'
      },
      { actorId: 'policy_reviewer_1', role: 'POLICY_REVIEWER' }
    );

    expect(resolution.success).toBe(true);
    expect(resolution.status).toBe(CONFLICT_STATUS.RESOLVED);
    expect(resolution.resolutionDetails.canonicalSourceUrl).toBe(sourceGazetteB.sourceUrl);

    const record = service.getConflict(det.conflictId);
    expect(record.history.length).toBe(2);
  });

  it('blocks unauthorized actors from resolving policy conflicts', () => {
    const det = service.detectConflicts('IN-CASTE-CERT', sourcePortalA, sourceGazetteB);
    const unauth = service.resolveConflict(det.conflictId, { action: 'RESOLVE', rationale: 'Test' }, { role: 'CITIZEN' });

    expect(unauth.success).toBe(false);
    expect(unauth.code).toBe('UNAUTHORIZED');
  });
});

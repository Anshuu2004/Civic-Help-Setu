import { describe, it, expect, beforeEach } from 'vitest';
import {
  recordOfficialStatusChange,
  recordStatusCorrection,
  addCitizenStatusNote,
  getCitizenVisibleAuditTrail,
  clearStatusAuditTrailForTesting,
} from './applicationStatusAuditService.js';

describe('applicationStatusAuditService', () => {
  beforeEach(() => {
    clearStatusAuditTrailForTesting();
    if (typeof localStorage !== 'undefined') localStorage.clear();
  });

  it('maintains append-only official transitions, superseding corrections, and separate citizen notes', () => {
    const e1 = recordOfficialStatusChange({
      applicationId: 'app-101',
      fromStatus: 'submitted',
      toStatus: 'under_review',
      reason: 'Assigned to district verification desk.',
      sourceUrl: 'https://edistrict.gov.in/track/app-101',
      jurisdiction: 'Maharashtra',
      actor: { role: 'officer', jurisdiction: 'Maharashtra' },
    });
    expect(e1.isOfficial).toBe(true);

    const n1 = addCitizenStatusNote({
      applicationId: 'app-101',
      note: 'Uploaded supplementary utility bill copy.',
    });
    expect(n1.isOfficial).toBe(false);

    const corr = recordStatusCorrection({
      applicationId: 'app-101',
      supersedesEntryId: e1.entryId,
      correctedToStatus: 'query_raised',
      reason: 'Clarification needed on ward address.',
      jurisdiction: 'Maharashtra',
      actor: { role: 'admin' },
    });
    expect(corr.supersedesEntryId).toBe(e1.entryId);

    const all = getCitizenVisibleAuditTrail({ applicationId: 'app-101' });
    expect(all.total).toBe(3);
    expect(all.officialCount).toBe(2);
    expect(all.citizenNoteCount).toBe(1);

    const officialOnly = getCitizenVisibleAuditTrail({ applicationId: 'app-101', sourceFilter: 'official' });
    expect(officialOnly.total).toBe(2);
  });

  it('enforces role/jurisdiction authorization and rejects PII, invalid statuses, and unsafe URLs', () => {
    expect(() =>
      recordOfficialStatusChange({
        applicationId: 'app-101',
        toStatus: 'approved',
        reason: 'Citizen trying to self-approve.',
        actor: { role: 'citizen' },
      })
    ).toThrow(/cannot record official/i);

    expect(() =>
      recordOfficialStatusChange({
        applicationId: 'app-101',
        toStatus: 'approved',
        reason: 'Wrong jurisdiction officer.',
        jurisdiction: 'Delhi',
        actor: { role: 'officer', jurisdiction: 'Maharashtra' },
      })
    ).toThrow(/Jurisdiction mismatch/i);

    expect(() =>
      addCitizenStatusNote({
        applicationId: 'app-101',
        note: 'Reach me at citizen@example.com',
      })
    ).toThrow(/personal data/i);

    expect(() =>
      recordOfficialStatusChange({
        applicationId: 'app-101',
        toStatus: 'invalid_status',
        reason: 'Bad status test.',
        actor: { role: 'admin' },
      })
    ).toThrow(/Invalid target status/i);

    expect(() =>
      recordOfficialStatusChange({
        applicationId: 'app-101',
        toStatus: 'approved',
        reason: 'Unsafe URL test.',
        sourceUrl: 'javascript:alert(1)',
        actor: { role: 'admin' },
      })
    ).toThrow(/HTTP\/HTTPS/i);
  });
});

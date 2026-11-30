import { describe, it, expect, beforeEach } from 'vitest';
import { CivicDataCorrectionAppealProcessService, APPEAL_STATUS, APPEAL_TIER } from './civicDataCorrectionAppealProcessService';

describe('CivicDataCorrectionAppealProcessService', () => {
  let service;

  beforeEach(() => {
    service = new CivicDataCorrectionAppealProcessService(30);
  });

  it('files appeal, tracks statutory deadline, and accepts correction with appellate order', () => {
    const appeal = service.fileAppeal({
      recordType: 'PROPERTY_TAX_ASSESSMENT',
      recordIdentifier: 'PID_998877',
      citizenHash: 'cit_landowner_raj',
      errorSummary: 'Residential unit erroneously billed under Commercial Zone A rate',
      requestedCorrection: 'Reclassify as Residential Self-Occupied',
      supportingDocProof: 'Sanctioned residential architectural plan ref BBMP/2024'
    });

    expect(appeal.status).toBe(APPEAL_STATUS.FILED);
    expect(appeal.currentTier).toBe(APPEAL_TIER.FIRST_APPELLATE);
    expect(appeal.statutoryDeadlineAt).toBeDefined();

    // Decide
    const resolved = service.decideAppeal(appeal.appealId, {
      officerId: 'ac_revenue_kumar',
      decision: 'ACCEPT',
      orderNotes: 'Verified site plan. Approved reclassification to Residential.',
      updatedRecordSnapshot: { classification: 'Residential Self-Occupied', revisedTaxRate: 1450 }
    });

    expect(resolved.status).toBe(APPEAL_STATUS.ACCEPTED_CORRECTED);
    expect(resolved.updatedRecordSnapshot.classification).toBe('Residential Self-Occupied');
  });

  it('supports escalation to Second Appellate tier', () => {
    const appeal = service.fileAppeal({
      recordType: 'VOTER_LIST',
      recordIdentifier: 'EPIC_XYZ12345',
      citizenHash: 'cit_voter_1',
      errorSummary: 'Name printed with typo'
    });

    const escalated = service.decideAppeal(appeal.appealId, {
      officerId: 'ero_clerk',
      decision: 'ESCALATE',
      orderNotes: 'Requires gazette review by District Election Officer'
    });

    expect(escalated.status).toBe(APPEAL_STATUS.ESCALATED);
    expect(escalated.currentTier).toBe(APPEAL_TIER.SECOND_APPELLATE);
  });
});

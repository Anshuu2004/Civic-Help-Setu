import { describe, it, expect, beforeEach } from 'vitest';
import {
  SecureCivicDataCorrectionRequestStatusService,
  CORRECTION_LIFECYCLE_STATUS
} from './secureCivicDataCorrectionRequestStatusService';

describe('SecureCivicDataCorrectionRequestStatusService', () => {
  let service;

  beforeEach(() => {
    service = new SecureCivicDataCorrectionRequestStatusService();
  });

  it('creates request, queries via secure token, and handles structured closure', () => {
    const token = 'SEC_REF_8877665544';
    service.createCorrectionRequest({
      trackingToken: token,
      recordCategory: 'VOTER_ROLL',
      jurisdictionWard: 'Ward 45 - Basavanagudi',
      summaryOfRequest: 'Father surname spelling rectification in electoral roll'
    });

    const status1 = service.queryStatus(token);
    expect(status1.status).toBe(CORRECTION_LIFECYCLE_STATUS.SUBMITTED);
    expect(status1.recordCategory).toBe('VOTER_ROLL');

    // Close request with mandatory reason and next steps
    service.closeRequest(token, {
      decision: CORRECTION_LIFECYCLE_STATUS.APPROVED,
      closureReason: 'Verified against Class 10 SSLC Marks card gazette copy.',
      nextStepGuidance: 'Download revised Form 8 acknowledgment or updated digital Voter ID from voterportal.eci.gov.in.'
    });

    const closed = service.queryStatus(token);
    expect(closed.status).toBe(CORRECTION_LIFECYCLE_STATUS.APPROVED);
    expect(closed.closureReason).toContain('Class 10 SSLC Marks card');
    expect(closed.nextStepGuidance).toContain('voterportal.eci.gov.in');
  });

  it('rejects duplicate token references and enforces closure reason', () => {
    service.createCorrectionRequest({
      trackingToken: 'TOK_DUP_1',
      recordCategory: 'PROPERTY_TAX_KHATA',
      summaryOfRequest: 'Floor area correction'
    });

    expect(() => {
      service.createCorrectionRequest({
        trackingToken: 'TOK_DUP_1',
        recordCategory: 'PROPERTY_TAX_KHATA',
        summaryOfRequest: 'Duplicate submission'
      });
    }).toThrow(/already exists/);

    expect(() => {
      service.closeRequest('TOK_DUP_1', {
        decision: CORRECTION_LIFECYCLE_STATUS.REJECTED,
        closureReason: '',
        nextStepGuidance: ''
      });
    }).toThrow(/mandatory upon request closure/);
  });
});

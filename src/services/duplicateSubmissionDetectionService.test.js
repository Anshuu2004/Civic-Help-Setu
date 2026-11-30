import { describe, it, expect, beforeEach } from 'vitest';
import { DuplicateSubmissionDetectionService } from './duplicateSubmissionDetectionService';

describe('DuplicateSubmissionDetectionService', () => {
  let service;

  beforeEach(() => {
    service = new DuplicateSubmissionDetectionService({
      duplicateWindowMs: 60 * 1000 // 1 minute window for tests
    });
  });

  const payload = {
    serviceCategory: 'DOMICILE',
    district: 'Varanasi',
    tehsil: 'Pindra'
  };

  it('allows initial submission and indexes its fingerprint', () => {
    const res = service.registerSubmission('user_1', 'IN-DOMICILE-UP', payload);
    expect(res.success).toBe(true);
    expect(res.submissionId).toBeDefined();
    expect(res.confirmedDuplicate).toBe(false);
  });

  it('intercepts identical subsequent submission and requires explicit confirmation', () => {
    service.registerSubmission('user_1', 'IN-DOMICILE-UP', payload);

    const dupAttempt = service.registerSubmission('user_1', 'IN-DOMICILE-UP', payload, false);
    expect(dupAttempt.success).toBe(false);
    expect(dupAttempt.code).toBe('DUPLICATE_SUBMISSION_REQUIRES_CONFIRMATION');
    expect(dupAttempt.details.duplicate).toBe(true);
    expect(dupAttempt.details.requiresConfirmation).toBe(true);
  });

  it('allows duplicate submission when confirmed flag is explicitly true', () => {
    service.registerSubmission('user_1', 'IN-DOMICILE-UP', payload);

    const confirmedRes = service.registerSubmission('user_1', 'IN-DOMICILE-UP', payload, true);
    expect(confirmedRes.success).toBe(true);
    expect(confirmedRes.confirmedDuplicate).toBe(true);
  });
});

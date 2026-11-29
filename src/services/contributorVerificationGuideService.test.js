import { describe, it, expect } from 'vitest';
import {
  VERIFICATION_CHECKLIST_STEPS,
  validateContributorSubmission,
  hasForbiddenPII,
} from './contributorVerificationGuideService.js';

describe('contributorVerificationGuideService', () => {
  it('validates official gov citations as VERIFIED and flags missing metadata or non-gov domains', () => {
    expect(VERIFICATION_CHECKLIST_STEPS).toHaveLength(4);

    const verified = validateContributorSubmission({
      serviceId: 'pm-kisan',
      sourceUrl: 'https://pmkisan.gov.in/',
      jurisdiction: 'India',
      effectiveDate: '2026-01-01',
      lastVerifiedAt: new Date().toISOString().slice(0, 10),
    });
    expect(verified.ok).toBe(true);
    expect(verified.readyForReview).toBe(true);
    expect(verified.verificationStatus).toBe('VERIFIED');

    const nonGov = validateContributorSubmission({
      serviceId: 'birth-certificate',
      sourceUrl: 'https://crstn.org/',
      jurisdiction: 'Tamil Nadu',
      effectiveDate: '2026-01-01',
      lastVerifiedAt: new Date().toISOString().slice(0, 10),
    });
    expect(nonGov.ok).toBe(true);
    expect(nonGov.readyForReview).toBe(true);
    expect(nonGov.verificationStatus).toBe('NEEDS_REVIEW');

    const missing = validateContributorSubmission({
      serviceId: 'birth-certificate',
      sourceUrl: '',
      jurisdiction: '',
    });
    expect(missing.ok).toBe(true);
    expect(missing.readyForReview).toBe(false);
    expect(missing.verificationStatus).toBe('UNVERIFIED');
  });

  it('rejects forbidden PII in contributor submissions', () => {
    expect(hasForbiddenPII('1234 5678 9012')).toBe(true);
    const bad = validateContributorSubmission({
      serviceId: 'svc-1',
      summary: 'Aadhaar 1234 5678 9012',
    });
    expect(bad.ok).toBe(false);
    expect(bad.code).toBe(400);
  });
});

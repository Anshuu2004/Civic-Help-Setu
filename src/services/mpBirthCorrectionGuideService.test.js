import { describe, it, expect } from 'vitest';
import {
  MP_BIRTH_CORRECTION_PROVENANCE,
  buildMpBirthCorrectionGuidance,
  hasProhibitedPersonalOrMedicalInput
} from './mpBirthCorrectionGuideService.js';

describe('mpBirthCorrectionGuideService (#2107)', () => {
  it('returns Section 15 correction guidance with verified MP sources and locality-specific markers', () => {
    const res = buildMpBirthCorrectionGuidance({
      localityType: 'urban',
      categoryId: 'clerical_spelling',
      hasExistingRegistration: true
    });

    expect(res.ok).toBe(true);
    expect(res.mode).toBe('section_15_correction');
    expect(res.officialSource.url).toBe('https://www.mpenagarpalika.gov.in');
    expect(res.provenance.lastVerified).toBe(MP_BIRTH_CORRECTION_PROVENANCE.lastVerified);
    expect(res.route.localitySpecificNote).toContain('Locality-specific / unverified');
    expect(res.category.feeGuidance).toContain('Locality-specific / unverified');
  });

  it('distinguishes Section 13 delayed registration from Section 15 correction', () => {
    const res = buildMpBirthCorrectionGuidance({
      localityType: 'rural',
      categoryId: 'clerical_spelling',
      hasExistingRegistration: false
    });

    expect(res.ok).toBe(true);
    expect(res.mode).toBe('delayed_registration_redirect');
    expect(res.notice).toContain('Section 13');
    expect(res.followUpOptions[0]).toContain('Non-Availability Certificate');
  });

  it('rejects invalid locality/category and blocks Aadhaar, OTP, password, bank, or medical inputs', () => {
    expect(buildMpBirthCorrectionGuidance({ localityType: 'unknown' }).ok).toBe(false);
    expect(buildMpBirthCorrectionGuidance({ categoryId: 'unknown' }).ok).toBe(false);

    expect(hasProhibitedPersonalOrMedicalInput('Aadhaar 1234 5678 9012')).toBe(true);
    expect(hasProhibitedPersonalOrMedicalInput('OTP 445566')).toBe(true);
    expect(hasProhibitedPersonalOrMedicalInput('medical history attached')).toBe(true);

    const blocked = buildMpBirthCorrectionGuidance({
      optionalNote: 'My Aadhaar is 1234-5678-9012'
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.errorCode).toBe('prohibited_sensitive_input');
  });
});


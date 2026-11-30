import { describe, it, expect } from 'vitest';
import { privacyFirstNeedsAssessmentPlannerService } from './privacyFirstNeedsAssessmentPlannerService';

describe('PrivacyFirstNeedsAssessmentPlannerService', () => {
  it('correctly maps citizen profile to eligible schemes with source attribution', () => {
    const profile = {
      age: 32,
      occupation: 'farmer',
      approximateAnnualIncome: 240000,
      primaryNeedCategory: 'agriculture'
    };

    const result = privacyFirstNeedsAssessmentPlannerService.evaluateNeeds(profile);
    expect(result.matchedSchemesCount).toBeGreaterThanOrEqual(1);
    expect(result.matchedSchemes[0].schemeId).toBe('pm-kisan');
    expect(result.matchedSchemes[0].sourceAttribution.officialPortal).toBe('https://pmkisan.gov.in');
    expect(result.matchedSchemes[0].qualificationPoints).toContain('Meets minimum age requirement of 18 years');
  });

  it('rejects profiles containing unmasked direct Aadhaar numbers in notes to preserve privacy', () => {
    const invalidProfile = {
      age: 28,
      occupation: 'street_vendor',
      notes: 'My Aadhaar card is 4532 9876 1234 please process'
    };

    expect(() => {
      privacyFirstNeedsAssessmentPlannerService.evaluateNeeds(invalidProfile);
    }).toThrow(/Privacy Violation: Direct Aadhaar numbers must not be entered/);
  });

  it('handles students matching post-matric scholarships', () => {
    const studentProfile = {
      age: 20,
      occupation: 'student',
      approximateAnnualIncome: 180000,
      primaryNeedCategory: 'education'
    };

    const result = privacyFirstNeedsAssessmentPlannerService.evaluateNeeds(studentProfile);
    expect(result.matchedSchemesCount).toBe(1);
    expect(result.matchedSchemes[0].schemeId).toBe('pms-post-matric-scholarship');
    expect(result.matchedSchemes[0].requiredDocuments).toContain('Income Certificate');
  });
});

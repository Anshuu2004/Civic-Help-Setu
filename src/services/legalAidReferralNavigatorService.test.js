import { describe, it, expect, beforeEach } from 'vitest';
import {
  LegalAidReferralNavigatorService,
  LEGAL_AID_ELIGIBILITY_CATEGORIES
} from './legalAidReferralNavigatorService';

describe('LegalAidReferralNavigatorService', () => {
  let service;

  beforeEach(() => {
    service = new LegalAidReferralNavigatorService(300000);
  });

  it('determines potential legal aid eligibility for woman/child and returns official NALSA contact details', () => {
    const assessment = service.evaluateReferralEligibility({
      isWomanOrChild: true,
      disputeDomain: 'FAMILY_DOMESTIC'
    });

    expect(assessment.isPotentiallyEligible).toBe(true);
    expect(assessment.qualifyingCriteria).toContain(LEGAL_AID_ELIGIBILITY_CATEGORIES.WOMAN_OR_CHILD);
    expect(assessment.governingStatute).toContain('Section 12 of the Legal Services Authorities Act');
    expect(assessment.recommendedAuthorities[0].helpline).toContain('15100');
    expect(assessment.mandatoryLegalDisclaimer).toContain('does not provide legal advice');
  });

  it('determines potential legal aid based on household income ceiling', () => {
    const assessment = service.evaluateReferralEligibility({
      annualHouseholdIncomeInr: 180000
    });

    expect(assessment.isPotentiallyEligible).toBe(true);
    expect(assessment.qualifyingCriteria).toContain(LEGAL_AID_ELIGIBILITY_CATEGORIES.LOW_INCOME_CEILING_MET);
  });

  it('returns false when citizen does not meet statutory criteria without income qualification', () => {
    const assessment = service.evaluateReferralEligibility({
      annualHouseholdIncomeInr: 800000
    });

    expect(assessment.isPotentiallyEligible).toBe(false);
    expect(assessment.qualifyingCriteria.length).toBe(0);
  });
});

import { describe, it, expect } from 'vitest';
import {
  authorizeTaxAssessor,
  calculateAssessmentBreakdown,
  generateObjectionDossier,
  hasForbiddenPropertyTaxPII
} from './propertyTaxObjectionCalculatorService';

describe('propertyTaxObjectionCalculatorService', () => {
  it('breaks down assessment with rule provenance and flags missing rate data for unverified municipalities', () => {
    const res = calculateAssessmentBreakdown({
      jurisdictionId: 'IN-DL-MCD',
      coveredAreaSqM: 80,
      occupancyType: 'self_occupied',
      buildingAgeYears: 10,
      assessedAnnualTaxInr: 3000,
      earlyPaymentEligible: true,
      seniorCitizenEligible: true
    });

    expect(res.isVerifiedRule).toBe(true);
    expect(res.missingRateData).toBe(false);
    expect(res.sourceUrl).toBe('https://mcdonline.nic.in');
    expect(res.effectiveDate).toBe('2026-04-01');
    expect(res.breakdown.appliedRebates).toHaveLength(2);
    expect(res.breakdown.cappedRebatePercent).toBe(40);
    expect(res.breakdown.netEstimatedTax).toBeGreaterThanOrEqual(0);

    const missing = calculateAssessmentBreakdown({
      jurisdictionId: 'IN-UNVERIFIED',
      coveredAreaSqM: 80
    });
    expect(missing.isVerifiedRule).toBe(false);
    expect(missing.missingRateData).toBe(true);
  });

  it('enforces arithmetic boundaries and generates evidence checklist and objection draft', () => {
    expect(() =>
      calculateAssessmentBreakdown({ jurisdictionId: 'IN-DL-MCD', coveredAreaSqM: 0 })
    ).toThrow(/coveredAreaSqM/);
    expect(() =>
      calculateAssessmentBreakdown({ jurisdictionId: 'IN-DL-MCD', coveredAreaSqM: -10 })
    ).toThrow(/coveredAreaSqM/);
    expect(() =>
      calculateAssessmentBreakdown({ jurisdictionId: 'IN-DL-MCD', coveredAreaSqM: 50, buildingAgeYears: 200 })
    ).toThrow(/buildingAgeYears/);

    // Age depreciation should cap at maxDepreciation (0.40 for MCD)
    const maxAge = calculateAssessmentBreakdown({
      jurisdictionId: 'IN-DL-MCD',
      coveredAreaSqM: 100,
      buildingAgeYears: 100
    });
    expect(maxAge.breakdown.depreciationFactor).toBe(0.4);

    expect(hasForbiddenPropertyTaxPII('Aadhaar 1234 5678 9012')).toBe(true);
    expect(authorizeTaxAssessor(null, 'MCD').allowed).toBe(false);
    expect(authorizeTaxAssessor({ userId: 'u1', role: 'citizen', jurisdiction: 'Delhi' }, 'MCD').allowed).toBe(false);

    const dossier = generateObjectionDossier({
      jurisdictionId: 'IN-KA-BLR',
      coveredAreaSqM: 100,
      assessedAnnualTaxInr: 4500,
      maskedPropertyRef: 'PID-XXXX-9911',
      objectionReason: 'Self-occupied flat billed at commercial rate'
    });
    expect(dossier.evidenceChecklist.length).toBeGreaterThan(0);
    expect(dossier.objectionDraft).toContain('PID-XXXX-9911');
  });
});

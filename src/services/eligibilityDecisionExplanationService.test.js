import { describe, it, expect, beforeEach } from 'vitest';
import {
  EligibilityDecisionExplanationService,
  RULE_EVAL_STATUS
} from './eligibilityDecisionExplanationService';

describe('EligibilityDecisionExplanationService', () => {
  let service;
  const mockCriteria = [
    {
      ruleId: 'CRIT-AGE-MIN',
      field: 'age',
      title: 'Minimum Age Requirement',
      statutoryReference: 'Section 4(1)(a) of Welfare Act',
      officialSource: 'https://welfare.gov.in/rules',
      evaluator: (val) => ({
        passed: val >= 18,
        reason: val >= 18 ? 'Applicant is of legal age (18+).' : 'Applicant is under 18 years of age.'
      }),
      remediationHint: 'Applicants under 18 must apply via guardian route.'
    },
    {
      ruleId: 'CRIT-INCOME-CEIL',
      field: 'annualFamilyIncome',
      title: 'Family Income Ceiling',
      statutoryReference: 'Gazette Notification 2026/11',
      evaluator: (val) => ({
        passed: val <= 300000,
        reason: val <= 300000 ? 'Income within statutory ceiling of ₹3,00,000.' : 'Annual income exceeds ₹3,00,000 ceiling.'
      }),
      remediationHint: 'Consider applying under general category without income subsidy.'
    }
  ];

  beforeEach(() => {
    service = new EligibilityDecisionExplanationService();
  });

  it('explains positive decision when all criteria pass', () => {
    const profile = { age: 24, annualFamilyIncome: 180000 };
    const res = service.explainDecision(mockCriteria, profile);

    expect(res.success).toBe(true);
    expect(res.overallEligible).toBe(true);
    expect(res.decisionSummary).toBe('LIKELY_ELIGIBLE');
    expect(res.rulesPassedCount).toBe(2);
    expect(res.ruleBreakdown[0].status).toBe(RULE_EVAL_STATUS.SATISFIED);
  });

  it('provides precise remediation and statutory reason when a criterion fails', () => {
    const profile = { age: 16, annualFamilyIncome: 200000 };
    const res = service.explainDecision(mockCriteria, profile);

    expect(res.success).toBe(true);
    expect(res.overallEligible).toBe(false);
    expect(res.decisionSummary).toBe('LIKELY_INELIGIBLE');
    const ageRule = res.ruleBreakdown.find(r => r.ruleId === 'CRIT-AGE-MIN');
    expect(ageRule.status).toBe(RULE_EVAL_STATUS.UNSATISFIED);
    expect(ageRule.statutoryReference).toBe('Section 4(1)(a) of Welfare Act');
    expect(ageRule.remediation).toBe('Applicants under 18 must apply via guardian route.');
  });

  it('marks criteria as INSUFFICIENT_INFORMATION when parameters are omitted', () => {
    const profile = { age: 25 }; // missing annualFamilyIncome
    const res = service.explainDecision(mockCriteria, profile);

    expect(res.success).toBe(true);
    expect(res.decisionSummary).toBe('INCOMPLETE_DATA');
    const incomeRule = res.ruleBreakdown.find(r => r.ruleId === 'CRIT-INCOME-CEIL');
    expect(incomeRule.status).toBe(RULE_EVAL_STATUS.INSUFFICIENT_INFORMATION);
  });
});

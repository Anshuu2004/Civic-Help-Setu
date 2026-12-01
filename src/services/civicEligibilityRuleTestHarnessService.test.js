import { describe, it, expect } from 'vitest';
import { runEligibilityRuleHarness } from './civicEligibilityRuleTestHarnessService';

describe('Civic Service Eligibility Rule Test Harness (#1889)', () => {
  const seniorPensionRule = (applicant) =>
    Number(applicant?.age) >= 60 && Number(applicant?.annualIncome) <= 200000;

  it('passes all boundary test cases for a valid rule', () => {
    const res = runEligibilityRuleHarness(seniorPensionRule, [
      { id: 'exact-boundary', input: { age: 60, annualIncome: 200000 }, expectedEligible: true },
      { id: 'under-age', input: { age: 59, annualIncome: 100000 }, expectedEligible: false },
      { id: 'over-income', input: { age: 65, annualIncome: 250000 }, expectedEligible: false },
    ]);
    expect(res.allPassed).toBe(true);
    expect(res.passed).toBe(3);
  });

  it('reports failures when rule behavior diverges from expected', () => {
    const brokenRule = () => true;
    const res = runEligibilityRuleHarness(brokenRule, [
      { id: 'should-fail', input: { age: 25, annualIncome: 500000 }, expectedEligible: false },
    ]);
    expect(res.allPassed).toBe(false);
    expect(res.failed).toBe(1);
  });
});

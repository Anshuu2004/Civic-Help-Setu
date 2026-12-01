import { describe, it, expect } from 'vitest';
import { analyzeRuleChangeImpact } from './civicSchemeRuleChangeImpactAnalyzerService';

describe('Civic Scheme Rule-Change Impact Analyzer (#1875)', () => {
  it('computes newlyEligible, newlyExcluded, and unchanged counts', () => {
    const oldRule = (a) => a.income <= 100000;
    const newRule = (a) => a.income <= 150000;
    const res = analyzeRuleChangeImpact(oldRule, newRule, [
      { income: 80000 },
      { income: 120000 },
      { income: 200000 },
    ]);
    expect(res.newlyEligible).toBe(1);
    expect(res.newlyExcluded).toBe(0);
    expect(res.unchanged).toBe(2);
  });
});

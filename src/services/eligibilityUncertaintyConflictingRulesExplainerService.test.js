import { describe, it, expect } from 'vitest';
import { eligibilityUncertaintyConflictingRulesExplainerService } from './eligibilityUncertaintyConflictingRulesExplainerService';

describe('EligibilityUncertaintyConflictingRulesExplainerService', () => {
  it('detects and explains income ceiling conflict between Central and State housing schemes', () => {
    const analysis = eligibilityUncertaintyConflictingRulesExplainerService.explainAmbiguities({
      domain: 'housing',
      reportedIncome: 380000,
      metroLocation: true
    });

    expect(analysis.hasUncertainty).toBe(true);
    expect(analysis.conflictCount).toBe(1);
    expect(analysis.conflicts[0].conflictId).toBe('income-definition-pmaw-vs-state');
    expect(analysis.conflicts[0].officialSources.length).toBe(2);
    expect(analysis.conflicts[0].resolutionAdvice).toContain('state circular SHB/REV/12-2025');
  });

  it('reports zero conflict when citizen criteria are unambiguously within bounds', () => {
    const analysis = eligibilityUncertaintyConflictingRulesExplainerService.explainAmbiguities({
      domain: 'housing',
      reportedIncome: 200000,
      metroLocation: false
    });

    expect(analysis.hasUncertainty).toBe(false);
    expect(analysis.conflictCount).toBe(0);
  });
});

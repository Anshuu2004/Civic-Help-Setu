import { describe, it, expect, beforeEach } from 'vitest';
import {
  EligibilityUncertaintyExplainerService,
  CRITERION_CERTAINTY
} from './eligibilityUncertaintyExplainerService';

describe('EligibilityUncertaintyExplainerService', () => {
  let service;

  beforeEach(() => {
    service = new EligibilityUncertaintyExplainerService();
  });

  const sampleRules = [
    {
      ruleId: 'RULE-AGE',
      label: 'Age Threshold',
      field: 'age',
      officialSourceUrl: 'https://welfare.nic.in/age-rules',
      lastVerifiedDate: '2026-10-01',
      validator: (val) => ({ passed: Number(val) >= 60, reason: 'Applicant meets age criteria 60+' })
    },
    {
      ruleId: 'RULE-DOMICILE',
      label: 'Domicile Residence Duration',
      field: 'domicileYears',
      officialSourceUrl: 'https://edistrict.nic.in/domicile',
      validator: (val) => ({ passed: Number(val) >= 5, reason: 'Minimum 5 years residence proven' })
    },
    {
      ruleId: 'RULE-LAND-CEILING',
      label: 'Agricultural Land Holding',
      field: 'landAcres',
      conflictingSources: ['State Revenue Act 2018 (Max 2.5 Acres)', 'Central Welfare Circular 2024 (Max 5.0 Acres)'],
      validator: () => ({ passed: true })
    }
  ];

  it('correctly categorizes confirmed, unknown, and conflicting criteria', () => {
    const profile = {
      age: 65
      // missing domicileYears
    };

    const res = service.explainUncertainty(sampleRules, profile);
    expect(res.success).toBe(true);
    expect(res.overallOutcome).toBe('CONDITIONAL_OR_UNCERTAIN');
    expect(res.summary.confirmedPassCount).toBe(1);
    expect(res.summary.unknownCount).toBe(1);
    expect(res.summary.conflictCount).toBe(1);

    const ageCrit = res.evaluatedCriteria.find(c => c.ruleId === 'RULE-AGE');
    expect(ageCrit.certainty).toBe(CRITERION_CERTAINTY.CONFIRMED_MET);

    const domCrit = res.evaluatedCriteria.find(c => c.ruleId === 'RULE-DOMICILE');
    expect(domCrit.certainty).toBe(CRITERION_CERTAINTY.UNKNOWN_MISSING_DATA);
    expect(domCrit.correctionPrompt).toContain('enter your Domicile');

    const landCrit = res.evaluatedCriteria.find(c => c.ruleId === 'RULE-LAND-CEILING');
    expect(landCrit.certainty).toBe(CRITERION_CERTAINTY.CONFLICTING_EVIDENCE);
    expect(landCrit.explanation).toContain('Conflicting guidelines exist');
  });

  it('surfaces prominent official disclaimer rejecting claims of final sanction', () => {
    const res = service.explainUncertainty(sampleRules, { age: 70, domicileYears: 10 });
    expect(res.statutoryDisclaimer).toContain('does NOT constitute official government approval');
  });
});

import { describe, it, expect } from 'vitest';
import { civicPolicyChangeImpactChecklistV2Service } from './civicPolicyChangeImpactChecklistV2Service';

describe('CivicPolicyChangeImpactChecklistV2Service', () => {
  it('flags digital exclusion risks and generates mandatory pre-rollout readiness checklist', () => {
    const assessment = civicPolicyChangeImpactChecklistV2Service.assessPolicyImpact({
      policyId: 'policy-prop-tax-digital-only',
      policyTitle: 'Mandatory Online Self-Assessment for Property Tax',
      addsMandatoryDigitalOnly: true,
      eliminatesPaperAlternative: true,
      officialGazetteRef: 'UDD-NOTIF-2026/89'
    });

    expect(assessment.overallRiskLevel).toBe('HIGH');
    expect(assessment.impactFlagsCount).toBeGreaterThanOrEqual(1);
    expect(assessment.impactFlags[0].riskType).toBe('DIGITAL_EXCLUSION');
    expect(assessment.preRolloutReadinessChecklist).toContain(
      'Establish offline CSC/helpdesk counter assistance before deprecating paper walk-in submissions.'
    );
  });

  it('evaluates low risk policy with standard procedures', () => {
    const assessment = civicPolicyChangeImpactChecklistV2Service.assessPolicyImpact({
      policyId: 'policy-clean-park-initiative',
      policyTitle: 'Community Composting in Ward Parks'
    });

    expect(assessment.overallRiskLevel).toBe('LOW');
    expect(assessment.impactFlagsCount).toBe(0);
  });
});

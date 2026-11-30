import { describe, it, expect, beforeEach } from 'vitest';
import {
  CivicPolicyImpactChecklistService,
  IMPACT_ITEM_STATUS,
  POLICY_CHANGE_STATUS
} from './civicPolicyImpactChecklistService';

describe('CivicPolicyImpactChecklistService', () => {
  let service;

  beforeEach(() => {
    service = new CivicPolicyImpactChecklistService();
  });

  const editor = { actorId: 'ed_pol_01', role: 'POLICY_EDITOR' };
  const reviewer = { actorId: 'rev_pol_02', role: 'POLICY_REVIEWER' };

  it('maps policy changes to downstream services and blocks publication if items remain unresolved', () => {
    service.createPolicyChange(
      'POL-INCOME-CEILING-2026',
      {
        title: 'Revision of EWS Annual Income Ceiling to ₹3,00,000',
        statutoryGazetteOrder: 'Gazette Extraordinarius 2026/P1',
        impactedEntities: [
          { entityId: 'SRV-INCOME-CERT', entityType: 'SERVICE_CATALOG_RECORD', entityTitle: 'Income Certificate Service' },
          { entityId: 'FORM-SCHOLARSHIP', entityType: 'FORM_TEMPLATE', entityTitle: 'Pre-Matric Scholarship Form' }
        ]
      },
      editor
    );

    // Publication attempt with 2 pending dependencies
    const prematurePub = service.publishPolicyChange('POL-INCOME-CEILING-2026', reviewer);
    expect(prematurePub.success).toBe(false);
    expect(prematurePub.code).toBe('UNRESOLVED_DEPENDENCIES');
    expect(prematurePub.unresolvedEntities).toEqual(['SRV-INCOME-CERT', 'FORM-SCHOLARSHIP']);
  });

  it('allows reviewers to mark entities as UPDATED_READY or MARKED_UNAFFECTED with rationale', () => {
    service.createPolicyChange(
      'POL-DISABILITY-CRITERIA',
      {
        title: 'Benchmark Disability Criteria Expansion',
        statutoryGazetteOrder: 'RPwD Rule Amendment 2026',
        impactedEntities: [
          { entityId: 'SRV-BUS-CONCESSION', entityTitle: 'Bus Pass Concession' },
          { entityId: 'SRV-WATER-TAX', entityTitle: 'Municipal Water Tax Exemption' }
        ]
      },
      editor
    );

    // Entity 1 updated
    service.reviewImpactEntity('POL-DISABILITY-CRITERIA', 'SRV-BUS-CONCESSION', IMPACT_ITEM_STATUS.UPDATED_READY, reviewer);

    // Entity 2 marked unaffected without rationale -> should fail
    const noRationale = service.reviewImpactEntity('POL-DISABILITY-CRITERIA', 'SRV-WATER-TAX', IMPACT_ITEM_STATUS.MARKED_UNAFFECTED, reviewer, '');
    expect(noRationale.success).toBe(false);
    expect(noRationale.code).toBe('RATIONALE_REQUIRED');

    // Entity 2 marked unaffected with valid rationale
    const withRationale = service.reviewImpactEntity('POL-DISABILITY-CRITERIA', 'SRV-WATER-TAX', IMPACT_ITEM_STATUS.MARKED_UNAFFECTED, reviewer, 'Water tax exemption operates under separate municipal code.');
    expect(withRationale.success).toBe(true);
    expect(withRationale.policyStatus).toBe(POLICY_CHANGE_STATUS.READY_FOR_PUBLICATION);

    // Now publication succeeds and outputs revision summary
    const pubRes = service.publishPolicyChange('POL-DISABILITY-CRITERIA', reviewer);
    expect(pubRes.success).toBe(true);
    expect(pubRes.status).toBe(POLICY_CHANGE_STATUS.PUBLISHED);
    expect(pubRes.revisionSummary.totalEntitiesAdapted).toBe(2);
  });
});

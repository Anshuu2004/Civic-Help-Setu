import { describe, it, expect, beforeEach } from 'vitest';
import { EligibilityRulesVersioningService } from './eligibilityRulesVersioningService';

describe('EligibilityRulesVersioningService', () => {
  let service;

  beforeEach(() => {
    service = new EligibilityRulesVersioningService();
  });

  const sampleRules = [
    { ruleId: 'R-AGE', field: 'age', operator: 'GTE', threshold: 18, label: 'Minimum Age 18' },
    { ruleId: 'R-INC', field: 'annualIncome', operator: 'LTE', threshold: 250000, label: 'Income <= 2.5L' }
  ];

  it('registers published rule version and resolves active version for a given date', () => {
    const res = service.registerRuleVersion(
      'IN-SCHOLARSHIP-PRE',
      {
        versionNumber: 'v1.0.0',
        effectiveFrom: '2026-01-01',
        effectiveTo: '2026-12-31',
        status: 'PUBLISHED',
        rules: sampleRules,
        sourceUrl: 'https://scholarships.gov.in/rules-2026.pdf',
        gazetteReference: 'Gazette No 44/2026'
      },
      { actorId: 'admin_1', role: 'POLICY_ADMIN' }
    );

    expect(res.success).toBe(true);

    const active = service.getActiveRuleVersion('IN-SCHOLARSHIP-PRE', '2026-06-15');
    expect(active).toBeDefined();
    expect(active.versionNumber).toBe('v1.0.0');
    expect(active.sourceUrl).toBe('https://scholarships.gov.in/rules-2026.pdf');
  });

  it('rejects overlapping effective periods for published versions', () => {
    service.registerRuleVersion(
      'IN-SCHOLARSHIP-PRE',
      {
        versionNumber: 'v1.0.0',
        effectiveFrom: '2026-01-01',
        effectiveTo: '2026-12-31',
        status: 'PUBLISHED',
        rules: sampleRules
      },
      { actorId: 'admin_1', role: 'POLICY_ADMIN' }
    );

    const overlapping = service.registerRuleVersion(
      'IN-SCHOLARSHIP-PRE',
      {
        versionNumber: 'v2.0.0',
        effectiveFrom: '2026-06-01',
        effectiveTo: '2027-06-01',
        status: 'PUBLISHED',
        rules: sampleRules
      },
      { actorId: 'admin_1', role: 'POLICY_ADMIN' }
    );

    expect(overlapping.success).toBe(false);
    expect(overlapping.code).toBe('OVERLAPPING_VERSION_PERIOD');
  });

  it('allows future drafts to be created and previewed prior to publication', () => {
    service.registerRuleVersion(
      'IN-SCHOLARSHIP-PRE',
      {
        versionNumber: 'v2.0.0-draft',
        effectiveFrom: '2027-01-01',
        status: 'DRAFT',
        rules: sampleRules
      },
      { actorId: 'admin_1', role: 'POLICY_ADMIN' }
    );

    const preview = service.previewRuleVersion('IN-SCHOLARSHIP-PRE', 'v2.0.0-draft');
    expect(preview).toBeDefined();
    expect(preview.status).toBe('DRAFT');
  });

  it('attaches exact rule version number and gazette citation to evaluation decisions', () => {
    service.registerRuleVersion(
      'IN-SCHOLARSHIP-PRE',
      {
        versionNumber: 'v1.0.0',
        effectiveFrom: '2026-01-01',
        status: 'PUBLISHED',
        rules: sampleRules,
        gazetteReference: 'Gazette Notif. 2026/G1'
      },
      { actorId: 'admin_1', role: 'POLICY_ADMIN' }
    );

    const decisionRes = service.evaluateWithVersionAttribution(
      'IN-SCHOLARSHIP-PRE',
      { age: 20, annualIncome: 200000 },
      '2026-05-01'
    );

    expect(decisionRes.success).toBe(true);
    expect(decisionRes.decision.isEligible).toBe(true);
    expect(decisionRes.decision.ruleVersionUsed).toBe('v1.0.0');
    expect(decisionRes.decision.gazetteReference).toBe('Gazette Notif. 2026/G1');

    const retrieved = service.getHistoricalDecision(decisionRes.decision.decisionId);
    expect(retrieved.ruleVersionUsed).toBe('v1.0.0');
  });
});

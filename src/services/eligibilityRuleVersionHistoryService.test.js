import { describe, it, expect, beforeEach } from 'vitest';
import { EligibilityRuleVersionHistoryService } from './eligibilityRuleVersionHistoryService';

describe('EligibilityRuleVersionHistoryService', () => {
  let service;

  beforeEach(() => {
    service = new EligibilityRuleVersionHistoryService();
  });

  const adminActor = { actorId: 'admin_policy_1', role: 'POLICY_ADMIN' };
  const sampleCriteria = [
    { name: 'Age Requirement', field: 'age', minimumThreshold: 21 },
    { name: 'Income Threshold', field: 'income', minimumThreshold: 0 }
  ];

  it('registers and resolves active eligibility rule versions for given dates', () => {
    service.createVersion(
      'IN-CIVIC-01',
      {
        versionNumber: '2026.1',
        effectiveFrom: '2026-01-01',
        effectiveTo: '2026-12-31',
        officialSourceUrl: 'https://civic.gov.in/rules2026.pdf',
        gazetteOrderNumber: 'GAZ-2026-01',
        status: 'PUBLISHED',
        criteriaList: sampleCriteria
      },
      adminActor
    );

    const active = service.getActiveVersion('IN-CIVIC-01', '2026-06-01');
    expect(active).toBeDefined();
    expect(active.versionNumber).toBe('2026.1');
    expect(active.gazetteOrderNumber).toBe('GAZ-2026-01');
  });

  it('blocks overlapping date ranges for published versions', () => {
    service.createVersion(
      'IN-CIVIC-01',
      {
        versionNumber: '2026.1',
        effectiveFrom: '2026-01-01',
        effectiveTo: '2026-12-31',
        status: 'PUBLISHED',
        criteriaList: sampleCriteria
      },
      adminActor
    );

    const overlap = service.createVersion(
      'IN-CIVIC-01',
      {
        versionNumber: '2026.2',
        effectiveFrom: '2026-07-01',
        effectiveTo: '2027-06-30',
        status: 'PUBLISHED',
        criteriaList: sampleCriteria
      },
      adminActor
    );

    expect(overlap.success).toBe(false);
    expect(overlap.code).toBe('OVERLAPPING_VERSION_DATES');
  });

  it('preserves exact rule version attribution in historical guidance records', () => {
    service.createVersion(
      'IN-CIVIC-01',
      {
        versionNumber: '2026.1',
        effectiveFrom: '2026-01-01',
        status: 'PUBLISHED',
        criteriaList: sampleCriteria,
        gazetteOrderNumber: 'GAZ-REV-99'
      },
      adminActor
    );

    const guidanceRes = service.issueGuidanceWithVersionAudit(
      'IN-CIVIC-01',
      { age: 25, income: 1000 },
      '2026-05-15'
    );

    expect(guidanceRes.success).toBe(true);
    expect(guidanceRes.guidance.ruleVersionUsed).toBe('2026.1');
    expect(guidanceRes.guidance.gazetteOrderNumber).toBe('GAZ-REV-99');

    const retrieved = service.getHistoricalGuidance(guidanceRes.guidance.guidanceId);
    expect(retrieved.ruleVersionUsed).toBe('2026.1');
  });
});

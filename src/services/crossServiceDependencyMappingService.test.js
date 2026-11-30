import { describe, it, expect, beforeEach } from 'vitest';
import { CrossServiceDependencyMappingService } from './crossServiceDependencyMappingService';

describe('CrossServiceDependencyMappingService', () => {
  let service;

  beforeEach(() => {
    service = new CrossServiceDependencyMappingService();
  });

  const adminActor = { actorId: 'admin_catalog', role: 'CATALOG_ADMIN' };

  it('configures prerequisites with verified sources and validates dependencies', () => {
    // DL Renewal depends on Medical Certificate Form 1A
    const res = service.addDependency(
      'IN-DL-RENEWAL',
      {
        prerequisiteServiceCode: 'IN-MED-CERT-1A',
        prerequisiteName: 'Medical Fitness Certificate (Form 1A)',
        sourceUrl: 'https://parivahan.gov.in/rules',
        lastVerifiedDate: '2026-10-10',
        mandatory: true
      },
      adminActor
    );

    expect(res.success).toBe(true);
    const prereqs = service.getPrerequisites('IN-DL-RENEWAL');
    expect(prereqs.length).toBe(1);
    expect(prereqs[0].prerequisiteServiceCode).toBe('IN-MED-CERT-1A');
    expect(prereqs[0].sourceUrl).toBe('https://parivahan.gov.in/rules');
  });

  it('rejects circular dependencies and self-dependencies', () => {
    // A -> B
    service.addDependency(
      'SERVICE-B',
      {
        prerequisiteServiceCode: 'SERVICE-A',
        prerequisiteName: 'Service A',
        sourceUrl: 'https://rules.gov/a'
      },
      adminActor
    );

    // B -> C
    service.addDependency(
      'SERVICE-C',
      {
        prerequisiteServiceCode: 'SERVICE-B',
        prerequisiteName: 'Service B',
        sourceUrl: 'https://rules.gov/b'
      },
      adminActor
    );

    // Attempt C -> A (creating cycle A -> B -> C -> A)
    const cycleAttempt = service.addDependency(
      'SERVICE-A',
      {
        prerequisiteServiceCode: 'SERVICE-C',
        prerequisiteName: 'Service C',
        sourceUrl: 'https://rules.gov/c'
      },
      adminActor
    );

    expect(cycleAttempt.success).toBe(false);
    expect(cycleAttempt.code).toBe('CYCLE_DETECTED');

    // Self dependency
    const selfDep = service.addDependency(
      'SERVICE-A',
      {
        prerequisiteServiceCode: 'SERVICE-A',
        prerequisiteName: 'Service A',
        sourceUrl: 'https://rules.gov/a'
      },
      adminActor
    );
    expect(selfDep.success).toBe(false);
    expect(selfDep.code).toBe('SELF_DEPENDENCY');
  });

  it('resolves execution order and flags unmet blockers', () => {
    // Income Cert -> Ration Card -> PMAY Housing
    service.addDependency(
      'IN-RATION-CARD',
      {
        prerequisiteServiceCode: 'IN-INCOME-CERT',
        prerequisiteName: 'Income Certificate',
        sourceUrl: 'https://edistrict.gov/inc'
      },
      adminActor
    );

    service.addDependency(
      'IN-PMAY-HOUSING',
      {
        prerequisiteServiceCode: 'IN-RATION-CARD',
        prerequisiteName: 'Ration Card',
        sourceUrl: 'https://pmay.gov/rules'
      },
      adminActor
    );

    // Applicant has already obtained Income Cert, but missing Ration Card
    const plan = service.resolveExecutionPlan('IN-PMAY-HOUSING', ['IN-INCOME-CERT']);

    expect(plan.success).toBe(true);
    expect(plan.isReadyToApply).toBe(false);
    expect(plan.blockerCount).toBe(1);
    expect(plan.blockers[0].missingPrerequisite).toBe('IN-RATION-CARD');
    expect(plan.recommendedExecutionOrder).toEqual(['IN-INCOME-CERT', 'IN-RATION-CARD', 'IN-PMAY-HOUSING']);
  });
});

import { describe, it, expect, beforeEach } from 'vitest';
import {
  WardIssuePrioritizationService,
  HAZARD_SAFETY_LEVELS
} from './wardIssuePrioritizationService';

describe('WardIssuePrioritizationService', () => {
  let service;

  beforeEach(() => {
    service = new WardIssuePrioritizationService();
  });

  it('ranks issues with multi-criteria explainability and transparent score breakdown', () => {
    service.registerIssue('WARD-12', {
      title: 'Park bench painting',
      hazardSafetyLevel: HAZARD_SAFETY_LEVELS.STANDARD_MAINTENANCE,
      vulnerableImpactScore: 2,
      feasibilityScore: 8
    });

    service.registerIssue('WARD-12', {
      title: 'Water stagnation near Anganwadi center',
      hazardSafetyLevel: HAZARD_SAFETY_LEVELS.HIGH_RISK,
      vulnerableImpactScore: 9,
      feasibilityScore: 6
    });

    const ranking = service.getPrioritizedIssuesForWard('WARD-12');
    expect(ranking.success).toBe(true);
    expect(ranking.prioritizedList.length).toBe(2);

    const top = ranking.prioritizedList[0];
    expect(top.title).toContain('Water stagnation');
    expect(top.compositePriorityScore).toBeGreaterThan(ranking.prioritizedList[1].compositePriorityScore);
    expect(top.scoreExplanation.safetyContribution).toBeDefined();
    expect(top.scoreExplanation.vulnerableContribution).toBeDefined();
  });

  it('triggers critical safety bypass, elevating urgent hazards regardless of low endorsements', () => {
    // Popular non-urgent issue with many endorsements
    const pop = service.registerIssue('WARD-05', {
      title: 'Decorative fountain repair',
      hazardSafetyLevel: HAZARD_SAFETY_LEVELS.STANDARD_MAINTENANCE
    });
    for (let i = 0; i < 20; i++) service.endorseIssue(pop.issueId);

    // Single urgent safety hazard reported
    service.registerIssue('WARD-05', {
      title: 'Exposed live electrical cable touching school gate',
      hazardSafetyLevel: HAZARD_SAFETY_LEVELS.LIFE_THREATENING_CRITICAL
    });

    const ranking = service.getPrioritizedIssuesForWard('WARD-05');
    const topIssue = ranking.prioritizedList[0];

    expect(topIssue.title).toContain('live electrical cable');
    expect(topIssue.isCriticalSafetyBypass).toBe(true);
    expect(topIssue.compositePriorityScore).toBe(1000);
  });

  it('consolidates duplicate community issues and increments endorsement tally', () => {
    service.registerIssue('WARD-09', { title: 'Broken streetlight corner 4' });
    const second = service.registerIssue('WARD-09', { title: 'Broken streetlight corner 4' });

    expect(second.consolidated).toBe(true);
    expect(second.totalEndorsements).toBe(2);
  });
});

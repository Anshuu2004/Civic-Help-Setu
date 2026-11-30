import { describe, it, expect, beforeEach } from 'vitest';
import { TransparentWardLevelIssuePrioritizationService } from './transparentWardLevelIssuePrioritizationService';

describe('TransparentWardLevelIssuePrioritizationService', () => {
  let service;

  beforeEach(() => {
    service = new TransparentWardLevelIssuePrioritizationService();
  });

  it('ranks open manhole near school higher than streetlight flicker with transparent breakdown', () => {
    service.registerIssue({
      issueId: 'issue-manhole-school',
      wardId: 'ward-15',
      title: 'Open manhole directly outside primary school gate',
      category: 'sanitation_safety',
      safetyScore: 10,
      nearVulnerableZone: true,
      upvotes: 25,
      daysPending: 4
    });

    service.registerIssue({
      issueId: 'issue-flickering-bulb',
      wardId: 'ward-15',
      title: 'Flickering street lamp in residential lane',
      category: 'electrical',
      safetyScore: 3,
      nearVulnerableZone: false,
      upvotes: 2,
      daysPending: 2
    });

    const ranked = service.getPrioritizedWardIssues('ward-15');
    expect(ranked.length).toBe(2);
    expect(ranked[0].issueId).toBe('issue-manhole-school');
    expect(ranked[0].priorityScore).toBeGreaterThan(ranked[1].priorityScore);
    expect(ranked[0].breakdown.safetyScore).toBeGreaterThanOrEqual(30);
    expect(ranked[0].formulaExplanation).toContain('Score =');
  });
});

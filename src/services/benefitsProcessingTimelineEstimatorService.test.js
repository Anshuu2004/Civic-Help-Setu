import { describe, it, expect } from 'vitest';
import { benefitsProcessingTimelineEstimatorService } from './benefitsProcessingTimelineEstimatorService';

describe('BenefitsProcessingTimelineEstimatorService', () => {
  it('calculates statutory and realistic timelines for income certificate', () => {
    const result = benefitsProcessingTimelineEstimatorService.estimateTimeline({
      serviceId: 'income-certificate',
      submissionDate: new Date('2026-11-01'),
      isPeakSeason: false
    });

    expect(result.serviceTitle).toBe('Income Certificate');
    expect(result.statutorySlaDays).toBe(14);
    expect(result.realisticEstimatedDays).toBe(18);
    expect(result.statutoryDeadlineDate).toBe('2026-11-15');
    expect(result.canEscalateAfter).toBe('2026-11-15');
  });

  it('adjusts turnaround during peak admission seasons with backlog multiplier', () => {
    const result = benefitsProcessingTimelineEstimatorService.estimateTimeline({
      serviceId: 'income-certificate',
      submissionDate: new Date('2026-07-01'),
      isPeakSeason: true,
      districtBacklogScore: 1.2
    });

    // 18 * 1.4 * 1.2 = 30.24 -> 30 days
    expect(result.realisticEstimatedDays).toBeGreaterThan(25);
  });

  it('throws for unknown service ID', () => {
    expect(() => {
      benefitsProcessingTimelineEstimatorService.estimateTimeline({ serviceId: 'unknown-cert' });
    }).toThrow(/Service 'unknown-cert' not found/);
  });
});

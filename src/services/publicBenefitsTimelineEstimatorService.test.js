import { describe, it, expect, beforeEach } from 'vitest';
import { PublicBenefitsTimelineEstimatorService } from './publicBenefitsTimelineEstimatorService';

describe('PublicBenefitsTimelineEstimatorService', () => {
  let service;

  beforeEach(() => {
    service = new PublicBenefitsTimelineEstimatorService({ staleThresholdDays: 120 });
  });

  const pensionBenchmark = {
    serviceTitle: 'National Old Age Pension Scheme',
    officialSourceUrl: 'https://nsap.nic.in/charter.pdf',
    sourceCitation: 'Right to Service Act (UP), Schedule 4',
    lastVerifiedDate: '2026-10-01',
    statutoryCharterDays: 45,
    stages: [
      { name: 'Document Scrutiny by BDO / EO', minDays: 5, maxDays: 10, description: 'Verification of income & age' },
      { name: 'Gram Panchayat Field Verification', minDays: 7, maxDays: 15, description: 'Patwari inquiry' },
      { name: 'District Sanction Committee', minDays: 10, maxDays: 20, description: 'Sanction letter issuance' }
    ]
  };

  it('estimates timeline range across stages with earliest and latest dates', () => {
    service.registerServiceTimeline('IN-PENSION-OAP', pensionBenchmark);

    const submissionDate = new Date('2026-11-01');
    const res = service.estimateTimeline('IN-PENSION-OAP', submissionDate, new Date('2026-11-15'));

    expect(res.success).toBe(true);
    expect(res.rangeSummary.minDays).toBe(22); // 5 + 7 + 10
    expect(res.rangeSummary.maxDays).toBe(45); // 10 + 15 + 20
    expect(res.rangeSummary.estimatedEarliestDate).toBe('2026-11-23');
    expect(res.rangeSummary.estimatedLatestDate).toBe('2026-12-16');
    expect(res.stages.length).toBe(3);
    expect(res.source.isStale).toBe(false);
    expect(res.disclaimer).toContain('does not promise or guarantee individual approval');
  });

  it('emits a visible staleness warning when benchmark data exceeds threshold', () => {
    const staleBenchmark = {
      ...pensionBenchmark,
      lastVerifiedDate: '2025-01-01' // Very old
    };
    service.registerServiceTimeline('IN-OLD-DATA', staleBenchmark);

    const res = service.estimateTimeline('IN-OLD-DATA', new Date('2026-11-01'), new Date('2026-11-15'));
    expect(res.success).toBe(true);
    expect(res.source.isStale).toBe(true);
    expect(res.source.stalenessWarning).toContain('Timeline benchmark data is');
  });

  it('returns BENCHMARK_NOT_FOUND when service is unregistered', () => {
    const res = service.estimateTimeline('IN-UNREGISTERED');
    expect(res.success).toBe(false);
    expect(res.code).toBe('BENCHMARK_NOT_FOUND');
  });
});

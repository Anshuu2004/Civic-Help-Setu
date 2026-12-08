import { describe, it, expect, beforeEach } from 'vitest';
import { CivicFeeDiscrepancyTrackerService } from './civicFeeDiscrepancyTrackerService';

describe('CivicFeeDiscrepancyTrackerService', () => {
  let service;

  beforeEach(() => {
    service = new CivicFeeDiscrepancyTrackerService();
  });

  it('tracks versioned fee schedules and computes overcharge discrepancy with statutory citation', () => {
    // 1. Initial 2024 gazette schedule
    service.registerFeeSchedule({
      serviceId: 'income-certificate',
      serviceName: 'Income Certificate',
      statutoryFeeInr: 25,
      effectiveDate: '2024-01-01',
      gazetteRef: 'GAZ-REV-2024/01',
      officialPortalUrl: 'https://edistrict.gov.in'
    });

    // 2. Revised 2026 gazette schedule
    service.registerFeeSchedule({
      serviceId: 'income-certificate',
      serviceName: 'Income Certificate',
      statutoryFeeInr: 40,
      effectiveDate: '2026-06-01',
      gazetteRef: 'GAZ-REV-2026/88',
      officialPortalUrl: 'https://edistrict.gov.in'
    });

    // Effective fee in late 2026 should be 40
    const current = service.getEffectiveFee('income-certificate', '2026-11-01');
    expect(current.statutoryFeeInr).toBe(40);
    expect(current.gazetteRef).toBe('GAZ-REV-2026/88');

    // Citizen reports being charged 100 at CSC kiosk
    const report = service.reportFeeDiscrepancy({
      serviceId: 'income-certificate',
      counterLocation: 'CSC Center Malleshwaram',
      feeDemandedInr: 100,
      receiptIssued: false,
      reporterNotes: 'Operator claimed extra printing & laminate charges.'
    });

    expect(report.isOvercharge).toBe(true);
    expect(report.discrepancyAmountInr).toBe(60);
    expect(report.statutoryReference.gazetteRef).toBe('GAZ-REV-2026/88');

    const summary = service.getDiscrepancySummary('income-certificate');
    expect(summary.totalReports).toBe(1);
    expect(summary.averageExcessDemandedInr).toBe(60);
  });
});

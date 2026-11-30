import { describe, it, expect, beforeEach } from 'vitest';
import {
  PublicProcurementMilestoneMonitorService,
  PROCUREMENT_STAGE
} from './publicProcurementMilestoneMonitorService';

describe('PublicProcurementMilestoneMonitorService', () => {
  let service;

  beforeEach(() => {
    service = new PublicProcurementMilestoneMonitorService();
  });

  it('tracks public procurement contract, flags missing fields, and logs milestone delivery', () => {
    const contract = service.registerContract({
      contractId: 'gem-contract-desks-2026',
      tenderRef: 'GEM/2026/B/8899',
      procuringDepartment: 'Department of Public Instruction',
      vendorName: 'Apex School Furniture Ltd',
      sanctionedAmountInr: 1200000,
      awardDate: '2026-08-01',
      expectedDeliveryDate: '2026-12-31',
      officialRecordUrl: 'https://gem.gov.in/contracts/8899',
      milestones: [
        { milestoneId: 'batch_1', description: 'Supply of 500 dual desks to Ward 10 Govt Schools', targetDate: '2026-10-31' },
        { milestoneId: 'batch_2', description: 'Supply of 500 dual desks to Ward 12 Govt Schools', targetDate: '2026-12-15' }
      ]
    });

    expect(contract.status).toBe(PROCUREMENT_STAGE.AWARDED);
    expect(contract.missingDataFlags.length).toBe(0);

    // Record delivery of batch 1
    service.recordMilestoneDelivery('gem-contract-desks-2026', 'batch_1', {
      verifiedDate: '2026-10-25',
      verificationNote: 'Inspection completed by Block Education Officer.',
      paymentReleasedInr: 600000
    });

    const summary = service.getContractSummary('gem-contract-desks-2026');
    expect(summary.status).toBe(PROCUREMENT_STAGE.UNDER_DELIVERY);
    expect(summary.disbursedAmountInr).toBe(600000);
    expect(summary.disbursementPercentage).toBe('50.0%');
    expect(summary.milestoneProgress).toBe('1/2');
    expect(summary.officialRecordUrl).toBe('https://gem.gov.in/contracts/8899');
  });

  it('flags missing expected delivery dates and tender references', () => {
    const incomplete = service.registerContract({
      contractId: 'contract-incomplete',
      vendorName: 'Local Contractor',
      sanctionedAmountInr: 50000,
      officialRecordUrl: 'https://etenders.gov.in'
    });

    expect(incomplete.missingDataFlags).toContain('awardDate');
    expect(incomplete.missingDataFlags).toContain('expectedDeliveryDate');
    expect(incomplete.missingDataFlags).toContain('tenderRef');
  });
});

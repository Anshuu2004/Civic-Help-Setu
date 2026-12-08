import { describe, it, expect, beforeEach } from 'vitest';
import { PublicWorksBudgetMilestoneDashboardService, PROJECT_STATUS } from './publicWorksBudgetMilestoneDashboardService';

describe('PublicWorksBudgetMilestoneDashboardService', () => {
  let service;

  beforeEach(() => {
    service = new PublicWorksBudgetMilestoneDashboardService();
  });

  it('tracks public works milestones and fund disbursement', () => {
    const project = service.registerProject({
      projectId: 'proj-stormwater-indiranagar',
      title: 'Stormwater Drain Re-modeling Indiranagar 100ft Road',
      wardId: 'ward-112',
      sanctionedBudgetInr: 25000000,
      contractorName: 'ABC Infra Consortium',
      tenderRef: 'BBMP/EE/SWD/2026/04',
      targetCompletionDate: '2027-03-31'
    });

    expect(project.status).toBe(PROJECT_STATUS.SANCTIONED);

    service.addMilestone('proj-stormwater-indiranagar', {
      milestoneId: 'm1_excavation',
      title: 'Excavation and debris clearing',
      targetDate: '2026-12-31',
      budgetSharePercent: 20
    });

    service.addMilestone('proj-stormwater-indiranagar', {
      milestoneId: 'm2_rcc_retaining',
      title: 'RCC retaining wall construction',
      targetDate: '2027-02-28',
      budgetSharePercent: 50
    });

    // Complete milestone 1
    service.completeMilestone('proj-stormwater-indiranagar', 'm1_excavation', {
      disbursementAmountInr: 5000000
    });

    const summary = service.getProjectSummary('proj-stormwater-indiranagar');
    expect(summary.status).toBe(PROJECT_STATUS.IN_PROGRESS);
    expect(summary.fundsDisbursedInr).toBe(5000000);
    expect(summary.utilizationPercentage).toBe('20.0%');
    expect(summary.milestoneProgress).toBe('1/2');
  });
});

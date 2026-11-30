import { describe, it, expect, beforeEach } from 'vitest';
import {
  CivicProjectBudgetDashboardService,
  PROJECT_STATUS
} from './civicProjectBudgetDashboardService';

describe('CivicProjectBudgetDashboardService', () => {
  let service;

  beforeEach(() => {
    service = new CivicProjectBudgetDashboardService();
  });

  const officerActor = { actorId: 'pwd_eng_01', role: 'PUBLIC_WORKS_OFFICER' };

  it('registers capital project and does not coerce missing actual expenditure to zero', () => {
    const res = service.registerProject(
      {
        projectId: 'PRJ-FLYOVER-01',
        projectName: 'Outer Ring Road Elevated Corridor',
        department: 'Public Works Department',
        sanctionedBudgetInr: 450000000, // 45 Cr
        officialSanctionOrderNumber: 'GO-PWD-2026/102',
        officialSourceUrl: 'https://pwd.state.gov.in/orders/102.pdf'
        // actualExpenditureInr is intentionally omitted
      },
      officerActor
    );

    expect(res.success).toBe(true);

    const summary = service.getProjectSummary('PRJ-FLYOVER-01');
    expect(summary.budget.sanctionedInr).toBe(450000000);
    expect(summary.budget.actualInr).toBeNull(); // Must be null, NOT 0
    expect(summary.budget.expenditureStatus).toBe('DATA_PENDING_AUDIT');
    expect(summary.budget.sourceSanctionOrder).toBe('GO-PWD-2026/102');
  });

  it('updates project progress, expenditure, and maintains attributable variation history', () => {
    service.registerProject(
      {
        projectId: 'PRJ-DRAIN-02',
        projectName: 'Monsoon Stormwater Canal Desilting',
        department: 'Irrigation & Drainage',
        sanctionedBudgetInr: 12000000
      },
      officerActor
    );

    const updateRes = service.updateProgress(
      'PRJ-DRAIN-02',
      {
        actualExpenditureInr: 6500000,
        physicalCompletionPercentage: 55,
        status: PROJECT_STATUS.UNDER_CONSTRUCTION,
        remarks: 'Phase 1 excavation completed.'
      },
      officerActor
    );

    expect(updateRes.success).toBe(true);
    expect(updateRes.actualExpenditureInr).toBe(6500000);
    expect(updateRes.physicalCompletionPercentage).toBe(55);

    const project = service.projects.get('PRJ-DRAIN-02');
    expect(project.variationHistory.length).toBe(2);
    expect(project.variationHistory[1].actor).toBe('pwd_eng_01');
  });

  it('flags budget overrun when actual expenditure exceeds sanctioned allocation', () => {
    service.registerProject(
      {
        projectId: 'PRJ-SCHOOL-03',
        projectName: 'Smart Classroom Construction',
        department: 'Basic Education',
        sanctionedBudgetInr: 1000000,
        actualExpenditureInr: 1250000
      },
      officerActor
    );

    const summary = service.getProjectSummary('PRJ-SCHOOL-03');
    expect(summary.budget.expenditureStatus).toBe('BUDGET_OVERRUN');
  });

  it('blocks unauthorized citizens from mutating project financial records', () => {
    service.registerProject(
      { projectId: 'PRJ-PARK-04', projectName: 'Ward Park', department: 'Horticulture', sanctionedBudgetInr: 500000 },
      officerActor
    );

    const attack = service.updateProgress('PRJ-PARK-04', { sanctionedBudgetInr: 99999999 }, { role: 'CITIZEN' });
    expect(attack.success).toBe(false);
    expect(attack.code).toBe('UNAUTHORIZED');
  });
});

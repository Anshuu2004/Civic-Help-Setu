import { describe, it, expect, beforeEach } from 'vitest';
import { ServiceEligibilityComparisonWorkspaceService } from './serviceEligibilityComparisonWorkspaceService.js';

describe('ServiceEligibilityComparisonWorkspaceService (#1528)', () => {
  let workspace;

  beforeEach(() => {
    workspace = new ServiceEligibilityComparisonWorkspaceService();
  });

  it('evaluates applicant profile across multiple services concurrently', () => {
    const profile = { annualIncome: 65000, age: 62, domicileState: 'DELHI' };
    const services = [
      {
        id: 'delhi-old-age-pension',
        name: 'Delhi Senior Citizen Pension',
        criteria: { minAge: 60, maxIncome: 100000, domicileRequired: true, domicileState: 'DELHI' }
      },
      {
        id: 'up-old-age-pension',
        name: 'UP Vridhavastha Pension',
        criteria: { minAge: 60, maxIncome: 50000, domicileRequired: true, domicileState: 'UP' }
      }
    ];

    const session = workspace.evaluateEligibilityComparison(profile, services);

    expect(session.evaluationId).toMatch(/^ELG-CMP-[A-F0-9]{12}$/);
    expect(session.eligibleCount).toBe(1);

    const delhiEval = session.evaluations.find(e => e.serviceId === 'delhi-old-age-pension');
    expect(delhiEval.isEligible).toBe(true);

    const upEval = session.evaluations.find(e => e.serviceId === 'up-old-age-pension');
    expect(upEval.isEligible).toBe(false);
    expect(upEval.disqualifications.length).toBe(2); // income & domicile
  });
});

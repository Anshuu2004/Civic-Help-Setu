import { describe, it, expect } from 'vitest';
import { runBenefitApplicationSimulation } from './benefitApplicationSimulationSandboxService';

describe('Public Benefit Application Simulation Sandbox (#1878)', () => {
  it('simulates application readiness without persisting to database', () => {
    const res = runBenefitApplicationSimulation('pm-kisan', { stateCode: 'UP', annualIncome: 120000 });
    expect(res.simulationMode).toBe(true);
    expect(res.persistedToDatabase).toBe(false);
    expect(res.readyToApply).toBe(true);
  });

  it('identifies missing required fields in sandbox', () => {
    const res = runBenefitApplicationSimulation('pm-kisan', {});
    expect(res.readyToApply).toBe(false);
    expect(res.missingFields).toEqual(['stateCode', 'annualIncome']);
  });
});

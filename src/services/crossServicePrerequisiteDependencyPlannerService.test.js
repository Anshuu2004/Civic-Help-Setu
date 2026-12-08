import { describe, it, expect } from 'vitest';
import { crossServicePrerequisiteDependencyPlannerService } from './crossServicePrerequisiteDependencyPlannerService';

describe('CrossServicePrerequisiteDependencyPlannerService', () => {
  it('correctly resolves dependencies in topological order for complex scholarship application', () => {
    const plan = crossServicePrerequisiteDependencyPlannerService.generatePrerequisitePlan('post-matric-scholarship', []);
    
    expect(plan.targetServiceId).toBe('post-matric-scholarship');
    expect(plan.executionPath.length).toBeGreaterThanOrEqual(4);

    // Target service must appear at the final position of topological execution
    const lastStep = plan.executionPath[plan.executionPath.length - 1];
    expect(lastStep.id).toBe('post-matric-scholarship');
    expect(lastStep.isTargetGoal).toBe(true);

    // Leaf nodes should be actionable right away
    expect(plan.actionableNow.some(a => a.id === 'ration-card-or-utility')).toBe(true);
  });

  it('marks possessed documents as completed and shortens actionable path', () => {
    const alreadyPossessed = ['ration-card-or-utility', 'birth-cert', 'salary-slip-or-it-return', 'caste-proof-family', 'college-admission-receipt'];
    const plan = crossServicePrerequisiteDependencyPlannerService.generatePrerequisitePlan('post-matric-scholarship', alreadyPossessed);

    const incomeStep = plan.executionPath.find(p => p.id === 'income-cert');
    expect(incomeStep.isCompleted).toBe(false);

    // With base docs possessed, Income Certificate should be unlocked/actionable
    expect(plan.actionableNow.some(a => a.id === 'income-cert')).toBe(true);
  });

  it('throws an error for non-existent service ID', () => {
    expect(() => {
      crossServicePrerequisiteDependencyPlannerService.generatePrerequisitePlan('invalid-service-xyz');
    }).toThrow(/Target civic service 'invalid-service-xyz' not found/);
  });
});

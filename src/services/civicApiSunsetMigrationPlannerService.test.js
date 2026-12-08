import { describe, it, expect } from 'vitest';
import { createApiSunsetPlan } from './civicApiSunsetMigrationPlannerService';

describe('Civic API Version Sunset Migration Planner (#1886)', () => {
  it('approves sunset plan when notice window is >= 90 days', () => {
    const plan = createApiSunsetPlan({
      apiVersion: 'v1',
      replacementVersion: 'v2',
      announcedAt: '2026-01-01T00:00:00Z',
      sunsetDate: '2026-05-01T00:00:00Z',
    });
    expect(plan.meetsMinimumNotice).toBe(true);
    expect(plan.readyForDeprecation).toBe(true);
  });

  it('blocks sunset plan when notice window is < 90 days', () => {
    const plan = createApiSunsetPlan({
      apiVersion: 'v1',
      replacementVersion: 'v2',
      announcedAt: '2026-03-01T00:00:00Z',
      sunsetDate: '2026-04-01T00:00:00Z',
    });
    expect(plan.meetsMinimumNotice).toBe(false);
    expect(plan.readyForDeprecation).toBe(false);
  });
});

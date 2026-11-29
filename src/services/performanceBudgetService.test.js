import { describe, it, expect } from 'vitest';
import {
  listPerformanceBudgets,
  evaluatePerformanceRegression,
  updatePerformanceBudget,
  getPerformanceBudgetAuditLog,
  hasForbiddenPII,
} from './performanceBudgetService.js';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

describe('performanceBudgetService', () => {
  it('evaluates pass, warning, and blocked regression gates against budgets and baselines', () => {
    const storage = makeMemoryStorage();
    expect(listPerformanceBudgets(storage).length).toBeGreaterThanOrEqual(5);

    const passRes = evaluatePerformanceRegression({
      measurements: { initial_bundle_gzip_kb: 200, api_p95_latency_ms: 150, lcp_ms: 1800, cls_score: 0.03 },
      storage,
    });
    expect(passRes.ok).toBe(true);
    expect(passRes.gateStatus).toBe('passed');

    // Exceeds budget -> blocked
    const failBudget = evaluatePerformanceRegression({
      measurements: { initial_bundle_gzip_kb: 310, api_p95_latency_ms: 150 },
      storage,
    });
    expect(failBudget.ok).toBe(true);
    expect(failBudget.gateStatus).toBe('blocked');
    expect(failBudget.failCount).toBe(1);

    // Within absolute budget (240 <= 260) but >15% regression vs baseline (180 -> 240 = +33.3%) -> blocked
    const failBaseline = evaluatePerformanceRegression({
      measurements: { initial_bundle_gzip_kb: 240 },
      baselineMeasurements: { initial_bundle_gzip_kb: 180 },
      storage,
    });
    expect(failBaseline.ok).toBe(true);
    expect(failBaseline.gateStatus).toBe('blocked');
    expect(failBaseline.checks[0].regressionDetected).toBe(true);
  });

  it('enforces admin/maintainer authorization, validates numeric inputs, and rejects PII', () => {
    const storage = makeMemoryStorage();
    expect(hasForbiddenPII('1234 5678 9012')).toBe(true);

    const negative = evaluatePerformanceRegression({
      measurements: { api_p95_latency_ms: -50 },
      storage,
    });
    expect(negative.ok).toBe(false);
    expect(negative.code).toBe(400);

    const citizenUpdate = updatePerformanceBudget({
      metricId: 'lcp_ms',
      actorId: 'citizen-1',
      role: 'citizen',
      maxBudget: 2000,
      storage,
    });
    expect(citizenUpdate.ok).toBe(false);
    expect(citizenUpdate.code).toBe(403);

    const maintUpdate = updatePerformanceBudget({
      metricId: 'lcp_ms',
      actorId: 'maint-1',
      role: 'maintainer',
      maxBudget: 2200,
      warningRatio: 0.85,
      storage,
    });
    expect(maintUpdate.ok).toBe(true);

    const audit = getPerformanceBudgetAuditLog({ actorId: 'maint-1', role: 'maintainer', storage });
    expect(audit.ok).toBe(true);
    expect(audit.entries).toHaveLength(1);
  });
});

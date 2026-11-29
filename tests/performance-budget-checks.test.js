import { describe, it, expect } from 'vitest';
import handler from '../api/_lib/handlers/performance-budget-checks.js';

function mockRes() {
  const out = { statusCode: 200, body: null };
  return {
    status(code) {
      out.statusCode = code;
      return this;
    },
    json(payload) {
      out.body = payload;
      return out;
    },
  };
}

describe('performance-budget-checks API handler', () => {
  it('lists budgets, evaluates regression checks, and rejects invalid/PII payloads (400)', async () => {
    const budgets = await handler({ method: 'GET', url: '/budgets', headers: {} }, mockRes());
    expect(budgets.statusCode).toBe(200);
    expect(budgets.body.budgets.length).toBeGreaterThanOrEqual(5);

    const check = await handler(
      {
        method: 'POST',
        url: '/check',
        headers: {},
        body: { measurements: { api_p95_latency_ms: 450 } },
      },
      mockRes()
    );
    expect(check.statusCode).toBe(200);
    expect(check.body.gateStatus).toBe('blocked');

    const pii = await handler(
      {
        method: 'POST',
        url: '/check',
        headers: {},
        body: { measurements: { aadhaar: '1234 5678 9012' } },
      },
      mockRes()
    );
    expect(pii.statusCode).toBe(400);
    expect(pii.body.error).toBe('pii_rejected');
  });

  it('enforces authentication (401) and maintainer role (403) on budget updates', async () => {
    const unauth = await handler(
      { method: 'POST', url: '/budgets', headers: {}, body: { metricId: 'lcp_ms', maxBudget: 2000 } },
      mockRes()
    );
    expect(unauth.statusCode).toBe(401);

    const citizen = await handler(
      {
        method: 'POST',
        url: '/budgets',
        headers: { 'x-user-id': 'citizen-1', 'x-user-role': 'citizen' },
        body: { metricId: 'lcp_ms', maxBudget: 2000 },
      },
      mockRes()
    );
    expect(citizen.statusCode).toBe(403);
  });
});

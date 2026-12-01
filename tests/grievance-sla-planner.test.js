import { describe, it, expect, beforeEach } from 'vitest';
import handler from '../api/_lib/handlers/grievance-sla-planner.js';
import { clearGrievanceSlaForTesting } from '../src/services/grievanceSlaBreachPlannerService.js';

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

describe('grievance-sla-planner API handler', () => {
  beforeEach(() => {
    clearGrievanceSlaForTesting();
  });

  it('creates SLA breach plan, enforces user confirmation on /resolve, and rejects PII', async () => {
    const piiRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/grievance-sla-planner/plan',
        headers: {},
        body: {
          grievanceId: 'grv-300',
          filingDate: '2026-10-01',
          citizenNotes: 'Contact test@example.com',
        },
      },
      piiRes
    );
    expect(piiRes.statusCode).toBe(400);
    expect(piiRes.body.error).toBe('pii_rejected');

    const planRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/grievance-sla-planner/plan',
        headers: {},
        body: {
          grievanceId: 'grv-300',
          jurisdiction: 'National (CPGRAMS)',
          filingDate: '2026-10-01',
          nowMs: Date.parse('2026-11-01T00:00:00Z'),
        },
      },
      planRes
    );
    expect(planRes.statusCode).toBe(200);
    expect(planRes.body.plan.clock.breached).toBe(true);

    const unconfirmedResolve = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/grievance-sla-planner/resolve',
        headers: {},
        body: { grievanceId: 'grv-300', userConfirmed: false },
      },
      unconfirmedResolve
    );
    expect(unconfirmedResolve.statusCode).toBe(400);
    expect(unconfirmedResolve.body.error).toBe('user_confirmation_required');

    const confirmedResolve = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/grievance-sla-planner/resolve',
        headers: {},
        body: { grievanceId: 'grv-300', userConfirmed: true },
      },
      confirmedResolve
    );
    expect(confirmedResolve.statusCode).toBe(200);
    expect(confirmedResolve.body.plan.status).toBe('resolved');
  });

  it('enforces admin auth on POST /rule and returns audit log', async () => {
    const unauthRule = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/grievance-sla-planner/rule',
        headers: {},
        body: { jurisdiction: 'Delhi (PGMS)', slaDays: 14, escalationAuthority: 'Commissioner' },
      },
      unauthRule
    );
    expect(unauthRule.statusCode).toBe(401);

    const okRule = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/grievance-sla-planner/rule',
        headers: { 'x-actor-role': 'admin' },
        body: {
          jurisdiction: 'Delhi (PGMS)',
          slaDays: 14,
          escalationAuthority: 'Commissioner',
          officialSourceUrl: 'https://pgms.delhi.gov.in',
        },
      },
      okRule
    );
    expect(okRule.statusCode).toBe(200);

    const logRes = makeRes();
    await handler(
      { method: 'GET', url: '/api/grievance-sla-planner/audit-log', headers: { 'x-actor-role': 'admin' } },
      logRes
    );
    expect(logRes.statusCode).toBe(200);
    expect(logRes.body.entries.length).toBe(1);
  });
});

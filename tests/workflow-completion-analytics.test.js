import { describe, it, expect, beforeEach } from 'vitest';
import handler, { resetWorkflowAnalyticsForTesting } from '../api/_lib/handlers/workflow-completion-analytics.js';

function createMockRes() {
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
    }
  };
}

describe('workflow-completion-analytics API handler', () => {
  beforeEach(() => {
    resetWorkflowAnalyticsForTesting();
  });

  it('prohibits identifiers/session replay, respects opt-out, and enforces maintainer auth on summary & policy', async () => {
    const replayRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/workflow-completion-analytics/event',
        headers: { 'x-forwarded-for': '10.16.0.1' },
        body: {
          workflowKey: 'certificate_readiness',
          stepKey: 'select_type',
          sessionReplay: { mouseEvents: [] }
        }
      },
      replayRes
    );
    expect(replayRes.statusCode).toBe(400);
    expect(replayRes.body.error).toBe('prohibited_tracking_or_identifier');

    const optOutRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/workflow-completion-analytics/event',
        headers: { 'x-forwarded-for': '10.16.0.2' },
        body: {
          workflowKey: 'certificate_readiness',
          stepKey: 'select_type',
          optInAnalytics: false
        }
      },
      optOutRes
    );
    expect(optOutRes.statusCode).toBe(201);
    expect(optOutRes.body.recorded).toBe(false);

    for (let i = 0; i < 10; i += 1) {
      await handler(
        {
          method: 'POST',
          url: '/api/workflow-completion-analytics/event',
          headers: { 'x-forwarded-for': '10.16.0.3' },
          body: {
            workflowKey: 'certificate_readiness',
            stepKey: 'select_type',
            outcome: 'entered'
          }
        },
        createMockRes()
      );
    }

    const unauthSummary = createMockRes();
    await handler(
      {
        method: 'GET',
        url: '/api/workflow-completion-analytics/summary',
        headers: { 'x-forwarded-for': '10.16.0.4' }
      },
      unauthSummary
    );
    expect(unauthSummary.statusCode).toBe(401);

    const citizenSummary = createMockRes();
    await handler(
      {
        method: 'GET',
        url: '/api/workflow-completion-analytics/summary',
        headers: { 'x-forwarded-for': '10.16.0.5' },
        auth: { userId: 'u1', role: 'citizen' }
      },
      citizenSummary
    );
    expect(citizenSummary.statusCode).toBe(403);

    const maintainer = { userId: 'm1', role: 'maintainer' };
    const okSummary = createMockRes();
    await handler(
      {
        method: 'GET',
        url: '/api/workflow-completion-analytics/summary',
        headers: { 'x-forwarded-for': '10.16.0.6' },
        auth: maintainer
      },
      okSummary
    );
    expect(okSummary.statusCode).toBe(200);
    expect(okSummary.body.steps[0].entered).toBe(10);

    const policyRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/workflow-completion-analytics/policy',
        headers: { 'x-forwarded-for': '10.16.0.7' },
        auth: maintainer,
        body: { minCohortThreshold: 15, retentionDays: 14 }
      },
      policyRes
    );
    expect(policyRes.statusCode).toBe(200);
    expect(policyRes.body.minCohortThreshold).toBe(15);

    const auditRes = createMockRes();
    await handler(
      {
        method: 'GET',
        url: '/api/workflow-completion-analytics/audit-log',
        headers: { 'x-forwarded-for': '10.16.0.8' },
        auth: maintainer
      },
      auditRes
    );
    expect(auditRes.statusCode).toBe(200);
    expect(auditRes.body.auditLog).toHaveLength(1);
  });
});

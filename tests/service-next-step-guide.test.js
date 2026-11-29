import { describe, it, expect } from 'vitest';
import handler from '../api/_lib/handlers/service-next-step-guide.js';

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

describe('service-next-step-guide API handler', () => {
  it('lists rules, evaluates next steps, and rejects PII (400)', async () => {
    const rules = await handler({ method: 'GET', url: '/rules', headers: {} }, mockRes());
    expect(rules.statusCode).toBe(200);
    expect(rules.body.rules.length).toBeGreaterThanOrEqual(4);

    const evalRes = await handler(
      {
        method: 'POST',
        url: '/evaluate',
        headers: {},
        body: {
          serviceId: 'birth-certificate',
          context: { hasRequiredDocuments: false, submissionMode: 'online', applicationStatus: 'none' },
        },
      },
      mockRes()
    );
    expect(evalRes.statusCode).toBe(200);
    expect(evalRes.body.nextSteps.length).toBeGreaterThanOrEqual(2);

    const pii = await handler(
      {
        method: 'POST',
        url: '/evaluate',
        headers: {},
        body: { serviceId: 'birth-certificate', context: { note: 'Aadhaar 1234 5678 9012' } },
      },
      mockRes()
    );
    expect(pii.statusCode).toBe(400);
    expect(pii.body.error).toBe('pii_rejected');
  });

  it('enforces authentication (401) and admin role (403) on rule updates', async () => {
    const unauth = await handler(
      { method: 'POST', url: '/rules', headers: {}, body: { ruleId: 'gather_documents', enabled: false } },
      mockRes()
    );
    expect(unauth.statusCode).toBe(401);

    const citizen = await handler(
      {
        method: 'POST',
        url: '/rules',
        headers: { 'x-user-id': 'citizen-1', 'x-user-role': 'citizen' },
        body: { ruleId: 'gather_documents', enabled: false },
      },
      mockRes()
    );
    expect(citizen.statusCode).toBe(403);
  });
});

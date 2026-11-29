import { describe, it, expect } from 'vitest';
import handler from '../api/_lib/handlers/catalog-completeness-score.js';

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

describe('catalog-completeness-score API handler', () => {
  it('evaluates catalog completeness on GET / and enforces auth/role on weights', async () => {
    const evalRes = await handler({ method: 'GET', url: '/', headers: {}, query: {} }, mockRes());
    expect(evalRes.statusCode).toBe(200);
    expect(evalRes.body.totalServices).toBeGreaterThan(0);

    const unauth = await handler(
      { method: 'POST', url: '/weights', headers: {}, body: {} },
      mockRes()
    );
    expect(unauth.statusCode).toBe(401);

    const citizen = await handler(
      {
        method: 'POST',
        url: '/weights',
        headers: { 'x-user-id': 'citizen-1', 'x-user-role': 'citizen' },
        body: {},
      },
      mockRes()
    );
    expect(citizen.statusCode).toBe(403);
  });

  it('rejects PII (400) and allows admin weight updates', async () => {
    const pii = await handler(
      {
        method: 'POST',
        url: '/weights',
        headers: { 'x-user-id': 'admin-1', 'x-user-role': 'admin' },
        body: { note: 'Aadhaar 1234 5678 9012' },
      },
      mockRes()
    );
    expect(pii.statusCode).toBe(400);
    expect(pii.body.error).toBe('pii_rejected');

    const okWeights = await handler(
      {
        method: 'POST',
        url: '/weights',
        headers: { 'x-user-id': 'admin-1', 'x-user-role': 'admin' },
        body: {
          weights: {
            official_source_citation: 30,
            jurisdiction_and_department: 20,
            procedural_steps: 20,
            document_checklist: 20,
            fees_and_timeline: 10,
          },
        },
      },
      mockRes()
    );
    expect(okWeights.statusCode).toBe(200);
  });
});

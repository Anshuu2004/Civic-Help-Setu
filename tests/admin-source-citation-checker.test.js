import { describe, it, expect } from 'vitest';
import handler from '../api/_lib/handlers/admin-source-citation-checker.js';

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

describe('admin-source-citation-checker API handler', () => {
  it('enforces authentication (401), admin role (403), and zero-PII validation (400)', async () => {
    const unauth = await handler({ method: 'GET', url: '/', headers: {} }, mockRes());
    expect(unauth.statusCode).toBe(401);

    const citizen = await handler(
      { method: 'GET', url: '/', headers: { 'x-user-id': 'citizen-1', 'x-user-role': 'citizen' } },
      mockRes()
    );
    expect(citizen.statusCode).toBe(403);

    const pii = await handler(
      {
        method: 'POST',
        url: '/review',
        headers: { 'x-user-id': 'admin-1', 'x-user-role': 'admin' },
        body: { serviceId: 'svc-1', note: 'Aadhaar 1234 5678 9012' },
      },
      mockRes()
    );
    expect(pii.statusCode).toBe(400);
    expect(pii.body.error).toBe('pii_rejected');
  });

  it('runs citation audit and records admin review', async () => {
    const audit = await handler(
      { method: 'GET', url: '/', headers: { 'x-user-id': 'admin-1', 'x-user-role': 'admin' } },
      mockRes()
    );
    expect(audit.statusCode).toBe(200);
    expect(audit.body.totalScanned).toBeGreaterThan(0);

    const rev = await handler(
      {
        method: 'POST',
        url: '/review',
        headers: { 'x-user-id': 'admin-1', 'x-user-role': 'admin' },
        body: {
          serviceId: 'svc-test',
          sourceUrl: 'https://india.gov.in/',
          jurisdiction: 'India',
          effectiveDate: '2026-01-01',
        },
      },
      mockRes()
    );
    expect(rev.statusCode).toBe(200);
    expect(rev.body.review.decision).toBe('approved');
  });
});

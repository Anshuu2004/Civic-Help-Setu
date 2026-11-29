import { describe, it, expect } from 'vitest';
import handler from '../api/_lib/handlers/official-url-validator.js';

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

describe('official-url-validator API handler', () => {
  it('validates single URLs, runs batch check on GET /, and rejects PII (400)', async () => {
    const batch = await handler({ method: 'GET', url: '/', headers: {} }, mockRes());
    expect(batch.statusCode).toBe(200);
    expect(batch.body.totalChecked).toBeGreaterThan(0);

    const val = await handler(
      { method: 'POST', url: '/validate', headers: {}, body: { url: 'https://india.gov.in/' } },
      mockRes()
    );
    expect(val.statusCode).toBe(200);
    expect(val.body.status).toBe('valid_official');

    const pii = await handler(
      {
        method: 'POST',
        url: '/validate',
        headers: {},
        body: { url: 'https://india.gov.in/', note: 'Aadhaar 1234 5678 9012' },
      },
      mockRes()
    );
    expect(pii.statusCode).toBe(400);
    expect(pii.body.error).toBe('pii_rejected');
  });

  it('enforces authentication (401) and admin role (403) on domain allowlisting', async () => {
    const unauth = await handler(
      { method: 'POST', url: '/domains', headers: {}, body: { domain: 'crstn.org' } },
      mockRes()
    );
    expect(unauth.statusCode).toBe(401);

    const citizen = await handler(
      {
        method: 'POST',
        url: '/domains',
        headers: { 'x-user-id': 'citizen-1', 'x-user-role': 'citizen' },
        body: { domain: 'crstn.org' },
      },
      mockRes()
    );
    expect(citizen.statusCode).toBe(403);
  });
});

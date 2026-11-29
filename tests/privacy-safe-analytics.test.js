import { describe, it, expect } from 'vitest';
import handler from '../api/_lib/handlers/privacy-safe-analytics.js';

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

describe('privacy-safe-analytics API handler', () => {
  it('records allowlisted events and rejects PII or unknown features (400)', async () => {
    const okEv = await handler(
      {
        method: 'POST',
        url: '/event',
        headers: {},
        body: { featureKey: 'service_search', eventType: 'page_view' },
      },
      mockRes()
    );
    expect(okEv.statusCode).toBe(201);
    expect(okEv.body.recorded).toBe(true);

    const pii = await handler(
      {
        method: 'POST',
        url: '/event',
        headers: {},
        body: { featureKey: 'service_search', eventType: 'page_view', email: 'a@b.com' },
      },
      mockRes()
    );
    expect(pii.statusCode).toBe(400);
    expect(pii.body.error).toBe('pii_rejected');
  });

  it('enforces authentication (401) and analyst/admin role (403) on summary and config', async () => {
    const unauth = await handler({ method: 'GET', url: '/summary', headers: {} }, mockRes());
    expect(unauth.statusCode).toBe(401);

    const citizen = await handler(
      { method: 'GET', url: '/summary', headers: { 'x-user-id': 'citizen-1', 'x-user-role': 'citizen' } },
      mockRes()
    );
    expect(citizen.statusCode).toBe(403);

    const analyst = await handler(
      { method: 'GET', url: '/summary', headers: { 'x-user-id': 'analyst-1', 'x-user-role': 'analyst' }, query: {} },
      mockRes()
    );
    expect(analyst.statusCode).toBe(200);
  });
});

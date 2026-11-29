import { describe, it, expect } from 'vitest';
import handler from '../api/_lib/handlers/stale-data-alerts.js';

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

describe('stale-data-alerts API handler', () => {
  it('scans records on GET /, enforces 401 on mutations, and rejects PII (400)', async () => {
    const scan = await handler({ method: 'GET', url: '/', headers: {}, query: {} }, mockRes());
    expect(scan.statusCode).toBe(200);
    expect(scan.body.totalScanned).toBeGreaterThan(0);

    const unauth = await handler(
      { method: 'POST', url: '/citizen-tip', headers: {}, body: { recordId: 'svc-1', note: 'Old' } },
      mockRes()
    );
    expect(unauth.statusCode).toBe(401);

    const pii = await handler(
      {
        method: 'POST',
        url: '/citizen-tip',
        headers: { 'x-user-id': 'citizen-1' },
        body: { recordId: 'svc-1', note: 'Aadhaar 1234 5678 9012' },
      },
      mockRes()
    );
    expect(pii.statusCode).toBe(400);
    expect(pii.body.error).toBe('pii_rejected');
  });

  it('enforces maintainer role on window updates and reverification (403 -> 200)', async () => {
    const citizenAttempt = await handler(
      {
        method: 'POST',
        url: '/windows',
        headers: { 'x-user-id': 'citizen-1', 'x-user-role': 'citizen' },
        body: { category: 'service_guides', warningDays: 15, staleDays: 30, criticalDays: 60 },
      },
      mockRes()
    );
    expect(citizenAttempt.statusCode).toBe(403);

    const maintUpdate = await handler(
      {
        method: 'POST',
        url: '/windows',
        headers: { 'x-user-id': 'maint-1', 'x-user-role': 'maintainer' },
        body: { category: 'service_guides', warningDays: 15, staleDays: 30, criticalDays: 60 },
      },
      mockRes()
    );
    expect(maintUpdate.statusCode).toBe(200);
    expect(maintUpdate.body.windowConfig.staleDays).toBe(30);
  });
});

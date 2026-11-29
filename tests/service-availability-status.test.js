import { describe, it, expect } from 'vitest';
import handler from '../api/_lib/handlers/service-availability-status.js';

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

describe('service-availability-status API handler', () => {
  it('allows public GET snapshot, enforces 401 on mutations, and rejects PII (400)', async () => {
    const getSnap = await handler({ method: 'GET', url: '/', headers: {} }, mockRes());
    expect(getSnap.statusCode).toBe(200);
    expect(getSnap.body.overallStatus).toBe('operational');

    const unauth = await handler(
      { method: 'POST', url: '/citizen-signal', headers: {}, body: { note: 'Down' } },
      mockRes()
    );
    expect(unauth.statusCode).toBe(401);

    const pii = await handler(
      {
        method: 'POST',
        url: '/citizen-signal',
        headers: { 'x-user-id': 'citizen-api-1' },
        body: { note: 'Aadhaar 1234 5678 9012' },
      },
      mockRes()
    );
    expect(pii.statusCode).toBe(400);
    expect(pii.body.error).toBe('pii_rejected');
  });

  it('enforces maintainer role authorization (403) and supports incident lifecycle', async () => {
    const citizenAttempt = await handler(
      {
        method: 'POST',
        url: '/incidents',
        headers: { 'x-user-id': 'citizen-api-1', 'x-user-role': 'citizen' },
        body: { title: 'Fake outage', componentStatus: 'major_outage' },
      },
      mockRes()
    );
    expect(citizenAttempt.statusCode).toBe(403);

    const maintInc = await handler(
      {
        method: 'POST',
        url: '/incidents',
        headers: { 'x-user-id': 'maint-api-1', 'x-user-role': 'maintainer' },
        body: { title: 'API Gateway Latency', componentId: 'CIVIC_SEARCH', componentStatus: 'degraded' },
      },
      mockRes()
    );
    expect(maintInc.statusCode).toBe(201);

    const resolveInc = await handler(
      {
        method: 'POST',
        url: '/incidents/resolve',
        headers: { 'x-user-id': 'maint-api-1', 'x-user-role': 'maintainer' },
        body: { incidentId: maintInc.body.incident.incidentId },
      },
      mockRes()
    );
    expect(resolveInc.statusCode).toBe(200);
    expect(resolveInc.body.incident.status).toBe('resolved');
  });
});


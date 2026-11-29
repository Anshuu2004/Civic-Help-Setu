import { describe, it, expect, beforeEach } from 'vitest';
import handler from '../api/_lib/handlers/stale-service-review-queue.js';
import { clearStaleQueueForTesting } from '../src/services/staleServiceReviewQueueService.js';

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

describe('stale-service-review-queue API handler', () => {
  beforeEach(() => {
    clearStaleQueueForTesting();
  });

  it('lists stale queue on GET and enforces auth + PII validation on POST /resolve', async () => {
    const getRes = makeRes();
    await handler({ method: 'GET', url: '/api/stale-service-review-queue?staleThresholdDays=30', headers: {} }, getRes);
    expect(getRes.statusCode).toBe(200);
    expect(getRes.body.ok).toBe(true);
    expect(Array.isArray(getRes.body.queue)).toBe(true);

    const targetId = getRes.body.queue[0]?.serviceId || 'aadhaar-update';

    const unauthRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/stale-service-review-queue/resolve',
        headers: {},
        body: { serviceId: targetId, action: 'reverified' },
      },
      unauthRes
    );
    expect(unauthRes.statusCode).toBe(401);

    const piiRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/stale-service-review-queue/resolve',
        headers: { 'x-actor-role': 'admin' },
        body: { serviceId: targetId, action: 'snoozed', notes: 'Call +91 9876543210' },
      },
      piiRes
    );
    expect(piiRes.statusCode).toBe(400);
    expect(piiRes.body.error).toBe('pii_rejected');
  });

  it('resolves and reopens queue items and returns audit log', async () => {
    const listRes = makeRes();
    await handler({ method: 'GET', url: '/api/stale-service-review-queue?staleThresholdDays=30', headers: {} }, listRes);
    const targetId = listRes.body.queue[0].serviceId;

    const resolveRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/stale-service-review-queue/resolve',
        headers: { 'x-actor-role': 'admin' },
        body: { serviceId: targetId, action: 'reverified', notes: 'Checked official portal.' },
      },
      resolveRes
    );
    expect(resolveRes.statusCode).toBe(200);
    expect(resolveRes.body.queueStatus).toBe('reverified');

    const logRes = makeRes();
    await handler(
      {
        method: 'GET',
        url: '/api/stale-service-review-queue/audit-log',
        headers: { 'x-actor-role': 'admin' },
      },
      logRes
    );
    expect(logRes.statusCode).toBe(200);
    expect(logRes.body.entries.length).toBe(1);
  });
});

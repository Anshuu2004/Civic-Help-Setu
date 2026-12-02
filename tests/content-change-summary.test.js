import { describe, it, expect, beforeEach } from 'vitest';
import handler, {
  resetContentChangeSummaryForTesting
} from '../api/_lib/handlers/content-change-summary.js';

function createMockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) {
      this.headers[k] = v;
    },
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

describe('content-change-summary API handler (#1957)', () => {
  beforeEach(() => {
    resetContentChangeSummaryForTesting();
  });

  it('enforces maintainer auth and records/lists field-level public diffs without personal data', async () => {
    const unauth = createMockRes();
    await handler({ method: 'GET', url: '/api/content-change-summary/history', headers: {} }, unauth);
    expect(unauth.statusCode).toBe(401);

    const forbidden = createMockRes();
    await handler(
      {
        method: 'GET',
        url: '/api/content-change-summary/history',
        headers: { 'x-user-id': 'cit-1', 'x-user-role': 'citizen' }
      },
      forbidden
    );
    expect(forbidden.statusCode).toBe(403);

    const recRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/content-change-summary/record',
        headers: {
          'x-user-id': 'maint-1',
          'x-user-role': 'maintainer',
          'x-audit-policy-permits-actor': 'true'
        },
        body: {
          serviceId: 'birth-certificate',
          previousRecord: { fees: 'Free', aadhaar: '123456789012' },
          currentRecord: { fees: '₹100', lastReviewedAt: '2026-11-10' }
        }
      },
      recRes
    );
    expect(recRes.statusCode).toBe(201);
    expect(recRes.body.entry.changedBy).toEqual({ actorId: 'maint-1', role: 'maintainer' });
    expect(JSON.stringify(recRes.body)).not.toContain('123456789012');

    const histRes = createMockRes();
    await handler(
      {
        method: 'GET',
        url: '/api/content-change-summary/history',
        query: { serviceId: 'birth-certificate' },
        headers: { 'x-user-id': 'maint-1', 'x-user-role': 'maintainer' }
      },
      histRes
    );
    expect(histRes.statusCode).toBe(200);
    expect(histRes.body.entries).toHaveLength(1);
  });
});

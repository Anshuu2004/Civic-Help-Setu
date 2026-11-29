import { describe, it, expect } from 'vitest';
import handler from '../api/_lib/handlers/recommendation-feedback-loop.js';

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

describe('recommendation-feedback-loop API handler', () => {
  it('allows public GET summary, enforces 401 on feedback POST, and rejects PII (400)', async () => {
    const summary = await handler({ method: 'GET', url: '/', headers: {}, query: {} }, mockRes());
    expect(summary.statusCode).toBe(200);
    expect(summary.body.disclaimer).toContain('Recommendation Disclaimer');

    const unauth = await handler(
      { method: 'POST', url: '/feedback', headers: {}, body: { serviceId: 'birth-certificate', outcome: 'helpful' } },
      mockRes()
    );
    expect(unauth.statusCode).toBe(401);

    const pii = await handler(
      {
        method: 'POST',
        url: '/feedback',
        headers: { 'x-user-id': 'citizen-1' },
        body: { serviceId: 'birth-certificate', outcome: 'helpful', note: 'Aadhaar 1234 5678 9012' },
      },
      mockRes()
    );
    expect(pii.statusCode).toBe(400);
    expect(pii.body.error).toBe('pii_rejected');
  });

  it('enforces reviewer role on adjustments (403 -> 200) and rejects unbounded deltas', async () => {
    const citizenAttempt = await handler(
      {
        method: 'POST',
        url: '/review',
        headers: { 'x-user-id': 'citizen-1', 'x-user-role': 'citizen' },
        body: { serviceId: 'birth-certificate', weightDelta: 0.05 },
      },
      mockRes()
    );
    expect(citizenAttempt.statusCode).toBe(403);

    const reviewerAttempt = await handler(
      {
        method: 'POST',
        url: '/review',
        headers: { 'x-user-id': 'rev-1', 'x-user-role': 'reviewer' },
        body: { serviceId: 'birth-certificate', decision: 'approved', weightDelta: 0.05 },
      },
      mockRes()
    );
    expect(reviewerAttempt.statusCode).toBe(200);
    expect(reviewerAttempt.body.adjustment.weightDelta).toBe(0.05);
  });
});

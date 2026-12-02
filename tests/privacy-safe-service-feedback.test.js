import { describe, it, expect, beforeEach } from 'vitest';
import handler, {
  resetServiceFeedbackForTesting
} from '../api/_lib/handlers/privacy-safe-service-feedback.js';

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

describe('privacy-safe-service-feedback API handler (#1947)', () => {
  beforeEach(() => {
    resetServiceFeedbackForTesting();
  });

  it('validates and stores only sanitized public feedback and enforces maintainer auth on queue', async () => {
    const badRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/privacy-safe-service-feedback/submit',
        headers: {},
        body: {
          category: 'outdated_link',
          publicRecordRef: 'birth-certificate',
          note: 'Call me at 9876543210'
        }
      },
      badRes
    );
    expect(badRes.statusCode).toBe(400);
    expect(badRes.body.error).toBe('sensitive_data_detected');

    const okRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/privacy-safe-service-feedback/submit',
        headers: {},
        body: {
          category: 'incorrect_hours',
          publicRecordRef: 'birth-certificate',
          note: 'Counter closes at 1:30 PM on Saturdays.'
        }
      },
      okRes
    );
    expect(okRes.statusCode).toBe(201);
    expect(okRes.body.ok).toBe(true);
    expect(okRes.body.feedback.reviewStatus).toBe('pending_maintainer_review');

    const unauthQueue = createMockRes();
    await handler({ method: 'GET', url: '/api/privacy-safe-service-feedback/queue', headers: {} }, unauthQueue);
    expect(unauthQueue.statusCode).toBe(401);

    const authQueue = createMockRes();
    await handler(
      {
        method: 'GET',
        url: '/api/privacy-safe-service-feedback/queue',
        headers: { 'x-user-id': 'maint-1', 'x-user-role': 'maintainer' }
      },
      authQueue
    );
    expect(authQueue.statusCode).toBe(200);
    expect(authQueue.body.total).toBe(1);
  });
});

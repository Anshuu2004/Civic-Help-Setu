import { describe, it, expect } from 'vitest';
import {
  sanitizeErrorMessage,
  computeBackoffMs,
  executeWithRetry,
} from './asyncRetryPolicyService.js';

describe('asyncRetryPolicyService', () => {
  it('sanitizes Aadhaar, PAN, emails, and Bearer tokens from error messages', () => {
    const msg = sanitizeErrorMessage(
      new Error('Failed for 1234 5678 9012 / user@example.com with Bearer secretToken123')
    );
    expect(msg).not.toContain('1234 5678 9012');
    expect(msg).not.toContain('user@example.com');
    expect(msg).not.toContain('secretToken123');
    expect(msg).toContain('[REDACTED_ID]');
    expect(msg).toContain('[REDACTED_EMAIL]');
    expect(msg).toContain('Bearer [REDACTED]');
  });

  it('retries transient failures up to maxRetries and returns sanitized failure when exhausted', async () => {
    expect(computeBackoffMs(0, 100)).toBe(100);
    expect(computeBackoffMs(2, 100)).toBe(400);

    let calls = 0;
    const recovered = await executeWithRetry(
      async () => {
        calls += 1;
        if (calls < 2) throw new Error('Transient timeout');
        return 'ok-data';
      },
      { maxRetries: 2, waitFn: async () => {} }
    );
    expect(recovered).toEqual({ ok: true, data: 'ok-data', attempts: 2 });

    const failed = await executeWithRetry(
      async () => {
        throw new Error('Upstream 503 for ABCDE1234F');
      },
      { maxRetries: 1, waitFn: async () => {} }
    );
    expect(failed.ok).toBe(false);
    expect(failed.attempts).toBe(2);
    expect(failed.error).toContain('[REDACTED_ID]');
  });
});

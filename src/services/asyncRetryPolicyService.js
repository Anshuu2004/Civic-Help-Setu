/**
 * src/services/asyncRetryPolicyService.js
 *
 * Reusable retry policy & PII-safe error sanitization for Civic Help Setu (#1586).
 *
 * Ensures:
 *   - Bounded retries (1..5) with deterministic exponential backoff
 *   - Error messages are sanitized to strip Aadhaar, PAN, emails, and Bearer tokens
 */

const AADHAAR_RE = /\b\d{4}\s?\d{4}\s?\d{4}\b/g;
const PAN_RE = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/gi;
const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const BEARER_RE = /Bearer\s+[A-Za-z0-9._-]+/gi;

export function sanitizeErrorMessage(err, fallback = 'Something went wrong. Please try again.') {
  const raw = typeof err === 'string' ? err : err?.message || '';
  const trimmed = String(raw || '').trim();
  if (!trimmed) return fallback;

  return trimmed
    .replace(AADHAAR_RE, '[REDACTED_ID]')
    .replace(PAN_RE, '[REDACTED_ID]')
    .replace(EMAIL_RE, '[REDACTED_EMAIL]')
    .replace(BEARER_RE, 'Bearer [REDACTED]')
    .slice(0, 240);
}

export function computeBackoffMs(attempt, baseDelayMs = 300, maxDelayMs = 5000) {
  const safeAttempt = Math.max(0, Number(attempt) || 0);
  const safeBase = Math.max(50, Number(baseDelayMs) || 300);
  return Math.min(maxDelayMs, safeBase * (2 ** safeAttempt));
}

export async function executeWithRetry(
  fn,
  { maxRetries = 2, baseDelayMs = 10, waitFn = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}
) {
  const boundedRetries = Math.max(0, Math.min(5, Number(maxRetries) || 0));
  let attempt = 0;

  while (attempt <= boundedRetries) {
    try {
      const data = await fn(attempt);
      return { ok: true, data, attempts: attempt + 1 };
    } catch (err) {
      if (attempt >= boundedRetries) {
        return {
          ok: false,
          attempts: attempt + 1,
          error: sanitizeErrorMessage(err),
        };
      }
      await waitFn(computeBackoffMs(attempt, baseDelayMs));
      attempt += 1;
    }
  }

  return { ok: false, attempts: boundedRetries + 1, error: 'Retry limit reached.' };
}

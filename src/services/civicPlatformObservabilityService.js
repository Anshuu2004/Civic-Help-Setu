/**
 * Civic Platform Observability Without Personal Data Service (#1903)
 *
 * Collects, aggregates, and evaluates privacy-preserving platform telemetry
 * (request latency percentiles, error rates, cache hit ratios, and SLO compliance)
 * while strictly blocking any citizen PII, IP addresses, or session tokens.
 */

export const PROHIBITED_TELEMETRY_KEYS = Object.freeze([
  'aadhaar',
  'pan',
  'email',
  'phone',
  'mobile',
  'ip',
  'ipaddress',
  'token',
  'password',
  'userid',
  'citizenname',
]);

export const SLO_TARGETS = Object.freeze({
  MAX_P95_LATENCY_MS: 800,
  MAX_ERROR_RATE_PCT: 2.0,
  MIN_AVAILABILITY_PCT: 99.5,
});

/**
 * Strips or rejects any prohibited PII fields from a telemetry event.
 */
export function sanitizeTelemetryEvent(event) {
  if (!event || typeof event !== 'object') {
    throw new Error('Telemetry event must be an object.');
  }

  const sanitized = {
    routeGroup: String(event.routeGroup || 'unknown').trim(),
    statusCode: Number(event.statusCode) || 200,
    durationMs: Math.max(0, Number(event.durationMs) || 0),
    cacheHit: Boolean(event.cacheHit),
    timestamp: event.timestamp || new Date().toISOString(),
    redactedKeysCount: 0,
  };

  if (event.attributes && typeof event.attributes === 'object') {
    const cleanAttrs = {};
    for (const [k, v] of Object.entries(event.attributes)) {
      const normalizedKey = k.toLowerCase().replace(/[_-]/g, '');
      if (PROHIBITED_TELEMETRY_KEYS.includes(normalizedKey)) {
        sanitized.redactedKeysCount += 1;
      } else {
        cleanAttrs[k] = typeof v === 'string' ? v.slice(0, 64) : v;
      }
    }
    sanitized.attributes = cleanAttrs;
  }

  return sanitized;
}

/**
 * Computes a percentile value from a sorted or unsorted array of numbers.
 */
export function computePercentile(values = [], percentile = 95) {
  if (!Array.isArray(values) || values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((percentile / 100) * sorted.length) - 1)
  );
  return sorted[index];
}

/**
 * Aggregates sanitized telemetry events into an SLO health report.
 */
export function aggregateObservabilityMetrics(events = []) {
  if (!Array.isArray(events) || events.length === 0) {
    return {
      totalRequests: 0,
      errorRatePct: 0,
      availabilityPct: 100,
      p50LatencyMs: 0,
      p95LatencyMs: 0,
      cacheHitRatePct: 0,
      sloCompliant: true,
      redactedPiiFields: 0,
    };
  }

  const sanitizedEvents = events.map(sanitizeTelemetryEvent);
  const durations = sanitizedEvents.map((e) => e.durationMs);
  const errorCount = sanitizedEvents.filter((e) => e.statusCode >= 500).length;
  const cacheHits = sanitizedEvents.filter((e) => e.cacheHit).length;
  const redactedPiiFields = sanitizedEvents.reduce((acc, e) => acc + e.redactedKeysCount, 0);

  const totalRequests = sanitizedEvents.length;
  const errorRatePct = Number(((errorCount / totalRequests) * 100).toFixed(2));
  const availabilityPct = Number((100 - errorRatePct).toFixed(2));
  const p50LatencyMs = computePercentile(durations, 50);
  const p95LatencyMs = computePercentile(durations, 95);
  const cacheHitRatePct = Number(((cacheHits / totalRequests) * 100).toFixed(2));

  const sloCompliant =
    p95LatencyMs <= SLO_TARGETS.MAX_P95_LATENCY_MS &&
    errorRatePct <= SLO_TARGETS.MAX_ERROR_RATE_PCT &&
    availabilityPct >= SLO_TARGETS.MIN_AVAILABILITY_PCT;

  return {
    totalRequests,
    errorRatePct,
    availabilityPct,
    p50LatencyMs,
    p95LatencyMs,
    cacheHitRatePct,
    sloCompliant,
    redactedPiiFields,
  };
}

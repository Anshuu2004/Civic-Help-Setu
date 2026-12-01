import { describe, it, expect } from 'vitest';
import {
  SLO_TARGETS,
  sanitizeTelemetryEvent,
  computePercentile,
  aggregateObservabilityMetrics,
} from './civicPlatformObservabilityService';

describe('Civic Platform Observability Without Personal Data (#1903)', () => {
  it('strips prohibited PII keys from telemetry event attributes', () => {
    const clean = sanitizeTelemetryEvent({
      routeGroup: '/api/services',
      statusCode: 200,
      durationMs: 120,
      cacheHit: true,
      attributes: {
        region: 'north',
        aadhaar: '123456789012',
        user_email: 'citizen@example.com',
        ipAddress: '192.168.1.1',
      },
    });

    expect(clean.attributes.region).toBe('north');
    expect(clean.attributes.aadhaar).toBeUndefined();
    expect(clean.attributes.ipAddress).toBeUndefined();
    expect(clean.redactedKeysCount).toBe(2);
  });

  it('computes p50 and p95 percentiles accurately', () => {
    const latencies = [50, 100, 150, 200, 250, 300, 350, 400, 450, 1000];
    expect(computePercentile(latencies, 50)).toBe(250);
    expect(computePercentile(latencies, 95)).toBe(1000);
    expect(computePercentile([], 95)).toBe(0);
  });

  it('aggregates metrics and evaluates SLO compliance', () => {
    const events = [
      { routeGroup: '/services', statusCode: 200, durationMs: 120, cacheHit: true },
      { routeGroup: '/services', statusCode: 200, durationMs: 180, cacheHit: true },
      { routeGroup: '/nearby', statusCode: 200, durationMs: 240, cacheHit: false },
      { routeGroup: '/grievance', statusCode: 200, durationMs: 310, cacheHit: false },
    ];

    const report = aggregateObservabilityMetrics(events);
    expect(report.totalRequests).toBe(4);
    expect(report.errorRatePct).toBe(0);
    expect(report.availabilityPct).toBe(100);
    expect(report.cacheHitRatePct).toBe(50);
    expect(report.p95LatencyMs).toBeLessThanOrEqual(SLO_TARGETS.MAX_P95_LATENCY_MS);
    expect(report.sloCompliant).toBe(true);
  });

  it('flags SLO breach when error rate or p95 latency exceeds thresholds', () => {
    const degradedEvents = [
      { routeGroup: '/services', statusCode: 503, durationMs: 1500, cacheHit: false },
      { routeGroup: '/services', statusCode: 200, durationMs: 200, cacheHit: true },
    ];

    const report = aggregateObservabilityMetrics(degradedEvents);
    expect(report.errorRatePct).toBe(50);
    expect(report.sloCompliant).toBe(false);
  });

  it('handles empty event arrays gracefully', () => {
    const report = aggregateObservabilityMetrics([]);
    expect(report.totalRequests).toBe(0);
    expect(report.sloCompliant).toBe(true);
  });
});

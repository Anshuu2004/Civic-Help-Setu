import { describe, it, expect } from 'vitest';
import {
  recordFeatureUsageEvent,
  getFeatureUsageSummary,
  updateAnalyticsConfig,
  hasForbiddenPII,
} from './privacySafeFeatureAnalyticsService.js';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

describe('privacySafeFeatureAnalyticsService', () => {
  it('respects opt-out, aggregates allowlisted events, and suppresses buckets below k-anonymity threshold', () => {
    const storage = makeMemoryStorage();

    // Opted out -> not recorded
    const optedOut = recordFeatureUsageEvent({
      featureKey: 'service_search',
      eventType: 'page_view',
      optInAnalytics: false,
      storage,
    });
    expect(optedOut.ok).toBe(true);
    expect(optedOut.recorded).toBe(false);

    // Record 3 events for document_checklist (below threshold 5 -> suppressed)
    for (let i = 0; i < 3; i += 1) {
      recordFeatureUsageEvent({
        featureKey: 'document_checklist',
        eventType: 'workflow_started',
        storage,
      });
    }
    // Record 5 events for service_search (meets threshold 5 -> visible)
    for (let i = 0; i < 5; i += 1) {
      recordFeatureUsageEvent({
        featureKey: 'service_search',
        eventType: 'page_view',
        storage,
      });
    }

    const summary = getFeatureUsageSummary({ actorId: 'analyst-1', role: 'analyst', storage });
    expect(summary.ok).toBe(true);
    expect(summary.suppressedBuckets).toBe(1);
    expect(summary.buckets).toHaveLength(1);
    expect(summary.buckets[0].featureKey).toBe('service_search');
    expect(summary.buckets[0].count).toBe(5);
  });

  it('rejects PII/unknown keys and enforces role authorization on summaries and config', () => {
    const storage = makeMemoryStorage();
    expect(hasForbiddenPII({ userId: 'u1' })).toBe(true);

    const badFeature = recordFeatureUsageEvent({
      featureKey: 'unknown_feature',
      eventType: 'page_view',
      storage,
    });
    expect(badFeature.ok).toBe(false);
    expect(badFeature.code).toBe(400);

    const citizenSummary = getFeatureUsageSummary({ actorId: 'citizen-1', role: 'citizen', storage });
    expect(citizenSummary.ok).toBe(false);
    expect(citizenSummary.code).toBe(403);

    const citizenConfig = updateAnalyticsConfig({ actorId: 'citizen-1', role: 'citizen', kAnonymityThreshold: 1, storage });
    expect(citizenConfig.ok).toBe(false);
    expect(citizenConfig.code).toBe(403);
  });
});

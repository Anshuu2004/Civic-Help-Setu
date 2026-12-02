import { describe, it, expect } from 'vitest';
import {
  recordFeatureUsageEvent,
  getFeatureUsageSummary,
  updateAnalyticsConfig,
  hasForbiddenPII,
  WorkflowCompletionAnalyticsService,
  hasProhibitedTrackingPayload,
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

  it('tracks step abandonment with small-cohort suppression, opt-out, replay/identifier prohibition, and retention purge (#1915)', () => {
    const wf = new WorkflowCompletionAnalyticsService({ minCohortThreshold: 10, retentionDays: 30 });

    // Opt-out respected
    const optedOut = wf.recordStepEvent({
      workflowKey: 'certificate_readiness',
      stepKey: 'select_type',
      outcome: 'entered',
      optInAnalytics: false
    });
    expect(optedOut.ok).toBe(true);
    expect(optedOut.recorded).toBe(false);

    // Session replay / identifier prohibited
    expect(hasProhibitedTrackingPayload({ sessionReplay: [{ domSnapshot: '<div/>' }] })).toBe(true);
    const replayRes = wf.recordStepEvent({
      workflowKey: 'certificate_readiness',
      stepKey: 'select_type',
      outcome: 'entered',
      extra: { sessionId: 'sess-123' }
    });
    expect(replayRes.ok).toBe(false);
    expect(replayRes.error).toBe('prohibited_tracking_or_identifier');

    const nowMs = new Date('2026-12-02T12:00:00Z').getTime();
    // Small cohort (4 < 10) -> suppressed
    for (let i = 0; i < 4; i += 1) {
      wf.recordStepEvent({
        workflowKey: 'certificate_readiness',
        stepKey: 'select_type',
        outcome: 'entered',
        nowMs
      });
    }
    // Large cohort (10 >= 10) -> visible
    for (let i = 0; i < 10; i += 1) {
      wf.recordStepEvent({
        workflowKey: 'certificate_readiness',
        stepKey: 'check_documents',
        outcome: 'entered',
        nowMs
      });
      wf.recordStepEvent({
        workflowKey: 'certificate_readiness',
        stepKey: 'check_documents',
        outcome: i < 7 ? 'completed' : 'abandoned',
        nowMs
      });
    }
    // Expired bucket (40 days ago) -> purged
    wf.recordStepEvent({
      workflowKey: 'grievance_sla_planner',
      stepKey: 'enter_dates',
      outcome: 'entered',
      nowMs: nowMs - 40 * 24 * 60 * 60 * 1000
    });

    // Unauth & citizen blocked
    expect(wf.getStepCompletionSummary({ actor: null, nowMs }).code).toBe(401);
    expect(wf.getStepCompletionSummary({ actor: { userId: 'u1', role: 'citizen' }, nowMs }).code).toBe(403);

    const maintainer = { userId: 'm1', role: 'maintainer' };
    const summary = wf.getStepCompletionSummary({ actor: maintainer, nowMs });
    expect(summary.ok).toBe(true);
    expect(summary.suppressedCount).toBe(1);
    const checkDocs = summary.steps.find((s) => s.stepKey === 'check_documents');
    expect(checkDocs.suppressed).toBe(false);
    expect(checkDocs.abandonmentRatePercent).toBe(30);
    // Expired grievance bucket was purged
    expect(summary.steps.some((s) => s.workflowKey === 'grievance_sla_planner')).toBe(false);
  });
});

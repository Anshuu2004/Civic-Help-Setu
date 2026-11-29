import { describe, it, expect } from 'vitest';
import {
  submitRecommendationFeedback,
  getFeedbackLoopSummary,
  reviewFeedbackAdjustment,
  getFeedbackAuditLog,
  hasForbiddenPII,
} from './recommendationFeedbackLoopService.js';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

describe('recommendationFeedbackLoopService', () => {
  it('aggregates citizen feedback signals and flags services needing human review', () => {
    const storage = makeMemoryStorage();

    submitRecommendationFeedback({
      actorId: 'citizen-1',
      serviceId: 'income-certificate',
      intent: 'scholarship_aid',
      outcome: 'wrong_jurisdiction',
      note: 'Pointed to wrong district portal',
      storage,
    });
    submitRecommendationFeedback({
      actorId: 'citizen-2',
      serviceId: 'income-certificate',
      intent: 'scholarship_aid',
      outcome: 'not_relevant',
      storage,
    });
    submitRecommendationFeedback({
      actorId: 'citizen-3',
      serviceId: 'birth-certificate',
      outcome: 'helpful',
      storage,
    });

    const summary = getFeedbackLoopSummary({ storage });
    expect(summary.totalFeedbackCount).toBe(3);

    const incomeAgg = summary.aggregates.find((a) => a.serviceId === 'income-certificate');
    expect(incomeAgg.needsReview).toBe(true);
    expect(incomeAgg.helpfulRate).toBe(0);
    expect(incomeAgg.provenance).toBe('ai_suggestion');
  });

  it('enforces reviewer authorization, bounded weightDelta, and zero-PII validation', () => {
    const storage = makeMemoryStorage();
    expect(hasForbiddenPII('1234 5678 9012')).toBe(true);

    const citizenReview = reviewFeedbackAdjustment({
      actorId: 'citizen-1',
      role: 'citizen',
      serviceId: 'income-certificate',
      weightDelta: -0.05,
      storage,
    });
    expect(citizenReview.ok).toBe(false);
    expect(citizenReview.code).toBe(403);

    const outOfBounds = reviewFeedbackAdjustment({
      actorId: 'rev-1',
      role: 'reviewer',
      serviceId: 'income-certificate',
      weightDelta: -0.5,
      storage,
    });
    expect(outOfBounds.ok).toBe(false);
    expect(outOfBounds.code).toBe(400);

    const approved = reviewFeedbackAdjustment({
      actorId: 'rev-1',
      role: 'reviewer',
      serviceId: 'income-certificate',
      decision: 'approved',
      weightDelta: -0.1,
      note: 'Adjusted after jurisdiction check',
      storage,
    });
    expect(approved.ok).toBe(true);
    expect(approved.adjustment.weightDelta).toBe(-0.1);

    const audit = getFeedbackAuditLog({ actorId: 'rev-1', role: 'reviewer', storage });
    expect(audit.ok).toBe(true);
    expect(audit.entries).toHaveLength(1);
  });
});

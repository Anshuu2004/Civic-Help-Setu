import { describe, it, expect, beforeEach } from 'vitest';
import {
  ContentChangeSummaryService,
  computePublicServiceDiff
} from './contentChangeSummaryService.js';

describe('contentChangeSummaryService (#1957)', () => {
  let service;

  beforeEach(() => {
    service = new ContentChangeSummaryService();
  });

  it('computes added, removed, and modified public fields including source and review-date changes', () => {
    const prev = {
      name: 'Birth Certificate',
      fees: 'Free',
      legacyNote: 'Deprecated internal note',
      email: 'resident@example.com',
      lastReviewedAt: '2026-10-01',
      officialSources: [{ name: 'Portal', url: 'https://a.gov.in', lastVerified: '2026-10-01' }]
    };
    const curr = {
      name: 'Birth Certificate',
      processingTime: '15 days',
      email: 'other@example.com',
      lastReviewedAt: '2026-11-15',
      officialSources: [{ name: 'Portal', url: 'https://a.gov.in', lastVerified: '2026-11-15' }]
    };

    const diff = computePublicServiceDiff(prev, curr);
    const byField = Object.fromEntries(diff.map((d) => [d.field, d]));

    expect(byField.fees.changeType).toBe('REMOVED');
    expect(byField.fees.previousValue).toBe('Free');
    expect(byField.fees.currentValue).toBeNull();

    expect(byField.processingTime.changeType).toBe('ADDED');
    expect(byField.processingTime.currentValue).toBe('15 days');

    expect(byField.lastReviewedAt.changeType).toBe('MODIFIED');
    expect(byField.lastReviewedAt.isSourceOrReviewChange).toBe(true);
    expect(byField.officialSources.isSourceOrReviewChange).toBe(true);

    // Personal/non-public fields are never retained in diff
    expect(byField.email).toBeUndefined();
    expect(byField.legacyNote).toBeUndefined();
  });

  it('records actor only when audit policy permits, enforces maintainer access, and purges expired history', () => {
    const denied = service.listChangeSummaries({ actor: { id: 'u1', role: 'citizen' } });
    expect(denied.ok).toBe(false);
    expect(denied.errorStatus).toBe(403);

    const noActorRes = service.recordChangeSummary({
      serviceId: 'svc-1',
      previousRecord: { fees: 'Free' },
      currentRecord: { fees: '₹50' },
      actor: { id: 'maint-1', role: 'maintainer' },
      auditPolicyPermitsActor: false,
      now: '2026-01-01T00:00:00.000Z'
    });
    expect(noActorRes.ok).toBe(true);
    expect(noActorRes.entry.changedBy).toBeNull();

    const withActorRes = service.recordChangeSummary({
      serviceId: 'svc-1',
      previousRecord: { fees: '₹50' },
      currentRecord: { fees: '₹100' },
      actor: { id: 'maint-1', role: 'admin' },
      auditPolicyPermitsActor: true,
      now: '2026-11-25T00:00:00.000Z'
    });
    expect(withActorRes.entry.changedBy).toEqual({ actorId: 'maint-1', role: 'admin' });

    // Retention check: entry from Jan 1 is purged when listing on Nov 30
    const listed = service.listChangeSummaries({
      actor: { id: 'maint-1', role: 'admin' },
      now: '2026-11-30T00:00:00.000Z'
    });
    expect(listed.ok).toBe(true);
    expect(listed.entries).toHaveLength(1);
    expect(listed.entries[0].summaryId).toBe(withActorRes.entry.summaryId);
  });

  it('validates invalid inputs safely and recovers after failed recording (#1977)', () => {
    expect(computePublicServiceDiff(null, undefined)).toEqual([]);

    const badId = service.recordChangeSummary({ serviceId: '   ' });
    expect(badId.ok).toBe(false);
    expect(badId.errorStatus).toBe(400);

    const badRecord = service.recordChangeSummary({
      serviceId: 'svc-1',
      previousRecord: 'not-an-object',
      currentRecord: { fees: 'Free' }
    });
    expect(badRecord.ok).toBe(false);
    expect(badRecord.errorStatus).toBe(400);

    // Recovery: valid submission succeeds cleanly after rejected invalid input
    const recovered = service.recordChangeSummary({
      serviceId: 'svc-1',
      previousRecord: { fees: 'Free' },
      currentRecord: { fees: '₹25' },
      actor: { id: 'maint-1', role: 'maintainer' }
    });
    expect(recovered.ok).toBe(true);
    expect(recovered.entry.changes[0].field).toBe('fees');
  });
});


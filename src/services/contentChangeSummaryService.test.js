import { describe, it, expect, beforeEach } from 'vitest';
import {
  ContentChangeSummaryService,
  MAX_CHANGE_HISTORY_ENTRIES,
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

    expect(byField.fees).toMatchObject({
      field: 'fees',
      changeType: 'REMOVED',
      isSourceOrReviewChange: false,
      previousValue: 'Free',
      currentValue: null
    });

    expect(byField.processingTime).toMatchObject({
      field: 'processingTime',
      changeType: 'ADDED',
      isSourceOrReviewChange: false,
      previousValue: null,
      currentValue: '15 days'
    });

    expect(byField.lastReviewedAt).toMatchObject({
      field: 'lastReviewedAt',
      changeType: 'MODIFIED',
      isSourceOrReviewChange: true
    });

    expect(byField.officialSources).toMatchObject({
      field: 'officialSources',
      changeType: 'MODIFIED',
      isSourceOrReviewChange: true
    });

    // Personal/non-public fields are never retained in diff
    expect(byField.email).toBeUndefined();
    expect(byField.legacyNote).toBeUndefined();
  });

  it('returns no entry when no public content changes are detected', () => {
    const res = service.recordChangeSummary({
      serviceId: 'svc-1',
      previousRecord: { name: 'Birth Certificate', fees: 'Free', internalFlag: true },
      currentRecord: { name: 'Birth Certificate', fees: 'Free', internalFlag: false },
      actor: { id: 'maint-1', role: 'maintainer' }
    });

    expect(res).toEqual({
      ok: true,
      entry: null,
      message: 'No public content changes detected.'
    });
    expect(service.entries).toHaveLength(0);
  });

  it('records actor only when audit policy permits, enforces maintainer access, and purges expired history', () => {
    const denied = service.listChangeSummaries({ actor: { id: 'u1', role: 'citizen' } });
    expect(denied.ok).toBe(false);
    expect(denied.errorStatus).toBe(403);
    expect(denied.entries).toEqual([]);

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
    expect(withActorRes.ok).toBe(true);
    expect(withActorRes.entry.changedBy).toEqual({ actorId: 'maint-1', role: 'admin' });

    // Retention check: entry from Jan 1 is purged when listing on Nov 30 (> 90 days)
    const listed = service.listChangeSummaries({
      actor: { id: 'maint-1', role: 'admin' },
      now: '2026-11-30T00:00:00.000Z'
    });
    expect(listed.ok).toBe(true);
    expect(listed.entries).toHaveLength(1);
    expect(listed.entries[0].summaryId).toBe(withActorRes.entry.summaryId);
  });

  it('enforces max history cap while keeping the most recent entries', () => {
    const baseTime = Date.parse('2026-11-01T00:00:00.000Z');
    const total = MAX_CHANGE_HISTORY_ENTRIES + 5;

    for (let i = 0; i < total; i += 1) {
      const res = service.recordChangeSummary({
        serviceId: `svc-${i}`,
        previousRecord: { fees: 'Free' },
        currentRecord: { fees: `₹${i + 1}` },
        actor: { id: 'maint-1', role: 'maintainer' },
        now: new Date(baseTime + i * 1000).toISOString()
      });
      expect(res.ok).toBe(true);
    }

    expect(service.entries).toHaveLength(MAX_CHANGE_HISTORY_ENTRIES);
    expect(service.entries[0].serviceId).toBe('svc-5');
    expect(service.entries.at(-1)?.serviceId).toBe(`svc-${total - 1}`);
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

    const arrayRecord = service.recordChangeSummary({
      serviceId: 'svc-1',
      previousRecord: [],
      currentRecord: { fees: 'Free' }
    });
    expect(arrayRecord.ok).toBe(false);
    expect(arrayRecord.errorStatus).toBe(400);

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

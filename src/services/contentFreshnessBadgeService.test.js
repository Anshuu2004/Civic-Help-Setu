import { describe, it, expect } from 'vitest';
import {
  evaluateContentFreshness,
  parseUtcDateOnly,
  resolveRecordedReviewDate
} from './contentFreshnessBadgeService.js';

describe('contentFreshnessBadgeService (#1946)', () => {
  it('evaluates deterministic boundary dates (30d fresh, 31d due soon, 90d due soon, 91d overdue)', () => {
    const policy = { freshMaxDays: 30, agingMaxDays: 90 };
    const service = { id: 'svc-1', lastReviewedAt: '2026-10-01' };

    expect(evaluateContentFreshness(service, { now: '2026-10-31', policy }).status.id).toBe('FRESH');
    expect(evaluateContentFreshness(service, { now: '2026-11-01', policy }).status.id).toBe('DUE_SOON');
    expect(evaluateContentFreshness(service, { now: '2026-12-30', policy }).status.id).toBe('DUE_SOON');

    const overdue = evaluateContentFreshness(service, { now: '2026-12-31', policy });
    expect(overdue.status.id).toBe('OVERDUE_REVIEW');
    expect(overdue.status.isOverdue).toBe(true);
    expect(overdue.status.isInaccurate).toBe(false);
    expect(overdue.lastReviewedDate).toBe('2026-10-01');
  });

  it('normalizes timezone offsets deterministically and never mutates recorded review dates', () => {
    // 2026-11-01T23:30:00+05:30 is 2026-11-01T18:00:00Z -> UTC date 2026-11-01
    const utcMs = parseUtcDateOnly('2026-11-01T23:30:00+05:30');
    expect(new Date(utcMs).toISOString().slice(0, 10)).toBe('2026-11-01');

    const service = {
      id: 'svc-2',
      officialSources: [{ name: 'Portal', url: 'https://example.gov.in', lastVerified: '2026-11-05' }]
    };
    const snapshotBefore = JSON.stringify(service);
    const evalResult = evaluateContentFreshness(service, { now: '2026-11-10' });
    expect(evalResult.status.id).toBe('FRESH');
    expect(evalResult.lastReviewedDate).toBe('2026-11-05');
    expect(JSON.stringify(service)).toBe(snapshotBefore);
  });

  it('handles missing dates and distinguishes overdue review from confirmed inaccuracy', () => {
    const missing = evaluateContentFreshness({ id: 'svc-missing' }, { now: '2026-12-01' });
    expect(missing.status.id).toBe('MISSING_DATE');
    expect(missing.lastReviewedDate).toBeNull();
    expect(resolveRecordedReviewDate({ id: 'svc-bad', lastReviewedAt: 'not-a-date' })).toBeNull();

    const inaccurate = evaluateContentFreshness(
      { id: 'svc-inaccurate', lastReviewedAt: '2026-11-28', confirmedInaccurate: true },
      { now: '2026-12-01' }
    );
    expect(inaccurate.status.id).toBe('CONFIRMED_INACCURATE');
    expect(inaccurate.status.isInaccurate).toBe(true);
    expect(inaccurate.status.isOverdue).toBe(false);
    expect(inaccurate.lastReviewedDate).toBe('2026-11-28');
  });
});

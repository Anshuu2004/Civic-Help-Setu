import { describe, it, expect, beforeEach } from 'vitest';
import {
  listStaleServiceQueue,
  resolveStaleServiceReview,
  getStaleReviewAuditLog,
  clearStaleQueueForTesting,
} from './staleServiceReviewQueueService.js';

const SAMPLE_SERVICES = [
  {
    id: 'svc-critical-1',
    name: 'Old Ration Card Form',
    department: 'Food & Civil Supplies',
    jurisdiction: 'Maharashtra',
    officialUrl: '',
    lastVerified: '2024-01-01',
  },
  {
    id: 'svc-stale-1',
    name: 'Driving Licence Renewal',
    department: 'Transport',
    jurisdiction: 'Delhi',
    officialUrl: 'https://parivahan.gov.in',
    lastVerified: '2026-05-01',
  },
  {
    id: 'svc-fresh-1',
    name: 'Passport Renewal',
    department: 'External Affairs',
    jurisdiction: 'National',
    officialUrl: 'https://portal2.passportindia.gov.in',
    lastVerified: '2026-11-20',
  },
];

describe('staleServiceReviewQueueService', () => {
  beforeEach(() => {
    clearStaleQueueForTesting();
    if (typeof localStorage !== 'undefined') localStorage.clear();
  });

  it('prioritizes critical/stale records and supports recoverable re-verification with audit log', () => {
    const queue = listStaleServiceQueue({
      services: SAMPLE_SERVICES,
      nowMs: Date.parse('2026-11-29T00:00:00Z'),
    });
    expect(queue.map((q) => q.serviceId)).toEqual(['svc-critical-1', 'svc-stale-1']);
    expect(queue[0].severity).toBe('critical');
    expect(queue[1].severity).toBe('stale');

    const resolved = resolveStaleServiceReview({
      serviceId: 'svc-critical-1',
      action: 'reverified',
      sourceUrl: 'https://mahafood.gov.in',
      notes: 'Confirmed active portal URL.',
      actor: { role: 'maintainer', jurisdiction: 'Maharashtra' },
      services: SAMPLE_SERVICES,
    });
    expect(resolved.queueStatus).toBe('reverified');
    expect(resolved.recoverable).toBe(true);

    const reopened = resolveStaleServiceReview({
      serviceId: 'svc-critical-1',
      action: 'reopen',
      notes: 'Reopened for secondary check.',
      actor: { role: 'admin' },
      services: SAMPLE_SERVICES,
    });
    expect(reopened.queueStatus).toBe('pending');

    const log = getStaleReviewAuditLog({ actor: { role: 'admin' } });
    expect(log.length).toBe(2);
  });

  it('rejects invalid thresholds, unauthorized roles, jurisdiction mismatches, unsafe URLs, and PII', () => {
    expect(() => listStaleServiceQueue({ services: SAMPLE_SERVICES, staleThresholdDays: 0 })).toThrow(/positive/i);

    expect(() =>
      resolveStaleServiceReview({
        serviceId: 'svc-stale-1',
        action: 'reverified',
        actor: { role: 'citizen' },
        services: SAMPLE_SERVICES,
      })
    ).toThrow(/not permitted/i);

    expect(() =>
      resolveStaleServiceReview({
        serviceId: 'svc-stale-1',
        action: 'reverified',
        actor: { role: 'maintainer', jurisdiction: 'Maharashtra' },
        services: SAMPLE_SERVICES,
      })
    ).toThrow(/Jurisdiction mismatch/i);

    expect(() =>
      resolveStaleServiceReview({
        serviceId: 'svc-stale-1',
        action: 'reverified',
        sourceUrl: 'javascript:alert(1)',
        actor: { role: 'admin' },
        services: SAMPLE_SERVICES,
      })
    ).toThrow(/HTTP\/HTTPS/i);

    expect(() =>
      resolveStaleServiceReview({
        serviceId: 'svc-stale-1',
        action: 'snoozed',
        notes: 'Contact officer@example.com',
        actor: { role: 'admin' },
        services: SAMPLE_SERVICES,
      })
    ).toThrow(/personal data/i);
  });
});

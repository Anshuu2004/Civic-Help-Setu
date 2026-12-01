import { describe, it, expect, beforeEach } from 'vitest';
import {
  scheduleVerifiedServiceUpdate,
  cancelScheduledPublication,
  publishDueScheduledUpdates,
  listScheduledPublications,
  listCatalogServicesForScheduling,
  getScheduledPublicationAuditLog,
  clearScheduledPublicationsForTesting,
} from './scheduledPublicationService.js';

const SAMPLE_SERVICES = [
  {
    id: 'svc-epfo-1',
    name: 'EPF Passbook Download',
    jurisdiction: 'National',
    officialUrl: 'https://passbook.epfindia.gov.in',
    fees: 'Free',
  },
];

describe('scheduledPublicationService', () => {
  beforeEach(() => {
    clearScheduledPublicationsForTesting();
    if (typeof localStorage !== 'undefined') localStorage.clear();
  });

  it('stages a future update without mutating live catalog, then publishes when due', () => {
    const baseNow = Date.parse('2026-12-01T10:00:00Z');
    const futureIso = '2026-12-02T10:00:00Z';

    const scheduled = scheduleVerifiedServiceUpdate({
      serviceId: 'svc-epfo-1',
      updates: { fees: 'Free (updated)' },
      publishAt: futureIso,
      sourceUrl: 'https://passbook.epfindia.gov.in',
      changeSummary: 'Verified updated UMANG passbook instructions.',
      actor: { role: 'maintainer', jurisdiction: 'National' },
      services: SAMPLE_SERVICES,
      nowMs: baseNow,
    });
    expect(scheduled.liveCatalogMutated).toBe(false);
    expect(scheduled.schedule.status).toBe('scheduled');

    // Before publishAt, publishDue should not apply it
    const earlyRun = publishDueScheduledUpdates({
      actor: { role: 'admin' },
      nowMs: baseNow + 60_000,
      services: SAMPLE_SERVICES,
    });
    expect(earlyRun.publishedCount).toBe(0);

    // At/after publishAt, publishDue applies the staged update
    const dueRun = publishDueScheduledUpdates({
      actor: { role: 'admin' },
      nowMs: Date.parse(futureIso) + 1_000,
      services: SAMPLE_SERVICES,
    });
    expect(dueRun.publishedCount).toBe(1);

    const updatedCatalog = listCatalogServicesForScheduling({ services: SAMPLE_SERVICES });
    expect(updatedCatalog[0].fees).toBe('Free (updated)');

    const log = getScheduledPublicationAuditLog({ actor: { role: 'admin' } });
    expect(log.length).toBe(2);
  });

  it('supports recoverable cancellation and rejects past dates, PII, and unauthorized roles', () => {
    const baseNow = Date.parse('2026-12-01T10:00:00Z');

    expect(() =>
      scheduleVerifiedServiceUpdate({
        serviceId: 'svc-epfo-1',
        publishAt: '2026-11-30T10:00:00Z',
        changeSummary: 'Past date should fail.',
        actor: { role: 'admin' },
        services: SAMPLE_SERVICES,
        nowMs: baseNow,
      })
    ).toThrow(/future/i);

    expect(() =>
      scheduleVerifiedServiceUpdate({
        serviceId: 'svc-epfo-1',
        publishAt: '2026-12-05T10:00:00Z',
        changeSummary: 'Contact admin@example.com for approval.',
        actor: { role: 'admin' },
        services: SAMPLE_SERVICES,
        nowMs: baseNow,
      })
    ).toThrow(/personal data/i);

    expect(() =>
      scheduleVerifiedServiceUpdate({
        serviceId: 'svc-epfo-1',
        publishAt: '2026-12-05T10:00:00Z',
        changeSummary: 'Citizen cannot schedule.',
        actor: { role: 'citizen' },
        services: SAMPLE_SERVICES,
        nowMs: baseNow,
      })
    ).toThrow(/not permitted/i);

    const staged = scheduleVerifiedServiceUpdate({
      serviceId: 'svc-epfo-1',
      publishAt: '2026-12-05T10:00:00Z',
      changeSummary: 'Verified fee update for next month.',
      actor: { role: 'admin' },
      services: SAMPLE_SERVICES,
      nowMs: baseNow,
    });

    const cancelled = cancelScheduledPublication({
      scheduleId: staged.schedule.scheduleId,
      reason: 'Superseded by newer circular.',
      actor: { role: 'admin' },
    });
    expect(cancelled.schedule.status).toBe('cancelled');
    expect(listScheduledPublications({ status: 'cancelled' }).length).toBe(1);
  });
});

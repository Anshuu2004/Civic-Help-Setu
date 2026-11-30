import { describe, it, expect, beforeEach } from 'vitest';
import {
  CivicAppointmentWaitlistService,
  WAITLIST_STATUS
} from './civicAppointmentWaitlistService';

describe('CivicAppointmentWaitlistService', () => {
  let service;

  beforeEach(() => {
    service = new CivicAppointmentWaitlistService({
      offerWindowMinutes: 15
    });
  });

  it('allows citizens to join waitlist with FIFO ordering and transparent policy', () => {
    const res1 = service.joinWaitlist('CENTER-DL-01', '2026-12-05', 'user_alpha');
    const res2 = service.joinWaitlist('CENTER-DL-01', '2026-12-05', 'user_beta');

    expect(res1.success).toBe(true);
    expect(res1.queuePosition).toBe(1);
    expect(res2.queuePosition).toBe(2);
    expect(res1.orderingPolicy).toBe('FAIR_FIFO_WITH_TIME_WINDOWED_OFFERS');
  });

  it('generates an offer when a slot is released and formats privacy-safe notification', () => {
    service.joinWaitlist('CENTER-PSK-02', '2026-12-10', 'user_1');
    service.joinWaitlist('CENTER-PSK-02', '2026-12-10', 'user_2');

    const release = service.releaseCancelledSlot('CENTER-PSK-02', '2026-12-10', '10:30 AM');
    expect(release.success).toBe(true);
    expect(release.offerGenerated).toBe(true);
    expect(release.offeredToUser).toBe('user_1');
    expect(release.notification.body).toContain('Accept within 15 minutes');
    expect(release.notification.sensitiveDataRedacted).toBe(true);
  });

  it('allows offered user to accept slot and rejects non-offered users', () => {
    service.joinWaitlist('CENTER-UIDAI-03', '2026-12-12', 'user_legit');
    const rel = service.releaseCancelledSlot('CENTER-UIDAI-03', '2026-12-12', '11:00 AM');

    const unauthorizedAttempt = service.acceptOffer(rel.offerId, 'user_intruder');
    expect(unauthorizedAttempt.success).toBe(false);
    expect(unauthorizedAttempt.code).toBe('FORBIDDEN');

    const authorized = service.acceptOffer(rel.offerId, 'user_legit');
    expect(authorized.success).toBe(true);
    expect(authorized.confirmed).toBe(true);
  });

  it('cascades expired offers to the next queued person', () => {
    service.joinWaitlist('CENTER-RTO-04', '2026-12-15', 'user_first');
    service.joinWaitlist('CENTER-RTO-04', '2026-12-15', 'user_second');

    const start = new Date('2026-12-01T10:00:00Z');
    const rel = service.releaseCancelledSlot('CENTER-RTO-04', '2026-12-15', '02:00 PM', start);

    // 20 minutes later (offer expired past 15 min window)
    const future = new Date('2026-12-01T10:20:00Z');
    const cascaded = service.cascadeExpiredOffers(future);

    expect(cascaded.length).toBe(1);
    expect(cascaded[0].nextOffer.offeredToUser).toBe('user_second');
  });
});

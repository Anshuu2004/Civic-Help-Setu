import { describe, it, expect, beforeEach } from 'vitest';
import { FairCivicAppointmentWaitlistAlertsService, WAITLIST_STATUS } from './fairCivicAppointmentWaitlistAlertsService';

describe('FairCivicAppointmentWaitlistAlertsService', () => {
  let service;

  beforeEach(() => {
    service = new FairCivicAppointmentWaitlistAlertsService(15);
  });

  it('queues citizens in FIFO order and prevents duplicate active enrollment', () => {
    const entry1 = service.joinWaitlist({
      centerId: 'rto-koramangala',
      serviceType: 'driving-license-test',
      citizenHash: 'cit_hash_001'
    });

    expect(entry1.queuePosition).toBe(1);

    const entry2 = service.joinWaitlist({
      centerId: 'rto-koramangala',
      serviceType: 'driving-license-test',
      citizenHash: 'cit_hash_002'
    });

    expect(entry2.queuePosition).toBe(2);

    expect(() => {
      service.joinWaitlist({
        centerId: 'rto-koramangala',
        serviceType: 'driving-license-test',
        citizenHash: 'cit_hash_001'
      });
    }).toThrow(/Citizen is already actively enrolled/);
  });

  it('allocates cancelled slot to first candidate and allows timely claim', () => {
    const entry1 = service.joinWaitlist({
      centerId: 'psk-lalbagh',
      serviceType: 'passport-renewal',
      citizenHash: 'user_1'
    });

    service.joinWaitlist({
      centerId: 'psk-lalbagh',
      serviceType: 'passport-renewal',
      citizenHash: 'user_2'
    });

    const slot = { slotDate: '2026-12-05', slotTime: '10:30 AM', counter: 'B4' };
    const notification = service.handleCancelledSlot('psk-lalbagh', slot);

    expect(notification.assigned).toBe(true);
    expect(notification.citizenHash).toBe('user_1');

    // Claim slot
    const claimed = service.claimSlot(entry1.ticketId, 'user_1');
    expect(claimed.status).toBe(WAITLIST_STATUS.CLAIMED);
    expect(claimed.claimedSlot.slotDate).toBe('2026-12-05');
  });
});

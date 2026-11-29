import { describe, it, expect, beforeEach } from 'vitest';
import { ServiceAppointmentPreparationService } from './serviceAppointmentPreparationService.js';

describe('ServiceAppointmentPreparationService (#1532)', () => {
  let service;

  beforeEach(() => {
    service = new ServiceAppointmentPreparationService();
  });

  it('provides specific appointment guidelines for Passport Seva Kendras', () => {
    const psk = service.getPreparationChecklist('PASSPORT_SEVA_KENDRA');
    expect(psk.centreType).toContain('Passport Seva Kendra');
    expect(psk.essentialItems.some(i => i.includes('Printed Application Receipt'))).toBe(true);
    expect(psk.biometricReadinessNote).toContain('mehndi');
  });

  it('provides specific requirements for RTO driving tests', () => {
    const rto = service.getPreparationChecklist('RTO_DRIVING_TEST');
    expect(rto.essentialItems.some(i => i.includes('Learner Licence'))).toBe(true);
    expect(rto.recommendedArrivalTimeMinutes).toBe(30);
  });
});

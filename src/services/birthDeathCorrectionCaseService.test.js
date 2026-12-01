import { describe, it, expect, beforeEach } from 'vitest';
import {
  BirthDeathCorrectionCaseService,
  authorizeRegistrarAdmin,
  buildCorrectionCasePacket,
  hasForbiddenCivilRecordPII,
  resolveDelayTier
} from './birthDeathCorrectionCaseService';

describe('BirthDeathCorrectionCaseService', () => {
  let service;

  beforeEach(() => {
    service = new BirthDeathCorrectionCaseService();
  });

  it('classifies correction categories, builds printable packet with chronology and legal disclaimer, and redacts contacts', () => {
    const packet = buildCorrectionCasePacket({
      recordType: 'birth',
      categoryId: 'delayed_registration',
      registrarId: 'UP_RURAL_PANCHAYAT',
      delayDays: 120,
      maskedRegistrationNo: 'REG-XXXX-4410',
      requestedChangeSummary: 'Delayed birth entry; contact 9876543210 if needed',
      chronology: [
        { date: '2026-08-01', event: 'Birth occurred at home' },
        { date: '2026-07-01', event: 'Prior hospital checkup' }
      ]
    });

    expect(packet.classification.delayTier).toBe('DELAYED_30_TO_365_DAYS');
    expect(packet.competentRegistrar.isVerifiedRule).toBe(true);
    expect(packet.chronology[0].date).toBe('2026-07-01');
    expect(packet.printableApplicationDraft).toContain('[redacted-phone]');
    expect(packet.legalReviewDisclaimer).toContain('Guidance Only');
    expect(resolveDelayTier(400).tier).toBe('DELAYED_OVER_1_YEAR');
  });

  it('rejects Aadhaar/OTP and enforces registrar admin role/jurisdiction authorization with audit logging', () => {
    expect(hasForbiddenCivilRecordPII('Aadhaar 1234 5678 9012')).toBe(true);
    expect(() =>
      buildCorrectionCasePacket({
        recordType: 'death',
        requestedChangeSummary: 'Update Aadhaar 1234 5678 9012 on certificate'
      })
    ).toThrow(/Rejected/);

    expect(authorizeRegistrarAdmin(null, 'Uttar Pradesh').allowed).toBe(false);
    expect(authorizeRegistrarAdmin({ userId: 'u1', role: 'citizen', jurisdiction: 'Uttar Pradesh' }, 'Uttar Pradesh').allowed).toBe(false);
    expect(authorizeRegistrarAdmin({ userId: 'r1', role: 'registrar_officer', jurisdiction: 'Delhi' }, 'Uttar Pradesh').allowed).toBe(false);

    const updated = service.updateRegistrarSource({
      registrarId: 'UP_RURAL_PANCHAYAT',
      jurisdiction: 'Uttar Pradesh — Rural Gram Panchayat',
      sourceUrl: 'https://dc.crsorgi.gov.in',
      affidavitAndFeeSourceUrl: 'https://up.gov.in',
      actor: { userId: 'r2', role: 'registrar_officer', jurisdiction: 'Uttar Pradesh' }
    });
    expect(updated.isVerifiedRule).toBe(true);
    expect(service.getAuditLog()).toHaveLength(1);
  });
});

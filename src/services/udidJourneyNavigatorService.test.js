import { describe, it, expect, beforeEach } from 'vitest';
import {
  UdidJourneyNavigatorService,
  authorizeUdidAdmin,
  getUdidJourneyGuide,
  hasForbiddenUdidPII
} from './udidJourneyNavigatorService';

describe('UdidJourneyNavigatorService', () => {
  let service;

  beforeEach(() => {
    service = new UdidJourneyNavigatorService({ seed: false });
  });

  it('provides jurisdiction-aware journey guides with official provenance and no-diagnosis disclaimer', () => {
    const guide = getUdidJourneyGuide('assessment_appointment', 'IN-DL');
    expect(guide.stage.id).toBe('assessment_appointment');
    expect(guide.jurisdiction.isVerifiedRule).toBe(true);
    expect(guide.jurisdiction.sourceUrl).toBe('https://www.swavlambancard.gov.in');
    expect(guide.noDiagnosisDisclaimer).toContain('No Diagnosis or Eligibility Inference');

    const unverified = getUdidJourneyGuide('renewal', 'IN-UNVERIFIED');
    expect(unverified.jurisdiction.isVerifiedRule).toBe(false);
  });

  it('manages privacy-safe status diary, rejects PII, and enforces medical board admin auth', () => {
    expect(hasForbiddenUdidPII('Aadhaar 1234 5678 9012')).toBe(true);
    expect(() =>
      service.addDiaryEntry({
        milestoneDate: '2026-12-01',
        notes: 'Call 9876543210'
      })
    ).toThrow(/Rejected/);

    const entry = service.addDiaryEntry({
      stageId: 'new_application',
      jurisdictionId: 'IN-KA',
      milestoneDate: '2026-12-01',
      status: 'submitted',
      documentRef: 'local-ref:udid-slip-1',
      notes: 'Submitted online.'
    });
    expect(entry.documentRef).toBe('local-ref:udid-slip-1');

    const draft = service.prepareCorrectionDraft({
      maskedUdidRef: 'UDID-XXXX-1001',
      correctionType: 'spelling',
      summary: 'Correct father name spelling per Voter ID.'
    });
    expect(draft.noDiagnosisDisclaimer).toContain('No Diagnosis');

    expect(authorizeUdidAdmin(null, 'Karnataka').allowed).toBe(false);
    expect(authorizeUdidAdmin({ userId: 'u1', role: 'citizen', jurisdiction: 'Karnataka' }, 'Karnataka').allowed).toBe(false);
    expect(authorizeUdidAdmin({ userId: 'm1', role: 'medical_board_admin', jurisdiction: 'Delhi' }, 'Karnataka').allowed).toBe(false);

    const updated = service.updateJurisdictionRule({
      jurisdictionId: 'IN-KA',
      jurisdiction: 'Karnataka (District Hospitals)',
      sourceUrl: 'https://www.swavlambancard.gov.in',
      guidelinesUrl: 'https://dwdsc.karnataka.gov.in',
      actor: { userId: 'm2', role: 'medical_board_admin', jurisdiction: 'Karnataka' }
    });
    expect(updated.isVerifiedRule).toBe(true);
    expect(service.getAuditLog()).toHaveLength(1);
  });
});

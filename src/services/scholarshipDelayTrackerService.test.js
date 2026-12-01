import { describe, it, expect, beforeEach } from 'vitest';
import {
  ScholarshipDelayTrackerService,
  authorizeScholarshipOfficer,
  evaluateStageDelay,
  getSchemeProvenance,
  hasForbiddenScholarshipPII
} from './scholarshipDelayTrackerService';

describe('ScholarshipDelayTrackerService', () => {
  let service;

  beforeEach(() => {
    service = new ScholarshipDelayTrackerService({ seed: false });
  });

  it('tracks user-entered stages as unverified, computes elapsed days, and prepares escalation drafts', () => {
    const scheme = getSchemeProvenance('sch_post_matric_sc_st');
    expect(scheme.isVerifiedRule).toBe(true);
    expect(scheme.portalUrl).toBe('https://scholarships.gov.in/');

    const unknown = getSchemeProvenance('unknown_scheme');
    expect(unknown.isVerifiedRule).toBe(false);

    const oldDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const delay = evaluateStageDelay('institute_verified', oldDate);
    expect(delay.elapsedDays).toBeGreaterThanOrEqual(29);
    expect(delay.isDelayed).toBe(true);

    const entry = service.recordStageEntry({
      schemeId: 'sch_post_matric_sc_st',
      stageId: 'institute_verified',
      stageDate: oldDate,
      maskedReferenceNo: 'NSP-2026-XXXX-101',
      evidenceRef: 'local-ref:bonafide-01',
      notes: 'Institute verified on portal.'
    });
    expect(entry.verificationStatus).toBe('unverified_user_entered');
    expect(entry.isOfficialRecord).toBe(false);

    const draft = service.prepareEscalationDraft({ entryId: entry.entryId });
    expect(draft.recipient).toContain('Nodal Officer');
    expect(draft.body).toContain('applicant-recorded');
  });

  it('rejects PII/bank credentials and enforces nodal officer authorization with audit logging', () => {
    expect(hasForbiddenScholarshipPII('IFSC SBIN0001234')).toBe(true);
    expect(() =>
      service.recordStageEntry({
        stageDate: '2026-11-01',
        maskedReferenceNo: 'NSP-101',
        notes: 'Aadhaar 1234 5678 9012'
      })
    ).toThrow(/Rejected/);

    expect(authorizeScholarshipOfficer(null, 'ALL_INDIA').allowed).toBe(false);
    expect(authorizeScholarshipOfficer({ userId: 'u1', role: 'citizen', jurisdiction: 'ALL_INDIA' }, 'ALL_INDIA').allowed).toBe(false);
    expect(authorizeScholarshipOfficer({ userId: 'n1', role: 'nodal_officer', jurisdiction: 'IN-MH' }, 'IN-KA').allowed).toBe(false);

    const sla = service.publishOfficialSlaUpdate({
      schemeId: 'sch_post_matric_sc_st',
      stageId: 'institute_verified',
      expectedMaxDays: 18,
      sourceUrl: 'https://scholarships.gov.in',
      actor: { userId: 'n2', role: 'nodal_officer', jurisdiction: 'ALL_INDIA' }
    });
    expect(sla.expectedMaxDays).toBe(18);
    expect(service.getAuditLog()).toHaveLength(1);
  });
});

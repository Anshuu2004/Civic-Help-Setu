import { describe, it, expect, beforeEach } from 'vitest';
import {
  VoterRollAssistantService,
  authorizeElectoralAdmin,
  hasForbiddenElectoralPII,
  recommendElectoralForm
} from './voterRollAssistantService';

describe('VoterRollAssistantService', () => {
  let service;

  beforeEach(() => {
    service = new VoterRollAssistantService({ seed: false });
  });

  it('recommends correct ECI forms with provenance and guidance-vs-submission disclaimer', () => {
    const newVoter = recommendElectoralForm('new_inclusion');
    expect(newVoter.formCode).toBe('Form 6');
    expect(newVoter.isVerifiedRule).toBe(true);
    expect(newVoter.officialSubmissionUrl).toBe('https://voters.eci.gov.in');
    expect(newVoter.guidanceDisclaimer).toContain('Guidance Only');

    const shift = recommendElectoralForm('address_shift');
    expect(shift.formCode).toBe('Form 8');

    const deletion = recommendElectoralForm('deletion_objection');
    expect(deletion.formCode).toBe('Form 7');

    const unknown = recommendElectoralForm('unknown_task');
    expect(unknown.isVerifiedRule).toBe(false);
    expect(unknown.formCode).toBe('Unverified');
  });

  it('tracks application references without PII and enforces ERO/BLO admin authorization', () => {
    expect(hasForbiddenElectoralPII('Aadhaar 1234 5678 9012')).toBe(true);
    expect(() =>
      service.trackApplication({
        eciReferenceNo: 'S12026999111',
        notes: 'Call 9876543210'
      })
    ).toThrow(/Rejected/);

    const tracked = service.trackApplication({
      eciReferenceNo: 'S12026999111',
      formCode: 'Form 8',
      taskId: 'detail_correction',
      state: 'Karnataka',
      status: 'submitted_on_eci'
    });
    expect(tracked.updated).toBe(false);
    expect(tracked.application.formCode).toBe('Form 8');

    expect(authorizeElectoralAdmin(null, 'Karnataka').allowed).toBe(false);
    expect(authorizeElectoralAdmin({ userId: 'u1', role: 'citizen', jurisdiction: 'Karnataka' }, 'Karnataka').allowed).toBe(false);
    expect(authorizeElectoralAdmin({ userId: 'e1', role: 'ero_officer', jurisdiction: 'Delhi' }, 'Karnataka').allowed).toBe(false);

    const updatedSource = service.upsertBloSource({
      sourceId: 'ceo-karnataka',
      jurisdiction: 'Karnataka',
      authorityName: 'CEO Karnataka',
      lookupUrl: 'https://ceo.karnataka.gov.in',
      actor: { userId: 'e2', role: 'ero_officer', jurisdiction: 'Karnataka' }
    });
    expect(updatedSource.isVerifiedSource).toBe(true);
    expect(service.getAuditLog()).toHaveLength(1);
  });
});

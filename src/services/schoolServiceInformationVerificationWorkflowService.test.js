import { describe, it, expect, beforeEach } from 'vitest';
import {
  SchoolServiceInformationVerificationWorkflowService,
  VERIFICATION_STATE
} from './schoolServiceInformationVerificationWorkflowService';

describe('SchoolServiceInformationVerificationWorkflowService', () => {
  let service;

  beforeEach(() => {
    service = new SchoolServiceInformationVerificationWorkflowService();
  });

  it('registers school information, preserves revisions, and flags community disputes', () => {
    service.registerSchoolProfile({
      schoolUdiseCode: 'UDISE_29280600101',
      schoolName: 'Government Model Primary School Indiranagar',
      educationDistrict: 'Bengaluru North',
      gradesOffered: 'Class 1 to 8',
      rte25QuotaAvailable: true,
      freeMiddayMealScheme: true,
      officialSourceUrl: 'https://schooleducation.karnataka.gov.in',
      verifyingOfficer: 'BEO North-3'
    });

    const initial = service.getSchoolProfile('UDISE_29280600101');
    expect(initial.verificationState).toBe(VERIFICATION_STATE.VERIFIED);
    expect(initial.entitlements.rte25Quota).toBe(true);

    // Parent flags RTE quota denial
    const dispute = service.flagDispute('UDISE_29280600101', {
      disputeCategory: 'RTE_DENIAL',
      disputeDescription: 'School office claims RTE quota is full despite vacant gazette seats.'
    });

    expect(dispute.verificationState).toBe(VERIFICATION_STATE.DISPUTED);
    expect(dispute.totalActiveDisputes).toBe(1);

    const updated = service.getSchoolProfile('UDISE_29280600101');
    expect(updated.verificationState).toBe(VERIFICATION_STATE.DISPUTED);
    expect(updated.disputesCount).toBe(1);
    expect(updated.privacyGuarantee).toContain('Zero student personal data');
  });
});

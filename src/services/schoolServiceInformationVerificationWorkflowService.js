/**
 * schoolServiceInformationVerificationWorkflowService.js
 *
 * School Service Information Verification Workflow (#1730)
 * Manages verified public school enrollment, RTE 25% quota, transport, and midday meal data:
 * - Each record attributes official education department source and review timestamp
 * - Tracks revision history so changes to intake criteria can be compared
 * - Community/parent dispute flagging when on-ground admissions contradict published criteria
 * - Strict privacy guardrail: Zero collection or retention of student/child personal data
 */

export const VERIFICATION_STATE = {
  VERIFIED: 'VERIFIED',
  UNDER_ANNUAL_REVIEW: 'UNDER_ANNUAL_REVIEW',
  DISPUTED: 'DISPUTED'
};

export class SchoolServiceInformationVerificationWorkflowService {
  constructor() {
    this.schools = new Map();
  }

  /**
   * Registers a public school profile with verified admission & entitlement information.
   */
  registerSchoolProfile({
    schoolUdiseCode,
    schoolName,
    educationDistrict,
    gradesOffered,
    rte25QuotaAvailable = true,
    freeMiddayMealScheme = true,
    schoolBusTransportProvided = false,
    officialSourceUrl,
    verifyingOfficer,
    lastReviewedDate = new Date().toISOString().split('T')[0]
  }) {
    if (!schoolUdiseCode || !schoolName || !officialSourceUrl) {
      throw new Error('schoolUdiseCode, schoolName, and officialSourceUrl are required.');
    }

    const profile = {
      schoolUdiseCode,
      schoolName,
      educationDistrict: educationDistrict || 'General District',
      gradesOffered: gradesOffered || 'Class 1 to 10',
      entitlements: {
        rte25Quota: Boolean(rte25QuotaAvailable),
        middayMeals: Boolean(freeMiddayMealScheme),
        transportProvided: Boolean(schoolBusTransportProvided)
      },
      officialSourceUrl,
      verifyingOfficer: verifyingOfficer || 'Block Education Officer (BEO)',
      lastReviewedDate,
      verificationState: VERIFICATION_STATE.VERIFIED,
      revisions: [
        {
          version: 1,
          reviewedAt: lastReviewedDate,
          snapshot: {
            rte25Quota: Boolean(rte25QuotaAvailable),
            middayMeals: Boolean(freeMiddayMealScheme),
            transportProvided: Boolean(schoolBusTransportProvided)
          }
        }
      ],
      activeDisputes: []
    };

    this.schools.set(schoolUdiseCode, profile);
    return profile;
  }

  /**
   * Updates school profile and records comparable revision history.
   */
  updateSchoolEntitlements(schoolUdiseCode, newEntitlements, reviewingOfficer, officialSourceUrl) {
    const profile = this.schools.get(schoolUdiseCode);
    if (!profile) {
      throw new Error(`School with UDISE code '${schoolUdiseCode}' not found.`);
    }

    profile.entitlements = { ...profile.entitlements, ...newEntitlements };
    profile.verifyingOfficer = reviewingOfficer || profile.verifyingOfficer;
    profile.officialSourceUrl = officialSourceUrl || profile.officialSourceUrl;
    profile.lastReviewedDate = new Date().toISOString().split('T')[0];
    profile.verificationState = VERIFICATION_STATE.VERIFIED;

    profile.revisions.push({
      version: profile.revisions.length + 1,
      reviewedAt: profile.lastReviewedDate,
      snapshot: { ...profile.entitlements }
    });

    return profile;
  }

  /**
   * Parents or community members flag an admission or entitlement discrepancy.
   */
  flagDispute(schoolUdiseCode, { disputeCategory, disputeDescription }) {
    const profile = this.schools.get(schoolUdiseCode);
    if (!profile) {
      throw new Error(`School with UDISE code '${schoolUdiseCode}' not found.`);
    }

    const disputeId = `disp_${Date.now()}`;
    const dispute = {
      disputeId,
      disputeCategory, // 'RTE_DENIAL', 'MIDDAY_MEAL_QUALITY', 'UNAUTHORIZED_FEES'
      disputeDescription,
      flaggedAt: new Date().toISOString(),
      resolved: false
    };

    profile.activeDisputes.push(dispute);
    profile.verificationState = VERIFICATION_STATE.DISPUTED;

    return {
      disputeId,
      schoolUdiseCode,
      verificationState: profile.verificationState,
      totalActiveDisputes: profile.activeDisputes.filter(d => !d.resolved).length
    };
  }

  /**
   * Retrieves verified profile ensuring zero student personal data.
   */
  getSchoolProfile(schoolUdiseCode) {
    const profile = this.schools.get(schoolUdiseCode);
    if (!profile) return null;

    return {
      schoolUdiseCode: profile.schoolUdiseCode,
      schoolName: profile.schoolName,
      educationDistrict: profile.educationDistrict,
      gradesOffered: profile.gradesOffered,
      entitlements: profile.entitlements,
      verificationState: profile.verificationState,
      officialSourceUrl: profile.officialSourceUrl,
      lastReviewedDate: profile.lastReviewedDate,
      verifyingOfficer: profile.verifyingOfficer,
      totalRevisions: profile.revisions.length,
      disputesCount: profile.activeDisputes.filter(d => !d.resolved).length,
      privacyGuarantee: 'Zero student personal data collected or stored.'
    };
  }
}

export const schoolServiceInformationVerificationWorkflowService = new SchoolServiceInformationVerificationWorkflowService();

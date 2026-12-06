/**
 * issue2189ArunachalScholarshipService.js
 *
 * Issue #2189: Arunachal Pradesh state merit and post-matric scholarship opportunities.
 *
 * Provides structured awareness for Arunachal Pradesh students covering
 * administering departments, official portals (DHTE Arunachal & NSP),
 * study-level coverage, remote-area/low-connectivity guidance, and freshness checks.
 *
 * Guidance is strictly informational; final eligibility and application decisions
 * belong to the administering authority.
 */

export const ARUNACHAL_JURISDICTION = 'Arunachal Pradesh';

export const INFORMATIONAL_DISCLAIMER =
  'This guide is informational only. Final eligibility, benefit amounts, and application timelines are governed by official Government of Arunachal Pradesh and Government of India (NSP) notifications.';

export const PRIVACY_NOTICE =
  'Do not collect or store Aadhaar numbers, bank details, OTPs, or scholarship portal passwords.';

export const ARUNACHAL_SCHOLARSHIP_SCHEMES = Object.freeze([
  {
    id: 'ap-nsp-st-post-matric',
    jurisdiction: ARUNACHAL_JURISDICTION,
    schemeType: 'centrally_sponsored',
    schemeName: 'Umbrella Scheme for Education of ST Children - Post-Matric Scholarship (NSP)',
    administeringDepartment:
      'Directorate of Higher & Technical Education (DHTE), Government of Arunachal Pradesh (via NSP)',
    studyLevels: ['Class XI-XII', 'Undergraduate', 'Postgraduate', 'Technical / Professional'],
    academicYear: '2025-26',
    officialPortalUrl: 'https://scholarships.gov.in',
    statePortalUrl: 'https://dhtearunachal.gov.in',
    lastVerified: '2026-03-01',
    applicationSteps: [
      'Complete One-Time Registration (OTR) on the National Scholarship Portal (NSP).',
      'Select the applicable ST Post-Matric scheme and enter institution/course details.',
      'Upload required documents and submit for Institute Nodal Officer (INO) verification.',
      'Track verification status from Institute to State Nodal Officer on NSP.',
    ],
    renewalGuidance:
      'Use your existing NSP OTR/application ID for renewal and ensure your institution verifies promotion.',
  },
  {
    id: 'ap-state-merit-stipend',
    jurisdiction: ARUNACHAL_JURISDICTION,
    schemeType: 'state_administered',
    schemeName: 'Arunachal Pradesh State Stipend & Merit Scholarship Schemes',
    administeringDepartment:
      'Directorate of Higher & Technical Education (DHTE), Government of Arunachal Pradesh',
    studyLevels: ['Higher Secondary', 'Undergraduate', 'Postgraduate / Technical'],
    academicYear: '2025-26',
    officialPortalUrl: 'https://dhtearunachal.gov.in',
    statePortalUrl: 'https://arunachalpradesh.gov.in',
    lastVerified: '2026-03-01',
    applicationSteps: [
      'Check the latest official circular on dhtearunachal.gov.in for active state stipend/merit schemes.',
      'Prepare APST / PRC, bonafide, and mark sheet documents as specified in the circular.',
      'Submit through the designated official portal or institution nodal officer.',
    ],
    renewalGuidance:
      'Renewal depends on annual DHTE Arunachal notification and satisfactory academic progression.',
  },
]);

export const REMOTE_CONNECTIVITY_GUIDANCE = Object.freeze([
  'In remote circles/districts with intermittent internet, prepare all required documents (bonafide, mark sheets, APST/PRC, income certificate) offline before visiting a Common Service Centre (CSC) or college help desk.',
  'Request a printed or written acknowledgement slip with your masked application reference number after submission.',
  'Never share your NSP/portal password or OTP with any cyber-cafe operator or intermediary.',
]);

/**
 * Evaluates whether a source record is fresh or stale relative to a reference date.
 */
export function evaluateSourceFreshness(lastVerifiedIso, referenceDate = new Date(), maxAgeDays = 90) {
  if (!lastVerifiedIso || typeof lastVerifiedIso !== 'string') {
    return { isStale: true, ageDays: null, status: 'unverified' };
  }
  const verifiedMs = Date.parse(lastVerifiedIso);
  if (Number.isNaN(verifiedMs)) {
    return { isStale: true, ageDays: null, status: 'invalid-date' };
  }
  const refMs = referenceDate instanceof Date ? referenceDate.getTime() : Date.parse(referenceDate);
  if (Number.isNaN(refMs)) {
    return { isStale: true, ageDays: null, status: 'invalid-reference' };
  }
  const ageDays = Math.floor((refMs - verifiedMs) / (1000 * 60 * 60 * 24));
  const isStale = ageDays > maxAgeDays;
  return {
    isStale,
    ageDays,
    status: isStale ? 'stale' : 'fresh',
  };
}

/**
 * Returns Arunachal Pradesh scholarship schemes, optionally filtered by schemeType,
 * with freshness metadata and informational/privacy notices.
 */
export function getArunachalScholarshipSchemes(schemeType = null, referenceDate = new Date()) {
  const list = schemeType
    ? ARUNACHAL_SCHOLARSHIP_SCHEMES.filter((s) => s.schemeType === schemeType)
    : ARUNACHAL_SCHOLARSHIP_SCHEMES;

  return list.map((scheme) => ({
    ...scheme,
    freshness: evaluateSourceFreshness(scheme.lastVerified, referenceDate),
    disclaimer: INFORMATIONAL_DISCLAIMER,
    privacyNotice: PRIVACY_NOTICE,
  }));
}

/**
 * issue2193KeralaEgrantzNavigatorService.js
 *
 * Issue #2193: Kerala student scholarship and e-Grantz awareness navigator.
 *
 * Distinguishes Kerala e-Grantz workflows from other state/central scholarship
 * portals, with Malayalam/English guidance, document checklist, common issue
 * troubleshooting, and source freshness checks.
 *
 * Guidance is strictly informational; final eligibility and application decisions
 * belong to the administering authority.
 */

export const KERALA_JURISDICTION = 'Kerala';

export const INFORMATIONAL_DISCLAIMER =
  'This guide is informational only. Final eligibility, benefit amounts, and application timelines are governed by official Government of Kerala and Government of India notifications.';

export const PRIVACY_NOTICE =
  'Do not collect or store Aadhaar numbers, bank details, OTPs, or scholarship portal passwords.';

export const KERALA_SCHOLARSHIP_PORTALS = Object.freeze([
  {
    id: 'kerala-egrantz',
    portalGroup: 'egrantz',
    schemeName: 'e-Grantz 3.0 (SC / ST / OBC / OEC Post-Matric & Educational Concessions)',
    administeringDepartment:
      'Scheduled Castes / Scheduled Tribes / Backward Classes Development Departments, Government of Kerala',
    targetGroup: 'Eligible SC, ST, OBC, and OEC students studying in recognized institutions in Kerala',
    academicYear: '2025-26',
    officialPortalUrl: 'https://egrantz.kerala.gov.in',
    lastVerified: '2026-03-01',
    workflowSummary:
      'Register/login on e-Grantz 3.0, submit course and community details, and complete institution-level verification through your college/school nodal officer.',
    renewalNote:
      'For renewal, update academic promotion/attendance details through your institution on e-Grantz without creating a duplicate profile.',
  },
  {
    id: 'kerala-dce-portal',
    portalGroup: 'other_kerala_or_central',
    schemeName: 'DCE Kerala Scholarships (State Merit / Higher Education Schemes)',
    administeringDepartment: 'Directorate of Collegiate Education (DCE), Government of Kerala',
    targetGroup: 'Eligible undergraduate and postgraduate students in Kerala colleges under DCE-notified schemes',
    academicYear: '2025-26',
    officialPortalUrl: 'https://dcescholarship.kerala.gov.in',
    lastVerified: '2026-03-01',
    workflowSummary:
      'Apply separately on the DCE Scholarship portal for DCE-administered schemes; do not confuse DCE applications with e-Grantz.',
    renewalNote:
      'Follow the annual DCE renewal circular and submit mark sheets to your college nodal officer.',
  },
  {
    id: 'kerala-nsp-central',
    portalGroup: 'other_kerala_or_central',
    schemeName: 'National Scholarship Portal (NSP) Central Schemes',
    administeringDepartment: 'Ministry of Electronics & IT / Respective Central Ministries',
    targetGroup: 'Eligible students in Kerala applying for Central Sector, Minority, or UGC/AICTE schemes',
    academicYear: '2025-26',
    officialPortalUrl: 'https://scholarships.gov.in',
    lastVerified: '2026-03-01',
    workflowSummary:
      'Complete One-Time Registration (OTR) on NSP and submit for Institute Nodal Officer (INO) verification.',
    renewalNote:
      'Use your existing NSP OTR/application ID for renewal in the next academic year.',
  },
]);

export const DOCUMENT_CHECKLIST = Object.freeze([
  'Community / caste certificate issued by the competent revenue authority (where applicable)',
  'Income certificate (if required by the specific scheme)',
  'Bonafide student / institution admission proof for the current academic year',
  'Previous qualifying examination mark sheet',
  'Fee receipt / course fee structure from the institution',
]);

export const COMMON_ISSUES_TROUBLESHOOTING = Object.freeze([
  {
    id: 'institute-pending',
    issue: 'Application pending at Institution / Principal level',
    guidance:
      'Contact your college/school scholarship nodal officer with your masked application reference to confirm verification.',
  },
  {
    id: 'document-mismatch',
    issue: 'Returned due to certificate or name mismatch',
    guidance:
      'Read the exact remark on the official portal and upload a legible, matching certificate if the correction window is open.',
  },
]);

export const BILINGUAL_GUIDANCE = Object.freeze([
  {
    id: 'ml-en-egrantz-vs-other',
    titleEn: 'Distinguish e-Grantz from DCE and NSP Portals',
    titleMl: 'ഇ-ഗ്രാന്റ്സ്, DCE, NSP പോർട്ടലുകൾ തമ്മിലുള്ള വ്യത്യാസം',
    bodyEn:
      'Use egrantz.kerala.gov.in for SC/ST/OBC/OEC e-Grantz concessions, dcescholarship.kerala.gov.in for DCE schemes, and scholarships.gov.in for Central NSP schemes.',
    bodyMl:
      'SC/ST/OBC/OEC ഇ-ഗ്രാന്റ്സ് ആനുകൂല്യങ്ങൾക്ക് egrantz.kerala.gov.in, DCE സ്കീമുകൾക്ക് dcescholarship.kerala.gov.in, കേന്ദ്ര NSP സ്കീമുകൾക്ക് scholarships.gov.in എന്നിവ ഉപയോഗിക്കുക.',
  },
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
 * Returns Kerala scholarship portals, optionally filtered by portalGroup ('egrantz' or 'other_kerala_or_central').
 */
export function getKeralaScholarshipPortals(portalGroup = null, referenceDate = new Date()) {
  const list = portalGroup
    ? KERALA_SCHOLARSHIP_PORTALS.filter((p) => p.portalGroup === portalGroup)
    : KERALA_SCHOLARSHIP_PORTALS;

  return list.map((portal) => ({
    ...portal,
    freshness: evaluateSourceFreshness(portal.lastVerified, referenceDate),
    disclaimer: INFORMATIONAL_DISCLAIMER,
    privacyNotice: PRIVACY_NOTICE,
  }));
}

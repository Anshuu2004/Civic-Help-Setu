/**
 * issue2209AndamanNicobarScholarshipService.js
 *
 * Issue #2209: Andaman and Nicobar Islands student scholarship awareness navigator.
 *
 * Provides a UT-specific directory for currently notified student scholarships
 * (tribal welfare, pre-matric/post-matric via NSP, and UT Directorate of Education
 * support), with a low-connectivity-friendly printable school notice and freshness checks.
 *
 * Guidance is strictly informational; final eligibility and disbursement decisions
 * belong to the administering authority.
 */

export const UT_JURISDICTION = 'Andaman and Nicobar Islands';

export const INFORMATIONAL_DISCLAIMER =
  'This guide is informational only. Final eligibility, benefit amounts, and deadlines are governed by official Andaman and Nicobar Administration and Government of India (NSP) notifications.';

export const PRIVACY_NOTICE =
  'Do not collect or store Aadhaar numbers, bank details, OTPs, or scholarship portal passwords.';

export const ANDAMAN_NICOBAR_SCHEMES = Object.freeze([
  {
    id: 'an-nsp-tribal-post-matric',
    jurisdiction: UT_JURISDICTION,
    schemeType: 'centrally_sponsored',
    schemeName: 'Pre-Matric & Post-Matric Scholarship for ST Students (NSP)',
    administeringDepartment:
      'Directorate of Tribal Welfare, Andaman & Nicobar Administration (via National Scholarship Portal)',
    studyStages: ['Pre-Matric (Classes IX-X)', 'Post-Matric (Class XI to Higher Education)'],
    academicYear: '2025-26',
    cycleStatus: 'check_portal',
    officialPortalUrl: 'https://scholarships.gov.in',
    utPortalUrl: 'https://www.andaman.gov.in',
    lastVerified: '2026-03-01',
    islandSupportNote:
      'Students in remote islands with limited connectivity can request their school/college nodal officer or nearest Common Service Centre (CSC) for form submission assistance without sharing passwords or OTPs.',
    requiredDocuments: [
      'Valid ST / Islander / category certificate (as applicable)',
      'Bonafide student certificate from the recognized school/college',
      'Previous academic year mark sheet',
      'Income certificate issued by competent authority',
    ],
  },
  {
    id: 'an-ut-education-assistance',
    jurisdiction: UT_JURISDICTION,
    schemeType: 'ut_administered',
    schemeName: 'Andaman & Nicobar UT Education & Higher Studies Assistance',
    administeringDepartment: 'Directorate of Education, Andaman & Nicobar Administration',
    studyStages: ['School Education', 'Undergraduate / Technical / Higher Education'],
    academicYear: '2025-26',
    cycleStatus: 'check_portal',
    officialPortalUrl: 'https://edurec.andaman.gov.in',
    utPortalUrl: 'https://www.andaman.gov.in',
    lastVerified: '2026-03-01',
    islandSupportNote:
      'Check official circulars issued by the Directorate of Education, Port Blair, and your institution notice board for current-year scholarship/stipend notices.',
    requiredDocuments: [
      'Institution enrollment / bonafide certificate',
      'Academic progress / mark sheet',
      'Residence / local certificate if specified in the official circular',
    ],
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
 * Returns Andaman & Nicobar scholarship schemes, optionally filtered by schemeType,
 * with freshness metadata and informational/privacy notices.
 */
export function getAndamanNicobarSchemes(schemeType = null, referenceDate = new Date()) {
  const list = schemeType
    ? ANDAMAN_NICOBAR_SCHEMES.filter((s) => s.schemeType === schemeType)
    : ANDAMAN_NICOBAR_SCHEMES;

  return list.map((scheme) => ({
    ...scheme,
    freshness: evaluateSourceFreshness(scheme.lastVerified, referenceDate),
    disclaimer: INFORMATIONAL_DISCLAIMER,
    privacyNotice: PRIVACY_NOTICE,
  }));
}

/**
 * Generates a low-connectivity, plain-text printable school notice for a scheme.
 */
export function formatPrintableSchoolNotice(schemeId) {
  const scheme = ANDAMAN_NICOBAR_SCHEMES.find((s) => s.id === schemeId);
  if (!scheme) {
    return null;
  }
  return [
    `SCHOLARSHIP AWARENESS NOTICE (${UT_JURISDICTION})`,
    `Scheme: ${scheme.schemeName}`,
    `Department: ${scheme.administeringDepartment}`,
    `Academic Year: ${scheme.academicYear} (Last Verified: ${scheme.lastVerified})`,
    `Official Portal: ${scheme.officialPortalUrl}`,
    `Documents: ${scheme.requiredDocuments.join('; ')}`,
    `Note: ${PRIVACY_NOTICE}`,
  ].join('\n');
}

/**
 * issue2185MizoramScholarshipService.js
 *
 * Issue #2185: Mizoram student scholarship guide with Mizo and English awareness content.
 *
 * Distinguishes state-funded (Mizoram Scholarship Board) and centrally sponsored (NSP)
 * schemes, marks unverified rules as pending review, provides Mizo/English summaries,
 * a printable checklist, and source freshness checks.
 *
 * Guidance is strictly informational; final eligibility and application decisions
 * belong to the administering authority.
 */

export const MIZORAM_JURISDICTION = 'Mizoram';

export const INFORMATIONAL_DISCLAIMER =
  'This guide is informational only. Final eligibility, benefit amounts, and deadlines are governed by official Mizoram Scholarship Board and Government of India (NSP) notifications.';

export const PRIVACY_NOTICE =
  'Do not collect or store Aadhaar numbers, bank details, OTPs, or scholarship portal passwords.';

export const MIZORAM_SCHOLARSHIP_SCHEMES = Object.freeze([
  {
    id: 'mz-nsp-st-post-matric',
    jurisdiction: MIZORAM_JURISDICTION,
    fundingType: 'centrally_sponsored',
    schemeName: 'Post-Matric Scholarship for ST Students (NSP)',
    administeringDepartment:
      'Mizoram Scholarship Board / Higher & Technical Education Dept, Govt. of Mizoram (via NSP)',
    academicYear: '2025-26',
    officialPortalUrl: 'https://scholarships.gov.in',
    statePortalUrl: 'https://msb.mizoram.gov.in',
    lastVerified: '2026-03-01',
    verificationStatus: 'verified',
    requiredDocuments: [
      'Valid ST / tribal certificate issued by competent authority',
      'Bonafide student certificate from recognized institution',
      'Previous academic year mark sheet',
      'Income certificate (if required by scheme)',
    ],
  },
  {
    id: 'mz-state-merit-assistance',
    jurisdiction: MIZORAM_JURISDICTION,
    fundingType: 'state_funded',
    schemeName: 'Mizoram State Merit & Higher Education Assistance',
    administeringDepartment:
      'Mizoram Scholarship Board, Higher & Technical Education Dept, Govt. of Mizoram',
    academicYear: '2025-26',
    officialPortalUrl: 'https://msb.mizoram.gov.in',
    statePortalUrl: 'https://mizoram.gov.in',
    lastVerified: '2026-03-01',
    verificationStatus: 'pending_review',
    requiredDocuments: [
      'Mizoram domicile / residential proof',
      'Institution enrollment / bonafide certificate',
      'Academic mark sheet',
    ],
  },
]);

export const BILINGUAL_SUMMARIES = Object.freeze([
  {
    id: 'mz-en-overview',
    titleEn: 'State-Funded vs. Centrally Sponsored Scholarships in Mizoram',
    titleMizo: 'Mizoram-a State leh Central Scholarship Dan Danglamna',
    bodyEn:
      'Centrally sponsored ST Post-Matric scholarships are applied through the National Scholarship Portal (scholarships.gov.in), while state-notified schemes are administered by the Mizoram Scholarship Board (msb.mizoram.gov.in).',
    bodyMizo:
      'Central ST Post-Matric scholarship te chu National Scholarship Portal (scholarships.gov.in) kaltlangin dil tur a ni a, state scheme te erawh Mizoram Scholarship Board (msb.mizoram.gov.in) hnuaiah enkawl a ni.',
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
 * Returns Mizoram scholarship schemes, optionally filtered by fundingType.
 */
export function getMizoramScholarshipSchemes(fundingType = null, referenceDate = new Date()) {
  const list = fundingType
    ? MIZORAM_SCHOLARSHIP_SCHEMES.filter((s) => s.fundingType === fundingType)
    : MIZORAM_SCHOLARSHIP_SCHEMES;

  return list.map((scheme) => ({
    ...scheme,
    isPendingReview: scheme.verificationStatus === 'pending_review',
    freshness: evaluateSourceFreshness(scheme.lastVerified, referenceDate),
    disclaimer: INFORMATIONAL_DISCLAIMER,
    privacyNotice: PRIVACY_NOTICE,
  }));
}

/**
 * Generates a printable checklist for a Mizoram scholarship scheme.
 */
export function formatPrintableChecklist(schemeId) {
  const scheme = MIZORAM_SCHOLARSHIP_SCHEMES.find((s) => s.id === schemeId);
  if (!scheme) {
    return null;
  }
  return [
    `SCHOLARSHIP CHECKLIST (${MIZORAM_JURISDICTION})`,
    `Scheme: ${scheme.schemeName}`,
    `Department: ${scheme.administeringDepartment}`,
    `Official Portal: ${scheme.officialPortalUrl}`,
    `Academic Year: ${scheme.academicYear} (Last Verified: ${scheme.lastVerified})`,
    `Documents: ${scheme.requiredDocuments.join('; ')}`,
    `Note: ${PRIVACY_NOTICE}`,
  ].join('\n');
}

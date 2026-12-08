/**
 * issue2181WbSvmcmAikyashreeService.js
 *
 * Issue #2181: West Bengal student guide to Swami Vivekananda Merit-cum-Means (SVMCM)
 * and Aikyashree scholarship pathways.
 *
 * Maintains strictly separate scheme records, provides a non-binding comparison
 * to help students choose which official guide to read next, Bengali/English
 * summaries, and source freshness checks.
 */

export const WB_JURISDICTION = 'West Bengal';

export const INFORMATIONAL_DISCLAIMER =
  'This guide is informational only. Final eligibility, benefit amounts, and deadlines are governed by official Government of West Bengal and WBMDFC notifications.';

export const PRIVACY_NOTICE =
  'Do not collect or store Aadhaar numbers, bank details, OTPs, or scholarship portal passwords.';

export const WB_SCHOLARSHIP_SCHEMES = Object.freeze([
  {
    id: 'wb-svmcm',
    schemeKey: 'svmcm',
    jurisdiction: WB_JURISDICTION,
    schemeName: 'Swami Vivekananda Merit-cum-Means (SVMCM) Scholarship',
    administeringDepartment: 'Department of Higher Education, Government of West Bengal',
    intendedFor: 'Meritorious students domiciled in West Bengal from economically weaker families',
    studyLevels: ['Higher Secondary (Class XI-XII)', 'Undergraduate', 'Postgraduate', 'Engineering / Medical / Technical'],
    academicYear: '2025-26',
    officialPortalUrl: 'https://svmcm.wbhed.gov.in',
    lastVerified: '2026-03-01',
    applicationSteps: [
      'Register on svmcm.wbhed.gov.in under the relevant Directorate.',
      'Fill academic, family income, and institution details and upload required certificates.',
      'Submit for Institution / Head of Institution verification.',
    ],
    renewalGuidance:
      'Apply for renewal on svmcm.wbhed.gov.in after promotion to the next class/semester with required mark sheets.',
    supportRoute: 'Use the official SVMCM portal helpdesk/grievance section or contact your institution nodal officer.',
  },
  {
    id: 'wb-aikyashree',
    schemeKey: 'aikyashree',
    jurisdiction: WB_JURISDICTION,
    schemeName: 'Aikyashree Scholarship (WBMDFC)',
    administeringDepartment:
      'West Bengal Minorities Development & Finance Corporation (WBMDFC), Minority Affairs & Madrasah Education Dept',
    intendedFor: 'Eligible minority community students domiciled in West Bengal',
    studyLevels: ['Pre-Matric', 'Post-Matric', 'Merit-cum-Means (Technical/Professional)'],
    academicYear: '2025-26',
    officialPortalUrl: 'https://wbmdfcscholarship.in',
    lastVerified: '2026-03-01',
    applicationSteps: [
      'Select the applicable Aikyashree scheme (Pre-Matric, Post-Matric, or MCM) on wbmdfcscholarship.in.',
      'Complete student registration and upload community/income/academic documents as notified.',
      'Submit for school/college verification and track status on the WBMDFC portal.',
    ],
    renewalGuidance:
      'Renew through the Aikyashree portal using your existing student ID and updated academic promotion proof.',
    supportRoute: 'Use the WBMDFC Aikyashree student helpdesk or District Minority Affairs office.',
  },
]);

export const SCHEME_COMPARISON = Object.freeze([
  {
    dimension: 'Administering Authority',
    svmcm: 'Department of Higher Education, Govt. of West Bengal',
    aikyashree: 'WBMDFC (Minority Affairs & Madrasah Education Dept, Govt. of West Bengal)',
  },
  {
    dimension: 'Official Portal',
    svmcm: 'https://svmcm.wbhed.gov.in',
    aikyashree: 'https://wbmdfcscholarship.in',
  },
  {
    dimension: 'Rule Separation',
    svmcm: 'Governed solely by SVMCM official notifications; not an eligibility guarantee.',
    aikyashree: 'Governed solely by WBMDFC Aikyashree notifications; not an eligibility guarantee.',
  },
]);

export const BILINGUAL_SUMMARIES = Object.freeze([
  {
    id: 'bn-en-separate-pathways',
    titleEn: 'SVMCM and Aikyashree Are Separate Portals',
    titleBn: 'SVMCM এবং ঐক্যশ্রী সম্পূর্ণ আলাদা স্কলারশিপ পোর্টাল',
    bodyEn:
      'SVMCM (svmcm.wbhed.gov.in) and Aikyashree (wbmdfcscholarship.in) have separate eligibility rules, portals, and administering departments. Always verify rules on the respective official portal.',
    bodyBn:
      'স্বামী বিবেকানন্দ মেরিট-কাম-মিনস (svmcm.wbhed.gov.in) এবং ঐক্যশ্রী (wbmdfcscholarship.in) দুটি আলাদা পোর্টাল ও দপ্তরের অধীনে পরিচালিত হয়। প্রতিটি প্রকল্পের নিয়ম নিজস্ব অফিসিয়াল পোর্টাল থেকে যাচাই করুন।',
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
 * Returns West Bengal schemes, optionally filtered by schemeKey ('svmcm' or 'aikyashree').
 */
export function getWbScholarshipSchemes(schemeKey = null, referenceDate = new Date()) {
  const list = schemeKey
    ? WB_SCHOLARSHIP_SCHEMES.filter((s) => s.schemeKey === schemeKey)
    : WB_SCHOLARSHIP_SCHEMES;

  return list.map((scheme) => ({
    ...scheme,
    freshness: evaluateSourceFreshness(scheme.lastVerified, referenceDate),
    disclaimer: INFORMATIONAL_DISCLAIMER,
    privacyNotice: PRIVACY_NOTICE,
  }));
}

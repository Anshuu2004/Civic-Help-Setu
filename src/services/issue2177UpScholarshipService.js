/**
 * issue2177UpScholarshipService.js
 *
 * Issue #2177: Uttar Pradesh UP Scholarship awareness journey for pre-matric
 * and post-matric students.
 *
 * Separates Pre-Matric, Post-Matric Intermediate, and Post-Matric Other Than
 * Intermediate routes, distinguishes Fresh vs Renewal applications, and provides
 * a Hindi/English explainer, school notice-board summary, and freshness checks.
 */

export const UP_JURISDICTION = 'Uttar Pradesh';

export const INFORMATIONAL_DISCLAIMER =
  'This guide is informational only. Final eligibility, fee reimbursement, and timelines are governed by official Government of Uttar Pradesh notifications.';

export const PRIVACY_NOTICE =
  'Do not collect or store Aadhaar numbers, bank details, OTPs, or scholarship portal passwords.';

export const UP_SCHOLARSHIP_ROUTES = Object.freeze([
  {
    id: 'up-pre-matric',
    routeKey: 'pre_matric',
    jurisdiction: UP_JURISDICTION,
    schemeName: 'UP Pre-Matric Scholarship (Classes IX & X)',
    administeringDepartment:
      'Social Welfare / Backward Classes / Minority Welfare Departments, Government of Uttar Pradesh',
    classCoverage: 'Classes IX and X',
    academicYear: '2025-26',
    officialPortalUrl: 'https://scholarship.up.gov.in',
    grievanceUrl: 'https://jansunwai.up.nic.in',
    lastVerified: '2026-03-01',
    freshVsRenewalNote:
      'Class IX students typically apply as Fresh; Class X students continuing from Class IX apply as Renewal using their previous registration number.',
  },
  {
    id: 'up-post-matric-inter',
    routeKey: 'post_matric_inter',
    jurisdiction: UP_JURISDICTION,
    schemeName: 'UP Post-Matric Intermediate Scholarship (Classes XI & XII)',
    administeringDepartment:
      'Social Welfare / Backward Classes / Minority Welfare Departments, Government of Uttar Pradesh',
    classCoverage: 'Classes XI and XII',
    academicYear: '2025-26',
    officialPortalUrl: 'https://scholarship.up.gov.in',
    grievanceUrl: 'https://jansunwai.up.nic.in',
    lastVerified: '2026-03-01',
    freshVsRenewalNote:
      'Class XI students apply as Fresh; Class XII students apply as Renewal.',
  },
  {
    id: 'up-post-matric-other',
    routeKey: 'post_matric_other',
    jurisdiction: UP_JURISDICTION,
    schemeName: 'UP Post-Matric Other Than Intermediate (UG / PG / Technical / Diploma)',
    administeringDepartment:
      'Social Welfare / Backward Classes / Minority Welfare Departments, Government of Uttar Pradesh',
    classCoverage: 'Undergraduate, Postgraduate, Diploma, and Technical courses',
    academicYear: '2025-26',
    officialPortalUrl: 'https://scholarship.up.gov.in',
    grievanceUrl: 'https://jansunwai.up.nic.in',
    lastVerified: '2026-03-01',
    freshVsRenewalNote:
      'First-year students in a course apply as Fresh; continuing students in subsequent years apply as Renewal.',
  },
]);

export const STEP_BY_STEP_CHECKLIST = Object.freeze([
  'Confirm domicile, category, and income conditions from the current UP Scholarship official notification.',
  'Register (Fresh) or log in (Renewal) on scholarship.up.gov.in.',
  'Complete the form, lock it after careful review, and submit the hard copy with supporting documents to your institution for verification.',
  'Check status only on scholarship.up.gov.in and use the official correction window if flagged as suspect/defective.',
]);

export const COMMON_REJECTION_REASONS = Object.freeze([
  'Income or caste certificate number mismatch with e-District records',
  'Enrollment / fee / attendance not verified by the institution',
  'Duplicate registration or incorrect Fresh vs Renewal selection',
]);

export const BILINGUAL_EXPLAINER = Object.freeze([
  {
    id: 'hi-en-fresh-renewal',
    titleEn: 'Fresh vs. Renewal on UP Scholarship Portal',
    titleHi: 'यूपी स्कॉलरशिप पोर्टल पर फ्रेश (Fresh) बनाम रिन्यूअल (Renewal)',
    bodyEn:
      'Select Fresh only for your first year in that stage/course; select Renewal for the next class/year in the same stage. Never share OTPs or passwords.',
    bodyHi:
      'किसी स्तर/कोर्स के पहले वर्ष के लिए ही Fresh चुनें; उसी स्तर के अगले वर्ष के लिए Renewal चुनें। कभी भी OTP या पासवर्ड साझा न करें।',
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
 * Returns UP Scholarship routes, optionally filtered by routeKey.
 */
export function getUpScholarshipRoutes(routeKey = null, referenceDate = new Date()) {
  const list = routeKey
    ? UP_SCHOLARSHIP_ROUTES.filter((r) => r.routeKey === routeKey)
    : UP_SCHOLARSHIP_ROUTES;

  return list.map((route) => ({
    ...route,
    freshness: evaluateSourceFreshness(route.lastVerified, referenceDate),
    disclaimer: INFORMATIONAL_DISCLAIMER,
    privacyNotice: PRIVACY_NOTICE,
  }));
}

/**
 * Formats a school notice-board summary for a UP Scholarship route.
 */
export function formatSchoolNoticeSummary(routeKey) {
  const route = UP_SCHOLARSHIP_ROUTES.find((r) => r.routeKey === routeKey);
  if (!route) {
    return null;
  }
  return [
    `NOTICE BOARD SUMMARY (${UP_JURISDICTION})`,
    `Scheme: ${route.schemeName}`,
    `Coverage: ${route.classCoverage}`,
    `Academic Year: ${route.academicYear} (Last Verified: ${route.lastVerified})`,
    `Official Portal: ${route.officialPortalUrl}`,
    `Note: ${PRIVACY_NOTICE}`,
  ].join('\n');
}

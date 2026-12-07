/**
 * issue2210ChandigarhScholarshipService.js
 *
 * Issue #2210: Chandigarh Post-Matric Scholarship and Student Benefit Explainer.
 *
 * Separates centrally sponsored scholarship routes (via NSP) from UT-administered
 * Chandigarh benefits, with official source citations, academic year, cycle status,
 * document checklist, Hindi/English FAQs, and freshness checks.
 *
 * Guidance is strictly informational; final eligibility and disbursement decisions
 * belong to the administering department.
 */

export const BENEFIT_TYPES = Object.freeze({
  CENTRALLY_SPONSORED: 'centrally_sponsored',
  UT_ADMINISTERED: 'ut_administered',
});

export const CYCLE_STATUS = Object.freeze({
  OPEN: 'open',
  CLOSED: 'closed',
  CHECK_PORTAL: 'check_portal',
});

export const INFORMATIONAL_DISCLAIMER =
  'This guide is informational only. Final eligibility, benefit amounts, and application deadlines are governed by official Chandigarh Administration and Government of India notifications.';

export const PRIVACY_NOTICE =
  'Do not enter or store Aadhaar numbers, bank account details, OTPs, or scholarship portal passwords.';

export const CHANDIGARH_SCHOLARSHIP_ROUTES = Object.freeze([
  {
    id: 'chd-nsp-post-matric-sc-obc',
    benefitType: BENEFIT_TYPES.CENTRALLY_SPONSORED,
    schemeName: 'Post-Matric Scholarship for SC / OBC / Minority Students (NSP)',
    administeringDepartment:
      'Department of Social Welfare, Women & Child Development, Chandigarh Administration (via National Scholarship Portal)',
    targetGroup: 'Domicile/eligible SC, OBC, and Minority post-matric students studying in recognized institutions',
    academicYear: '2025-26',
    cycleStatus: CYCLE_STATUS.CHECK_PORTAL,
    deadlineNote: 'Verify current cycle opening and closing dates directly on NSP; unverified dates are not displayed.',
    officialPortalUrl: 'https://scholarships.gov.in',
    grievanceUrl: 'https://scholarships.gov.in/fresh/grievance',
    lastVerified: '2026-03-01',
    applicationSteps: [
      'Complete One-Time Registration (OTR) on the National Scholarship Portal (NSP).',
      'Select the applicable Post-Matric scheme and enter academic/institute details.',
      'Upload required certificates and submit for Institute Nodal Officer (INO) verification.',
      'Track verification status from Institute to State/UT Nodal Officer on NSP.',
    ],
    renewalGuidance:
      'Use your existing NSP OTR/application ID for renewal in the next academic year and ensure your institution verifies promotion/attendance.',
  },
  {
    id: 'chd-ut-higher-education-benefit',
    benefitType: BENEFIT_TYPES.UT_ADMINISTERED,
    schemeName: 'Chandigarh UT Higher Education & Student Welfare Schemes',
    administeringDepartment: 'Directorate of Higher Education (DHE), Chandigarh Administration',
    targetGroup: 'Eligible students enrolled in Government/aided colleges and institutions in UT Chandigarh',
    academicYear: '2025-26',
    cycleStatus: CYCLE_STATUS.CHECK_PORTAL,
    deadlineNote: 'Check the official DHE Chandigarh notice board for current academic-year circulars and dates.',
    officialPortalUrl: 'https://dhe.chd.gov.in',
    grievanceUrl: 'https://chd.gov.in',
    lastVerified: '2026-03-01',
    applicationSteps: [
      'Review the active scheme circular on the Directorate of Higher Education, Chandigarh portal.',
      'Confirm institution eligibility and submit the application through your college scholarship cell or designated UT portal.',
      'Retain the acknowledgement receipt for status follow-up with your college nodal officer.',
    ],
    renewalGuidance:
      'Renewal depends on annual DHE Chandigarh notification and satisfactory academic progression.',
  },
]);

export const DOCUMENT_CHECKLIST = Object.freeze([
  'Bonafide student / institute enrollment certificate for the current academic year',
  'Previous academic year mark sheet / promotion proof',
  'Valid income certificate issued by the competent authority (if required by scheme)',
  'Category / caste / domicile certificate (where applicable)',
  'Fee receipt / tuition fee structure from the institution',
  'Bank account passbook copy (kept only for official portal upload; never share OTPs or PINs)',
]);

export const BILINGUAL_FAQS = Object.freeze([
  {
    id: 'faq-nsp-vs-ut',
    questionEn: 'How are Centrally Sponsored scholarships different from Chandigarh UT schemes?',
    questionHi: 'केंद्रीय प्रायोजित छात्रवृत्तियाँ चंडीगढ़ यूटी की योजनाओं से कैसे अलग हैं?',
    answerEn:
      'Centrally Sponsored schemes (such as SC/OBC/Minority Post-Matric scholarships) are applied through the National Scholarship Portal (NSP), whereas UT-administered benefits are notified by Chandigarh Administration departments such as DHE or Social Welfare.',
    answerHi:
      'केंद्रीय प्रायोजित योजनाएं (जैसे एससी/ओबीसी/अल्पसंख्यक पोस्ट-मैट्रिक छात्रवृत्ति) नेशनल स्कॉलरशिप पोर्टल (NSP) के माध्यम से लागू होती हैं, जबकि यूटी-प्रशासित लाभ चंडीगढ़ प्रशासन के उच्च शिक्षा निदेशालय (DHE) या समाज कल्याण विभाग द्वारा अधिसूचित किए जाते हैं।',
  },
  {
    id: 'faq-closed-cycle',
    questionEn: 'What should I do if a scholarship cycle is marked closed?',
    questionHi: 'यदि किसी छात्रवृत्ति चक्र को बंद (Closed) दिखाया गया है तो क्या करें?',
    answerEn:
      'Do not submit forms on unofficial websites. Wait for the next official academic-year notification on scholarships.gov.in or dhe.chd.gov.in.',
    answerHi:
      'अनौपचारिक वेबसाइटों पर आवेदन न करें। scholarships.gov.in या dhe.chd.gov.in पर अगली आधिकारिक अधिसूचना की प्रतीक्षा करें।',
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
 * Returns Chandigarh scholarship routes filtered by benefitType (if provided),
 * enriched with freshness metadata and closed-cycle flag.
 */
export function getChandigarhScholarshipRoutes(benefitType = null, referenceDate = new Date()) {
  const routes = benefitType
    ? CHANDIGARH_SCHOLARSHIP_ROUTES.filter((r) => r.benefitType === benefitType)
    : CHANDIGARH_SCHOLARSHIP_ROUTES;

  return routes.map((route) => ({
    ...route,
    isClosedCycle: route.cycleStatus === CYCLE_STATUS.CLOSED,
    freshness: evaluateSourceFreshness(route.lastVerified, referenceDate),
    disclaimer: INFORMATIONAL_DISCLAIMER,
    privacyNotice: PRIVACY_NOTICE,
  }));
}

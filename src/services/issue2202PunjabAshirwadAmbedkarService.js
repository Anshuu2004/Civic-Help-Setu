/**
 * issue2202PunjabAshirwadAmbedkarService.js
 *
 * Issue #2202: Punjab Ashirwad and Dr. Ambedkar Scholarship application routes.
 *
 * Provides separate explainers for Punjab's Ashirwad portal and Dr. Ambedkar
 * Scholarship Portal pathways, distinguishing state and centrally sponsored
 * components, with Punjabi/English awareness content, a printable college
 * help-desk checklist, and source freshness checks.
 *
 * Guidance is strictly informational; never infer approval or payment timing.
 */

export const PUNJAB_JURISDICTION = 'Punjab';

export const INFORMATIONAL_DISCLAIMER =
  'This guide is informational only. Final eligibility, benefit amounts, and disbursement timelines belong to the administering Punjab Government or Government of India authority.';

export const PRIVACY_NOTICE =
  'Do not collect or store Aadhaar numbers, bank account details, OTPs, or scholarship portal passwords.';

export const PUNJAB_SCHEME_PATHWAYS = Object.freeze([
  {
    id: 'punjab-ashirwad-portal',
    pathwayKey: 'ashirwad',
    schemeName: 'Punjab Ashirwad Scheme Portal',
    fundingType: 'state_sponsored',
    administeringDepartment:
      'Department of Social Justice, Empowerment and Minorities, Government of Punjab',
    targetGroup: 'Eligible beneficiaries in Punjab as notified under the Ashirwad scheme rules',
    academicYear: '2025-26',
    officialPortalUrl: 'https://ashirwad.punjab.gov.in',
    grievanceUrl: 'https://connect.punjab.gov.in',
    lastVerified: '2026-03-01',
    keyConditionsNote:
      'Check current Punjab domicile, income, and category conditions directly on the official Ashirwad portal before applying.',
    requiredDocuments: [
      'Punjab domicile / residence proof',
      'Caste / category certificate issued by competent authority',
      'Income certificate (as notified)',
      'Supporting event/eligibility certificate required by the portal',
    ],
    queryEscalationNote:
      'For delayed or returned applications, check the status remark on ashirwad.punjab.gov.in and contact the District Social Justice & Empowerment Office or Punjab Connect grievance portal.',
  },
  {
    id: 'punjab-dr-ambedkar-scholarship',
    pathwayKey: 'dr_ambedkar',
    schemeName: 'Dr. Ambedkar Scholarship Portal (Post-Matric SC / OBC)',
    fundingType: 'centrally_sponsored_and_state_share',
    administeringDepartment:
      'Department of Social Justice, Empowerment and Minorities, Government of Punjab',
    targetGroup: 'Eligible SC and OBC post-matric students domiciled in Punjab studying in recognized institutions',
    academicYear: '2025-26',
    officialPortalUrl: 'https://scholarships.punjab.gov.in',
    grievanceUrl: 'https://connect.punjab.gov.in',
    lastVerified: '2026-03-01',
    keyConditionsNote:
      'Post-Matric SC/OBC scholarships involve centrally sponsored norms alongside state-level portal processing; verify current course/income limits on scholarships.punjab.gov.in.',
    requiredDocuments: [
      'Punjab domicile certificate',
      'Valid SC / OBC caste certificate',
      'Family income certificate for the current assessment year',
      'Bonafide / institution fee receipt and previous mark sheet',
    ],
    queryEscalationNote:
      'If your form is returned or pending at institute level, contact your college scholarship nodal officer first; for department-level delays, use the official portal grievance/Punjab Connect route.',
  },
]);

export const BILINGUAL_AWARENESS = Object.freeze([
  {
    id: 'pa-en-separate-portals',
    titleEn: 'Separate Portals for Ashirwad and Dr. Ambedkar Scholarships',
    titlePa: 'ਆਸ਼ੀਰਵਾਦ ਅਤੇ ਡਾ. ਅੰਬੇਡਕਰ ਸਕਾਲਰਸ਼ਿਪ ਲਈ ਵੱਖ-ਵੱਖ ਪੋਰਟਲ',
    bodyEn:
      'Apply for Ashirwad benefits on ashirwad.punjab.gov.in and for Post-Matric SC/OBC scholarships on scholarships.punjab.gov.in. Do not submit scholarship applications on unofficial websites.',
    bodyPa:
      'ਆਸ਼ੀਰਵਾਦ ਸਕੀਮ ਲਈ ashirwad.punjab.gov.in ਅਤੇ ਪੋਸਟ-ਮੈਟ੍ਰਿਕ SC/OBC ਸਕਾਲਰਸ਼ਿਪ ਲਈ scholarships.punjab.gov.in ਦੀ ਵਰਤੋਂ ਕਰੋ। ਅਣਅਧਿਕਾਰਤ ਵੈੱਬਸਾਈਟਾਂ ਤੇ ਅਰਜ਼ੀ ਨਾ ਦਿਓ।',
  },
  {
    id: 'pa-en-no-payment-guarantee',
    titleEn: 'No Guaranteed Approval or Payment Date',
    titlePa: 'ਮਨਜ਼ੂਰੀ ਜਾਂ ਭੁਗਤਾਨ ਦੀ ਕੋਈ ਪੱਕੀ ਤਾਰੀਖ਼ ਨਹੀਂ',
    bodyEn:
      'Institute verification or portal submission does not guarantee approval or a specific disbursement date. Track status only on the official portal.',
    bodyPa:
      'ਕਾਲਜ ਵੈਰੀਫਿਕੇਸ਼ਨ ਜਾਂ ਪੋਰਟਲ ਸਬਮਿਸ਼ਨ ਨਾਲ ਮਨਜ਼ੂਰੀ ਜਾਂ ਭੁਗਤਾਨ ਦੀ ਤਾਰੀਖ਼ ਪੱਕੀ ਨਹੀਂ ਹੁੰਦੀ। ਸਿਰਫ਼ ਅਧਿਕਾਰਤ ਪੋਰਟਲ ਤੇ ਹੀ ਸਥਿਤੀ ਚੈੱਕ ਕਰੋ।',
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
 * Returns Punjab pathways, optionally filtered by pathwayKey ('ashirwad' or 'dr_ambedkar').
 */
export function getPunjabScholarshipPathways(pathwayKey = null, referenceDate = new Date()) {
  const list = pathwayKey
    ? PUNJAB_SCHEME_PATHWAYS.filter((p) => p.pathwayKey === pathwayKey)
    : PUNJAB_SCHEME_PATHWAYS;

  return list.map((pathway) => ({
    ...pathway,
    freshness: evaluateSourceFreshness(pathway.lastVerified, referenceDate),
    disclaimer: INFORMATIONAL_DISCLAIMER,
    privacyNotice: PRIVACY_NOTICE,
  }));
}

/**
 * Generates a printable college help-desk checklist for the selected pathway.
 */
export function formatPrintableCollegeChecklist(pathwayKey) {
  const pathway = PUNJAB_SCHEME_PATHWAYS.find((p) => p.pathwayKey === pathwayKey);
  if (!pathway) {
    return null;
  }
  return [
    `COLLEGE HELP-DESK CHECKLIST (${PUNJAB_JURISDICTION})`,
    `Scheme: ${pathway.schemeName}`,
    `Department: ${pathway.administeringDepartment}`,
    `Official Portal: ${pathway.officialPortalUrl}`,
    `Academic Year: ${pathway.academicYear} (Last Verified: ${pathway.lastVerified})`,
    `Documents: ${pathway.requiredDocuments.join('; ')}`,
    `Note: ${PRIVACY_NOTICE}`,
  ].join('\n');
}

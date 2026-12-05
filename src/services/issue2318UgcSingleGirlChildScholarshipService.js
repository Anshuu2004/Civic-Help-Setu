/**
 * UGC P.G. Indira Gandhi Scholarship for Single Girl Child: requirements and cycle guide (#2318).
 *
 * Every rule below was read from an official document and points back at it. Anything that could not be read
 * from one is `null` and is shown as unknown.
 *
 * Status, from the documents read: this scheme has been merged into the UGC "National Scholarship for Post Graduate
 * Studies" (NSPG). The National Scholarship Portal lists NSPG for Academic Year 2026-27 and does not list the single girl
 * child scheme on its own. A single girl child now applies through NSPG, where single, twin and fraternal girl
 * children are filled first in the slots reserved for women. The old rules are kept apart in `legacyRules`.
 */
import { guideJourney, portalFallback, printableChecklist } from './aicteScholarshipJourneyCore.js';

const NSPG_GUIDELINE = 'https://scholarships.gov.in/public/schemeGuidelines/Guidelines_NATIONAL_SCHOLARSHIP_FOR_POSTGRADUATE_STUDIES_UGC_2324.pdf';
const NSPG_FAQ = 'https://scholarships.gov.in/public/FAQ/FAQ_NSPG.pdf';
const NSP_LISTING = 'https://scholarships.gov.in/All-Scholarships';
const UGC_NSPG_PAGE = 'https://www.ugc.gov.in/Scholarships/stu_Scholarship6';
const UGC_SGC_PAGE = 'https://www.ugc.gov.in/Scholarships/stu_Scholarship4';
const SGC_GUIDELINE_1819 = 'https://scholarships.gov.in/public/schemeGuidelines/Guidelines_SGC1819.pdf';
const UGC_WOMEN_SCHEMES = 'https://saksham.ugc.ac.in/content/downloads/women-oriented%20scholarship%20-fellowship%20schemes.pdf';

const answer = (v) => (v === true || v === false ? v : undefined);

export const SGC_SCHEME = Object.freeze({
  id: 'ugc-pg-single-girl-child',
  name: 'UGC P.G. Indira Gandhi Scholarship for Single Girl Child (now part of the National Scholarship for Post Graduate Studies)',
  version: 1,
  status: 'merged',
  statusNote: 'The NSP FAQ for the National Scholarship for Post Graduate Studies (NSPG) says NSPG merges four UGC schemes, the PG Indira Gandhi single girl child scholarship among them. A UGC document says the single girl child scheme "has been integrated with the newly launched National Scholarship for Post Graduate Studies, and only the previous cases are being processed". The portal lists NSPG for Academic Year 2026-27 and not the single girl child scheme. The UGC scheme page for the single girl child scholarship is still online and still shows Rs. 36,200 a year.',
  administeredBy: 'University Grants Commission (UGC), under the Department of Higher Education, Ministry of Education',
  portal: 'National Scholarship Portal (scholarships.gov.in)',
  lastVerifiedOn: '2026-12-05',
  guidelineVersion: 'National Scholarship for Post Graduate Studies guidelines (2021), with the special note for Academic Year 2026-27 on the types of institution',
  guidelineIsCurrent: true,
  cycle: Object.freeze({
    label: 'National Scholarship for Post Graduate Studies (the scheme a single girl child applies through now), Academic Year 2026-27, as listed on scholarships.gov.in on 2026-12-05',
    opensOn: '2026-09-16',
    studentApplicationUntil: '2026-12-31',
    defectCorrectionUntil: '2027-01-15',
    instituteVerificationUntil: '2027-01-15',
    officerVerificationUntil: '2027-01-31',
  }),
  sources: Object.freeze([
    { label: 'NSPG guidelines (2021), with the special note for 2026-27', url: NSPG_GUIDELINE, readOn: '2026-12-05' },
    { label: 'NSPG FAQ on the National Scholarship Portal', url: NSPG_FAQ, readOn: '2026-12-05' },
    { label: 'Scheme dates on the National Scholarship Portal', url: NSP_LISTING, readOn: '2026-12-05' },
    { label: 'UGC page: National Scholarship for Post Graduate Studies', url: UGC_NSPG_PAGE, readOn: '2026-12-05' },
    { label: 'UGC page: P.G. Indira Gandhi Scholarship for Single Girl Child', url: UGC_SGC_PAGE, readOn: '2026-12-05' },
    { label: 'Guidelines for the single girl child scholarship, 2018-19 (historical)', url: SGC_GUIDELINE_1819, readOn: '2026-12-05' },
    { label: 'UGC note on its women-oriented schemes (undated; a UGC site on ugc.ac.in, not gov.in)', url: UGC_WOMEN_SCHEMES, readOn: '2026-12-05' },
  ]),
  criteria: Object.freeze([
    {
      id: 'single-girl-child',
      applies: 'fresh',
      label: 'The only girl child in the family, without a brother or sister (one of twin daughters or fraternal daughters is also accepted). A family with one or more sons and one daughter does not qualify',
      test: (p) => answer(p.singleGirlChild),
      source: `${NSPG_FAQ} Q.4; ${NSPG_GUIDELINE} the introduction (note on the single girl child); ${SGC_GUIDELINE_1819} section 3`,
      whenNotMet: 'The single girl child scholarship is only for single girl children. The National Scholarship for Post Graduate Studies is open to other students too, on merit; see the NSPG guide.',
      whenUnknown: 'Say whether the single, twin or fraternal girl child condition applies to your family. The guide asks only yes or no.',
    },
    {
      id: 'first-pg-degree',
      applies: 'fresh',
      label: 'Has not already earned a postgraduate degree; the scholarship is for the first PG degree only',
      test: (p) => answer(p.firstPgDegree),
      source: `${NSPG_GUIDELINE} section 2 (i) item 1; ${NSPG_FAQ} Q.9`,
      whenNotMet: 'A student who already has a postgraduate degree is not eligible.',
      whenUnknown: 'Check that this is your first PG degree.',
    },
    {
      id: 'first-year-regular-full-time',
      applies: 'fresh',
      label: 'Already admitted in the first year of a PG degree programme in regular, full-time mode (not open, distance, correspondence, private or part-time mode)',
      test: (p) => answer(p.admittedFirstYearRegularFullTime),
      source: `${NSPG_GUIDELINE} section 2 (i) items 2 and 5; ${UGC_SGC_PAGE}`,
      whenNotMet: 'Only students admitted to the first year in regular, full-time mode can apply. For an integrated programme the scholarship covers the PG component only.',
      whenUnknown: 'Check your year and the mode of the course.',
    },
    {
      id: 'age-below-30',
      applies: 'fresh',
      label: 'Below 30 years of age on the date of admission in the first semester or year of the PG programme',
      test: (p) => answer(p.ageBelow30AtAdmission),
      source: `${NSPG_GUIDELINE} section 2 (i) item 4; ${NSPG_FAQ} Q.10`,
      whenNotMet: 'The age limit is below 30 on the date of admission. The old single girl child pages say "up to 30 years", so if you are exactly 30 ask your institute and check the current guideline.',
      whenUnknown: 'Check your age on the date of admission. The guide does not ask for a date of birth.',
    },
    {
      id: 'recognised-pg-programme',
      applies: 'fresh',
      label: 'A recognised PG degree programme whose name and duration match the UGC notification on the specification of degrees (2014, as amended)',
      test: (p) => answer(p.pgProgrammeSpecifiedByUgc),
      source: `${NSPG_GUIDELINE} section 2 (i) item 6`,
      whenNotMet: 'The nomenclature and duration of the course must be as in the UGC notification.',
      whenUnknown: 'Ask your institute whether the degree is one specified by the UGC.',
    },
    {
      id: 'eligible-institution',
      applies: 'both',
      label: 'The institution is under section 2(f) of the UGC Act, or is a deemed university under section 3, or is fully funded by the Central or a State Government and empowered to award degrees, or is an Institution of National Importance, and has a valid AISHE code',
      test: (p) => answer(p.institutionEligible),
      source: `${NSPG_GUIDELINE} section 2 (ii) and the special note for 2026-27`,
      whenNotMet: 'The scholarship is available only in these types of institution.',
      whenUnknown: 'Ask your institute. The 2021 text also asks for valid NAAC accreditation for two of the types; the special note lists the types for 2026-27 without it, so ask the institute which applies.',
    },
    {
      id: 'promoted-after-first-year',
      applies: 'continuing',
      label: 'Completed the first year successfully and was promoted to the next year',
      test: (p) => answer(p.completedFirstYearAndPromoted),
      source: `${NSPG_GUIDELINE} section 4 (II) and (IV); ${SGC_GUIDELINE_1819} section 12`,
      whenNotMet: 'Students who fail to get promoted forfeit the scholarship.',
      whenUnknown: 'Check that you were promoted.',
    },
    {
      id: 'same-course-and-institution',
      applies: 'continuing',
      label: 'Has not changed the course of study or the institution',
      test: (p) => answer(p.sameCourseAndInstitution),
      source: `${NSPG_GUIDELINE} section 4 (V); ${SGC_GUIDELINE_1819} section 12`,
      whenNotMet: 'If the course or the institution changes, the scholarship is forfeited from the date of the change.',
      whenUnknown: 'Check whether you changed your course or institution.',
    },
    {
      id: 'attendance-and-conduct',
      applies: 'continuing',
      label: 'Good conduct and the prescribed attendance have been maintained',
      test: (p) => answer(p.attendanceAndConductOk),
      source: `${NSPG_GUIDELINE} section 4 (I)`,
      whenNotMet: 'The scholarship is renewed subject to good conduct and the prescribed attendance. The guideline does not give the attendance percentage.',
      whenUnknown: 'Ask your institute for the attendance it requires.',
    },
    {
      id: 'renewal-applied',
      applies: 'continuing',
      label: 'Applied for Renewal on the National Scholarship Portal for the next year of study',
      test: (p) => answer(p.renewalAppliedOnNsp),
      source: `${NSPG_GUIDELINE} section 4 (III) and (VI); ${NSPG_FAQ} Q.21`,
      whenNotMet: 'The scholarship of the second year is not processed without a successful renewal application on the portal, and the institute has to verify it in the same time frame.',
      whenUnknown: 'Check whether the renewal application was submitted and verified.',
    },
  ]),
  documentRoutes: Object.freeze({
    'new-applicant': [
      { id: 'sgc-affidavit', label: 'Affidavit on single girl child status, which the 2018-19 guideline for this scheme asked for (Annexure-II: Rs. 50 stamp paper, certified by an SDM, First Class Magistrate or Gazetted Officer not below the rank of Tehsildar). The current NSPG guideline says students upload nothing on the portal, and the institute may ask for certificates and affidavits to verify eligibility, so ask your institute for the format it wants', issuedBy: 'Deponent (parent) and certifying officer', source: `${SGC_GUIDELINE_1819} sections 8 and Annexure-II; ${NSPG_GUIDELINE} section 3 (III) and (VII)` },
      { id: 'ug-qualification-and-marks', label: 'Proof of your undergraduate qualification and marks, for the institute to verify', issuedBy: 'University or college', source: `${NSPG_GUIDELINE} section 3 (VII) and section 7 (VI)` },
      { id: 'admission-proof', label: 'Proof of admission to the first year of the PG programme, for the institute to verify', issuedBy: 'Institution', source: `${NSPG_GUIDELINE} section 3 (VII) and section 7 (I)` },
      { id: 'category-certificate', label: 'Certificate for the caste or category you applied under, only if you applied under one; the institute checks it', issuedBy: 'Competent authority', source: `${NSPG_GUIDELINE} section 3 (VII) and section 7 (V)` },
    ],
    'earlier-awardee': [
      { id: 'unlisted-legacy', label: 'The documents for an award made under the old single girl child scheme are not listed in the current guideline. The 2018-19 guideline says awardees of previous years continue with the UGC and Canara Bank portal pattern. Ask your institute or UGC which route applies to you', issuedBy: null, source: `${SGC_GUIDELINE_1819} section 12` },
    ],
    default: [],
    renewal: [
      { id: 'institute-renewal-certificate', label: 'No student document is listed for renewal. The institute verifies the renewal on the portal and uploads its own certificate in the format given with the guideline', issuedBy: 'Institution', source: `${NSPG_GUIDELINE} section 4 (VI)` },
    ],
  }),
  legacyRules: Object.freeze([
    { label: 'Under the old scheme there was no limit on the number of single girl child scholarships; the 2018-19 guideline said 3000 and the UGC note says there was no cap, so that number is not a current rule.', source: `${SGC_GUIDELINE_1819} section 4; ${UGC_WOMEN_SCHEMES}` },
    { label: 'Under the old scheme the scholarship was Rs. 36,200 a year for two years, with no hostel or medical grant, and the awardee could hold another scholarship. Under NSPG a student can hold only one scholarship at a time.', source: `${SGC_GUIDELINE_1819} sections 5 and 9; ${NSPG_GUIDELINE} section 2 (iii)` },
    { label: 'Under the old scheme the institution was asked not to charge tuition fees from the girl student. NSPG has no such condition.', source: `${SGC_GUIDELINE_1819} section 6` },
  ]),
  warnings: Object.freeze([
    'The single girl child scholarship has been merged into the National Scholarship for Post Graduate Studies. The portal lists NSPG for 2026-27 and does not list this scheme on its own, so the cycle dates here are NSPG dates. The UGC single girl child scheme page is still online and still shows the old amount of Rs. 36,200 a year; the NSPG amount is different.',
    'In NSPG 30% of the slots are reserved for women, and those slots are filled first by single, twin and fraternal girl children without considering their marks in the undergraduate examination; the remaining slots are filled by merit. Meeting the conditions does not guarantee an award, and the student is eligible only if selected in the merit list.',
    'NSPG has no income condition. A student can receive only one scholarship at a time, and if selected must give up another scholarship or the selection is cancelled. The old single girl child guideline allowed another scholarship, but the current guideline governs.',
    'Students do not upload certificates on the portal. The institute verifies the application, may ask for certificates and affidavits, and uploads its own certificate. Incomplete applications are rejected and an application cannot be edited after the closing date.',
    'The guideline makes the Aadhaar-seeded bank account the way the scholarship is paid, and wrong or mismatched name, account number or IFSC can stop payment. This guide never asks for them; give them only on the official portal.',
    'The guideline names no separate grievance route. The deadlines and the nodal officers of the scheme are shown on the National Scholarship Portal (FAQ Q.19 and Q.20). Never share a password or an OTP, never pay an agent, Wrong or misleading information can lead to recovery of the full scholarship with interest, and bogus or multiple applications can bring action under the IT Act.',
    'The UGC site also links a web portal for "Fellowship/Scholarship Legacy Cases". It was not opened, so how an awardee of the old scheme continues is not described beyond what the 2018-19 guideline says.',
  ]),
  award(profile) {
    const year = Number.isInteger(profile.yearOfStudy) ? profile.yearOfStudy : null;
    const legacy = profile.route === 'earlier-awardee';
    return {
      amountPerYearRupees: legacy ? 36200 : 150000,
      maxYears: year !== null && year >= 1 && year <= 2 ? 3 - year : null,
      note: legacy
        ? 'The old single girl child rate was Rs. 36,200 a year for two years, with no hostel or medical grant. Check the rate in your award letter; the current NSPG rate is Rs. 15,000 a month for 10 months in a year.'
        : 'NSPG: Rs. 15,000 a month for 10 months in a year (Rs. 1,50,000 a year) for two years, from 10,000 slots or as the UGC decides. Paid by direct benefit transfer.',
      source: legacy ? `${SGC_GUIDELINE_1819} section 5; ${UGC_SGC_PAGE}` : `${NSPG_GUIDELINE} introduction; ${NSPG_FAQ} Q.6 and Q.7`,
    };
  },
  history: Object.freeze([]),
});

/** The shared core words its closing text for AICTE and for an institute; this puts UGC and the NSPG steps in place. */
function adapt(journey) {
  return {
    ...journey,
    status: SGC_SCHEME.status,
    statusNote: SGC_SCHEME.statusNote,
    legacyRules: SGC_SCHEME.legacyRules,
    disclaimer: journey.disclaimer.replace('the National Scholarship Portal and AICTE', 'the National Scholarship Portal and the University Grants Commission'),
    nextSteps: journey.nextSteps.map((s) => s
      .replace('Renew on the National Scholarship Portal with the promotion certificate and the bonafide letter from your institute.', 'Apply for Renewal on the National Scholarship Portal. Your institute verifies it and uploads its renewal certificate.')),
  };
}

export function guideSingleGirlChild(profile, options = {}) {
  const stage = profile?.stage;
  const criteria = SGC_SCHEME.criteria.filter((c) => (stage === 'applying' ? c.applies !== 'continuing' : stage === 'continuing' ? c.applies !== 'fresh' : true));
  return adapt(guideJourney({ ...SGC_SCHEME, criteria }, profile, options));
}

export { portalFallback, printableChecklist };

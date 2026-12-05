/**
 * UGC P.G. Scholarship for University Rank Holders: discovery and verification guide (#2319).
 *
 * Every rule below was read from an official document and points back at it. Anything that could not be read
 * from one is `null` and is shown as unknown.
 *
 * Status, from the documents read: this scheme has been merged into the UGC "National Scholarship for Post Graduate
 * Studies" (NSPG). The National Scholarship Portal lists NSPG for Academic Year 2026-27 and does not list the rank
 * holders scheme on its own. The current NSPG guideline has no rank condition; the rank rules of the old scheme are
 * kept apart in `legacyRules` and are not applied as current conditions.
 */
import { guideJourney, portalFallback, printableChecklist } from './aicteScholarshipJourneyCore.js';

const NSPG_GUIDELINE = 'https://scholarships.gov.in/public/schemeGuidelines/Guidelines_NATIONAL_SCHOLARSHIP_FOR_POSTGRADUATE_STUDIES_UGC_2324.pdf';
const NSPG_FAQ = 'https://scholarships.gov.in/public/FAQ/FAQ_NSPG.pdf';
const NSP_LISTING = 'https://scholarships.gov.in/All-Scholarships';
const UGC_NSPG_PAGE = 'https://www.ugc.gov.in/Scholarships/stu_Scholarship6';
const UGC_URH_PAGE = 'https://www.ugc.gov.in/Scholarships/stu_Scholarship1';
const URH_GUIDELINE_1819 = 'https://scholarships.gov.in/public/schemeGuidelines/GuidelinesUGCUniversityRankHolder1819.pdf';
const URH_GUIDELINE_OLD = 'https://www.ugc.gov.in/pdfnews/3457230_URH-Guidelines.pdf';

const answer = (v) => (v === true || v === false ? v : undefined);

export const URH_SCHEME = Object.freeze({
  id: 'ugc-pg-university-rank-holders',
  name: 'UGC P.G. Scholarship for University Rank Holders (now part of the National Scholarship for Post Graduate Studies)',
  version: 1,
  status: 'merged',
  statusNote: 'The NSP FAQ for the National Scholarship for Post Graduate Studies (NSPG) says NSPG merges four UGC schemes, the PG scholarship for university rank holders among them. The portal lists NSPG for Academic Year 2026-27 and not the rank holders scheme. The UGC scheme page for rank holders is still online and still shows Rs. 37,200 a year and 3000 slots. The current NSPG guideline has no rank condition.',
  administeredBy: 'University Grants Commission (UGC), under the Department of Higher Education, Ministry of Education',
  portal: 'National Scholarship Portal (scholarships.gov.in)',
  lastVerifiedOn: '2026-12-05',
  guidelineVersion: 'National Scholarship for Post Graduate Studies guidelines (2021), with the special note for Academic Year 2026-27 on the types of institution',
  guidelineIsCurrent: true,
  cycle: Object.freeze({
    label: 'National Scholarship for Post Graduate Studies (the scheme a university rank holder applies through now), Academic Year 2026-27, as listed on scholarships.gov.in on 2026-12-05',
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
    { label: 'UGC page: P.G. Scholarship for University Rank Holders', url: UGC_URH_PAGE, readOn: '2026-12-05' },
    { label: 'Guidelines for the rank holders scholarship, 2018-19 (historical)', url: URH_GUIDELINE_1819, readOn: '2026-12-05' },
    { label: 'Older UGC guidelines for the rank holders scholarship, undated, Rs. 2,000 a month (historical, superseded)', url: URH_GUIDELINE_OLD, readOn: '2026-12-05' },
  ]),
  criteria: Object.freeze([
    {
      id: 'recognised-ug-degree',
      applies: 'fresh',
      label: 'Has a recognised undergraduate degree from an institution recognised under section 2(f) or section 3 of the UGC Act, or authorised to award degrees under section 22(1)',
      test: (p) => answer(p.ugFromRecognisedInstitution),
      source: `${NSPG_GUIDELINE} introduction`,
      whenNotMet: 'The scholarship is open only to those who hold a recognised undergraduate degree from such an institution.',
      whenUnknown: 'Check that your undergraduate institution is recognised.',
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
      source: `${NSPG_GUIDELINE} section 2 (i) items 2 and 5; ${NSPG_FAQ} Q.12`,
      whenNotMet: 'Only students admitted to the first year in regular, full-time mode can apply. For an integrated programme the scholarship covers the PG component only.',
      whenUnknown: 'Check your year and the mode of the course.',
    },
    {
      id: 'age-below-30',
      applies: 'fresh',
      label: 'Below 30 years of age on the date of admission in the first semester or year of the PG programme',
      test: (p) => answer(p.ageBelow30AtAdmission),
      source: `${NSPG_GUIDELINE} section 2 (i) item 4; ${NSPG_FAQ} Q.10`,
      whenNotMet: 'The age limit is below 30 on the date of admission. The old rank holders pages say "30 years", so if you are exactly 30 ask your institute and check the current guideline.',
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
      label: 'The PG institution is under section 2(f) of the UGC Act, or is a deemed university under section 3, or is fully funded by the Central or a State Government and empowered to award degrees, or is an Institution of National Importance, and has a valid AISHE code',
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
      source: `${NSPG_GUIDELINE} section 4 (II) and (IV); ${URH_GUIDELINE_1819} section 9`,
      whenNotMet: 'Students who fail to get promoted forfeit the scholarship.',
      whenUnknown: 'Check that you were promoted.',
    },
    {
      id: 'same-course-and-institution',
      applies: 'continuing',
      label: 'Has not changed the course of study or the institution',
      test: (p) => answer(p.sameCourseAndInstitution),
      source: `${NSPG_GUIDELINE} section 4 (V); ${URH_GUIDELINE_1819} section 9`,
      whenNotMet: 'If the course or the institution changes, the scholarship is forfeited from the date of the change (the old rank holders guideline names only the course).',
      whenUnknown: 'Check whether you changed your course or institution.',
    },
    {
      id: 'attendance-and-conduct',
      applies: 'continuing',
      label: 'Good conduct and the prescribed attendance have been maintained',
      test: (p) => answer(p.attendanceAndConductOk),
      source: `${NSPG_GUIDELINE} section 4 (I); ${URH_GUIDELINE_1819} section 9`,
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
    {
      id: 'first-year-marks-60-old-scheme',
      applies: 'continuing',
      routes: ['earlier-awardee'],
      label: 'For an award made under the old rank holders scheme: scored at least 60% marks in the first year of the Master\'s programme',
      test: (p) => answer(p.firstYearMastersAtLeast60),
      source: `${URH_GUIDELINE_1819} section 13`,
      whenNotMet: 'Under the old guideline the UGC may cancel the scholarship if the progress report shows less than 60% in the first year of the Master\'s programme.',
      whenUnknown: 'Check your first-year result against 60%. The guide does not ask for the marks.',
    },
  ]),
  documentRoutes: Object.freeze({
    'new-applicant': [
      { id: 'ug-qualification-and-marks', label: 'Proof of your undergraduate qualification and marks, for the institute to verify (the guideline breaks ties on the marks in the UG examination and then in Class XII)', issuedBy: 'University or college', source: `${NSPG_GUIDELINE} section 2 (v), section 3 (VII) and section 7 (VI)` },
      { id: 'admission-proof', label: 'Proof of admission to the first year of the PG programme, for the institute to verify', issuedBy: 'Institution', source: `${NSPG_GUIDELINE} section 3 (VII) and section 7 (I)` },
      { id: 'category-certificate', label: 'Certificate for the caste or category you applied under, only if you applied under one; the institute checks it', issuedBy: 'Competent authority', source: `${NSPG_GUIDELINE} section 3 (VII) and section 7 (V)` },
    ],
    'earlier-awardee': [
      { id: 'legacy-progress-report', label: 'For an award under the old rank holders scheme the institute gave a progress report with the percentage of marks for the first year, and the renewal form was asked for. The current guideline lists no document for earlier awardees, so ask your institute or UGC which route applies to you', issuedBy: 'Institution', source: `${URH_GUIDELINE_1819} section 9; ${URH_GUIDELINE_OLD} (documents and certificates sections)` },
    ],
    default: [],
    renewal: [
      { id: 'institute-renewal-certificate', label: 'No student document is listed for renewal. The institute verifies the renewal on the portal and uploads its own certificate in the format given with the guideline', issuedBy: 'Institution', source: `${NSPG_GUIDELINE} section 4 (VI)` },
    ],
  }),
  legacyRules: Object.freeze([
    { label: 'Old rule: the first and second rank holders at undergraduate level (rank holders, not position holders) admitted to any PG course, with proof of the merit position, and at least 60% marks at undergraduate level.', source: `${URH_GUIDELINE_1819} sections 3.1, 3.2 and 4.5; ${UGC_URH_PAGE}` },
    { label: 'Old rule: rank holders were counted only from affiliating universities where at least 100 students appeared in the undergraduate examination, and from deemed or private universities and autonomous or non-affiliated colleges where at least 25 appeared.', source: `${URH_GUIDELINE_1819} section 4.5` },
    { label: 'Old rule: only the undergraduate streams of Life, Physical, Chemical, Earth, Mathematical and Social Sciences, Commerce and Languages; professional courses were not covered; the rank certificate was issued by the university\'s Controller of Examination.', source: `${URH_GUIDELINE_1819} sections 2.3, 4.3 and Annexure-I` },
    { label: 'Old amount: Rs. 3,100 a month (the UGC page shows Rs. 37,200 a year) for two years, 3000 slots, and the awardee could hold other scholarships. An older, undated UGC guideline gives Rs. 2,000 a month. NSPG gives Rs. 15,000 a month for 10 months, and allows one scholarship at a time.', source: `${URH_GUIDELINE_1819} sections 5 and 12; ${UGC_URH_PAGE}; ${URH_GUIDELINE_OLD}; ${NSPG_GUIDELINE} section 2 (iii)` },
  ]),
  warnings: Object.freeze([
    'The rank holders scholarship has been merged into the National Scholarship for Post Graduate Studies. The portal lists NSPG for 2026-27 and does not list this scheme on its own, so the cycle dates here are NSPG dates. The UGC rank holders page is still online and still shows the old amount of Rs. 37,200 a year; the NSPG amount is different.',
    'The current NSPG guideline has no rank condition. Selection is on all-India merit, with 50% of the slots for Arts, Humanities, Social Sciences, Law and Management and 50% for Science, Engineering and Technology, medical, technical, agriculture and forestry programmes; 30% of the slots are reserved for women. Being a university rank holder is not named as a condition or as an advantage. Meeting the conditions does not guarantee an award; the student is eligible only if selected in the merit list.',
    'The old rank holders rules (first or second rank, at least 60% at undergraduate level, the minimum number of students who appeared, the listed streams) are shown only as history. Do not rely on them for 2026-27.',
    'NSPG has no income condition. A student can receive only one scholarship at a time, and if selected must give up another scholarship or the selection is cancelled. The old rank holders guideline allowed other scholarships, but the current guideline governs.',
    'Students do not upload certificates on the portal. The institute verifies the application, may ask for certificates and affidavits, and uploads its own certificate. Incomplete applications are rejected and an application cannot be edited after the closing date. Check that the institution\'s AISHE code is valid; without it the institute cannot access the portal.',
    'The guideline makes the Aadhaar-seeded bank account the way the scholarship is paid, and wrong or mismatched name, account number or IFSC can stop payment. This guide never asks for them; give them only on the official portal.',
    'The guideline names no separate grievance route. The deadlines and the nodal officers of the scheme are shown on the National Scholarship Portal (FAQ Q.19 and Q.20). Never share a password or an OTP and never pay an agent. Wrong or misleading information can lead to recovery of the full scholarship with interest.',
    'The UGC site also links a web portal for "Fellowship/Scholarship Legacy Cases". It was not opened, so how an awardee of the old scheme continues is not described beyond what the 2018-19 guideline says.',
  ]),
  award(profile) {
    const year = Number.isInteger(profile.yearOfStudy) ? profile.yearOfStudy : null;
    const legacy = profile.route === 'earlier-awardee';
    return {
      amountPerYearRupees: legacy ? 37200 : 150000,
      maxYears: year !== null && year >= 1 && year <= 2 ? 3 - year : null,
      note: legacy
        ? 'The old rank holders rate was Rs. 3,100 a month (Rs. 37,200 a year on the UGC page) for two years, with no hostel or medical grant. Check the rate in your award letter; the current NSPG rate is Rs. 15,000 a month for 10 months in a year.'
        : 'NSPG: Rs. 15,000 a month for 10 months in a year (Rs. 1,50,000 a year) for two years, from 10,000 slots or as the UGC decides. Paid by direct benefit transfer.',
      source: legacy ? `${URH_GUIDELINE_1819} section 12; ${UGC_URH_PAGE}` : `${NSPG_GUIDELINE} introduction; ${NSPG_FAQ} Q.6 and Q.7`,
    };
  },
  history: Object.freeze([]),
});

/** The shared core words its closing text for AICTE and for an institute; this puts UGC and the NSPG steps in place. */
function adapt(journey) {
  return {
    ...journey,
    status: URH_SCHEME.status,
    statusNote: URH_SCHEME.statusNote,
    legacyRules: URH_SCHEME.legacyRules,
    disclaimer: journey.disclaimer.replace('the National Scholarship Portal and AICTE', 'the National Scholarship Portal and the University Grants Commission'),
    nextSteps: journey.nextSteps.map((s) => s
      .replace('Renew on the National Scholarship Portal with the promotion certificate and the bonafide letter from your institute.', 'Apply for Renewal on the National Scholarship Portal. Your institute verifies it and uploads its renewal certificate.')),
  };
}

export function guideRankHolders(profile, options = {}) {
  const stage = profile?.stage;
  const route = profile?.route;
  const criteria = URH_SCHEME.criteria
    .filter((c) => (stage === 'applying' ? c.applies !== 'continuing' : stage === 'continuing' ? c.applies !== 'fresh' : true))
    .filter((c) => !c.routes || route === undefined || c.routes.includes(route));
  return adapt(guideJourney({ ...URH_SCHEME, criteria }, profile, options));
}

export { portalFallback, printableChecklist };

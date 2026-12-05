/**
 * National Means-cum-Merit Scholarship Scheme (NMMSS) guide: fresh award at class IX and renewal up to class XII (#2316).
 *
 * Every rule below was read from an official document and points back at it. Anything that could not be read
 * from one is `null` and is shown as unknown. The guideline on the National Scholarship Portal for this scheme is the
 * revised guidelines letter of the Department of School Education and Literacy dated March 2022.
 */
import { guideJourney, portalFallback, printableChecklist } from './aicteScholarshipJourneyCore.js';

const NSP_GUIDELINE = 'https://scholarships.gov.in/public/schemeGuidelines/NMMSSGuidelines.pdf';
const NSP_FAQ = 'https://scholarships.gov.in/public/FAQ/NMSSS_FAQ.pdf';
const NSP_LISTING = 'https://scholarships.gov.in/All-Scholarships';

const answer = (v) => (v === true || v === false ? v : undefined);
const SCHOOL_OK = ['government', 'government-aided', 'local-body'];
const SCHOOL_EXCLUDED = ['kendriya-vidyalaya', 'jawahar-navodaya', 'residential', 'private'];
const classOf = (p) => (Number.isInteger(p.currentClass) ? p.currentClass : null);

export const NMMSS_SCHEME = Object.freeze({
  id: 'nmmss',
  name: 'National Means-cum-Merit Scholarship Scheme (NMMSS)',
  version: 1,
  administeredBy: 'Department of School Education and Literacy, Ministry of Education (central sector scheme). Selection tests are held by each State and UT; applications are verified by the State or UT.',
  portal: 'National Scholarship Portal (scholarships.gov.in)',
  lastVerifiedOn: '2026-12-05',
  guidelineVersion: 'Revised guidelines of the Department of School Education and Literacy, March 2022 (a scanned letter; the day of the month is not clear in the scan)',
  guidelineIsCurrent: true,
  cycle: Object.freeze({
    label: 'Academic Year 2026-27, as listed on scholarships.gov.in on 2026-12-05',
    opensOn: '2026-06-01',
    studentApplicationUntil: '2026-11-15',
    defectCorrectionUntil: '2026-11-30',
    instituteVerificationUntil: '2026-11-30',
    officerVerificationUntil: '2026-12-15',
  }),
  sources: Object.freeze([
    { label: 'NMMSS revised guidelines (March 2022)', url: NSP_GUIDELINE, readOn: '2026-12-05' },
    { label: 'NMMSS FAQ on the National Scholarship Portal (a scan, undated)', url: NSP_FAQ, readOn: '2026-12-05' },
    { label: 'Scheme dates on the National Scholarship Portal', url: NSP_LISTING, readOn: '2026-12-05' },
  ]),
  criteria: Object.freeze([
    {
      id: 'selected-in-state-test',
      applies: 'fresh',
      label: 'Selected in the State or UT NMMSS selection test (taken in class VIII), within the quota of the State or UT',
      test: (p) => answer(p.selectedInStateTest),
      source: `${NSP_GUIDELINE} sections 1.1, 1.4, 2.1 and 3.1 (Annexure-II)`,
      whenNotMet: 'The scholarship is awarded only to students selected through the State or UT test, within a fixed quota.',
      whenUnknown: 'Ask your school or the State or UT education department whether you are on the selection list.',
    },
    {
      id: 'class-vii-marks',
      applies: 'fresh',
      label: 'Scored at least 55% marks or equivalent grade in the class VII examination to appear in the selection test (relaxed by 5% for SC/ST students)',
      test: (p) => answer(p.classVIIMarksMet),
      source: `${NSP_GUIDELINE} section 2.2; ${NSP_FAQ} (first page)`,
      whenNotMet: 'The guideline sets this minimum in class VII, with a 5% relaxation for SC/ST students.',
      whenUnknown: 'Check your class VII result against the minimum for you. The guide does not ask for the marks or the category.',
    },
    {
      id: 'class-viii-marks',
      applies: 'fresh',
      label: 'Scored at least 55% marks or equivalent grade in the class VIII examination at the time of selection (relaxed by 5% for SC/ST students)',
      test: (p) => answer(p.classVIIIMarksMet),
      source: `${NSP_GUIDELINE} section 3.2`,
      whenNotMet: 'The guideline sets this minimum in class VIII, with a 5% relaxation for SC/ST students.',
      whenUnknown: 'Check your class VIII result against the minimum for you.',
    },
    {
      id: 'clear-promotion-viii-ix',
      applies: 'fresh',
      label: 'Got clear promotion from class VIII to class IX to start the scholarship',
      test: (p) => answer(p.promotedToClassIX),
      source: `${NSP_GUIDELINE} section 6.1`,
      whenNotMet: 'Clear promotion from class VIII to class IX is needed to start the scholarship.',
      whenUnknown: 'Check that you were promoted to class IX.',
    },
    {
      id: 'family-income',
      applies: 'both',
      label: 'Parental income from all sources is not more than Rs. 3,50,000 a year at the time of selection',
      test: (p) => answer(p.incomeWithinLimit),
      source: `${NSP_GUIDELINE} section 1.1 (Annexure-II) and paragraph 2(i) of the covering letter; ${NSP_FAQ} (first page)`,
      whenNotMet: 'The guideline sets a ceiling of Rs. 3,50,000 a year.',
      whenUnknown: 'The income certificate decides this; check the figure on it.',
    },
    {
      id: 'school-type',
      applies: 'both',
      label: 'A regular student of a Government, Government-aided or local body school',
      test: (p) => (SCHOOL_OK.includes(p.schoolType) ? true : SCHOOL_EXCLUDED.includes(p.schoolType) ? false : undefined),
      source: `${NSP_GUIDELINE} sections 1.2 and 2.2 (Annexure-II)`,
      whenNotMet: 'Students of Kendriya Vidyalayas, Jawahar Navodaya Vidyalayas, residential schools run by the Centre or a State, and private schools are not eligible.',
      whenUnknown: 'Choose the type of your school.',
    },
    {
      id: 'class-range',
      applies: 'both',
      label: 'Studying in class IX, X, XI or XII, whole time and in India (the scholarship is for a maximum of four years, from class IX to class XII)',
      test: (p) => (classOf(p) === null ? undefined : classOf(p) >= 9 && classOf(p) <= 12),
      source: `${NSP_GUIDELINE} sections 1.2, 5.1 and 6.2`,
      whenNotMet: 'The scholarship is payable only for classes IX to XII.',
      whenUnknown: 'Enter the class you are in now.',
    },
    {
      id: 'diploma-or-certificate',
      applies: 'both',
      label: 'Not studying a diploma or certificate level course',
      test: (p) => (p.diplomaOrCertificateCourse === true ? false : p.diplomaOrCertificateCourse === false ? true : undefined),
      source: `${NSP_GUIDELINE} section 6.3`,
      whenNotMet: 'No scholarship at this stage is payable for diploma or certificate level courses.',
      whenUnknown: 'Say whether the course is a diploma or certificate course.',
    },
    {
      id: 'no-other-scholarship',
      applies: 'both',
      label: 'Not receiving a scholarship under any other Central Government scholarship scheme',
      test: (p) => answer(p.noOtherCentralScholarship),
      source: `${NSP_GUIDELINE} section 4.1`,
      whenNotMet: 'A student can avail only one scholarship under any Central Government scholarship scheme.',
      whenUnknown: 'Check whether any other Central Government scholarship is received.',
    },
    {
      id: 'promoted-first-attempt',
      applies: 'continuing',
      label: 'Got clear promotion from class IX to X, and from class XI to XII, in the first attempt',
      test: (p) => (classOf(p) === 9 ? true : answer(p.promotedInFirstAttempt)),
      source: `${NSP_GUIDELINE} sections 4.4 and 6.4`,
      whenNotMet: 'Without clear promotion in the first attempt the scholarship is not continued in the next class.',
      whenUnknown: 'Check that you were promoted in the first attempt.',
    },
    {
      id: 'class-x-marks',
      applies: 'continuing',
      label: 'Scored at least 60% marks in the class X examination (relaxed by 5% for SC/ST students) to continue in class XI and XII',
      test: (p) => (classOf(p) === 9 || classOf(p) === 10 ? true : answer(p.classXMarksMet)),
      source: `${NSP_GUIDELINE} sections 4.4 and 6.5`,
      whenNotMet: 'A minimum of 60% in class X (55% for SC/ST students) is needed to continue the scholarship at the higher secondary stage.',
      whenUnknown: 'Check your class X result against the minimum for you. The guide does not ask for the marks or the category.',
    },
    {
      id: 'no-gap-in-studies',
      applies: 'continuing',
      label: 'No gap of an academic session in studies, and joined the next class within 3 months of the result of the previous class',
      test: (p) => answer(p.noGapInStudies),
      source: `${NSP_GUIDELINE} sections 5.6, 5.7 and 5.8`,
      whenNotMet: 'The scholarship is deemed discontinued if a gap of one academic session arises, and a discontinued scholarship cannot be revived.',
      whenUnknown: 'Check that you have had no break in your studies.',
    },
  ]),
  documentRoutes: Object.freeze({
    default: [
      { id: 'income-certificate', label: 'Income certificate (the FAQ names it as one of two documents to upload while applying)', issuedBy: null, source: `${NSP_FAQ} (first page)` },
      { id: 'caste-certificate', label: 'Caste certificate (the FAQ names it as the second document to upload while applying)', issuedBy: null, source: `${NSP_FAQ} (first page)` },
    ],
    renewal: [
      { id: 'school-no-exam-certificate', label: 'Certificate from the Head of the school that no examination is held at the end of class IX or XI, only if your school holds none', issuedBy: 'Head of the school', source: `${NSP_GUIDELINE} section 6.6` },
      { id: 'unlisted-renewal', label: 'The guideline lists no other renewal documents. Follow the renewal form on the National Scholarship Portal', issuedBy: null, source: `${NSP_GUIDELINE} section 4.3` },
    ],
  }),
  warnings: Object.freeze([
    'The scholarship is awarded only to students selected through the State or UT test taken in class VIII, within a fixed quota for each State and UT. Meeting the conditions does not guarantee an award.',
    'Apply or renew only on the National Scholarship Portal. The application is verified by the State or UT. A scholarship is discontinued if the student does not renew on the portal within the stipulated time.',
    'A scholarship that has been discontinued cannot be revived under any circumstances. A gap of one academic session discontinues it, the student must join the next class within 3 months of the result, and no claim for arrears is entertained after 12 months of the session applied for.',
    'The guideline says the scheme was approved for 2021-22 to 2025-26 and that the rules are subject to change. The portal lists the scheme for Academic Year 2026-27 and links this guideline. Check the portal for any newer notice.',
    'The guideline says the scholarship is paid by direct benefit transfer to the awardee\'s bank account. This guide never asks for bank or Aadhaar details; give them only on the official portal.',
    'The guideline names no grievance route. Never share a password or an OTP, never pay an agent, and use only scholarships.gov.in.',
  ]),
  award(profile) {
    const c = classOf(profile);
    return {
      amountPerYearRupees: 12000,
      amountPerMonthRupees: 1000,
      maxYears: c !== null && c >= 9 && c <= 12 ? 13 - c : null,
      note: 'A single scholarship of Rs. 12000 a year (Rs. 1000 a month) for classes IX to XII, for a maximum of four years. No separate tuition, hostel or book component is listed in the guideline. Paid by direct benefit transfer.',
      source: `${NSP_GUIDELINE} sections 1.3, 4.3 and 6.2`,
    };
  },
  history: Object.freeze([]),
});

/** The shared core words its closing text for AICTE and for an institute; this puts the right scheme and body in place. */
function adapt(journey) {
  return {
    ...journey,
    disclaimer: journey.disclaimer.replace('the National Scholarship Portal and AICTE', 'the National Scholarship Portal, the State or UT and the Ministry of Education'),
    nextSteps: journey.nextSteps.map((s) => s
      .replace('Renew on the National Scholarship Portal with the promotion certificate and the bonafide letter from your institute.', 'Renew on the National Scholarship Portal. Your school and the State or UT verify the renewal.')
      .replace('ask your institute to verify the application', 'ask your school to verify the application')
      .replace(/your institute/g, 'your school')
      .replace(/the institute/g, 'the school')),
  };
}

export function guideNmmss(profile, options = {}) {
  const stage = profile?.stage;
  const criteria = NMMSS_SCHEME.criteria.filter((c) => (stage === 'applying' ? c.applies !== 'continuing' : stage === 'continuing' ? c.applies !== 'fresh' : true));
  return adapt(guideJourney({ ...NMMSS_SCHEME, criteria }, profile, options));
}

export { portalFallback, printableChecklist };

/**
 * Pre-matric scholarship for students with benchmark disabilities, and the move to post-matric (#2304, #2324).
 *
 * Every rule below was read from an official document and points back at it. Anything that could not be read
 * from one is `null` and is shown as unknown. The rules come from the Department of Empowerment of Persons with
 * Disabilities (DEPwD) umbrella guideline of 25 September 2024, as amended by the office memorandum of 4 September 2025.
 */
import { guideJourney, cyclePhase, portalFallback, printableChecklist } from './aicteScholarshipJourneyCore.js';

const GUIDELINE = 'https://scholarships.gov.in/public/schemeGuidelines/DEPDGuidelines_1.pdf';
const AMENDMENT = 'https://cdnbbsr.s3waas.gov.in/s3e58aea67b01fa747687f038dfde066f6/uploads/2025/09/202509111852335844.pdf';
const FAQ = 'https://scholarships.gov.in/public/schemeGuidelines/DEPDFAQ.pdf';
const NSP_LISTING = 'https://scholarships.gov.in/All-Scholarships';
const DEPWD_PRE_PAGE = 'https://depwd.gov.in/en/scholership-schemes-pre-matric/';
const DEPWD_SCHEME_PAGE = 'https://depwd.gov.in/en/scholarship/';

const answer = (v) => (v === true || v === false ? v : undefined);
const classOf = (p) => (Number.isInteger(p.currentClass) ? p.currentClass : undefined);

export const PRE_MATRIC_DISABILITY_SCHEME = Object.freeze({
  id: 'depwd-pre-matric-disability',
  name: 'Pre-matric scholarship for students with benchmark disabilities',
  version: 1,
  administeredBy: 'Department of Empowerment of Persons with Disabilities (Divyangjan), Ministry of Social Justice and Empowerment. A central sector scheme, one of six components of the umbrella scheme "Scholarships for Students with Disabilities"',
  portal: 'National Scholarship Portal (scholarships.gov.in)',
  applyOn: 'the National Scholarship Portal (scholarships.gov.in)',
  decidedBy: 'the Department of Empowerment of Persons with Disabilities, through the National Scholarship Portal',
  applyStep: 'Apply on the National Scholarship Portal. Your school then verifies the application, and the State Nodal Officer verifies it after that.',
  renewStep: 'Renew on the National Scholarship Portal by logging in with last year\'s application ID and updating only the fee details and the previous year marks.',
  status: 'Active. Listed on the National Scholarship Portal for Academic Year 2026-27. No official page read says it was renamed, merged, paused or discontinued.',
  lastVerifiedOn: '2026-12-05',
  guidelineVersion: '25 September 2024, amended 4 September 2025',
  guidelineIsCurrent: true,
  cycle: Object.freeze({
    label: 'Academic Year 2026-27, as listed on scholarships.gov.in on 2026-12-05',
    opensOn: '2026-07-25',
    studentApplicationUntil: '2026-10-31',
    defectCorrectionUntil: '2026-11-15',
    instituteVerificationUntil: '2026-11-15',
    officerVerificationUntil: '2026-11-30',
  }),
  sources: Object.freeze([
    { label: 'Umbrella scheme guideline, DEPwD, 25 September 2024', url: GUIDELINE, readOn: '2026-12-05' },
    { label: 'Office memorandum revising the guideline, 4 September 2025', url: AMENDMENT, readOn: '2026-12-05' },
    { label: 'FAQs for applying on the National Scholarship Portal (undated)', url: FAQ, readOn: '2026-12-05' },
    { label: 'Scheme dates on the National Scholarship Portal', url: NSP_LISTING, readOn: '2026-12-05' },
    { label: 'DEPwD pre-matric page', url: DEPWD_PRE_PAGE, readOn: '2026-12-05' },
    { label: 'DEPwD scholarship page (list of orders)', url: DEPWD_SCHEME_PAGE, readOn: '2026-12-05' },
  ]),
  criteria: Object.freeze([
    {
      id: 'benchmark-disability',
      label: 'A person with benchmark disability, that is 40% or more disability as defined in the Rights of Persons with Disabilities Act, 2016',
      test: (p) => answer(p.benchmarkDisability),
      source: `${GUIDELINE} section 2 (ii)`,
      whenNotMet: 'The scheme is open only to students with 40% or more disability.',
      whenUnknown: 'Check the percentage on the disability certificate. The guide asks only whether it is 40% or more and never keeps the certificate or the type of disability.',
    },
    {
      id: 'unique-disability-id',
      label: 'Has a Unique Disability ID (UDID) card',
      test: (p) => answer(p.hasUniqueDisabilityId),
      source: `${AMENDMENT} item 2`,
      whenNotMet: 'The 4 September 2025 revision lists the UDID card as a requirement for all components. The 25 September 2024 text allowed an enrolment number; check on the portal what it accepts now.',
      whenUnknown: 'Check whether you hold a UDID card.',
    },
    {
      id: 'indian-national',
      label: 'An Indian national',
      test: (p) => answer(p.indianNational),
      source: `${GUIDELINE} section 2 (i)`,
      whenNotMet: 'The scholarships are open only to Indian nationals.',
      whenUnknown: 'Answer whether you are an Indian national.',
    },
    {
      id: 'class-ix-or-x',
      label: 'Studying in class IX or class X',
      test: (p) => (classOf(p) === undefined ? undefined : classOf(p) === 9 || classOf(p) === 10),
      source: `${GUIDELINE} section 4.1`,
      whenNotMet: 'Pre-matric covers classes IX and X only. From class XI the post-matric component applies.',
      whenUnknown: 'Say which class you are in (9 or 10).',
    },
    {
      id: 'regular-full-time-recognised-school',
      label: 'A regular, full-time student of a Government school or a school recognised by the Government or by a Central or State Board of Secondary Education',
      test: (p) => (p.regularFullTime === false || p.schoolRecognised === false ? false : p.regularFullTime === true && p.schoolRecognised === true ? true : undefined),
      source: `${GUIDELINE} section 4.1`,
      whenNotMet: 'The student must be regular and full time in a Government or recognised school.',
      whenUnknown: 'Check that you are a regular full-time student and that the school is Government or recognised.',
    },
    {
      id: 'family-income',
      label: 'Income of the parents or guardian from all sources is not more than Rs. 2.5 lakh a year',
      test: (p) => answer(p.incomeWithinLimit),
      source: `${GUIDELINE} section 3, and ${FAQ} question 4`,
      whenNotMet: 'The ceiling is Rs. 2.5 lakh a year.',
      whenUnknown: 'The income certificate decides this; check the figure on it. Form 16 is not accepted as an income certificate.',
    },
    {
      id: 'no-other-scholarship',
      label: 'Not receiving any other scholarship or stipend',
      test: (p) => answer(p.noOtherScholarship),
      source: `${GUIDELINE} section 2 (vi)`,
      whenNotMet: 'A holder of this scholarship may not take another scholarship or stipend; nothing is paid from the date another is accepted.',
      whenUnknown: 'Check whether any other scholarship or stipend is received.',
    },
    {
      id: 'not-repeating-class',
      label: 'Not repeating the class (the scholarship for a class is paid for one year only)',
      test: (p) => answer(p.notRepeatingClass),
      source: `${GUIDELINE} section 2 (v)`,
      whenNotMet: 'If a class is repeated, no scholarship is paid for it a second time.',
      whenUnknown: 'Say whether this is the first year in this class.',
    },
    {
      id: 'two-child-limit',
      label: 'Not more than two children with disabilities of the same parents receive the scheme (a second child who is a twin is also covered)',
      test: (p) => answer(p.withinTwoChildLimit),
      source: `${GUIDELINE} section 2 (iv)`,
      whenNotMet: 'Only two children with disabilities of the same parents can receive the scheme, unless the second child is a twin.',
      whenUnknown: 'Check how many children of the same parents receive this scheme.',
    },
  ]),
  documentRoutes: Object.freeze({
    default: [
      { id: 'disability-certificate', label: 'Disability certificate (UDID card) showing 40% or more disability', issuedBy: 'Competent medical authority designated by the District Medical Officer or Civil Surgeon of a Government hospital', source: `${FAQ} question 13, and ${AMENDMENT} item 2` },
      { id: 'income-certificate', label: 'Parent or guardian income certificate. Form 16 is not accepted', issuedBy: 'Revenue authority (tehsildar or the officer authorised by the State or Union Territory)', source: `${FAQ} question 13, and ${GUIDELINE} section 3 note 2` },
      { id: 'previous-marksheet', label: 'Copy of the previous year mark sheet', issuedBy: 'School or board', source: `${FAQ} question 13` },
      { id: 'aadhaar', label: 'Aadhaar card (or enrolment receipt, which the 2024 FAQ allows). The guide never asks for the number; enter it only on the official portal', issuedBy: 'UIDAI', source: `${FAQ} question 13, and ${AMENDMENT} item 2` },
      { id: 'fee-receipt', label: 'Tuition fee receipt, if the school asks for it. The FAQ lists it for all three schemes, but the pre-matric rates have no tuition-fee component', issuedBy: 'School', source: `${FAQ} question 13` },
    ],
    renewal: [
      { id: 'previous-marksheet', label: 'Previous year marks and promotion to class X. A renewal updates only the fee details and the previous year marks in the existing application', issuedBy: 'School or board', source: `${FAQ} question 7, and ${GUIDELINE} section 8 (i)` },
    ],
  }),
  warnings: Object.freeze([
    'Apply only on the National Scholarship Portal (scholarships.gov.in) and only in the notified window. Never pay an agent, share a password or an OTP, or use a look-alike website.',
    'There are 25,000 slots a year for pre-matric, counting renewals, and 50% of them are kept for girls. Renewal cases are processed first and fresh cases are considered only against the slots left. Meeting the conditions does not guarantee a scholarship.',
    'Selection is by the disability percentage on the certificate, and a tie is broken in favour of the older candidate. This is the guideline merit rule; it is not a marks cut-off.',
    'The guideline makes the UDID card and the Aadhaar card requirements. This guide never asks for either number; enter them only on the official portal. A student who gives false information loses the scholarship, may have to repay it and is blacklisted from every scheme.',
    'Documents: the FAQ says no upload is needed when the amount is under Rs. 50,000 (give the papers to the school instead), while the guideline says documents are uploaded. Follow what the portal asks.',
    'A student studying in a different State: for a fresh application the recommendation is by the Education or Welfare Department of the State where the student studies (4 September 2025 revision). A renewal needs no State Nodal Officer verification.',
    'If the school is missing from the portal list, ask the school to contact the State Nodal Officer. If a detail is wrong after submitting, tell the institute or the State Nodal Officer; they can edit some fields or mark the application defective with a reason, and you then correct and resubmit within the time given.',
    'The scholarship is paid by DBT to an Aadhaar-linked bank account. Track a payment on the PFMS portal with the application ID. Raise a technical problem with the complaint form or helpline on the portal home page.',
  ]),
  award(profile) {
    const klass = classOf(profile);
    const hostel = profile.accommodation === 'hostel' ? true : profile.accommodation === 'day-scholar' ? false : null;
    return {
      maintenancePerMonthRupees: hostel === null ? null : hostel ? 800 : 500,
      maintenanceRates: { hostel: 800, dayScholar: 500 },
      disabilityAllowancePerYearRupees: { visualImpairmentOrIntellectualDisability: 4000, otherDisabilities: 2000 },
      bookAllowancePerYearRupees: 1000,
      tuitionFee: null,
      yearsLeft: klass === 9 ? 2 : klass === 10 ? 1 : null,
      note: 'Three components: a monthly maintenance allowance, a yearly disability allowance (the rate depends on the type of disability, which this guide never asks) and a yearly book allowance. The guideline lists no tuition-fee component for pre-matric. Maintenance is payable from 1 April or the month of admission, whichever is later, up to the month the examinations end; the DEPwD page says it is given for 12 months. Paid by DBT.',
      source: `${GUIDELINE} sections 4.2 and 9 (iv), and ${DEPWD_PRE_PAGE}`,
    };
  },
  /** What changes when a pre-matric student reaches class XI. Post-matric is a separate component with its own cycle. */
  transition: Object.freeze({
    fromClasses: [9, 10],
    toComponent: 'Post-matric scholarship for students with benchmark disabilities (class XI to post-graduate)',
    firstClass: 11,
    carriesOver: null,
    carriesOverNote: 'The guideline does not say that a pre-matric award carries over to post-matric. The FAQ describes a renewal as a student selected last year whose same course continues, so check on the portal whether it offers a renewal or only a fresh application for class XI.',
    same: ['Benchmark disability of 40% or more with a UDID card', 'Income ceiling of Rs. 2.5 lakh a year', 'One year of scholarship for each class', 'No other scholarship or stipend'],
    differences: [
      'Post-matric slots are 17,000 a year including renewals (pre-matric: 25,000)',
      'Rates are higher: maintenance Rs. 1,200 a month for hostellers and Rs. 650 for day scholars, book allowance Rs. 1,500 a year, tuition and admission fee up to Rs. 1.40 lakh a year and other compulsory fee up to Rs. 10,000 a year',
      'The course must be a recognised post-matric course; studying for the same stage again in a different subject is excluded',
    ],
    source: `${GUIDELINE} sections 3 and 5`,
    nextCycle: Object.freeze({
      label: 'Post-matric, Academic Year 2026-27, as listed on scholarships.gov.in on 2026-12-05',
      opensOn: '2026-07-25',
      studentApplicationUntil: '2026-12-31',
      defectCorrectionUntil: '2027-01-15',
      instituteVerificationUntil: '2027-01-15',
      officerVerificationUntil: '2027-01-31',
    }),
  }),
  history: Object.freeze([]),
});

export function guidePreMatricDisability(profile, options) {
  return guideJourney(PRE_MATRIC_DISABILITY_SCHEME, profile, options);
}

/**
 * The school-to-college step. For a class X student it says what comes next and whether the next application window
 * is open. For anyone else it says the step does not apply, and never invents an outcome for the student.
 */
export function guideSchoolToCollege(profile, { now = new Date() } = {}) {
  const t = PRE_MATRIC_DISABILITY_SCHEME.transition;
  const klass = classOf(profile ?? {});
  const applies = klass === 10;
  return {
    applies,
    currentClass: klass ?? null,
    nextComponent: t.toComponent,
    carriesOver: t.carriesOver,
    carriesOverNote: t.carriesOverNote,
    same: t.same,
    differences: t.differences,
    nextCycle: applies ? { label: t.nextCycle.label, ...cyclePhase(t.nextCycle, now) } : null,
    nextSteps: applies
      ? ['Finish class X. Post-matric is a separate component, so do not assume the pre-matric award continues.', 'Check on the portal whether the class XI application is a renewal or a fresh one, and watch the post-matric dates on the portal listing.', 'Keep the disability certificate, the UDID card and a current income certificate ready.']
      : klass === 9
        ? ['Class IX students stay in pre-matric for two years (classes IX and X). Post-matric starts from class XI.']
        : ['The school-to-college step is for class X students. Check the post-matric guide if you are already in class XI or above.'],
    source: t.source,
    guarantee: false,
  };
}

export { portalFallback, printableChecklist };

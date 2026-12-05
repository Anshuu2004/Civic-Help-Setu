/**
 * PM-YASASVI scholarship discovery guide for OBC, EBC and DNT learners (#2311).
 *
 * PM-YASASVI is an umbrella scheme of the Department of Social Justice and Empowerment. This guide has a record for
 * the three components whose guideline could be read from an official document: Top Class Education in Schools,
 * Top Class Education in College, and the state-run Pre-Matric Scholarship. The Post-Matric component is named in
 * the umbrella but its guideline was not read, so the guide says so instead of describing it.
 *
 * Every rule points back at the document it was read from. Anything that could not be read is `null` / unknown.
 */
import { guideJourney, portalFallback, printableChecklist } from './aicteScholarshipJourneyCore.js';

const NSP_LISTING = 'https://scholarships.gov.in/All-Scholarships';
const SCHOOL_GUIDELINE = 'https://scholarships.gov.in/public/schemeGuidelines/3061_G.pdf';
const COLLEGE_GUIDELINE = 'https://scholarships.gov.in/public/schemeGuidelines/ApprovedmodifieddraftofTopClassCollege.pdf';
const PRE_MATRIC_GUIDELINE = 'https://scholarships.gov.in/public/schemeGuidelines/PRE_MATRIC_OBC_GUIDELINES.pdf';
const PIB_JULY_2026 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2287626';
const PIB_OCT_2024 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2067373';
const SJE_SCHEME_PAGE = 'https://socialjustice.gov.in/schemes/101';
const SJE_UMBRELLA_PDF = 'https://socialjustice.gov.in/social-audit/public/schemesdoc/PM_Yasasvi_scheme.pdf';

const answer = (v) => (v === true || v === false ? v : undefined);
const GROUP_QUESTION = 'The student belongs to a category the scheme covers (OBC, EBC or DNT), as shown on a valid certificate';
const groupRule = (source) => ({
  id: 'covered-group',
  label: GROUP_QUESTION,
  test: (p) => answer(p.inCoveredGroup),
  source,
  whenNotMet: 'The scheme is for students of the covered categories only.',
  whenUnknown: 'Check the certificate. The guide does not ask which category and keeps no certificate.',
});

const DEPARTMENT = 'Ministry of Social Justice and Empowerment, Department of Social Justice and Empowerment (Backward Classes Division)';
const SJE_PIB_SOURCES = [
  { label: 'PM-YASASVI umbrella: Lok Sabha reply reported by PIB, 22 July 2026 (four components)', url: PIB_JULY_2026, readOn: '2026-12-05' },
  { label: 'PM-YASASVI: PIB note of 23 October 2024 (five sub-schemes, earlier schemes subsumed from 2021-22)', url: PIB_OCT_2024, readOn: '2026-12-05' },
];

// ---------------------------------------------------------------- Top Class Education in Schools

export const TOP_CLASS_SCHOOL_SCHEME = Object.freeze({
  id: 'pm-yasasvi-top-class-school',
  name: 'PM-YASASVI Top Class Education in Schools for OBC, EBC and DNT students',
  version: 1,
  administeredBy: `${DEPARTMENT}; a central sector component, with the State Governments and the National Scholarship Portal assisting`,
  portal: 'National Scholarship Portal (scholarships.gov.in)',
  applyOn: 'the National Scholarship Portal',
  decidedBy: 'the Ministry of Social Justice and Empowerment, with the State Government that confirms the application (allocation is by State-wise merit list on the portal)',
  applyStep: 'Apply on the National Scholarship Portal with the marks of the final exam of the previous class. The school nodal officer verifies the application and the State Government confirms it.',
  renewStep: 'The guideline says nothing about renewal. Check the National Scholarship Portal and ask the school nodal officer.',
  lastVerifiedOn: '2026-12-05',
  guidelineVersion: 'Undated 3-page guideline linked on the portal for the 2026-27 cycle',
  guidelineIsCurrent: true,
  cycle: Object.freeze({
    label: 'Academic Year 2026-27, as listed on scholarships.gov.in on 2026-12-05',
    opensOn: '2026-10-22',
    studentApplicationUntil: '2026-11-30',
    defectCorrectionUntil: '2026-12-15',
    instituteVerificationUntil: '2026-12-15',
    officerVerificationUntil: '2026-12-31',
  }),
  sources: Object.freeze([
    { label: 'Top Class Education in Schools: scheme guideline', url: SCHOOL_GUIDELINE, readOn: '2026-12-05' },
    { label: 'Scheme dates on the National Scholarship Portal', url: NSP_LISTING, readOn: '2026-12-05' },
    ...SJE_PIB_SOURCES,
  ]),
  criteria: Object.freeze([
    groupRule(`${SCHOOL_GUIDELINE} sections 1 and 2`),
    {
      id: 'family-income',
      label: 'Household annual income is less than Rs. 2.5 lakh',
      test: (p) => answer(p.incomeWithinLimit),
      source: `${SCHOOL_GUIDELINE} section 2`,
      whenNotMet: 'The guideline sets the limit at less than Rs. 2.5 lakh household annual income.',
      whenUnknown: 'The income certificate decides this; check the figure on it.',
    },
    {
      id: 'class-9-to-12',
      label: 'Studying in Class 9, 10, 11 or 12',
      test: (p) => (Number.isInteger(p.currentClass) ? p.currentClass >= 9 && p.currentClass <= 12 : undefined),
      source: `${SCHOOL_GUIDELINE} section 1`,
      whenNotMet: 'The scheme funds education from Class 9 till Class 12 only.',
      whenUnknown: 'Give the class the student is in now.',
    },
    {
      id: 'top-class-school',
      label: 'Already studying in a school selected as a Top Class School under the scheme',
      test: (p) => answer(p.schoolSelected),
      source: `${SCHOOL_GUIDELINE} section 2 and section 3 (a), (e)`,
      whenNotMet: 'Only students already studying in a Top Class School can apply. Pre-Matric and Post-Matric scholarships of the same umbrella are the other components.',
      whenUnknown: 'Ask the school. Schools are shortlisted by a committee on 100% pass results in Classes 10 and 12; the list of selected schools was not found.',
    },
    {
      id: 'no-other-scheme-same-purpose',
      label: 'Not receiving help under any other Government scheme for the same items the scheme already covers',
      test: (p) => answer(p.noOtherSchemeForSamePurpose),
      source: `${SCHOOL_GUIDELINE} section 7 (iii)`,
      whenNotMet: 'Students in schools assisted under the scheme are not eligible for other Government assistance for the items already covered.',
      whenUnknown: 'Check whether other assistance is received for tuition, hostel or school charges.',
    },
  ]),
  documentRoutes: Object.freeze({
    default: [
      { id: 'previous-class-marks', label: 'Marks obtained in the final exam of the previous class, entered with the application', issuedBy: 'School', source: `${SCHOOL_GUIDELINE} section 3 (e)` },
      { id: 'unlisted', label: 'The guideline lists no other documents. Follow the application form on the portal', issuedBy: null, source: `${SCHOOL_GUIDELINE} section 3` },
    ],
    renewal: [
      { id: 'unlisted', label: 'The guideline says nothing about renewal documents or a renewal procedure. Follow the portal and ask the school nodal officer', issuedBy: 'School nodal officer', source: `${SCHOOL_GUIDELINE} section 3` },
    ],
  }),
  warnings: Object.freeze([
    'Apply only on the National Scholarship Portal and only in the notified window. The school nodal officer verifies the application and the State Government confirms it.',
    'Selection is on a State-wise merit list for each class, for boys and girls separately, from marks in the previous class. At least 30% of the scholarships are reserved for girls. The number of slots for each State and class is announced in April each year, so meeting the conditions does not guarantee an award.',
    'The guideline says students must have a bank account and give the details on the application; the funds go to the student by DBT. This guide never asks for it.',
    'The guideline is undated and does not say whether a student renews, or what happens when the umbrella period (2021-22 to 2025-26) ends. Check the portal.',
    'Never share a password or an OTP, and never pay an agent.',
  ]),
  award(profile) {
    const c = profile.currentClass;
    const perYear = Number.isInteger(c) ? (c === 9 || c === 10 ? 75000 : c === 11 || c === 12 ? 125000 : null) : null;
    return {
      components: [{ name: 'Tuition fee, hostel fee and other charges as required by the school, up to the ceiling', ceilingRupeesPerYear: perYear, ceilingClass9And10: 75000, ceilingClass11And12: 125000, source: `${SCHOOL_GUIDELINE} section 6 (ii)` }],
      amountPerYearRupees: null,
      maxYears: Number.isInteger(c) && c >= 9 && c <= 12 ? 13 - c : null,
      note: 'The amount is a ceiling, not a fixed sum: the grant is for what the school requires, up to Rs. 75,000 a year in Classes 9 and 10 and Rs. 1,25,000 a year in Classes 11 and 12. Paid by DBT in one instalment, to be released before 15 August each year. Years left count the classes from the current one to Class 12.',
      source: `${SCHOOL_GUIDELINE} sections 5 and 6`,
    };
  },
  supersedes: Object.freeze([]),
  history: Object.freeze([]),
});

// ---------------------------------------------------------------- Top Class Education in College

const COLLEGE_INCOME_DOC = { id: 'income-certificate', label: 'Income certificate showing total annual family income from all sources up to Rs. 2.50 lakh, uploaded on the portal', issuedBy: null, source: `${COLLEGE_GUIDELINE} section 6 (iii)` };

export const TOP_CLASS_COLLEGE_SCHEME = Object.freeze({
  id: 'pm-yasasvi-top-class-college',
  name: 'PM-YASASVI Top Class Education in College for OBC, EBC and DNT students',
  version: 1,
  administeredBy: `${DEPARTMENT}; a central sector scheme funded 100% by the Ministry`,
  portal: 'National Scholarship Portal (scholarships.gov.in)',
  applyOn: 'the National Scholarship Portal',
  decidedBy: 'the Ministry of Social Justice and Empowerment, with the notified institution that verifies the application',
  renewStep: 'Apply again on the National Scholarship Portal; the guideline requires an application every year, even for a renewal. Verification by your institution confirms that you were promoted and have taken admission in the next class.',
  lastVerifiedOn: '2026-12-05',
  guidelineVersion: 'Central Sector Scheme of Top Class Education in College for OBC, EBC and DNT Students (as amended from 2023-24)',
  guidelineIsCurrent: true,
  cycle: Object.freeze({
    label: 'Academic Year 2026-27, as listed on scholarships.gov.in on 2026-12-05',
    opensOn: '2026-06-01',
    studentApplicationUntil: '2026-12-31',
    defectCorrectionUntil: '2027-01-15',
    instituteVerificationUntil: '2027-01-15',
    officerVerificationUntil: '2027-01-31',
  }),
  sources: Object.freeze([
    { label: 'Top Class Education in College: scheme guideline (as amended from 2023-24)', url: COLLEGE_GUIDELINE, readOn: '2026-12-05' },
    { label: 'Scheme dates on the National Scholarship Portal', url: NSP_LISTING, readOn: '2026-12-05' },
    ...SJE_PIB_SOURCES,
  ]),
  criteria: Object.freeze([
    groupRule(`${COLLEGE_GUIDELINE} sections 1 and 3 (i)`),
    {
      id: 'family-income',
      label: 'Total annual family income from all sources is up to Rs. 2.50 lakh',
      test: (p) => answer(p.incomeWithinLimit),
      source: `${COLLEGE_GUIDELINE} section 3 (i)`,
      whenNotMet: 'The guideline sets a ceiling of Rs. 2.50 lakh a year. Other OBC/EBC/DNT students in the institution can look at the Post-Matric Scholarship.',
      whenUnknown: 'The income certificate decides this; check the figure on it.',
    },
    {
      id: 'notified-institution-course',
      label: 'Admitted to a full-time prescribed course (after Class 12) in an institution notified under the scheme',
      test: (p) => (p.instituteNotified === false || p.fullTimeCourse === false ? false : p.instituteNotified === true && p.fullTimeCourse === true ? true : undefined),
      source: `${COLLEGE_GUIDELINE} section 2 (i), section 3 (i) and section 4 (iv)`,
      whenNotMet: 'Only full-time courses in institutions notified by the Ministry are covered. Other eligible students can look at the Post-Matric Scholarship.',
      whenUnknown: 'Check the notified list with your institute. The list of institutions and slots for 2026-27 was not found.',
    },
    {
      id: 'siblings-limit',
      label: 'Not more than 2 siblings of the family receive the benefit of the scheme',
      test: (p) => answer(p.withinSiblingLimit),
      source: `${COLLEGE_GUIDELINE} section 3 (vi)`,
      whenNotMet: 'The benefit is not provided to more than 2 siblings in a family.',
      whenUnknown: 'Check how many siblings already receive it. The institution takes an affidavit.',
    },
    {
      id: 'promoted',
      label: 'For a renewal: promoted to the next semester or class',
      test: (p) => (p.applyingAs === 'renewal' ? answer(p.promoted) : p.applyingAs === 'fresh' ? true : undefined),
      source: `${COLLEGE_GUIDELINE} section 3 (vii) and section 6 (iv)`,
      whenNotMet: 'The scholarship is terminated if the student fails to get promoted to the next semester or class.',
      whenUnknown: 'Say whether this is a fresh application or a renewal, and whether the student was promoted.',
    },
  ]),
  documentRoutes: Object.freeze({
    default: [
      COLLEGE_INCOME_DOC,
      { id: 'caste-certificate', label: 'Caste certificate of the covered category, uploaded on the portal', issuedBy: null, source: `${COLLEGE_GUIDELINE} section 6 (iii)` },
      { id: 'admission-details', label: 'Admission rank and fee details, entered with the application', issuedBy: 'Institute', source: `${COLLEGE_GUIDELINE} section 6 (iii)` },
      { id: 'sibling-affidavit', label: 'Affidavit, submitted at the institution, that the student is not the third sibling in the family availing the scheme', issuedBy: null, source: `${COLLEGE_GUIDELINE} section 3 (vi)` },
    ],
    renewal: [
      { id: 'unlisted', label: 'The guideline lists no documents for renewal. Students must apply every year, even for a renewal, and verification by the institution means that the student was promoted and has taken admission in the next class', issuedBy: 'Institute', source: `${COLLEGE_GUIDELINE} section 2 (ii) and section 6 (iv)` },
    ],
  }),
  warnings: Object.freeze([
    'Apply only on the National Scholarship Portal and only in the notified window. The institute verifies only as many applications as it has slots.',
    'Awards are limited to the slots of each institution. Fresh students are chosen on the merit list of the course entrance exam; a tie for the last slot goes to the lower family income. Thirty percent of an institution\'s slots are reserved for eligible girl students, by merit. Because the fund is mainly for OBC, OBC students are preferred. Meeting the conditions does not guarantee an award.',
    'The guideline says the student uploads the income and caste certificate and gives bank account details on the portal. This guide never asks for any of these.',
    'The guideline says institute verification ends on 31 October or a date set by the DBT Mission; the dates shown for this cycle are the ones listed on the portal.',
    'A student who is not promoted loses the scholarship. If the institute is later de-notified, students already admitted keep it till the course ends.',
    'Never share a password or an OTP, and never pay an agent.',
  ]),
  award() {
    return {
      components: [
        { name: 'Full tuition fee and non-refundable charges', ceilingRupeesPerYear: 200000, ceilingAppliesTo: 'private sector institutions', source: `${COLLEGE_GUIDELINE} section 5 (i) (a)` },
        { name: 'Private sector flying clubs, Commercial Pilot Training and Type Rating Courses: tuition ceiling', ceilingRupeesPerYear: 372000, ceilingAppliesTo: 'private sector flying clubs', source: `${COLLEGE_GUIDELINE} section 5 (i) (a)` },
        { name: 'Living expenses', amountRupeesPerMonth: 3000, source: `${COLLEGE_GUIDELINE} section 5 (i) (b)` },
        { name: 'Books and stationery', amountRupeesPerYear: 5000, source: `${COLLEGE_GUIDELINE} section 5 (i) (c)` },
        { name: 'Computer or laptop with accessories, one time during the course, up to', amountRupees: 45000, source: `${COLLEGE_GUIDELINE} section 5 (i)` },
      ],
      amountPerYearRupees: null,
      maxYears: null,
      note: 'Once awarded, the scholarship continues till the course ends, subject to satisfactory performance. Paid to the student by DBT, who must deposit the fee with the institute within a month.',
      source: `${COLLEGE_GUIDELINE} sections 2 (ii) and 5`,
    };
  },
  supersedes: Object.freeze([]),
  history: Object.freeze([]),
});

// ---------------------------------------------------------------- Pre-Matric (state-run)

export const PRE_MATRIC_SCHEME = Object.freeze({
  id: 'pm-yasasvi-pre-matric',
  name: 'PM-YASASVI Pre-Matric Scholarship for OBC, EBC and DNT students (Classes 9 and 10)',
  version: 1,
  administeredBy: `${DEPARTMENT}; a centrally sponsored scheme run and awarded by the State or Union Territory where the student is domiciled`,
  portal: 'The scholarship portal of the State or Union Territory (the National Scholarship Portal is the central portal)',
  applyOn: 'the scholarship portal of your State or Union Territory',
  decidedBy: 'the State or Union Territory government that awards the scholarship, under the Ministry of Social Justice and Empowerment guideline',
  applyStep: 'Apply on the scholarship portal of your State or Union Territory; the guideline asks every admitted student to apply on the day of admission, and the school verifies the admission.',
  renewStep: 'The guideline says renewal should be automatic once the school confirms that you were promoted and joined back, with the required attendance. Check your State portal.',
  lastVerifiedOn: '2026-12-05',
  guidelineVersion: 'PM-YASASVI guideline for the Pre-Matric component, scheme period 2021-22 to 2025-26',
  guidelineIsCurrent: false,
  cycle: null,
  sources: Object.freeze([
    { label: 'Pre-Matric Scholarship for OBC, EBC and DNT Students: guideline (period 2021-22 to 2025-26)', url: PRE_MATRIC_GUIDELINE, readOn: '2026-12-05' },
    { label: 'Scheme dates on the National Scholarship Portal (no central Pre-Matric entry for 2026-27 in the listing read)', url: NSP_LISTING, readOn: '2026-12-05' },
    ...SJE_PIB_SOURCES,
  ]),
  criteria: Object.freeze([
    groupRule(`${PRE_MATRIC_GUIDELINE} section 3.4`),
    {
      id: 'family-income',
      label: 'Parents\' or guardians\' income from all sources does not exceed Rs. 2,50,000 a year',
      test: (p) => answer(p.incomeWithinLimit),
      source: `${PRE_MATRIC_GUIDELINE} section 3.2`,
      whenNotMet: 'The guideline sets a ceiling of Rs. 2,50,000 a year.',
      whenUnknown: 'The income certificate decides this; check the figure on it.',
    },
    {
      id: 'class-9-or-10-government-school',
      label: 'Studying full-time in Class 9 or 10 in a Government school',
      test: (p) => (p.governmentSchool === false ? false : Number.isInteger(p.currentClass) ? (p.currentClass === 9 || p.currentClass === 10 ? (p.governmentSchool === true ? true : undefined) : false) : undefined),
      source: `${PRE_MATRIC_GUIDELINE} sections 2.2 and 3.3`,
      whenNotMet: 'The scholarship is for Classes 9 and 10 in Government schools only.',
      whenUnknown: 'Give the class, and say whether the school is a Government school.',
    },
    {
      id: 'domicile',
      label: 'Domiciled in the State or Union Territory that awards the scholarship, and a national of India',
      test: (p) => answer(p.domiciledInAwardingState),
      source: `${PRE_MATRIC_GUIDELINE} sections 2.1 and 3.1`,
      whenNotMet: 'The scholarship is awarded by the State or Union Territory where the applicant is domiciled.',
      whenUnknown: 'Check with the school or the state scholarship portal.',
    },
    {
      id: 'attendance-75',
      label: 'Attendance of at least 75% in the previous year',
      test: (p) => answer(p.attendanceAtLeast75),
      source: `${PRE_MATRIC_GUIDELINE} sections 7.2 and 16.5`,
      whenNotMet: 'A regular attendance record of not less than 75% in the previous year is a prerequisite.',
      whenUnknown: 'Check the attendance with the school.',
    },
    {
      id: 'no-other-scholarship',
      label: 'Not receiving any other educational scholarship for Classes 9 and 10',
      test: (p) => answer(p.noOtherScholarship),
      source: `${PRE_MATRIC_GUIDELINE} sections 3.5 and 16.3`,
      whenNotMet: 'A student can hold only one of the scholarships and informs the school of the choice.',
      whenUnknown: 'Check whether any other scholarship is received.',
    },
  ]),
  documentRoutes: Object.freeze({
    default: [
      { id: 'state-portal-checklist', label: 'The guideline does not list documents. It says the income and caste certificates should be auto-verified from state databases, and that the State lays down the procedure. Follow the state scholarship portal', issuedBy: 'State or Union Territory', source: `${PRE_MATRIC_GUIDELINE} sections 6.1 and 13.2` },
    ],
    renewal: [
      { id: 'auto-renewal', label: 'The guideline says renewal should be automatic once the school confirms the student was promoted and joined back, with the required attendance', issuedBy: 'School', source: `${PRE_MATRIC_GUIDELINE} sections 6.4 and 13.2 (g)` },
    ],
  }),
  warnings: Object.freeze([
    'This scholarship is run by each State or Union Territory, so its window, portal and procedure differ by state. No central dates are published for it, so none are shown here.',
    'The guideline read covers the scheme period 2021-22 to 2025-26. A later guideline was not found, so the rules may have changed.',
    'The guideline gives a timetable meant for States (portal opens 1 April and closes 30 June, institution verification by 31 July). That is a planning timetable for States, not a notice of this year\'s dates, so it is not shown as a deadline.',
    'The scheme is funds-limited and decided state by state; meeting the conditions does not guarantee an award. At least 30% of beneficiaries are reserved for girls and at least 5% for students with disabilities.',
    'The guideline asks for Aadhaar when the student applies. This guide never asks for it; give it only on the official portal.',
    'A false statement leads to cancellation, recovery and a lifetime ban. Never share a password or an OTP, and never pay an agent.',
  ]),
  award() {
    return {
      components: [{ name: 'Consolidated academic allowance', amountRupeesPerYear: 4000, source: `${PRE_MATRIC_GUIDELINE} section 4.1` }],
      amountPerYearRupees: 4000,
      maxYears: null,
      note: 'Payable until the student passes Class X, subject to satisfactory performance and 75% attendance. A scholarship for a class is available for one year only; a student who repeats a class gets none for it. Paid by DBT.',
      source: `${PRE_MATRIC_GUIDELINE} sections 4 and 7`,
    };
  },
  supersedes: Object.freeze([
    { name: 'Dr. Ambedkar Pre-Matric and Post-Matric Scholarship Scheme for DNTs, and Dr. Ambedkar Post-Matric Scholarship Scheme for EBCs', note: 'Subsumed under PM-YASASVI from 2021-22.', source: PIB_OCT_2024 },
  ]),
  history: Object.freeze([]),
});

// ---------------------------------------------------------------- the umbrella

export const PM_YASASVI_UMBRELLA = Object.freeze({
  name: 'PM Young Achievers Scholarship Award Scheme for Vibrant India (PM-YASASVI)',
  department: DEPARTMENT,
  status: 'Still described as running: a Lok Sabha reply reported by PIB on 22 July 2026 lists four components. The umbrella guideline period is 2021-22 to 2025-26; no extension notice was read.',
  lastVerifiedOn: '2026-12-05',
  components: Object.freeze([
    { key: 'pre-matric', name: 'Pre-Matric Scholarship (Classes 9 and 10)', guidelineRead: true, runBy: 'State or Union Territory', cycleOnPortalListing: false },
    { key: 'post-matric', name: 'Post-Matric Scholarship', guidelineRead: false, runBy: 'State or Union Territory (not confirmed from a document read)', cycleOnPortalListing: false, note: 'Named as a component in the PIB reply and the umbrella note. Its guideline was not read, so no rules, amounts or dates are given here.' },
    { key: 'top-class-school', name: 'Top Class Education in Schools', guidelineRead: true, runBy: 'Ministry, through the National Scholarship Portal', cycleOnPortalListing: true },
    { key: 'top-class-college', name: 'Top Class Education in College', guidelineRead: true, runBy: 'Ministry, through the National Scholarship Portal', cycleOnPortalListing: true },
  ]),
  notRead: Object.freeze([
    { label: 'Umbrella guideline (2021-22 to 2025-26) on the Department site, which returned a service-unavailable page', url: SJE_UMBRELLA_PDF, readOn: null },
    { label: 'Department scheme page', url: SJE_SCHEME_PAGE, readOn: null },
  ]),
  sources: Object.freeze([...SJE_PIB_SOURCES]),
});

const RECORDS = Object.freeze({
  'top-class-school': TOP_CLASS_SCHOOL_SCHEME,
  'top-class-college': TOP_CLASS_COLLEGE_SCHEME,
  'pre-matric': PRE_MATRIC_SCHEME,
});

/** The guide for one PM-YASASVI component. The Post-Matric component has no guideline read, so it returns a plain "not available". */
export function guidePmYasasvi(component, profile, options) {
  if (component === 'post-matric') {
    const c = PM_YASASVI_UMBRELLA.components.find((x) => x.key === 'post-matric');
    return { available: false, component: 'post-matric', reason: c.note, guarantee: false, sources: PM_YASASVI_UMBRELLA.sources };
  }
  const record = RECORDS[component];
  if (!record) throw new RangeError(`Unknown component "${component}". Use one of: ${[...Object.keys(RECORDS), 'post-matric'].join(', ')}.`);
  return { available: true, component, ...guideJourney(record, profile, options) };
}

export function portalFallbackFor(component) {
  const record = RECORDS[component];
  if (!record) throw new RangeError(`Unknown component "${component}".`);
  return portalFallback(record);
}

export { RECORDS as PM_YASASVI_RECORDS, portalFallback, printableChecklist };

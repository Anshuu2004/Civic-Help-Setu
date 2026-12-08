/**
 * PM-USP Central Sector Scheme of Scholarship for College and University Students (CSSS) guide (#2315).
 *
 * Every rule below was read from an official document and points back at it. Anything that could not be read
 * from one is `null` and is shown as unknown. The guideline on the National Scholarship Portal is headed
 * "Applicable for academic year 2022-23 onwards" (the file name carries the date 07-02-2024). The newest FAQ found
 * is the 2025-26 one; no 2026-27 FAQ was found.
 */
import { guideJourney, portalFallback, printableChecklist } from './aicteScholarshipJourneyCore.js';

const NSP_GUIDELINE = 'https://scholarships.gov.in/public/schemeGuidelines/CSSS_GUIDLINES_07022024_updated.pdf';
const NSP_FAQ = 'https://scholarships.gov.in/public/schemeGuidelines/FAQ_DOHE_CSSS.pdf';
const NSP_LISTING = 'https://scholarships.gov.in/All-Scholarships';

const answer = (v) => (v === true || v === false ? v : undefined);
const isRenewalRoute = (p) => p.route === 'renewal';
/** A rule that only applies to one kind of application is met (not applicable) for the other kind. */
const forFreshOnly = (p, value) => (isRenewalRoute(p) ? true : answer(value));
const forRenewalOnly = (p, value) => (p.route === 'fresh' ? true : p.route === 'renewal' ? answer(value) : undefined);

export const CSSS_SCHEME = Object.freeze({
  id: 'pm-usp-csss',
  name: 'PM-USP Central Sector Scheme of Scholarship for College and University Students (CSSS)',
  version: 1,
  administeredBy: 'Department of Higher Education, Ministry of Education (Scholarship Division). Central sector scheme, applied for on the National Scholarship Portal',
  portal: 'National Scholarship Portal (scholarships.gov.in)',
  applyOn: "the National Scholarship Portal (scholarships.gov.in)",
  decidedBy: "the Department of Higher Education, Ministry of Education",
  applyStep: "Apply on the National Scholarship Portal, then get the application verified by your institute and the State nodal agency before the cut-off.",
  renewStep: "Renew on the National Scholarship Portal with the previous year mark sheet, and get the application verified by your institute and the State nodal agency before the cut-off.",
  lastVerifiedOn: '2026-12-05',
  guidelineVersion: 'Applicable for academic year 2022-23 onwards (file dated 07-02-2024); FAQ for 2025-26',
  guidelineIsCurrent: true,
  cycle: Object.freeze({
    label: 'Academic Year 2026-27, as listed on scholarships.gov.in on 2026-12-05',
    opensOn: '2026-06-02',
    studentApplicationUntil: '2026-12-31',
    defectCorrectionUntil: '2027-01-15',
    instituteVerificationUntil: '2027-01-15',
    officerVerificationUntil: '2027-01-31',
  }),
  sources: Object.freeze([
    { label: 'PM-USP CSSS guideline (applicable from 2022-23)', url: NSP_GUIDELINE, readOn: '2026-12-05' },
    { label: 'PM-USP CSSS FAQs 2025-26', url: NSP_FAQ, readOn: '2026-12-05' },
    { label: 'Scheme dates on the National Scholarship Portal', url: NSP_LISTING, readOn: '2026-12-05' },
  ]),
  criteria: Object.freeze([
    {
      id: 'class-12-percentile',
      label: 'Fresh application only: above the 80th percentile of successful candidates in the relevant stream of the Class XII board examination (the board gives the list), and admitted to the first year of a regular degree course in the year after Class XII',
      test: (p) => forFreshOnly(p, p.aboveEightiethPercentile),
      source: `${NSP_GUIDELINE} section 4, item i; ${NSP_FAQ} questions 1 and 10`,
      whenNotMet: 'The scheme is for students above the 80th percentile in their stream and board. Students not on the board list cannot get it.',
      whenUnknown: 'Check with your board or school whether you are in the top 20 percent of your stream.',
    },
    {
      id: 'no-drop-after-12',
      label: 'Fresh application only: did not take a drop (a gap year) after Class XII',
      test: (p) => forFreshOnly(p, p.tookNoDropAfterClass12),
      source: `${NSP_FAQ} question 1`,
      whenNotMet: 'The 2025-26 FAQ says students who took a drop after Class XII are not eligible.',
      whenUnknown: 'Answer whether there was a gap between Class XII and the first year of the degree.',
    },
    {
      id: 'regular-degree',
      label: 'Pursuing a regular degree course (not correspondence or distance mode, and not a diploma course)',
      test: (p) => answer(p.regularDegreeCourse),
      source: `${NSP_GUIDELINE} section 4, item ii; ${NSP_FAQ} question 1`,
      whenNotMet: 'Correspondence, distance and diploma courses are not covered.',
      whenUnknown: 'Check that the course is a regular degree course.',
    },
    {
      id: 'recognised-institute',
      label: 'The college or institution is recognised by AICTE and the regulatory body concerned, and has a valid AISHE code',
      test: (p) => answer(p.instituteRecognised),
      source: `${NSP_GUIDELINE} section 4, items iii and vi; ${NSP_FAQ} questions 18 and 29`,
      whenNotMet: 'Payment is not released to students of institutes that are not recognised or whose AISHE status is inactive.',
      whenUnknown: 'Look the institute up on the AISHE code page named in the guideline.',
    },
    {
      id: 'family-income',
      label: 'Gross parental or family income is up to Rs. 4.5 lakh per annum',
      test: (p) => forFreshOnly(p, p.incomeWithinLimit),
      source: `${NSP_GUIDELINE} section 4, item v; ${NSP_FAQ} question 1`,
      whenNotMet: 'The guideline sets a ceiling of Rs. 4.5 lakh a year. The income certificate is needed only for fresh applicants.',
      whenUnknown: 'The income certificate decides this; check the figure on it.',
    },
    {
      id: 'no-other-scholarship',
      label: 'Not availing any other merit scholarship, State run scholarship, fee waiver or reimbursement scheme',
      test: (p) => answer(p.noOtherScholarship),
      source: `${NSP_GUIDELINE} section 4, item iv; ${NSP_FAQ} questions 1 and 28`,
      whenNotMet: 'Another scholarship or fee reimbursement rules the student out. To move to another scheme, the application here has to be withdrawn first.',
      whenUnknown: 'Check whether any other scholarship, fee waiver or reimbursement is received.',
    },
    {
      id: 'renewal-marks-attendance',
      label: 'Renewal only: at least 50% marks in the annual examination and attendance of at least 75%, with no complaint of indiscipline or ragging',
      test: (p) => forRenewalOnly(p, p.marks50AndAttendance75),
      source: `${NSP_GUIDELINE} section 4, item viii; ${NSP_FAQ} question 5`,
      whenNotMet: 'Renewal needs at least 50% marks and 75% attendance. A complaint of indiscipline, crime or ragging can lead to forfeiture.',
      whenUnknown: 'Say whether this is a fresh application or a renewal, and for a renewal whether marks and attendance meet the limits.',
    },
  ]),
  documentRoutes: Object.freeze({
    default: [
      { id: 'class-12-marksheet', label: 'Class XII mark sheet', issuedBy: null, source: `${NSP_FAQ} question 19` },
      { id: 'income-certificate', label: 'Family income certificate', issuedBy: null, source: `${NSP_FAQ} question 19` },
      { id: 'reserved-category-certificate', label: 'Category or caste certificate, only for reserved category students', issuedBy: null, source: `${NSP_FAQ} question 19` },
      { id: 'disability-certificate', label: 'Disability certificate, only if applicable', issuedBy: null, source: `${NSP_FAQ} question 19` },
    ],
    renewal: [
      { id: 'previous-year-marksheet', label: 'Previous year mark sheet', issuedBy: null, source: `${NSP_FAQ} question 19` },
    ],
  }),
  warnings: Object.freeze([
    'Apply only on the National Scholarship Portal and only in the notified window. Applications sent directly to the Ministry of Education are not accepted. Applying is free.',
    'The 2025-26 FAQ requires an Aadhaar number (or an Aadhaar enrolment ID) for the portal registration and an Aadhaar-seeded bank account for payment. This guide never asks for either; enter them only on the official portal.',
    'The guideline gives a limit of 82,000 fresh scholarships a year, shared by board, stream and gender (50% for girls) and under the Central Reservation Policy. Meeting the conditions does not guarantee an award.',
    'Check the student name, father name and roll number against the Class XII mark sheet exactly; a mismatch can hide the scheme on the portal. Choose the institute by its AISHE code: a wrong institute cannot be corrected after final submission.',
    'An application not verified by both the institute and the State nodal agency before the cut-off is invalid. A defective application can be corrected and sent again; a rejected one is permanently disqualified.',
    'A student who misses a renewal can apply for renewal in the next year if the other renewal conditions are met, but must submit within the cut-off date. The total period is not more than 5 years.',
    'Complaints about the scheme: use the Grievance Registration tab in the portal login (portal problems go to the National Scholarship Portal; scheme matters to the Department of Higher Education), or the central public grievance portal named in the guideline.',
    'Never share a password or an OTP, and never pay an agent. The Ministry and the portal contact students only by email or SMS.',
  ]),
  /**
   * The yearly rate for a year of study, from the guideline (section 7) and the 2025-26 FAQ (question 3).
   * `level` is graduate or postgraduate; `courseType` is general, btech (B.Tech, B.E.) or five-year (professional or integrated).
   */
  award(profile) {
    const year = Number.isInteger(profile.yearOfStudy) && profile.yearOfStudy >= 1 ? profile.yearOfStudy : null;
    let amount = null;
    if (profile.level === 'postgraduate') amount = 20000;
    if (profile.level === 'graduate' && year) {
      if (year <= 3) amount = 12000;
      else if (year === 4 && (profile.courseType === 'btech' || profile.courseType === 'five-year')) amount = 20000;
      else if (year === 5 && profile.courseType === 'five-year') amount = 20000;
    }
    return {
      amountPerYearRupees: amount,
      maxYears: 5,
      note: 'Rs. 12,000 a year at graduation level for the first three years and Rs. 20,000 a year at post-graduation level. For a five-year professional or integrated course, Rs. 20,000 in the 4th and 5th year; for B.Tech or B.E., Rs. 12,000 for three years and Rs. 20,000 in the 4th year only. Paid directly to the student by DBT; the guideline describes no separate tuition, hostel or book grant. The rate is null when the course type or year is not covered by the rates read.',
      source: `${NSP_GUIDELINE} section 7; ${NSP_FAQ} questions 3 and 5`,
    };
  },
  history: Object.freeze([]),
});

export function guideCsss(profile, options) {
  return guideJourney(CSSS_SCHEME, profile, options);
}

export { portalFallback, printableChecklist };

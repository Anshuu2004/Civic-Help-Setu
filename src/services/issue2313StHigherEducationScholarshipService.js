/**
 * National Fellowship and Scholarship for Higher Education of ST Students, scholarship component (#2313).
 *
 * Every rule below was read from an official document and points back at it. Anything that could not be read
 * from one is `null` and is shown as unknown. The guideline is stated for 2021-22 to 2025-26. That period has ended and no
 * later guideline was found, so `guidelineIsCurrent` is false and the guide says so. The scheme is still listed as open
 * for 2026-27 on the National Scholarship Portal, which is where the cycle dates come from.
 *
 * Only the National Scholarship (graduate and post-graduate courses, applied for on the National Scholarship Portal)
 * is covered. The National Fellowship (M.Phil and Ph.D, applied for on a separate Ministry portal) has its own rules and
 * dates, which are not in this record.
 */
import { guideJourney, portalFallback, printableChecklist } from './aicteScholarshipJourneyCore.js';

const GUIDELINE = 'https://tribal.nic.in/downloads/guidelines/Top-Class/GuidelinesFellowshipandScholarship2022.pdf';
const NSP_GUIDELINE = 'https://scholarships.gov.in/public/schemeGuidelines/tribalfellowshipguideline.pdf';
const NSP_FAQ = 'https://scholarships.gov.in/public/schemeGuidelines/tribalfellowshipfaq.pdf';
const INSTITUTE_LIST = 'https://tribal.nic.in/downloads/guidelines/Top-Class/Revised265-InstituteListTopClassScholarship2023-24onwards.pdf';
const NSP_LISTING = 'https://scholarships.gov.in/All-Scholarships';
const MOTA_PAGE = 'https://tribal.nic.in/Scholarship.aspx';
const MOTA_GRIEVANCE = 'https://tribal.nic.in/Grievance/';
const FELLOWSHIP_PORTAL = 'https://fellowship.tribal.gov.in';

const answer = (v) => (v === true || v === false ? v : undefined);
const forRenewalOnly = (p, value) => (p.route === 'fresh' ? true : p.route === 'renewal' ? answer(value) : undefined);

export const ST_HIGHER_EDUCATION_SCHEME = Object.freeze({
  id: 'mota-national-scholarship-st',
  name: 'National Fellowship and Scholarship for Higher Education of ST Students, National Scholarship (earlier Top Class Education Scheme for ST students)',
  version: 1,
  administeredBy: 'Ministry of Tribal Affairs (Scholarship Division). Central sector scheme, 100% funded by the Ministry; applied for on the National Scholarship Portal',
  portal: 'National Scholarship Portal (scholarships.gov.in)',
  applyOn: "the National Scholarship Portal (scholarships.gov.in)",
  decidedBy: "the Ministry of Tribal Affairs",
  applyStep: "Apply on the National Scholarship Portal as a fresh applicant, then ask your institute to verify the application; the Ministry of Tribal Affairs then verifies it.",
  renewStep: "Renew on the National Scholarship Portal as a renewal applicant (not as a fresh one), with the fee receipt, the last passed mark sheet and the bonafide certificate from your institute.",
  lastVerifiedOn: '2026-12-05',
  guidelineVersion: '2021-22 to 2025-26 (the guideline period has ended; no later guideline found); FAQ for 2025-26',
  guidelineIsCurrent: false,
  cycle: Object.freeze({
    label: 'Academic Year 2026-27, as listed on scholarships.gov.in on 2026-12-05',
    opensOn: '2026-06-01',
    studentApplicationUntil: '2026-12-31',
    defectCorrectionUntil: '2027-01-15',
    instituteVerificationUntil: '2027-01-15',
    officerVerificationUntil: '2027-01-31',
  }),
  sources: Object.freeze([
    { label: 'Guideline of the Ministry of Tribal Affairs, 2021-22 to 2025-26 (Part A fellowship, Part B scholarship)', url: GUIDELINE, readOn: '2026-12-05' },
    { label: 'Scholarship part of the guideline as hosted on the National Scholarship Portal', url: NSP_GUIDELINE, readOn: '2026-12-05' },
    { label: 'FAQs for students, A.Y. 2025-26', url: NSP_FAQ, readOn: '2026-12-05' },
    { label: 'Scheme dates on the National Scholarship Portal', url: NSP_LISTING, readOn: '2026-12-05' },
    { label: 'Ministry of Tribal Affairs scholarship page', url: MOTA_PAGE, readOn: '2026-12-05' },
    { label: 'List of 265 eligible institutes, 2023-24 onwards', url: INSTITUTE_LIST, readOn: null },
    { label: 'Ministry of Tribal Affairs grievance portal', url: MOTA_GRIEVANCE, readOn: null },
    { label: 'National Fellowship portal (M.Phil and Ph.D, not covered by this record)', url: FELLOWSHIP_PORTAL, readOn: null },
  ]),
  criteria: Object.freeze([
    {
      id: 'covered-group',
      label: 'The student belongs to a group the scheme covers (a Scheduled Tribe, including a Particularly Vulnerable Tribal Group; check the notified list)',
      test: (p) => answer(p.inCoveredGroup),
      source: `${GUIDELINE} Part B section 2.1; ${NSP_FAQ} question 29`,
      whenNotMet: 'The scheme is for students of the notified groups, shown by a certificate from the competent authority.',
      whenUnknown: 'Answer yes or no. The guide never asks which group, and never keeps a certificate.',
    },
    {
      id: 'course-level',
      label: 'Studying a graduate or post-graduate course',
      test: (p) => (p.level === 'graduate' || p.level === 'postgraduate' ? true : typeof p.level === 'string' && p.level ? false : undefined),
      source: `${GUIDELINE} Part B sections 1 and 2.1`,
      whenNotMet: 'The scholarship is for graduate and post-graduate courses. M.Phil and Ph.D fall under the separate National Fellowship.',
      whenUnknown: 'Say whether the course is at graduate or post-graduate level.',
    },
    {
      id: 'notified-institute-and-course',
      label: 'Admitted on merit to an institute and course on the Ministry of Tribal Affairs list of 265 institutes',
      test: (p) => answer(p.instituteOnMinistryList),
      source: `${GUIDELINE} Part B sections 2.1, 2.3 and 2.4; ${NSP_FAQ} question 2`,
      whenNotMet: 'Only courses at the notified institutes are covered. The post-matric scholarship of the Ministry is not available at these institutes either.',
      whenUnknown: 'Check the institute and the course on the Ministry list.',
    },
    {
      id: 'not-management-quota',
      label: 'Not admitted under the management quota of a private institute',
      test: (p) => answer(p.notManagementQuota),
      source: `${GUIDELINE} Part B section 2.4; ${NSP_FAQ} question 34`,
      whenNotMet: 'A student admitted in the management quota of a private institute is not entitled to the scholarship.',
      whenUnknown: 'Check how the seat was obtained.',
    },
    {
      id: 'family-income',
      label: 'Fresh application only: total family income from all sources does not exceed Rs. 6.0 lakh per annum (this does not apply to an orphan supported by a guardian)',
      test: (p) => (p.route === 'renewal' || p.orphanSupportedByGuardian === true ? true : answer(p.incomeWithinLimit)),
      source: `${GUIDELINE} Part B section 2.2; ${NSP_FAQ} questions 2, 3 and 31`,
      whenNotMet: 'The guideline sets a ceiling of Rs. 6.0 lakh a year, counting the parents. The income certificate is taken once, at admission; a later rise in income does not stop a renewal.',
      whenUnknown: 'The income certificate decides this; check the figure on it.',
    },
    {
      id: 'no-other-scholarship',
      label: 'Not claiming any other scholarship scheme of the Centre or a State Government for the same study',
      test: (p) => answer(p.noOtherScholarship),
      source: `${GUIDELINE} Part B section 2.1, note 1; ${NSP_FAQ} question 17`,
      whenNotMet: 'Another scholarship for the same study rules the student out; a student cannot apply for more than one scheme on the portal.',
      whenUnknown: 'Check whether any other scholarship is received.',
    },
    {
      id: 'renewal-performance',
      label: 'Renewal only: performance is satisfactory, as certified by the institute',
      test: (p) => forRenewalOnly(p, p.satisfactoryPerformance),
      source: `${GUIDELINE} Part B sections 2 and 2.1, note 2`,
      whenNotMet: 'The scholarship continues till the end of the course only if the institute certifies satisfactory performance.',
      whenUnknown: 'Say whether this is a fresh application or a renewal, and for a renewal whether the institute certifies satisfactory performance. The guideline gives no marks or attendance limit.',
    },
  ]),
  documentRoutes: Object.freeze({
    default: [
      { id: 'photograph', label: 'Student photograph', issuedBy: null, source: `${NSP_FAQ} question 29` },
      { id: 'st-or-pvtg-certificate', label: 'ST or PVTG certificate, signed and stamped by the competent authority (a notary signature is not valid)', issuedBy: 'Competent authority of the State or UT', source: `${GUIDELINE} Part B section 3.3` },
      { id: 'income-certificate', label: 'Income certificate for the financial year the portal names for the cycle, issued by the designated authority of the State or UT (Form-16 is accepted for salaried employees); 2025-26 FAQ named 1 April 2024 to 31 March 2025 for that cycle', issuedBy: 'Designated authority of the State or UT', source: `${GUIDELINE} Part B section 2.2 note 2; ${NSP_FAQ} question 29` },
      { id: 'fee-receipt', label: 'Fee receipt', issuedBy: 'Institute', source: `${GUIDELINE} Part B section 3.3` },
      { id: 'bank-passbook', label: 'Scanned bank passbook showing the account number and the name that matches the application. The 2025-26 FAQ lists it as mandatory in one answer and says students need not give it in another, so follow the portal form', issuedBy: 'Bank', source: `${GUIDELINE} Part B section 3.3; ${NSP_FAQ} questions 29 and the payment process answer` },
      { id: 'qualifying-marksheet', label: 'Mark sheet of the qualifying examination: 12th standard for a graduate course, graduation for a post-graduate course; marks in percentage, not CGPA', issuedBy: 'Board or university', source: `${GUIDELINE} Part B section 3.3; ${NSP_FAQ} questions 26 and 28` },
      { id: 'bonafide', label: 'Bonafide certificate from the institute', issuedBy: 'Institute', source: `${GUIDELINE} Part B section 3.3` },
    ],
    renewal: [
      { id: 'fee-receipt', label: 'Fee receipt', issuedBy: 'Institute', source: `${GUIDELINE} Part B section 3.3` },
      { id: 'bank-passbook', label: 'Scanned bank passbook showing the account number and the name that matches the application. The 2025-26 FAQ lists it as mandatory in one answer and says students need not give it in another, so follow the portal form', issuedBy: 'Bank', source: `${GUIDELINE} Part B section 3.3; ${NSP_FAQ} questions 29 and the payment process answer` },
      { id: 'last-marksheet', label: 'Mark sheet of the last passed semester or year, attested by the institute', issuedBy: 'Institute', source: `${GUIDELINE} Part B section 3.3; ${NSP_FAQ} question 29` },
      { id: 'bonafide', label: 'Bonafide certificate from the institute', issuedBy: 'Institute', source: `${GUIDELINE} Part B section 3.3` },
    ],
  }),
  warnings: Object.freeze([
    'Apply only on the National Scholarship Portal and only in the notified window. Applications after the cut-off date and time are not considered.',
    'The guideline stated here is for 2021-22 to 2025-26, a period that has ended, and the 2025-26 FAQ is the newest found. The scheme is listed as open for 2026-27, but check the Ministry page for a newer guideline before relying on the amounts.',
    'This guide covers the National Scholarship only. The National Fellowship for M.Phil and Ph.D is applied for on a separate Ministry portal with its own conditions and dates; they are not shown here.',
    'The 2025-26 FAQ makes the Aadhaar number mandatory to register and fill the application, and the student part of the payment goes to an Aadhaar-seeded bank account. This guide never asks for it; enter it only on the official portal.',
    'Meeting the conditions does not guarantee an award: the Ministry verifies and decides, its decision is final, and it may withdraw or cancel a scholarship. The guideline sets no ceiling on the number of awards for eligible students admitted on merit to the notified institutes.',
    'Choose the domicile state you belong to, not the state of the institute. The FAQ notes there are no ST communities in Punjab, Delhi, Haryana and Chandigarh.',
    'A defective application is returned to the student, who corrects it and sends it again to the institute before the last date. An application withdrawn by mistake must be raised with the institute and the Ministry grievance portal.',
    'A student can apply for the scholarship of the current year only, not for an earlier year. The computer grant is paid once during the course.',
    'Grievances: the Ministry of Tribal Affairs grievance portal, or the National Scholarship Portal helpdesk for portal problems.',
    'Never share a password or an OTP, and never pay an agent. The institute does not charge a fee for verification.',
  ]),
  /**
   * The benefit components, from the guideline (Part B section 2.5) and the 2025-26 FAQ. `instituteType` is
   * government or private; the tuition ceiling is given only for private institutes.
   */
  award(profile) {
    const isPrivate = profile.instituteType === 'private';
    return {
      amountPerYearRupees: null,
      maxYears: null,
      components: [
        { id: 'tuition-and-admission-fee', label: 'Full admission fee, tuition fee and other non-refundable charges, paid to the institute (reimbursed to the student on a receipt if already paid)', ceilingPerYearRupees: isPrivate ? 250000 : null, ceilingNote: 'Rs. 2.50 lakh a year per student for private institutes; no ceiling is stated for government institutes' },
        { id: 'books-and-stationery', label: 'Books and stationery, without bills', amountPerYearRupees: 5000 },
        { id: 'stipend', label: 'Stipend', amountPerMonthRupees: 3000 },
        { id: 'computer-and-accessories', label: 'Computer and accessories, one-time during the course, without bills', amountOneTimeRupees: 45000 },
      ],
      note: 'The tuition and admission fee goes to the institute; the books, stipend and computer amounts go to the student by DBT. The scholarship, once awarded, continues till the course is completed, subject to satisfactory performance certified by the institute. The 2025-26 FAQ gives the amounts the institute enters on the portal for books, stipend and computer as Rs. 86,000 for a fresh student and Rs. 41,000 for a renewal. The number of years depends on the course and is not stated as a fixed figure.',
      source: `${GUIDELINE} Part B sections 2, 2.5 and 4.1; ${NSP_FAQ} financial assistance answer`,
    };
  },
  history: Object.freeze([]),
});

export function guideStHigherEducation(profile, options) {
  return guideJourney(ST_HIGHER_EDUCATION_SCHEME, profile, options);
}

export { portalFallback, printableChecklist };

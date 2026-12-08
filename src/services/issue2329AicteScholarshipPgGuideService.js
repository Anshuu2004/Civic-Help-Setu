/**
 * AICTE Post Graduate (PG) scholarship for GATE qualified students (#2329).
 *
 * Every rule below was read from an official AICTE document and points back at it. Anything that could not be read
 * from one is `null` and is shown as unknown. The newest guideline AICTE publishes is the 2023-24 one; the notifications
 * for 2025-26 and 2026-27 only give the yearly schedule and the procedure.
 *
 * The issue calls the scheme "GATE/GPAT". The 2026-27 and 2025-26 notifications name GATE or CEED scores and M.E, M.Tech
 * and M.Des programmes, and do not mention GPAT or pharmacy. The AICTE scheme and instruction pages still carry the
 * "GATE/GPAT" title. The record keeps that conflict visible instead of choosing a side.
 */
import { guideJourney, portalFallback, printableChecklist } from './aicteScholarshipJourneyCore.js';

const AICTE_PAGE = 'https://www.aicte.gov.in/schemes/students-development-schemes/PG-Scholarship-Scheme';
const AICTE_INSTRUCTIONS = 'https://www.aicte.gov.in/schemes/students-development-schemes/PG-Scholarship-Scheme/General-instruction';
const NOTIFICATION_2026_27 = 'https://aicte.gov.in/downloads/pg/Flag-A-Notification%202026-27.pdf';
const NOTIFICATION_2025_26 = 'https://www.aicte.gov.in/downloads/pg/Flag-A-PG_Notification%202025-26.pdf';
const GUIDELINE_2023_24 = 'https://www.aicte.gov.in/sites/default/files/stdc/PG%20scheme%20guidelines%20(2023-24).pdf';
const FAQ_2023_24 = 'https://www.aicte.gov.in/sites/default/files/stdc/FAQ%20PG%20scholarship%202023-24.pdf';

const answer = (v) => (v === true || v === false ? v : undefined);

export const AICTE_PG_SCHEME = Object.freeze({
  id: 'aicte-pg-scholarship',
  name: 'AICTE Post Graduate (PG) scholarship for GATE qualified students',
  version: 1,
  administeredBy: 'All India Council for Technical Education (AICTE), Student Development Cell. Paid by DBT through PFMS',
  portal: 'AICTE PG scholarship portal (pgscholarship.aicte.gov.in). This scheme is not on the National Scholarship Portal',
  applyOn: 'the AICTE PG scholarship portal (pgscholarship.aicte.gov.in)',
  decidedBy: 'AICTE',
  applyStep: 'Get your unique student ID from your institute, apply on the AICTE PG scholarship portal (pgscholarship.aicte.gov.in), then ask your institute to verify and approve the application.',
  renewStep: 'The notification describes no renewal application. After the award your institute marks and forwards your attendance every month.',
  status: 'Active. AICTE published a notification for A/Y 2026-27. The scheme is named "GATE/GPAT" on the AICTE pages, but the 2025-26 and 2026-27 notifications name GATE/CEED scores and M.E, M.Tech and M.Des programmes only.',
  lastVerifiedOn: '2026-12-05',
  guidelineVersion: '2023-24',
  guidelineIsCurrent: false,
  cycle: Object.freeze({
    label: 'A/Y 2026-27, from the AICTE notification (undated) read on 2026-12-05',
    opensOn: '2026-10-01',
    instituteStudentIdUntil: '2027-02-28',
    studentApplicationUntil: '2027-03-15',
    defectCorrectionUntil: null,
    instituteVerificationUntil: '2027-03-31',
    officerVerificationUntil: null,
  }),
  pastCycles: Object.freeze([
    Object.freeze({
      label: 'A/Y 2025-26, from the AICTE notification (undated) read on 2026-12-05',
      opensOn: '2025-09-01',
      instituteStudentIdUntil: '2025-12-10',
      studentApplicationUntil: '2025-12-15',
      defectCorrectionUntil: null,
      instituteVerificationUntil: '2025-12-31',
      officerVerificationUntil: null,
      source: NOTIFICATION_2025_26,
    }),
  ]),
  helpdesk: Object.freeze({
    schemeQueries: '011-29581119',
    technicalQueries: ['011-29581333', '011-29581338'],
    email: 'pgscholarship@aicte-india.org',
    source: AICTE_INSTRUCTIONS,
  }),
  grievance: Object.freeze({
    url: 'https://css.aicte-india.org/login',
    note: 'Linked as "Raise Grievance" from the AICTE scheme page. The page was not opened, and it is not on a gov.in domain, so check that the link still comes from the AICTE page.',
    readOn: null,
    source: AICTE_PAGE,
  }),
  sources: Object.freeze([
    { label: 'AICTE PG scholarship notification, A/Y 2026-27', url: NOTIFICATION_2026_27, readOn: '2026-12-05' },
    { label: 'AICTE PG scholarship notification, A/Y 2025-26', url: NOTIFICATION_2025_26, readOn: '2026-12-05' },
    { label: 'AICTE PG scholarship guidelines 2023-24 (the newest guideline on the AICTE page)', url: GUIDELINE_2023_24, readOn: '2026-12-05' },
    { label: 'AICTE PG scholarship FAQ 2023-24', url: FAQ_2023_24, readOn: '2026-12-05' },
    { label: 'AICTE PG scholarship scheme page', url: AICTE_PAGE, readOn: '2026-12-05' },
    { label: 'AICTE PG scholarship general instruction for students', url: AICTE_INSTRUCTIONS, readOn: '2026-12-05' },
    { label: 'AICTE PG scholarship student portal (pgscholarship.aicte.gov.in), linked from the notification', url: 'https://pgscholarship.aicte.gov.in/', readOn: null },
  ]),
  criteria: Object.freeze([
    {
      id: 'qualifying-score',
      label: 'Has a valid GATE or CEED score (the 2023-24 guideline and the 2026-27 notification). The AICTE instruction page also names a GPAT score for pharmacy',
      test: (p) => (p.qualifyingExam === 'gate' || p.qualifyingExam === 'ceed' ? true : p.qualifyingExam === 'none' ? false : undefined),
      source: `${GUIDELINE_2023_24} section 1.3 (i), and ${NOTIFICATION_2026_27}`,
      whenNotMet: 'The scheme needs a valid GATE or CEED score.',
      whenUnknown: 'Choose gate, ceed or none. A GPAT score is named only on the older AICTE instruction page and not in the 2025-26 or 2026-27 notification, so it cannot be confirmed; ask AICTE using the helpdesk on the instruction page.',
    },
    {
      id: 'score-valid-at-admission',
      label: 'The GATE or CEED score was valid when the student was admitted (admissions before or after the validity are not considered)',
      test: (p) => answer(p.scoreValidAtAdmission),
      source: `${GUIDELINE_2023_24} section 1.3 (i), and ${AICTE_INSTRUCTIONS}`,
      whenNotMet: 'An admission outside the validity of the score is not considered.',
      whenUnknown: 'Check the validity dates on the score card against the date of admission.',
    },
    {
      id: 'programme',
      label: 'Admitted to an AICTE approved M.E or M.Tech or M.Des programme',
      test: (p) => (p.programme === 'me-mtech' || p.programme === 'mdes' ? true : p.programme === 'other' ? false : undefined),
      source: `${NOTIFICATION_2026_27}, and ${GUIDELINE_2023_24} section 1.3 (iv)`,
      whenNotMet: 'Only the approved post-graduate programmes qualify.',
      whenUnknown: 'M.Arch is listed in the 2023-24 FAQ, pharmacy on the instruction page, and an integrated dual degree from the 9th semester in the 2023-24 guideline, but none of them is named in the 2026-27 notification, so they stay unknown. Ask AICTE before relying on them.',
    },
    {
      id: 'full-time',
      label: 'Admitted as a full-time student (part-time courses are not eligible)',
      test: (p) => answer(p.fullTime),
      source: `${GUIDELINE_2023_24} section 1.3 (ii), and ${AICTE_INSTRUCTIONS}`,
      whenNotMet: 'Part-time candidates are not eligible.',
      whenUnknown: 'Check that the course is full time.',
    },
    {
      id: 'approved-institute-and-intake',
      label: 'The institution and the programme are AICTE approved and the seat is within the approved intake (AICTE also covers 10% more EWS candidates above the intake)',
      test: (p) => {
        if (p.instituteAicteApproved === false) return false;
        if (p.instituteAicteApproved !== true) return undefined;
        if (p.withinApprovedIntake === true || p.ewsAboveIntake === true) return true;
        if (p.withinApprovedIntake === false && p.ewsAboveIntake === false) return false;
        return undefined;
      },
      source: `${GUIDELINE_2023_24} section 1.3 (iv) and (v), and ${NOTIFICATION_2026_27}`,
      whenNotMet: 'The number of scholarships is limited to the approved intake, plus 10% of EWS admissions above it.',
      whenUnknown: 'Ask the institute whether it is AICTE approved and whether your seat is within the approved intake.',
    },
    {
      id: 'first-year-2026-27',
      label: 'A first-year student admitted in 2026-27 (the notification invites 1st-year students of 2026-27 only)',
      test: (p) => answer(p.firstYearThisCycle),
      source: NOTIFICATION_2026_27,
      whenNotMet: 'The 2026-27 notification describes no application for other years. The 2023-24 guideline allows the final year of an integrated dual degree from the 9th semester; check with AICTE.',
      whenUnknown: 'Say whether this is your first year, admitted in 2026-27.',
    },
    {
      id: 'not-management-sponsored-or-foreign',
      label: 'Not a foreign student, a sponsored candidate or a candidate admitted through the management quota',
      test: (p) => (p.managementSponsoredOrForeign === true ? false : p.managementSponsoredOrForeign === false ? true : undefined),
      source: `${GUIDELINE_2023_24} section 1.5 (ii)`,
      whenNotMet: 'Foreign, sponsored and management-quota candidates are not eligible.',
      whenUnknown: 'Check how you were admitted.',
    },
    {
      id: 'no-earlier-pg-scholarship',
      label: 'Not a passed-out student taking a second admission on a re-qualified GATE or CEED score after receiving the scholarship from AICTE or another centrally funded institution such as the IITs and NITs',
      test: (p) => (p.availedPgScholarshipBefore === true ? false : p.availedPgScholarshipBefore === false ? true : undefined),
      source: `${GUIDELINE_2023_24} section 1.5 (v)`,
      whenNotMet: 'A second PG scholarship on a re-qualified score is not admissible.',
      whenUnknown: 'Say whether you have already received a PG scholarship.',
    },
  ]),
  documentRoutes: Object.freeze({
    default: [
      { id: 'score-card', label: 'Scanned copy of the GATE or CEED score card, uploaded on the AICTE portal', issuedBy: 'The examining body (GATE or CEED)', source: NOTIFICATION_2026_27 },
      { id: 'student-id', label: 'Student unique ID, created by the institute on the AICTE portal and handed to the student', issuedBy: 'Institute', source: NOTIFICATION_2026_27 },
      { id: 'bank-check', label: 'Check that your own general savings bank account is active and linked with Aadhaar. Joint, no-frills, Jan Dhan and limited accounts are not accepted. Enter bank details only on the AICTE portal', issuedBy: 'Bank', source: `${NOTIFICATION_2026_27}, and ${AICTE_INSTRUCTIONS}` },
      { id: 'aadhaar', label: 'Scanned Aadhaar card, uploaded on the AICTE portal only. The guide never asks for the number', issuedBy: 'UIDAI', source: NOTIFICATION_2026_27 },
      { id: 'category-certificate', label: 'Only if you claim a category: valid SC or ST, EWS, or OBC non-creamy layer certificate (EWS and OBC-NCL not older than one year). The instruction page also names a physically handicapped certificate. A certificate not in Hindi or English needs a verified translation, and copies are attested by the principal or a gazetted officer', issuedBy: 'Competent authority', source: `${NOTIFICATION_2026_27}, and ${AICTE_INSTRUCTIONS}` },
    ],
    renewal: [
      { id: 'monthly-attendance', label: 'No renewal application is described in the notification. After the award the institute marks and forwards your attendance every month (by the 15th for payment by the end of the month)', issuedBy: 'Institute', source: `${FAQ_2023_24} question 25` },
    ],
  }),
  warnings: Object.freeze([
    'Apply only on the AICTE PG scholarship portal and only in the notified window. Never pay an agent, share a password or an OTP, or use a look-alike website.',
    'The issue calls this scheme GATE/GPAT, but the 2025-26 and 2026-27 notifications name GATE or CEED scores and M.E, M.Tech and M.Des programmes only. Pharmacy, M.Arch and GPAT cannot be confirmed from the current notification, so check with AICTE before assuming they are covered.',
    'The newest guideline AICTE publishes is the 2023-24 one. The 2026-27 notification gives the schedule and the procedure. If the two differ, the notification and the portal decide.',
    'The scholarship is Rs. 12,400 a month, for 24 months or the length of the course, whichever is lower, and it cannot be extended. The amount can change by a Ministry of Education notification. This is scholarship money for the student; it is not a fee reimbursement, a fellowship or loan interest support.',
    'The scholarship is limited to the approved intake (plus 10% more EWS admissions), and it is granted monthly subject to satisfactory performance and the 8 to 10 hours a week of teaching and research work the institute assigns. Meeting the conditions does not guarantee a payment.',
    'Aadhaar is mandatory on the application, and payment is made only to an Aadhaar-active savings account in the student\'s own name. This guide never asks for the number or the account; enter them only on the official portal.',
    'The institute creates the student ID (last day 2027-02-28), the student applies (last day 2027-03-15) and the institute verifies (last day 2027-03-31). The institute must fill the personal details, the admission date and the course completion date correctly; no change to them is entertained after the application is submitted.',
    'Creamy-layer OBC candidates who qualified under the OBC category are not eligible, and a category or physically handicapped claim without an authentic certificate is not eligible.',
    'Any other financial assistance taken with the institute\'s permission pauses the scholarship for that period and the period is deducted from the 24 months. A student who leaves the course midway on or after 1 October 2020 loses the scholarship, and a claim made more than one year after the course ends is not entertained.',
    'Payment: once a bank beneficiary code is made before the 20th of a month, payment comes at the end of that month, otherwise at the end of the next month (2023-24 FAQ). If the portal is down, use the helpdesk on the AICTE instruction page and the grievance link on the AICTE scheme page.',
  ]),
  award(profile) {
    const months = Number.isInteger(profile.courseDurationMonths) && profile.courseDurationMonths > 0 ? profile.courseDurationMonths : null;
    const maxMonths = months === null ? null : Math.min(24, months);
    return {
      amountPerMonthRupees: 12400,
      maxMonths,
      maxMonthsRule: '24 months or the duration of the course, whichever is lower; not extendable',
      maxTotalRupees: maxMonths === null ? null : 12400 * maxMonths,
      kind: 'Monthly scholarship paid by DBT. Not a fee reimbursement, fellowship or loan interest support',
      note: 'Rs. 12,400 a month is the 2023-24 guideline figure; the 2026-27 notification does not state an amount. Leave: casual leave 15 days a year, medical leave up to 30 days a year and maternity or paternity leave as per Government of India norms, all approved by the institute. Payment starts from the date of commencement of classes or the date of admission, whichever is later.',
      source: `${GUIDELINE_2023_24} sections 1.1, 1.2 and 1.4, and ${AICTE_INSTRUCTIONS}`,
    };
  },
  history: Object.freeze([]),
});

export function guideAicteGatePg(profile, options) {
  return guideJourney(AICTE_PG_SCHEME, profile, options);
}

export { portalFallback, printableChecklist };

/**
 * PM-Vidyalaxmi education-loan application and interest-support guide (#2321).
 *
 * PM-Vidyalaxmi is an EDUCATION LOAN scheme with a credit guarantee for banks and an optional interest subvention.
 * It is not a scholarship. Every rule below was read from an official document and points back at it; anything that
 * could not be read from one is `null` and is shown as unknown. The scheme was approved by the Union Cabinet on
 * 6 November 2024 and the rules here come from the portal pages and the PIB documents listed in `sources`.
 */
import { guideJourney, portalFallback, printableChecklist, CYCLE_PHASES } from './aicteScholarshipJourneyCore.js';

const PORTAL = 'https://pmvidyalaxmi.co.in/';
const ABOUT = 'https://pmvidyalaxmi.co.in/AboutScheme.aspx';
const FAQ = 'https://pmvidyalaxmi.co.in/PublicFaq.aspx';
const MANUAL = 'https://pmvidyalaxmi.co.in/img/UserManual-Student.pdf';
const LEAFLET = 'https://pmvidyalaxmi.co.in/img/Scheme_Leaflet.pdf';
const PIB_BACKGROUNDER = 'https://static.pib.gov.in/WriteReadData/specificdocs/documents/2026/jul/doc2026729936401.pdf';
const PIB_CABINET = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2071131&reg=48&lang=2';
const PIB_LOK_SABHA = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2294003&reg=48&lang=2';
const GUIDELINES_PAGE = 'https://www.education.gov.in/en/pradhan-mantri-vidyalaxmi-pm-vidyalaxmi-scheme-guidelines';
const CSIS_PAGE = 'https://www.education.gov.in/scholarships-education-loan-4';

const answer = (v) => (v === true || v === false ? v : undefined);
const INCOME_BANDS = ['up-to-4.5-lakh', '4.5-to-8-lakh', 'above-8-lakh'];

/** The window days at or under which a window that is still open is shown as closing soon. */
export const CLOSING_SOON_DAYS = 14;

const DOC_FORMAT = 'PDF or JPEG, at most 200 KB each';
const docs = {
  class10: { id: 'class-10-marksheet', label: 'Class X marksheet', issuedBy: 'Board', source: `${FAQ} (documents to be uploaded)` },
  class12: { id: 'last-qualifying-marksheet', label: 'Class XII, last qualifying examination or diploma marksheet', issuedBy: 'Board or institution', source: `${FAQ} (documents to be uploaded)` },
  admission: { id: 'admission-proof', label: 'Proof of admission to the course (the allotment letter; quota and course on the form must match it)', issuedBy: 'Institute', source: `${FAQ} (documents to be uploaded); ${MANUAL} page 17` },
  expenses: { id: 'schedule-of-expenses', label: 'Schedule of expenses for the whole course as given by the institution', issuedBy: 'Institute', source: `${FAQ} (documents to be uploaded)` },
  income: { id: 'income-proof', label: 'Proof of income issued by a public authority or the college authority (Annexure-6 from the institute is accepted for the interest-subvention claim)', issuedBy: 'Public authority or institute', source: `${FAQ} (documents to be uploaded); ${MANUAL} page 25` },
  photos: { id: 'photographs', label: 'Photograph of the applicant and of the parent (upload on the official portal only)', issuedBy: null, source: `${FAQ} (documents to be uploaded)` },
  guarantorPhoto: { id: 'co-obligant-photo', label: 'Photograph of the co-obligant or guarantor, only if collateral security is given', issuedBy: null, source: `${FAQ} (documents to be uploaded)` },
};

export const PM_VIDYALAXMI_SCHEME = Object.freeze({
  id: 'pm-vidyalaxmi',
  name: 'PM-Vidyalaxmi education loan and interest support',
  kind: 'education-loan',
  version: 1,
  administeredBy: 'Department of Higher Education, Ministry of Education (portal built under the guidance of the Department of Financial Services, Ministry of Finance, and the Indian Banks Association; maintained by Canara Bank on behalf of the Department)',
  portal: 'PM-Vidyalaxmi portal (pmvidyalaxmi.co.in)',
  lastVerifiedOn: '2026-12-05',
  applyOn: 'the PM-Vidyalaxmi portal (pmvidyalaxmi.co.in)',
  decidedBy: 'the bank you apply to, which sanctions the loan, and the Department of Higher Education, Ministry of Education, for the interest subvention',
  applyStep: 'Apply for the education loan on the PM-Vidyalaxmi portal (pmvidyalaxmi.co.in); the bank you choose decides on the loan.',
  renewStep: 'Ask your loan-financing bank to submit the interest-subvention claim in the notified window; the portal does not release money.',
  status: Object.freeze({
    state: 'current',
    approvedOn: '2024-11-06',
    statement: 'A Central Sector scheme approved by the Union Cabinet on 6 November 2024. It is described as current in the Ministry of Education statement in the Lok Sabha reported by PIB on 3 August 2026.',
    outlay: 'Rs 3,600 crore from 2024-25 to 2030-31; 7 lakh fresh students are expected to get the interest subvention in that period',
    source: `${PIB_BACKGROUNDER} page 5; ${PIB_LOK_SABHA}`,
  }),
  guidelineVersion: 'PIB backgrounder of 29 July 2026, portal pages read on 2026-12-05',
  // The full scheme guidelines page on education.gov.in is rendered by script and its text could not be read.
  guidelineIsCurrent: true,
  /** The only dated window found on an official page: the interest-subvention claim window. There is no dated window for the loan application itself. */
  cycle: Object.freeze({
    label: 'Interest-subvention claim window for FY 2025-26 (claims are submitted by the loan-financing bank), from the notice on pmvidyalaxmi.co.in read on 2026-12-05',
    opensOn: '2026-09-01',
    studentApplicationUntil: '2026-12-31',
    defectCorrectionUntil: null,
    instituteVerificationUntil: null,
    officerVerificationUntil: null,
  }),
  /** What the claim-window notice does not say. Kept outside `cycle`, which the shared core allows to hold dates only. */
  claimWindowNotice: Object.freeze({ publishedOn: null, coversLoanYears: null, extensionsAnnounced: false }),
  sources: Object.freeze([
    { label: 'PM-Vidyalaxmi portal home page and claim-window notice', url: PORTAL, readOn: '2026-12-05' },
    { label: 'About the scheme (portal)', url: ABOUT, readOn: '2026-12-05' },
    { label: 'Frequently asked questions (portal)', url: FAQ, readOn: '2026-12-05' },
    { label: 'Student user manual (portal; undated, written when the portal had 967 listed institutes, so the screens may have changed)', url: MANUAL, readOn: '2026-12-05' },
    { label: 'PIB backgrounder "PM Vidyalaxmi Scheme: Promoting Educational Inclusion in India", 29 July 2026', url: PIB_BACKGROUNDER, readOn: '2026-12-05' },
    { label: 'PIB: Cabinet approval, 6 November 2024', url: PIB_CABINET, readOn: '2026-12-05' },
    { label: 'PIB: Lok Sabha reply, 3 August 2026', url: PIB_LOK_SABHA, readOn: '2026-12-05' },
    { label: 'Scheme leaflet in 11 languages (image-only PDF; text not read)', url: LEAFLET, readOn: null },
    { label: 'Scheme guidelines page on education.gov.in (page text not available to read)', url: GUIDELINES_PAGE, readOn: null },
    { label: 'Interest-subvention eligibility page on education.gov.in (page text not available to read)', url: CSIS_PAGE, readOn: null },
  ]),
  /** What each kind of help is, so a loan, a guarantee, an interest subvention and a scholarship are never confused. */
  kinds: Object.freeze([
    { id: 'loan', name: 'Education loan', repayable: true, meaning: 'Money lent by a bank. It has to be repaid with interest, up to 15 years after the moratorium (course period plus one year).', source: `${PIB_BACKGROUNDER} page 4` },
    { id: 'credit-guarantee', name: 'Credit guarantee', repayable: null, meaning: 'The Government of India guarantees 75% of the outstanding default on loans up to Rs 7.5 lakh. It protects the bank; it is not money paid to the student.', source: `${PIB_BACKGROUNDER} page 4` },
    { id: 'interest-subvention', name: 'Interest subvention (interest support)', repayable: false, meaning: 'The Government pays part or all of the interest during the moratorium. It does not pay the loan principal and does not reduce it.', source: `${PIB_BACKGROUNDER} page 4` },
    { id: 'scholarship', name: 'Scholarship', repayable: false, meaning: 'A grant from a separate scheme with its own rules. PM-Vidyalaxmi is not a scholarship, and a student who receives another Central or State scholarship, another interest-subvention scheme or fee reimbursement is not eligible for the interest subvention.', source: `${PIB_BACKGROUNDER} page 4` },
  ]),
  /** Related schemes and what the official pages say happened to them. */
  relatedSchemes: Object.freeze([
    { id: 'pm-usp-csis', name: 'PM-USP Central Sector Interest Subsidy Scheme (CSIS)', relation: 'continues; not merged', statement: 'PM-Vidyalaxmi "supplements the PM-USP CSIS". "Existing PM-USP CSIS is being administered through the PM-Vidyalaxmi portal and PM-Vidyalaxmi Digital Rupee Wallet."', source: PIB_BACKGROUNDER },
    { id: 'cgfsel', name: 'Credit Guarantee Fund Scheme for Education Loans (PM-USP CGFSEL)', relation: 'continues', statement: 'Credit guarantee is provided for education loans sanctioned up to Rs 7.5 lakh; the guarantee cover is up to 75% of outstanding default.', source: PIB_LOK_SABHA },
    { id: 'cgfssd', name: 'Credit Guarantee Fund Scheme for Skill Development (skill loan)', relation: 'moved', statement: 'Skill loan "has been migrated to JanSamarth Portal. Applicants to proceed to JanSamarth Portal to apply for Skill Loan."', source: PORTAL },
  ]),
  supersededRules: Object.freeze([]),
  criteria: Object.freeze([
    {
      id: 'merit-admission',
      label: 'Admission is on merit (a recognised entrance examination or the merit quota). Management quota, NRI quota and similar admissions are not covered',
      test: (p) => (p.admissionQuota === 'merit' ? true : p.admissionQuota === 'management' || p.admissionQuota === 'nri' || p.admissionQuota === 'other' ? false : undefined),
      source: `${PIB_BACKGROUNDER} page 2; ${MANUAL} page 17; ${FAQ}`,
      whenNotMet: 'The scheme says management quota, NRI quota and similar admissions do not get this benefit. The portal shows a notice of non-eligibility when a quota other than merit is chosen. A bank may still offer an ordinary education loan.',
      whenUnknown: 'Choose the quota exactly as written in the allotment letter from the institute.',
    },
    {
      id: 'listed-institute',
      label: 'The institute is on the PM-Vidyalaxmi list of eligible Quality Higher Educational Institutions (QHEIs)',
      test: (p) => answer(p.instituteListed),
      source: `${PIB_BACKGROUNDER} page 6; ${PORTAL}`,
      whenNotMet: 'The special loan is for the listed institutes. For another institute the portal asks for collateral or security details if the loan is above Rs 7.5 lakh, and the bank decides under its own scheme.',
      whenUnknown: 'Search the list on the portal home page by the AISHE code. The list is updated every year from the latest NIRF ranking.',
    },
    {
      id: 'course-in-india',
      label: 'Studying a degree or diploma programme at an institute in India. Foreign institutes, foreign campuses of Indian institutes and Indian campuses of foreign institutes are not covered',
      test: (p) => (p.studyInIndia === false || p.courseLevel === 'other' ? false : p.studyInIndia === true && (p.courseLevel === 'degree' || p.courseLevel === 'diploma') ? true : undefined),
      source: `${PIB_BACKGROUNDER} pages 4 and 6`,
      whenNotMet: 'The scheme covers degree and diploma programmes in India only.',
      whenUnknown: 'Say whether the course is a degree or a diploma at an institute in India.',
    },
    {
      id: 'first-use',
      label: 'Interest subvention and credit guarantee have not been used before for an undergraduate, postgraduate or integrated course',
      test: (p) => (p.benefitUsedBefore === true ? false : p.benefitUsedBefore === false ? true : undefined),
      source: `${PIB_BACKGROUNDER} pages 5 and 6`,
      whenNotMet: 'These benefits can be used only once for an undergraduate, postgraduate or integrated course.',
      whenUnknown: 'Say whether these benefits were used for an earlier course.',
    },
  ]),
  documentRoutes: Object.freeze({
    default: [docs.class10, docs.class12, docs.admission, docs.expenses, docs.income, docs.photos],
    'collateral-required': [docs.class10, docs.class12, docs.admission, docs.expenses, docs.income, docs.photos, docs.guarantorPhoto],
    /** A later-year interest-subvention claim. The pages read do not say whether the income proof must be uploaded again every year. */
    renewal: [docs.income],
  }),
  /** Steps in the order the portal shows them. */
  journey: Object.freeze([
    { id: 'register', label: 'Sign up on the portal with a mobile number and email, verified by an OTP sent to each', source: `${FAQ}; ${MANUAL} page 7` },
    { id: 'apply', label: 'Fill the common (two-page) education-loan application, upload the documents, choose up to three banks and submit. Only one application can be active at a time', source: `${FAQ}; ${MANUAL} pages 10 to 23` },
    { id: 'track', label: 'Track the application. Statuses shown: Submitted, In process, PF-Eligible, Reqinfo, Sanctioned, Disbursed, Rejected, Closed', source: `${FAQ}` },
    { id: 'sanction', label: 'The bank checks the documents and decides. After sanction the money goes straight to the institution. The portal does not release funds', source: `${FAQ}` },
    { id: 'opt-subvention', label: 'After the loan is sanctioned and disbursed, apply for interest subvention on the portal (opt in) and upload the income proof', source: `${MANUAL} pages 24 and 25; ${FAQ}` },
    { id: 'claim', label: 'The financing bank submits the claim in the notified window. The subsidy goes to the student\'s PM Vidyalaxmi Digital Rupee wallet and then to the loan account', source: `${PORTAL}; ${PIB_BACKGROUNDER} page 7` },
    { id: 'grievance', label: 'Raise a grievance on the portal under "Initiate Grievance", choosing the application, type and bank; the reply can be seen on the portal and re-raised if unresolved', source: `${MANUAL} page 25` },
  ]),
  loanStatuses: Object.freeze({
    Submitted: 'The application can still be withdrawn from "Track Loan Application".',
    Rejected: 'Contact the bank for clarification.',
    Closed: null,
    Disbursed: null,
    'In process': null,
    'PF-Eligible': null,
    Reqinfo: null,
    Sanctioned: null,
  }),
  recordChecks: Object.freeze([
    { label: 'Pick the school or college from the portal search, which is based on UDISE (schools) and AISHE (higher education) data of the Ministry of Education', source: FAQ },
    { label: 'Choose the quota and the course exactly as in the institute allotment letter. A wrong choice can make the bank reject the application and can affect the interest-subvention eligibility', source: `${MANUAL} pages 17 and 20` },
    { label: 'If the course name is not in the portal list, write to the portal support email shown on the portal', source: `${MANUAL} page 20` },
    { label: 'The name and date of birth entered must match exactly the PAN details the portal asks for. This guide never asks for them', source: `${MANUAL} page 16` },
  ]),
  commonRejectionReasons: Object.freeze([
    'Details such as the quota or the course that do not match the allotment letter; the manual says the bank may reject the application.',
    'A quota other than merit; the portal warns that the PM-Vidyalaxmi scheme and the CSIS interest subsidy do not apply.',
    'A bank refusal. The pages read give no list of the bank\'s own reasons; the student is told to ask the bank.',
  ]),
  helpdesk: Object.freeze({
    tollFree: '1800 1031',
    email: 'support@pmvidyalaxmi.co.in',
    postalAddress: 'PM-Vidyalaxmi Portal Section, Canara Bank, Head Office (Annex), Ground Floor, Scope Minar, Near Nirman Vihar Metro Station, Laxmi Nagar, New Delhi 110092',
    source: PORTAL,
  }),
  warnings: Object.freeze([
    'This is an education LOAN. It has to be repaid. The interest subvention only covers interest during the moratorium (course period plus one year); it does not pay the loan.',
    'Apply only on pmvidyalaxmi.co.in. The portal does not release money and never asks for a fee; do not pay an agent and never share a password or an OTP. Official help: toll free 1800 1031 or the support email on the portal.',
    'Aadhaar is mandatory for the PM-Vidyalaxmi benefits (loan, interest subvention and credit guarantee) and for the interest subsidy. This guide never asks for it; enter it only on the official portal.',
    'The 3% interest subvention is limited to one lakh students a year. If more fresh applicants apply, the order of preference is: a government institute, then technical or professional courses, then Class XII from a government school, then Class X from a government school, then Class XII from a rural school, then girl students. Meeting the income limit does not guarantee it.',
    'The interest subvention is paid on the disbursed principal up to Rs 10 lakh only. The credit guarantee is for loans up to Rs 7.5 lakh. There is no cut-off on the loan amount itself; it depends on the fees and related costs.',
    'From the second year the student must keep a satisfactory academic record, must not leave the course midway or be expelled, and must not receive another Central or State scholarship, another interest-subvention scheme or fee reimbursement.',
    'The official pages say "up to Rs 8 lakh" for the 3% subvention income limit and, in one sentence, "less than Rs 8,00,000". If family income is exactly Rs 8 lakh, ask the bank or the portal helpdesk.',
    'The claim window on the portal is named "FY 2025-26" and its notice shows no publication date. It does not say which loan years it covers. Ask the loan-financing bank which window applies to your loan; no extension is announced on the pages read.',
    'The interest rate is capped at the bank\'s Externally Benchmarked Lending Rate plus 0.5%; each bank sets its own rate, so check the bank\'s page.',
    'The scheme guidelines page on education.gov.in and the leaflet could not be read, so the rules here come from the portal pages and PIB documents only.',
  ]),
  award(profile) {
    const income = INCOME_BANDS.includes(profile.familyIncomeBand) ? profile.familyIncomeBand : null;
    const noOther = answer(profile.noOtherScholarshipOrSubvention);
    const withinThree = income === 'up-to-4.5-lakh' || income === '4.5-to-8-lakh';
    let subvention3 = 'unknown';
    if (income === 'above-8-lakh' || noOther === false) subvention3 = 'not_met';
    else if (withinThree && noOther === true) subvention3 = 'possible';
    return {
      loan: {
        kind: 'education-loan',
        repayable: true,
        collateralFree: true,
        interestRateCap: 'The bank\'s Externally Benchmarked Lending Rate plus 0.5%',
        repaymentYearsAfterMoratorium: 15,
        moratorium: 'Course period plus one year',
        source: `${PIB_BACKGROUNDER} page 4`,
      },
      creditGuarantee: { forLoansUpToRupees: 750000, coverPercent: 75, paidTo: 'the bank, not the student', source: `${PIB_BACKGROUNDER} page 4` },
      interestSubvention3Percent: {
        status: subvention3,
        familyIncomeUpToRupees: 800000,
        loanPrincipalUpToRupees: 1000000,
        period: 'The moratorium (course period plus one year)',
        slotsPerYear: 100000,
        guaranteed: false,
        source: `${PIB_BACKGROUNDER} page 4`,
      },
      fullInterestSubventionForCsis: {
        note: 'For family income up to Rs 4.5 lakh and technical or professional courses, the full interest during the moratorium may be paid under PM-USP CSIS, a separate scheme. The portal shows which interest-subvention scheme applies after the application is filled.',
        status: income === 'up-to-4.5-lakh' ? 'ask-portal' : income ? 'not_met' : 'unknown',
        source: `${PIB_BACKGROUNDER} pages 4 and 5; ${MANUAL} page 22`,
      },
      amountPaidToStudent: null,
    };
  },
  history: Object.freeze([]),
});

function steps(scheme, journey, application) {
  const out = [];
  const { phase, nextDate, daysLeft } = journey.cycle;
  if (journey.overall === 'blocked') out.push('One loan condition is not met. Check it on the portal before you apply; a bank may still offer an ordinary education loan.');
  out.push('Apply for the loan on pmvidyalaxmi.co.in. No application deadline is published on the pages read.');
  if (phase === CYCLE_PHASES.NOT_YET_OPEN) out.push(`The interest-subvention claim window opens on ${nextDate}. Opt for interest subvention on the portal after the loan is sanctioned and disbursed.`);
  else if (phase === CYCLE_PHASES.STUDENT_APPLICATION_OPEN) out.push(`The interest-subvention claim window is open until ${nextDate} (end of day, India time). Ask your loan-financing bank to submit the claim, and check you opted for interest subvention on the portal.${daysLeft <= CLOSING_SOON_DAYS ? ' It is closing soon.' : ''}`);
  else if (phase === CYCLE_PHASES.CLOSED) out.push('The notified claim window has closed and no new one is announced on the pages read. Ask the bank and watch the portal notice.');
  const missing = journey.documents.filter((d) => !d.ready);
  if (missing.length) out.push(`Get ${missing.length} document${missing.length === 1 ? '' : 's'} ready (${DOC_FORMAT}): ${missing.map((d) => d.label).join('; ')}.`);
  if (application?.stage === 'grievance') out.push('Use "Initiate Grievance" on the portal, and the helpdesk if it is not resolved.');
  return out;
}

export function guidePmVidyalaxmi(profile, options = {}) {
  const journey = guideJourney(PM_VIDYALAXMI_SCHEME, profile, options);
  const days = journey.cycle.daysLeft;
  return {
    ...journey,
    kind: PM_VIDYALAXMI_SCHEME.kind,
    nextSteps: steps(PM_VIDYALAXMI_SCHEME, journey, options.application),
    closingSoon: journey.cycle.phase === CYCLE_PHASES.STUDENT_APPLICATION_OPEN && days !== null && days <= CLOSING_SOON_DAYS,
    claimWindowOnly: true,
    kinds: PM_VIDYALAXMI_SCHEME.kinds,
    journey: PM_VIDYALAXMI_SCHEME.journey,
    recordChecks: PM_VIDYALAXMI_SCHEME.recordChecks,
    rejectionReasons: PM_VIDYALAXMI_SCHEME.commonRejectionReasons,
    helpdesk: PM_VIDYALAXMI_SCHEME.helpdesk,
    status: PM_VIDYALAXMI_SCHEME.status,
    relatedSchemes: PM_VIDYALAXMI_SCHEME.relatedSchemes,
  };
}

/** What the student can do next for a status shown under "Track Loan Application". */
export function loanStatusAdvice(status) {
  const known = Object.prototype.hasOwnProperty.call(PM_VIDYALAXMI_SCHEME.loanStatuses, status);
  if (!known) return { known: false, advice: 'This status is not listed in the portal FAQ. Ask the bank or the helpdesk.' };
  return { known: true, advice: PM_VIDYALAXMI_SCHEME.loanStatuses[status] ?? 'The portal FAQ lists this status but does not explain it. Ask the bank.' };
}

export { portalFallback, printableChecklist };

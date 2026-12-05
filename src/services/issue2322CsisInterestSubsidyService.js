/**
 * Central Sector Interest Subsidy (PM-USP CSIS) guide for students with an education loan (#2322).
 *
 * CSIS is INTEREST SUPPORT on an education loan. It is not a loan and not a scholarship: the Government pays the interest
 * during the moratorium on behalf of an eligible student, and the student still repays the loan principal.
 * Every rule below was read from an official document and points back at it; anything that could not be read from one is
 * `null` and shown as unknown. The scheme's own portal (vidyalakshmi.co.in) could not be opened, and the Ministry of
 * Education scheme page is rendered by script, so the rules come from the PIB documents and the PM-Vidyalaxmi portal pages.
 */
import { guideJourney, portalFallback, printableChecklist, CYCLE_PHASES } from './aicteScholarshipJourneyCore.js';

const PORTAL = 'https://pmvidyalaxmi.co.in/';
const FAQ = 'https://pmvidyalaxmi.co.in/PublicFaq.aspx';
const MANUAL = 'https://pmvidyalaxmi.co.in/img/UserManual-Student.pdf';
const PIB_BACKGROUNDER = 'https://static.pib.gov.in/WriteReadData/specificdocs/documents/2026/jul/doc2026729936401.pdf';
const PIB_CABINET = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2071131&reg=48&lang=2';
const PIB_LOK_SABHA = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2294003&reg=48&lang=2';
const PIB_2018 = 'https://www.pib.gov.in/Pressreleaseshare.aspx?PRID=1541354';
const CSIS_PAGE = 'https://www.education.gov.in/scholarships-education-loan-4';
const VIDYALAKSHMI = 'https://www.vidyalakshmi.co.in/';

const answer = (v) => (v === true || v === false ? v : undefined);
const ACCREDITED = ['naac-institute', 'nba-programme', 'ini-or-cftf', 'regulator-approved'];

/** The window days at or under which a window that is still open is shown as closing soon. */
export const CLOSING_SOON_DAYS = 14;

const INCOME_PROOF = {
  id: 'income-proof',
  label: 'Income certificate issued by a public authority, or Annexure-6 from the institute, uploaded when claiming interest subvention on the portal',
  issuedBy: 'Public authority or institute',
  source: `${MANUAL} page 25`,
};
const OTHER_UNLISTED = {
  id: 'other-documents-unlisted',
  label: 'The pages read name no other document for the interest-subsidy claim. The bank may ask for loan and course papers; follow the bank and the portal',
  issuedBy: null,
  source: `${FAQ} (How to claim interest subvention of education loan?)`,
};

export const CSIS_SCHEME = Object.freeze({
  id: 'pm-usp-csis',
  name: 'PM-USP Central Sector Interest Subsidy (CSIS) on education loans',
  kind: 'interest-support',
  version: 1,
  administeredBy: 'Department of Higher Education, Ministry of Education (claims are administered through the PM-Vidyalaxmi portal; the financing bank submits them)',
  portal: 'PM-Vidyalaxmi portal (pmvidyalaxmi.co.in) and the CSIS portal named in its notice',
  lastVerifiedOn: '2026-12-05',
  applyOn: 'the PM-Vidyalaxmi portal (pmvidyalaxmi.co.in), through your loan-financing bank',
  decidedBy: 'your loan-financing bank and the Department of Higher Education, Ministry of Education',
  applyStep: 'Opt for interest subvention on the PM-Vidyalaxmi portal after the loan is disbursed; your loan-financing bank submits the claim on the CSIS portal.',
  renewStep: 'Ask your loan-financing bank to submit the interest-subsidy claim in the notified window.',
  status: Object.freeze({
    state: 'current',
    mergedIntoPmVidyalaxmi: false,
    statement: 'The Department of Higher Education "is implementing the PM-USP Central Sector Interest Subsidy Scheme" (Lok Sabha reply reported by PIB on 3 August 2026). PM-Vidyalaxmi "supplements the PM-USP CSIS", and "Existing PM-USP CSIS is being administered through the PM-Vidyalaxmi portal and PM-Vidyalaxmi Digital Rupee Wallet" (PIB backgrounder, 29 July 2026). The pages read do not say it was merged, paused or discontinued.',
    source: `${PIB_LOK_SABHA}; ${PIB_BACKGROUNDER} pages 4 and 8`,
  }),
  guidelineVersion: 'PIB documents of 6 November 2024, 29 July 2026 and 3 August 2026; portal pages read on 2026-12-05',
  // The scheme guideline document itself could not be read, only the PIB documents and portal pages that describe it.
  guidelineIsCurrent: true,
  /** The only dated window found on an official page. The student does not apply for the subsidy in a window of their own; the bank submits the claim. */
  cycle: Object.freeze({
    label: 'Interest-subvention claim window for FY 2025-26 for PM-USP CSIS and PM-Vidyalaxmi (claims submitted by the loan-financing bank on the CSIS portal), from the notice on pmvidyalaxmi.co.in read on 2026-12-05',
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
    { label: 'PM-Vidyalaxmi portal FAQs (how to claim interest subvention; Aadhaar)', url: FAQ, readOn: '2026-12-05' },
    { label: 'Student user manual (undated; interest-subvention and quota screens)', url: MANUAL, readOn: '2026-12-05' },
    { label: 'PIB backgrounder "PM Vidyalaxmi Scheme: Promoting Educational Inclusion in India", 29 July 2026', url: PIB_BACKGROUNDER, readOn: '2026-12-05' },
    { label: 'PIB: Cabinet approval of PM-Vidyalaxmi, 6 November 2024 (describes CSIS)', url: PIB_CABINET, readOn: '2026-12-05' },
    { label: 'PIB: Lok Sabha reply, 3 August 2026', url: PIB_LOK_SABHA, readOn: '2026-12-05' },
    { label: 'PIB: "Evaluation of Central Sector Interest Subsidy", 2 August 2018 (history only)', url: PIB_2018, readOn: '2026-12-05' },
    { label: 'Ministry of Education page on education-loan interest subvention (page text not available to read)', url: CSIS_PAGE, readOn: null },
    { label: 'Vidyalakshmi portal (could not be opened on 2026-12-05)', url: VIDYALAKSHMI, readOn: null },
  ]),
  kinds: Object.freeze([
    { id: 'loan', name: 'Education loan', repayable: true, meaning: 'The loan is taken from a bank and repaid by the student. CSIS does not give the loan and does not reduce the principal.', source: `${PIB_BACKGROUNDER} page 4` },
    { id: 'interest-subsidy', name: 'Interest subsidy (CSIS)', repayable: false, meaning: 'The Government pays the interest during the moratorium (course period plus one year) on the loan principal up to Rs 10 lakh, for eligible students. It is paid to the student\'s PM Vidyalaxmi Digital Rupee wallet and then to the education loan account.', source: `${PIB_BACKGROUNDER} pages 4 and 7` },
    { id: 'scholarship', name: 'Scholarship', repayable: false, meaning: 'A grant from a separate scheme. A student who receives another Central or State scholarship, another interest-subvention scheme or fee reimbursement is not eligible for the interest subvention under CSIS.', source: `${PIB_BACKGROUNDER} page 4` },
  ]),
  /** Rules that older official papers state differently, kept apart so a past rule is never shown as the current one. */
  supersededRules: Object.freeze([
    { rule: 'Interest subsidy on an education loan up to Rs 7.5 lakh', statedIn: PIB_2018, statedOn: '2018-08-02', now: 'Later official papers state loans up to Rs 10 lakh (6 November 2024, 29 July 2026, 3 August 2026). Use the later figure.' },
  ]),
  relatedSchemes: Object.freeze([
    { id: 'pm-vidyalaxmi', name: 'PM-Vidyalaxmi (education loan with 3% interest subvention for family income up to Rs 8 lakh)', relation: 'separate scheme that supplements CSIS', statement: 'PM-Vidyalaxmi interest subvention covers all degree and diploma courses at listed institutes and is limited to one lakh students a year; CSIS has no limit on beneficiaries.', source: PIB_BACKGROUNDER },
    { id: 'cgfsel', name: 'Credit Guarantee Fund Scheme for Education Loans', relation: 'the other component of PM-USP', statement: 'A guarantee for the bank on loans up to Rs 7.5 lakh; it is not money to the student.', source: PIB_LOK_SABHA },
  ]),
  criteria: Object.freeze([
    {
      id: 'loan-disbursed',
      label: 'The education loan has been sanctioned and disbursed by the bank (the claim is made only after that)',
      test: (p) => answer(p.loanSanctionedAndDisbursed),
      source: `${MANUAL} page 24; ${FAQ}`,
      whenNotMet: 'The interest subvention can be claimed only after the bank has sanctioned and disbursed the loan.',
      whenUnknown: 'Check the loan status with the bank. On the PM-Vidyalaxmi portal the statuses are shown under "Track Loan Application".',
    },
    {
      id: 'family-income',
      label: 'Annual gross parental or family income is up to Rs 4.5 lakh',
      test: (p) => (p.familyIncomeBand === 'up-to-4.5-lakh' ? true : p.familyIncomeBand === '4.5-to-8-lakh' || p.familyIncomeBand === 'above-8-lakh' ? false : undefined),
      source: `${PIB_BACKGROUNDER} pages 4 and 8; ${PIB_LOK_SABHA}`,
      whenNotMet: 'CSIS is for family income up to Rs 4.5 lakh. For income up to Rs 8 lakh the 3% subvention under PM-Vidyalaxmi may apply instead; see the PM-Vidyalaxmi guide.',
      whenUnknown: 'The income certificate decides this; check the figure on it. The official pages use the family income, not an EWS certificate.',
    },
    {
      id: 'technical-professional-course',
      label: 'The course is a technical or professional course in India',
      test: (p) => (p.studyInIndia === false || p.courseKind === 'other' ? false : p.studyInIndia === true && p.courseKind === 'technical-professional' ? true : undefined),
      source: `${PIB_BACKGROUNDER} pages 4 and 8`,
      whenNotMet: 'CSIS covers technical and professional courses in India only.',
      whenUnknown: 'Say whether the course is a technical or professional course at an institute in India.',
    },
    {
      id: 'accredited-institute',
      label: 'The institute is NAAC accredited, or the programme is NBA accredited, or it is an Institution of National Importance or a Centrally Funded Technical Institution, or (for programmes outside NAAC and NBA) it is approved by its regulatory body such as the Medical, Nursing, Bar, Pharmacy or Dental council',
      test: (p) => (ACCREDITED.includes(p.instituteAccreditation) ? true : p.instituteAccreditation === 'none' ? false : undefined),
      source: `${PIB_BACKGROUNDER} pages 4 and 5; ${PIB_LOK_SABHA}; ${PIB_2018}`,
      whenNotMet: 'The subsidy is for approved institutes and accredited programmes only.',
      whenUnknown: 'Ask the institute for its NAAC or NBA status or its regulatory approval.',
    },
    {
      id: 'merit-admission',
      label: 'The admission quota is merit. Management and NRI quota are not covered',
      test: (p) => (p.admissionQuota === 'merit' ? true : p.admissionQuota === 'management' || p.admissionQuota === 'nri' || p.admissionQuota === 'other' ? false : undefined),
      source: `${MANUAL} page 17; ${PIB_BACKGROUNDER} page 2`,
      whenNotMet: 'The portal warns that a quota other than merit is not eligible for PM-Vidyalaxmi or the PM-USP CSIS subsidy.',
      whenUnknown: 'Use the quota written in the allotment letter from the institute.',
    },
    {
      id: 'no-other-help',
      label: 'The student does not receive any other Central or State scholarship, any other interest-subvention scheme or fee reimbursement',
      test: (p) => answer(p.noOtherScholarshipOrSubvention),
      source: `${PIB_BACKGROUNDER} page 4`,
      whenNotMet: 'The official paper says a student availing another scholarship, interest-subvention scheme or fee reimbursement is not eligible for the benefit under CSIS or PM-Vidyalaxmi. Ask the bank or the portal helpdesk how it applies to you.',
      whenUnknown: 'Check whether any scholarship, other interest subsidy or fee reimbursement is received.',
    },
  ]),
  documentRoutes: Object.freeze({
    default: [INCOME_PROOF, OTHER_UNLISTED],
    /** A later-year claim. The pages read do not say whether the income proof has to be uploaded again each year. */
    renewal: [INCOME_PROOF],
  }),
  journey: Object.freeze([
    { id: 'loan', label: 'Take the education loan from a bank. A loan applied for through the PM-Vidyalaxmi portal is tracked there; for a loan taken outside it the pages read do not describe a route, so ask the bank', source: `${FAQ}; ${PIB_BACKGROUNDER} page 7` },
    { id: 'opt-in', label: 'After the loan is sanctioned and disbursed, opt for interest subvention on the PM-Vidyalaxmi portal and upload the income certificate or Annexure-6', source: `${MANUAL} pages 24 and 25; ${PORTAL}` },
    { id: 'claim', label: 'The loan-financing bank submits the eligible claim on the CSIS portal within the notified window', source: PORTAL },
    { id: 'credit', label: 'The subsidy is credited to the PM Vidyalaxmi Digital Rupee wallet and then moved to the education loan account', source: `${PIB_BACKGROUNDER} page 7` },
    { id: 'grievance', label: 'Raise a grievance on the portal under "Initiate Grievance"; the reply can be seen there and re-raised if unresolved', source: `${MANUAL} page 25` },
  ]),
  recordChecks: Object.freeze([
    { label: 'Choose the quota and the course exactly as in the institute allotment letter; a wrong choice may affect the interest-subvention eligibility', source: `${MANUAL} pages 17 and 20` },
    { label: 'Pick the college from the portal search, which uses AISHE data of the Ministry of Education', source: FAQ },
    { label: 'If the course name is missing from the portal list, write to the portal support email shown on the portal', source: `${MANUAL} page 20` },
  ]),
  commonRejectionReasons: Object.freeze([
    'A quota other than merit; the portal warns that the PM-USP CSIS subsidy does not apply.',
    'A wrong quota or course chosen on the application; the manual says it may affect eligibility for the interest subvention.',
    'Another scholarship, interest-subvention scheme or fee reimbursement received; the official paper makes the student ineligible.',
    'A claim not submitted by the bank inside the window. The pages read give no further list of rejection reasons.',
  ]),
  helpdesk: Object.freeze({
    tollFree: '1800 1031',
    email: 'support@pmvidyalaxmi.co.in',
    source: PORTAL,
  }),
  warnings: Object.freeze([
    'CSIS is interest support on a loan. You still repay the loan principal; CSIS pays interest during the moratorium (course period plus one year) on the principal up to Rs 10 lakh. For a larger loan, interest is supported on Rs 10 lakh only.',
    'The official pages state the condition as annual family income up to Rs 4.5 lakh, not an EWS certificate. The guide asks about the income band only.',
    'Aadhaar is mandatory to get the interest subsidy under PM-USP. This guide never asks for it; enter it only on the official portal.',
    'The student does not submit the claim alone: "approach your loan financing bank/branch" and make sure you opted for interest subvention on the PM-Vidyalaxmi portal and that the bank submits the claim inside the window.',
    'The claim window is named "FY 2025-26" on the notice, which shows no publication date and does not say which loan years it covers. Ask the bank which window applies to your loan. No extension is announced on the pages read.',
    'Apply and claim only through the bank and the official portal. The portal does not release money; do not pay an agent or share a password or an OTP. Official help: toll free 1800 1031 or the support email on the portal.',
    'The CSIS portal (vidyalakshmi.co.in) and the Ministry of Education page for this scheme could not be read, so details such as extra claim documents are not listed here.',
    'There is no limit on the number of CSIS beneficiaries, unlike the 3% PM-Vidyalaxmi subvention, but whether the conditions are met is decided by the bank and the portal, not by this guide.',
  ]),
  award(profile) {
    const income = profile.familyIncomeBand;
    return {
      kind: 'interest-subsidy',
      repayable: false,
      coversInterestOnly: true,
      interestSupported: 'Full (100%) interest during the moratorium',
      moratorium: 'Course period plus one year',
      loanPrincipalUpToRupees: 1000000,
      familyIncomeUpToRupees: 450000,
      beneficiaryLimit: 'none stated',
      paidTo: 'The student\'s PM Vidyalaxmi Digital Rupee wallet, then the education loan account',
      amountToStudent: null,
      note: income === '4.5-to-8-lakh' ? 'For this income band the 3% interest subvention under PM-Vidyalaxmi may apply instead; it is a separate scheme.' : null,
      source: `${PIB_BACKGROUNDER} pages 4, 5, 7 and 8`,
    };
  },
  history: Object.freeze([]),
});

function steps(journey, application) {
  const out = [];
  const { phase, nextDate, daysLeft } = journey.cycle;
  if (journey.overall === 'blocked') out.push('One condition is not met. Check it with the bank or the portal helpdesk before you rely on the subsidy.');
  if (phase === CYCLE_PHASES.NOT_YET_OPEN) out.push(`The interest-subvention claim window opens on ${nextDate}. Once the loan is sanctioned and disbursed, opt for interest subvention on the portal.`);
  else if (phase === CYCLE_PHASES.STUDENT_APPLICATION_OPEN) out.push(`The claim window is open until ${nextDate} (end of day, India time). Ask your loan-financing bank to submit the claim, and check you opted for interest subvention on the portal.${daysLeft <= CLOSING_SOON_DAYS ? ' It is closing soon.' : ''}`);
  else if (phase === CYCLE_PHASES.CLOSED) out.push('The notified claim window has closed and no new one is announced on the pages read. Ask the bank and watch the portal notice.');
  else out.push('No claim window is published. Watch the portal notice.');
  const missing = journey.documents.filter((d) => !d.ready && d.issuedBy !== null);
  if (missing.length) out.push(`Get ${missing.length} document${missing.length === 1 ? '' : 's'} ready: ${missing.map((d) => d.label).join('; ')}.`);
  if (application?.stage === 'grievance') out.push('Use "Initiate Grievance" on the portal, and the helpdesk if it is not resolved.');
  return out;
}

export function guideCsis(profile, options = {}) {
  const journey = guideJourney(CSIS_SCHEME, profile, options);
  const days = journey.cycle.daysLeft;
  return {
    ...journey,
    kind: CSIS_SCHEME.kind,
    nextSteps: steps(journey, options.application),
    closingSoon: journey.cycle.phase === CYCLE_PHASES.STUDENT_APPLICATION_OPEN && days !== null && days <= CLOSING_SOON_DAYS,
    claimWindowOnly: true,
    kinds: CSIS_SCHEME.kinds,
    journey: CSIS_SCHEME.journey,
    recordChecks: CSIS_SCHEME.recordChecks,
    rejectionReasons: CSIS_SCHEME.commonRejectionReasons,
    supersededRules: CSIS_SCHEME.supersededRules,
    helpdesk: CSIS_SCHEME.helpdesk,
    status: CSIS_SCHEME.status,
    relatedSchemes: CSIS_SCHEME.relatedSchemes,
  };
}

export { portalFallback, printableChecklist };

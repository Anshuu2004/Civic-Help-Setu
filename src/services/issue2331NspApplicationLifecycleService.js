/**
 * National Scholarship Portal institute verification, defect correction and application lifecycle journey (#2331).
 *
 * This is a PROCESS journey, not a scheme with an award. It follows one application on the National Scholarship Portal from
 * final submission to payment, and says what the student can do at each step. The "criteria" are the conditions and checks of
 * the process, the "documents" are what to have ready, and the dates are the per-scheme windows the portal lists on its
 * All-Scholarships page. Every rule below was read from an official NSP document and points back at it; anything that could
 * not be read from one is `null` and shown as unknown. Each scheme's own eligibility is not decided here.
 */
import { guideJourney, portalFallback, printableChecklist, cyclePhase, CYCLE_PHASES, APPLICATION_STAGES } from './aicteScholarshipJourneyCore.js';

const HOME = 'https://scholarships.gov.in/';
const APP_FAQ = 'https://scholarships.gov.in/public/FAQ/NSP_FAQsORApplicationUsermanul_V2.2.pdf';
const MANUAL = 'https://scholarships.gov.in/public/FAQ/NSP_User_Manual_v1.0.pdf';
const SOP = 'https://scholarships.gov.in/public/FAQ/NSP_SOP.pdf';
const OTR_FAQ = 'https://scholarships.gov.in/public/FAQ/OTR%20FAQ%20v1.4.pdf';
const LISTING = 'https://scholarships.gov.in/All-Scholarships';
const ANNOUNCEMENTS = 'https://scholarships.gov.in/student-announcements';
const MORE_ANNOUNCEMENTS = 'https://scholarships.gov.in/ViewMoreAnnouncement';
const HELPDESK = 'https://scholarships.gov.in/nsphelpdesk';
const GRO_LIST = 'https://scholarships.gov.in/public/nodalOfficersList/grievance_redressal_officer1.pdf';
const GRIEVANCE = 'https://nsp.gov.in/grievanceregistration/';
const PFMS_PAYMENT = 'https://pfms.nic.in/SitePages/KnowYourPayment_Dw_NewNew.aspx';

const answer = (v) => (v === true || v === false ? v : undefined);

/** The days at or under which a window that is still open is shown as closing soon. */
export const CLOSING_SOON_DAYS = 14;

/**
 * Per-scheme windows copied from the All-Scholarships page on 2026-12-05 (Academic Year 2026-27). The page lists each date as
 * "Open till" or "Closed on"; each value is the last day of that step, to the end of the day in India. They are EXAMPLES of
 * the windows that exist, not the dates of every scheme: dates differ by scheme and must be read from the scheme's own entry.
 */
export const SCHEME_WINDOWS = Object.freeze({
  'typical-2026-27': Object.freeze({
    label: 'AY 2026-27, the window shared by 20 of the 31 scheme entries parsed from the listing',
    opensOn: '2026-06-01',
    studentApplicationUntil: '2026-12-31',
    defectCorrectionUntil: '2027-01-15',
    instituteVerificationUntil: '2027-01-15',
    officerVerificationUntil: '2027-01-31',
  }),
  'pre-matric-beedi-2026-27': Object.freeze({
    label: 'AY 2026-27, the pre-matric scheme for wards of Beedi/Cine/IOMC/LSDM workers as listed (student window already closed)',
    opensOn: '2026-06-01',
    studentApplicationUntil: '2026-10-31',
    defectCorrectionUntil: '2026-11-30',
    instituteVerificationUntil: '2026-11-30',
    officerVerificationUntil: '2026-12-15',
  }),
  'pm-yasasvi-2026-27': Object.freeze({
    label: 'AY 2026-27, PM YASASVI top class education in schools as listed (student window closed, correction still open on 2026-12-05)',
    opensOn: '2026-10-22',
    studentApplicationUntil: '2026-11-30',
    defectCorrectionUntil: '2026-12-15',
    instituteVerificationUntil: '2026-12-15',
    officerVerificationUntil: '2026-12-31',
  }),
  'csss-listing-2026-27': Object.freeze({
    label: 'AY 2026-27, PM-USP CSSS fresh applications as listed on All-Scholarships; the student announcements page gives 30-11-2026 as the last date, so the two NSP pages disagree and the scheme\'s own entry should be confirmed',
    opensOn: '2026-06-02',
    studentApplicationUntil: '2026-12-31',
    defectCorrectionUntil: '2027-01-15',
    instituteVerificationUntil: '2027-01-15',
    officerVerificationUntil: '2027-01-31',
    conflictingNotice: 'Student announcements: last date to submit applications by student is 30-11-2026',
  }),
});

const FRESH_DOCS = [
  { id: 'otr', label: 'Your OTR number and login (see the OTR guide); you can log in with Aadhaar, APAAR or OTR', issuedBy: 'National Scholarship Portal', source: `${APP_FAQ} question 1` },
  { id: 'basic-details', label: 'Basic details as in the OTR: name, gender, date of birth, father\'s and mother\'s names, domicile state', issuedBy: null, source: `${MANUAL} section 1.1` },
  { id: 'institute-enrolment', label: 'School or institute enrolment number', issuedBy: 'Your institute', source: `${MANUAL} section 1.1` },
  { id: 'class-10', label: 'Class 10 details: roll number, percentage and marksheet (if applicable)', issuedBy: null, source: `${MANUAL} section 1.1` },
  { id: 'class-12', label: 'Class 12 details: roll number, percentage and marksheet (if applicable)', issuedBy: null, source: `${MANUAL} section 1.1` },
  { id: 'competitive-exam', label: 'Competitive exam name, roll number and year, if you qualified in one', issuedBy: null, source: `${MANUAL} section 1.1` },
  { id: 'ration-card-pppid', label: 'Ration card or PPP ID details, where the application asks for them', issuedBy: null, source: `${MANUAL} section 1.1` },
  { id: 'address', label: 'Your complete address', issuedBy: null, source: `${MANUAL} section 1.1` },
  { id: 'domicile', label: 'Domicile certificate, if applicable', issuedBy: null, source: `${MANUAL} section 1.1` },
  { id: 'udid', label: 'UDID details, if you have a disability. You must first log in to the UDID portal and consent to share them, or you cannot submit the application', issuedBy: 'UDID portal', source: `${ANNOUNCEMENTS}; ${MANUAL} section 1.1` },
  { id: 'scheme-uploads', label: 'The documents your own scheme asks for. The manual says document requirements vary by scheme, so check the scheme\'s guideline on All-Scholarships', issuedBy: null, source: `${MANUAL} section 1.1` },
];

export const NSP_LIFECYCLE_SCHEME = Object.freeze({
  id: 'nsp-application-lifecycle',
  name: 'National Scholarship Portal application lifecycle: institute verification, defect correction, payment',
  kind: 'process-journey',
  version: 1,
  administeredBy: 'National Scholarship Portal, Government of India (Ministry of Electronics and Information Technology; built and run by the National Informatics Centre). Each scholarship scheme is owned by its own Ministry or body; institutes, and district, state and ministry nodal officers, verify applications',
  portal: 'National Scholarship Portal (scholarships.gov.in)',
  lastVerifiedOn: '2026-12-05',
  applyOn: 'the National Scholarship Portal (scholarships.gov.in)',
  decidedBy: "the scheme's owner, the nodal officers on the National Scholarship Portal and PFMS for payment",
  applyStep: "Final Submit the application on the National Scholarship Portal within your scheme's student window, then follow up with your institute for verification.",
  renewStep: "Renew on the National Scholarship Portal within your scheme's window, then follow up with your institute for verification.",
  status: Object.freeze({
    state: 'current',
    statement: 'The portal is open for Academic Year 2026-27 from 1 June 2026 onwards, and from AY 2026-27 a student may apply for one merit-based scheme and one or more welfare-based schemes in a year (portal announcements and the application FAQ). Dates are set scheme by scheme.',
    source: `${ANNOUNCEMENTS}; ${APP_FAQ} question 3`,
  }),
  guidelineVersion: 'Application FAQ V2.2 (content for AY 2026-27); user manual v1.0 (undated); SOP v1.0 of 24 July 2019, which is older',
  guidelineIsCurrent: true,
  /**
   * The windows belong to each scheme, so the base record has none. Pass a window (see SCHEME_WINDOWS) to `guideNspLifecycle`.
   * Two NSP pages can disagree about a date; the scheme's own entry on All-Scholarships is the one to confirm.
   */
  cycle: Object.freeze({
    label: 'No scheme chosen. Dates differ by scheme; read them on the scheme\'s entry on the All-Scholarships page',
    opensOn: null,
    studentApplicationUntil: null,
    defectCorrectionUntil: null,
    instituteVerificationUntil: null,
    officerVerificationUntil: null,
  }),
  sources: Object.freeze([
    { label: 'National Scholarship Portal home page', url: HOME, readOn: '2026-12-05' },
    { label: 'Application form FAQ, V2.2 (mentions AY 2026-27)', url: APP_FAQ, readOn: '2026-12-05' },
    { label: 'Student user manual, v1.0 (undated)', url: MANUAL, readOn: '2026-12-05' },
    { label: 'Standard Operating Procedures, v1.0, 24 July 2019 (older than the FAQ; the portal may have changed since)', url: SOP, readOn: '2026-12-05' },
    { label: 'OTR FAQ, version 1.4 (2024)', url: OTR_FAQ, readOn: '2026-12-05' },
    { label: 'Dates of every scheme on NSP (All-Scholarships)', url: LISTING, readOn: '2026-12-05' },
    { label: 'Student announcements', url: ANNOUNCEMENTS, readOn: '2026-12-05' },
    { label: 'All announcements', url: MORE_ANNOUNCEMENTS, readOn: '2026-12-05' },
    { label: 'NSP and PFMS helpdesk page', url: HELPDESK, readOn: '2026-12-05' },
    { label: 'Grievance Redressal Officers list, version 1.1', url: GRO_LIST, readOn: '2026-12-05' },
    { label: 'Grievance registration page (opens by script; text not read)', url: GRIEVANCE, readOn: null },
    { label: 'PFMS "Know your payment" page (not read)', url: PFMS_PAYMENT, readOn: null },
  ]),
  kinds: Object.freeze([
    { id: 'scholarship', name: 'Scholarship', meaning: 'A grant from a scheme listed on All-Scholarships. Each has its own owner, eligibility and dates. Schemes are labelled Merit Based or Welfare Based on the portal.', source: `${LISTING}; ${APP_FAQ} question 3` },
    { id: 'incentive', name: 'Incentive', meaning: 'The portal\'s Apply Fresh page lets a student choose "Scholarship" or "Incentive" as the application type, and says there is no limit on the number of incentives. This guide does not explain any incentive scheme.', source: `${APP_FAQ} question 9` },
    { id: 'education-loan-interest-support', name: 'Education-loan interest support', meaning: 'Not handled here. PM-Vidyalaxmi and PM-USP CSIS are on pmvidyalaxmi.co.in; see their own guides.', source: LISTING },
  ]),
  /** What each stage means, from the portal workflow, and what the student can do. The portal's own status wording is not in the documents read. */
  stages: Object.freeze({
    [APPLICATION_STAGES.NOT_ANNOUNCED]: { label: 'Not announced', meaning: 'The scheme shows no dates yet.', studentCan: 'Watch the scheme\'s entry on All-Scholarships and the announcements; do not trust dates from anywhere else.', source: LISTING },
    [APPLICATION_STAGES.OPEN]: { label: 'Student application open', meaning: 'You can fill, edit and Final Submit the application within the scheme\'s student window: Basic Information, Apply Fresh, choose the scheme, upload documents, Final Submit.', studentCan: 'Complete Basic Information, apply, upload and Final Submit; then follow up with your institute.', source: `${APP_FAQ} question 2` },
    [APPLICATION_STAGES.DEFECT_PENDING]: { label: 'Defect pending', meaning: 'The institute nodal officer or the scheme nodal officer marked the application defective and returned it to you with the reason.', studentCan: 'Open My Applications, Proceed, Fill/Edit Application Form, correct it and submit again, within the defect window. A defect in Basic Information can be corrected only when you have one active application, and not if the change makes you ineligible for the scheme you chose.', source: `${APP_FAQ} question 8; ${SOP} section 4.2.2` },
    [APPLICATION_STAGES.INSTITUTE_VERIFICATION_PENDING]: { label: 'Institute verification pending', meaning: 'Level 1: the institute nodal officer checks the application and documents and chooses to Verify, Reject or Defect it, giving reasons for a rejection or defect. A corrected application then appears under Reverification.', studentCan: 'Follow up with the institute before its verification deadline. You cannot verify your own application.', source: `${SOP} sections 4.2.1 and 4.2.2` },
    [APPLICATION_STAGES.SELECTED]: { label: 'Verified and being processed', meaning: 'After institute verification the application goes to the district, state or ministry nodal officer (Level 2 or 3), then beneficiary and bank-account validation by PFMS, de-duplication and merit list generation. The portal\'s own word for this status is not in the documents read.', studentCan: 'Nothing is asked of you on the portal unless a defect or reverification is raised. Selection is not guaranteed by verification.', source: `${SOP} section 3` },
    [APPLICATION_STAGES.SANCTIONED]: { label: 'Payment file and approval', meaning: 'Payment file generation and financial approval. The portal\'s own word for this status is not in the documents read.', studentCan: 'No portal action is documented. Keep the bank account active.', source: `${SOP} section 3` },
    [APPLICATION_STAGES.PAYMENT_PENDING]: { label: 'Payment pending', meaning: 'Disbursement through Direct Benefit Transfer to the bank account.', studentCan: 'Track the payment on the PFMS "Track your payment" page from the portal home page; for payment questions use the PFMS helpdesk.', source: `${HOME}; ${HELPDESK}` },
    [APPLICATION_STAGES.CLOSED]: { label: 'Closed', meaning: 'The cycle, or your application, is finished: withdrawn, rejected, marked fake or paid. A nodal officer can mark an application fake any time before payment; such applications are not processed further.', studentCan: 'Keep your records and watch for the next cycle.', source: `${SOP} sections 4.2.1 and 4.2.2` },
    [APPLICATION_STAGES.GRIEVANCE]: { label: 'Grievance', meaning: 'You have raised a complaint.', studentCan: 'Use the Grievance Registration page, the Grievance Redressal Officers list for your scheme, and the helpdesk.', source: `${HOME}; ${GRO_LIST}` },
  }),
  withdrawal: Object.freeze([
    { rule: 'You can withdraw an application while it has not been processed for payment and the scheme\'s Level 2 verification dates are not closed. The manual adds that an application approved by the Level 2 nodal officer, or paid, cannot be withdrawn.', source: `${APP_FAQ} question 5; ${MANUAL} section 1.2` },
    { rule: 'A withdrawn fresh application cannot be revoked. A withdrawn renewal application can be revoked from My Applications if no active merit-based application exists, the submission date is not closed and the domicile state is the same, and if the Basic Information was not changed after the withdrawal.', source: `${APP_FAQ} questions 6 and 7` },
    { rule: 'Basic Information cannot be changed while you have an application; withdraw all of them (scholarship and incentive) first. Name, gender, date of birth, photo, parents\' names, mobile and email in the form come from the OTR: update the OTR, then refresh in My Profile, and only before the application is submitted.', source: `${APP_FAQ} questions 10 to 13` },
  ]),
  criteria: Object.freeze([
    {
      id: 'otr-ready',
      label: 'You have an OTR and can log in (OTR is mandatory for all services on NSP)',
      test: (p) => answer(p.hasOtr),
      source: `${OTR_FAQ} question 4`,
      whenNotMet: 'Get your OTR first; see the OTR guide. Without it you cannot apply.',
      whenUnknown: 'Say whether you have an OTR.',
    },
    {
      id: 'institute-on-nsp',
      label: 'Your institute is registered on NSP (search "Find Institutes on NSP" by name or by AISHE, UDISE or ITI code)',
      test: (p) => answer(p.instituteRegisteredOnNsp),
      source: `${APP_FAQ} question 16; ${SOP} section 4.2.2`,
      whenNotMet: 'An institute with a valid AISHE, UDISE or NCVT/SCVT code that is not on NSP can ask a district or state nodal officer of a scheme on NSP to add it. Ask your institute to do this.',
      whenUnknown: 'Search your institute on the portal before applying.',
    },
    {
      id: 'right-institute',
      label: 'The institute you selected on the application is the right one',
      test: (p) => answer(p.instituteSelectedCorrectly),
      source: `${SOP} section 4.2.1, item 3(i)`,
      whenNotMet: 'The SOP (v1.0, 2019) says that if you selected another institute by mistake, you have to get the application marked defective by the selected institute, and only then can the institute be corrected.',
      whenUnknown: 'Check the institute on your application.',
    },
    {
      id: 'merit-limit',
      label: 'You have applied for at most one merit-based scheme this academic year (any number of welfare-based schemes is allowed if you are eligible)',
      test: (p) => answer(p.atMostOneMeritScheme),
      source: `${APP_FAQ} question 3`,
      whenNotMet: 'From AY 2026-27 only one merit-based scheme can be applied for in a year, fresh and renewal together. The Schemes on NSP page shows which schemes are merit based. Withdraw the extra application.',
      whenUnknown: 'Check which of your schemes are merit based on the Schemes on NSP page.',
    },
    {
      id: 'final-submitted',
      label: 'The application has been Final Submitted (an Application ID alone is not a submission)',
      test: (p) => answer(p.applicationFinalSubmitted),
      source: `${APP_FAQ} question 2`,
      whenNotMet: 'Open My Applications, Proceed, Fill/Edit Application Form, check the scheme and documents and use Final Submit before the scheme\'s student application date.',
      whenUnknown: 'Say whether you have pressed Final Submit.',
    },
    {
      id: 'profile-in-sync',
      label: 'The name, gender, date of birth, photo, parents\' names, mobile number and email in the application match your OTR',
      test: (p) => answer(p.profileRefreshedFromOtr),
      source: `${APP_FAQ} questions 11 to 13`,
      whenNotMet: 'Update them in the OTR (Refresh e-KYC, Update Profile, Update Email), then refresh them into the application in My Profile. This works only before the application is submitted. After submission, withdraw it and submit a fresh one while the scheme date is still open.',
      whenUnknown: 'Compare the OTR and the application.',
    },
    {
      id: 'defect-correctable',
      label: 'If the application is marked defective: the defect can be corrected (a Basic Information defect needs a single active application and a change that keeps you eligible for the chosen scheme)',
      test: (p) => {
        if (p.defectKind === 'none' || p.defectKind === 'scheme') return true;
        if (p.defectKind === 'basic-information') {
          if (p.onlyOneActiveApplication === false || p.changeKeepsSchemeEligibility === false) return false;
          if (p.onlyOneActiveApplication === true && p.changeKeepsSchemeEligibility === true) return true;
        }
        return undefined;
      },
      source: `${APP_FAQ} question 8`,
      whenNotMet: 'A Basic Information defect can be corrected only when there is one active application, so withdraw the other applications first. Correction is not allowed if the change makes you ineligible for the scheme you opted for.',
      whenUnknown: 'Say what kind of defect it is (scheme-related or Basic Information), and whether you have only one active application.',
    },
  ]),
  documentRoutes: Object.freeze({
    default: FRESH_DOCS,
    fresh: FRESH_DOCS,
    defect: [
      { id: 'defect-reason', label: 'The reason the institute or nodal officer wrote when marking the application defective (shown on the application)', issuedBy: 'Institute or nodal officer', source: `${SOP} section 4.2.2, item 4(b)` },
      { id: 'corrected-record', label: 'The corrected entry or document that answers that reason. Documents must be clear and readable', issuedBy: null, source: `${SOP} section 4.2.1, item 3(b)` },
    ],
    /** Renewal: the SOP is the only document read that describes it, and it is older. */
    renewal: [
      { id: 'previous-award-application', label: 'The earlier year\'s Application ID of the scheme you hold (if it is not listed under your OTR, use "Link Renewal Application")', issuedBy: 'National Scholarship Portal', source: `${APP_FAQ} question 14` },
      { id: 'previous-year-marks', label: 'Marks obtained in the previous year, to be updated on the renewal application (SOP v1.0, 2019)', issuedBy: null, source: `${SOP} section 4.2.1, item 2(b)` },
      { id: 'active-account', label: 'The same bank account that received the scholarship last year, kept active (SOP v1.0, 2019)', issuedBy: 'Your bank', source: `${SOP} section 4.2.1, item 2(b)` },
    ],
  }),
  recordChecks: Object.freeze([
    { label: 'Make the OTR right before you apply: refresh e-KYC details and parents\' names from the OTR into the application, because they cannot be edited in the form', source: `${APP_FAQ} questions 12 and 13` },
    { label: 'Find your institute and your scheme\'s nodal officer on the Public section of the portal ("Find Institutes on NSP", "Nodal Officers (Scheme-wise)") by state, district or code', source: `${APP_FAQ} questions 16 and 17` },
    { label: 'Check your bank account seeding with the links on the portal home page; the older SOP says priority for payment is given to Aadhaar-seeded accounts and allows only one chance to update account details if PFMS cannot validate them', source: `${HOME}; ${SOP} section 4.2.1, items 3(j) and 3(k)` },
  ]),
  commonRejectionReasons: Object.freeze([
    'The institute rejects the application, or marks it defective and the defect is not corrected inside the defect window.',
    'A nodal officer marks the application rejected or fake during verification; the SOP says such applications are not considered for further processing.',
    'An institute selected by mistake, which has to be fixed through a defect from that institute.',
    'More than one merit-based scheme applied for in one year, from AY 2026-27.',
    'A defect in Basic Information that cannot be corrected because there is more than one active application, or the change would make you ineligible.',
    'The pages read give no complete list of rejection reasons; each scheme and nodal officer decides.',
  ]),
  helpdesk: Object.freeze({
    nsp: { email: 'helpdesk@nsp.gov.in', phone: '0120-6619540', hours: '8:00 AM to 8:00 PM on all days, except government holidays' },
    pfms: { email: 'helpdesk-pfms@gov.in', tollFree: '1800 118 111', hours: '8:00 AM to 8:00 PM on all days, except government holidays' },
    grievance: { page: GRIEVANCE, officersList: GRO_LIST },
    source: HELPDESK,
  }),
  warnings: Object.freeze([
    'The windows are different for every scheme, and a date runs to the end of that day, India time. Read your own scheme\'s entry on All-Scholarships, and ask the helpdesk if two portal pages show different dates. No extension is announced on the pages read.',
    'You cannot verify your own application: the institute does Level 1, then a district, state or ministry nodal officer does Level 2 or 3. Follow up with your institute before its deadline.',
    'The older SOP (v1.0, 24 July 2019) is the only document read that lists the stages from verification to payment, so the portal\'s present wording may differ. Follow the portal.',
    'Verification does not mean selection and does not promise payment. Merit lists, financial approval and payment are decided by the scheme owner and PFMS.',
    'If you are a disabled student, first log in to the UDID portal and consent to share your UDID details, or you cannot submit the application. This guide never asks for a diagnosis.',
    'Use only scholarships.gov.in. Never pay an agent, never share a password or an OTP, and do not use look-alike sites. The only charge the portal states is Rs 30 in total at a Common Service Centre for the whole OTR and application activity.',
    'Aadhaar and face authentication are handled on the portal. This guide never asks for Aadhaar, bank details, OTPs, passwords, caste, religion, a diagnosis or document uploads.',
    'If the portal is unavailable, wait and try again, and keep a note and screenshot of the error. Do not rely on a date given by anyone but the portal.',
  ]),
  award() {
    return { kind: 'process', amountRupees: null, note: 'This journey carries no amount. Any award comes from the scheme you applied to, and only after its own selection.' };
  },
  history: Object.freeze([]),
});

/** The cycle to use: a named window from SCHEME_WINDOWS, or a window you pass in, or none. */
export function resolveWindow(windowOrId) {
  if (windowOrId === undefined || windowOrId === null) return NSP_LIFECYCLE_SCHEME.cycle;
  if (typeof windowOrId === 'string') {
    const found = SCHEME_WINDOWS[windowOrId];
    if (!found) throw new RangeError(`Unknown scheme window "${windowOrId}".`);
    return found;
  }
  if (typeof windowOrId !== 'object' || Array.isArray(windowOrId)) throw new TypeError('A scheme window must be an id or an object.');
  return { ...NSP_LIFECYCLE_SCHEME.cycle, ...windowOrId };
}

function stepsFor({ cycle, phase, windows, nextDate }, application, journey) {
  const out = [];
  const stage = application?.stage;
  if (phase === CYCLE_PHASES.NOT_ANNOUNCED) out.push('No scheme dates are chosen. Open your scheme\'s entry on All-Scholarships and use its dates; they differ by scheme.');
  if (phase === CYCLE_PHASES.NOT_YET_OPEN) out.push(`This scheme opens on ${nextDate}. Get your OTR and your records ready now.`);
  if (phase === CYCLE_PHASES.STUDENT_APPLICATION_OPEN) out.push(`The student application is open until ${cycle.studentApplicationUntil} (end of day, India time). Final Submit before then, and ask your institute to verify it by ${cycle.instituteVerificationUntil ?? 'its deadline (not published)'}.`);
  if (phase === CYCLE_PHASES.DEFECT_CORRECTION_ONLY || phase === CYCLE_PHASES.INSTITUTE_VERIFICATION_ONLY || phase === CYCLE_PHASES.OFFICER_VERIFICATION_ONLY) {
    const open = [];
    if (windows.defect) open.push(`correcting a defect (until ${cycle.defectCorrectionUntil})`);
    if (windows.institute) open.push(`institute verification (until ${cycle.instituteVerificationUntil})`);
    if (windows.officer) open.push(`nodal officer verification (until ${cycle.officerVerificationUntil})`);
    out.push(`New student applications are closed for this scheme. Still open: ${open.join('; ')}.`);
    if (!windows.defect) out.push('The defect-correction window has closed, so a defective application can no longer be corrected in this cycle.');
    if (!windows.institute && windows.officer) out.push('Institute verification has closed. Only the nodal officer step is open and it is not something you can act on.');
  }
  if (phase === CYCLE_PHASES.CLOSED) out.push('Every step of this scheme\'s window has closed. Keep your records and watch for the next cycle; no new window is announced on the pages read.');
  if (stage && NSP_LIFECYCLE_SCHEME.stages[stage]) out.push(`${NSP_LIFECYCLE_SCHEME.stages[stage].label}: ${NSP_LIFECYCLE_SCHEME.stages[stage].studentCan}`);
  if (stage === APPLICATION_STAGES.DEFECT_PENDING && phase !== CYCLE_PHASES.NOT_ANNOUNCED && !windows.defect) out.push('Your application is marked defective but the defect window is not open. Ask the helpdesk and the scheme nodal officer; do not rely on an extension that is not published.');
  if (journey.overall === 'blocked') out.push('One check below is not met. Fix it first; the note under it says how.');
  const missing = journey.documents.filter((d) => !d.ready);
  if (missing.length && phase !== CYCLE_PHASES.CLOSED) out.push(`Have ${missing.length} item${missing.length === 1 ? '' : 's'} ready: ${missing.map((d) => d.label).join('; ')}.`);
  return out;
}

/**
 * The lifecycle guide. `window` is the id of a SCHEME_WINDOWS entry or an object with the scheme's own dates; with none the
 * guide shows the cycle as not announced rather than guessing.
 */
export function guideNspLifecycle(profile, { now = new Date(), application = null, haveDocuments = [], window: windowOrId = null } = {}) {
  const cycle = resolveWindow(windowOrId);
  const scheme = { ...NSP_LIFECYCLE_SCHEME, cycle };
  const journey = guideJourney(scheme, profile, { now, application, haveDocuments });
  const days = journey.cycle.daysLeft;
  const open = journey.cycle.phase !== CYCLE_PHASES.NOT_ANNOUNCED && journey.cycle.phase !== CYCLE_PHASES.NOT_YET_OPEN && journey.cycle.phase !== CYCLE_PHASES.CLOSED;
  const stageInfo = application?.stage ? NSP_LIFECYCLE_SCHEME.stages[application.stage] ?? null : null;
  const warnings = [...journey.warnings];
  if (cycle.conflictingNotice) warnings.push(`Two NSP pages disagree about this scheme's student deadline (${cycle.conflictingNotice}). Confirm it with the helpdesk before relying on either date.`);
  return {
    ...journey,
    warnings,
    kind: NSP_LIFECYCLE_SCHEME.kind,
    nextSteps: stepsFor({ cycle, phase: journey.cycle.phase, windows: journey.cycle.windows, nextDate: journey.cycle.nextDate }, application, journey),
    closingSoon: open && days !== null && days <= CLOSING_SOON_DAYS,
    windowLabel: cycle.label ?? null,
    stage: stageInfo,
    stages: NSP_LIFECYCLE_SCHEME.stages,
    withdrawal: NSP_LIFECYCLE_SCHEME.withdrawal,
    recordChecks: NSP_LIFECYCLE_SCHEME.recordChecks,
    rejectionReasons: NSP_LIFECYCLE_SCHEME.commonRejectionReasons,
    helpdesk: NSP_LIFECYCLE_SCHEME.helpdesk,
    status: NSP_LIFECYCLE_SCHEME.status,
    kinds: NSP_LIFECYCLE_SCHEME.kinds,
  };
}

/** The phase of one window on a day, without a profile: for a calendar or a reminder. */
export function windowPhase(windowOrId, now = new Date()) {
  return cyclePhase(resolveWindow(windowOrId), now);
}

export { portalFallback, printableChecklist };

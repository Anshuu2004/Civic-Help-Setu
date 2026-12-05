/**
 * National Scholarship Portal One-Time Registration (OTR) and profile-correction troubleshooting journey (#2330).
 *
 * This is a PROCESS journey, not a scheme with an award. OTR is the 14-digit registration number that every student needs
 * before applying for any scholarship on the portal; it pays nothing. The "criteria" are the conditions and checks of the
 * process, the "documents" are what a student should have in hand, and each scheme on the portal decides its own
 * eligibility and dates. Every rule below was read from an official NSP document and points back at it; anything that could
 * not be read from one is `null` and shown as unknown.
 */
import { guideJourney, portalFallback, printableChecklist } from './aicteScholarshipJourneyCore.js';

const HOME = 'https://scholarships.gov.in/';
const OTR_FAQ = 'https://scholarships.gov.in/public/FAQ/OTR%20FAQ%20v1.4.pdf';
const RENEWAL_FAQ = 'https://scholarships.gov.in/public/FAQ/Renewal%20Students%20FAQ%20V%201.1.pdf';
const APP_FAQ = 'https://scholarships.gov.in/public/FAQ/NSP_FAQsORApplicationUsermanul_V2.2.pdf';
const MANUAL = 'https://scholarships.gov.in/public/FAQ/NSP_User_Manual_v1.0.pdf';
const STUDENT_FAQS = 'https://scholarships.gov.in/studentFAQs';
const HELPDESK = 'https://scholarships.gov.in/nsphelpdesk';
const ANNOUNCEMENTS = 'https://scholarships.gov.in/student-announcements';
const LISTING = 'https://scholarships.gov.in/All-Scholarships';
const GRO_LIST = 'https://scholarships.gov.in/public/nodalOfficersList/grievance_redressal_officer1.pdf';
const GRIEVANCE = 'https://nsp.gov.in/grievanceregistration/';
const OTR_PORTAL = 'https://scholarships.gov.in/otrapplication/#/login-page';

const answer = (v) => (v === true || v === false ? v : undefined);
const KNOWN_ROUTES = ['aadhaar', 'enrolment-slip', 'parent-guardian-aadhaar', 'reference-number-pending'];

const NUMBER = { id: 'active-number', label: 'An active mobile number that you can receive messages on', issuedBy: null, source: `${OTR_FAQ} question 5` };
const NPCI = { id: 'npci-seeding-status', label: 'The seeding status of your bank account with Aadhaar (NPCI seeding); the FAQ lists it as desired, not required', issuedBy: 'Your bank', source: `${OTR_FAQ} question 5` };

export const OTR_SCHEME = Object.freeze({
  id: 'nsp-otr',
  name: 'National Scholarship Portal One-Time Registration (OTR) and profile correction',
  kind: 'process-journey',
  version: 1,
  administeredBy: 'National Scholarship Portal, Government of India (Ministry of Electronics and Information Technology; built and run by the National Informatics Centre). Each scholarship scheme is owned by its own Ministry or body, which sets its own eligibility',
  portal: 'National Scholarship Portal (scholarships.gov.in)',
  lastVerifiedOn: '2026-12-05',
  applyOn: 'the National Scholarship Portal (scholarships.gov.in) or the NSP OTR app',
  decidedBy: "the National Scholarship Portal for registration, and each scheme's own owner for eligibility, selection and payment",
  applyStep: 'Register for OTR on scholarships.gov.in or in the NSP OTR app; OTR is free and is only a registration number.',
  renewStep: 'Link your earlier application to this OTR with "Link Renewal Application" on the portal.',
  status: Object.freeze({
    state: 'current',
    statement: 'OTR is required to apply for scholarships on the National Scholarship Portal from AY 2024-25, and the portal is open for Academic Year 2026-27 from 1 June 2026 onwards (portal announcements). The OTR FAQ says it is mandatory for all services on NSP and that the OTR number serves as the username.',
    academicYearOpenFrom: '2026-06-01',
    source: `${HOME}; ${ANNOUNCEMENTS}; ${OTR_FAQ} question 4`,
  }),
  guidelineVersion: 'OTR FAQ v1.4 (2024), Application FAQ V2.2, Renewal-students instructions V1.1 (AY 2023-24), portal pages of November 2026',
  guidelineIsCurrent: true,
  /**
   * OTR has no deadline of its own on the pages read; the dated windows belong to each scheme (see the All-Scholarships listing and #2331).
   * The cycle is therefore empty on purpose, so the guide never shows an invented window.
   */
  cycle: Object.freeze({
    label: 'No deadline for OTR is published on the pages read. Application dates are set per scheme on the All-Scholarships page; the portal is open for Academic Year 2026-27 from 1 June 2026',
    opensOn: null,
    studentApplicationUntil: null,
    defectCorrectionUntil: null,
    instituteVerificationUntil: null,
    officerVerificationUntil: null,
  }),
  /** The two arrangements the official documents describe, so history and the present are not mixed. */
  eras: Object.freeze([
    {
      academicYear: '2023-24',
      faceAuthentication: 'optional',
      outcome: 'Students who did face authentication were given an OTR number by SMS; students who completed OTP-based eKYC only were given a reference number; students who applied with an enrolment number (EID) and gave no Aadhaar had to apply for OTR with "Get your OTR, Apply Now".',
      source: `${RENEWAL_FAQ} sections A, B and C`,
    },
    {
      academicYear: '2024-25 onwards',
      faceAuthentication: 'mandatory for generating an OTR',
      outcome: 'An OTR is required to apply for scholarships. OTR is generated from Aadhaar or the Aadhaar enrolment ID (EID) and stays valid for the whole academic career.',
      source: `${HOME}; ${OTR_FAQ} questions 1 and 16`,
    },
  ]),
  sources: Object.freeze([
    { label: 'National Scholarship Portal home page (OTR notices)', url: HOME, readOn: '2026-12-05' },
    { label: 'OTR FAQ, version 1.4 (2024)', url: OTR_FAQ, readOn: '2026-12-05' },
    { label: 'Instructions to students who applied in AY 2023-24 (renewal students FAQ V1.1)', url: RENEWAL_FAQ, readOn: '2026-12-05' },
    { label: 'Application form FAQ, V2.2 (mentions AY 2026-27)', url: APP_FAQ, readOn: '2026-12-05' },
    { label: 'Student user manual, v1.0 (undated)', url: MANUAL, readOn: '2026-12-05' },
    { label: 'Student FAQ page', url: STUDENT_FAQS, readOn: '2026-12-05' },
    { label: 'Student announcements', url: ANNOUNCEMENTS, readOn: '2026-12-05' },
    { label: 'NSP and PFMS helpdesk page', url: HELPDESK, readOn: '2026-12-05' },
    { label: 'Dates of every scheme on NSP (All-Scholarships)', url: LISTING, readOn: '2026-12-05' },
    { label: 'Grievance Redressal Officers list, version 1.1', url: GRO_LIST, readOn: '2026-12-05' },
    { label: 'Grievance registration page (opens by script; text not read)', url: GRIEVANCE, readOn: null },
    { label: 'OTR application page (opens by script; text not read)', url: OTR_PORTAL, readOn: null },
  ]),
  kinds: Object.freeze([
    { id: 'otr', name: 'OTR (registration number)', meaning: 'A unique number for the student, free of charge. It is not a scholarship and carries no money. It is the username on the portal.', source: `${OTR_FAQ} questions 1, 4 and 10` },
    { id: 'scholarship', name: 'Scholarship, fee reimbursement, stipend, fellowship', meaning: 'These are separate schemes with their own owners and rules, listed on the All-Scholarships page. OTR does not decide any of them.', source: LISTING },
    { id: 'education-loan-interest-support', name: 'Education-loan interest support', meaning: 'Not on this portal. PM-Vidyalaxmi and PM-USP CSIS are handled on pmvidyalaxmi.co.in; see their own guides.', source: LISTING },
  ]),
  criteria: Object.freeze([
    {
      id: 'active-number',
      label: 'You have an active mobile number',
      test: (p) => answer(p.hasActiveNumber),
      source: `${OTR_FAQ} question 5`,
      whenNotMet: 'OTR is generated against a mobile number and the reference number and OTR are sent to it. Get an active number first.',
      whenUnknown: 'Check that you have an active mobile number.',
    },
    {
      id: 'id-route',
      label: 'You have an Aadhaar number, or an Aadhaar enrolment slip, or (if you are a minor) your parent or legal guardian\'s Aadhaar',
      test: (p) => (KNOWN_ROUTES.includes(p.route) ? true : p.route === 'none' ? false : undefined),
      source: `${OTR_FAQ} question 5`,
      whenNotMet: 'The FAQ lists these as what is needed. A student with no Aadhaar can start with an Aadhaar enrolment slip, or a parent or legal guardian\'s Aadhaar if a minor. Visit an Aadhaar Seva Kendra (links are on the portal home page).',
      whenUnknown: 'Choose how you will register: your own Aadhaar, an enrolment slip, or a parent or guardian\'s Aadhaar.',
    },
    {
      id: 'number-linked',
      label: 'The mobile number is linked to the Aadhaar (or to the enrolment ID, or to the parent\'s Aadhaar) you will use',
      test: (p) => answer(p.simLinkedToIdProof),
      source: `${OTR_FAQ} question 5`,
      whenNotMet: 'The FAQ lists a mobile number linked with Aadhaar, the enrolment ID or the parent\'s Aadhaar as needed. Link it at an Aadhaar Seva Kendra, or change the number registered in the OTR with Aadhaar-OTP authentication (question 18).',
      whenUnknown: 'Check which number is linked to the Aadhaar you will use.',
    },
    {
      id: 'face-authentication',
      label: 'Face authentication is completed (it is mandatory to generate an OTR)',
      test: (p) => answer(p.faceAuthDone),
      source: `${OTR_FAQ} question 16`,
      whenNotMet: 'Install the UIDAI Face RD app and the NSP OTR app from the Play Store, then choose "eKYC with FaceAuth" in the NSP OTR app with your reference number. You can also do it at a Common Service Centre.',
      whenUnknown: 'Say whether face authentication is done.',
    },
    {
      id: 'biometric-lock',
      label: 'The Aadhaar holder\'s biometric lock is off, so face authentication can succeed',
      test: (p) => (p.faceAuthDone === true ? true : answer(p.idLockReleased)),
      source: `${HOME} (notice on face authentication)`,
      whenNotMet: 'The portal says authentication fails when the Aadhaar holder has locked biometrics. Check the lock status on the mAadhaar app or the myAadhaar portal and unlock it before trying again. For error 904 update the UIDAI AadhaarFaceRD app.',
      whenUnknown: 'If face authentication fails, check the biometric lock status of the Aadhaar holder.',
    },
    {
      id: 'profile-matches',
      label: 'The name, date of birth, gender and parents\' names in the OTR match your Aadhaar and your records',
      test: (p) => answer(p.profileMatchesIdRecords),
      source: `${OTR_FAQ} questions 6, 21, 22, 25 and 28; ${APP_FAQ} questions 12 and 13`,
      whenNotMet: 'Correct it in the OTR: log in, use "Update Profile" (name, parents\' names) or "Refresh e-KYC" if you changed your Aadhaar. These details cannot be edited in the application form; refresh them from the OTR, and only before the application is submitted. After submission the application must be withdrawn and resubmitted while the scheme dates are still open.',
      whenUnknown: 'Compare the name and date of birth on your OTR with your Aadhaar and school or college records.',
    },
    {
      id: 'adult-id-updated',
      label: 'If you are 18 or older: your own Aadhaar is updated in the OTR (a registration made with a parent\'s Aadhaar must be updated at 18)',
      test: (p) => (p.isAdult === false ? true : p.isAdult === true ? answer(p.idUpdatedAfterAge18) : undefined),
      source: `${OTR_FAQ} questions 25 and 26`,
      whenNotMet: 'The portal shows e-KYC as pending and sends an SMS asking you to update your own Aadhaar. Do e-KYC with face authentication in your own name.',
      whenUnknown: 'Say whether you are 18 or older, and whether your own Aadhaar is updated in the OTR.',
    },
    {
      id: 'enrolment-id-completed',
      label: 'If the OTR was made with an Aadhaar enrolment ID (EID): the Aadhaar details were added within one month',
      test: (p) => (p.route === 'enrolment-slip' ? answer(p.idDetailsAddedInMonth) : p.route ? true : undefined),
      source: `${OTR_FAQ} question 27`,
      whenNotMet: 'The portal says to submit Aadhaar details and do e-KYC with face authentication within one month of generating the OTR, failing which the OTR may be suspended or application processing stopped.',
      whenUnknown: 'If you registered with an enrolment ID, say whether your Aadhaar details have been added.',
    },
    {
      id: 'one-otr',
      label: 'You have only one OTR (each student has a unique OTR and every application is linked to it)',
      test: (p) => answer(p.onlyOneOtr),
      source: `${OTR_FAQ} questions 3 and 8`,
      whenNotMet: 'Each student has a unique OTR. Use "Forgot OTR Number" with the Aadhaar used for e-KYC to find the one you already have, instead of registering again.',
      whenUnknown: 'Check whether you have registered before. If you forgot the number, use "Forgot OTR Number".',
    },
  ]),
  documentRoutes: Object.freeze({
    aadhaar: [NUMBER, { id: 'aadhaar-in-hand', label: 'Your Aadhaar number (enter it only on the official portal)', issuedBy: 'UIDAI', source: `${OTR_FAQ} question 5` }, { id: 'number-linked-to-id', label: 'The mobile number linked with your Aadhaar', issuedBy: null, source: `${OTR_FAQ} question 5` }, NPCI],
    'enrolment-slip': [NUMBER, { id: 'enrolment-slip', label: 'Your Aadhaar enrolment slip', issuedBy: 'UIDAI enrolment centre', source: `${OTR_FAQ} question 5` }, { id: 'number-linked-to-id', label: 'The mobile number linked with the enrolment ID', issuedBy: null, source: `${OTR_FAQ} question 5` }, NPCI],
    'parent-guardian-aadhaar': [NUMBER, { id: 'parent-aadhaar-in-hand', label: 'Your parent\'s or legal guardian\'s Aadhaar (a minor may register with it)', issuedBy: 'UIDAI', source: `${OTR_FAQ} question 5` }, { id: 'number-linked-to-id', label: 'The mobile number linked with that Aadhaar', issuedBy: null, source: `${OTR_FAQ} question 5` }, NPCI],
    'reference-number-pending': [
      { id: 'reference-number', label: 'Your reference number (use "Forgot Reference no" with the Aadhaar used for e-KYC if you lost it)', issuedBy: 'National Scholarship Portal', source: `${OTR_FAQ} questions 11 to 14` },
      { id: 'android-apps', label: 'An Android phone with the UIDAI Face RD app and the NSP OTR app installed from the Play Store', issuedBy: null, source: `${OTR_FAQ} question 16` },
      NUMBER,
    ],
    default: [NUMBER, { id: 'id-in-hand', label: 'Your Aadhaar number, or enrolment slip, or a parent\'s Aadhaar if you are a minor (enter it only on the official portal)', issuedBy: 'UIDAI', source: `${OTR_FAQ} question 5` }, NPCI],
    /** Linking a previous year's renewal application to a new OTR. */
    renewal: [
      { id: 'renewal-application-id', label: 'The Application ID of the previous academic year that you want to link', issuedBy: 'National Scholarship Portal', source: `${APP_FAQ} question 14` },
      { id: 'parent-number', label: 'Access to the mobile number linked to the parent or guardian\'s Aadhaar used in the previous year, to receive an OTP', issuedBy: null, source: `${APP_FAQ} question 14` },
    ],
  }),
  /** Common problems with the step-by-step fix the official FAQ gives. */
  troubleshooting: Object.freeze([
    { id: 'forgot-reference', problem: 'I forgot my reference number', steps: ['Use "Forgot Reference no" and give the Aadhaar used for e-KYC.'], source: `${OTR_FAQ} question 14` },
    { id: 'forgot-otr', problem: 'I forgot my OTR number', steps: ['Use "Forgot OTR Number" (or "Know your OTR") and give the Aadhaar used for e-KYC.'], source: `${OTR_FAQ} question 15; ${RENEWAL_FAQ} section A` },
    { id: 'no-password', problem: 'I did not get a password, or forgot it', steps: ['Open the student corner on NSP and use "Forget Password" under OTR login.'], source: `${OTR_FAQ} question 19` },
    { id: 'change-number', problem: 'I want to change the mobile number on the OTR or reference number', steps: ['Complete Aadhaar-based OTP authentication.', 'Enter the new number and verify it with the OTP sent to it.'], source: `${OTR_FAQ} question 18` },
    { id: 'change-email', problem: 'I want to add or change my email', steps: ['Log in to the OTR, open Update Email, add the email and verify it with the OTP sent to it.'], source: `${OTR_FAQ} questions 23 and 24` },
    { id: 'name-typo', problem: 'My name has a spelling mistake (OTR made with a parent\'s Aadhaar)', steps: ['Log in to the OTR, open "Update Profile" and update the applicant name.'], source: `${OTR_FAQ} question 22` },
    { id: 'dob-corrected', problem: 'I corrected my date of birth and e-KYC now shows pending', steps: ['A date of birth that makes you 18 or older requires your own Aadhaar in the OTR. Do e-KYC with face authentication.'], source: `${OTR_FAQ} questions 25 and 26` },
    { id: 'aadhaar-changed', problem: 'I changed my details in Aadhaar', steps: ['Use "Refresh e-KYC" in your OTR profile.', 'Then refresh the details in the application form from the OTR (only before submitting).'], source: `${OTR_FAQ} question 28; ${APP_FAQ} question 12` },
    { id: 'not-seeded', problem: 'My Aadhaar is seeded with the bank account but the OTR shows "Not seeded"', steps: ['In "Profile Details" under OTR login, use "Aadhar Seeding", then "Check it now".'], source: `${OTR_FAQ} question 20` },
    { id: 'eid-month', problem: 'I got an SMS to update Aadhaar details within one month (OTR made with an enrolment ID)', steps: ['Submit your Aadhaar and do e-KYC with face authentication, or the OTR may be suspended or application processing stopped.'], source: `${OTR_FAQ} question 27` },
    { id: 'face-auth-fails', problem: 'Face authentication fails', steps: ['Use good lighting and position your face properly.', 'For error 904, update the UIDAI AadhaarFaceRD app from the Play Store.', 'Check the Aadhaar biometric lock status on mAadhaar or myAadhaar and unlock it.', 'Or generate the OTR at a Common Service Centre with biometric authentication.'], source: `${OTR_FAQ} questions 16, 17 and 30; ${HOME}` },
    { id: 'contact-details', problem: 'My mobile number or email in the application form is out of date', steps: ['Update it in the OTR first, then use "Refresh Mobile No., Email ID from OTR" under My Profile in the application form. Contact details cannot be edited in the form itself.'], source: `${APP_FAQ} question 11` },
    { id: 'link-renewal', problem: 'My last year\'s application is not listed under my new OTR', steps: ['Withdraw any active new merit-based application first.', 'The name, gender and date of birth on the new OTR must match last year\'s application.', 'Choose "Link Renewal Application", enter the old Application ID, and enter the OTP sent to the mobile linked to the parent or guardian\'s Aadhaar.'], source: `${APP_FAQ} question 14` },
    { id: 'old-reference-2023', problem: 'I applied in AY 2023-24 and only have a reference number', steps: ['Complete face authentication in the NSP OTR app with the reference number to get your OTR.', 'If you applied with an enrolment number and gave no Aadhaar, apply for OTR with "Get your OTR, Apply Now".'], source: `${RENEWAL_FAQ} sections B and C` },
  ]),
  recordChecks: Object.freeze([
    { label: 'Compare the name and date of birth in the OTR with the Aadhaar and with the school, college or board record. Correct the OTR, not the application form', issuedBy: 'You, with UIDAI for Aadhaar changes', source: `${APP_FAQ} questions 12 and 13` },
    { label: 'Check whether your bank account is seeded with Aadhaar using the links on the portal home page (the OTR FAQ lists the seeding status as desired)', issuedBy: 'Your bank, NPCI', source: `${HOME}; ${OTR_FAQ} question 5` },
    { label: 'Find your institute on "Find Institutes on NSP" with its AISHE, UDISE or ITI code before applying', issuedBy: 'Your institute', source: `${APP_FAQ} question 16` },
  ]),
  commonRejectionReasons: Object.freeze([
    'The OTR e-KYC is pending or was made with an enrolment ID and not completed in one month: the portal says the OTR may be suspended or processing stopped.',
    'Details that differ between the OTR, the application and the records. The pages read give no list of the reasons a scheme rejects an application; those are set by each scheme.',
  ]),
  helpdesk: Object.freeze({
    nsp: { email: 'helpdesk@nsp.gov.in', phone: '0120-6619540', hours: '8:00 AM to 8:00 PM on all days, except government holidays' },
    pfms: { email: 'helpdesk-pfms@gov.in', tollFree: '1800 118 111', hours: '8:00 AM to 8:00 PM on all days, except government holidays' },
    grievance: { page: GRIEVANCE, officersList: GRO_LIST },
    source: HELPDESK,
  }),
  warnings: Object.freeze([
    'OTR is free. The only charge the portal states is for a Common Service Centre: Rs 30 in total for the whole activity (reference number, biometric authentication, OTR and the application form). Do not pay anyone else.',
    'Use only scholarships.gov.in and the NSP OTR app from the Play Store. Never pay an agent, and never share a password or an OTP with anyone, including someone who says they are from the portal.',
    'The portal needs Aadhaar (or an enrolment ID, or a parent\'s Aadhaar for a minor) and face authentication for OTR. This guide never asks for any of them; enter them only on the official portal or app.',
    'OTR is only a registration number. It does not mean you are eligible for, or will get, any scholarship. Each scheme sets its own rules and dates on the All-Scholarships page.',
    'The OTR FAQ is version 1.4 (2024) and the instructions for AY 2023-24 are older. If the portal shows a different screen or step, follow the portal and tell the helpdesk.',
    'Official help: NSP helpdesk helpdesk@nsp.gov.in or 0120-6619540 (8 AM to 8 PM, all days except government holidays); PFMS helpdesk 1800 118 111 for payment questions. Grievances: the Grievance Registration page and the Grievance Redressal Officers list on the portal.',
    'If the portal is unavailable, wait and try again; do not use look-alike sites. No extension of any date is announced on the pages read.',
  ]),
  award() {
    return { kind: 'registration-number', amountRupees: null, note: 'OTR carries no money. Any award comes from a scheme that you apply to separately.' };
  },
  history: Object.freeze([]),
});

/** The stage of the student's OTR, from what the student says about it. */
export function otrState(input = {}) {
  const stage = input.registrationStage;
  if (stage === 'otr') {
    if (input.isAdult === true && input.idUpdatedAfterAge18 === false) return { state: 'ekyc_pending', label: 'OTR exists but your own e-KYC is pending', next: 'Do e-KYC with face authentication in your own name.', source: `${OTR_FAQ} questions 25 and 26` };
    if (input.profileMatchesIdRecords === false) return { state: 'profile_mismatch', label: 'OTR exists but the profile does not match your records', next: 'Correct it in the OTR (Update Profile or Refresh e-KYC), then refresh the application form.', source: `${APP_FAQ} questions 12 and 13` };
    return { state: 'otr_generated', label: 'OTR generated', next: 'You can log in and apply for a scheme in its open window.', source: `${OTR_FAQ} question 1` };
  }
  if (stage === 'reference-number') return { state: 'face_auth_pending', label: 'Reference number issued; face authentication still to do', next: 'Complete "eKYC with FaceAuth" in the NSP OTR app to get your OTR.', source: `${OTR_FAQ} questions 11 to 13` };
  if (stage === 'none') return { state: 'not_registered', label: 'Not registered yet', next: 'Register with a mobile number and e-KYC to get a reference number, then do face authentication.', source: `${OTR_FAQ} questions 1 and 16` };
  return { state: 'unknown', label: 'Registration stage not given', next: 'Say whether you have no registration, a reference number or an OTR.', source: null };
}

/** One problem and its fix, from the troubleshooting list. */
export function troubleshoot(problemId) {
  return OTR_SCHEME.troubleshooting.find((t) => t.id === problemId) ?? null;
}

function steps(journey, state) {
  const out = [];
  out.push(state.next);
  for (const c of journey.criteria) {
    if (c.status === 'not_met') out.push(c.note);
  }
  const unknown = journey.criteria.filter((c) => c.status === 'unknown');
  if (unknown.length) out.push(`Check ${unknown.length} thing${unknown.length === 1 ? '' : 's'} you did not answer: ${unknown.map((c) => c.label).join('; ')}.`);
  out.push('OTR has no deadline of its own on the pages read. Each scheme has its own dates on the All-Scholarships page; register before the scheme closes.');
  if (journey.mode === 'renewal') out.push('To link a renewal application to this OTR, follow "Link Renewal Application" and check the name, gender and date of birth match last year\'s application.');
  return out;
}

export function guideNspOtr(profile, options = {}) {
  const journey = guideJourney(OTR_SCHEME, profile, options);
  const state = otrState(profile);
  return {
    ...journey,
    kind: OTR_SCHEME.kind,
    state,
    nextSteps: steps(journey, state),
    status: OTR_SCHEME.status,
    eras: OTR_SCHEME.eras,
    kinds: OTR_SCHEME.kinds,
    troubleshooting: OTR_SCHEME.troubleshooting,
    recordChecks: OTR_SCHEME.recordChecks,
    rejectionReasons: OTR_SCHEME.commonRejectionReasons,
    helpdesk: OTR_SCHEME.helpdesk,
  };
}

export { portalFallback, printableChecklist };

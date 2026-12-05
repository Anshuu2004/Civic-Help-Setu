/**
 * Prime Minister's Scholarship Scheme (PMSS) for the wards and widows of ex-servicemen and ex-Coast Guard
 * personnel (#2327). Run by the Kendriya Sainik Board (KSB), Department of Ex-Servicemen Welfare, Ministry of
 * Defence, under the National Defence Fund. This scheme is NOT on the National Scholarship Portal: it has its
 * own KSB portal and its own dates.
 *
 * Every rule below was read from an official KSB page and points back at it. Anything that could not be read
 * from one is `null` and is shown as unknown. The KSB rule pages were last updated on 22 August 2024, the
 * document lists in 2025 and the 2026-27 application notice on 1 August 2026; the record says so.
 */
import { guideJourney, portalFallback, printableChecklist } from './aicteScholarshipJourneyCore.js';

const KSB = 'https://ksb.gov.in';
const ELIGIBILITY = `${KSB}/students-eligible-scholarship.htm`;
const AMOUNT = `${KSB}/scholarships-available.htm`;
const PRIORITY = `${KSB}/priority-grant-scholarship.htm`;
const COURSES = `${KSB}/eligible-courses.htm`;
const INTEGRATED = `${KSB}/scholarship-integrated-courses.htm`;
const MEQ = `${KSB}/minimum-eligible-marks-meq.htm`;
const SELECTION = `${KSB}/selection-of-student.htm`;
const OTHER = `${KSB}/other-important-aspects-for-student-relating-to-PMSS.htm`;
const NEW_DOCS = `${KSB}/list-of-documents.htm`;
const RENEWAL_DOCS = `${KSB}/list-of-document-uploaded.htm`;
const RENEWAL = `${KSB}/how-to-apply-renewal-application.htm`;
const HOW_TO_APPLY = `${KSB}/how-apply-scholarship.htm`;
const NEWS = `${KSB}/newsdetail.htm?190`;
const FAQ = `${KSB}/pmss-faq.htm`;
const ONLINE_PORTAL = 'https://online.ksb.gov.in';

const answer = (v) => (v === true || v === false ? v : undefined);

/** The six categories of the KSB priority list, in order. */
export const PMSS_ESM_ROUTES = Object.freeze({
  'killed-in-action': 1,
  'disabled-in-action': 2,
  'died-in-service': 3,
  'disabled-in-service': 4,
  gallantry: 5,
  'pbor-ex-servicemen': 6,
});

const COMMON_FRESH = [
  { id: 'esm-certificate', label: 'Ex-Servicemen / Ex-Coast Guard certificate in the format of Annexure-1, signed by the Zila/Rajya Sainik Board or Coast Guard HQ (the original, scanned)', issuedBy: 'Zila or Rajya Sainik Board, or Coast Guard HQ', source: `${NEW_DOCS} item (a)` },
  { id: 'bonafide', label: 'Bonafide certificate in the format of Annexure-2, signed by the Vice Chancellor, Principal, Vice Principal, Dean, Registrar, Director or an equivalent officer of the institute', issuedBy: 'Institute or college', source: `${NEW_DOCS} item (b)` },
  { id: 'bank-linking-certificate', label: 'Certificate from the student\'s bank that the student\'s Aadhaar is linked to the account (Annexure-3)', issuedBy: 'Student\'s bank', source: `${NEW_DOCS} item (c)` },
  { id: 'matriculation-certificate', label: 'Matriculation certificate, to verify the date of birth', issuedBy: 'Board', source: `${NEW_DOCS} item (d)` },
  { id: 'meq-marksheet', label: 'Mark sheets of the Minimum Educational Qualification (10+2; graduation, all years or semesters; or diploma, all semesters)', issuedBy: 'Board or university', source: `${NEW_DOCS} item (e)` },
  { id: 'bank-passbook-page', label: 'First page of the student\'s bank pass book, printed, showing name, account number and IFS code (the page prefers SBI or PNB)', issuedBy: 'Student\'s bank', source: `${NEW_DOCS} item (f)` },
  { id: 'student-aadhaar-card', label: 'Aadhaar card of the student (uploaded only on the official portal)', issuedBy: null, source: `${NEW_DOCS} item (g)` },
];
const PPO_ID = { id: 'ppo-or-esm-card', label: 'PPO or ESM identity card', issuedBy: 'Record office / Zila Sainik Board', source: `${NEW_DOCS} item (h)` };
const SERVICE_PROOF = { id: 'service-order-and-ppo', label: 'Army Part II Order, Navy Gen form or Air Force POR, and a copy of the PPO endorsed with the relevant category (the page lists these for categories 1 to 4 in one entry)', issuedBy: 'Service record office', source: `${NEW_DOCS} item (h), table` };
const GALLANTRY_PROOF = { id: 'award-certificate-and-gazette', label: 'Award certificate together with the Gazette notification', issuedBy: 'Awarding authority', source: `${NEW_DOCS} item (h), table` };

export const PMSS_EX_SERVICEMEN_SCHEME = Object.freeze({
  id: 'pmss-ex-servicemen',
  name: 'Prime Minister\'s Scholarship Scheme for wards and widows of ex-servicemen and ex-Coast Guard personnel',
  version: 1,
  administeredBy: 'Kendriya Sainik Board (KSB), Department of Ex-Servicemen Welfare, Ministry of Defence (central-sector scheme under the National Defence Fund; Rajya and Zila Sainik Boards handle local verification)',
  portal: 'Kendriya Sainik Board portal (online.ksb.gov.in)',
  lastVerifiedOn: '2026-12-05',
  guidelineVersion: 'KSB PMSS web pages (rule pages last updated 22 Aug 2024; document lists 2025; 2026-27 notice dated 1 Aug 2026)',
  applyOn: 'the Kendriya Sainik Board portal (online.ksb.gov.in)',
  decidedBy: 'the Kendriya Sainik Board, Department of Ex-Servicemen Welfare',
  applyStep: 'Apply online on the Kendriya Sainik Board portal (online.ksb.gov.in) and upload the scanned documents; the Zila or Rajya Sainik Board checks the application, and any observation must be put right within 10 days.',
  renewStep: 'Submit the online renewal application on the Kendriya Sainik Board portal after the result of each academic year, within one year of the result.',
  guidelineIsCurrent: true,
  schemeClass: 'Scholarship for professional degree courses; separate from the Armed Forces Flag Day Fund education grant',
  cycle: Object.freeze({
    label: 'Fresh applications, Academic Year 2026-27: KSB notice dated 1 Aug 2026, read on 2026-12-05 (the opening date is the notice date; no other dates are published)',
    opensOn: '2026-08-01',
    studentApplicationUntil: '2026-12-31',
    defectCorrectionUntil: null,
    instituteVerificationUntil: null,
    officerVerificationUntil: null,
  }),
  sources: Object.freeze([
    { label: 'KSB notice: fresh application for PMSS 2026-27 is open, last date 31 Dec 2026 (dated 1 Aug 2026)', url: NEWS, readOn: '2026-12-05' },
    { label: 'KSB: students eligible for the scholarship (updated 22 Aug 2024)', url: ELIGIBILITY, readOn: '2026-12-05' },
    { label: 'KSB: number of scholarships and amount (updated 22 Aug 2024)', url: AMOUNT, readOn: '2026-12-05' },
    { label: 'KSB: priority for grant of scholarship (updated 22 Aug 2024)', url: PRIORITY, readOn: '2026-12-05' },
    { label: 'KSB: eligible courses (updated 22 Aug 2024)', url: COURSES, readOn: '2026-12-05' },
    { label: 'KSB: scholarship for integrated courses (read today)', url: INTEGRATED, readOn: '2026-12-05' },
    { label: 'KSB: minimum eligible marks in MEQ (updated 22 Aug 2024)', url: MEQ, readOn: '2026-12-05' },
    { label: 'KSB: selection of student (read today)', url: SELECTION, readOn: '2026-12-05' },
    { label: 'KSB: other important aspects for students (read today)', url: OTHER, readOn: '2026-12-05' },
    { label: 'KSB: how to apply (updated 15 Jan 2025)', url: HOW_TO_APPLY, readOn: '2026-12-05' },
    { label: 'KSB: documents for a new application (updated 8 Oct 2025)', url: NEW_DOCS, readOn: '2026-12-05' },
    { label: 'KSB: renewal instructions (updated 3 Sep 2024)', url: RENEWAL, readOn: '2026-12-05' },
    { label: 'KSB: documents for a renewal (updated 5 Aug 2026)', url: RENEWAL_DOCS, readOn: '2026-12-05' },
    { label: 'KSB: PMSS FAQ (last updated 13 Jul 2018, so older than the pages above)', url: FAQ, readOn: '2026-12-05' },
    { label: 'KSB online application portal (could not be opened from here)', url: ONLINE_PORTAL, readOn: null },
  ]),
  criteria: Object.freeze([
    {
      id: 'eligible-group',
      label: 'A ward or widow of an ex-serviceman or ex-Coast Guard person who was killed in action, was disabled in action, died or was disabled in service for a cause attributable to service, holds a gallantry award, or served below officer rank (PBOR)',
      test: (p) => (Object.hasOwn(PMSS_ESM_ROUTES, p.route) ? true : p.route === 'none' ? false : undefined),
      source: `${PRIORITY} and ${ELIGIBILITY}`,
      whenNotMet: 'The scheme is for dependent wards and widows of ex-servicemen who served in the Army, Navy, Air Force or Coast Guard. Wards of civilians, including paramilitary personnel, are not eligible (wards of CAPF and Assam Rifles personnel are covered by a separate Ministry of Home Affairs scheme).',
      whenUnknown: 'Choose the group that applies. The guide keeps only the group, never a rank, a service number or a certificate.',
    },
    {
      id: 'course',
      label: 'Pursuing a first professional degree in India in regular mode (including integrated degrees on the approved list; MBA and MCA are the only master degrees allowed)',
      test: (p) => (p.firstProfessionalDegree === false || p.regularMode === false || p.studyingInIndia === false ? false : p.firstProfessionalDegree === true && p.regularMode === true && p.studyingInIndia === true ? true : undefined),
      source: `${COURSES}, ${INTEGRATED} and ${OTHER}`,
      whenNotMet: 'Diploma courses, other master degrees, distance, vocational and abroad courses are not eligible, and PMSS is available for one course only.',
      whenUnknown: 'Check the course against the list of eligible courses on the KSB page, and that it is regular mode and in India.',
    },
    {
      id: 'marks',
      label: 'A new applicant has at least 60% in the Minimum Educational Qualification (all subjects, optional ones included); a renewal applicant scored at least 50% in each semester or year and passed every subject in the first attempt',
      test: (p) => (p.applicationType === 'renewal' ? answer(p.renewalMarksAndFirstAttempt) : p.applicationType === 'fresh' ? answer(p.meqAtLeast60) : undefined),
      source: `${MEQ} and ${RENEWAL}`,
      whenNotMet: 'Below 60% in the entry qualification rules out a new application. A failed or re-appear subject in a later year closes the scholarship for good.',
      whenUnknown: 'Say whether this is a fresh application or a renewal, and answer the marks question for it.',
    },
    {
      id: 'year-of-entry',
      label: 'A new applicant took admission in the first year of the course in the current year (lateral entry is the only exception)',
      test: (p) => (p.applicationType === 'renewal' ? true : p.applicationType === 'fresh' ? answer(p.firstYearOrLateralEntry) : undefined),
      source: `${ELIGIBILITY} and ${FAQ}`,
      whenNotMet: 'Students in the second or a later year are not eligible for a new application. A student already selected applies only for renewal.',
      whenUnknown: 'Say whether this is a fresh application or a renewal, and the year of admission.',
    },
    {
      id: 'renewal-window',
      label: 'A renewal is applied for within one year of the declaration of the result',
      test: (p) => (p.applicationType === 'fresh' ? true : p.applicationType === 'renewal' ? answer(p.renewalWithinOneYearOfResult) : undefined),
      source: RENEWAL,
      whenNotMet: 'The renewal application can be made within one year of the declaration of the result; an unclaimed amount closes the case for good.',
      whenUnknown: 'Check when the result was declared.',
    },
    {
      id: 'two-wards-only',
      label: 'This is one of at most two wards of the ex-serviceman to receive the scholarship',
      test: (p) => answer(p.withinTwoWardsPerEsm),
      source: FAQ,
      whenNotMet: 'Only two wards of an ex-serviceman are eligible.',
      whenUnknown: 'Check whether more than one other ward of the ex-serviceman already holds it.',
    },
    {
      id: 'not-availed-before',
      label: 'Has not availed PMSS for another course before, and has not changed course or college since selection',
      test: (p) => answer(p.notAvailedPmssBefore),
      source: `${FAQ} and ${OTHER}`,
      whenNotMet: 'PMSS is allowed for one course only, and a change of course or college ends the scholarship at once.',
      whenUnknown: 'Say whether PMSS was ever received for any course.',
    },
  ]),
  documentRoutes: Object.freeze(Object.assign(Object.create(null), {
    'killed-in-action': [SERVICE_PROOF, ...COMMON_FRESH],
    'disabled-in-action': [SERVICE_PROOF, ...COMMON_FRESH],
    'died-in-service': [SERVICE_PROOF, ...COMMON_FRESH],
    'disabled-in-service': [SERVICE_PROOF, ...COMMON_FRESH],
    gallantry: [GALLANTRY_PROOF, ...COMMON_FRESH],
    'pbor-ex-servicemen': [PPO_ID, ...COMMON_FRESH],
    default: [],
    renewal: [
      { id: 'renewal-bonafide', label: 'Bonafide certificate (Annexure-1), signed by the Vice Chancellor, Principal, Dean, Registrar, Director or an equivalent officer', issuedBy: 'Institute or college', source: `${RENEWAL_DOCS} Annexure-1` },
      { id: 'renewal-undertaking', label: 'Instructions and certificate or undertaking from the student or the ex-serviceman (Annexure-2)', issuedBy: 'Student or ex-serviceman', source: `${RENEWAL_DOCS} Annexure-2` },
      { id: 'renewal-bank-linking', label: 'Aadhaar linking certificate completed and signed by the bank manager (Annexure-3, SBI or PNB only)', issuedBy: 'Bank manager', source: `${RENEWAL_DOCS} Annexure-3` },
      { id: 'renewal-marksheets', label: 'Original mark sheets of both semesters or the academic year issued by the university (computer-generated copies are not to be uploaded)', issuedBy: 'University', source: `${RENEWAL_DOCS}` },
      { id: 'renewal-university-certificate', label: 'Certificate signed by the university (Annexure-4), only for students whose mark sheets are issued on completion of the whole course', issuedBy: 'University', source: `${RENEWAL_DOCS} Annexure-4` },
      { id: 'renewal-bank-page', label: 'First page of the bank pass book or a cancelled cheque leaf, if the name and account number are printed', issuedBy: 'Student\'s bank', source: `${RENEWAL_DOCS}` },
      { id: 'renewal-aadhaar-card', label: 'Aadhaar card of the student showing name and address (uploaded only on the official portal)', issuedBy: null, source: `${RENEWAL_DOCS}` },
    ],
  })),
  warnings: Object.freeze([
    'This scheme is run by the Kendriya Sainik Board and applied for on the KSB portal. Its dates are the KSB\'s own; the only one published is the last date for fresh applications, 31 Dec 2026, from a KSB notice dated 1 Aug 2026. No dates are published for correction or verification steps.',
    'Hard-copy or paper applications are not accepted, and one candidate can apply for one course only. A fresh application is only for a student in the first year of the course; a student already selected applies for renewal after each academic year.',
    'The KSB says an observation raised by the Zila or Rajya Sainik Board or the KSB must be put right within 10 days or the system rejects the application automatically. Failure to upload any listed document leads to rejection.',
    'Fresh applications are processed and the merit list prepared from January to May. Renewals are processed through the year, so a status that shows pending can still be in progress. A status of New means the application has not yet been submitted: open it and press Save and Forward.',
    'There are 5500 scholarships a year (2750 for boys and 2750 for girls). Selection is by the priority category (1 to 6) and then the percentage in the Minimum Educational Qualification, with separate lists for boys and girls. Meeting the conditions does not guarantee an award.',
    'Scholarship for a course is paid for two to five years as per the length of the course. The first instalment is paid after selection; each later one needs a renewal application, with at least 50% in each semester or year and every subject passed in the first attempt, or the scholarship is closed for good.',
    'The amount from this scholarship together with any other scholarship or financial aid must not exceed the total amount available under this scheme.',
    'The KSB documents ask for Aadhaar, a bank certificate and bank pass book details, and an Aadhaar-seeded account is mandatory for payment. This guide never asks for any of them; upload them only on the official portal. The email and mobile number in the application must be the student\'s and should not be changed.',
    'For login problems the KSB says to contact the Zila Sainik Board or Rajya Sainik Board with the ESM card, PPO or discharge book. The 2018 FAQ is older than the other pages and describes a different application period (15 Aug to 15 Nov); follow the 2026-27 notice.',
    'Never share a password or an OTP, and never pay an agent. The scholarship is paid directly to the student\'s account.',
  ]),
  award(profile) {
    const perMonth = profile.gender === 'girl' ? 3000 : profile.gender === 'boy' ? 2500 : null;
    return {
      amountPerMonthRupees: perMonth,
      amountPerYearRupees: null,
      maxYears: null,
      note: 'Rs. 2500 a month for boys and Rs. 3000 a month for girls, paid annually to the selected students for two to five years as per the length of the course (the KSB page gives only the monthly rate and says it is paid annually, so no yearly figure is stated here). This is a scholarship for a professional degree and is separate from the education grant for children of ex-servicemen under the Armed Forces Flag Day Fund.',
      source: AMOUNT,
    };
  },
  history: Object.freeze([]),
});

/** The marks and entry rules differ for fresh and renewal applications, so the mode is passed to the criteria. */
export function guidePmssExServicemen(profile, options = {}) {
  const input = profile && typeof profile === 'object' && !Array.isArray(profile) ? profile : {};
  const mode = options.application?.isRenewal === true ? 'renewal' : 'fresh';
  return guideJourney(PMSS_EX_SERVICEMEN_SCHEME, { ...input, applicationType: input.applicationType ?? mode }, options);
}

export { portalFallback, printableChecklist };

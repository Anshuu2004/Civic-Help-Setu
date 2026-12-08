/**
 * National Overseas Scholarship for ST students (Ministry of Tribal Affairs), eligibility and selection timeline guide (#2314).
 *
 * Every rule below was read from an official document and points back at it. Anything that could not be read
 * from one is `null` and is shown as unknown. The rules are the Ministry guideline for 2021-22 to 2025-26 as changed for
 * the selection year 2026-27 by the Ministry's amendment dated 14.07.2026, which dropped post-doctoral research and
 * changed the selection order. The selection year 2026-27 application window (15 May to 30 June 2026) is over.
 *
 * Only the Ministry of Tribal Affairs scheme is covered. The Ministry of Social Justice and Empowerment runs a
 * separate National Overseas Scholarship for SC and other candidates; its pages could not be opened, so its rules are not here.
 */
import { guideJourney, portalFallback, printableChecklist } from './aicteScholarshipJourneyCore.js';

const GUIDELINE = 'https://tribal.nic.in/downloads/guidelines/NOS/RevisedGuidelinesNOS07102022.pdf';
const AMENDMENT = 'https://tribal.nic.in/downloads/guidelines/NOS/Amendment_NOS-2627.pdf';
const ADVERTISEMENT = 'https://tribal.nic.in/downloads/scholarship/NOS/Advertisement4InvitingApplicationsNOS2026-27.pdf';
const FAQ_2627 = 'https://tribal.nic.in/downloads/faqs/FAQsNOS2026-27.pdf';
const FAQ_2526 = 'https://tribal.nic.in/downloads/faqs/FAQs-NOS-2025-26.pdf';
const MANUAL_2627 = 'https://tribal.nic.in/downloads/faqs/InstrctionManuaNOSApplication2026-27.pdf';
const MOTA_PAGE = 'https://tribal.nic.in/Scholarship.aspx';
const NOS_PORTAL = 'https://overseas.tribal.gov.in/';
const GRIEVANCE = 'https://tribal.nic.in/Grievance/';
const MOSJE_PORTAL = 'https://nosmsje.gov.in/';

const answer = (v) => (v === true || v === false ? v : undefined);
const LEVELS = ['masters', 'phd'];

export const NOS_ST_SCHEME = Object.freeze({
  id: 'mota-national-overseas-scholarship-st',
  name: 'National Overseas Scholarship for ST students (Ministry of Tribal Affairs)',
  version: 1,
  administeredBy: 'Ministry of Tribal Affairs (Scholarship Division), with the Indian Embassies and Missions abroad (Ministry of External Affairs) paying the awardee. Central sector scheme; applied for on its own portal, not on the National Scholarship Portal',
  portal: 'National Overseas Scholarship portal (overseas.tribal.gov.in)',
  applyOn: "the National Overseas Scholarship portal of the Ministry of Tribal Affairs (overseas.tribal.gov.in)",
  decidedBy: "the Ministry of Tribal Affairs",
  applyStep: "Apply on the National Overseas Scholarship portal (overseas.tribal.gov.in) only in the window the Ministry announces, with the documents listed.",
  renewStep: "There is no renewal application under this scheme; an award is for one course. Report progress on the Ministry portal as the guideline requires.",
  lastVerifiedOn: '2026-12-05',
  guidelineVersion: 'Guideline 2021-22 to 2025-26, as amended for selection year 2026-27 (amendment dated 14.07.2026)',
  guidelineIsCurrent: true,
  cycle: Object.freeze({
    label: 'Selection year 2026-27: applications 15 May 2026 to 30 June 2026 (5:30 PM), per the Ministry advertisement; the closing day is treated as the last day, so the guide may show the window open for a few hours after 5:30 PM',
    opensOn: '2026-05-15',
    studentApplicationUntil: '2026-06-30',
    studentApplicationUntilTime: '17:30 IST',
    defectCorrectionUntil: null,
    instituteVerificationUntil: null,
    officerVerificationUntil: null,
  }),
  sources: Object.freeze([
    { label: 'NOS guideline, 2021-22 to 2025-26', url: GUIDELINE, readOn: '2026-12-05' },
    { label: 'Amendment for selection year 2026-27 (scanned letter, dated 14.07.2026)', url: AMENDMENT, readOn: '2026-12-05' },
    { label: 'Advertisement inviting applications, selection year 2026-27 (scanned notice)', url: ADVERTISEMENT, readOn: '2026-12-05' },
    { label: 'NOS FAQs for ST students, 2026-27', url: FAQ_2627, readOn: '2026-12-05' },
    { label: 'NOS FAQs for ST students, 2025-26 (previous year)', url: FAQ_2526, readOn: '2026-12-05' },
    { label: 'Ministry of Tribal Affairs scholarship page', url: MOTA_PAGE, readOn: '2026-12-05' },
    { label: 'Instruction manual for the online application, 2026-27 (the document table was read; the screen-by-screen steps were not)', url: MANUAL_2627, readOn: '2026-12-05' },
    { label: 'National Overseas Scholarship portal', url: NOS_PORTAL, readOn: null },
    { label: 'Ministry of Tribal Affairs grievance portal', url: GRIEVANCE, readOn: null },
    { label: 'Ministry of Social Justice and Empowerment NOS portal (separate scheme, not covered)', url: MOSJE_PORTAL, readOn: null },
  ]),
  criteria: Object.freeze([
    {
      id: 'covered-group',
      label: 'The student belongs to a group the scheme covers (a Scheduled Tribe, including a Particularly Vulnerable Tribal Group; check the notified list)',
      test: (p) => answer(p.inCoveredGroup),
      source: `${GUIDELINE} section 1; ${FAQ_2627} question 1`,
      whenNotMet: 'This scheme is for ST candidates. Candidates of other groups may be covered by a separate scheme of another Ministry, which this guide does not describe.',
      whenUnknown: 'Answer yes or no. The guide never asks which group, and never keeps a certificate.',
    },
    {
      id: 'course-level',
      label: 'Going abroad for a Master\'s or Ph.D. programme (bachelor level is not covered, and post-doctoral research was removed from selection year 2026-27)',
      test: (p) => (LEVELS.includes(p.level) ? true : typeof p.level === 'string' && p.level ? false : undefined),
      source: `${AMENDMENT} items i to iii; ${FAQ_2627} questions 1 and 36; ${GUIDELINE} section 2.1`,
      whenNotMet: 'Only Master\'s and Ph.D. programmes are covered for 2026-27.',
      whenUnknown: 'Say whether the programme is a Master\'s or a Ph.D.',
    },
    {
      id: 'age-limit',
      label: 'Within the age limit on 1 July of the selection year: 32 years for a Master\'s, 35 years for a Ph.D.',
      test: (p) => answer(p.withinAgeLimit),
      source: `${GUIDELINE} section 2.2 (i); ${FAQ_2627} question 4`,
      whenNotMet: 'The age limit is counted on 1 July of the selection year.',
      whenUnknown: 'Check the age on 1 July of the selection year against 32 (Master\'s) or 35 (Ph.D.).',
    },
    {
      id: 'minimum-marks',
      label: 'Scored at least 55% marks or equivalent grade in the qualifying degree (Bachelor\'s for a Master\'s, Master\'s for a Ph.D.)',
      test: (p) => answer(p.scoredAtLeast55),
      source: `${GUIDELINE} section 2.2 (i); ${FAQ_2627} question 4`,
      whenNotMet: 'The guideline names 55% as the minimum. Its note exempts a candidate already admitted to a top 1,000 institute, but the 2026-27 FAQ says candidates who have already joined cannot apply, and its table has no exemption; check the Ministry page.',
      whenUnknown: 'Check the percentage on the mark sheet, converting a CGPA with the formula of the institute.',
    },
    {
      id: 'family-income',
      label: 'Family income from all sources does not exceed Rs. 6,00,000 per annum (this does not apply to an orphan)',
      test: (p) => (p.orphan === true ? true : answer(p.incomeWithinLimit)),
      source: `${GUIDELINE} section 2.2 (iii); ${FAQ_2627} questions 5 to 9`,
      whenNotMet: 'The ceiling is Rs. 6,00,000 a year, counting both parents if both work, or the living parent. The income certificate must be for the financial year 2025-26 for this cycle.',
      whenUnknown: 'The income certificate decides this; check the figure on it.',
    },
    {
      id: 'one-child-one-award',
      label: 'Only one child of the same parents is applying or has received the scholarship, and the student has not received a National Overseas Scholarship before',
      test: (p) => answer(p.onlyOneChildAndFirstAward),
      source: `${GUIDELINE} section 2.2 (ii); ${FAQ_2627} question 4`,
      whenNotMet: 'Not more than one child of the same parents is eligible, and a person is eligible for one award only. A self-declaration is part of the application.',
      whenUnknown: 'Answer yes or no.',
    },
    {
      id: 'not-yet-joined',
      label: 'Has not yet joined the programme abroad',
      test: (p) => answer(p.notYetJoined),
      source: `${FAQ_2627} question 35; ${AMENDMENT} item iv`,
      whenNotMet: 'The 2026-27 FAQ says candidates who have already joined their course are not eligible.',
      whenUnknown: 'Answer whether the programme abroad has started.',
    },
    {
      id: 'offer-of-admission',
      label: 'Has an offer of admission from an institution abroad (the offer letter is on the list of documents to upload, and first priority goes to offers from the top 1,000 of the latest QS world ranking)',
      test: (p) => answer(p.hasOfferOfAdmission),
      source: `${GUIDELINE} sections 4.3 and 4.4; ${AMENDMENT} item iv; ${FAQ_2627} question 17`,
      whenNotMet: 'The offer letter is on the list of documents. The guideline lets vacant slots be filled by interview of other eligible candidates, but a selected candidate must join a top 1,000 institution within 2 years; check on the portal whether you can apply without an offer.',
      whenUnknown: 'Answer whether an offer letter has been received.',
    },
    {
      id: 'no-other-scholarship',
      label: 'Not receiving any other scholarship or financial assistance, from a Centre or State Government or from the university or institution, for the same study',
      test: (p) => answer(p.noOtherScholarship),
      source: `${GUIDELINE} section 3.2 note 2; ${FAQ_2627} questions 32 and 33`,
      whenNotMet: 'A student can have only one of a State and a Central scholarship, and assistance from the university makes a student ineligible.',
      whenUnknown: 'Check whether any other scholarship or assistance is received.',
    },
  ]),
  documentRoutes: Object.freeze({
    default: [
      { id: 'date-of-birth-certificate', label: 'Date of birth proof: 10th or matriculation certificate or birth certificate (no other certificate is accepted)', issuedBy: null, source: `${FAQ_2627} question 17` },
      { id: 'st-certificate', label: 'ST certificate from the competent authority, not below the rank of Tehsildar; the community name must match the latest Gazette notification exactly', issuedBy: 'Competent authority of the State or UT', source: `${FAQ_2627} questions 17 and 34; ${MANUAL_2627} document table` },
      { id: 'pvtg-certificate', label: 'PVTG certificate, only if applicable', issuedBy: 'Competent authority of the State or UT', source: `${FAQ_2627} question 17` },
      { id: 'photograph', label: 'Profile photo in .jpg or .jpeg, 50 KB to 100 KB', issuedBy: null, source: `${FAQ_2627} question 17` },
      { id: 'income-certificate', label: 'Annual family income certificate for the financial year 2025-26 (1 April 2025 to 31 March 2026); a monthly income certificate is not accepted', issuedBy: 'Competent authority of the State government, not below Tehsildar', source: `${FAQ_2627} questions 5 and 17` },
      { id: 'one-child-declaration', label: 'Declaration form for one child in one family', issuedBy: null, source: `${FAQ_2627} question 17` },
      { id: 'father-income-declaration', label: 'If the father is alive but his income is zero or not reported: a declaration in the prescribed form stating the reason (the application may be incomplete without it)', issuedBy: null, source: `${FAQ_2627} questions 7 and 17` },
      { id: 'father-death-certificate', label: 'Father\'s death certificate, only if the father has died', issuedBy: null, source: `${FAQ_2627} questions 8 and 17` },
      { id: 'parents-death-certificates', label: 'Death certificates of both parents, only for an orphan applicant', issuedBy: null, source: `${FAQ_2627} question 17` },
      { id: 'qualifying-marksheet', label: 'Graduation mark sheet for a Master\'s, post-graduation mark sheet for a Ph.D., with the CGPA to percentage conversion formula', issuedBy: 'University', source: `${FAQ_2627} question 17; ${GUIDELINE} section 4.3` },
      { id: 'offer-letter', label: 'Offer letter from the university or institution (if there are several, upload the one from the best QS-ranked institute or the one you intend to join)', issuedBy: 'University or institution abroad', source: `${FAQ_2627} questions 17 and 31` },
      { id: 'language-test-certificate', label: 'GRE, GMAT, TOEFL or IELTS certificate (listed in the FAQ; the guideline gives preference to those who have cleared such tests)', issuedBy: null, source: `${FAQ_2627} question 17; ${AMENDMENT} item vi` },
    ],
    'provisional-award': [
      { id: 'antecedent-form', label: 'Antecedent form', issuedBy: null, source: `${FAQ_2627} question 25` },
      { id: 'health-certificate', label: 'Health certificate', issuedBy: null, source: `${FAQ_2627} question 25` },
      { id: 'passport', label: 'Copy of passport', issuedBy: null, source: `${FAQ_2627} question 25` },
      { id: 'visa', label: 'Copy of visa', issuedBy: null, source: `${FAQ_2627} question 25` },
      { id: 'verification-report', label: 'Verification report for caste and income certificates from the State government or UT administration', issuedBy: 'State government or UT administration', source: `${FAQ_2627} question 25; the second page of ${AMENDMENT}` },
      { id: 'joining-report', label: 'Joining report, submitted after joining', issuedBy: null, source: `${FAQ_2627} question 25` },
    ],
    renewal: [],
  }),
  warnings: Object.freeze([
    'The selection year 2026-27 application window (15 May 2026 to 30 June 2026, 5:30 PM) is over. No dates for the next selection year were found; the Ministry announces them by an advertisement. Do not trust dates from anywhere else.',
    'Post-doctoral research is not covered from selection year 2026-27. Earlier cycles allowed it; the 2025-26 FAQ and the 2022 guideline are history, not current rules.',
    'There is no renewal application. An award is for one course; the maximum is 1 or 2 years for a Master\'s (by the course) and 4 years for a Ph.D., and a stay beyond that has no financial help except the air passage back to India.',
    'Meeting the conditions does not guarantee an award. There are about 20 awards a year (the number may vary): 17 ST and 3 PVTG, with 6 earmarked for women, and by field: 10 science, engineering, technology and mathematics, 4 management, economics, finance and law, 4 agriculture and medicine, 2 humanities and social science.',
    'Selection order for 2026-27: first, candidates with an offer from a top 1,000 QS institution who have not yet joined, ranked by the institute\'s QS rank (ties by marks); then, for vacant slots, a personal interview by an expert committee, with preference to those who cleared GRE, GMAT or TOEFL. A provisional list is put on the Ministry website. A provisional award letter comes first; a confirmation letter only after the documents are verified.',
    'A selected candidate must join a top 1,000 institution within 2 years of the award letter or the award is cancelled, and cannot change the course or the institute after the award.',
    'The scheme pays on reimbursement through the Indian Mission abroad; the Ministry does not pay tuition or visa fees in advance. The award starts from the date of the award letter, not earlier.',
    'This guide covers the Ministry of Tribal Affairs scheme only. The National Overseas Scholarship of the Ministry of Social Justice and Empowerment for SC and other candidates is a different scheme whose pages could not be opened; its rules are not shown.',
    'The Aadhaar number is mandatory for registering on the portal. This guide never asks for it; enter it only on the official portal.',
    'Queries and grievances: register on the Ministry of Tribal Affairs grievance portal named in the FAQ, or use the grievance module of the portal. Never share a password or an OTP, and never pay an agent.',
  ]),
  /** The benefit components from the guideline (section 3), at the rates in the 2021-22 to 2025-26 guideline. */
  award(profile) {
    const years = profile.level === 'phd' ? 4 : profile.level === 'masters' ? 2 : null;
    return {
      amountPerYearRupees: null,
      maxYears: years,
      components: [
        { id: 'maintenance-allowance', label: 'Annual maintenance allowance', usdPerYear: 15400, gbpPerYearUk: 9900, note: 'USD 15,400 in the US, GBP 9,900 in the United Kingdom; other countries at the USD or equivalent rate' },
        { id: 'contingency-and-equipment', label: 'Annual contingency and equipment allowance (books, apparatus, study tour, thesis binding)', usdPerYear: 1532, gbpPerYearUk: 1116, note: 'USD 1,532 in the US, GBP 1,116 in the United Kingdom; other countries at the USD or equivalent rate' },
        { id: 'tuition-and-fees', label: 'Tuition fees and other compulsory non-refundable fees, as per actuals', note: 'as per actuals' },
        { id: 'visa-fees', label: 'Visa fees, in Indian rupees, as per actuals and poll tax where applicable', note: 'as per actuals' },
        { id: 'medical-insurance', label: 'Medical insurance premium, as charged (the Mission checks that it is reasonable)', note: 'as per actuals' },
        { id: 'air-passage', label: 'Air passage from India to the nearest place to the institution and back, economy class, shortest route', note: 'as per actuals' },
        { id: 'local-travel', label: 'Local travel: second class rail fare from the port to the place of study and back, or the nearest equivalent', note: 'as per actuals' },
        { id: 'incidental-journey', label: 'Incidental journey expenses', usdUpTo: 20 },
      ],
      note: 'Maximum duration is the length of the course or: Master\'s 1 or 2 years by the course, Ph.D. 4 years. The amounts are those in the 2021-22 to 2025-26 guideline; the 2026-27 amendment says all other conditions stand unchanged. A student who comes to India for studies or field work is paid at the JRF or SRF rate of the National Fellowship for ST students for that time (not shown here). Payments are made through the Indian Embassy or Mission abroad, as reimbursement.',
      source: `${GUIDELINE} sections 3.1 and 3.2; ${AMENDMENT} item iii`,
    };
  },
  history: Object.freeze([
    { version: 1, author: null, reviewer: null, changed: ['level', 'selection order'], reason: 'Selection year 2026-27: post-doctoral research removed; first priority now goes to candidates with an offer who have not yet joined (earlier it went to candidates already pursuing studies abroad); clauses (b) and (d) of para 4.4 were omitted and clause (e) now says verification is through the State or UT.', sourceUrl: AMENDMENT, verifiedOn: '2026-12-05' },
  ]),
});

export function guideNationalOverseas(profile, options) {
  return guideJourney(NOS_ST_SCHEME, profile, options);
}

export { portalFallback, printableChecklist };

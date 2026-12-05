/**
 * INSPIRE-SHE (Scholarship for Higher Education) guide: eligibility and yearly continuation (#2317).
 *
 * Every rule below was read from an official DST document and points back at it. Anything that could not be read
 * from one is `null` and is shown as unknown. INSPIRE-SHE is run by the Department of Science and Technology on its own
 * portal, not on the National Scholarship Portal.
 */
import { guideJourney, portalFallback, printableChecklist } from './aicteScholarshipJourneyCore.js';

const FAQ = 'https://www.online-inspire.gov.in/Content/SHEFAQs2024.pdf';
const FAQ_DST_COPY = 'https://www.dst.gov.in/static/uploads/2025/12/a28b0d6854c920583e09a567c34d2773.pdf';
const POST_OFFER = 'https://www.online-inspire.gov.in/Content/SHEPostofferImplementationGuidelines2024.pdf';
const HOME = 'https://online-inspire.gov.in/';
const APPLY_GUIDE = 'https://www.online-inspire.gov.in/readwritedata/RequiredDocumentList/Guidelines%20for%20filling%20up%20Online%20Application.pdf';

const answer = (v) => (v === true || v === false ? v : undefined);
const ROUTES = ['class-xii-top-1-percent', 'jee-or-neet-rank', 'kvpy-selected', 'ntse-jbnsts-or-olympiad'];

const COMMON_DOCS = [
  { id: 'class-xii-marksheet', label: 'Class XII mark sheet (mandatory)', issuedBy: 'Board', source: `${FAQ} Q.8` },
  { id: 'class-x-marksheet', label: 'Class X mark sheet or certificate, as proof of date of birth (mandatory)', issuedBy: 'Board', source: `${FAQ} Q.8` },
  { id: 'endorsement-certificate', label: 'Endorsement certificate in the prescribed format, signed by the Principal of the College, the Director of the Institute or the Registrar of the University (mandatory)', issuedBy: 'Principal, Director or Registrar', source: `${FAQ} Q.8` },
  { id: 'eligibility-note', label: 'Eligibility note or advisory note, only if your State or Central Board provided one (not mandatory)', issuedBy: 'State or Central Board', source: `${FAQ} Q.8` },
];
const RANK_DOC = { id: 'rank-certificate', label: 'Certificate of the rank or award in JEE (Main), JEE (Advanced), NEET, KVPY, JBNSTS, NTSE or an International Olympiad, for the route you apply under (mandatory)', issuedBy: 'Examining body', source: `${FAQ} Q.8` };

export const INSPIRE_SHE_SCHEME = Object.freeze({
  id: 'inspire-she',
  name: 'INSPIRE Scholarship for Higher Education (INSPIRE-SHE)',
  version: 1,
  administeredBy: 'Department of Science and Technology (DST), Ministry of Science and Technology, under the INSPIRE programme',
  portal: 'INSPIRE web portal (online-inspire.gov.in). Not the National Scholarship Portal',
  lastVerifiedOn: '2026-12-05',
  guidelineVersion: 'SHE FAQs and Post-Offer Implementation Guidelines (the files named 2024 on the INSPIRE portal; the FAQ has a copy uploaded to dst.gov.in in December 2025)',
  guidelineIsCurrent: true,
  cycle: Object.freeze({
    label: 'Call for Applications under INSPIRE-SHE (2025), as shown on online-inspire.gov.in on 2026-12-05',
    opensOn: '2026-11-07',
    studentApplicationUntil: '2026-12-07',
    defectCorrectionUntil: null,
    instituteVerificationUntil: null,
    officerVerificationUntil: null,
  }),
  sources: Object.freeze([
    { label: 'SHE FAQs (INSPIRE portal)', url: FAQ, readOn: '2026-12-05' },
    { label: 'SHE FAQs, copy uploaded to dst.gov.in in December 2025', url: FAQ_DST_COPY, readOn: '2026-12-05' },
    { label: 'SHE Post-Offer Implementation Guidelines', url: POST_OFFER, readOn: '2026-12-05' },
    { label: 'INSPIRE portal home page (call for applications)', url: HOME, readOn: '2026-12-05' },
    { label: 'Detailed instructions for the online application (an old copy that still refers to a 2013 closing date; not used for any rule)', url: APPLY_GUIDE, readOn: '2026-12-05' },
  ]),
  criteria: Object.freeze([
    {
      id: 'eligible-route',
      applies: 'fresh',
      label: 'Within the top 1% of the Class XII marks of a State or Central Board, or within the eligible rank in JEE or NEET (AIPMT), or selected under KVPY, or an NTSE or JBNSTS scholar or International Olympiad medallist',
      test: (p) => (ROUTES.includes(p.route) ? true : p.route === 'none' ? false : undefined),
      source: `${FAQ} Q.2`,
      whenNotMet: 'The scholarship is only for students in these groups.',
      whenUnknown: 'Choose the group that applies. Whether you are within the top 1% of your Board is shown by your Board\'s data; the guide never asks for the marks.',
    },
    {
      id: 'listed-science-course',
      applies: 'both',
      label: 'Studying one of the listed natural and basic science subjects at B.Sc., B.S., B.Sc. with Research (4 years) or Integrated M.Sc. or M.S. level (at M.Sc. level the list is longer)',
      test: (p) => answer(p.courseInListedScience),
      source: `${FAQ} Q.3 and Q.22`,
      whenNotMet: 'Engineering, medicine, agriculture, computer science and other courses outside the list are not supported, and M.Tech is not supported.',
      whenUnknown: 'Check your subject against the list in the FAQ.',
    },
    {
      id: 'regular-mode',
      applies: 'both',
      label: 'The course is not in distance education mode at an Open University',
      test: (p) => (p.distanceMode === true ? false : p.distanceMode === false ? true : undefined),
      source: `${FAQ} Q.3`,
      whenNotMet: 'Courses in distance education mode at the Open Universities are not supported.',
      whenUnknown: 'Say whether the course is in distance mode.',
    },
    {
      id: 'age-17-to-22',
      applies: 'fresh',
      label: 'Aged between 17 and 22 years',
      test: (p) => answer(p.ageInRange),
      source: `${FAQ} Q.27`,
      whenNotMet: 'The FAQ says students in the age group 17 to 22 years can apply.',
      whenUnknown: 'Check your age. The guide does not ask for a date of birth.',
    },
    {
      id: 'same-year-as-class-xii',
      applies: 'fresh',
      label: 'Completed Class XII in the year of the call and enrolled in the science degree in the same year',
      test: (p) => answer(p.enrolledInYearOfClassXII),
      source: `${FAQ} Q.6`,
      whenNotMet: 'Only candidates who completed Class XII in the year and enrolled in the same year can apply.',
      whenUnknown: 'Check the year you passed Class XII and the year you enrolled.',
    },
    {
      id: 'no-other-scholarship',
      applies: 'both',
      label: 'Not receiving a scholarship from any other State or Central Government source at the same time',
      test: (p) => answer(p.noOtherScholarship),
      source: `${FAQ} Q.26`,
      whenNotMet: 'One cannot take a scholarship from more than one source at once. If the offer is found to be held with another scholarship it is withdrawn and the amount received must be returned.',
      whenUnknown: 'Check whether any other scholarship is received.',
    },
    {
      id: 'passed-first-attempt-with-minimum',
      applies: 'continuing',
      label: 'Passed all subjects of the last annual examination (or both semesters) in the first attempt, with at least 60% marks or at least 7.0 CGPA on a 10-point scale (in the major or honours subject for B.Sc. Hons)',
      test: (p) => answer(p.passedFirstAttemptWithMinimum),
      source: `${POST_OFFER} sections 6 b and 6 c; ${FAQ} Q.20`,
      whenNotMet: 'The scholarship for the next year is not released. The guideline and the FAQ differ on when it can resume, so read both on the official page.',
      whenUnknown: 'Check your last result. Marks are not converted between percentage and CGPA.',
    },
    {
      id: 'allowed-change-only',
      applies: 'continuing',
      label: 'Have not changed the subject or the college or university, except in B.Sc. first year among the identified subjects, or to another college of the same university',
      test: (p) => answer(p.noDisallowedChange),
      source: `${POST_OFFER} section 3`,
      whenNotMet: 'For any other change the scholarship is not given and cannot be restored.',
      whenUnknown: 'Check whether you changed subject or college.',
    },
    {
      id: 'no-break-before-msc',
      applies: 'continuing',
      label: 'If moving to the M.Sc.: joined it straight after the B.Sc. in a listed subject, with no break of a year or more',
      test: (p) => (p.movingToMsc === true ? answer(p.noBreakBeforeMsc) : p.movingToMsc === false ? true : undefined),
      source: `${POST_OFFER} section 4; ${FAQ} Q.22 and Q.23`,
      whenNotMet: 'The scholarship is discontinued after a break of one year or more between B.Sc. and M.Sc.',
      whenUnknown: 'Say whether you are moving to the M.Sc. now.',
    },
    {
      id: 'reports-on-time',
      applies: 'continuing',
      label: 'Performance Report and mark sheet for each completed year submitted together, within 12 months of the year ending June',
      test: (p) => answer(p.reportsSubmittedOnTime),
      source: `${POST_OFFER} section 7; ${FAQ} Q.15`,
      whenNotMet: 'After 12 months no document is considered, and if a scholar does not submit for two consecutive years the offer is withdrawn.',
      whenUnknown: 'Check the dates on which you submitted your yearly reports.',
    },
    {
      id: 'within-tenure',
      applies: 'continuing',
      label: 'Within the maximum tenure of five years (or until the M.Sc. is complete, whichever is earlier)',
      test: (p) => (Number.isInteger(p.yearOfStudy) ? p.yearOfStudy >= 1 && p.yearOfStudy <= 5 : undefined),
      source: `${POST_OFFER} section 6 e; ${FAQ} Q.5`,
      whenNotMet: 'The scholarship runs for at most five years.',
      whenUnknown: 'Enter the year of the scholarship you are in.',
    },
  ]),
  documentRoutes: Object.freeze({
    'class-xii-top-1-percent': [...COMMON_DOCS],
    'jee-or-neet-rank': [...COMMON_DOCS, RANK_DOC],
    'kvpy-selected': [...COMMON_DOCS, RANK_DOC],
    'ntse-jbnsts-or-olympiad': [...COMMON_DOCS, RANK_DOC],
    default: [...COMMON_DOCS],
    renewal: [
      { id: 'performance-report', label: 'Performance Report for the completed year in the prescribed format, signed by the Head of Institution, who states whether the scholarship should be continued', issuedBy: 'Head of Institution (Vice-Chancellor, Registrar or Dean of Science for a university; Principal, Vice-Principal, Proctor or Officer-in-Charge for a college)', source: `${FAQ} Q.14; ${POST_OFFER} section 7` },
      { id: 'yearly-marksheet', label: 'Self-attested mark sheet of the completed year (annual, or both semesters in one file). Provisional mark sheets are not accepted', issuedBy: 'College or university', source: `${FAQ} Q.14 and Q.18; ${POST_OFFER} section 7` },
      { id: 'msc-enrolment-form', label: 'M.Sc. enrolment form in the prescribed format, only in the year you join the M.Sc.', issuedBy: 'M.Sc. institution', source: `${FAQ} Q.22` },
      { id: 'mentorship-report', label: 'Project Completion Certificate and Research Project Report in the prescribed format, to claim the Rs. 20,000 mentorship grant for the year', issuedBy: 'Research supervisor (mentor)', source: `${POST_OFFER} section 8` },
    ],
  }),
  warnings: Object.freeze([
    'Apply and upload documents only on the INSPIRE web portal (online-inspire.gov.in). This is a Department of Science and Technology scheme; it is not applied for on the National Scholarship Portal.',
    'The portal home page shows the call as "INSPIRE-SHE (2025)", from 7 November 2026 to 7 December 2026 (23:59 hrs IST). The guide does not know the date the notice was published, and the pages read give no correction or verification windows, so those dates are shown as not announced.',
    'Only 12,000 scholarships are announced a year, and selection is on a Board Inclusive Model within that number. Meeting the conditions does not guarantee an award. On average the selection takes at least four months from the last date of the application, and incomplete applications are summarily rejected.',
    'Every offer is provisional until the first-year mark sheet is submitted. The scholarship for the first two years is paid together in the second year; later years are paid after the yearly Performance Report and mark sheet are approved. It usually takes 3-4 months to release payment after approval.',
    'The guideline and the FAQ differ on what happens after a failed year: the FAQ says that year is forfeited and the scholarship resumes the next year if the performance is within the norm, and the guideline says the next year is not paid but the one after can be. Read both on the official pages.',
    'The scholarship is paid by direct benefit transfer to a new State Bank of India savings account in the scholar\'s name, whose details are uploaded on the portal within 6 months of the provisional offer or the offer is cancelled. This guide never asks for bank or Aadhaar details; give them only on the official portal.',
    'The portal home page lists a notice titled "Closure of Online web-portal for INSPIRE-SHE Legacy Batches 2013, 2014, 2015, 2016, 2017 & 2018". The notice itself was not read, so its terms are not described here.',
    'If payment has not come five months after approval of the documents, the FAQ says to write to inspire.prog-dst@nic.in (written as inspire[dot]prog-dst[at]nic[dot]in in FAQ Q.19). Never share a password or an OTP, and never pay an agent.',
  ]),
  award(profile) {
    const y = Number.isInteger(profile.yearOfStudy) ? profile.yearOfStudy : null;
    return {
      amountPerYearRupees: 80000,
      components: [
        { name: 'Scholarship', amountPerYearRupees: 60000, note: 'Rs. 5000 a month' },
        { name: 'Summer research mentorship grant', amountPerYearRupees: 20000, note: 'Claimed with a Project Completion Certificate and Research Project Report (6 to 8 weeks, one project a year, no group projects)' },
      ],
      maxYears: y !== null && y >= 1 && y <= 5 ? 6 - y : null,
      note: 'Valued at Rs. 80,000 a year: Rs. 60,000 as the scholarship and Rs. 20,000 as the mentorship grant. The maximum tenure is five years from the first year of the degree, or until the M.Sc. is complete, whichever is earlier.',
      source: `${FAQ} Q.1, Q.4 and Q.5`,
    };
  },
  history: Object.freeze([]),
});

/** The shared core words its closing text for the National Scholarship Portal; INSPIRE-SHE is on its own portal. */
function adapt(journey) {
  return {
    ...journey,
    disclaimer: journey.disclaimer.replace('the National Scholarship Portal and AICTE', 'the Department of Science and Technology on the INSPIRE portal'),
    nextSteps: journey.nextSteps.map((s) => s
      .replace('Renew on the National Scholarship Portal with the promotion certificate and the bonafide letter from your institute.', 'Continuation is not a yearly application: upload the Performance Report and mark sheet for the completed year together on the INSPIRE portal.')
      .replace('Apply on the National Scholarship Portal, then ask your institute to verify the application.', 'Apply on the INSPIRE portal and have the endorsement certificate signed by your college or university.')
      .replace('New student applications are closed. Only the steps still open can be done:', 'New student applications are closed. These steps are still open:')),
  };
}

export function guideInspireShe(profile, options = {}) {
  const stage = profile?.stage;
  const criteria = INSPIRE_SHE_SCHEME.criteria.filter((c) => (stage === 'applying' ? c.applies !== 'continuing' : stage === 'continuing' ? c.applies !== 'fresh' : true));
  return adapt(guideJourney({ ...INSPIRE_SHE_SCHEME, criteria }, profile, options));
}

export { portalFallback, printableChecklist };

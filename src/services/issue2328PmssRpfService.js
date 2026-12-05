/**
 * Prime Minister's Scholarship Scheme (PMSS) for the wards of serving and retired RPF / RPSF personnel (#2328).
 * Run by the Security Directorate, Railway Board, Ministry of Railways, under the National Defence Fund, and
 * applied for on the National Scholarship Portal.
 *
 * Every rule below was read from an official document and points back at it. Anything that could not be read
 * from one is `null` and is shown as unknown. The only guideline on the portal is the one issued for 2022-23 and
 * onwards, so the record marks it as not confirmed current.
 */
import { guideJourney, portalFallback, printableChecklist } from './aicteScholarshipJourneyCore.js';

const GUIDELINE = 'https://scholarships.gov.in/public/schemeGuidelines/MORB_GL.pdf';
const FAQ = 'https://scholarships.gov.in/public/FAQ/FAQs_1198.pdf';
const NSP_LISTING = 'https://scholarships.gov.in/All-Scholarships';

const answer = (v) => (v === true || v === false ? v : undefined);

/** The four categories of the guideline's order of preference (section 8). */
export const PMSS_RPF_ROUTES = Object.freeze({
  'died-in-encounter-or-election': 'I',
  'died-in-service': 'II',
  'retired-personnel': 'III',
  'serving-personnel': 'IV',
});

const MEQ_MARKSHEET = { id: 'meq-marksheet', label: 'Scanned copy of the mark sheet or grade card of the Minimum Entry Qualification (10+2, diploma or graduation, as the case may be)', issuedBy: 'Board, university or institution', source: `${GUIDELINE} section 10.1` };
const PPO = { id: 'ppo-discharge', label: 'Copy of the PPO or discharge certificate or book', issuedBy: 'Railway Protection Force / RPSF record office', source: `${GUIDELINE} section 10.1` };
const SERVICE_CERT = { id: 'service-certificate', label: 'Service certificate in the format of Annexure II, issued by the office of the serving person (it also states that the ward has not had PMSS for another course, and carries attested photographs of the employee and the ward)', issuedBy: 'RPF Post In-charge or Company Commander, verified by the DSC/Sr. DSC/Commandant', source: `${GUIDELINE} section 10.1 and Annexure II` };

export const PMSS_RPF_SCHEME = Object.freeze({
  id: 'pmss-rpf-rpsf',
  name: 'Prime Minister\'s Scholarship Scheme for wards of RPF/RPSF personnel (Ministry of Railways)',
  version: 1,
  administeredBy: 'Security Directorate, Railway Board, Ministry of Railways (central-sector scheme under the National Defence Fund; Zonal Railways and RPSF verify applications; the Director General RPF decides admissibility)',
  portal: 'National Scholarship Portal (scholarships.gov.in)',
  lastVerifiedOn: '2026-12-05',
  guidelineVersion: 'Detailed guidelines for 2022-23 and onwards (Security Directorate, Ministry of Railways), the one linked from the portal; no newer one was found',
  applyOn: 'the National Scholarship Portal',
  decidedBy: 'the Security Directorate, Railway Board, Ministry of Railways (the Director General RPF decides admissibility)',
  applyStep: 'Apply on the National Scholarship Portal and upload the documents; the institute verifies the application, then the Zonal Railway or RPSF.',
  renewStep: 'Renew on the National Scholarship Portal using your application ID, with the previous class mark sheet or proof of promotion and a certificate from the college that you are pursuing the course.',
  guidelineIsCurrent: false,
  schemeClass: 'Merit-based scheme, as the portal lists it',
  cycle: Object.freeze({
    label: 'Academic Year 2026-27, as listed on scholarships.gov.in on 2026-12-05',
    opensOn: '2026-06-01',
    studentApplicationUntil: '2026-12-31',
    defectCorrectionUntil: '2027-01-15',
    instituteVerificationUntil: '2027-01-15',
    officerVerificationUntil: '2027-01-31',
  }),
  sources: Object.freeze([
    { label: 'Ministry of Railways PMSS guidelines for 2022-23 and onwards, with annexures and FAQ (English and Hindi)', url: GUIDELINE, readOn: '2026-12-05' },
    { label: 'Ministry of Railways PMSS FAQ on the National Scholarship Portal', url: FAQ, readOn: '2026-12-05' },
    { label: 'Scheme dates on the National Scholarship Portal', url: NSP_LISTING, readOn: '2026-12-05' },
  ]),
  criteria: Object.freeze([
    {
      id: 'eligible-group',
      label: 'A dependent ward or widow of an RPF or RPSF person below the rank of gazetted officer who is serving, is retired, died in service, or died in harness in an encounter with terrorists or criminals while protecting railway property or passengers or during election work',
      test: (p) => (Object.hasOwn(PMSS_RPF_ROUTES, p.route) ? true : p.route === 'none' ? false : undefined),
      source: `${GUIDELINE} sections 1 and 8`,
      whenNotMet: 'The scheme is for dependent wards and widows of RPF/RPSF personnel only.',
      whenUnknown: 'Choose the group that applies. The guide keeps only the group, never a rank, a service number or a certificate.',
    },
    {
      id: 'course',
      label: 'Pursuing a professional degree in regular mode in India from the guideline\'s list of courses (master degrees are not eligible except MBA and MCA)',
      test: (p) => (p.professionalCourseOnList === false || p.regularMode === false || p.studyingInIndia === false ? false : p.professionalCourseOnList === true && p.regularMode === true && p.studyingInIndia === true ? true : undefined),
      source: `${GUIDELINE} section 3 and Annexure-I`,
      whenNotMet: 'Courses off the list, other master degrees, distance learning and study abroad are not eligible, and PMSS can be had for one course only.',
      whenUnknown: 'Check the course against Annexure-I of the guideline, and that it is regular mode and in India.',
    },
    {
      id: 'institute-aishe',
      label: 'The institute, college or university is registered with AISHE and has an AISHE code',
      test: (p) => answer(p.instituteHasAisheCode),
      source: `${GUIDELINE} sections 4 and 10`,
      whenNotMet: 'Only institutes, universities and colleges having an AISHE code are permitted.',
      whenUnknown: 'Ask the institute whether it is registered with AISHE.',
    },
    {
      id: 'marks',
      label: 'A new applicant has at least 60% marks or equivalent grade in the Minimum Entry Qualification',
      test: (p) => (p.applicationType === 'renewal' ? true : p.applicationType === 'fresh' ? answer(p.meqAtLeast60) : undefined),
      source: `${GUIDELINE} sections 4 and 9`,
      whenNotMet: 'At least 60% in the entry qualification is needed for the initial sanction. The entry qualification is 12th standard for MBBS, B.E./B.Tech (10+2 or diploma), BBA, BCA and B.Sc (Ag); graduation for MBA, B.Ed and MCA.',
      whenUnknown: 'Check the marks on the mark sheet of the entry qualification.',
    },
    {
      id: 'fresh-admission-year',
      label: 'A new applicant took regular admission in the year applied for',
      test: (p) => (p.applicationType === 'renewal' ? true : p.applicationType === 'fresh' ? answer(p.admittedThisYear) : undefined),
      source: `${GUIDELINE} section 4`,
      whenNotMet: 'Students who took regular admission in the year are the only ones eligible for that year\'s PMSS. A later-year student who already holds the scholarship renews.',
      whenUnknown: 'Say whether this is a fresh application or a renewal, and the year of admission.',
    },
    {
      id: 'passed-class',
      label: 'A renewal applicant passed the current class in the same academic year and has not discontinued the course',
      test: (p) => (p.applicationType === 'fresh' ? true : p.applicationType === 'renewal' ? answer(p.passedClassSameYear) : undefined),
      source: `${GUIDELINE} section 11`,
      whenNotMet: 'A student who does not pass the current class in the same academic year, or discontinues the course, is disqualified from further renewal.',
      whenUnknown: 'Check the result of the previous class.',
    },
    {
      id: 'two-wards-only',
      label: 'This is one of at most two wards of the RPF/RPSF person to receive the scholarship',
      test: (p) => answer(p.withinTwoWardsPerFamily),
      source: `${GUIDELINE} section 4 and ${FAQ} question 2`,
      whenNotMet: 'The scholarship is admissible for only two wards per family.',
      whenUnknown: 'Check whether more than one other ward of the family already holds it.',
    },
    {
      id: 'not-availed-before',
      label: 'Has not had PMSS for another course',
      test: (p) => answer(p.notAvailedPmssBefore),
      source: `${GUIDELINE} section 3 and Annexure II`,
      whenNotMet: 'PMSS can be availed for one course only, and the service certificate states that the ward has not had it before.',
      whenUnknown: 'Say whether PMSS was ever received for any course.',
    },
  ]),
  documentRoutes: Object.freeze(Object.assign(Object.create(null), {
    'died-in-encounter-or-election': [PPO, MEQ_MARKSHEET],
    'died-in-service': [PPO, MEQ_MARKSHEET],
    'retired-personnel': [PPO, MEQ_MARKSHEET],
    'serving-personnel': [SERVICE_CERT, MEQ_MARKSHEET],
    default: [],
    renewal: [
      { id: 'latest-service-certificate', label: 'Latest service certificate in the format of Annexure II (wards of serving personnel only)', issuedBy: 'RPF Post In-charge or Company Commander', source: `${GUIDELINE} section 10.1 renewal` },
      { id: 'previous-class-marksheet', label: 'Scanned copy of the previous class mark sheet or grade card, or proof of promotion to the next class issued by the competent authority', issuedBy: 'University or institution', source: `${GUIDELINE} section 10.1 renewal` },
      { id: 'institute-result-certificate', label: 'Certificate from the college or institute giving the result of the previous class or semester and showing that the student is pursuing the course', issuedBy: 'College or institute', source: `${GUIDELINE} section 10.3` },
    ],
  })),
  warnings: Object.freeze([
    'Apply only on the National Scholarship Portal and only in the notified window. The guideline\'s own schedule is marked tentative and gives 2021 dates, so it is not used; the dates here are those on the portal listing.',
    'The only guideline on the portal is the one issued for 2022-23 and onwards. It is not confirmed to be the current one for 2026-27, so check the Ministry of Railways page and the portal before you rely on the amount, the quota or the course list.',
    'The guideline is not consistent about Aadhaar: one part says it is optional for students (enrolment ID or passbook), another makes a bank account seeded with Aadhaar mandatory for payment. This guide never asks for Aadhaar, bank details or a mobile number; enter them only on the official portal.',
    'There are 150 scholarships for an academic session, half (75) reserved for girls. The quota is shared between Zonal Railways and RPSF, and a shortfall in one gender is not filled from the other. Fresh selection is by order of preference of category (I to IV) and then the percentage in the entry qualification. Meeting the conditions does not guarantee an award.',
    'Two verifications follow the application: the institute nodal officer (a permanent or regular employee of the institute), then the Zonal Nodal Officer. Only verified applications are considered.',
    'False information means the remaining scholarship is forfeited, the amount paid must be refunded with interest, and no further application from that RPF/RPSF person is entertained. A student who does not pass the current class in the same academic year or discontinues the course is disqualified from renewal.',
    'Never share a password or an OTP, and never pay an agent. The scholarship is paid by DBT through PFMS to the student\'s account.',
  ]),
  award(profile) {
    const perMonth = profile.gender === 'girl' ? 3000 : profile.gender === 'boy' ? 2500 : null;
    return {
      amountPerMonthRupees: perMonth,
      amountPerYearRupees: null,
      maxYears: null,
      note: 'Rs. 2500 a month for male students and Rs. 3000 a month for female students, for two to five years as per the length of the course, paid after approval of the DG/RPF in order of merit each year. The guideline states the monthly rate only, so no yearly figure is stated here. Fresh selectees also get a personal letter from the Prime Minister.',
      source: `${GUIDELINE} sections 5, 6 and 7`,
    };
  },
  history: Object.freeze([]),
});

/** The marks and admission rules differ for fresh and renewal applications, so the mode is passed to the criteria. */
export function guidePmssRpf(profile, options = {}) {
  const input = profile && typeof profile === 'object' && !Array.isArray(profile) ? profile : {};
  const mode = options.application?.isRenewal === true ? 'renewal' : 'fresh';
  return guideJourney(PMSS_RPF_SCHEME, { ...input, applicationType: input.applicationType ?? mode }, options);
}

export { portalFallback, printableChecklist };

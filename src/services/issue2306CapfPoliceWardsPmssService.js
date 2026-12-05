/**
 * Prime Minister's Scholarship Scheme (PMSS) for the wards of Central Armed Police Forces (CAPF), Assam Rifles
 * and States/UTs Police personnel martyred in terror or Naxal attacks (#2306, #2326).
 * Run by the Welfare and Rehabilitation Board (WARB), Ministry of Home Affairs, under the National Defence Fund,
 * and applied for on the National Scholarship Portal.
 *
 * Every rule below was read from an official document and points back at it. Anything that could not be read
 * from one is `null` and is shown as unknown. The guideline is the revised one for Academic Year 2026-27.
 */
import { guideJourney, portalFallback, printableChecklist } from './aicteScholarshipJourneyCore.js';

const GUIDELINE = 'https://scholarships.gov.in/public/schemeGuidelines/warb/PMSS_Guidelines_1197_3001-2023-24.pdf';
const FAQ = 'https://scholarships.gov.in/public/FAQ/FAQonPMSSS.pdf';
const NSP_LISTING = 'https://scholarships.gov.in/All-Scholarships';
const WARB_SITE = 'https://www.warb-mha.gov.in';

const answer = (v) => (v === true || v === false ? v : undefined);

/** Category letters are those of the guideline, para 4(i) and 4(ii). */
export const PMSS_ROUTES = Object.freeze({
  'killed-in-action': 'A',
  'disabled-in-action': 'B',
  'died-attributable': 'C',
  'disabled-in-service': 'D',
  gallantry: 'E',
  'retired-pbor': 'F',
  'serving-pbor': 'G',
  'state-police-martyred': 'State/UT Police',
});

const BONAFIDE = { id: 'bonafide', label: 'Bonafide certificate issued by the institute or college', issuedBy: 'Institute or college', source: `${GUIDELINE} para 8(E)` };
const MEQ_MARKSHEET = { id: 'meq-marksheet', label: 'Duly attested scanned copy of the mark sheet of the Minimum Entry Qualification (10+2, diploma or graduation, or equivalent)', issuedBy: 'Board, university or institution', source: `${GUIDELINE} para 8(E)` };
const PPO = { id: 'ppo-discharge', label: 'PPO or discharge certificate or book', issuedBy: 'Force or record office', source: `${GUIDELINE} para 8(E)(II)(a)` };
const DISABILITY = { id: 'disability-certificate', label: 'Disability certificate', issuedBy: 'Competent medical authority', source: `${GUIDELINE} para 8(E)(II)(b)` };
const DEATH = { id: 'death-certificate', label: 'Death certificate', issuedBy: 'Registrar of births and deaths', source: `${GUIDELINE} para 8(E)(II)(c)` };
const GALLANTRY = { id: 'gallantry-certificate', label: 'Certificate of the gallantry award', issuedBy: 'Awarding authority', source: `${GUIDELINE} para 8(E)(II)(d)` };
const SERVICE_CERT = { id: 'service-certificate', label: 'Service certificate in the format of Annexure-A', issuedBy: 'Head of Office (H.O.O.) of the serving person', source: `${GUIDELINE} para 8(E)(I)` };

export const PMSS_CAPF_POLICE_SCHEME = Object.freeze({
  id: 'pmss-capf-ar-police',
  name: 'Prime Minister\'s Scholarship Scheme for wards of CAPF, Assam Rifles and States/UTs Police personnel',
  version: 1,
  administeredBy: 'Welfare and Rehabilitation Board (WARB), Ministry of Home Affairs (central-sector scheme under the National Defence Fund; the Joint Secretary (Police-II) decides on admissibility)',
  portal: 'National Scholarship Portal (scholarships.gov.in)',
  lastVerifiedOn: '2026-12-05',
  guidelineVersion: 'MHA revised guidelines for Academic Year 2026-27',
  applyOn: 'the National Scholarship Portal',
  decidedBy: 'the Welfare and Rehabilitation Board, Ministry of Home Affairs (the Joint Secretary (Police-II) decides admissibility)',
  applyStep: 'Apply on the National Scholarship Portal and upload the documents; the institute verifies the application, then the force or State nodal officer.',
  renewStep: 'Renew on the National Scholarship Portal with the bonafide certificate and the attested mark sheet of the previous year (and a service certificate for a ward of serving CAPF or Assam Rifles personnel).',
  guidelineIsCurrent: true,
  schemeClass: 'Merit-based scholarship scheme, as the guideline classes it',
  cycle: Object.freeze({
    label: 'Academic Year 2026-27, as listed on scholarships.gov.in on 2026-12-05',
    opensOn: '2026-06-01',
    studentApplicationUntil: '2026-12-31',
    defectCorrectionUntil: '2027-01-15',
    instituteVerificationUntil: '2027-01-15',
    officerVerificationUntil: '2027-01-31',
  }),
  sources: Object.freeze([
    { label: 'MHA PMSS guideline for Academic Year 2026-27 (a scanned PDF)', url: GUIDELINE, readOn: '2026-12-05' },
    { label: 'PMSS FAQ on the National Scholarship Portal (older than the 2026-27 guideline)', url: FAQ, readOn: '2026-12-05' },
    { label: 'Scheme dates on the National Scholarship Portal', url: NSP_LISTING, readOn: '2026-12-05' },
    { label: 'Welfare and Rehabilitation Board, MHA (named in the guideline)', url: WARB_SITE, readOn: null },
  ]),
  criteria: Object.freeze([
    {
      id: 'eligible-group',
      label: 'A ward of a CAPF or Assam Rifles person (below officer rank) who was killed in action, was disabled in action, died or was disabled due to causes attributable to Government service, holds a gallantry award, or is retired or serving; or a ward of a State/UT Police person martyred in a terror or Naxal attack',
      test: (p) => (Object.hasOwn(PMSS_ROUTES, p.route) ? true : p.route === 'none' ? false : undefined),
      source: `${GUIDELINE} paras 3 and 4`,
      whenNotMet: 'The scheme is meant for wards and widows of uniformed or combat CAPF, Assam Rifles and State/UT Police personnel only. Wards of civilian employees and of other forces are not eligible.',
      whenUnknown: 'Choose the group that applies. The guide keeps only the group, never a rank, a service number or a certificate.',
    },
    {
      id: 'course',
      label: 'Pursuing a first professional degree in India in regular mode (for example BE, B.Tech, MBBS, BDS, B.Ed, BBA, BCA, B.Pharma, B.Sc Nursing or Agriculture, MBA or MCA)',
      test: (p) => (p.firstProfessionalDegree === false || p.regularMode === false || p.studyingInIndia === false ? false : p.firstProfessionalDegree === true && p.regularMode === true && p.studyingInIndia === true ? true : undefined),
      source: `${GUIDELINE} paras 8(B) and 10 and Appendix-I`,
      whenNotMet: 'Diploma courses, other master degrees, a second professional course, correspondence or distance study and study abroad are not eligible.',
      whenUnknown: 'Check the course against Appendix-I of the guideline, and that it is regular mode and in India.',
    },
    {
      id: 'institute-approved',
      label: 'The college is approved under the UGC Act or recognised by AICTE (with NBA accredited courses for engineering degrees), or approved by the Medical Council of India for medical degrees',
      test: (p) => answer(p.instituteApproved),
      source: `${GUIDELINE} para 10`,
      whenNotMet: 'A student admitted to a college that is not approved or recognised is not eligible.',
      whenUnknown: 'Check the approval of the college with the regulator.',
    },
    {
      id: 'marks',
      label: 'A new applicant has at least 60% in the Minimum Entry Qualification; a renewal applicant passed each year with at least 50%',
      test: (p) => (p.applicationType === 'renewal' ? answer(p.passedYearWith50) : p.applicationType === 'fresh' ? answer(p.meqAtLeast60) : undefined),
      source: `${GUIDELINE} para 3(A)(III) and para 8(A)`,
      whenNotMet: 'The guideline sets 60% in the entry qualification for new applicants and 50% in each later year for renewals. For CBSE class XII, the best five subjects out of 500 are counted.',
      whenUnknown: 'Say whether this is a fresh application or a renewal, and answer the marks question for it.',
    },
    {
      id: 'year-of-entry',
      label: 'A new applicant is in the first year of the course (or entered the second year by lateral entry after a diploma)',
      test: (p) => (p.applicationType === 'renewal' ? true : p.applicationType === 'fresh' ? answer(p.firstYearOrLateralEntry) : undefined),
      source: `${GUIDELINE} para 8(A) note and ${FAQ} question 16`,
      whenNotMet: 'A fresh application is for a student at entry to the course. Later-year students apply only as a renewal if they already hold the scholarship.',
      whenUnknown: 'Say whether this is a fresh application or a renewal, and the year of entry.',
    },
    {
      id: 'two-wards-only',
      label: 'This is one of at most two children of the family who receive the scholarship',
      test: (p) => answer(p.withinTwoChildrenPerFamily),
      source: `${GUIDELINE} para 4 note (IV)`,
      whenNotMet: 'The scholarship is admissible for only two children per family.',
      whenUnknown: 'Check whether more than one other child of the family already holds it.',
    },
    {
      id: 'not-availed-before',
      label: 'Has not already availed a scholarship under PMSS',
      test: (p) => answer(p.notAvailedPmssBefore),
      source: `${GUIDELINE} para 10`,
      whenNotMet: 'A student who already availed PMSS is not eligible again, and a fresh admission after changing course or college leads to rejection forever.',
      whenUnknown: 'Say whether PMSS was ever received for any course.',
    },
    {
      id: 'one-merit-scholarship',
      label: 'Does not hold another merit-based scholarship (a welfare-based one is allowed alongside)',
      test: (p) => answer(p.noOtherMeritScholarship),
      source: `${GUIDELINE} para 11`,
      whenNotMet: 'PMSS is classed as merit-based, and a student can hold only one scholarship from each of the merit-based and welfare-based categories.',
      whenUnknown: 'Check whether any other merit-based scholarship is received.',
    },
  ]),
  documentRoutes: Object.freeze(Object.assign(Object.create(null), {
    'killed-in-action': [PPO, DEATH, MEQ_MARKSHEET, BONAFIDE],
    'disabled-in-action': [PPO, DISABILITY, MEQ_MARKSHEET, BONAFIDE],
    'died-attributable': [PPO, DEATH, MEQ_MARKSHEET, BONAFIDE],
    'disabled-in-service': [PPO, DISABILITY, MEQ_MARKSHEET, BONAFIDE],
    gallantry: [PPO, GALLANTRY, MEQ_MARKSHEET, BONAFIDE],
    'retired-pbor': [PPO, MEQ_MARKSHEET, BONAFIDE],
    'serving-pbor': [SERVICE_CERT, MEQ_MARKSHEET, BONAFIDE],
    'state-police-martyred': [
      { id: 'state-martyrdom-certificate', label: 'Certificate from the concerned State Government stating that the State/UT Police person was killed in terror or Naxal violence (mandatory)', issuedBy: 'State or UT Government', source: `${GUIDELINE} para 8(E)` },
      { ...MEQ_MARKSHEET, source: `${FAQ} question 10` },
      { ...BONAFIDE, source: `${FAQ} question 10` },
    ],
    default: [],
    renewal: [
      { id: 'previous-year-marksheet', label: 'Duly attested mark sheet of the professional course for the previous academic year', issuedBy: 'University or institution', source: `${GUIDELINE} para 8(E) renewal` },
      { ...BONAFIDE, source: `${GUIDELINE} para 8(E) renewal` },
      { ...SERVICE_CERT, label: 'Latest service certificate in the format of Annexure-A (serving CAPF/AR personnel only)', source: `${GUIDELINE} para 8(E) renewal` },
    ],
  })),
  warnings: Object.freeze([
    'Apply only on the National Scholarship Portal and only in the notified window. The guideline proposes 01.06.2026 to 31.10.2026 for student applications, but the portal listing read on 2026-12-05 shows 31-12-2026; the portal listing is what this guide follows.',
    'The guideline makes the Aadhaar number (or an Enrolment ID, or a parent\'s Aadhaar for a minor), an Aadhaar-seeded bank account, a mobile number and an e-mail address mandatory. This guide never asks for them; enter them only on the official portal.',
    'Selection for a fresh application is by order of preference of category, then percentage in the entry qualification, then age (higher age preferred), then the parent\'s rank (lower rank preferred). There are 2000 new scholarships a year (1000 boys, 1000 girls) plus 500 for State/UT Police wards (250 each), and the boy and girl quotas cannot be swapped. Meeting the conditions does not guarantee an award.',
    'Category G (serving personnel) is subject to the availability of scholarships.',
    'Incomplete applications and missing documents lead to rejection. If ineligibility is found at any stage the scholarship is cancelled without notice, disciplinary action can follow and the student can be barred from Central Government scholarships for five years. A scholarship got by false information must be refunded with interest.',
    'A student who changes course or college after selection and takes fresh admission in a later year loses the scholarship for good. The guideline allows a grace period of one year only for a delay in applying for a renewal.',
    'An application can be withdrawn any time up to the close of the second-level (force nodal officer) verification, and applied for again. Defective marking continues for every reason except a change of scheme.',
    'The guideline and the older FAQ give different telephone numbers for WARB, and the FAQ says no other scholarship may be held while the guideline allows one welfare-based scholarship alongside. Follow the 2026-27 guideline and check the WARB site for contact details.',
    'Never share a password or an OTP, and never pay an agent. The scholarship is paid by DBT to the student\'s Aadhaar-seeded bank account.',
  ]),
  award(profile) {
    const rate = profile.gender === 'girl' ? { perMonth: 3000, perYear: 36000 } : profile.gender === 'boy' ? { perMonth: 2500, perYear: 30000 } : null;
    return {
      amountPerMonthRupees: rate?.perMonth ?? null,
      amountPerYearRupees: rate?.perYear ?? null,
      maxYears: null,
      note: 'Rs. 3000 a month for girls (Rs. 36,000) and Rs. 2500 a month for boys (Rs. 30,000), paid annually after selection, for up to five years depending on the length of the course. Fresh selectees also get a personal letter from the Prime Minister.',
      source: `${GUIDELINE} paras 5, 6 and 7`,
    };
  },
  history: Object.freeze([]),
});

/** The marks and entry rules differ for fresh and renewal applications, so the mode is passed to the criteria. */
export function guidePmssCapfPolice(profile, options = {}) {
  const input = profile && typeof profile === 'object' && !Array.isArray(profile) ? profile : {};
  const mode = options.application?.isRenewal === true ? 'renewal' : 'fresh';
  return guideJourney(PMSS_CAPF_POLICE_SCHEME, { ...input, applicationType: input.applicationType ?? mode }, options);
}

export { portalFallback, printableChecklist };

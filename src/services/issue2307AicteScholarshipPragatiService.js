/**
 * AICTE PRAGATI scholarship for girl students: eligibility and renewal navigator (#2307).
 *
 * Every rule below was read from an official document and points back at it. Anything that could not be read
 * from one is `null` and is shown as unknown. The guideline PDFs on the National Scholarship Portal for this scheme
 * are the July 2020 (2020-21) versions, so `guidelineIsCurrent` is false and the guide says so.
 */
import { guideJourney, portalFallback, printableChecklist } from './aicteScholarshipJourneyCore.js';

const NSP_GUIDELINE_DEGREE = 'https://scholarships.gov.in/public/schemeGuidelines/AICTE/AICTE_2010_G.pdf';
const NSP_GUIDELINE_DIPLOMA = 'https://scholarships.gov.in/public/schemeGuidelines/AICTE/AICTE_2011_G.pdf';
const NSP_LISTING = 'https://scholarships.gov.in/All-Scholarships';
const AICTE_PAGE = 'https://aicte.gov.in/schemes/students-development-schemes/Pragati/General-Instructions';

const answer = (v) => (v === true || v === false ? v : undefined);
const entryRoute = (p) => (p.entry === 'first-year' || p.entry === 'lateral' ? true : p.entry === 'other' ? false : undefined);

export const PRAGATI_SCHEME = Object.freeze({
  id: 'aicte-pragati',
  name: 'AICTE PRAGATI scholarship scheme for girl students',
  version: 1,
  administeredBy: 'All India Council for Technical Education (AICTE), Student Development Cell',
  portal: 'National Scholarship Portal (scholarships.gov.in)',
  lastVerifiedOn: '2026-12-05',
  guidelineVersion: 'July 2020 (academic year 2020-21)',
  guidelineIsCurrent: false,
  cycle: Object.freeze({
    label: 'Academic Year 2026-27, as listed on scholarships.gov.in on 2026-12-05',
    opensOn: '2026-06-01',
    studentApplicationUntil: '2026-12-31',
    defectCorrectionUntil: '2027-01-15',
    instituteVerificationUntil: '2027-01-15',
    officerVerificationUntil: '2027-01-31',
  }),
  sources: Object.freeze([
    { label: 'PRAGATI guideline, degree (July 2020)', url: NSP_GUIDELINE_DEGREE, readOn: '2026-12-05' },
    { label: 'PRAGATI guideline, diploma (July 2020)', url: NSP_GUIDELINE_DIPLOMA, readOn: '2026-12-05' },
    { label: 'Scheme dates on the National Scholarship Portal', url: NSP_LISTING, readOn: '2026-12-05' },
    { label: 'AICTE PRAGATI instructions page', url: AICTE_PAGE, readOn: null },
  ]),
  criteria: Object.freeze([
    {
      id: 'girl-candidate',
      label: 'The applicant is a girl student',
      test: (p) => answer(p.isGirl),
      source: `${NSP_GUIDELINE_DEGREE} section 2.0`,
      whenNotMet: 'PRAGATI is for girl students only.',
      whenUnknown: 'Answer whether the applicant is a girl student.',
    },
    {
      id: 'admission-year',
      label: 'Admitted to the first year, or to the second year through lateral entry',
      test: entryRoute,
      source: `${NSP_GUIDELINE_DEGREE} section 2.0`,
      whenNotMet: 'The guideline covers first-year and lateral-entry second-year admissions only.',
      whenUnknown: 'Say whether the admission is first year or lateral entry.',
    },
    {
      id: 'aicte-approved-institute',
      label: 'The institute and course are AICTE approved',
      test: (p) => answer(p.instituteAicteApproved),
      source: `${NSP_GUIDELINE_DEGREE} section 2.0`,
      whenNotMet: 'The institute must be AICTE approved for the year.',
      whenUnknown: 'Check that the institute is AICTE approved.',
    },
    {
      id: 'family-income',
      label: 'Family income from all sources is not more than Rs. 8 lakh a year in the financial year of the application',
      test: (p) => answer(p.incomeWithinLimit),
      source: `${NSP_GUIDELINE_DEGREE} section 2.0`,
      whenNotMet: 'The guideline sets a ceiling of Rs. 8 lakh a year.',
      whenUnknown: 'The income certificate decides this; check the figure on it.',
    },
    {
      id: 'two-girls-per-family',
      label: 'No more than two girl children from the family are eligible',
      test: (p) => (Number.isInteger(p.girlsFromFamilyApplying) && p.girlsFromFamilyApplying >= 1 ? p.girlsFromFamilyApplying <= 2 : undefined),
      source: `${NSP_GUIDELINE_DEGREE} section 2.0`,
      whenNotMet: 'At most two girl children per family are eligible.',
      whenUnknown: 'Say how many girls from the family are applying.',
    },
    {
      id: 'study-gap',
      label: 'The gap between passing the qualifying examination and admission is not more than two years',
      test: (p) => answer(p.gapAtMostTwoYears),
      source: `${NSP_GUIDELINE_DEGREE} section 11.0, item 1`,
      whenNotMet: 'The guideline allows a gap of two years at most.',
      whenUnknown: 'Count the years between the qualifying examination and admission.',
    },
    {
      id: 'no-other-assistance',
      label: 'Not receiving another scholarship, stipend or salary during the course',
      test: (p) => answer(p.noOtherAssistance),
      source: `${NSP_GUIDELINE_DEGREE} section 11.0, item 6`,
      whenNotMet: 'Other financial assistance during the course ends the scholarship and the amount has to be refunded to AICTE.',
      whenUnknown: 'Check whether any other scholarship or stipend is received.',
    },
  ]),
  documentRoutes: Object.freeze({
    default: [
      { id: 'income-certificate', label: 'Family income certificate issued by the State or UT government', issuedBy: 'State or UT government', source: `${NSP_GUIDELINE_DEGREE} section 2.0` },
      { id: 'qualifying-marksheet', label: 'Mark sheet of the qualifying examination (10+2 or equivalent for degree, 10th or equivalent for diploma)', issuedBy: 'Board or institution', source: `${NSP_GUIDELINE_DEGREE} section 7.0` },
    ],
    renewal: [
      { id: 'promotion-proof', label: 'Passing certificate or mark sheet showing promotion to the next year', issuedBy: 'Institute', source: `${NSP_GUIDELINE_DEGREE} section 10.0` },
      { id: 'head-letter', label: 'Letter from the Head of the Institution', issuedBy: 'Head of the institution', source: `${NSP_GUIDELINE_DEGREE} section 10.0` },
    ],
  }),
  warnings: Object.freeze([
    'Apply only on the National Scholarship Portal and only in the notified window. Applications are invited once a year.',
    'Incomplete applications are rejected; only applications verified by the institute are considered.',
    'Never share a password or an OTP, and never pay an agent. The scholarship is paid by DBT to the awardee.',
    'The number of scholarships is limited and selection is by merit; meeting the conditions does not guarantee an award.',
    'A student who fails or drops out in a later year is not eligible for further scholarship, and a student who is not promoted forfeits it.',
  ]),
  award(profile) {
    const years = profile.level === 'diploma' ? (profile.entry === 'lateral' ? 2 : 3) : profile.level === 'degree' ? (profile.entry === 'lateral' ? 3 : 4) : null;
    return {
      amountPerYearRupees: 50000,
      maxYears: profile.entry === 'first-year' || profile.entry === 'lateral' ? years : null,
      note: 'A lump sum for fees, a computer, books and similar costs. No separate hostel or medical grant. Paid yearly by DBT.',
      source: `${NSP_GUIDELINE_DEGREE} section 4.0 and ${NSP_GUIDELINE_DIPLOMA} section 4.0`,
    };
  },
  history: Object.freeze([]),
});

export function guidePragati(profile, options) {
  return guideJourney(PRAGATI_SCHEME, profile, options);
}

export { portalFallback, printableChecklist };

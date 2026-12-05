/**
 * AICTE SWANATH scholarship guide for orphaned students and wards of those lost in service (#2309).
 *
 * Every rule below was read from an official document and points back at it. Anything that could not be read
 * from one is `null` and is shown as unknown. The guideline on the National Scholarship Portal for this scheme is the May 2025 version.
 */
import { guideJourney, portalFallback, printableChecklist } from './aicteScholarshipJourneyCore.js';

const NSP_GUIDELINE = 'https://scholarships.gov.in/public/schemeGuidelines/AICTE/AICTE_3039_G.pdf';
const NSP_GUIDELINE_ALT = 'https://scholarships.gov.in/public/schemeGuidelines/AICTE/AICTE_3038_G.pdf';
const NSP_LISTING = 'https://scholarships.gov.in/All-Scholarships';
const AICTE_PAGE = 'https://aicte.gov.in/schemes/students-development-schemes/Swanath/General-Instructions';

const answer = (v) => (v === true || v === false ? v : undefined);
const GROUPS = ['orphan', 'parent-died-covid', 'shaheed-ward', 'parent-critical-illness-or-disability'];

const COMMON_DOCS = [
  { id: 'bonafide', label: 'Bonafide certificate from the institute', issuedBy: 'Institute', source: `${NSP_GUIDELINE} section 10.0` },
  { id: 'marksheets', label: '10+2 or equivalent and 10th mark sheets (degree), or 10th or equivalent mark sheet (diploma)', issuedBy: 'Board or institution', source: `${NSP_GUIDELINE} section 10.0` },
];
const CATEGORY_DOC = { id: 'category-certificate', label: 'Category certificate (SC, ST or OBC-NCL), only if you belong to one of these categories', issuedBy: 'Competent authority', source: `${NSP_GUIDELINE} section 10.0` };
const INCOME_DOC = { id: 'income-certificate', label: 'Current-year income certificate stating that family income is less than Rs. 8 lakh', issuedBy: 'Competent authority', source: `${NSP_GUIDELINE} section 10.0` };

export const SWANATH_SCHEME = Object.freeze({
  id: 'aicte-swanath',
  name: 'AICTE SWANATH scholarship scheme',
  version: 1,
  administeredBy: 'All India Council for Technical Education (AICTE), Student Development Cell',
  portal: 'National Scholarship Portal (scholarships.gov.in)',
  lastVerifiedOn: '2026-12-05',
  guidelineVersion: 'May 2025',
  guidelineIsCurrent: true,
  cycle: Object.freeze({
    label: 'Academic Year 2026-27, as listed on scholarships.gov.in on 2026-12-05',
    opensOn: '2026-06-01',
    studentApplicationUntil: '2026-12-31',
    defectCorrectionUntil: '2027-01-15',
    instituteVerificationUntil: '2027-01-15',
    officerVerificationUntil: '2027-01-31',
  }),
  sources: Object.freeze([
    { label: 'SWANATH guideline (May 2025)', url: NSP_GUIDELINE, readOn: '2026-12-05' },
    { label: 'SWANATH guideline, second copy on the portal (May 2025)', url: NSP_GUIDELINE_ALT, readOn: null },
    { label: 'Scheme dates on the National Scholarship Portal', url: NSP_LISTING, readOn: '2026-12-05' },
    { label: 'AICTE SWANATH instructions page', url: AICTE_PAGE, readOn: null },
  ]),
  criteria: Object.freeze([
    {
      id: 'eligible-group',
      label: 'An orphan, a student whose parent(s) died of Covid-19, a ward of Armed Forces or Central Paramilitary Forces personnel martyred in action, or a student whose parent has a critical life-threatening disease or died or was severely disabled (above 80%) in an accident',
      test: (p) => (GROUPS.includes(p.route) ? true : p.route === 'none' ? false : undefined),
      source: `${NSP_GUIDELINE} section 2.0, item 1`,
      whenNotMet: 'The scheme covers these four groups only.',
      whenUnknown: 'Choose the group that applies. The guide keeps only the group name, never a certificate or a diagnosis.',
    },
    {
      id: 'family-income',
      label: 'Family income from all sources is not more than Rs. 8 lakh a year in the financial year of the application',
      test: (p) => answer(p.incomeWithinLimit),
      source: `${NSP_GUIDELINE} section 2.0, item 2`,
      whenNotMet: 'The guideline sets a ceiling of Rs. 8 lakh a year.',
      whenUnknown: 'The income certificate decides this; check the figure on it.',
    },
    {
      id: 'current-course',
      label: 'Currently studying a degree or diploma in regular mode in the 1st to 4th year at an AICTE approved institute and course',
      test: (p) => (p.instituteAicteApproved === false || p.regularMode === false ? false : p.instituteAicteApproved === true && p.regularMode === true ? true : undefined),
      source: `${NSP_GUIDELINE} section 2.0, item 3`,
      whenNotMet: 'The course must be regular mode at an AICTE approved institute.',
      whenUnknown: 'Check that the institute is AICTE approved and the course is regular mode.',
    },
    {
      id: 'no-other-scholarship',
      label: 'Not a recipient of any Central Government, State Government or AICTE sponsored scholarship',
      test: (p) => answer(p.noOtherScholarship),
      source: `${NSP_GUIDELINE} section 2.0, item 4`,
      whenNotMet: 'Another scholarship rules the student out, and receiving other assistance later ends this one with a refund to AICTE.',
      whenUnknown: 'Check whether any other scholarship is received.',
    },
  ]),
  documentRoutes: Object.freeze({
    orphan: [
      { id: 'parents-death-or-tehsildar', label: 'Death certificates of both parents (if available), or a certificate from the Tehsildar or SDM in the format given in Annexure I of the guideline', issuedBy: 'Registrar, or Tehsildar / SDM', source: `${NSP_GUIDELINE} section 10.0 A` },
      ...COMMON_DOCS,
      CATEGORY_DOC,
    ],
    'parent-died-covid': [
      { id: 'covid-death-certificate', label: 'Death certificate of the father, mother or both, stating that the death was due to Covid-19', issuedBy: 'Registrar', source: `${NSP_GUIDELINE} section 10.0 B` },
      { ...INCOME_DOC, label: 'If one parent is alive: current-year income certificate stating that family income is less than Rs. 8 lakh' },
      ...COMMON_DOCS,
      CATEGORY_DOC,
    ],
    'shaheed-ward': [
      { id: 'death-certificate', label: 'Death certificate', issuedBy: 'Registrar', source: `${NSP_GUIDELINE} section 10.0 C` },
      { id: 'shaheed-certificate', label: 'Shaheed certificate issued by the Armed Forces or Central Paramilitary Forces', issuedBy: 'Armed Forces or Central Paramilitary Forces', source: `${NSP_GUIDELINE} section 10.0 C` },
      ...COMMON_DOCS,
      INCOME_DOC,
      CATEGORY_DOC,
    ],
    'parent-critical-illness-or-disability': [
      { id: 'unlisted', label: 'The guideline lists no documents for this group. Follow the application form on the portal', issuedBy: null, source: `${NSP_GUIDELINE} section 10.0` },
    ],
    default: [],
    renewal: [
      { id: 'promotion-certificate', label: 'Promotion certificate', issuedBy: 'Institute', source: `${NSP_GUIDELINE} section 8.0` },
      { id: 'bonafide', label: 'Bonafide certificate from the Head of the institute', issuedBy: 'Head of the institute', source: `${NSP_GUIDELINE} section 8.0` },
    ],
  }),
  warnings: Object.freeze([
    'Apply only on the National Scholarship Portal and only in the notified window. Applications are invited once a year.',
    'The guideline makes the Aadhaar number mandatory on the application. This guide never asks for it; enter it only on the official portal.',
    'Selection is by merit of the qualifying examination, with a limit of 2000 scholarships a year (1000 degree, 1000 diploma). Meeting the conditions does not guarantee an award.',
    'Incomplete applications are rejected. A student who fails or drops out in a later year is not eligible for further scholarship, and one who is not promoted or does not renew in time forfeits it.',
    'Never share a password or an OTP, and never pay an agent. The scholarship is paid by DBT to the awardee.',
    'Questions about the merit list must be raised within one month of its publication, and about non-payment from a wrong account number within six months.',
  ]),
  award(profile) {
    const year = Number.isInteger(profile.yearOfStudy) ? profile.yearOfStudy : null;
    let maxYears = null;
    if (year && profile.level === 'degree' && year >= 1 && year <= 4) maxYears = 5 - year;
    if (year && profile.level === 'diploma' && year >= 1 && year <= 3) maxYears = 4 - year;
    return {
      amountPerYearRupees: 50000,
      maxYears,
      note: 'A lump sum for college fee, a computer, stationery, books, equipment and software. No separate hostel or medical grant. Paid yearly by DBT.',
      source: `${NSP_GUIDELINE} section 4.0`,
    };
  },
  history: Object.freeze([]),
});

export function guideSwanath(profile, options) {
  return guideJourney(SWANATH_SCHEME, profile, options);
}

export { portalFallback, printableChecklist };

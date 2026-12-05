/**
 * Financial assistance for the education of the wards of Beedi, Cine, IOMC, LSDM and Mica workers (#2305, #2325).
 * Run by the Ministry of Labour and Employment (Directorate General of Labour Welfare) and applied for on the
 * National Scholarship Portal. Pre-matric and post-matric are two schemes on the portal with different dates.
 *
 * Every rule below was read from an official document and points back at it. Anything that could not be read
 * from one is `null` and is shown as unknown.
 */
import { guideJourney, portalFallback, printableChecklist } from './aicteScholarshipJourneyCore.js';

const GUIDELINE = 'https://scholarships.gov.in/public/schemeGuidelines/Labour_Ministry_Guidelines_of_scholarhsips%20schemes.pdf';
const FAQ = 'https://scholarships.gov.in/public/FAQ/MinistryofLabour_FAQ.pdf';
const NSP_LISTING = 'https://scholarships.gov.in/All-Scholarships';

const answer = (v) => (v === true || v === false ? v : undefined);
const WORKER_GROUPS = ['beedi', 'cine', 'iomc', 'lsdm', 'mica'];

/** Rupees a year by level, from section 5 of the guideline. */
export const LABOUR_AMOUNTS = Object.freeze({
  'class-1-4': 1000,
  'class-5-8': 1500,
  'class-9': 2000,
  'class-10': 2000,
  'class-11-12': 3000,
  iti: 6000,
  polytechnic: 6000,
  degree: 6000,
  professional: 25000,
});

const CYCLE_POST_MATRIC = Object.freeze({
  label: 'Post-matric, Academic Year 2026-27, as listed on scholarships.gov.in on 2026-12-05',
  opensOn: '2026-06-01',
  studentApplicationUntil: '2026-12-31',
  defectCorrectionUntil: '2027-01-15',
  instituteVerificationUntil: '2027-01-15',
  officerVerificationUntil: '2027-01-31',
});

const CYCLE_PRE_MATRIC = Object.freeze({
  label: 'Pre-matric, Academic Year 2026-27, as listed on scholarships.gov.in on 2026-12-05',
  opensOn: '2026-06-01',
  studentApplicationUntil: '2026-10-31',
  defectCorrectionUntil: '2026-11-30',
  instituteVerificationUntil: '2026-11-30',
  officerVerificationUntil: '2026-12-15',
});

const DOCS = [
  { id: 'worker-identity-card', label: 'Valid identity card of the Beedi, Cine, IOMC, LSDM or Mica worker (for mine workers the FAQ names the Form B register number)', issuedBy: null, source: `${GUIDELINE} section 4` },
  { id: 'income-certificate', label: 'Income certificate showing family income within the ceiling', issuedBy: 'Competent authority of the district or tehsil', source: `${GUIDELINE} section 4` },
];

export const LABOUR_WELFARE_SCHEME = Object.freeze({
  id: 'labour-welfare-education',
  name: 'Financial assistance for education to the wards of Beedi, Cine, IOMC, LSDM and Mica workers (Ministry of Labour and Employment)',
  version: 1,
  administeredBy: 'Ministry of Labour and Employment, Directorate General of Labour Welfare (central-sector scheme; the Welfare Commissioners act as State Nodal Officers)',
  portal: 'National Scholarship Portal (scholarships.gov.in)',
  lastVerifiedOn: '2026-12-05',
  guidelineVersion: 'Ministry of Labour guideline on the National Scholarship Portal (undated; refers to the Cabinet Secretariat O.M. dated 12.11.2025)',
  applyOn: 'the National Scholarship Portal',
  decidedBy: 'the Ministry of Labour and Employment (Directorate General of Labour Welfare) through the National Scholarship Portal',
  applyStep: 'Apply on the National Scholarship Portal in the window for your scheme (pre-matric or post-matric), then ask your institute to verify the application.',
  renewStep: "Renew on the National Scholarship Portal with the Link Renewal Application option; your name, gender and date of birth must match last year's application.",
  guidelineIsCurrent: true,
  schemeClass: 'Welfare-based scholarship scheme, as the guideline classes it',
  cycle: CYCLE_POST_MATRIC,
  cycles: Object.freeze({ 'post-matric': CYCLE_POST_MATRIC, 'pre-matric': CYCLE_PRE_MATRIC }),
  sources: Object.freeze([
    { label: 'Ministry of Labour guideline for the Beedi/Cine/IOMC/LSDM scholarship (English and Hindi)', url: GUIDELINE, readOn: '2026-12-05' },
    { label: 'Ministry of Labour FAQ on the National Scholarship Portal', url: FAQ, readOn: '2026-12-05' },
    { label: 'Pre-matric and post-matric dates on the National Scholarship Portal', url: NSP_LISTING, readOn: '2026-12-05' },
  ]),
  criteria: Object.freeze([
    {
      id: 'worker-group',
      label: 'A parent is a Beedi, Cine, Iron Ore, Manganese Ore and Chrome Ore mine (IOMC), Limestone and Dolomite mine (LSDM) or Mica worker (contract and home-based workers are included)',
      test: (p) => (WORKER_GROUPS.includes(p.route) ? true : p.route === 'none' ? false : undefined),
      source: `${GUIDELINE} section 2, item 1`,
      whenNotMet: 'The scheme covers the children of these five groups of workers only.',
      whenUnknown: 'Choose the group of worker that applies. The guide keeps only the group name, never a card number.',
    },
    {
      id: 'six-months-service',
      label: 'The parent has at least six months of service as such a worker',
      test: (p) => answer(p.parentSixMonthsService),
      source: `${GUIDELINE} section 2, item 1`,
      whenNotMet: 'The guideline asks for at least six months of service.',
      whenUnknown: 'Check the service shown on the worker\'s identity card.',
    },
    {
      id: 'family-income',
      label: 'Family income is within Rs. 21,000 a month (Rs. 2,52,000 a year)',
      test: (p) => answer(p.incomeWithinLimit),
      source: `${GUIDELINE} section 2, item 2`,
      whenNotMet: 'The guideline sets a ceiling of Rs. 21,000 a month or Rs. 2,52,000 a year. (The older FAQ lists lower ceilings; the guideline is the one to follow.)',
      whenUnknown: 'The income certificate decides this; check the figure on it.',
    },
    {
      id: 'qualifying-exam',
      label: 'Passed the last qualifying examination in the first attempt, or was promoted to the next class',
      test: (p) => answer(p.passedFirstAttemptOrPromoted),
      source: `${GUIDELINE} section 2, item 3`,
      whenNotMet: 'The last qualifying examination must have been passed in the first attempt (or the student promoted).',
      whenUnknown: 'Check the result of the last examination.',
    },
    {
      id: 'regular-recognised-institute',
      label: 'In regular (not correspondence) admission at a recognised Government or Government-aided institute in India',
      test: (p) => (p.instituteRecognisedGovtOrAided === false || p.regularMode === false ? false : p.instituteRecognisedGovtOrAided === true && p.regularMode === true ? true : undefined),
      source: `${GUIDELINE} section 2, items 3 and 4`,
      whenNotMet: 'The course must be regular mode at a recognised Government or Government-aided institute; correspondence study is not eligible.',
      whenUnknown: 'Check that the institute is recognised and Government or Government-aided, and the course is regular mode.',
    },
    {
      id: 'not-repeating-class',
      label: 'Not repeating a class (a scholarship is given for one year in any class)',
      test: (p) => answer(p.notRepeatingClass),
      source: `${GUIDELINE} section 2, item 12(c)`,
      whenNotMet: 'A student who repeats a class gets no scholarship for the second or later year in that class.',
      whenUnknown: 'Say whether this is the first year in this class.',
    },
    {
      id: 'new-stage-or-field',
      label: 'Not studying the same stage again in another subject (for example B.Sc. after B.Com.) and not moving to a different professional line after finishing one (for example LL.B. after B.Tech.)',
      test: (p) => answer(p.notSameStageOrNewField),
      source: `${GUIDELINE} section 2, items 12(a) and 12(b)`,
      whenNotMet: 'Both cases are listed as not eligible.',
      whenUnknown: 'Say whether the course repeats a stage you already completed or changes to a different professional line.',
    },
  ]),
  documentRoutes: Object.freeze(Object.assign(Object.create(null), {
    default: DOCS,
    renewal: [
      { id: 'renewal-unlisted', label: 'The guideline lists no separate renewal documents. The FAQ says to link the renewal on the portal using the earlier application ID, with name, gender and date of birth matching last year\'s application', issuedBy: null, source: `${FAQ} question 10` },
    ],
  })),
  warnings: Object.freeze([
    'Pre-matric and post-matric are two schemes on the National Scholarship Portal and their dates differ. Choose which one applies to see the right dates.',
    'Apply only on the National Scholarship Portal and only in the notified window. The portal sets the opening and closing dates.',
    'The guideline requires an active mobile number, a valid Aadhaar number (or an Enrolment ID, or a parent\'s Aadhaar for a minor), a mobile number linked to it and an NPCI-seeded bank account. This guide never asks for any of these; enter them only on the official portal. A delay caused by a bank account that is not Aadhaar-seeded or NPCI-mapped is the student\'s responsibility.',
    'In line with the Cabinet Secretariat O.M. dated 12.11.2025, the guideline lets a student hold this welfare-based scholarship together with one merit-based scholarship and other welfare-based ones. The FAQ is not consistent on this (one answer says no other scholarship, another permits it from 2026-27); follow the guideline and check on the portal.',
    'The scholarship can be cancelled if it was obtained by false statements, if studies are discontinued (it stops from that date), if the course or institute is changed without the prior approval of the Welfare Commissioner, or if the parent stops being such a worker.',
    'The amount is paid only subject to budget availability and approval of the competent authority, so meeting the conditions does not guarantee an award. Whether a course counts as a professional course is decided by the DGLW.',
    'Never share a password or an OTP, and never pay an agent. The scholarship is paid by DBT to the student.',
  ]),
  award(profile) {
    const amount = Object.hasOwn(LABOUR_AMOUNTS, profile.level) ? LABOUR_AMOUNTS[profile.level] : null;
    return {
      amountPerYearRupees: amount,
      maxYears: null,
      note: 'One amount a year by class or course, paid by DBT. For classes I to IV it is meant for dress and books; the guideline splits it into no other components. Professional courses (those needing an entrance examination or leading to a professional licence) get Rs. 25,000, and the DGLW alone decides what counts as one.',
      source: `${GUIDELINE} section 5`,
    };
  },
  history: Object.freeze([]),
});

/** The pre-matric and post-matric schemes have their own dates, so pick the cycle from the student's answer. */
export function guideLabourWelfare(profile, options) {
  const stage = profile && typeof profile === 'object' ? profile.matricStage : undefined;
  const cycle = LABOUR_WELFARE_SCHEME.cycles[stage] ?? null;
  const journey = guideJourney({ ...LABOUR_WELFARE_SCHEME, cycle }, profile, options);
  if (!cycle) journey.warnings.push('No dates are shown because pre-matric or post-matric was not chosen; the two have different dates.');
  return journey;
}

export { portalFallback, printableChecklist };

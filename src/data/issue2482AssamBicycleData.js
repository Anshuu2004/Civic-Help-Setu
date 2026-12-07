/**
 * @file issue2482AssamBicycleData.js
 * @description Source-grounded record for the Assam free bicycle scheme for girl students, run by the Directorate of Secondary
 * Education (#2482).
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from two
 * pages of the Assam Secondary Education Department website (education.assam.gov.in): "Distribution of Ladies Bicycle" and
 * "Significant Schemes". Both print "Last Updated on: October 27, 2026", which is a page update stamp, not a publication date, so
 * `publishedOn` is null and `dateBasis` says so. `quote` is a short verbatim phrase (25 words or fewer) machine-checked against the
 * fetched text. All records are `pending_review`.
 *
 * Important: the pages describe the scheme in the present tense, but the year-wise distribution table on them stops at 2016-17 and
 * no class-by-class rules, application route, documents or dates for any current academic year are printed. The record is therefore
 * shown as "page updated, figures old, not confirmed for this year". It is never shown as open.
 *
 * Not found in any official source read: the current academic year's order, a current-year class or school rule beyond "up to
 * Class X", a beneficiary data submission format, documents, application dates, a district education contact for this scheme, and
 * any statement on a Class IX statewide distribution. News reports of a December 2025 Class IX distribution drive and of a plan
 * to extend bicycles to Class V are news-only and are in UNVERIFIED_CLAIMS, never shown as facts. Older Assam page addresses
 * (madhyamik.assam.gov.in/portlets/..., education.assam.gov.in/portlets/...) returned "page not found"; the Higher Education
 * Department guideline PDFs also returned "not found". A Sribhumi district page on a Class IX bicycle programme exists but its
 * content read "Content to be updated soon".
 */

export const VERIFIED = '2026-12-07';

const LADIES_BICYCLE = 'https://education.assam.gov.in/information-and-services/distribution-ladies-bicycle';
const SIGNIFICANT = 'https://education.assam.gov.in/scheme-page/significant-schemes';

const STAMP = 'The page is not dated by publication. It prints "Last Updated on: October 27, 2026", an update stamp for the whole page.';

const fact = (value, sourceUrl, locator, quote) => ({
  value, sourceUrl, publishedOn: null, dateBasis: STAMP, locator, quote, lastVerifiedOn: VERIFIED,
});

export const BENEFIT_TYPES = Object.freeze({
  'in-kind': 'You receive the item itself, free of charge, instead of money.',
  grant: 'Money given for a purpose; not paid back.',
  concession: 'You pay a reduced price rather than nothing.',
  loan: 'Money you must repay. A subsidy may reduce its cost.',
  service: 'Training, registration or a helpline rather than money or goods.',
});

export const SAFETY_WARNINGS = Object.freeze([
  'Bicycles under this scheme are given to girls selected through the school system and the Inspector of Schools. No source read says anyone may charge a fee or ask for a share. Do not pay an agent.',
  'The current-year class, school and application rules were not found in an official source. Old news reports are not current rules; treat forwarded messages and non-government pages with care.',
  'Official offices do not ask for OTPs, passwords or bank PINs. Never share them, and do not click links in forwarded messages.',
  'This service does not collect Aadhaar, bank details, OTPs or original documents. Show originals only at the school or the official office.',
]);

/** Official links labelled by purpose. HTTP status was read on 2026-12-07 with certificate checks on. */
export const OFFICIAL_LINKS = Object.freeze([
  { url: LADIES_BICYCLE, purpose: 'Source: Assam Secondary Education Department page "Distribution of Ladies Bicycle". Information page, not a registration form.', httpStatusOn20261207: 200 },
  { url: SIGNIFICANT, purpose: 'Source: Assam Secondary Education Department "Significant Schemes" page. Information page, not a registration form.', httpStatusOn20261207: 200 },
  { url: 'https://madhyamik.assam.gov.in/information-and-services/free-distribution-ladies-bicycle', purpose: 'Directorate of Secondary Education copy of the Ladies Bicycle page (same text). Information page, not a registration form.', httpStatusOn20261207: 200 },
  { url: 'https://www.myscheme.gov.in/', purpose: 'Discovery and verification of central and state schemes (the link in the issue). Not a registration form.', httpStatusOn20261207: 200 },
]);

export const NOT_FOUND = Object.freeze([
  { item: 'Current academic-year order or notice', state: 'not_found', note: 'No order with a current date was read. The pages carry an update stamp only.' },
  { item: 'Current-year class and school criteria for the scheme', state: 'not_confirmed', note: 'The pages say girls up to Class X in Government and provincialised High/Higher Secondary Schools. A statewide Class IX drive reported in the news is not confirmed.' },
  { item: 'Whether boys are covered', state: 'not_stated', note: 'The official pages read name girl students only.' },
  { item: 'Beneficiary data submission format and dates', state: 'not_stated', note: 'The page says the Inspector of Schools selects beneficiaries each financial year; the format and dates are not printed.' },
  { item: 'Documents and student application', state: 'not_announced', note: 'No student application or document list is printed; selection is by the Inspector of Schools.' },
  { item: 'District education contact for this scheme and grievance route', state: 'not_found', note: 'The pages name the Inspector of Schools role but give no office address, phone or email for the scheme.' },
]);

export const UNVERIFIED_CLAIMS = Object.freeze([
  { claim: 'A statewide free bicycle drive for Class IX students was launched in December 2025 under a Chief Minister\'s special scheme', seenIn: 'news pages', why: 'No official page read states it; do not treat old or news reports as current rules.' },
  { claim: 'Bicycles will be given from Class V instead of Class VIII', seenIn: 'a news report of a pre-election speech', why: 'A promise reported in the news, not an order.' },
  { claim: 'A Class IX bicycle distribution in Sribhumi district (13529 students)', seenIn: 'a search snippet of a district page', why: 'The page content read "Content to be updated soon" when opened; no year is printed.' },
]);

export const SOURCE_CONFLICTS = Object.freeze([
  {
    id: 'assam-bpl-qualifier',
    recordId: 'assam-ladies-bicycle-girls-up-to-class-x',
    summary: 'The "Significant Schemes" page calls it free bicycles to "BPL Girls students" up to Class X, while the "Distribution of Ladies Bicycle" page describes the same scheme with the same text and no BPL qualifier. Whether the BPL condition applies is not settled; ask the school or the Inspector of Schools.',
    sourceUrl: SIGNIFICANT,
    quote: 'Distribution of free bicycles to BPL Girls students upto Classs-X studying in Govt. and provincialized High/Higher Secondary School',
  },
]);

export const ASSAM_BICYCLE_RECORDS = [
  {
    id: 'assam-ladies-bicycle-girls-up-to-class-x',
    name: 'Assam: free bicycles for girl students up to Class X (Directorate of Secondary Education)',
    kind: 'state_scheme',
    scheme: 'Distribution of Ladies Bicycle',
    benefitType: 'in-kind',
    regions: ['assam'],
    audiences: ['school-student'],
    administeringBody: 'Directorate of Secondary Education, Assam (Kahilipara), Secondary Education Department',
    geographicCoverage: 'Assam',
    programme: { period: null, statusKnownOn: '2026-10-27', historical: false, stage: 'page_updated_figures_old' },
    application: {
      route: 'inspector_of_schools_selection',
      selfRegistration: 'not_available',
      window: null,
      note: 'Girls are not described as applying themselves. The Inspector of Schools selects beneficiaries each financial year and forwards the list to the Directorate, which releases funds for distribution in each district through the Inspectors of Schools. No form, dates or documents are printed. Applications window: not announced.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [
      { directory: '#2464', id: null, note: 'Fake free laptop/phone/scooty claim checker (issue2464FakeSchemeScamService) applies to forwarded bicycle messages.' },
    ],
    journey: [
      { step: 1, text: 'Check that the student is a girl in a Government or provincialised High or Higher Secondary School, up to Class X. Whether a BPL condition applies is not settled between two pages.', basis: 'benefit' },
      { step: 2, text: 'Beneficiaries are selected by the Inspector of Schools each financial year. Ask the headmaster whether the school has been asked for beneficiary details this year; the format and dates are not printed.', basis: 'selection' },
      { step: 3, text: 'The Directorate releases funds and bicycles are distributed in each district through the Inspectors of Schools. Ask the Inspector of Schools office for the distribution date.', basis: 'distribution' },
      { step: 4, text: 'If a name is missing or wrong, ask the school and then the Inspector of Schools; an official correction process was not found.', basis: 'selection' },
    ],
    documents: { listed: false, note: 'No document list is printed on the pages read. Nothing is requested here and original documents are never collected.' },
    facts: {
      benefit: fact(
        'Free bicycles to school-going girls up to Class X studying in Government and provincialised High or Higher Secondary Schools. In-kind; no beneficiary contribution is stated.',
        LADIES_BICYCLE, 'Page "Distribution of Ladies Bicycle", first paragraph',
        'Govt of Assam is providing free bicycles to school going Girls up to Class-X studying in Govt. and provincialized High/Higher Secondary Schools.',
      ),
      purpose: fact(
        'Stated aim: reduce the dropout rate of girls at secondary level and increase girls\' enrolment.',
        LADIES_BICYCLE, 'Page "Distribution of Ladies Bicycle", first paragraph',
        'reducing the dropout rate of Girls students at Secondary level and to increase enrollment of Girls',
      ),
      implementingBody: fact(
        'The scheme is implemented by the Director of Secondary Education, Assam, at Kahilipara.',
        LADIES_BICYCLE, 'Page "Distribution of Ladies Bicycle", second paragraph',
        'The scheme is implemented by the Director of Secondary Education, Assam, Kahilipara.',
      ),
      selection: fact(
        'Beneficiaries are selected by the Inspector of Schools during every financial year and forwarded to the Directorate. This is school-system selection, not a student application.',
        LADIES_BICYCLE, 'Page "Distribution of Ladies Bicycle", second paragraph',
        'The beneficiaries are selected by the Inspector of Schools during every financial year',
      ),
      distribution: fact(
        'Funds go to the Directorate for distribution of bicycles to girl students in each district through the Inspectors of Schools.',
        LADIES_BICYCLE, 'Page "Distribution of Ladies Bicycle", second paragraph',
        'for distribution of bicycles to the Girls students in each district of Assam through the Inspectors of Schools',
      ),
      bplWording: fact(
        'The "Significant Schemes" page words the same scheme as free bicycles to "BPL Girls students" up to Class X. This differs from the other page; see the source conflict.',
        SIGNIFICANT, 'Page "Significant Schemes", item 4',
        'Distribution of free bicycles to BPL Girls students upto Classs-X studying in Govt. and provincialized High/Higher Secondary School',
      ),
      lastFigures: fact(
        'The page\'s year-wise distribution table ends at 2016-17 (154,199 bicycles; 2014-15 is shown as nil). It prints no figure for any later year, so it does not show the current year\'s coverage.',
        LADIES_BICYCLE, 'Page "Distribution of Ladies Bicycle", year-wise table',
        '2015-16 16977 2016-17 154199',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from two Assam Secondary Education Department pages.' }],
  },
];

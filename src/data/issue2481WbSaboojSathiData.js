/**
 * @file issue2481WbSaboojSathiData.js
 * @description Source-grounded records for West Bengal Sabooj Sathi bicycle distribution: the school-mediated route, and the state
 * procurement notices (#2481).
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from the
 * Cooch Behar district website (coochbehar.gov.in, National Informatics Centre) and the notice list of the West Bengal Backward
 * Classes Welfare and Tribal Development Department (anagrasarkalyan.gov.in). `quote` is a short verbatim phrase (25 words or
 * fewer) machine-checked against the fetched text. All records are `pending_review`.
 *
 * The class range and the 2022 state schemes page are already recorded in the #2461 student asset directory
 * (`wb-sabooj-sathi-bicycles`); they are cross-referenced, not repeated here. This file adds the route, the document, and the
 * procurement notices.
 *
 * Not reachable from the fetching machine on 2026-12-07: saboojsathi.wb.gov.in (the link in the issue), wbsaboojsathi.gov.in and
 * its /v2/ page. Nothing was read from those hosts, so the portal's own pages, any current-year order and any correction or
 * status-tracking steps are NOT stated. The "Sarathi" order is listed by title only; the PDF is a scanned image whose text could not
 * be extracted. Reports that the scheme was renamed "Sarathi" or extended to Class VIII are news-only and are in
 * UNVERIFIED_CLAIMS, never shown as facts.
 */

export const VERIFIED = '2026-12-07';

const COOCH = 'https://coochbehar.gov.in/?p=33580';
const BCWTD = 'https://anagrasarkalyan.gov.in/public/all_notice';

const fact = (value, sourceUrl, publishedOn, dateBasis, locator, quote) => ({
  value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn: VERIFIED,
});

export const BENEFIT_TYPES = Object.freeze({
  'in-kind': 'You receive the item itself, instead of money.',
  grant: 'Money given for a purpose; not paid back.',
  concession: 'You pay a reduced price rather than nothing.',
  loan: 'Money you must repay. A subsidy may reduce its cost.',
  service: 'Training, registration or a helpline rather than money or goods.',
});

export const SAFETY_WARNINGS = Object.freeze([
  'Sabooj Sathi bicycles are given through schools. No source read says anyone may charge a fee or ask for a share. Do not pay an agent to "register" you.',
  'The scheme may have a new name or class range in the current year; that was not confirmed in an official source. Treat forwarded messages and non-government sites with care.',
  'Official offices do not ask for OTPs, passwords or bank PINs. Never share them, and do not click links in forwarded messages.',
  'This service does not collect Aadhaar, bank details, OTPs or original documents. Show originals only at the school or the official office.',
]);

/**
 * Official links labelled by purpose. HTTP status was read on 2026-12-07 with certificate checks on. `null` means no connection could
 * be made; those links must not be used until a maintainer confirms them from an official page.
 */
export const OFFICIAL_LINKS = Object.freeze([
  { url: COOCH, purpose: 'Source: Cooch Behar district page on Sabooj Saathi (route, eligibility, documents). Information page, not a registration form.', httpStatusOn20261207: 200 },
  { url: BCWTD, purpose: 'Source: West Bengal Backward Classes Welfare and Tribal Development Department notice list (procurement notices). Not a registration form.', httpStatusOn20261207: 200 },
  { url: 'https://wb.gov.in/government-schemes-details-saboojsathi.aspx', purpose: 'West Bengal state portal scheme page (dated 2022; recorded in #2461). Information page, not a registration form.', httpStatusOn20261207: 200 },
  { url: 'https://www.myscheme.gov.in/', purpose: 'Discovery and verification of central and state schemes. Not a registration form.', httpStatusOn20261207: 200 },
  { url: 'https://saboojsathi.wb.gov.in/', purpose: 'Link named in the issue. Unreachable on 2026-12-07; do not use until confirmed. Not a registration form.', httpStatusOn20261207: null },
  { url: 'https://wbsaboojsathi.gov.in/', purpose: 'Portal named on the district page. Unreachable on 2026-12-07; do not use until confirmed. Not a registration form.', httpStatusOn20261207: null },
]);

export const NOT_FOUND = Object.freeze([
  { item: 'Current-year order, academic year or distribution phase for students', state: 'not_found', note: 'No dated order for this year was read. The notice list names "Phase-XI" procurement without a date.' },
  { item: 'Current class range', state: 'not_confirmed', note: 'Class IX to XII is on two older official pages. News reports of a change to Class VIII are not confirmed.' },
  { item: 'Student application or selection steps', state: 'not_stated', note: 'The district page says enrolment is online through the school, but gives no steps, dates or selection rules.' },
  { item: 'Missing or incorrect student record correction process', state: 'not_found', note: 'Ask the school; no official process was read.' },
  { item: 'Distribution stages, status tracking and grievance contact', state: 'not_found', note: 'The scheme portal could not be reached. No helpline was read.' },
  { item: 'Beneficiary contribution or cost to the student', state: 'not_stated', note: 'No source read states a charge; none is claimed either way.' },
]);

export const UNVERIFIED_CLAIMS = Object.freeze([
  { claim: 'The scheme was renamed "Sarathi" and 12.59 lakh students get bicycles in 2026-27', seenIn: 'news pages', why: 'The official notice list shows only an order titled "SARATHI" with unreadable contents; a rename is not confirmed.' },
  { claim: 'Bicycles now go to students from Class VIII instead of Class IX', seenIn: 'a news page quoting an official', why: 'No official page read says so; conflicts with Class IX to XII on the official pages.' },
  { claim: '60 percent attendance and no earlier bicycle ownership are conditions', seenIn: 'a Hindi scheme page', why: 'No official page read states them.' },
  { claim: 'Bicycles to be distributed by February 2026', seenIn: 'a news page', why: 'No dated official notice read.' },
]);

export const SOURCE_CONFLICTS = Object.freeze([
  {
    id: 'wb-sarathi-title-vs-sabooj-sathi',
    recordId: 'wb-bcwtd-sabooj-sathi-procurement-notices',
    summary: 'The department notice list carries both "Saboojsathi" procurement notices and an order titled "SARATHI". News reports say the scheme was renamed Sarathi. The order text is a scanned image that could not be read, so whether it concerns bicycles, a rename or something else is unknown. Use the name Sabooj Sathi and ask the school.',
    sourceUrl: BCWTD,
    quote: 'Order regarding "সারথি" (SARATHI)',
  },
]);

export const WB_SABOOJ_SATHI_RECORDS = [
  {
    id: 'wb-sabooj-sathi-school-route-cooch-behar',
    name: 'West Bengal: Sabooj Sathi, school-mediated enrolment and document (Cooch Behar district page)',
    kind: 'district_page',
    scheme: 'Sabooj Sathi (Sabooj Saathi)',
    benefitType: 'in-kind',
    regions: ['west-bengal'],
    audiences: ['school-student'],
    administeringBody: 'Government of West Bengal (district administration page; the department is not named on the page)',
    geographicCoverage: 'West Bengal (stated for all Government run, aided and sponsored schools)',
    programme: { period: null, statusKnownOn: '2022-06-30', historical: false },
    application: {
      route: 'institution_mediated',
      selfRegistration: 'not_available',
      window: null,
      note: 'The district page says enrolment is online through the respective schools. A student does not apply alone: the school enrols the student. The only date on the page is its footer "Last Updated: 30.06.2022", so it is an old source. Applications window: not announced.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [
      { directory: '#2461', id: 'wb-sabooj-sathi-bicycles', note: 'The class range, 2022 state page and the nodal agency are recorded there and not repeated here.' },
    ],
    journey: [
      { step: 1, text: 'Check that you are in Class IX to XII at a Government run, aided or sponsored school (per two older official pages). Whether the current year uses the same range is not confirmed.', basis: 'eligibility' },
      { step: 2, text: 'The school enrols students online on the scheme portal. Ask your class teacher or headmaster whether your enrolment has been done. Do not enrol through an agent.', basis: 'howToApply' },
      { step: 3, text: 'Keep your school enrolment proof ready; it is the one document the page lists. Show it only at the school.', basis: 'documents' },
      { step: 4, text: 'If your name is missing or wrong, ask the school office. An official correction process was not found. The scheme portal could not be reached from here, so it is not linked as a working form.', basis: 'howToApply' },
    ],
    documents: {
      listed: true,
      items: [{ doc: 'School enrolment proof', conditional: false, basis: 'documents' }],
      note: 'This is the only document listed on the page read. Nothing is collected here.',
    },
    facts: {
      purpose: fact(
        'The scheme aims to encourage students in higher education and reduce dropouts by distributing bicycles to students.',
        COOCH, null, 'No publication date printed. The page footer prints "Last Updated: 30.06.2022".',
        'Page "Sabooj Saathi", Brief Description',
        'to encourage students in higher education and to reduce drop outs by distributing bi-cycles',
      ),
      eligibility: fact(
        'Students of Class IX to XII in all Government run, Government aided and Government sponsored schools.',
        COOCH, null, 'No publication date printed. The page footer prints "Last Updated: 30.06.2022".',
        'Page "Sabooj Saathi", Eligibility criteria',
        'Students of class IX to XII in all Govt. run/ Govt. aided/ Govt. sponsored schools',
      ),
      howToApply: fact(
        'Enrolment is online through the respective schools. The page names a scheme portal for it; that portal could not be reached on 2026-12-07.',
        COOCH, null, 'No publication date printed. The page footer prints "Last Updated: 30.06.2022".',
        'Page "Sabooj Saathi", How to apply',
        'Online enrolment through respective schools',
      ),
      documents: fact(
        'The only document listed is school enrolment proof.',
        COOCH, null, 'No publication date printed. The page footer prints "Last Updated: 30.06.2022".',
        'Page "Sabooj Saathi", Required documents',
        'Required documents: School enrolment proof',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the Cooch Behar district page.' }],
  },
  {
    id: 'wb-bcwtd-sabooj-sathi-procurement-notices',
    name: 'West Bengal Backward Classes Welfare and Tribal Development Department: Saboojsathi procurement notices (undated list)',
    kind: 'department_notice_list',
    scheme: 'Sabooj Sathi (Saboojsathi)',
    benefitType: 'in-kind',
    regions: ['west-bengal'],
    audiences: ['school-student'],
    administeringBody: 'Backward Classes Welfare and Tribal Development Department, Government of West Bengal',
    geographicCoverage: 'West Bengal',
    programme: { period: null, statusKnownOn: null, historical: false },
    application: {
      route: 'not_applicable_procurement',
      selfRegistration: 'not_available',
      window: null,
      note: 'These are notices about buying bicycles from manufacturers, not applications by students. The notice list prints no dates against the titles, so none of it is shown as current.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    journey: [
      { step: 1, text: 'The department lists procurement notices for several numbered phases of Saboojsathi, so distribution happens in phases. Which phase reaches your school is not stated; ask the school.', basis: 'procurementPhaseXI' },
    ],
    documents: { listed: false, note: 'Not applicable to procurement notices.' },
    facts: {
      procurementPhaseXI: fact(
        'The department notice list includes a notice to procure bicycles from local manufacturers under the Saboojsathi scheme, "Phase-XI". The list prints no date against it, and the notice text was not read.',
        BCWTD, null, 'No date printed against the list entry; the notice list was read on the verification date.',
        'Notice list, entry titled "Publication of EOI in official portals..."',
        'Procurement of Bicycles from Local Manufacturers under "Saboojsathi " Scheme Phase-XI',
      ),
      sarathiOrder: fact(
        'The list includes an order titled "SARATHI". Its contents could not be read (a scanned image), so the title alone is stated; no rename of the scheme is claimed.',
        BCWTD, null, 'No date printed against the list entry; the notice list was read on the verification date.',
        'Notice list, entry titled "Order regarding..."',
        'Order regarding "সারথি" (SARATHI)',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the department notice list.' }],
  },
];

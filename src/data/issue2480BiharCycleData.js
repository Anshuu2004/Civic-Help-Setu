/**
 * @file issue2480BiharCycleData.js
 * @description Source-grounded record for the Bihar Mukhyamantri Cycle Yojana: the payment mechanism (#2480).
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from a
 * News On AIR (All India Radio) report dated 20 September 2025. `quote` is a short verbatim phrase (25 words or fewer)
 * machine-checked against the fetched text. All records are `pending_review`.
 *
 * The class and the Rs 3000 one-time amount for girls are already recorded, with their source (the state portal women-empowerment
 * page), in the #2461 student asset directory (`bihar-mukhyamantri-balika-cycle`); they are cross-referenced, not repeated here.
 *
 * The Bihar Education Department's own pages and orders could not be read: state.bihar.gov.in/education returned a "not found"
 * page and the other education hosts did not connect from the fetching machine on 2026-12-07. A 2014 Bihar Human Rights Commission
 * order on cycle payments exists (bhrc.bihar.gov.in), but that host's HTTPS certificate had expired on 2026-12-07 and the file could
 * only be read over plain HTTP, so it is neither used nor linked. So the current academic-year order, the current amount, the school
 * and attendance conditions, documents, the correction process and grievance contacts are NOT stated. News and aggregator claims
 * about them are in UNVERIFIED_CLAIMS and are never shown as facts.
 */

export const VERIFIED = '2026-12-07';

const AIR_DBT = 'https://www.newsonair.gov.in/bihar-cm-nitish-kumar-transfers-%e2%82%b92920-crore-to-students-via-dbt';

const fact = (value, sourceUrl, publishedOn, dateBasis, locator, quote) => ({
  value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn: VERIFIED,
});

export const BENEFIT_TYPES = Object.freeze({
  grant: 'Money given for a purpose; not paid back. For this scheme the money is meant for buying a cycle.',
  'in-kind': 'You receive the item itself, free of charge, instead of money.',
  concession: 'You pay a reduced price rather than nothing.',
  loan: 'Money you must repay. A subsidy may reduce its cost.',
  service: 'Training, registration or a helpline rather than money or goods.',
});

export const SAFETY_WARNINGS = Object.freeze([
  'Cycle money is paid to students by the Education Department. No source read says anyone may charge a fee or ask for a share. Do not pay an agent.',
  'The current-year order, amount and conditions were not found in an official source. Treat any figure on a forwarded message or a non-government website as unverified.',
  'Official offices do not ask for OTPs, passwords or bank PINs. Never share them, and do not click links in forwarded messages.',
  'This service does not collect Aadhaar, bank details, OTPs or original documents. Show originals only at the school or the official office.',
]);

/** Official links labelled by purpose. HTTP status was read on 2026-12-07 with certificate checks on. */
export const OFFICIAL_LINKS = Object.freeze([
  { url: 'https://betastate.bihar.gov.in/', purpose: 'Bihar state portal home page, with the list of departments including Education. Discovery only; not a registration form.', httpStatusOn20261207: 200 },
  { url: AIR_DBT, purpose: 'Source: All India Radio report of the Chief Minister\'s DBT transfer to students (20 September 2025). Not a registration form.', httpStatusOn20261207: 200 },
  { url: 'https://www.myscheme.gov.in/', purpose: 'Discovery and verification of central and state schemes. Not a registration form.', httpStatusOn20261207: 200 },
]);

/** What the issue asks for that no official source read states. */
export const NOT_FOUND = Object.freeze([
  { item: 'Current academic-year order or notification of the Education Department', state: 'not_found', note: 'The education portal did not return a page; no order was read.' },
  { item: 'Current amount for the cycle assistance', state: 'not_confirmed', note: 'Rs 3000 for Class 9 girls is on the state portal page recorded in #2461 (undated); whether it is the current amount is not confirmed.' },
  { item: 'Attendance condition', state: 'not_confirmed', note: 'Earlier reports of a 75 percent attendance rule, and of its removal, are news-only and are not shown as facts.' },
  { item: 'School enrolment conditions, boys\' eligibility, income or category conditions', state: 'not_stated', note: 'Not stated in any official source read.' },
  { item: 'Application steps, documents and student-record correction process', state: 'not_announced', note: 'No official steps found. The 2025 report describes payment by DBT to bank accounts, not an application.' },
  { item: 'Status tracking and grievance contact', state: 'not_found', note: 'No official helpline or portal for this scheme was read.' },
]);

/** Claims seen only in non-official pages during the search. Never shown as facts. */
export const UNVERIFIED_CLAIMS = Object.freeze([
  { claim: 'Cycle money is Rs 3000 for boys and girls in Class 9 in government and aided schools', seenIn: 'scheme-aggregator pages', why: 'Aggregators disagree on boys and on categories; no official page read states it.' },
  { claim: 'The 75 percent attendance rule was removed from 2025-26', seenIn: 'news pages', why: 'No order was read; the original order was not found.' },
  { claim: 'Status can be checked on a named education portal and by two toll-free numbers', seenIn: 'a scheme guide', why: 'Not confirmed on any official page read.' },
  { claim: 'The scheme started in 2007 and has benefited more than 67 lakh girls', seenIn: 'the state portal page already recorded in #2461', why: 'Already in #2461; not repeated.' },
]);

/** No two official sources read disagree; the news-only differences are in UNVERIFIED_CLAIMS. */
export const SOURCE_CONFLICTS = Object.freeze([]);

export const BIHAR_CYCLE_RECORDS = [
  {
    id: 'bihar-cycle-yojana-dbt-2025',
    name: 'Bihar: Mukhyamantri Cycle Yojana, payment by DBT (Education Department schemes, September 2025)',
    kind: 'state_scheme',
    scheme: 'Mukhyamantri Cycle Yojana',
    benefitType: 'grant',
    regions: ['bihar'],
    audiences: ['school-student'],
    administeringBody: 'Education Department, Government of Bihar',
    geographicCoverage: 'Bihar',
    programme: { period: null, statusKnownOn: '2025-09-20', historical: false },
    application: {
      route: 'not_announced',
      selfRegistration: 'not_found',
      window: null,
      note: 'The only dated official source read reports a DBT transfer to students\' bank accounts under several Education Department schemes, including the Cycle Yojana. It describes no application. Applications window: not announced. Ask the school or the District Education Officer how the cycle assistance reaches students this year.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [
      { directory: '#2461', id: 'bihar-mukhyamantri-balika-cycle', note: 'Class 9 girls and the one-time Rs 3000 (undated state portal page) are recorded there, not repeated here.' },
      { directory: '#2464', id: null, note: 'Fake free laptop/phone/scooty claim checker (issue2464FakeSchemeScamService) applies to forwarded cycle messages.' },
    ],
    journey: [
      { step: 1, text: 'Read the Class 9 girls and Rs 3000 entry in the student asset directory (#2461) for the scheme basics. It is undated, so check the current amount with the school.', basis: 'dbtPayment' },
      { step: 2, text: 'Ask your school how cycle assistance is paid this year. The September 2025 report says the Education Department paid students by DBT into bank accounts; it does not describe an application.', basis: 'dbtPayment' },
      { step: 3, text: 'If your bank account or student record is wrong or missing, ask the school office to correct it; the official correction process was not found.', basis: 'departmentScheme' },
      { step: 4, text: 'If payment is delayed, ask the school and then the District Education Officer. No current grievance portal or helpline was found.', basis: 'departmentScheme' },
    ],
    documents: { listed: false, note: 'No official document list was found. Nothing is requested here and original documents are never collected.' },
    facts: {
      dbtPayment: fact(
        'On 20 September 2025 the Chief Minister transferred money by DBT into the bank accounts of more than 49 lakh students under several Education Department schemes, which the report names as including the Mukhyamantri Cycle Yojana (Bicycle Scheme). The amount per student for the cycle scheme is not stated.',
        AIR_DBT, '2025-09-20', 'Printed on the page: "September 20, 2025 9:28 PM".',
        'Report, third paragraph',
        'Mukhyamantri Cycle Yojana (Bicycle Scheme)',
      ),
      totalTransfer: fact(
        'The total transferred was 2,920 crore rupees across all the schemes named; this is not the cycle scheme alone.',
        AIR_DBT, '2025-09-20', 'Printed on the page: "September 20, 2025 9:28 PM".',
        'Report, first paragraph',
        'transferred an amount of 2,920 crore rupees through DBT',
      ),
      departmentScheme: fact(
        'The report places the Cycle Yojana among the welfare schemes of the Education Department.',
        AIR_DBT, '2025-09-20', 'Printed on the page: "September 20, 2025 9:28 PM".',
        'Report, first paragraph',
        'under various welfare schemes of the Education Department',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the All India Radio report of 20 September 2025.' }],
  },
];

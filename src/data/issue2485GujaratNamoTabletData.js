/**
 * @file issue2485GujaratNamoTabletData.js
 * @description Source-grounded record for the Gujarat NAMO e-Tablet scheme for first-year college and polytechnic students (#2485).
 * Uses the same field-level shape as the disability-device records (#2477): { value, quote, locator, sourceUrl, publishedOn,
 * publishedNote, lastVerifiedOn }.
 *
 * - `quote` is a short verbatim fragment (25 words or fewer) of the official page text read on 2026-12-07. Each quote was
 *   machine-checked against the text extracted from the fetched file (see `FETCH_EVIDENCE` for bytes and SHA-256).
 * - `publishedOn: null` means the page prints no publication date for the scheme text; `publishedNote` says what it does print.
 * - The record is `pending_review`, so no route can be shown as open until a maintainer approves it.
 * - Already on main and NOT repeated here as separate facts: the eligibility and Rs 1000 token wording from the same Knowledge
 *   Consortium page and the Digital Gujarat "under construction" finding (#2475, record `gujarat-namo-e-tablet`). This record adds
 *   the facts that record leaves out: objective, suppliers, scale, stated budget, market price as a number pair, and the
 *   notice-board and programme-list checks.
 */

export const LAST_VERIFIED = '2026-12-07';

const fact = (value, quote, locator, sourceUrl, publishedOn = null, publishedNote = null) => ({
  value, quote, locator, sourceUrl, publishedOn, publishedNote, lastVerifiedOn: LAST_VERIFIED,
});

export const KCG_SCHEME = 'https://kcg.gujarat.gov.in/namo-e-tablet-scheme';
export const KCG_HOME = 'https://kcg.gujarat.gov.in/';
export const DG_TABLET = 'https://www.digitalgujarat.gov.in/Tablet.aspx';

const PAGE_DATE_NOTE = 'The scheme page prints "Page last updated date: 29-06-2018" under the text. Its site footer prints a later date, which is a site-wide footer and not a scheme update.';

const route = (extra) => ({ cycle: null, opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, applyUrl: null, ...extra });

export const NAMO_TABLET_RECORDS = [
  {
    id: 'gujarat-namo-e-tablet-kcg-page',
    name: 'Gujarat NAMO e-Tablet scheme: details on the Knowledge Consortium of Gujarat page (undated, status not confirmed)',
    kind: 'scheme',
    assetTypes: ['tablet'],
    implementingBody: 'Knowledge Consortium of Gujarat, Education Department, Government of Gujarat (page owner as printed on the site)',
    coverage: { scope: 'state', states: ['Gujarat'] },
    benefitForm: 'concession-token-price',
    student: { levels: ['first-year-college', 'polytechnic'], basisField: 'eligibilityPointer' },
    financialYear: null,
    sourceUrl: KCG_SCHEME,
    publishedOn: null,
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    historical: true,
    schemeTextDate: '2018-06-29',
    /** Numbers copied from the page text (token amount and market price range), kept apart so arithmetic never parses prose. */
    amounts: { tokenRs: 1000, marketLowRs: 8000, marketHighRs: 9000, factField: 'marketPrice' },
    application: route({
      mode: 'not_described',
      note: 'The page names no application form, portal, dates or documents. The Digital Gujarat page for the scheme says it is under construction. No dated notice was found, so the route is unconfirmed and no window is shown. Any real route is expected to run through the institution, but no source read says so.',
    }),
    links: [
      { url: KCG_SCHEME, role: 'official scheme page (Knowledge Consortium of Gujarat)', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200. Scheme text is dated 29-06-2018 on the page; no application link on the page.' },
      { url: KCG_HOME, role: 'official home page and notice board (Knowledge Consortium of Gujarat)', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200. Lists the scheme under programmes; the notice board items read are about research fellowships and PM-USHA.' },
      { url: DG_TABLET, role: 'Digital Gujarat page for the scheme', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200 but the body says "This Page is under construction" (also recorded in #2475). It is not an application route.' },
    ],
    facts: {
      objective: fact(
        'The page states the scheme\'s aim as helping meritorious students get better aid in higher education and encouraging current aspirants to work harder.',
        'help meritorious students get better aid in their higher education',
        'KCG page "NAMO E-Tablet Scheme", section "Objective"', KCG_SCHEME, null, PAGE_DATE_NOTE,
      ),
      eligibilityPointer: fact(
        'Eligibility is: passed the 12th examination from a recognised institution and board in Gujarat, and in the first year of college; polytechnic students are also eligible. The page lists no income limit, category, marks cut-off or exclusion.',
        'Students who have taken up polytechnic are also eligible.',
        'KCG page "NAMO E-Tablet Scheme", section "Eligibility Criteria"', KCG_SCHEME, null, PAGE_DATE_NOTE,
      ),
      marketPrice: fact(
        'The page puts the real market price of these tablets at about Rs 8000 to Rs 9000, against the Rs 1000 token amount the student submits.',
        'The real market price for these tablets is around Rs. 8000-9000.',
        'KCG page "NAMO E-Tablet Scheme", section "Token amount of Tablet and Budget"', KCG_SCHEME, null, PAGE_DATE_NOTE,
      ),
      suppliers: fact(
        'The page says the tablets are supplied by two companies, Acer and Lenovo. It gives no model, screen size, memory or other specification.',
        'These tablets will be supplied by two companies.',
        'KCG page "NAMO E-Tablet Scheme", section "Token amount of Tablet and Budget"', KCG_SCHEME, null, PAGE_DATE_NOTE,
      ),
      scale: fact(
        'The page says a total of 3 lakh students across the state would benefit under the scheme.',
        'A total of 3 Lakh students across the state will be benefitted under this scheme.',
        'KCG page "NAMO E-Tablet Scheme", section "Token amount of Tablet and Budget"', KCG_SCHEME, null, PAGE_DATE_NOTE,
      ),
      statedBudget: fact(
        'The page gives an initial budget of around Rs 200 crore and attributes the figure to the Chief Minister of Gujarat. It names no year, no budget head and no later allocation.',
        'The initial budget set aside for this scheme is around Rs.200 crore',
        'KCG page "NAMO E-Tablet Scheme", section "Token amount of Tablet and Budget"', KCG_SCHEME, null, PAGE_DATE_NOTE,
      ),
      listedAmongProgrammes: fact(
        'The Knowledge Consortium home page still lists "NAMO E-Tablet Scheme" among its schemes and programmes. Listing a scheme is not a statement that it is running or open.',
        'NAMO E-Tablet Scheme',
        'KCG home page, programmes and schemes carousel', KCG_HOME, null, 'The home page prints no date for the carousel; its notice board prints dated items (newest read: 14-11-25).',
      ),
      noticeBoardCheck: fact(
        'The notice board items read on 2026-12-07 (newest dated 14-11-25) concern research fellowships, research aid, GSIRF and PM-USHA. None mentions the tablet scheme, so no dated notice for it was found there.',
        'Revised Government Resolution of Research Aid for Faculty in Higher Education',
        'KCG home page, section "Notice Board" (items dated 14-11-25 and 01-11-25)', KCG_HOME, null, 'Items are dated individually on the page; the newest one read is dated 14-11-25.',
      ),
    },
    journey: [
      { n: 1, field: 'eligibilityPointer', text: 'Check the page\'s only stated conditions: 12th passed from a recognised board in Gujarat, first year of college or polytechnic.' },
      { n: 2, field: 'marketPrice', text: 'Read the benefit as a concession: a token amount of Rs 1000 against a market price the page puts at Rs 8000 to Rs 9000. It is not a free device.' },
      { n: 3, field: 'noticeBoardCheck', text: 'No dated tablet notice was found on the official notice board. Do not treat the scheme as open on this basis.' },
      { n: 4, field: 'listedAmongProgrammes', text: 'Ask your college or the Knowledge Consortium of Gujarat office whether tablets are being supplied this year. Do not pay anyone or share OTPs.' },
    ],
    notRead: [
      'any current-year government resolution, circular or notice for the scheme',
      'the Gujarat Directorate of Technical Education pages (the notification and resolution listings did not load any entries on the research machine)',
      'Gujarat Informatics tender documents (the server returned HTTP 502)',
      'document checklist, application steps, verification, tracking, corrections and grievance contacts for this scheme',
      'the myScheme page (script-rendered, no scheme text returned)',
    ],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the Knowledge Consortium of Gujarat scheme page and home page.' }],
  },
];

/** Bytes and SHA-256 of the fetched files the quotes above were checked against on 2026-12-07. Pages can change after this date. */
export const FETCH_EVIDENCE = Object.freeze([
  { url: KCG_SCHEME, fetchedOn: LAST_VERIFIED, bytes: 68857, sha256: '0d88bde5aae6f243ed84b1f78ce50bb416b80700734bf1c2bf33e38c54e123eb' },
  { url: KCG_HOME, fetchedOn: LAST_VERIFIED, bytes: 101534, sha256: '8a4f032a43520838b3d1617e4ef3082ea6a968669a57ce57a9ebc70ca65407aa' },
  { url: DG_TABLET, fetchedOn: LAST_VERIFIED, bytes: 42562, sha256: 'bd8015c55989bbf4d3b7c9ccdf0e8d4ecc47e0897db611b50e1aabf25460c48d' },
]);

/** What was searched for and not found or not readable, so no gap is silently filled. */
export const COVERAGE_GAPS = Object.freeze([
  'No official page read gives a current academic year, an application window, a document list or a registration link for the scheme.',
  'Whether the scheme is currently being implemented is not confirmed by any official page read. A newspaper report says the State told the Assembly that tablets had not been given for two years; newspaper reports are not official sources and are not recorded as facts here.',
  'Websites that describe the scheme as open for online registration are not official and were not used.',
  'An income limit, a category rule or a device specification is not stated on the official page read, so none is given.',
]);

export const SAFETY_NOTES = Object.freeze([
  'There is no official online registration link for this scheme in the sources read. Do not use a site that asks for a fee or an OTP to "register" for a tablet.',
  'Civic Help Setu never collects Aadhaar, OTP, bank details or original documents. Pay the token amount only through the institution or office that the government names in writing.',
  'The token amount on the page is Rs 1000. A request for a different amount, or for payment to a personal account, should be checked with the college and reported.',
]);

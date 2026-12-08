/**
 * @file issue2484TamilNaduBicycleData.js
 * @description Source-grounded record for the Tamil Nadu free bicycle scheme for Class XI students: the 2026-27 announcement in the
 * Revised Budget speech, the Backward Classes department's Policy Note 2025-26 with last year's numbers, and the citizen charters
 * of the Backward Classes and the Adi Dravidar and Tribal Welfare departments (#2484). Field-level shape as in the disability-device
 * records (#2477): { value, quote, locator, sourceUrl, publishedOn, publishedNote, lastVerifiedOn }.
 *
 * - `quote` is a short verbatim fragment (25 words or fewer) of the official text read on 2026-12-07. Each quote was machine-checked
 *   against the text extracted from the fetched file (see `FETCH_EVIDENCE` for bytes and SHA-256).
 * - `publishedOn: null` means the source prints no publication date; `publishedNote` says what it does print.
 * - The record is `pending_review`, so no route can be shown as open until a maintainer approves it.
 * - Not repeated: the Class 11 target group, the "irrespective of parental income" wording, the free bus pass and the residential
 *   exclusion from the Backward Classes web page (#2461, record `tn-free-bicycle-class-11`). This data adds the 2026-27 announcement,
 *   the 2024-25 and 2025-26 numbers, the SC/ST route, the school-headmaster route and the arithmetic they support.
 */

export const LAST_VERIFIED = '2026-12-07';

const fact = (value, quote, locator, sourceUrl, publishedOn = null, publishedNote = null) => ({
  value, quote, locator, sourceUrl, publishedOn, publishedNote, lastVerifiedOn: LAST_VERIFIED,
});
const route = (extra) => ({ cycle: null, opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, applyUrl: null, ...extra });

export const SPEECH = 'https://financedept.tn.gov.in/en/my-documents/2020/07/RBE-English_Speech_2026-27_Final-1.pdf';
export const BC_POLICY_NOTE = 'https://cms.tn.gov.in/cms_migrated/document/docfiles/bcmbc_e_pn_2025_26.pdf';
export const BC_CHARTER = 'https://bcmbcmw.tn.gov.in/pdf/bcmbc_e_cc_2023_24.pdf';
export const ADTW_CHARTER = 'https://cms.tn.gov.in/cms_migrated/document/docfiles/adtw_e_cc_2023_24.pdf';

const PN_NOTE = 'The Policy Note prints "POLICY NOTE - 2025-2026" and no publication date.';
const BC_CC_NOTE = 'The charter prints "CITIZEN CHARTER 2023 - 2024" and no publication date.';
const ADTW_CC_NOTE = 'The charter prints a 2023-24 citizen charter title and no publication date.';

/**
 * Figures copied from the sources, kept apart so arithmetic never parses prose. Amounts are in Rs crore, counts in students.
 * 2026-27 count is the speech's "approximately 5.32 lakh", so any per-bicycle figure from it is approximate.
 */
export const FIGURES = Object.freeze({
  y2024_25: { source: 'bcPolicyNote2024_25', students: 374051, crore: 180.34, boys: { students: 165533, crore: 81.10 }, girls: { students: 208518, crore: 99.24 } },
  y2025_26: { source: 'bcPolicyNote2025_26', allottedCrore: 193.06, bcCrore: 100.64, mbcDncCrore: 92.42 },
  y2026_27: { source: 'budgetBrandedBicycles2026_27', studentsApprox: 532000, crore: 277 },
});

export const BICYCLE_RECORDS = [
  {
    id: 'tn-free-bicycle-class-xi-2026-27',
    name: 'Tamil Nadu free bicycles for Class XI students: 2026-27 announcement, past numbers and school-headmaster route',
    kind: 'scheme',
    assetTypes: ['bicycle'],
    implementingBody: 'School headmasters distribute; funded through the Backward Classes, Most Backward Classes and Denotified Communities Welfare Department and the Adi Dravidar and Tribal Welfare Department, and (for 2026-27) the State budget',
    coverage: { scope: 'state', states: ['Tamil Nadu'] },
    benefitForm: 'in-kind-asset',
    student: { levels: ['class-11'], basisField: 'budgetBrandedBicycles2026_27' },
    financialYear: '2026-27',
    sourceUrl: SPEECH,
    publishedOn: '2026-08-05',
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: route({
      mode: 'institution_mediated',
      note: 'Both charters give the school headmaster as the officer to contact and describe no application form, portal, dates or documents. The 2026-27 announcement gives no distribution calendar. The route is school-mediated and never shown as open.',
    }),
    links: [
      { url: SPEECH, role: 'official Revised Budget Estimates 2026-27 speech (Finance Department)', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200. First page: speech presenting the Revised Budget Estimates for 2026-27 to the Assembly on 5th August 2026.' },
      { url: BC_POLICY_NOTE, role: 'official Policy Note 2025-26, Backward Classes and Most Backward Classes Welfare (Demand No. 9)', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200. Section 4 "Bicycle Distribution Scheme", pages 28 to 29.' },
      { url: BC_CHARTER, role: 'official citizen charter 2023-24, Backward Classes, Most Backward Classes and Minorities Welfare', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200.' },
      { url: ADTW_CHARTER, role: 'official citizen charter 2023-24, Adi Dravidar and Tribal Welfare', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200.' },
    ],
    facts: {
      budgetBrandedBicycles2026_27: fact(
        'In the Revised Budget speech of 5 August 2026 the Finance Minister said modern, branded bicycles with helmets and water bottles will be given to approximately 5.32 lakh Class XI students in Government and Government-aided schools in the current academic year, with about Rs 277 crore allocated. The speech gives no distribution dates, no eligibility rule beyond Class XI in these schools, and does not say how this relates to the department schemes below.',
        'Modern, branded bicycles equipped with helmets and water bottles will be provided to approximately 5.32 lakh Gen-Z students',
        'Speech, numbered paragraph 18', SPEECH, '2026-08-05',
      ),
      budgetAmount2026_27: fact(
        'The same paragraph puts the estimated amount allocated to the scheme at Rs 277 crore.',
        'An estimated amount of Rs.277 crore is allocated towards this scheme.',
        'Speech, paragraph 18', SPEECH, '2026-08-05',
      ),
      bcPolicyNote2025_26: fact(
        'The Backward Classes department\'s Policy Note 2025-26 says the Government provides bicycles to Class 11 students belonging to Backward Classes, Most Backward Classes and Denotified Communities in Government, Government-aided and partially Government-aided schools.',
        'the Government provides bicycles to students studying 11th standard belonging to Backward',
        'Policy Note 2025-26, section 4 "Bicycle Distribution Scheme", page 28', BC_POLICY_NOTE, null, PN_NOTE,
      ),
      bcPolicyNote2024_25: fact(
        'In the academic year 2024-25, 3,74,051 students were provided bicycles worth Rs 180.34 crore under this scheme: 1,65,533 bicycles for boys (Rs 81.10 crore) and 2,08,518 for girls (Rs 99.24 crore); by category, BC 1,91,788 (Rs 92.45 crore) and MBC/DNC 1,82,263 (Rs 87.89 crore).',
        '3,74,051 students were provided bicycles worth Rs.180.34 crore during the academic year 2024-2025.',
        'Policy Note 2025-26, section 4, table on pages 28 to 29', BC_POLICY_NOTE, null, PN_NOTE,
      ),
      bcPolicyNote2025_26Allotment: fact(
        'For 2025-26 a total of Rs 193.06 crore was allotted: Rs 100.64 crore for the Backward Classes Welfare Department and Rs 92.42 crore for the Most Backward Classes and Denotified Communities Welfare Department. The note gives no count of students for 2025-26.',
        'For the year 2025-2026, a total of Rs.193.06 crore has been allotted',
        'Policy Note 2025-26, section 4, page 29', BC_POLICY_NOTE, null, PN_NOTE,
      ),
      bcCharter: fact(
        'The Backward Classes charter says bicycles are supplied to 11th standard students of Government, Government-aided and partially aided schools irrespective of income and community, and names the concerned school headmaster as the official to contact. It is the 2023-24 charter, so it may not describe the 2026-27 scheme.',
        'Concerned School Headmaster.',
        'Charter 2023-24, "Distribution of Free Bi-Cycles", "Officials to be contacted"', BC_CHARTER, null, BC_CC_NOTE,
      ),
      adtwCharter: fact(
        'The Adi Dravidar and Tribal Welfare charter, item 4.4, says bicycles are supplied free of cost to Adi Dravidar, Scheduled Tribes and Adi Dravidar Christian girls and boys studying in Std XI in Government, Government-aided and partly aided schools, through the headmaster of the school.',
        'Adi Dravidar Christian Girls & Boys',
        'Charter 2023-24, table of education schemes, item 4.4 "Bicycles"', ADTW_CHARTER, null, ADTW_CC_NOTE,
      ),
    },
    journey: [
      { n: 1, field: 'budgetBrandedBicycles2026_27', text: 'The 2026-27 budget announces branded bicycles for Class XI students in Government and Government-aided schools. No distribution dates are given.' },
      { n: 2, field: 'adtwCharter', text: 'The charters describe the department routes: Backward Classes, Most Backward Classes and Denotified Communities students through the Backward Classes department; Adi Dravidar and Scheduled Tribe students through the Adi Dravidar and Tribal Welfare Department. Both go through the school.' },
      { n: 3, field: 'bcCharter', text: 'Ask the school headmaster when and how bicycles are being given this year. No separate application is described in any source read.' },
      { n: 4, field: 'bcPolicyNote2024_25', text: 'For scale: 3,74,051 bicycles were provided in 2024-25 under the Backward Classes department scheme.' },
    ],
    notRead: [
      'any Government Order, distribution calendar or selection procedure for 2026-27',
      'how the 2026-27 branded-bicycle scheme relates to the department schemes (the speech does not say)',
      'the School Education Department\'s own policy note (its 2024-25 and 2025-26 notes returned HTTP 404 at the addresses tried)',
      'tnschools.gov.in pages, student-record (EMIS) steps and correction or grievance workflow',
      'the Adi Dravidar and Tribal Welfare Policy Note (no bicycle mention in the 2025-26 note read)',
    ],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the 2026-27 Revised Budget speech, the 2025-26 Backward Classes Policy Note and the two 2023-24 citizen charters.' }],
  },
];

/** Bytes and SHA-256 of the fetched files the quotes above were checked against on 2026-12-07. Pages can change after this date. */
export const FETCH_EVIDENCE = Object.freeze([
  { url: SPEECH, fetchedOn: LAST_VERIFIED, bytes: 579580, sha256: '60d21d089ad7ecb522356738628b17eb57c95bd997234d61f77367ab3d1a8eab' },
  { url: BC_POLICY_NOTE, fetchedOn: LAST_VERIFIED, bytes: 4475270, sha256: '5c57b68c953be32c73e2553306992d387ace19e399e9b676760c827479996ba0' },
  { url: BC_CHARTER, fetchedOn: LAST_VERIFIED, bytes: 1490968, sha256: 'cca1257cfca6cbf5f52cf0a0a006f977483f3b612dc111eca8d88fc188215a6e' },
  { url: ADTW_CHARTER, fetchedOn: LAST_VERIFIED, bytes: 500787, sha256: 'fec36155fd1cb82eedc5480d2dedec47453cb209a395ecdb2f2750de3c204b45' },
]);

/** What was searched for and not found or not readable, so no gap is silently filled. */
export const COVERAGE_GAPS = Object.freeze([
  'No official order or notice gives a 2026-27 distribution calendar, a selection procedure, documents or a correction workflow. Newspaper reports of a purchase order and a December start are not official sources and are not recorded as facts.',
  'It is not stated in the speech whether the 2026-27 branded bicycles replace or add to the Backward Classes and Adi Dravidar schemes, or whether the 2025-26 distribution happened as allotted.',
  'The School Education Department\'s own policy note and tnschools.gov.in were not readable for this topic.',
  'The citizen charters are for 2023-24; conditions in them (such as the residential-hostel exclusion held in #2461) may have changed.',
]);

export const SAFETY_NOTES = Object.freeze([
  'No source read describes an online form, a fee or an agent for this scheme. Bicycles are described as given through the school. Do not pay anyone to "register" for a free bicycle.',
  'Do not share an OTP, Aadhaar or bank details with anyone who claims to be arranging bicycles. Civic Help Setu never collects them.',
  'If a school or person asks for money to hand over a bicycle, report it to the District Backward Classes and Minorities Welfare Officer (the charter lists these officers) or to the department.',
]);

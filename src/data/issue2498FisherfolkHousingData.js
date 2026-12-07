/**
 * @file issue2498FisherfolkHousingData.js
 * @description Versioned, source-grounded records on housing and convergence support for fisherfolk and coastal households (#2498).
 *
 * The honest slice that official documents support: (1) PMMSY "integrated modern coastal fishing villages", where disaster-resilient
 * houses are among village-level items a State can propose (a project for a village, not a grant to a household), and (2) the former
 * Blue Revolution sub-component "Housing for fishers", which is an ended programme (shown as legacy, never as an open application).
 * No source read gives a current individual-household housing grant for fishers, and none was read for disaster-affected coastal
 * households; both are listed as gaps. State fisheries department pages found by search could not be fetched with certificate checks
 * on (a 404 or a hostname mismatch), so no State scheme is recorded.
 *
 * Every fact is { value, sourceUrl, publishedOn, publishedBasis, locator, quote, lastVerifiedOn }. `quote` is a short verbatim excerpt
 * machine-checked against the fetched text on 2026-12-07; PDF page numbers count from the first PDF page. `publishedOn: null` means no
 * full date is printed (the basis says what is). Nothing is guessed. Records are `pending_review`; none has an application window.
 */

export const VERIFIED_ON = '2026-12-07';

const OG = 'https://www.dof.gov.in/static/uploads/2025/08/89f0158000ddb527f339428aef82a676.pdf';
const PIB26 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2238746&reg=3&lang=1';
const PIB24 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2083813&reg=3&lang=2';
const NFDB = 'https://www.dof.gov.in/static/uploads/2026/04/825b3e3931eb99b28126aa26616712d8.pdf';
const HB = 'https://www.dof.gov.in/static/uploads/2025/09/df5962d4c1cbaf9b18bb2a71e715c091.pdf';

const f = (value, sourceUrl, publishedOn, publishedBasis, locator, quote) => ({
  value, sourceUrl, publishedOn, publishedBasis, locator, quote, lastVerifiedOn: VERIFIED_ON,
});
const og = (value, locator, quote) => f(value, OG, null, 'Cover prints "June, 2020"; no day is printed. The file is hosted on dof.gov.in.', locator, quote);
const pib26 = (value, locator, quote) => f(value, PIB26, '2026-03-12', 'PIB release "Fund allocation for blue revolution", Posted On 12 MAR 2026.', locator, quote);
const pib24 = (value, locator, quote) => f(value, PIB24, '2024-12-12', 'PIB "Year End Review 2024: Department of Fisheries", Posted On 12 DEC 2024.', locator, quote);
const nfdb = (value, locator, quote) => f(value, NFDB, null, 'The report covers 2017-18; no publication date is printed. The "2026/04" in the file path is an upload folder, not a printed date.', locator, quote);
const hb = (value, locator, quote) => f(value, HB, null, 'Cover prints "November, 2020"; no day is printed.', locator, quote);
const gap = (topic, note) => ({ topic, status: 'not_specified_in_sources_read', note, checkedOn: VERIFIED_ON });

export const BENEFIT_KINDS = Object.freeze({
  village_project: 'A project for a whole coastal fishing village, proposed by a State/UT. It is not a grant paid to one household.',
  ended_grant_share: 'A former Centrally Sponsored Scheme sub-component that paid housing assistance through States. It ended; it is not open.',
});

export const FISHERFOLK_HOUSING_RECORDS = [
  {
    id: 'pmmsy-integrated-coastal-fishing-villages',
    name: 'PMMSY: integrated modern coastal fishing villages (disaster-resilient houses as a village-level item)',
    status: 'current_scheme_document',
    scope: 'community',
    implementingBody: 'Department of Fisheries, Ministry of Fisheries, Animal Husbandry and Dairying, through States/UTs',
    geography: 'Coastal fishing villages chosen by States/UTs',
    schemeYears: 'Pradhan Mantri Matsya Sampada Yojana (operational guidelines June 2020; scheme years are not restated here)',
    sourceUrl: OG,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    benefit: { kind: 'village_project', kindFactKey: 'villages', whoPaysWhom: 'Central and State/UT funds pay for village projects proposed by the State/UT; no payment goes to a household for its own house.', whoPaysWhomFactKey: 'villages' },
    application: { status: 'not_applicable', opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, note: 'A State/UT proposes village projects; there is no household application route in the guidelines read.' },
    facts: {
      villages: og(
        'Integrated modern coastal fishing villages will get gap-filling infrastructure and amenities, including disaster-resilient houses and cyclone and tsunami shelters, to the extent possible.',
        'PMMSY strategy section after para 2.2, item (f), PDF page 51',
        'disaster resilient houses, cyclone and tsunami shelters, post-harvest amenities',
      ),
      localNeeds: og(
        'The items are identified on local needs and priorities in a participatory and integrated manner, so what a village gets depends on its own proposal.',
        'PMMSY strategy section after para 2.2, item (f), PDF page 51',
        'identified based on local needs and priorities in a participatory and integrated manner',
      ),
      avoidDuplication: og(
        'Activities funded under other schemes of the Government of India or the States/UTs should, as far as possible, be avoided when seeking the earmarked PMMSY funds for integrated coastal fishing villages. A household house that another housing scheme can fund is therefore expected to come from that scheme.',
        'Annexure-III, item 6.1 terms and conditions, PDF page 193',
        'activities that are funded under other schemes of GoI and/or States/UTs should be avoided',
      ),
      beneficiaries: og(
        'The intended PMMSY beneficiaries are listed in para 8.1 and include fishers, fish workers and SCs/STs/women/differently abled persons, alongside institutions. This lists who the scheme is for; it does not say each gets a house.',
        'Para 8.1, PDF page 14',
        'The intended beneficiaries under the Pradhan Mantri Matsya Sampada Yojana',
      ),
      convergence: og(
        'PMMSY says it envisages convergence with various Central schemes wherever feasible. The list of schemes in para 10.2 names Sagarmala, PM Kisan SAMPADA, MGNREGS, RKVY, NRLM, Commerce schemes and KCC; no housing scheme is named there.',
        'Para 10.1, PDF page 23',
        'PMMSY envisages suitable linkages and convergence with various Central government schemes wherever feasible',
      ),
    },
    gaps: [
      gap('an individual household house grant under PMMSY', 'None was found in the guidelines read. The village item is a project, not a payment to a household.'),
      gap('unit cost, beneficiary share and approval status for housing inside a village project', 'The housing items inside Annexure-III 6.1 carry no separate unit cost in the text read; ask the State Fisheries Department.'),
      gap('which villages are selected and how a village is proposed', 'Not answered in the sections read; the State/UT proposes.'),
      gap('status tracking and grievance route', 'Not stated for housing in the sections read.'),
    ],
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the PMMSY Operational Guidelines (June 2020).' }],
  },
  {
    id: 'blue-revolution-housing-for-fishers-ended',
    name: 'Blue Revolution: "Housing for fishers" sub-component of the National Scheme of Welfare of Fishermen (ended)',
    status: 'legacy_document',
    scope: 'household',
    implementingBody: 'Department of Fisheries (Centrally Sponsored Scheme, implemented through States/UTs)',
    geography: 'States/UTs that received sanctions (see the handbook table)',
    schemeYears: 'FY 2015-16 to 2019-20 as shown in the Handbook; the Blue Revolution CSS ended on 31 March 2020',
    sourceUrl: PIB26,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    benefit: { kind: 'ended_grant_share', kindFactKey: 'subComponent', whoPaysWhom: 'The Centre and the State shared the cost (50:50 for general States, 80:20 for North Eastern and Himalayan States, 100% Centre for UTs); the sub-component is no longer open.', whoPaysWhomFactKey: 'sharing' },
    application: { status: 'ended_programme', opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, note: 'Ended programme. Never an application window.' },
    facts: {
      subComponent: pib26(
        'The Blue Revolution scheme had a National Scheme of Welfare of Fishermen component whose sub-components included "Housing for fishers".',
        'Reply to part (a), PDF page 1',
        '(ii) Housing for fishers',
      ),
      sharing: pib26(
        'Assistance in the welfare sub-components was shared 50:50 for General States, 80:20 for North Eastern and Himalayan States and 100% for Union Territories.',
        'Reply to part (a), PDF page 1',
        'shared in the ratio of 50:50 for General States, 80:20 for North Eastern States',
      ),
      pmmsyNow: pib26(
        'The same release says PMMSY "presently" provides financial assistance for fishing infrastructure such as ice plants and cold storages; it does not list individual fisher housing.',
        'Reply to part (c), PDF page 1',
        'provides financial assistance for creation of modern fishing infrastructures, ice plants/ cold storages',
      ),
      ended: og(
        'The Blue Revolution scheme ended on 31 March 2020. PMMSY only meets committed liabilities of its approved projects.',
        'Para 29, PDF page 41',
        'ended on 31st March 2020',
      ),
      purpose: nfdb(
        'The National Scheme of Welfare of Fishermen provided financial assistance to fishers for construction of a house, community halls and tube-wells, and group accident insurance.',
        'Annual report, section "National Scheme for the Welfare of Fishermen"',
        'financial assistance to fishers for construction of house, community hall',
      ),
      handbook: hb(
        'The Handbook on Fisheries Statistics 2020 reports State-wise houses approved and amounts released under the Housing for Fishermen sub-component for 2015-16 to 2019-20.',
        'Table 9.1, Chapter 9 Fisheries Welfare',
        'sub-component of Housing for Fishermen of the Blue Revolution Scheme: 2015-16 to 2019-20',
      ),
      units: pib24(
        'A 2024 review says 18,481 housing units for fishers were supported with an outlay of Rs 256.89 crore under Blue Revolution (a total over the scheme years, not a per-house amount).',
        'Department of Fisheries achievements list',
        '18481 housing units for fishers were supported with an outlay of Rs.256.89 crore',
      ),
    },
    gaps: [
      gap('per-house unit cost, eligibility and beneficiary share under the ended sub-component', 'No official norm text was read (the documents give totals and sharing ratios). Treat any figure from other sites as unverified.'),
      gap('whether any State continues a fisher housing scheme from its own funds', 'State fisheries department pages could not be fetched with certificate checks on, so no State scheme is recorded.'),
    ],
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial legacy record from a PIB release (12 Mar 2026), the PMMSY guidelines, the NFDB annual report and the 2020 Handbook.' }],
  },
];

/** Topics asked for in the issue that no source read answers. Never filled from memory. */
export const UNANSWERED_TOPICS = Object.freeze([
  gap('housing or relocation support for disaster-affected coastal households', 'No official source on this was read. Ask the district disaster management authority or the Urban Local Body/Gram Panchayat.'),
  gap('land and tenure rules for fisher houses on coastal land (for example coastal regulation zone)', 'Not answered by the sources read.'),
  gap('State-level fisher housing and beneficiary lists', 'Not recorded; State pages could not be read.'),
]);

/** Static Civic Help Setu safety copy. It is our own guidance, not a fact read from a source. */
export const SAFETY_NOTES = Object.freeze([
  'Civic Help Setu never asks for Aadhaar numbers, bank details, OTPs, passwords or scans of land or boat papers. Do not type them here.',
  'Do not pay an agent or any person to "arrange" a fisher house or a place on a beneficiary list. Ask the State Fisheries Department or the village panchayat what it requires.',
  'Never share an OTP with anyone who says they are helping with a fisheries housing application.',
  'A village project (for example disaster-resilient houses in a fishing village) is proposed by the State; it is not a form you fill in, and nobody can promise you a house under it.',
  'The Blue Revolution "Housing for fishers" sub-component has ended. Treat any message that offers it as current as unverified.',
]);

/**
 * @file issue2452ArhProjectLocatorData.js
 * @description City-wise records for the affordable rental housing project locator (#2452): which cities have Affordable Rental
 * Housing Complexes (ARHC, the 2020 sub-scheme of PMAY-U) that official sources name, with operator, units, rent where published,
 * tenant group and contact where published, and what is NOT published (vacancies, per-city rent, a tenant form).
 *
 * Complementary to the ARH guide records of #2441 (src/data/issue2441PmayU2OverviewData.js, record `pmay-u2-arh`: general rules, two
 * models) and the ARH tenant access guide of #2444 (open PR #2629: legacy ARHC vs ARH vertical, tenant conditions, portal pages).
 * None of that is repeated; this file adds named cities and projects. Cross-referenced by text only; nothing is imported from open PRs.
 *
 * Three words are kept apart because the sources do:
 *  - "converted" (Model-1): a vacant government house turned into a rental unit. The count is a Ministry figure; occupancy is not stated;
 *  - "sanctioned" (Model-2): a proposal approved for an operator. Not a built or occupied home;
 *  - "allotted / in operation": shown only where an operator's own page says homes were handed over (Chandigarh Housing Board).
 * A PMAY-U 2.0 ARH vertical project: none could be verified (the Ministry has issued an Expression of Interest only).
 *
 * Fact shape: { value, quote, quoteBasis, locator, sourceUrl, publishedOn, dateBasis, lastVerifiedOn } (the #2535/#2475 engines).
 * `quote` is a short verbatim fragment (25 words or fewer) machine-matched, case-sensitively and after whitespace normalisation,
 * against text extracted on 2026-12-07 (pdftotext for PDFs, tag-stripped HTML for pages). Where a PDF extraction drops the letters
 * "fl" or "fi" (for example "ats" for "flats"), no quote is taken across those words. All records are `pending_review`.
 * Read on 2026-12-07; last verified 2026-12-07. No record shows an open application window or an available home.
 */

export const LAST_VERIFIED = '2026-12-07';
export const READ_ON = '2026-12-07';

const DECK = 'https://pmaymis.gov.in/pmaymis2_2024/Pmay_2.0_new.pdf';
const GROUP3 = 'https://pmaymis.gov.in/PMAYMIS2_2024/Group3.pdf';
const PIB_2022 = 'https://pib.gov.in/PressReleasePage.aspx?PRID=1807570';
const PIB_2025 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2114459';
const PIB_2026 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2289996';
const CHB_NEWSLETTER = 'https://chbonline.in/wp-content/uploads/2021/09/chb-2.pdf';
const CHB_PAGE = 'https://chbonline.in/cancellation-order-of-allotment-of-small-flats-under-the-a-r-h-cs-dt-02-02-2026/';

const TEXT = 'machine_checked_text';

const DECK_DATE = { publishedOn: '2024-11-18', dateBasis: 'The cover prints "18th November-2024" under the name of the Joint Secretary and Mission Director.' };
const G3_DATE = { publishedOn: null, dateBasis: 'The slide deck prints no date.' };
const PIB22_DATE = { publishedOn: '2022-03-21', dateBasis: 'PIB prints "21 MAR 2022".' };
const PIB25_DATE = { publishedOn: '2025-03-24', dateBasis: 'PIB prints "24 MAR 2025".' };
const PIB26_DATE = { publishedOn: '2026-07-27', dateBasis: 'PIB prints "27 JUL 2026".' };
const CHB_NL_DATE = { publishedOn: null, dateBasis: 'The newsletter cover prints "September 2021" (month only); no day is printed.' };
const CHB_PAGE_DATE = { publishedOn: '2026-02-03', dateBasis: 'The page lists the order under "February 3, 2026" (dated 02.02.2026 in its title).' };

const fact = (value, quote, locator, sourceUrl, date) => ({
  value, quote, quoteBasis: TEXT, locator, sourceUrl, publishedOn: date.publishedOn, dateBasis: date.dateBasis, lastVerifiedOn: LAST_VERIFIED,
});
const deck = (value, quote, locator = 'Slide 8, "Affordable Rental Housing Complexes", Model 1') => fact(value, quote, locator, DECK, DECK_DATE);
const pib22 = (value, quote, locator) => fact(value, quote, locator, PIB_2022, PIB22_DATE);

const noWindow = { opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, applyUrl: null };
const NO_APPLICATION = { route: 'contact_operator_or_ulb', note: 'No source read gives a public application form, a vacancy list or a date for this project. Ask the operator or the Urban Local Body.', ...noWindow };

const base = (o) => ({
  benefitForm: 'in-kind-rented-home',
  lastVerifiedOn: LAST_VERIFIED,
  reviewStatus: 'pending_review',
  version: 1,
  application: NO_APPLICATION,
  vacancies: 'not_published',
  ...o,
});

const MODEL1_NOTE = 'The count is the number of vacant government houses converted into rental units. Occupancy, rent, vacancy and tenant allotment are not stated in this source.';
const MODEL1_CAT = 'model1_converted_units_reported';

export const ARH_RECORDS = [
  base({
    id: 'arh-chandigarh-maloya',
    state: 'Chandigarh',
    city: 'Chandigarh',
    project: 'Maloya, Chandigarh',
    model: 'Model-1 (conversion of vacant government houses)',
    statusCategory: 'allotment_operating_operator_source',
    operator: 'Chandigarh Housing Board (State Level Nodal Agency and Concessionaire)',
    name: 'Chandigarh: ARHC at Maloya (Chandigarh Housing Board)',
    sourceUrl: CHB_NEWSLETTER,
    publishedOn: null,
    publishedBasis: CHB_NL_DATE.dateBasis,
    units: { converted: 2195, allotted: 1703 },
    facts: {
      operator: fact(
        'The Chandigarh Administration appointed the Chandigarh Housing Board (CHB) as the State Level Nodal Agency and Concessionaire for the ARHC scheme.',
        'Chandigarh Administration appointed the Chandigarh Housing Board as State Level Nodal Agency and Concessionaire for this Scheme',
        'Newsletter, "ARHC Implementation"', CHB_NEWSLETTER, CHB_NL_DATE,
      ),
      tenantGroup: fact(
        'The vacant small flats at Maloya were used to relocate occupants of pre-fab shelters at Sector 52 and Sector 56. This is a relocation route for identified families, not an open pool for any applicant.',
        'it was decided to relocate occupants of Pre-Fab Shelters at Sector-52 & 56 under the ARHC Scheme',
        'Newsletter, "ARHC Implementation"', CHB_NEWSLETTER, CHB_NL_DATE,
      ),
      allotted: fact(
        'The newsletter says 1,703 flats had been allotted to families from the identified pre-fab shelters (September 2021), out of 2,195 vacant flats earmarked. It does not say how many were still unallotted afterwards.',
        'CHB has allotted 1703',
        'Newsletter, "ARHC Implementation"', CHB_NEWSLETTER, CHB_NL_DATE,
      ),
      converted: deck(
        'A Ministry deck of 18 November 2024 counts 2,195 vacant houses converted into ARHCs in Chandigarh.',
        '5,648 vacant houses converted into ARHCs - Chandigarh (2,195)',
      ),
      convertedMarch2022: pib22(
        'A Ministry reply of 21 March 2022 shows Chandigarh with 2,195 houses to be converted and 2,195 converted.',
        'Chandigarh 2,195 2,195',
        'Annexure, Model-1 state table, row 2',
      ),
      rent: fact(
        'Initial monthly rent was fixed at Rs 3,000, raised by 8 per cent every two years, with a maximum rental period of 25 years under the scheme.',
        'as Rs 3000/- with biennially enhancement by 8% and the maximum rental period under the scheme as 25 years',
        'Newsletter, "ARHC Implementation"', CHB_NEWSLETTER, CHB_NL_DATE,
      ),
      rentCorroboration: fact(
        'A Ministry slide deck also gives Rs 3,000 per month with an 8 per cent biennial increase for Chandigarh.',
        'Rent of Rs3000 per month was fixed with increase of 8% biennially',
        'Group 3 deck, "Previous Experience under ARHC"', GROUP3, G3_DATE,
      ),
      stillOperating: fact(
        'The CHB website lists an order dated 2 February 2026 about cancellation of allotments of small flats under the ARHCs, so allotments under the scheme were still being administered in 2026. The order itself names individuals and is not reproduced here.',
        'Cancellation Order of allotment of Small Flats, under the (A.R.H.Cs) dt.02.02.2026',
        'CHB public notices page, post title', CHB_PAGE, CHB_PAGE_DATE,
      ),
      contact: fact(
        'The CHB website prints the contact telephone 91-0172-2511131-39 and the email info@chbonline.in.',
        '91-0172-2511131-39 info@chbonline.in',
        'CHB website header', CHB_PAGE, CHB_PAGE_DATE,
      ),
    },
    notPublished: ['Vacant flats now available', 'A general-public application form', 'Documents asked of tenants', 'Rent after the escalations that have since applied'],
  }),

  base({
    id: 'arh-surat',
    state: 'Gujarat',
    city: 'Surat',
    project: 'Surat (Model-1 conversion; a separate Model-2 proposal is also listed)',
    model: 'Model-1 converted; Model-2 sanctioned',
    statusCategory: MODEL1_CAT,
    operator: 'Not stated in the sources read (Model-2 proposal: Mitsumi Housing Pvt. Ltd.)',
    name: 'Gujarat: Surat ARHC units',
    sourceUrl: DECK,
    ...DECK_DATE,
    publishedBasis: DECK_DATE.dateBasis,
    units: { converted: 393, sanctionedModel2: 453 },
    facts: {
      converted: deck(`Surat: 393 vacant houses converted into ARHCs. ${MODEL1_NOTE}`, 'Surat (393), Ahmedabad (1,376) and Rajkot (698) in Gujarat'),
      model2Sanctioned: pib22(
        'A Model-2 proposal of 453 units by Mitsumi Housing Pvt. Ltd. in Surat was sanctioned as of March 2022. Sanctioned is not built or occupied.',
        'Surat, Gujarat Mitsumi Housing Pvt. Ltd. 453',
        'Annexure, Model-2 table, row 9',
      ),
    },
    notPublished: ['Operator of the converted units', 'Rent', 'Tenant group', 'Vacancy'],
  }),
  base({
    id: 'arh-ahmedabad',
    state: 'Gujarat',
    city: 'Ahmedabad',
    project: 'Ahmedabad (Model-1 conversion)',
    model: 'Model-1 converted',
    statusCategory: MODEL1_CAT,
    operator: 'Not stated in the sources read',
    name: 'Gujarat: Ahmedabad ARHC units',
    sourceUrl: DECK,
    ...DECK_DATE,
    publishedBasis: DECK_DATE.dateBasis,
    units: { converted: 1376 },
    facts: {
      converted: deck(`Ahmedabad: 1,376 vacant houses converted into ARHCs. ${MODEL1_NOTE}`, 'Surat (393), Ahmedabad (1,376) and Rajkot (698) in Gujarat'),
    },
    notPublished: ['Operator', 'Rent', 'Tenant group', 'Vacancy'],
  }),
  base({
    id: 'arh-rajkot',
    state: 'Gujarat',
    city: 'Rajkot',
    project: 'Rajkot (Model-1 conversion)',
    model: 'Model-1 converted',
    statusCategory: MODEL1_CAT,
    operator: 'Not stated in the sources read',
    name: 'Gujarat: Rajkot ARHC units',
    sourceUrl: DECK,
    ...DECK_DATE,
    publishedBasis: DECK_DATE.dateBasis,
    units: { converted: 698 },
    facts: {
      converted: deck(`Rajkot: 698 vacant houses converted into ARHCs. ${MODEL1_NOTE}`, 'Surat (393), Ahmedabad (1,376) and Rajkot (698) in Gujarat'),
    },
    notPublished: ['Operator', 'Rent', 'Tenant group', 'Vacancy'],
  }),
  base({
    id: 'arh-chittorgarh',
    state: 'Rajasthan',
    city: 'Chittorgarh',
    project: 'Chittorgarh (Model-1 conversion)',
    model: 'Model-1 converted',
    statusCategory: MODEL1_CAT,
    operator: 'Not stated in the sources read',
    name: 'Rajasthan: Chittorgarh ARHC units',
    sourceUrl: DECK,
    ...DECK_DATE,
    publishedBasis: DECK_DATE.dateBasis,
    units: { converted: 480 },
    facts: {
      converted: deck(`Chittorgarh: 480 vacant houses converted into ARHCs. ${MODEL1_NOTE}`, 'Chittorgarh (480), Rajasthan'),
    },
    notPublished: ['Operator', 'Rent', 'Tenant group', 'Vacancy'],
  }),
  base({
    id: 'arh-jammu',
    state: 'Jammu & Kashmir',
    city: 'Jammu',
    project: 'Jammu (Model-1 conversion)',
    model: 'Model-1 converted',
    statusCategory: MODEL1_CAT,
    operator: 'Not stated in the sources read',
    name: 'Jammu & Kashmir: Jammu ARHC units',
    sourceUrl: DECK,
    ...DECK_DATE,
    publishedBasis: DECK_DATE.dateBasis,
    units: { converted: 336 },
    facts: {
      converted: deck(`Jammu: 336 vacant houses converted into ARHCs. ${MODEL1_NOTE}`, 'Jammu (336), UT of J&K'),
      ministryConfirmation2026: fact(
        'A Ministry reply of 27 July 2026 says 336 units of houses had been converted into ARHCs in Jammu & Kashmir under Model-1. It repeats the count; it does not give rent or occupancy.',
        'a total of 336 units of houses has been converted into the ARHCs in Jammu & Kasmir',
        'Reply, paragraph on ARHCs', PIB_2026, PIB26_DATE,
      ),
    },
    notPublished: ['Operator', 'Rent', 'Tenant group', 'Vacancy'],
  }),
  base({
    id: 'arh-dehradun',
    state: 'Uttarakhand',
    city: 'Dehradun',
    project: 'Dehradun (Model-1 conversion)',
    model: 'Model-1 converted',
    statusCategory: MODEL1_CAT,
    operator: 'Not stated in the sources read',
    name: 'Uttarakhand: Dehradun ARHC units',
    sourceUrl: DECK,
    ...DECK_DATE,
    publishedBasis: DECK_DATE.dateBasis,
    units: { converted: 70 },
    facts: {
      converted: deck(`Dehradun: 70 vacant houses converted into ARHCs. ${MODEL1_NOTE}`, 'Dehradun (70) and Lalkuan (100) at Uttrakhand'),
    },
    notPublished: ['Operator', 'Rent', 'Tenant group', 'Vacancy'],
  }),
  base({
    id: 'arh-lalkuan',
    state: 'Uttarakhand',
    city: 'Lalkuan',
    project: 'Lalkuan (Model-1 conversion)',
    model: 'Model-1 converted',
    statusCategory: MODEL1_CAT,
    operator: 'Not stated in the sources read',
    name: 'Uttarakhand: Lalkuan ARHC units',
    sourceUrl: DECK,
    ...DECK_DATE,
    publishedBasis: DECK_DATE.dateBasis,
    units: { converted: 100 },
    facts: {
      converted: deck(`Lalkuan: 100 vacant houses converted into ARHCs. ${MODEL1_NOTE}`, 'Dehradun (70) and Lalkuan (100) at Uttrakhand'),
    },
    notPublished: ['Operator', 'Rent', 'Tenant group', 'Vacancy'],
  }),

  base({
    id: 'arh-sriperumbudur',
    state: 'Tamil Nadu',
    city: 'Sriperumbudur',
    project: 'Sriperumbudur (Model-2, two operators)',
    model: 'Model-2 sanctioned; part of 35,425 completed units',
    statusCategory: 'model2_completed_per_ministry_occupancy_unpublished',
    operator: 'SPR City Estates Pvt. Ltd.; SPR Construction Pvt. Ltd.',
    name: 'Tamil Nadu: Sriperumbudur ARHC proposals',
    sourceUrl: PIB_2022,
    ...PIB22_DATE,
    publishedBasis: PIB22_DATE.dateBasis,
    units: { sanctionedModel2: 18112 + 3969 },
    facts: {
      entityOne: pib22('SPR City Estates Pvt. Ltd.: 18,112 units sanctioned at Sriperumbudur (March 2022).', 'Sriperumbudur, Tamil Nadu SPR City Estates Pvt. Ltd. 18,112', 'Annexure, Model-2 table, row 1'),
      entityTwo: pib22('SPR Construction Pvt. Ltd.: 3,969 units sanctioned at Sriperumbudur (March 2022).', 'Sriperumbudur, Tamil Nadu SPR Construction Pvt. Ltd. 3,969', 'Annexure, Model-2 table, row 2'),
      completedPool: deck(
        'A Ministry deck of 18 November 2024 says 35,425 units were completed at Sriperumbudur, Chennai and Hosur and were ready for inauguration. The split between the three places is not published, and "ready for inauguration" is not "occupied".',
        'Out of these, 35,425 units have been completed at Sriperumbudur, Chennai & Hosur',
        'Slide 8, "Affordable Rental Housing Complexes", Model 2',
      ),
    },
    notPublished: ['Units completed at Sriperumbudur alone', 'Rent', 'Tenant group (employer workers are the stated aim of Model-2, not a published list)', 'Occupancy'],
  }),
  base({
    id: 'arh-hosur',
    state: 'Tamil Nadu',
    city: 'Hosur',
    project: 'Hosur (Model-2, Tata Electronics)',
    model: 'Model-2 sanctioned; part of 35,425 completed units',
    statusCategory: 'model2_completed_per_ministry_occupancy_unpublished',
    operator: 'Tata Electronic Pvt. Ltd. (name as printed in the Ministry table)',
    name: 'Tamil Nadu: Hosur ARHC proposal',
    sourceUrl: PIB_2022,
    ...PIB22_DATE,
    publishedBasis: PIB22_DATE.dateBasis,
    units: { sanctionedModel2: 11500 },
    facts: {
      entity: pib22('Tata Electronic Pvt. Ltd.: 11,500 units sanctioned at Hosur (March 2022).', 'Hosur, Tamil Nadu Tata Electronic Pvt. Ltd. 11,500', 'Annexure, Model-2 table, row 3'),
      completedPool: deck(
        'Hosur is one of the three places where 35,425 units were reported completed and ready for inauguration (November 2024). The Hosur share is not published.',
        'Out of these, 35,425 units have been completed at Sriperumbudur, Chennai & Hosur',
        'Slide 8, "Affordable Rental Housing Complexes", Model 2',
      ),
    },
    notPublished: ['Units completed at Hosur alone', 'Rent', 'Tenant group', 'Occupancy'],
  }),
  base({
    id: 'arh-chennai',
    state: 'Tamil Nadu',
    city: 'Chennai',
    project: 'Chennai (Model-2, three entities)',
    model: 'Model-2 sanctioned; part of 35,425 completed units',
    statusCategory: 'model2_completed_per_ministry_occupancy_unpublished',
    operator: 'State Industries Promotion Corporation of Tamil Nadu; Chennai Petroleum Corporation Ltd.; SPR Construction Pvt. Ltd.',
    name: 'Tamil Nadu: Chennai ARHC proposals',
    sourceUrl: PIB_2022,
    ...PIB22_DATE,
    publishedBasis: PIB22_DATE.dateBasis,
    units: { sanctionedModel2: 18720 + 1040 + 5045 },
    facts: {
      entityOne: pib22('State Industries Promotion Corporation of Tamil Nadu: 18,720 units sanctioned in Chennai (March 2022).', 'Chennai, Tamil Nadu State Industries Promotion Corporation of Tamil Nadu 18,720', 'Annexure, Model-2 table, row 4'),
      entityTwo: pib22('Chennai Petroleum Corporation Ltd.: 1,040 units sanctioned in Chennai (March 2022).', 'Chennai, Tamil Nadu Chennai Petroleum Corporation Ltd. 1,040', 'Annexure, Model-2 table, row 5'),
      entityThree: pib22('SPR Construction Pvt. Ltd.: 5,045 units sanctioned in Chennai (March 2022).', 'Chennai, Tamil Nadu SPR Construction Pvt. Ltd. 5,045', 'Annexure, Model-2 table, row 10'),
      completedPool: deck(
        'Chennai is one of the three places where 35,425 units were reported completed and ready for inauguration (November 2024). The Chennai share is not published.',
        'Out of these, 35,425 units have been completed at Sriperumbudur, Chennai & Hosur',
        'Slide 8, "Affordable Rental Housing Complexes", Model 2',
      ),
    },
    notPublished: ['Units completed in Chennai alone', 'Rent', 'Tenant group', 'Occupancy'],
  }),

  base({
    id: 'arh-raipur',
    state: 'Chhattisgarh',
    city: 'Raipur',
    project: 'Raipur (Model-2 proposal, Indian Oil Corporation)',
    model: 'Model-2 sanctioned only',
    statusCategory: 'model2_sanctioned_only',
    operator: 'Indian Oil Corporation Ltd.',
    name: 'Chhattisgarh: Raipur ARHC proposal',
    sourceUrl: PIB_2022,
    ...PIB22_DATE,
    publishedBasis: PIB22_DATE.dateBasis,
    units: { sanctionedModel2: 2222 },
    facts: { entity: pib22('Indian Oil Corporation Ltd.: 2,222 units sanctioned at Raipur (March 2022). No source read says it was built or occupied.', 'Raipur, Chhattisgarh Indian Oil Corporation Ltd. 2,222', 'Annexure, Model-2 table, row 6') },
    notPublished: ['Whether built', 'Rent', 'Tenant group', 'Occupancy'],
  }),
  base({
    id: 'arh-kampur',
    state: 'Assam',
    city: 'Kampur Town',
    project: 'Kampur Town (Model-2 proposal, Indian Oil Corporation, Guwahati Refinery)',
    model: 'Model-2 sanctioned only',
    statusCategory: 'model2_sanctioned_only',
    operator: 'Indian Oil Corporation Ltd. (Guwahati Refinery)',
    name: 'Assam: Kampur Town ARHC proposal',
    sourceUrl: PIB_2022,
    ...PIB22_DATE,
    publishedBasis: PIB22_DATE.dateBasis,
    units: { sanctionedModel2: 2222 },
    facts: { entity: pib22('Indian Oil Corporation Ltd., Guwahati Refinery: 2,222 units sanctioned at Kampur Town (March 2022). No source read says it was built or occupied.', 'Kampur Town, Assam Guwahati Refinery Indian Oil Corporation Ltd. 2,222', 'Annexure, Model-2 table, row 7') },
    notPublished: ['Whether built', 'Rent', 'Tenant group', 'Occupancy'],
  }),
  base({
    id: 'arh-prayagraj',
    state: 'Uttar Pradesh',
    city: 'Prayagraj',
    project: 'Prayagraj (Model-2 proposal, Indian Oil Corporation)',
    model: 'Model-2 sanctioned only',
    statusCategory: 'model2_sanctioned_only',
    operator: 'Indian Oil Corporation Ltd.',
    name: 'Uttar Pradesh: Prayagraj ARHC proposal',
    sourceUrl: PIB_2022,
    ...PIB22_DATE,
    publishedBasis: PIB22_DATE.dateBasis,
    units: { sanctionedModel2: 1112 },
    facts: { entity: pib22('Indian Oil Corporation Ltd.: 1,112 units sanctioned at Prayagraj (March 2022). No source read says it was built or occupied.', 'Prayagraj, Uttar Pradesh Indian Oil Corporation Ltd. 1,112', 'Annexure, Model-2 table, row 8') },
    notPublished: ['Whether built', 'Rent', 'Tenant group', 'Occupancy'],
  }),
  base({
    id: 'arh-nizampet',
    state: 'Telangana',
    city: 'Nizampet',
    project: 'Nizampet (Model-2 proposal, Sivani Infra)',
    model: 'Model-2 sanctioned only',
    statusCategory: 'model2_sanctioned_only',
    operator: 'Sivani Infra Pvt. Ltd.',
    name: 'Telangana: Nizampet ARHC proposal',
    sourceUrl: PIB_2022,
    ...PIB22_DATE,
    publishedBasis: PIB22_DATE.dateBasis,
    units: { sanctionedModel2: 14490 },
    facts: { entity: pib22('Sivani Infra Pvt. Ltd.: 14,490 units sanctioned at Nizampet (March 2022). No source read says it was built or occupied.', 'Nizampet, Telangana Sivani Infra Pvt. Ltd. 14,490', 'Annexure, Model-2 table, row 11') },
    notPublished: ['Whether built', 'Rent', 'Tenant group', 'Occupancy'],
  }),

  base({
    id: 'arh-pmay-u2-vertical',
    state: 'All',
    city: null,
    project: 'PMAY-U 2.0 ARH vertical (new rental projects)',
    model: 'PMAY-U 2.0 ARH vertical',
    statusCategory: 'none_verified',
    operator: 'Not applicable',
    name: 'PMAY-U 2.0 ARH vertical: no operating project verified',
    sourceUrl: PIB_2026,
    ...PIB26_DATE,
    publishedBasis: PIB26_DATE.dateBasis,
    units: {},
    facts: {
      eoiOnly: fact(
        'A Ministry reply of 27 July 2026 says an Expression of Interest has been issued for project proposals for new ARH units under PMAY-U 2.0. It names no operating project, so none is listed here.',
        'an Expression of Interest (EoI) has been issued by the Ministry for submission of project proposals',
        'Reply, paragraph on the ARH vertical', PIB_2026, PIB26_DATE,
      ),
    },
    notPublished: ['Any PMAY-U 2.0 ARH project that is built or occupied'],
  }),
];

/** Count checks against figures the sources print. Used by the engine and the tests, not shown as facts. */
export const TOTAL_CHECKS = Object.freeze({
  model1Converted: {
    expected: 5648,
    sourceUrl: PIB_2025,
    note: 'PIB 24 March 2025: "so far, 5,648 existing Government funded vacant houses have been converted into ARHCs".',
    quote: 'Under Model-1, so far, 5,648 existing Government funded vacant houses have been converted into ARHCs',
    publishedOn: '2025-03-24',
  },
  gujaratConverted: { expected: 2467, sourceUrl: PIB_2022, note: 'PIB 21 March 2022 state table: Gujarat 2,467 converted.', quote: 'Gujarat 4,414 2,467', publishedOn: '2022-03-21' },
});

/** The third-party-free categories a place can fall in, with plain wording. None says a home is available. */
export const STATUS_CATEGORIES = Object.freeze({
  allotment_operating_operator_source: 'An operator\'s own page shows flats were allotted and are being administered. Not an open application and not a vacancy.',
  model1_converted_units_reported: 'The Ministry reports vacant government houses converted into rental units here. Occupancy, rent and vacancy are not published.',
  model2_completed_per_ministry_occupancy_unpublished: 'The Ministry reports units completed across three Tamil Nadu places, ready for inauguration. Per-place completion and occupancy are not published.',
  model2_sanctioned_only: 'A proposal was sanctioned in 2022. Nothing read says it was built or occupied. Do not treat it as available housing.',
  none_verified: 'No operating project is verified for this group.',
});

/** Rows of other, unrelated housing that must not be shown as ARH. Fixed list, no free text. */
export const NOT_ARH = Object.freeze([
  { id: 'hostel', label: 'A hostel, working-women or students\' hostel run by another department', why: 'A separate scheme with its own rules. Not a PMAY-U rental housing complex unless the operator says it is an ARH project.' },
  { id: 'employer-quarters', label: 'Quarters built by an employer for its own staff', why: 'Employer housing is not ARH unless the entity is a sanctioned Model-2 operator.' },
  { id: 'porta-cabin-booths', label: 'Commercial booths or porta cabins let by a housing board', why: 'Chandigarh Housing Board lets commercial porta cabins on a tender basis. That is commercial property, not ARHC housing.' },
  { id: 'private-pg', label: 'A private paying-guest, flat or dormitory advertisement', why: 'No PMAY-U subsidy or rent rule applies unless an official ARH project page names it.' },
]);

export const TENANT_GROUPS = Object.freeze({
  statedByMinistry: 'Beneficiaries of ARHCs are urban migrants/poor from Economically Weaker Section (EWS)/Low Income Group (LIG), including labour, urban poor, industrial workers and others.',
  sourceUrl: PIB_2025,
  quote: 'Beneficiaries of ARHCs are urban migrants/poor from Economically Weaker Section (EWS)/Low Income Group (LIG).',
  publishedOn: '2025-03-24',
  lastVerifiedOn: LAST_VERIFIED,
  locator: 'PIB reply, paragraph beginning "Beneficiaries of ARHCs"',
  quoteBasis: TEXT,
  dateBasis: PIB25_DATE.dateBasis,
});

export const RENT_RULE = Object.freeze({
  value: 'The initial rent is fixed by the local authority from a local survey. After that it rises by 8 per cent every two years, up to a maximum increase of 20 per cent in total over 5 years from the date of the contract, and the same mechanism runs over the 25-year concession period.',
  quote: 'rent is enhanced biennially by 8%, subject to a maximum increase of 20% in aggregate, over a period of 5 years',
  sourceUrl: PIB_2025,
  locator: 'PIB reply, paragraph beginning "As per scheme guidelines"',
  publishedOn: '2025-03-24',
  dateBasis: PIB25_DATE.dateBasis,
  quoteBasis: TEXT,
  lastVerifiedOn: LAST_VERIFIED,
});

export const SAFETY_WARNINGS = Object.freeze([
  'Civic Help Setu does not collect Aadhaar numbers, OTPs, bank details, passwords or document scans, and never takes a fee or deposit.',
  'This is a directory of what official sources report. It is not an offer of a home, a waiting list or an approval, and it does not say any unit is vacant.',
  'Anyone who asks you to pay a booking fee, deposit or "registration" for an ARH home, or to share an OTP, is not acting for the scheme. Deal only with the Urban Local Body, the named operator or the official portal.',
  'Counts of converted or sanctioned units are Ministry figures. They do not show that a home is available to you.',
]);

export const COVERAGE_GAPS = Object.freeze([
  'Only places that official sources name are listed. A city missing here may still have a project; absence in this locator is not evidence that none exists.',
  'Vacancies, current rents, tenant selection rules and documents are not published for any project except Chandigarh\'s rent and relocation rule (September 2021, and a 2026 order showing allotments still administered).',
  'Operators of the Model-1 conversions in Gujarat, Rajasthan, Jammu and Uttarakhand are not named in the sources read.',
  'No PMAY-U 2.0 ARH vertical project is verified; the Ministry has issued an Expression of Interest.',
  'The legacy ARHC portal (arhc.mohua.gov.in) could not be read because its certificate is not trusted by the checking machine, and the Rajya Sabha question documents returned HTML shells. State urban housing departments were not searched.',
  'Not built: user interface, map, multilingual text, persistence. No sensitive data is collected.',
]);

export const OFFICIAL_LINKS = Object.freeze([
  { label: 'PMAY-Urban 2.0 portal', url: 'https://pmay-urban.gov.in/' },
  { label: 'Chandigarh Housing Board (ARHC Maloya operator)', url: 'https://chbonline.in/' },
  { label: 'Ministry of Housing and Urban Affairs, PIB release of 24 March 2025 on ARHCs', url: PIB_2025 },
]);

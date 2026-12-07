/**
 * @file issue2539SbmgIhhlData.js
 * @description Versioned, source-grounded records for the Swachh Bharat Mission (Grameen) individual household toilet incentive (#2539).
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from the
 * "Operational Guidelines of SBM (G) Phase II, 2020" (swachhbharatmission.ddws.gov.in, PDF, text extracted with pdftotext), the
 * SBM-G FAQ, home and contact pages, the SBM-G Phase II citizen sign-in page (sbm.gov.in), a PIB release of 19 Feb 2020 and a PIB
 * Year End Review document on SBM-G. `publishedOn: null` means no publication date is printed; `dateBasis` then says what is
 * printed. `quote` is a short verbatim phrase (25 words or fewer) machine-checked against the fetched text. Anything not read from
 * an official page is absent, not invented. All records are `pending_review`.
 *
 * Status: Phase II was approved for 2020-21 to 2024-25 (PIB 19 Feb 2020; guidelines). No extension order was found. The PIB year-end
 * review (data dated 16 Dec 2025) still describes the Rs 12,000 incentive as provided, so the incentive is described as running
 * per that source, with the formal period unconfirmed. No application window is printed anywhere, so applications are
 * `not_announced`. The central pages give no state-by-state forms; states run their own steps.
 * Not read: state SBM-G orders, the Citizen's Charter, the Gram Panchayat application formats, any beneficiary form. The grievance
 * link on the home page returned HTTP 500 on 2026-12-07 and is not recorded as working.
 */

export const VERIFIED = '2026-12-07';

const GL = 'https://swachhbharatmission.ddws.gov.in/sites/default/files/Guidelines/SBMG%20Phase-II%20Operational%20Guidelines.pdf';
const FAQ = 'https://swachhbharatmission.ddws.gov.in/faq';
const HOME = 'https://swachhbharatmission.ddws.gov.in/';
const CONTACT = 'https://swachhbharatmission.ddws.gov.in/contact-us';
const DBT = 'https://sbm.gov.in/sbm_dbt/secure/login.aspx';
const PIB_2020 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=1603628&reg=48&lang=2';
const PIB_YER = 'https://static.pib.gov.in/WriteReadData/specificdocs/documents/2026/jan/doc202611750301.pdf';

const fact = (value, sourceUrl, publishedOn, dateBasis, locator, quote) => ({
  value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn: VERIFIED,
});
const pib = (value, sourceUrl, posted, iso, locator, quote) => fact(value, sourceUrl, iso, `Printed on the page: "Posted On: ${posted}".`, locator, quote);
const gl = (value, locator, quote) => fact(value, GL, null,
  'No day or month is printed. The document prints "Operational Guidelines of SBM (G) Phase II | 2020" in its page footers.', locator, quote);
const page = (value, sourceUrl, stamp, locator, quote) => fact(value, sourceUrl, null, `No publication date printed. ${stamp}`, locator, quote);

/** Plain-language meaning of each assistance type. Definitions, not scheme facts. */
export const BENEFIT_TYPES = Object.freeze({
  incentive: 'Money paid to you toward building your own toilet. It is not a free bathroom built for you and it may not cover the full cost.',
  'in-kind': 'You receive the item itself, free of charge.',
  service: 'Information, registration or a helpline rather than money or goods.',
  grant: 'Money given for a purpose; not paid back.',
  loan: 'Money you must repay.',
});

export const SAFETY_WARNINGS = Object.freeze([
  'The Rs 12,000 under SBM-Gramin is an incentive toward a toilet you build, not a free toilet built for you and not a refund of all costs. The official FAQ says it may not cover the full cost and any extra is paid by the household.',
  'Do not pay a contractor, agent or official to "approve" your name for the incentive. Official offices and portals do not ask for your OTP, password or bank PIN outside the official sign-in. Never share them with anyone.',
  'Apply only through your Gram Panchayat, block office or the official SBM-G portal. Do not use forwarded links.',
  'This service does not collect Aadhaar, OTPs, bank details or original documents. Show originals only at the Gram Panchayat or official office.',
]);

/** Official links labelled by purpose. HTTP status was read on 2026-12-07 with certificate checks on. */
export const OFFICIAL_LINKS = Object.freeze([
  { url: 'https://swachhbharatmission.ddws.gov.in/', purpose: 'SBM-Gramin portal (Department of Drinking Water and Sanitation): guidelines, FAQs and contacts. Not itself an application form.', httpStatusOn20261207: 200 },
  { url: 'https://swachhbharatmission.ddws.gov.in/faq', purpose: 'SBM-G FAQs for Phase I and Phase II, including who is eligible for the household toilet incentive.', httpStatusOn20261207: 200 },
  { url: 'https://sbm.gov.in/sbm_dbt/secure/login.aspx', purpose: 'SBM-G Phase II citizen registration and sign-in page, listed on the portal as "Application Form for IHHL". It uses a mobile-number OTP login on that site only. The sign-in and forms were not opened.', httpStatusOn20261207: 200 },
  { url: 'https://swachhbharatmission.ddws.gov.in/contact-us', purpose: 'Contact page of the Department of Drinking Water and Sanitation (Joint Secretary and Director, Sanitation, and the SBM Academy toll-free number).', httpStatusOn20261207: 200 },
]);

export const SBMG_RECORDS = [
  {
    id: 'sbmg-ihhl-incentive',
    name: 'SBM-Gramin: the Rs 12,000 incentive for an individual household toilet',
    kind: 'central_scheme',
    scheme: 'Swachh Bharat Mission (Grameen) Phase II',
    benefitType: 'incentive',
    regions: ['central'],
    audiences: ['rural-household'],
    administeringBody: 'Department of Drinking Water and Sanitation, Ministry of Jal Shakti, with State and District Water and Sanitation Missions and Gram Panchayats',
    geographicCoverage: 'Rural India (all States and UTs); funding shares differ by state group',
    programme: { period: '2020-21 to 2024-25 (approved); extension not found', statusKnownOn: '2025-12-16', historical: false },
    application: {
      route: 'gram_panchayat_and_state',
      selfRegistration: 'portal_listed_not_opened',
      window: null,
      note: 'Applications window: not announced. No application window is printed. The Phase II period approved in 2020 ended in 2024-25 and no extension order was found; a PIB review with data of 16 Dec 2025 still describes the incentive as provided. Ask the Gram Panchayat or block office whether it is being paid now.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    facts: {
      amount: gl(
        'Eligible households can receive an incentive of up to Rs. 12,000 for one toilet unit, which includes a water storage facility for hand-washing and cleaning.',
        'Section 5.1 Construction of Individual Household Latrines',
        'shall be eligible for incentive up to Rs. 12,000 for the construction of one unit of IHHL',
      ),
      notFullCost: gl(
        'The incentive is not meant to cover the full cost of the toilet. Its aim is to encourage the household to build its own toilet.',
        'Section 5.1',
        'The aim of the incentive is not to provide the full cost',
      ),
      faqNotReimbursement: page(
        'The FAQ says Rs 12,000 is an incentive to motivate households and is not a reimbursement of the toilet cost, which may be higher. Any additional requirement may be borne by the beneficiary.',
        FAQ, 'The page prints no date.', 'Phase II Q 8',
        'this is not the reimbursement of the cost of toilet which may be higher as well.',
      ),
      contribution: gl(
        'The beneficiary is encouraged to contribute to the construction to promote ownership, and may also be encouraged to voluntarily give up the incentive.',
        'Section 15.2 Financial Provisions explained',
        'The beneficiary is to be encouraged to contribute in the construction of his/her IHHL to promote ownership.',
      ),
      stages: gl(
        'States may pay the incentive in one or more stages of construction and use, and Direct Benefit Transfer is to be used for payment.',
        'Section 15.2',
        'States may decide to provide incentive to households in one or more phases at different stages of construction and usage.',
      ),
      dbt: gl(
        'Payment of the incentive is through Direct Benefit Transfer.',
        'Section 15.2',
        'DBT shall be ensured for payment of incentive.',
      ),
      higher: gl(
        'States may give a higher incentive from their own funds. A higher amount in your state is the state\'s decision; the central figure is Rs 12,000.',
        'Section 15.2',
        'State Governments also have the flexibility to provide higher incentive for a household toilet',
      ),
      funding: gl(
        'Funding is shared 60:40 between the Centre and most states, 90:10 for North-Eastern states, Himachal Pradesh, Uttarakhand and Jammu and Kashmir, and 100% from the Centre for other Union Territories.',
        'Section 15 Programme Funding',
        'fund sharing pattern between Centre and States being 90:10 for North-Eastern States',
      ),
      cabinet: pib(
        'The Union Cabinet approved Phase II until 2024-25 and said the Rs 12,000 incentive for individual household toilets for newly emerging eligible households will continue.',
        PIB_2020, '19 FEB 2020 4:27PM', '2020-02-19', 'Second and third paragraphs',
        'provision for incentive of Rs.12,000/- for construction of Individual Household Toilet (IHHL)',
      ),
      current: fact(
        'A PIB year-end review of SBM-G (data dated 16 December 2025) says an incentive of Rs.12000 is provided for an individual household latrine to eligible households, and states may add a higher amount from additional State share.',
        PIB_YER, null,
        'The document prints no publication date; it cites the SBM(G) IMIS portal "on December 16, 2025" and is hosted under a 2026 January file path.',
        'Section "Programme Funding under SBM (G) Phase-II"',
        'incentive of Rs.12000/- is provided for construction of individual household latrine (IHHL) to the eligible households',
      ),
    },
    steps: [],
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the Phase II guidelines, FAQ, PIB 19 Feb 2020 and the PIB year-end review.' }],
  },
  {
    id: 'sbmg-ihhl-eligibility-and-priority',
    name: 'SBM-Gramin: which households qualify for the toilet incentive, and who is served first (kept separate)',
    kind: 'central_scheme',
    scheme: 'Swachh Bharat Mission (Grameen) Phase II',
    benefitType: 'incentive',
    regions: ['central'],
    audiences: ['rural-household'],
    administeringBody: 'Gram Panchayat (identification), Block and District authorities (approval), Department of Drinking Water and Sanitation',
    geographicCoverage: 'Rural India',
    programme: { period: null, statusKnownOn: '2025-12-16', historical: false },
    application: { route: 'gram_panchayat_and_state', selfRegistration: 'portal_listed_not_opened', window: null, note: 'Applications window: not announced. This record explains rules only; it does not decide anyone\'s eligibility.' },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    facts: {
      eligible: gl(
        'All BPL households, and identified APL households: SC/ST households, households with a physically disabled person, landless labourers with homestead, small and marginal farmers and women-headed households.',
        'Section 5.1',
        'All BPL households and identified APL households',
      ),
      faqEligible: page(
        'The FAQ lists the same groups and says the incentive of Rs 12,000 continues for all new eligible households. Ineligible APL households are encouraged to build from their own resources.',
        FAQ, 'The page prints no date.', 'Phase II Q 7',
        'Incentive of Rs.12,000/- for construction of IHHL will be continued for all new eligible households:',
      ),
      newOnly: page(
        'Only new eligible households receive the incentive money; ineligible households are motivated to build on their own.',
        FAQ, 'The page prints no date.', 'Phase II FAQ on the incentive norm',
        'Only new eligible households will be provided the incentive money.',
      ),
      newHousehold: gl(
        'A household identified as a new or left-out household, as approved by the district, is supported by the Gram Panchayat to construct its toilet.',
        'Section 5.1',
        'shall be supported by the Gram Panchayat to construct their Individual Household Latrine',
      ),
      identification: gl(
        'The Gram Panchayat starts identification in the Gram Sabha meeting; Block and District authorities approve. The household is then entered in the SBM(G) MIS with Aadhaar seeding as per Government of India norms, which is done by officials.',
        'Section 5.1',
        'to be approved by Block and District levels authorities',
      ),
      order: gl(
        'This is a priority order, not an extra eligibility test: BPL first, then APL groups in order SC/ST, persons with disability, landless labourers with homestead, small farmers, marginal farmers, women-headed households.',
        'Section 5.1',
        'the following order of preference shall be ensured',
      ),
      notCovered: gl(
        'APL families not covered by the incentives are motivated to build the toilet on their own.',
        'Section 5.1',
        'APL families not covered by the above incentives will be motivated and triggered to take up construction',
      ),
      definition: gl(
        'A completed toilet has a sanitary substructure, a superstructure and a water storage facility for hand-washing and cleaning.',
        'Section 5.1',
        'A duly completed IHHL shall consist of i) a sanitary substructure',
      ),
      repair: gl(
        'For existing toilets with faults (wrongly built pits, weak superstructure and the like), the guideline asks states and districts to motivate households to retrofit. No incentive amount for repair is stated in the sections read, so none is given here.',
        'Section 5.2 Retrofitting of toilets',
        'to motivate households to retrofit their toilets, wherever needed.',
      ),
    },
    steps: [],
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the Phase II guidelines and FAQ.' }],
  },
  {
    id: 'sbmg-ihhl-process-evidence-and-portal',
    name: 'SBM-Gramin: how a household toilet is built, checked and paid, and the official portal listing',
    kind: 'central_scheme',
    scheme: 'Swachh Bharat Mission (Grameen) Phase II',
    benefitType: 'service',
    regions: ['central'],
    audiences: ['rural-household'],
    administeringBody: 'Gram Panchayat, Block and District authorities, and the State SBM-G unit',
    geographicCoverage: 'Rural India',
    programme: { period: null, statusKnownOn: '2025-12-16', historical: false },
    application: {
      route: 'gram_panchayat_and_state',
      selfRegistration: 'portal_listed_not_opened',
      window: null,
      note: 'Applications window: not announced. The portal lists an "Application Form for IHHL" that leads to a Phase II citizen registration and sign-in page. That page was read but not opened beyond its first screen, and its rules were not read. The Gram Panchayat and block steps below are the central guideline, and each state may add its own.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    facts: {
      selfBuild: gl(
        'Construction ideally is done by the beneficiary households themselves with support from, or through, agencies in the village. Households are motivated to use trained masons so that standard designs and safe technology are followed.',
        'Section 15.2 and Section 5.1',
        'Ideally, the construction activities should be taken up by the individual beneficiaries themselves',
      ),
      technology: gl(
        'States give households information on safe technology options and their costs, so the household can choose, for example twin-pit or septic tank with soak pit.',
        'Section 5.1',
        'States shall disseminate information about available technologies and their costs to the beneficiary',
      ),
      groundWater: gl(
        'During construction there must be no contamination of ground water and water sources; standard pit depth and safe distance from water sources are to be followed.',
        'Section 5.1',
        'it should be ensured that there is no contamination of ground water and water sources',
      ),
      geotag: gl(
        'Assets built under the programme are geotagged using the DDWS mobile app by authorised district personnel, and districts check 5% of geotagging each quarter.',
        'Section 17.4 Geotagging of assets',
        'are to be geotagged mandatorily with the help of the DDWS Mobile App.',
      ),
      stagePayment: gl(
        'States may pay in stages of construction and use. Which stages and what evidence each state asks for is not given in the central guideline.',
        'Section 15.2',
        'States may decide to provide incentive to households in one or more phases',
      ),
      portal: page(
        'The SBM-G home page lists "Application Form for IHHL" under Citizen Corner. It links to the Swachh Bharat Mission (G) Phase II sign-in page on sbm.gov.in, which offers "Citizen Registration".',
        HOME, 'The page prints no date.', 'Citizen Corner menu',
        'Application Form for IHHL',
      ),
      portalSignIn: page(
        'The sign-in page is headed "Swachh Bharat Mission (G) - Phase II" and offers Citizen Registration. It says only 5 OTP login attempts are allowed per user per day. The OTP is a mobile-number login on that official site only; no one else may ask for it.',
        DBT, 'The page prints no date.', 'Sign-in page',
        'Citizen Registration',
      ),
    },
    steps: [
      { n: 1, text: 'Ask your Gram Panchayat whether your household has been identified as a new or left-out household and whether it is in an eligible group. This is not an eligibility decision.', factKeys: [] },
      { n: 2, text: 'The Gram Panchayat raises your household in the Gram Sabha; Block and District authorities approve and officials enter it in the SBM-G system. Nothing here says the incentive is open now.', factKeys: [] },
      { n: 3, text: 'Choose a safe toilet technology after the state shares the options and costs, and build it yourself or through a village agency, ideally using a trained mason.', factKeys: ['technology', 'selfBuild', 'groundWater'] },
      { n: 4, text: 'Authorised district personnel geotag the toilet with the DDWS app.', factKeys: ['geotag'] },
      { n: 5, text: 'The incentive is paid by direct transfer in the stages your state decides. Keep your own photos and receipts; do not upload them here.', factKeys: ['stagePayment'] },
    ],
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the Phase II guidelines, the SBM-G home page and the Phase II sign-in page.' }],
  },
  {
    id: 'sbmg-contacts-and-status',
    name: 'SBM-Gramin: status of the scheme, contacts and grievance routes',
    kind: 'service',
    scheme: 'Swachh Bharat Mission (Grameen) Phase II',
    benefitType: 'service',
    regions: ['central'],
    audiences: ['rural-household'],
    administeringBody: 'Department of Drinking Water and Sanitation, Ministry of Jal Shakti',
    geographicCoverage: 'Rural India',
    programme: { period: null, statusKnownOn: '2025-12-16', historical: false },
    application: { route: 'contact_only', selfRegistration: 'not_applicable', window: null, note: 'Not an application. Contacts as printed on the central portal. Start with your Gram Panchayat or block office.' },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    facts: {
      phasePeriod: gl(
        'The guidelines say Phase II runs in mission mode from 2020-21 to 2024-25. No extension order was found, so the period is shown as approved for 2020-21 to 2024-25 and not confirmed beyond.',
        'Introduction and Section 4',
        'will be implemented in mission mode from 2020-21 to 2024-25',
      ),
      homeStatus: page(
        'The SBM-G home page describes Phase II as the mission\'s current phase, aiming to sustain ODF status and add solid and liquid waste management.',
        HOME, 'The page prints no date.', 'About section',
        'Phase II of SBM-G, launched post-2019, aims to sustain the ODF status',
      ),
      grievanceListing: page(
        'The home page lists "Grievance Redressal" under Citizen Corner, linking to the ejalshakti.gov.in portal. That link returned an HTTP 500 server error on 2026-12-07, so it is not recorded as working.',
        HOME, 'The page prints no date.', 'Citizen Corner menu',
        'Grievance Redressal',
      ),
      office: page(
        'Office of the Joint Secretary (Sanitation), Department of Drinking Water and Sanitation, 4th Floor, Pt. Deendayal Antyodaya Bhawan, CGO Complex, Lodhi Road, New Delhi 110003.',
        CONTACT, 'The page prints no date.', 'Contact page, first entry',
        'Office of Joint Secretary (Sanitation)',
      ),
      academy: page(
        'The contact page prints "SBM Academy Toll Free: 18001800404". This is the SBM Academy number; the page does not say it takes household incentive complaints.',
        CONTACT, 'The page prints no date.', 'Contact page',
        'SBM Academy Toll Free: 18001800404',
      ),
    },
    steps: [],
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the Phase II guidelines and the SBM-G home and contact pages.' }],
  },
];

/** Notes that are research findings, not source facts. They carry no quote and are labelled as such. */
export const RESEARCH_NOTES = Object.freeze([
  {
    id: 'phase-period-ended',
    kind: 'research_note',
    text: 'Phase II was approved for 2020-21 to 2024-25. No extension order was found, while a PIB review with data of 16 Dec 2025 still says the Rs 12,000 incentive is provided. The incentive is therefore shown as running per that source only, with the formal period unconfirmed.',
    basis: 'Guidelines, PIB 19 Feb 2020 and the PIB year-end review read on 2026-12-07. Absence of an extension order in search results is not proof that none exists.',
  },
  {
    id: 'faq-phase-one-figures',
    kind: 'research_note',
    text: 'The FAQ page also prints Phase I central and state shares of the Rs 12,000 (Rs 7,200 and Rs 4,800, or Rs 10,800 and Rs 1,200 for NE and special category states). Those are Phase I figures and are not used here for Phase II.',
    basis: 'FAQ page read on 2026-12-07.',
  },
  {
    id: 'no-central-evidence-list',
    kind: 'research_note',
    text: 'The central guideline gives no list of documents or construction evidence a household must submit, and no payment stage percentages. These are set by states and are not stated here.',
    basis: 'Contributor read of Sections 5.1, 15.2 and 17.4 and the FAQ on 2026-12-07.',
  },
]);

/** Sources the issue asked about that could not be read or found, so nothing is stated about them. */
export const NOT_READ = Object.freeze([
  'State SBM-G orders and state-wise application steps, documents and payment stages: none was read.',
  'The Citizen\'s Charter (linked to jalshakti-ddws.gov.in), the Gram Panchayat application formats and any beneficiary form.',
  'The SBM-G Phase II citizen portal behind its sign-in: not opened and no rule on it was read.',
  'The ejalshakti.gov.in grievance portal: it returned HTTP 500 on 2026-12-07.',
  'Any extension order for SBM-G Phase II beyond 2024-25.',
]);

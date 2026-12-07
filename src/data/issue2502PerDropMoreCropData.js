/**
 * @file issue2502PerDropMoreCropData.js
 * @description Versioned, source-grounded records for the Per Drop More Crop (PDMC) micro-irrigation subsidy, drip and sprinkler (#2502).
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from
 * the Operational Guidelines of Per Drop More Crop (Micro Irrigation), 2017 (pmksy.gov.in, PDF, text extracted with pdftotext), the
 * pmksy.gov.in micro-irrigation portal pages, two PIB releases (4 Dec 2023, 30 Jun 2026), the Telangana Horticulture Department
 * micro-irrigation page and the MahaDBT portal of Maharashtra. `publishedOn: null` means no publication date is printed;
 * `dateBasis` then says what is printed. `quote` is a short verbatim phrase (25 words or fewer) that was machine-checked against
 * the fetched text. Anything not read from an official page is absent, not invented. All records are `pending_review`.
 *
 * What the sources say about status: the 2017 guidelines are the latest guideline document on pmksy.gov.in, whose newest listed
 * circular is for FY 2019-20. PIB (30 Jun 2026) says PDMC has been part of PM-RKVY since 2022-23. No current-year notice or
 * application window was found for the central scheme, so applications are `not_announced` everywhere. The central guideline is
 * a design document for states; actual application dates, forms and any state top-up are decided by each state.
 * Not read: the PM-RKVY operational guidelines, state guidelines other than Telangana, and any state application form.
 */

export const VERIFIED = '2026-12-07';

const GL = 'https://pmksy.gov.in/microirrigation/Archive/GuidelinesMIRevised250817.pdf';
const MI_HOME = 'https://pmksy.gov.in/microirrigation/index.aspx';
const MI_CONTACT = 'https://pmksy.gov.in/microirrigation/contact.aspx';
const PIB_2026 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2279431&reg=3&lang=1';
const PIB_2023 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=1982446&reg=48&lang=2';
const TG = 'https://horticulture.tg.nic.in/TSMIP/TMIP.html';
const MH = 'https://mahadbt.maharashtra.gov.in/';

const fact = (value, sourceUrl, publishedOn, dateBasis, locator, quote) => ({
  value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn: VERIFIED,
});
const pib = (value, sourceUrl, posted, iso, locator, quote) => fact(value, sourceUrl, iso, `Printed on the page: "Posted On: ${posted}".`, locator, quote);
const gl = (value, locator, quote) => fact(value, GL, null,
  'Cover prints "2017" only; the file name on the portal ends 250817. No day or month is printed on the document text read.', locator, quote);
const page = (value, sourceUrl, stamp, locator, quote) => fact(value, sourceUrl, null, `No publication date printed. ${stamp}`, locator, quote);

/** Plain-language meaning of each assistance type. Definitions, not scheme facts. */
export const BENEFIT_TYPES = Object.freeze({
  subsidy: 'The government pays a share of the cost of the system. You pay the rest. It is not a free system.',
  'in-kind': 'You receive the equipment itself, free of charge.',
  service: 'Information, registration or a helpline rather than money or goods.',
  grant: 'Money given for a purpose; not paid back.',
  loan: 'Money you must repay. A subsidy may reduce its cost.',
});

export const SAFETY_WARNINGS = Object.freeze([
  'Per Drop More Crop is a subsidy on a drip or sprinkler system you buy from a registered company. It is not a free irrigation system, and a company or agent that says it is free should be reported to the district agriculture or horticulture office.',
  'Do not pay anyone to "approve" or "fast-track" a subsidy. Official offices and companies do not need your OTP, password or bank PIN. Never share them.',
  'Use only the state agriculture or horticulture department portal or office. Do not apply through forwarded links.',
  'This service does not collect Aadhaar, OTPs, bank details or original documents. Show originals only at the official office or on the official state portal.',
]);

/** Official links labelled by purpose. HTTP status was read on 2026-12-07 with certificate checks on. */
export const OFFICIAL_LINKS = Object.freeze([
  { url: 'https://pmksy.gov.in/microirrigation/index.aspx', purpose: 'Central micro-irrigation (PDMC) portal: guidelines, circulars and the contact page. Not a farmer registration form.', httpStatusOn20261207: 200 },
  { url: 'https://pmksy.gov.in/microirrigation/Guideline.aspx', purpose: 'List of the operational guidelines (PDMC revised guidelines and the Micro Irrigation Fund guidelines).', httpStatusOn20261207: 200 },
  { url: 'https://horticulture.tg.nic.in/TSMIP/TMIP.html', purpose: 'Telangana Horticulture Department micro-irrigation project page: subsidy pattern, process and the state application portal link.', httpStatusOn20261207: 200 },
  { url: 'https://mahadbt.maharashtra.gov.in/', purpose: 'Maharashtra MahaDBT portal: lists the PMKSY Per Drop More Crop scheme for farmers. Login portal; the application form was not opened.', httpStatusOn20261207: 200 },
]);

export const PDMC_RECORDS = [
  {
    id: 'pdmc-central-assistance-rules',
    name: 'Per Drop More Crop: central assistance rates, ceiling and what you pay (2017 operational guidelines)',
    kind: 'central_scheme',
    scheme: 'Per Drop More Crop (Micro Irrigation)',
    benefitType: 'subsidy',
    regions: ['central'],
    audiences: ['farmer'],
    administeringBody: 'Department of Agriculture and Farmers Welfare, Ministry of Agriculture and Farmers Welfare (Rainfed Farming System Division), through state implementing agencies',
    geographicCoverage: 'All states and Union Territories, as implemented by each state; funding shares differ by state group',
    programme: { period: null, statusKnownOn: '2026-06-30', historical: false },
    application: {
      route: 'state_agency',
      selfRegistration: 'state_specific',
      window: null,
      note: 'Applications window: not announced. The central guideline says beneficiary enlisting should be open round the year, but the dates, forms and portal are decided by each state; no central application form exists on pmksy.gov.in. Ask the district agriculture or horticulture office.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    facts: {
      rates: gl(
        'Total financial assistance from Centre and State is 55% for small and marginal farmers and 45% for other farmers, limited to the indicative unit costs in the guidelines.',
        'Section 19.1 Pattern of Assistance',
        'would be 55% for small & marginal farmers & 45% for other farmers.',
      ),
      pibRates: pib(
        'PIB repeats this in 2026: small and marginal farmers receive 55% financial assistance for micro irrigation systems, other farmers 45%.',
        PIB_2026, '30 JUN 2026 5:34PM', '2026-06-30', 'Paragraph on the Micro Irrigation Fund',
        'small and marginal farmers receive 55% financial assistance for micro irrigation systems.',
      ),
      lowerOfTwo: gl(
        'Assistance is limited to the prescribed subsidy at unit cost or the actual Bill of Quantities, whichever is less. The farmer therefore pays the balance of the system cost.',
        'Section 13.9 Disbursement of assistance post installation',
        'or the actual Bill of Quantities (BoQ) whichever is less.',
      ),
      beneficiaryShare: gl(
        'The beneficiary\'s own share may be deposited with the manufacturer or its representative, or with the state nodal agency, as each state decides with approval of its State Level Sanctioning Committee.',
        'Section 13.6 Pre-installation activities',
        'The beneficiary share may be deposited with manufacturer/their representative or the state nodal agency',
      ),
      higherUnitCost: gl(
        'Higher unit costs are used for subsidy in North Eastern and Himalayan states (25% higher) and in low-penetration states (15% higher): Bihar, Chhattisgarh, Jharkhand, Odisha, Uttar Pradesh, West Bengal and Union Territories.',
        'Salient Features, page 2',
        '25% higher amounts have been taken into calculation of subsidy for the North Eastern and Himalayan states',
      ),
      fundingShare: gl(
        'Centre and State share the subsidy 60:40, except North Eastern and Himalayan states (90:10). For Union Territories the Centre pays 100%.',
        'Section 19.2 Funding of financial assistance',
        'will be shared in the ratio of 60:40 between the Central & State Governments',
      ),
      ceiling: gl(
        'Assistance is limited to five hectares per beneficiary, whether the land is in one place or several.',
        'Section 7.7',
        'Assistance for installation of micro irrigation system is limited to five hectares per beneficiary.',
      ),
      repeat: gl(
        'A beneficiary who has already received subsidy for a farm cannot receive it again for the same land for seven years, the projected life of the system.',
        'Section 7.7',
        'can not avail the assistance for the next seven years.',
      ),
      mode: gl(
        'The scheme is implemented through Direct Benefit Transfer. Aadhaar details of the beneficiary are required and are linked through a web-based registration. This service does not collect them.',
        'Salient Features, page 1',
        'The scheme is to be implemented through the mechanism of Direct Benefit Transfer (DBT).',
      ),
    },
    steps: [],
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the 2017 PDMC operational guidelines and PIB 30 Jun 2026.' }],
  },
  {
    id: 'pdmc-eligibility-and-priority',
    name: 'Per Drop More Crop: who can receive assistance, and who gets priority (kept separate)',
    kind: 'central_scheme',
    scheme: 'Per Drop More Crop (Micro Irrigation)',
    benefitType: 'subsidy',
    regions: ['central'],
    audiences: ['farmer'],
    administeringBody: 'Department of Agriculture and Farmers Welfare, through state implementing agencies',
    geographicCoverage: 'All states and Union Territories, as implemented by each state',
    programme: { period: null, statusKnownOn: '2026-06-30', historical: false },
    application: { route: 'state_agency', selfRegistration: 'state_specific', window: null, note: 'Applications window: not announced. This record explains rules only; it does not decide anyone\'s eligibility. The central guideline sets no income, age or caste condition; states may add conditions.' },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    facts: {
      groups: gl(
        'Members of cooperative societies, self-help groups, incorporated companies, panchayati raj institutions, NGOs, trusts and growers\' associations receive assistance through their organisations, within the 5 hectare ceiling per beneficiary.',
        'Section 7.8',
        'entitled to avail financial assistance through their respective bodies',
      ),
      leased: gl(
        'Farmers or institutions on contract farming or leased land are eligible if they produce a lease agreement of at least seven years from the date of approval of the application.',
        'Section 7.9',
        'shall have to produce lease agreement for a minimum period of seven years',
      ),
      aadhaar: gl(
        'An eligible individual must show proof of an Aadhaar number or undergo Aadhaar registration. Until Aadhaar is assigned, an Aadhaar enrolment slip with another listed identity document is accepted.',
        'Section 13.2',
        'required to furnish proof of possession of Aadhaar Number or undergo Aadhaar registration.',
      ),
      allocationPriority: gl(
        'This is a priority for state allocation, not an eligibility bar: at least 50% of the allocation should go to small and marginal farmers, of which at least 30% to women.',
        'Section 13.4',
        'at least 50% of the allocation is utilised for small, marginal farmers of which, at-least 30% should be women',
      ),
      scpTsp: gl(
        'Also a priority for allocation: 16% and 8% of the total allocation, or in proportion to the SC/ST population of the district, for the Special Component Plan and Tribal Sub Plan.',
        'Section 13.4',
        '16% and 8% of the total allocation or in proportion of SC/ST population in the district',
      ),
      waterCrop: gl(
        'For drip systems in states where it is well accepted, a beneficiary with farms at several places may claim for each, but cannot split one location into small pockets of the same crop to claim more.',
        'Section 8.9',
        'a beneficiary cannot split area at one location into small pockets of the same crop for claiming assistance',
      ),
    },
    steps: [],
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the 2017 PDMC operational guidelines.' }],
  },
  {
    id: 'pdmc-application-and-release-journey',
    name: 'Per Drop More Crop: application, approved suppliers, installation, inspection and subsidy release',
    kind: 'central_scheme',
    scheme: 'Per Drop More Crop (Micro Irrigation)',
    benefitType: 'service',
    regions: ['central'],
    audiences: ['farmer'],
    administeringBody: 'State implementing agency (agriculture or horticulture department) and the State Level Sanctioning Committee',
    geographicCoverage: 'All states and Union Territories, as implemented by each state',
    programme: { period: null, statusKnownOn: '2026-06-30', historical: false },
    application: {
      route: 'state_agency',
      selfRegistration: 'state_specific',
      window: null,
      note: 'Applications window: not announced. This is the central process the guideline asks states to follow. Each state publishes its own portal or office route; where it is not known, ask the district agriculture or horticulture office.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    facts: {
      openRound: gl(
        'The guideline asks states to keep enlisting of beneficiaries open round the year so farmers can apply at any time. Whether a particular state does so was not verified.',
        'Section 13.5 Transparency in beneficiary selection',
        'Enlisting of the beneficiaries should be open round the year',
      ),
      suppliers: gl(
        'The implementing agency must publish to farmers the list of suppliers and the rate list approved by the State Level Sanctioning Committee.',
        'Section 13.6',
        'Disseminate the list of suppliers and rate list approved by SLSC to the farmers.',
      ),
      applicationFlow: gl(
        'The agency compiles the farmers\' applications, scrutinises them and forwards them to the local office of the company the farmer chose.',
        'Section 13.6',
        'Compile the application submitted by the farmers and scrutinize, codify and forward the same',
      ),
      choice: gl(
        'The farmer is free to buy from any manufacturer on the approved list of registered manufacturers.',
        'Section 13.6',
        'The beneficiary shall be free to purchase MI equipment from any MI manufacture out of the approved list',
      ),
      design: gl(
        'The company assesses the crop water requirement, designs the system and submits a cost estimate. The agency approves the estimate, issues a work order and ensures installation.',
        'Section 13.7',
        'The Implementing agency will approve the estimate, issue work order and ensure installation',
      ),
      bis: gl(
        'Only BIS-marked systems and components can be supplied under the scheme.',
        'Salient Features, page 2',
        'Only BIS marked systems/components can be supplied under the scheme.',
      ),
      commissioning: gl(
        'After installation the company trains the beneficiary, gives a warranty and user manual, and obtains the beneficiary\'s certificate of successful installation.',
        'Section 13.8',
        'A certificate towards successful installation/commissioning of the system is obtained from the beneficiary.',
      ),
      release: gl(
        'Payment is released electronically to the beneficiary\'s bank account after physical verification of satisfactory installation and the beneficiary\'s certificate.',
        'Section 13.9',
        'On physical verification of satisfactory installation of the system',
      ),
      inspection: gl(
        'The State Level Sanctioning Committee forms joint inspection teams for field inspection and draws random samples within three years of installation.',
        'Section 17.2 Quality Control',
        'The SLSC shall form joint inspection teams for field inspection',
      ),
      afterSales: gl(
        'The company must give free after-sales service for at least three years from installation.',
        'Salient Features, page 2',
        'free after sales service to the beneficiary for a period of at least three years',
      ),
      complaints: gl(
        'The manufacturer must operate a toll-free customer care number where beneficiaries can register complaints, and publish service centre addresses.',
        'Section 15.2 After sales services',
        'toll free customer care number where beneficiaries can register their complaints',
      ),
      centralContact: page(
        'The central micro-irrigation portal contact page lists the Joint Secretary (RFS) and officers of the Department of Agriculture and Farmers Welfare, Krishi Bhawan, New Delhi. It is an office for the scheme, not a farmer helpline; farmers should start at the state or district office.',
        MI_CONTACT, 'The page prints no date.', 'Contact list',
        'Joint Secretary (RFS)',
      ),
    },
    steps: [
      { n: 1, text: 'Find your state agriculture or horticulture department route (portal or district office). Confirm it is open and which crops and unit sizes it covers. Nothing here says it is open.', factKeys: ['openRound'] },
      { n: 2, text: 'Get the approved supplier list and rate list from the department and pick a registered company of your choice.', factKeys: ['suppliers', 'choice'] },
      { n: 3, text: 'Submit the application as the state asks. The department scrutinises it and forwards it to your chosen company. Keep your documents with you; do not upload them here.', factKeys: ['applicationFlow'] },
      { n: 4, text: 'The company designs the system for your crop and gives a cost estimate. The department approves it and issues a work order. Pay your own share as the state directs.', factKeys: ['design'] },
      { n: 5, text: 'The company installs a BIS-marked system and trains you. You give a certificate of satisfactory installation.', factKeys: ['bis', 'commissioning'] },
      { n: 6, text: 'The department verifies the installation. Subsidy is then paid electronically to your bank account.', factKeys: ['release', 'inspection'] },
      { n: 7, text: 'Use the free after-sales service (at least three years) and the company\'s toll-free number for complaints.', factKeys: ['afterSales', 'complaints'] },
    ],
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the 2017 PDMC operational guidelines and the central portal contact page.' }],
  },
  {
    id: 'pdmc-programme-status',
    name: 'Per Drop More Crop: current status of the scheme (now under PM-RKVY)',
    kind: 'central_scheme',
    scheme: 'Per Drop More Crop (Micro Irrigation)',
    benefitType: 'service',
    regions: ['central'],
    audiences: ['farmer'],
    administeringBody: 'Department of Agriculture and Farmers Welfare',
    geographicCoverage: 'Nationwide',
    programme: { period: null, statusKnownOn: '2026-06-30', historical: false },
    application: { route: 'state_agency', selfRegistration: 'state_specific', window: null, note: 'Applications window: not announced. No current-year central notice or application window was found; the latest circular listed on pmksy.gov.in is for FY 2019-20.' },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    facts: {
      underRkvy: pib(
        'PIB says PDMC was a component of PMKSY from 2015-16 to 2021-22 and from 2022-23 is a part of PM-RKVY (Pradhan Mantri Krishi Vikas Yojana). It promotes drip and sprinkler irrigation.',
        PIB_2026, '30 JUN 2026 5:34PM', '2026-06-30', 'Section "Per Drop More Crop (PDMC)"',
        'From 2022-23, PDMC is a part of Pradhan Mantri Krishi Vikas Yojana(PM-RKVY).',
      ),
      separate: pib(
        'In December 2023 the Ministry of Jal Shakti said Per Drop More Crop, earlier a PMKSY component, is implemented separately by the Department of Agriculture and Farmers Welfare.',
        PIB_2023, '04 DEC 2023 6:11PM', '2023-12-04', 'Second paragraph',
        'Per Drop More Crop component, which was earlier a component of PMKSY, is now being implemented separately by DoA&FW.',
      ),
      portalLatest: page(
        'The latest circular listed on the central micro-irrigation portal is the annual allocation for FY 2019-20; the guideline listed is the 2017 revision. No current-year notice appears there.',
        MI_HOME, 'The page prints no date.', 'Section "What\'s New", first item',
        'Annual allocation of Central Share for implementation of Per Drop More Crop component',
      ),
      purpose: page(
        'The central portal describes the scheme as promoting appropriate technological interventions like drip and sprinkler irrigation to improve water use efficiency in agriculture.',
        MI_HOME, 'The page prints no date.', 'Introductory paragraph',
        'promoting appropriate technological interventions like drip & sprinkler irrigation technologies',
      ),
    },
    steps: [],
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from PIB 30 Jun 2026, PIB 4 Dec 2023 and the central portal.' }],
  },
  {
    id: 'telangana-tgmip-micro-irrigation',
    name: 'Telangana: Micro Irrigation Project (drip and sprinkler, under RKVY Per Drop More Crop)',
    kind: 'state_scheme',
    scheme: 'Telangana Micro Irrigation Project (TGMIP)',
    benefitType: 'subsidy',
    regions: ['telangana'],
    audiences: ['farmer'],
    administeringBody: 'Horticulture Department, Telangana (Director of Horticulture, Nampally, Hyderabad)',
    geographicCoverage: 'Telangana (32 districts per the page)',
    programme: { period: null, statusKnownOn: null, historical: false },
    application: {
      route: 'state_portal_or_meeseva',
      selfRegistration: 'available_on_state_portal',
      window: null,
      note: 'Applications window: not announced on the page read. The page lists guidelines and an annual action plan for 2026-27 but prints no page date, so the status is not confirmed. The state portal and application form were not opened.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    facts: {
      underRkvy: page(
        'From 2023-24 the programme is implemented under Rashtriya Krishi Vikas Yojana (RKVY) Per Drop More Crop.',
        TG, 'The page prints no date.', 'About Us section',
        'Micro Irrigation Programme is being implemented under Rashtriya Krishi Vikas Yojana (RKVY)',
      ),
      components: page(
        'Components: drip for wide-spaced and closely spaced crops, mini and micro sprinklers, and portable, semi-permanent and rain-gun sprinklers.',
        TG, 'The page prints no date.', 'Components of Micro Irrigation',
        'Drip Irrigation for wide spaced crops (Online).',
      ),
      scst: page(
        'Telangana states a subsidy of 90% for SC/ST farmers. This is the state\'s own pattern and is higher than the central 55% and 45%.',
        TG, 'The page prints no date.', 'Unique Subsidy Pattern',
        'All SC/ST Farmer are eligible for 90% subsidy.',
      ),
      bc: page(
        'Telangana states 80% for BC farmers and 80% for small and marginal farmers other than SC/ST; other farmers receive 70%.',
        TG, 'The page prints no date.', 'Unique Subsidy Pattern',
        'All BC farmers are eligible for 80% subsidy.',
      ),
      ceiling: page(
        'Farmers of all categories in a revenue village are eligible irrespective of economic status, up to 5 hectares or the holding in the title deed, whichever is less. Portable sprinklers: 65% subsidy limited to 2.50 acres.',
        TG, 'The page prints no date.', 'Unique Subsidy Pattern',
        'irrespective of their economic status are eligible for Drip Irrigation / Micro Irrigation systems',
      ),
      empanelled: page(
        'The page says 35 micro-irrigation companies were empanelled and the company is chosen by the farmer.',
        TG, 'The page prints no date.', 'After the subsidy pattern',
        'Selection of MI Company is as per Farmer Choice.',
      ),
      register: page(
        'The farmer registers the application with biometric and Aadhaar either through Mee-Seva or through the Horticulture Department website. The page says the website step uses an Aadhaar-linked OTP, which is entered only on the official portal.',
        TG, 'The page prints no date.', 'Transparency in Implementation',
        'Farmer has to register his application with bio-metric and aadhar card either through Mee-Seva',
      ),
      tracking: page(
        'The farmer gets five SMS alerts: after registration, preliminary inspection, beneficiary contribution payment, administrative sanction, and release of final payment. Status can be tracked on the Farmer Portal with the farmer\'s HP ID.',
        TG, 'The page prints no date.', 'Transparency in Implementation',
        'Farmers will get 5 Nos of SMS alerts to know the status of applications',
      ),
      afterSales: page(
        'Three years of after-sales service are provided to all beneficiary farmers.',
        TG, 'The page prints no date.', 'After the subsidy pattern',
        'Providing of 3 years after sales service to all Beneficiary farmers.',
      ),
      guidelines: page(
        'The page menu lists "Guidelines - 2026-27" and the annual action plan for 2026-27. The guideline documents were not opened, so the rates above could differ from them.',
        TG, 'The page prints no date.', 'Menu',
        'Guidelines - 2026-27',
      ),
      contact: page(
        'Grievances and queries: Office of the Director of Horticulture, Public Gardens, Nampally, Hyderabad; e-mail as printed on the page.',
        TG, 'The page prints no date.', 'Contact Us',
        'O/o Director of Horticulture',
      ),
    },
    steps: [],
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the Telangana Horticulture Department micro-irrigation page.' }],
  },
  {
    id: 'maharashtra-mahadbt-pdmc-listing',
    name: 'Maharashtra: PMKSY Per Drop More Crop (Micro-irrigation) listed on MahaDBT',
    kind: 'state_scheme',
    scheme: 'PMKSY Per Drop More Crop (Micro-irrigation Component), Maharashtra',
    benefitType: 'subsidy',
    regions: ['maharashtra'],
    audiences: ['farmer'],
    administeringBody: 'Department of Agriculture, Maharashtra (through the MahaDBT portal)',
    geographicCoverage: 'Maharashtra',
    programme: { period: null, statusKnownOn: null, historical: false },
    application: {
      route: 'state_portal',
      selfRegistration: 'login_portal_not_opened',
      window: null,
      note: 'Applications window: not announced. Only the scheme listing on the MahaDBT home page was read. Rates, eligibility and dates for Maharashtra were not read; the portal login was not opened.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    facts: {
      listing: page(
        'The MahaDBT home page lists "Pradhan Mantri Krishi Sinchayee Yojana - Per Drop More Crop (Micro-irrigation Component)" under the Department of Agriculture and under Farmer Schemes.',
        MH, 'The page prints no date.', 'List of schemes, Department of Agriculture',
        'Pradhan Mantri Krishi Sinchayee Yojana - Per Drop More Crop (Micro-irrigation Component)',
      ),
    },
    steps: [],
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record: scheme listing on the MahaDBT home page.' }],
  },
];

/** Notes that are research findings, not source facts. They carry no quote and are labelled as such. */
export const RESEARCH_NOTES = Object.freeze([
  {
    id: 'no-land-or-water-eligibility-found',
    kind: 'research_note',
    text: 'The 2017 central guideline sets no land-title, income, age or caste condition and no minimum water source rule for a farmer to apply beyond the lease rule and the 5 hectare ceiling. States may set their own. Land and water conditions are therefore not stated as central requirements.',
    basis: 'Contributor read of the guideline text on 2026-12-07; a maintainer should re-check Annexures and the state guidelines.',
  },
  {
    id: 'central-rates-vs-state-rates',
    kind: 'research_note',
    text: 'The central rate is 55% (small and marginal) and 45% (others). Telangana prints higher rates (90%, 80%, 70%) of its own. Neither is shown as the rate for another state.',
    basis: 'Guideline section 19.1 and the Telangana page, both read on 2026-12-07.',
  },
  {
    id: 'guideline-age',
    kind: 'research_note',
    text: 'The latest guideline document on pmksy.gov.in is from 2017 and the portal\'s newest circular is for FY 2019-20, while PIB (June 2026) says PDMC sits under PM-RKVY. The PM-RKVY operational guidelines were not read, so the 2017 rates and rules are not confirmed as the current ones.',
    basis: 'Portal and PIB pages read on 2026-12-07.',
  },
]);

/** Sources the issue asked about that could not be read or found, so nothing is stated about them. */
export const NOT_READ = Object.freeze([
  'The PM-RKVY operational guidelines (the current parent of Per Drop More Crop).',
  'State guidelines, rate lists and application forms other than the Telangana project page; no state-wise registration link beyond Telangana and the MahaDBT listing was verified.',
  'The Telangana state application portal and the MahaDBT login; both are applicant portals and were not opened.',
  'Guideline Annexure tables of indicative unit costs (rates per hectare), so no rupee unit cost is stated.',
  'Empanelled supplier lists; they are published per state.',
]);

/**
 * @file issue2522PdmcStateRoutesData.js
 * @description Versioned, source-grounded records for the Per Drop More Crop (PDMC) micro-irrigation subsidy: the 2025 central
 * operational guidelines and two state or UT routes (#2522).
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from
 * the "Operational Guidelines of Per Drop More Crop, 2025" (Ministry of Agriculture and Farmers Welfare, PDF hosted at
 * cdp.nhb.gov.in, text extracted with pdftotext), the Gazette of Puducherry Part II Extraordinary of 19 March 2025, the Tamil Nadu
 * Horticulture Department home page and PIB (30 Jun 2026). `publishedOn: null` means no publication date is printed;
 * `dateBasis` then says what is. `quote` is a short verbatim phrase (25 words or fewer) machine-checked against the fetched text.
 * Anything not read from an official page is absent, not invented. All records are `pending_review`.
 *
 * Relation to #2502: that issue's records are built on the older 2017 guidelines and the Telangana and Maharashtra pages. This
 * set uses the 2025 guidelines, which add rules the 2017 text does not have (GST in the unit cost, QR coding, third-party
 * inspection, a state portal open all year, a toll-free number), and Puducherry and Tamil Nadu as state-wise routes. The two sets
 * do not import each other; the rates they share (55% and 45%, 5 hectares) agree.
 *
 * No application window for farmers is printed on any source read, so every record is `not_announced`. The Tamil Nadu notice that
 * has a deadline (20.11.2026) is for registration of micro-irrigation firms, not farmers, and had passed on 2026-12-07.
 * Not read: Uttar Pradesh and Haryana horticulture portals (their TLS certificates had expired on 2026-12-07, so with
 * certificate checks on nothing could be read), Gujarat, Karnataka and Andhra Pradesh sites (unreachable), and every state
 * application form.
 */

export const VERIFIED = '2026-12-07';

const GL25 = 'https://cdp.nhb.gov.in/cdp_docs/PDMC%20guidlines.pdf';
const PIB_2026 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2279431&reg=3&lang=1';
const PY = 'https://styandptg.py.gov.in/2025/MARCH/EXTRAORDINARYPART-II/1/18-PART-II%20dated%2019-03-2025.pdf';
const TN = 'https://tnhorticulture.tn.gov.in/';

const fact = (value, sourceUrl, publishedOn, dateBasis, locator, quote) => ({
  value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn: VERIFIED,
});
const pib = (value, sourceUrl, posted, iso, locator, quote) => fact(value, sourceUrl, iso, `Printed on the page: "Posted On: ${posted}".`, locator, quote);
const gl = (value, locator, quote) => fact(value, GL25, null,
  'Cover prints "2025" only; no day or month is printed on the document text read.', locator, quote);
const py = (value, locator, quote) => fact(value, PY, '2025-03-19',
  'The gazette prints "Wednesday 19th March 2025" (G.O. Ms. No. 16/Ag./436 dated 17th March 2025).', locator, quote);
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
  'Per Drop More Crop is a subsidy on a drip or sprinkler system bought from a registered company, not a free irrigation system. Puducherry says 100% subsidy applies only to small and marginal farmers up to the indicative unit cost; anything above it is paid by the farmer.',
  'Do not pay anyone to "approve" or "fast-track" a subsidy. Official offices and companies do not need your OTP, password or bank PIN. Never share them.',
  'Apply only at the state or UT agriculture or horticulture office or on its official portal. Do not use forwarded links.',
  'This service does not collect Aadhaar, OTPs, bank details or original documents. Show originals only at the official office or on the official portal.',
]);

/** Official links labelled by purpose. HTTP status was read on 2026-12-07 with certificate checks on. */
export const OFFICIAL_LINKS = Object.freeze([
  { url: 'https://cdp.nhb.gov.in/cdp_docs/PDMC%20guidlines.pdf', purpose: 'Operational Guidelines of Per Drop More Crop 2025 (PDF). Central rules; not a farmer form.', httpStatusOn20261207: 200 },
  { url: 'https://tnhorticulture.tn.gov.in/', purpose: 'Tamil Nadu Horticulture Department home page: notices and an online-facilities list that includes the micro-irrigation application. The application itself was not opened.', httpStatusOn20261207: 200 },
  { url: 'https://styandptg.py.gov.in/2025/MARCH/EXTRAORDINARYPART-II/1/18-PART-II%20dated%2019-03-2025.pdf', purpose: 'Gazette of Puducherry, 19 March 2025: the UT\'s PDMC subsidy guidelines, offices and documents (PDF).', httpStatusOn20261207: 200 },
]);

export const PDMC_STATE_RECORDS = [
  {
    id: 'pdmc-2025-central-assistance',
    name: 'Per Drop More Crop (2025 central guidelines): assistance rates, ceiling and repeat rule',
    kind: 'central_scheme',
    scheme: 'Per Drop More Crop (under RKVY)',
    benefitType: 'subsidy',
    regions: ['central'],
    audiences: ['farmer'],
    administeringBody: 'Department of Agriculture and Farmers Welfare, Ministry of Agriculture and Farmers Welfare, through state and UT implementing agencies',
    geographicCoverage: 'All states and Union Territories, as implemented by each',
    programme: { period: null, statusKnownOn: '2026-06-30', historical: false },
    application: {
      route: 'state_agency',
      selfRegistration: 'state_specific',
      window: null,
      note: 'Applications window: not announced. No central application form exists; each state or UT runs its own portal or office route. Ask the district agriculture or horticulture office.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    facts: {
      underRkvy: gl(
        'PDMC is implemented under Rashtriya Krishi Vikas Yojana (RKVY) from 2022-23. The 2025 guideline says the general RKVY guideline framework also applies.',
        'Salient Features (i) and (xvii)',
        'PDMC Scheme is being implemented under Rashtriya Krishi Vikas Yojana (RKVY) from the year 2022-23.',
      ),
      pibStatus: pib(
        'PIB (30 Jun 2026) describes PDMC as part of PM-RKVY from 2022-23 and says small and marginal farmers receive 55% assistance.',
        PIB_2026, '30 JUN 2026 5:34PM', '2026-06-30', 'Section "Per Drop More Crop (PDMC)"',
        'From 2022-23, PDMC is a part of Pradhan Mantri Krishi Vikas Yojana(PM-RKVY).',
      ),
      rates: gl(
        'Total assistance from Centre and State is 55% for small and marginal farmers and 45% for other farmers, limited to the indicative unit cost in the guidelines.',
        'Section 20.1 Pattern of Assistance',
        'would be 55% for small & marginal farmers & 45% for other farmers.',
      ),
      gst: gl(
        'For calculating the subsidy, the unit cost includes the applicable GST.',
        'Section 20.1',
        'For the purpose of calculating subsidy the unit cost shall include the applicable GST.',
      ),
      fundingShare: gl(
        'Centre and State share the subsidy 60:40, except North Eastern and Himalayan states (90:10). Union Territories are funded 100% by the Centre.',
        'Section 20.2 Funding of financial assistance',
        'will be shared in the ratio of 60:40 between the Central & State Governments',
      ),
      ceiling: gl(
        'Assistance is limited to five hectares per beneficiary, whether the land is in one place or several.',
        'Section 7.9',
        'Assistance for installation of micro irrigation system is limited to five hectares per beneficiary.',
      ),
      repeat: gl(
        'Subsidy is not available again for the same farm for seven years, the projected life of the system. Exception: a farmer may get the differential subsidy to move from sprinkler to drip on the same plot after at least three years.',
        'Section 7.10',
        'can not avail the assistance for the next seven years.',
      ),
      deviation: gl(
        'The unit cost and bill of quantities are indicative. If the farmer chooses different items, the extra cost over the unit-cost ceiling is borne by the farmer.',
        'Section 7.11',
        'the differential cost shall be borne by the beneficiary subject to ceiling of unit cost.',
      ),
      creditGap: gl(
        'The guideline says states may involve banks, NBFCs or NABARD to fill the upfront credit gap for farmers who cannot pay their share. Any such credit is a loan to be repaid, separate from the subsidy.',
        'Section 7.12',
        'States/UTs may involve financial institutions like NBFC/Bank/NABARD to fill the upfront credit gap',
      ),
      lease: gl(
        'Farmers on leased land or contract farming are eligible if they produce a lease agreement of at least seven years from the date of approval of the application.',
        'Section 7.14',
        'shall have to produce lease agreement for a minimum period of 7 years',
      ),
      priority: gl(
        'A priority for state allocation, not an eligibility bar: at least 50% of the allocation should reach small and marginal farmers, of which at least 30% women.',
        'Section 14.4',
        'at least 50% of the allocation is utilised for small, marginal farmers of which, at-least 30% should be women',
      ),
      higherUnitCost: gl(
        'Higher unit costs are used for subsidy: 25% higher in North Eastern and Himalayan states and the UTs of Jammu and Kashmir and Ladakh, and 15% higher in low-penetration states.',
        'Salient Features (xi)',
        '25% higher amounts will be taken into calculation of subsidy for the North Eastern, Himalayan States',
      ),
    },
    steps: [],
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the 2025 PDMC operational guidelines and PIB 30 Jun 2026.' }],
  },
  {
    id: 'pdmc-2025-process-inspection-grievance',
    name: 'Per Drop More Crop (2025 central guidelines): application route, inspection, after-sales and grievance',
    kind: 'central_scheme',
    scheme: 'Per Drop More Crop (under RKVY)',
    benefitType: 'service',
    regions: ['central'],
    audiences: ['farmer'],
    administeringBody: 'State and UT implementing agencies under the Department of Agriculture and Farmers Welfare',
    geographicCoverage: 'All states and Union Territories, as implemented by each',
    programme: { period: null, statusKnownOn: '2026-06-30', historical: false },
    application: {
      route: 'state_portal_or_office',
      selfRegistration: 'state_specific',
      window: null,
      note: 'Applications window: not announced. The guideline asks each state to run a portal open round the year; whether a given state does is not verified here. Where the state route is unknown, ask the district agriculture or horticulture office.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    facts: {
      portal: gl(
        'Each state or UT should run a dedicated portal, operational round the year for farmers\' applications, with scheme guidelines, application forms and procedures, and registration at remote places.',
        'Section 21.1 Monitoring and Evaluation',
        'The State portal should be operational round the year for acceptance of farmers applications',
      ),
      openRound: gl(
        'Enlisting of beneficiaries should be open round the year so farmers can apply at any time.',
        'Section 14.5',
        'Enlisting of the beneficiaries should be open round the year',
      ),
      aadhaar: gl(
        'States adopt biometric or facial-authentication Aadhaar-based registration of the applicant, and assistance goes by DBT to an Aadhaar-seeded active bank account. The farmer completes this on the official portal, never on this service.',
        'Section 8.5',
        'bio-metric/facial authentication enabled Aadhar based registration of applicant',
      ),
      choice: gl(
        'The farmer is free to choose equipment from any manufacturer on the approved list of registered manufacturers and to choose the type of system suited to the cropping pattern.',
        'Section 8.9',
        'The beneficiary shall be free to choose MI equipment from any MI manufacturer',
      ),
      geoTag: gl(
        'Land-based interventions are geo-tagged or geo-fenced using the Krishi Mapper app of the department.',
        'Section 8.6',
        'All land based interventions should be Geo Tagged/Geo Fenced.',
      ),
      inspection: gl(
        'Third Party Inspection Agencies inspect every installed system, do a trial run and upload photographs or videos. Ideally the physical inspection is done within 60 days of installation.',
        'Section 8.7',
        'Ideally, the physical inspection should be completed within 60 days of installation.',
      ),
      qr: gl(
        'Every micro-irrigation system carries a QR code linked to the farmer\'s unique application number or sanction ID, and the supplier must generate an e-invoice.',
        'Sections 8.11 and 8.12',
        'All the Micro Irrigation Systems will be QR Coded.',
      ),
      afterSales: gl(
        'The supplier must provide services after the installation trial run for at least three years free of cost and publish service-centre addresses.',
        'Section 8.14',
        'at least three years free of cost',
      ),
      tollFree: gl(
        'The state implementing agency provides a toll-free customer care number for information and a grievance redressal and feedback system for beneficiaries. The number itself is state-specific and is not given in the guideline.',
        'Section 8.15',
        'A toll free customer care number will be provided by the State implementing agency',
      ),
      bis: gl(
        'The implementing agency ensures BIS standards for supplied equipment.',
        'Section 8.16',
        'the Implementing Agency of the State will ensure the BIS standards of supplied equipment.',
      ),
      payment: gl(
        'Assistance goes to the beneficiary\'s Aadhaar-seeded, DBT-enabled bank account and disbursement should be time-bound.',
        'Section 8.5',
        'The assistance should be transferred to the Aadhar seeded and DBT enabled active bank account',
      ),
    },
    steps: [
      { n: 1, text: 'Find your state or UT agriculture or horticulture department portal or office. Confirm it is accepting applications. Nothing here says it is open.', factKeys: ['portal', 'openRound'] },
      { n: 2, text: 'Register as the state asks. Aadhaar-based registration is done on the official portal or at the office; do not share your OTP with anyone.', factKeys: ['aadhaar'] },
      { n: 3, text: 'Choose a registered supplier from the approved list and the system type that suits your crop.', factKeys: ['choice'] },
      { n: 4, text: 'Your field is geo-tagged and the supplier installs a BIS-marked, QR-coded system.', factKeys: ['geoTag', 'qr', 'bis'] },
      { n: 5, text: 'A third-party agency inspects the installed system and does a trial run. Subsidy then goes to your Aadhaar-seeded bank account.', factKeys: ['inspection', 'payment'] },
      { n: 6, text: 'Use the free after-sales service for at least three years and the state toll-free number for complaints.', factKeys: ['afterSales', 'tollFree'] },
    ],
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the 2025 PDMC operational guidelines.' }],
  },
  {
    id: 'puducherry-pdmc-2025-gazette',
    name: 'Puducherry (UT): micro-irrigation subsidy, 100% for small/marginal and 90% for other farmers (Gazette, March 2025)',
    kind: 'state_scheme',
    scheme: 'Installation of Micro Irrigation System, Puducherry (PDMC under RKVY with State top-up)',
    benefitType: 'subsidy',
    regions: ['puducherry'],
    audiences: ['farmer'],
    administeringBody: 'Department of Agriculture and Farmers Welfare, Government of Puducherry',
    geographicCoverage: 'Union Territory of Puducherry (Puducherry and Karaikal regions)',
    programme: { period: null, statusKnownOn: '2025-03-19', historical: false },
    application: {
      route: 'office_or_online_portal',
      selfRegistration: 'online_portal_not_named',
      window: null,
      note: 'Applications window: not announced. The gazette says an advertisement inviting applications is published in local Tamil dailies; no dated advertisement was read. The gazette is from March 2025, so whether the scheme is open now is not confirmed; ask the offices below.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    facts: {
      pattern: py(
        'Puducherry pays 100% subsidy to small and marginal farmers and 90% to other farmers, with applicable GST, made up of the central 55% and 45% plus a State top-up.',
        'Part III Pattern of Assistance',
        'Payment for installation of Micro Irrigation system like Drip/Sprinkler irrigation system in the farmers fields',
      ),
      topUp: py(
        'The State adds a top-up subsidy of 45% to small, marginal and other farmers on top of the central 55% and 45%.',
        'Part III Pattern of Assistance',
        'additional amount to the eligible farmers as top-up subsidy @ 45%',
      ),
      limit: py(
        'Subsidy is limited to the indicative unit cost or the actual bill of quantities, whichever is less, and to 5.0 ha. The farmer bears any cost above the indicative cost.',
        'Part III',
        'the cost involved above the indicative cost will be borne by the farmers in both the cases.',
      ),
      land: py(
        'Farmers must own cultivable agricultural land in Puducherry along with an own or leased tubewell with adequate water and a pumping system.',
        'Part V Eligibility Criteria (a)',
        'should own cultivable agricultural land in the Union territory of Puducherry along with an own/leased tubewell with adequate water',
      ),
      minLand: py(
        'The minimum land is 0.20 hectare for drip and 0.40 hectare for sprinkler irrigation.',
        'Part V Eligibility Criteria (b)',
        'The minimum land requirement for installation of Drip irrigation system is 0.20.00 HAC',
      ),
      repeat: py(
        'No subsidy again for the same farm for seven years; differential subsidy is allowed to change from sprinkler to drip after three years.',
        'Part V Eligibility Criteria (e)',
        'can not avail the assistance for the next seven years.',
      ),
      inviting: py(
        'An advertisement inviting applications is published in local Tamil dailies in the Puducherry and Karaikal regions.',
        'Part VI Inviting Applications (i)',
        'Advertisement inviting applications will be published in leading local Tamil Dailies',
      ),
      where: py(
        'Apply to the office of the Hydrogeologist-II, State Ground Water Unit and Soil Conservation, Thattanchavady, Puducherry for the Puducherry region, or the Additional Director of Agriculture, Karaikal for the Karaikal region, on the prescribed form, or on the online portal specified by the department.',
        'Part VII Submission of Application',
        '(or) to apply through the online portal',
      ),
      documents: py(
        'Enclosures listed: revenue certificate (Deputy Tahsildar or above), Aadhaar copy, Aadhaar-linked bank passbook copy, farmer e-id card, Agri-Stack copy for small and marginal farmers, field measurement book sketch, electricity card of the tubewell, tubewell registration certificate and family ration card. These are shown at the office; this service does not collect them.',
        'Part VII, items (i) to (viii)',
        'Tubewell Registration Certificate in Form-V of Puducherry Ground Water Authority',
      ),
      suppliers: py(
        'The yearly approved list of manufacturers and suppliers may be obtained from the neighbouring Tamil Nadu departments such as TANHODA. The farmer is free to choose from the empanelled list.',
        'Part VIII and Part X (ii)',
        'approved empanelled list of Manufacturers/Suppliers/ Dealers of Micro Irrigation system for each year',
      ),
      preInspection: py(
        'The Agricultural Officer (Engineering) does a pre-inspection before installation. The manufacturer designs the system and estimates the cost, and the department approves it and issues the work order. The beneficiary share may be deposited with the manufacturer.',
        'Part XI Pre-Installation Activities (iv) to (viii)',
        'Preinspection will be conducted by the concerned Agricultural Officer (Engineering)',
      ),
      thirdParty: py(
        'Third-party inspection agencies inspect and trial-run every installed system and upload photographs or videos to the state portal.',
        'Part XIII Third Party Inspection (ii)',
        'Third Party Inspection Agencies (TPIAs) for conducting inspection/physical verification',
      ),
      disbursement: py(
        'Payment is released electronically to the beneficiary\'s bank account after physical verification of satisfactory installation and the beneficiary\'s certificate.',
        'Part XIV Mode of Disbursement (i)',
        'Implementing Agency will release payment to the beneficiary electronically',
      ),
    },
    steps: [
      { n: 1, text: 'Check the local Tamil dailies or the department offices for an advertisement inviting applications. None was read here.', factKeys: ['inviting'] },
      { n: 2, text: 'Make sure you own cultivable land and an own or leased tubewell with adequate water, and meet the minimum land size.', factKeys: ['land', 'minLand'] },
      { n: 3, text: 'Apply on the prescribed form at the Hydrogeologist-II office (Puducherry) or the Additional Director of Agriculture (Karaikal), or on the online portal. Take your documents to the office; do not upload them here.', factKeys: ['where', 'documents'] },
      { n: 4, text: 'Pick a supplier from the empanelled list. The Agricultural Officer (Engineering) pre-inspects, the company estimates the cost and the department issues the work order.', factKeys: ['suppliers', 'preInspection'] },
      { n: 5, text: 'After installation a third-party agency inspects it, and subsidy is paid to your bank account.', factKeys: ['thirdParty', 'disbursement'] },
    ],
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the Gazette of Puducherry, 19 March 2025.' }],
  },
  {
    id: 'tamil-nadu-tanhoda-micro-irrigation-notices',
    name: 'Tamil Nadu: TANHODA micro-irrigation firm registration notice and farmer application listing',
    kind: 'state_scheme',
    scheme: 'Micro Irrigation, Tamil Nadu Horticulture Development Agency (TANHODA)',
    benefitType: 'service',
    regions: ['tamil-nadu'],
    audiences: ['farmer', 'supplier'],
    administeringBody: 'Tamil Nadu Horticulture Development Agency (TANHODA), Chepauk, Chennai',
    geographicCoverage: 'Tamil Nadu',
    programme: { period: null, statusKnownOn: null, historical: false },
    application: {
      route: 'state_app_listing',
      selfRegistration: 'listed_not_opened',
      window: null,
      note: 'Applications window: not announced for farmers. The only dated item is a call for micro-irrigation firms to register, with a deadline of 20.11.2026, which had passed on 2026-12-07; it is not a farmer window and no farmer subsidy rates were read for Tamil Nadu.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    facts: {
      firms: page(
        'The Managing Director of TANHODA invited firms to register for installing drip and sprinkler irrigation systems, with applications to reach the office on or before 20.11.2026 5.00 PM. This is for companies, not farmers; the deadline had passed on 2026-12-07.',
        TN, 'The page prints the current date ("Monday 07th Dec 2026"), which is not a publication date.', 'Latest Updates notice',
        'invites application for "Registration for Micro Irrigation Firms for Installation of Drip and Sprinkler Irrigation System."',
      ),
      deadline: page(
        'The firm-registration notice says applications should reach the office on or before 20.11.2026 by 5.00 PM.',
        TN, 'The page prints the current date ("Monday 07th Dec 2026"), which is not a publication date.', 'Latest Updates notice',
        'should reach this office on or before 20.11.2026 by 5.00 PM.',
      ),
      listing: page(
        'The "Online Facilities" list on the home page includes "Micro Irrigation (MIMIS)" as an item for applying for the micro-irrigation scheme. The link goes to a mobile app on the Google Play store, not to a gov.in page; the app and its forms were not opened.',
        TN, 'The page prints the current date ("Monday 07th Dec 2026"), which is not a publication date.', 'Online Facilities list',
        'Micro Irrigation (MIMIS)',
      ),
    },
    steps: [],
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the Tamil Nadu Horticulture Department home page.' }],
  },
];

/** Notes that are research findings, not source facts. They carry no quote and are labelled as such. */
export const RESEARCH_NOTES = Object.freeze([
  {
    id: 'no-central-land-water-rule',
    kind: 'research_note',
    text: 'The 2025 central guideline sets no minimum land size, water-source or ownership condition for a farmer beyond the lease rule and the 5 hectare ceiling. Puducherry adds its own (own land, own or leased tubewell, 0.20 or 0.40 hectare). Such state conditions are not shown as central rules.',
    basis: 'Contributor read of the 2025 guideline text and the Puducherry gazette on 2026-12-07; the guideline annexures were not read in full.',
  },
  {
    id: 'state-rates-differ',
    kind: 'research_note',
    text: 'Central rates are 55% and 45%. Puducherry pays 100% and 90% through a State top-up. Such a top-up is the state\'s decision and is not shown as the rate for any other state.',
    basis: 'Guideline section 20.1 and the Puducherry gazette Part III.',
  },
  {
    id: 'sibling-2502',
    kind: 'cross_reference',
    text: 'Issue #2502 (open pull request) records the 2017 guidelines and the Telangana and Maharashtra pages. This set uses the newer 2025 guidelines and different states. The two do not import each other.',
  },
]);

/** Sources the issue asked about that could not be read or found, so nothing is stated about them. */
export const NOT_READ = Object.freeze([
  'Uttar Pradesh and Haryana horticulture micro-irrigation portals: their TLS certificates had expired on 2026-12-07, so with certificate checks on nothing was read. No UP or Haryana rate, document list or link is stated.',
  'Gujarat, Karnataka and Andhra Pradesh state sites (unreachable on 2026-12-07) and all other states: nothing is stated.',
  'The Puducherry online portal and the Tamil Nadu MIMIS application; neither was opened.',
  'The guideline annexures with rupee unit costs, so no unit cost is stated.',
  'Empanelled supplier lists, which are published by each state.',
]);

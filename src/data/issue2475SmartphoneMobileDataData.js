/**
 * @file issue2475SmartphoneMobileDataData.js
 * @description Versioned, source-grounded records for smartphone, tablet and mobile-data assistance (#2475).
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read from the official
 * pages and documents named in sourceUrl on 2026-12-07 (PIB, All India Radio news service, state finance and IT department
 * documents, the Kerala Fibre Optic Network site, the Gujarat Knowledge Consortium site). `publishedOn: null` means no publication
 * date is printed; `dateBasis` then says what the page does print. `quote` is a short verbatim phrase (25 words or fewer) from
 * the fetched text. Anything not read from an official document is absent, not invented. All records are `pending_review`.
 *
 * There is no assumed national free-phone scheme here: the three national items are PIB fact-checks of fake claims, and two
 * infrastructure programmes (PM-WANI, BharatNet) that build networks rather than hand out devices or free data.
 * Not reachable from the fetching machine on 2026-12-07: cm.wb.gov.in, sje.gujarat.gov.in, haryanascbc.gov.in, ddnews.gov.in;
 * the myScheme page for the Rajasthan scheme loaded only an error. Nothing was read from those pages.
 */

export const VERIFIED = '2026-12-07';

const AIR_RECHARGE = 'https://newsonair.gov.in/govt-debunks-pm-modis-video-promising-school-children-will-receive-free-recharge-on-their-mobiles/';
const AIR_RECHARGE3 = 'https://newsonair.gov.in/govt-debunks-fake-video-claiming-pm-modi-announced-free-three-month-recharge/';
const AIR_FREEBIES = 'https://newsonair.gov.in/govt-dismisses-video-claiming-pm-modi-announced-freebies-like-gold-mobile-and-vehicles-as-false/';
const PIB_WANI_2024 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2083228&reg=48&lang=2';
const PIB_RURAL_2025 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2147407';
const PIB_DIGITAL_2026 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2298492&reg=48&lang=2';
const PIB_AWW_2026 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2241721&reg=3&lang=2';
const WB_BUDGET_2022 = 'https://finance.wb.gov.in/writereaddata/Budget_Speech/2022_English.pdf';
const WB_BUDGET_2026 = 'https://finance.wb.gov.in/writereaddata/Budget_Speech/2026-2027_English_I.pdf';
const KCG_NAMO = 'https://kcg.gujarat.gov.in/namo-e-tablet-scheme';
const DG_NAMO = 'https://www.digitalgujarat.gov.in/Tablet.aspx';
const RAJ_RFP = 'https://doitc.rajasthan.gov.in/Files/DOITCWEB/WriteReadData/TendersOrders/202205160539068580659DraftRFPUBN.pdf';
const RAJ_JANAADHAAR = 'https://janaadhaar.rajasthan.gov.in/content/raj/janaadhaar/en/performance-dashboard/jan-aadhaar-services1.html';
const KFON_FAQ = 'https://kfon.kerala.gov.in/en/faq/';
const PIB_FACTCHECK_FAQ = 'https://www.pib.gov.in/FAQ_facth.aspx';

const airDate = (printed) => `Printed on the page: "${printed}".`;
const fact = (value, sourceUrl, publishedOn, dateBasis, locator, quote) => ({
  value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn: VERIFIED,
});
const pibFact = (value, sourceUrl, posted, iso, locator, quote) => fact(value, sourceUrl, iso, `Printed on the page: "Posted On: ${posted}".`, locator, quote);
const airFact = (value, sourceUrl, iso, printed, locator, quote) => fact(value, sourceUrl, iso, airDate(printed), locator, quote);

/** Plain-language meaning of each assistance type, so they are not confused. Definitions, not scheme facts. */
export const BENEFIT_TYPES = Object.freeze({
  'cash-dbt': 'Money paid to the student or family to buy the device themselves.',
  'in-kind': 'You receive the item (a phone, a tablet) instead of money.',
  concession: 'You pay a reduced price or a token amount, not zero.',
  service: 'A connection, a hotspot or data access rather than money or a device.',
  infrastructure: 'Networks and hotspots built by government or partners. Not a benefit you apply for.',
  warning: 'A claim that official sources say is fake. There is nothing to apply for.',
  'official-tool': 'A device given to a government worker for the job. Not available to the public.',
});

export const SAFETY_WARNINGS = Object.freeze([
  'No official source read lists a central scheme giving free smartphones or free mobile recharge to the public. Treat such messages as fake until an official site confirms.',
  'Agents and fees are not needed. Do not pay anyone to "register" for a free phone, tablet or data plan.',
  'Official offices do not ask for OTPs, passwords or bank PINs. Never share them, and do not click links in forwarded messages.',
  'This service does not collect Aadhaar, bank details, OTPs or original documents. Show originals only at the official school, college or office.',
]);

/** Official discovery, reporting and portal links, labelled by purpose. HTTP status was read on 2026-12-07 with certificate checks on. */
export const OFFICIAL_LINKS = Object.freeze([
  { url: 'https://www.myscheme.gov.in/', purpose: 'Discovery and verification of central and state schemes. Not a registration form.', httpStatusOn20261207: 200 },
  { url: 'https://factcheck.pib.gov.in/', purpose: 'Report a suspicious message to the PIB Fact Check Unit.', httpStatusOn20261207: 200 },
  { url: 'https://kfon.kerala.gov.in/en/', purpose: 'Kerala Fibre Optic Network: connection registration and information.', httpStatusOn20261207: 200 },
  { url: 'https://www.poshantracker.in/', purpose: 'Poshan Tracker, the app the Anganwadi smartphones are used for. Not a public application.', httpStatusOn20261207: 200 },
]);

export const FACT_CHECK_REPORTING = fact(
  'The PIB Fact Check Unit lists its website portal for reporting messages. The page is in Hindi.',
  PIB_FACTCHECK_FAQ, null, 'No publication date printed; FAQ page read on the verification date.',
  'FAQ page, contact block for the Fact Check Unit', 'वेबसाइट पोर्टल - https://factcheck.pib.gov.in/',
);

export const SMARTPHONE_DATA_RECORDS = [
  {
    id: 'fake-free-recharge-school-children-video',
    name: 'Viral video: "free mobile recharge for school children" (fake)',
    kind: 'fake_claim',
    scheme: 'None. PIB says the claim is fake.',
    benefitType: 'warning',
    deviceTypes: ['recharge'],
    administeringBody: 'Not applicable (no scheme exists)',
    geographicCoverage: 'Circulated nationally on social media.',
    programme: { period: null, periodEndsOn: null, statusKnownOn: '2026-04-30', historical: false },
    application: { route: 'none', selfRegistration: 'none_exists', window: null, note: 'There is nothing to apply for. Do not open links or share details from the message.' },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      claim: airFact(
        'A video showing the Prime Minister promising free mobile recharges to school-going children is fake and AI-generated, according to the PIB Fact Check Unit.',
        AIR_RECHARGE, '2026-04-30', 'April 30, 2026 3:49 PM', 'Body text of the report',
        'the claim is fake and the viral video was created by artificial intelligence (AI)',
      ),
      advice: airFact(
        'The government advised checking such claims only through the myScheme website.',
        AIR_RECHARGE, '2026-04-30', 'April 30, 2026 3:49 PM', 'Body text of the report',
        'verify such information only through the official website http://myscheme.gov.in',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the AIR report of the PIB fact check.' }],
  },
  {
    id: 'fake-free-three-month-recharge-video',
    name: 'Viral video: "free three-month recharge for all citizens" (fake)',
    kind: 'fake_claim',
    scheme: 'None. PIB says the claim is fake.',
    benefitType: 'warning',
    deviceTypes: ['recharge'],
    administeringBody: 'Not applicable (no scheme exists)',
    geographicCoverage: 'Circulated nationally on social media.',
    programme: { period: null, periodEndsOn: null, statusKnownOn: '2026-08-18', historical: false },
    application: { route: 'none', selfRegistration: 'none_exists', window: null, note: 'There is nothing to apply for.' },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      claim: airFact(
        'A video saying the Prime Minister announced a free three-month recharge for all citizens is fake and AI-generated, according to the PIB Fact Check Unit.',
        AIR_RECHARGE3, '2026-08-18', 'August 18, 2026 2:21 PM', 'Body text of the report',
        'the claim is fake and the viral video is AI-generated',
      ),
      advice: airFact(
        'Citizens were urged to visit myscheme.gov.in for central welfare schemes.',
        AIR_RECHARGE3, '2026-08-18', 'August 18, 2026 2:21 PM', 'Body text of the report',
        'The government has urged citizens to visit myscheme.gov.in',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the AIR report of the PIB fact check.' }],
  },
  {
    id: 'fake-freebies-gold-mobile-vehicles-video',
    name: 'Viral video: "free gold, mobile phones and vehicles announced by the Prime Minister" (fake)',
    kind: 'fake_claim',
    scheme: 'None. PIB says no such announcement was made.',
    benefitType: 'warning',
    deviceTypes: ['smartphone'],
    administeringBody: 'Not applicable (no scheme exists)',
    geographicCoverage: 'Circulated nationally on social media.',
    programme: { period: null, periodEndsOn: null, statusKnownOn: '2026-01-04', historical: false },
    application: { route: 'none', selfRegistration: 'none_exists', window: null, note: 'There is nothing to apply for.' },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      claim: airFact(
        'A video claiming the Prime Minister announced freebies such as gold, mobile phones and vehicles is fake and AI-generated; the Prime Minister made no such announcement, according to PIB.',
        AIR_FREEBIES, '2026-01-04', 'January 4, 2026 4:51 PM', 'Body text of the report',
        'the Prime Minister has not made any such announcement',
      ),
      advice: airFact(
        'Citizens were urged to be cautious of such misinformation and to verify facts first.',
        AIR_FREEBIES, '2026-01-04', 'January 4, 2026 4:51 PM', 'Body text of the report',
        'verify facts before trusting them',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the AIR report of the PIB fact check.' }],
  },
  {
    id: 'pm-wani-public-wifi',
    name: 'PM-WANI public Wi-Fi hotspots (Department of Telecommunications)',
    kind: 'infrastructure',
    scheme: 'Prime Minister\'s Wi-Fi Access Network Interface (PM-WANI)',
    benefitType: 'infrastructure',
    deviceTypes: ['wifi', 'data'],
    administeringBody: 'Department of Telecommunications, Ministry of Communications',
    geographicCoverage: 'Nationwide hotspots; location depends on where operators have set one up.',
    programme: { period: null, periodEndsOn: null, statusKnownOn: '2026-08-12', historical: false },
    application: {
      route: 'not_a_benefit_application',
      selfRegistration: 'not_applicable',
      window: null,
      note: 'The sources read describe a network of hotspots run by operators, not a free-data or free-device benefit for individuals. How much a hotspot charges was not read.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      what: pibFact(
        'PM-WANI provides public Wi-Fi through public data offices and other partners. The source describes a hotspot network, not a free-data benefit for individuals.',
        PIB_DIGITAL_2026, '12 AUG 2026 6:20PM', '2026-08-12', 'Section on digital infrastructure, PM-WANI bullet',
        'PM-WANI provides affordable public Wi-Fi through a distributed network of public data offices',
      ),
      operators: pibFact(
        'Hotspot operators (public data offices) must partner with an aggregator to deliver internet services.',
        PIB_WANI_2024, '11 DEC 2024 4:06PM', '2024-12-11', 'Body text of the release',
        'PDOs need to partner with a Public Data Office Aggregator (PDOA) to deliver internet services.',
      ),
      scale: pibFact(
        'More than 4 lakh PM-WANI hotspots had been deployed as of 28 February 2026.',
        PIB_DIGITAL_2026, '12 AUG 2026 6:20PM', '2026-08-12', 'Section on digital infrastructure, PM-WANI bullet',
        'Over 4 lakh hotspots have been deployed nationwide, as of 28 February 2026.',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from three PIB releases.' }],
  },
  {
    id: 'bharatnet-gram-panchayat-connectivity',
    name: 'BharatNet broadband to Gram Panchayats (Digital Bharat Nidhi)',
    kind: 'infrastructure',
    scheme: 'Amended BharatNet Programme',
    benefitType: 'infrastructure',
    deviceTypes: ['wifi', 'data'],
    administeringBody: 'Department of Telecommunications, Ministry of Communications (funded from Digital Bharat Nidhi)',
    geographicCoverage: 'Gram Panchayats and villages; rollout is phased.',
    programme: { period: null, periodEndsOn: null, statusKnownOn: '2026-08-12', historical: false },
    application: {
      route: 'not_a_benefit_application',
      selfRegistration: 'not_applicable',
      window: null,
      note: 'The sources read describe network building. The 2025 release says connections are provided on demand; no individual subsidy or application route was read.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      progress: pibFact(
        'As of June 2026, 2.21 lakh Gram Panchayats were service-ready under BharatNet.',
        PIB_DIGITAL_2026, '12 AUG 2026 6:20PM', '2026-08-12', 'Section on digital infrastructure, BharatNet bullet',
        'As of June 2026, 2.21 lakh Gram Panchayats are service-ready',
      ),
      approval: pibFact(
        'The Union Cabinet approved the Amended BharatNet Programme on 4 August 2023, funded from Digital Bharat Nidhi, to bring optical fibre to 2.64 lakh Gram Panchayats.',
        PIB_WANI_2024, '11 DEC 2024 4:06PM', '2024-12-11', 'Body text of the release',
        'The program envisages to provide optical fiber connectivity to 2.64 lakh Gram Panchayats (GPs)',
      ),
      onDemand: pibFact(
        'BharatNet is being implemented in phases to give Gram Panchayats and villages connectivity such as Wi-Fi hotspots and fibre-to-the-home on demand.',
        PIB_RURAL_2025, '23 JUL 2025 5:21PM', '2025-07-23', 'Body text of the release',
        'BharatNet project is being implemented in a phased manner to provide broadband connectivity such as Wi-Fi Hotspots',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from three PIB releases.' }],
  },
  {
    id: 'wb-taruner-swapna-device-grant',
    name: 'West Bengal: Taruner Swapna (Taruner Swapno) one-time grant for a tablet or smartphone',
    kind: 'state_scheme',
    scheme: 'Taruner Swapna',
    benefitType: 'cash-dbt',
    deviceTypes: ['smartphone', 'tablet'],
    administeringBody: 'Government of West Bengal (the department is not named in the sources read)',
    geographicCoverage: 'West Bengal',
    programme: { period: null, periodEndsOn: null, statusKnownOn: '2026-02-05', historical: false },
    application: {
      route: 'school_mediated_unconfirmed',
      selfRegistration: 'not_found',
      window: null,
      note: 'Applications window: not announced in the sources read. The Chief Minister\'s Office scheme page and the undertaking portal could not be reached, so eligibility limits such as family income and the application steps were not read.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      benefit: fact(
        'A one-time grant of Rs. 10,000 for each eligible student to buy a tablet or smartphone for e-learning. It is money, not a device.',
        WB_BUDGET_2022, '2022-03-11', 'Printed on the cover: "11th March, 2022" (State budget speech 2022-23).',
        'Printed page 57 (after printed page number 56)',
        'A one-time grant of Rs. 10,000 is given under the',
      ),
      eligibility2022: fact(
        'In 2021-22 the grant went to students of class XII of Government, Government-aided and Sponsored schools and Madrasahs.',
        WB_BUDGET_2022, '2022-03-11', 'Printed on the cover: "11th March, 2022" (State budget speech 2022-23).',
        'Printed page 57, same paragraph',
        'of the Govt./Govt. Aided/Sponsored schools and Madrasahs for purchasing tabs/smartphones for accessing the e-learning mode',
      ),
      reach: fact(
        'The 2026-27 vote-on-account speech says more than 53 lakh students have received benefits under the scheme, about 16 lakh of them in 2024-25.',
        WB_BUDGET_2026, '2026-02-05', 'Printed on the cover: "5th February, 2026" (interim budget speech and vote on account 2026-27).',
        'Printed page 66',
        'Till date, more than 53 lakh students have received benefits under the',
      ),
      class11: fact(
        'The same speech says more than 8.50 lakh students of Class 11 will benefit in 2025-26, so the scheme was not limited to Class XII in that year.',
        WB_BUDGET_2026, '2026-02-05', 'Printed on the cover: "5th February, 2026" (interim budget speech and vote on account 2026-27).',
        'Printed pages 66-67',
        'students of Class 11 will be benefitted in the financial year 2025-26',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the 2022-23 and 2026-27 budget speeches.' }],
  },
  {
    id: 'gujarat-namo-e-tablet',
    name: 'Gujarat: NAMO e-Tablet scheme for first-year college and polytechnic students (historical)',
    kind: 'state_scheme',
    scheme: 'NAMO E-Tablet Scheme',
    benefitType: 'concession',
    deviceTypes: ['tablet'],
    administeringBody: 'Knowledge Consortium of Gujarat (Government of Gujarat) per its own page',
    geographicCoverage: 'Gujarat',
    programme: { period: null, periodEndsOn: null, statusKnownOn: '2018-06-29', historical: true },
    application: {
      route: 'institution_mediated_unconfirmed',
      selfRegistration: 'not_found',
      window: null,
      note: 'The only dated source read is a 2018 page. The Digital Gujarat page for the scheme shows "This Page is under construction". No current application window was found; treat as historical until an official source says otherwise.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      eligibility: fact(
        'Students must have passed the 12th examination from a recognised institution and board in Gujarat and be in the first year of college. Polytechnic students are also eligible.',
        KCG_NAMO, null, 'Page prints "Page last updated date: 29-06-2018"; no publication date.',
        'Section "Eligibility Criteria"',
        'passed the 12th examination from a recognized institution and board in Gujarat',
      ),
      contribution: fact(
        'The student pays a token amount of Rs 1000 for the tablet. The page says the market price is about Rs 8000-9000. This is a concession, not a free device.',
        KCG_NAMO, null, 'Page prints "Page last updated date: 29-06-2018"; no publication date.',
        'Section "Token amount of Tablet and Budget"',
        'An amount of 1000 rupees needs to be submitted for the tablets.',
      ),
      portalStatus: fact(
        'On 2026-12-07 the Digital Gujarat page for the scheme showed that it is under construction. It does not describe the scheme.',
        DG_NAMO, null, 'Page prints "Last Updated : 23-03-2026" for the site; no publication date for this page.',
        'Page body message',
        'This Page is under construction',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the Knowledge Consortium of Gujarat page and the Digital Gujarat page.' }],
  },
  {
    id: 'rajasthan-mukhyamantri-digital-seva-smartphone',
    name: 'Rajasthan: Mukhyamantri Digital Seva Yojana / Indira Gandhi Smartphone Yojana (status not verified)',
    kind: 'state_scheme',
    scheme: 'Mukhyamantri Digital Seva Yojana; listed as Indira Gandhi Smartphone Yojana',
    benefitType: 'in-kind',
    deviceTypes: ['smartphone', 'data'],
    administeringBody: 'Department of Information Technology and Communication, Government of Rajasthan (procurement by RajCOMP Info Services Limited)',
    geographicCoverage: 'Rajasthan',
    programme: { period: null, periodEndsOn: null, statusKnownOn: null, historical: false },
    application: {
      route: 'unconfirmed',
      selfRegistration: 'not_found',
      window: null,
      note: 'Applications window: not announced in the sources read. Eligibility lists, camp dates and the application route were not read from any official page, so none is stated.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      announcement: fact(
        'The 2022 tender says the 2022 state budget announced free smartphones with three years of internet access for women heads of Chiranjeevi families.',
        RAJ_RFP, '2022-05-16', 'Printed on the tender cover: "Date: 16/05/2022".',
        'Section 3 Project Profile, page 15 of 87',
        'women heads of 1 core 33 lakh Chiranjeevi families would receive free smartphones with the three years of internet access',
      ),
      benefit: fact(
        'A free smartphone distributed with a data plan for three years. This is the tender\'s description of the plan, not a beneficiary rule book.',
        RAJ_RFP, '2022-05-16', 'Printed on the tender cover: "Date: 16/05/2022".',
        'Section 3 Project Profile, page 15 of 87',
        'internet access and a free smartphone will be distributed with a data plan for three years',
      ),
      listing: fact(
        'The Rajasthan Jan Aadhaar integrated-schemes list names "Indira Gandhi Smartphone Yojana" under Information Technology and Communication. It gives no rules or dates.',
        RAJ_JANAADHAAR, null, 'No publication date printed; page read on the verification date.',
        'Table row 58',
        'INFORMATION TECHNOLOGY AND COMMUNICATION Indira Gandhi Smartphone Yojana',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the 2022 tender and the Jan Aadhaar scheme list.' }],
  },
  {
    id: 'kerala-kfon-free-internet-economically-backward',
    name: 'Kerala: K-FON free internet connection for economically backward households (status not verified)',
    kind: 'state_scheme',
    scheme: 'Kerala Fibre Optic Network (K-FON) free connectivity',
    benefitType: 'service',
    deviceTypes: ['data'],
    administeringBody: 'Kerala Fibre Optic Network Limited (K-FON), Government of Kerala',
    geographicCoverage: 'Kerala',
    programme: { period: null, periodEndsOn: null, statusKnownOn: null, historical: false },
    application: {
      route: 'portal_and_app',
      selfRegistration: 'link_text_seen_not_opened',
      window: null,
      note: 'The FAQ says interested users can register on the K-FON website or app, and its menu shows "KFON BPL Registration". That link was not opened, so whether free-connection registration is open was not verified. Applications window: not announced.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      criterion: fact(
        'The criterion for the free connection is economic backwardness.',
        KFON_FAQ, null, 'No publication date printed on the FAQ; read on the verification date.',
        'FAQ "What will be the criteria for getting free internet connectivity?"',
        'The criterion for getting free internet connectivity is economic backwardness.',
      ),
      eligibility: fact(
        'The FAQ says eligibility "is still being defined" using the Antyodaya lists and BPL cards, so the exact test is not stated.',
        KFON_FAQ, null, 'No publication date printed on the FAQ; read on the verification date.',
        'FAQ "How will the criteria for free internet connectivity be decided?"',
        'The eligibility for free internet is still being defined based on the Antyodaya lists and the BPL cards.',
      ),
      scale: fact(
        'The FAQ says connectivity for 14000 economically backward families is in progress. It prints no date, so the current state is unknown.',
        KFON_FAQ, null, 'No publication date printed on the FAQ; read on the verification date.',
        'FAQ "When will economically backward households get free internet connectivity?"',
        'Extending KFON free internet connectivity to 14000 economically backward families is in progress.',
      ),
      howToApply: fact(
        'Interested users can register for a K-FON connection on the K-FON website or the EnteKFON app.',
        KFON_FAQ, null, 'No publication date printed on the FAQ; read on the verification date.',
        'FAQ "How to apply for KFON connection at homes?"',
        'Interested users can visit KFON website/EnteKFON App and register for a KFON connection.',
      ),
      contact: fact(
        'K-FON toll-free number as printed on the FAQ page. It was copied, not called.',
        KFON_FAQ, null, 'No publication date printed on the FAQ; read on the verification date.',
        'Page footer, "Contact us"',
        'Toll-free number: 1800-570-4466',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the K-FON FAQ.' }],
  },
  {
    id: 'anganwadi-worker-smartphones-poshan-2',
    name: 'Smartphones and internet charges for Anganwadi Workers under Mission Poshan 2.0 (workers only)',
    kind: 'official_tool',
    scheme: 'Mission Saksham Anganwadi and Poshan 2.0',
    benefitType: 'official-tool',
    deviceTypes: ['smartphone', 'data'],
    administeringBody: 'Ministry of Women and Child Development',
    geographicCoverage: 'Nationwide, through States and UTs',
    programme: { period: null, periodEndsOn: null, statusKnownOn: '2026-03-18', historical: false },
    application: {
      route: 'not_open_to_public',
      selfRegistration: 'not_applicable',
      window: null,
      note: 'The phones are given to Anganwadi Workers for their work. Members of the public cannot apply for one.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      who: pibFact(
        'The Mission provides smartphones to Anganwadi Workers and other frontline functionaries.',
        PIB_AWW_2026, '18 MAR 2026 3:26PM', '2026-03-18', 'Body text of the release',
        'Mission Poshan 2.0 empowers the frontline functionaries by providing them with smartphones.',
      ),
      data: pibFact(
        'All Anganwadi Workers are provided internet connectivity charges at the rate of Rs 2000 per annum.',
        PIB_AWW_2026, '18 MAR 2026 3:26PM', '2026-03-18', 'Body text of the release',
        'All Anganwadi Workers (AWWs) are provided with internet connectivity charges at the rate of ₹2000 per annum.',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the PIB release of 18 March 2026.' }],
  },
];

/** Notes that are research findings, not source facts. They carry no quote and are labelled as such. */
export const RESEARCH_NOTES = Object.freeze([
  {
    id: 'no-national-free-phone-scheme',
    kind: 'research_note',
    text: 'No official page read lists a central scheme that gives free smartphones or free mobile data to the public. The three PIB fact-checks above show that such claims have been fake.',
    basis: 'Contributor search of PIB, All India Radio and Ministry pages on 2026-12-07. Absence of a result is not proof; a maintainer should re-check.',
  },
  {
    id: 'related-up-digishakti',
    kind: 'cross_reference',
    text: 'The Uttar Pradesh DigiShakti tablet and smartphone distribution for 2021-22 is already recorded in the #2461 student asset directory (id up-digishakti-tablet-smartphone-2021-22) and is not repeated here.',
    relatedRecordId: 'up-digishakti-tablet-smartphone-2021-22',
  },
  {
    id: 'related-adip-smartphones',
    kind: 'cross_reference',
    text: 'ADIP smartphones for persons with disabilities are listed in the #2439 asset-benefit directory (id adip-aids-and-appliances) and are not repeated here.',
    relatedRecordId: 'adip-aids-and-appliances',
  },
]);

/** Sources the issue asked about that could not be read, so nothing is stated about them. */
export const NOT_READ = Object.freeze([
  'West Bengal Chief Minister\'s Office scheme page and undertaking portal for Taruner Swapna (host unreachable): family income limit and application steps.',
  'Chhattisgarh Sanchar Kranti Yojana: no official page found.',
  'Punjab Smart Connect Scheme: only news reports found, no official page.',
  'Rajasthan official portal and myScheme page for the smartphone scheme: eligibility lists, camps and status.',
  'Gujarat Social Justice and Empowerment tablet scheme pages (host unreachable).',
]);

/**
 * @file issue2526GokulMissionAccessGuideData.js
 * @description Source-grounded records for the Rashtriya Gokul Mission (RGM) seen from the farmer's side: where to get breeding services,
 * what each one costs the farmer, how a person becomes a village AI technician (MAITRI), which States have breeding infrastructure
 * on record, and who monitors the programme (#2526).
 *
 * This is the access-and-cost companion to the benefits guide (#2506); it keeps its own small copy of the few shared facts it needs so it
 * stands alone. Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }, read on 2026-12-07 from the
 * official documents named in sourceUrl. `publishedOn: null` means no date is printed; `dateBasis` then says what the document does
 * print. `quote` is a short verbatim phrase machine-checked against the fetched text. Anything not read is absent, not guessed. All
 * records are `pending_review`.
 *
 * Reading notes (2026-12-07): the guideline was read through its dahd.gov.in `static/uploads` URL. DAHD scheme pages and the DAHD 2026-27
 * approval or extension notices could not be opened, and no State veterinary contact directory was read, so NO telephone number or
 * address is given anywhere in this file.
 */

import { BENEFIT_TYPES } from './issue2535HandloomHandicraftSupportData.js';

const VERIFIED = '2026-12-07';

const RGM_GUIDE = 'https://www.dahd.gov.in/static/uploads/2025/07/6b5e830df4595ed73dc9f287bf2d5221.pdf';
const RGM_BASIS = 'No publication date printed on the document. It carries the title "Operational Guidelines for Implementation of Revised Rashtriya Gokul Mission" and sits in a 2025/07 upload folder; it describes the 2021-22 to 2025-26 period.';
const LS_2579 = 'https://sansad.in/getFile/lsapps/loksabhaquestions/annex/188/AU2579_owNrz4.pdf';
const PIB_AUG_2025 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2157899';

const rgm = (value, locator, quote) => ({ value, sourceUrl: RGM_GUIDE, publishedOn: null, dateBasis: RGM_BASIS, locator, quote, lastVerifiedOn: VERIFIED });
const ls = (value, locator, quote) => ({
  value, sourceUrl: LS_2579, publishedOn: '2026-08-04', dateBasis: 'Printed: "ANSWERED ON 4TH AUGUST, 2026" (Lok Sabha Unstarred Question No. 2579).', locator, quote, lastVerifiedOn: VERIFIED,
});
const pib = (value, locator, quote) => ({
  value, sourceUrl: PIB_AUG_2025, publishedOn: '2025-08-19', dateBasis: 'Printed on the page: "Posted On: 19 AUG 2025 3:30PM by PIB Delhi" (release "Cattle Breed under Rashtriya Gokul Mission").', locator, quote, lastVerifiedOn: VERIFIED,
});

const CONTINUATION = ls(
  'A written Lok Sabha answer of 4 August 2026 says DAHD is implementing the Rashtriya Gokul Mission. It does not give a new approval period or revised guidelines for 2026-27.',
  'Answer to parts (a) and (b), first paragraph',
  'Department of Animal Husbandry and Dairying (DAHD), Government of India is implementing Rashtriya Gokul Mission (RGM)',
);
const PERIOD = { period: '2021-22 to 2025-26', periodEndsOn: '2026-03-31', continuation: CONTINUATION };
const NO_WINDOW = { selfRegistration: 'not_found', status: 'not_announced' };

export { BENEFIT_TYPES };

export const SAFETY_WARNINGS = Object.freeze([
  'Doorstep artificial insemination under the mission is described as free of cost in the guideline. Ask what is being charged and why before you pay anything, and do not pay anyone to "enrol" you.',
  'No official office asks for OTPs, passwords or bank PINs. Never share them.',
  'This service does not collect Aadhaar, bank details, OTPs or original documents. "Pashu Aadhaar" is the animal ear-tag ID, not a person\'s Aadhaar.',
  'A bank loan under the mission is repayable. The 3% interest subvention lowers the cost; it does not make the loan free.',
  'No telephone numbers are listed here because none were read from an official directory. Use the village notice board, the local veterinary hospital or the State Animal Husbandry Department.',
]);

/** Fixed list of services used for the cost and journey views. */
export const SERVICES = Object.freeze(['doorstep-ai', 'sex-sorted-semen', 'ivf-incentive', 'heifer-loan', 'maitri-training']);

export const ACCESS_RECORDS = [
  {
    id: 'rgm26-ai-access-points',
    name: 'RGM: where to get doorstep artificial insemination and how to check the semen used',
    scope: 'central',
    states: [],
    scheme: 'Rashtriya Gokul Mission, Nationwide Artificial Insemination Programme (NAIP), Annexure-VI',
    benefitType: 'service',
    assetTypes: ['access', 'ai-service'],
    administeringBody: 'Department of Animal Husbandry and Dairying (DAHD); State implementing agencies; District Coordination team; AI technicians and MAITRIs',
    geographicCoverage: 'Selected villages in 607 districts with low AI coverage; all villages in hilly States, the North-East and the listed UTs (see the benefits guide).',
    programme: PERIOD,
    application: {
      route: 'service_point',
      ...NO_WINDOW,
      note: 'There is no application form. The farmer finds the village AI technician (listed by the district team and shown on village boards) and asks for AI for an eligible female bovine. No phone number is given here.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      technicianList: rgm(
        'AI technicians are earmarked village by village by the District Coordination team and their names and mobile numbers are to be made public for farmers.',
        'Annexure-VI, 6.10',
        'their name and mobile number shall be made public for use of farmers',
      ),
      villageBoard: rgm(
        'A display board is to be placed in every selected village saying that eligible female cattle and buffalo are covered under NAIP through free AI service at the doorstep. Banners and posters show the technicians\' details.',
        'Annexure-VI, 6.14 and 6.15',
        'Display board should be placed in every selected village indicating',
      ),
      emptyStraw: rgm(
        'After AI the technician must give the farmer the empty semen straw, so the farmer can check the bull and semen details in the Sire Directory. Ask for it every time.',
        'Annexure-VI, 6.8 Sire Directory',
        'after performing A.I, the empty straw shall also be made available to the farmer',
      ),
      technicianRegistration: rgm(
        'Trained community resource persons / MAITRIs working with AI service providers are registered by the State Animal Husbandry Department.',
        'Annexure-VII, 5.4.1',
        'will be registered by the concerned State Animal Husbandry Department',
      ),
      farmersApp: rgm(
        'Farmers can see their animal data on the 1962 app (the "farmers app") and use services as they need.',
        'Section 12.5 Bharat Pashudhan',
        'Farmers can also see the data through 1962 app (farmers app)',
      ),
      progressTracking: pib(
        'AI progress is uploaded in real time on Bharat Pashudhan / NDLM, which the release says makes AI services transparent and lets farmers who benefit be tracked.',
        'Paragraph "Nationwide Artificial Insemination Programme"',
        'uploaded in real time on Bharat Pashudhan/NDLM',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the RGM operational guidelines and PIB 19 Aug 2025.' }],
  },
  {
    id: 'rgm26-what-farmers-pay',
    name: 'RGM: what a farmer pays for each breeding service, in plain terms',
    scope: 'central',
    states: [],
    scheme: 'Rashtriya Gokul Mission: NAIP, sex-sorted semen, IVF incentive, interest subvention',
    benefitType: 'subsidy',
    assetTypes: ['cost', 'ai-service', 'sex-sorted-semen', 'ivf-incentive', 'heifer-loan'],
    administeringBody: 'DAHD; State Livestock Development Boards, State milk federations and NDDB; lending banks for the loan',
    geographicCoverage: 'Central scheme; see the benefits guide for area limits.',
    programme: PERIOD,
    application: {
      route: 'service_point',
      ...NO_WINDOW,
      note: 'Costs are set by the guideline and the implementing agency. The rupee price per dose of sex-sorted semen and the amount a farmer pays were not read.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      doorstepFree: rgm(
        'Artificial insemination is delivered at the farmer\'s doorstep free of cost under the programme.',
        'Section 12.3.1 Artificial Insemination Programme / NAIP',
        'Under the programme AI services will be delivered at farmers\' doorstep free of cost.',
      ),
      technicianIncentive: rgm(
        'Private AI technicians and MAITRIs get an incentive from the scheme of Rs 50 per AI and Rs 100 per calf born, paid through PFMS by the State on data uploaded to Bharat Pashudhan. The guideline does not say the farmer pays this.',
        'Annexure-VI, 8.2',
        'Incentive will be made available to the private AI technician/MAITRIs @ 50/ per AI',
      ),
      maitriMayCharge: rgm(
        'A different annexure says trained MAITRIs, once placed as private AI technicians, are free to collect the cost of goods and services made available to farmers. This sits uneasily with "free AI" at the doorstep. If asked to pay, ask what the charge is for (for example semen of a chosen bull, or other goods) and whether the AI itself is covered by the programme.',
        'Annexure-VII, 6.3.2 Placement',
        'free to collect cost of goods and services made available to farmers',
      ),
      sexSortedSemen: pib(
        'For sex-sorted semen of indigenous breeds, the release says an incentive of up to 50% of the cost of the semen is made available to farmers on an assured-pregnancy basis. The guideline itself says assistance of up to 50% of the cost. "Up to" means the share can be lower; the price per dose was not read.',
        'Paragraph "Accelerated Breed Improvement Programme using sex sorted semen"',
        'incentive upto 50% of the cost of sex sorted semen on assured pregnancy is made available to farmers',
      ),
      ivfIncentive: pib(
        'For IVF under the Accelerated Breed Improvement Programme, an incentive of Rs 5,000 is provided for every assured pregnancy.',
        'Paragraph "Implementation of in-Vitro Fertilization (IVF) Technology"',
        'with an incentive of Rs. 5,000 provided for every assured pregnancy',
      ),
      loan: rgm(
        'A 3% interest subvention applies to a bank loan for buying high genetic merit IVF heifers, for up to 6 heifers per farmer. The loan is repayable.',
        'Section 3 Funding Pattern, item ii; Annexure-IX 5 Eligible entities',
        '3% interest subvention on loan taken by the farmer from milk unions/ financial',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the RGM operational guidelines and PIB 19 Aug 2025.' }],
  },
  {
    id: 'rgm26-maitri-training',
    name: 'RGM: becoming a village AI technician (MAITRI) with Rs 31,000 training and Rs 50,000 equipment support',
    scope: 'central',
    states: [],
    scheme: 'Rashtriya Gokul Mission, Induction of Community resource persons / MAITRIs (Annexure-VII)',
    benefitType: 'grant',
    assetTypes: ['maitri-training', 'training'],
    administeringBody: 'DAHD; State Animal Husbandry Departments; accredited AI training institutes; district committee led by the District Veterinary Officer selects candidates',
    geographicCoverage: 'Central scheme; the guideline proposes 14,600 MAITRI centres in 2025-26.',
    programme: PERIOD,
    application: {
      route: 'agency_mediated',
      ...NO_WINDOW,
      note: 'Candidates are selected by a district committee under the District Veterinary Officer, with Gram Panchayat involvement. No online application or open window was read; ask the District Veterinary Officer. Note: the MAITRI ID card in the guideline carries an Aadhaar number field; this service does not collect it.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      support: pib(
        'Assistance of Rs 31,000 is available for training and Rs 50,000 for equipment under the scheme.',
        'Paragraph "Multi-Purpose Artificial Insemination Technicians in Rural India (MAITRI\'s)"',
        'assistance of Rs 31000 is made available for training and Rs 50,000 is made available for equipment',
      ),
      selection: rgm(
        'A committee set up by the District Veterinary Officer selects candidates. Preference goes to local educated unemployed rural youth, especially from families of dairy farmers registered with co-operative societies, and migrant workers returning home. Only candidates interested in working as MAITRIs are selected.',
        'Annexure-VII, 5.3 Mobilization of Candidates',
        'A committee shall be constituted by District Veterinary officer of the concerned state',
      ),
      preference: rgm(
        'The preference rule covers local educated unemployed rural youth from dairy farmer families registered under co-operative societies.',
        'Annexure-VII, 5.3 Mobilization of Candidates',
        'educated unemployed rural youth especially of dairy farmers registered under co-op societies',
      ),
      training: rgm(
        'Training is 3 months (1 month classroom and 2 months practical) at an accredited training institute, with a certificate and registration number issued afterwards.',
        'Annexure-VII, 5.2.1 Duration of Training',
        'for duration of 3 months',
      ),
      tasks: rgm(
        'A MAITRI is a multipurpose worker who does AI, veterinary first aid, vaccination, ration balancing, milk recording and data entry, and acts as an agent for livestock insurance.',
        'Annexure-VII, 5.2.2',
        'agent for livestock insurance',
      ),
      reach: pib(
        '38,736 MAITRIs had been trained and equipped as of the 19 August 2025 release.',
        'Paragraph "Multi-Purpose Artificial Insemination Technicians in Rural India (MAITRI\'s)"',
        '38,736 MAITRIs have been trained and equipped',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the RGM operational guidelines and PIB 19 Aug 2025.' }],
  },
  {
    id: 'rgm26-state-tamil-nadu',
    name: 'RGM in Tamil Nadu: IVF labs at Hosur and Namakkal, semen stations strengthened',
    scope: 'state',
    states: ['Tamil Nadu'],
    scheme: 'Rashtriya Gokul Mission, State infrastructure on record',
    benefitType: 'service',
    assetTypes: ['access', 'infrastructure-location'],
    administeringBody: 'DAHD with the Tamil Nadu implementing agency',
    geographicCoverage: 'Tamil Nadu.',
    programme: PERIOD,
    application: { route: 'service_point', ...NO_WINDOW, note: 'Ask the Tamil Nadu Animal Husbandry Department how a farmer reaches these services. No contact was read.' },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      ivfLabs: pib(
        'Two IVF laboratories have been established in Tamil Nadu, at Hosur and Namakkal.',
        'Paragraph "As no proposal was received from the State of Tamil Nadu"',
        'a total of 2 IVF labs has been established in Tamil Nadu at Hosur and Namakkal',
      ),
      semenStations: pib(
        'Funds have been released to the State for strengthening four semen stations.',
        'Paragraph "As no proposal was received from the State of Tamil Nadu"',
        'funds have been released to the State for strengthening of 4 semen stations',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from PIB 19 Aug 2025.' }],
  },
  {
    id: 'rgm26-state-maharashtra',
    name: 'RGM in Maharashtra: semen stations, IVF labs and a heifer rearing centre',
    scope: 'state',
    states: ['Maharashtra'],
    scheme: 'Rashtriya Gokul Mission, State infrastructure on record',
    benefitType: 'service',
    assetTypes: ['access', 'infrastructure-location'],
    administeringBody: 'DAHD with the Maharashtra implementing agency',
    geographicCoverage: 'Maharashtra.',
    programme: PERIOD,
    application: { route: 'service_point', ...NO_WINDOW, note: 'Ask the Maharashtra Animal Husbandry Department how a farmer reaches these services. No contact was read.' },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      semenStations: ls(
        'Four semen stations are sanctioned in Maharashtra: Rahuri, Nagpur, Aurangabad and Pune.',
        'Answer, Rashtriya Gokul Mission (v)',
        '4 semen stations in',
      ),
      ivfLabs: ls(
        'Three IVF laboratories have been assisted in Maharashtra.',
        'Answer, Rashtriya Gokul Mission (ii)',
        '3 labs in Maharashtra and 2 in Bihar State',
      ),
      heiferCentre: ls(
        'A heifer rearing centre at Kolhapur with capacity for 500 heifers is sanctioned.',
        'Answer, Rashtriya Gokul Mission (vi)',
        'one at Kolhapur with capacity of 500 Heifers in Maharashtra',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the Lok Sabha answer of 4 Aug 2026.' }],
  },
  {
    id: 'rgm26-state-bihar',
    name: 'RGM in Bihar: Purnea semen station, two IVF labs and heifer rearing centres at Munger and Dumroan',
    scope: 'state',
    states: ['Bihar'],
    scheme: 'Rashtriya Gokul Mission, State infrastructure on record',
    benefitType: 'service',
    assetTypes: ['access', 'infrastructure-location'],
    administeringBody: 'DAHD with the Bihar implementing agency',
    geographicCoverage: 'Bihar.',
    programme: PERIOD,
    application: { route: 'service_point', ...NO_WINDOW, note: 'Ask the Bihar Animal Husbandry Department how a farmer reaches these services. No contact was read.' },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      semenStation: ls(
        'One semen station in Bihar is sanctioned, at Purnea.',
        'Answer, Rashtriya Gokul Mission (v)',
        'one in Bihar (Purnea)',
      ),
      ivfLabs: ls(
        'Two IVF laboratories have been assisted in Bihar.',
        'Answer, Rashtriya Gokul Mission (ii)',
        '3 labs in Maharashtra and 2 in Bihar State',
      ),
      heiferCentres: ls(
        'Heifer rearing centres are sanctioned at Munger and Dumroan in Bihar.',
        'Answer, Rashtriya Gokul Mission (vi)',
        'Munger and',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the Lok Sabha answer of 4 Aug 2026.' }],
  },
  {
    id: 'rgm26-sex-sorted-semen-stations',
    name: 'RGM: where indigenous sex-sorted semen is produced (five government semen stations)',
    scope: 'state',
    states: ['Gujarat', 'Madhya Pradesh', 'Tamil Nadu', 'Uttarakhand', 'Uttar Pradesh'],
    scheme: 'Rashtriya Gokul Mission, sex-sorted semen production',
    benefitType: 'service',
    assetTypes: ['access', 'infrastructure-location', 'sex-sorted-semen'],
    administeringBody: 'DAHD; the five government semen stations',
    geographicCoverage: 'Production sites in Gujarat, Madhya Pradesh, Tamil Nadu, Uttarakhand and Uttar Pradesh. Semen is used in AI across States.',
    programme: PERIOD,
    application: { route: 'service_point', ...NO_WINDOW, note: 'A farmer does not buy from these stations. The farmer asks the AI technician of the implementing agency.' },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      stations: pib(
        'Facilities under RGM have produced sex-sorted semen of indigenous cattle breeds at five government semen stations in Gujarat, Madhya Pradesh, Tamil Nadu, Uttarakhand and Uttar Pradesh. Three private semen stations also make sex-sorted semen.',
        'Paragraph "Sex Sorted Semen"',
        'five government semen stations in Gujarat, Madhya Pradesh, Tamil Nadu, Uttarakhand, and Uttar Pradesh',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from PIB 19 Aug 2025.' }],
  },
  {
    id: 'rgm26-monitoring-and-contacts',
    name: 'RGM: who monitors the programme, status tracking, and where veterinary contacts come from',
    scope: 'central',
    states: [],
    scheme: 'Rashtriya Gokul Mission, monitoring arrangements (Annexure-VI, section 7)',
    benefitType: 'service',
    assetTypes: ['grievance', 'status', 'contacts'],
    administeringBody: 'District Monitoring Committee under the Collector; State Monitoring Committee under the Principal Secretary; DAHD',
    geographicCoverage: 'Central scheme; District and State committees exist in each State.',
    programme: PERIOD,
    application: {
      route: 'service_point',
      ...NO_WINDOW,
      note: 'The guideline names committees but gives no grievance phone number or web form. No State veterinary contact directory was read; none is listed here. Use the village technician list, the local veterinary hospital or the District Animal Husbandry Officer.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      district: rgm(
        'At district level the programme is monitored by a District Monitoring Committee headed by the Collector or District Magistrate, with the District Animal Husbandry Officer as member secretary, which holds weekly reviews.',
        'Annexure-VI, 7.1.1',
        'District Monitoring committee headed by Collector/District Magistrate',
      ),
      state: rgm(
        'The State Animal Husbandry Department sets up a State Monitoring Committee headed by the Principal Secretary and names a nodal officer for coordination with the Centre.',
        'Annexure-VI, 7.1.2',
        'State Animal Husbandry Department shall constitute a State Monitoring',
      ),
      disha: rgm(
        'The AI programme is also included under the District Development Coordination and Monitoring Committee (DISHA).',
        'Annexure-VI, 3',
        'the scheme shall also be included under District Development Coordination and Monitoring Committee (DISHA)',
      ),
      technicianDetails: rgm(
        'The details of AI technicians in the programme are to be given to the District Animal Husbandry Officer and the local veterinary hospital, which is where a farmer can ask for them.',
        'Annexure on Promotion of Sex Sorted Semen, 3.8',
        'Details of AI technicians engaged in implementation of the programme shall be made',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the RGM operational guidelines.' }],
  },
];

/** Programme-level facts that apply to every record above. Read on 2026-12-07. */
export const PROGRAMME_NOTES = Object.freeze([
  rgm(
    'The guideline says the revised mission runs from 2021-2022 to 2025-26. That approved period has ended. The only 2026 statement read says RGM is being implemented; the DAHD approval or extension for 2026-27 was not opened.',
    'Section 3 Duration of the Project',
    '2021-2022 to 2025-26 on the funding pattern as stated above',
  ),
]);

export const STATES_AND_UTS = Object.freeze([
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir',
  'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram',
  'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh',
  'Uttarakhand', 'West Bengal',
]);

export const NOT_READ = Object.freeze([
  'Any State veterinary contact directory: no telephone number or address is given. Contacts are not invented.',
  'The DAHD administrative approval or temporary-extension notices for 2026-27, so the approval period after 2025-26 is unconfirmed from a DAHD document.',
  'The price of a sex-sorted semen dose and the rupee amount a farmer pays; conditions for the Rs 5,000 IVF incentive.',
  'A grievance phone number or web form for the programme; only the monitoring committees are named.',
  'State infrastructure for States other than those with a record here; absence of a record does not mean absence of infrastructure.',
]);

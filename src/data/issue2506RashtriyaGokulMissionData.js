/**
 * @file issue2506RashtriyaGokulMissionData.js
 * @description Source-grounded records for the Rashtriya Gokul Mission (RGM): what a dairy farmer can receive (services, an incentive,
 * a subsidised-interest loan) and, kept separate, what only institutions receive (semen stations, heifer rearing centres) (#2506).
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from the
 * official documents named in sourceUrl. `publishedOn: null` means no date is printed; `dateBasis` then says what the document does
 * print. `quote` is a short verbatim phrase machine-checked against the fetched text. Anything not read is absent, not guessed. All
 * records are `pending_review`.
 *
 * Reading notes (2026-12-07): the guideline PDF was read through its dahd.gov.in `static/uploads` URL. The DAHD scheme pages and the
 * DAHD administrative approval / temporary extension memoranda for 2026-27 could not be opened (script-rendered pages, older file
 * paths returned errors), so the exact approval period after 2025-26 is NOT known from a primary DAHD document. The only 2026
 * statement read is a Lok Sabha answer of 4 August 2026.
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

const pib2025 = (value, locator, quote) => ({
  value, sourceUrl: PIB_AUG_2025, publishedOn: '2025-08-19', dateBasis: 'Printed on the page: "Posted On: 19 AUG 2025 3:30PM by PIB Delhi" (release "Cattle Breed under Rashtriya Gokul Mission").', locator, quote, lastVerifiedOn: VERIFIED,
});

/** The one official statement read about 2026. It says RGM is being implemented; it does not give a new approval period. */
const CONTINUATION = ls(
  'A written Lok Sabha answer of 4 August 2026 says DAHD is implementing the Rashtriya Gokul Mission. It does not give a new approval period or revised guidelines for 2026-27.',
  'Answer to parts (a) and (b), first paragraph',
  'Department of Animal Husbandry and Dairying (DAHD), Government of India is implementing Rashtriya Gokul Mission (RGM)',
);
const PERIOD = { period: '2021-22 to 2025-26', periodEndsOn: '2026-03-31', continuation: CONTINUATION };

export { BENEFIT_TYPES };

export const SAFETY_WARNINGS = Object.freeze([
  'Artificial insemination under the mission is free of cost at the doorstep per the guideline. Do not pay anyone to "enrol" you.',
  'No official office asks for OTPs, passwords or bank PINs. Never share them.',
  'This service does not collect Aadhaar, bank details, OTPs or original documents. "Pashu Aadhaar" in the guideline is the animal ear-tag ID, not a person\'s Aadhaar.',
  'A bank loan under the mission is repayable. The 3% interest subvention lowers the cost; it does not make the loan free.',
  'Semen stations and heifer rearing centres are institution projects. An individual farmer does not apply for them.',
]);

/** Who the benefit is for. This is the split the issue asks for: farmer-facing services versus infrastructure grants. */
export const AUDIENCES = Object.freeze({ farmer: 'farmer', institution: 'institution' });

export const RGM_RECORDS = [
  {
    id: 'rgm-naip-doorstep-ai',
    name: 'RGM: free doorstep artificial insemination (Nationwide AI Programme)',
    audience: 'farmer',
    scheme: 'Rashtriya Gokul Mission, Nationwide Artificial Insemination Programme (NAIP)',
    benefitType: 'service',
    assetTypes: ['ai-service'],
    administeringBody: 'Department of Animal Husbandry and Dairying (DAHD), Ministry of Fisheries, Animal Husbandry and Dairying; delivered by State Livestock Development Boards, milk federations and NDDB',
    geographicCoverage: 'Annexure VI: 607 identified districts with less than 50% AI coverage; all villages and districts in the hilly States, the North-East and the listed UTs.',
    programme: PERIOD,
    application: {
      route: 'service_point',
      selfRegistration: 'not_found',
      status: 'not_announced',
      note: 'No registration is needed to ask. The farmer asks the local AI technician, MAITRI or veterinary dispensary; the animal is then identified with a Pashu Aadhaar ear tag. No application window applies.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      cost: rgm(
        'Artificial insemination is delivered at the farmer\'s doorstep free of cost.',
        'Section 12.3.1 Artificial Insemination Programme / NAIP',
        'Under the programme AI services will be delivered at farmers\' doorstep free of cost.',
      ),
      area: rgm(
        'The component runs in 607 identified districts with less than 50% AI coverage. The list of districts was not read, so ask the local veterinary office whether your district is covered.',
        'Annexure-VI, 2.1 Area of Operation and Duration of Project',
        'implemented in 607 identified districts having less than 50%',
      ),
      hillyStates: rgm(
        'In the hilly States, the North-Eastern States and the listed Union Territories, the programme extends to all villages and all districts.',
        'Annexure-VI, 2.4',
        'the programme will be extended to all villages and to all districts',
      ),
      identification: rgm(
        'Every animal covered must be identified with a Pashu Aadhaar (an animal ear-tag ID).',
        'Section 12.3.1',
        'it is mandatory that all animals covered under the programme will be identified using Pashu Aadhaar',
      ),
      whoDelivers: rgm(
        'Services are delivered by community resource persons / MAITRIs, government AI technicians, or private and NGO technicians.',
        'Section 12.3.1',
        'Community resource person/ MAITRIs/ Government AI technicians/ private/ NGO at farmers\' doorstep',
      ),
      funding: rgm(
        'All components are on a 100% grant-in-aid basis, except sex-sorted semen assistance, the interest subvention and the heifer rearing centre assistance.',
        'Section 3 Funding Pattern',
        'All the components of Scheme will be implemented on 100% grant-in-aid basis except the',
      ),
      serviceAccess: rgm(
        'Farmers can see their animal data on the 1962 app (the "farmers app") and use services as they need.',
        'Section 12.5 Bharat Pashudhan',
        'Farmers can also see the data through 1962 app (farmers app)',
      ),
      reach: ls(
        'Reported progress over five years: 17.27 crore inseminations on 10.51 crore animals; 5.98 crore farmers benefitted under NAIP.',
        'Answer, Rashtriya Gokul Mission (i)',
        '5.98 crore farmers benefitted across the country under NAIP programme',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the RGM operational guidelines and the Lok Sabha answer of 4 Aug 2026.' }],
  },
  {
    id: 'rgm-sex-sorted-semen',
    name: 'RGM: sex-sorted semen for farmers (assistance up to 50% of the semen cost)',
    audience: 'farmer',
    scheme: 'Rashtriya Gokul Mission, Promotion of Sex Sorted Semen',
    benefitType: 'subsidy',
    assetTypes: ['sex-sorted-semen', 'ai-service'],
    administeringBody: 'DAHD; implemented by State Livestock Development Boards, State Animal Husbandry Departments, State Milk Federations and NDDB; NDDB monitors',
    geographicCoverage: 'All States and UTs, per Annexure on Promotion of Sex Sorted Semen, 4.1.',
    programme: PERIOD,
    application: {
      route: 'service_point',
      selfRegistration: 'not_found',
      status: 'not_announced',
      note: 'The farmer asks a registered AI technician working with the implementing agency. No online application was read. The price per dose and the farmer\'s rupee share are not stated in the guideline.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      assistance: rgm(
        'Assistance of up to 50% of the cost of sex-sorted semen is available to participating farmers. "Up to" means the share can be lower; the guideline read does not state the price per dose or the farmer\'s rupee amount.',
        'Section 3 Funding Pattern, item i',
        'assistance upto 50% of the cost of sex sorted semen will be made available to participating farmers',
      ),
      assuredPregnancyBasis: pib2025(
        'A PIB release of 19 August 2025 describes the incentive as up to 50% of the cost of sex-sorted semen of indigenous breeds "on assured pregnancy". So the assistance may depend on a confirmed pregnancy, not on buying a dose; the exact rule was not read in the guideline. Ask the implementing agency.',
        'Paragraph "Accelerated Breed Improvement Programme using sex sorted semen"',
        'incentive upto 50% of the cost of sex sorted semen on assured pregnancy is made available to farmers',
      ),
      whoMayJoin: rgm(
        'The scheme is open to all farmers who want to take up AI with sex-sorted semen.',
        'Annexure on Promotion of Sex Sorted Semen, 3.13 Selection of Beneficiaries',
        'Scheme will be available to all the farmers interested in taking up AI with sex sorted semen.',
      ),
      whichAnimals: rgm(
        'Heifers and normal cyclic cows in their first to third lactation may be selected. Animals above the third lactation may not be covered because conception rates are low.',
        'Annexure on Promotion of Sex Sorted Semen, 3.14',
        'lactation may not be covered under the programme',
      ),
      delivery: rgm(
        'The AI technician delivers the service at the farmer\'s doorstep.',
        'Annexure on Promotion of Sex Sorted Semen, 4.2',
        'AI technician shall deliver Artificial insemination service at the farmer\'s doorstep',
      ),
      outcomeRule: rgm(
        'The female to male calf ratio must not be below 90:10. If too many male calves are born the implementing agency stops buying semen from that facility; this is a rule for agencies, not a promise to farmers that a female calf will be born.',
        'Annexure on Promotion of Sex Sorted Semen, 4.3',
        'In any case female to male calves\' ratio shall not be less than 90:10.',
      ),
      funds: rgm(
        'Funds go directly to the implementing agencies, not to farmers.',
        'Annexure on Promotion of Sex Sorted Semen, 5.1',
        'Funds will be released directly to implementing agencies.',
      ),
      reach: ls(
        'Reported progress: 1.41 crore sex-sorted semen doses produced; 9.71 lakh inseminations done with them and 7.82 lakh farmers benefitted.',
        'Answer, Rashtriya Gokul Mission (iv)',
        '9.71 lakh Artificial Insemination have been performed using sex sorted semen',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the RGM operational guidelines and the Lok Sabha answer of 4 Aug 2026.' }],
  },
  {
    id: 'rgm-ivf-pregnancy-incentive',
    name: 'RGM: incentive of Rs 5000 per assured pregnancy through IVF (Accelerated Breed Improvement)',
    audience: 'farmer',
    scheme: 'Rashtriya Gokul Mission, Accelerated Breed Improvement Programme using IVF technology',
    benefitType: 'grant',
    assetTypes: ['ivf'],
    administeringBody: 'DAHD; implemented through IVF laboratories and implementing agencies',
    geographicCoverage: 'Not stated in the answer read. Ask the State Animal Husbandry Department which districts have an IVF service point.',
    programme: PERIOD,
    application: {
      route: 'service_point',
      selfRegistration: 'not_found',
      status: 'not_announced',
      note: 'The conditions, the form of payment and any application step for the IVF incentive were not read in the guideline. This record rests on the Lok Sabha answer only.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      incentive: ls(
        'An incentive of Rs 5000 per assured pregnancy is made available to farmers under the IVF accelerated breed improvement component.',
        'Answer, Rashtriya Gokul Mission (iii)',
        'Incentive at rate Rs 5000/- assured pregnancy is made available to farmers under the component',
      ),
      reach: ls(
        'Reported progress: 7959 embryos transferred, 1666 pregnancies established and 1223 calves born, including 1142 females.',
        'Answer, Rashtriya Gokul Mission (iii)',
        '7959 embryos transferred, 1666 pregnancies established and 1223 calves born',
      ),
      labs: ls(
        'Assistance has been given for 24 IVF laboratories; 29283 viable embryos produced and 2748 calves born from them.',
        'Answer, Rashtriya Gokul Mission (ii)',
        'Assistance have been provided for establishment of 24 IVF laboratories',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the Lok Sabha answer of 4 Aug 2026.' }],
  },
  {
    id: 'rgm-interest-subvention-ivf-heifers',
    name: 'RGM: 3% interest subvention on a bank loan to buy high genetic merit IVF heifers (repayable loan)',
    audience: 'farmer',
    scheme: 'Rashtriya Gokul Mission, Interest Subvention on Induction of Dairy Animals (Annexure-IX)',
    benefitType: 'loan',
    assetTypes: ['loan', 'heifer'],
    administeringBody: 'DAHD, through SIDBI / NABARD and lending banks, milk unions and financial institutions',
    geographicCoverage: 'All States and UTs, per Annexure-IX para 2.',
    programme: PERIOD,
    application: {
      route: 'bank_mediated',
      selfRegistration: 'not_found',
      status: 'not_announced',
      note: 'The farmer applies for the loan at a milk union, bank or financial institution. DAHD pays the 3% subvention to the lender. No DAHD application window or portal link was read.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      benefit: rgm(
        'A 3% interest subvention applies to a loan taken from milk unions, banks or financial institutions to buy high genetic merit IVF-born heifers. The loan is repayable.',
        'Section 3 Funding Pattern, item ii; Annexure-IX 6.1',
        '3% interest subvention on loan taken by the farmer from milk unions/ financial',
      ),
      eligibility: rgm(
        'All farmers engaged in or interested in dairying are eligible, for up to 6 heifers per farmer.',
        'Annexure-IX, 5 Eligible entities (i)',
        'are eligible for obtaining support upto 6 heifers/ farmer',
      ),
      whichAnimals: rgm(
        'The subvention is only for animals produced by IVF at heifer rearing centres or breed multiplication farms.',
        'Annexure-IX, 1.2',
        'Interest subvention will be made available on animals produced using IVF technology',
      ),
      lendingRate: rgm(
        'The lender\'s interest rate should not exceed 200 basis points over the External Benchmark Based Lending Rate. The actual rate is fixed by the lender.',
        'Annexure-IX, 6.2',
        'should not exceed at 200 basis points',
      ),
      repayment: rgm(
        'Maximum repayment period is 5 years including a 2-year moratorium on principal. The bank may shorten it.',
        'Annexure-IX, 6.5',
        'Maximum repayment Period: 5 years inclusive of moratorium of 2 years on principal',
      ),
      defaulter: rgm(
        'A borrower who defaults on repayment in a year does not get the subvention.',
        'Annexure-IX, 6.4',
        'will not be able to get the interest subvention, if the beneficiary is defaulter',
      ),
      drawdown: rgm(
        'A beneficiary is treated as not eligible if no drawal is made within six months of the bank sanction.',
        'Annexure-IX, 6.8',
        'no drawls is made by the beneficiary within six months from the date of sanction',
      ),
      recall: rgm(
        'DAHD may recall the subvention with interest at 10% a year if elite animals are not bought within a year, if the farmer stops rearing them, or if facts were concealed. The text prints the rearing period as "seven (5) years", which is inconsistent, so confirm the period with the lender.',
        'Annexure-IX, 6.10',
        'stops rearing of elite animals within',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from RGM Annexure-IX.' }],
  },
  {
    id: 'rgm-heifer-rearing-centres',
    name: 'RGM: heifer rearing centres (infrastructure grant to agencies, not to farmers)',
    audience: 'institution',
    scheme: 'Rashtriya Gokul Mission, Establishment of Heifer Rearing Centres (Annexure-VIII)',
    benefitType: 'grant',
    assetTypes: ['infrastructure'],
    administeringBody: 'DAHD; centres run by Milk Unions, State Livestock Development Boards, State Animal Husbandry Departments or NDDB',
    geographicCoverage: 'Central scheme; 28 centres sanctioned across the country as of the 4 Aug 2026 answer.',
    programme: PERIOD,
    application: {
      route: 'agency_mediated',
      selfRegistration: 'not_found',
      status: 'not_announced',
      note: 'Implementing agencies send one comprehensive proposal to DAHD through the State Government. An individual farmer does not apply. Farmers benefit by buying heifers, possibly with the interest-subvention loan.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      who: rgm(
        'Heifer rearing centres are set up through Milk Unions, State Livestock Development Boards, State Animal Husbandry Departments or NDDB.',
        'Section 12.7.1',
        'Heifer rearing centres will be established through the Milk Unions / State Livestock',
      ),
      assistance: rgm(
        'One-time assistance of 35% of the capital cost for the housing facility and heifer induction, paid to the implementing agency.',
        'Section 12.7.2',
        'one-time assistance of 35% of the capital cost for establishment',
      ),
      proposals: rgm(
        'Agencies make a single comprehensive proposal; the State implementing agency submits it to DAHD through the State Government.',
        'Section 13.1 Project Preparation and Submission of Proposal',
        'State Implementing Agency will submit proposal to DAHD through State Government.',
      ),
      sanctioned: ls(
        'As of the answer, 28 heifer rearing centres had been sanctioned in the country.',
        'Answer, Rashtriya Gokul Mission (vi)',
        '28 heifer rearing centers have been sanctioned in the country',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the RGM guidelines and the Lok Sabha answer of 4 Aug 2026.' }],
  },
  {
    id: 'rgm-semen-stations-implementation',
    name: 'RGM: semen stations and breeding infrastructure (central sector, institutions only)',
    audience: 'institution',
    scheme: 'Rashtriya Gokul Mission, support to semen stations and implementation structure',
    benefitType: 'grant',
    assetTypes: ['infrastructure'],
    administeringBody: 'DAHD; State Livestock Development Boards and NDDB act as implementing agencies',
    geographicCoverage: 'Central sector scheme throughout the country.',
    programme: PERIOD,
    application: {
      route: 'agency_mediated',
      selfRegistration: 'not_found',
      status: 'not_announced',
      note: 'Projects are proposed by State agencies and NDDB. Individual farmers do not apply.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      structure: rgm(
        'RGM is a Central Sector Scheme run through State Livestock Development Boards and NDDB.',
        'Section 6.1',
        'will be implemented as a Central Sector',
      ),
      area: rgm(
        'The revised mission is implemented throughout the country.',
        'Section 4.1 Area',
        'Revised Rashtriya Gokul Mission will be implemented throughout the country.',
      ),
      stations: ls(
        'As of the answer, 48 semen stations had been sanctioned, including 4 in Maharashtra and one in Bihar.',
        'Answer, Rashtriya Gokul Mission (v)',
        '48 semen stations have been sanctioned including 4 semen stations in Maharashtra',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the RGM guidelines and the Lok Sabha answer of 4 Aug 2026.' }],
  },
];

/** Programme-level facts that apply to every record above. Read on 2026-12-07. */
export const PROGRAMME_NOTES = Object.freeze([
  rgm(
    'The guideline says the revised mission runs from 2021-2022 to 2025-26. That approved period has ended. The only 2026 statement read says RGM is being implemented; the DAHD approval or extension for 2026-27 was not opened.',
    'Section 3 Duration of the Project',
    '2021-2022 to 2025-26 on the funding pattern as stated above',
  ),
  rgm(
    'The Cabinet approved the revised mission in March 2025 with an extra Rs 1000 crore, a total outlay of Rs 3400 crore for 2021-22 to 2025-26.',
    'Section 1, para 1.2',
    'total outlay of 3400 crores during 15th Finance',
  ),
]);

export const NOT_READ = Object.freeze([
  'The DAHD administrative approval or temporary-extension notices for 2026-27 (could not be opened), so the approval period after 2025-26 is unconfirmed from a DAHD document.',
  'The list of the 607 districts and any State-wise veterinary contact directory. No State veterinary contact numbers are given; use the State Animal Husbandry Department or the 1962 app.',
  'The price of a sex-sorted semen dose and the rupee amount a farmer pays.',
  'Conditions and application steps for the Rs 5000 IVF incentive (only the Lok Sabha answer was read).',
]);

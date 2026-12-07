/**
 * @file issue2565FodderChaffCutterData.js
 * @description Source-grounded records on central and state support for fodder seed, fodder processing (chaff cutters, silage, hay and
 * fodder blocks), fodder land development and fodder storage for livestock keepers, SHGs and FPOs (#2565).
 *
 * What the research found, in short. The central fodder support sits in the National Livestock Mission (NLM) Sub-Mission on Feed and
 * Fodder Development, run by the Department of Animal Husbandry and Dairying (DAHD). Its machinery support is an ENTREPRENEUR scheme:
 * 50% capital subsidy up to Rs 50 lakh through a bank loan, for silage, hay and fodder-block units, with a heavy-duty chaff cutter as one
 * item. No stand-alone household chaff-cutter subsidy was found in the January 2025 NLM guidelines. Individual farmers' chaff cutters
 * appear in the Sub-Mission on Agricultural Mechanization (SMAM, Department of Agriculture and Farmers Welfare) machine list, with rates
 * that depend on the farmer category. The Rashtriya Gokul Mission has fodder only inside institutions (heifer rearing centres, semen
 * stations); see the separate Gokul Mission work (#2506, #2526) for its farmer services, referred to here as text only.
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }, read on 2026-12-07 from the official page
 * named in sourceUrl. `publishedOn: null` means no day is printed; `dateBasis` then says what the document does print. `quote` is a short
 * verbatim phrase machine-checked against the fetched text. Anything not read is absent, not guessed. All records are `pending_review`.
 *
 * Reading notes (2026-12-07): the DAHD "static/uploads" PDFs open with curl; the older "sites/default/files" links and the
 * myscheme.gov.in SMAM page did not. The 2020 NLM amendment for chaff cutters (Rs 20,000 per unit) and the DAHD Feed and Fodder
 * Entrepreneurship scheme leaflet could not be fetched, so they are not used. The SMAM machine table (Annexure-I) is a two-column
 * PDF table whose per-machine rupee caps could not be read reliably, so no per-machine cap is stated.
 */

import { BENEFIT_TYPES } from './issue2535HandloomHandicraftSupportData.js';

const VERIFIED = '2026-12-07';

const NLM_GL = 'https://www.dahd.gov.in/static/uploads/2026/04/646d8392917491a43e1ce4686613d661.pdf';
const RGM_GL = 'https://www.dahd.gov.in/static/uploads/2025/07/6b5e830df4595ed73dc9f287bf2d5221.pdf';
const LS_2579 = 'https://sansad.in/getFile/lsapps/loksabhaquestions/annex/188/AU2579_owNrz4.pdf';
const NLM_OM = 'https://nlm.udyamimitra.in/Default/ViewFile/?id=OMforclearingPendingcases.pdf&path=MiscFiles';
const NLM_HOME = 'https://nlm.udyamimitra.in/';
const NLM_STEPS = 'https://nlm.udyamimitra.in/Home/PreApplication';
const SMAM_GL = 'https://farmech.dac.gov.in/Content/New_Folder/Revised_SMAM_Guidelines_%282025%29_With_Covering.pdf';
const SMAM_PIB = 'https://static.pib.gov.in/WriteReadData/specificdocs/documents/2026/jul/doc202679916301.pdf';
const OD_CHAFF = 'https://fard.odisha.gov.in/sites/default/files/2023-03/5.%20Support%20To%20Farmers%20For%20Supply%20Of%20Motorized%20Chaff%20Cutter%20%281%29.pdf';
const OD_SILAGE = 'https://fard.odisha.gov.in/sites/default/files/2023-03/4.%20Support%20To%20Farmers%20For%20Establishment%20Of%20Silage%20Making%20Unit.pdf';
const OD_SEASONAL = 'https://fard.odisha.gov.in/sites/default/files/2023-03/10.%20Support%20to%20Farmers%20for%20Seasonal%20Fodder%20Cultivation.pdf';
const OD_PERENNIAL = 'https://fard.odisha.gov.in/sites/default/files/2023-03/9.%20Support%20to%20Farmers%20for%20Perennial%20Fodder%20Cultivation.pdf';

const NLM_GL_BASIS = 'No day printed. The cover reads "JANAUARY 2025" (sic) under "COMPREHENSIVE OPERATIONAL GUIDELINES FOR NATIONAL LIVESTOCK MISSION".';
const nlmGl = (value, locator, quote) => ({ value, sourceUrl: NLM_GL, publishedOn: null, dateBasis: NLM_GL_BASIS, locator, quote, lastVerifiedOn: VERIFIED });
const rgmGl = (value, locator, quote) => ({
  value, sourceUrl: RGM_GL, publishedOn: null,
  dateBasis: 'No date printed. Title reads "OPERATIONAL GUIDELINES FOR IMPLEMENTATION OF REVISED RASHTRIYA GOKUL MISSION".', locator, quote, lastVerifiedOn: VERIFIED,
});
const ls2579 = (value, locator, quote) => ({
  value, sourceUrl: LS_2579, publishedOn: '2026-08-04', dateBasis: 'Printed on the document: "ANSWERED ON 4TH AUGUST, 2026" (Lok Sabha Unstarred Question No 2579).', locator, quote, lastVerifiedOn: VERIFIED,
});
const nlmOm = (value, locator, quote) => ({
  value, sourceUrl: NLM_OM, publishedOn: '2026-04-15', dateBasis: 'Printed on the document: "Dated, 15th April, 2026" (DAHD Office Memorandum on NLM portal timelines).', locator, quote, lastVerifiedOn: VERIFIED,
});
const portal = (url) => (value, locator, quote) => ({
  value, sourceUrl: url, publishedOn: null,
  dateBasis: 'The page prints no publication date. It was fetched on 2026-12-07 and its notice refers to FY 2022-23 to FY 2025-26 and a 31.12.2026 deadline.', locator, quote, lastVerifiedOn: VERIFIED,
});
const nlmHome = portal(NLM_HOME);
const nlmSteps = portal(NLM_STEPS);
const smamGl = (value, locator, quote) => ({
  value, sourceUrl: SMAM_GL, publishedOn: null,
  dateBasis: 'No day printed. The title page reads "OPERATIONAL GUIDELINES -2025" (Department of Agriculture & Farmers Welfare); a PIB backgrounder of 9 July 2026 cites it as "Revised SMAM Guidelines (2025)".', locator, quote, lastVerifiedOn: VERIFIED,
});
const smamPib = (value, locator, quote) => ({
  value, sourceUrl: SMAM_PIB, publishedOn: '2026-07-09', dateBasis: 'Printed on the document: "09 July, 2026" (PIB backgrounder, Sub-Mission on Agricultural Mechanization).', locator, quote, lastVerifiedOn: VERIFIED,
});
const odisha = (url, year) => (value, locator, quote) => ({
  value, sourceUrl: url, publishedOn: null,
  dateBasis: `No publication date. The scheme title prints the year "${year}" (Government of Odisha, Fisheries & Animal Resources Development Department).`, locator, quote, lastVerifiedOn: VERIFIED,
});
const odChaff = odisha(OD_CHAFF, '2020-21');
const odSilage = odisha(OD_SILAGE, '2020-21');
const odSeasonal = odisha(OD_SEASONAL, '2020-21');
const odPerennial = odisha(OD_PERENNIAL, '2020-21');

export { BENEFIT_TYPES };

export const SAFETY_WARNINGS = Object.freeze([
  'Agents are not needed. Do not pay anyone to "get" a chaff cutter, silage unit or fodder subsidy.',
  'Official offices do not ask for OTPs, passwords or bank PINs. Never share them. Pay a beneficiary share only to the supplier or account named in an official sanction letter you received from the department.',
  'Central NLM entrepreneurship subsidy is paid through a bank loan and SIDBI. Nobody can promise approval, and a "subsidy release fee" is not part of the scheme.',
  'This service does not collect Aadhaar, bank details, OTPs or original documents. Official offices may ask for such documents at their own counter or portal; do not send them to anyone else.',
  'Old state pages are shown only as examples. A price or subsidy from a past year is not an offer today.',
]);

const NO_WINDOW = { selfRegistration: 'not_found', status: 'not_announced' };

export const FODDER_RECORDS = [
  {
    id: 'fodder-nlm-sub-mission-overview',
    name: 'National Livestock Mission: what the fodder sub-mission covers, and who it is for',
    scheme: 'National Livestock Mission (NLM), Sub-Mission on Feed and Fodder Development',
    benefitType: 'subsidy',
    assetTypes: ['overview', 'fodder-seed', 'silage', 'hay', 'fodder-block', 'chaff-cutter'],
    administeringBody: 'Department of Animal Husbandry and Dairying (DAHD), Ministry of Fisheries, Animal Husbandry and Dairying; State Animal Husbandry Departments as State Implementing Agencies',
    geographicCoverage: 'Nationwide; implemented through State Implementing Agencies.',
    programme: {
      period: 'Revised and realigned from 2021-22',
      periodEndsOn: null,
      continuation: ls2579(
        'A written Lok Sabha answer of 4 August 2026 says the National Livestock Mission is under implementation and that it focuses on small ruminants, pigs, camel, donkey, horses and fodder production. It gives no new approval period.',
        'Answer to parts (a) and (b)',
        'The National Livestock Mission (NLM) is under implementation in the country.',
      ),
    },
    application: {
      route: 'online_portal_via_state_implementing_agency',
      ...NO_WINDOW,
      note: 'No application window is shown as open. The NLM portal says online loan applications "shall be started soon" and that the date will be shared on the portal. See the application record for the 2026 timelines for projects already approved.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      fiveActivities: nlmGl(
        'The fodder sub-mission has five activities: quality fodder seed production, entrepreneurial activities in feed and fodder, seed processing and grading, fodder production on non-forest wasteland or rangeland, and fodder production on forest land.',
        'Sub-Mission on Feed and Fodder Development, list of activities (printed page 28)',
        'Activity (ii): Entrepreneurial activities in feed and fodder',
      ),
      aim: nlmGl(
        'The sub-mission aims to strengthen the supply of quality fodder seed and to encourage entrepreneurs to set up fodder block, hay baling, silage making and seed processing units through incentives.',
        'Para 3.1.2',
        'encouraging entrepreneurs for establishment of fodder Block/Hay Bailing/Silage Making/ Fodder seed processing',
      ),
      progress2026: ls2579(
        '204 silage and TMR making units had been approved under NLM-Entrepreneurship Development Programme by the date of the 4 August 2026 answer, with expected capacity of 7.20 lakh tonnes a year. This is context, not a promise that a new application will be approved.',
        'Answer, National Livestock Mission, item (iv)',
        '204 silage and TMR making units have been approved under NLM-Entrepreneurship',
      ),
      fodderSeedProduced: ls2579(
        'The same answer says 1.61 lakh tonnes of quality fodder seed had been produced so far.',
        'Answer, National Livestock Mission, item (iii)',
        '1.61 lakh metric ton of quality fodder seed has been produced so far.',
      ),
      stateRole: nlmGl(
        'The scheme is implemented through a State Implementing Agency set up under the State Animal Husbandry Department. Your first stop for guidance is the State or district animal husbandry office.',
        'Para 5.1, Implementing Agency',
        'implemented through the State Implementing Agency established under the State Animal Husbandry Department',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the NLM comprehensive operational guidelines (January 2025) and a Lok Sabha answer of 4 Aug 2026.' }],
  },
  {
    id: 'fodder-nlm-silage-chaff-cutter-subsidy',
    name: 'NLM entrepreneurship: 50% capital subsidy for silage, hay and fodder-block units (a chaff cutter is one item)',
    scheme: 'NLM Entrepreneurship Development Programme, Activity II: entrepreneurial activities in feed and fodder',
    benefitType: 'subsidy',
    assetTypes: ['silage', 'hay', 'fodder-block', 'chaff-cutter', 'subsidy', 'eligibility'],
    administeringBody: 'DAHD; subsidy channelled through SIDBI and released with a bank or NCDC loan; State Implementing Agency verifies',
    geographicCoverage: 'Nationwide.',
    programme: { period: 'NLM, revised from 2021-22', periodEndsOn: null, continuation: null },
    application: {
      route: 'online_portal_via_state_implementing_agency',
      ...NO_WINDOW,
      note: 'No application window is shown as open. This is a business-scale project subsidy that needs a bank loan; it is not a household chaff-cutter grant.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      who: nlmGl(
        'Eligible: private entrepreneurs, self-help groups, farmer cooperative organisations, joint liability groups, farmer producer organisations, dairy cooperative societies and Section 8 companies.',
        'Activity II table, row 3 "Eligible Entity"',
        'Private entrepreneurs, SHG, FCOs, JLG, FPOs, Dairy Cooperative societies, section 8 companies',
      ),
      subsidyRate: nlmGl(
        'The Government of India pays 50% of the project cost as capital subsidy for hay, silage, TMR and fodder-block infrastructure and machinery, with the subsidy capped at Rs 50 lakh. It is a subsidy on a bank-financed project; the remaining cost is the applicant\'s.',
        'Activity II table, rows 1 and 2',
        'with subsidy up to Rs. 50 lakhs',
      ),
      percent: nlmGl(
        'The text describes it as 50% capital subsidy towards project cost for a village-level hay or silage setup and for fodder-block units.',
        'Activity II table, row 1 "Salient Feature"',
        '50% percent capital subsidy towards project cost',
      ),
      chaffCutterItem: nlmGl(
        'The machinery that qualifies includes balers, block-making machines, TMR machines, forage harvesters or reapers and heavy-duty power-operated chaff cutters. The chaff cutter is eligible as part of such a unit, not as a stand-alone household item.',
        'Activity II table, row 1 "Salient Feature"',
        'Heavy duty Power operated Chaff cutters and any other PHT equipment',
      ),
      silageUnitList: nlmGl(
        'The sample silage-unit list is sized at 2000-2400 tonnes a year and includes a baling unit, a harvester, one power-operated chaff cutter, installation cost, a machinery shed and a tractor with trolley.',
        'Annexure VII, list for silage making unit',
        'Power operated chaff cutter one no.',
      ),
      capacity: nlmGl(
        'The Annexure VII silage unit is stated as a production capacity of 2000-2400 MT per annum, which is far above a small dairy farm\'s need.',
        'Annexure VII heading',
        'Production capacity 2000-2400 MT per annum',
      ),
      restOfCost: nlmGl(
        'The applicant arranges the rest of the cost through a bank loan, a financial institution such as NCDC, or self-finance. Animal Husbandry Infrastructure Development Fund (AHIDF) loans may also be used.',
        'Activity II table, row 1',
        'The Entrepreneurs / Eligible Entities need to arrange the remaining amount through bank loan',
      ),
      exclusions: nlmGl(
        'No subsidy is given for working capital, a personal car, land, leasing or hire of land, or office accommodation.',
        'Activity II table, row 2',
        'No subsidy will be provided for working capital, purchase of personal car, land, leasing and hire of land and office accommodation',
      ),
      instalments: nlmGl(
        'Subsidy is paid in two equal instalments through SIDBI to the lending bank. With self-finance, the first instalment is released only after the beneficiary has spent 25% of the project cost and the State agency has verified it.',
        'Activity II table, row 2',
        'The subsidy will be released only when the beneficiary has made expenditure of 25% cost for the project',
      ),
      bankGuarantee: nlmGl(
        'A self-financed project must give a scheduled bank guarantee valid for three years for the cost beyond the subsidy sought, in favour of DAHD.',
        'Para 5.8.1.2',
        'Bank Guarantee from the scheduled bank valid for three years',
      ),
      margin: nlmGl(
        'The applicant must be able to provide at least 10% of the project cost as margin money.',
        'Para 5.3, eligibility criteria',
        'The eligible entity is capable of providing minimum 10% of the project cost as margin money',
      ),
      land: nlmGl(
        'The entrepreneur should own or lease the land for the project. For FPOs, FCOs, SHGs and JLGs a separate procedure and criteria are to be decided.',
        'Para 5.3, eligibility criteria',
        'Entrepreneurs/ Eligible Entities should have own land or lease land',
      ),
      recall: nlmGl(
        'DAHD can recall the subsidy, in full or part, if the project is not completed, stops operating or is abandoned within three years of commercial production starting. Follow-up by the State agency runs two years.',
        'Para 5.14',
        'DAHD reserves the rights to recall or withdraw the subsidy amount',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the NLM comprehensive operational guidelines (January 2025).' }],
  },
  {
    id: 'fodder-nlm-application-and-2026-timelines',
    name: 'NLM entrepreneurship: how an application moves, and the 2026 deadlines (no new window announced)',
    scheme: 'NLM Entrepreneurship Development Programme, application and approval route',
    benefitType: 'subsidy',
    assetTypes: ['application', 'deadline', 'status'],
    administeringBody: 'DAHD (Project Approval Committee); State Implementing Agency and State Level Executive Committee; lending bank; SIDBI',
    geographicCoverage: 'Nationwide.',
    programme: { period: null, periodEndsOn: null, continuation: null },
    application: {
      route: 'online_portal_via_state_implementing_agency',
      ...NO_WINDOW,
      note: 'The portal home page says submission of online loan applications "shall be started soon" and the date will be shared on the portal. No opening date was found, so no window is shown as open.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      portalRoute: nlmGl(
        'Applications are submitted on the DAHD NLM portal (nlm.udyamimitra.in). It is a portal run for DAHD; this service has no link to it and takes no application.',
        'Para 5.5, Project Approval of entrepreneurship programmes',
        'The Entrepreneurs/ Eligible Entities shall submit the application through the NLM portal',
      ),
      stepsSia: nlmSteps(
        'Step 2 on the portal: the State Implementing Agency scrutinises the application and recommends it for balance financing by a scheduled bank or an institution such as NCDC.',
        'Application Steps, step 2',
        'SIA will scrutinize the submitted application',
      ),
      stepsLender: nlmSteps(
        'Step 3: the lender picks up the application and documents from the portal and sanctions the loan after its own checks. Step 4 is SLEC recommendation, step 5 DAHD approval of the subsidy, step 6 disbursement.',
        'Application Steps, step 3',
        'Lender will pick the application along with all the documents from the portal',
      ),
      notOpen: nlmHome(
        'The NLM portal says online loan application submission "shall be started soon" and the date will be shared on the portal. No date was found on 2026-12-07.',
        'Home page pop-up notice',
        'Submission of online loan application shall be started soon.',
      ),
      fodderCutoff: nlmOm(
        'DAHD Office Memorandum of 15 April 2026: pending feed and fodder (and some other) projects with State agencies had to be sent to DAHD for approval by 30 April 2026. That date has passed.',
        'Para 2(iii)',
        'feed and fodder, rural poultry, piggery, camel and horse only shall be submitted to DAHD for approval of PAC latest by 30.04.2026',
      ),
      existingDeadline: nlmHome(
        'For projects whose first instalment was released in FY 2022-23 to 2025-26, the portal says the project must be completed and all documents submitted by 31.12.2026 for the second instalment, with no more extension, or the project can be cancelled and the subsidy refunded with 10% interest a year. The April 2026 memorandum had said 30.09.2026, so the later, undated portal notice is used and the State agency should confirm.',
        'Home page, Important notice',
        'must complete their projects and submit all requisite documents as prescribed under the Scheme Guidelines by 31.12.2026',
      ),
      singleTranche: nlmHome(
        'Projects approved by the Project Approval Committee on or before 31.03.2026 with no instalment so far must also be completed by 31.12.2026, for subsidy in a single tranche, or be cancelled.',
        'Home page, Important notice',
        'Those cases which have been approved by PAC on or before 31.03.2026 and have not received any installment',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the NLM operational guidelines, the NLM portal and DAHD OM of 15 Apr 2026.' }],
  },
  {
    id: 'fodder-nlm-seed-and-land',
    name: 'NLM: fodder seed production and fodder land development (agency and State routes, not a household grant)',
    scheme: 'NLM Sub-Mission on Feed and Fodder Development, Activities I, IV and V',
    benefitType: 'grant',
    assetTypes: ['fodder-seed', 'pasture-land', 'fodder-cultivation', 'subsidy'],
    administeringBody: 'DAHD; seed agencies and State Governments; State Animal Husbandry, Agriculture or Forest Departments, Gaushalas and milk cooperatives as implementing agencies',
    geographicCoverage: 'Nationwide through State Governments.',
    programme: { period: 'NLM, revised from 2021-22', periodEndsOn: null, continuation: null },
    application: {
      route: 'state_government_or_agency',
      ...NO_WINDOW,
      note: 'Seed assistance goes to seed-producing agencies; land assistance goes to State Governments and their agencies. An individual livestock keeper reaches the land component only through the State animal husbandry department. No window is shown as open.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      seedAgencies: nlmGl(
        'Quality fodder seed production is incentivised at 100% for central seed agencies (ICAR, NSC, IFFCO, KRIBHCO, NAFED and others), State agriculture universities, State seed corporations and other credible organisations. The seed money goes to those agencies, not to a livestock keeper.',
        'Activity I, row 3 "Pattern of Assistance"',
        '100% incentivization for production of all categories of fodder seed production',
      ),
      seedRates: nlmGl(
        'Assisted cost per kilogram: breeder seed up to Rs 250, foundation seed up to Rs 150, certified seed up to Rs 100, in two instalments.',
        'Activity I, row 3',
        'Breeder Seed up to Rs.250/kg',
      ),
      seedFarmers: nlmGl(
        'When seed agencies engage farmers to grow fodder seed, 75% of the subsidy is to be passed on to the farmers and 25% kept by the agency for costs including certification.',
        'Activity I, row 3',
        '75% of the subsidy to be passed on to the farmers',
      ),
      landFarmers: nlmGl(
        'Individual farmers can take up perennial fodder crops on their own land, with proposals for a minimum of one hectare. For Government, community land or Gaushalas the minimum is 2.50 hectares.',
        'Activity IV, row 2 "Salient Features"',
        'proposals for minimum one hectare',
      ),
      landAgreement: nlmGl(
        'A farmer in this component signs a legally binding agreement or MoU with the State department that the land stays under grassland for at least 3 years, otherwise the whole assistance must be refunded.',
        'Activity IV, row 2',
        'the land shall be maintained under grassland at least for 3 years',
      ),
      centralShare: nlmGl(
        'For the land component the central share of the cost norms is 60% for normal States, 90% for the North-East, Himalayan States and UTs with legislature, and 100% for UTs without legislature.',
        'Annexure XIX, note (a)',
        '60% for normal states',
      ),
      forestCap: nlmGl(
        'Fodder production on forest land is run by the State Forest Department, with cost norms capped at Rs 75,000 per hectare.',
        'Activity V, row 2',
        'maximum of Rs. 75,000/- per hectare',
      ),
      gaushala: nlmGl(
        'If a Gaushala implements the land component it must be registered by the State Government or recognised by the Animal Welfare Board of India and have adequate land.',
        'Activity IV, row 2',
        'Gaushala should be registered by the State Government',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the NLM comprehensive operational guidelines (January 2025).' }],
  },
  {
    id: 'fodder-smam-chaff-cutter-individual',
    name: 'Chaff cutter for an individual farmer under the farm mechanization scheme (SMAM): rates depend on farmer category',
    scheme: 'Sub-Mission on Agricultural Mechanization (SMAM) under PM-RKVY, Operational Guidelines 2025',
    benefitType: 'subsidy',
    assetTypes: ['chaff-cutter', 'subsidy', 'eligibility', 'application'],
    administeringBody: 'Department of Agriculture & Farmers Welfare (Mechanization & Technology Division); State Agriculture Departments implement',
    geographicCoverage: 'Nationwide, through State Governments and their online portals.',
    programme: { period: 'Operational Guidelines 2025 (period of approval not printed in the pages read)', periodEndsOn: null, continuation: null },
    application: {
      route: 'state_agriculture_department_portal',
      ...NO_WINDOW,
      note: 'Applications go through the State agriculture department\'s portal, and a State may use a lottery if applications exceed its target. No State window was read, so none is shown as open. Which machines and how many a State supports is its own annual plan.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      purpose: smamGl(
        'SMAM is a crop and farm-machinery scheme of the agriculture department, not an animal husbandry scheme. Its first objective is to reach small and marginal farmers with farm mechanization.',
        'Para 1.0 Objectives (i)',
        'Increasing the reach of farm mechanization to small and marginal farmers',
      ),
      chaffListed: smamGl(
        'Chaff cutters are in the list of machines that can be supported for individual ownership: up to 3 feet, above 3 feet, and engine or electric-motor models below 3 HP are named. The machine-wise maximum assistance is in Annexure-I; the table could not be read reliably, so no rupee cap is stated here.',
        'Annexure-I machine list, harvesting and threshing equipment',
        'Chaff Cutter (up to 3 feet)',
      ),
      maxAssistance: smamGl(
        'The guidelines say the maximum permissible assistance differs machine by machine and is given in Annexure-I. Ask the State agriculture office for the cap for the model you want.',
        'Para 4.1(a), assistance column (iii)',
        'The machine-wise maximum permissible assistance is indicated in Annexure-I',
      ),
      rates: smamPib(
        'PIB backgrounder of 9 July 2026: subsidy covers 40% of the machine cost for general beneficiaries and 50% for SC/ST farmers, small and marginal farmers and beneficiaries in North-Eastern States.',
        'Section on financial assistance for procurement of agricultural machinery',
        '40% of the machine cost for general beneficiaries and 50% for SC/ST farmers',
      ),
      rates40: smamGl(
        'The guideline itself gives 40% of the machine cost for all other farmers, besides the 50% category (small and marginal, SC and ST, women, North-East and Himalayan farmers).',
        'Para 4.1(a), assistance (ii)',
        '(ii) Financial assistance @ 40% of the cost of machine for all other farmers',
      ),
      lottery: smamGl(
        'If applications exceed a State\'s target, the State should choose through an online lottery in a fair and transparent manner instead of first come, first served.',
        'Para 4.1(a), broad criteria (iv)',
        'States should approve applications through an online lottery system',
      ),
      choice: smamGl(
        'The farmer may choose any machine and variant from the manufacturers empanelled by the State, may negotiate the final price, and gets the applicable subsidy through DBT.',
        'Para 6.0 (ii)',
        'will be eligible to get the applicable subsidy through DBT',
      ),
      funding: smamGl(
        'The Centre and State share costs 60:40 for normal States, 90:10 for the North-East and Himalayan States, and 100% Central funding for Union Territories.',
        'Para 4.0 Annual Action Plan Components',
        'The funds sharing pattern between Centre and States/UTs will be 60:40 for the normal States',
      ),
      portalIntegration: smamGl(
        'States must run an online system and share data with the central farm machinery portal (agrimachinery.nic.in). Look for your State\'s own portal; this service does not link to one.',
        'Para 6.0 (iv)',
        'A comprehensive online system should be developed for implementing the farm mechanization programmes in the States',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the SMAM Operational Guidelines 2025 and PIB 9 Jul 2026.' }],
  },
  {
    id: 'fodder-rgm-institutional-only',
    name: 'Rashtriya Gokul Mission: fodder appears only inside institutions, not as a farmer subsidy',
    scheme: 'Rashtriya Gokul Mission (RGM): heifer rearing centres and semen stations',
    benefitType: 'grant',
    assetTypes: ['institutional', 'silage', 'fodder-block', 'overview'],
    administeringBody: 'DAHD; milk unions, federations, producer companies, SHGs and State Livestock Development Boards run heifer rearing centres',
    geographicCoverage: 'Where such a centre or semen station is sanctioned.',
    programme: { period: null, periodEndsOn: null, continuation: null },
    application: {
      route: 'institution_only',
      ...NO_WINDOW,
      note: 'For institutions, not households. The farmer-facing RGM services are covered in the Gokul Mission work (#2506, #2526) and not repeated here.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      hrcFodder: rgmGl(
        'A heifer rearing centre is to have facilities for fodder cultivation, silage making and fodder block making. Its surplus fodder, blocks and silage are to be made available to farmers by the implementing agency at a reasonable price. That is a possible local source of fodder, not a subsidy.',
        'Establishment of Heifer Rearing Centre scheme, para 1.4 (printed page 66)',
        'Surplus fodder/ fodder blocks/ silage will be made available to farmers by implementing agencies at reasonable price.',
      ),
      semenStationFarm: rgmGl(
        'Semen stations may propose funds to strengthen their own fodder farms and buy farm machinery. This is institutional support for the station\'s bulls.',
        'Semen station strengthening, para 2.4 (printed page 16)',
        'Semen stations may propose funds to strengthen existing fodder farm operations and procure new farm machinery',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the Rashtriya Gokul Mission operational guidelines.' }],
  },
  {
    id: 'fodder-odisha-2020-21-examples',
    name: 'EXAMPLE from a past year, not current: Odisha 2020-21 chaff cutter, silage and fodder-seed support',
    scheme: 'Odisha Fisheries & Animal Resources Development Department schemes under National Livestock Mission and State Plan, 2020-21',
    benefitType: 'subsidy',
    assetTypes: ['chaff-cutter', 'silage', 'fodder-seed', 'state-example'],
    administeringBody: 'Government of Odisha, Fisheries & Animal Resources Development Department; district Chief District Veterinary Officers',
    geographicCoverage: 'Odisha only, for the year 2020-21.',
    historical: true,
    programme: { period: '2020-21', periodEndsOn: '2021-03-31', continuation: null },
    application: {
      route: 'state_online_portal',
      ...NO_WINDOW,
      note: 'Historical example only. No current-year Odisha page for these schemes was found. Other States may have their own schemes; this service has found no official page for them.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      chaffCutterSubsidy: odChaff(
        'In 2020-21 Odisha supported 60 farmers with a 1 HP motorized chaff cutter, unit cost about Rs 25,000. The central share was Rs 6,000 a unit and the farmer paid about Rs 19,000. That is a past figure, not today\'s rate.',
        'Scheme outlay and subsidy',
        'Central Share amounts to Rs.6,000/-per unit as subsidy.',
      ),
      chaffCutterWho: odChaff(
        'Eligibility was farmers having at least 5 to 20 large dairy animals and cultivating fodder on their own land or in groups, with preference to SC, ST and women farmers.',
        'Eligibility',
        'having at least 5 to 20 large dairy animals and cultivating fodder in their own land or in groups',
      ),
      silageUnit: odSilage(
        'The 2020-21 silage unit (10 MT capacity, subsidy Rs 55,250) paid Rs 15,000 and Rs 15,250 as back-end subsidy in two phases and Rs 25,000 directly to the supplier for a motorized chaff cutter.',
        'Financial assistance through DBT',
        'Rs.25,000/- shall be paid directly to the supplier by CDVO towards purchase and installation of motorized chaff cutter',
      ),
      process: odChaff(
        'Process: online application on the State ServicePlus portal, Block Veterinary Officer checks documents and visits, district officer approval, deposit of the beneficiary share, then installation and demonstration. Status could be tracked online with SMS alerts. The department asked for an identity proof and bank details for DBT; this service collects none.',
        'Process for providing subsidy; Tracking status',
        'Online application in the ServicePlus Portal.',
      ),
      seasonalKits: odSeasonal(
        'Seasonal fodder seed minikits (one covers 0.25 acre) cost Rs 415 each including doorstep delivery and were given to beneficiaries free of cost, one season per farmer.',
        'Scheme outlay and subsidy',
        'Unit cost for one minikit amounts to Rs.415/- including logistic support for door step delivery',
      ),
      perennialFodder: odPerennial(
        'Perennial fodder (Hybrid Napier) cultivation had a unit cost of Rs 12,000 an acre with a back-ended subsidy of 100% through DBT in two phases, and needed an assured irrigation source.',
        'Scheme outlay and subsidy',
        'Back ended subsidy @ 100% through DBT mode in two phases.',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from five Odisha FARD scheme sheets for 2020-21, flagged as past-year examples.' }],
  },
];

export const NOT_READ = Object.freeze([
  'Any State other than Odisha. No current-year official State page for a fodder, chaff cutter or silage subsidy was read.',
  'The NLM guideline amendments of 2022 and 2023 (read: no fodder text) and any 2025-26 or 2026-27 revision of NLM fodder rates beyond the January 2025 guidelines.',
  'The 2020 NLM amendment that set a per-unit chaff-cutter amount (could not be fetched) and the DAHD Feed and Fodder Entrepreneurship scheme leaflet (link not served).',
  'The SMAM Annexure-I per-machine caps for chaff cutters (table not reliably readable) and any State SMAM notice or portal.',
  'Approved supplier lists, State veterinary or agriculture office contacts and any State fodder seed distribution schedule.',
  'A date on which the NLM portal will accept new loan applications. None was found.',
]);

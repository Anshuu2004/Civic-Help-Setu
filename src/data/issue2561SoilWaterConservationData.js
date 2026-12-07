/**
 * @file issue2561SoilWaterConservationData.js
 * @description Source-grounded records for central support for soil and water conservation works on farmers' land under the Watershed
 * Development Component of PMKSY (WDC-PMKSY 2.0, Department of Land Resources): scheme status, the works that can be taken up and
 * their unit cost, how villages and farmers are reached (an area-based project, not an individual application), the farmer's
 * contribution, planning, estimates and maintenance, and where MGNREGS convergence now stands (#2561).
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from the
 * WDC-PMKSY 2.0 Guidelines (DoLR, 2021), the WDC-PMKSY 2.0 user manual, the WDC-PMKSY portal, the pmksy.gov.in About page and PIB
 * releases of 11 May 2026 and 17 June 2026. `quote` is a short verbatim extract machine-checked against the fetched text.
 * `publishedOn: null` means no day is printed; `dateBasis` then says what is printed. Anything not read is absent, not invented. All
 * records are `pending_review`.
 *
 * Key points for a farmer: WDC-PMKSY works in notified watershed projects chosen by State and district authorities. The guidelines
 * describe no individual application, so no "apply before you start work" rule can be stated; works are taken up under a Gram
 * Sabha-approved plan. Land levelling, contour bunding and field bunds are named in the guidelines. The guideline period was 2021-22 to 2025-26; a PIB
 * release of 17 June 2026 says the Department is implementing WDC-PMKSY 2.0, but no 2026-27 approval or revised guideline was read.
 *
 * Not read: State-specific schedules of rates, any State soil conservation scheme (State agriculture department schemes were not
 * researched), the Viksit Bharat G RAM G Act's work lists, and any State watershed office list. Per Drop More Crop (micro-irrigation
 * equipment) is a separate component with its own records; it is cross-referenced here as text only.
 */

export const VERIFIED_ON = '2026-12-07';

const GUIDE = 'https://wdcpmksy.dolr.gov.in/reference/WDCPMKSY2.0_Guidelines.pdf';
const GUIDE_BASIS = 'Printed on the cover: "2021" (year only; no day or month). Published by the Department of Land Resources, Ministry of Rural Development.';
const MANUAL = 'https://wdcpmksy.dolr.gov.in/reference/UserManual.pdf';
const MANUAL_BASIS = 'No publication date printed on the user manual.';
const PORTAL = 'https://wdcpmksy.dolr.gov.in/';
const PORTAL_BASIS = 'No publication date printed on the portal home page.';
const PMKSY = 'https://pmksy.gov.in/AboutPMKSY.aspx';
const PMKSY_BASIS = 'No publication date printed on the pmksy.gov.in About page (it mentions an outlay for 2022-23).';
const PIB_WDC = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2274283';
const PIB_FAQ = 'https://static.pib.gov.in/WriteReadData/specificdocs/documents/2026/may/doc2026511867701.pdf';

const mk = (sourceUrl, publishedOn, dateBasis) => (value, locator, quote) => ({ value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn: VERIFIED_ON });
const guide = mk(GUIDE, null, GUIDE_BASIS);
const manual = mk(MANUAL, null, MANUAL_BASIS);
const portal = mk(PORTAL, null, PORTAL_BASIS);
const pmksy = mk(PMKSY, null, PMKSY_BASIS);
const pibWdc = mk(PIB_WDC, '2026-06-17', 'Printed: "17 JUN 2026" on the PIB release of the Ministry of Rural Development.');
const pibFaq = mk(PIB_FAQ, '2026-05-11', 'Printed: "May 11, 2026" on the Frequently Asked Questions document for the Viksit Bharat G RAM G Act, 2025.');

export const BENEFIT_TYPES = Object.freeze({
  grant: 'Money given for a purpose; not paid back.',
  subsidy: 'Part of the cost is met by the government and you pay the rest.',
  'in-kind': 'Works or assets built on your land by the project, with a share of the cost paid by you.',
  service: 'Planning, survey, training or help rather than money.',
  loan: 'Money you must repay to a bank.',
});

export const SAFETY_WARNINGS = Object.freeze([
  'Do not start or pay for field works expecting a refund. The guidelines read describe works carried out under a village plan approved by the Gram Sabha, not refunds for work a farmer did first.',
  'Agents are not needed. Do not pay anyone to "enrol" your land or "release" a watershed project.',
  'Official offices and portals never ask for your OTP, password or bank PIN. Never share them.',
  'This service does not collect Aadhaar, bank details, land records, OTPs or documents. Show originals only to the project officer.',
]);

export const FARMER_CATEGORIES = Object.freeze(['general', 'sc_st', 'small_or_marginal_not_sc_st']);
export const ACTIVITY_KINDS = Object.freeze(['soil_and_water_conservation_works', 'individual_livelihood_activity']);
export const AREA_KINDS = Object.freeze(['plain', 'hilly_or_difficult']);

const WDC_PERIOD = Object.freeze({
  period: '2021-22 to 2025-26',
  periodEndsOn: '2026-03-31',
  continuation: pibWdc(
    'A PIB release of 17 June 2026 says the Department of Land Resources is implementing WDC-PMKSY 2.0 and that ground-breaking ceremonies were held for 1,444 new watershed works that day. No 2026-27 approval and no revised guidelines were read.',
    'Release text, second paragraph',
    'is implementing WDC–PMKSY 2.0 to promote soil and water conservation',
  ),
});
const BODY = 'Department of Land Resources, Ministry of Rural Development; State Level Nodal Agencies, district Watershed Cell cum Data Centres and Project Implementing Agencies';
const COVERAGE = 'Notified watershed projects in 28 States and UT of Jammu & Kashmir, chosen by State and district authorities. A farmer\'s land is covered only if it lies in a sanctioned project area.';
const base = { reviewStatus: 'pending_review', version: 1, history: [], sector: 'soil-water-conservation', administeringBody: BODY, geographicCoverage: COVERAGE, scheme: 'WDC-PMKSY 2.0 (Watershed Development Component of PMKSY)' };
const NO_FORM = 'The guidelines read describe no individual application form, no fee and no document list for a farmer. Contact the district Watershed Cell or the Gram Panchayat to learn whether your village is in a sanctioned project.';

export const SOIL_WATER_RECORDS = [
  {
    ...base,
    id: 'wdc-scheme-status',
    name: 'WDC-PMKSY 2.0: who runs it, the 2021-22 to 2025-26 period and what is known after that',
    works: ['status'],
    benefitType: 'service',
    programme: WDC_PERIOD,
    application: { route: 'area_project_through_state_and_district_authorities', selfRegistration: 'not_found', windowStatus: 'not_announced', note: NO_FORM },
    facts: {
      period: manual(
        'The Government approved continuing the programme as WDC-PMKSY 2.0 for 2021-22 to 2025-26 with a physical target of 4.95 million hectares and a central share outlay of Rs 8,134 crore.',
        'User manual, introduction, paragraph on WDC-PMKSY 2.0',
        'approved the continuation of programme as WDC-PMKSY 2.0 for the period from 2021-22 to 2025-26',
      ),
      department: pmksy(
        'On the PMKSY portal the watershed component is listed as run by the Department of Land Resources, Ministry of Rural Development. Per Drop More Crop (micro-irrigation) is run by the agriculture side and has separate records.',
        'About PMKSY page, components list',
        'PMKSY (Watershed) by Dept. of Land Resources, MoRD',
      ),
      purpose: pibWdc(
        'The Department says WDC-PMKSY 2.0 promotes soil and water conservation, restores degraded land and improves rainfed agriculture; check dams, percolation tanks and farm ponds are among the works.',
        'Release text, second paragraph',
        'works like check dams, percolation tanks, and farm ponds are undertaken',
      ),
    },
  },
  {
    ...base,
    id: 'wdc-eligible-works-and-unit-cost',
    name: 'Soil and water conservation works that can be taken up, and the per-hectare project cost',
    works: ['field_bunds', 'contour_bunds', 'terracing', 'farm_ponds', 'check_dams'],
    benefitType: 'in-kind',
    programme: WDC_PERIOD,
    application: { route: 'works_in_gram_sabha_approved_plan', selfRegistration: 'not_found', windowStatus: 'not_announced', note: NO_FORM },
    facts: {
      landDevelopment: guide(
        'Suggested works include land development with in-situ soil and moisture conservation and drainage management such as field bunds, contour and graded bunds with plantation, and terracing in hilly terrain.',
        'Guidelines para 19.2.4(b) "Works Phase"',
        'field bunds, contour and graded bunds fortified with plantation, terracing in hilly',
      ),
      conservationTech: guide(
        'The agro-ecological approach in the guidelines names land levelling, contour bunding or trenches and ridge and furrow systems among conservation technologies, as appropriate to the location.',
        'Guidelines section 7.2 "Agro-ecological Approach"',
        'Conservation technologies like, land levelling contour bunding/trenches, ridge and furrow system',
      ),
      structures: guide(
        'Watershed treatment can include earthen checks, brushwood checks, gully plugs, loose boulder checks, gabion structures, underground dykes, staggered trenches and contour and graded bunds.',
        'Guidelines para 19.2.8',
        'building earthen checks, brushwood checks, gully plugs, loose boulder checks, gabion structures',
      ),
      unitCost: guide(
        'The project unit cost is Rs 22,000 per hectare for plain areas and Rs 28,000 per hectare for hilly and difficult areas (and up to Rs 28,000 for LWE/IAP districts). This is a cost norm for the whole project area, not a payment to a farmer.',
        'Guidelines para 20.6.1',
        'Rs.22,000/ha for plain areas, and Rs.28,000/ha for hilly & difficult areas',
      ),
      privateLand: guide(
        'The cost norms are expected to meet in-situ and ex-situ initiatives covering soil and water conservation in private lands, along with other livelihood and community activities.',
        'Guidelines para 20.6.3',
        'in-situ and ex-situ initiatives covering soil & water conservation in private lands',
      ),
    },
  },
  {
    ...base,
    id: 'wdc-project-selection-and-route',
    name: 'How a village and a farmer are reached: area-based projects, Gram Sabha and district Watershed Cell',
    works: ['all'],
    benefitType: 'service',
    programme: WDC_PERIOD,
    application: { route: 'gram_sabha_watershed_committee_and_district_watershed_cell', selfRegistration: 'not_found', windowStatus: 'not_announced', note: NO_FORM },
    facts: {
      criteria: guide(
        'Projects are taken up in the most vulnerable rainfed districts by prioritising micro-watersheds; one selection criterion is the willingness of the village community to make voluntary contributions.',
        'Guidelines para 16.0 "Selection of Watershed Development Projects - Criteria", items (a) to (i)',
        'Willingness of village community to make voluntary contributions',
      ),
      stateSanction: guide(
        'States and UTs are empowered to sanction and oversee watershed projects within their areas under the guidelines.',
        'Guidelines para 20.6.2',
        'The States/UTs are empowered to sanction and oversee the implementation of watershed projects within their areas of jurisdiction',
      ),
      gramSabha: guide(
        'The Gram Sabha is to be involved in planning, sanctioning and execution of watershed projects, and constitutes the Watershed Committee that takes primary responsibility for execution.',
        'Guidelines paras 13.1 and 13.2',
        'Involvement of Gram Sabha (GS) in planning, sanctioning & execution of watershed projects shall be ensured.',
      ),
      districtCell: guide(
        'An exclusive Watershed Cell cum Data Centre (WCDC) is set up in each district to oversee watershed projects; the District Collector may be its Chairperson. This is the district watershed office route.',
        'Guidelines paras 10.1.1 and 10.1.2',
        'An exclusive Cell, called the WCDC shall be established at District level to oversee implementation of watershed development projects',
      ),
      portalContacts: portal(
        'The WDC-PMKSY portal has a Contact Us section with a list of State Level Nodal Agency MIS co-ordinators. Names and numbers on that list were not copied.',
        'Portal home page, menu "Contact Us"',
        'List of SLNA MIS-Coordinators',
      ),
    },
  },
  {
    ...base,
    id: 'wdc-farmer-contribution',
    name: 'What a farmer contributes: works on private land and individual livelihood activities',
    works: ['field_bunds', 'contour_bunds', 'terracing', 'farm_ponds'],
    benefitType: 'in-kind',
    programme: WDC_PERIOD,
    application: {
      route: 'contribution_paid_into_watershed_development_fund',
      selfRegistration: 'not_found',
      windowStatus: 'not_announced',
      note: 'Contributions go into the village Watershed Development Fund, not to an agent. One annexure of the guidelines words the SC/ST share differently from para 26.1; confirm the rule with the district Watershed Cell. ' + NO_FORM,
    },
    facts: {
      nrmContribution: guide(
        'People\'s contribution to the Watershed Development Fund may be 10% of the cost of natural resource management works done on private land.',
        'Guidelines para 26.1',
        'The contribution to WDF may be 10% of cost of NRM works when executed on private lands.',
      ),
      smallMarginalScSt: guide(
        'For SC/ST, small and marginal farmers the contribution may be 5% of the cost of those works, in cash or voluntary labour.',
        'Guidelines para 26.1',
        'in case of SC/ST, small and marginal farmers, the contribution may be 5% of cost of NRM works.',
      ),
      livelihoodShare: guide(
        'For cost-intensive individual livelihood activities on private land, the beneficiary pays 20% (general category) or 10% (SC/ST members) of the total cost estimate, and project money is capped at twice the per-hectare cost norm. This is separate from soil and water conservation works.',
        'Guidelines para 26.9',
        'The contribution of the beneficiary will be 20 % (for general category) and 10 % for (SC/ST members)',
      ),
      noMachinery: guide(
        'Even with a contribution, the guidelines say distribution of animals and machinery must be avoided, so machinery is not a standard benefit under the individual-activity rule.',
        'Guidelines para 26.8',
        'distribution of animals, machinery etc. must be avoided.',
      ),
    },
  },
  {
    ...base,
    id: 'wdc-survey-estimates-and-maintenance',
    name: 'Technical survey, approved estimates and who maintains works on private land',
    works: ['all'],
    benefitType: 'service',
    programme: WDC_PERIOD,
    application: { route: 'project_implementing_agency_and_watershed_committee', selfRegistration: 'not_found', windowStatus: 'not_announced', note: NO_FORM },
    facts: {
      resourceInventory: guide(
        'Planning is to use a parcel-wise GIS-based resource inventory, geo-tagging water harvesting structures, wells and bore wells, with satellite images, soil maps and slope and contour maps.',
        'Guidelines section on technology inputs, planning and monitoring',
        'parcel-wise GIS-based resource inventory should be generated by geo-tagging all water harvesting structures, wells and bore wells etc.',
      ),
      gramSabhaPlan: guide(
        'The Project Implementing Agency prepares a detailed Participatory Watershed Development Plan for each watershed for approval of the Gram Sabha, covering private and common lands.',
        'Guidelines para on functions of the Watershed Development Team, item (e)',
        'To prepare detailed PWDP for each watershed for consideration and approval of the Gram Sabha.',
      ),
      schedulesOfRates: guide(
        'The Watershed Committee approves works as per the action plan and DPR, using State-approved cost norms (Schedules of Rates); individual beneficiary activities use the rates prescribed under the scheme.',
        'Guidelines para 13.2.1(b)',
        'It shall adhere to cost norms approved by the State Government, i.e., Schedule of Rates (SRs) for different infrastructure works.',
      ),
      maintenance: guide(
        'Maintenance of works on private land cannot be funded from the Watershed Development Fund; the Gram Panchayat may help the farmer under other schemes if their provisions allow.',
        'Guidelines annexure on the Watershed Development Fund, post-project inspection',
        'Since such works cannot be funded from WDF, the GP may support the farmer under any of their schemes',
      ),
    },
  },
  {
    ...base,
    id: 'wdc-mgnregs-convergence-boundary',
    name: 'MGNREGS convergence: the 2021 guidelines refer to it, but MGNREGA is stated to be repealed from 1 July 2026',
    works: ['all'],
    benefitType: 'service',
    programme: { period: 'Convergence as described in the 2021 guidelines; MGNREGA repealed from 1 July 2026', periodEndsOn: '2026-06-30', continuation: null },
    application: {
      route: 'not_available_as_described',
      selfRegistration: 'not_applicable',
      windowStatus: 'not_applicable',
      note: 'Do not rely on MGNREGS convergence as written in the 2021 guidelines. The PIB FAQ says rural employment is now under the Viksit Bharat G RAM G Act, 2025 from 1 July 2026; whether it funds works on private land was not read.',
    },
    facts: {
      convergenceInGuidelines: guide(
        'The 2021 guidelines list integration with MGNREGS as one way of combining watershed works with other schemes. They were written before the 2026 change.',
        'Guidelines para 6.0 "Convergence and Integration", item (b)',
        'Mahatma Gandhi National Rural Employment Guarantee Scheme (MGNREGS)',
      ),
      repeal: pibFaq(
        'A PIB FAQ of 11 May 2026 says the Viksit Bharat G RAM G Act, 2025 comes into force across rural areas on 1 July 2026 and that Mahatma Gandhi NREGA will stand repealed from that date.',
        'FAQ 3 "When will Mahatma Gandhi NREGA be repealed?"',
        'Mahatma Gandhi NREGA will stand repealed with effect from',
      ),
    },
  },
];

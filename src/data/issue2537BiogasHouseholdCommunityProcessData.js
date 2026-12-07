/**
 * @file issue2537BiogasHouseholdCommunityProcessData.js
 * @description Source-grounded process records for household and community biogas plants under the MNRE Biogas Programme
 * (National Bioenergy Programme, Phase-I): how a household applies, how installation is commissioned, how the subsidy is paid,
 * what warranty, inspection and complaint routes exist, and how a medium or community plant differs (#2537).
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from the
 * MNRE Biogas Programme administrative approval and guidelines (biogas.mnre.gov.in) and the MNRE biogas portal pages. `quote` is a
 * short verbatim extract machine-checked against the fetched text (the PDF is a scan with text recognition, so a few words in the
 * source are misspelled; quotes are copied as they appear). `publishedOn: null` means no date is printed; `dateBasis` then says what is
 * printed. Anything not read is absent, not invented. All records are `pending_review`.
 *
 * Scope: this file adds the household and community PROCESS (apply, install, inspect, pay, warranty, complain). Subsidy amounts by
 * plant size, the commercial waste-to-energy route, the GOBARdhan scheme and the State agency list are covered by the separate
 * source-checked records of issue #2517 and are only cross-referenced here as text; no amount is repeated.
 *
 * Status: Phase-I ran from 1 April 2021 to 31 March 2026. No official source read says it continues, so every record is shown as
 * "period ended, continuation not confirmed", never as current, and no application window is shown as open.
 */

export const VERIFIED_ON = '2026-12-07';

const OM = 'https://biogas.mnre.gov.in/public/downloadables/MNRE%20Biogas%20Prog%202021%20to%202026%20%20dated%2002_11_2022.pdf';
const OM_BASIS = 'Printed: "Date: 02.11.2022" on the MNRE administrative approval (O.M. No. 300/2/2020-Waste to Energy) with the Biogas Programme guidelines.';
const ABOUT = 'https://biogas.mnre.gov.in/about-the-programmes';
const ABOUT_BASIS = 'No publication date printed on the portal page (footer shows "Copyright @ 2026"). The page describes the Phase-I programme notified 2 November 2022.';
const HELP = 'https://biogas.mnre.gov.in/help-desk';
const HELP_BASIS = 'No publication date printed on the portal help-desk page.';

const mk = (sourceUrl, publishedOn, dateBasis) => (value, locator, quote) => ({ value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn: VERIFIED_ON });
const om = mk(OM, '2022-11-02', OM_BASIS);
const about = mk(ABOUT, null, ABOUT_BASIS);
const help = mk(HELP, null, HELP_BASIS);

/** Plain meaning of each benefit type, so a subsidy, a service and a loan are not confused. Definitions, not scheme facts. */
export const BENEFIT_TYPES = Object.freeze({
  subsidy: 'Part of the cost is met by the government and you pay the rest. It is not a free plant.',
  service: 'Help, a facility or information rather than money.',
  loan: 'Money you must repay to a bank. A subsidy may reduce the cost but the loan is still repaid.',
});

export const SAFETY_WARNINGS = Object.freeze([
  'The subsidy is paid only after the plant is built, commissioned and a completion certificate is issued. Nobody can promise it earlier, and you pay the rest of the cost.',
  'Agents are not needed. Do not pay anyone to "get" a plant, a target or a subsidy. Use only your State agency or an MNRE-approved manufacturer that you checked yourself.',
  'Official offices and portals never ask for your OTP, password or bank PIN. Never share them.',
  'This service does not collect Aadhaar, bank details, OTPs or documents. Show originals only to the official verifying officer.',
]);

export const CATEGORIES = Object.freeze(['household_small_plant', 'community_or_farm_medium_plant']);
export const STAGES = Object.freeze(['applying', 'installing', 'subsidy_payment', 'warranty_and_repair', 'complaint', 'inspection']);

const PROGRAMME_ENDED = Object.freeze({ period: '1 April 2021 to 31 March 2026 (Phase-I)', periodEndsOn: '2026-03-31', continuation: null });
const ENDED_NOTE = 'The Phase-I period ended on 31 March 2026 and no official source read says it continues, so nothing here is shown as open. Ask your State agency whether targets exist before doing anything.';
const BODY = 'Ministry of New and Renewable Energy (MNRE), Biogas Division; delivered by State Programme Implementing Agencies (PIA) and Biogas Development and Training Centres';
const COVERAGE = 'National programme delivered through State agencies; availability and targets differ by State and year.';
const base = { reviewStatus: 'pending_review', version: 1, history: [], programme: PROGRAMME_ENDED, administeringBody: BODY, geographicCoverage: COVERAGE };

export const BIOGAS_PROCESS_RECORDS = [
  {
    ...base,
    id: 'biogas-household-apply',
    name: 'Household biogas plant (1 to 25 cubic metres): how to apply and what happens next',
    sector: 'biogas',
    category: 'household_small_plant',
    stage: 'applying',
    scheme: 'National Bioenergy Programme, Biogas Programme',
    benefitType: 'subsidy',
    assetTypes: ['household_plant'],
    application: {
      route: 'portal_or_app_then_state_agency',
      selfRegistration: 'portal_register_button_seen_not_tested',
      windowStatus: 'not_announced',
      note: ENDED_NOTE,
    },
    facts: {
      scope: om(
        'The scheme covers small and medium biogas plants of 1 to 2,500 cubic metres of biogas a day for individual users, farmers, poultry, goshalas, dairies, industries and others.',
        'Guidelines para 3 "Scope of Biogas Programme"',
        'for individual user, farmers, poultry, goshalas, slaughter house, diaries/ co-operatives, industries/',
      ),
      applyChannel: about(
        'An individual beneficiary can submit an application for a small plant (1 to 25 cubic metres) on the MNRE biogas web portal or android app. The implementing agency processes applications only after targets are allocated.',
        'Portal page "About the Biogas programme", proposal submission for small biogas plants',
        'through MNRE biogas web portal/android mobile app. The PIA will process such applications only after allocation of targets',
      ),
      verification: om(
        'The guidelines say the beneficiary shall be available for verification with the details and documents registered at the time of application, for faster installation. The specific documents are not listed in the text read.',
        'Guidelines para "Guidelines for Submission of Application by Biogas beneficiary"',
        'shall be available for verification with details/ documents as registered at the time of application',
      ),
      priority: om(
        'Agencies are told to cover as many users as possible, including Scheduled Caste and Scheduled Tribe beneficiaries, forest areas and forest-fringe villages.',
        'Guidelines para "Priorities of coverage of areas and communities"',
        'should cover maximum number of users including the beneficiaries under Scheduled Castes, Scheduled Tribes, Forest Areas and',
      ),
      agencyDemand: om(
        'Agencies raise a consolidated annual demand for plants at the start of the financial year (by 15 April). Applications are processed only after targets are allocated, so an application alone is not a plant.',
        'Guidelines para 7(i) "Proposal Submission under Biogas Programme"',
        'shall raise the consolidated annual demand of biogas plants at the beginning of the financial year',
      ),
    },
  },
  {
    ...base,
    id: 'biogas-household-installation',
    name: 'Household biogas plant: installation, commissioning and completion certificate',
    sector: 'biogas',
    category: 'household_small_plant',
    stage: 'installing',
    scheme: 'National Bioenergy Programme, Biogas Programme',
    benefitType: 'service',
    assetTypes: ['household_plant'],
    application: {
      route: 'state_agency',
      selfRegistration: 'not_applicable',
      windowStatus: 'not_announced',
      note: 'Installation is arranged by the State agency or an approved installer after a target is allocated. ' + ENDED_NOTE,
    },
    facts: {
      timeline: om(
        'For a small plant installation should start immediately after annual targets are allocated and finish by the end of that financial year unless MNRE approves an extension.',
        'Guidelines para 9(i) "Project Completion and Commissioning"',
        'the installation work of the biogas plants should be started immediately after allocation of annual targets',
      ),
      commissioningMeaning: om(
        'Commissioning means more than building the digester: it includes laying quality gas pipeline, a water remover, standard stoves or burners, biogas actually being generated and used, and a Completion Certificate being issued.',
        'Guidelines para "Guidelines for Payment of Subsidy", clause (b)',
        'installation of standard biogas stoves/burner, and generation of biogas from the biogas plants for its use by the',
      ),
      approvedModels: om(
        'Only MNRE-approved models of prefabricated biogas plants can be selected by an agency, and manufacturers must ensure a useful life of at least 10 years.',
        'Guidelines para "Selection of approved OEMs", clauses (b) and (d)',
        'Only MNRE approved models of prefabricated biogas plants shall be eligible for the selection.',
      ),
      installerKinds: om(
        'Plants built on a turn-key basis are done by installers the agency identifies through a transparent award of work, such as registered Biogas Turn Key Workers, Biogas Mitras, societies or trained entrepreneurs.',
        'Guidelines para "Guidelines for Turn-Key Job Fee", clause (a)(i)',
        'registered Biogas Turn Key Workers (BTKWs) / Biogas Rural Energy Technicians (BRETs)/',
      ),
    },
  },
  {
    ...base,
    id: 'biogas-household-subsidy-payment',
    name: 'Household biogas plant: how the subsidy is paid and what you contribute',
    sector: 'biogas',
    category: 'household_small_plant',
    stage: 'subsidy_payment',
    scheme: 'National Bioenergy Programme, Biogas Programme',
    benefitType: 'subsidy',
    assetTypes: ['household_plant'],
    application: {
      route: 'state_agency',
      selfRegistration: 'not_applicable',
      windowStatus: 'not_announced',
      note: 'The subsidy is a reimbursement-style subsidy paid after commissioning, not an advance grant. Amounts by size are in the separate #2517 records; they are not repeated here. ' + ENDED_NOTE,
    },
    facts: {
      paidAfterCommissioning: om(
        'The central subsidy is credited to the beneficiary bank account only after the plant is completed and commissioned.',
        'Guidelines para "Guidelines for Payment of Subsidy for Biogas Plants (1 to 25 M3)", clause (a)',
        'after completion and commissioning of biogas plants.',
      ),
      loanRoute: om(
        'If the household took a loan for the plant, the subsidy is paid directly into the biogas loan account by direct benefit transfer after commissioning.',
        'Guidelines para "Guidelines for Payment of Subsidy", clause (c)(i)',
        'the CFA/subsidy amount would be disbursed directly to his Bio gas Loan Account of the',
      ),
      selfFundedRoute: om(
        'If the household pays the whole cost itself, the subsidy is credited to its bank account by direct benefit transfer so that it can recover the money spent.',
        'Guidelines para "Guidelines for Payment of Subsidy", clause (c)(ii)',
        'the payment of eligible Subsidy/ CFA amount will be paid directly through DBT',
      ),
      contribution: om(
        'The part of the actual plant cost above the central subsidy may be borne by the beneficiary, the State or others. The guidelines do not fix the beneficiary share.',
        'Guidelines para "Guidelines for Payment of Subsidy", clause (c)(iii)',
        'may be shared/borne by beneficiary/ State etc.',
      ),
    },
  },
  {
    ...base,
    id: 'biogas-household-warranty-complaint',
    name: 'Household biogas plant: five-year warranty, user card, repair complaints and inspection',
    sector: 'biogas',
    category: 'household_small_plant',
    stage: 'warranty_and_repair',
    scheme: 'National Bioenergy Programme, Biogas Programme',
    benefitType: 'service',
    assetTypes: ['household_plant'],
    application: {
      route: 'installer_state_agency_or_portal_complaint',
      selfRegistration: 'portal_complaint_route_named_link_not_read',
      windowStatus: 'not_applicable',
      note: 'Warranty and complaint rules are tied to plants already commissioned under the programme. A complaint route is named in the guidelines; the exact portal page was not read. ' + ENDED_NOTE,
    },
    facts: {
      warranty: om(
        'Manufacturers or developers of prefabricated plants must give a free warranty including operation and maintenance service for five years.',
        'Guidelines para "Guidelines for Turn-Key Job Fee", clause (e)',
        'provide a free warranty including O&M Services for five years to the beneficiaries.',
      ),
      userCard: om(
        'Each beneficiary is to be given a Biogas User\'s Service-cum-Warranty Card that records the five-year free warranty service.',
        'Guidelines para "Guidelines for Turn-Key Job Fee", clause (d)',
        'Each beneficiary of a Biogas Plant will be provided a Biogas User\'s Service-cum-Warranty Card',
      ),
      complaintTime: om(
        'Complaints lodged by beneficiaries are to be attended within a week.',
        'Guidelines para "Guidelines for Turn-Key Job Fee", clause (d)',
        'The complaints lodged by the beneficiaries are to be attended within the specified time period of',
      ),
      complaintPortal: om(
        'The beneficiary can also report a complaint on the Biogas web-portal.',
        'Guidelines para "Guidelines for Turn-Key Job Fee", clause (d)',
        'the beneficiary can report their complaint on the Biogas web-portal.',
      ),
      noRepairMoney: om(
        'MNRE does not give financial assistance for repair of a non-functional biogas plant, so repairs within the warranty are the installer or manufacturer\'s duty.',
        'Guidelines para "Guidelines for Turn-Key Job Fee", clause (d)',
        'MNRE will not provide any financial assistance for repair for non-functional Biogas.',
      ),
      installerDefault: om(
        'If an installer defaults on the five-year warranty, the State agency may blacklist it.',
        'Guidelines para "Guidelines for Turn-Key Job Fee", clause (e)',
        'In case the RET/TKW defaults on the warranty before the period of 5 years, the State PIA/ BDTC may decide to',
      ),
      inspectionAtFiveYears: om(
        'The second part of the installer fee is paid after the fifth year only after a physical inspection of the plant shows the warranty service was met. This is an inspection by the agency, not a charge on the household.',
        'Guidelines para "Guidelines for Turn-Key Job Fee", clause (b)',
        'the service warranty based on the physical inspection of the biogas plant.',
      ),
      geoTag: om(
        'Each plant is to be given unique GPS coordinates and an ID, recorded to prevent duplicate or false claims, and the agency keeps the dates of post-installation service visits during the warranty.',
        'Guidelines para "Guidelines for Record Management of Biogas Plants by PIAs", clause (b)',
        'a unique GPS Coordinates (latitude and longitudes).',
      ),
    },
  },
  {
    ...base,
    id: 'biogas-community-medium-plant',
    name: 'Community, farm or institution biogas plant (above 25 to 2,500 cubic metres): process differences',
    sector: 'biogas',
    category: 'community_or_farm_medium_plant',
    stage: 'inspection',
    scheme: 'National Bioenergy Programme, Biogas Programme',
    benefitType: 'subsidy',
    assetTypes: ['community_plant'],
    application: {
      route: 'state_agency',
      selfRegistration: 'not_found',
      windowStatus: 'not_announced',
      note: 'The guidelines describe agency-led project proposals for medium plants, not a household form. ' + ENDED_NOTE,
    },
    facts: {
      timeline: om(
        'A medium plant must be completed and commissioned within 12 months of the sanction of the project, and in any case within 24 months of the MNRE sanction or in-principle approval.',
        'Guidelines para 9(ii) "Project Completion and Commissioning"',
        'completion and commissioning of projects in all respects should be completed within 12 months from the date',
      ),
      feedstock: om(
        'The implementing agency must make sure enough organic feedstock or waste is available on a sustainable basis for at least 10 years for the plant size.',
        'Guidelines para "Guidelines for Biogas Plant (above 25 M3 to 2500 M3)", clause (a)',
        'sustainable basis at least for 10 years.',
      ),
      thirdPartyInspection: om(
        'The completion package for a medium plant includes a third-party inspection report by an agency selected by MNRE, plus site photographs and a display board naming the beneficiary and the subsidy.',
        'Guidelines para "Guidelines for Biogas Plant (above 25 M3 to 2500 M3)", clause (e)',
        'A third party inspection report by the agency/organization selected by MNRE.',
      ),
      performanceTest: om(
        'A medium plant has to run for 8 consecutive days at an average of 80% of rated capacity, and be recorded over three months at an average of 70%.',
        'Guidelines para "Guidelines for Biogas Plant (above 25 M3 to 2500 M3)", clauses (b) and (c)',
        'operate at an average (taking average 10 hrs per day as standard operating hours) of 80% of its rated capacity',
      ),
      paymentRoute: om(
        'The subsidy for a medium plant is released on a reimbursement basis after successful commissioning, directly to the beneficiary account; agency administrative charges are paid separately.',
        'Guidelines para 10(ii) "Release of Funds"',
        'would be released on re-imbursement basis after successful commissioning of the biogas',
      ),
    },
  },
  {
    ...base,
    id: 'biogas-programme-help-desk',
    name: 'MNRE Biogas Division help desk (institutional contact, not a complaint-tracking system)',
    sector: 'biogas',
    category: 'household_small_plant',
    stage: 'complaint',
    scheme: 'National Bioenergy Programme, Biogas Programme',
    benefitType: 'service',
    assetTypes: ['household_plant', 'community_plant'],
    programme: { period: null, periodEndsOn: null, continuation: null },
    application: {
      route: 'email_or_post_to_division',
      selfRegistration: 'not_applicable',
      windowStatus: 'not_applicable',
      note: 'Use the State agency first. The division address is for questions the State agency cannot settle. Officers\' names and phone numbers on the page are deliberately not copied; the official page lists them.',
    },
    facts: {
      helpDesk: help(
        'The portal lists a Help Desk for the Biogas Programme for plant sizes 1 to 2,500 cubic metres a day, run by the Biogas Division of MNRE at Atal Akshay Urja Bhawan, Lodhi Road, New Delhi 110003.',
        'Portal page "Help Desk", heading and address',
        'Help Desk for Biogas Programme (plant size range from 1 m³ to 2500 m³ per day)',
      ),
      divisionMailbox: help(
        'The division mailbox printed on the page is biogas.mnre[at]gov[dot]in. Check it on the official page before writing to it.',
        'Portal page "Help Desk", line "MNRE Email for Biogas"',
        'MNRE Email for Biogas: biogas.mnre[at]gov[dot]in',
      ),
      stateAgencyList: help(
        'The same help-desk page carries the list of State Programme Implementing Agencies, the first office a household should contact.',
        'Portal page "Help Desk", table heading',
        'List of State Programme Implementing Agencies for MNRE Biogas Programme in the Country',
      ),
    },
  },
];

/**
 * @file issue2517NationalBioenergyBiogasData.js
 * @description Source-grounded records for the National Bioenergy Programme as it touches households, communities and enterprises:
 * the household biogas plant subsidy, medium and community plants, the commercial waste-to-energy route, the programme status
 * after 31 March 2026, the new GOBARdhan scheme, and the State agencies and help desk (#2517).
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from
 * official MNRE and PIB documents (biogas.mnre.gov.in, biourja.mnre.gov.in, gobardhan.sbm.gov.in, static.pib.gov.in). `quote` is a
 * short verbatim extract that was machine-checked against the fetched text. `publishedOn: null` means no date is printed;
 * `dateBasis` then says what is printed. Anything not read is absent, not invented. All records are `pending_review`.
 *
 * Status in one line: Phase-I of the National Bioenergy Programme, including the Biogas Programme, ran from 1 April 2021 to
 * 31 March 2026. No official source read says it continues, so these records are shown as "period ended, continuation not
 * confirmed", never as current. The portal for commercial waste-to-energy proposals says new applications closed on 31 December
 * 2025. A separate scheme, GOBARdhan (Cabinet, 6 August 2026), supports compressed biogas producers; it does not describe a
 * household plant subsidy.
 *
 * Not read: whether small household biogas targets were allocated for 2025-26 or 2026-27 (the allocation file on the portal is a
 * scanned image), the FAQ items on support policy beyond the pages listed, any State top-up order, and the portal's registration
 * form (no registration link is given here). The size bands in Table-I are printed on the portal with the bands in force before
 * 1 April 2023; a corrigendum relabels them, so confirm the band with the State agency.
 */

export const VERIFIED_ON = '2026-12-07';

const OM = 'https://biogas.mnre.gov.in/public/downloadables/MNRE%20Biogas%20Prog%202021%20to%202026%20%20dated%2002_11_2022.pdf';
const OM_BASIS = 'Printed: "Date: 02.11.2022" on the MNRE administrative approval (O.M. No. 300/2/2020-Waste to Energy) with the Biogas Programme guidelines, November 2022.';
const CORR = 'https://biogas.mnre.gov.in/public/downloadables/MNRE_BG_23_24_combined.pdf';
const ABOUT = 'https://biogas.mnre.gov.in/about-the-programmes';
const ABOUT_BASIS = 'No publication date printed on the portal page (the footer shows "Copyright @ 2026"). The page describes the Phase-I programme notified 2 November 2022.';
const HELP = 'https://biogas.mnre.gov.in/help-desk';
const HELP_BASIS = 'No publication date printed on the portal help-desk page.';
const WTE = 'https://gobardhan.sbm.gov.in/whats-new/Waste_to_Energy_Program%20revised%20guidelines.pdf';
const WTE_BASIS = 'Printed: "November - 2022" (month only) on the Waste to Energy Programme guidelines.';
const BIOURJA = 'https://biourja.mnre.gov.in/about-the-programme';
const BIOURJA_BASIS = 'No publication date printed on the portal page; it states a last date of 31.12.2025 for applications.';
const GOB = 'https://static.pib.gov.in/WriteReadData/specificdocs/documents/2026/aug/doc202686946301.pdf';

const mk = (sourceUrl, publishedOn, dateBasis) => (value, locator, quote) => ({ value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn: VERIFIED_ON });
const om = mk(OM, '2022-11-02', OM_BASIS);
const corr = mk(CORR, '2023-05-10', 'Printed: "Dated: 10.05.2023" on the MNRE office memorandum that encloses the corrigendum.');
const about = mk(ABOUT, null, ABOUT_BASIS);
const help = mk(HELP, null, HELP_BASIS);
const wte = mk(WTE, null, WTE_BASIS);
const biourja = mk(BIOURJA, null, BIOURJA_BASIS);
const gob = mk(GOB, '2026-08-06', 'Printed: "06 August 2026" on the PIB document "GOBARdhan: Fuelling Clean Energy and Rural Growth".');

/** Plain meaning of each benefit type, so that a subsidy, a loan and a service are not confused. Definitions, not scheme facts. */
export const BENEFIT_TYPES = Object.freeze({
  subsidy: 'Part of the cost is met by the government and you pay the rest. It is not a free plant.',
  service: 'Help, a facility or information rather than money.',
  loan: 'Money you must repay to a bank. A subsidy may reduce the cost but the loan is still repaid.',
});

export const SAFETY_WARNINGS = Object.freeze([
  'A biogas plant subsidy is paid only after the plant is built, commissioned and certified. Nobody can promise it earlier, and you pay the rest of the cost.',
  'Agents are not needed. Do not pay anyone to "get" a plant, a target or a subsidy. Use only your State agency or an MNRE-approved manufacturer you checked yourself.',
  'Official offices and portals never ask for your OTP, password or bank PIN. Never share them.',
  'This service does not collect Aadhaar, bank details, OTPs or documents.',
]);

/** Boundary read from the Waste to Energy guideline and the Biogas Programme guideline. */
export const SIZE_BANDS = Object.freeze({
  smallMaxM3PerDay: 25,
  mediumMaxM3PerDay: 2500,
});

export const SCALES = Object.freeze(['household_small_plant', 'community_or_farm_medium_plant', 'commercial_waste_to_energy', 'cbg_producer']);

/** CFA Table-I rows as printed on the portal (rupees per plant). Band labels are as printed; see the corrigendum fact. */
export const CFA_TABLE_I = Object.freeze({
  bandsAsPrinted: Object.freeze(['1 m3', '2-4 m3', '6 m3', '8-10 m3', '15 m3', '20-25 m3']),
  rows: Object.freeze({
    hilly_ne_island_sc_st: Object.freeze([17000, 22000, 29250, 34500, 63250, 70400]),
    other: Object.freeze([9800, 14350, 22750, 23000, 37950, 52800]),
  }),
});

const PERIOD_FACT = about(
  'The Biogas Programme is a sub-scheme of the National Bioenergy Programme for FY 2021-22 to FY 2025-26 (Phase-I), which ended on 31 March 2026. The portal page says the programme was continued for that period only.',
  'Section "About the Biogas programme"',
  'MNRE has continued the National Bioenergy Programme for the period from FY 2021-22 to 2025-26.',
);
const PROGRAMME_ENDED = { period: '1 April 2021 to 31 March 2026 (Phase-I)', periodEndsOn: '2026-03-31', continuation: null };
const ENDED_NOTE = 'The Phase-I period ended on 31 March 2026 and no official source read says it continues, so nothing here is shown as open.';
const base = { reviewStatus: 'pending_review', version: 1 };

export const BIOENERGY_RECORDS = [
  {
    ...base,
    id: 'nbp-programme-status',
    name: 'National Bioenergy Programme: Phase-I period, sub-schemes and what has happened since',
    scale: 'all',
    benefitType: 'service',
    administeringBody: 'Ministry of New and Renewable Energy (MNRE), Biogas Division and Bioenergy Group',
    geographicCoverage: 'National programme; delivery through State agencies.',
    programme: PROGRAMME_ENDED,
    application: { route: 'state_agency_or_portal', windowStatus: 'not_announced', note: ENDED_NOTE },
    facts: {
      period: PERIOD_FACT,
      outlay: om(
        'The 2 November 2022 approval sanctions the National Bioenergy Programme Phase-I with an outlay of Rs 858 crore from 1 April 2021 to 31 March 2026.',
        'Paragraph 1 of the administrative approval of 2 November 2022',
        'with the outlay of Rs.858 Crore under Phase-I.',
      ),
      subSchemes: om(
        'The National Bioenergy Programme has three sub-schemes: Waste to Energy (Rs 600 crore), Biomass (Rs 158 crore) and Biogas (Rs 100 crore).',
        'Paragraphs 1 and 4 of the administrative approval of 2 November 2022',
        'Waste to Energy Programme (Programme on Energy from Urban, Industrial and',
      ),
      wteClosed: biourja(
        'The MNRE Bio-Urja portal says the last date for new Biomass and Waste to Energy applications was 31 December 2025 and that further submission of new applications is stopped until further notice.',
        'Notice at the top of the portal page',
        'The last date for submission of Biomass and Waste to Energy applications has closed on 31.12.2025.',
      ),
      phaseIIPending: biourja(
        'Proposals for biomass briquettes, pellets and non-bagasse cogeneration received on or after 10 October 2024 are to be considered only after budget approval under National Bioenergy Programme Phase II. No Phase II approval was found.',
        'Notice at the top of the portal page',
        'would be considered after approval of budget under National Bioenergy Programme Phase II.',
      ),
      successor: gob(
        'The Union Cabinet approved GOBARdhan, a national scheme for compressed biogas, on 6 August 2026, from FY 2026-27 to FY 2035-36 with Ministry of Petroleum and Natural Gas as nodal ministry. It is a different scheme from the MNRE programme in this record.',
        'Section "GOBARdhan: Turning Waste into the Engine of India\'s Growth"',
        'Nodal Ministry: Ministry of Petroleum and Natural Gas (MoPNG)',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the 2022 approval, the Bio-Urja portal and the PIB document of 6 August 2026.' }],
  },
  {
    ...base,
    id: 'nbp-household-biogas',
    name: 'Biogas Programme: subsidy for a small household or farm biogas plant (1 to 25 cubic metres a day)',
    scale: 'household_small_plant',
    benefitType: 'subsidy',
    administeringBody: 'MNRE Biogas Division; State Programme Implementing Agency (PIA), KVIC or NDDB; Biogas Development and Training Centres',
    geographicCoverage: 'States and Union Territories with a PIA (see record nbp-state-pias). Higher rates apply in hilly and North-Eastern States, islands and for SC/ST beneficiaries.',
    programme: PROGRAMME_ENDED,
    application: {
      route: 'pia_via_portal',
      windowStatus: 'not_announced',
      note: 'The guideline says an individual applies through the MNRE biogas portal or app and the PIA processes the application only after it has been allocated a target. No allocation for 2026-27 was read. ' + ENDED_NOTE,
    },
    facts: {
      period: PERIOD_FACT,
      scope: om(
        'The scheme covers small and medium biogas plants for individual users, farmers, poultry units, goshalas, dairies, cooperatives, industries and organisations. Small plants are 1 to 25 cubic metres of biogas a day.',
        'Guidelines section 3, Scope of Biogas Programme',
        'covers setting up of small and medium biogas plants ranging from',
      ),
      eligibility: about(
        'The portal lists three conditions for a small plant: own land or space of about 50-60 square metres, cow dung or other feedstock with regular water supply, and the financial capacity to put in your own share.',
        'Section "Eligibility Criteria"',
        'Beneficiary should have their own land/ space about 50-60 Square meter area for installing small biogas plant',
      ),
      cfa: about(
        'Central assistance per plant: Rs 17,000, 22,000, 29,250, 34,500, 63,250 and 70,400 for the six size bands in hilly and North-Eastern States, islands and for SC/ST; Rs 9,800, 14,350, 22,750, 23,000, 37,950 and 52,800 in all other States and categories. It is a subsidy, not a free plant.',
        'CFA Table, row 1, "CFA Applicable"',
        '17,000 22,000 29,250 34,500 63,250 70,400',
      ),
      higherRateCategories: about(
        'The higher rate applies to hilly and North-Eastern States (Arunachal Pradesh, Assam, Himachal Pradesh, Jammu and Kashmir, Ladakh, Manipur, Meghalaya, Mizoram, Nagaland, Sikkim, Tripura, Uttarakhand), islands, and Scheduled Castes and Scheduled Tribes.',
        'CFA Table, row 1',
        'Island and Scheduled Castes (SC)/ Scheduled Tribes (ST).',
      ),
      sizeBands: corr(
        'An MNRE corrigendum effective 1 April 2023 relabelled the size bands of Table-I. The extracted text shows the new bands as 5-7, 8-13, 14-19 and 20-25 cubic metres, so the band printed on the portal may not match. Confirm your band with the State agency before relying on an amount.',
        'Corrigendum, item 1 (Para 6, Table-I)',
        'The following amendments will be effective from 01.04.2023',
      ),
      toiletAndFilter: about(
        'An extra fixed Rs 1,600 is shown for a plant linked to a sanitary toilet (not for the two largest bands) and Rs 1,600 for a plant linked to an MNRE-approved slurry filter unit.',
        'CFA Table, row 2',
        'Additional fixed Subsidy for Biogas plant if linked with sanitary toilet',
      ),
      turnKeyFee: about(
        'A turn-key job fee of Rs 3,000 per plant (sizes 1 to 10) or Rs 5,000 (sizes 15 to 25) covers construction, supervision, commissioning and a free 5-year trouble-free operation warranty. It applies only to plants built on site, such as fixed-dome Deenbandhu or floating-gasholder KVIC designs, not to prefabricated plants.',
        'CFA Table, row 3',
        '3,000/- per biogas plant for size ranging from 1 to 10',
      ),
      contribution: om(
        'The subsidy is only part of the cost. The remaining balance on the actual cost of the plant may be borne by the beneficiary or shared by the State.',
        'Operational Guidelines, (II)(c)(iii)',
        'the remaining balance fund on actual cost of biogas plant',
      ),
      payment: om(
        'The subsidy is credited to the beneficiary\'s bank account after the plant is completed and commissioned. If the beneficiary took a bank loan for the plant, it is credited to the biogas loan account instead. A loan is repayable.',
        'Operational Guidelines, (II)(a) and (II)(c)',
        'will be disbursed to the beneficiaries of biogas plants by crediting to their Bank Accounts after completion and commissioning',
      ),
      commissioning: om(
        'Commissioning means more than building the tank: it includes laying quality biogas pipeline, a water remover, standard stoves or burners, biogas actually being generated for use, and a Completion Certificate.',
        'Operational Guidelines, (II)(b)',
        'Commissioning of Biagas plant includes laying of quality biogas pipeline, water remover, installation of standard biogas stoves/burner',
      ),
      applyRoute: om(
        'An individual applies through the MNRE biogas portal or android app. The PIA processes the application only after MNRE has allocated it a target for the year, so applying does not guarantee a plant.',
        'Guidelines section 7(i) and Operational Guidelines (I)',
        'The PIA will process such applications only after allocation of targets',
      ),
      priority: om(
        'Agencies are told to cover the maximum number of users, including Scheduled Castes, Scheduled Tribes, forest areas, forest-fringe villages and left-wing-affected areas. This is a priority for coverage, not a separate eligibility condition.',
        'Operational Guidelines, (II)(d)',
        'should cover maximum number of users including the beneficiaries under Scheduled Castes, Scheduled Tribes, Forest Areas',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the 2022 guideline, the Bio-Gas portal page and the 2023 corrigendum.' }],
  },
  {
    ...base,
    id: 'nbp-medium-community-biogas',
    name: 'Biogas Programme: medium and community plants (above 25 to 2500 cubic metres a day, 3 to 250 kW)',
    scale: 'community_or_farm_medium_plant',
    benefitType: 'subsidy',
    administeringBody: 'MNRE Biogas Division, on proposals sent by State Programme Implementing Agencies',
    geographicCoverage: 'National; proposals are sent through the PIA to MNRE round the year while the programme runs.',
    programme: PROGRAMME_ENDED,
    application: {
      route: 'pia_proposal',
      windowStatus: 'not_announced',
      note: 'The proposal is submitted by the PIA, not by an individual. ' + ENDED_NOTE,
    },
    facts: {
      period: PERIOD_FACT,
      submission: about(
        'For plants above 25 up to 2500 cubic metres a day, the proposal is submitted by the PIA to MNRE through the biogas portal, not by the household.',
        'Section "Proposal Submission under Biogas Programme", second item',
        'The proposals for such projects shall be submitted by the PIAs to MNRE round the year through MNRE Biogas web-portal.',
      ),
      cfa: about(
        'Central assistance is capped per kW. For power, up to Rs 45,000 per kW for 3 to 50 kW (no detailed project report needed), Rs 40,000 per kW above 50 to 200 kW and Rs 35,000 per kW above 200 to 250 kW. For thermal or cooling use, half that per kW equivalent.',
        'Table-II, CFA limited to the ceiling limit',
        '3 kW – 50 kW No ₹ 45,000 per kW',
      ),
      specialIncentive: about(
        'An extra 20% over the Table-II assistance for North-Eastern States, islands, registered gaushalas and government-registered gothans, and SC/ST.',
        'Table-II footnote, Special Incentives',
        'An incentive of 20% over and above the CFA mentioned in table-II.',
      ),
      feedstock: om(
        'The agency must make sure enough feedstock is available on a sustainable basis for at least 10 years.',
        'Operational Guidelines, (III)(a)',
        'available on sustainable basis at least for 10 years',
      ),
      timeline: om(
        'Commissioning must be completed within 12 months of sanction and in any case within 24 months of the administrative sanction.',
        'Guidelines section 9(ii)',
        'should be completed within 12 months from the date of Sanction of project',
      ),
      payment: om(
        'Assistance is reimbursed after successful commissioning, directly to the beneficiary\'s account. It is a reimbursement, so the beneficiary funds the plant first.',
        'Guidelines section 10, second item',
        'released on re-imbursement basis after successful commissioning of the biogas',
      ),
      performanceTest: om(
        'The plant is test-run for 8 consecutive days and must average 80% of its rated capacity before it counts as commissioned.',
        'Operational Guidelines, (III)(b)',
        'average (taking average 10 hrs per day as standard operating hours) of 80% of its rated capacity',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the 2022 guideline and the Bio-Gas portal page.' }],
  },
  {
    ...base,
    id: 'nbp-waste-to-energy-commercial',
    name: 'Waste to Energy Programme: commercial and enterprise projects (not household assistance)',
    scale: 'commercial_waste_to_energy',
    benefitType: 'subsidy',
    administeringBody: 'MNRE; Indian Renewable Energy Development Agency (IREDA) as implementing agency',
    geographicCoverage: 'National; project developers apply online.',
    programme: PROGRAMME_ENDED,
    application: {
      route: 'online_portal_developer',
      windowStatus: 'closed',
      note: 'The portal says the last date for new applications was 31 December 2025 and further submission is stopped until further notice. ' + ENDED_NOTE,
    },
    facts: {
      period: PERIOD_FACT,
      objective: wte(
        'The programme supports project developers who generate biogas, BioCNG, power or producer gas from urban, industrial and agricultural waste.',
        'Section 1.2, Objective',
        'support the setting up of Waste to Energy projects for generation of Biogas/ BioCNG/ Power/ producer or syngas',
      ),
      boundary: wte(
        'Biogas plants up to 250 kW of power or up to 2500 cubic metres of biogas a day are covered by the Biogas Programme and are not eligible under Waste to Energy. A household or farm plant therefore does not apply here.',
        'Section 3, item v',
        'shall not be eligible under this programme.',
      ),
      cfa: wte(
        'The standard assistance for a biogas project is Rs 0.25 crore per 12,000 cubic metres a day, up to Rs 5 crore a project. For BioCNG it is Rs 4 crore per 4,800 kg a day from a new plant, up to Rs 10 crore. These are assistance to a developer, not to a household.',
        'Section 2.1, Standard CFA pattern, rows 1 and 2',
        'Rs 0.25 Cr per 12000cum/day',
      ),
      gaushala: wte(
        'Plants run on cattle dung by registered gaushalas (State-registered shelters) get 20% higher assistance than the standard pattern.',
        'Section 2.2 (ii)',
        'will be eligible for 20% higher CFA than Standard CFA pattern',
      ),
      noDoubleClaim: wte(
        'Assistance from any other Central Government Ministry must not be claimed for the same plant.',
        'Section 3, item iii',
        'Central financial assistance from any other Central Govt. Ministry should not be claimed',
      ),
      exclusions: wte(
        'Plants based on waste heat, waste plastics, waste tyres or other polymer waste are not eligible, and municipal-waste-to-power by incineration, gasification or pyrolysis is not supported.',
        'Section 3, items iv and vii',
        'shall not be eligible for CFA.',
      ),
      window: biourja(
        'The portal states that applications are accepted online only, with IREDA as the implementing agency, and that the last date for new applications was 31 December 2025.',
        'Waste to Energy summary, items 1 to 3',
        'Applications/Proposals will be accepted through Online portal only',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the Waste to Energy guideline and the Bio-Urja portal.' }],
  },
  {
    ...base,
    id: 'nbp-gobardhan-cbg-scheme',
    name: 'GOBARdhan (from 6 August 2026): compressed biogas producers, not a household plant subsidy',
    scale: 'cbg_producer',
    benefitType: 'subsidy',
    administeringBody: 'Ministry of Petroleum and Natural Gas (MoPNG)',
    geographicCoverage: 'National; producers register on the GOBARdhan Unified Registration Portal.',
    programme: { period: 'FY 2026-27 to FY 2035-36', periodEndsOn: '2036-03-31', continuation: null },
    application: {
      route: 'registration_portal_producer',
      windowStatus: 'not_announced',
      note: 'A producer obtains a registration number on the GOBARdhan portal; the release read gives no application window and no scheme guideline was read. Support amounts below are as stated in the Cabinet-approval release, not from an operational guideline.',
    },
    facts: {
      period: gob(
        'The scheme will be implemented from FY 2026-27 to FY 2035-36 with an outlay of Rs 23,731 crore.',
        'Section "GOBARdhan: Turning Waste into the Engine of India\'s Growth"',
        'The Scheme will be implemented from FY 2026-27 to FY 2035-36',
      ),
      capitalAssistance: gob(
        'Eligible greenfield compressed biogas projects will get capital assistance of up to Rs 2 crore per tonne per day of installed capacity; brownfield expansions are also eligible. This is for plants that produce compressed biogas at scale, not for a household plant.',
        'Component 3: Capital Assistance',
        'Eligible greenfield CBG projects will receive capital assistance of up to',
      ),
      whoBenefits: gob(
        'The release says capital assistance should widen participation by private developers, MSMEs, cooperatives and rural entrepreneurs.',
        'Component 3: Capital Assistance',
        'private developers, MSMEs, cooperatives and rural entrepreneurs.',
      ),
      creditGuarantee: gob(
        'A credit guarantee covers up to 85% of eligible loans for MSME compressed biogas projects. A guarantee helps a borrower get a loan; the loan is still repayable.',
        'Component 5: Credit Guarantee Support',
        'credit guarantee coverage of up to 85 per cent on eligible loans',
      ),
      registration: gob(
        'Anyone operating or setting up a CBG or Bio-CNG plant can get a registration number on the GOBARdhan Unified Registration Portal, which is required to avail benefits and support from the Ministry of Petroleum and Natural Gas.',
        'Section "GOBARdhan Unified Registration Portal"',
        'The registration number is required to avail benefits and support from MoPNG.',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the PIB document of 6 August 2026.' }],
  },
  {
    ...base,
    id: 'nbp-state-pias-and-help',
    name: 'Who to ask: MNRE Biogas Division and the State Programme Implementing Agencies',
    scale: 'all',
    benefitType: 'service',
    administeringBody: 'MNRE Biogas Division; State Programme Implementing Agencies',
    geographicCoverage: 'The portal lists 34 State, Union Territory and national-level agencies.',
    programme: { period: 'Not tied to a stated scheme period', periodEndsOn: null, continuation: null },
    application: { route: 'help_desk', windowStatus: 'not_announced', note: 'This is a contact record, not an application window. Individual officials\' phone numbers are not copied here; use the portal list.' },
    facts: {
      division: help(
        'The help desk gives the Biogas Division address (Ministry of New and Renewable Energy, Atal Akshay Urja Bhawan, Opp. CGO Complex, Lodhi Road, New Delhi-110003) and the email biogas.mnre[at]gov[dot]in as printed.',
        'Help Desk for Biogas Programme, Biogas Division',
        'MNRE Email for Biogas: biogas.mnre[at]gov[dot]in',
      ),
      piaList: help(
        'The page lists a Programme Implementing Agency for each State and Union Territory with address, contact numbers and email, plus KVIC Mumbai and NDDB Anand at national level. Call the agency of your State before paying anyone.',
        'List of State Programme Implementing Agencies, Sr. No. 1 to 34',
        'List of State Programme Implementing Agencies for MNRE Biogas Programme in the Country',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the Bio-Gas portal help desk.' }],
  },
];

const piaRow = (state, agency, printedState = state) => ({
  state,
  printedState,
  agency,
  sourceUrl: HELP,
  publishedOn: null,
  dateBasis: HELP_BASIS,
  locator: 'List of State Programme Implementing Agencies, row for ' + state,
  quote: agency,
  lastVerifiedOn: VERIFIED_ON,
});

/** State agency names exactly as printed on the portal help-desk page. Meghalaya prints only a web address instead of a name. */
export const STATE_PIAS = [
  piaRow('Andhra Pradesh', 'New & Renewable Energy Development Corporation of AP Ltd (NREDCAP)'),
  piaRow('Arunachal Pradesh', 'Arunachal Pradesh Energy Development Agency (APEDA)'),
  piaRow('Assam', 'Commissionerate of Food & Drugs Administration | Government Of Assam,-FDA'),
  piaRow('Bihar', 'Rural Development Department, Govt. of Bihar'),
  piaRow('Chhattisgarh', 'Chhattisgarh State Renewable Energy Development Agency (CREDA)'),
  piaRow('Goa', 'Directorate of Agriculture - Government Of Goa'),
  piaRow('Gujarat', 'Rural Development Department'),
  piaRow('Haryana', 'Rural Development Department'),
  piaRow('Himachal Pradesh', 'Rural Development Department Himachal Pradesh'),
  piaRow('Jammu and Kashmir', 'Rural Development Department& Panchyati Raj Civil Secretariat'),
  piaRow('Jharkhand', 'Rural Development Department'),
  piaRow('Karnataka', 'Rural Development and Panchayat Raj Department. Government of Karnataka.'),
  piaRow('Kerala', 'Agri Deptt.'),
  piaRow('Madhya Pradesh', 'Madhya Pradesh State Industrial Development Corporation (MPSIDC )'),
  piaRow('Maharashtra', 'Rural Development Department'),
  piaRow('Manipur', 'Rural Development Department'),
  piaRow('Meghalaya', 'http://mnreda.gov.in/'),
  piaRow('Mizoram', 'Department of Animal Husbandry and Veterinary'),
  piaRow('Nagaland', 'Department of Rural Development, Govt. of Nagaland'),
  piaRow('Odisha', 'Odisha Renewable Energy Development Agency (OREDA )'),
  piaRow('Punjab', 'Punjab Energy Development Agency (PEDA)'),
  piaRow('Puducherry', 'Rural Development Department Government of Puducherry'),
  piaRow('Rajasthan', 'Rural Development & Panchayati Raj Department'),
  piaRow('Sikkim', 'Sikkim Renewable Energy Development Agency (SREDA )'),
  piaRow('Tamil Nadu', 'Directorate of Rural Development & Panchyat Raj'),
  piaRow('Telangana', 'Panchayat Raj and Rural Development Government of Telangana'),
  piaRow('Tripura', 'Tripura Renewable Energy Development Agency (TREDA )'),
  piaRow('Uttar Pradesh', 'Uttar Pradesh New and Renewable Energy Development Agency (UPNEDA)'),
  piaRow('Uttarakhand', 'Uttrakhand Renewable Energy, Development Agency (UREDA)'),
  piaRow('West Bengal', 'Panchayat & Rural Development'),
  piaRow('Andaman and Nicobar Islands', 'Directorate of RD, PRIs & ULBs A&N Administration Port Blair'),
  piaRow('Dadra and Nagar Haveli and Daman and Diu', 'Rural Development Department', 'D & N Haveli'),
];

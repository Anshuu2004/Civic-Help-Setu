/**
 * @file issue2489PmKusumSolarisationData.js
 * @description Source-grounded records for PM-KUSUM as an agriculture solarisation scheme: what each component supports, who
 * can take part, who pays what, and what the scheme does and does not promise (#2489).
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from
 * the official documents named in sourceUrl (pmkusum.mnre.gov.in, static.pib.gov.in, pib.gov.in, mnre.gov.in-hosted PIB text and
 * sansad.in, Parliament's own site). `quote` is a short verbatim extract that was machine-checked against the fetched text.
 * `publishedOn: null` means the document prints no date; `dateBasis` then says what is printed. Anything not read is absent,
 * not invented. All records are `pending_review`.
 *
 * Scope note: this is the overview of what the components are and how the money is split. The component-by-component eligibility
 * tests are in #2499 and the per-State application routes are in #2519. Component B appears in the #2465 questionnaire entry
 * (`pm-kusum-component-b-solar-pump`) from the 2024 MNRE annexure; the 2024 annexure is only cited here for the "no State share"
 * option and the feeder rules, which that entry does not carry.
 *
 * Not read: the current comprehensive MNRE guideline notice (the notice page returned HTTP 404 on fetch), the benchmark cost
 * table, any State order, and the live portal (the portal home page is a script shell with no readable text). The original 2019
 * guideline text is the main clause source, so later amendments and the 2026 comprehensive guideline may differ in detail.
 */

export const VERIFIED_ON = '2026-12-07';

const KG = 'https://pmkusum.mnre.gov.in/assets/pdf/KUSUMguidelines.pdf';
const KG_BASIS = 'No publication date printed. This is the original guideline text: its model agreements refer to the "MNRE Scheme notified on 8th March 2019". Amendments followed (PIB, 13 November 2020), and a newer comprehensive guideline notice exists but could not be read.';
const ANNEX24 = 'https://static.pib.gov.in/WriteReadData/specificdocs/documents/2024/aug/doc202487368301.pdf';
const ANNEX24_BASIS = 'The document text prints no date. The PDF file metadata shows creation on 7 August 2024; that is file metadata, not a printed publication date.';
const FAQ22 = 'https://static.pib.gov.in/WriteReadData/specificdocs/documents/2022/jun/doc202261766501.pdf';
const PIB_NOV20 = 'https://www.pib.gov.in/PressReleseDetailm.aspx?PRID=1672580&reg=48&lang=2';
const PIB_DEC20 = 'https://www.pib.gov.in/PressReleseDetailm.aspx?PRID=1678286&reg=48&lang=2';
const PIB_AUG23 = 'https://www.pib.gov.in/PressReleseDetailm.aspx?PRID=1947138&reg=3&lang=2';
const LS1613 = 'https://sansad.in/getFile/lsapps/loksabhaquestions/annex/188/AU1613_pL4wQI.pdf';
const SESSION = 'https://pmkusum.mnre.gov.in/assets/pdf/Session%20on%20Documentation%20and%20Compliance%20under%20the%20PM-KUSUM%20scheme.pdf';

const mk = (sourceUrl, publishedOn, dateBasis) => (value, locator, quote) => ({ value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn: VERIFIED_ON });
const kg = mk(KG, null, KG_BASIS);
const annex = mk(ANNEX24, null, ANNEX24_BASIS);
const faq = mk(FAQ22, '2022-06-17', 'Printed: "June 17, 2022" (MNRE FAQ document).');
const pibNov20 = mk(PIB_NOV20, '2020-11-13', 'Printed: "Posted On: 13 NOV 2020".');
const pibDec20 = mk(PIB_DEC20, '2020-12-04', 'Printed: "Posted On: 04 DEC 2020".');
const pibAug23 = mk(PIB_AUG23, '2023-08-09', 'Printed: "Posted On: 09 AUG 2023".');
const ls = mk(LS1613, '2026-07-29', 'Printed: "ANSWERED ON 29.07.2026", Lok Sabha Unstarred Question No. 1613.');
const session = mk(SESSION, null, 'No publication date printed on the MNRE training slides "Session on Documentation and Compliances under PM-KUSUM".');

/** Plain meaning of each benefit type, so that a subsidy, a loan and earnings are not confused. Definitions, not scheme facts. */
export const BENEFIT_TYPES = Object.freeze({
  subsidy: 'Part of the cost is met by the government and you pay the rest. It is not a free item.',
  income: 'You earn money by selling electricity or renting land. No grant is paid to you for the plant.',
  service: 'You receive power or a facility; the government assistance goes to the State agency or developer, not to you.',
  loan: 'Money you must repay to a bank. A subsidy may reduce the cost but the loan is still repaid.',
});

export const SAFETY_WARNINGS = Object.freeze([
  'PM-KUSUM is not a guaranteed free pump. The farmer pays a share, and pumps are given only through the State agency.',
  'Agents are not needed. Do not pay anyone to "get" a pump or a plant.',
  'Official offices and portals never ask for your OTP, password or bank PIN. Never share them.',
  'This service does not collect Aadhaar, bank details, OTPs or documents. Apply only through your State implementing agency.',
]);

/** Components and the closed split rules the calculator may use. Percentages are read from the facts below. */
export const COMPONENTS = Object.freeze(['A', 'B', 'C-IPS', 'C-FLS']);
export const REGION_GROUPS = Object.freeze(['listed_special', 'other', 'unsure']);
export const STATE_SHARE = Object.freeze(['state_30', 'no_state_share', 'unsure']);
/** Rates per the guideline for Components B and C (individual pump). Each is backed by facts `centralShare`/`farmerShare`. */
export const SPLIT_RULES = Object.freeze({
  other: { state_30: { central: 30, state: 30, farmer: 40 }, no_state_share: { central: 30, state: 0, farmer: 70 } },
  listed_special: { state_30: { central: 50, state: 30, farmer: 20 }, no_state_share: null },
});

/** Cross-references to records that already exist. This file does not duplicate them. */
export const CROSS_REFERENCES = Object.freeze({
  questionnaire: { issue: 2465, recordId: 'pm-kusum-component-b-solar-pump' },
});

const PERIOD = ls(
  'The implementation timeline of PM-KUSUM is extended to 31 March 2027 for all components, according to a Lok Sabha answer of 29 July 2026. It is a parliamentary answer; no MNRE notice of the extension was read.',
  'Answer to part (e)',
  'The implementation timeline of PM KUSUM scheme is extended till 31.03.2027 for all components of the scheme.',
);

const PROGRAMME = { period: 'Up to 31 March 2027', periodEndsOn: '2027-03-31', continuation: null };
const APPLICATION_NOTE = 'No public national self-registration was found. Farmers apply through their State implementing agency (see #2519 for the State routes read). No dated notice that any State is accepting applications today was read, so the window is not announced.';

const base = { programme: PROGRAMME, reviewStatus: 'pending_review', version: 1 };

export const KUSUM_RECORDS = [
  {
    ...base,
    id: 'kusum-a-decentralised-plants',
    name: 'PM-KUSUM Component A: solar or other renewable power plants of 500 kW to 2 MW on farmer land',
    component: 'A',
    benefitType: 'income',
    administeringBody: 'MNRE with State Nodal Agencies; the State electricity distribution company (DISCOM) buys the power',
    geographicCoverage: 'Rural areas near 33/11 kV or similar DISCOM sub-stations, in States that took part. Uptake read only for some States.',
    application: { route: 'discom_invitation', windowStatus: 'not_announced', note: 'The DISCOM invites applications for each sub-station. ' + APPLICATION_NOTE },
    facts: {
      period: PERIOD,
      whoAndSize: kg(
        'Individual farmers, groups of farmers, cooperatives, panchayats, Farmer Producer Organisations and Water User Associations can set up plants of 500 kW to 2 MW. States may allow smaller plants in specific cases.',
        'Section 3.I, Component A, first paragraph',
        'power plants (REPP) of capacity 500 kW to 2 MW will be setup by individual farmers',
      ),
      smallerAndLand: pibNov20(
        'After the first year MNRE allowed plants smaller than 500 kW at State discretion and plants on pasture and marshy land of farmers, besides barren, fallow and agricultural land.',
        'Amendments for Component-A, second and third items',
        'solar power projects smaller than 500 kW may be allowed by States based on techno-commercial feasibility',
      ),
      land: kg(
        'Plants go mainly on barren or uncultivable land. Farmland is allowed only if the panels are raised on stilts with spacing so that farming continues.',
        'Section 3.I, Component A, paragraph on land',
        'would be implemented primarily on Barren / uncultivable land.',
      ),
      selection: kg(
        'The DISCOM notifies how much power each sub-station can take and invites applications. If applications exceed that capacity, bidding on the tariff decides who is selected.',
        'Section 3.I, Component A, paragraphs 2 and 3',
        'shall invite applications from interested beneficiaries for setting up the renewable energy plants',
      ),
      earnings: kg(
        'The DISCOM buys the power under a 25-year agreement. A farmer who cannot raise the equity may let a developer or the DISCOM build the plant and receive lease rent instead.',
        'Section 3.I, Component A, paragraphs 3 and 4',
        'The duration of PPA will be 25 years from Commercial Operation Date (COD) of the project.',
      ),
      incentiveGoesToDiscom: kg(
        'The central incentive of 40 paise per unit (or Rs 6.60 lakh per MW a year, whichever is lower, for five years) is paid to the DISCOM for buying the power. It is not a grant to the farmer.',
        'Section 3.I, Component A, central incentive paragraph',
        'MNRE will provide Procurement Based Incentive (PBI) to the DISCOMs @ 40 paise/kWh',
      ),
      processingFee: session(
        'MNRE training slides say a farmer or developer pays a non-refundable processing fee no higher than Rs 5000 per MW of capacity applied for. Pay it only to the DISCOM or its authorised agency, against a receipt.',
        'Slide "Applications under Component A"',
        'non-refundable processing fee no higher than Rs. 5000 per MW',
      ),
      uptake: ls(
        'The Ministry says availability of farmers\' land and access to low-cost finance are the key factors for uptake of Component A.',
        'Answer to part (b)',
        'the availability of farmers\' land is the key factor for its uptake',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the original guideline, PIB 13 Nov 2020, MNRE training slides and the Lok Sabha answer.' }],
  },
  {
    ...base,
    id: 'kusum-b-standalone-pumps',
    name: 'PM-KUSUM Component B: stand-alone solar agriculture pump',
    component: 'B',
    benefitType: 'subsidy',
    administeringBody: 'MNRE; the State implementing agency (DISCOM, agriculture or minor irrigation department, or another department the State names)',
    geographicCoverage: 'States that took part. Delivery depends on the State share being available.',
    application: { route: 'state_agency', windowStatus: 'not_announced', note: APPLICATION_NOTE },
    facts: {
      period: PERIOD,
      scope: kg(
        'Farmers are supported to install stand-alone solar pumps of up to 7.5 HP to replace diesel pumps in areas without grid supply. Water User Associations and cluster irrigation systems are also covered. Pumps above 7.5 HP may be allowed but the central assistance stays at the 7.5 HP level.',
        'Section 3.II, Component B, first paragraph',
        'standalone solar Agriculture pumps of capacity up to 7.5 HP for replacement of existing diesel Agriculture pumps',
      ),
      newPumps: kg(
        'New pumps are also allowed except in dark zones. In dark or black zones only an existing diesel pump may be converted, and only if micro-irrigation is used to save water.',
        'Section 3.II, Component B, first and dark-zone paragraphs',
        'Installation of new pumps shall also be permitted under this scheme except in dark zone areas.',
      ),
      priority: kg(
        'Small and marginal farmers get priority, and farmers using or adopting micro-irrigation are preferred. Priority is not the same as eligibility.',
        'Section 3.II, Component B, first paragraph',
        'priority would be given to small and marginal farmers.',
      ),
      centralShare: kg(
        'The central financial assistance is 30% of the benchmark cost or the tender cost, whichever is lower. In the North-Eastern States, Sikkim, Jammu and Kashmir, Himachal Pradesh, Uttarakhand, Lakshadweep and the Andaman and Nicobar Islands it is 50%.',
        'Section 3.II, Component B, funding paragraphs',
        'CFA of 30% of the benchmark cost or the tender cost, whichever is lower, of the stand-alone',
      ),
      listedAreas: annex(
        'The 2024 annexure lists the 50% central-share areas as the North-Eastern States, Sikkim, Jammu and Kashmir, Ladakh, Himachal Pradesh, Uttarakhand, Lakshadweep and the Andaman and Nicobar Islands.',
        'Annexure I, item 2), Component B, "Incentive"',
        'Ladakh, Himachal Pradesh and Uttarakhand, Lakshadweep and A&N Islands, CFA of 50%',
      ),
      farmerShare: kg(
        'With a 30% State subsidy the farmer pays the remaining 40% (20% in the 50% central-share areas). Bank finance may let the farmer pay only 10% up front and borrow up to 30% (10% in the listed areas). The loan is repayable. If a State gives more than 30%, the farmer share falls.',
        'Section 3.II, Component B, funding paragraphs',
        'The State Government will give a subsidy of 30%; and the remaining 40% will be provided by the farmer.',
      ),
      noStateShare: annex(
        'The 2024 MNRE annexure says Component B can also run without the 30% State share. Then the central share stays 30% and the farmer bears the remaining 70%.',
        'Annexure I, item 2), Component B, "Incentive"',
        'rest 70% will be borne by the farmer.',
      ),
      vendors: kg(
        'Central agencies run the tender and pick usually three bidders; the State agency selects the beneficiaries and runs the scheme. Vendors must give a 5-year maintenance contract and use indigenous panels and cells.',
        'Section 3.II, Component B, paragraph "Allocation and procurement of pumps"',
        'The selection of beneficiaries and implementation of scheme would be the responsibility of the State Implementation Agency.',
      ),
      groups: pibNov20(
        'For Water User Associations, Farmer Producer Organisations, Primary Agriculture Credit Societies and cluster systems, the central share can cover pump capacity above 7.5 HP, counting up to 5 HP for each person in the group.',
        'Amendments for Component-B, last item',
        'considering upto 5 HP capacity for each individual in the group',
      ),
      stateShareMatters: ls(
        'The Ministry says States with timely and adequate State share have shown progress in installing pumps. A pump therefore depends on the State\'s own funding and demand.',
        'Answer to part (b)',
        'state with timely and adequate state share availability have shown progress for installation of solar pumps',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the original guideline, the 2024 annexure, PIB 13 Nov 2020 and the Lok Sabha answer.' }],
  },
  {
    ...base,
    id: 'kusum-c-individual-pump-solarisation',
    name: 'PM-KUSUM Component C (individual pumps): solarising an existing grid-connected pump',
    component: 'C-IPS',
    benefitType: 'subsidy',
    administeringBody: 'MNRE; the State implementing agency (DISCOM, GENCO or another department the State names)',
    geographicCoverage: 'States that took part, feeder by feeder in the original design.',
    application: { route: 'state_agency', windowStatus: 'not_announced', note: APPLICATION_NOTE },
    facts: {
      period: PERIOD,
      scope: kg(
        'Farmers who already have a grid-connected agriculture pump are supported to solarise it, with solar capacity up to two times the pump rating in kW (a State may set a lower figure, not below the HP rating).',
        'Section 3.III, Component C, first paragraph',
        'individual farmers having grid connected agriculture pump will be supported to solarise pumps.',
      ),
      earnings: kg(
        'The farmer uses the solar power for irrigation and the extra power is sold to the DISCOM at a rate fixed by the State regulator.',
        'Section 3.III, Component C, first paragraph',
        'the excess solar power will be sold to DISCOMs.',
      ),
      centralShare: kg(
        'The central financial assistance is 30% of the benchmark or tender cost of the solar PV part, whichever is lower, and 50% in the listed hill, North-Eastern and island areas.',
        'Section 3.III, Component C, funding paragraphs',
        'CFA of 30% of the benchmark cost or the tender cost, whichever is lower, of the solar PV',
      ),
      farmerShare: kg(
        'With a 30% State subsidy the farmer pays the remaining 40% (20% in the listed areas). Bank finance may let the farmer pay 10% up front and borrow the rest. The loan is repayable.',
        'Section 3.III, Component C, funding paragraphs',
        'The State Government will give a subsidy of 30%; and the remaining 40% will be provided by the farmer.',
      ),
      noStateShare: annex(
        'The 2024 annexure says individual pump solarisation can also be done without the 30% State share, with central share 30% and farmer 70%.',
        'Annexure I, item 2), Component C, "Incentive presently eligible", (a)',
        'Component C (IPS) can also be implemented without State share of 30%.',
      ),
      darkZones: kg(
        'In dark or black zones only existing grid-connected pumps can be solarised, and only if they use micro-irrigation to save water.',
        'Section 3.III, Component C, paragraph on feeders and dark zones',
        'In case of dark zones/black zones only existing grid connected pumps will be solarized',
      ),
      modes: kg(
        'The DISCOM may use net metering, where the pump takes balance power from the grid if needed, or a solar-only mode with surplus fed to the grid.',
        'Section 3.III, Component C, modalities paragraph',
        'the agriculture pump will continue to run at rated capacity taking power from solar',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the original guideline and the 2024 annexure.' }],
  },
  {
    ...base,
    id: 'kusum-c-feeder-level-solarisation',
    name: 'PM-KUSUM Component C (feeder level): solarising an agriculture feeder',
    component: 'C-FLS',
    benefitType: 'service',
    administeringBody: 'MNRE; the State electricity distribution company (DISCOM), which owns the plant or contracts a developer',
    geographicCoverage: 'Agriculture or mixed feeders chosen by the State DISCOM.',
    application: { route: 'discom_state_led', windowStatus: 'not_announced', note: 'The State picks feeders; a farmer does not apply for a feeder plant, but may lease land for it. ' + APPLICATION_NOTE },
    facts: {
      period: PERIOD,
      support: annex(
        'States are supported to solarise agriculture or mixed feeders, and a farmer can lease land for the solar plant and earn lease rent.',
        'Annexure I, item 2), Component C, criteria (b) Feeder Level Solarization',
        'Beneficiary can lease their land for installation of solar power plant to get lease rent.',
      ),
      centralShare: pibAug23(
        'For feeder solarisation the central assistance is Rs 1.05 crore per MW. No State financial share is mandatory, and it can be run in CAPEX or RESCO mode.',
        'Section "Components, Targets & Criteria", Financial Assistance, last paragraph',
        'For agriculture feeder solarization, CFA of Rs 1.05 Crore per MW is provided.',
      ),
      stateShare: pibAug23(
        'The release states that there is no mandatory requirement of financial support from the participating State or Union Territory for feeder solarisation.',
        'Section "Components, Targets & Criteria", Financial Assistance, last paragraph',
        'There is no mandatory requirement of financial support from participating State/UT.',
      ),
      noSurplusSale: pibDec20(
        'Under feeder-level solarisation farmers get reliable daytime solar power for irrigation, but there is no provision to sell surplus power.',
        'Paragraph on objective of Component-C',
        'there is no provision of selling surplus solar power.',
      ),
      stateLed: ls(
        'The Ministry says States with higher subsidies for agriculture feeders are the ones segregating feeders and solarising pumps through feeder-level solarisation.',
        'Answer to part (b)',
        'the states with higher subsidies for agriculture feeders are segregating the feeders',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the 2024 annexure, PIB 2020 and 2023 releases and the Lok Sabha answer.' }],
  },
  {
    ...base,
    id: 'kusum-scheme-status-and-targets',
    name: 'PM-KUSUM: scheme period, demand-driven allocation and the targets that differ by source',
    component: 'all',
    benefitType: 'service',
    administeringBody: 'Ministry of New and Renewable Energy (MNRE) and State Implementing Agencies',
    geographicCoverage: 'National scheme; allocation is State by State.',
    application: { route: 'state_agency', windowStatus: 'not_announced', note: APPLICATION_NOTE },
    facts: {
      period: PERIOD,
      demandDriven: ls(
        'PM-KUSUM is demand driven. MNRE allocates quantities to a State according to the demand the State raises and its performance, and the State implementing agencies carry out the scheme. A farmer cannot rely on a pump being available in a given year.',
        'Answer to parts (a) and (b)',
        'PM-KUSUM is a demand driven scheme. The capacities are allocated based on demand',
      ),
      targetsOriginal: kg(
        'The original guideline names Component A of 10,000 MW, Component B of 17.50 lakh stand-alone pumps and Component C of 10 lakh grid-connected pumps.',
        'Section 2, Approval of the New Scheme for Farmers',
        'Component-B: Installation of 17.50 Lakh Stand-alone Solar Agriculture Pumps',
      ),
      targetsFaq2022: faq(
        'The June 2022 MNRE FAQ names 20 lakh stand-alone pumps for Component B and 15 lakh grid-connected pumps for Component C.',
        'Answer 2',
        'Component-B: Installation of 20 lakh standalone solar powered agricultural pumps',
      ),
      targetsAnnex2024: annex(
        'The 2024 annexure names 14.00 lakh stand-alone pumps for Component B and 35 lakh grid-connected pumps for Component C including feeder-level solarisation. Targets differ by document, so a number here is not a promise of a pump for you.',
        'Annexure I, item 2), Components B and C headings',
        'Component C: Solarisation of 35 Lakh Grid Connected Agriculture Pumps including',
      ),
      evaluation: ls(
        'A third-party evaluation by PTC India is reported to find that solar pump adoption raised farmers\' incomes by around 40%. This is an evaluation finding, not a benefit paid to you.',
        'Answer to part (d)',
        'adoption of solar pumps has led to an increase in farmers\' incomes by around 40%.',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the guideline, the 2022 FAQ, the 2024 annexure and the Lok Sabha answer.' }],
  },
];

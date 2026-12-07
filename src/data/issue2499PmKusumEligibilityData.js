/**
 * @file issue2499PmKusumEligibilityData.js
 * @description Source-grounded eligibility records for each PM-KUSUM component: who may take part, what the land, water-source and
 * pump conditions are, what is excluded, and which conditions are priority rather than eligibility (#2499).
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from
 * the official documents named in sourceUrl (pmkusum.mnre.gov.in, static.pib.gov.in, pib.gov.in and sansad.in, Parliament's own
 * site). `quote` is a short verbatim extract that was machine-checked against the fetched text. `publishedOn: null` means no date
 * is printed; `dateBasis` then says what is printed. Anything not read is absent, not invented. All records are `pending_review`.
 *
 * Scope: eligibility and exclusions only. The funding split and benefit labels are the overview in #2489; the per-State application
 * routes are #2519. The State list for the 50% central share is reused from the #2465 entry `pm-kusum-component-b-solar-pump`
 * (imported by the service), not copied. This file adds facts that entry does not carry: other components, the dark-zone rule,
 * pre-installed systems, priority versus eligibility, and the gaps.
 *
 * Not read: the current comprehensive MNRE guideline (notice page returned HTTP 404), any State eligibility order, the definition
 * of "dark zone" or who declares it, and the live portal. The original 2019 guideline is the main clause source, so later
 * amendments may differ in detail.
 */

export const VERIFIED_ON = '2026-12-07';

const KG = 'https://pmkusum.mnre.gov.in/assets/pdf/KUSUMguidelines.pdf';
const KG_BASIS = 'No publication date printed. This is the original guideline text: its model agreements refer to the "MNRE Scheme notified on 8th March 2019". Amendments followed (PIB, 13 November 2020), and a newer comprehensive guideline notice exists but could not be read.';
const ANNEX24 = 'https://static.pib.gov.in/WriteReadData/specificdocs/documents/2024/aug/doc202487368301.pdf';
const ANNEX24_BASIS = 'The document text prints no date. The PDF file metadata shows creation on 7 August 2024; that is file metadata, not a printed publication date.';
const FAQ22 = 'https://static.pib.gov.in/WriteReadData/specificdocs/documents/2022/jun/doc202261766501.pdf';
const PIB_NOV20 = 'https://www.pib.gov.in/PressReleseDetailm.aspx?PRID=1672580&reg=48&lang=2';
const LS1613 = 'https://sansad.in/getFile/lsapps/loksabhaquestions/annex/188/AU1613_pL4wQI.pdf';
const SESSION = 'https://pmkusum.mnre.gov.in/assets/pdf/Session%20on%20Documentation%20and%20Compliance%20under%20the%20PM-KUSUM%20scheme.pdf';

const mk = (sourceUrl, publishedOn, dateBasis) => (value, locator, quote) => ({ value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn: VERIFIED_ON });
const kg = mk(KG, null, KG_BASIS);
const annex = mk(ANNEX24, null, ANNEX24_BASIS);
const faq = mk(FAQ22, '2022-06-17', 'Printed: "June 17, 2022" (MNRE FAQ document).');
const pibNov20 = mk(PIB_NOV20, '2020-11-13', 'Printed: "Posted On: 13 NOV 2020".');
const ls = mk(LS1613, '2026-07-29', 'Printed: "ANSWERED ON 29.07.2026", Lok Sabha Unstarred Question No. 1613.');
const session = mk(SESSION, null, 'No publication date printed on the MNRE training slides "Session on Documentation and Compliances under PM-KUSUM".');

export const BENEFIT_TYPES = Object.freeze({
  subsidy: 'Part of the cost is met by the government and you pay the rest. It is not a free item.',
  income: 'You earn money by selling electricity or renting land. No grant is paid to you for the plant.',
  service: 'You receive power or a facility; the government assistance goes to the State agency or developer, not to you.',
});

export const SAFETY_WARNINGS = Object.freeze([
  'Meeting a condition below does not mean you will get a pump. Pumps are allotted through the State agency and depend on the State\'s demand and funds.',
  'Do not buy or install a pump before the State agency sanctions it. Systems already installed are not considered.',
  'Agents are not needed. Official offices and portals never ask for your OTP, password or bank PIN.',
  'This service does not collect Aadhaar, bank details, OTPs or documents. Apply only through your State implementing agency.',
]);

export const PATHWAYS = Object.freeze(['A', 'B', 'C-IPS', 'C-FLS']);

/** Reused from #2465 by the service: the record whose `stateRateRule.states` lists the 50% central-share areas. */
export const CROSS_REFERENCES = Object.freeze({
  questionnaire: { issue: 2465, recordId: 'pm-kusum-component-b-solar-pump' },
});

/** Facts the documents read do not contain. Shown to the reader so that a gap is not mistaken for "no condition". */
export const NOT_FOUND_CONDITIONS = Object.freeze([
  'income limit',
  'caste or category condition',
  'age limit',
  'minimum or maximum land size',
  'definition of a dark zone and who declares it',
  'State-specific eligibility orders',
]);
export const NOT_FOUND_NOTE = 'No income limit, caste or category condition, age limit or land-size limit was found in the documents read. States may add their own conditions, so ask your State implementing agency.';

const PERIOD = ls(
  'The implementation timeline of PM-KUSUM is extended to 31 March 2027 for all components, according to a Lok Sabha answer of 29 July 2026. It is a parliamentary answer; no MNRE notice of the extension was read.',
  'Answer to part (e)',
  'The implementation timeline of PM KUSUM scheme is extended till 31.03.2027 for all components of the scheme.',
);
const PROGRAMME = { period: 'Up to 31 March 2027', periodEndsOn: '2027-03-31', continuation: null };
const APPLICATION_NOTE = 'No public national self-registration was found; the State implementing agency receives applications (see #2519). No dated notice that any State is accepting applications today was read, so the window is not announced.';
const base = { programme: PROGRAMME, reviewStatus: 'pending_review', version: 1 };

export const ELIGIBILITY_RECORDS = [
  {
    ...base,
    id: 'elig-b-standalone-pump',
    name: 'Component B (stand-alone solar pump): who, land, water-source and pump conditions',
    component: 'B',
    benefitType: 'subsidy',
    administeringBody: 'MNRE; the State implementing agency (DISCOM, agriculture or minor irrigation department, or another State department)',
    geographicCoverage: 'States that took part; conditions may be tightened by the State.',
    application: { route: 'state_agency', windowStatus: 'not_announced', note: APPLICATION_NOTE },
    facts: {
      period: PERIOD,
      who: kg(
        'Individual farmers are supported. Water User Associations and community or cluster-based irrigation systems are also covered.',
        'Section 3.II, Component B, first paragraph',
        'Water User Associations and community/cluster based irrigation system will also be covered under this component.',
      ),
      purpose: annex(
        'The pump must be installed for irrigation.',
        'Annexure I, item 2), Component B, "Criteria"',
        'Standalone solar pump should be installed for irrigation purpose.',
      ),
      landCondition: annex(
        'The land where the pump will be installed should not have a grid-connected agriculture pump. This is what separates Component B from Component C.',
        'Annexure I, item 2), Component B, "Criteria"',
        'should not have a grid connected agriculture pump.',
      ),
      pumpCondition: kg(
        'The scheme replaces existing diesel agriculture pumps or irrigation systems in off-grid areas. New pumps are also allowed, except in dark zones.',
        'Section 3.II, Component B, first paragraph',
        'Installation of new pumps shall also be permitted under this scheme except in dark zone areas.',
      ),
      darkZone: annex(
        'A new stand-alone solar pump is not allowed in a dark zone. An existing diesel pump there may be converted only if the farmer uses micro-irrigation to save water.',
        'Annexure I, item 2), Component B, "Criteria"',
        'Installation of new standalone solar pump is not allowed in Dark Zone area.',
      ),
      capacity: kg(
        'Pumps of up to 7.5 HP are the norm. A bigger pump may be allowed, but the central assistance stays at the 7.5 HP level.',
        'Section 3.II, Component B, first paragraph',
        'Pumps of capacity higher than 7.5 HP may be allowed, however, the CFA will be limited to the CFA applicable for pump of 7.5 HP.',
      ),
      sizing: annex(
        'The pump size is chosen from the water table in the area, the land covered and the water needed for irrigation.',
        'Annexure I, item 2), Component B, "Criteria"',
        'The size of pump would be selected on the basis of water table in the area, land',
      ),
      groups: pibNov20(
        'For Water User Associations, Farmer Producer Organisations, Primary Agriculture Credit Societies and cluster systems, assistance can cover more than 7.5 HP, counting up to 5 HP for each person in the group.',
        'Amendments for Component-B, last item',
        'considering upto 5 HP capacity for each individual in the group',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the guideline, the 2024 annexure and PIB 13 Nov 2020.' }],
  },
  {
    ...base,
    id: 'elig-c-individual-pump-solarisation',
    name: 'Component C (individual pump solarisation): who, pump and capacity conditions',
    component: 'C-IPS',
    benefitType: 'subsidy',
    administeringBody: 'MNRE; the State implementing agency (DISCOM, GENCO or another State department)',
    geographicCoverage: 'States that took part, feeder by feeder in the original design.',
    application: { route: 'state_agency', windowStatus: 'not_announced', note: APPLICATION_NOTE },
    facts: {
      period: PERIOD,
      pumpCondition: annex(
        'The beneficiary must already have a grid-connected agriculture pump used for irrigation.',
        'Annexure I, item 2), Component C, criteria (a) Individual Pump Solarization',
        'The beneficiary should have grid connected agriculture pumps for irrigation',
      ),
      who: faq(
        'Individual farmers, Water User Associations and community or cluster-based irrigation systems are covered, for existing grid-connected pumps of up to 7.5 HP.',
        'Answers 9 and 10',
        'farmers can solarize their existing grid connected agriculture pumps of capacity up to 7.5 HP',
      ),
      solarCapacity: annex(
        'Solar capacity of up to two times the pump rating in kW is allowed so the farmer can use the power for irrigation and sell the extra to the DISCOM. A State may fix a lower figure.',
        'Annexure I, item 2), Component C, criteria (a)',
        'Solar PV capacity up to two times of pump capacity in kW is allowed',
      ),
      gridConnected: kg(
        'The component applies to farmers already connected to the grid, and is planned feeder by feeder, with States free to set a minimum share of pumps solarised on a feeder.',
        'Section 3.III, Component C, paragraph on feeders',
        'This component will be applicable to farmers already connected to grid.',
      ),
      darkZone: kg(
        'In dark or black zones only existing grid-connected pumps will be solarised, and only if they use micro-irrigation to save water.',
        'Section 3.III, Component C, paragraph on feeders and dark zones',
        'In case of dark zones/black zones only existing grid connected pumps will be solarized',
      ),
      notAlreadySolarised: kg(
        'Pumps already solarised before MNRE sanction are not considered. Do not solarise a pump on your own and expect the subsidy afterwards.',
        'Section 3.III, Component C, "Allocation of solarisation capacity and procurement"',
        'Proposals wherein the pumps are already solarized prior to sanction of MNRE will not be considered',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the guideline, the 2022 FAQ and the 2024 annexure.' }],
  },
  {
    ...base,
    id: 'elig-c-feeder-level-solarisation',
    name: 'Component C (feeder level): a State-led route where the farmer does not apply',
    component: 'C-FLS',
    benefitType: 'service',
    administeringBody: 'State electricity distribution company (DISCOM), supported by MNRE',
    geographicCoverage: 'Agriculture or mixed feeders chosen by the State.',
    application: { route: 'discom_state_led', windowStatus: 'not_announced', note: 'The State and DISCOM choose feeders. ' + APPLICATION_NOTE },
    facts: {
      period: PERIOD,
      whoApplies: annex(
        'States are supported to solarise agriculture or mixed feeders. This is a State-led route, not a farmer application.',
        'Annexure I, item 2), Component C, criteria (b) Feeder Level Solarization',
        'States are supported for solarization of agricultural feeder or mixed feeders.',
      ),
      landLease: annex(
        'A farmer can lease land for the solar plant and earn lease rent.',
        'Annexure I, item 2), Component C, criteria (b)',
        'Beneficiary can lease their land for installation of solar power plant to get lease rent.',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the 2024 annexure.' }],
  },
  {
    ...base,
    id: 'elig-a-power-plant',
    name: 'Component A (500 kW to 2 MW plants): who and land conditions',
    component: 'A',
    benefitType: 'income',
    administeringBody: 'State DISCOM invites applications; State Nodal Agency assists; MNRE funds the DISCOM incentive',
    geographicCoverage: 'Land near a rural sub-station that the DISCOM has notified, in States that took part.',
    application: { route: 'discom_invitation', windowStatus: 'not_announced', note: 'The DISCOM invites applications sub-station by sub-station. ' + APPLICATION_NOTE },
    facts: {
      period: PERIOD,
      who: faq(
        'Individual farmers, groups of farmers, cooperatives, panchayats, Farmer Producer Organisations and Water User Associations.',
        'Answer 4',
        'Individual farmers / group of farmers / cooperatives / panchayats / Farmer Producer',
      ),
      ownLand: annex(
        'The farmer should have his or her own land, preferably within a 5 km radius of the distribution sub-station.',
        'Annexure I, item 2), Component A, "Criteria"',
        'The farmer should have his own land, preferably within the 5 km radius of',
      ),
      landType: kg(
        'Plants go mainly on barren or uncultivable land. Agricultural land is allowed only if the panels are on stilts with spacing so farming continues. In 2020 MNRE also allowed pasture and marshy land.',
        'Section 3.I, Component A, paragraph on land',
        'Agricultural land is also permitted under the scheme provided that solar plants are installed in stilt fashion',
      ),
      uptake: ls(
        'The Ministry says availability of farmers\' land is the key factor for uptake of Component A.',
        'Answer to part (b)',
        'the availability of farmers\' land is the key factor for its uptake',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the guideline, the 2022 FAQ, the 2024 annexure and the Lok Sabha answer.' }],
  },
  {
    ...base,
    id: 'elig-state-rate-areas',
    name: 'State-aware rule: areas with 50% central share (30% elsewhere)',
    component: 'B-and-C',
    benefitType: 'subsidy',
    administeringBody: 'MNRE',
    geographicCoverage: 'The 14 States and Union Territories listed in the 2024 annexure.',
    application: { route: 'state_agency', windowStatus: 'not_announced', note: APPLICATION_NOTE },
    facts: {
      period: PERIOD,
      rateAreas: annex(
        'The central share is 50% instead of 30% in the North-Eastern States, Sikkim, Jammu and Kashmir, Ladakh, Himachal Pradesh, Uttarakhand, Lakshadweep and the Andaman and Nicobar Islands. The expansion of "North Eastern States" into the seven States Arunachal Pradesh, Assam, Manipur, Meghalaya, Mizoram, Nagaland and Tripura is the reading used in the #2465 entry, not a list printed in this annexure.',
        'Annexure I, item 2), Component B, "Incentive"',
        'Ladakh, Himachal Pradesh and Uttarakhand, Lakshadweep and A&N Islands, CFA of 50%',
      ),
      stateDecides: ls(
        'The Ministry says pump numbers are allocated to a State from the demand the State raises, and the State implementing agencies carry out the scheme. State rules on who is chosen therefore differ.',
        'Answer to parts (a) and (b)',
        'The implementation of the scheme is the responsibilities of SIAs.',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the 2024 annexure and the Lok Sabha answer.' }],
  },
  {
    ...base,
    id: 'elig-priority-and-exclusions',
    name: 'Priority is not eligibility: preferences, pre-installed systems and duplicate funding',
    component: 'B-and-C',
    benefitType: 'service',
    administeringBody: 'State implementing agency, under MNRE sanction rules',
    geographicCoverage: 'All States that took part.',
    application: { route: 'state_agency', windowStatus: 'not_announced', note: APPLICATION_NOTE },
    facts: {
      period: PERIOD,
      smallFarmerPriority: kg(
        'Small and marginal farmers get priority. This ranks applicants when there are too many; it is not a condition that rules out other farmers.',
        'Section 3.II, Component B, first paragraph',
        'priority would be given to small and marginal farmers.',
      ),
      microIrrigation: kg(
        'Preference goes to farmers who use or adopt micro-irrigation, to save water. It is a preference, not an eligibility test, except in dark zones where it is a condition for conversions.',
        'Section 3.II, Component B, first paragraph',
        'preference will be given to the farmers using Micro irrigation systems',
      ),
      preInstalled: kg(
        'Proposals for systems already installed or being installed are not considered for approval. Wait for the State agency\'s sanction before buying or installing.',
        'Section 3.II, Component B, paragraph "Allocation and procurement of pumps"',
        'Proposals wherein the systems have already been installed/ under installation will not be considered',
      ),
      duplicateFunding: session(
        'MNRE training slides say the State implementing agency must certify that it has not obtained or applied for grants for the same purpose from another Ministry or Department. This is stated as a duty of the agency; a farmer-level rule on prior benefits was not read.',
        'Slide "Provisions of Allocation under Component-B & C (IPS)", sanction conditions',
        'Concerned SIA will certify that they have not obtained or applied for grants for the same purpose or activity',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the guideline and the MNRE training slides.' }],
  },
];

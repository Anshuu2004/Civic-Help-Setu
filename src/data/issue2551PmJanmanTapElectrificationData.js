/**
 * @file issue2551PmJanmanTapElectrificationData.js
 * @description Source-grounded records for how PM-JANMAN delivers household tap water and electricity to Particularly Vulnerable Tribal
 * Group (PVTG) habitations through convergent departments: mission scope and period, how habitations and households are identified,
 * the tap water route (Jal Jeevan Mission), the grid route (Revamped Distribution Sector Scheme), the off-grid solar route (MNRE New
 * Solar Power Scheme) and the grievance route (#2551).
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from the
 * Ministry of Tribal Affairs operational guidelines (tribal.nic.in), the Ministry's Citizens' Charter (tribal.nic.in), and PIB releases
 * of 27 July, 29 July and 12 August 2026. `quote` is a short verbatim extract machine-checked against the fetched text.
 * `publishedOn: null` means no date is printed; `dateBasis` then says what is printed. Anything not read is absent, not invented.
 * All records are `pending_review`.
 *
 * There is NO universal PM-JANMAN application form for tap or electricity. Households are identified through a habitation survey and
 * facilitated by district and block teams; the benefit is delivered by the Jal Shakti, Power and New and Renewable Energy departments.
 * The guideline period is 2023-24 to 2025-26. PM-JANMAN's own extension was not found in the sources read, so mission-level records
 * show "period ended, continuation not confirmed". Jal Jeevan Mission, through which tap water is delivered, was extended to
 * December 2028 (Cabinet, March 2026, as stated in a PIB release of 27 July 2026); that is not a PM-JANMAN-specific statement.
 *
 * Not read: the Jal Shakti and Power Ministry's own PM-JANMAN circulars, the PM Gati Shakti habitation survey data, State-specific
 * delivery and any beneficiary contribution for tap or grid connection (not stated in the text read).
 */

export const VERIFIED_ON = '2026-12-07';

const OG = 'https://tribal.nic.in/downloads/PM-JANMAN/PM-JANMAN-OperationalGuidelines2024.pdf';
const OG_BASIS = 'Printed: "Dated: 02nd January, 2024" on the forwarding letter (F. No. 18015/28/2022-PVTG(Pt)) of the operational guidelines.';
const CHARTER = 'https://tribal.nic.in/DivisionsFiles/CitizensCharter19052026.pdf';
const CHARTER_BASIS = 'Printed: "May, 2026" on the Ministry of Tribal Affairs Citizens\'/Clients\' Charter; no day printed. The file name carries 19052026.';
const PIB_SOLAR = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2291540';
const PIB_PROGRESS = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2298078';
const PIB_JJM = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2290048';

const mk = (sourceUrl, publishedOn, dateBasis) => (value, locator, quote) => ({ value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn: VERIFIED_ON });
const og = mk(OG, '2024-01-02', OG_BASIS);
const charter = mk(CHARTER, null, CHARTER_BASIS);
const solar = mk(PIB_SOLAR, '2026-07-29', 'Printed: "29 JUL 2026" on the PIB release of the Ministry of New and Renewable Energy (Lok Sabha written reply).');
const progress = mk(PIB_PROGRESS, '2026-08-12', 'Printed: "12 AUG 2026" on the PIB release of the Ministry of Tribal Affairs (Rajya Sabha written reply).');
const jjm = mk(PIB_JJM, '2026-07-27', 'Printed: "27 JUL 2026" on the PIB release of the Ministry of Jal Shakti (Rajya Sabha written reply).');

export const BENEFIT_TYPES = Object.freeze({
  grant: 'Money given for a purpose; not paid back.',
  subsidy: 'Part of the cost is met by the government and you pay the rest.',
  'in-kind': 'You receive an installed item (for example a solar system) instead of money.',
  service: 'A connection, facility or help provided by a department rather than money paid to you.',
  loan: 'Money you must repay to a bank.',
});

export const SAFETY_WARNINGS = Object.freeze([
  'No fee is stated in the sources read and no agent is needed. Do not pay anyone to "enrol" a household.',
  'Official offices and portals never ask for your OTP, password or bank PIN. Never share them.',
  'This service does not collect Aadhaar, bank details, OTPs or documents. Show originals only to the visiting official.',
  'There is no single PM-JANMAN application form for tap or electricity. Beware of websites or messages that offer one.',
]);

export const NEEDS = Object.freeze(['tap_water', 'electricity', 'unsure_what_applies', 'complaint']);
export const CONNECTION_STATES = Object.freeze(['no_connection', 'connection_not_working', 'not_sure']);

const OG_END = Object.freeze({ period: 'Mission period 2023-24 to 2025-26', periodEndsOn: '2026-03-31', continuation: null });
const BODY_MOTA = 'Ministry of Tribal Affairs (nodal), with Jal Shakti, Power and New and Renewable Energy departments delivering the connections';
const COVERAGE = 'Notified PVTG habitations in 18 States and 1 Union Territory (75 PVTG communities). Which habitation is covered depends on the State habitation survey.';
const base = { reviewStatus: 'pending_review', version: 1, history: [], sector: 'pm-janman', administeringBody: BODY_MOTA, geographicCoverage: COVERAGE };

export const PM_JANMAN_RECORDS = [
  {
    ...base,
    id: 'pm-janman-scope',
    name: 'PM-JANMAN: what the mission covers for tap water and electricity, and its period',
    needs: ['tap_water', 'electricity', 'unsure_what_applies'],
    scheme: 'Pradhan Mantri Janjati Adivasi Nyaya Maha Abhiyan (PM-JANMAN)',
    benefitType: 'service',
    programme: OG_END,
    application: {
      route: 'habitation_survey_then_department_delivery',
      selfRegistration: 'not_found',
      windowStatus: 'not_announced',
      note: 'No application window is announced in the sources read. The operational guideline period ended with 2025-26 and no official source read extends PM-JANMAN itself, so ask the District Collector\'s office before relying on it.',
    },
    facts: {
      period: og(
        'The operational guidelines were issued for use during the mission period 2023-24 to 2025-26.',
        'Forwarding letter, second paragraph',
        'implementation during the Mission period (2023-24 to 2025-26).',
      ),
      interventions: og(
        'PM-JANMAN focuses on 11 interventions delivered through 9 line Ministries and Departments, with an outlay of Rs 24,104 crore.',
        'Guidelines para 1.2',
        'Rs.24,104 crore to focus on 11 critical interventions through 9-line',
      ),
      coverage: og(
        'The mission aims to saturate every eligible household and habitation in the 18 States and Union Territories that have a notified PVTG population.',
        'Guidelines para 4.3 "Coverage of the Scheme"',
        'saturate every eligible household and habitation',
      ),
      pvtgScale: progress(
        'The Ministry describes PM-JANMAN as covering 75 PVTG communities in 18 States and one Union Territory, with progress reported on 30 June 2026.',
        'First paragraph of the Rajya Sabha reply',
        'residing in 18 States including Gujarat and one Union Territory.',
      ),
    },
  },
  {
    ...base,
    id: 'pm-janman-identification-route',
    name: 'PM-JANMAN: how habitations and households are identified and who helps you apply',
    needs: ['tap_water', 'electricity', 'unsure_what_applies'],
    scheme: 'Pradhan Mantri Janjati Adivasi Nyaya Maha Abhiyan (PM-JANMAN)',
    benefitType: 'service',
    programme: OG_END,
    application: {
      route: 'district_and_block_teams_facilitate',
      selfRegistration: 'not_found',
      windowStatus: 'not_announced',
      note: 'The guideline gives the application filing role to the District Level Committee and the block team. It does not describe a household self-registration form. No fee or document list is printed for tap or electricity. Period ended 2025-26; continuation not confirmed.',
    },
    facts: {
      habitationSurvey: og(
        'Gaps were found by a physical survey of each PVTG habitation done by State governments and entered on a mobile application on the PM Gati Shakti portal, then cross-checked by Ministries and State departments.',
        'Guidelines para 4.4 "Identification of GAPs"',
        'physical survey of each PVTG habitation, conducted by state',
      ),
      dlcRole: og(
        'The District Level Committee is responsible for registration and filling of applications of eligible beneficiaries of each scheme under the mission.',
        'Guidelines para 6.7.3 District Level Committee, duty (i)',
        'Registration and filling of application of eligible beneficiary of each scheme covered under the mission.',
      ),
      blockTeam: og(
        'Block-level officers, each made nodal for 4-5 habitations by the Collector, identify each family not yet covered and help it file applications.',
        'Guidelines para 6.7.4 Block Level Implementation Team',
        'identify each beneficiary family who has not been saturated with the entitlements and facilitate application filing for the scheme',
      ),
      eligibilityRule: progress(
        'The Ministry says the actual number of beneficiaries depends on the eligibility criteria in the guidelines of each intervention, so there is no single PM-JANMAN eligibility test for tap or electricity.',
        'Rajya Sabha reply, first paragraph',
        'is subjected to eligibility criteria of specific guidelines of concerned interventions as per norms approved.',
      ),
    },
  },
  {
    ...base,
    id: 'pm-janman-tap-water',
    name: 'PM-JANMAN household tap water through Jal Jeevan Mission (Har Ghar Nal)',
    needs: ['tap_water'],
    scheme: 'Jal Jeevan Mission (Ministry of Jal Shakti) under PM-JANMAN',
    benefitType: 'service',
    programme: { period: 'PM-JANMAN guideline: scheme extended till March 2026 for PVTGs; Jal Jeevan Mission itself extended to December 2028', periodEndsOn: '2026-03-31', continuation: jjm(
      'The Ministry of Jal Shakti says the Union Cabinet extended Jal Jeevan Mission to December 2028 in March 2026. This is about the mission in general, not a PM-JANMAN-specific extension.',
      'Release text, paragraph on JJM 2.0',
      'the Union Cabinet has approved the extension of JJM period up to December 2028',
    ) },
    application: {
      route: 'gram_panchayat_or_village_water_committee_and_state_department',
      selfRegistration: 'not_found',
      windowStatus: 'not_applicable',
      note: 'Tap water is a service delivered by the State rural water department; no beneficiary payment is stated in the text read. Report a missing or non-working tap to the Gram Panchayat or village water committee first; see the separate Jal Jeevan Mission tap guide (#2552) for the complaint workflow.',
    },
    facts: {
      mandate: og(
        'The modification for Jal Jeevan Mission is Har Ghar Nal (a tap in every home) for all PVTG villages and habitations.',
        'Guidelines annexure of modifications, item 3(i), Jal Jeevan Mission',
        'Provision of Har Ghar Nal for all PVTG villages and habitations',
      ),
      smallHabitations: og(
        'A single-point community water connection is provided for PVTG villages or habitations with fewer than 20 households.',
        'Guidelines annexure of modifications, item 3(ii), Jal Jeevan Mission',
        'single point community connection for PVTG villages / habitation having less than 20 households.',
      ),
      cost: og(
        'The norms for tap water cost are "as per actual cost" under the scheme; no fixed amount or household contribution is printed.',
        'Guidelines annexure of modifications, item 3(iii), Jal Jeevan Mission',
        'Norms may be decided as per actual cost.',
      ),
      outputTarget: og(
        'The mission outcome table sets a target of 2,500 habitations or villages inhabited by PVTG equipped with pipe water connectivity and functional household tap connection.',
        'Guidelines outcome framework, Outcome 3',
        '2500 habitations/villages Number of FHTCs provided',
      ),
    },
  },
  {
    ...base,
    id: 'pm-janman-grid-electrification',
    name: 'PM-JANMAN household grid electricity connection (Revamped Distribution Sector Scheme)',
    needs: ['electricity'],
    scheme: 'Revamped Distribution Sector Scheme (RDSS, Ministry of Power) under PM-JANMAN',
    benefitType: 'service',
    programme: { period: null, periodEndsOn: null, continuation: null },
    application: {
      route: 'verification_by_discom_and_state_nodal_team',
      selfRegistration: 'not_found',
      windowStatus: 'not_announced',
      note: 'The guideline says identified households are funded after verification and that the Ministry would formulate a simplified process. The household contribution is not stated in the text read. The scheme is described as ongoing in a PIB release of 29 July 2026, without a new end date.',
    },
    facts: {
      eligibleAfterVerification: og(
        'All identified PM-JANMAN beneficiary households for an on-grid connection are eligible for RDSS funding after verification, irrespective of the usual RDSS eligibility criteria for State and DISCOM.',
        'Guidelines annexure of modifications, item 9, House Energization under RDSS',
        'shall be eligible for funding under RDSS, after verification',
      ),
      progressSanctioned: solar(
        'Ministry of Power information: works for PVTG households identified under PM-JANMAN were sanctioned in 13 States for grid connections to 1,39,126 PVTG households.',
        'Release text, paragraph on RDSS',
        'have been sanctioned in 13 States for providing on grid connectivity to 1,39,126 PVTG households',
      ),
      progressElectrified: solar(
        'On 24 July 2026 the Ministry of Power reported 1,38,620 PVTG households as electrified under this route. This is a count reported by the Ministry, not a statement about any one household.',
        'Release text, paragraph on RDSS',
        'As on 24.07.2026, 1,38,620 households belonging to PVTG have been electrified.',
      ),
      onlyWhereFeasible: solar(
        'States are supported for grid electrification of unelectrified households under the ongoing RDSS wherever feasible.',
        'Release text, paragraph on RDSS',
        'under the ongoing Revamped Distribution Sector Schemes (RDSS), wherever feasible.',
      ),
    },
  },
  {
    ...base,
    id: 'pm-janman-solar-offgrid',
    name: 'PM-JANMAN off-grid solar electricity for households where grid is not feasible (MNRE New Solar Power Scheme)',
    needs: ['electricity'],
    scheme: 'New Solar Power Scheme (Ministry of New and Renewable Energy) under PM-JANMAN and DAJGUA',
    benefitType: 'in-kind',
    programme: { period: null, periodEndsOn: null, continuation: null },
    application: {
      route: 'verification_by_state_nodal_team',
      selfRegistration: 'not_found',
      windowStatus: 'not_announced',
      note: 'Installed by the implementing agency in habitations identified by the Ministry of Tribal Affairs. The central share is 100% of a cost cap; any further cost, if any, is not described in the text read. No registration link was read.',
    },
    facts: {
      purpose: solar(
        'The scheme electrifies unelectrified households in PVTG and tribal habitations through off-grid solar systems where grid supply is not techno-economically feasible.',
        'Release text, first paragraph',
        'where electricity supply through grid is not techno-economically feasible',
      ),
      cfa: solar(
        'The central share is 100% for a 0.3 kW solar off-grid system: Rs 50,000 per household or the actual cost, whichever is lower.',
        'Release text, component table row 1',
        'Provision of 0.3 kW Solar off-grid system for Tribal and PVTG HHs Rs. 50,000 per HH or as per actual cost whichever is lower',
      ),
      target: solar(
        'The scheme provides for one lakh unelectrified households in tribal and PVTG areas identified by the Ministry of Tribal Affairs.',
        'Release text, paragraph after the table',
        'electrification of One Lakh un-electrified households (HHs) in Tribal and PVTG areas identified by Ministry of Tribal Affairs',
      ),
      progress: solar(
        'As on 30 June 2026, 11,838 households were reported electrified through solar off-grid systems in different States.',
        'Release text, paragraph after the table',
        '11,838 households are reported to be electrified through solar off-grid systems',
      ),
      noDoubleCover: og(
        'Houses to be electrified off-grid by MNRE are done after verification that they were not already covered under Saubhagya.',
        'Guidelines annexure of modifications, item 9',
        'after verification that they have not been covered under SAUBHAGYA',
      ),
    },
  },
  {
    ...base,
    id: 'pm-janman-grievance-route',
    name: 'PM-JANMAN: where to lodge a grievance',
    needs: ['complaint'],
    scheme: 'Ministry of Tribal Affairs grievance redress',
    benefitType: 'service',
    programme: { period: null, periodEndsOn: null, continuation: null },
    application: {
      route: 'online_grievance_portal',
      selfRegistration: 'not_applicable',
      windowStatus: 'not_applicable',
      note: 'The Charter points to the central grievance portal and names a Grievance Redressal Officer for the PM-JANMAN (PVTG) division. Names and phone numbers are on the official Charter and were deliberately not copied here.',
    },
    facts: {
      portal: charter(
        'The Ministry\'s Citizens\' Charter says a grievance is to be lodged online on the central public grievance portal, pgportal.gov.in.',
        'Charter section "Grievance Redress Mechanism"',
        'The grievance shall be lodged online on the following link:',
      ),
      gro: charter(
        'Grievances are processed by Grievance Redressal Officers by subject matter, and appeals go to Sub-Appellate Authorities; the Charter lists an officer for the PM-JANMAN (PVTG) division.',
        'Charter section "Grievance Redress Mechanism", table',
        'The grievance will be processed by Grievance Redressal Officers (GROs) as',
      ),
    },
  },
];

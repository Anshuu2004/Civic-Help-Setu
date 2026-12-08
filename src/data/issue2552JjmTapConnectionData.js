/**
 * @file issue2552JjmTapConnectionData.js
 * @description Source-grounded records for Jal Jeevan Mission (JJM) household tap connections: programme status after the March 2026
 * extension, what a household tap connection is (a service, not a cash or asset subsidy), the Gram Panchayat and village water
 * committee role, village-level community contribution, water quality testing, and complaint and escalation routes (#2552).
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from the
 * JJM Operational Guidelines of December 2019 (jaljeevanmission.gov.in), the JJM portal home page, and PIB releases of the Ministry of
 * Jal Shakti dated 10 March, 22 March and 27 July 2026. `quote` is a short verbatim extract machine-checked against the fetched
 * text (the 2019 PDF's text layer drops some letter pairs such as "ti", so quotes avoid those words). `publishedOn: null` means no
 * date is printed; `dateBasis` then says what is printed. Anything not read is absent, not invented. All records are `pending_review`.
 *
 * IMPORTANT: the JJM 2.0 Operational Guidelines (released 22 March 2026, Operational-Guidelines-JJM-2.pdf on the JJM portal) are an
 * image-only scan with no text layer, so they could NOT be read. Rules read only from the December 2019 guidelines (community
 * contribution, water quality surveillance, grievance wording) may have been revised. Those records are therefore shown as "period
 * ended, continuation not confirmed" and never as current. Rules confirmed by the 2026 PIB releases are shown as current.
 *
 * There is no household application form or fee found for a JJM tap connection: the Mission works through village planning by the
 * Gram Panchayat. No toll-free number was printed in the text read; none is given here.
 */

export const VERIFIED_ON = '2026-12-07';

const G19 = 'https://jaljeevanmission.gov.in/sites/default/files/guideline/JJM_Operational_Guidelines.pdf';
const G19_BASIS = 'Printed on the cover: "December, 2019" (Operational Guidelines for the Implementation of Jal Jeevan Mission, Har Ghar Jal).';
const HOME = 'https://jaljeevanmission.gov.in/';
const HOME_BASIS = 'No publication date printed; the portal home page lists material up to September 2026 and was read on 2026-12-07.';
const PIB_CAB = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2237548';
const PIB_GUIDE = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2243565';
const PIB_JUL = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2290048';

const mk = (sourceUrl, publishedOn, dateBasis) => (value, locator, quote) => ({ value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn: VERIFIED_ON });
const g19 = mk(G19, null, G19_BASIS + ' Month only; no day is printed.');
const home = mk(HOME, null, HOME_BASIS);
const cab = mk(PIB_CAB, '2026-03-10', 'Printed: "10 MAR 2026" on the PIB release of the Union Cabinet decision.');
const guide = mk(PIB_GUIDE, '2026-03-22', 'Printed: "22 MAR 2026" on the PIB release of the Ministry of Jal Shakti.');
const jul = mk(PIB_JUL, '2026-07-27', 'Printed: "27 JUL 2026" on the PIB release of the Ministry of Jal Shakti (Rajya Sabha written reply).');

export const BENEFIT_TYPES = Object.freeze({
  grant: 'Money given for a purpose; not paid back.',
  subsidy: 'Part of the cost is met by the government and you pay the rest.',
  'in-kind': 'You receive an item instead of money.',
  service: 'A connection, supply or help provided through a public system. You do not receive money or an asset to keep.',
  loan: 'Money you must repay to a bank.',
});

export const SAFETY_WARNINGS = Object.freeze([
  'A JJM tap connection is a public service, not a cash payment. Nobody can sell you a place on a list. Do not pay agents or middlemen.',
  'No household application fee was found in the sources read. Pay only what your Gram Panchayat or village water committee records openly, and ask for a receipt.',
  'Official offices and portals never ask for your OTP, password or bank PIN. Never share them.',
  'This service does not collect Aadhaar, bank details, OTPs or documents. It also does not log in to any JJM portal on your behalf.',
]);

export const ISSUES = Object.freeze(['no_tap_connection', 'tap_not_working', 'water_quality_concern', 'contribution_demand']);
export const VILLAGE_KINDS = Object.freeze(['hilly_forest_ne_himalayan_or_majority_sc_st', 'other']);

const JJM_ACTIVE = Object.freeze({ period: 'Extended to December 2028 (JJM 2.0)', periodEndsOn: '2028-12-31', continuation: null });
const G19_ONLY = Object.freeze({ period: 'Rules from the December 2019 guidelines; the JJM 2.0 guidelines of 22 March 2026 could not be read', periodEndsOn: '2026-03-21', continuation: null });
const BODY = 'Department of Drinking Water and Sanitation, Ministry of Jal Shakti; delivered by State rural water departments with Gram Panchayats and village water committees';
const COVERAGE = 'All rural households of India, delivered State by State. Drinking water is a State subject, so planning and operation sit with the State or UT government.';
const base = { reviewStatus: 'pending_review', version: 1, history: [], sector: 'jal-jeevan-mission', administeringBody: BODY, geographicCoverage: COVERAGE, scheme: 'Jal Jeevan Mission (Har Ghar Jal)' };

export const JJM_RECORDS = [
  {
    ...base,
    id: 'jjm-programme-status',
    name: 'Jal Jeevan Mission 2.0: extension to December 2028 and what "Har Ghar Jal" now requires',
    issues: ['no_tap_connection', 'tap_not_working', 'water_quality_concern', 'contribution_demand'],
    benefitType: 'service',
    programme: JJM_ACTIVE,
    application: {
      route: 'gram_panchayat_and_state_rural_water_department',
      selfRegistration: 'not_found',
      windowStatus: 'not_applicable',
      note: 'No household application window exists to open or close; connections are planned village by village. The JJM portal login seen on ejalshakti.gov.in asks for an OTP and is for officials; do not use it for a complaint.',
    },
    facts: {
      extension: cab(
        'On 10 March 2026 the Union Cabinet extended Jal Jeevan Mission to December 2028 (JJM 2.0), raising the total outlay to Rs 8.69 lakh crore.',
        'Release headline and first paragraph',
        'Cabinet approves extension of Jal Jeevan Mission (JJM) period up to December 2028',
      ),
      guidelinesReleased: guide(
        'The Department of Drinking Water and Sanitation released the Operational Guidelines of JJM 2.0 on 22 March 2026. The text of those guidelines was not machine-readable and was not read for these records.',
        'Release text, first paragraph',
        'released the Operational Guidelines of Jal Jeevan Mission (JJM) 2.0',
      ),
      harGharJalDeclaration: cab(
        'A Gram Panchayat is to certify completion of works and declare itself "Har Ghar Jal" only when the State has confirmed that proper in-village operation and maintenance arrangements are in place.',
        'Release text, paragraph on Sujalam Bharat and Jal Arpan',
        'only upon confirmation that adequate in-village operation and maintenance mechanisms have been established by the State Government.',
      ),
      aimAllHouseholds: cab(
        'JJM 2.0 aims to certify all Gram Panchayats as "Har Ghar Jal" by providing tap water to all 19.36 crore rural households by December 2028.',
        'Release text, paragraph beginning "JJM 2.0 would facilitate"',
        'by provisioning tap water connection to all the 19.36 Crore rural households',
      ),
      coverageCount: jul(
        'As reported by States on 18 July 2026, around 15.89 crore of 19.36 crore rural households (82.09%) had tap water at home. This is a national count and says nothing about any single village.',
        'Release text, paragraph on progress since launch',
        'around 15.89 Crore (82.09%) households are reported to have tap water supply in their homes',
      ),
      stateSubject: jul(
        'The Ministry says drinking water is a State subject: planning, approval, implementation and operation and maintenance lie with the State or UT government, and the Centre gives technical and financial support.',
        'Release text, paragraph on O&M policy',
        'is a state subject, and hence, the responsibility of planning, approval,',
      ),
    },
  },
  {
    ...base,
    id: 'jjm-household-tap-service',
    name: 'JJM household tap connection: what it is, the service level, and why it is not a cash subsidy',
    issues: ['no_tap_connection', 'tap_not_working'],
    benefitType: 'service',
    programme: JJM_ACTIVE,
    application: {
      route: 'village_planning_through_gram_panchayat',
      selfRegistration: 'not_found',
      windowStatus: 'not_applicable',
      note: 'No individual connection request form, fee or document list was found in the sources read. Ask your Gram Panchayat or village water committee whether your household is in the village plan.',
    },
    facts: {
      definition: g19(
        'A Functional Household Tap Connection (FHTC) is a tap connection to a rural household for providing drinking water in adequate quantity of prescribed quality on a regular basis. It is a water service, not money or an asset given to the household.',
        'Guidelines glossary entry "Functional Household Tap Connection [FHTC]"',
        'A tap connection to a rural household for providing drinking water in adequate quantity of prescribed quality on regular basis.',
      ),
      serviceLevel: jul(
        'The Ministry states the service goal as potable water of 55 litres per capita per day, of the prescribed quality (BIS 10500), regularly and on a long-term basis.',
        'Release text, first paragraph',
        '55 litres per capita per day',
      ),
      everyRuralHousehold: jul(
        'The stated purpose is to enable every rural household in the country to have assured potable water through a tap connection.',
        'Release text, first paragraph',
        'every rural household in the country to have assured potable water',
      ),
    },
  },
  {
    ...base,
    id: 'jjm-gram-panchayat-vwsc-role',
    name: 'Gram Panchayat and village water committee: planning, handover and who to ask first',
    issues: ['no_tap_connection', 'tap_not_working', 'water_quality_concern', 'contribution_demand'],
    benefitType: 'service',
    programme: JJM_ACTIVE,
    application: {
      route: 'gram_panchayat_or_vwsc',
      selfRegistration: 'not_found',
      windowStatus: 'not_applicable',
      note: 'The Gram Panchayat or its water committee is the first local office. The role of the Gram Panchayat is confirmed by the 2026 PIB releases; the 2019 guideline detail on the Gram Sabha is flagged as possibly revised.',
    },
    facts: {
      handoverTrialRun: jul(
        'A handbook launched under Jal Arpan requires a 15-day trial run involving Gram Panchayats, village water committees or Pani Samiti members for a smooth handover of water supply schemes.',
        'Release text, paragraph on Jal Arpan',
        'The handbook mandates a 15-day trial run involving Gram Panchayats (GPs)/ Village Water & Sanitation Committees (VWSCs)/ Pani Samiti members',
      ),
      localRole: g19(
        'The 2019 guidelines say that within villages the local community, Gram Panchayat or its sub-committee (VWSC, Paani Samiti or User Group) plays the key role for operation and maintenance, cost recovery and good governance.',
        'Guidelines chapter on implementation, para on role of the Gram Panchayat',
        'plays the key role for O&M, cost recovery, and good governance.',
      ),
      gramSabha: g19(
        'In the 2019 guidelines the Gram Sabha decides the type of water supply scheme for the village from options supplied by the State rural water department.',
        'Guidelines chapter 6 (Implementation), scheme cycle',
        'The Gram Sabha would decide the type of water supply scheme to be provided in the village',
      ),
      villageActionPlan: g19(
        'The Village Action Plan is the plan prepared by the Gram Panchayat or its sub-committee for the village water supply.',
        'Guidelines glossary entry "Village Action Plan (VAP)"',
        'Plan prepared by Gram Panchayat and/ or its sub-committee, i.e. VWSC/ Paani',
      ),
    },
  },
  {
    ...base,
    id: 'jjm-community-contribution',
    name: 'Village community contribution to capital cost (December 2019 rule; may have been revised by JJM 2.0)',
    issues: ['contribution_demand'],
    benefitType: 'service',
    programme: G19_ONLY,
    application: {
      route: 'gram_panchayat_records_contribution_openly',
      selfRegistration: 'not_applicable',
      windowStatus: 'not_applicable',
      note: 'The 2019 contribution is a village-level share of in-village infrastructure cost, not an individual connection fee. The JJM 2.0 guidelines were not machine-readable, so confirm the present rule with the Gram Panchayat and the State rural water department before paying anything.',
    },
    facts: {
      percent: g19(
        'Under the 2019 guidelines, communities contribute 5% of the capital cost of in-village piped water infrastructure (in cash, kind or labour) in hilly and forested areas, North-East and Himalayan States and villages with more than 50% SC or ST population, and 10% in other villages.',
        'Guidelines para 6.1.2 "Community contribution"',
        'communities will contribute 5% of the capital cost in cash and/ or kind and/ or labour',
      ),
      willingness: g19(
        'Willingness and contribution from at least 80% of households of the village is a pre-requisite for taking up a scheme under the 2019 guidelines.',
        'Guidelines para 6.1.2 "Community contribution"',
        'from at least 80% households of the village is a pre-requisite for taking up water supply scheme.',
      ),
      instalmentsAndExemption: g19(
        'The Gram Panchayat or its committee may allow households to pay in instalments, and may consider exempting poor, infirm, divyangjan or widow households with no steady income; the guideline calls exemption an exception.',
        'Guidelines para 6.1.2 "Community contribution"',
        'may allow individual households to pay in installments.',
      ),
      register: g19(
        'Contributions in kind or labour are valued, entered with the cash contribution in a separate register kept by the Gram Panchayat or its committee, and may be audited.',
        'Guidelines para 7.11 "Community contribution"',
        'will be entered and maintained in a separate register by GP',
      ),
    },
  },
  {
    ...base,
    id: 'jjm-water-quality-testing',
    name: 'Water quality testing: department laboratories and village field test kits (December 2019 rule; may have been revised)',
    issues: ['water_quality_concern'],
    benefitType: 'service',
    programme: G19_ONLY,
    application: {
      route: 'gram_panchayat_vwsc_then_district_laboratory',
      selfRegistration: 'not_applicable',
      windowStatus: 'not_applicable',
      note: 'The guideline describes testing done by the department and by trained village women. It does not describe a household request form for a sample test in the text read.',
    },
    facts: {
      monitoring: g19(
        'Water quality monitoring is laboratory and field testing of samples from water sources and household taps by the agency responsible for rural water supply, under a uniform protocol.',
        'Guidelines glossary entry "Water Quality Monitoring"',
        'Laboratory and field testing of water samples collected from water sources and FHTCs by the agency responsible for rural water supply',
      ),
      surveillance: g19(
        'Water quality surveillance is done by the local community, Gram Panchayat or its committee, or schools using Field Test Kits, to find risks to health.',
        'Guidelines glossary entry "Water Quality Surveillance"',
        'undertaken by local community, Gram Panchayat and/ or its sub-committee, i.e. VWSC/ Paani Samiti/ User Group, etc. or Schools using Field Test Kits (FTKs)',
      ),
      fiveWomen: g19(
        'Every Gram Panchayat or its committee is to identify and train five women in every village to do water quality surveillance.',
        'Guidelines chapter 10 "Water Quality Monitoring & Surveillance"',
        'is to identify and train five women in every village to undertake surveillance activities.',
      ),
      referral: g19(
        'Field Test Kits are used at Gram Panchayat level and positively tested samples are referred to the nearby water quality testing laboratory for confirmation.',
        'Guidelines chapter 10, surveillance activities, item (i)',
        'refer the positively tested samples to the nearby water quality testing laboratory for confirmation',
      ),
    },
  },
  {
    ...base,
    id: 'jjm-complaint-escalation',
    name: 'Non-working tap or water complaint: who is responsible and how a complaint can be escalated',
    issues: ['tap_not_working', 'water_quality_concern', 'no_tap_connection', 'contribution_demand'],
    benefitType: 'service',
    programme: G19_ONLY,
    application: {
      route: 'gram_panchayat_then_district_state_water_mission_then_national_office',
      selfRegistration: 'not_applicable',
      windowStatus: 'not_applicable',
      note: 'The 2019 guidelines say communities are to be empowered to file grievances through a dedicated toll-free number and online portal, but no number or link is printed in the text read, so none is given here. The escalation order shown in the app is built from the offices the guidelines name; it is not an official complaint procedure.',
    },
    facts: {
      grievanceRoute: g19(
        'The 2019 guidelines say the community will be empowered to file grievances with the District or State Water and Sanitation Mission through a dedicated toll-free number, online portal and similar means. No number or link is printed there.',
        'Guidelines chapter 6, community role, last sentence',
        'The community will be empowered to file grievances with respective DWSM/ SWSM through a dedicated toll free number, online portal, etc.',
      ),
      responsibility: g19(
        'The community is to be responsible for managing, operating and maintaining in-village water supply infrastructure, which is why a non-working tap is first raised locally.',
        'Guidelines chapter 6, community role',
        'will be responsible to manage, operate and maintain their in-village water supply infrastructure.',
      ),
      ombudsman: g19(
        'A State may create an independent regulator that also acts as a water supply ombudsman where an aggrieved user can seek redress. Whether any State has done so was not checked.',
        'Guidelines chapter on utility-based approach',
        'so that any aggrieved user can approach it for redressal of her/ his grievances.',
      ),
      functionality: g19(
        'The guidelines define a functionality assessment as a sample-survey assessment of whether rural household tap connections work.',
        'Guidelines glossary entry "Functionality Assessment"',
        'An assessment of functionality of rural household tap connections based on sample survey.',
      ),
      nationalOffice: home(
        'The JJM portal lists the Office of Mission Director, National Jal Jeevan Mission, in the Department of Drinking Water and Sanitation, New Delhi, as the national contact. Phone and email on the page were not copied; check the page.',
        'Portal home page footer "Contact Us"',
        'Office of Mission Director National Jal Jeevan Mission (NJJM)',
      ),
    },
  },
];

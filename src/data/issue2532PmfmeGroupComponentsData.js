/**
 * @file issue2532PmfmeGroupComponentsData.js
 * @description Source-grounded records for the PMFME components that sit around SHG seed capital: common infrastructure, common
 * incubation centres, branding and marketing, capacity building, and the helpdesk route (#2532).
 *
 * Seed capital itself (Rs 40,000 per member, federation route) and the individual credit-linked subsidy are NOT repeated here; see
 * the sibling record set for #2512 (pmfme-shg-seed-capital, pmfme-individual-credit-linked-subsidy). This file only adds
 * the group-level and service components.
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from the
 * PMFME Scheme Guidelines PDF and FAQ PDF on pmfme.mofpi.gov.in, the MoFPI scheme page, and a PIB release of 22 May 2026.
 * `publishedOn: null` means no publication date is printed; `dateBasis` then says what is printed. `quote` is a short verbatim
 * phrase (25 words or fewer), machine-checked against the fetched text. Anything not read is absent, not invented.
 *
 * Scheme period: the guidelines approve 2020-21 to 2024-25; PIB of 22 May 2026 says the scheme "has been extended till September
 * 2026". No source read says it continues after that, so `periodEndsOn` is 2026-09-30 (the source gives the month only; any day in
 * September gives the same status on 2026-12-07) and the programme is shown as `period_ended_continuation_unconfirmed`.
 *
 * NOT READ: the PMFME portal pages (script-driven), the Online MIS screens, the State Nodal Agency and District Resource Person
 * lists, any State-specific common-infrastructure or branding notice, and the "prescribed" maximum grant for branding and marketing
 * (the guidelines say "as prescribed" without a figure). All records are `pending_review`.
 */

export const VERIFIED = '2026-12-07';

export const URLS = Object.freeze({
  guidelines: 'https://pmfme.mofpi.gov.in/newsletters/docs/SchemeGuidelines.pdf',
  faq: 'https://pmfme.mofpi.gov.in/massets/documents/login/login_faq.pdf',
  scheme: 'https://www.mofpi.gov.in/schemes/pmfme',
  pib2026May: 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2264199&reg=3&lang=1',
});

export const BENEFIT_TYPES = Object.freeze({
  'credit-linked-grant': 'A bank loan funds the project and the Government adds a capital grant after the loan is sanctioned. It is not free money and not a loan waiver.',
  grant: 'Money given for a purpose; not paid back. Here it is a share of the cost, not the whole cost.',
  service: 'Training, handholding or a helpline rather than money or goods.',
  'shared-facility': 'A processing centre you can use on hire. You do not receive equipment of your own.',
});

export const fact = (value, sourceUrl, publishedOn, dateBasis, locator, quote) => ({
  value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn: VERIFIED,
});
const guide = (value, locator, quote) => fact(value, URLS.guidelines, null,
  'No publication date printed in the document. It states an outlay "over a period of five years from 2020-21 to 2024-25".', locator, quote);
const scheme = (value, locator, quote) => fact(value, URLS.scheme, null,
  'No publication date for the scheme text. The page prints "Content Last Updated On: 30.11.2026" for the whole site.', locator, quote);
const faq = (value, locator, quote) => fact(value, URLS.faq, '2021-12-07',
  'Printed in the document title: "Frequently asked questions (7.12.2021)".', locator, quote);
const pib = (value, locator, quote) => fact(value, URLS.pib2026May, '2026-05-22',
  'Printed on the page: "Posted On: 22 MAY 2026 5:29PM by PIB Delhi".', locator, quote);

const schemePeriod = () => pib(
  'The PIB release of 22 May 2026 says the scheme, approved for 2020-21 to 2024-25, has been extended till September 2026. No source read says it continues after that.',
  'Paragraph on the scheme launch and outlay',
  'has been extended till September 2026',
);

export const SAFETY_WARNINGS = Object.freeze([
  'These are group and institution components. A single SHG member cannot apply for them alone; the applicant is an SHG or federation, FPO, cooperative, SPV or government agency.',
  'The scheme FAQ says no fee is charged for applications or handholding. If a District Resource Person asks for money, report it to the scheme helpdesk email and the State Nodal Agency.',
  'The grants are credit linked (common infrastructure) or part-cost (branding). They are paid only after conditions, never in advance, and never as a personal cash grant.',
  'Do not share OTPs, passwords or bank PINs. This service does not collect Aadhaar, bank details, OTPs or original documents.',
  'The newest official source read says the scheme was extended only till September 2026. No source read says it continues, so do not treat these components as open; ask the State Nodal Agency.',
]);

export const OFFICIAL_LINKS = Object.freeze([
  { url: URLS.scheme, purpose: 'MoFPI scheme page: components, ceilings, links to the portal and lists of resource persons.' },
  { url: URLS.guidelines, purpose: 'PMFME Scheme Guidelines (PDF): sections 6, 7 and 8 cover common infrastructure, branding and marketing, and training.' },
  { url: URLS.faq, purpose: 'PMFME FAQ (PDF, 7 Dec 2021): helpdesk email and what to do if a resource person asks for money.' },
]);

const programme = {
  period: '2020-21 to 2024-25 per the guidelines; PIB of 22 May 2026 says extended till September 2026',
  periodEndsOn: '2026-09-30',
  continuation: null,
};

const common = {
  scheme: 'PM Formalisation of Micro Food Processing Enterprises (PMFME)',
  regions: ['central'],
  administeringBody: 'Ministry of Food Processing Industries, with State Nodal Agencies (SNA); loans sanctioned by banks',
  geographicCoverage: 'Nationwide through States and UTs (centrally sponsored scheme)',
  programme,
  reviewStatus: 'pending_review',
  version: 1,
};

export const PMFME_GROUP_RECORDS = [
  {
    ...common,
    id: 'pmfme-common-infrastructure',
    name: 'PMFME: common infrastructure for SHG federations, FPOs and cooperatives (credit-linked grant)',
    component: 'common_infrastructure',
    benefitType: 'credit-linked-grant',
    audiences: ['shg-federation', 'fpo', 'cooperative', 'government-agency'],
    application: {
      route: 'group_dpr_via_state_nodal_agency',
      selfRegistration: 'portal_for_organisations',
      note: 'The organisation prepares a detailed project report (DPR) and sends it to the State Nodal Agency; the scheme page says submission and approvals go through the Online MIS portal. An individual cannot apply. Application status: not announced; the scheme period read has ended.',
    },
    facts: {
      schemePeriod: schemePeriod(),
      whoCanApply: scheme(
        'FPOs, FPCs, cooperatives, SHGs and their federations, and government agencies that have set up or plan to set up food processing lines with common infrastructure, value chain or incubation centres.',
        'Section 1 (ii) Support for setting up of common infrastructure Facilities, item (a)',
        'who have established or propose to establish food processing lines along with common infrastructure/value chain/incubation centres',
      ),
      benefitAndCeiling: scheme(
        'Credit-linked capital subsidy of 35% of the eligible project cost, up to Rs 3 crore per unit. Eligible cost is plant, machinery and technical civil work; land and rented or leased shed are excluded; technical civil work must not exceed 30%.',
        'Section 1 (ii), item (b)',
        'Credit-linked capital subsidy @35% of the eligible project cost, maximum ceiling Rs. 3 Crore per unit.',
      ),
      contribution: scheme(
        'The applicant organisation contributes at least 10% of the project cost and the rest is a bank loan. An in-principle approval from the lending bank is needed before applying on the portal.',
        'Section 1 (ii), item (d)',
        "applicant organization's contribution should be minimum of 10% of the project cost",
      ),
      noMinimumTurnover: scheme(
        'There is no pre-condition of minimum turnover and experience for the applicant organisation under this component.',
        'Section 1 (ii), item (c)',
        'There will be no pre-condition of minimum turnover and experience of the applicant organization.',
      ),
      odopOnly: guide(
        'Support for common infrastructure is only for ODOP (One District One Product) products.',
        'Para 2.6',
        'Support for common infrastructure and marketing & branding would only be for ODOP products.',
      ),
      sharedUse: guide(
        'Common infrastructure created under the scheme should also be available for other units and the public to use on hire for a substantial part of its capacity.',
        'Para 6.1',
        'should also be available for other units and public to utilize on hiring basis for substantial part of the capacity',
      ),
      types: guide(
        'Funded types are: premises for assaying, sorting, grading, warehouse and cold storage at the farm gate; a common processing facility for ODOP produce; and an incubation centre.',
        'Para 6.2 (i) to (iii)',
        'Common processing facility for processing of ODOP produce',
      ),
      proposalRoute: guide(
        'The DPR goes to the State Nodal Agency. After the State Level Approval Committee approves it, the SNA recommends it to MoFPI. A grant above Rs 10 lakh to a group needs MoFPI approval. Then the proposal goes to the bank for the loan.',
        'Para 6.3.1 (iii) and (iv)',
        'Any proposal for assistance to a group for grant above Rs.10 lakh should be sent to MOFPI for approval.',
      ),
      dprSupport: guide(
        'Assistance of Rs 50,000 per case is provided to FPOs, SHGs and cooperatives for preparing the DPR.',
        'Para 6.3.1 (vi)',
        'Assistance of Rs. 50,000/- per case would be provided to FPOs/SHGs/ Cooperatives for preparation of DPR',
      ),
      disbursement: guide(
        'The grant is paid to the bank account of the applicant organisation after the bank sanctions the loan.',
        'Para 6.3.1 (vii)',
        'Disbursement of grant should take place to the bank account of the applicant organization after sanction of loan by the bank.',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the MoFPI scheme page and the PMFME guidelines.' }],
  },
  {
    ...common,
    id: 'pmfme-common-incubation-centres',
    name: 'PMFME: common incubation centres (shared food processing hubs used on hire)',
    component: 'incubation_centre',
    benefitType: 'shared-facility',
    audiences: ['shg-member', 'shg-federation', 'fpo', 'cooperative', 'micro-enterprise'],
    application: {
      route: 'institution_proposal_via_state_nodal_agency',
      selfRegistration: 'not_applicable',
      note: 'Centres are set up by institutions identified by the State Nodal Agency; individuals and SHGs use a centre on hire and do not apply to set one up. A separate CIC portal is linked on the MoFPI page but was not opened. Application status: not announced.',
    },
    facts: {
      schemePeriod: schemePeriod(),
      what: scheme(
        'Common Incubation Centres are shared food processing hubs aligned to the ODOP approach. Micro entrepreneurs, SHGs, FPOs and cooperatives process products on a custom-hiring basis without individual capital investment.',
        'Section 6 Common Incubation Center',
        'process products on a custom-hiring basis without individual capital investment',
      ),
      design: scheme(
        'Each centre must have 3 to 5 processing lines in a minimum area of 7,000 sq. ft. with capacity of 1 to 2 MT per day, run on a commercial basis through a transparent operator selection.',
        'Section 6 Common Incubation Center',
        'in a minimum area of 7,000 sq. ft. with capacity of 1-2 MT/day',
      ),
      whoProposes: scheme(
        'Proposals may be invited and recommended from government-owned or government-funded autonomous institutions (technical colleges, universities, R&D institutes) or private institutions identified by the SNA.',
        'Section 6 Common Incubation Center',
        'Proposals may be invited and recommended from Government-owned / Govt.-funded autonomous institutions',
      ),
      commercialUse: guide(
        'Smaller units can use an incubation centre on a hire basis. It may partly be used for training and should be run on a commercial basis. Using it therefore has a hire charge; the charge rate is not given in the sources read.',
        'Para 6.2 (iii)',
        'It should be run on commercial basis.',
      ),
      progress: pib(
        'As of 22 May 2026 the Ministry said 80 incubation centres had been approved, of which 31 had been commissioned. Locations were not read.',
        'Paragraph on incubation centres',
        '80 incubation centres have been approved under the scheme, of which 31 centres have already been commissioned',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the MoFPI scheme page, guidelines and PIB.' }],
  },
  {
    ...common,
    id: 'pmfme-branding-marketing',
    name: 'PMFME: branding and marketing support for groups of SHGs, FPOs and cooperatives (part-cost grant)',
    component: 'branding_marketing',
    benefitType: 'grant',
    audiences: ['shg-federation', 'fpo', 'cooperative', 'spv'],
    application: {
      route: 'state_nodal_agency_prepares_proposal',
      selfRegistration: 'not_applicable',
      note: 'The guidelines say the State Nodal Agency prepares the proposal for district, regional or State level branding. A group works through the SNA; no direct member application was found. Application status: not announced.',
    },
    facts: {
      schemePeriod: schemePeriod(),
      who: guide(
        'Support goes to groups of FPOs, SHGs, cooperatives or an SPV of micro food processing enterprises, for ODOP products at State or regional level.',
        'Para 7.1',
        'Marketing and branding support would be provided to groups of FPOs/SHGs/ Cooperatives or an SPV',
      ),
      amount: guide(
        'Support for branding and marketing is limited to 50% of the total expenditure. The maximum grant is "as prescribed"; the figure is not printed in the guidelines.',
        'Para 7.3',
        'Support for branding and marketing would be limited to 50% of the total expenditure.',
      ),
      schemePageGrant: scheme(
        'The MoFPI page says grant up to 50% for branding and marketing for groups of FPOs, SHGs, cooperatives or an SPV.',
        'Section 4 Branding and Marketing, item i',
        'Grant upto 50% for Branding and Marketing support to groups of FPOs/ SHGs/ Cooperatives',
      ),
      eligibleItems: guide(
        'Eligible items are training on marketing, developing a common brand and packaging, marketing tie-ups with national and regional retail chains and State institutions, and quality control.',
        'Para 7.2 (i) to (iv)',
        'Developing a common brand and packaging including standardization to participate in common packaging',
      ),
      noRetailOutlets: guide(
        'No support is provided for opening retail outlets under the scheme.',
        'Para 7.3',
        'No support would be provided for opening retail outlets under the scheme.',
      ),
      turnoverRule: guide(
        'Eligibility conditions include: relates to ODOP, minimum turnover of the product of Rs 5 crore, a final product sold in retail pack, and an FPO, SHG, cooperative or regional or State-level SPV as applicant. This is a high bar for a single SHG.',
        'Para 7.5.1 (i) to (iv)',
        'Minimum turnover of product to be eligible for assistance should be Rs 5 crore',
      ),
      dprSupport: guide(
        'The State Nodal Agency can give support up to Rs 5 lakh for preparing the DPR for a branding and marketing proposal.',
        'Para 7.6.1 (ii)',
        'Support up to Rs.5 lakh would be available from SNA for preparing DPR',
      ),
      businessPlanAgreement: guide(
        'An agreement with a business plan must be signed between the cooperative, SHG, FPO or SPV, any lead buyer and the SNA.',
        'Para 7.6.2',
        'There should be an agreement with a business plan, executed between the cooperatives/SHG/FPO/SPV, the lead buyer(s), if any, and the SNA',
      ),
      pibGrant: pib(
        'The PIB release says 50% financial grant for branding and marketing to groups of FPOs, SHGs, cooperatives, regional or State SPVs and State agencies. 32 proposals and 40 ODOP brands had been approved by 22 May 2026.',
        'Paragraphs on branding and marketing',
        '32 proposals and 40 ODOP brands have been approved',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the PMFME guidelines, the MoFPI scheme page and PIB.' }],
  },
  {
    ...common,
    id: 'pmfme-capacity-building-training',
    name: 'PMFME: training for group and individual beneficiaries and the helpdesk route',
    component: 'capacity_building',
    benefitType: 'service',
    audiences: ['shg-member', 'shg-federation', 'fpo', 'cooperative', 'micro-enterprise'],
    application: {
      route: 'recommended_by_district_level_committee',
      selfRegistration: 'not_applicable',
      note: 'The scheme page says training goes to applicants recommended by the District Level Committee. A training portal is linked on the MoFPI page but was not opened. Application status: not announced.',
    },
    facts: {
      schemePeriod: schemePeriod(),
      entitlement: scheme(
        'All applicants, individuals and groups, recommended for credit-linked grant by the District Level Committee are eligible for a 3-day (24-hour) training programme.',
        'Section 5 Capacity Building, item i',
        'are eligible to avail 3 days (24 Hours) training program',
      ),
      groupsGetTraining: guide(
        'Training support is given to units and groups getting capital investment support, to other existing units and groups processing ODOP products in the district, and to groups getting branding and marketing support.',
        'Para 8.3.1',
        'Groups that are being provided support for marketing & branding under the Scheme would also be provided training support.',
      ),
      cost: guide(
        'Training cost follows the per-hour rate fixed by the Ministry of Skill Development and Entrepreneurship. Training funded under a group DPR is fully funded under the scheme.',
        'Para 8.3.2 and Para 6.3.1 (v)',
        'Component of training and capacity building would be fully funded under the Scheme',
      ),
      topics: guide(
        'Training covers entrepreneurship, marketing, book keeping, registration, FSSAI standards, Udyog Aadhar, GST registration and hygiene, plus product-specific training such as machine operation and packaging.',
        'Para 8.3.3 (i) and (ii)',
        'Entrepreneurship development, essential functions of enterprise operations',
      ),
      mode: guide(
        'General training is by online modules; product-specific training uses RSETI physical infrastructure where possible, in short weekly modules within the district so that existing business is disturbed least.',
        'Para 8.3.4 (i) to (iii)',
        'Online modules would be used for the general training applicable to all Units',
      ),
      helpdesk: faq(
        'For queries the FAQ gives the scheme helpdesk email support-pmfme@mofpi.gov.in. If a District Resource Person does not respond, contact the District or State Nodal Officer.',
        'FAQ answer "Who can provide answers to any further queries?"',
        'You can call customer care or write to us on support-pmfme@mofpi.gov.in',
      ),
      drpMoney: faq(
        'If a District Resource Person asks for money, report it to the helpdesk email and the State Nodal Agency or District Nodal Officer.',
        'FAQ answer "My DRP is asking for money."',
        'If any DRP is asking for money, kindly report to the support-pmfme@mofpi.gov.in',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the MoFPI scheme page, guidelines and FAQ.' }],
  },
];

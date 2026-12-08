/**
 * @file issue2550NrlmCommunityInvestmentData.js
 * @description How DAY-NRLM community funds move through the SHG, Village Organisation (VO) and Cluster Level Federation (CLF) tiers:
 * readiness criteria, the Community Investment Fund (CIF) chain and repayment, the Vulnerability Reduction Fund (VRF), the one-time
 * federation start-up fund, and the Model CLF benchmarks (#2550).
 *
 * The headline Revolving Fund, CIF and interest-subvention amounts for SHGs are in the #2493 records and are not repeated as new
 * records. They appear here only once, as the dated current figure in `currentAmounts`, so that the older figures in the guidance
 * notes can be shown as historical next to it.
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from
 * three official documents: a PIB release of 4 Aug 2026, a Punjab State Rural Livelihood Mission copy of the central "interim
 * guidance notes" on funds to community institutions, and a Tripura State Rural Livelihood Mission copy of the Ministry of Rural
 * Development advisory on Model SHG Federations. `publishedOn: null` means no publication date is printed; `dateBasis` then says
 * what is printed. `quote` is a short verbatim phrase (25 words or fewer) machine-checked against the fetched text.
 *
 * IMPORTANT CAVEATS. (1) nrlm.gov.in could not be read: its TLS certificate does not match the host, so the connection fails
 * certificate checks, and checks were not switched off. aajeevika.gov.in did not connect. The central Framework for Implementation
 * was therefore not read. (2) The Punjab note is an old interim guidance note for intensive blocks. Its amounts (Revolving Fund
 * Rs 10,000-15,000, CIF Rs 50,000-1,10,000) differ from the current PIB figures (Rs 20,000-30,000, up to Rs 2.50 lakh), so they are
 * recorded as `historical` and are never shown as current. (3) The two documents are hosted by State Missions, not by the
 * central Ministry site; they are official government documents but may differ from the latest central text. (4) No State-specific
 * rule is recorded. All records are `pending_review`. No application window is recorded: these funds are released through the
 * Mission, not through an application window.
 */

export const VERIFIED = '2026-12-07';

export const URLS = Object.freeze({
  pib2026Aug: 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2294301&reg=3&lang=1',
  guidanceNote: 'https://psrlm.punjab.gov.in/wp-content/uploads/2021/03/guidelines-on-funds-to-community-institutions.pdf',
  modelClfAdvisory: 'https://trlm.tripura.gov.in/sites/default/files/2024-11/Revised%20advisory%20on%20Model%20CLF%20initiative%20under%20DAY-NRLM.pdf',
});

export const BENEFIT_TYPES = Object.freeze({
  'group-corpus': 'Money paid to a self-help group or federation, not to one member. It stays with the group and is lent on to members; it is not a personal grant.',
  'group-loan': 'A loan to a group that is repaid in instalments up the chain (member to SHG, SHG to VO, VO to CLF). It is not a grant.',
  'federation-start-up': 'A one-time amount for a federation to buy office items. It is not paid to members and not for livelihood assets.',
  service: 'Standards and support rather than money or goods.',
});

export const fact = (value, sourceUrl, publishedOn, dateBasis, locator, quote) => ({
  value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn: VERIFIED,
});
const pib = (value, locator, quote) => fact(value, URLS.pib2026Aug, '2026-08-04',
  'Printed on the page: "Posted On: 04 AUG 2026 4:25PM by PIB Delhi".', locator, quote);
const note = (value, locator, quote) => fact(value, URLS.guidanceNote, null,
  'No date printed. The title reads "interim Guidance Notes for Intensive Blocks"; the file path shows an upload folder "2021/03". Hosted by the Punjab State Rural Livelihood Mission as a copy of central guidance.', locator, quote);
const advisory = (value, locator, quote) => fact(value, URLS.modelClfAdvisory, null,
  'No date printed. The text cites Ministry of Rural Development letters up to 20 December 2022 and says "From FY 2023-24 onwards"; the file path shows an upload folder "2024-11". Hosted by the Tripura Rural Livelihood Mission.', locator, quote);

export const SAFETY_WARNINGS = Object.freeze([
  'These funds go to groups and federations through the State Rural Livelihoods Mission. An individual cannot apply for them and nobody can sell them. Do not pay agents or "group registration" or "fund release" fees.',
  'The Community Investment Fund is a loan to a group, repaid up the chain to the federation. The Revolving Fund and Vulnerability Reduction Fund stay with the group; none is a personal cash grant.',
  'Amounts in the old guidance notes are historical and differ from the current PIB figures. Ask the Block Mission for the figure that applies today. Do not rely on either as a promise.',
  'Do not share OTPs, passwords or bank PINs. This service does not collect Aadhaar, bank details, OTPs or original documents.',
  'No dated application window was found; releases follow SHG formation, training and Mission appraisal. Nothing here says that an SHG, VO or CLF will receive a fund.',
]);

export const OFFICIAL_LINKS = Object.freeze([
  { url: URLS.pib2026Aug, purpose: 'PIB (4 Aug 2026): current Revolving Fund, CIF and interest-subvention figures.', readOn20261207: true },
  { url: URLS.guidanceNote, purpose: 'Guidance note on funds to community institutions (copy hosted by Punjab SRLM): criteria, chain and entitlements. Historical amounts.', readOn20261207: true },
  { url: URLS.modelClfAdvisory, purpose: 'MoRD advisory on Model SHG Federations (copy hosted by Tripura SRLM): CLF benchmarks.', readOn20261207: true },
  { url: 'https://nrlm.gov.in/', purpose: 'DAY-NRLM portal named in the issue. NOT read: its TLS certificate does not match the host, so certificate checks failed.', readOn20261207: false },
]);

const related = [
  { directory: '#2493', id: 'nrlm-shg-capitalisation-support', note: 'Current SHG Revolving Fund, CIF and interest subvention, SVEP and vehicle support are in the #2493 records; this set adds the VO/CLF tiers, readiness criteria and federation-level funds.' },
  { directory: '#2532', note: 'PMFME seed capital for food-processing SHG members is a separate scheme.' },
];

const programme = { period: 'No end date stated; PIB of 4 Aug 2026 says the Mission is being implemented', periodEndsOn: null, continuation: null };

const operating = () => pib(
  'As of June 2026 the Mission had mobilised about 10.08 crore rural households into nearly 92 lakh SHGs through State Rural Livelihoods Missions in 34 States and UTs.',
  'Opening paragraph of the Lok Sabha written reply',
  'the Mission has mobilized about 10.08 crore rural households into nearly 92 lakh Self Help Groups',
);

const common = {
  scheme: 'DAY-NRLM (Deendayal Antyodaya Yojana - National Rural Livelihoods Mission)',
  regions: ['central'],
  administeringBody: 'Ministry of Rural Development, through State Rural Livelihoods Missions (SMMU, district DMMU and block BMMU)',
  geographicCoverage: 'Rural areas of States and UTs where the State Rural Livelihoods Mission operates',
  programme,
  reviewStatus: 'pending_review',
  version: 1,
  related,
};

export const NRLM_COMMUNITY_RECORDS = [
  {
    ...common,
    id: 'nrlm-cif-chain-and-repayment',
    name: 'DAY-NRLM: how the Community Investment Fund moves from federation to SHG and is repaid',
    tier: 'shg_vo_clf',
    benefitType: 'group-loan',
    audiences: ['shg', 'vo', 'clf'],
    application: {
      route: 'srlm_release_through_vo_and_clf',
      selfRegistration: 'not_available',
      window: null,
      note: 'The SHG prepares a Micro Credit Plan and the VO appraises it; the Mission or the CLF releases the money. There is no public application form or dated window in the sources read: applications window not announced. Ask the Block Mission.',
    },
    facts: {
      operating: operating(),
      currentAmounts: pib(
        'Current PIB figures for SHG capitalisation: Revolving Fund of Rs 20,000 to Rs 30,000 per SHG and Community Investment Fund of up to Rs 2.50 lakh per SHG, for income-generating and livelihood activities.',
        'Paragraph on capitalization support',
        'Revolving Fund (RF) of ₹20,000–₹30,000 per SHG and Community Investment Fund (CIF) of up to ₹2.50 lakh per SHG',
      ),
      historicalCif: note(
        'HISTORICAL. The old guidance note suggested a CIF of Rs 50,000 up to Rs 1,10,000 per SHG, so that about half the members could each get Rs 15,000 to Rs 20,000. These differ from the current PIB figure and are not shown as current.',
        'Para 3.5',
        'C.I.F ranging from Rs.50,000/- up toRs. 1,10,000/- as CIF loan through MCP process',
      ),
      cifIsLoan: note(
        'The Revolving Fund is released to the SHG as a grant, whereas the CIF is a group loan to the SHG through the Micro Credit Plan.',
        'Para 3.4',
        'The Revolving Fund is released as a grant to the S.H.G, where as the CIF is a group loan',
      ),
      repaymentChain: note(
        'The SHG repays the CIF loan to the VO, and the VO repays the CLF, in instalments and at an interest rate fixed by the CLF.',
        'Para 3.8, entitlement table, Community Investment Fund',
        'to VO and VO to CLF as per the installments and interest rate fixed by the CLF.',
      ),
      clfCustodian: note(
        'Once the CLF is formed it recovers the CIF in long-term instalments. The CIF permanently stays in the CLF, which is the custodian and rotates it to new SHGs first.',
        'Para 3.8, entitlement table, Community Investment Fund',
        'CIF amount will permanently reside in CLF who will function as custodian of CIF.',
      ),
      voRoute: note(
        'Where a VO exists, its Executive Committee appraises the SHG Micro Credit Plan, and the Mission releases money to the VO against triggers such as at least 5 SHGs enrolled and a bank account. The VO lends to SHGs against their plans.',
        'Para 3.3 (ii)',
        'the Executive Committee of the VO would do the appraisal',
      ),
      interimRoute: note(
        'Until the VO and CLF are working, the Mission may release the CIF directly to SHGs that have completed six months of weekly meetings, on the VO forum\'s recommendation. This was described as a purely interim measure.',
        'Para 3.3 (i)',
        'as a purely interim measure till the VO and CLF are formed and become operational',
      ),
      poorestFirst: note(
        'SHGs should give priority to the poorest and most vulnerable members within the group when lending the CIF.',
        'Para 3.5',
        'give priority to the poorest of the poor and most vulnerable members within their SHG in accessing the loans',
      ),
      moreForVulnerable: note(
        'For SC, ST and persons with disability, 50% more funds can be given; for Particular Vulnerable Tribal Groups the entitlement is doubled.',
        'Para 3.8, text under the table',
        'in case of SC/ST and Persons with Disability, 50% more funds can be given',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the PIB release of 4 Aug 2026 and the interim guidance note on funds to community institutions.' }],
  },
  {
    ...common,
    id: 'nrlm-shg-readiness-criteria',
    name: 'DAY-NRLM: how long an SHG must have been running, and what quality it needs, before funds are released',
    tier: 'shg',
    benefitType: 'group-corpus',
    audiences: ['shg'],
    application: {
      route: 'srlm_block_assessment',
      selfRegistration: 'not_available',
      window: null,
      note: 'The criteria below were written for intensive blocks in an interim guidance note and are historical in detail. The Block Mission assesses eligible SHGs with community resource persons; there is no public form. Applications window not announced.',
    },
    facts: {
      operating: operating(),
      rfWomenAndPoorest: note(
        'For the Revolving Fund the SHG should be of women from the poorest and poor households; priority goes to SHGs of the poorest. For persons with disability and the elderly an SHG can be of women, men or both, with a minimum of 5 members.',
        'Para 2.2 (1) and Note',
        'It is a S.H.G of women from poorest of the poor and poor households as its members.',
      ),
      rfTenure: note(
        'HISTORICAL criteria for the Revolving Fund: the SHG should have practised the five rules (panchasutra) for the last 3 to 4 months (15 weeks), with attendance of at least 90% and at least 95% recovery of internal loans.',
        'Para 2.2 (2) (a) to (d)',
        'The SHG should have been practising `panchasutra\' for the last 3-4 months (15 weeks)',
      ),
      rfBooks: note(
        'The group should have a trained book keeper writing the meeting minutes book, savings-cum-attendance register, cash book, loan ledger and member passbooks in the group meetings.',
        'Para 2.2 (2) (e)',
        'A trained Book Keeper is engaged by the group and books',
      ),
      rfOtherConditions: note(
        'The group needs a savings bank account, all members must have had three days of member-level training, and the group must commit to use the Revolving Fund for internal lending along with savings.',
        'Para 2.2 (3) to (5)',
        'All the members of the group have received three days member level training',
      ),
      cifTenure: note(
        'HISTORICAL criteria for CIF: women SHG of poor households that has followed panchasutra for at least 6 months (26 weeks), with regular internal lending for those 6 months and a Participatory Micro-credit Plan prepared through the seven-step process.',
        'Para 3.2 (i) to (iii)',
        'following `Panchasutra\' at least for the last 6 months (26 weeks or more)',
      ),
      cifCommitment: note(
        'After receiving the CIF the group must continue panchasutra and good management and financial norms.',
        'Para 3.2 (iv)',
        'the members of the group will run the management duly adopting panchasutras and good management',
      ),
      rfReleaseTime: note(
        'HISTORICAL service standard: the Revolving Fund should be released within one month of the SHG submitting its request, directly into the group\'s bank account.',
        'Para 2.3',
        'Within one month of the day of submitting request by the S.H.G, the R.F should be released to the eligible SHG by the SRLM.',
      ),
      gradeBenchmark: advisory(
        'For a CLF to qualify as a Model CLF, at least 60% of its SHGs must be in A or B grade, which shows that SHG grading is used as a quality measure.',
        'Section 6 (b) Selection of CLFs, mandatory criterion V',
        'At least 60% SHGs are in A or B Grade',
      ),
      blockStaff: advisory(
        'State, district and block Mission staff (SMMU, DMMU and BMMU) are the support route. No block office contact was read.',
        'Section 6 (e) Capacity Building, item iii',
        'Training SMMU,DMMU and BMMU level staff and SRPs on facilitation skills',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the interim guidance note and the Model CLF advisory.' }],
  },
  {
    ...common,
    id: 'nrlm-vo-vulnerability-reduction-fund',
    name: 'DAY-NRLM: Vulnerability Reduction Fund for Village Organisations (social needs, softer repayment)',
    tier: 'vo',
    benefitType: 'group-corpus',
    audiences: ['vo'],
    application: {
      route: 'vo_proposal_to_srlm',
      selfRegistration: 'not_available',
      window: null,
      note: 'A VO asks for the fund with a proposal or resolution naming the activities and target families. There is no public form or dated window in the sources read: applications window not announced.',
    },
    facts: {
      operating: operating(),
      whatItIs: note(
        'The Vulnerability Reduction Fund is a revolving fund given to a VO. It stays in the VO as its permanent fund and is not returned to the CLF.',
        'Para 3.7',
        "VRF is a Revolving Fund given to VO and it will reside in the VO as VO's permanent fund",
      ),
      purpose: note(
        'It lets the VO address vulnerabilities in the village such as food insecurity, health risk and social issues, and help those who cannot be supported through an SHG.',
        'Para 3.7',
        'address the vulnerabilities in the village (food insecurity, health risk',
      ),
      amountHistorical: note(
        'HISTORICAL. The old guidance note gave Rs 1,50,000 to each VO. The current figure was not found in the sources read, so no current VRF amount is shown.',
        'Para 3.8, entitlement table, Vulnerability Reduction Fund',
        'Rs.1,50,000 Like Revolving Fund to an SHG',
      ),
      voAgeAndQuality: note(
        'HISTORICAL criteria: the VO should be at least 6 months old, all enrolled SHGs following panchasutra, a place for meetings, trained members and executive committee, its own bank account, a trained book keeper and 100% recovery of CIF and bank linkages in its SHGs.',
        'Para 3.7 criteria i to viii',
        'VO should be atleast 6 months old',
      ),
      proposal: note(
        'The VO accesses the fund by submitting a proposal or resolution with specific activities identified and the target families to be covered.',
        'Para 3.7 criterion ix',
        'VO access VRF by submitting a proposal/resolution with specific activities identified and target families',
      ),
      softerRepayment: note(
        'Because the fund is for social needs, repayment terms can be softer: more instalments, a lower interest rate than CIF loans, and in deserving cases a 3-month moratorium on principal and interest.',
        'Para 3.7, closing paragraph',
        'there can be a moratorium of 3 months on repayment of principal and interest',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the interim guidance note.' }],
  },
  {
    ...common,
    id: 'nrlm-federation-start-up-fund',
    name: 'DAY-NRLM: one-time start-up fund for VOs and CLFs to buy office items (not for members)',
    tier: 'vo_clf',
    benefitType: 'federation-start-up',
    audiences: ['vo', 'clf'],
    application: {
      route: 'federation_through_srlm',
      selfRegistration: 'not_available',
      window: null,
      note: 'Paid to a newly formed VO or CLF through the Mission, not to SHG members. The amounts below are from an old note and are historical. Applications window not announced.',
    },
    facts: {
      operating: operating(),
      what: note(
        'The start-up fund is a one-time fund given to CLFs and VOs to buy items to set up an office such as chairs, almirah, table, blackboard and carpets. It is for the federation, not for a member\'s livelihood.',
        'Section "Startup for VO and CLF"',
        'Startup fund is one time fund given to CLFs and VOs to purchase necessary items to set up an office',
      ),
      voAmount: note(
        'HISTORICAL. The old note gave Rs 35,000 per VO, one time at the time of formation, for chairs, almirah, table, blackboard and carpets.',
        'Section "Startup for VO and CLF", VO table',
        'Chairs, Almirah, Table, Rs. 35,000',
      ),
      clfAmount: note(
        'HISTORICAL. The old note gave Rs 70,000 per CLF, one time, for office items including a desktop and printer.',
        'Section "Startup for VO and CLF", CLF table',
        'carpets ,Desktop ,Printer etc.',
      ),
      conditions: note(
        'The federation needs a building to set up an office; officer-bearers use the fund with the consent of the executive committee; purchases must be need based and at competitive rates, recorded in a stock register, with payment by cheque or RTGS (the note also prints "NIFT").',
        'Section "Guidelines for disbursement of Startup Fund"',
        'Purchase should be need based and at competative rates.',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the interim guidance note.' }],
  },
  {
    ...common,
    id: 'nrlm-model-clf-benchmarks',
    name: 'DAY-NRLM: Model CLF benchmarks for federations that hold and rotate community funds',
    tier: 'clf',
    benefitType: 'service',
    audiences: ['clf', 'vo'],
    application: {
      route: 'srlm_selects_clfs',
      selfRegistration: 'not_available',
      window: null,
      note: 'The State Mission selects CLFs for the Model CLF strategy; a federation does not apply. Applications window not announced.',
    },
    facts: {
      operating: operating(),
      coverage: advisory(
        'The advisory says all existing CLFs are to be strengthened as per the Model CLF strategy by FY 2025-26 in phases, and all new CLFs from FY 2023-24 are to be promoted under it. Whether the target was met was not found.',
        'Section 2 Geography Coverage',
        'All existing CLFs need to be strengthened as per Model CLF strategy latest by FY 2025-26',
      ),
      rfCifReach: advisory(
        'A CLF selected as a Model CLF must have disbursed the Revolving Fund to at least 50% of eligible SHGs and CIF to at least 40% of eligible SHGs.',
        'Section 6 (b), mandatory criterion VI',
        'Disbursement of RF to at least 50% of eligible SHGs and CIF to at least 40% eligible SHGs',
      ),
      repaymentMechanism: advisory(
        'A CIF repayment mechanism (member to SHG, SHG to VO, VO to CLF) must be in place.',
        'Section 6 (b), mandatory criterion VII',
        'CIF repayment mechanism(member to SHG , SHG to VO and VO to CLF) in place',
      ),
      overdueTarget: advisory(
        'Model CLFs are expected to keep portfolio at risk below 5% (overdue more than 30 days), which is the repayment-quality target for community funds.',
        'Section 4 Expected Outcomes, item d',
        'All Model CLFs will have PAR<5%(>30days)',
      ),
      viabilityGap: advisory(
        'Provision of Viability Gap funding is one of the institutional strengthening strategies for CLFs. Its amount and rules were not read.',
        'Section 5 (a), item viii',
        'Provision of Viability Gap funding',
      ),
      livelihoodAssets: advisory(
        'Model CLFs are expected to support livelihoods for all members through farm, non-farm, skilling, employment and asset creation by convergence with government programmes. The advisory gives no asset list or amount.',
        'Section 4 Expected Outcomes, item l',
        'asset creation by convergence with government programs',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the MoRD advisory on Model SHG Federations.' }],
  },
];

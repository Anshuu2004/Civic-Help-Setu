/**
 * @file issue2445PmayU2IssData.js
 * @description Source-grounded records and rule parameters for the PMAY-U 2.0 Interest Subsidy Scheme (ISS) home-loan checklist (#2445).
 *
 * Complementary slice. The core ISS facts (loan cut-off 01.09.2024, EWS/LIG/MIG income limits, 4% on the first Rs 8 lakh, Rs 25 lakh loan,
 * Rs 35 lakh house, 120 sqm, Rs 1.80 lakh, five yearly instalments, exclusions, applying through the portal, no fee, status tracking) are
 * in src/data/issue2441PmayU2OverviewData.js (record `pmay-u2-iss`); ISS documents, the Annexure-2C undertaking and the layout-plan
 * condition are in issue2446PmayU2DocumentsData.js (`pmay-u2-docs-iss`); appeals are in issue2460PmayGrievanceData.js. None of that is
 * repeated; CROSS_REFERENCES points to it.
 *
 * ISS_RULES holds the numbers the checklist compares answers with. They are NOT hard-coded in the engine and are not new facts: each rule
 * points to the sourced fact on main that states it (`factRef`) and names the text that fact must contain (`mustContain`), and the tests fail
 * if the fact on main changes. If that fact goes stale the rule is withheld, so a figure is never used after its source stops being current.
 *
 * The new facts below come from the MIS FAQ (no date shown), the portal's application user manual (no date printed) and the ISS Subsidy
 * Calculator page (no date shown). They cover what the overview record lacks: land-plus-construction loans, partial disbursement, loans above
 * Rs 8 lakh, who counts as family, lock-in recovery, how a lender is chosen and changed, and the official calculator.
 * Where two official texts differ the fact carries a `caveat`. Records are `pending_review`; nothing shows an open application window.
 */

export const VERIFIED_ON = '2026-12-07';

const SOURCES = Object.freeze({
  guidelines: {
    url: 'https://pmaymis.gov.in/PMAYMIS2_2024/Operational-Guidelines-of-PMAY-U-2.pdf',
    publishedOn: '2024-09',
    basis: 'Cover page reads "September 2024"; no day is printed.',
  },
  faq: { url: 'https://pmaymis.gov.in/PMAYMIS2_2024/faq.html', publishedOn: null, basis: 'FAQ page shows no publication or update date.' },
  manual: {
    url: 'https://pmaymis.gov.in/PMAYMIS2_2024/PDF/UserManual/BeneficairyApplication_for_SoP_27_12_24.pdf',
    publishedOn: null,
    basis: 'The manual text prints no date; the file name contains "27_12_24" but that is not treated as a printed publication date.',
  },
  calculator: {
    url: 'https://pmaymis.gov.in/PMAYMIS2_2024/Content/html/Subsidy-Calculator.html',
    publishedOn: null,
    basis: 'The calculator page shows no publication or update date.',
  },
});

const make = (src, value, quote, locator, extra = {}) => ({
  value,
  quote,
  locator,
  sourceUrl: src.url,
  publishedOn: src.publishedOn,
  publicationBasis: src.basis,
  lastVerifiedOn: VERIFIED_ON,
  ...extra,
});
const F = (value, quote, question, extra) => make(SOURCES.faq, value, quote, `FAQ, ISS section, question "${question}"`, extra);
/** Guideline fact; printed page = PDF page - 14. */
const G = (value, quote, para, pdfPage) => make(SOURCES.guidelines, value, quote, `${para}, printed p. ${pdfPage - 14} (PDF p. ${pdfPage})`);
const M = (value, quote, where, pdfPage) => make(SOURCES.manual, value, quote, `${where}, PDF p. ${pdfPage}`);
const C = (value, quote, where, extra) => make(SOURCES.calculator, value, quote, where, extra);

const APPLICATION = Object.freeze({
  status: 'not_announced',
  opensOn: null,
  closesOn: null,
  noticeUrl: null,
  noticeDate: null,
  note:
    'ISS is institution-mediated: the family registers its demand on the portal and the chosen lender processes it. The sources read give a loan cut-off date (01.09.2024) but no application window, deadline or "applications open" notice, so none is shown as open. Whether a given lender takes part is confirmed with the lender and the portal.',
});

/** Where the already-merged records on main hold the rest of the ISS story. Not duplicated here. */
export const CROSS_REFERENCES = Object.freeze([
  { topic: 'Core ISS facts: cut-off, income bands, subsidy limits, tenure, exclusions, applying, fee, tracking', file: 'src/data/issue2441PmayU2OverviewData.js', recordIds: ['pmay-u2-scheme', 'pmay-u2-iss'] },
  { topic: 'ISS documents, Annexure-2C undertaking, layout-plan condition', file: 'src/data/issue2446PmayU2DocumentsData.js', recordIds: ['pmay-u2-docs-iss'] },
  { topic: 'Land and property rules for ISS', file: 'src/data/issue2459PmayLandTitleData.js', recordIds: ['pmay-u2-iss-land'] },
  { topic: 'Appeals and grievances', file: 'src/data/issue2460PmayGrievanceData.js', recordIds: [] },
  { topic: 'Scam warnings for fake scheme offers', file: 'src/data/issue2464FakeSchemeScamData.js', recordIds: [] },
]);

/**
 * Parameters the checklist compares with. Each points to the sourced fact on main that states it and the text that fact must contain.
 * kind: 'date_on_or_after' | 'max' | 'max_band' | 'min_years' | 'yes_means_conflict' (a "yes" answer conflicts) | 'no_means_conflict'.
 */
export const ISS_RULES = [
  { id: 'loanCutoff', label: 'Home loan sanctioned and disbursed on or after the cut-off date', kind: 'date_on_or_after', value: '2024-09-01', factRef: ['pmay-u2-iss', 'cutoff'], mustContain: ['01.09.2024'] },
  { id: 'incomeBands', label: 'Annual household income within the highest income band', kind: 'max_band', value: { EWS: 300000, LIG: 600000, MIG: 900000 }, unit: 'rupees a year', factRef: ['pmay-u2-iss', 'incomeProof'], mustContain: ['Rs 3 lakh (EWS)', 'Rs 6 lakh (LIG)', 'Rs 9 lakh (MIG)'] },
  { id: 'loanCap', label: 'Home loan not above the loan limit', kind: 'max', value: 2500000, unit: 'rupees', factRef: ['pmay-u2-iss', 'subsidyLimits'], mustContain: ['maximum loan Rs 25 lakh'] },
  { id: 'propertyCap', label: 'House value not above the house value limit', kind: 'max', value: 3500000, unit: 'rupees', factRef: ['pmay-u2-iss', 'subsidyLimits'], mustContain: ['maximum house value Rs 35 lakh'] },
  { id: 'carpetCap', label: 'Carpet area within the limit', kind: 'max', value: 120, unit: 'sqm', factRef: ['pmay-u2-iss', 'subsidyLimits'], mustContain: ['carpet area up to 120 sqm'] },
  { id: 'minTenure', label: 'Loan tenure of at least the minimum number of years', kind: 'min_years', value: 5, unit: 'years', factRef: ['pmay-u2-iss', 'minTenure'], mustContain: ['at least 5 years'] },
  { id: 'subsidisedLoanPortion', label: 'Part of the loan that earns interest subsidy', kind: 'info_amount', value: 800000, unit: 'rupees', factRef: ['pmay-u2-iss', 'subsidyLimits'], mustContain: ['first Rs 8 lakh'] },
  { id: 'noPuccaElsewhere', label: 'No pucca house anywhere in India other than the one being acquired', kind: 'yes_means_conflict', value: null, factRef: ['pmay-u2-iss', 'eligibilityParameters'], mustContain: ['no house elsewhere in India'] },
  { id: 'noPriorBenefit', label: 'No benefit under a housing scheme in the last 20 years', kind: 'yes_means_conflict', value: 20, unit: 'years', factRef: ['pmay-u2-iss', 'eligibilityParameters'], mustContain: ['last 20 years'] },
  { id: 'landOnlyExcluded', label: 'Loan is not for buying land only', kind: 'purpose_excluded', value: 'land_only', factRef: ['pmay-u2-iss-eligibility-extra', 'landAloneExcluded'], mustContain: ['land only'] },
  { id: 'repairExcluded', label: 'Loan is not for repair or an extension of an existing house', kind: 'purpose_excluded', value: 'repair_extension', factRef: ['pmay-u2-iss-eligibility-extra', 'repairExcluded'], mustContain: ['Repair work or incremental construction'] },
  { id: 'lenderMoU', label: 'The lender has an MoU with a Central Nodal Agency', kind: 'no_means_conflict', value: null, factRef: ['pmay-u2-iss-lender-route', 'pliDefinition'], mustContain: ['signed an MoU with a Central Nodal Agency'] },
  { id: 'claimWindow', label: 'The lender claims the subsidy within this many days of disbursal', kind: 'days_after', value: 30, unit: 'days', factRef: ['pmay-u2-iss', 'howToApply'], mustContain: ['within 30 days'] },
];

const APPLICATION_NOTE = APPLICATION;

export const PMAY_U2_ISS_RECORDS = [
  {
    id: 'pmay-u2-iss-eligibility-extra',
    name: 'ISS eligibility questions the overview does not answer: land, repair, family, income and loan size',
    kind: 'process',
    vertical: 'ISS',
    administeringBody: 'MoHUA through Central Nodal Agencies and Primary Lending Institutions (banks and housing finance companies)',
    academicYear: null,
    sourceUrl: SOURCES.faq.url,
    publishedOn: null,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    incomeBands: ['EWS', 'LIG', 'MIG'],
    benefitType: 'Loan-linked interest subsidy credited to the home-loan account by the lender (reduces principal); not a cash payment to the family.',
    application: APPLICATION_NOTE,
    gaps: [
      { topic: 'which banks and housing finance companies take part, by name', status: 'unverified', note: 'The FAQ says a lender takes part if it has an MoU with a Central Nodal Agency, but no lender list was read. Confirm with the lender and on the portal.' },
      { topic: 'the home-loan interest rate', status: 'unverified', note: 'The guidelines say lenders should lend at an affordable rate on a reducing balance; no rate is stated nationally.' },
      { topic: 'an end date for the scheme or for loan eligibility', status: 'unverified', note: 'Only a start (loans on or after 01.09.2024) is stated in the sources read.' },
    ],
    facts: {
      grossIncome: F(
        'The annual household income used for the income bands is the gross income of the household, without deductions.',
        'Gross income of the household will be considered as annual household income.',
        'Whether the Gross income without deductions or Net income after deductions should be considered in the annual Household income calculation?',
      ),
      incomeAppraisal: F(
        'A self-declaration by the beneficiary is allowed, but the lender\'s own credit appraisal of the family\'s income is final for deciding income eligibility.',
        'the credit appraisal on income of beneficiary family done by PLIs shall be considered as final for assessing the income eligibility',
        'Are declarations required to be collected on notarized stamp paper, or will self-attested copies suffice?',
      ),
      landPlusConstruction: F(
        'A loan for land purchase plus construction can qualify if the loan is at most Rs 25 lakh, the land plus construction cost is at most Rs 35 lakh and the house is at most 120 sqm. The subsidy is not given for buying land alone.',
        'a loan given for land purchase and construction shall be limited to ₹25 lakh only',
        'Are "land purchase + construction" loans eligible for subsidies under the ISS scheme?',
      ),
      landAloneExcluded: F(
        'No subsidy is given for a loan to purchase land only.',
        'No, subsidy will not be provided for purchasing a land.',
        'Will a beneficiary get loan for purchasing a land for building house for claiming subsidy under ISS?',
      ),
      repairExcluded: F(
        'Repair work or incremental construction such as adding a kitchen or bathroom to an existing house is not covered (the FAQ answer is "No").',
        'Will the subsidy under ISS be applicable for repair work or incremental construction activity',
        'Will the subsidy under ISS be applicable for repair work or incremental construction activity such as addition of kitchen, bathroom etc on an existing house?',
      ),
      ownLandConstruction: F(
        'A family building on its own land can qualify. This answer says the carpet area should be less than 120 sqm.',
        'Yes, but the carpet area of the house should be less than 120 sqm as per the scheme guidelines.',
        'If the beneficiary of EWS/LIG and MIG willing to construct house on their land, is he/she eligible for subsidy under ISS?',
        { caveat: 'Guidelines para 5.4.3 and another FAQ answer say "up to 120 sqm". A house of exactly 120 sqm is therefore a point to confirm with the lender.' },
      ),
      loanAbove8Lakh: F(
        'A loan can be taken above Rs 8 lakh up to Rs 25 lakh, but the subsidy is not granted on the part above Rs 8 lakh.',
        'but the subsidy will not be granted for loans above ₹8 lakh',
        'Is the subsidy amount fixed or is it dependent on Loan Amount?',
        { caveat: 'Read with the guidelines (subsidy at 4.0% on the first Rs 8 lakh): the portion above Rs 8 lakh earns no subsidy. Confirm with the lender whether the whole loan or only the part above Rs 8 lakh is affected.' },
      ),
      proRata: F(
        'The Rs 1.80 lakh maximum applies to a Rs 8 lakh loan for 12 years. If the loan is below Rs 8 lakh or the tenure below 12 years the subsidy is reduced and worked out pro rata.',
        'then the subsidy amount shall be reduced and calculated on pro-rate basis',
        'Is the subsidy amount fixed or is it dependent on Loan Amount?',
      ),
      partialDisbursement: F(
        'When a loan is disbursed in parts (for example during construction) the subsidy is calculated pro rata on the amount disbursed, still within the Rs 1.80 lakh maximum and five yearly instalments.',
        'Subsidy will be calculated on partial disbursement only.',
        'How are subsidies calculated for loans with partial disbursement or construction in multiple tranches?',
      ),
      metroAndNonMetro: F(
        'The loan and house-value limits apply to metro and non-metro cities alike.',
        'This is applicable for Metro and Non-Metro cities.',
        'What is the maximum amount of loan and maximum house price allowed to be purchased for qualifying for subsidy?',
      ),
      informalSector: F(
        'Informal workers such as street vendors, small shop owners, service providers, drivers and watchmen who meet the criteria are eligible.',
        'informal workers such as street vendor, small shop owners, service providers, drivers, watch man etc meeting the eligibility criteria',
        'Will the beneficiary of informal sector be eligible to get the subsidy under ISS?',
      ),
      dependentParents: F(
        'Dependent parents of the borrower or spouse are included in the beneficiary family.',
        'Are dependent parents of the borrower or spouse included in the definition of "beneficiary family"?',
        'Are dependent parents of the borrower or spouse included in the definition of "beneficiary family"?',
      ),
      singleUnmarried: F(
        'A single unmarried man or woman can qualify only if the sole owner of the house and the sole borrower; an unmarried earning borrower may take the loan with parents or siblings.',
        'Yes, only if the beneficiary is sole owner of the house and he/she should have taken loan alone.',
        'Will any single unmarried (woman/man) be eligible for subsidy?',
      ),
      vacantPlot: F(
        'A family member owning a vacant plot is not disqualified.',
        'If a family member owns a vacant plot, does this disqualify them from availing of the scheme?',
        'If a family member owns a vacant plot, does this disqualify them from availing of the scheme?',
      ),
      nonResidents: F(
        'The scheme is for citizens of India; NRIs cannot apply.',
        'No, the scheme is available for citizens of India.',
        'Can NRIs apply for the scheme, if they meet all other eligibility criteria?',
      ),
      revisedOldLoan: F(
        'A loan sanctioned before 1 September 2024 does not become eligible by being revised after that date.',
        'If loans sanctioned before September 1, 2024, are revised post this date, will they be eligible for ISS benefits?',
        'If loans sanctioned before September 1, 2024, are revised post this date, will they be eligible for ISS benefits?',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial ISS extra eligibility record from the MIS FAQ.' }],
  },
  {
    id: 'pmay-u2-iss-lender-route',
    name: 'ISS: choosing, confirming and changing the lender, and timing',
    kind: 'process',
    vertical: 'ISS',
    administeringBody: 'MoHUA (PMAY-U 2.0 portal), Central Nodal Agencies and Primary Lending Institutions',
    academicYear: null,
    sourceUrl: SOURCES.manual.url,
    publishedOn: null,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    incomeBands: ['EWS', 'LIG', 'MIG'],
    application: APPLICATION_NOTE,
    facts: {
      pliDefinition: F(
        'A Primary Lending Institution (PLI) is a financial institution giving individual home loans that has signed an MoU with a Central Nodal Agency. A lender with no such MoU does not take part, so ask the lender to confirm it.',
        'Financial Institutions extending individual home loans to borrowers who have signed MoU with any one of the CNAs are termed as PLIs',
        'Who are the Primary Lending Institutions (PLIs)?',
      ),
      homeLoanSection: M(
        'The ISS application form has a Home Loan Details section. If a home loan is already taken the applicant selects Yes and enters the details.',
        'If the User has already availed a Home Loan, select Yes and enter the required details.',
        'User manual, ISS component, "Home Loan Details"',
        33,
      ),
      chooseFivePlis: M(
        'If no loan has been taken yet, the applicant selects No, selects the State and selects five preferred PLIs.',
        'select the State, and select five preferred PLIs',
        'User manual, ISS component, "Home Loan Details"',
        33,
      ),
      onceSanctioned: F(
        'Once any one of the five chosen lenders sanctions the home loan, the application form is disabled on the portal for seeking a loan.',
        'Once a home loan is sanctioned by any of the 5 PLIs based on the applicant’s choice',
        'If a beneficiary select 5 PLIs & one of the PLIs has given the home loan, what will happen?',
      ),
      changeLender: F(
        'A customer can change the selected PLI on the portal after applying; the FAQ gives no conditions.',
        'Is it possible for a customer to change their selected PLI on the portal post-application?',
        'Is it possible for a customer to change their selected PLI on the portal post-application?',
      ),
      branchDisplay: G(
        'Lenders must display the scheme details and contact details at their branches. Ask the branch for them and for the MoU confirmation.',
        'all PLIs shall mandatorily display the details of the scheme along with the contact details at their respective branches',
        'Para 5.4.13',
        39,
      ),
      lateRegistration: F(
        'The lender must claim the first subsidy within 30 days of disbursal. A borrower who applies on the portal only after later disbursements does not get the earlier instalment: register the demand before the loan is disbursed.',
        'No, the PLI shall make the claim the subsidy amount through a proper channel within thirty (30) days',
        'Can a borrower apply on the UWP after receiving subsequent disbursements? Will they still receive the initial instalment of the subsidy?',
      ),
      lenderBearsClaimRisk: F(
        'If the lender misses the 30-day claim, the FAQ says the responsibility is the lender\'s; keep the Application ID and ask the lender for the claim date.',
        'it shall be responsibility of the PLI',
        'How should beneficiaries apply for subsidies through the Unified Web Portal, and what are the steps if they miss the 30-day registration timeline?',
      ),
      rejectionReason: F(
        'When a claim is rejected, an error report with the reason is generated through the portal. The applicant can edit a rejected application and apply again.',
        'An error report will be generated with reason for rejection through UWP.',
        'How should PLIs communicate claim rejections or discrepancies to customers?',
      ),
      annualClaims: F(
        'The first subsidy is claimed within 30 days of disbursal and later subsidies are claimed yearly after the lender checks the loan account and house completion status.',
        'The subsequent subsidy can be claimed on annual basis for the loan account.',
        'What are the timelines and processes for submitting utilization and end-use certificates to CNAs?',
      ),
      geoTagging: F(
        'The house is geo-tagged through the Bhuvan, Bharat HFA or PMAY mobile application by the lender or beneficiary. For a completed house, after the first instalment; for a house under construction, before each instalment; and the completed stage must be captured before the 4th instalment.',
        'Geo-tagging through Bhuvan/Bharat HFA/PMAY mobile application',
        'What is the procedure for geo-tagging beneficiary houses, and what formats are required for uploading this data?',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial ISS lender route record.' }],
  },
  {
    id: 'pmay-u2-iss-after-subsidy',
    name: 'ISS after the subsidy: lock-in, recovery, defaults and residential use',
    kind: 'process',
    vertical: 'ISS',
    administeringBody: 'Primary Lending Institutions and Central Nodal Agencies',
    academicYear: null,
    sourceUrl: SOURCES.faq.url,
    publishedOn: null,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    incomeBands: ['EWS', 'LIG', 'MIG'],
    application: APPLICATION_NOTE,
    facts: {
      preClosure: F(
        'Closing the loan early within the 5-year lock-in stops the subsidy and the subsidy already credited is recovered from the beneficiary.',
        'Subsidy shall discontinue in the event of pre-closure of loan within lock in period (5 years)',
        'Can customer close the loan within 5 years of his completed house through own source of payment, in that scenario partial subsidy credited is to be recovered from customer?',
      ),
      resaleRecovery: F(
        'If the property is resold or transferred within the lock-in period, credited subsidy is refunded, and recovery is mandatory.',
        'Is subsidy recovery mandatory if loans are pre-closed or properties are sold within the lock-in period?',
        'Is subsidy recovery mandatory if loans are pre-closed or properties are sold within the lock-in period?',
      ),
      residentialOnly: F(
        'The house must be used only for residential purposes, self-certified by the beneficiary; otherwise the subsidy is discontinued and already-credited amounts are recovered.',
        'The houses under PMAY-U 2.0 will be used only for residential purpose',
        'What are the implications if a property is used for non-residential purposes?',
      ),
      npaNoRelease: F(
        'Subsidy is not released while the loan account is an NPA or when less than 50% of the principal is outstanding.',
        'The subsidy for a beneficiary shall not be released if the beneficiary Loan account is NPA',
        'Under what circumstances a subsidy be denied to an active loan account of the beneficiary?',
      ),
      npaRegularised: F(
        'If a borrower regularises the loan after it became an NPA, the lender can complete the compliances and claim the subsidy for later instalments.',
        'Yes, the PLI can complete the compliances and claim the subsidy.',
        'If a customer regularizes their loan post-NPA, will they become eligible for subsequent subsidy instalments?',
      ),
      insuranceClosure: F(
        'If a borrower dies and insurance closes the loan, the subsidy may not be recovered from family members; the case is closed with documents and intimation to the CNA.',
        'In case of demise, the subsidy may not be recovered from the family members of the deceased.',
        'In case of demise of customer and insurance is settled for closure of loan, do PLI need to recover subsidy as loan is closed within 5 years.',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial ISS after-subsidy record.' }],
  },
  {
    id: 'pmay-u2-iss-calculator',
    name: 'The official ISS Subsidy Calculator and its input limits',
    kind: 'tool',
    vertical: 'ISS',
    administeringBody: 'MoHUA (PMAY-U 2.0 portal)',
    academicYear: null,
    sourceUrl: SOURCES.calculator.url,
    publishedOn: null,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    incomeBands: ['EWS', 'LIG', 'MIG'],
    application: APPLICATION_NOTE,
    facts: {
      toolExists: C(
        'The portal has an "ISS Subsidy Calculator" page that asks for annual family income, loan amount, tenure in months, whether this is a first pucca house, woman ownership, woman in the beneficiary family and carpet area. Use it for a figure; this guide does not compute a subsidy.',
        'ISS Subsidy Calculator',
        'Calculator page title and form fields',
      ),
      inputLimits: C(
        'The calculator\'s own input limits are: loan Rs 1,00,000 to Rs 25,00,000, tenure 21 to 144 months, family income up to Rs 9,00,000, and carpet area 10 to 120 sqm.',
        'var minLoan = 100000; var maxLoan = 2500000;',
        'Calculator page script, input limits',
        { caveat: 'The calculator accepts tenures from 21 months, but the FAQ says the loan tenure must be at least 5 years to qualify. A calculator figure is therefore not a confirmation of eligibility.' },
      ),
      tenureLimits: C(
        'The calculator accepts a tenure from 21 months (1.75 years) to 144 months (12 years).',
        'var minTenure = 21; var maxTenure = 144;',
        'Calculator page script, input limits',
        { caveat: 'The FAQ minimum is 5 years; see inputLimits.' },
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record of the official calculator and its input limits.' }],
  },
];

/** Ordered ISS journey. Each step lists the facts it rests on as [recordId, field], on main or in this file. */
export const ISS_JOURNEY = [
  { order: 1, id: 'check-conditions', title: 'Check the conditions against your own figures (not an approval)', where: 'this guide / official portal', refs: [['pmay-u2-iss', 'cutoff'], ['pmay-u2-iss', 'incomeProof'], ['pmay-u2-iss', 'subsidyLimits'], ['pmay-u2-iss-eligibility-extra', 'grossIncome']] },
  { order: 2, id: 'confirm-lender', title: 'Confirm the lender takes part (an MoU with a Central Nodal Agency) and ask for the scheme details at the branch', where: 'lender branch', refs: [['pmay-u2-iss-lender-route', 'pliDefinition'], ['pmay-u2-iss-lender-route', 'branchDisplay']] },
  { order: 3, id: 'register', title: 'Register the demand on the portal before the loan is disbursed and choose lenders', where: 'official portal', refs: [['pmay-u2-iss', 'howToApply'], ['pmay-u2-iss-lender-route', 'chooseFivePlis'], ['pmay-u2-iss-lender-route', 'lateRegistration']] },
  { order: 4, id: 'documents', title: 'Prepare documents (see the documents record) and confirm the property type is eligible', where: 'lender', refs: [['pmay-u2-iss-eligibility-extra', 'landAloneExcluded'], ['pmay-u2-iss-eligibility-extra', 'repairExcluded'], ['pmay-u2-iss-eligibility-extra', 'landPlusConstruction']] },
  { order: 5, id: 'loan', title: 'Loan sanction and disbursal; the lender claims within 30 days; no processing fee up to the eligible amount', where: 'lender', refs: [['pmay-u2-iss', 'noFee'], ['pmay-u2-iss-lender-route', 'onceSanctioned'], ['pmay-u2-iss-lender-route', 'lenderBearsClaimRisk']] },
  { order: 6, id: 'track', title: 'Track registration, claim approval and subsidy credit', where: 'official portal / SMS', refs: [['pmay-u2-iss', 'statusTracking'], ['pmay-u2-iss-lender-route', 'rejectionReason']] },
  { order: 7, id: 'geo-tag', title: 'Geo-tag the house as the payment plan requires', where: 'official app', refs: [['pmay-u2-iss-lender-route', 'geoTagging']] },
  { order: 8, id: 'after', title: 'Keep the loan standard, keep the house residential, and know the lock-in recovery rules', where: 'borrower', refs: [['pmay-u2-iss-after-subsidy', 'npaNoRelease'], ['pmay-u2-iss-after-subsidy', 'residentialOnly'], ['pmay-u2-iss-after-subsidy', 'preClosure'], ['pmay-u2-iss-after-subsidy', 'resaleRecovery']] },
];

/** Warning text shown wherever the guide is shown. */
export const FRAUD_WARNING =
  'Civic Help Setu does not collect Aadhaar numbers, OTPs, passwords, bank details or any fee, and cannot apply for a subsidy or loan for you. Register only on the official PMAY-U 2.0 portal (pmaymis.gov.in) and borrow only from a lender that confirms an MoU with a Central Nodal Agency. Lenders are not to charge a processing fee up to the eligible loan amount; report any agent who promises a subsidy for a payment. No subsidy date is guaranteed.';

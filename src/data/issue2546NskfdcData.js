/**
 * @file issue2546NskfdcData.js
 * @description Versioned, source-grounded records for National Safai Karamcharis Finance and Development Corporation (NSKFDC)
 * loan and support schemes for safai karamcharis, waste pickers, manual scavengers and their dependants (#2546).
 *
 * Provenance rules
 * - Every fact is { value, sourceUrl, publishedOn, publishedBasis, locator, quote, lastVerifiedOn, capturedOn, captureUrl, readVia }.
 * - sourceUrl is the official nskfdc.nic.in page. On 2026-12-07 the live nskfdc.nic.in host could not be reached from the
 *   researcher's network (connection refused / timeout), so the text was read from dated Internet Archive captures of those
 *   official pages (captureUrl, capturedOn). The facts are therefore SNAPSHOTS: they are what the official page said on
 *   capturedOn and are never presented as "current" until a maintainer re-checks the live page.
 * - publishedOn is the "Last update" stamp printed in the page footer (it may be a site-wide stamp rather than a change date for
 *   that page; see publishedBasis). null means nothing is printed.
 * - Quotes are short extracts of the page text. Anything not read from an official page is absent, never invented.
 * - Records are `pending_review`; a maintainer must approve them.
 */

export const VERIFIED_ON = '2026-12-07';
export const READ_VIA = 'Internet Archive capture of the official page (live host unreachable on 2026-12-07)';
export const PAGE_STAMP_BASIS = 'Footer "Last update" stamp on the page (may be site-wide, not a change date for this page)';
export const NOT_PRINTED_BASIS = 'No publication date printed; file name indicates 2024-25 only';

const IA = 'https://web.archive.org/web/';

/** The official pages that were read, with the capture each one was read from. */
export const SOURCES = Object.freeze({
  generalTermLoan: { url: 'https://nskfdc.nic.in/en/content/schemes-programmes/general-term-loan-tl', pub: '2026-01-14', cap: '2026-01-19', capUrl: `${IA}20260119133945/https://www.nskfdc.nic.in/en/content/schemes-programmes/general-term-loan-tl` },
  microCredit: { url: 'https://nskfdc.nic.in/en/content/schemes-programmes/micro-credit-finance-mcf', pub: '2026-01-14', cap: '2026-01-19', capUrl: `${IA}20260119150603/https://www.nskfdc.nic.in/en/content/schemes-programmes/micro-credit-finance-mcf` },
  educationLoan: { url: 'https://nskfdc.nic.in/en/content/schemes-programmes/education-loan-el', pub: '2026-01-14', cap: '2026-01-19', capUrl: `${IA}20260119144251/https://www.nskfdc.nic.in/en/content/schemes-programmes/education-loan-el` },
  loanSchemes: { url: 'https://nskfdc.nic.in/en/content/schemes-programmes/loan-schemes', pub: '2026-01-14', cap: '2026-01-19', capUrl: `${IA}20260119152303/https://www.nskfdc.nic.in/en/content/schemes-programmes/loan-schemes` },
  suy: { url: 'https://nskfdc.nic.in/en/content/home/swachhta-udyami-yojana-suy', pub: '2026-04-17', cap: '2026-04-18', capUrl: `${IA}20260418064656/https://www.nskfdc.nic.in/en/content/home/swachhta-udyami-yojana-suy` },
  eligibilitySafai: { url: 'https://nskfdc.nic.in/en/content/eligibility-criteria/safai-karmchari', pub: '2026-04-17', cap: '2026-04-18', capUrl: `${IA}20260418075815/https://www.nskfdc.nic.in/en/content/eligibility-criteria/safai-karmchari` },
  eligibilityScavenger: { url: 'https://nskfdc.nic.in/en/content/eligibility-criteria/manual-scavengers', pub: '2026-05-18', cap: '2026-05-18', capUrl: `${IA}20260518102054/https://www.nskfdc.nic.in/en/content/eligibility-criteria/manual-scavengers` },
  howToApply: { url: 'https://nskfdc.nic.in/en/content/home/how-apply', pub: '2026-06-08', cap: '2026-06-10', capUrl: `${IA}20260610150937/https://nskfdc.nic.in/en/content/home/how-apply` },
  faq: { url: 'https://nskfdc.nic.in/en/content/home/faq', pub: '2026-06-08', cap: '2026-06-13', capUrl: `${IA}20260613052539/https://www.nskfdc.nic.in/en/content/home/faq` },
  namaste: { url: 'https://nskfdc.nic.in/en/content/home/namaste', pub: '2026-05-18', cap: '2026-05-18', capUrl: `${IA}20260518085120/https://www.nskfdc.nic.in/en/content/home/namaste` },
  srms: { url: 'https://nskfdc.nic.in/en/content/home/srms-brief', pub: '2026-03-10', cap: '2026-03-15', capUrl: `${IA}20260315115737/https://nskfdc.nic.in/en/content/home/srms-brief` },
  channelisingAgencies: { url: 'https://nskfdc.nic.in/en/content/home/list-channelizing-agencies', pub: '2026-05-18', cap: '2026-05-18', capUrl: `${IA}20260518092922/https://www.nskfdc.nic.in/en/content/home/list-channelizing-agencies` },
  contact: { url: 'https://nskfdc.nic.in/en/content/home/contact-us', pub: '2026-05-18', cap: '2026-05-18', capUrl: `${IA}20260518100026/https://www.nskfdc.nic.in/en/content/home/contact-us` },
  grievance: { url: 'https://nskfdc.nic.in/en/grievance/conte', pub: '2026-06-08', cap: '2026-06-13', capUrl: `${IA}20260613053136/https://www.nskfdc.nic.in/en/grievance/conte` },
  loanApplication: { url: 'https://nskfdc.nic.in/en/node/add/loan-application', pub: null, cap: '2026-05-14', capUrl: `${IA}20260514192839/https://nskfdc.nic.in/en/node/add/loan-application` },
  lendingPolicy: { url: 'https://nskfdc.nic.in/en/system/files/LPG%202024-25_0.pdf', pub: null, cap: '2025-05-12', capUrl: `${IA}20250512125001/https://www.nskfdc.nic.in/en/system/files/LPG%202024-25_0.pdf`, notPrinted: true },
});

/** Builds one field-level fact from a source, a clause/page locator and a short quote. */
const fact = (src, value, locator, quote) => ({
  value,
  sourceUrl: src.url,
  publishedOn: src.pub,
  publishedBasis: src.notPrinted ? NOT_PRINTED_BASIS : src.pub ? PAGE_STAMP_BASIS : 'Not printed on the page',
  locator,
  quote,
  lastVerifiedOn: VERIFIED_ON,
  capturedOn: src.cap,
  captureUrl: src.capUrl,
  readVia: READ_VIA,
});

const S = SOURCES;
const LPG_NOTE = 'Lending Policies and Guidelines (LPG) 2024-25 PDF';

const common = {
  administeringBody: 'National Safai Karamcharis Finance & Development Corporation (NSKFDC), a Government of India undertaking under the Ministry of Social Justice & Empowerment',
  geographicCoverage: 'All India; loans are routed through the State Channelizing Agency nominated by each State/UT, or through participating Regional Rural Banks / Public Sector Banks',
  reviewStatus: 'pending_review',
  version: 1,
  academicYear: null,
  application: {
    status: 'no_dated_window',
    opensOn: null,
    closesOn: null,
    noticeUrl: null,
    noticeDate: null,
    note: 'No application deadline or opening date was found on the pages read. Do not treat any scheme as open for applications from this guide; ask the channelising agency.',
  },
};

export const NSKFDC_RECORDS = [
  {
    ...common,
    id: 'nskfdc-target-group-eligibility',
    name: 'Who NSKFDC support is meant for (safai karamcharis, waste pickers, manual scavengers, dependants)',
    kind: 'eligibility',
    benefitKind: 'information',
    sourceUrl: S.faq.url,
    publishedOn: S.faq.pub,
    lastVerifiedOn: VERIFIED_ON,
    needs: ['equipment', 'small-business', 'general-business', 'education-india', 'education-abroad', 'training'],
    facts: {
      safaiKaramchariDefinition: fact(S.eligibilitySafai,
        'Safai Karamchari: a person engaged in or employed for any sanitation work, including his or her dependants. A dependant is a family member who depends on them and is 18 or older for financial assistance; for skill training the age limit is 18 to 45 years.',
        'Eligibility Criteria > Safai Karmchari page, two paragraphs', 'A person engaged in or employed for any sanitation work and includes his/her dependents.'),
      lendingPolicyTargetGroup: fact(S.lendingPolicy,
        'The lending policy defines Safai Karamchari to include waste pickers and to exclude domestic workers and manual scavengers, and lists waste pickers, manual scavengers and their dependants as the target group.',
        `${LPG_NOTE}, V. Target Group, printed p.4`, 'includes waste pickers, but excludes domestic worker and manual scavengers'),
      manualScavengerDefinition: fact(S.eligibilityScavenger,
        'Manual scavenger is defined by the statutory wording: a person engaged or employed to manually clean, carry, dispose of or handle human excreta in an insanitary latrine, open drain or pit or on a railway track. A person using notified devices and protective gear is not deemed a manual scavenger.',
        'Eligibility Criteria > Manual Scavengers page', 'manually cleaning, carrying, disposing of, or otherwise handling in any manner, human excreta'),
      proofOfOccupation: fact(S.faq,
        'Eligible: scavengers/safai karamcharis and dependants identified under the national scavenger-rehabilitation survey, registered cooperative societies and legally constituted associations or firms of the target group, and persons who produce a certificate from the local revenue officer, municipal or cantonment officer, railway officer, a gazetted-rank head of a government department, an elected municipal member, a gram panchayat pradhan, or a Regional Manager of a Regional Rural Bank or nationalised bank. A person on the final state/UT manual-scavenger list under the 2013 Act need not give a certificate.',
        'FAQ, question "What are the eligibility criteria?"', 'need not to provide any certificate once his/her name appeared in the final list of Manual Scavengers'),
      casteAndIncome: fact(S.faq,
        'Eligibility is based on occupation, not caste or a caste certificate. No income limit is fixed for financial assistance. Priority, other things being equal, goes to manual scavengers (especially those with income below double the poverty line), women, and disabled persons in the target group.',
        'FAQ, questions "Is the eligibility based on Caste?" and "Is there are income limit?"', 'No income limit is fixed for availing financial assistance.'),
      exclusionsAndLimits: fact(S.lendingPolicy,
        'Projects are judged on financial viability and income-generating capacity. NSKFDC does not finance infrastructure development on its own; it can consider it only where it leads to income generation. Assistance is for the target group and their organisations only; no exclusion list beyond these statements was found.',
        `${LPG_NOTE}, IV. Eligibility Criteria printed p.3; VII. Activities printed p.14-15`, 'it will not finance merely infrastructure development schemes'),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from NSKFDC eligibility, FAQ and lending policy pages.' }],
  },

  {
    ...common,
    id: 'nskfdc-general-term-loan',
    name: 'NSKFDC General Term Loan (repayable loan for any viable income-generating activity)',
    kind: 'loan',
    benefitKind: 'loan',
    sourceUrl: S.generalTermLoan.url,
    publishedOn: S.generalTermLoan.pub,
    lastVerifiedOn: VERIFIED_ON,
    needs: ['general-business', 'equipment', 'small-business'],
    facts: {
      benefitType: fact(S.generalTermLoan,
        'This is a repayable loan through a channelising agency. It is not a grant.',
        'General Term Loan (TL) page, first paragraph', 'term loans are extended through State Channelising Agencies (SCA), Regional Rural Banks(RRBs) and Nationalised Banks'),
      purpose: fact(S.generalTermLoan,
        'Assistance for any viable income-generating scheme, including sanitation-related activities, with a maximum project cost of Rs 15.00 lakh.',
        'General Term Loan (TL) page, scheme description', 'any viable income generating schemes including sanitation related activities'),
      limitAndRates: fact(S.generalTermLoan,
        'Upto Rs 15.00 lakh. Interest charged by NSKFDC to the channelising agency 4.5% p.a.; interest charged to the beneficiary 9% p.a. Repayment up to 10 years after an implementation period of 4 months and a moratorium of 6 months. The same site shows different figures elsewhere; see conflictingFigures.',
        'General Term Loan (TL) page, rate table and repayment line', 'Upto Rs. 15.00 Lac 4.5% p.a. 9% p.a.'),
      conflictingFigures: fact(S.loanSchemes,
        'The Loan Schemes summary page lists General Term Loan at up to Rs 10.00 lakh with 4% p.a. (agency) and 8% p.a. (beneficiary), and 4.5% / 9% for above Rs 10 lakh up to Rs 15 lakh. The 2024-25 lending policy gives the same two-band table. So Rs 10 lakh or less may carry 8%, and above that 9%. The single-line 9% on the scheme page is not reconciled here. Confirm the rate with the channelising agency before relying on it.',
        'Loan Schemes page, row 4 General Term Loan; Lending Policy "Loan schemes at a glance" printed p.5', 'General Term Loan (GTL) Upto Rs.10.00 lacs 4% p.a. 8% p.a.'),
      contribution: fact(S.generalTermLoan,
        'No promoter\'s contribution for projects costing up to Rs 2.00 lakh. Above Rs 2.00 lakh the beneficiary contribution is 5% (the page says 5% from the beneficiary and 5% from the channelising agency). Loan up to 90% of unit cost; the remaining 10% comes from the channelising agency as loan, subsidy or promoter\'s contribution, or other sources.',
        'General Term Loan (TL) page, contribution paragraphs', 'Promoter’s contribution is not insisted upon for projects costing upto Rs.2.00 lac.'),
      howToApply: fact(S.howToApply,
        'Applications are made to the district office of the State Channelizing Agency, or to a branch of a participating Regional Rural Bank or nationalised bank, not to NSKFDC directly.',
        'How to Apply page, paragraph 1', 'submitted by the beneficiaries to the District Offices of State Channelizing Agencies'),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from NSKFDC General Term Loan, Loan Schemes and How to Apply pages.' }],
  },

  {
    ...common,
    id: 'nskfdc-micro-credit-finance',
    name: 'NSKFDC Micro Credit Finance (small repayable loan for petty trade)',
    kind: 'loan',
    benefitKind: 'loan',
    sourceUrl: S.microCredit.url,
    publishedOn: S.microCredit.pub,
    lastVerifiedOn: VERIFIED_ON,
    needs: ['small-business'],
    facts: {
      benefitType: fact(S.microCredit,
        'A repayable loan through a channelising agency. It is not a grant.',
        'Micro Credit Finance (MCF) page, first paragraph', 'loans are provided through State Channelizing Agencies (SCAs)'),
      scopeAndLimit: fact(S.microCredit,
        'For safai karamcharis and scavengers and their dependants, for small and petty trade/business and sundry income-generating activities: project cost up to Rs 1,00,000 per beneficiary; for a group of 10 persons up to Rs 10.00 lakh, restricted to Rs 1,00,000 per beneficiary.',
        'Micro Credit Finance (MCF) page, scheme description', 'maximum cost upto Rs.1,00,000/- per beneficiaries'),
      ratesAndRepayment: fact(S.microCredit,
        'On the scheme page: 2% p.a. charged to the channelising agency and 5% p.a. charged to the beneficiary. Repayment: 3 years after an implementation period of 4 months and a moratorium of 6 months. The summary page and the lending policy give 3% / 7%; see conflictingFigures.',
        'Micro Credit Finance (MCF) page, rate table', '2% p.a. 5% p.a.'),
      conflictingFigures: fact(S.loanSchemes,
        'The Loan Schemes summary page and the 2024-25 lending policy list Micro Credit Finance at Rs 1.00 lakh with 3% p.a. (agency) and 7% p.a. (beneficiary), against 2% and 5% on the scheme page. The official pages disagree; the rate actually charged is unverified. Ask the channelising agency for the sanctioned rate in writing.',
        'Loan Schemes page, row 3; Lending Policy "Loan schemes at a glance" printed p.5', 'Micro Credit Finance (MCF) Upto Rs.1.00 Lac 3% p.a. 7% p.a.'),
      contribution: fact(S.microCredit,
        'Promoter\'s contribution is not insisted upon from beneficiaries. The loan component can be up to 90% of unit cost; the remaining 10% is provided by the channelising agency as loan, subsidy or other funds.',
        'Micro Credit Finance (MCF) page, contribution paragraphs', 'Promoter’s contribution is not insisted upon from the beneficiaries'),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from NSKFDC Micro Credit Finance and Loan Schemes pages.' }],
  },

  {
    ...common,
    id: 'nskfdc-education-loan',
    name: 'NSKFDC Education Loan (repayable loan for higher study)',
    kind: 'loan',
    benefitKind: 'loan',
    sourceUrl: S.educationLoan.url,
    publishedOn: S.educationLoan.pub,
    lastVerifiedOn: VERIFIED_ON,
    needs: ['education-india', 'education-abroad'],
    facts: {
      benefitType: fact(S.educationLoan,
        'A repayable loan for students from the target group, extended through a channelising agency only; no assistance is given directly to the candidate. It is not a scholarship.',
        'Education Loan (EL) page, first line; Lending Policy Education Loan section', 'The assistance shall be provided through Channelizing Agencies (CAs) of NSKFDC only.'),
      coursesCovered: fact(S.educationLoan,
        'Graduation or higher professional/technical courses (medical, engineering, management, law, IT/computers); graduation in all disciplines; job-oriented courses of at least one year (sanitary inspector, diploma in physiotherapy, pathology, nursing, hotel management and tourism, journalism and mass communication, geriatric care); and academic/professional courses such as B.Ed, Ph.D, language courses, BCA, MCA, from authorised or recognised institutes.',
        'Education Loan (EL) page, bullet list', 'Professional or Technical Education of Graduation or higher levels'),
      limitAndRates: fact(S.educationLoan,
        'Study in India up to Rs 10.00 lakh: 2% p.a. to the channelising agency and 6% p.a. to the beneficiary. Study abroad up to Rs 20.00 lakh: 3% p.a. and 7% p.a. A 0.5% p.a. rebate applies for women candidates studying in India. Repayment 5 years after the course ends, with a one-year moratorium.',
        'Education Loan (EL) page, rate table; Loan Schemes page row 5', 'Study in India -upto Rs.10.00 Lac Study in Abroad -upto Rs.20.00Lac'),
      interestReimbursement: fact(S.educationLoan,
        'The page says the interest on an education loan for study in India is reimbursable under a Ministry of Education scheme for beneficiaries whose family annual income is up to Rs 4.50 lakh. The scheme name, application route and whether it is currently running were not verified.',
        'Education Loan (EL) page, bracketed note', 'reimbursable under the scheme of Ministry of Education,Government of India'),
      coverageAndContribution: fact(S.lendingPolicy,
        'The loan may cover admission and tuition fees, books and stationery, examination fee, boarding and lodging, and insurance premium. Up to 90% of the cost; 10% is arranged by the student or the channelising agency. Interest is payable quarterly from disbursement.',
        `${LPG_NOTE}, Education Loan section, printed p.9`, 'Admission Fees & Tuition Fee.'),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from NSKFDC Education Loan page and lending policy.' }],
  },

  {
    ...common,
    id: 'nskfdc-swachhta-udyami-yojana',
    name: 'Swachhta Udyami Yojana (loan for sanitation vehicles and equipment)',
    kind: 'loan',
    benefitKind: 'loan',
    sourceUrl: S.suy.url,
    publishedOn: S.suy.pub,
    lastVerifiedOn: VERIFIED_ON,
    needs: ['equipment'],
    facts: {
      purpose: fact(S.suy,
        'Financial assistance for procurement and operation of sanitation-related vehicles, with the twin aims of cleanliness and livelihood for safai karamcharis and liberated manual scavengers. Urban local bodies are also listed as eligible.',
        'Swachhta Udyami Yojana (SUY) page, introduction and salient features', 'financial assistance for Procurement & Operation of Sanitation related Vehicles'),
      limits: fact(S.suy,
        'The page states loans up to Rs 15.00 lakh (individual/SHG/JRG/cooperative) and up to Rs 50.00 lakh (SHG/JRG/cooperative); repayment seven years after an implementation period of 120 days and a moratorium of 180 days.',
        'SUY page, salient features table rows 3, 5, 6', 'Upto Rs.15.00 lacs (Individual /SHG/JRG/cooperative)'),
      rates: fact(S.suy,
        'The SUY page says interest is not more than 7% p.a., with a 1% rebate for women beneficiaries and 0.5% for timely repayment. The Loan Schemes page lists 3% p.a. (agency) and 6% p.a. (beneficiary) for individuals/groups, with 1% rebate for women and 0.5% for timely repayment. The two official pages are worded differently; the rate actually charged is unverified.',
        'SUY page row 4; Loan Schemes page row 9a', 'Not More than 7% per annum.'),
      equipmentLoanVsSubsidy: fact(S.lendingPolicy,
        'The loan is repayable. In addition to concessional interest, a separate front-end capital subsidy for mechanised cleaning equipment is described under the manual-scavenger rehabilitation scheme (see nskfdc-srms-and-namaste). Whether a person gets that subsidy depends on that scheme, not on the loan.',
        `${LPG_NOTE}, 9. Swachhta Udyami Yojana, "Subsidy for the Target Group of NSKFDC", printed p.13`, 'capital and interest subsidy for procurement of mechanised cleaning equipments/vehicles'),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from NSKFDC SUY page, Loan Schemes page and lending policy.' }],
  },

  {
    ...common,
    id: 'nskfdc-srms-and-namaste',
    name: 'Manual-scavenger rehabilitation (SRMS) and the NAMASTE scheme: grants and subsidy, not loans',
    kind: 'support',
    benefitKind: 'subsidy',
    sourceUrl: S.srms.url,
    publishedOn: S.srms.pub,
    lastVerifiedOn: VERIFIED_ON,
    needs: ['equipment', 'general-business', 'training'],
    facts: {
      srmsComponents: fact(S.srms,
        'The page lists SRMS components "as revised upto 2020-21": one-time cash assistance of Rs 40,000 to an identified manual scavenger (a grant); credit-linked capital subsidy with concessional loans for projects up to Rs 15.00 lakh; skill training up to two years with a stipend of Rs 3,000 a month; interest subsidy on loans; health insurance cover under Ayushman Bharat; behavioural skill training and health camps. Identification of manual scavengers is done by State Governments through surveys.',
        'SRMS Brief page, section 1 component list', 'Onetime cash assistance of Rs.40000/- to identified manual scavenger.'),
      srmsRevision: fact(S.srms,
        'The page says the scheme was revised with effect from 1.4.2021: capital subsidy raised to a maximum of Rs 5.00 lakh, paid upfront, and admissible to groups; individual project cost limit Rs 15 lakh; group projects up to Rs 50 lakh for a maximum of 5 beneficiaries with a per-beneficiary subsidy cap of Rs 3.75 lakh. The page also has an interest-rate table whose pre-revised and revised columns could not be told apart in the text read, so no rate is recorded here.',
        'SRMS Brief page, section 2 "Revised guidelines of the scheme" and table', 'Capital subsidy to be paid upfront in place of back-ended capital subsidy earlier.'),
      namasteStatus: fact(S.namaste,
        'The NAMASTE scheme is described as a Central Sector Scheme launched in 2023-24 for sewer and septic tank workers, with the components of the erstwhile Self Employment for Rehabilitation of Manual Scavengers; waste pickers were added from 2024-25. It lists capital subsidy for procurement of sanitation projects under SUY. Whether the SRMS amounts above still apply unchanged under NAMASTE, and the current guideline text, were not read: the guideline files on the page showed "0 bytes". Treat those amounts as unverified for today.',
        'NAMASTE page, first two paragraphs and goals list', 'having the components of erstwhile ‘Self Employment for Rehabilitation of Manual Scavengers (MS)'),
      namasteTargetGroup: fact(S.namaste,
        'NAMASTE target group: sewer and septic tank workers engaged in emptying septic tanks or cleaning sewerage networks, whether engaged by urban local bodies, parastatal agencies, private sanitation service organisations or private contractors; and informal waste pickers and sorters who have worked at least 6 months.',
        'NAMASTE page, target group lists', 'Informal workers/sorters engaged in this activity for a minimum period of 6 months.'),
      namasteTraining: fact(S.faq,
        'The FAQ says that as of FY 2025-26 skill training is provided under NAMASTE, in three types: Institutional Linkage Programme (1 to 6 months, with stipend), Skill up-gradation Training (up to 2 months) and Entrepreneurship Development Programme (up to 1 month).',
        'FAQ, "ABOUT TRAINING" questions', 'As of FY 2025-26 Skill Training is being provided under NAMASTE scheme'),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from NSKFDC SRMS Brief, NAMASTE and FAQ pages.' }],
  },

  {
    ...common,
    id: 'nskfdc-application-and-grievance-route',
    name: 'How to apply, who sanctions, and where to complain (NSKFDC loan route)',
    kind: 'process',
    benefitKind: 'information',
    sourceUrl: S.howToApply.url,
    publishedOn: S.howToApply.pub,
    lastVerifiedOn: VERIFIED_ON,
    needs: ['equipment', 'small-business', 'general-business', 'education-india', 'education-abroad', 'training'],
    facts: {
      applicationRoute: fact(S.howToApply,
        'The beneficiary applies at the district office of the State Channelizing Agency, or a branch of a participating Regional Rural Bank or nationalised bank. That body scrutinises the application and appraises viability and sends viable proposals to NSKFDC. NSKFDC\'s Project Appraisal Committee examines them and the Board of Directors sanctions; a sanction letter (Letter of Intent) goes to the agency or bank, which releases the loan to the beneficiary after signing the agreement. No promised timeline, approval guarantee or selection criteria beyond viability appraisal were found.',
        'How to Apply page, paragraphs 1 to 3', 'the viable projects are sent to NSKFDC along with their recommendations'),
      channellingAgencies: fact(S.lendingPolicy,
        'State Channelizing Agencies are nominated by State Governments/UTs (often the state Scheduled Castes finance corporation); selected Regional Rural Banks and Public Sector Banks act as Additional Channelizing Agencies. NSKFDC lends to these agencies; they sanction and disburse to beneficiaries and are responsible for utilisation and recovery of the loan.',
        `${LPG_NOTE}, VIII Channelizing Agencies and IX Procedure, printed p.15`, 'Channelizing Agencies (CAs) will further sanction and disburse loans to the identified beneficiaries.'),
      agencyDirectory: fact(S.channelisingAgencies,
        'NSKFDC publishes a state-wise list of State Channelizing Agencies and participating banks with addresses, telephone numbers and email addresses. This guide does not copy individual agency contacts, because they change; use the official list.',
        'List of Channelizing Agencies page, part A (State Channelizing Agencies) and bank lists', 'State Channelizing Agencies nominated by State Govts./ Union Territory Administrations'),
      onlineApplication: fact(S.loanApplication,
        'The NSKFDC website has an online "Create Loan Application" form. It asks for items such as the applicant\'s name, address, a UID number, beneficiary category and loan scheme, and allows a certificate upload. Whether and how an online submission is processed was not verified. Civic Help Setu does not collect or submit any of these details, and never asks for Aadhaar, OTP or bank credentials.',
        'Loan application page, form fields (read from capture, not submitted)', 'Create Loan Application'),
      grievance: fact(S.grievance,
        'The NSKFDC site has a Feedback/Grievance form with a problem type (training, loan, others), name, category (manual scavenger, safai karamchari, waste picker), contact number, subject and message. Response time and escalation levels were not found.',
        'Feedback page, form fields', 'Type Of Problem'),
      headOfficeContact: fact(S.contact,
        'NSKFDC, NTSC, 3rd Floor, E-Block, NSIC, Okhla Industrial Estate-III, New Delhi-110020. Telephone 011-26382476, 26382477, 26382478; fax 011-26382479; email shown as nskfdc-msje[at]nic[dot]in (written this way on the page).',
        'Contact Us page', 'NSKFDC, NTSC,3rd Floor, E-Block, NSIC, Okhla Industrial Estate- III, New Delhi-110020'),
      feesAndAgents: fact(S.howToApply,
        'The pages read describe no fee, agent or broker in the process; the process runs through the channelising agency and NSKFDC. Do not pay anyone to "arrange" a loan or subsidy, and do not share OTP, Aadhaar or bank credentials with a person who offers to.',
        'How to Apply page (absence of any fee or agent step)', 'funds are released to the SCAs/RRBs/Nationalised Bank for onward disbursement'),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from NSKFDC How to Apply, Contact Us, Feedback, loan application and channelising agency pages.' }],
  },
];

/** Plain-language meaning of each assistance type so loans, grants and subsidies are not confused. Definitions, not scheme facts. */
export const BENEFIT_KIND_GUIDE = Object.freeze({
  loan: 'Money you must repay with interest through a channelising agency or bank; not a grant.',
  subsidy: 'A part of project cost or interest that the government pays; separate from the loan and subject to its own scheme rules.',
  information: 'An explanation of who can apply or how a process works; it is not a benefit.',
});

export const NEEDS = Object.freeze(['equipment', 'small-business', 'general-business', 'education-india', 'education-abroad', 'training']);
export const OCCUPATIONS = Object.freeze(['safai-karamchari', 'waste-picker', 'manual-scavenger', 'dependant', 'unsure']);

export const SAFETY_WARNINGS = Object.freeze([
  'Never pay a fee or "commission" to anyone to get an NSKFDC loan or subsidy; the pages read describe none.',
  'Never share an OTP, password, Aadhaar number or bank login with anyone, including people who say they are from NSKFDC or a bank.',
  'Apply only through the district office of your State Channelizing Agency, a participating bank branch, or the official nskfdc.nic.in site.',
  'Civic Help Setu does not collect, store or submit Aadhaar numbers, OTPs, bank details or original documents.',
]);

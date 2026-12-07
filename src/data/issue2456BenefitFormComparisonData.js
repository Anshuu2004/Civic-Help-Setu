/**
 * @file issue2456BenefitFormComparisonData.js
 * @description Versioned, source-grounded comparison profiles that standardise how a scheme benefit is labelled (#2456), so that a
 * loan, a loan-linked subsidy or a subsidy is not mistaken for a free asset.
 *
 * Seven profiles from official pages read on 2026-12-07: PMAY-Urban 2.0 (interest subsidy and beneficiary-led construction),
 * PM Vishwakarma (toolkit incentive and credit), PM Surya Ghar (rooftop solar subsidy), ADIP (assistive devices) and the National
 * Handicrafts Development Programme (interest subvention and margin money). Each profile answers up to five questions: who pays whom,
 * what the beneficiary contributes, what is repaid, whether a vendor is restricted, and the conditions. A question the source does not
 * answer has no fact key and is shown as "not stated", never filled in.
 *
 * Every fact is { value, sourceUrl, publishedOn, publishedBasis, locator, quote, lastVerifiedOn }. `quote` is a short verbatim excerpt
 * machine-checked against the fetched text on 2026-12-07. `publishedOn: null` means no full date is printed. Records are
 * `pending_review` and none has an application window. Asset-level records for some of these schemes also exist in the asset-benefit
 * directory (#2439); this file adds only the comparison dimensions.
 */

export const VERIFIED_ON = '2026-12-07';

const PMAY_FAQ = 'https://pmaymis.gov.in/PMAYMIS2_2024/faq.html';
const VISH_FAQ = 'https://pmvishwakarma.gov.in/Home/FAQ';
const SG_PIB = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2010674&reg=48&lang=2';
const ADIP = 'https://depwd.gov.in/en/adip-scheme/';
const NHDP = 'https://indian.handicrafts.gov.in/static-pdf/scheme-guideline.pdf';

const f = (value, sourceUrl, publishedOn, publishedBasis, locator, quote) => ({
  value, sourceUrl, publishedOn, publishedBasis, locator, quote, lastVerifiedOn: VERIFIED_ON,
});
const pmay = (value, locator, quote) => f(value, PMAY_FAQ, null, 'The FAQ page prints no publication or update date.', locator, quote);
const vish = (value, locator, quote) => f(value, VISH_FAQ, null, 'The FAQ page prints no publication or update date.', locator, quote);
const sg = (value, locator, quote) => f(value, SG_PIB, '2024-03-01', 'PIB feature "PM Surya Ghar Muft Bijlee Yojana", Posted On 01 MAR 2024.', locator, quote);
const adip = (value, locator, quote) => f(value, ADIP, null, 'The page prints "last revised on 26.09.2024" for the scheme and a footer "Last Updated: 10.11.2026" that may be site-wide.', locator, quote);
const nhdp = (value, locator, quote) => f(value, NHDP, null, 'Title page reads "Guidelines for National Handicrafts Development Programme (NHDP) (2021-22 to 2025-26)"; no day is printed.', locator, quote);
const gap = (topic, note) => ({ topic, status: 'not_specified_in_sources_read', note, checkedOn: VERIFIED_ON });
const dim = (factKey) => ({ factKey });

/** The standard labels. These are Civic Help Setu definitions of terms, not scheme facts. */
export const BENEFIT_LABELS = Object.freeze({
  grant: { meaning: 'Money given for a purpose that you do not repay.', freeOfRepayment: true, payerOfRemainder: 'The beneficiary may still have to add their own share (check "what you contribute").' },
  subsidy: { meaning: 'The government pays part of the cost of an item you buy; you pay the rest.', freeOfRepayment: true, payerOfRemainder: 'You pay the balance of the price.' },
  loan: { meaning: 'Money lent to you by a bank or agency that you must repay, with or without interest.', freeOfRepayment: false, payerOfRemainder: 'You repay the loan.' },
  loan_linked_subsidy: { meaning: 'A benefit that reduces the cost of a loan you take (for example interest subsidy or margin money). The loan itself is still repaid.', freeOfRepayment: false, payerOfRemainder: 'You repay the loan.' },
  reimbursement: { meaning: 'Money paid back after you or an organisation has already spent it, against proof.', freeOfRepayment: true, payerOfRemainder: 'You or the organisation pays first.' },
  in_kind: { meaning: 'The item itself is supplied, in full or in part, instead of money.', freeOfRepayment: true, payerOfRemainder: 'Any part not covered is paid by you.' },
});

export const DIMENSIONS = Object.freeze(['whoPaysWhom', 'contribution', 'repayment', 'vendor', 'conditions']);

export const COMPARISON_RECORDS = [
  {
    id: 'pmay-u2-iss',
    name: 'PMAY-Urban 2.0 Interest Subsidy Scheme (ISS)',
    label: 'loan_linked_subsidy',
    labelFactKey: 'credit',
    implementingBody: 'Ministry of Housing and Urban Affairs (MoHUA), through primary lending institutions (PLIs)',
    coverage: 'National (urban areas)',
    schemeYears: 'PMAY-U 2.0 (scheme years not restated here)',
    programme: { endsOn: null, continuation: null },
    sourceUrl: PMAY_FAQ,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    dimensions: { whoPaysWhom: dim('credit'), contribution: dim(null), repayment: dim('repay'), vendor: dim(null), conditions: dim('amount') },
    facts: {
      credit: pmay(
        'The subsidy is credited upfront into the home loan account of the beneficiary and the outstanding principal is reduced by that amount. The lender gives the loan; the Government pays the subsidy into it.',
        'FAQ, ISS question "How shall the beneficiary get benefited by getting the subsidy under ISS vertical?"',
        'credited upfront into the home loan account of the beneficiary',
      ),
      repay: pmay(
        'The loan is still repaid: the subsidy only reduces the EMI or the loan tenure.',
        'FAQ, same ISS answer',
        'This shall result in reduced EMI/loan tenure of the eligible beneficiaries.',
      ),
      amount: pmay(
        'A maximum interest subsidy of Rs 1.80 lakh is provided to eligible beneficiaries with annual family income up to Rs 9 lakh.',
        'FAQ, ISS question on the subsidy amount',
        'a maximum interest subsidy of ₹1.80 lakh is provided to eligible beneficiaries having annual family income up to ₹9 lakh',
      ),
      route: pmay(
        'The beneficiary registers the demand and gives the lender details for the home loan through the Unified Web Portal.',
        'FAQ, ISS question on how to apply',
        'register their demand and provide the PLI details for home loan through Unified Web Portal',
      ),
    },
    gaps: [
      gap('vendor or builder restriction', 'No vendor rule for ISS was read; the loan is for a house the beneficiary buys or builds.'),
      gap('beneficiary contribution beyond the loan', 'The FAQ answers read do not state a separate contribution; the borrower repays the loan.'),
    ],
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial profile from the PMAY-U 2.0 portal FAQ.' }],
  },
  {
    id: 'pmay-u2-blc',
    name: 'PMAY-Urban 2.0 Beneficiary Led Construction (BLC) central assistance',
    label: 'grant',
    labelFactKey: 'dbt',
    implementingBody: 'MoHUA, through States/UTs and Urban Local Bodies',
    coverage: 'National (urban areas); amounts differ by State group',
    schemeYears: 'PMAY-U 2.0 (scheme years not restated here)',
    programme: { endsOn: null, continuation: null },
    sourceUrl: PMAY_FAQ,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    dimensions: { whoPaysWhom: dim('dbt'), contribution: dim('shared'), repayment: dim(null), vendor: dim(null), conditions: dim('amountOther') },
    facts: {
      shared: pmay(
        'The cost of the house is shared among the Ministry, the State/UT/ULB and the identified eligible beneficiary, so the family adds its own share; it is not a free house.',
        'FAQ, BLC question on the funding mechanism',
        'shared among Ministry, State/UT/ULB and identified eligible beneficiaries',
      ),
      dbt: pmay(
        'Central Assistance is released directly by Direct Benefit Transfer to the beneficiary\'s bank account in three instalments of 40:40:20, linked to construction progress.',
        'FAQ, BLC question on release of Central Assistance',
        'directly through Direct Benefit Transfer (DBT) to the bank accounts of beneficiaries',
      ),
      amountOther: pmay(
        'For "All other States" the FAQ table shows Central assistance of Rs 1.50 lakh and a State/UT share of at least Rs 1 lakh per unit; the table gives other amounts for the North-East, hill States and UTs.',
        'FAQ, BLC funding table',
        'All other States ₹1.50 Lakh Min ₹1 Lakh',
      ),
    },
    gaps: [
      gap('repayment', 'BLC assistance is a Central/State share paid in instalments; no repayment is stated in the FAQ answer read.'),
      gap('vendor or contractor restriction', 'Not stated in the FAQ answers read.'),
    ],
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial profile from the PMAY-U 2.0 portal FAQ.' }],
  },
  {
    id: 'pm-vishwakarma-toolkit',
    name: 'PM Vishwakarma toolkit incentive',
    label: 'grant',
    labelFactKey: 'toolkit',
    implementingBody: 'Ministry of Micro, Small and Medium Enterprises (portal pmvishwakarma.gov.in)',
    coverage: 'National',
    schemeYears: 'The portal home page says registration runs "till 2028" (read in #2439); not restated here',
    programme: { endsOn: null, continuation: null },
    sourceUrl: VISH_FAQ,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    dimensions: { whoPaysWhom: dim('toolkit'), contribution: dim(null), repayment: dim(null), vendor: dim(null), conditions: dim('trainingFirst') },
    facts: {
      toolkit: vish(
        'A toolkit incentive of up to Rs 15,000 is provided to the beneficiary after skill verification at the start of Basic Training. The portal lists it as a grant.',
        'FAQ question 17 on the toolkit incentive',
        'a toolkit incentive of upto Rs. 15,000 will be provided to the beneficiary after Skill Verification',
      ),
      trainingFirst: vish(
        'The toolkit incentive is not given without skill training: the FAQ answers "No" to receiving it without attending training.',
        'FAQ question 17',
        'No, a toolkit incentive of upto Rs. 15,000',
      ),
      exclusion: vish(
        'A person who has availed a PMEGP loan cannot apply for PM Vishwakarma; one with an outstanding PM SVANidhi or Mudra loan cannot either.',
        'FAQ question 24',
        'A person who has availed PMEGP loan cannot apply for PM Vishwakarma.',
      ),
    },
    gaps: [
      gap('how the incentive is paid and any vendor restriction', 'The FAQ does not say whether it is paid as money or as a voucher or whether tools must be bought from a listed vendor. Unverified; ask the portal helpline.'),
      gap('beneficiary contribution', 'None is stated for the toolkit incentive in the FAQ read.'),
    ],
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial profile from the PM Vishwakarma FAQ.' }],
  },
  {
    id: 'pm-vishwakarma-credit',
    name: 'PM Vishwakarma Enterprise Development Loan with interest subvention',
    label: 'loan',
    labelFactKey: 'initialLoan',
    implementingBody: 'Ministry of MSME with lending banks; credit guarantee by the Government of India',
    coverage: 'National',
    schemeYears: 'Not restated here',
    programme: { endsOn: null, continuation: null },
    sourceUrl: VISH_FAQ,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    dimensions: { whoPaysWhom: dim('subvention'), contribution: dim('rate'), repayment: dim('initialLoan'), vendor: dim(null), conditions: dim('second') },
    facts: {
      initialLoan: vish(
        'The first collateral-free Enterprise Development Loan is up to Rs 1,00,000 for 18 months. It is a loan from a bank and must be repaid.',
        'FAQ question 9',
        'up to Rs 1,00,000 for a tenure of 18 months',
      ),
      second: vish(
        'A second loan of up to Rs 2,00,000 is for skilled beneficiaries who keep a standard loan account and have adopted digital transactions or done Advanced Skill Training.',
        'FAQ question 10',
        'The second Loan Tranche of upto Rs. 2,00,000/- will be available to skilled beneficiaries',
      ),
      rate: vish(
        'The beneficiary pays a concessional interest rate fixed at 5%.',
        'FAQ question 12',
        'Concessional rate of interest chargeable from beneficiaries for loans will be fixed at 5%',
      ),
      subvention: vish(
        'The Government of India pays an interest subvention of up to 8%, provided upfront to the banks, so the Government pays the banks and the beneficiary pays the 5%.',
        'FAQ question 12',
        'The interest subvention by the Government of India will be to an extent of 8% and provided upfront to the banks.',
      ),
      collateral: vish('No collateral security is required.', 'FAQ question 11', 'No collateral security is required.'),
      guaranteeFee: vish(
        'The beneficiary does not pay a guarantee fee; the loans are covered by the Scheme guarantee.',
        'FAQ question 13',
        'the beneficiary is not required to pay any guarantee fee for the loans',
      ),
    },
    gaps: [gap('vendor restriction', 'A loan under this scheme is for business use; no vendor rule was read.')],
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial profile from the PM Vishwakarma FAQ.' }],
  },
  {
    id: 'pm-surya-ghar-rooftop-solar',
    name: 'PM Surya Ghar: Muft Bijli Yojana rooftop solar subsidy',
    label: 'subsidy',
    labelFactKey: 'subsidy',
    implementingBody: 'Ministry of New and Renewable Energy, through the national portal and electricity companies',
    coverage: 'National (households with a suitable roof)',
    schemeYears: 'Not restated here; see #2439 for the target year',
    programme: { endsOn: null, continuation: null },
    sourceUrl: SG_PIB,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    dimensions: { whoPaysWhom: dim('subsidy'), contribution: dim('subsidy'), repayment: dim(null), vendor: dim('vendor'), conditions: dim('payout') },
    facts: {
      subsidy: sg(
        'The scheme gives a subsidy of 60% of the solar unit cost up to 2 kW and 40% of the additional cost for 2 to 3 kW, capped at 3 kW. It is a part payment, so the household pays the rest of the cost. The rupee figures quoted are "at current benchmark prices" and can change.',
        'Section "How does PM Surya Ghar Muft Bijlee Yojana work?"',
        'subsidy of 60% of the solar unit cost for systems up to 2 kW capacity',
      ),
      vendor: sg(
        'The plant must be installed by one of the registered vendors on the portal, although the consumer chooses the vendor and the make.',
        'Section "What is the procedure for availing subsidy?"',
        'get the plant installed by any of the registered vendors',
      ),
      payout: sg(
        'The subsidy reaches the household\'s bank account within 30 days after the commissioning report and the bank details are submitted through the portal.',
        'Section "What is the procedure for availing subsidy?", last step',
        'You will receive your subsidy in your bank account within 30 days.',
      ),
    },
    gaps: [gap('whether the household pays the full vendor price first', 'The page lists the order of steps (installation, commissioning, then subsidy) but does not say who pays the vendor in the meantime. Unverified.')],
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial profile from the PIB feature of 01 Mar 2024.' }],
  },
  {
    id: 'adip-assistive-devices',
    name: 'ADIP: aids and assistive devices for Divyangjan',
    label: 'in_kind',
    labelFactKey: 'assistance',
    implementingBody: 'Department of Empowerment of Persons with Disabilities, through Implementing Agencies such as ALIMCO',
    coverage: 'National',
    schemeYears: 'Operational since 1981, last revised on 26.09.2024 as printed',
    programme: { endsOn: null, continuation: null },
    sourceUrl: ADIP,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    dimensions: { whoPaysWhom: dim('assistance'), contribution: dim('incomeBands'), repayment: dim(null), vendor: dim('agencies'), conditions: dim('eligibility') },
    facts: {
      assistance: adip(
        'Financial assistance is up to Rs 15,000 for aids and assistive devices once in 3 years, up to Rs 30,000 for high-end prostheses and a subsidy of up to Rs 50,000 for motorised tricycles or wheelchairs once in 5 years. The device is supplied through an Implementing Agency.',
        'Section "Financial assistance"',
        'Up to ₹15,000 for aids and assistive devices once in 3 years',
      ),
      incomeBands: adip(
        'The subsidy is 100% for monthly family income up to Rs 22,500 and 50% for Rs 22,501 to Rs 30,000, so some beneficiaries pay part of the cost.',
        'Section "Who can avail the benefits?"',
        '50% subsidy: Monthly family income ₹22,501–₹30,000',
      ),
      eligibility: adip(
        'The beneficiary needs a UDID card or enrolment number with at least 40% disability and an Aadhaar or enrolment number.',
        'Section "Who can avail the benefits?"',
        'UDID Card/UDID Enrolment Number with at least 40% disability certificate',
      ),
      agencies: adip(
        'Assistance is provided through Implementing Agencies including ALIMCO, National Institutes, NGOs, hospitals and District Disability Rehabilitation Centres, so the device comes from one of these bodies, not an open market vendor.',
        'Section "About ADIP Scheme"',
        'Assistance is provided through various Implementing Agencies',
      ),
      route: adip(
        'A beneficiary can approach the nearest Implementing Agency or a PM Divyasha-Vayoshri Kendra, or submit an online request through the ARJUN portal.',
        'Section "How can a beneficiary avail the benefits?"',
        'approach the nearest Implementing Agency',
      ),
    },
    gaps: [gap('grievance route and processing time', 'The page lists an ALIMCO helpline but no grievance procedure or time limit.')],
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial profile from the DEPwD ADIP page.' }],
  },
  {
    id: 'nhdp-handicraft-interest-subvention-margin-money',
    name: 'Handicrafts NHDP: interest subvention and margin money on MUDRA loans',
    label: 'loan_linked_subsidy',
    labelFactKey: 'subvention',
    implementingBody: 'Office of the Development Commissioner (Handicrafts), Ministry of Textiles; loans are given by banks',
    coverage: 'National',
    schemeYears: '2021-22 to 2025-26 as printed on the guidelines',
    programme: { endsOn: '2026-03-31', continuation: null },
    sourceUrl: NHDP,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    dimensions: { whoPaysWhom: dim('subvention'), contribution: dim('margin'), repayment: dim('subvention'), vendor: dim(null), conditions: dim('subvention') },
    facts: {
      subvention: nhdp(
        '6% interest subvention, subject to actuals, is available to artisans taking a MUDRA loan; the amount is reimbursed to the lending bank on a claim on the nodal bank portal. The loan is still repaid by the artisan.',
        'Direct Benefit To Artisans, (ii) Interest Subvention, PDF page 64',
        'The interest subvention amount will be reimbursed to lending banks',
      ),
      margin: nhdp(
        'Margin money is a one-time grant of 20% of the sanctioned MUDRA loan, not more than Rs 20,000, credited to the artisan\'s loan account.',
        'Direct Benefit To Artisans, (iii) Margin Money, PDF page 64',
        '20% subsidy of the sanctioned amount under MUDRA loan will be provided',
      ),
      cap: nhdp(
        'The interest subvention is capped at Rs 1,00,000 for 3 years.',
        'Direct Benefit To Artisans, (ii) Interest Subvention, PDF page 64',
        'Maximum benefits of Rs. 1,00,000/- for a period of 3 years is admissible.',
      ),
    },
    gaps: [
      gap('whether the scheme continues after 31 March 2026', 'The guidelines print the period 2021-22 to 2025-26. No continuation order was read, so the profile is not shown as current.'),
      gap('vendor restriction', 'Not stated.'),
    ],
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial profile from the DC (Handicrafts) NHDP guidelines.' }],
  },
];

/** Static Civic Help Setu safety copy. It is our own guidance, not a fact read from a source. */
export const SAFETY_NOTES = Object.freeze([
  'Civic Help Setu never asks for Aadhaar numbers, bank details, OTPs, passwords or scans of documents. Do not type them here.',
  'Do not pay an agent or any person to "get" a subsidy, a loan or a free item. Official offices and portals do not charge for applying.',
  'Never share an OTP with anyone who says they are helping with a government benefit.',
  'A "subsidy" is part-payment and a "loan" must be repaid: neither is a free item. A message that offers a free item for a fee is a warning sign.',
  'Use only official portals and offices that you reach yourself (gov.in or nic.in), and check the address in the browser.',
]);

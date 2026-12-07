/**
 * @file issue2530FisheriesKccWorkingCapitalData.js
 * @description Source-grounded records on how a Kisan Credit Card (KCC) for fishers and fish farmers works as bank credit: the facility
 * structure, how the limit is assessed, collateral and documents, operating/repayment/renewal, the interest-subvention mechanics, and the
 * grievance escalation route (#2530).
 *
 * Scope note. The neighbouring work for #2510 (open PR #2617, not imported here) covers eligibility, printed limits, the 7% / 4% terms
 * and the bank-led route from PIB releases and the Department of Fisheries Annual Report 2024-25. This file deliberately reads other
 * primary documents: the RBI KCC Directions of 19 June 2026, the RBI circulars of 4 Feb 2019, 26 Aug 2019 and 13 Jan 2026, and the RBI
 * Integrated Ombudsman FAQ. It does not repeat the #2510 figures except where the RBI text settles a point #2617 left open.
 *
 * A KCC is a repayable bank credit facility, not a grant. Interest subvention is paid by the Government of India to the lender; the
 * borrower sees a lower rate and still repays the principal.
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }, read on 2026-12-07 from the official page
 * named in sourceUrl. `publishedOn: null` means no date is printed; `dateBasis` then says what the page prints. `quote` is a short
 * verbatim phrase that was machine-checked against the fetched text. Anything not read is absent, not guessed. All records are
 * `pending_review`.
 *
 * Reading notes (2026-12-07): the DAHD copies of the KCC guidelines and leaflet (dahd.gov.in static PDFs) returned "not found" and the
 * DFS standard operating procedure of 24 Sep 2021 could not be located, so neither was read. No 2026-27 notice on the interest subvention
 * was found.
 */

import { BENEFIT_TYPES } from './issue2535HandloomHandicraftSupportData.js';

const VERIFIED = '2026-12-07';

const MD_COMMERCIAL = 'https://www.rbi.org.in/scripts/BS_ViewMasDirections.aspx?id=13522';
const MD_RRB = 'https://www.rbi.org.in/scripts/BS_ViewMasDirections.aspx?id=13524';
const MD_COOP = 'https://www.rbi.org.in/scripts/BS_ViewMasDirections.aspx?id=13525';
const RBI_2019_WC = 'https://rbi.org.in/Scripts/NotificationUser.aspx?Id=11462';
const RBI_2019_ISS = 'https://rbi.org.in/Scripts/NotificationUser.aspx?Id=11669';
const RBI_MISS_2026 = 'https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=13270&Mode=0';
const RBI_OS_FAQ = 'https://www.rbi.org.in/commonperson/english/scripts/FAQs.aspx?Id=3407';

const printedDate = (url, iso, printed, what) => (value, locator, quote) => ({
  value, sourceUrl: url, publishedOn: iso, dateBasis: `Printed on the page: "${printed}" (${what}).`, locator, quote, lastVerifiedOn: VERIFIED,
});
const mdCommercial = printedDate(MD_COMMERCIAL, '2026-06-19', 'June 19, 2026', 'RBI Commercial Banks - KCC Scheme Directions, 2026, RBI/FIDD/2026-27/402');
const mdRrb = printedDate(MD_RRB, '2026-06-19', 'June 19, 2026', 'RBI Regional Rural Banks - KCC Scheme Directions, 2026, RBI/FIDD/2026-27/404');
const mdCoop = printedDate(MD_COOP, '2026-06-19', 'June 19, 2026', 'RBI Rural Co-operative Banks - KCC Scheme Directions, 2026, RBI/FIDD/2026-27/405');
const rbi2019 = printedDate(RBI_2019_WC, '2019-02-04', 'February 04, 2019', 'RBI circular RBI/2018-19/112 on KCC working capital for animal husbandry and fisheries');
const iss2019 = printedDate(RBI_2019_ISS, '2019-08-26', 'August 26, 2019', 'RBI circular RBI/2019-20/48 on the 2018-19 and 2019-20 interest subvention');
const miss2026 = printedDate(RBI_MISS_2026, '2026-01-13', 'January 13, 2026', 'RBI circular RBI/2025-26/193 on the Modified Interest Subvention Scheme for 2025-26');
const osFaq = (value, locator, quote) => ({
  value, sourceUrl: RBI_OS_FAQ, publishedOn: null,
  dateBasis: 'No publication date line. The page prints "(Updated as on July 01, 2026)" and says the Scheme comes into force on that date.',
  locator, quote, lastVerifiedOn: VERIFIED,
});

export { BENEFIT_TYPES };

export const SAFETY_WARNINGS = Object.freeze([
  'A KCC is a loan. It must be repaid. Interest subvention goes to the lender and lowers your interest cost; it does not make the loan free or a grant.',
  'Agents are not needed. Do not pay anyone to "get" a KCC; apply at a bank branch you reach yourself.',
  'No bank or government office asks for OTPs, passwords or card PINs on a call or message. Never share them.',
  'This service does not collect Aadhaar, bank details, OTPs or original documents. Banks do their own Aadhaar checks at the branch; show originals only there.',
  'Nobody can promise that a loan will be sanctioned or that interest subvention will apply to your amount. The bank decides.',
]);

const NO_WINDOW = { selfRegistration: 'not_found', status: 'not_announced' };

export const FISHERIES_KCC_WC_RECORDS = [
  {
    id: 'fkcc2-facility-structure',
    name: 'KCC for fisheries: how the facility is built, and how it differs from an ordinary term loan',
    scheme: 'Kisan Credit Card (KCC) Scheme; RBI KCC Directions, 2026',
    benefitType: 'loan',
    assetTypes: ['structure', 'working-capital', 'term-loan-difference'],
    administeringBody: 'Reserve Bank of India sets the rules; banks (commercial, small finance, regional rural, rural co-operative) sanction and operate the facility',
    geographicCoverage: 'Nationwide through banks.',
    programme: { period: 'RBI KCC Directions, 2026', periodEndsOn: null, effectiveFrom: '2027-01-01', continuation: null },
    application: {
      route: 'bank_mediated',
      ...NO_WINDOW,
      note: 'Apply at a bank branch. The RBI Directions apply to loans sanctioned from 1 January 2027; loans sanctioned earlier stay on the older rules until maturity or next renewal. Ask the branch which rules apply to your application.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      effectiveCommercial: mdCommercial(
        'The Directions for commercial banks apply to KCC loans sanctioned from 1 January 2027. Loans sanctioned before that date stay on the older rules until maturity or next renewal. On 2026-12-07 they are not yet in force.',
        'Chapter I, para 2',
        'Loans sanctioned prior to the said date shall continue to be governed by the extant guidelines till maturity / next renewal.',
      ),
      effectiveRrb: mdRrb(
        'The separate RBI Directions for Regional Rural Banks carry the same start date, 1 January 2027, with the same treatment of earlier loans.',
        'Chapter I, para 2',
        'with effect from January 01, 2027.',
      ),
      effectiveCoop: mdCoop(
        'The separate RBI Directions for Rural Co-operative Banks carry the same start date, 1 January 2027, with the same treatment of earlier loans.',
        'Chapter I, para 2',
        'with effect from January 01, 2027.',
      ),
      composite: mdCommercial(
        'Under the 2026 Directions a KCC is one composite facility with a six-year tenure, not a single lump-sum loan. It can include short-term credit for allied activities and a separate investment (term-loan) part.',
        'Chapter II, para 8',
        'in the form of a composite facility with a tenure of six years',
      ),
      fisheriesActivities: mdCommercial(
        'The allied-activity list names fisheries and aquaculture: rearing and capturing of fish, shrimp and other aquatic organisms, with examples such as sea cage culture, ornamental fish farming, seaweed cultivation and bio-floc fish farming.',
        'Chapter II, para 8(2), table row (ii)',
        'Rearing and capturing of fish / shrimp / other aquatic organisms',
      ),
      revolving: mdCommercial(
        'The short-term part (crop and allied activities) works like a revolving cash credit account: money can be drawn and repaid many times within the limit, unlike a term loan that is paid out once and repaid in instalments.',
        'Chapter II, para 11',
        'There shall be no restriction on the number of debits and credits.',
      ),
      investmentPart: mdCommercial(
        'The 2026 Directions also allow an investment-credit part inside a KCC, for example fishing equipment, animal sheds and livestock, repayable within six years. The 2019 RBI letter described KCC for animal husbandry and fisheries as short-term working capital only, so the two documents differ; the 2026 text applies from 1 January 2027.',
        'Chapter II, paras 18 and 20',
        'The term-loan component shall be repayable within a period of six years',
      ),
      separateAccounts: mdCommercial(
        'Because rates and repayment schedules differ, the facility may be split into separate sub-limits, kept as separate loan accounts under the one KCC.',
        'Chapter III, para 26',
        'these sub-limits shall be maintained as separate loan accounts under the composite KCC facility',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the RBI KCC Directions, 2026 (commercial banks, RRBs, rural co-operative banks).' }],
  },
  {
    id: 'fkcc2-limit-assessment',
    name: 'KCC for fisheries: how the working-capital limit is assessed',
    scheme: 'Kisan Credit Card (KCC) Scheme; RBI KCC Directions, 2026 and RBI letter of 4 February 2019',
    benefitType: 'loan',
    assetTypes: ['limit', 'working-capital'],
    administeringBody: 'Lending bank, using the scale of finance notified by the State or District Level Technical Committee',
    geographicCoverage: 'Nationwide through banks; the scale of finance is set State by State and District by District.',
    programme: { period: 'RBI KCC Directions, 2026', periodEndsOn: null, effectiveFrom: '2027-01-01', continuation: null },
    application: {
      route: 'bank_mediated',
      ...NO_WINDOW,
      note: 'The bank works out your limit. Ask it for the scale of finance it used for your activity in your district; this service has no district figures.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      scaleOfFinance: mdCommercial(
        'Banks fix the allied-activity drawing limit from the scale of finance (SoF) notified by the State or District Level Technical Committee, multiplied by the number of units (acre, unit, animal, bird and so on).',
        'Chapter II, para 16(1)',
        'based on the SoF (as notified by SLTC / DLTC) for the respective activities and number of units',
      ),
      outsideKcc: mdCommercial(
        'If your activity has no scale of finance notified in your State, a loan for it is given outside the KCC framework. The Directions ask banks to get such activities notified.',
        'Chapter II, para 16(2)',
        'loans extended shall be outside the KCC framework.',
      ),
      drawingPower: mdCommercial(
        'The drawing power on the working-capital limit is worked out from the latest valuation of stocks, receivables or cash flows, as the sanction terms say.',
        'Chapter II, para 16(4)',
        'latest valuation of stocks / receivables / cash flows as per terms of sanction',
      ),
      consumptionOnce: mdCommercial(
        'If a borrower takes KCC credit for both crops and allied activities, the 10 per cent household consumption add-on is counted once, not for each activity.',
        'Chapter II, para 16(3)',
        'shall be considered only once and shall not be reckoned separately for each activity',
      ),
      dltc2019: rbi2019(
        'Under the 2019 letter the District Level Technical Committee fixes the scale of finance from local cost per acre, unit, animal or bird. It also said fisheries experts of the Government may be members of that committee.',
        'Annex, para 4.1 and para 4.5',
        'The scale of finance will be fixed by the District Level Technical Committee (DLTC)',
      ),
      cycle2019: rbi2019(
        'The 2019 letter said the working-capital need may be assessed over a cash-flow statement or one production cycle.',
        'Annex, para 4.4',
        'may be based on the cash flow statement or completion of one production cycle',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the RBI KCC Directions, 2026 and the RBI letter of 4 Feb 2019.' }],
  },
  {
    id: 'fkcc2-collateral-documents-charges',
    name: 'KCC for fisheries: collateral, documents and charges',
    scheme: 'Kisan Credit Card (KCC) Scheme; RBI KCC Directions, 2026',
    benefitType: 'loan',
    assetTypes: ['collateral', 'documents', 'charges'],
    administeringBody: 'Lending bank, within RBI rules',
    geographicCoverage: 'Nationwide through banks.',
    programme: { period: 'RBI KCC Directions, 2026', periodEndsOn: null, effectiveFrom: '2027-01-01', continuation: null },
    application: {
      route: 'bank_mediated',
      ...NO_WINDOW,
      note: 'The Directions do not give a fisheries-specific document list; they name land records or an equivalent certificate "as per their credit policy". Ask the branch for its list in writing. Show originals only at the branch.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      collateralFree: mdCommercial(
        'Banks must waive collateral security and margin for agricultural loans, including allied-activity loans, up to Rs 2 lakh per borrower. This waiver covers secondary collateral, not the asset the loan finances.',
        'Chapter III, para 23',
        'Banks shall waive collateral security and margin requirements for agricultural loans including loans for allied activities up to ₹2 lakh per borrower.',
      ),
      above2Lakh: mdCommercial(
        'For loans above Rs 2 lakh the bank decides collateral and margin under its own credit policy and RBI guidelines.',
        'Chapter III, para 24',
        'Banks shall decide the collateral security and margin requirements for loans above ₹2 lakh',
      ),
      tieUp: mdCommercial(
        'Where a loan against hypothecation of crops or stock has a tie-up arrangement for recovery, banks may waive collateral for loans up to Rs 3 lakh. It is "may", not "must".',
        'Chapter III, para 25',
        'banks may waive collateral security for loans up to a limit of ₹3 lakh',
      ),
      oneTimeDocs: mdCommercial(
        'At the time of a fresh application the bank takes one-time documentation such as a land record or tenancy certificate or equivalent, as its credit policy says. The text is written for farm land; it names no fishing licence or pond lease document.',
        'Chapter III, para 29',
        'Banks shall obtain a one-time documentation including land record / tenancy certificate / equivalent certificate as per their credit policy',
      ),
      reviewDeclaration: mdCommercial(
        'At each review during the facility the bank takes a declaration from the borrower about the activity or activities proposed.',
        'Chapter III, para 29',
        'the bank shall obtain declaration from the borrower(s) regarding proposed activity / activities',
      ),
      charges: mdCommercial(
        'Processing fees, inspection charges and other charges follow the bank\'s own policy and RBI rules. The Directions print no fee amount; ask the branch for the charges in writing.',
        'Chapter III, para 31',
        'Processing fees, inspection charges and other charges shall be as per the bank’s policy',
      ),
      insuranceConsent: mdCommercial(
        'A KCC holder may take crop, asset, accident or health insurance and pay the premium through the KCC account. The borrower\'s explicit consent is needed at the application stage if the premium is to be paid that way.',
        'Chapter III, para 32',
        'Their explicit consent shall be obtained, at the application stage itself if the premium is to be paid through the KCC account.',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the RBI KCC Directions, 2026.' }],
  },
  {
    id: 'fkcc2-operation-repayment-renewal',
    name: 'KCC for fisheries: using the account, repayment, review and renewal',
    scheme: 'Kisan Credit Card (KCC) Scheme; RBI KCC Directions, 2026 and RBI letter of 4 February 2019',
    benefitType: 'loan',
    assetTypes: ['repayment', 'renewal', 'operation'],
    administeringBody: 'Lending bank, within RBI rules',
    geographicCoverage: 'Nationwide through banks.',
    programme: { period: 'RBI KCC Directions, 2026', periodEndsOn: null, effectiveFrom: '2027-01-01', continuation: null },
    application: {
      route: 'bank_mediated',
      ...NO_WINDOW,
      note: 'Repayment dates are set by the bank in the sanction letter. The Directions give no fixed number of months; ask for the due date and the renewal date in writing.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      repaymentPeriod: mdCommercial(
        'The bank fixes the repayment period for the allied-activity limit from the cash-flow or income pattern of the activity, not a standard number of months.',
        'Chapter II, para 17',
        'Banks shall fix the repayment period as per the cash flow / income generation pattern of the activity undertaken by the borrower.',
      ),
      reviewRenewal: mdCommercial(
        'Banks review and renew the short-term limits for crops and allied activities as their credit policy says. The Directions set no review interval.',
        'Chapter III, para 28',
        'Banks shall undertake review and renewal of the short-term limits for crop cultivation and allied activities as per their credit policy.',
      ),
      endUse: mdCommercial(
        'Banks must keep monitoring how the money is used, through field inspections or other means. Using the working capital for something else can be questioned at review.',
        'Chapter III, para 27',
        'through field inspections and / or other means, as per their credit policy',
      ),
      withdraw2019: rbi2019(
        '2019 letter: banks review the facility from time to time and may continue, withdraw or scale it down depending on how the borrower performs. Older text; the 2026 Directions say review and renewal follow the bank\'s credit policy.',
        'Annex, para 5.3',
        'Banks will periodically review the facility and continue/withdraw/scale down the facility based on the performance of the borrower.',
      ),
      digitalOperation: mdCommercial(
        'Banks must let KCC accounts be operated through UPI (for working-capital credit), debit cards, mobile and internet banking and other regulated digital channels, after the account holder\'s explicit consent.',
        'Chapter III, para 35',
        'Banks shall enable operations in KCC accounts through Unified Payments Interface (for working capital credit)',
      ),
      creditBalanceInterest: mdCommercial(
        'Banks pay interest on the minimum credit balance in KCC cash-credit accounts, at the rate in the RBI deposit-interest Directions.',
        'Chapter III, para 22',
        'Banks shall pay interest on the minimum credit balance in KCC cash credit accounts',
      ),
      rateSource: mdCommercial(
        'The KCC Directions fix no lending rate. The rate is as stipulated in the RBI Interest Rates on Advances Directions, 2025, and the other rules on agricultural advances.',
        'Chapter III, para 21',
        'The rate of interest shall be as stipulated in Reserve Bank of India (Commercial Banks - Interest Rates on Advances) Directions, 2025',
      ),
      prudential: mdCommercial(
        'RBI norms on income recognition, asset classification and provisioning apply to KCC loans. An account that is not serviced can therefore be classified as a stressed or non-performing asset. The Directions print no number of days.',
        'Chapter III, para 38',
        'shall apply to loans granted under the KCC Scheme',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the RBI KCC Directions, 2026 and the RBI letter of 4 Feb 2019.' }],
  },
  {
    id: 'fkcc2-subvention-mechanics',
    name: 'KCC for fisheries: how interest subvention actually reaches the borrower, and its limits (2025-26)',
    scheme: 'Modified Interest Subvention Scheme (MISS) for short-term KCC loans, 2025-26',
    benefitType: 'loan',
    assetTypes: ['interest', 'subvention-mechanics', 'limit'],
    administeringBody: 'Government of India pays lenders; RBI conveys the operating instructions to banks',
    geographicCoverage: 'Nationwide, for loans from the listed lenders.',
    programme: { period: 'Financial year 2025-26', periodEndsOn: '2026-03-31', effectiveFrom: null, continuation: null },
    application: {
      route: 'bank_mediated',
      ...NO_WINDOW,
      note: 'You do not claim subvention. The bank claims it from the Government and applies the lower rate to you. No 2026-27 circular was found, so ask the bank whether subvention applies to a loan taken now.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      paidToLender: miss2026(
        'The subvention is paid to lending institutions, not to the borrower: public sector banks, private banks (rural and semi-urban branches only), small finance banks and computerised PACS ceded to scheduled commercial banks, on loans from their own resources.',
        'Para 2(i)',
        'it has been decided to provide interest subvention to lending institutions',
      ),
      rateTable: miss2026(
        'For 2025-26 the lending rate to farmers is 7% and the subvention to the lender is 1.50%.',
        'Para 2(i), table',
        'Lending rate to farmers Rate of Interest Subvention to Lending Institutions 2025-26 7% 1.50%',
      ),
      maxYear: miss2026(
        'Subvention is counted from disbursement, drawal or renewal until the farmer repays or the due date, whichever is earlier, and for at most one year.',
        'Para 2(i)',
        'subject to a maximum period of one year',
      ),
      promptRepayment: miss2026(
        'The extra 3% for prompt repayment is lost if the loan is repaid after one year of being taken. Paying on time is the condition for the effective 4%.',
        'Para 2(ii)',
        'This benefit would not accrue to those farmers who repay their agri loans after one year of availing such loans.',
      ),
      cap: miss2026(
        'For 2025-26 the benefit applies on an overall limit of Rs 3 lakh a year, with a sub-limit of Rs 2 lakh per farmer who does only animal husbandry, dairy, fisheries or bee keeping. This circular does not mention a Rs 5 lakh limit; it settles the Rs 2 lakh point for allied-only borrowers that the Department of Fisheries report left open for 2025-26.',
        'Para 2(iii)',
        'maximum sub-limit of ₹2 lakh per farmer in respect of those farmers involved only in activities related to animal husbandry',
      ),
      cropFirst: miss2026(
        'If a farmer also has a crop KCC, the crop loan counts first and only the remaining amount of the Rs 3 lakh goes to allied activities such as fisheries.',
        'Para 2(iii)',
        'The limit for crop loan component will take priority for interest subvention and prompt repayment incentive benefits',
      ),
      illustration: miss2026(
        'Worked example in the circular: overall KCC limit Rs 4 lakh, crop limit Rs 3.15 lakh and allied sub-limit Rs 0.85 lakh. Subvention and prompt-repayment benefit are available on Rs 3 lakh of the crop component only, so the fisheries part gets none.',
        'Illustration V',
        'IS and PRI benefit will be available on overall ₹3 lakh for crop loan component only',
      ),
      multipleAccounts: miss2026(
        'A farmer can receive subvention through more than one KCC, but only up to an overall Rs 3 lakh across all such accounts.',
        'Para 3(ii)',
        'subject to an overall limit of ₹3 lakh per farmer across all such accounts',
      ),
      aadhaarAtBank: miss2026(
        'The scheme requires Aadhaar seeding and authentication, which the lender completes. This is a bank step; Civic Help Setu never asks for Aadhaar.',
        'Para 3(i)',
        'Aadhaar seeding and authentication are mandatory for availing benefits under the scheme.',
      ),
      lenderClaims: miss2026(
        'The lender uploads the subvention claims on the KRP portal, certified by its statutory auditors. The borrower files no claim.',
        'Para 3(vi)',
        'duly certified by their Statutory Auditors as true and correct',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the RBI circular of 13 Jan 2026 on MISS 2025-26.' }],
  },
  {
    id: 'fkcc2-superseded-2019-subvention',
    name: 'OLD scheme, do not use: 2018-19 and 2019-20 interest subvention for fisheries KCC',
    scheme: 'Interest Subvention Scheme for KCC to fisheries and animal husbandry farmers, 2018-19 and 2019-20',
    benefitType: 'loan',
    assetTypes: ['interest', 'history'],
    administeringBody: 'Government of India; RBI circular to banks',
    geographicCoverage: 'Nationwide, for loans of those two years.',
    historical: true,
    programme: { period: '2018-19 and 2019-20', periodEndsOn: '2020-03-31', effectiveFrom: null, continuation: null },
    application: {
      route: 'bank_mediated',
      ...NO_WINDOW,
      note: 'Historical only. Replaced by later schemes; see the 2025-26 record for the latest terms read.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      twoYears: iss2019(
        'The scheme was set up for two years only, 2018-19 and 2019-20, with 2% subvention and a 3% prompt-repayment incentive. These figures are history and must not be used for a loan today.',
        'Para 2, first paragraph',
        'for a period of two years i.e. 2018-19 and 2019-20',
      ),
      separateKcc: iss2019(
        'It was for a separate KCC for animal husbandry and fisheries, apart from any crop KCC, with short-term loans up to Rs 2 lakh at 7%.',
        'Para 2',
        'through a separate KCC for these activities, apart from the existing KCC for crop loan',
      ),
      claimCycle: iss2019(
        'Banks claimed the 2% subvention half-yearly as on 30 September and 31 March, with a statutory auditor\'s certificate for the March claim. This shows that the lender, not the borrower, makes the claim.',
        'Para 4(i)',
        'submit their claims on a half-yearly basis as on September 30 and March 31',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the RBI circular of 26 Aug 2019, flagged as superseded.' }],
  },
  {
    id: 'fkcc2-grievance-escalation',
    name: 'KCC for fisheries: complaint route against a bank (bank first, then the RBI Ombudsman)',
    scheme: 'Reserve Bank - Integrated Ombudsman Scheme, 2026 (RB-IOS, 2026)',
    benefitType: 'service',
    assetTypes: ['grievance'],
    administeringBody: 'Reserve Bank of India (RBI Ombudsman); the bank handles the first complaint',
    geographicCoverage: 'Nationwide, for banks covered by the Scheme.',
    programme: { period: 'RB-IOS, 2026', periodEndsOn: null, effectiveFrom: null, continuation: null },
    application: {
      route: 'complaint_to_bank_then_rbi',
      ...NO_WINDOW,
      note: 'First complain in writing to the bank and keep proof. The bank\'s own grievance officer contact was not read; ask the branch. The Department of Fisheries Public Grievances Cell is a separate route (see #2510 work).',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      bankFirst: osFaq(
        'You must complain to the bank first. A complaint sent straight to the RBI Ombudsman without proof of a prior complaint is not taken up.',
        'FAQ 17, When can one file a complaint before the RBI Ombudsman?',
        'The complainant must first approach the concerned Regulated Entity.',
      ),
      thirtyDays: osFaq(
        'You can go to the Ombudsman if the bank has not replied within 30 days (or the time RBI sets, if longer), or if you are not satisfied with its reply.',
        'FAQ 17',
        'has not received any reply within 30 days',
      ),
      ninetyDays: osFaq(
        'The Ombudsman complaint must be made within 90 days from when that period expires or from the bank\'s last reply, whichever is later.',
        'FAQ 17',
        'within 90 days from the date on which the above timeline expires',
      ),
      free: osFaq(
        'There is no charge for filing or resolving an RBI Ombudsman complaint. Nobody needs to be paid to file one.',
        'FAQ 21',
        'There is no charge or fee for filing or resolving complaints under RB-IOS, 2026.',
      ),
      covered: osFaq(
        'The banks covered include commercial banks, regional rural banks, and State and Central co-operative banks. Whether a particular primary society is covered was not read; check the RBI list.',
        'FAQ 13, Which Regulated Entities are covered',
        'all Commercial Banks, Regional Rural Banks, State Co-operative Banks, Central Co-operative Banks',
      ),
      channels: osFaq(
        'Complaints can be filed online at the RBI CMS portal (cms.rbi.org.in) or by e-mail to crpc@rbi.org.in. Complaint status can be tracked on the portal.',
        'FAQ 9, What is the procedure for filing a complaint',
        'E-mail: by sending the complaint to crpc@rbi.org.in .',
      ),
      contactCentre: osFaq(
        'The RBI Contact Center toll-free number printed for status help is 14448. This is the RBI number, not a bank or state office number.',
        'FAQ 19',
        'Toll Free No. 14448',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the RBI Integrated Ombudsman Scheme 2026 FAQ.' }],
  },
];

export const NOT_READ = Object.freeze([
  'The DAHD copies of the KCC guidelines and leaflet (dahd.gov.in static PDFs returned "not found") and the DFS standard operating procedure of 24 September 2021 (not located).',
  'Any 2026-27 notice on interest subvention for KCC. The latest read is the RBI circular of 13 January 2026 for 2025-26.',
  'The Department of Fisheries KCC page, a fisheries-specific document list, and the bank\'s own grievance officer contact.',
  'The scale of finance for any State or district; the Directions leave it to the technical committees.',
]);

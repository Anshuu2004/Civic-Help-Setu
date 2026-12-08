/**
 * @file issue2510FisheriesKccData.js
 * @description Source-grounded records for the Kisan Credit Card (KCC) for fishers and fish farmers: who can get it, what it covers,
 * the limits and interest terms printed in official documents, and the bank-led application route (#2510).
 *
 * A KCC is a repayable bank credit facility for working capital. It is not a grant and not a free asset. Interest subvention lowers
 * the interest cost; the principal is still repaid.
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from the
 * official documents named in sourceUrl. `publishedOn: null` means no date is printed; `dateBasis` then says what the document does
 * print. `quote` is a short verbatim phrase machine-checked against the fetched text. Anything not read is absent, not guessed. All
 * records are `pending_review`.
 *
 * Reading notes (2026-12-07): dof.gov.in and dahd.gov.in scheme pages are script-rendered and could not be read, including the
 * Department of Fisheries KCC page. The RBI circular of 4 Feb 2019 and the DFS SOP of 24 Sep 2021 were not opened. What is below comes
 * from PIB releases, the Department of Fisheries Annual Report 2024-25 (a dof.gov.in PDF) and a PIB backgrounder of 11 March 2026.
 */

import { BENEFIT_TYPES } from './issue2535HandloomHandicraftSupportData.js';

const VERIFIED = '2026-12-07';

const PIB_2025 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2114934';
const PIB_2019 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=1576660';
const PIB_2026 = 'https://static.pib.gov.in/WriteReadData/specificdocs/documents/2026/mar/doc2026311819801.pdf';
const DOF_AR = 'https://www.dof.gov.in/static/uploads/2025/08/4686b6bf87e0a1844293531a7ad72c74.pdf';

const pib = (url, printed, iso) => (value, locator, quote) => ({
  value, sourceUrl: url, publishedOn: iso, dateBasis: `Printed on the page: "Posted On: ${printed} by PIB Delhi".`, locator, quote, lastVerifiedOn: VERIFIED,
});
const pib2025 = pib(PIB_2025, '25 MAR 2025 5:47PM', '2025-03-25');
const pib2019 = pib(PIB_2019, '02 JUL 2019 3:43PM', '2019-07-02');
const pib2026 = (value, locator, quote) => ({
  value, sourceUrl: PIB_2026, publishedOn: '2026-03-11', dateBasis: 'Printed on the document: "11 March, 2026" (PIB backgrounder "Kisan Credit Card: Fueling Growth in Agriculture").', locator, quote, lastVerifiedOn: VERIFIED,
});
const dofAr = (value, locator, quote) => ({
  value, sourceUrl: DOF_AR, publishedOn: null, dateBasis: 'No date line printed. Every page is headed "ANNUAL REPORT 2024-25"; the file sits in a 2025/08 upload folder.', locator, quote, lastVerifiedOn: VERIFIED,
});

export { BENEFIT_TYPES };

export const SAFETY_WARNINGS = Object.freeze([
  'A KCC is a loan. It must be repaid. Interest subvention lowers the interest cost; it does not make the loan free or a grant.',
  'Agents are not needed. Do not pay anyone to "get" a KCC; apply at a bank branch or through an official channel you reach yourself.',
  'No bank or government office asks for OTPs, passwords or card PINs on a call or message. Never share them.',
  'This service does not collect Aadhaar, bank details, OTPs or original documents. Show originals only at the bank.',
  'Nobody can promise that a loan will be sanctioned. The bank decides after its own assessment.',
]);

const NO_WINDOW = { selfRegistration: 'not_found', status: 'not_announced' };

export const FISHERIES_KCC_RECORDS = [
  {
    id: 'fkcc-eligibility-and-activities',
    name: 'Fisheries KCC: who can apply and which working-capital costs it covers',
    scheme: 'Kisan Credit Card for fishers and fish farmers (extended in 2018-19)',
    benefitType: 'loan',
    assetTypes: ['eligibility', 'working-capital'],
    administeringBody: 'Department of Fisheries (Ministry of Fisheries, Animal Husbandry and Dairying) with the Department of Financial Services; credit is sanctioned by banks under RBI guidelines',
    geographicCoverage: 'Nationwide through banks; State-specific fisheries activities are also listed as eligible.',
    programme: { period: null, periodEndsOn: null, continuation: null },
    application: {
      route: 'bank_mediated',
      ...NO_WINDOW,
      note: 'Apply at a bank branch (commercial, regional rural or cooperative bank). There is no application window; the bank decides. No fisheries-specific document list was read.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      origin: dofAr(
        'The KCC facility was extended to fisheries and animal husbandry farmers from 2018-19 to meet working-capital needs. The RBI guideline for this is the RBI letter of 4 February 2019, which was not opened.',
        'Section 3.4 Kisan Credit Card (KCC) to Animal Husbandry farmers and Fisheries',
        'issued by the Reserve Bank of India (RBI) vide',
      ),
      purpose: pib2019(
        'The facility is for the short-term credit needs of rearing animals, poultry, fish, shrimp and other aquatic organisms and for capturing fish. It is working capital, not money to buy a boat, pond or other long-term asset.',
        'Paragraph 1',
        'short term credit requirements of rearing of animals, poultry birds, fish, shrimp, other aquatic organisms and capture of fish',
      ),
      whoInland: pib2019(
        'Inland fisheries and aquaculture: fishers and fish farmers (individuals and groups, partners, share croppers, tenant farmers), Self Help Groups, Joint Liability Groups and women groups.',
        'Criteria I. Inland Fisheries and Aquaculture',
        'Fishers, Fish Farmers (individual & groups/partners/share croppers/tenant farmers), Self Help Groups, Joint Liability Groups and Woman groups.',
      ),
      assetsInland: pib2019(
        'Inland applicants must own or lease a fisheries activity such as a pond, tank, open water body, raceway, hatchery or rearing unit, and hold the licence needed for fish farming and fishing, or any State-specific fisheries activity.',
        'Criteria I. Inland Fisheries and Aquaculture',
        'The beneficiaries must own or lease any of the fisheries related activities such as pond, tank, open water bodies, raceway, hatchery, rearing unit',
      ),
      whoMarine: pib2019(
        'Marine fisheries: the same applicant types who own or lease a registered fishing vessel or boat, with the fishing licence or permission for estuary and sea fishing, or mariculture in estuaries and open sea, or any State-specific fisheries activity.',
        'Criteria II. Marine Fisheries',
        'own or lease registered fishing vessel, boat, possess necessary fishing license/permission for fishing in estuary and sea',
      ),
      costsCovered: dofAr(
        'Working-capital items covered include seed, feed, fertilizers, lime and soil conditioners, harvesting and marketing charges, fuel or electricity, labour and lease rent. For capture fisheries, fuel, ice, labour and mooring or landing charges.',
        'Section 3.4 Kisan Credit Card (KCC) to Animal Husbandry farmers and Fisheries',
        'The Fisheries related working capital',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from PIB 2 Jul 2019 and the Department of Fisheries Annual Report 2024-25.' }],
  },
  {
    id: 'fkcc-limits-and-collateral',
    name: 'Fisheries KCC: credit limits and collateral-free amount',
    scheme: 'Kisan Credit Card for fishers and fish farmers; Modified Interest Subvention Scheme (MISS)',
    benefitType: 'loan',
    assetTypes: ['limit', 'collateral'],
    administeringBody: 'Department of Fisheries / Department of Financial Services; sanction by the lending bank',
    geographicCoverage: 'Nationwide through banks.',
    programme: { period: '2025-26 (Budget announcement year)', periodEndsOn: '2026-03-31', continuation: null },
    application: {
      route: 'bank_mediated',
      ...NO_WINDOW,
      note: 'The bank assesses and sanctions the limit. The sources read give ceilings, not the way a bank works out one person\'s limit; ask the bank.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      collateralFree: pib2025(
        'The collateral-free loan limit for fisheries KCC was raised from Rs 1.60 lakh to Rs 2.00 lakh from 1 January 2025.',
        'Paragraph 1',
        'the collateral-free loan limit for KCC fisheries has also been enhanced',
      ),
      budgetLimit: pib2025(
        'The Union Budget 2025-26 raised the KCC lending limit to loans up to Rs 5 lakh under the Modified Interest Subvention Scheme, for fishers, farmers, processors and other fisheries stakeholders.',
        'Paragraph 1',
        'increased the Kisan Credit Card (KCC) lending limit of loans up to ₹5 lakh',
      ),
      limit2026: pib2026(
        'A PIB backgrounder of 11 March 2026 repeats that the credit limit for fisheries and allied activities rose from Rs 2 lakh to Rs 5 lakh, and the collateral-free limit from Rs 1.6 lakh to Rs 2 lakh from 1 January 2025.',
        'Section "Enhancing Farmers\' Access to Affordable Credit under MISS and KCC"',
        'the credit limit for fisheries and allied',
      ),
      subventionCap: dofAr(
        'The Department of Fisheries Annual Report 2024-25 says interest subvention and prompt repayment incentive on a fisheries loan are limited to Rs 2 lakh, and that the Budget raised the KCC loan limit to Rs 5 lakh under MISS. Whether subvention now applies up to Rs 5 lakh for fisheries is NOT settled by these sources; ask the bank.',
        'Section 3.4 Kisan Credit Card (KCC) to Animal Husbandry farmers and Fisheries',
        'under KCC for Fisheries loan are limited to Rs. 2 lakh',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from PIB 25 Mar 2025, PIB 11 Mar 2026 and the Department of Fisheries Annual Report 2024-25.' }],
  },
  {
    id: 'fkcc-interest-terms',
    name: 'Fisheries KCC: interest rate, subvention and prompt repayment incentive',
    scheme: 'Kisan Credit Card for fishers and fish farmers; interest subvention (IS) and prompt repayment incentive (PRI)',
    benefitType: 'loan',
    assetTypes: ['interest'],
    administeringBody: 'Government of India pays the subvention to lenders; the lending bank charges the interest',
    geographicCoverage: 'Nationwide through banks.',
    programme: { period: '2025-26 (rates stated in 2025 and early-2026 documents)', periodEndsOn: '2026-03-31', continuation: null },
    application: {
      route: 'bank_mediated',
      ...NO_WINDOW,
      note: 'The rates below are those printed in 2025 and March 2026 documents. No official text read confirms the terms for 2026-27, so confirm the current terms with the bank before relying on them.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      rate: pib2025(
        'KCC loans up to Rs 2.00 lakh to fishers and fish farmers carry a subsidised interest rate of 7%, with an upfront interest subvention of 1.5% paid to the lender.',
        'Paragraph 1',
        'an up-front interest subvention (IS) of 1.5% is provided to financial institutions',
      ),
      prompt: pib2025(
        'A farmer who repays on time gets a 3% Prompt Repayment Incentive, so the effective interest rate is 4% a year. Late repayment loses the incentive and the loan stays repayable.',
        'Paragraph 1',
        'receive a 3% Prompt Repayment Incentive (PRI), effectively reducing the interest rate to 4% per annum',
      ),
      restated2026: pib2026(
        'The 11 March 2026 backgrounder says short-term agri loans up to Rs 3 lakh are at 7% interest with an extra 3% subvention for timely repayment, reducing the effective rate to 4%. It is written for KCC in general; the fisheries-specific rate for 2026-27 was not read.',
        'Section "Enhancing Farmers\' Access to Affordable Credit under MISS and KCC"',
        'at 7% interest, with an',
      ),
      oldTerms2019: pib2019(
        'OLD TERMS, do not use: in 2019 the subvention was 2% a year with 3% prompt repayment incentive, and the limit was Rs 3 lakh for existing KCC holders and Rs 2 lakh for animal husbandry and fisheries KCC holders. Newer documents above replace these figures.',
        'Paragraph 2',
        'Interest subvention is available for animal husbandry and fisheries farmers @ 2% per annum',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from PIB 25 Mar 2025, PIB 11 Mar 2026 and PIB 2 Jul 2019 (old terms flagged).' }],
  },
  {
    id: 'fkcc-application-route',
    name: 'Fisheries KCC: how to apply (bank branch, CSC help and digital channels)',
    scheme: 'Kisan Credit Card application and onboarding',
    benefitType: 'service',
    assetTypes: ['application'],
    administeringBody: 'Banks (commercial, regional rural, cooperative); Department of Financial Services; Department of Fisheries',
    geographicCoverage: 'Nationwide through banks.',
    programme: { period: null, periodEndsOn: null, continuation: null },
    application: {
      route: 'bank_mediated',
      ...NO_WINDOW,
      note: 'No public self-registration page for a fisheries KCC was read. The route is a bank branch. A one-page KCC form exists; it is written for crop farmers (land records), and the fisheries-specific document list was not read.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      manualToDigital: dofAr(
        'KCC manual applications received at Gram Panchayat events were digitised by bankers on the Kisan Rin Portal, and banks were asked to convert manual applications to a 100% digital format.',
        'Section 3.4 Kisan Credit Card (KCC) to Animal Husbandry farmers and Fisheries',
        'The KCC manual applications received during the',
      ),
      jansamarth: dofAr(
        'The fisheries sector was onboarded on 15 March 2024 on the JanSamarth portal (www.jansamarth.in). By the report date eight banks were on it for fisheries KCC, 176 applications had been received, 53 sanctioned and one loan disbursed. The link text comes from the report; the portal was not opened.',
        'Section 3.4 Kisan Credit Card (KCC) to Animal Husbandry farmers and Fisheries',
        'JanSamarth',
      ),
      onePageForm: pib2026(
        'A one-page KCC application form is available for download on all scheduled commercial bank websites. Applicants give copies of land records and the crops grown. This describes crop KCC; it does not list documents for a fisheries applicant.',
        'Section "Onboarding of Farmers through the KCC application"',
        'A simplified one',
      ),
      csc: pib2026(
        'Common Service Centres are authorised to help complete the KCC application and send it digitally to the bank branch.',
        'Section "Onboarding of Farmers through the KCC application"',
        'have been authorized to assist in completing and',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the Department of Fisheries Annual Report 2024-25 and PIB 11 Mar 2026.' }],
  },
  {
    id: 'fkcc-grievance-and-reach',
    name: 'Fisheries KCC: grievance route and how many cards have been sanctioned',
    scheme: 'Kisan Credit Card for fishers and fish farmers',
    benefitType: 'service',
    assetTypes: ['grievance', 'status'],
    administeringBody: 'Department of Fisheries Public Grievances Cell; banks',
    geographicCoverage: 'Nationwide.',
    programme: { period: null, periodEndsOn: null, continuation: null },
    application: {
      route: 'bank_mediated',
      ...NO_WINDOW,
      note: 'The Department of Fisheries has a Public Grievances Cell using the CPGRAMS system. The bank\'s own grievance contact and application status tracking were not read; ask the branch.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      grievanceCell: dofAr(
        'The Department of Fisheries has a Public Grievances Cell set up to look into grievances of the public and uses the CPGRAMS grievance system.',
        'Section 1.5 Public Grievances Cell',
        'A Public Grievances (PG) Cell has been set up in',
      ),
      reach: pib2025(
        'As of the 25 March 2025 release, 4,63,492 KCC cards had been issued to fishers and fish farmers with loans of Rs 2982.58 crore across States and UTs. This is context, not a promise that an application will be sanctioned.',
        'Paragraph 1',
        '4,63,492',
      ),
      applications: dofAr(
        'As on 17.01.2025 (source DFS): 6,44,529 fisheries KCC applications received, 4,50,799 sanctioned, 18,337 pending and 1,75,393 rejected. A large share of applications is rejected or pending, so sanction is not assured.',
        'Section 3.4.1 Current Status',
        '6,44,529',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from PIB 25 Mar 2025 and the Department of Fisheries Annual Report 2024-25.' }],
  },
];

export const NOT_READ = Object.freeze([
  'The Department of Fisheries KCC page and any 2026-27 notice on interest subvention for fisheries KCC (pages are script-rendered and could not be opened).',
  'The RBI letter of 4 February 2019 and the DFS standard operating procedure of 24 September 2021.',
  'A fisheries-specific list of documents and the way a bank works out one applicant\'s limit.',
  'The bank\'s grievance contact and any application status tracking page.',
]);

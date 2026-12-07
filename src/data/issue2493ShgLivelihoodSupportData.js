/**
 * @file issue2493ShgLivelihoodSupportData.js
 * @description Source-grounded records for DAY-NRLM support to women self-help groups (SHGs): revolving fund, community
 * investment fund, bank credit with interest subvention, enterprise and equipment-related support, and the block-level route (#2493).
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from
 * PIB releases (2022, 2023, 2025, 2026) and a PIB explainer of 6 Dec 2023. `quote` is
 * a short verbatim phrase (25 words or fewer) machine-checked against the fetched text.
 *
 * NOT READ: nrlm.gov.in, the portal named in the issue. Its TLS certificate is issued for lokos.in only, so the connection fails
 * certificate checks (and checks were not switched off). aajeevika.gov.in did not connect. The DAY-NRLM Framework for
 * Implementation was therefore not read; every rate comes from PIB text. Nothing is taken from State Rural
 * Livelihoods Mission (SRLM) sites, so state-specific schemes are not covered.
 *
 * The sources disagree on the revolving fund amount (Rs 20,000-30,000 in 2023, 2025 and 2026 texts; Rs 10,000-15,000 in the
 * 6 Dec 2023 explainer). Both are recorded with dates; the amount is shown as a conflict, not resolved.
 *
 * DAY-NRLM gives money to the SHG or its federation as a corpus that stays with the group, not a grant to a member. It does not
 * hand out equipment in the sources read. All records are `pending_review`. No application window is recorded.
 */

import { BENEFIT_TYPES as BASE_BENEFIT_TYPES } from './issue2492SewingMachineAssistanceData.js';

export const VERIFIED = '2026-12-07';

export const BENEFIT_TYPES = Object.freeze({
  ...BASE_BENEFIT_TYPES,
  'group-corpus': 'Money paid to the self-help group or its federation, not to one member. It stays with the group and is lent on to members; it is not a personal grant and not equipment.',
});

export const URLS = Object.freeze({
  pib2026Aug: 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2294301&reg=3&lang=1',
  pib2025Jul: 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2146872',
  pib2022Mar: 'https://www.pib.gov.in/Pressreleaseshare.aspx?PRID=1810970&reg=48&lang=2',
  pib2026Jul: 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2287316&reg=1&lang=1',
  pib2023Jul: 'https://pib.gov.in/PressReleasePage.aspx?PRID=1942376',
  pib2023Dec: 'https://static.pib.gov.in/WriteReadData/specificdocs/documents/2023/dec/doc2023126279701.pdf',
});

export const fact = (value, sourceUrl, publishedOn, dateBasis, locator, quote) => ({
  value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn: VERIFIED,
});
const pib = (value, url, posted, iso, locator, quote) => fact(value, url, iso, `Printed on the page: "Posted On: ${posted} by PIB Delhi".`, locator, quote);
const p2026 = (v, l, q) => pib(v, URLS.pib2026Aug, '04 AUG 2026 4:25PM', '2026-08-04', l, q);
const p2025 = (v, l, q) => pib(v, URLS.pib2025Jul, '22 JUL 2025 5:22PM', '2025-07-22', l, q);
const p2023 = (v, l, q) => pib(v, URLS.pib2023Jul, '25 JUL 2023 2:27PM', '2023-07-25', l, q);
const explainer2023 = (v, l, q) => fact(v, URLS.pib2023Dec, '2023-12-06', 'Printed on the document: "December 06, 2023".', l, q);

export const SAFETY_WARNINGS = Object.freeze([
  'DAY-NRLM money goes to the self-help group or its federation as a corpus that stays with the group. It is not a personal grant and no one is handed equipment under it in the sources read.',
  'No one can sell a revolving fund, community investment fund or equipment under DAY-NRLM. Do not pay agents or "group registration" fees. SHGs are formed and supported through the State Rural Livelihoods Mission staff and community cadres at block level.',
  'Bank loans to SHGs must be repaid. Interest subvention lowers the interest, it does not waive the loan.',
  'Do not share OTPs, passwords or bank PINs. This service does not collect Aadhaar, bank details, OTPs or original documents.',
  'No dated application window exists for these supports; they are given through SHG formation and bank linkage. Nothing here says an SHG will receive a fund.',
]);

export const OFFICIAL_LINKS = Object.freeze([
  { url: URLS.pib2026Aug, purpose: 'PIB (4 Aug 2026): current revolving fund, community investment fund and interest subvention figures.', httpStatusOn20261207: 200 },
  { url: URLS.pib2025Jul, purpose: 'PIB (22 Jul 2025): women entrepreneurship components of DAY-NRLM.', httpStatusOn20261207: 200 },
  { url: URLS.pib2026Jul, purpose: 'PIB (21 Jul 2026): FY 2026-27 allocation, capacity building and non-farm enterprise support.', httpStatusOn20261207: 200 },
  { url: URLS.pib2023Dec, purpose: 'PIB explainer (6 Dec 2023): scheme structure, Panchasutra and fund description (PDF).', httpStatusOn20261207: 200 },
]);

const related = [
  { directory: '#2512', id: 'pmfme-shg-seed-capital', note: 'PMFME seed capital for food-processing SHG members is a separate scheme (Ministry of Food Processing Industries).' },
];

const common = {
  kind: 'central_scheme',
  scheme: 'DAY-NRLM',
  regions: ['central'],
  audiences: ['woman-shg'],
  administeringBody: 'Ministry of Rural Development, implemented through State Rural Livelihoods Missions (SRLMs)',
  geographicCoverage: 'Rural areas of the country except Delhi and Chandigarh',
  programme: { period: null, statusKnownOn: '2026-08-04', historical: false },
  reviewStatus: 'pending_review',
  version: 1,
  related,
};

export const SHG_RECORDS = [
  {
    ...common,
    id: 'nrlm-shg-capitalisation-support',
    name: 'DAY-NRLM: revolving fund and community investment fund for SHGs',
    benefitType: 'group-corpus',
    application: {
      route: 'through_shg_and_srlm',
      selfRegistration: 'not_available',
      window: null,
      note: 'No public application form was found. Support reaches an SHG through the State Rural Livelihoods Mission at block level once the group meets its conditions: applications window not announced. Ask the Block Mission Management Unit.',
    },
    facts: {
      revolvingFundCurrent: p2026(
        'Capitalisation support to eligible SHGs: a Revolving Fund of Rs 20,000 to Rs 30,000 per SHG, to support income-generating and livelihood activities, including entrepreneurial ventures.',
        'Paragraph on DAY-NRLM, Lok Sabha written reply',
        'Revolving Fund (RF) of ₹20,000–₹30,000 per SHG',
      ),
      communityInvestmentFundCurrent: p2026(
        'A Community Investment Fund of up to Rs 2.50 lakh per SHG for the same purposes.',
        'Paragraph on DAY-NRLM, Lok Sabha written reply',
        'Community Investment Fund (CIF) of up to ₹2.50 lakh per SHG',
      ),
      revolvingFund2025: p2025(
        'The July 2025 PIB text gives the same figures: Rs 20,000-30,000 revolving fund and Rs 2,50,000 community investment fund per SHG.',
        'Item (vii) Capitalization support',
        'Revolving Fund (RF) at the rate of Rs. 20,000-30,000 per SHG',
      ),
      revolvingFundConflict: explainer2023(
        'The PIB explainer of 6 Dec 2023 gives a different, lower revolving fund of Rs 10,000-15,000. The newer sources above say Rs 20,000-30,000; the difference was not explained in any source read, so confirm with the State Rural Livelihoods Mission.',
        'Key Features, revolving fund bullet',
        'NRLM provides Revolving Fund (RF) to SHGs of Rs.10,000-15,000',
      ),
      panchasutra: explainer2023(
        'The revolving fund is given to SHGs that have been practising the five rules called Panchasutra: regular meetings, regular savings, regular inter-loaning, timely repayment and up-to-date books of accounts.',
        'Key Features, revolving fund bullet',
        'RF is given to SHGs that have been practicing `Panchasutra\'',
      ),
      cifPurpose: explainer2023(
        'The Community Investment Fund is seed capital given to SHG federations at cluster level, to meet the credit needs of members through SHGs and Village Organisations and the working capital of collective activities.',
        'Key Features, community investment fund bullet',
        'Community Investment Fund as Seed Capital to SHG Federations at the Cluster level',
      ),
      fundsStayWithGroup: pib(
        'An older PIB release (Mar 2022) says these funds remain with the SHGs and federations in perpetuity and are used to lend to members. This confirms the money is a group corpus, not a personal grant. The amounts in that release are older and are not used.',
        URLS.pib2022Mar, '29 MAR 2022 4:27PM', '2022-03-29',
        'Paragraph on revolving fund',
        'These funds remain with the SHGs and their federations in perpetuity',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from PIB (2022, 2023, 2025, 2026).' }],
  },
  {
    ...common,
    id: 'nrlm-shg-bank-credit-interest-subvention',
    name: 'DAY-NRLM: bank loans to SHGs with interest subvention',
    benefitType: 'concession',
    application: {
      route: 'bank_linkage_via_shg',
      selfRegistration: 'not_available',
      window: null,
      note: 'The loan is applied for by the SHG at a bank branch with help from the SRLM or the group\'s federation. A bank decides. No dated window: applications window not announced.',
    },
    facts: {
      interestUpTo3Lakh: p2026(
        'For loans up to Rs 3 lakh, banks provide credit to eligible SHGs at a concessional interest rate of 7% per annum.',
        'Paragraph on interest subvention, Lok Sabha written reply',
        'For loans up to ₹3 lakh, banks provide credit at a concessional interest rate of 7% per annum.',
      ),
      interest3to5Lakh: p2026(
        'For loans above Rs 3 lakh and up to Rs 5 lakh, the rate is the bank\'s one-year MCLR or another external benchmark rate, or 10% per annum, whichever is lower.',
        'Paragraph on interest subvention, Lok Sabha written reply',
        'or 10% per annum, whichever is lower',
      ),
      loansDisbursed: p2026(
        'Cumulatively, loans of Rs 13.41 lakh crore have been disbursed to SHGs under the Mission.',
        'Paragraph on interest subvention, Lok Sabha written reply',
        'loans amounting to ₹13.41 lakh crore have been disbursed to SHGs under the Mission',
      ),
      bankLinkage: explainer2023(
        'Women SHG groups are meant to have bank-linkage arrangements.',
        'Key Features, first bullets',
        'Women SHG groups would have banklinkage arrangements.',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from PIB (4 Aug 2026) and the 6 Dec 2023 explainer.' }],
  },
  {
    ...common,
    id: 'nrlm-enterprise-and-asset-support',
    name: 'DAY-NRLM: enterprise, vehicle and equipment-related support for SHG members',
    benefitType: 'service',
    application: {
      route: 'through_srlm',
      selfRegistration: 'not_available',
      window: null,
      note: 'These are components run through the State Rural Livelihoods Missions. How a member applies, and the equipment or asset lists, were not found in the sources read, and no direct equipment grant was found: applications window not announced.',
    },
    facts: {
      svep: p2025(
        'The Start-up Village Entrepreneurship Programme helps SHGs and family members set up non-farm enterprises. The Community Enterprise Fund meets part of the setup cost; the rest is expected from the person\'s own savings or bank credit.',
        'Item (i) Start-up Village Entrepreneurship Programme',
        'partially meet the cost of setting up the enterprise while the remaining cost is expected to be contributed by the beneficiary',
      ),
      agey: p2025(
        'Aajeevika Grameen Express Yojana lets SHG members or community organisations own and operate vehicles for rural transport; 2297 vehicles had been sanctioned.',
        'Item (vi) Aajeevika Grameen Express Yojana',
        'The scheme enables SHG members or Community-Based Organisations (CBOs) to own and operate vehicles for rural transport.',
      ),
      microEnterprise: p2025(
        'Micro-Enterprise Development supports nano enterprises with access to finance, skills and market linkages; 63,000 enterprises supported as of 30 June 2025.',
        'Item (ii) Micro-Enterprise Development',
        'supporting nano enterprises by enabling access to finance, skill development, and market linkages',
      ),
      nonFarmSupport: pib(
        'In a July 2026 Lok Sabha reply the Government says that for non-farm work the Start-up Village Entrepreneurship Programme supports rural non-farm enterprises, and in farm work women get livestock, agro-ecology and similar support through community resource persons.',
        URLS.pib2026Jul, '21 JUL 2026 7:06PM', '2026-07-21',
        'Paragraph on livelihood training and capacity building',
        'Start-up Village Entrepreneurship Programme (SVEP) supports rural non-farm enterprises',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the PIB releases of 22 Jul 2025 and 21 Jul 2026.' }],
  },
  {
    ...common,
    id: 'nrlm-group-eligibility-and-block-route',
    name: 'DAY-NRLM: which households are covered and the block-level route',
    benefitType: 'service',
    application: {
      route: 'srlm_block_office',
      selfRegistration: 'not_available',
      window: null,
      note: 'No public registration was found. SHGs are formed and supported through the State Rural Livelihoods Mission; the district and block offices are the contact. No grievance contact for DAY-NRLM was found on the pages read: not found.',
    },
    facts: {
      eligibleHouseholds: p2023(
        'Households with at least one deprivation in the SECC-2011 database, and households identified through Participatory Identification of Poor and vetted by the Gram Sabha, are eligible for coverage under the Mission.',
        'Paragraph on eligible households, Lok Sabha written reply',
        'households identified through the process of Participatory Identification of Poor (PIP) and duly vetted by the respective Gram Sabha',
      ),
      coverage: p2025(
        'DAY-NRLM is implemented across the country except Delhi and Chandigarh, to organise rural poor households into SHGs and support them.',
        'Opening paragraph',
        'being implemented across the country (except Delhi & Chandigarh)',
      ),
      womenFocus: explainer2023(
        'One member, preferably a woman, from each rural poor household is to be brought into the SHG network.',
        'Key Features, first bullet',
        'One member (preferably a woman) from each rural poor household would be brought under the Self-Help Group (SHG) network.',
      ),
      implementingStructure: explainer2023(
        'State Rural Livelihood Missions oversee implementation, District Mission Management Units plan and execute at district level, and a Block Mission Management Unit implements at block level.',
        'Section "Implementation"',
        'At the block level, a Block Mission Management Unit implements the Mission activities.',
      ),
      operatingIn2026: pib(
        'A Lok Sabha reply of 21 Jul 2026 gives State-wise central allocation, release and expenditure under DAY-NRLM for FY 2026-27 up to June 2026, so the Mission is running in 2026-27.',
        URLS.pib2026Jul, '21 JUL 2026 7:06PM', '2026-07-21',
        'Annexure I',
        'Central allocation, Release and Expenditure under NRLM during FY 2026-27',
      ),
      scale: p2026(
        'As of June 2026, the Mission had mobilised about 10.08 crore rural households into nearly 92 lakh SHGs.',
        'Paragraph on DAY-NRLM, Lok Sabha written reply',
        'about 10.08 crore rural households into nearly 92 lakh Self Help Groups (SHGs)',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from PIB and the Lok Sabha answer.' }],
  },
];

export const NOT_FOUND = Object.freeze([
  'The DAY-NRLM Framework for Implementation and the nrlm.gov.in portal named in the issue (certificate issued for lokos.in only; aajeevika.gov.in did not connect).',
  'Any State Rural Livelihoods Mission (SRLM) page, so no state-specific SHG asset or equipment grant is recorded.',
  'A document checklist, application form or grievance contact for the SHG supports.',
  'A list of equipment or assets that SHG funds may buy; no direct equipment grant was found.',
  'A dated notice of an application window (none applies to these supports).',
]);

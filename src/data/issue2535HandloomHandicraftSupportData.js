/**
 * @file issue2535HandloomHandicraftSupportData.js
 * @description Versioned, source-grounded records for central support to weavers and artisans for looms, work sheds and tools (#2535).
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read from the official
 * documents named in sourceUrl on 2026-12-07. `publishedOn: null` means no publication date is printed; `dateBasis` then says what
 * the document does print (for example an effective date). `quote` is a short verbatim phrase from the fetched text. Anything not
 * read from an official document is simply absent (not invented). All records are `pending_review`.
 *
 * Handloom documents were read from handlooms.nic.in, the Ministry of Textiles Development Commissioner (Handlooms) site, and PIB.
 * Handicraft guidelines were read from indian.handicrafts.gov.in (the DC Handicrafts portal); handicrafts.nic.in and
 * handicrafts.gov.in could not be reached from the fetching machine on 2026-12-07, so nothing was read from those two hosts.
 */

const VERIFIED = '2026-12-07';

const HL_GUIDE = 'https://handlooms.nic.in/assets/img/Handloom%20Schemes/NHDP_English%20Compendium_2024.pdf';
const HL_GUIDE_BASIS = 'No publication date printed. The guidelines print "(2022-23 to 2025-26) (Effective from 12.04.2023)"; the file name says 2024.';
const HL_PIB_BACKGROUNDER = 'https://static.pib.gov.in/WriteReadData/specificdocs/documents/2026/aug/doc202686945201.pdf';
const HC_GUIDE = 'https://indian.handicrafts.gov.in/static-pdf/scheme-guideline.pdf';
const HC_GUIDE_BASIS = 'No publication date printed. Title page reads "GUIDELINES FOR NATIONAL HANDICRAFTS DEVELOPMENT PROGRAMME (NHDP) (2021-22 to 2025-26)".';
const HC_CHCDS = 'https://indian.handicrafts.gov.in/files/scheme_file/chcds-scheme.pdf';
const HC_PIB = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2200859';

const hlGuide = (value, locator, quote) => ({ value, sourceUrl: HL_GUIDE, publishedOn: null, dateBasis: HL_GUIDE_BASIS, locator, quote, lastVerifiedOn: VERIFIED });
const hlPib = (value, locator, quote) => ({
  value, sourceUrl: HL_PIB_BACKGROUNDER, publishedOn: '2026-08-06',
  dateBasis: 'Printed on the document: "August 06, 2026" (PIB backgrounder, National Handloom Day 2026).', locator, quote, lastVerifiedOn: VERIFIED,
});
const hcGuide = (value, locator, quote) => ({ value, sourceUrl: HC_GUIDE, publishedOn: null, dateBasis: HC_GUIDE_BASIS, locator, quote, lastVerifiedOn: VERIFIED });

/** Plain-language meaning of each assistance type, so they are not confused. These are definitions, not scheme facts. */
export const BENEFIT_TYPES = Object.freeze({
  grant: 'Money given for a purpose; not paid back.',
  subsidy: 'Part of the cost is met by the government and you pay the rest.',
  'in-kind': 'You receive an item (a loom, a tool kit, a shed) instead of money.',
  service: 'Training, marketing space, a card or a helpline rather than money or goods.',
  loan: 'Money you must repay to a bank. A subsidy may reduce the cost but the loan is still repaid.',
});

export const SAFETY_WARNINGS = Object.freeze([
  'Agents are not needed. Do not pay anyone to "get" a loom, shed, tool kit or loan.',
  'Official offices do not ask for OTPs, passwords or bank PINs. Never share them.',
  'Use only official offices, state handloom or handicraft directorates, weaver service centres and banks that you reach yourself.',
  'This service does not collect Aadhaar, bank details, OTPs or original documents. Show originals only at the official office.',
]);

export const HANDLOOM_HANDICRAFT_RECORDS = [
  {
    id: 'handloom-nhdp-hss-looms',
    name: 'Handloom: upgraded looms and accessories (Hathkargha Samvardhan Sahayata) under NHDP',
    sector: 'handloom',
    scheme: 'National Handloom Development Programme (NHDP)',
    benefitType: 'in-kind',
    assetTypes: ['loom'],
    administeringBody: 'Office of the Development Commissioner (Handlooms), Ministry of Textiles; implemented by State Directorates of Handlooms',
    geographicCoverage: 'Central scheme. Delivery depends on the state; see the #2468 coverage map for states where delivery was shown.',
    programme: {
      period: '2021-22 to 2025-26',
      periodEndsOn: '2026-03-31',
      continuation: hlPib(
        'The PIB backgrounder of 6 August 2026 says NHDP and the Raw Material Supply Scheme continue to be implemented in 2026-27 with budget allocations. It does not give a new approval period or revised guidelines.',
        'Section "II. Raw Material Supply Scheme (RMSS)", last sentence',
        'NHDP and RMSS continue to be implemented in 2026-27',
      ),
    },
    application: {
      route: 'office_mediated',
      selfRegistration: 'not_found',
      note: 'The guidelines say applications are collected or invited through the cluster implementing agency or a newspaper advertisement and sorted by a local committee under the State Directorate. No national online self-registration link for looms was read.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      benefit: hlGuide(
        'Financial assistance for up-gradation of looms and accessories so as to improve quality of the fabric and productivity and reduce drudgery. Items and cost norms are in Annexure-A8, which was not read.',
        'Section A.6.6(i) Hathkargha Samvardhan Sahayata (HSS)',
        'financial assistance shall be provided for up-gradation of looms/accessories to handloom weavers/ workers',
      ),
      contribution: hlGuide(
        'The central government pays 90% and the weaver pays 10%.',
        'Section A.6.6(i) Hathkargha Samvardhan Sahayata (HSS)',
        'ratio of 90% by GoI and 10% by the beneficiary',
      ),
      eligibility: hlGuide(
        'Loomless weavers, weavers who want to replace an existing loom, switch loom type or need a higher-width upgraded loom, and a person who has finished a diploma, degree or certificate course in handlooms or textiles, who are willing to pay the 10% share.',
        'Section A.6.6(i), Eligibility norms',
        'who are willing to contribute their 10% financial share',
      ),
      exclusion: hlGuide(
        'A person already given a loom or accessories does not get the same type again; up-gradation is allowed. The beneficiary may not transfer or dispose of the items; the committee may recover the funds with interest.',
        'Section A.6.6(i), Procedure for implementation of HSS and Lighting Units',
        'shall not get the same type of loom/accessories again',
      ),
      selection: hlGuide(
        'If eligible applicants exceed the target, priority for looms goes to loomless weavers, weavers who have had skill up-gradation, one member per family and weavers aged 18-35 years.',
        'Section A.6.6(i), Procedure, selection priority',
        'following shall be the priority in selection of beneficiaries',
      ),
      howToApply: hlGuide(
        'Applications are collected or invited through the cluster implementing agency or a newspaper advertisement, with a photograph, a self-attested Aadhaar copy and the weaver identity card; a local committee chaired by the Weaver Service Centre head scrutinises them against the central data bank. The weaver pays the 10% share to the State Directorate, the supplier delivers and installs, and the weaver informs the State Directorate and the Weaver Service Centre for inspection within 7 days. Documents are shown to the committee; this service does not collect them.',
        'Section A.6.6(i), Procedure for implementation of HSS and Lighting Units',
        'Applications from the weavers/workers shall be collected/invited',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the NHDP guidelines and the PIB backgrounder.' }],
  },
  {
    id: 'handloom-nhdp-individual-workshed',
    name: 'Handloom: individual workshed under NHDP',
    sector: 'handloom',
    scheme: 'National Handloom Development Programme (NHDP)',
    benefitType: 'grant',
    assetTypes: ['workshed'],
    administeringBody: 'Office of the Development Commissioner (Handlooms), Ministry of Textiles; implemented by State Directorates of Handlooms',
    geographicCoverage: 'Central scheme. Delivery depends on the state; see the #2468 coverage map.',
    programme: {
      period: '2021-22 to 2025-26',
      periodEndsOn: '2026-03-31',
      continuation: hlPib(
        'The PIB backgrounder of 6 August 2026 says NHDP continues to be implemented in 2026-27 and that 94 crore was released in 2025-26 for interventions including worksheds, looms and accessories and electronic jacquards.',
        'Section "I. NHDP", under SCDP, and Section II last sentence',
        'NHDP and RMSS continue to be implemented in 2026-27',
      ),
    },
    application: {
      route: 'office_mediated',
      selfRegistration: 'not_found',
      note: 'Implemented by the State Directorate with a local committee. No national online self-registration link for worksheds was read.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      benefit: hlGuide(
        'Rs. 1,20,000 per unit of 25 square metres, paid to the beneficiary account in two equal instalments; the second after 70% of the first is used and the local committee has physically verified the workshed.',
        'Section A.6.6(iii) Construction of individual workshed',
        'financial assistance shall be provided @ Rs. 1,20,000/- per unit (measuring 25 sq. mts.)',
      ),
      contribution: hlGuide(
        'BPL, SC, ST, women, transgender and differently-abled beneficiaries: 100% from the central government. Others: 75% central and 25% beneficiary.',
        'Section A.6.6(iii), Sharing Pattern',
        '75% by the GoI and 25% by the beneficiary',
      ),
      landCondition: hlGuide(
        'The land must be in the name of the beneficiary or the spouse. If it is the spouse\'s, a notarized no-objection affidavit of the spouse is needed. The beneficiary may build on the first or next floor if needed.',
        'Section A.6.6(iii) Construction of individual workshed',
        'The land for the construction of workshed shall be in the name of beneficiary or his/her spouse.',
      ),
      verification: hlGuide(
        'Physical verification by the local committee continues, and an app-based photo and geo-tag verification is to be introduced. Beneficiaries are linked with Census data to avoid duplication.',
        'Section A.6.6(iii), Note',
        'Beneficiaries would be linked with the Census Data to avoid duplication.',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the NHDP guidelines and the PIB backgrounder.' }],
  },
  {
    id: 'handloom-nhdp-lighting-units',
    name: 'Handloom: lighting units (including solar) under NHDP',
    sector: 'handloom',
    scheme: 'National Handloom Development Programme (NHDP)',
    benefitType: 'in-kind',
    assetTypes: ['lighting'],
    administeringBody: 'Office of the Development Commissioner (Handlooms), Ministry of Textiles; implemented by State Directorates of Handlooms',
    geographicCoverage: 'Central scheme. Delivery depends on the state; see the #2468 coverage map.',
    programme: {
      period: '2021-22 to 2025-26',
      periodEndsOn: '2026-03-31',
      continuation: hlPib(
        'The PIB backgrounder of 6 August 2026 says NHDP continues to be implemented in 2026-27.',
        'Section II last sentence',
        'NHDP and RMSS continue to be implemented in 2026-27',
      ),
    },
    application: {
      route: 'office_mediated',
      selfRegistration: 'not_found',
      note: 'Same route as looms and accessories: State Directorate and local committee.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      benefit: hlGuide(
        'Assistance for a lighting unit, including a solar lighting system, up to Rs. 15,000 per unit; central 90% and beneficiary 10%.',
        'Section A.6.6(ii) Lighting Unit (including solar lighting system)',
        'upto Rs. 15,000/- per unit to handloom workers',
      ),
      selection: hlGuide(
        'If applicants exceed the target, priority goes to weavers with no alternative or only interrupted electricity and those willing to pay their 10% share.',
        'Section A.6.6(i)-(ii), Procedure, selection priority',
        'weavers/workers having no alternative source of electricity in the absence/interrupted electricity supply',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the NHDP guidelines and the PIB backgrounder.' }],
  },
  {
    id: 'handloom-concessional-credit-weaver-mudra',
    name: 'Handloom: Concessional Credit / Weaver MUDRA (loan with margin money) under NHDP',
    sector: 'handloom',
    scheme: 'National Handloom Development Programme (NHDP)',
    benefitType: 'loan',
    assetTypes: ['loan'],
    administeringBody: 'Office of the Development Commissioner (Handlooms), Ministry of Textiles; loans are given by participating banks',
    geographicCoverage: 'Central scheme through banks across the country.',
    programme: {
      period: '2021-22 to 2025-26',
      periodEndsOn: '2026-03-31',
      continuation: hlPib(
        'The PIB backgrounder of 6 August 2026 reports 967 loans worth 7.45 crore sanctioned in 2026-27 (as printed), which shows the component was still operating in 2026-27.',
        'Section I.c) Concessional Credit/Weaver MUDRA Scheme',
        'As on 2026-27, a total of 967 loans',
      ),
    },
    application: {
      route: 'bank',
      selfRegistration: 'not_applicable',
      note: 'The weaver applies at a participating bank; the bank decides the loan. This is a repayable loan, not a grant.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      benefit: hlGuide(
        'Margin money of 20% of the loan amount, up to Rs. 25,000, for an individual weaver. Concessional interest of 6% for three years, interest subvention and credit guarantee fee are for handloom organisations only. Loans up to Rs. 10 lakh are covered under MUDRA.',
        'Section E.3.1 Margin Money Assistance, E.3.2 Interest Subvention, E.5 (v)',
        'Margin Money assistance @20% of loan amount, subject to maximum of Rs.25,000/-',
      ),
      eligibility: hlGuide(
        'Individual handloom weavers and weaver entrepreneurs, self help groups, joint liability groups, handloom organisations, special purpose vehicles in mega clusters and handloom producer companies.',
        'Section E.2 Eligible beneficiaries to avail Loan',
        'Individual Handloom Weavers/Weaver Entrepreneurs',
      ),
      documents: hlGuide(
        'The application goes to the bank with one of: a Pehchan card issued by the Development Commissioner (Handlooms), a yarn passbook, a State Government identity card, or for an organisation its registration certificate and accounts with the weaver list.',
        'Section E.5 Operational Details (i)',
        'Pehchan card issued by the O/o DC(Handlooms)',
      ),
      howToApply: hlGuide(
        'Approach the participating bank with the filled application. The bank issues a sanction letter within one month of the application date. Banks lodge the claims for margin money through the Handloom Weaver MUDRA Portal.',
        'Section E.5 Operational Details (i)-(ii), E.6 Release of Funds',
        'Loan sanction letter will be issued by the bank to the applicant within one (1) month of the application date.',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the NHDP guidelines and the PIB backgrounder.' }],
  },
  {
    id: 'handloom-rmss-yarn',
    name: 'Handloom: Raw Material Supply Scheme (yarn support)',
    sector: 'handloom',
    scheme: 'Raw Material Supply Scheme (RMSS)',
    benefitType: 'subsidy',
    assetTypes: ['yarn'],
    administeringBody: 'Office of the Development Commissioner (Handlooms), Ministry of Textiles',
    geographicCoverage: 'Central scheme.',
    programme: {
      period: 'not read from a guideline document',
      periodEndsOn: null,
      continuation: hlPib(
        'The PIB backgrounder of 6 August 2026 says RMSS continues to be implemented in 2026-27 with a budgetary allocation.',
        'Section II. Raw Material Supply Scheme (RMSS), last sentence',
        'NHDP and RMSS continue to be implemented in 2026-27',
      ),
    },
    application: {
      route: 'unknown',
      selfRegistration: 'not_found',
      note: 'The RMSS guidelines were not read (the NHDP compendium lists them only in its index), so how to apply, eligibility and quantity limits are not recorded.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      benefit: hlPib(
        'Reimburses freight charges on all types of yarn and gives a 15% price subsidy on specified yarns, subject to prescribed quantity limits. The specified yarns and the limits are not stated in this document.',
        'Section II. Raw Material Supply Scheme (RMSS)',
        'It also provides a 15% price subsidy on specified yarns, subject to prescribed quantity limits.',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the PIB backgrounder only.' }],
  },
  {
    id: 'handloom-pehchan-e-pehchan',
    name: 'Handloom: Pehchan / e-Pehchan weaver identity card',
    sector: 'handloom',
    scheme: 'Handloom workers registration (Development Commissioner (Handlooms))',
    benefitType: 'service',
    assetTypes: ['registration'],
    administeringBody: 'Office of the Development Commissioner (Handlooms), Ministry of Textiles',
    geographicCoverage: 'National.',
    programme: { period: null, periodEndsOn: null, continuation: null },
    application: {
      route: 'online_portal',
      selfRegistration: 'reported',
      note: 'The backgrounder says an e-Pehchan portal lets new and left-out workers register. The portal address is not printed in the text read, so no link is given here; find it from handlooms.nic.in.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      registration: hlPib(
        'The e-Pehchan portal was launched in January 2025. New and previously left-out workers can register and existing workers can update details and download their cards. About 84,000 additional workers had been approved by July 2026.',
        'Section "Recognising and Registering Handloom Workers"',
        'the e-Pehchan portal was launched in January 2025',
      ),
      whyItMatters: hlGuide(
        'The Pehchan card is one of the documents a bank accepts for the Weaver MUDRA loan application.',
        'Section E.5 Operational Details (i)',
        'Pehchan card issued by the O/o DC(Handlooms)',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the PIB backgrounder and the NHDP guidelines.' }],
  },
  {
    id: 'handloom-helpline',
    name: 'Handloom Helpline Centre (clarifications and complaints route)',
    sector: 'handloom',
    scheme: 'Handloom Helpline Centre (NHDP miscellaneous component)',
    benefitType: 'service',
    assetTypes: ['help'],
    administeringBody: 'Office of the Development Commissioner (Handlooms), Ministry of Textiles',
    geographicCoverage: 'National.',
    programme: { period: null, periodEndsOn: null, continuation: null },
    application: { route: 'phone', selfRegistration: 'not_applicable', note: 'Numbers are copied from the guidelines. They were not called, so they are not confirmed to be working today.' },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      contact: hlGuide(
        'The guidelines print the helpline numbers 0120-69167000 and toll-free 18002089988, working from 10.00 a.m. to 6.00 p.m., with information in 7 languages (Hindi, English, Telugu, Tamil, Kannada, Bengali, Assamese). Not called; confirm on handlooms.nic.in before relying on them.',
        'Miscellaneous components, VI. Handloom Helpline Centre',
        'The helpline no. 0120-69167000 (PRI number) and 18002089988 (Toll free number)',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the NHDP guidelines.' }],
  },
  {
    id: 'handicraft-nhdp-improved-toolkit',
    name: 'Handicrafts: Improved Toolkit Distribution Programme under NHDP',
    sector: 'handicraft',
    scheme: 'National Handicrafts Development Programme (NHDP), Skill Development in Handicraft Sector',
    benefitType: 'in-kind',
    assetTypes: ['toolkit', 'loom'],
    administeringBody: 'Office of the Development Commissioner (Handicrafts), Ministry of Textiles',
    geographicCoverage: 'Central scheme. No state list was read.',
    programme: {
      period: '2021-22 to 2025-26',
      periodEndsOn: '2026-03-31',
      continuation: null,
    },
    application: {
      route: 'agency_mediated',
      selfRegistration: 'not_found',
      note: 'Proposals come from eligible organisations (government agencies and NGOs) online, with a need-assessment of artisans. An individual artisan does not apply for the tool kit directly according to the text read; the artisan needs a valid PAHCHAN identity card and is selected by the agency.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      benefit: hcGuide(
        'Grant-in-aid for distributing improved toolkits, technology up-gradation or safety equipment: up to Rs. 10,000 per toolkit and up to Rs. 20,000 for furnaces or looms, for toolkits approved by a qualified technical agency. The agency also gets 3% administrative charges.',
        'Skill Development in Handicraft Sector, Improved Toolkit Distribution Program, Financial Assistance and Funding Pattern (printed page 38)',
        'Maximum financial assistance per toolkit Rs.10,000/- and furnaces/looms is Rs. 20,000/-.',
      ),
      fundingPattern: hcGuide(
        '100% grant-in-aid to the eligible organisation. The first instalment is an advance (80% for government agencies, 50% for non-government organisations) and the rest is reimbursement.',
        'Improved Toolkit Distribution Program, Financial Assistance and Funding Pattern (printed page 38)',
        '100% grants in aid for distribution improved toolkits',
      ),
      eligibility: hcGuide(
        'Only artisans with a valid PAHCHAN identity card in the relevant craft, selected through a fair and transparent procedure. Preference may be given to artisans aged 18-35 and to SC, ST, women and differently-abled persons. Several beneficiaries from one family should be avoided.',
        'Improved Toolkit Distribution Program, Selection of Artisans (printed page 38)',
        'Only the artisans having a valid PAHCHAN identity card in relevant craft',
      ),
      exclusion: hcGuide(
        'The implementing agency must ensure the same beneficiary is not receiving similar toolkits from this department or any other department.',
        'Improved Toolkit Distribution Program, Selection of Artisans (printed page 38)',
        'is not receiving similar toolkits either from this department or from any other department',
      ),
      howToApply: hcGuide(
        'Eligible agencies submit the proposal online in the prescribed proforma with data showing enough artisans after a need-assessment study. The field office recommends proposals; proposals from NGOs are considered by a headquarters committee.',
        'Improved Toolkit Distribution Program, Submission of Project Proposal and Recommendation/Selection of Project (printed page 38)',
        'through online mode only',
      ),
      verification: hcGuide(
        'Toolkits are to be distributed in the presence of an inspecting officer and an inspection report is sent the same day.',
        'Improved Toolkit Distribution Program, Inspection and Monitoring (printed page 38)',
        'The toolkits should be distributed in presence of inspecting officer',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the DC (Handicrafts) NHDP guidelines.' }],
  },
  {
    id: 'handicraft-nhdp-interest-subvention-margin-money',
    name: 'Handicrafts: interest subvention and margin money on MUDRA loans for artisans (NHDP)',
    sector: 'handicraft',
    scheme: 'National Handicrafts Development Programme (NHDP), Direct Benefit to Artisans',
    benefitType: 'loan',
    assetTypes: ['loan'],
    administeringBody: 'Office of the Development Commissioner (Handicrafts), Ministry of Textiles; loans are given by banks',
    geographicCoverage: 'Central scheme through banks.',
    programme: { period: '2021-22 to 2025-26', periodEndsOn: '2026-03-31', continuation: null },
    application: {
      route: 'bank',
      selfRegistration: 'not_applicable',
      note: 'The artisan gives the application to the nearest Handicrafts Service Centre for recommendation or directly to the bank. The loan is repayable.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      interestSubvention: hcGuide(
        '6% interest subvention, subject to actuals, for artisans taking a MUDRA loan from scheduled banks, state cooperative banks and regional rural banks; the maximum benefit is Rs. 1,00,000 for 3 years, reimbursed to the lending bank.',
        'Direct Benefit To Artisans, (ii) Interest Subvention',
        '6% interest subventions, subject to actual, shall be available for artisans availing MUDRA loan',
      ),
      marginMoney: hcGuide(
        'A one-time grant of 20% of the sanctioned MUDRA loan to the loan account, not more than Rs. 20,000, for artisans with a valid PAHCHAN identity card.',
        'Direct Benefit To Artisans, (iii) Margin Money',
        'not exceeding Rs.20,000/-',
      ),
      eligibility: hcGuide(
        'A handicraft artisan registered with the Development Commissioner (Handicrafts) with a valid photo identity card.',
        'Direct Benefit To Artisans, (ii) Interest Subvention, Eligibility',
        'Handicraft artisan registered with the office of DC (H) having valid photo identity card',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the DC (Handicrafts) NHDP guidelines.' }],
  },
  {
    id: 'handicraft-pahchan-artisan-card',
    name: 'Handicrafts: PAHCHAN artisan identity card',
    sector: 'handicraft',
    scheme: 'National Handicrafts Development Programme (NHDP), Direct Benefit to Artisans',
    benefitType: 'service',
    assetTypes: ['registration'],
    administeringBody: 'Office of the Development Commissioner (Handicrafts), Ministry of Textiles',
    geographicCoverage: 'National.',
    programme: { period: '2021-22 to 2025-26', periodEndsOn: '2026-03-31', continuation: null },
    application: {
      route: 'online_portal',
      selfRegistration: 'reported',
      note: 'The official portal home page shows a "New Artisan Login/Signup" link at https://indian.handicrafts.gov.in/en/users/new-artisan-login. That page was not opened or submitted, so what it asks for is not verified.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      purpose: hcGuide(
        'The guidelines make a valid PAHCHAN card a condition for the toolkit programme and for margin money on MUDRA loans.',
        'Improved Toolkit Distribution Program, Selection of Artisans; Direct Benefit To Artisans, (iii) Margin Money Eligibility',
        'All handicrafts artisans having valid identity card under PAHCHAN would be eligible',
      ),
      duplicateFee: hcGuide(
        'The guidelines state a duplicate-card penalty of Rs. 50 per card if a card is lost, applied for at the Handicrafts Service Centre. It is the only fee found; anyone asking for more is not following this guideline.',
        'Direct Benefit To Artisans, (iv) Issue/Renewal of Photo Identity Cards',
        'by depositing a penalty of Rs.50.00 per card for issuance of duplicate ID card',
      ),
      portalLink: {
        value: 'The DC (Handicrafts) portal home page lists "New Artisan Login/Signup" at https://indian.handicrafts.gov.in/en/users/new-artisan-login. Link text only; the page was not opened.',
        sourceUrl: 'https://indian.handicrafts.gov.in/en',
        publishedOn: null,
        dateBasis: 'Web page with no publication date printed; read on the verification date.',
        locator: 'Home page, top navigation links',
        quote: 'New Artisan Login/Signup',
        lastVerifiedOn: VERIFIED,
      },
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the DC (Handicrafts) NHDP guidelines and portal home page.' }],
  },
  {
    id: 'handicraft-chcds-clusters',
    name: 'Handicrafts: Comprehensive Handicrafts Cluster Development Scheme (CHCDS)',
    sector: 'handicraft',
    scheme: 'Comprehensive Handicrafts Cluster Development Scheme (CHCDS)',
    benefitType: 'grant',
    assetTypes: ['cluster-infrastructure'],
    administeringBody: 'Office of the Development Commissioner (Handicrafts), Ministry of Textiles',
    geographicCoverage: 'Central scheme for craft clusters. No state list was read.',
    programme: { period: '2021-22 to 2025-26', periodEndsOn: '2026-03-31', continuation: null },
    application: {
      route: 'agency_mediated',
      selfRegistration: 'not_found',
      note: 'Projects are taken up through institutions with a detailed project report. Individual artisans do not apply; they benefit through a sanctioned cluster project.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      purpose: {
        value: 'Develops handicraft clusters with infrastructure for artisans and small enterprises. Outlay Rs. 142.5 crore for FY2022-26 per PIB.',
        sourceUrl: HC_PIB, publishedOn: '2025-12-09',
        dateBasis: 'Printed on the page: "Posted On: 09 DEC 2025 3:51PM by PIB Delhi".',
        locator: 'Section "Comprehensive Handicrafts Cluster Development Scheme (CHCDS)"',
        quote: 'to develop handicraft clusters with',
        lastVerifiedOn: VERIFIED,
      },
      projectRule: {
        value: 'One implementing agency per project; the detailed project report is approved by a Project Approval and Monitoring Committee; maximum duration 3 years, extendable by up to 1 year. Beneficiary artisans per project "more than 10000 or as per the availability of artisans in a craft concentrated area".',
        sourceUrl: HC_CHCDS, publishedOn: null,
        dateBasis: 'No publication date printed. Title reads "COMPREHENSIVE HANDICRAFTS CLUSTER DEVELOPMENT SCHEME. (2021-22 to 2025-26)".',
        locator: 'Section 3. Implementation Methodology & Framework, items ii, vi and vii',
        quote: 'There shall be only one implementing agency for one project.',
        lastVerifiedOn: VERIFIED,
      },
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the CHCDS guideline and PIB.' }],
  },
];

/**
 * Status of each programme as a whole, read on 2026-12-07. Handloom: the official backgrounder says NHDP and RMSS continue in
 * 2026-27. Handicrafts: the approved guideline period ended 2025-26 and no official text confirming continuation was read.
 */
export const PROGRAMME_NOTES = Object.freeze([
  {
    id: 'budget-2026-27-integration',
    value: 'The Union Budget 2026-27 announced a National Handloom and Handicraft Programme that "will integrate and strengthen existing schemes". No guidelines for it were read, so treat the schemes above as the ones documented, and check the official site for changes.',
    sourceUrl: HL_PIB_BACKGROUNDER,
    publishedOn: '2026-08-06',
    dateBasis: 'Printed on the document: "August 06, 2026".',
    locator: 'Section IV. Union Budget 2026-27',
    quote: 'The National Handloom and Handicraft Programme will integrate and strengthen existing schemes.',
    lastVerifiedOn: VERIFIED,
  },
]);

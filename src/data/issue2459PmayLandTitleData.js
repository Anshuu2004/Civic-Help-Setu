/**
 * @file issue2459PmayLandTitleData.js
 * @description Versioned, source-grounded records on land title and ownership documents for PMAY-Urban pathways (#2459).
 *
 * Every fact is { value, sourceUrl, publishedOn, publishedBasis, locator, quote, lastVerifiedOn }.
 * The PMAY-U 2.0 scheme guidelines PDF and the PMAY-U 2.0 portal FAQ page were fetched and read on 2026-12-07; the PMAY-U 2021 edition
 * of the scheme guidelines (a legacy document) was read the same day. `quote` is a short verbatim excerpt of the source text and
 * `locator` names the clause and the PDF page (physical page counted from the first page of the PDF, not the printed page number).
 * `publishedOn: null` means the source prints no full date; `publishedBasis` says what is printed instead. Nothing is guessed.
 * Topics the sources do not address are listed under `gaps` and are never filled from memory.
 * Records are `pending_review`: a maintainer must approve them before an application window can be shown as open.
 */

const V = '2026-12-07';
const G2 = 'https://pmaymis.gov.in/PMAYMIS2_2024/Operational-Guidelines-of-PMAY-U-2.pdf';
const G2_BASIS = 'Cover prints "September 2024"; no day is printed.';
const G1 = 'https://pmay-urban.gov.in/uploads/Operational-Guidelines-of-PMAY-U.pdf';
const G1_BASIS = 'Cover prints "January, 2021"; no day is printed. The portal guidelines list labels this file "Jul 2015".';
const FAQ = 'https://pmaymis.gov.in/PMAYMIS2_2024/faq.html';
const FAQ_BASIS = 'The FAQ page prints no publication or update date.';

const f = (value, sourceUrl, publishedBasis, locator, quote) => ({
  value, sourceUrl, publishedOn: null, publishedBasis, locator, quote, lastVerifiedOn: V,
});
const g2 = (value, locator, quote) => f(value, G2, G2_BASIS, locator, quote);
const g1 = (value, locator, quote) => f(value, G1, G1_BASIS, locator, quote);
const faq = (value, locator, quote) => f(value, FAQ, FAQ_BASIS, locator, quote);

const gap = (topic, note) => ({ topic, status: 'not_specified_in_sources_read', note, checkedOn: V });

const NOT_OPEN_NOTE = 'The guidelines say a beneficiary approaches the Urban Local Body (ULB)/implementing agency or registers on the Unified Web Portal. The portal home page shows an "Applicant Login" link, but no dated notice of an open window was read, so no window is shown as open.';

export const LAND_TITLE_RECORDS = [
  {
    id: 'pmay-u2-blc-land-title',
    name: 'PMAY-U 2.0 Beneficiary Led Construction (BLC): land and ownership documents',
    pathway: 'blc',
    status: 'current_scheme_document',
    implementingBody: 'Ministry of Housing and Urban Affairs (MoHUA), through States/UTs, State Level Nodal Agencies and Urban Local Bodies',
    schemeYears: 'PMAY-U 2.0 (guidelines of September 2024; scheme years are not restated here)',
    sourceUrl: G2,
    publishedOn: null,
    lastVerifiedOn: V,
    reviewStatus: 'pending_review',
    version: 1,
    application: {
      status: 'route_stated_window_not_verified',
      opensOn: null,
      closesOn: null,
      noticeUrl: null,
      noticeDate: null,
      route: 'Approach the ULB/implementing agency, or register the demand on the Unified Web Portal, with the necessary documents including ownership proof of land.',
      portalUrl: 'https://pmaymis.gov.in/PMAYMIS2_2024/PmayDefault.aspx',
      note: NOT_OPEN_NOTE,
    },
    facts: {
      landRequirement: g2(
        'BLC gives assistance to individual eligible EWS families to construct a new pucca house on their own available land. The land must therefore be available to the family before application.',
        'Clause 5.1.1, PDF page 20',
        'to construct new pucca houses (an all-weather dwelling unit) on their own available land',
      ),
      applicationDocuments: g2(
        'At application the beneficiary submits necessary documents, including ownership proof of land, to the ULB/implementing agency or on the Unified Web Portal. The guidelines do not list the accepted types of land document.',
        'Clause 5.1.5, PDF page 20',
        'with necessary documents, including ownership proof of land',
      ),
      portalDocumentList: faq(
        'The PMAY-U 2.0 portal FAQ lists five documents for BLC: proof of identity, proof of address, income certificate, land ownership documents, and an affidavit that the beneficiary does not own a pucca house. Civic Help Setu describes these only; it must never collect them.',
        'FAQ, BLC section, question "What are the documents required for availing of benefits under the BLC vertical?", item d',
        'd. Land ownership documents',
      ),
      affidavitNoPucca: faq(
        'The FAQ list includes an affidavit that the beneficiary does not own a pucca house. The guidelines also require an undertaking in the prescribed format (Annexure-2).',
        'FAQ, BLC section, item e of the same answer',
        'e. An affidavit stating the beneficiary does not own a pucca house',
      ),
      undertaking: g2(
        'An undertaking from the beneficiary is taken as the declaration that the income criteria are met and no pucca house is owned in the name of the applicant or any family member anywhere in India.',
        'Clause 1.10, PDF page 16',
        'An undertaking from the beneficiary will be taken as a declaration of the fulfilment of',
      ),
      landlessPatta: g2(
        'For landless families, States/UTs may at their own expense provide heritable, non-transferable land rights (pattas), which makes the family eligible under BLC. This is a State/UT option, not a guaranteed entitlement.',
        'Clause 5.1.2, PDF page 20',
        'heritable, but non-transferable land rights (pattas) to the family, making them eligible beneficiaries under the BLC vertical',
      ),
      landlessOtherVerticals: faq(
        'The FAQ says a houseless family without land can also use the Affordable Housing in Partnership (AHP) and Interest Subsidy Scheme (ISS) verticals, according to its choice and eligibility.',
        'FAQ, general section, question about beneficiaries who do not have land and are houseless',
        'beneficiaries can also avail benefits under Affordable Housing in Partnership (AHP) and Interest Subsidy Scheme (ISS)',
      ),
      verificationByUlb: g2(
        'The implementing agency validates the information, building plan and ownership documents of land and other details such as economic status and eligibility. Layout plan is not insisted on where the State/UT has exempted it.',
        'Clause 5.1.6, PDF page 21',
        'ownership documents of land and other details (like economic status and eligibility)',
      ),
      groundVerification: g2(
        'The condition of the present house (kutcha, semi-kutcha etc.) is checked and verified on the ground to decide eligibility for a new house.',
        'Clause 5.1.7, PDF page 21',
        'should be checked and verified on ground to ascertain eligibility for construction of new house',
      ),
      titlesForSanction: g2(
        'States/UTs propose BLC houses to the central committee (CSMC) with a verified list of eligible beneficiaries together with the valid land titles. Funding is therefore tied to a valid land title.',
        'Clause 5.1.9, PDF page 21',
        'along with the valid land titles for approval of CSMC',
      ),
      clearLandTitleBeforeSanction: g2(
        'A verified beneficiary list approved by the State committee (SLSMC) with clear land title is mandatory before the central committee sanctions BLC houses.',
        'Clause 9.7.1, PDF page 44',
        'approved by SLSMC with clear land title',
      ),
      tenableSlum: g2(
        'Where a tenable slum needs pucca houses, the State/UT can propose a project with a list of eligible beneficiaries under BLC. The sources read do not say what ownership paper a slum household must show.',
        'Clause 5.1.14, PDF page 22',
        'In case a tenable slum in any ULB has a requirement of pucca house',
      ),
      residencyCutOff: g2(
        'States/UTs may, at their discretion, fix a cut-off date from which a beneficiary must be a resident of the urban area. The date is State-specific and is not stated in the national guidelines.',
        'Clause 1.6, PDF page 15',
        'may decide a cut-off date on which beneficiaries have to be',
      ),
      lockIn: g2(
        'There is a mandatory five-year lock-in from the date of completion of the house under BLC; the beneficiary may not sell or transfer the house in that period.',
        'Clause 4.10, PDF page 19',
        'mandatory lock-in period of five years from the date of completion of house under BLC',
      ),
    },
    gaps: [
      gap('co-owned or jointly held land', 'Neither the guidelines (clauses 5.1.1-5.1.15) nor the FAQ page say how co-owned or jointly held land is treated. Ask the ULB. Do not assume it is accepted or refused.'),
      gap('inherited land and mutation of records', 'Not addressed in the sources read. Clause 1.8 says only that the legal heir of a deceased beneficiary gets the benefit; that is about a beneficiary under the scheme, not inherited land.'),
      gap('lease or other tenure papers', 'The only tenure paper named is the patta in clause 5.1.2 for landless families. Lease deeds and other tenure papers are not mentioned; their acceptability is unverified.'),
      gap('accepted types of land document', 'The sources say "ownership proof of land" and "land ownership documents" without listing the document types (for example sale deed or record of rights). Document types accepted in a State are unverified.'),
      gap('State-specific land rules and where to obtain certified land records', 'Not stated in the national guidelines or FAQ. State revenue or registration department sources were not read, so nothing State-specific is recorded.'),
    ],
    history: [{ version: 1, at: V, summary: 'Initial record from PMAY-U 2.0 scheme guidelines (September 2024) and the PMAY-U 2.0 portal FAQ.' }],
  },
  {
    id: 'pmay-u2-house-ownership-name',
    name: 'PMAY-U 2.0 whose name the house is registered in (all verticals)',
    pathway: 'all',
    status: 'current_scheme_document',
    implementingBody: 'Ministry of Housing and Urban Affairs (MoHUA), through States/UTs and Urban Local Bodies',
    schemeYears: 'PMAY-U 2.0 (guidelines of September 2024)',
    sourceUrl: G2,
    publishedOn: null,
    lastVerifiedOn: V,
    reviewStatus: 'pending_review',
    version: 1,
    application: { status: 'not_applicable', opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, note: 'A rule on the name of the house owner, not an application route.' },
    facts: {
      houseOwnerName: g2(
        'The house built or acquired with Central Assistance should be in the name of the female head of the household, or jointly in the names of the male head and his wife. Only if there is no adult female member can it be in a male member\'s name. A widower, unmarried or separated person, or transgender person gets the house in the individual\'s own name.',
        'Clause 1.8, PDF page 16',
        'should be in the name of the female head of the household or in the joint name of the',
      ),
      legalHeir: g2(
        'If a beneficiary dies, the legal heir gets the benefit under the scheme.',
        'Clause 1.8, PDF page 16',
        'the legal heir of the beneficiary will get the benefit under the scheme',
      ),
      addFemaleNameToDeed: g2(
        'For a house acquired or purchased during the Mission period, adding a female family member\'s name to the registered title deed or sale deed should be allowed later, and the State/UT should provide for exemption of additional stamp duty and registration charges in such cases.',
        'Clause 1.9, PDF page 16',
        'inclusion of name of female',
      ),
      familyAndPuccaExclusion: g2(
        'A beneficiary family is husband, wife and unmarried sons and/or daughters. EWS/LIG/MIG families living in urban areas must not own a pucca house in the name of any family member anywhere in India.',
        'Clause 1.3, PDF page 15',
        'should not own a pucca house',
      ),
    },
    gaps: [
      gap('how a deed is amended or stamp duty exemption is claimed', 'Clause 1.9 gives the principle only. Each State\'s procedure and exemption are not stated and were not verified.'),
    ],
    history: [{ version: 1, at: V, summary: 'Initial record from PMAY-U 2.0 scheme guidelines clauses 1.3, 1.8 and 1.9.' }],
  },
  {
    id: 'pmay-u2-ahp-public-land-title',
    name: 'PMAY-U 2.0 Affordable Housing in Partnership (AHP), public agency projects: land title',
    pathway: 'ahp',
    status: 'current_scheme_document',
    implementingBody: 'Public sector agencies and parastatals, sanctioned through SLSMC and CSMC under MoHUA',
    schemeYears: 'PMAY-U 2.0 (guidelines of September 2024)',
    sourceUrl: G2,
    publishedOn: null,
    lastVerifiedOn: V,
    reviewStatus: 'pending_review',
    version: 1,
    application: { status: 'route_stated_window_not_verified', opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, note: 'AHP is a supply-side vertical: the land title is shown by the implementing agency in the project report, not by the household. How a household applies for a flat is not read here, so no window is shown.' },
    facts: {
      landDocumentsWithDpr: g2(
        'Public sector AHP projects are sanctioned only on encumbrance-free land supported by ownership documents submitted with the Detailed Project Report (DPR). The agency, not the household, produces these documents.',
        'Clause 5.2.16 A(i), PDF page 25',
        'sanctioned only on encumbrance free',
      ),
      clearTitleAttachedToDpr: g2(
        'The DPR must be on encumbrance-free land and documents of clear land title must be attached to it before the first instalment is released.',
        'Clause 9.8.1, PDF page 46',
        'documents of clear land title shall be attached to the DPR',
      ),
      slumsOnPublicLand: g2(
        'States/UTs may propose redevelopment or in-situ improvement of tenable slums with dilapidated buildings on Government, ULB or public land. Resettlement of untenable slums on hazardous sites is to alternate land.',
        'Clause 5.2.16 A(iv)-(v), PDF page 26',
        'tenable slums having dilapidated buildings located',
      ),
    },
    gaps: [
      gap('how a household proves slum tenability or eligibility for an AHP flat', 'Not read in the sources fetched. Ask the ULB; no household land document is stated for AHP.'),
    ],
    history: [{ version: 1, at: V, summary: 'Initial record from PMAY-U 2.0 scheme guidelines clauses 5.2.16 and 9.8.1.' }],
  },
  {
    id: 'pmay-u2-ahp-private-land-title',
    name: 'PMAY-U 2.0 AHP, private developer projects (housing voucher): land and purchase',
    pathway: 'ahp',
    status: 'current_scheme_document',
    implementingBody: 'Private developers in public-private partnership, whitelisted by SLSMC and sanctioned by CSMC',
    schemeYears: 'PMAY-U 2.0 (guidelines of September 2024)',
    sourceUrl: G2,
    publishedOn: null,
    lastVerifiedOn: V,
    reviewStatus: 'pending_review',
    version: 1,
    application: { status: 'route_stated_window_not_verified', opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, note: 'The household buys a house from the real estate market through a housing voucher in a whitelisted project. Which projects are whitelisted in a given city was not read, so no window is shown.' },
    facts: {
      developerLand: g2(
        'Private AHP projects are built by developers on their own available encumbrance-free land, either exclusively for EWS or as a mixed project with at least 25% EWS houses and at least 100 houses.',
        'Clause 5.2.16 B(i), PDF page 28',
        'on their own available encumbrance free land',
      ),
      householdRole: g2(
        'For the household this is a purchase from the real estate market through a housing voucher, so no land ownership document of the household is stated for this route.',
        'Clause 5.2.16 B (heading), PDF page 28',
        'Ownership of house by purchase from Real Estate Market through Housing Voucher',
      ),
      reraRegistration: g2(
        'All AHP projects must be registered under the Real Estate (Regulation and Development) Act, 2016 (RERA). A citizen can check that registration before paying anyone.',
        'Clause 5.2.15, PDF page 25',
        'mandatorily registered under the provisions of the Real Estate',
      ),
    },
    gaps: [
      gap('title documents a buyer receives and should check', 'Not stated in the guidelines read. Ask the developer and the ULB for the sale deed and registration details; do not rely on a promise.'),
    ],
    history: [{ version: 1, at: V, summary: 'Initial record from PMAY-U 2.0 scheme guidelines clauses 5.2.15-5.2.16.' }],
  },
  {
    id: 'pmay-u2-arh-land',
    name: 'PMAY-U 2.0 Affordable Rental Housing (ARH): land',
    pathway: 'arh',
    status: 'current_scheme_document',
    implementingBody: 'Public or private entities, ULBs and States/UTs under MoHUA',
    schemeYears: 'PMAY-U 2.0 (guidelines of September 2024)',
    sourceUrl: G2,
    publishedOn: null,
    lastVerifiedOn: V,
    reviewStatus: 'pending_review',
    version: 1,
    application: { status: 'route_stated_window_not_verified', opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, note: 'ARH serves tenants. The portal home page shows an "ARH Login" link; whether any entity or tenant window is open was not verified.' },
    facts: {
      entityLand: g2(
        'Under ARH Model-2, public or private entities (landowners, developers, industries, institutions and others) implement rental housing on their own available vacant land. The tenant is not asked for a land document.',
        'Definitions, "Entity", PDF page 10',
        'implementing ARH on their own available vacant land under',
      ),
    },
    gaps: [
      gap('land documents for tenants', 'The guidelines read do not ask a tenant for any land document. Tenant eligibility and the tenancy terms were not read in detail here.'),
    ],
    history: [{ version: 1, at: V, summary: 'Initial record from PMAY-U 2.0 scheme guidelines definitions.' }],
  },
  {
    id: 'pmay-u2-iss-land',
    name: 'PMAY-U 2.0 Interest Subsidy Scheme (ISS): land and ownership',
    pathway: 'iss',
    status: 'current_scheme_document',
    implementingBody: 'MoHUA through Central Nodal Agencies and Primary Lending Institutions (banks and housing finance companies)',
    schemeYears: 'PMAY-U 2.0; subsidy on home loans sanctioned and disbursed on or after 01.09.2024',
    sourceUrl: G2,
    publishedOn: null,
    lastVerifiedOn: V,
    reviewStatus: 'pending_review',
    version: 1,
    application: { status: 'route_stated_window_not_verified', opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, note: 'A home loan is applied for with a lending institution, directly or through the ULB. No window was read, so none is shown.' },
    facts: {
      loanPurpose: g2(
        'ISS gives interest subsidy on home loans for purchase, re-purchase or construction of a house. Land ownership papers are not a condition written in the ISS clauses; the lending institution applies its own loan checks, which were not read.',
        'Clause 5.4.1, PDF page 37',
        'for purchase/ re-purchase/construction of houses',
      ),
      landPlusConstruction: faq(
        'A loan for land purchase plus construction is eligible if the loan is limited to Rs 25 lakh, land plus construction cost does not exceed Rs 35 lakh, and the house does not exceed 120 sqm.',
        'FAQ, ISS section, question on "land purchase + construction" loans',
        'the cost of land plus construction cost shall not exceed',
      ),
      oncePerProperty: g2(
        'Subsidy is given only once for a property; a purchaser of a property already subsidised cannot take ISS on it.',
        'Clause 5.4.5(i), PDF page 37',
        'The subsidy under the scheme will be provided only once for a property',
      ),
      noProcessingFee: g2(
        'Lenders must not charge the beneficiary a processing fee for home loans up to the eligible loan amount.',
        'Clause 10.3, PDF page 49',
        'PLIs will not take any processing charge from the beneficiary',
      ),
    },
    gaps: [
      gap('land or title documents a lender asks for', 'Not stated in the PMAY-U 2.0 guidelines. They are the lender\'s own requirement and are unverified here.'),
    ],
    history: [{ version: 1, at: V, summary: 'Initial record from PMAY-U 2.0 scheme guidelines clauses 5.4 and 10.3 and the portal FAQ.' }],
  },
  {
    id: 'pmay-u-2021-blc-legacy',
    name: 'PMAY-U (2015 mission) guidelines, January 2021 edition: beneficiary-led construction (legacy)',
    pathway: 'blc',
    status: 'legacy_document',
    implementingBody: 'Ministry of Housing and Urban Affairs (MoHUA)',
    schemeYears: '2015-2022 as printed in the document',
    sourceUrl: G1,
    publishedOn: null,
    lastVerifiedOn: V,
    reviewStatus: 'pending_review',
    version: 1,
    application: { status: 'legacy_not_current', opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, note: 'This edition states the Mission ran until 31.03.2022. It is shown for comparison only and must not be used as the current rule. Whether any later extension applies was not verified here.' },
    facts: {
      missionPeriod: g1(
        'The 2021 edition says the Mission took effect on 17.06.2015 and would be implemented up to 31.03.2022. Treat it as an old scheme document, not the current guidelines.',
        'Clause 1.5, PDF page 13',
        'will be implemented upto 31.03.2022',
      ),
      landDocumentation: g1(
        'The older guidelines also asked a beneficiary to approach the ULB with adequate documentation of land owned by them.',
        'Section 7, clause 7.1, PDF page 25',
        'adequate documentation regarding availability of land owned by them',
      ),
      ulbValidation: g1(
        'The ULB validated the beneficiary\'s information and building plan so that ownership of land and the beneficiary\'s eligibility could be ascertained.',
        'Clause 7.2.1, PDF page 25',
        'so that ownership of land and other details of',
      ),
    },
    gaps: [
      gap('which edition applies to an application made before 2024', 'Not answered by the documents read. Ask the ULB which scheme edition your sanction falls under.'),
    ],
    history: [{ version: 1, at: V, summary: 'Initial legacy record from the January 2021 PMAY-U scheme guidelines.' }],
  },
];

/** Static Civic Help Setu safety copy. It is our own guidance, not a fact read from a source. */
export const SAFETY_NOTES = Object.freeze([
  'Civic Help Setu never asks for Aadhaar numbers, bank details, OTPs, passwords or scans of land papers. Do not type them here.',
  'Do not pay an agent or any person to "arrange" a PMAY sanction or a land paper. Ask the Urban Local Body (ULB) office what it requires.',
  'Never share an OTP with anyone who says they are helping with a housing application.',
  'Use only links on pmay-urban.gov.in or pmaymis.gov.in, and check the address in the browser before signing in.',
]);

export const PATHWAY_LABELS = Object.freeze({
  blc: 'Beneficiary Led Construction (BLC): the family builds on its own land',
  ahp: 'Affordable Housing in Partnership (AHP): flats built by agencies or developers',
  arh: 'Affordable Rental Housing (ARH): rented homes',
  iss: 'Interest Subsidy Scheme (ISS): subsidy on a home loan',
});

/**
 * @file issue2441PmayU2OverviewData.js
 * @description Versioned, source-grounded records for the PMAY-U 2.0 overview and its four housing-benefit pathways (#2441).
 *
 * Every fact is { value, quote, locator, sourceUrl, publishedOn, publicationBasis, lastVerifiedOn }. Facts were read from the
 * official documents and pages named in sourceUrl on 2026-12-07:
 *  - "Pradhan Mantri Awas Yojana - Urban 2.0 : Scheme Guidelines" (MoHUA, cover reads "September 2024"), hosted on pmaymis.gov.in.
 *    Locators give the paragraph, the printed page number and the PDF page number (printed page = PDF page - 14).
 *  - the PMAY-U 2.0 MIS portal pages "Instruction of PMAY-U 2.0", the FAQ and the home page, which show no publication date.
 * `publishedOn` is a calendar day, a month (YYYY-MM) when only the month is printed, or null when the source shows no date.
 * A date is never guessed. Anything not read from an official page is absent or marked unverified, never invented.
 * Records are `pending_review`: a maintainer must approve them before any application window can be shown as open.
 */

export const VERIFIED_ON = '2026-12-07';

const GUIDELINES_URL = 'https://pmaymis.gov.in/PMAYMIS2_2024/Operational-Guidelines-of-PMAY-U-2.pdf';
const SOURCES = Object.freeze({
  guidelines: { url: GUIDELINES_URL, publishedOn: '2024-09', basis: 'Cover page reads "September 2024"; no day is printed.' },
  instruction: {
    url: 'https://pmaymis.gov.in/PMAYMIS2_2024/PMAY_SURVEY/EligiblityCheck.aspx',
    publishedOn: null,
    basis: 'Page "Instruction of PMAY-U 2.0" shows no publication or update date.',
  },
  faq: { url: 'https://pmaymis.gov.in/PMAYMIS2_2024/faq.html', publishedOn: null, basis: 'FAQ page shows no publication or update date.' },
  home: {
    url: 'https://pmaymis.gov.in/PMAYMIS2_2024/PmayDefault.aspx',
    publishedOn: null,
    basis: 'Home page shows no publication date for its contact block; dated news items on it are not used.',
  },
});

const make = (src, value, quote, locator) => ({
  value,
  quote,
  locator,
  sourceUrl: src.url,
  publishedOn: src.publishedOn,
  publicationBasis: src.basis,
  lastVerifiedOn: VERIFIED_ON,
});
/** Guideline fact with paragraph and PDF page; the printed page is derived (PDF page - 14). */
const G = (value, quote, para, pdfPage) => make(SOURCES.guidelines, value, quote, `${para}, printed p. ${pdfPage - 14} (PDF p. ${pdfPage})`);
const I = (value, quote, where) => make(SOURCES.instruction, value, quote, where);
const F = (value, quote, where) => make(SOURCES.faq, value, quote, where);
const H = (value, quote, where) => make(SOURCES.home, value, quote, where);

const SCHEME_APPLICATION = Object.freeze({
  status: 'not_announced',
  opensOn: null,
  closesOn: null,
  noticeUrl: null,
  noticeDate: null,
  note:
    'The guidelines set a scheme period of five years from 01.09.2024 (para 1.1). Neither the guidelines nor the portal pages read state an application window, deadline or "applications open" notice, so no window is shown as open. The portal links to "Apply for PMAY-U 2.0"; confirm on the portal or with the ULB.',
});

export const PMAY_U2_RECORDS = [
  {
    id: 'pmay-u2-scheme',
    name: 'PMAY-U 2.0 (Pradhan Mantri Awas Yojana - Urban 2.0): scheme-wide rules',
    kind: 'scheme',
    administeringBody: 'Ministry of Housing and Urban Affairs (MoHUA), Government of India',
    academicYear: null,
    schemePeriod: { from: '2024-09-01', basis: 'Guidelines para 1.1: five years from 01.09.2024. The end date is not printed in that paragraph and is not stated here.' },
    sourceUrl: GUIDELINES_URL,
    publishedOn: '2024-09',
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    incomeBands: null,
    application: SCHEME_APPLICATION,
    facts: {
      period: G(
        'The scheme is implemented for five years from 01.09.2024. The FAQ words this as "5 years from 2024 to 2029".',
        'will be implemented for 5 years from 01.09.2024',
        'Para 1.1',
        15,
      ),
      structure: G(
        'Centrally Sponsored Scheme, except the Interest Subsidy Scheme which is a Central Sector Scheme. Four verticals: BLC, AHP, ARH, ISS.',
        'Centrally Sponsored Scheme (CSS) except for the component of Interest Subsidy Scheme (ISS) which will be implemented as a Central Sector Scheme',
        'Para 1.2',
        15,
      ),
      noPuccaHouse: G(
        'Key condition: a beneficiary family (husband, wife, unmarried sons and/or unmarried daughters) must not own a pucca house, in the name of any family member, anywhere in India.',
        'should not own a pucca house [(an all-weather dwelling unit)] either in his/her name or in the name of any member of his/her family in any part of India',
        'Para 1.3',
        15,
      ),
      incomeBands: G(
        'EWS: annual household income up to Rs 3 lakh. LIG: Rs 3 lakh up to Rs 6 lakh. MIG: Rs 6 lakh up to Rs 9 lakh. States/UTs may redefine the EWS income criterion with MoHUA concurrence, so a local figure may differ.',
        'EWS households are defined as households with an annual income of up to ₹3 lakh.',
        'Para 3.3',
        17,
      ),
      priorAssistance: G(
        'A beneficiary may take benefit under any one vertical. A family allotted a house under any housing scheme of the Central, State/UT or local government in the last 20 years, urban or rural, is not eligible. An undertaking may be asked for when the ULB validates the demand.',
        'shall not be eligible to seek benefit under PMAY-U 2.0',
        'Para 3.2',
        17,
      ),
      priorityGroups: G(
        'Priority (a preference, not a separate eligibility route): widows, single women, persons with disabilities, senior citizens, transgenders, SC/ST, minorities and other weaker sections. Special focus: Safai Karmi, PM SVANidhi street vendors, PM Vishwakarma artisans, Anganwadi workers, building and construction workers, slum/chawl residents.',
        'Preference under the Scheme will be given to Widows, single women, Persons with Disabilities, Senior Citizens, Transgenders',
        'Para 3.4',
        17,
      ),
      parentsAssisted: G(
        'If the parents of an eligible beneficiary were given a pucca house under earlier schemes, that beneficiary is considered only after other eligible families whose parents did not benefit.',
        'he/she will be considered only after other eligible families/beneficiaries whose parents have not availed any benefit',
        'Para 3.5',
        17,
      ),
      ruralOrUrban: G(
        'Benefit may be taken under PMAY-G or PMAY-U 2.0 according to jurisdiction. ULBs verify and exclude families who own a pucca house in a rural area and moved to the city to take advantage of the scheme.',
        'The beneficiaries may avail benefit in PMAY-G or PMAY-U 2.0 as per their jurisdiction.',
        'Para 3.7 and para 4.4',
        17,
      ),
      residenceCutoff: G(
        'States/UTs may set a cut-off date from which a beneficiary must be a resident of that urban area. This is a local implementation rule; ask the ULB for it.',
        'may decide a cut-off date on which beneficiaries have to be a resident of that urban area',
        'Para 1.6',
        15,
      ),
      coverage: G(
        'Coverage: all statutory towns as per Census 2011 and towns notified later, and notified planning/development areas under an urban authority, for all verticals.',
        'All Statutory Towns as per Census 2011 and towns notified subsequently',
        'Para 2.1',
        16,
      ),
      houseTitle: G(
        'Houses are to be in the name of the female head of the household or jointly with the male head and his wife; in the male member\'s name only where there is no adult female member. A widower, unmarried, separated or transgender applicant gets it in the individual\'s name.',
        'should be in the name of the female head of the household or in the joint name',
        'Para 1.8',
        16,
      ),
      lockIn: G(
        'Mandatory five-year lock-in: no sale or transfer of the house (from completion under BLC, possession under AHP, first loan instalment under ISS).',
        'mandatory lock-in period of five years',
        'Para 4.10',
        19,
      ),
      undertaking: G(
        'The beneficiary gives an undertaking (declaration) that the income and no-pucca-house conditions are met, in the prescribed format (Annexure-2A BLC, 2B AHP, 2C ISS).',
        'An undertaking from the beneficiary will be taken as a declaration of the fulfilment of eligibility criteria of income and not owning a pucca house',
        'Para 1.10',
        16,
      ),
      aadhaarRequirement: G(
        'The official guidelines require beneficiaries, including family members, to have an Aadhaar/Aadhaar Virtual ID integrated with their details in the government MIS. Civic Help Setu never collects Aadhaar numbers; share them only on the official portal or with the ULB/lender.',
        'should have an Aadhaar/ Aadhaar Virtual ID integrated with the details of beneficiaries',
        'Para 3.8',
        17,
      ),
      selection: G(
        'Beneficiaries are selected by a District/ULB level committee headed by the District Magistrate, Municipal Commissioner or Executive Officer.',
        'will be responsible for selection of beneficiaries',
        'Para 3.9',
        18,
      ),
      howToApply: F(
        'Apply in the defined format through the Unified Web Portal of PMAY-U 2.0, through Common Service Centres (CSC), or by visiting the concerned Urban Local Body/Municipality.',
        'Common Service Centres (CSC) or by visiting the concerned Urban Local Bodies/Municipalities they are residing in',
        'FAQ, question "How beneficiary can apply for the housing under the scheme?"',
      ),
      registerDemand: G(
        'Beneficiaries can register their housing demand on the unified web portal; States/UTs/ULBs validate them against the eligibility criteria.',
        'The beneficiaries can register themselves for housing demand with all details on unified Web-portal.',
        'Para 4.4',
        18,
      ),
      verticalChoice: I(
        'Read the vertical descriptions first. Once a vertical is selected it cannot be changed later.',
        'Once a vertical is selected, then it cannot be changed at later stage.',
        'Instruction of PMAY-U 2.0, closing "Note"',
      ),
      notAnApproval: I(
        'Filling in the application form does not entitle anyone to benefit until the State/UT/ULB/CNA/PLI verifies eligibility.',
        'Filling up the application form shall not entitle the citizen to get benefit of PMAY-U 2.0 scheme, unless the eligibility is verified',
        'Instruction of PMAY-U 2.0, closing "Note"',
      ),
      selectionProcess: G(
        'After applications, ULBs verify eligibility, prepare a proposal, the State committee (SLSMC) approves it and the Centre\'s CSMC sanctions it; assistance then follows the vertical\'s instalment rules.',
        'should be appraised by SLAC and approved by the SLSMC at State/UT level',
        'Para 5.1.8 (BLC process; AHP and ISS flows in paras 5.2 and 5.4)',
        21,
      ),
      statusTracking: G(
        'The unified web portal has a facility for beneficiaries to apply and track application status in real time.',
        'have the facility for the beneficiaries to apply and track their application status on real-time basis',
        'Para 13.1',
        57,
      ),
      grievance: G(
        'A grievance system exists at national, State and city level; MoHUA\'s Public Grievances Redress and Monitoring System continues under PMAY-U 2.0.',
        'A suitable grievance redressal system would be set up at National/State/City level',
        'Para 12.10',
        57,
      ),
      helpContacts: H(
        'Helpline numbers printed on the MIS home page: 011-23060484, 011-23063620, 011-23063567, 011-23061827. Support email printed there: pmaymis-mhupa@gov.in. The page also prints a WhatsApp number (+91 8810389745) and a non-government email address; confirm these on the portal before use. Grievance link on the page: "To Lodge Your Grievance Click Here".',
        '011-23060484, 011-23063620',
        'Home page, "CONTACT US" block',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the PMAY-U 2.0 Scheme Guidelines (September 2024) and the PMAY-U 2.0 MIS portal pages.' }],
  },
  {
    id: 'pmay-u2-blc',
    name: 'Beneficiary Led Construction (BLC)',
    kind: 'vertical',
    vertical: 'BLC',
    administeringBody: 'MoHUA with States/UTs and Urban Local Bodies',
    academicYear: null,
    sourceUrl: GUIDELINES_URL,
    publishedOn: '2024-09',
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    incomeBands: ['EWS'],
    benefitType: 'Government grant paid in instalments by direct benefit transfer for building a new house on own land (not a loan).',
    application: SCHEME_APPLICATION,
    facts: {
      whoItIsFor: G(
        'For individual eligible EWS families (annual income up to Rs 3 lakh) building a new pucca house on land they already hold.',
        'financial assistance to individual eligible families belonging to EWS categories to construct new pucca houses',
        'Para 5.1.1',
        20,
      ),
      landless: G(
        'A landless family can become eligible if the State/UT, at its own expense, grants heritable but non-transferable land rights (patta). This is a State decision, not an automatic right.',
        'heritable, but non-transferable land rights (pattas)',
        'Para 5.1.2',
        20,
      ),
      houseSize: G(
        'New pucca house of minimum 30 sqm and maximum 45 sqm carpet area, meeting the National Building Code. At least two rooms, a kitchen and a toilet/bathroom. Enhancement, extension or renovation of an existing house is not permitted.',
        'Enhancement, extension, and renovation of the existing house are not permissible under the Scheme.',
        'Paras 5.1.3 and 5.1.4',
        20,
      ),
      howToApply: G(
        'Approach the ULB/implementing agency or register demand on the Unified Web Portal with necessary documents, including proof of ownership of land.',
        'approach the ULBs/ Implementing Agencies or register their demand through Unified Web Portal with necessary documents',
        'Para 5.1.5',
        20,
      ),
      verification: G(
        'The agency verifies the information, building plan, land ownership documents and economic status; the condition of the existing house (kutcha or semi-kutcha) is checked on the ground.',
        'should be checked and verified on ground to ascertain eligibility for construction of new house',
        'Paras 5.1.6 and 5.1.7',
        21,
      ),
      assistanceTable: G(
        'Central assistance per unit under BLC and AHP: Rs 2.25 lakh (State minimum Rs 0.25 lakh) in the North-Eastern States, Himachal Pradesh, Uttarakhand and the UTs of J&K, Puducherry and Delhi; Rs 2.50 lakh in all other UTs; Rs 1.50 lakh (State minimum Rs 1 lakh) in all other States. A minimum 25% beneficiary share is mandatory; the rest of the cost is borne by the beneficiary.',
        'a minimum beneficiary share of 25% of the house cost/project cost shall be made mandatory',
        'Para 8.1 table and note i',
        43,
      ),
      portalSummary: I(
        'The MIS "Instruction" page summarises BLC assistance as "upto ₹2.5 lakh" (Central and State together) for EWS families with income up to Rs 3 lakh building up to 45 sqm.',
        'financial assistance upto ₹2.5 lakh',
        'Instruction of PMAY-U 2.0, BLC paragraph',
      ),
      instalments: G(
        'Central assistance is paid in three instalments of 40:40:20 through direct benefit transfer to the beneficiary\'s bank account, linked to construction progress (geo-tagged stages). The second instalment follows the lintel stage and the third the completed stage.',
        'Central Assistance shall be released in three instalments of 40:40:20 ratio',
        'Para 5.1.12 (and paras 9.7.3-9.7.4 on printed p. 31, PDF p. 45)',
        21,
      ),
      timeline: G(
        'All BLC houses should be completed within 12 to 18 months from the date of CSMC sanction.',
        'should be completed within 12-18 months from the date of sanction by the CSMC',
        'Para 5.1.17',
        22,
      ),
      geoTagging: G(
        'Beneficiaries may geo-tag construction progress; the ULB must approve within 15 days or it is auto-approved, and funds are to be released by DBT within 7 days of each approved level.',
        'within 7 days of approval of each level of Geo-tagging',
        'Paras 5.1.15 and 5.1.16',
        22,
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial BLC record.' }],
  },
  {
    id: 'pmay-u2-ahp',
    name: 'Affordable Housing in Partnership (AHP)',
    kind: 'vertical',
    vertical: 'AHP',
    administeringBody: 'MoHUA with States/UTs, ULBs and public or private implementing agencies',
    academicYear: null,
    sourceUrl: GUIDELINES_URL,
    publishedOn: '2024-09',
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    incomeBands: ['EWS'],
    benefitType: 'Government subsidy toward buying a house built by a public or private agency; paid to the agency or as a Redeemable Housing Voucher, not as cash to the family.',
    application: SCHEME_APPLICATION,
    facts: {
      whoItIsFor: G(
        'For EWS beneficiaries (annual income up to Rs 3 lakh) to own a pucca house built in partnership by States/UTs/cities/private agencies. It is a supply-side route: agencies build 30-45 sqm houses and allot them to eligible EWS families.',
        'affordable houses of 30-45 sqm carpet area will be constructed by Public/Private Agencies and made available for allotment',
        'Paras 5.2.1 and 5.2.2',
        24,
      ),
      assistanceForm: G(
        'Central assistance goes to public sector implementing agencies, and to beneficiaries as Redeemable Housing Vouchers (RHV) for private sector projects. The voucher is issued in the beneficiary\'s name on verified occupancy and redeemed by the developer.',
        'Central Assistance will be provided to public sector implementing agencies and to beneficiaries through Redeemable Housing Vouchers (RHV)',
        'Para 5.2.8 (and para 5.2.16 B(x) on printed p. 15, PDF p. 29)',
        24,
      ),
      assistanceAmount: I(
        'The MIS "Instruction" page summarises AHP assistance as "upto ₹2.5 lakh" per EWS flat (annual income up to Rs 3 lakh), provided together by Central and State agencies. Central assistance per unit in the guidelines is the same table as BLC (Rs 2.25 lakh / Rs 2.50 lakh / Rs 1.50 lakh by State group, plus a State minimum share), para 8.1 on PDF p. 43.',
        'Financial assistance of upto ₹2.5 lakh per EWS (annual income upto ₹3 lakh) flat is provided together by Central and State agencies',
        'Instruction of PMAY-U 2.0, AHP paragraph; guidelines para 8.1 table, printed p. 29 (PDF p. 43)',
      ),
      projectRules: G(
        'A project gets central assistance only if at least 25% of its houses are for EWS and, for public sector agencies, a single project has at least 100 EWS houses (CSMC may relax the minimum). All AHP projects must be registered under RERA. These rules bind the agency, not the family.',
        'it will be eligible for Central Assistance, only if at least 25% of the houses in the project are for EWS category',
        'Para 5.2.6 and para 5.2.15',
        24,
      ),
      applyingFamilies: G(
        'For private whitelisted projects, interested EWS families apply on the Unified Web Portal; the form goes to the ULB for eligibility verification, then SLSMC/CSMC approval. EWS families wanting an open-market house must also apply on the portal.',
        'The interested beneficiaries will apply for the house in a desired whitelisted project and fill the application form prescribed under PMAY-U 2.0 on Unified Web Portal.',
        'Para 5.2.16 B(vi)-(vii)',
        28,
      ),
      booking: G(
        'States/UTs/implementing agencies charge a minimum booking amount from beneficiaries; it is adjusted against the beneficiary share. The sale price of EWS houses has a State-set ceiling per square metre. The booking amount and ceiling are not stated in the guidelines.',
        'shall charge minimum booking amount from the beneficiaries',
        'Paras 5.2.4 and 5.2.5',
        24,
      ),
      allotment: G(
        'Allotment is by a transparent procedure approved by the State committee; families with a person with disability and senior citizens may be allotted ground or lower floors preferably.',
        'Allotment of houses to identified eligible beneficiaries in AHP projects should be made following a transparent procedure',
        'Para 5.2.12',
        25,
      ),
      publicRoutes: G(
        'Public agencies may also propose in-situ redevelopment of tenable slums on government land and resettlement of untenable slums on hazardous sites; the beneficiary\'s remaining cost can be met with concessional home loans facilitated by the State.',
        'States/UTs shall facilitate to secure home loans at concessional rates',
        'Para 5.2.16 A(iv), (v), (viii)',
        26,
      ),
      timeline: G(
        'Projects should be completed within 24-36 months from receipt of all statutory approvals.',
        'shall be completed within 24-36 months from the date of receipt of all Statutory approvals',
        'Para 5.2.10',
        25,
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial AHP record.' }],
  },
  {
    id: 'pmay-u2-arh',
    name: 'Affordable Rental Housing (ARH)',
    kind: 'vertical',
    vertical: 'ARH',
    administeringBody: 'MoHUA with States/UTs, ULBs, concessionaires and entities',
    academicYear: null,
    sourceUrl: GUIDELINES_URL,
    publishedOn: '2024-09',
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    incomeBands: ['EWS', 'LIG'],
    benefitType: 'In-kind: a rented home at an affordable rent. There is no cash grant to the tenant; central money (Technology Innovation Grant) goes to builders of rental projects.',
    application: {
      ...SCHEME_APPLICATION,
      note:
        'No tenant application window, deadline or "applications open" notice was found. Project-level availability is shown by each ULB and on the portal (para 5.3.5). A tenant application procedure is not described in the sources read, so it is unverified. The portal lists an expression-of-interest notice for ARH Model-2 aimed at entities, not tenants; its date is not printed on the page read.',
    },
    facts: {
      whoItIsFor: G(
        'For EWS/LIG households who prefer not to own, need housing for a short period, or cannot afford to build or buy: urban migrants, homeless, industrial workers, working women, construction workers, street vendors, rickshaw pullers and employees of institutions and industries. The FAQ states that EWS/LIG students can also benefit.',
        'adequate rental housing for EWS/LIG beneficiaries including urban migrants/homeless/destitute/industrial workers/working women',
        'Paras 5.3.1 and 5.3.2; FAQ, "Will students be able to get accommodation under ARH?"',
        31,
      ),
      incomeBands: I(
        'The portal states that EWS and LIG households with annual income of Rs 3 lakh and Rs 6 lakh respectively can avail this facility.',
        'EWS and LIG beneficiaries having annual income of ₹3 lakh and ₹6 lakh respectively can avail of this facility',
        'Instruction of PMAY-U 2.0, ARH paragraph',
      ),
      models: G(
        'Model-1: government-funded vacant houses converted to rental housing by public agencies or a concessionaire. Model-2: public or private entities build, operate and maintain rental housing for EWS/LIG families, employees and others.',
        'Converting existing Government funded vacant houses into ARH through Public Private Partnership mode or by Public Agencies',
        'Para 5.3.6, Model-1 and Model-2',
        31,
      ),
      rent: G(
        'Model-1: initial affordable rent is fixed by the local authority from a local survey, then raised every two years by 8%, capped at 20% in total over 5 years. Model-2: fixed by the entity from a local survey, then raised every two years by a maximum of 8%. No rent amount is stated in the guidelines.',
        'rent will be enhanced biennially by 8%, subject to maximum increase of 20% in aggregate',
        'Para 5.3.6 A(v) and B(v)',
        32,
      ),
      agreement: G(
        'Tenants sign a rent agreement under applicable rules; ARH is governed by the Model Tenancy Act or State laws modified on its lines. Tenure of stay is set in the agreement, not in the guidelines.',
        'States/UTs/ULBs/Concessionaire and tenants (including institutions) will sign a rent agreement',
        'Para 5.3.6 A(vii)',
        32,
      ),
      stockDisplay: G(
        'ULBs, concessionaires and entities must show available ARH stock, rent and occupancy on the Unified Web Portal and the ULB website, updated daily.',
        'will be displayed and updated on daily basis by ULB/Concessionaire/ Entity on Unified Web portal',
        'Para 5.3.5',
        31,
      ),
      projectSize: G(
        'Model-2 project rules (for entities): at least 10 dwelling units or equivalent dormitory beds; at most one-third of dwelling units in double-bedroom form; at least 6 sqm carpet area per person; single bedroom unit minimum 30 sqm, double bedroom up to 60 sqm.',
        'a ceiling of maximum 1/3 dwelling units (33%) in double bedroom form in any project of ARH is permissible',
        'Para 5.3.6 B(iii)-(iv)',
        34,
      ),
      builderGrant: G(
        'Technology Innovation Grant for entities using innovative technology: Rs 3,000 per sqm of carpet area from MoHUA plus Rs 2,000 per sqm State share. This goes to the entity, not to tenants.',
        'A TIG of ₹3,000 per sqm on carpet up area (including internal infrastructure) shall be released by MoHUA as Central Assistance',
        'Para 5.3.6 B(ix) and para 8.1 table',
        35,
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial ARH record.' }],
  },
  {
    id: 'pmay-u2-iss',
    name: 'Interest Subsidy Scheme (ISS)',
    kind: 'vertical',
    vertical: 'ISS',
    administeringBody: 'MoHUA through Central Nodal Agencies and Primary Lending Institutions (banks and housing finance companies)',
    academicYear: null,
    sourceUrl: GUIDELINES_URL,
    publishedOn: '2024-09',
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    incomeBands: ['EWS', 'LIG', 'MIG'],
    benefitType: 'Loan-linked interest subsidy credited to the home-loan account by the lender (reduces principal); not a cash payment to the family.',
    application: SCHEME_APPLICATION,
    facts: {
      cutoff: G(
        'Subsidy applies to home loans sanctioned and disbursed on or after 01.09.2024, for purchase, re-purchase or construction of a house.',
        'home loans sanctioned and disbursed on 01.09.2024 or after',
        'Para 5.4.1',
        37,
      ),
      incomeProof: G(
        'Households with annual income up to Rs 3 lakh (EWS), Rs 6 lakh (LIG) and Rs 9 lakh (MIG) are eligible. An individual loan applicant submits a self-certificate/affidavit as proof of income. The portal Instruction page says "a proof of income".',
        'an individual loan applicant will submit self-certificate/affidavit as proof of income',
        'Para 5.4.2',
        37,
      ),
      subsidyLimits: G(
        'Interest subsidy 4.0% a year on the first Rs 8 lakh of the loan, for a tenure up to 12 years; maximum loan Rs 25 lakh; maximum house value Rs 35 lakh; carpet area up to 120 sqm; maximum subsidy released Rs 1.80 lakh (maximum NPV Rs 1.50 lakh at 8.5% discount rate).',
        'A maximum release of interest subsidy of ₹1.80 lakh having maximum NPV of ₹1.50 lakh',
        'Paras 5.4.3 and 5.4.4 (table)',
        37,
      ),
      minTenure: F(
        'A loan of less than 12 years can still qualify but the tenure should be at least 5 years; subsidy shrinks if the loan is below Rs 8 lakh or the tenure below 12 years.',
        'the tenure of the loan should be at least 5 years to be eligible for taking the subsidy',
        'FAQ, "Can a beneficiary take loan for less than 12 years and still be eligible for taking the subsidy?"',
      ),
      instalments: G(
        'Subsidy is released in 5 yearly instalments into the loan account, only while the loan is active and more than 50% of principal is outstanding; the lender credits it upfront by reducing principal, so the EMI or tenure falls.',
        'The subsidy will be released in 5 yearly instalments through DBT in loan accounts of beneficiary',
        'Para 5.4.10',
        38,
      ),
      exclusions: G(
        'Exclusions: subsidy once per property (a buyer of a subsidised property cannot claim); co-borrowing family members count as one family for income; no fresh claim after a balance transfer if none was claimed; loan above Rs 25 lakh or property above Rs 35 lakh as assessed by the lender is ineligible; false income declaration brings legal proceedings.',
        'The subsidy under the scheme will be provided only once for a property.',
        'Para 5.4.5 (i)-(v)',
        37,
      ),
      howToApply: G(
        'Register demand on the Unified Web Portal; the application is then forwarded to the chosen lender (PLI). The FAQ states a beneficiary cannot apply directly through lenders and must use the portal. The lender uploads the claim within 30 days of loan disbursement.',
        'eligible beneficiaries will be required to register their demand through Unified web-portal',
        'Para 5.4.8 and flowchart para 5.4.19 (printed p. 26); FAQ, "Can a beneficiary apply for getting subsidy under ISS directly through Primary Lending Institutions (PLIs)?"',
        38,
      ),
      eligibilityParameters: F(
        'The portal checks: undertaking of no house elsewhere in India except the one being acquired; declaration of no benefit under any housing scheme in the last 20 years; income not above Rs 9 lakh; loan not above Rs 25 lakh; house value not above Rs 35 lakh; carpet area not above 120 sqm.',
        'Household income is not exceeding ₹9 lakh per annum',
        'FAQ, "How will I know if I am eligible for ISS?"',
      ),
      noFee: F(
        'Lenders will not take a processing charge for housing loans up to the eligible loan amount under the scheme (the FAQ gives both "eligible loan amount" and "8 lakh" in different answers).',
        'PLIs will not take any processing charge from the beneficiary for housing loans up to the eligible loan amount under the Scheme.',
        'FAQ, "Will processing fee be charged from beneficiaries while applying under ISS vertical?"',
      ),
      statusTracking: F(
        'Registration, due-diligence, claim approval and subsidy release status can be checked on the unified web portal or mobile application with the unique user code, Application ID or registered mobile number. The beneficiary is also sent an SMS when subsidy is credited.',
        'by using their unique user code/Application ID/registered mobile number',
        'FAQ, "Can I check my application status/subsidy release after applying for the benefit under the ISS vertical?"; guidelines para 5.4.9',
      ),
      blcLoanRestriction: F(
        'A BLC beneficiary may also take a bank loan but is then not eligible for ISS subsidy.',
        'they would not be eligible for subsidy under ISS vertical of the scheme',
        'FAQ, "Can beneficiaries under the BLC component avail of a loan for construction?"',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial ISS record.' }],
  },
];

/** Warning text shown wherever the guide is shown. */
export const FRAUD_WARNING =
  'Civic Help Setu does not collect Aadhaar numbers, OTPs, passwords, bank details or any fee, and cannot apply for you. Apply only on the official PMAY-U 2.0 portal (pmaymis.gov.in), at a Common Service Centre, or at your Urban Local Body. No agent can promise or sell a house or a place on a list.';

/**
 * @file issue2442PmayU2BlcData.js
 * @description Source-grounded records for the dedicated PMAY-U 2.0 Beneficiary Led Construction (BLC) guide (#2442).
 *
 * This is a complementary slice. The general BLC facts (EWS limit, 30-45 sqm, assistance table, 40:40:20 instalments, 12-18 months,
 * landless patta, ULB verification) are already in src/data/issue2441PmayU2OverviewData.js (record `pmay-u2-blc`), the BLC document
 * checklist is in issue2446PmayU2DocumentsData.js (`pmay-u2-docs-blc`), land title in issue2459PmayLandTitleData.js
 * (`pmay-u2-blc-land-title`) and appeals in issue2460PmayGrievanceData.js. None of that is repeated here; CROSS_REFERENCES points to it.
 * This file adds what those records do not hold: the sanction pipeline from ULB to CSMC, construction conditions, the milestone rules
 * for the second and third instalments, the Annexure-2A BLC self-undertaking clauses, and the step-by-step online application taken
 * from the portal's Beneficiary Application user manual.
 *
 * Every fact is { value, quote, locator, sourceUrl, publishedOn, publicationBasis, lastVerifiedOn }, read on 2026-12-07 from:
 *  - "Pradhan Mantri Awas Yojana - Urban 2.0 : Scheme Guidelines" (MoHUA, cover "September 2024"); printed page = PDF page - 14.
 *  - the PMAY-U 2.0 MIS FAQ page and "Instruction of PMAY-U 2.0" page (no date shown).
 *  - the portal's "User Manual - Application Entry" PDF (file BeneficairyApplication_for_SoP_27_12_24.pdf; no date printed in the text).
 * `publishedOn` is a month (YYYY-MM) when only the month is printed, or null when the source shows no date; it is never guessed.
 * Records are `pending_review`; no record shows an open application window.
 */

export const VERIFIED_ON = '2026-12-07';

const SOURCES = Object.freeze({
  guidelines: {
    url: 'https://pmaymis.gov.in/PMAYMIS2_2024/Operational-Guidelines-of-PMAY-U-2.pdf',
    publishedOn: '2024-09',
    basis: 'Cover page reads "September 2024"; no day is printed.',
  },
  faq: { url: 'https://pmaymis.gov.in/PMAYMIS2_2024/faq.html', publishedOn: null, basis: 'FAQ page shows no publication or update date.' },
  instruction: {
    url: 'https://pmaymis.gov.in/PMAYMIS2_2024/PMAY_SURVEY/EligiblityCheck.aspx',
    publishedOn: null,
    basis: 'Page "Instruction of PMAY-U 2.0" shows no publication or update date.',
  },
  manual: {
    url: 'https://pmaymis.gov.in/PMAYMIS2_2024/PDF/UserManual/BeneficairyApplication_for_SoP_27_12_24.pdf',
    publishedOn: null,
    basis: 'The manual text prints no date; the file name contains "27_12_24" but that is not treated as a printed publication date.',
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
/** Guideline fact; printed page = PDF page - 14. */
const G = (value, quote, para, pdfPage) => make(SOURCES.guidelines, value, quote, `${para}, printed p. ${pdfPage - 14} (PDF p. ${pdfPage})`);
const F = (value, quote, where) => make(SOURCES.faq, value, quote, where);
const M = (value, quote, where, pdfPage, extra) => make(SOURCES.manual, value, quote, `${where}, PDF p. ${pdfPage}`, extra);

const APPLICATION = Object.freeze({
  status: 'not_announced',
  opensOn: null,
  closesOn: null,
  noticeUrl: null,
  noticeDate: null,
  note:
    'The guidelines and the portal pages read give no application window, deadline or "applications open" notice for BLC, so none is shown as open. The portal has an "Apply for PMAY-U 2.0" link, which leads to its Instruction page; confirm availability on the portal or with the Urban Local Body.',
});

/** Where the already-merged records on main hold the rest of the BLC story. Not duplicated here. */
export const CROSS_REFERENCES = Object.freeze([
  { topic: 'Scheme-wide rules and general BLC facts (EWS, size, assistance table, 40:40:20, 12-18 months)', file: 'src/data/issue2441PmayU2OverviewData.js', recordIds: ['pmay-u2-scheme', 'pmay-u2-blc'] },
  { topic: 'BLC documents to keep ready (identity, address, income certificate, land, affidavit)', file: 'src/data/issue2446PmayU2DocumentsData.js', recordIds: ['pmay-u2-docs-blc'] },
  { topic: 'Land ownership and title rules for BLC', file: 'src/data/issue2459PmayLandTitleData.js', recordIds: ['pmay-u2-blc-land-title', 'pmay-u2-house-ownership-name'] },
  { topic: 'Rejection, correction, appeal and grievance routes', file: 'src/data/issue2460PmayGrievanceData.js', recordIds: [] },
  { topic: 'Scam warnings for fake scheme offers', file: 'src/data/issue2464FakeSchemeScamData.js', recordIds: [] },
]);

export const PMAY_U2_BLC_RECORDS = [
  {
    id: 'pmay-u2-blc-pipeline',
    name: 'BLC sanction pipeline: from ULB verification to central sanction',
    kind: 'process',
    vertical: 'BLC',
    administeringBody: 'Urban Local Body / implementing agency, State SLAC and SLSMC, and MoHUA CSMC',
    academicYear: null,
    sourceUrl: SOURCES.guidelines.url,
    publishedOn: '2024-09',
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    incomeBands: ['EWS'],
    benefitType: 'Government grant paid in instalments by direct benefit transfer for building a new house (not a loan).',
    application: APPLICATION,
    facts: {
      whoMayApproach: G(
        'Families living in tenable slums, and families outside slums or in the peripheral areas of the ULB, can approach the ULB or implementing agency, or register the demand on the Unified Web Portal.',
        'Such beneficiaries may include families residing either in tenable slums or outside the slums/peripheral areas of the ULB.',
        'Para 5.1.5',
        20,
      ),
      cscRoute: F(
        'The FAQ says applications reach the ULB from the citizen, the ULB or a CSC through the unified web portal, so a Common Service Centre is a route for BLC.',
        'On receipt of applications from citizen/ULB/CSC via unified web portal',
        'FAQ, question "What is the process for approval of houses under BLC vertical?"',
      ),
      layoutPlanExemption: G(
        'A layout plan is not insisted upon where the State/UT has exempted construction with deemed approval or a pre-approved building plan. Whether your State has such an exemption is a local rule: ask the ULB.',
        'deemed approval or pre-approved building plan',
        'Para 5.1.6',
        21,
      ),
      fundsCapacityCheck: G(
        'When approving BLC projects the ULB and State must ensure the beneficiary has, or can mobilise, the funds to construct the planned house. The beneficiary pays the cost above the assistance.',
        'required funds or capacity to mobilise funds for constructing the planned house is available with the beneficiary',
        'Para 5.1.8',
        21,
      ),
      cityProposal: G(
        'The ULB prepares a city-wide proposal of verified beneficiaries; the State committee SLAC appraises it and the SLSMC approves it before it goes to the Centre.',
        'should be appraised by SLAC and approved by the SLSMC at State/UT level',
        'Para 5.1.8',
        21,
      ),
      landTitleToCsmc: G(
        'The State sends the proposal to the Centre\'s CSMC with the verified beneficiary list and the valid land titles, with model drawings, design, layout, estimate and implementation method.',
        'along with the valid land titles for approval of CSMC at MoHUA',
        'Para 5.1.9',
        21,
      ),
      proposalCycle: G(
        'Each city sends BLC proposals or lists to the CSMC once in every 3 or 6 months. A family therefore waits for the next proposal cycle; no date is promised to an individual.',
        'once in every 3/6 months for sanctioning of Central Assistance',
        'Para 5.1.10',
        21,
      ),
      aadhaarBeforeSanction: G(
        'Eligible beneficiaries must be attached with Aadhaar authentication in the MIS before the CSMC sanctions the project; 100% entry of Aadhaar-seeded beneficiaries is required. Aadhaar is entered only on the official portal or ULB system.',
        'mandatorily required to attach the eligible beneficiaries with Aadhaar authentication in MIS prior to sanction of the project from CSMC',
        'Paras 5.1.10 and 9.7.1',
        21,
      ),
      ulbRole: F(
        'The ULB identifies and verifies eligible beneficiaries, submits lists to the SLSMC and CSMC, monitors timely completion, and disburses funds on construction milestones.',
        'The ULB is responsible for identifying/verifying eligible beneficiaries, preparing and submitting list of eligible beneficiaries for approval in SLSMC and CSMC.',
        'FAQ, question "What is the role of ULB in implementing the BLC vertical?"',
      ),
      flowchart: G(
        'The guideline flowchart for BLC: beneficiary (slum or non-slum) -> ULB verification (EWS, land ownership, no pucca house) -> ULB project or list -> SLAC/SLSMC appraisal -> CSMC approval -> release of Central Assistance with the mandatory State share.',
        'Verification of eligible beneficiaries by ULB',
        'Para 5.1.18 flowchart',
        23,
      ),
      tenableSlum: G(
        'A tenable slum that needs pucca houses can be proposed by the State under BLC with its list of eligible beneficiaries; the slum\'s infrastructure gap is met from State/UT/ULB funds and the slum must be delisted after upgradation.',
        'In case a tenable slum in any ULB has a requirement of pucca house',
        'Para 5.1.14',
        22,
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial BLC pipeline record.' }],
  },
  {
    id: 'pmay-u2-blc-construction',
    name: 'BLC construction conditions and who pays what, beyond the assistance table',
    kind: 'process',
    vertical: 'BLC',
    administeringBody: 'Urban Local Body / implementing agency with the State/UT',
    academicYear: null,
    sourceUrl: SOURCES.guidelines.url,
    publishedOn: '2024-09',
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    incomeBands: ['EWS'],
    benefitType: 'Government grant in instalments; the remaining cost is borne by the beneficiary.',
    application: APPLICATION,
    facts: {
      smallPlot: G(
        'If the plot is smaller than 30 sqm, a beneficiary or several beneficiaries may build a multi-storeyed house of at least 30 sqm, subject to SLSMC approval.',
        'a beneficiary/multiple beneficiaries can construct multi-storeyed house of minimum 30 sqm house',
        'Para 5.1.11',
        21,
      ),
      safetyStandards: G(
        'Houses must meet National Building Code and BIS standards and be designed for structural safety against earthquake, flood, cyclone and landslides.',
        'structural safety against earthquake, flood, cyclone, landslides etc. conforming to the NBC norms',
        'Para 5.1.11',
        21,
      ),
      innovativeMaterials: F(
        'States/UTs are advised to make beneficiaries aware of innovative construction materials and techniques that improve thermal comfort, energy efficiency and disaster resilience. This is advice to States, not a condition for the family.',
        'States/UTs are advised to create awareness among the beneficiaries on the use of innovative construction materials and techniques',
        'FAQ, question "Can innovative construction materials and techniques also be used in construction of BLC houses?"',
      ),
      firstInstalmentFromState: G(
        'A State/UT may release the first instalment to beneficiaries approved by SLSMC/CSMC from its own share without waiting for central money, so that work can start. This is an option, not a guarantee.',
        'may release the first instalment of financial assistance to eligible beneficiaries approved by SLSMC/CSMC from their own share',
        'Para 5.1.12',
        21,
      ),
      stateShareForm: G(
        'The State/UT share must be money: labour or materials supplied do not count as State share. Above the minimum share, States may add extra assistance or construction materials; no State top-up amount is stated in the guidelines.',
        'contribution in the form of labour, materials etc. shall not be considered as part of States/UT share',
        'Para 5.1.13',
        22,
      ),
      loanAllowed: F(
        'A BLC beneficiary may also take a bank or housing finance company loan in addition to the central assistance. Under BLC this loan is a separate arrangement and does not bring the ISS interest subsidy.',
        'in addition to the central assistance provided under the BLC component',
        'FAQ, question "Can beneficiaries under the BLC component avail of a loan for construction?"',
      ),
      monitoring: F(
        'Progress is monitored through monthly financial and physical reports from ULBs and agencies, State inspections and SLSMC reviews, and through geo-tagging at construction stages.',
        'Monthly Financial and physical progress reports as submitted by ULBs/implementing agencies/SLNAs',
        'FAQ, question "How is the progress of BLC projects monitored?"',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial BLC construction record.' }],
  },
  {
    id: 'pmay-u2-blc-milestones',
    name: 'BLC instalment milestones: what triggers each release (no fixed payment date)',
    kind: 'process',
    vertical: 'BLC',
    administeringBody: 'Urban Local Body, State/UT (SNA-SPARSH) and MoHUA',
    academicYear: null,
    sourceUrl: SOURCES.guidelines.url,
    publishedOn: '2024-09',
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    incomeBands: ['EWS'],
    benefitType: 'Central grant in three instalments (40:40:20) by DBT, linked to geo-tagged construction progress.',
    application: APPLICATION,
    facts: {
      firstInstalment: G(
        'The first 40% of Central Assistance is released for sanctioned beneficiaries after CSMC approval, through SNA-SPARSH or the applicable PFMS route.',
        'for sanctioned beneficiaries after approval of CSMC',
        'Para 9.7.2',
        44,
      ),
      secondInstalment: G(
        'The second 40% is released to beneficiaries whose house is geo-tagged at the lintel stage.',
        'The second instalment of 40% for BLC houses shall be released to',
        'Para 9.7.3',
        45,
      ),
      thirdInstalment: G(
        'The third and final 20% is released based on geo-tagging of the completed stage of the house.',
        'released based on the Geo-tagging of Completed stage of the houses',
        'Para 9.7.4',
        45,
      ),
      perHouseRelease: G(
        'The second and third instalments go to each beneficiary on that house\'s own geo-tagged progress, without linkage to the progress of the entire project. A slow neighbour does not hold up your release.',
        'without any linkage to progress of the entire project',
        'Para 9.7.8',
        45,
      ),
      guidelineExample: G(
        'Guideline example: in a 100-beneficiary project where 75 houses reach lintel level, the second instalment is released for those 75, subject to other compliances; likewise only completed houses get the third.',
        'the 2nd instalment shall be released for only such 75 beneficiaries subject to other compliances',
        'Para 9.7.8 example',
        45,
      ),
      stateCompliance: G(
        'For each second and third release the State/UT must submit compliance such as a utilisation certificate for at least 75% of funds released. These are conditions on the State, which is why this guide promises no payment date.',
        'Utilisation Certificate of at least 75% of fund released by Centre',
        'Para 9.7.5',
        45,
      ),
      qualityAndAudit: G(
        'At 50% of a project\'s Central Assistance the State must submit action-taken reports on third-party quality monitoring; at 90%, also a Social Audit Report.',
        'ATRs on the recommendations by Third Party Quality Monitoring Agencies',
        'Paras 9.7.6-9.7.7',
        45,
      ),
      fiveGeoTagStages: F(
        'Geo-tagging is done in five construction stages; a State may increase the number of stages. The stage names are not listed in the FAQ.',
        'The Geo-tagging of houses will be done in five construction stages.',
        'FAQ, question "How many construction stages of a house is required to be captured in geo-tagging?"',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial BLC milestone record.' }],
  },
  {
    id: 'pmay-u2-blc-declaration',
    name: 'BLC Self-Undertaking (Annexure-2A): what the applicant declares',
    kind: 'declaration',
    vertical: 'BLC',
    administeringBody: 'MoHUA (prescribed format); verified by the Urban Local Body',
    academicYear: null,
    sourceUrl: SOURCES.guidelines.url,
    publishedOn: '2024-09',
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    incomeBands: ['EWS'],
    application: APPLICATION,
    facts: {
      formFields: G(
        'The prescribed form asks for the applicant\'s name, parent or spouse name, date of birth, address, mobile number and Aadhaar number. Fill these only on the official form or portal; Civic Help Setu never collects them.',
        'Self-Undertaking by Beneficiary under BLC',
        'Annexure-2A heading',
        69,
      ),
      noPucca: G(
        'Declaration 1: no pucca house in the applicant\'s or any family member\'s name anywhere in India.',
        'That there is no pucca house in my name or any family member name in any part of India.',
        'Annexure-2A, clause 1',
        69,
      ),
      ewsIncome: G(
        'Declaration 2: belongs to the EWS category, annual household income from all sources up to Rs 3,00,000.',
        'That I belong to EWS category, as my annual household income from all sources is up to',
        'Annexure-2A, clause 2',
        69,
      ),
      landOwner: G(
        'Declaration 3: the applicant owns the land with valid documents where construction is proposed.',
        'That I am the owner of the land/property with valid documents where the construction is',
        'Annexure-2A, clause 3',
        69,
      ),
      landDisputeFree: G(
        'Declaration 3 (continued): the land is free from all legal disputes and suitable for building under the scheme.',
        'The said land is free from all legal disputes',
        'Annexure-2A, clause 3',
        69,
      ),
      noOtherBenefit: G(
        'Declaration 4: neither the applicant nor any family member has had a benefit under any other Central or State housing scheme in the last 20 years.',
        'have not availed benefits under any other housing Scheme of the Government of India or State Government in last 20 years',
        'Annexure-2A, clause 4',
        69,
      ),
      ownShareIn12Months: G(
        'Declaration 5: the applicant will put in their own share of money within 12 months from receipt of the first instalment.',
        'within stipulated time period i.e. Twelve (12) Months from the date of receipt of first instalment',
        'Annexure-2A, clause 5',
        69,
      ),
      residentialOnly: G(
        'Declaration 6: the house will be used only for residential purposes.',
        'shall use the house constructed under PMAY-U 2.0 Scheme only for residential purpose',
        'Annexure-2A, clause 6',
        69,
      ),
      noOtherVertical: G(
        'Declaration 8: the applicant has not applied for or taken benefit under any other vertical of PMAY-U 2.0.',
        'That I have not applied/availed benefit under any other vertical of PMAY-U 2.0',
        'Annexure-2A, clause 8',
        69,
      ),
      falseInformation: G(
        'False or non-compliant declarations lead to legal consequences including disqualification and recovery of benefits already received.',
        'will lead to legal consequences, including but not limited to, disqualification from the Scheme and recovery of any benefits',
        'Annexure-2A, closing declaration',
        69,
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial Annexure-2A declaration record.' }],
  },
  {
    id: 'pmay-u2-blc-online-application',
    name: 'BLC online application on the PMAY-U 2.0 portal: step by step',
    kind: 'process',
    vertical: 'BLC',
    administeringBody: 'MoHUA (PMAY-U 2.0 MIS portal); verified by the Urban Local Body',
    academicYear: null,
    sourceUrl: SOURCES.manual.url,
    publishedOn: null,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    incomeBands: ['EWS'],
    application: APPLICATION,
    facts: {
      routes: M(
        'A beneficiary may apply through the Unified Web Portal, a Common Service Centre (CSC), or by visiting the Urban Local Body they live under.',
        'Common Service Centre (CSC)',
        'User manual, "Things To Know" item 1',
        4,
      ),
      step1Apply: M(
        'Step 1: on the portal click the "Apply for PMAY-U 2.0" tab; it opens the Instruction page.',
        'To register, the user can click on the 3rd button',
        'User manual, "Applying for PMAY-U 2.0", Step 1',
        16,
      ),
      step2ChooseVertical: M(
        'Step 2-3: read the Instruction page, choose one vertical, keep documents ready and click Proceed. Once a vertical is selected it cannot be changed later (see the 2441 record).',
        'The User is required to read and understand the instructions',
        'User manual, Steps 2-3',
        17,
      ),
      step4EligibilityCheck: M(
        'Step 4: the portal\'s own check says the user is not eligible if household income is above Rs 9,00,000, a pucca house is owned anywhere in India, or a housing benefit was taken from the Centre or a State in the past 20 years. BLC\'s own limit is EWS (up to Rs 3 lakh), checked later by the ULB.',
        'Annual Household Income is above ₹9,00,000',
        'User manual, Step 4',
        19,
      ),
      step5AadhaarAuth: M(
        'Step 5: the portal asks for consent to Aadhaar authentication, the Aadhaar number and name as on the card, and an OTP sent to the Aadhaar-linked mobile. Enter these only on the official portal, never on Civic Help Setu or any other site. One Aadhaar number can fill only one form.',
        'A single Aadhar number can be used to fill only one form.',
        'User manual, Step 5 note',
        20,
      ),
      step6Form: M(
        'Step 6: the survey form has sections for personal details, family members, household details, addresses and bank details. For a married female, the husband\'s Aadhaar details are mandatory.',
        'In case of Married Female, Husband’s Aadhar details are mandatory.',
        'User manual, Step 6 (BLC form)',
        21,
      ),
      specialFocus: M(
        'People in special focus groups (PM SVANidhi, PM Vishwakarma artisans, Anganwadi workers, building and construction workers, slum or chawl residents) tick a checkbox and give ID details where asked; they get priority.',
        'need to specify by clicking on checkbox and giving ID details where required',
        'User manual, Step 6 (v)',
        22,
      ),
      minorityCertificate: M(
        'A minority applicant from SC/ST/OBC uploads a caste certificate.',
        'the applicant needs to upload their caste certificate',
        'User manual, Step 6 (v)',
        22,
      ),
      incomeUpload: M(
        'Household details need an income certificate uploaded as a PDF under 200 kb, plus years of stay in the town and the type of existing house and roof.',
        'Income certificate (pdf file less than 200 kb)',
        'User manual, Step 6 (vii)',
        23,
        { caveat: 'The newer MoHUA AHP SOP (April 2026) gives 100 kb for the income certificate upload on the AHP form; this undated manual gives 200 kb. The size the portal shows on screen decides.' },
      ),
      landUpload: M(
        'For BLC the land document for the construction site must be uploaded as a PDF under 5 MB.',
        'it is mandatory to upload the Land document for the construction site (pdf file less than 5 MB)',
        'User manual, Step 6 (viii) note',
        23,
      ),
      bankDetails: M(
        'The portal asks for the active bank account number and IFSC code to generate the bank details. Enter them only on the official portal.',
        'Users must enter their active bank account number and IFSC code to generate Bank details.',
        'User manual, Step 6 (ix)',
        24,
      ),
      finalSave: M(
        'After Final Save no modification is possible; the system gives an Application ID and an acknowledgment that the application was forwarded to the ULB for verification. Check every entry before Final Save.',
        'will not be able make any modifications',
        'User manual, "Submitting the Survey Form"',
        25,
      ),
      withdraw: M(
        'Applicant Login uses the Aadhaar number, name and an OTP; a submitted application can be withdrawn with the red Withdraw button under Action.',
        'Click on red Withdraw button under the Action',
        'User manual, "Applicant Login"',
        37,
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial online-application record from the portal user manual.' }],
  },
];

/**
 * Ordered BLC journey. Each step names the facts it rests on as [recordId, field]; the service resolves them and withholds a step
 * whose facts are stale or unsourced.
 */
export const BLC_JOURNEY = [
  { order: 1, id: 'read-instructions', title: 'Read the Instruction page and choose BLC only if it fits (vertical cannot be changed later)', where: 'official portal', refs: [['pmay-u2-blc-online-application', 'step1Apply'], ['pmay-u2-blc-online-application', 'step2ChooseVertical']] },
  { order: 2, id: 'read-declaration', title: 'Read the Annexure-2A self-undertaking before applying', where: 'official form', refs: [['pmay-u2-blc-declaration', 'noPucca'], ['pmay-u2-blc-declaration', 'ewsIncome'], ['pmay-u2-blc-declaration', 'landOwner'], ['pmay-u2-blc-declaration', 'noOtherBenefit'], ['pmay-u2-blc-declaration', 'ownShareIn12Months']] },
  { order: 3, id: 'choose-route', title: 'Choose a route: portal, Common Service Centre or the ULB office', where: 'portal / CSC / ULB', refs: [['pmay-u2-blc-online-application', 'routes'], ['pmay-u2-blc-pipeline', 'cscRoute'], ['pmay-u2-blc-pipeline', 'whoMayApproach']] },
  { order: 4, id: 'eligibility-and-aadhaar', title: 'Portal eligibility check and Aadhaar authentication (on the official portal only)', where: 'official portal', refs: [['pmay-u2-blc-online-application', 'step4EligibilityCheck'], ['pmay-u2-blc-online-application', 'step5AadhaarAuth']] },
  { order: 5, id: 'fill-form', title: 'Fill the survey form and upload income and land documents', where: 'official portal', refs: [['pmay-u2-blc-online-application', 'step6Form'], ['pmay-u2-blc-online-application', 'incomeUpload'], ['pmay-u2-blc-online-application', 'landUpload'], ['pmay-u2-blc-online-application', 'bankDetails']] },
  { order: 6, id: 'final-save', title: 'Check everything, Final Save, note the Application ID', where: 'official portal', refs: [['pmay-u2-blc-online-application', 'finalSave'], ['pmay-u2-blc-online-application', 'withdraw']] },
  { order: 7, id: 'ulb-verification', title: 'ULB verification, city proposal and State approval', where: 'ULB / State', refs: [['pmay-u2-blc-pipeline', 'ulbRole'], ['pmay-u2-blc-pipeline', 'fundsCapacityCheck'], ['pmay-u2-blc-pipeline', 'cityProposal']] },
  { order: 8, id: 'central-sanction', title: 'Central sanction in a 3 or 6 monthly cycle', where: 'MoHUA CSMC', refs: [['pmay-u2-blc-pipeline', 'landTitleToCsmc'], ['pmay-u2-blc-pipeline', 'proposalCycle'], ['pmay-u2-blc-pipeline', 'aadhaarBeforeSanction']] },
  { order: 9, id: 'build', title: 'Build to the standards, put in your own share, geo-tag stages', where: 'your site / official app', refs: [['pmay-u2-blc-construction', 'safetyStandards'], ['pmay-u2-blc-construction', 'stateShareForm'], ['pmay-u2-blc-milestones', 'fiveGeoTagStages']] },
  { order: 10, id: 'instalments', title: 'Instalments follow geo-tagged progress, house by house', where: 'ULB / DBT', refs: [['pmay-u2-blc-milestones', 'firstInstalment'], ['pmay-u2-blc-milestones', 'secondInstalment'], ['pmay-u2-blc-milestones', 'thirdInstalment'], ['pmay-u2-blc-milestones', 'perHouseRelease']] },
];

/**
 * BLC declaration checks used by the non-binding readiness list. Each maps one Annexure-2A clause to the answer that conflicts with it.
 */
export const READINESS_ITEMS = [
  { key: 'noPuccaAnywhere', ask: 'Does no family member own a pucca house anywhere in India?', clause: ['pmay-u2-blc-declaration', 'noPucca'] },
  { key: 'incomeUpTo3Lakh', ask: 'Is the annual household income from all sources up to Rs 3 lakh?', clause: ['pmay-u2-blc-declaration', 'ewsIncome'] },
  { key: 'ownsLandWithDocuments', ask: 'Do you own the land where the house will be built, with valid documents?', clause: ['pmay-u2-blc-declaration', 'landOwner'] },
  { key: 'landFreeOfDisputes', ask: 'Is that land free of legal disputes?', clause: ['pmay-u2-blc-declaration', 'landDisputeFree'] },
  { key: 'noHousingBenefit20Years', ask: 'Has no family member had a Central or State housing benefit in the last 20 years?', clause: ['pmay-u2-blc-declaration', 'noOtherBenefit'] },
  { key: 'canFundOwnShare', ask: 'Can you put in your own share of the cost within 12 months of the first instalment?', clause: ['pmay-u2-blc-declaration', 'ownShareIn12Months'] },
];

/** Warning text shown wherever the guide is shown. */
export const FRAUD_WARNING =
  'Civic Help Setu does not collect Aadhaar numbers, OTPs, passwords, bank details or any fee, and cannot apply for you. Apply only on the official PMAY-U 2.0 portal (pmaymis.gov.in), at a Common Service Centre, or at your Urban Local Body. No agent can promise or sell a house or a place on a list, and no payment date is guaranteed.';

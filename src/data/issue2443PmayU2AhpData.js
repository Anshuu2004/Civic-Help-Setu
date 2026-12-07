/**
 * @file issue2443PmayU2AhpData.js
 * @description Source-grounded records for the PMAY-U 2.0 Affordable Housing in Partnership (AHP) project discovery and allotment guide (#2443).
 *
 * Complementary slice. The AHP vertical's general rules (EWS limit, assistance table, Redeemable Housing Voucher, 25% EWS / 100 houses,
 * RERA, 24-36 months, allotment preference for disabled and senior citizens, public routes) are already in
 * src/data/issue2441PmayU2OverviewData.js (record `pmay-u2-ahp`), documents in issue2446PmayU2DocumentsData.js (`pmay-u2-docs-ahp`),
 * land title in issue2459PmayLandTitleData.js and appeals in issue2460PmayGrievanceData.js. None of that is repeated; CROSS_REFERENCES
 * points to it. This file adds what those records do not hold, mainly from the MoHUA "AHP Standard Operating Procedure" (April 2026),
 * which is newer than the September 2024 Scheme Guidelines: how projects appear on the portal, how a family applies for a project,
 * booking money, the difference between registering for a project and allotment, project-level payment triggers and what is not stated.
 *
 * Every fact is { value, quote, locator, sourceUrl, publishedOn, publicationBasis, lastVerifiedOn }, read on 2026-12-07 from:
 *  - "PMAY-U 2.0 Affordable Housing in Partnership: Standard Operating Procedure", cover "April 2026" (hosted on pmaymis.gov.in).
 *    The PDF has a ligature font; its text was extracted with PyMuPDF and the ligature glyphs mapped back to "ti", "ft", "tt" and "ff"
 *    before every quote was checked. Printed page = PDF page - 10 for the body.
 *  - "Pradhan Mantri Awas Yojana - Urban 2.0 : Scheme Guidelines" (MoHUA, cover "September 2024"); printed page = PDF page - 14.
 *  - the PMAY-U 2.0 MIS FAQ page (no date shown).
 * Where the SOP and the guidelines read differently, the fact carries a `caveat`; the guidelines prevail (SOP disclaimer 4).
 * Records are `pending_review`; no record shows an open application window or any project as open for registration.
 */

export const VERIFIED_ON = '2026-12-07';

const SOURCES = Object.freeze({
  sop: {
    url: 'https://pmaymis.gov.in/PMAYMIS2_2024/PDF/AHP-SOP.pdf',
    publishedOn: '2026-04',
    basis: 'Cover page reads "April 2026"; no day is printed.',
  },
  guidelines: {
    url: 'https://pmaymis.gov.in/PMAYMIS2_2024/Operational-Guidelines-of-PMAY-U-2.pdf',
    publishedOn: '2024-09',
    basis: 'Cover page reads "September 2024"; no day is printed.',
  },
  faq: { url: 'https://pmaymis.gov.in/PMAYMIS2_2024/faq.html', publishedOn: null, basis: 'FAQ page shows no publication or update date.' },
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
/** SOP fact; printed page = PDF page - 10. */
const A = (value, quote, where, pdfPage, extra) => make(SOURCES.sop, value, quote, `${where}, printed p. ${pdfPage - 10} (PDF p. ${pdfPage})`, extra);
/** Guideline fact; printed page = PDF page - 14. */
const G = (value, quote, para, pdfPage, extra) => make(SOURCES.guidelines, value, quote, `${para}, printed p. ${pdfPage - 14} (PDF p. ${pdfPage})`, extra);
const F = (value, quote, where, extra) => make(SOURCES.faq, value, quote, where, extra);

const APPLICATION = Object.freeze({
  status: 'not_announced',
  opensOn: null,
  closesOn: null,
  noticeUrl: null,
  noticeDate: null,
  note:
    'AHP registration is project by project. The SOP says projects are listed on the Unified Web Portal after ULB verification, and beneficiaries apply for a listed project there. No source read names any project or gives a registration window, so nothing is shown as open. A registration link may be shown only with a dated project-level official notice (see projectListingGate).',
});

/** Where the already-merged records on main hold the rest of the AHP story. Not duplicated here. */
export const CROSS_REFERENCES = Object.freeze([
  { topic: 'AHP rules, assistance table, RHV, 25% EWS and 100 houses, RERA, allotment preference', file: 'src/data/issue2441PmayU2OverviewData.js', recordIds: ['pmay-u2-scheme', 'pmay-u2-ahp'] },
  { topic: 'AHP documents to keep ready', file: 'src/data/issue2446PmayU2DocumentsData.js', recordIds: ['pmay-u2-docs-ahp'] },
  { topic: 'Land title for public and private AHP projects', file: 'src/data/issue2459PmayLandTitleData.js', recordIds: ['pmay-u2-ahp-public-land-title', 'pmay-u2-ahp-private-land-title'] },
  { topic: 'Appeals and grievances', file: 'src/data/issue2460PmayGrievanceData.js', recordIds: [] },
  { topic: 'Scam warnings for fake scheme offers', file: 'src/data/issue2464FakeSchemeScamData.js', recordIds: [] },
]);

export const PMAY_U2_AHP_RECORDS = [
  {
    id: 'pmay-u2-ahp-discovery',
    name: 'AHP project discovery: how projects appear on the portal and what to verify',
    kind: 'process',
    vertical: 'AHP',
    administeringBody: 'Urban Local Body / implementing agency, State SLSMC and MoHUA CSMC',
    academicYear: null,
    sourceUrl: SOURCES.sop.url,
    publishedOn: '2026-04',
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    incomeBands: ['EWS'],
    benefitType: 'Government subsidy toward buying a house in an AHP project; paid to the agency or as a Redeemable Housing Voucher, not as cash to the family.',
    application: APPLICATION,
    facts: {
      portalListing: A(
        'ULBs and implementing agencies must disclose prospective and approved AHP projects on the Unified Web Portal, including project name and location, the implementing agency or developer, and the number of dwelling units.',
        'the project name and location, details of the implementing agency/developer, total number of dwelling units',
        'SOP section 3',
        17,
      ),
      shownDetails: A(
        'The portal listing is meant to show unit breakup by category, carpet area and unit cost, indicative sale price, central and State assistance, and phasing and expected completion timelines. Which of these a given project actually shows is not verified here.',
        'indicative sale price to beneficiaries, applicable central and state assistance',
        'SOP section 3',
        17,
      ),
      approvalStatus: A(
        'The portal is also meant to reflect each project\'s approval status and stage of implementation, kept accurate and updated by the ULB and agency.',
        'the Unified Web Portal shall also reflect the approval status of the project, stages of implementation etc.',
        'SOP section 3',
        17,
      ),
      agencyDocuments: A(
        'Agencies register a project after submitting for public view: the DPR, site images and agency profile, proof of land ownership or development rights (clear and encumbrance-free), layout plan and unit configuration, financial model, compliance with PMAY-U 2.0 norms, RERA details and the construction timeline.',
        'Proof of land ownership or development rights (clear & encumbrance-free)',
        'SOP section 3(i)',
        17,
      ),
      ulbVerifiesProject: A(
        'The ULB checks the project details and credentials; only after satisfactory verification is a project made visible on the portal for beneficiaries.',
        'the project shall be approved for public disclosure and made visible on the Unified Web Portal',
        'SOP section 3(ii)',
        18,
      ),
      compareProjects: A(
        'Eligible beneficiaries can view, compare and select projects in their city by location, affordability, unit configuration and eligibility criteria.',
        'view, compare and select suitable Affordable Housing in Partnership (AHP) projects within their respective cities',
        'SOP section 3(ii)',
        18,
      ),
      publicProjectsPpr: A(
        'For public-agency projects (Model-1), a Preliminary Project Report is prepared and publicised on the portal; beneficiaries may then choose a preferred project and apply through the portal.',
        'prospective beneficiaries may be able to choose preferred AHP project and apply through the UWP',
        'SOP para 2.3(i)(c)',
        11,
      ),
      privateCompliancesFirst: A(
        'For private projects, clearances, compliances and RERA registration are obtained before the Preliminary Project Report is uploaded; for public projects they are obtained at final State approval.',
        'RERA registration is to be obtained at the start of the process',
        'SOP section 5.1(xi)(b)',
        32,
      ),
      interestSignal: A(
        'Interest shown by prospective beneficiaries on a publicised project is used to judge its feasibility. Showing interest is not an allotment.',
        'The interest shown by prospective beneficiaries on project publicised on UWP will indicate the feasibility of such projects.',
        'SOP section 5.1(xiii)(b)',
        33,
      ),
      whitelistedMeaning: F(
        'A "whitelisted project" is an EWS-only or mixed housing project that meets the scheme criteria and is approved by the State committee and the Centre\'s CSMC; developers apply to the ULB for it.',
        'refers to a housing project exclusively for EWS or combination of EWS/LIG/ MIG houses',
        'FAQ, question "What is whitelisting of Projects?"',
      ),
      rera: A(
        'The SOP requires RERA registration for every AHP project and says a change of project proponent or construction agency is not permitted. Check the registration on your State RERA website; the registration number is not on this guide.',
        'Under AHP vertical, change of project proponent/construction agency is not permissible.',
        'SOP section 5.1(xii)(c)',
        32,
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial AHP discovery record from the AHP SOP (April 2026) and the FAQ.' }],
  },
  {
    id: 'pmay-u2-ahp-application',
    name: 'AHP application for a project on the portal, and what it does not give you',
    kind: 'process',
    vertical: 'AHP',
    administeringBody: 'MoHUA (PMAY-U 2.0 portal); verified by the Urban Local Body',
    academicYear: null,
    sourceUrl: SOURCES.sop.url,
    publishedOn: '2026-04',
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    incomeBands: ['EWS'],
    application: APPLICATION,
    facts: {
      routes: A(
        'A beneficiary may apply through the Unified Web Portal, a Common Service Centre (CSC), or by visiting the Urban Local Body they live under.',
        'Common Service Centre (CSC) or by visiting the concerned Urban Local Bodies/Municipalities',
        'SOP section 4, "Things To Know" item 1',
        20,
      ),
      stepsOverview: A(
        'Flow: visit the portal, click Apply for PMAY-U 2.0, read the instructions and documents required, authenticate with Aadhaar, tick the AHP vertical, do the Eligibility Check, fill the AHP form, Final Submit, then download the application receipt.',
        'Download Application Receipt (PDF)',
        'SOP section 4(ii), flowchart',
        21,
      ),
      documentsToKeepReady: A(
        'Before proceeding keep ready the Aadhaar details of the beneficiary and family, bank account details, income proof and other relevant documents. These are entered only on the official portal.',
        'Aadhaar card (details of the beneficiary and the family), bank account details, income proof',
        'SOP section 4, Step 3',
        23,
      ),
      chooseAhp: A(
        'The applicant must tick the AHP vertical in the menu before the Eligibility Check; one vertical only (see the 2441 record).',
        'The beneficiary willing to apply for AHP vertical shall tick mark the AHP vertical in the menu.',
        'SOP section 4, Step 4',
        24,
      ),
      aadhaarOtp: A(
        'After the eligibility check the portal asks for consent to Aadhaar authentication, the Aadhaar number and name as on the card, and an OTP sent to the Aadhaar-linked mobile. Enter these only on the official portal, never on Civic Help Setu or any other site. One Aadhaar number can fill only one form.',
        'An OTP will be generated on the mobile number registered with the Aadhaar card.',
        'SOP section 4, Step 5',
        24,
      ),
      formSections: A(
        'The AHP form has sections for personal details, family members, existing house and income, address, AHP project and bank details.',
        'Personal Details, Family Member Details, Exiting House & Income, Address, AHP Project, Bank Details',
        'SOP section 4(ii), flowchart',
        21,
      ),
      incomeUpload: A(
        'The income certificate is uploaded as a PDF under 100 kb. The older portal manual for the BLC form (#2442 record) says 200 kb; follow the size the portal shows.',
        'Upload Income certificate (pdf file less than 100 kb)',
        'SOP section 4, Step 6(iii)',
        26,
        { caveat: 'The BLC user manual (undated) gives 200 kb for the income certificate; the AHP SOP (April 2026) gives 100 kb. The portal\'s on-screen limit decides.' },
      ),
      projectOptional: A(
        'Entering AHP project details in the form is optional: applicants may enter the project if they have identified one.',
        'Applicants may also enter AHP project details if identified.',
        'SOP section 4, Step 6(iv)',
        27,
      ),
      finalSave: A(
        'After the self-undertaking and declaration are ticked, Final Save generates an Application ID and an acknowledgment that the application was forwarded to the ULB for verification and processing.',
        'after which the system will generate an Application ID and an acknowledgment',
        'SOP section 4, Step 6(v)',
        28,
      ),
      noRight: A(
        'Mere submission of an application for an AHP project creates no right or claim to benefit; approval and release depend on due diligence, verification and compliance with the guidelines.',
        'Mere submission of an application on the UWP for an AHP project shall not create any right or claim for benefits under the scheme.',
        'SOP section 4, Disclaimer 1',
        20,
      ),
      priorAllotment: A(
        'A beneficiary or family member already allotted a house under any Central or State housing scheme in urban areas is not eligible for AHP.',
        'shall not be eligible for benefits under this AHP project of PMAY-U',
        'SOP section 4, Disclaimer 2',
        20,
      ),
      duplicateOrIneligible: A(
        'If a beneficiary is found to be a duplicate applicant or otherwise ineligible, the Government of India is not responsible for reimbursing any amount the developer already collected or was paid in advance. Be cautious about paying beyond the official booking amount before eligibility is verified.',
        'shall not be responsible for reimbursement of any amount already collected or paid in advance by the developer',
        'SOP section 4, Disclaimer 3',
        20,
      ),
      guidelinesPrevail: A(
        'If the SOP and the Scheme Guidelines differ, the Scheme Guidelines prevail.',
        'In case of any contravention in the SoP',
        'SOP section 4, Disclaimer 4',
        20,
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial AHP application record from the AHP SOP (April 2026).' }],
  },
  {
    id: 'pmay-u2-ahp-booking-allotment',
    name: 'AHP booking money, payment plan, allotment and handover',
    kind: 'process',
    vertical: 'AHP',
    administeringBody: 'Developers / implementing agencies, ULB, State SLSMC',
    academicYear: null,
    sourceUrl: SOURCES.sop.url,
    publishedOn: '2026-04',
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    incomeBands: ['EWS'],
    application: APPLICATION,
    gaps: [
      { topic: 'cancellation and refund of booking money', status: 'unverified', note: 'No cancellation or refund rule for a family appears in the SOP, the Scheme Guidelines or the FAQ pages read. Only project-level official notices can state it; none was read, so none is shown.' },
      { topic: 'draw or lottery for allotment', status: 'unverified', note: 'The sources read say allotment follows a transparent procedure approved by the State committee; no draw or lottery rule is stated.' },
      { topic: 'unit price, payment dates and booking amount in rupees for a named project', status: 'unverified', note: 'These are in each project\'s own notice; no project was read.' },
    ],
    facts: {
      bookingRange: A(
        'Developers collect 5-10% of the beneficiary share as booking money from at least 50% of identified beneficiaries, to weed out non-serious applicants; the booking amount may be adjusted against the beneficiary share.',
        'Developers shall collect 5–10% of the beneficiary share as a booking amount from at least 50% of the identified beneficiaries',
        'SOP section 5.1(xvi) and 5.2(v)',
        33,
        { caveat: 'The September 2024 Scheme Guidelines (para 5.2.4) require a minimum booking amount but give no percentage; the April 2026 SOP gives 5-10% of the beneficiary share. The project notice and the State decide the actual amount.' },
      ),
      paymentPlan: A(
        'The balance may be collected later under a Construction Linked Payment Plan. The SOP states no instalment dates or amounts; they appear in the project launch disclosure.',
        'The remaining amount may be collected subsequently in accordance with a Construction Linked Payment Plan.',
        'SOP section 5.1(xvi)',
        33,
      ),
      launchDisclosure: A(
        'At launch the developer must publicly disclose project details, eligibility criteria, unit specifications, unit price and the payment schedule for the beneficiaries who paid the advance booking amount.',
        'unit price, and payment schedule for the identified beneficiaries who have paid the advance booking amount',
        'SOP section 5.1(xvii)(b)',
        34,
      ),
      launchConditions: A(
        'A project may launch only after statutory approvals, NOCs and RERA registration, ULB scrutiny of the DPR, and booking by at least 50% of identified beneficiaries; at least 50% of proposed houses must be booked and 50% Aadhaar-seeded beneficiary details entered on the portal.',
        'AHP projects shall be launched only after at least 50% of the proposed houses are booked',
        'SOP section 5.2(iv)',
        34,
      ),
      attachedToProject: G(
        'For open-market and whitelisted purchases, a beneficiary is attached to the preferred project only after ULB verification and State and Central approval; the list is approved by SLSMC and CSMC.',
        'the selected beneficiary will be attached with the preferred project',
        'Para 5.2.16 B(vii)',
        29,
      ),
      handoverAfterRegistration: A(
        'Allotment and physical transfer of dwelling units happen after the house is registered in the name of the selected beneficiary, with verification, allotment and possession formalities.',
        'after registration of the house in the name of the selected beneficiaries',
        'SOP section 5.3(vii)(a)',
        36,
      ),
      occupancyFocus: A(
        'Projects are to aim for 100% occupancy; identification, allotment and handholding are meant to prevent vacancies and misuse.',
        'AHP projects shall be implemented with a focus on achieving 100% occupancy',
        'SOP section 5.3(vii)(d)',
        36,
      ),
      rhvTimingSop: A(
        'The housing voucher is issued in the beneficiary\'s name on verified occupancy of the house and redeemed by the developer; the State adds its share to the voucher.',
        'The housing voucher will be issued in the name of beneficiary on verified occupancy of the house',
        'SOP section 5.3(viii)(a)',
        36,
        { caveat: 'Guidelines para 9.9.1 says the voucher is handed over at the time of registration or purchase of the house, while the SOP and para 5.2.16 B(x) say on verified occupancy. The Scheme Guidelines prevail; ask the ULB which applies.' },
      ),
      rhvTimingGuidelines: G(
        'Scheme Guidelines para 9.9.1: the Redeemable Housing Voucher is handed over to beneficiaries of a whitelisted project at the time of registration or purchase of the house.',
        'The RHV will be handed over to the beneficiaries of the whitelisted project at the time of registration/purchase of house.',
        'Para 9.9.1',
        47,
        { caveat: 'Differs from the SOP wording on timing; see rhvTimingSop.' },
      ),
      buyBack: A(
        'After the 5-year lock-in an allotted beneficiary may voluntarily sell the house back to the Government or ULB at a price set under the scheme guidelines and the valuation of the beneficiary\'s contribution. The price is not stated.',
        'after completion of a specified lock-in period of 5 years, may voluntarily opt to sell the allotted house back to the Government/ULB',
        'SOP section 5.3(ix)',
        36,
      ),
      grievanceMechanism: A(
        'AHP projects must have a grievance redressal mechanism with online and offline channels and defined timelines. The SOP names no contact or timeline; see the appeals record (#2460) for the portal grievance route.',
        'a robust and transparent grievance redressal mechanism shall be established',
        'SOP section 5.3(xi)(c)',
        37,
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial AHP booking and allotment record.' }],
  },
  {
    id: 'pmay-u2-ahp-project-milestones',
    name: 'AHP project-level payment triggers and what can delay a project',
    kind: 'process',
    vertical: 'AHP',
    administeringBody: 'MoHUA CSMC, State SLSMC, implementing agencies',
    academicYear: null,
    sourceUrl: SOURCES.guidelines.url,
    publishedOn: '2024-09',
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    incomeBands: ['EWS'],
    application: APPLICATION,
    facts: {
      firstInstalment: G(
        'For public-agency AHP projects the first 40% of Central Assistance needs, among other things, developer identified and work order issued, RERA registration, statutory approvals and NOCs, and at least 50% Aadhaar-seeded beneficiaries entered in the MIS.',
        'Entry of minimum 50% Aadhaar seeded beneficiary in MIS',
        'Para 9.8.1(d)',
        46,
      ),
      secondInstalment: G(
        'The second 40% needs, among other things, 100% Aadhaar-seeded beneficiaries entered in the MIS, a utilisation certificate for 75% of funds, quality-monitor action reports and geo-tagging of the current construction stage.',
        'Entry of 100% Aadhaar seeded beneficiaries in MIS',
        'Para 9.8.2(a)',
        46,
      ),
      finalInstalment: G(
        'The final 20% needs, among other things, completion certificates for projects or blocks with infrastructure, geo-tagging of the completed stage and a Social Audit Report.',
        'Completion Certificates in respect of the projects/blocks including associated infrastructure in each project',
        'Para 9.8.3(b)',
        46,
      ),
      houseWiseRelease: G(
        'The second and third instalments are released only for houses or blocks where work has started on the ground, cross-checked by geo-tagging in the MIS.',
        'only for the houses/ blocks including infrastructure for which work has started on ground',
        'Para 9.8.4',
        46,
      ),
      geoTagStages: G(
        'AHP geo-tagging has five stages: layout, foundation or plinth, superstructure, finishing, and completion with infrastructure, captured through the BHARAT/AHP app, including the number of towers and flats.',
        'layout, foundation/plinth, superstructure, finishing and completion stage with infrastructure',
        'Para 5.2.11',
        25,
      ),
      delayRule: G(
        'If a project is not completed within 24-36 months of statutory approvals, later instalments are released only with CSMC approval.',
        'the subsequent instalments of Central Assistance for such projects will be released subject to approval of CSMC',
        'Para 5.2.10',
        25,
      ),
      agencyFailure: G(
        'If an agency fails its obligations or cannot complete the project in the agreed time, except force majeure, earlier releases are recovered with accrued interest under applicable law.',
        'all earlier releases to Agencies will be recovered along with applicable accrued interest as per applicable laws',
        'Para 5.2.14',
        25,
      ),
      rhvSingleInstalment: G(
        'In private projects the Central Assistance for a voucher is released in a single instalment once the eligibility conditions are met; the project becomes eligible after geo-tagging of the completed stage.',
        'The Central Assistance in the form of RHV will be released in a single',
        'Para 9.9.2(c)',
        47,
      ),
      voucherRedemption: G(
        'The developer redeems the voucher it received from the beneficiary by submitting it to the designated banks or HFCs.',
        'The developer can redeem the RHV received from the beneficiary by submitting the same to the concerned/designated Banks/HFCs.',
        'Para 9.9.2(b)',
        47,
      ),
      tig: G(
        'A Technology Innovation Grant of Rs 1,000 per sqm (up to 30 sqm per unit) goes to developers using notified technologies, not to the family; open-market purchases carry no TIG.',
        'No provision of TIG',
        'Para 9.10 table',
        47,
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial AHP project milestone record.' }],
  },
];

/**
 * Distinct stages so that registering for a project is never mistaken for allotment. `isAllotment` is true only for the stage where a
 * house is actually allotted. Each stage lists the facts it rests on as [recordId, field].
 */
export const AHP_STAGES = [
  { order: 1, id: 'discover', title: 'Find a project on the portal and check it', isAllotment: false, where: 'official portal', refs: [['pmay-u2-ahp-discovery', 'portalListing'], ['pmay-u2-ahp-discovery', 'ulbVerifiesProject'], ['pmay-u2-ahp-discovery', 'rera']] },
  { order: 2, id: 'apply', title: 'Apply on the portal (a request for verification, not a claim)', isAllotment: false, where: 'official portal / CSC / ULB', refs: [['pmay-u2-ahp-application', 'routes'], ['pmay-u2-ahp-application', 'stepsOverview'], ['pmay-u2-ahp-application', 'noRight']] },
  { order: 3, id: 'ulb-verification', title: 'ULB verifies eligibility', isAllotment: false, where: 'ULB', refs: [['pmay-u2-ahp-application', 'finalSave'], ['pmay-u2-ahp-application', 'priorAllotment']] },
  { order: 4, id: 'approval-and-attach', title: 'State and Central approval, then attached to the project', isAllotment: false, where: 'SLSMC / CSMC', refs: [['pmay-u2-ahp-booking-allotment', 'attachedToProject']] },
  { order: 5, id: 'booking', title: 'Booking money and the payment plan in the project notice', isAllotment: false, where: 'developer / agency', refs: [['pmay-u2-ahp-booking-allotment', 'bookingRange'], ['pmay-u2-ahp-booking-allotment', 'paymentPlan'], ['pmay-u2-ahp-booking-allotment', 'launchDisclosure'], ['pmay-u2-ahp-application', 'duplicateOrIneligible']] },
  { order: 6, id: 'construction', title: 'Construction and project milestones', isAllotment: false, where: 'agency', refs: [['pmay-u2-ahp-project-milestones', 'geoTagStages'], ['pmay-u2-ahp-project-milestones', 'delayRule']] },
  { order: 7, id: 'allotment', title: 'Allotment and handover after registration of the house', isAllotment: true, where: 'agency / ULB', refs: [['pmay-u2-ahp-booking-allotment', 'handoverAfterRegistration'], ['pmay-u2-ahp-booking-allotment', 'occupancyFocus']] },
  { order: 8, id: 'voucher-and-later', title: 'Voucher, lock-in and buy-back', isAllotment: false, where: 'developer / bank / ULB', refs: [['pmay-u2-ahp-booking-allotment', 'rhvTimingSop'], ['pmay-u2-ahp-booking-allotment', 'rhvTimingGuidelines'], ['pmay-u2-ahp-booking-allotment', 'buyBack']] },
];

/** Warning text shown wherever the guide is shown. */
export const FRAUD_WARNING =
  'Civic Help Setu does not collect Aadhaar numbers, OTPs, passwords, bank details or any fee, and cannot book, apply for or allot a house for you. Apply only on the official PMAY-U 2.0 portal (pmaymis.gov.in), at a Common Service Centre or at your Urban Local Body. No agent or developer can promise a house, and a registration is not an allotment. Check the project\'s RERA registration and ask the ULB before paying any booking money.';

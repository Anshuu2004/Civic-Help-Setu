/**
 * @file issue2487PmSuryaGharHouseholdData.js
 * @description Source-grounded records for the PM Surya Ghar: Muft Bijli Yojana household route: who can claim, what the central
 * assistance is, how a registered vendor is chosen, the application journey and where to complain (#2487).
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from
 * the MNRE guideline PDF "Guidelines for PM-Surya Ghar: Muft Bijli Yojana, Central Financial Assistance to Residential Consumers",
 * a Lok Sabha answer of 29 July 2026 (sansad.in, Parliament's own site) and a PIB release of 28 July 2026. `quote` is a short
 * verbatim extract that was machine-checked against the text of the fetched document. `publishedOn: null` means no date is printed;
 * `dateBasis` then says what is printed. Anything not read is absent, not invented. All records are `pending_review`.
 *
 * Not repeated here: the PIB 2024/2025 summary record of this scheme in #2439 (`pm-surya-ghar-rooftop-solar`) and the one-rule
 * questionnaire entry in #2465. This file adds what those records say they did not read: the vendor rules, the e-token and DISCOM
 * inspection steps, the active-application limit, grievance routes, and the guideline-level rate table.
 *
 * Not read: the live portal (pmsuryaghar.gov.in answers automated requests with HTTP 403), the MNRE amendment notice of July 2025
 * (the notice page returned HTTP 404), the REC vendor-registration guideline and any per-state subsidy order.
 */

export const VERIFIED_ON = '2026-12-07';

const GUIDE = 'https://mnre.gov.in/static/uploads/2025/07/fa89c9df8a171d9bfb30e3c7124fd12e.pdf';
const GUIDE_BASIS = 'No publication date printed. Section 1(a) prints the scheme approval of 29 February 2024 and the order of 16 March 2024. The MNRE file path contains 2025/07, so this may be a later copy; an MNRE amendment notice of 2025 exists but could not be read.';
const LS1698 = 'https://sansad.in/getFile/lsapps/loksabhaquestions/annex/188/AU1698_2rIKl9.pdf';
const PIB2026 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2290407&reg=48&lang=1';

const guide = (value, locator, quote) => ({ value, sourceUrl: GUIDE, publishedOn: null, dateBasis: GUIDE_BASIS, locator, quote, lastVerifiedOn: VERIFIED_ON });
const ls = (value, locator, quote) => ({
  value, sourceUrl: LS1698, publishedOn: '2026-07-29',
  dateBasis: 'Printed: "ANSWERED ON 29.07.2026", Lok Sabha Unstarred Question No. 1698.', locator, quote, lastVerifiedOn: VERIFIED_ON,
});
const pib = (value, locator, quote) => ({
  value, sourceUrl: PIB2026, publishedOn: '2026-07-28',
  dateBasis: 'Printed: "Posted On: 28 JUL 2026".', locator, quote, lastVerifiedOn: VERIFIED_ON,
});

/** Plain meaning of each benefit type, so that a subsidy and a loan are not confused. Definitions, not scheme facts. */
export const BENEFIT_TYPES = Object.freeze({
  subsidy: 'Part of the cost is met by the government and you pay the rest.',
  service: 'Help or a facility, such as a portal, a call centre or a free maintenance period, rather than money.',
  loan: 'Money you must repay to a bank. A subsidy may reduce the cost but the loan is still repaid.',
});

export const SAFETY_WARNINGS = Object.freeze([
  'You do not need an agent. Do not pay anyone to "approve" or "release" the subsidy.',
  'The subsidy is paid only through the national portal after the electricity company has inspected the system. Nobody can promise it earlier.',
  'Official offices and the portal never ask for your OTP, password or bank PIN. Never share them.',
  'This service does not collect Aadhaar, bank details, OTPs or documents. Enter bank details only on the official portal.',
]);

/** Closed rates read from guideline section 5(h) (rupees per kWp). Used only by the illustrative estimator. */
export const CFA_RATES = Object.freeze({
  standard: { first2kWp: 30000, thirdKWp: 18000 },
  specialCategory: { first2kWp: 33000, thirdKWp: 19800 },
  cappedAtKWp: 3,
  specialCategoryStates: Object.freeze([
    'Uttarakhand', 'Himachal Pradesh', 'Jammu and Kashmir', 'Ladakh', 'Arunachal Pradesh', 'Assam', 'Manipur', 'Meghalaya', 'Mizoram',
    'Nagaland', 'Sikkim', 'Tripura', 'Andaman and Nicobar Islands', 'Lakshadweep',
  ]),
});

/** Records that already exist elsewhere; this file does not duplicate them. */
export const CROSS_REFERENCES = Object.freeze({
  assetBenefitDirectory: { issue: 2439, recordId: 'pm-surya-ghar-rooftop-solar' },
  eligibilityQuestionnaire: { issue: 2465, recordId: 'pm-surya-ghar-rooftop-solar' },
});

export const SURYA_GHAR_RECORDS = [
  {
    id: 'psg-household-cfa',
    name: 'PM Surya Ghar: central financial assistance for a household rooftop solar system',
    topic: 'household-subsidy',
    benefitType: 'subsidy',
    administeringBody: 'Ministry of New and Renewable Energy (MNRE); REC Ltd as National Programme Implementation Agency; the local electricity distribution company (DISCOM)',
    geographicCoverage: 'All States and Union Territories, for residential consumers with a grid-connected DISCOM connection. Special-category States have a higher rate.',
    programme: {
      period: 'Up to 31 March 2027',
      periodEndsOn: '2027-03-31',
      continuation: null,
    },
    application: {
      route: 'portal',
      windowStatus: 'not_announced',
      note: 'Apply on the national portal pmsuryaghar.gov.in. No dated notice that the portal is accepting new applications today was read; the guideline limits the portal to 1 crore active applications, so check the portal itself. Nothing here is a registration link.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      period: guide(
        'The scheme runs up to 31 March 2027 and the guideline covers applications on the national portal from 13 February 2024. It covers only the "capex" route, where the household pays the initial cost itself or through a loan.',
        'Section 2(c), 2(d) and 5(c)',
        'The implementation period of the scheme shall be till 31st March, 2027.',
      ),
      eligibility: guide(
        'The system must be grid-connected and tagged to a residential connection of the local DISCOM, on a roof, terrace, balcony or elevated structure. Group net metering and virtual net metering also qualify if the DISCOM approves.',
        'Section 5(b)',
        'tagged to a particular residential power connection of the local DISCOM',
      ),
      exclusions: guide(
        'No assistance for commercial, industrial or government connections. Off-grid systems are not eligible. Rented-model (RESCO) and state-aggregation routes are outside this guideline. Modules that are not domestically made (DCR) make the system ineligible. A system gets assistance only once, and a relocated system gets none.',
        'Sections 5(c), 5(d), 5(m), 5(o) and 6(o)',
        'Off-grid connected installations will not be eligible for CFA under the scheme.',
      ),
      dcr: guide(
        'Modules must be domestically manufactured from domestically manufactured cells. A household that gives up the subsidy ("Give It Up") may use any modules.',
        'Section 5(m) and 5(p)',
        'Use of non-DCR modules in any form in the installation shall render the installation ineligible for CFA.',
      ),
      benefit: guide(
        'Central assistance is 60% of the benchmark cost for the first 2 kWp and 40% of the benchmark cost for the third kWp. It is Rs 30,000 per kWp for the first 2 kWp and Rs 18,000 for the third kWp (Rs 33,000 and Rs 19,800 in special-category States). Nothing is paid beyond 3 kWp. It is a subsidy, not a free system.',
        'Sections 5(e) and 5(h)',
        '60% of benchmark cost of 2 kWp',
      ),
      benchmark: guide(
        'The benchmark cost, not your quote, sets the subsidy. It can be revised at the mid-term review. The guideline says the benchmark is fixed from 13 February 2024; the rupee amounts were not re-checked against a newer notice.',
        'Sections 5(g) and 5(j)',
        'The benchmark cost will be revised at the time of midterm',
      ),
      stateTopUp: guide(
        'A State or Union Territory may add its own subsidy on top. The guideline says this is paid through the national portal. This service did not read any State order, so no State amount is stated.',
        'Section 5(i)',
        'may supplement the CFA provided',
      ),
      financing: ls(
        'A collateral-free bank loan at repo rate plus 50 basis points (5.75% a year at that date) for 10 years is described as available. A loan is repayable; the subsidy may be credited to the loan account.',
        'Answer, list of measures, second bullet',
        'collateral-free loan from nationalized banks at a concessional interest rate',
      ),
      paymentTiming: guide(
        'The subsidy is claimed through an e-token on the portal after the DISCOM has inspected the system, and is processed within 15 days of the DISCOM approval. The guideline treats this as a processing target, not a guarantee of the date money arrives.',
        'Sections 6(p) and 6(t)',
        'The CFA will be processed within 15 days of approval by the',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the MNRE guideline and the Lok Sabha answer of 29 July 2026.' }],
  },
  {
    id: 'psg-vendor-registration',
    name: 'PM Surya Ghar: choosing a registered vendor, and vendor registration and duties',
    topic: 'vendor',
    benefitType: 'service',
    administeringBody: 'National Programme Implementation Agency (REC Ltd) and State DISCOMs or State agencies as registering authorities',
    geographicCoverage: 'National portal; vendors may register at State level or at national level.',
    programme: { period: 'Up to 31 March 2027', periodEndsOn: '2027-03-31', continuation: null },
    application: {
      route: 'portal',
      windowStatus: 'not_announced',
      note: 'The household picks a vendor already registered on the national portal. How a vendor registers is set by MNRE; the vendor-registration guideline itself was not read.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      vendorOnly: guide(
        'The subsidy is available only if the installer is a vendor registered on the national portal. The household may agree prices and terms with any such vendor; there is no State tender or fixed vendor list.',
        'Sections 6(c) and 7(a)',
        'a consumer has to choose a registered vendor for availing CFA under the scheme.',
      ),
      registrationLevels: guide(
        'A vendor may register with a State DISCOM or State agency for State-level work, or with the national agency for national, multi-State or State work. Where a State has several DISCOMs, the State names one nodal DISCOM or agency.',
        'Section 7(b)',
        'nodal DISCOM/agency which shall undertake vendor registrations on behalf of all DISCOMs of that state.',
      ),
      vendorProfile: guide(
        'The portal shows each vendor profile with offered system specifications, prices, contacts and a rating built from completed and ongoing projects, so households can compare.',
        'Sections 6(c), 7(c) and 10(d)',
        'The portal shall include a mechanism of vendor comparison',
      ),
      vendorServices: guide(
        'A registered vendor must repair or maintain the plant free of cost for 5 years from commissioning and replace non-performing components in that period. A vendor must fix defects that stop the subsidy or the commissioning.',
        'Section 7(d)',
        'free of cost for 5 years of the Comprehensive Maintenance Contract',
      ),
      vendorPenalties: guide(
        'Implementing agencies and MNRE may inspect installations. A vendor whose systems are below standard or break the rules can be de-registered or penalised after due notice.',
        'Section 7(e)',
        'reserve the right to de-register the vendor and/or levy such penalties',
      ),
      agreement: guide(
        'The household and the vendor settle the design, components and price themselves and may sign an agreement. A sample vendor-consumer agreement is in the guideline annexure; the real agreement may differ. Read it before signing.',
        'Sections 6(d) and 6(e)',
        'A suggested sample vendor-consumer agreement is attached at Annexure 2',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the MNRE guideline, sections 6, 7 and 10.' }],
  },
  {
    id: 'psg-application-journey',
    name: 'PM Surya Ghar: application, inspection, meter and subsidy steps',
    topic: 'application',
    benefitType: 'service',
    administeringBody: 'National portal operated by MNRE and REC Ltd; the local DISCOM inspects and approves',
    geographicCoverage: 'All States and Union Territories, with State DISCOM variations.',
    programme: { period: 'Up to 31 March 2027', periodEndsOn: '2027-03-31', continuation: null },
    application: {
      route: 'portal',
      windowStatus: 'not_announced',
      note: 'Online route through the national portal. The step order below is from the guideline; the portal screens and documents list were not read.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      step1Apply: guide(
        'You apply on the national portal with a valid electricity consumer account number. The portal gives an application ID.',
        'Sections 6(a) and 6(b)',
        'The Portal shall generate an application ID for the application.',
      ),
      step2Feasibility: guide(
        'For systems up to 10 kW, technical feasibility approval is treated as deemed accepted under the electricity consumer rights rules. Until a State applies this, you may need to upload documents for feasibility.',
        'Section 6(h)',
        'shall be deemed to have been accepted without requiring approval of technical',
      ),
      step3Install: guide(
        'The vendor installs the system, checks safety and explains maintenance. You then update the system details on the portal and upload the required documents, including geo-tagged photographs. The application then goes to the DISCOM.',
        'Sections 6(i) and 6(j)',
        'upload all the relevant documents including geo-tagged photographs',
      ),
      step4Inspect: guide(
        'The DISCOM inspects the system and approves it for the subsidy, sends it back for corrections or rejects it with reasons. The subsidy is processed only after this physical check.',
        'Section 6(k)',
        'send back the application for corrections or reject the claim with adequate justification',
      ),
      step5Meter: guide(
        'The DISCOM installs the meter after the rooftop work and the metering agreement is signed under State rules.',
        'Section 6(l)',
        'the appropriate metering agreement as per state regulations',
      ),
      step6Token: guide(
        'An e-token is created after the application and activated with the eligible subsidy once documents are uploaded and the DISCOM has inspected. You redeem it by logging into your portal profile. Bank account proof is submitted on the portal only.',
        'Sections 6(p) and 6(s)',
        'The e-token shall then be redeemed by the consumer by logging into her profile',
      ),
      activeLimit: guide(
        'Because the scheme is fund limited, the portal accepts only up to 1 crore active applications and only these are considered for the subsidy. MNRE may set a period to finish installations. This is why an open window must be checked on the portal, not assumed.',
        'Section 8(c)',
        'receiving of applications on the National Portal shall be limited to 1 crore active applications',
      ),
      selfService: guide(
        'The applicant login lets the household update installation status, upload photographs and raise grievances without depending on the vendor.',
        'Section 8(d)',
        'The consumer has the user rights to undertake all activities on the National Portal without relying on the vendor.',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the MNRE guideline, sections 6 and 8, and the Lok Sabha answer.' }],
  },
  {
    id: 'psg-grievance-and-status',
    name: 'PM Surya Ghar: status tracking and grievance routes',
    topic: 'grievance',
    benefitType: 'service',
    administeringBody: 'National Programme Implementation Agency (REC Ltd) and State Implementation Agencies; for billing complaints, the State Consumer Grievance Redressal Forum',
    geographicCoverage: 'National call centre in 12 languages; State forums by State.',
    programme: { period: 'Up to 31 March 2027', periodEndsOn: '2027-03-31', continuation: null },
    application: {
      route: 'portal_and_call_centre',
      windowStatus: 'not_announced',
      note: 'Grievances are raised on the national portal, the portal app or the national call centre. This is not an application window.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    facts: {
      raise: guide(
        'Consumers and vendors can raise a grievance through the national portal, the portal app or the national call centre. A unique tracking ID is created so the status can be tracked online.',
        'Section 11(c)',
        'a unique tracking ID will be created by the NPIA',
      ),
      timeline: guide(
        'The guideline says grievances will be resolved within 30 days and that updates come by SMS, email and other channels. It is a target in the guideline, not a legal guarantee.',
        'Sections 11(a) and 11(b)',
        'The grievances will be resolved within a period',
      ),
      callCentre: ls(
        'The Lok Sabha answer states a call centre with telephone number 15555 is operational in 12 languages. This number was copied from the answer and was not called.',
        'Answer, last bullet of the list of measures',
        'A Call Centre with telephone number 15555 is operational in 12 languages.',
      ),
      billing: guide(
        'For a billing complaint not settled by the electricity company, the sample net-metering agreement points the consumer to the Consumer Grievance Redressal Forum set up under State regulations.',
        'Sample net metering agreement, clause 10.2',
        'recourse to the concerned Consumer Grievance Redressal',
      ),
      progress: ls(
        'For context only: the answer reports 40,45,298 systems installed benefitting 48,80,796 households and Rs. 27,343.9 crore released as central assistance, as on 27 July 2026. This says nothing about your own application.',
        'Answer, paragraph after the scheme description',
        'a total of 40,45,298 RTS systems have been installed',
      ),
      programmeNote: pib(
        'The PIB release of 28 July 2026 repeats that the scheme gives higher assistance for the first two kWp and a collateral-free loan at repo plus 50 basis points for 10 years. It states no application deadline.',
        'Opening list of provisions',
        'Higher central financial assistance for the first two kWp of RTS capacity.',
      ),
    },
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the MNRE guideline, the Lok Sabha answer and the PIB release.' }],
  },
];

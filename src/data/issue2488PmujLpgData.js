/**
 * @file issue2488PmujLpgData.js
 * @description Versioned, source-grounded records for PM Ujjwala Yojana (PMUY) LPG connection support (#2488).
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from
 * the official PMUY portal (www.pmuy.gov.in: home, About, FAQs and e-KYC pages) and two PIB releases (8 Aug 2025 and 7 Jun 2026).
 * `publishedOn: null` means the page prints no publication date; `dateBasis` then says what it does print. `quote` is a short
 * verbatim phrase (25 words or fewer) that was machine-checked against the fetched text. Anything not read from an official page
 * is absent, not invented. All records are `pending_review`.
 *
 * Reuse: the three core eligibility rules and the document list from pmuy.gov.in/ujjwala2.html are already in the #2465
 * questionnaire (id `pmuy-lpg-connection`). They are not repeated here. This file adds only what #2465 does not hold: the
 * connection benefit, the refill subsidy, the exclusions and the other eligible categories, the application route and checks,
 * and the helplines and correction routes.
 *
 * No application window is printed anywhere on the portal, so every record has `window: null` (applications: not announced).
 * Two PMUY portal pages print different cash-assistance figures; both are recorded and the conflict is stated, not resolved.
 */

export const VERIFIED = '2026-12-07';

const HOME = 'https://www.pmuy.gov.in/';
const ABOUT = 'https://www.pmuy.gov.in/about.html';
const FAQ = 'https://www.pmuy.gov.in/faq.html';
const EKYC = 'https://www.pmuy.gov.in/e-kyc.html';
const PIB_2025 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2154117&reg=48&lang=2';
const PIB_2026 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2269944&reg=48&lang=1';

const fact = (value, sourceUrl, publishedOn, dateBasis, locator, quote) => ({
  value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn: VERIFIED,
});
const pib = (value, sourceUrl, posted, iso, locator, quote) => fact(value, sourceUrl, iso, `Printed on the page: "Posted On: ${posted}".`, locator, quote);
const page = (value, sourceUrl, locator, quote) => fact(value, sourceUrl, null,
  'No publication or update date printed. The only date is a footer copyright notice (2021), which is not a publication date.', locator, quote);

/** Plain-language meaning of each assistance type. Definitions, not scheme facts. */
export const BENEFIT_TYPES = Object.freeze({
  'in-kind': 'You receive the connection, stove and first refill themselves, not money.',
  subsidy: 'Money credited to your bank account after you buy a refill at the market price.',
  service: 'Help, a helpline or a procedure rather than money or goods.',
  grant: 'Money given for a purpose; not paid back.',
  loan: 'Money you must repay.',
});

export const SAFETY_WARNINGS = Object.freeze([
  'The official FAQ says a PMUY beneficiary does not pay the distributor for the connection, the cylinder, regulator, hose, booklet, first refill or stove. A stamp fee may apply in some states, and the FAQ says a Rs 20 charge applies if you apply through a Common Service Centre.',
  'Do not pay agents to "get" or "approve" a connection. Official offices and distributors do not ask for OTPs, passwords or bank PINs. Never share them.',
  'Apply only through the oil company portals linked from pmuy.gov.in, or at an LPG distributor. Do not use forwarded links.',
  'This service does not collect Aadhaar, bank details, OTPs or documents. Show originals only to the distributor or official office.',
]);

/** Official links labelled by purpose. HTTP status was read on 2026-12-07 with certificate checks on. */
export const OFFICIAL_LINKS = Object.freeze([
  { url: 'https://www.pmuy.gov.in/', purpose: 'PMUY portal: scheme information, forms and the links to each oil company\'s online application. Not itself an application form.', httpStatusOn20261207: 200 },
  { url: 'https://www.pmuy.gov.in/faq.html', purpose: 'PMUY frequently asked questions: eligibility, fees, documents, status and refill-subsidy checks.', httpStatusOn20261207: 200 },
  { url: 'https://www.pmuy.gov.in/e-kyc.html', purpose: 'PMUY self (face-based) biometric Aadhaar e-KYC instructions. The Aadhaar step is done in the oil company app, not on this service.', httpStatusOn20261207: 200 },
]);

export const PMUY_RECORDS = [
  {
    id: 'pmuy-connection-benefit',
    name: 'PM Ujjwala Yojana: what the new LPG connection includes',
    kind: 'central_scheme',
    scheme: 'Pradhan Mantri Ujjwala Yojana (Ujjwala 2.0)',
    benefitType: 'in-kind',
    regions: ['central'],
    audiences: ['woman'],
    administeringBody: 'Ministry of Petroleum and Natural Gas, through the oil marketing companies (IOCL, BPCL, HPCL) and their LPG distributors',
    geographicCoverage: 'Nationwide',
    programme: { period: null, statusKnownOn: '2026-06-07', historical: false },
    application: {
      route: 'online_or_distributor',
      selfRegistration: 'available_via_oil_company_portals',
      window: null,
      note: 'Applications window: not announced. The portal prints no opening or closing date. The About page says an additional 25 lakh connections are approved and "currently being released", so a connection may still be available; ask an LPG distributor.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [{ directory: '#2465', id: 'pmuy-lpg-connection', note: 'The adult-woman, no-other-LPG and deprivation-declaration rules and the document list are in the #2465 questionnaire; this record does not repeat them.' }],
    facts: {
      free: pib(
        'The connection is deposit-free. It covers the cylinder security deposit, pressure regulator, Suraksha hose, consumer card booklet and installation charges. The first refill and stove are free. Beneficiaries pay nothing for these; the cost is borne by the Government of India and the oil companies.',
        PIB_2025, '08 AUG 2025 4:00PM', '2025-08-08', 'Paragraph "Pradhan Mantri Ujjwala Yojana", second paragraph',
        'PMUY beneficiaries are not required to make any payments for the LPG connection or the first refill or stove',
      ),
      faqBenefits: page(
        'The FAQ lists what a beneficiary receives without payment: a 14.2 kg or 5 kg cylinder, regulator, 1.2 m hose, DGCC booklet, free first refill(s) and a free two-burner stove.',
        FAQ, 'Q3 What are the benefits in PMUY?',
        'A PMUY beneficiary receives Security deposit free LPG Connection with no installation charges',
      ),
      cylinderChoice: page(
        'The applicant can choose a 14.2 kg single cylinder, a 5 kg single cylinder or a 5 kg double-bottle connection.',
        FAQ, 'Q7 Can I opt for a 5 Kg connection under the scheme?',
        'Applicant can choose between 14.2 kg single bottle cylinder, 5 kg single bottle Cylinder or 5 Kg Double bottle cylinder connection.',
      ),
      cashAssistanceAbout: page(
        'The About page says the Government pays cash assistance of Rs. 1600 for a 14.2 kg connection (Rs. 1150 for 5 kg), covering a Rs. 1250 deposit and fittings. This is money the Government pays toward the connection, not money the beneficiary pays.',
        ABOUT, 'Section "PMUY Benefits"',
        'Cash assistance for PMUY connections is provided by Government of India - Rs. 1600 (for a connection 14.2kg cylinder',
      ),
      cashAssistanceHome: page(
        'The home page prints different figures: 2050 for a 14.2 kg connection and 1300 for 5 kg, with a deposit of 1700. The two PMUY pages disagree and the difference is not explained on either, so no single figure is stated here. It does not change what the beneficiary pays.',
        HOME, 'Section "PMUY Benefits"',
        'Cash assistance for PMUY connections is provided by Government of India - 2050 (for a connection 14.2kg cylinder/ 1300 for a 5 kg cylinder).',
      ),
      programmeStatus: page(
        'The About page says a further 25 lakh connections were approved, taking the target to 10.6 crore, and that they are "currently being released". No end date is printed.',
        ABOUT, 'Last paragraph of the "About PMUY" section',
        'These connections are currently being released.',
      ),
    },
    steps: [],
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the PMUY home, About and FAQ pages and the 8 Aug 2025 PIB release.' }],
  },
  {
    id: 'pmuy-eligibility-and-exclusions',
    name: 'PM Ujjwala Yojana: who can and cannot get a connection (beyond the core rules)',
    kind: 'central_scheme',
    scheme: 'Pradhan Mantri Ujjwala Yojana (Ujjwala 2.0)',
    benefitType: 'in-kind',
    regions: ['central'],
    audiences: ['woman'],
    administeringBody: 'Ministry of Petroleum and Natural Gas, through the oil marketing companies',
    geographicCoverage: 'Nationwide',
    programme: { period: null, statusKnownOn: '2026-06-07', historical: false },
    application: { route: 'online_or_distributor', selfRegistration: 'available_via_oil_company_portals', window: null, note: 'Applications window: not announced. This record explains rules only; it does not decide anyone\'s eligibility.' },
    reviewStatus: 'pending_review',
    version: 1,
    related: [{ directory: '#2465', id: 'pmuy-lpg-connection', note: 'The core rules (adult woman, no other LPG in the household, deprivation declaration) are in #2465.' }],
    facts: {
      categories: page(
        'The About page lists the groups an adult woman may belong to: SC, ST, PMAY (Gramin), Most Backward Classes, Antyodaya Anna Yojana, tea and ex-tea garden tribes, forest dwellers, island and river-island residents, SECC households, or a poor household by a 14-point declaration.',
        ABOUT, 'Section "Eligibility Criteria"',
        'Adult woman belonging to any of the following categories.',
      ),
      poorBasis: page(
        'The deprivation declaration signed by the applicant is the basic criterion for treating a household as poor. No income figure is printed.',
        FAQ, 'Q2 What is the criterion to ascertain a Poor household under PMUY Scheme?',
        'The deprivation declaration submitted by the applicant is the basic criteria to consider it as an eligible Poor household',
      ),
      womenOnly: page(
        'A connection goes only in the name of an adult woman of the household. A male member cannot apply, even if there is no adult woman, and a minor or deceased woman cannot be the applicant.',
        FAQ, 'Q12 to Q16',
        'PMUY connections can only be released in the name of adult female members of the Poor household.',
      ),
      pngHolders: page(
        'A household with a piped natural gas (PNG) connection can take only a non-subsidised LPG connection, not a PMUY one.',
        FAQ, 'Q31 I have a PNG connection',
        'PNG connection holders are only allowed to take Non subsidized LPG connection.',
      ),
      existingHolder: page(
        'A household already holding a PMUY connection cannot get a second one; the existing connection can be transferred to a new address instead.',
        FAQ, 'Q23 Can a new PMUY connection be taken in the name of my mother-in-law',
        'Since the applicant (Mother-in-law) is already having a connection, another connection cannot be released in her name',
      ),
      noSale: page(
        'The PMUY cylinder and stove cannot be sold or given to anyone else. They must be surrendered to the oil company if the connection is ended.',
        FAQ, 'Q32 I am a PMUY connection holder. I am taking a PNG connection.',
        'The PMUY cylinder and stove are subsidized assets and cannot be sold or transferred to anyone else.',
      ),
      casteCertificate: page(
        'An SC or ST applicant who has no caste certificate can still be enrolled if she meets the other criteria; the category is selected on the form.',
        FAQ, 'Q18 An SC/ST applicant who is unable to submit her caste certificate',
        'the applicant can be given a connection provided she fulfils other eligibility criteria as per scheme guidelines.',
      ),
      migrants: page(
        'Migrant applicants use a self-declaration (Annexure I) for address and family composition.',
        FAQ, 'Q6, last bullet',
        'For Migrant applicants- Self declaration as per standard format for PoA and family composition.',
      ),
    },
    steps: [],
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the PMUY About and FAQ pages.' }],
  },
  {
    id: 'pmuy-application-and-verification',
    name: 'PM Ujjwala Yojana: how to apply, KYC and installation checks',
    kind: 'central_scheme',
    scheme: 'Pradhan Mantri Ujjwala Yojana (Ujjwala 2.0)',
    benefitType: 'service',
    regions: ['central'],
    audiences: ['woman'],
    administeringBody: 'LPG distributors of the oil marketing companies; Common Service Centres assist with online forms',
    geographicCoverage: 'Nationwide',
    programme: { period: null, statusKnownOn: '2026-06-07', historical: false },
    application: {
      route: 'online_or_distributor',
      selfRegistration: 'available_via_oil_company_portals',
      window: null,
      note: 'Applications window: not announced. The home page links an online application for each of the three oil companies; those forms were not opened here and this service does not collect any application data.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [{ directory: '#2465', id: 'pmuy-lpg-connection', note: 'The document list is in #2465. This record adds the process steps and checks.' }],
    facts: {
      routes: page(
        'Apply online through the application form linked from pmuy.gov.in, at a Common Service Centre, or offline at an LPG distributor. Self-submission online has no fee; the FAQ says Rs 20 applies if submitted through a CSC.',
        FAQ, 'Q4 How can one apply for LPG connection under the scheme?',
        'There is no fee for self-submission. However, a charge of ₹20 will be applicable if the application is submitted through CSC Centres.',
      ),
      distributorChoice: page(
        'The applicant may apply to any distributor of her choice, in person or through the online portal.',
        'https://pmuy.gov.in/ujjwala2.html', 'Closing line of the "Documents required" section',
        'Applicants may apply to any distributor of her choice',
      ),
      noFee: page(
        'The customer does not pay anything for a new connection. If the state charges a stamp fee, the beneficiary pays that.',
        FAQ, 'Q5 Is there any fee at the time of getting a PMUY connection? (5a)',
        'No. The customer does not have to pay anything while taking a new connection.',
      ),
      aadhaarAllAdults: page(
        'Aadhaar details of all adult family members shown in the ration card or family-composition document are collected. Wrong or inactive Aadhaar must be corrected at an Aadhaar Seva Kendra or on the UIDAI site before applying.',
        FAQ, 'Q9 and Q10',
        'Yes, the adult family members are to be ascertained based on the age as on date of KYC',
      ),
      biometric: page(
        'Biometric Aadhaar authentication (e-KYC) is mandatory and is carried out by the LPG distributor.',
        FAQ, 'Q17 Is Biometric Aadhaar authentication (eKYC) mandatory',
        'Yes. Biometric Aadhaar authentication is mandatory and it will be carried out by the LPG distributor of OMCs.',
      ),
      selfEkyc: page(
        'Self (face-based) biometric e-KYC can be completed with the oil company\'s mobile app together with the Aadhaar FaceRD app. This is done on the official apps, never on this service.',
        EKYC, 'Heading and first sentence of the e-KYC page',
        'Complete your Self (Face-based) Biometric Aadhaar Authentication (e-KYC) by downloading the Mobile App of the Oil Company along with the Aadhaar FaceRD App.',
      ),
      preInstall: page(
        'A pre-installation inspection at the applicant\'s premises is mandatory before a connection is released.',
        FAQ, 'Q27 Is Pre- Installation inspection mandatory.',
        'Prior to release of a PMUY connection, pre-installation Inspection will be carried out at Applicant\'s Premise as per standard format.',
      ),
      kycPhotoSign: page(
        'The application/KYC form must carry the applicant\'s recent photograph and signature.',
        FAQ, 'Q6, first bullet',
        'Application/KYC form in the standard format, affixed with the applicant\'s recent photograph and bearing their signature.',
      ),
    },
    steps: [
      { n: 1, text: 'Check the core rules in the #2465 questionnaire and the exclusions in this guide. This is not an eligibility decision.', factKeys: [] },
      { n: 2, text: 'Collect the documents listed in #2465 (KYC form, ration card or family-composition document, Aadhaar of the applicant and adult family members, bank details, deprivation declaration). Keep them with you; do not upload them here.', factKeys: ['aadhaarAllAdults', 'kycPhotoSign'] },
      { n: 3, text: 'Apply at an LPG distributor of your choice, or through the application form linked from pmuy.gov.in for your oil company, or with help at a Common Service Centre (the FAQ says Rs 20 applies there).', factKeys: ['routes', 'distributorChoice'] },
      { n: 4, text: 'Complete biometric Aadhaar e-KYC with the distributor, or yourself in the oil company app.', factKeys: ['biometric', 'selfEkyc'] },
      { n: 5, text: 'Be present for the pre-installation inspection at your home. You pay nothing for the connection.', factKeys: ['preInstall', 'noFee'] },
    ],
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the PMUY FAQ, e-KYC and eligibility pages.' }],
  },
  {
    id: 'pmuy-refill-subsidy-fy2025-26',
    name: 'PM Ujjwala Yojana: Rs 300 targeted refill subsidy approved for 2025-26 (up to 9 refills)',
    kind: 'central_scheme',
    scheme: 'PMUY targeted subsidy',
    benefitType: 'subsidy',
    regions: ['central'],
    audiences: ['woman'],
    administeringBody: 'Ministry of Petroleum and Natural Gas (Cabinet approval)',
    geographicCoverage: 'Nationwide, PMUY consumers',
    programme: { period: 'FY 2025-26', statusKnownOn: '2025-08-08', historical: true },
    application: { route: 'automatic_dbt', selfRegistration: 'not_applicable', window: null, note: 'No application: the subsidy is credited by direct benefit transfer to the bank account linked to the connection. This approval covers FY 2025-26 only and is shown as historical. See the June 2026 record for the later description.' },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    facts: {
      approval: pib(
        'The Union Cabinet approved a targeted subsidy of Rs 300 per 14.2 kg cylinder for up to 9 refills per year (pro-rated for 5 kg) for PMUY beneficiaries during FY 2025-26, at Rs 12,000 crore.',
        PIB_2025, '08 AUG 2025 4:00PM', '2025-08-08', 'First paragraph',
        'targeted subsidy of Rs.300 per 14.2 kg cylinder for up to 9 refills per year',
      ),
      earlier: pib(
        'Earlier rounds: Rs 200 per cylinder from May 2022, raised to Rs 300 in October 2023, both for up to 12 refills a year.',
        PIB_2025, '08 AUG 2025 4:00PM', '2025-08-08', 'Paragraph "Targeted Subsidy to Pradhan Mantri Ujjwala Yojana consumers"',
        'In October 2023, Government increased targeted subsidy to Rs.300 per 14.2 kg cylinder for up to 12 refills per annum',
      ),
    },
    steps: [],
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from PIB 8 Aug 2025, marked historical because the approval is for FY 2025-26.' }],
  },
  {
    id: 'pmuy-refill-subsidy-june-2026-description',
    name: 'PM Ujjwala Yojana: Rs 300 per cylinder on the first four refills a year (PIB, June 2026)',
    kind: 'central_scheme',
    scheme: 'PMUY targeted subsidy',
    benefitType: 'subsidy',
    regions: ['central'],
    audiences: ['woman'],
    administeringBody: 'Ministry of Petroleum and Natural Gas',
    geographicCoverage: 'Nationwide, PMUY consumers',
    programme: { period: null, statusKnownOn: '2026-06-07', historical: false },
    application: { route: 'automatic_dbt', selfRegistration: 'not_applicable', window: null, note: 'No application: credited by direct benefit transfer. The June 2026 PIB release describes the support as unchanged but gives the figure as the first four refills, which differs from the 9 refills approved for FY 2025-26. No Cabinet decision for FY 2026-27 was read, so the number of refills should be confirmed with the distributor or the PMUY helpline.' },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    facts: {
      firstFour: pib(
        'A PMUY beneficiary receives a direct benefit transfer of Rs 300 a cylinder on the first four refills each year. The release gives the general price as Rs 942 and the effective PMUY price as Rs 642 on those refills.',
        PIB_2026, '07 JUN 2026 8:02AM', '2026-06-07', 'Paragraph beginning "The prices of petroleum products in India are linked"',
        'A PMUY beneficiary will additionally receive the direct benefit transfer of ₹300 a cylinder on the first four refills each year',
      ),
      bankCredit: pib(
        'The Rs 300 per cylinder is credited directly to the beneficiary\'s bank account.',
        PIB_2026, '07 JUN 2026 8:02AM', '2026-06-07', 'Paragraph beginning "The protection extended to the consumer works through two distinct channels"',
        'Ujjwala consumers receive an additional ₹300 per cylinder credited directly to their bank account',
      ),
    },
    steps: [],
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from PIB 7 Jun 2026.' }],
  },
  {
    id: 'pmuy-status-corrections-grievance',
    name: 'PM Ujjwala Yojana: status, corrections, missing subsidy and helplines',
    kind: 'service',
    scheme: 'Pradhan Mantri Ujjwala Yojana (Ujjwala 2.0)',
    benefitType: 'service',
    regions: ['central'],
    audiences: ['woman'],
    administeringBody: 'PMUY helpline and LPG distributors of the oil marketing companies',
    geographicCoverage: 'Nationwide',
    programme: { period: null, statusKnownOn: '2026-06-07', historical: false },
    application: { route: 'distributor_or_helpline', selfRegistration: 'not_applicable', window: null, note: 'Not an application. Contact routes as printed on the PMUY FAQ and portal footer. This service does not take complaints; it only points to the official routes.' },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    facts: {
      status: page(
        'To know the status of an application, ask the distributor or call the toll-free number 1800 266 6696.',
        FAQ, 'Q33 I have submitted my PMUY application but haven\'t received any update.',
        'The status of connection can be obtained from the distributor or by contacting toll free number – 1800 266 6696.',
      ),
      helplines: page(
        'The portal footer prints 1906 (LPG Emergency Helpline), 14428 (Toll Free Helpline) and 14438 (Ujjwala Helpline).',
        HOME, 'Footer, "Contact Us"',
        '14438 (Ujjwala Helpline)',
      ),
      faqHelpline: page(
        'The FAQ also names the PMUY Helpline 1800 233 3555.',
        FAQ, 'Final section "Need More Help?"',
        'Contact the PMUY Helpline: 1800 233 3555',
      ),
      missingSubsidy: page(
        'If the refill subsidy does not arrive, check at the bank that Aadhaar is seeded with the account and mapped correctly in the NPCI mapper, then contact the distributor or raise a grievance on the oil company portal or app.',
        FAQ, 'Q34 I am not getting the subsidy for my LPG refills',
        'Whether their Aadhaar is seeded with their bank account, and',
      ),
      correctionDetails: page(
        'If the bank account or mobile number seeded in an older KYC has changed, the applicant produces the revised details with the revised KYC form, deprivation declaration and other documents.',
        FAQ, 'Q22',
        'Applicant is required to produce revised document/details along with other required documents',
      ),
      transfer: page(
        'A PMUY connection can be moved to another address, city or state by giving a request letter and proof of identity to the attached distributor.',
        FAQ, 'Q24 Can I transfer my PMUY connection to another address or city?',
        'PMUY Customer need to submit the request letter along with proof of identity to the attached distributor.',
      ),
    },
    steps: [],
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the PMUY FAQ and home page footer.' }],
  },
];

/** Notes that are research findings, not source facts. They carry no quote and are labelled as such. */
export const RESEARCH_NOTES = Object.freeze([
  {
    id: 'cash-assistance-figures-conflict',
    kind: 'research_note',
    text: 'The PMUY home page and About page print different cash-assistance figures for the same item (2050 against Rs. 1600 for a 14.2 kg connection). Both are recorded, neither is chosen. A maintainer should ask MoPNG which is current.',
    basis: 'Both pages fetched on 2026-12-07 with certificate checks on.',
  },
  {
    id: 'refill-count-differs',
    kind: 'research_note',
    text: 'PIB 8 Aug 2025 approves 9 subsidised refills for FY 2025-26; PIB 7 Jun 2026 says the first four refills each year. No FY 2026-27 decision was read. The number of refills is therefore not stated as current.',
    basis: 'Two PIB releases read on 2026-12-07. Absence of a later release is not proof that none exists.',
  },
  {
    id: 'related-2465-eligibility',
    kind: 'cross_reference',
    text: 'The core PMUY eligibility rules and document list are in the #2465 questionnaire (id pmuy-lpg-connection) and are reused, not repeated.',
    relatedRecordId: 'pmuy-lpg-connection',
  },
]);

/** Sources the issue asked about that could not be read or found, so nothing is stated about them. */
export const NOT_READ = Object.freeze([
  'The oil companies\' online application forms (Indane, Bharat Gas, HP Gas); they were not opened, and no form fields are recorded.',
  'The PMUY Contact Us page (it returned a "Website Under Maintenance" notice on 2026-12-07) and the PAHAL page.',
  'The scheme guidelines PDF and the KYC / deprivation declaration form PDFs.',
  'Any Cabinet decision on the refill subsidy for FY 2026-27.',
  'School, college or department verification does not apply to this scheme; nothing is stated about it.',
]);

/**
 * @file issue2490PmVishwakarmaEligibilityData.js
 * @description Source-grounded records for PM Vishwakarma: trade eligibility, registration, verification and toolkit e-voucher
 * redemption (#2490). Shared by the per-trade toolkit guide (#2514), which imports the helpers and constants below.
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from
 * the PM Vishwakarma portal (home, FAQ and Contact Us pages), the "Guidelines for Implementation" PDF linked from the portal, and
 * two PIB documents. `publishedOn: null` means no publication date is printed; `dateBasis` then says what is printed. `quote` is a
 * short verbatim phrase (25 words or fewer) that was machine-checked against the fetched text.
 *
 * Not repeated here: the Rs 15,000 toolkit record in the #2439 directory and the tailor-trade facts in #2492. They are
 * cross-referenced in `related`. All records are `pending_review`. No application window is recorded: no dated official notice
 * of one was found.
 */

export { BENEFIT_TYPES } from './issue2492SewingMachineAssistanceData.js';

export const VERIFIED = '2026-12-07';

export const URLS = Object.freeze({
  portal: 'https://pmvishwakarma.gov.in/',
  faq: 'https://pmvishwakarma.gov.in/Home/FAQ',
  contact: 'https://pmvishwakarma.gov.in/Home/ContactUs',
  guidelines: 'https://pmvishwakarma.gov.in/cdn/MiscFiles/eng_v30.0_PM_Vishwakarma_Guidelines_final.pdf',
  pib2026: 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2310717&reg=48&lang=2',
  pib2025: 'https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/sep/doc2025916638501.pdf',
});

const GUIDE_BASIS = 'No publication date printed in the document. The file is named "eng_v30.0_PM_Vishwakarma_Guidelines_final.pdf" and states the scheme runs "up to 2027-28".';
const PAGE_BASIS = 'No publication date printed. The page footer prints "© 2026 PM Vishwakarma. All rights reserved."';

export const fact = (value, sourceUrl, publishedOn, dateBasis, locator, quote) => ({
  value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn: VERIFIED,
});
/** A clause of the implementation guidelines PDF. */
export const guide = (value, locator, quote) => fact(value, URLS.guidelines, null, GUIDE_BASIS, locator, quote);
/** A portal page that prints no date. */
export const portal = (value, url, locator, quote) => fact(value, url, null, PAGE_BASIS, locator, quote);

export const SAFETY_WARNINGS = Object.freeze([
  'PM Vishwakarma registration has no fee. The guidelines say the cost of enrolment, registration and the certificate and ID card is borne by the Government. Do not pay anyone to register you or to "release" a toolkit.',
  'The toolkit benefit is an e-voucher for buying tools from designated centres, not cash and not a free handed-over kit, even though one portal page calls it a "grant".',
  'The credit part of the scheme is a loan (5% concessional rate per the guidelines), not a grant.',
  'Do not share OTPs, passwords or bank PINs with anyone claiming to process a Vishwakarma toolkit. This service does not collect Aadhaar, bank details, OTPs or original documents.',
  'No application window with dates was found on an official notice. Nothing here says that registration is open today; confirm at a Common Service Centre or the helpline.',
]);

export const OFFICIAL_LINKS = Object.freeze([
  { url: URLS.portal, purpose: 'PM Vishwakarma portal: scheme information, login routes for applicants and Common Service Centres. Not used here as a registration link.', httpStatusOn20261207: 200 },
  { url: URLS.faq, purpose: 'Portal FAQ: eligibility, documents, who to approach for help.', httpStatusOn20261207: 200 },
  { url: URLS.contact, purpose: 'Portal contact page: toll-free helpline and state nodal officer details.', httpStatusOn20261207: 200 },
  { url: URLS.guidelines, purpose: 'Guidelines for Implementation (PDF), the primary rules document.', httpStatusOn20261207: 200 },
]);

const related = [
  { directory: '#2439', id: 'pm-vishwakarma-toolkit', note: 'The general toolkit record is in the asset-benefit directory; this record adds eligibility, registration and redemption steps.' },
  { directory: '#2492', id: 'pm-vishwakarma-tailor-darzi', note: 'Tailor-trade facts are in the sewing machine records.' },
];

export const PM_VISHWAKARMA_RECORDS = [
  {
    id: 'pmv-eligibility-and-registration',
    name: 'PM Vishwakarma: who is eligible, how registration and verification work',
    kind: 'central_scheme',
    scheme: 'PM Vishwakarma',
    benefitType: 'service',
    regions: ['central'],
    audiences: ['artisan'],
    administeringBody: 'Ministry of Micro, Small and Medium Enterprises (nodal), with the Ministry of Skill Development and Entrepreneurship and the Department of Financial Services',
    geographicCoverage: 'Nationwide',
    programme: { period: 'up to 2027-28 per the guidelines', statusKnownOn: '2026-09-16', historical: false },
    application: {
      route: 'csc_or_portal_unconfirmed',
      selfRegistration: 'conflicting_sources',
      window: null,
      note: 'The guidelines (Para 5.1.3) allow enrolment through a CSC or by self-application on the portal; the PIB backgrounder of 16 Sep 2026 says applications are through CSCs only. Which applies today was not confirmed. The home page says the 30 lakh registration target was achieved in September 2025. No dated notice of an open window was found: applications window not announced.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related,
    facts: {
      eligibleApplicant: guide(
        'An artisan working with hands and tools in one of the listed family-based traditional trades, in the unorganised sector, on a self-employment basis, may register.',
        'Para 4 Eligibility, (i)',
        'engaged in one of the family-based traditional trades specified in Para 2.3',
      ),
      minimumAge: guide(
        'The minimum age is 18 years on the date of registration.',
        'Para 4 Eligibility, (ii)',
        'The minimum age of the beneficiary should be 18 years on the date of registration.',
      ),
      priorLoanRestriction: guide(
        'The person must be engaged in the trade on the registration date and must not have taken loans under similar Central or State self-employment credit schemes, such as PMEGP, PM SVANidhi or MUDRA, in the past 5 years. Fully repaid MUDRA and SVANidhi borrowers are eligible. The 5 years run from the loan sanction date.',
        'Para 4 Eligibility, (iii)',
        'the beneficiaries of MUDRA and SVANidhi who have fully repaid their loan, will be eligible under PM Vishwakarma',
      ),
      pmegpInteraction: portal(
        'A person who has taken a PMEGP loan cannot apply; an outstanding PM SVANidhi or MUDRA loan also bars an application. A PM Vishwakarma beneficiary can take PMEGP only after repaying the PM Vishwakarma loan.',
        URLS.faq, 'FAQ 24 and FAQ 25',
        'A person who has availed PMEGP loan cannot apply for PM Vishwakarma.',
      ),
      oneMemberPerFamily: guide(
        'Registration and benefits are limited to one family member. A family means husband, wife and unmarried children.',
        'Para 4 Eligibility, (iv)',
        'restricted to one member of the family',
      ),
      governmentService: guide(
        'A person in government service, and that person\'s family members, are not eligible.',
        'Para 4 Eligibility, (v)',
        'A person in government service and his/her family members shall not be eligible under the Scheme.',
      ),
      routeInGuidelines: guide(
        'Besides people identified from the e-Shram database, any eligible person may enrol through a CSC or by online self-application on the portal.',
        'Para 5.1.3',
        'making an online application through CSCs or online self-application on the PM Vishwakarma Portal',
      ),
      routeInPib2026: fact(
        'The September 2026 PIB backgrounder says applications can be submitted through Common Service Centres only. This conflicts with the guidelines; the guidelines are older and undated.',
        URLS.pib2026, '2026-09-16', 'Printed on the page: "Posted On: 16 SEP 2026 11:10AM by PIB Delhi".',
        'Section "Registration"',
        'Applications can be submitted through Common Service Centres (CSCs) only.',
      ),
      documentsNamed: portal(
        'Registration asks for Aadhaar, mobile number, bank details and ration card. Without a ration card, Aadhaar numbers of all family members are asked. Without a bank account, the CSC helps open one. These are shown at the CSC; this service does not collect them.',
        URLS.faq, 'FAQ 7',
        'bank details, ration card mandatorily for the registration',
      ),
      noFee: guide(
        'There is no fee for enrolment. The Government bears the cost of enrolment through a CSC, registration and the certificate and ID card.',
        'Para 5.1.5',
        'There shall be no fee or charge for enrolment under PM Vishwakarma.',
      ),
      localVerification: guide(
        'Stage 1 is verification by the head of the Gram Panchayat or the executive head of the Urban Local Body, who checks the person is traditionally engaged in the trade and that only one person per family is covered.',
        'Para 5.2.1 Stage 1',
        'has been traditionally engaged in the trade on self-employment basis',
      ),
      districtVetting: guide(
        'Stage 2 is vetting and recommendation by the District Implementation Committee.',
        'Para 5.2.2 Stage 2',
        'The second step of verification will be done by the District Implementation Committee',
      ),
      finalApproval: guide(
        'Stage 3 is final approval by the Screening Committee in each State or UT. Approved people receive a digital ID, certificate and ID card.',
        'Para 5.2.3 Stage 3 and Para 6.1',
        'The final approval for registration of beneficiaries shall be accorded by the Screening Committee',
      ),
      programmePeriod: guide(
        'The scheme is planned for five years, up to 2027-28.',
        'Para 1.6',
        'PM Vishwakarma will be initially implemented for five years up to 2027-28.',
      ),
      registrationTarget: portal(
        'The portal home page says the target of 30 lakh registrations was already achieved in September 2025. It does not say whether new registrations are accepted.',
        URLS.portal, 'Key indicators block',
        'Target Already Achieved In September 2025',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the portal pages, the Guidelines for Implementation and the PIB backgrounder of 16 Sep 2026.' }],
  },
  {
    id: 'pmv-training-and-toolkit-redemption',
    name: 'PM Vishwakarma: skill assessment, training and how the toolkit e-voucher is issued',
    kind: 'central_scheme',
    scheme: 'PM Vishwakarma',
    benefitType: 'e-voucher',
    regions: ['central'],
    audiences: ['artisan'],
    administeringBody: 'Ministry of Micro, Small and Medium Enterprises, with the Ministry of Skill Development and Entrepreneurship for training',
    geographicCoverage: 'Nationwide',
    programme: { period: 'up to 2027-28 per the guidelines', statusKnownOn: '2026-09-16', historical: false },
    application: {
      route: 'registered_beneficiaries_only',
      selfRegistration: 'not_applicable',
      window: null,
      note: 'The toolkit incentive is given to a registered beneficiary after skill assessment; there is no separate toolkit application in the sources read. The list of designated centres where the e-voucher can be used was not found on any official page read: not announced.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related,
    facts: {
      skillAssessmentFirst: guide(
        'Skill assessment is the first step after registration. It happens when the person reports at the training centre, before Basic Training, and the list of assessed people goes to MoMSME so the toolkit incentive can be given.',
        'Para 3.2.1.1',
        'so that toolkit incentive can be provided',
      ),
      toolkitRule: guide(
        'A toolkit incentive of up to Rs. 15,000 is given after skill assessment at the start of Basic Training, through e-RUPI or e-vouchers used at designated centres to buy improved toolkits.',
        'Para 3.3 (i)',
        'e-RUPI/ e-vouchers which can be utilized at designated centres to procure improved toolkits',
      ),
      portalWording: portal(
        'One portal page lists the toolkit incentive as "Rs 15,000 grant". The guidelines describe e-vouchers for buying tools, so treat it as a voucher, not cash.',
        URLS.portal, 'Scheme Benefits, item 3',
        'Toolkit Incentive: Rs 15,000 grant',
      ),
      notWithoutTraining: portal(
        'The portal FAQ says the toolkit incentive is not given without taking part in skill training: it follows skill verification at the start of Basic Training.',
        URLS.faq, 'FAQ 17',
        'No, a toolkit incentive of upto Rs. 15,000 will be provided to the beneficiary after Skill Verification at the start of Basic Training.',
      ),
      basicTraining: guide(
        'Basic Training is about 40 hours over 5 to 7 days. Advanced Training of 15 days or 120 hours is optional and open only after Basic Training.',
        'Para 3.2.1.3 and Para 3.2.2.1',
        'Basic Training will be of about 40 hours, over 5-7 days',
      ),
      stipend: guide(
        'A training stipend of Rs. 500 per day is paid for Basic and Advanced Training, credited to the bank account by DBT after training completion and certification.',
        'Para 3.2.3',
        'eligible to receive a training stipend of Rs. 500 per day',
      ),
      toolkitManuals: fact(
        'PIB says toolkit manuals were released with the toolkit incentive, as a list of essential tools and equipment. The manuals were not found on the portal pages read, so no tool-by-tool list is recorded.',
        URLS.pib2025, '2025-09-16', 'Printed on the document: "16 September, 2025".',
        'Section "Toolkit Incentive"',
        'toolkit manuals were also released',
      ),
      toolkitProgress: fact(
        'As of 15 September 2026, more than 18.16 lakh artisans had received toolkits.',
        URLS.pib2026, '2026-09-16', 'Printed on the page: "Posted On: 16 SEP 2026 11:10AM by PIB Delhi".',
        'Section "Progress under PM Vishwakarma"',
        'more than 18.16 lakh had received toolkits',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the Guidelines for Implementation, FAQ and two PIB documents.' }],
  },
  {
    id: 'pmv-help-and-grievance',
    name: 'PM Vishwakarma: where to get help and how grievances are handled',
    kind: 'central_scheme',
    scheme: 'PM Vishwakarma',
    benefitType: 'service',
    regions: ['central'],
    audiences: ['artisan'],
    administeringBody: 'Ministry of Micro, Small and Medium Enterprises (MSME Development and Facilitation Offices, District Industries Centres)',
    geographicCoverage: 'Nationwide',
    programme: { period: null, statusKnownOn: '2026-09-16', historical: false },
    application: {
      route: 'assistance_only',
      selfRegistration: 'not_applicable',
      window: null,
      note: 'Help and grievance routes only. Numbers and e-mail addresses were copied from the pages, not called or written to.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related,
    facts: {
      whereToGetHelp: portal(
        'The portal FAQ says to visit the nearest Common Service Centre, MSME-DFO or District Industries Centre, or write to the scheme e-mail address.',
        URLS.faq, 'FAQ 20',
        'You can visit your nearest Common Service Centres',
      ),
      schemeEmail: portal(
        'The scheme e-mail address on the FAQ page is pm-vishwakarma@dcmsme.gov.in.',
        URLS.faq, 'FAQ 20',
        'pm-vishwakarma@dcmsme.gov.in',
      ),
      helpline: portal(
        'The Contact Us page lists a toll-free helpline.',
        URLS.contact, 'Helpline block',
        'Telephone : 18002677777 and 17923',
      ),
      stateNodalOfficers: portal(
        'The Contact Us page links a list of nodal officers for all States and UTs. The list itself was not read, so no officer is named here.',
        URLS.contact, 'State Contacts block',
        'List of nodal officers details of all States/UTs',
      ),
      grievanceRoute: guide(
        'The District Implementation Committee is to take appropriate action on grievances of beneficiaries and share feedback. DFOs of MoMSME work in close coordination with it.',
        'Para 8.3 (xi)',
        'Take appropriate action on grievances of beneficiaries related to the Scheme',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the portal FAQ, Contact Us page and the guidelines.' }],
  },
];

/** What was looked for and not found, so a gap is not mistaken for an omission. */
export const NOT_FOUND = Object.freeze([
  'A dated official notice that registration is open or closed.',
  'A list of designated centres where the toolkit e-voucher can be used.',
  'A tool-by-tool list per trade (see #2514 for what is and is not published).',
  'The list of State and UT nodal officers (linked, not read).',
]);

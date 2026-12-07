/**
 * @file issue2491PmegpMarginMoneyData.js
 * @description Source-grounded records for the Prime Minister's Employment Generation Programme (PMEGP): new-unit conditions,
 * project cost, own contribution, category and area subsidy, bank appraisal, training and lock-in (#2491).
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from
 * the PMEGP portal at pmegp.msme.gov.in (a Ministry of MSME site; its pages say they are designed and hosted by Indian Bank), the
 * Ministry of MSME "Schemes for MSMEs 2025-26" booklet, and PIB releases of 1 Aug 2024, 5 Dec 2025 and 11 Mar 2026.
 * `publishedOn: null` means no publication date is printed; `dateBasis` then says what is printed. `quote` is a short verbatim
 * phrase (25 words or fewer) that was machine-checked against the fetched text.
 *
 * NOT READ: the KVIC e-portal named in the issue (kviconline.gov.in) and the revised guidelines of 07-12-2023 hosted there could not
 * be reached from the fetching machine on 2026-12-07 (DNS lookup failed on repeated attempts, including through a second resolver),
 * so nothing was taken from them. Rules are taken from the pages that were reachable. A figure that only the guidelines carry
 * (for example the exact EDP duration for each project size) is therefore absent, not guessed.
 *
 * PMEGP is a loan-linked subsidy. It is not free machinery and not a grant paid to the person. All records are `pending_review`.
 * No application window is recorded: PMEGP takes applications through a portal and prints no dated window.
 */

import { BENEFIT_TYPES as BASE_BENEFIT_TYPES } from './issue2492SewingMachineAssistanceData.js';

export const VERIFIED = '2026-12-07';

export const BENEFIT_TYPES = Object.freeze({
  ...BASE_BENEFIT_TYPES,
  'credit-linked-subsidy': 'A bank loan pays for the project; the Government adds a one-time margin money subsidy that is held in a locked account for three years. It is not free machinery and not cash handed to you.',
});

export const URLS = Object.freeze({
  portal: 'https://pmegp.msme.gov.in/',
  terms: 'https://pmegp.msme.gov.in/Home/TermsAndConditions',
  booklet: 'https://www.msme.gov.in/static/uploads/2025/06/a42b2a428d7b1df097c82ce23a990657.pdf',
  pib2024: 'https://www.pib.gov.in/PressReleseDetailm.aspx?PRID=2040257&reg=48&lang=2',
  pib2026: 'https://www.pib.gov.in/PressReleseDetailm.aspx?PRID=2238242&reg=3&lang=1',
});

export const fact = (value, sourceUrl, publishedOn, dateBasis, locator, quote) => ({
  value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn: VERIFIED,
});
const PORTAL_BASIS = 'No publication date printed. The page footer prints "All Rights Reserved by INDIAN BANK" and no update date.';
const portal = (value, url, locator, quote) => fact(value, url, null, PORTAL_BASIS, locator, quote);
const BOOKLET_BASIS = 'No publication date printed. The cover prints "Schemes for MSMEs 2025-26".';
const booklet = (value, locator, quote) => fact(value, URLS.booklet, null, BOOKLET_BASIS, locator, quote);
const pib2024 = (value, locator, quote) => fact(value, URLS.pib2024, '2024-08-01', 'Printed on the page: "Posted On: 01 AUG 2024 4:58PM by PIB Delhi".', locator, quote);
const pib2026 = (value, locator, quote) => fact(value, URLS.pib2026, '2026-03-11', 'Printed on the page: "Posted On: 11 MAR 2026 4:22PM by PIB Delhi".', locator, quote);

export const SAFETY_WARNINGS = Object.freeze([
  'PMEGP is a bank loan with a margin money subsidy. It does not give free machinery or cash. The subsidy is held in a locked account for three years.',
  'The portal terms say KVIC, KVIB, DIC, the Coir Board and implementing agencies have not authorised any consultant, middleman or private agency to guarantee approvals. Do not pay anyone for an approval.',
  'Exaggerating the project cost to get a higher subsidy is prohibited under the portal terms.',
  'Do not share OTPs or passwords. This service does not collect Aadhaar, bank details, OTPs or original documents; the official portal does its own Aadhaar authentication.',
  'No dated notice of an application window was found, and a scheme being described as running is not a promise of approval. A bank decides whether to lend.',
]);

export const OFFICIAL_LINKS = Object.freeze([
  { url: URLS.portal, purpose: 'PMEGP portal on msme.gov.in: eligibility, application and login routes. Not used here as an application link.', httpStatusOn20261207: 200 },
  { url: URLS.terms, purpose: 'PMEGP portal terms: eligibility, training, subsidy lock-in, grievance and caution notice.', httpStatusOn20261207: 200 },
  { url: URLS.booklet, purpose: 'Ministry of MSME "Schemes for MSMEs 2025-26" booklet (PDF), PMEGP pages 2 to 5.', httpStatusOn20261207: 200 },
]);

const related = [
  { directory: '#2490', id: 'pmv-eligibility-and-registration', note: 'PM Vishwakarma bars a person who took a PMEGP loan in the past 5 years; PM Vishwakarma beneficiaries may take PMEGP only after repaying the PM Vishwakarma loan.' },
];

export const PMEGP_RECORDS = [
  {
    id: 'pmegp-new-unit-conditions',
    name: 'PMEGP: who can set up a new micro-enterprise and which assets count',
    kind: 'central_scheme',
    scheme: 'PMEGP',
    benefitType: 'credit-linked-subsidy',
    regions: ['central'],
    audiences: ['entrepreneur'],
    administeringBody: 'Ministry of Micro, Small and Medium Enterprises, implemented by the Khadi and Village Industries Commission (KVIC) as the single nodal agency',
    geographicCoverage: 'Nationwide, rural and urban',
    programme: { period: null, statusKnownOn: '2026-03-11', historical: false },
    application: {
      route: 'online_portal',
      selfRegistration: 'portal_account',
      window: null,
      note: 'Applications are made on the PMEGP portal. No dated window is printed: applications window not announced. The portal home page also offers an offline application form submitted to the nearest implementing agency office, while the terms page says applications must be online only; the two were not reconciled.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related,
    facts: {
      applicant: portal(
        'Any individual above 18 years of age can apply for a new enterprise. There is no income ceiling.',
        URLS.portal, 'Scheme Guidelines, Eligibility Conditions of Beneficiaries, new enterprises',
        'There will be no income ceiling for assistance for setting up projects under PMEGP.',
      ),
      education: portal(
        'For a project above Rs. 10 lakh in manufacturing or above Rs. 5 lakh in business or service, the applicant needs at least VIII standard pass.',
        URLS.portal, 'Scheme Guidelines, Eligibility Conditions of Beneficiaries',
        'should possess at least VIII standard pass educational qualification',
      ),
      newProjectsOnly: portal(
        'Assistance is for new projects only. Existing units, and units that already took a Government subsidy under another scheme, are not eligible.',
        URLS.portal, 'Scheme Guidelines, Eligibility Conditions of Beneficiaries',
        'Assistance under the Scheme is available only for new projects sanctioned specifically under the PMEGP.',
      ),
      assetRequired: portal(
        'A project without capital expenditure (assets bought) is not eligible. The cost of land cannot be included in the project cost.',
        URLS.portal, 'Scheme Guidelines, Other eligibility conditions for PMEGP (New units)',
        'Projects without Capital Expenditure are not eligible for Financing under the Scheme.',
      ),
      shedAndRent: portal(
        'A ready-built shed, or a long-lease or rented workshed, can be counted in the project cost, but only for a maximum of 3 years of rent or lease.',
        URLS.portal, 'Scheme Guidelines, Other eligibility conditions for PMEGP (New units)',
        'to be included in the project cost calculated for a maximum period of 3 years only',
      ),
      oneFamilyMember: portal(
        'Only one person per family can get assistance for a new enterprise. Family means self, spouse and unmarried children.',
        URLS.portal, 'Scheme Guidelines, Note under new units',
        'Only one person from one family is eligible for obtaining financial assistance for setting up of new enterprise under PMEGP.',
      ),
      udyam: portal(
        'Every new unit must be registered on the Udyam portal before physical verification and before the margin money is adjusted in the loan account.',
        URLS.portal, 'Scheme Guidelines, Other eligibility conditions for PMEGP (New units)',
        'mandatorily registered under Udyam Portal before Physical Verification of the Unit',
      ),
      negativeList: portal(
        'Businesses related to slaughtered meat, intoxicants, tobacco products, restricted plastic products and certain plantation or cultivation activities are not eligible.',
        URLS.terms, 'Section 4 Project Restrictions (Negative List)',
        'Businesses related to slaughtered meat, intoxicants, tobacco products',
      ),
      tradingAndTransport: portal(
        'Trading outlets are allowed only in listed cases, with a Rs. 20 lakh project cap, and transport projects (for example a cab) are allowed with a 10% ceiling in most areas.',
        URLS.portal, 'Scheme Guidelines, Trading activities and Transport activities',
        'The maximum cost of the project for Business / Trading activities',
      ),
      aadhaarOnPortal: portal(
        'The portal terms say giving an Aadhaar number is mandatory on the official portal and is authenticated with UIDAI. This service never collects it.',
        URLS.terms, 'Section 2 Eligibility and Registration',
        'Providing Aadhaar number is mandatory and will be authenticated with UIDAI.',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the PMEGP portal and its terms page.' }],
  },
  {
    id: 'pmegp-subsidy-cost-and-lock-in',
    name: 'PMEGP: project cost, own contribution, margin money subsidy, bank appraisal and lock-in',
    kind: 'central_scheme',
    scheme: 'PMEGP',
    benefitType: 'credit-linked-subsidy',
    regions: ['central'],
    audiences: ['entrepreneur'],
    administeringBody: 'Ministry of Micro, Small and Medium Enterprises, implemented by KVIC; loans are sanctioned by banks',
    geographicCoverage: 'Nationwide, rural and urban',
    programme: { period: null, statusKnownOn: '2026-03-11', historical: false },
    application: {
      route: 'bank_loan_via_portal',
      selfRegistration: 'portal_account',
      window: null,
      note: 'The subsidy follows a bank loan; it is not applied for separately. No dated window is printed: applications window not announced. The revised guidelines of 07-12-2023 could not be reached, so the guideline clauses are not cited; figures come from PIB and the Ministry booklet.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related,
    facts: {
      generalRate: pib2024(
        'General category: margin money subsidy of 25% of project cost in rural areas and 15% in urban areas.',
        'Reply text, paragraph on PMEGP assistance',
        'General Category beneficiaries with Margin Money (MM) subsidy of 25% of the project cost in rural areas and 15% in urban areas.',
      ),
      specialRate: pib2024(
        'Special categories (SC, ST, OBC, minorities, women, ex-servicemen, physically handicapped, transgender, North Eastern Region, hill and border areas, aspirational districts): 35% in rural areas and 25% in urban areas.',
        'Reply text, paragraph on PMEGP assistance',
        'the Margin Money subsidy is 35% in rural areas and 25% in urban areas',
      ),
      projectCostCap: pib2024(
        'The maximum project cost is Rs. 50 lakh in the manufacturing sector and Rs. 20 lakh in the service sector. Above that, the extra cost gets no subsidy.',
        'Reply text, paragraph on PMEGP assistance',
        'The maximum cost of project is Rs. 50 lakhs in the manufacturing sector and Rs. 20 lakhs in the service sector.',
      ),
      ownContribution: pib2024(
        'Own contribution: 5% of project cost for Special Category and 10% for General Category.',
        'Reply text, paragraph on PMEGP assistance',
        'own contribution of beneficiaries under Special Category is 05% and 10% for General Category beneficiaries',
      ),
      bankShare: booklet(
        'If the loan is approved, the bank sanctions and releases the balance of 90 to 95% of the total project cost.',
        'PMEGP section, page 03',
        'Banks sanction and release the balance amount of 90 to 95% of the total project cost',
      ),
      notFreeMachinery: booklet(
        'The booklet calls PMEGP a credit-linked subsidy programme for new micro-enterprises in the non-farm sector, so the subsidy sits on top of a bank loan.',
        'PMEGP section, page 02',
        'Credit linked subsidy program for setting up new micro-enterprise in non-farm sector.',
      ),
      bankAppraisal: portal(
        'Banks evaluate project viability on their own. The portal does not guarantee a sanction.',
        URLS.terms, 'Section 6 Financial Terms and Subsidy Lock-in',
        'Banks will independently evaluate project viability.',
      ),
      lockIn: portal(
        'The margin money subsidy stays locked for 3 years and may be refunded under specified conditions.',
        URLS.terms, 'Section 6 Financial Terms and Subsidy Lock-in',
        'Margin Money subsidy remains locked for 3 years and may be refunded under specified conditions.',
      ),
      training: portal(
        'Entrepreneurship Development Programme (EDP) training is mandatory before loan release unless exempted. Physical verification with geo-tagging may be done.',
        URLS.terms, 'Section 5 Training and Physical Verification',
        'Mandatory EDP training is required before loan release unless exempted.',
      ),
      trainingExemption: pib2024(
        'No mandatory EDP for a project cost up to Rs. 2 lakh, and a shorter training of up to 5 days for projects up to Rs. 5 lakh.',
        'Reply text, list of steps taken',
        'No mandatory EDP for project cost up to Rs. 2 lakh',
      ),
      secondLoan: pib2024(
        'A second loan for upgrading existing PMEGP, REGP or MUDRA units has a cap of Rs. 1 crore for manufacturing and Rs. 25 lakh for service, with a subsidy of 15% (20% for NER and hill States).',
        'Reply text, paragraph on 2nd loan',
        'Eligible subsidy on 2 nd loan for all categories is 15% of project cost (20% for NER & Hill States).',
      ),
      ceilingUnderReview: pib2026(
        'A parliamentary standing committee (report presented in March 2026) called the Rs. 50 lakh manufacturing ceiling outdated and recommended raising it. This is a recommendation, not a change; no revised ceiling was found.',
        'Section on PMEGP, key recommendations',
        'Revise the project-cost ceiling upward from ₹50 lakh with periodic indexation to inflation',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from PIB (Aug 2024, Mar 2026), the Ministry booklet and the portal terms.' }],
  },
  {
    id: 'pmegp-application-and-grievance',
    name: 'PMEGP: how to apply, fraud warning and grievance route',
    kind: 'central_scheme',
    scheme: 'PMEGP',
    benefitType: 'service',
    regions: ['central'],
    audiences: ['entrepreneur'],
    administeringBody: 'Ministry of Micro, Small and Medium Enterprises, implemented by KVIC; applications handled by KVIC, KVIB, DIC and Coir Board offices',
    geographicCoverage: 'Nationwide',
    programme: { period: null, statusKnownOn: '2026-03-11', historical: false },
    application: {
      route: 'online_portal',
      selfRegistration: 'portal_account',
      window: null,
      note: 'Steps and the grievance route are described from the pages read. The document checklist, the helpdesk numbers and the notification list are loaded by the portal after the page opens and were not read: not found.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related,
    facts: {
      onlineRoute: booklet(
        'The Ministry booklet says the online application form on the e-portal is mandatory for individuals, and SMS or e-mail alerts are sent at each stage.',
        'PMEGP section, page 04',
        'Online application form is mandatory for individuals on the e-portal.',
      ),
      onlineOnlyTerms: portal(
        'The portal terms say applications must be submitted online only and that uploaded documents must be genuine.',
        URLS.terms, 'Section 3 Online Application Process and User Accounts',
        'Applications must be submitted online only.',
      ),
      offlineForm: portal(
        'The portal home page also lists an offline application form in regional languages, to be given to the nearest implementing agency office. This differs from the terms page.',
        URLS.portal, 'Scheme Guidelines, Offline Application Form in Regional Languages note',
        'The offline application form should be submitted to the nearest office of respective Implementing Agency.',
      ),
      caution: portal(
        'No consultant, middleman, franchisee or private agency is authorised to guarantee PMEGP approvals. Do not pay unauthorised persons.',
        URLS.terms, 'Section 11 Caution Notice',
        'have not authorized any consultant, middleman, franchisee or private agency to guarantee PMEGP approvals',
      ),
      signboard: portal(
        'After set-up, a bilingual signboard must be displayed at the project site.',
        URLS.terms, 'Section 7 Post-Setup Obligations',
        'A bilingual signboard must be prominently displayed at the project site',
      ),
      grievance: portal(
        'Complaints can be filed on the online grievance portal; the terms say efforts are made to act within 48 hours. This is an aim, not a guarantee.',
        URLS.terms, 'Section 8 Grievance Redressal',
        'Efforts are made to act upon complaints within 48 hours.',
      ),
      operatingIn2026: pib2026(
        'PMEGP is operating: the Committee report says it was allocated Rs. 4,500 crore in BE 2026-27, up from Rs. 2,954 crore in BE 2025-26. It also recommends rolling out a "PMEGP 2.0" single-window portal; whether that has happened was not found.',
        'Section on PMEGP',
        'has been allocated ₹4,500 crore in BE 2026-27',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the portal terms, the Ministry booklet and PIB.' }],
  },
];

/**
 * The rates and caps the cost illustration uses, as numbers. Each entry names the fact it comes from; the engine uses the
 * numbers only while that fact can be shown (official source, recent verification).
 */
export const RATE_TABLE = Object.freeze({
  subsidyPercent: Object.freeze({
    general: Object.freeze({ rural: 25, urban: 15, factRef: { recordId: 'pmegp-subsidy-cost-and-lock-in', field: 'generalRate' } }),
    special: Object.freeze({ rural: 35, urban: 25, factRef: { recordId: 'pmegp-subsidy-cost-and-lock-in', field: 'specialRate' } }),
  }),
  projectCostCapLakh: Object.freeze({ manufacturing: 50, service: 20, factRef: { recordId: 'pmegp-subsidy-cost-and-lock-in', field: 'projectCostCap' } }),
  ownContributionPercent: Object.freeze({ general: 10, special: 5, factRef: { recordId: 'pmegp-subsidy-cost-and-lock-in', field: 'ownContribution' } }),
});

export const NOT_FOUND = Object.freeze([
  'The revised PMEGP guidelines of 07-12-2023 and the KVIC e-portal named in the issue (host not reachable from the fetching machine).',
  'A document checklist for applicants (the portal loads it after the page opens).',
  'Exact EDP training duration per project size from the guidelines.',
  'A dated notice that applications are open or closed, and whether a "PMEGP 2.0" portal is live.',
  'Helpdesk numbers and the notification list (loaded by the portal after the page opens).',
]);

/**
 * @file issue2453PmayGAwaasSoftData.js
 * @description Versioned, source-grounded records for the PMAY-G beneficiary list and AwaasSoft status lookup walkthrough (#2453):
 * which official pages show registration, Permanent Wait List, sanction, instalment and construction data; who is in the list and how it is
 * ranked; the sanction and benefit rules; and what to do when a name is missing or a record is wrong.
 *
 * Every fact is { value, sourceUrl, publishedOn, publishedBasis, locator, quote, lastVerifiedOn }. Sources fetched and read on 2026-12-07:
 * the PMAY-G portal home page (footer "Last Updated: 26/11/2026"), the "Framework for Implementation of PMAY-G (2022)" linked from the
 * portal as "PMAY-G Guidelines (English)", the Ministry letter on deletion of ineligible households found in the Awaas+ 2024 survey
 * (dated "November 2025", day not printed), and the portal's AwaasPlus 2024 information page. `quote` is a short verbatim excerpt;
 * `locator` names the clause and, for PDFs, the PDF page counted from the first page (the cover). Records are `pending_review`.
 *
 * Honest limits: the 2022 Framework is what the portal links as the guidelines; the home page does not restate the unit assistance amount, so
 * the amount is shown as "per the 2022 Framework" and is not confirmed as the present-day figure. No page was signed in to, so no individual
 * beneficiary record, status label or list entry was read. No window for new applications is announced by the sources read.
 */

const V = '2026-12-07';
const HOME = 'https://pmayg.dord.gov.in/';
const HOME_BASIS = 'Page footer prints "Last Updated: 26/11/2026".';
const FFI = 'https://pmayg.dord.gov.in/netiayHome/Uploaded/Guidelines-English_Book_Final.pdf';
const FFI_BASIS = 'Cover prints "(2022)"; no day is printed.';
const DEL = 'https://pmayg.dord.gov.in/netiay/writereaddata/Circulars/Deletion%20guidelines%20and%20SOP%2024.11.2025.pdf';
const DEL_BASIS = 'Letter prints "Dated: November 2025"; no day is printed. The portal lists it as 28/08/2026.';
const APP = 'https://pmayg.dord.gov.in/infoapp.html';
const APP_BASIS = 'The page prints no publication or update date.';

const f = (value, sourceUrl, publishedOn, publishedBasis, locator, quote) => ({ value, sourceUrl, publishedOn, publishedBasis, locator, quote, lastVerifiedOn: V });
const home = (value, locator, quote) => f(value, HOME, '2026-11-26', HOME_BASIS, locator, quote);
const ffi = (value, locator, quote) => f(value, FFI, null, FFI_BASIS, locator, quote);
const del = (value, locator, quote) => f(value, DEL, null, DEL_BASIS, locator, quote);
const app = (value, locator, quote) => f(value, APP, null, APP_BASIS, locator, quote);
const gap = (topic, note) => ({ topic, status: 'not_specified_in_sources_read', note, checkedOn: V });
const noWindow = { status: 'not_applicable', opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, note: 'A guide topic. No official notice of an application window was read; do not present any as open.' };

const rec = (id, name, kind, facts, gaps, summary) => ({
  id, name, kind, status: 'current_scheme_document',
  implementingBody: 'Ministry of Rural Development (Department of Rural Development), with State/UT governments, District, Block and Gram Panchayat levels, under PMAY-G',
  schemeYears: 'PMAY-G (Framework for Implementation 2022; Awaas+ 2024 survey phase 2024-2029 as described in the Ministry letter)',
  sourceUrl: FFI, publishedOn: null, lastVerifiedOn: V, reviewStatus: 'pending_review', version: 1,
  application: noWindow, timelines: {}, facts, gaps, history: [{ version: 1, at: V, summary }],
});

export const OFFICIAL_LOOKUP_LINKS = Object.freeze({
  portalHome: HOME,
  trackApplication: 'https://awaassoft.pmayg.dord.gov.in/netiay/Benificiary.aspx',
  fundTransferOrderTracking: 'https://awaassoft.pmayg.dord.gov.in/netiay/fto_transaction_details.aspx',
  permanentWaitList: 'https://report.pmayg.dord.gov.in/netiay/SECCReport/report_categorywiseseccverification.aspx',
  instalmentDetails: 'https://report.pmayg.dord.gov.in/netiay/FinancialProgressReport/UnitAssistance_InstallmentDetails.aspx',
  contact: 'https://pmayg.dord.gov.in/netiayHome/contact.aspx',
  grievancePortal: 'https://pgportal.gov.in/',
});

export const PMAYG_RECORDS = [
  rec('pmayg-lookup-tools', 'Where to look up a PMAY-G name, sanction and payments', 'lookup', {
    serviceFlow: home(
      `The portal home page shows a three-step citizen flow: check eligibility, track your application in the Permanent Wait List, and view sanction and payment through Fund Transfer Orders. Track Application opens ${OFFICIAL_LOOKUP_LINKS.trackApplication}.`,
      'Home page, "Citizen Services & Progressive Journey"', 'Check your verification status and sanction progress in the official Permanent Wait List'),
    waitListReport: home(
      `The home page lists "Panchayat Wise Permanent Wait List" (${OFFICIAL_LOOKUP_LINKS.permanentWaitList}) among its most frequently used services.`,
      'Home page footer, "List of PMAY-G Most Frequently Used Services"', 'Panchayat Wise Permanent Wait List'),
    beneficiarySearch: home(
      'The same list includes "Search IAY / PMAY-G Beneficiary Details", "Installment Details", "SECC Family Member Details" and the "Rural Housing FTO Tracking System".',
      'Home page footer, most frequently used services', 'Search IAY / PMAY-G Beneficiary Details'),
    paymentsByDbt: home(
      'The portal describes instalment payments as sent directly to the bank account through Direct Benefit Transfer, trackable through Fund Transfer Orders (FTO).',
      'Home page, "View Sanction & Payment"', 'Track instalment payments sent directly to your bank account via Direct Benefit Transfer'),
    helpline: home(
      'The home page footer prints a citizen helpline: toll-free 1800-11-6446 (Mon-Fri, 9:30 AM to 6:00 PM IST), direct phone 011-23063284 and the e-mail support-pmayg@gov.in.',
      'Home page footer, "Citizen Helpdesk & Support"', '1800-11-6446'),
    sanctionOrderAccess: ffi(
      'The sanction order has a PMAY-G ID and QR code; the beneficiary can collect it from the Block Office or download it from the PMAY-G website using the PMAY-G ID.',
      'Clause 5.3.2, PDF page 33', 'download it from the PMAY-G website using his PMAY-G ID'),
    firstInstalmentTiming: ffi(
      'The first instalment is to be released electronically to the registered bank or post office account within 7 working days of the sanction order, with an SMS to the beneficiary.',
      'Clause 5.4.1, PDF page 34', 'within a week (7 working days) from the date of issue of sanction order'),
  }, [
    gap('what each status label shows after you enter an ID, and which details the lookup pages ask for', 'No lookup page was opened with an ID, so the fields and status labels are not described. Enter details only on the official gov.in pages; never on any other site.'),
    gap('how often the Permanent Wait List and instalment pages are refreshed', 'No refresh schedule was found.'),
  ], 'Initial record: lookup pages named on the portal home page, helpline, sanction access and first-instalment timing.'),

  rec('pmayg-who-is-in-the-list', 'Who is in the PMAY-G list: eligibility universe, exclusions and the Awaas+ 2024 survey', 'eligibility', {
    universe: ffi(
      'The universe of eligible beneficiaries is houseless households and households in zero, one or two room kutcha-wall and kutcha-roof houses as per SECC data, after exclusions; extra beneficiaries may come from the Awaas+ list.',
      'Clause 4.1.1, PDF page 25', 'all the houseless and households living in zero, one or two room'),
    framework2022Exclusions: ffi(
      'The 2022 Framework filters out households with a pucca wall and/or roof or more than 2 rooms and automatically excludes those meeting any of 13 listed parameters (for example a motorised vehicle, government employee in the household, income tax payer).',
      'Annexure I, PDF page 92', 'households living in houses with more than 2 rooms are filtered out'),
    revisedExclusions202429: del(
      'A Ministry letter says modified exclusion criteria for the 2024-2029 phase were conveyed on 17 August 2025, and lists 10 criteria (including a family member earning more than 15,000 per month). Use the letter for the 2024-29 survey; the 2022 Framework list differs.',
      'Para 2 of the letter, PDF page 1', 'modified exclusion criteria under the PMAY-G for this phase (2024-'),
    flaggedForDeletion: del(
      'Cases flagged for deletion in the Awaas+ 2024 survey include a pucca house, more than 2 rooms, or any of the listed exclusion criteria, based on Surveyor and Checker findings.',
      'Para 2 of the letter, PDF page 1', 'the following cases would be flagged for deletion by the Competent Authority'),
    urbanRuralBoundary: ffi(
      'Households in an area that is notified planning/development area under an Industrial Development Authority or municipal authority (where PMAY-Urban applies) are eligible under PMAY-G only if the house was sanctioned before the area changed from rural to urban.',
      'Clause 4.6.3, PDF page 30', 'only if the house has been sanctioned before the change in status'),
    surveyStatus: home(
      'Circulars on the home page dated September 2026 give States additional time to complete the Awaas+ 2024 household survey (for example Assam 23/09/2026 and Chhattisgarh 10/09/2026), so the survey is still being completed in some States.',
      'Home page, "Circulars & Notifications"', 'Additional time to complete the Awaas+ 2024 household Survey'),
    selfSurveyApp: app(
      'The portal lists the AwaasPlus 2024 Survey application and an SOP for Self Survey and Assisted Survey, with the AadhaarFaceRD application for facial e-KYC. Eligibility and timelines are State-wise; this guide does not announce a registration window.',
      'AwaasPlus 2024 (Survey Information) page', 'SOP - Self Survey and Assisted Survey on Awaas+ 2024 (English)'),
  }, [
    gap('a State-wise survey closing date and whether your State is still enumerating', 'Only the circular titles for some States were read; their letters were not opened. Check the State rural development department.'),
    gap('the Annexure I automatic-inclusion rules under the 2024-29 criteria', 'The Ministry letter of August 2025 was not read; only the 2022 Framework list of automatic inclusion exists in the sources read.'),
  ], 'Initial record: eligibility universe, 2022 and 2024-29 exclusions and the Awaas+ 2024 survey status.'),

  rec('pmayg-ranking-and-waitlist', 'How the Permanent Wait List is ranked, verified and published', 'selection', {
    ranking: ffi(
      'Priority is first assigned by housing deprivation within SC/ST and Others: houseless first, then zero, one and two rooms, in that order.',
      'Clause 4.2.1, PDF page 25', 'Priority will be first assigned on the basis of'),
    deprivationScores: ffi(
      'Within a group, households are ranked by cumulative deprivation score from five equally weighted parameters, including female-headed households with no adult male aged 16-59 and households with a member with disability and no able-bodied adult.',
      'Clause 4.2.2, PDF page 26', 'Households with no adult member between age 16 to 59'),
    tieBreak: ffi(
      'If scores tie, the Gram Sabha ranks first households with widows and next-of-kin of defence/paramilitary/police personnel killed in action, then households with leprosy, cancer or HIV, a single girl child, Forest Rights Act beneficiaries and transgender persons.',
      'Clause 4.4.2, PDF pages 27-28', 'Households with widows and next-of-kin of members'),
    gramSabhaVerifies: ffi(
      'A Gram Sabha verifies the list and deletes households where the inclusion rests on wrong facts, a pucca house was built, a house was allotted under any government scheme, the household permanently migrated or died with no successor; deletions and reasons go into the Gram Sabha minutes.',
      'Clause 4.4.1, PDF page 27', 'shall delete the name of such household'),
    publicised: ffi(
      'After Gram Panchayat-wise disposal of cases, the final Permanent Wait List with a distinct rank per household is published on the Gram Panchayat notice board and entered on the PMAY-G website.',
      'Clause 4.5.4, PDF page 29', 'Permanent Wait List will be entered on the website of PMAY-G'),
    annualSelectList: ffi(
      'The Annual Select List starts from the top of the approved Permanent Wait List and is limited to the target for that category and Gram Panchayat for the year, so a name on the wait list may not be sanctioned that year.',
      'Clause 4.7.1, PDF page 30', 'The Annual Select List shall begin with the top households'),
  }, [
    gap('your own rank or when a particular household will be sanctioned', 'Not stated anywhere; targets are set each year. No sanction can be promised from the list position.'),
  ], 'Initial record: ranking, tie-break, Gram Sabha verification and list publication (clauses 4.2-4.7).'),

  rec('pmayg-benefit-and-sanction', 'Benefit, sanction and instalments as stated in the 2022 Framework', 'benefit', {
    unitAssistance: ffi(
      'Unit assistance is Rs 1.20 lakh in plain areas and Rs 1.30 lakh in Hill States, North-Eastern States, Difficult Areas and IAP districts, for a pucca house. This is the 2022 Framework figure; the portal home page does not restate it, so confirm it with the Block office.',
      'Clause 5.1.1, PDF page 31', 'unit assistance of Rs.1.20 lakh in plain areas and 1.30 lakh in Hill states'),
    toiletAssistance: ffi(
      'Sanctioned houses are also eligible for Rs 12,000 for a toilet from the Swachh Bharat Mission (G), MGNREGS or another dedicated source.',
      'Clause 5.1.3, PDF page 32', 'Rs. 12,000/- for the construction of a toilet'),
    minimumSize: ffi(
      'The minimum size of the house is 25 square metres, including a dedicated area for hygienic cooking.',
      'Clause 5.1.4, PDF page 32', 'The minimum size of a house is to be 25 square meter'),
    womanOwnership: ffi(
      'Allotment is in the name of the woman or jointly with the husband, except for a widower, unmarried or separated person or transgender person; for beneficiaries selected under the disability quota the allotment is only in the name of that person.',
      'Clause 5.3.2, PDF page 33', 'Allotment of house shall be made in the name of the woman'),
    instalments: ffi(
      'There are a minimum of 3 instalments mapped to construction stages, and the first instalment is paid at sanction.',
      'Clause 5.7.1-5.7.2, PDF page 35', 'There shall be a minimum of 3 instalments'),
    completionTime: ffi(
      'Construction should be completed within 12 months from the date of sanction.',
      'Clause 5.6.2, PDF page 35', 'completed within 12 months from the date of sanction'),
    bankLoan: ffi(
      'A willing beneficiary can be facilitated to take a bank loan of up to Rs 70,000.',
      'Contents, clause 6.2.6, PDF page 3', 'Facilitating loan of up to Rs.70,000'),
    noContractor: ffi(
      'The house is to be built by the beneficiary or under their supervision; no contractor may be engaged by the State.',
      'Clause 5.5.1, PDF page 34', 'No contractor should be engaged by the State in construction of houses'),
  }, [
    gap('present-day unit assistance, instalment split by State, and beneficiary contribution', 'The instalment split is decided by each State, and a beneficiary contribution is not stated in the clauses read. Ask the Block office for the State schedule.'),
  ], 'Initial record: benefit and sanction clauses of the 2022 Framework (clauses 5.1-5.7, 6.2.6).'),

  rec('pmayg-name-missing-or-wrong', 'If your name is missing or a record is wrong', 'correction', {
    gramPanchayatLevels: ffi(
      'Grievance redressal is set up at Gram Panchayat, Block, District and State levels with a designated official at each level to dispose of grievances to the complainant\'s satisfaction.',
      'Clause 12.1, PDF page 74', 'There shall be a grievance redressal mechanism set up at different'),
    fifteenDays: ffi(
      'The designated official must dispose of a grievance within 15 days of receiving it.',
      'Clause 12.2, PDF page 74', 'within a period of 15 days from the date of receipt'),
    displayInPanchayat: ffi(
      'Each Panchayat must display the grievance officer\'s name, telephone and address, the procedure and the escalation process; the Framework also asks for awareness of lodging complaints on CPGRAMS (pgportal.gov.in).',
      'Clause 12.3, PDF page 74', 'Awareness also needs to be generated about lodging of complaints on the CPGRAMS'),
    listComplaintWindow: ffi(
      'After the list is publicised for 7 days, there is a 15-day window to complain about deletion or change in ranking without due procedure; complaints go to the Competent Authority (BDO or designated official), then a three-member district Appellate Committee.',
      'Clauses 4.5.1-4.5.3, PDF pages 28-29', 'window period of fifteen days would be provided for submission of complaints'),
    wrongDeletionRestoration: ffi(
      'For a wrong deletion of an otherwise eligible household, the State/UT may send a proposal with reasons to the Ministry for restoration.',
      'Clause 4.6.1, PDF page 29', 'wrong deletion of otherwise eligible household'),
    disputedCases: del(
      'In the Awaas+ 2024 survey deletion module, a disputed case can be recommended for inclusion by the block user, subject to re-verification on the ground using the AwaasPlus 2024 app.',
      'SOP Step 9, PDF page 6', 'recommend the inclusion of an entry categorized as Disputed'),
    ministryComplaints: ffi(
      'Complaints reaching the Ministry through CPGRAMS or otherwise are forwarded to the State Government, which must send an Action Taken Report within one month of receipt.',
      'Clause 12.4, PDF page 74', 'furnish the Action Taken Report to the Ministry'),
    cpgramsLink: home(
      'The portal home page links "Public Grievance" to the central CPGRAMS portal https://pgportal.gov.in/. The appeal and escalation steps after CPGRAMS are in the PMAY grievance directory (issue 2460).',
      'Home page, PMAY-G Navigation', 'Public Grievance'),
  }, [
    gap('the 15-day complaint window dates for your Gram Panchayat list', 'The window applies when each list is published; no current dates were read. Ask the Gram Panchayat or Block office.'),
    gap('a PMAY-G-specific online correction form for a wrong record', 'None was found; the routes above are the ones the sources state. Do not pay anyone to "correct" a list entry.'),
  ], 'Initial record: Gram Panchayat to State grievance levels, list complaint window and wrong-deletion restoration.'),
];

export const SITUATIONS = Object.freeze({
  check_status: { label: 'I want to check my registration, sanction or payment', records: ['pmayg-lookup-tools', 'pmayg-benefit-and-sanction'] },
  name_missing: { label: 'My name is not on the list', records: ['pmayg-who-is-in-the-list', 'pmayg-ranking-and-waitlist', 'pmayg-name-missing-or-wrong'] },
  record_wrong: { label: 'A detail in my record is wrong or I was deleted', records: ['pmayg-name-missing-or-wrong', 'pmayg-ranking-and-waitlist'] },
  how_ranked: { label: 'How is the list ranked and when will I get a house?', records: ['pmayg-ranking-and-waitlist', 'pmayg-benefit-and-sanction'] },
  payment_issue: { label: 'My instalment has not arrived', records: ['pmayg-lookup-tools', 'pmayg-name-missing-or-wrong'] },
});

export const SAFETY_NOTES_2453 = Object.freeze([
  'Civic Help Setu never asks for Aadhaar numbers, bank details, OTPs, passwords or scans of documents. Do not type them here.',
  'Use only the pmayg.dord.gov.in site and its gov.in sub-sites (awaassoft, report) and check the address before you enter anything. There is no fee for the sanction or list entry in the sources read; do not pay agents or middlemen.',
  'A place on the Permanent Wait List does not guarantee a sanction; sanctions follow the yearly target.',
  'No guide can promise approval or restore a name; the Gram Sabha, Competent Authority and Appellate Committee decide.',
]);

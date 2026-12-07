/**
 * @file issue2447PmayStatusCorrectionData.js
 * @description Versioned, source-grounded records for PMAY-U 2.0 application status tracking, documented reasons a case is held or
 * rejected, and the correction path (#2447).
 *
 * Every fact is { value, sourceUrl, publishedOn, publishedBasis, locator, quote, lastVerifiedOn }. Sources fetched and read on 2026-12-07:
 * the PMAY-U 2.0 Scheme Guidelines (cover "September 2024"), the portal FAQ page, the portal home page and the portal's "User Manual for
 * Benificiary Application Entry" PDF. `quote` is a short verbatim excerpt; `locator` names the clause/question and, for PDFs, the PDF page
 * counted from the first page. `publishedOn: null` means no full date is printed; `publishedBasis` says what is printed.
 *
 * Scope: this file does NOT repeat the appeal/grievance levels (see issue2460PmayGrievanceData.js), the document checklists (#2446), the
 * land-title explainer (#2459) or the scheme overview (#2441); it cross-references them. It is not an exhaustive list of rejection reasons:
 * the portal's own rejected-applicant list was linked but its contents were not read, so only reasons stated in official documents appear.
 * Records are `pending_review`.
 */

const V = '2026-12-07';
const G2 = 'https://pmaymis.gov.in/PMAYMIS2_2024/Operational-Guidelines-of-PMAY-U-2.pdf';
const G2_BASIS = 'Cover prints "September 2024"; no day is printed.';
const FAQ = 'https://pmaymis.gov.in/PMAYMIS2_2024/faq.html';
const FAQ_BASIS = 'The FAQ page prints no publication or update date.';
const HOME = 'https://pmaymis.gov.in/PMAYMIS2_2024/PmayDefault.aspx';
const HOME_BASIS = 'The portal home page prints no publication or update date.';
const UM = 'https://pmaymis.gov.in/PMAYMIS2_2024/PDF/UserManual/BeneficairyApplication_for_SoP_27_12_24.pdf';
const UM_BASIS = 'No date is printed in the text; the file name ends "27_12_24".';
export const TRACK_URL = 'https://pmaymis.gov.in/PMAYMIS2_2024/PMAY_SURVEY/TrackApplication.aspx';

const f = (value, sourceUrl, publishedOn, publishedBasis, locator, quote) => ({
  value, sourceUrl, publishedOn, publishedBasis, locator, quote, lastVerifiedOn: V,
});
const g2 = (value, locator, quote) => f(value, G2, null, G2_BASIS, locator, quote);
const faq = (value, locator, quote) => f(value, FAQ, null, FAQ_BASIS, locator, quote);
const home = (value, locator, quote) => f(value, HOME, null, HOME_BASIS, locator, quote);
const um = (value, locator, quote) => f(value, UM, null, UM_BASIS, locator, quote);
const gap = (topic, note) => ({ topic, status: 'not_specified_in_sources_read', note, checkedOn: V });
const noWindow = { status: 'not_applicable', opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, note: 'A guide topic, not an application window.' };

const rec = (id, name, kind, facts, gaps, summary, extra = {}) => ({
  id, name, kind, status: 'current_scheme_document',
  implementingBody: 'Ministry of Housing and Urban Affairs, with ULBs, State/UT agencies and Primary Lending Institutions (PLIs), under PMAY-U 2.0',
  schemeYears: 'PMAY-U 2.0 (guidelines of September 2024)',
  sourceUrl: G2, publishedOn: null, lastVerifiedOn: V, reviewStatus: 'pending_review', version: 1,
  application: noWindow, timelines: {}, facts, gaps,
  history: [{ version: 1, at: V, summary }], ...extra,
});

export const STATUS_RECORDS = [
  rec('pmay-u2-status-tracking', 'Where to see your application status', 'status', {
    trackLink: faq(
      `The portal menu has a "Track Application" entry (${TRACK_URL}). Sign-in and any Aadhaar/OTP step happen only on that official page, never in Civic Help Setu.`,
      'Portal FAQ page, main menu', 'Track Application'),
    portalTracks: faq(
      'The FAQ says the portal lets beneficiaries apply online and track their application status on a real-time basis.',
      'FAQ, question on the Unified Web Portal', 'track their application status on real-time basis'),
    issStatusItems: faq(
      'For the Interest Subsidy vertical the FAQ lists status items such as registration, due-diligence, approval of claim and subsidy release date and amount, searched with the user code, Application ID or registered mobile number.',
      'FAQ, ISS question "Can I check my application status/subsidy release after applying"',
      'registration, due-diligence, approval of claim and subsidy release date and amount'),
    applicationIdGenerated: um(
      'On final submission the portal generates an Application ID Number and an acknowledgment form. For an Interest Subsidy application it says the application was forwarded to the Primary Lending Institution; for the other verticals the manual says the Urban Local Body (pages 25 and 29).',
      'User Manual, "Submitting the Survey Form", PDF page 35 (same text on pages 25 and 29)', 'The system will generate an Application ID Number'),
    iss: g2(
      'In the ISS flow, a unique Application ID is generated after validation and de-duplication, and the application is then forwarded to the concerned PLIs.',
      'Clause 5.4.19 flowchart, PDF page 40', 'Generation of unique Application ID'),
  }, [
    gap('what each status label on the Track Application page means for BLC, AHP and ARH', 'The Track Application page was not signed in to. Only the ISS status items in the FAQ are recorded. Do not infer the meaning of other labels.'),
    gap('how long each status stage takes', 'No official processing time per stage was found in the sources read.'),
  ], 'Initial record: tracking route from the portal menu, FAQ and user manual.'),

  rec('pmay-u2-verification-stages', 'What is checked while an application is pending', 'verification', {
    blcVerification: g2(
      'For house construction on own land (BLC), the implementing agency validates the information, building plan, land ownership documents and economic status/eligibility.',
      'Clause 5.1.6, PDF page 21', 'validate/verify the information, building plan of the'),
    blcGroundCheck: g2(
      'The condition of the prospective beneficiary\'s existing house (kutcha, semi-kutcha etc.) is to be checked and verified on the ground to confirm eligibility.',
      'Clause 5.1.7, PDF page 21', 'should be checked and verified on ground'),
    blcAadhaarBeforeSanction: g2(
      'States/UTs must attach eligible BLC beneficiaries with Aadhaar authentication in the MIS before the Central committee sanctions the project, so Aadhaar linkage is a step before sanction.',
      'Clause 5.1.10, PDF page 21', 'eligible beneficiaries with Aadhaar authentication in MIS prior to sanction of the project'),
    issDueDiligence: g2(
      'In the ISS flow the PLI carries out due diligence, verification and documentation on the forwarded application; if it fails, the applicant is intimated with a rejection reason.',
      'Clause 5.4.19 flowchart, PDF page 40', 'Intimate applicant with'),
    issDeclaration: g2(
      'The ISS validation and de-duplication step relies on a declaration of the status of the house in India, benefits availed under housing schemes in the last 20 years and annual household income.',
      'Clause 5.4.19 flowchart, PDF page 40', 'Benefits availed under any housing'),
    issGeotagInfo: faq(
      'For house-progress geo-tags uploaded by a beneficiary the ULB must approve within 15 days of upload or the system auto-approves; this is a progress approval, not an eligibility decision.',
      'FAQ, question on geo-tagging by beneficiaries', 'within 15 days of uploading failing which the geo-tagging will be auto approved'),
  }, [
    gap('ULB or PLI time limit to finish verification of a new application', 'Not stated for application verification in the sources read; the only stated period is the 15-day geo-tag approval above.'),
  ], 'Initial record: verification steps from clauses 5.1.6, 5.1.7, 5.1.10 and the ISS flowchart.'),

  rec('pmay-u2-documented-rejection-reasons', 'Reasons an application can be stopped, as stated in official documents', 'rejection', {
    incomeAbove9Lakh: um(
      'The portal eligibility check says a user is not eligible if annual household income is above Rs 9,00,000.',
      'User Manual, Step 4, PDF page 19', 'Annual Household Income is above 9,00,000'),
    ownsPuccaHouse: um(
      'A user who owns a pucca house anywhere in India is not eligible in the portal eligibility check.',
      'User Manual, Step 4, PDF page 19', 'If the user owns a pucca house anywhere in India'),
    priorHousingBenefit: um(
      'A user who availed benefit under any housing scheme of the Central/State/UT government in the past 20 years is not eligible in the portal eligibility check.',
      'User Manual, Step 4, PDF page 19', 'past 20 years'),
    curtailedHouses: g2(
      'Houses sanctioned under PMAY-U that the Central committee curtailed after 31.12.2023 will not be sanctioned again under PMAY-U 2.0 to those beneficiaries.',
      'Clause 3.6, PDF page 17', 'shall not be sanctioned in PMAY-U 2.0 to those beneficiaries'),
    oneBenefitOnly: g2(
      'PLIs must check duplication on the unified portal so no beneficiary gets more than one benefit under the Mission.',
      'Clause 5.4.16, PDF page 39', 'no beneficiary is granted'),
    pmayGLinkage: g2(
      'The PMAY-G and PMAY-U 2.0 databases are linked to avoid duplication of beneficiaries.',
      'Clause 3.7, PDF page 17', 'would be done to avoid duplication of beneficiaries'),
    singleAadhaarOneForm: um(
      'The user manual states that a single Aadhaar number can be used to fill only one form.',
      'User Manual, Step 5, PDF page 20', 'A single Aadhar number can be used to fill only one form'),
    loanOrPropertyAboveLimit: g2(
      'For ISS, if family income or property value assessed by the PLI is higher than the eligibility limit, the loan is not eligible for subsidy.',
      'Clause 5.4.5(iv), PDF page 38', 'loan will not be eligible for subsidy'),
    falseIncomeDeclaration: g2(
      'A false declaration on income by a beneficiary who has already availed the scheme benefit can lead to legal proceedings under applicable laws.',
      'Clause 5.4.5(v), PDF page 38', 'false declaration on income level'),
    errorReport: faq(
      'When a PLI rejects a claim or finds a discrepancy, the FAQ says an error report with the reason for rejection is generated through the Unified Web Portal.',
      'FAQ, PLI question "How should PLIs communicate claim rejections or discrepancies to customers?"',
      'An error report will be generated with reason for rejection through UWP.'),
    rejectedListLink: home(
      'The portal home page links "List of Rejected Applicant with Reason". Only the link text was read; the list was not opened, so no reason from it is recorded here.',
      'Portal home page, quick links', 'List of Rejected Applicant with Reason'),
  }, [
    gap('a complete list of rejection reasons and their codes', 'No official exhaustive list was found. The reasons above are the ones official documents state; a rejection can have a reason not shown here, and the official reason on your case is the one that counts.'),
    gap('contents of the portal rejected-applicant list', 'The list was not opened.'),
  ], 'Initial record: eligibility, duplication and ISS rejection grounds from the guidelines, user manual and FAQ.'),

  rec('pmay-u2-correction-path', 'Correcting, withdrawing and re-applying', 'correction', {
    editAndReapply: faq(
      'If a demand on the Unified Web Portal is rejected, the FAQ says the customer can edit the application and apply again.',
      'FAQ, question "Can a customer reapply on the UWP if their earlier demand is rejected?"', 'Yes. The customers can edit their application.'),
    noEditAfterFinalSave: um(
      'The user manual says that after Final Save the user cannot modify the form; an Application ID is then generated. Check every entry before Final Save.',
      'User Manual, "Submitting the Survey Form", PDF page 35 (same text on pages 25 and 29)', 'she/he will not be able make any modifications'),
    withdraw: um(
      'A signed-in applicant sees the submitted application and a red Withdraw button under Action; clicking it withdraws the application.',
      'User Manual, "Applicant Login", PDF page 37', 'Click on red Withdraw button under the Action'),
    changePli: faq(
      'The FAQ says a customer can change the selected PLI on the portal after applying; the conditions are not described in the answer.',
      'FAQ, question "Is it possible for a customer to change their selected PLI on the portal post-application?"', 'Yes.'),
    nameAsAadhaar: um(
      'The portal asks the user to enter the Aadhaar number and name exactly as on the Aadhaar card, so a name spelled differently in other papers is a known mismatch risk.',
      'User Manual, Step 5, PDF page 20', 'exactly as provided in'),
    detailsAsPerAadhaar: g2(
      'The guidelines\' application format notes that all details should be filled in as per Aadhaar only.',
      'Annexure application format, Note 1, PDF page 74 (repeated on page 97)', 'All details should be filled up as per Aadhaar only'),
    aadhaarEnrolment: g2(
      'If an eligible beneficiary has no Aadhaar or Aadhaar Virtual ID, States/UTs are to ensure enrolment is done on priority.',
      'Clause 3.8, PDF page 17', 'enrolment of such beneficiary is done on priority'),
  }, [
    gap('how to correct an error after Final Save, other than the edit-and-reapply and withdraw routes above', 'No official correction-after-submission procedure was found; ask the ULB or PLI shown on the acknowledgment.'),
    gap('time limit for reapplying after a rejection', 'Not stated in the sources read.'),
  ], 'Initial record: edit-and-reapply, Final Save lock, withdraw and name-matching facts.'),
];

export const SITUATIONS = Object.freeze({
  cannot_find_status: { label: 'I cannot find my application status', records: ['pmay-u2-status-tracking'], grievanceLevels: ['pmay-u2-ulb-implementing-agency'] },
  pending_verification: { label: 'My application is pending verification', records: ['pmay-u2-status-tracking', 'pmay-u2-verification-stages'], grievanceLevels: ['pmay-u2-ulb-implementing-agency'] },
  rejected: { label: 'My application was rejected', records: ['pmay-u2-documented-rejection-reasons', 'pmay-u2-correction-path'], grievanceLevels: ['pmay-u2-ulb-implementing-agency', 'pmay-u2-state-mission', 'pmay-u2-portal-grievance'] },
  duplicate_record: { label: 'It says duplicate or already benefited', records: ['pmay-u2-documented-rejection-reasons', 'pmay-u2-correction-path'], grievanceLevels: ['pmay-u2-ulb-implementing-agency'] },
  document_mismatch: { label: 'A name or detail does not match my documents', records: ['pmay-u2-correction-path', 'pmay-u2-verification-stages'], grievanceLevels: ['pmay-u2-ulb-implementing-agency'] },
  wants_to_change: { label: 'I want to change or withdraw my application', records: ['pmay-u2-correction-path'], grievanceLevels: [] },
});

/** Where to find the application number, and the offices to ask, without storing any personal data. */
export const REFERENCE_HELP = Object.freeze([
  'Your Application ID is on the acknowledgment form generated when you pressed Final Save on the official portal; keep your own copy.',
  'The acknowledgment names the PLI (bank or housing finance company) your ISS application was forwarded to; for house construction on own land the ULB or implementing agency holds the application.',
  'For the escalation levels, ULB/State/portal helpdesk and CPGRAMS, use the PMAY-U appeal and grievance directory (issue 2460) rather than repeating it here.',
]);

export const SAFETY_NOTES_2447 = Object.freeze([
  'Civic Help Setu never asks for Aadhaar numbers, bank details, OTPs, passwords or scans of documents. Do not type them here.',
  'Aadhaar number and OTP are entered only on the official portal pmaymis.gov.in, never on any other page or to any helper.',
  'No fee is charged by this guide. Do not pay anyone to "clear" a rejected application; this guide cannot promise approval.',
  'The reasons listed are those official documents state; the reason shown on your own case by the ULB, PLI or portal is the one that applies.',
]);

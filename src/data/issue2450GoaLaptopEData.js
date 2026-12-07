/**
 * @file issue2450GoaLaptopEData.js
 * @description Source-grounded records for the Goa "Laptop-e Scheme for Class XI students" (#2450).
 *
 * Honest status of the research (read on 2026-12-07, last verified 2026-12-08): no official Goa page that describes a "Laptop-e"
 * scheme for Class XI could be fetched. The Goa CM Scholarship portal page named in the issue lists only the SC/ST Class X laptop
 * scheme; the Directorate of Education Citizen's Charter 2025 lists no laptop scheme; the Directorate of Education home page does
 * not mention one. Pages that do describe a Class XI "Laptop-e" scheme are aggregator sites, which are not official and are not
 * used as facts here. This file therefore holds (a) the official facts that can be quoted, (b) the boundary that keeps this scheme
 * apart from the SC/ST scheme (#2449 on its own branch; its eligibility is deliberately not reused), and (c) an explicit list of
 * claims that stay `unverified` until an official Directorate document is read.
 *
 * Fact shape: { value, quote, quoteBasis, locator, sourceUrl, publishedOn, dateBasis, lastVerifiedOn } (the #2535/#2475 engines).
 * `quote` is a short verbatim fragment (25 words or fewer) machine-matched, case-sensitively and after whitespace normalisation,
 * against text extracted from the fetched file (pdftotext for PDFs, tag-stripped HTML for pages). All records are `pending_review`.
 * No record carries an opening or closing date for a Laptop-e window; none is printed in any official source read.
 */

export const LAST_VERIFIED = '2026-12-08';
export const READ_ON = '2026-12-07';

const CM_PORTAL = 'https://cmscholarship.goa.gov.in/SchemesDetails.aspx';
const DIP_2017 = 'https://www.goa.gov.in/wp-content/uploads/2017/11/Minister-For-Housing-Board-Distributes-Laptops-To-Students-Under-Cyberage-Scheme.pdf';
const DIP_2023 = 'https://www.goa.gov.in/wp-content/uploads/2023/09/FREE-LAPTOPS.pdf';
const CHARTER_2025 = 'https://www.goa.gov.in/wp-content/uploads/2025/05/Citizen-Charter-Education.pdf';
const DOE_HOME = 'https://education.goa.gov.in/';
const DIP_ICT_2023 = 'https://dip.goa.gov.in/govt-hands-over-laptop-to-school-managements/';

const TEXT = 'machine_checked_text';

const CM_BASIS = 'The page prints no publication or update date.';
const CHARTER_BASIS = 'The document is titled "CITIZEN\'S CHARTER - 2025" and prints no day or month.';

const fact = (value, quote, locator, sourceUrl, publishedOn, dateBasis) => ({
  value, quote, quoteBasis: TEXT, locator, sourceUrl, publishedOn, dateBasis, lastVerifiedOn: LAST_VERIFIED,
});

const noWindow = { opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, applyUrl: null };

export const GOA_LAPTOP_E_RECORDS = [
  {
    id: 'goa-cyberage-dip-release-2017',
    name: 'Goa: Cyberage laptop scheme, Directorate of Education with ITG (Department of Information and Publicity release, 21 November 2017)',
    kind: 'historical_context',
    benefitForm: 'in-kind-asset',
    administeringBody: 'Directorate of Education, Government of Goa, with Info Tech Corporation of Goa Ltd. (ITG)',
    sourceUrl: DIP_2017,
    publishedOn: '2017-11-21',
    publishedBasis: 'Dateline "Panaji, November 21, 2017" printed at the top of the release.',
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: { route: 'not_in_this_document', note: 'A distribution-event release. It does not say who is eligible, which class, or how to apply.', ...noWindow },
    facts: {
      deliveryPartners: fact(
        'A laptop distribution under the Cyberage scheme was organised in 2017 by the Directorate of Education together with Info Tech Corporation of Goa Ltd. (ITG). This shows who ran it then; it does not describe a current cycle.',
        'organized by Directorate of Education in collaboration with M/s. Info Tech Corporation of Goa Ltd',
        'Release, paragraph 1', DIP_2017, '2017-11-21', 'Dateline "Panaji, November 21, 2017".',
      ),
      purpose: fact(
        'The Minister described the purpose of the Cyberage scheme as making students well versed with computer knowledge. The release names the schools whose students received laptops but does not state a class, an eligibility rule or a number.',
        'Government has implemented the Cyberage scheme with intention to make students well versed with computer knowledge',
        'Release, paragraph 4', DIP_2017, '2017-11-21', 'Dateline "Panaji, November 21, 2017".',
      ),
    },
    notRead: ['Class or classes covered', 'Eligibility', 'Number of laptops', 'Whether the scheme in this release is the same as a current "Laptop-e" scheme'],
  },
  {
    id: 'goa-cm-portal-laptop-boundary',
    name: 'Goa CM Scholarship portal: the laptop listing is the SC/ST Class X scheme (boundary with Laptop-e)',
    kind: 'discovery_boundary',
    benefitForm: 'in-kind-asset',
    administeringBody: 'Department of Information Technology, Electronics and Communications, Government of Goa (listing printed on the CM Scholarship portal)',
    sourceUrl: CM_PORTAL,
    publishedOn: null,
    publishedBasis: CM_BASIS,
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: { route: 'not_in_this_document', note: 'The listing describes the SC/ST Class X scheme only. Its rules must not be applied to Class XI students.', ...noWindow },
    facts: {
      listedLaptopScheme: fact(
        'The laptop scheme printed on the portal page named in the issue is for SC/ST students who passed Class X of the Goa Board. It is a different scheme from a Class XI laptop scheme, and its eligibility is not reused here.',
        'free laptops are provided to meritorious students of the SC/ST communities who have successfully passed the Class X examination conducted by the Goa Board',
        'Scheme text under "Providing free Laptops to meritorious students belonging to SC/ST Communities."', CM_PORTAL, null, CM_BASIS,
      ),
      listingDepartment: fact(
        'The listing sits under the Department of Information Technology, Electronics and Communications, not under the Directorate of Education.',
        'DEPARTMENT OF INFORMATION TECHNOLOGY, ELECTRONICS & COMMUNICATIONS',
        'Heading above the laptop scheme text', CM_PORTAL, null, CM_BASIS,
      ),
    },
    searchNotes: [
      { source: CM_PORTAL, term: 'Laptop-e', matches: 0, note: 'The phrase "Laptop-e" does not occur on the portal page read.' },
    ],
    notRead: ['Any Class XI laptop listing (none found on the page)'],
  },
  {
    id: 'goa-sc-st-laptop-2023-notice',
    name: 'Goa: 2022-23 application notice for the SC/ST Class X laptop scheme (closed example, not Laptop-e)',
    kind: 'historical_window',
    benefitForm: 'in-kind-asset',
    administeringBody: 'Department of Information Technology, Electronics and Communications through Info Tech Corporation of Goa Ltd. (ITG)',
    sourceUrl: DIP_2023,
    publishedOn: '2023-09-06',
    publishedBasis: 'Dateline "September 6, 2023" printed at the top of the release.',
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: { route: 'online_form_closed', note: 'Class X SC/ST scheme only. Shown so that a closed 2023 date is never read as a Laptop-e window.', ...noWindow },
    facts: {
      scopeOfNotice: fact(
        'The notice was for Class X students of the ST and SC communities for the academic year 2022-23, five boys and five girls per taluka for each community. It is not a Class XI notice.',
        'Class X(Tenth) for each of the taluka in Goa for the academic year 2022-23.',
        'Release, paragraph 1', DIP_2023, '2023-09-06', 'Dateline "September 6, 2023".',
      ),
      lastDate: fact(
        'The last date for online submission in that notice was 5 October 2023 up to 5.00 p.m. That date has passed.',
        'The last date of online submission of application is October 5, 2023 upto 5.00 p.m.',
        'Release, paragraph 3', DIP_2023, '2023-09-06', 'Dateline "September 6, 2023".',
      ),
    },
    lastDateIso: '2023-10-05',
    notRead: ['Any later cycle dates (see the #2449 guide, which reads the 2025-26 cycle page)'],
  },
  {
    id: 'goa-ict-school-laptops-dip-2023',
    name: 'Goa: ICT laptops handed to school managements (Department of Information and Publicity release, 13 June 2023)',
    kind: 'boundary_not_student_benefit',
    benefitForm: 'in-kind-asset-to-school',
    administeringBody: 'Directorate of Education, Government of Goa',
    sourceUrl: DIP_ICT_2023,
    publishedOn: '2023-06-13',
    publishedBasis: 'Dateline "Panaji :- June 13, 2023" printed on the release.',
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: { route: 'not_applicable_school_level', note: 'The laptops went to school managements. A student does not apply for them.', ...noWindow },
    facts: {
      ictLaptopsToSchools: fact(
        'In June 2023 laptops under the ICT programme were handed to 19 school managements. They go to schools, not to individual students, so this is not a student laptop benefit.',
        'By providing laptops to the remaining 19 School Managements',
        'Release, paragraph 3', DIP_ICT_2023, '2023-06-13', 'Dateline "Panaji :- June 13, 2023".',
      ),
    },
    notRead: ['Any student-level eligibility (none is in this release)'],
  },
  {
    id: 'goa-directorate-education-charter-2025',
    name: 'Goa Directorate of Education: Citizen\'s Charter 2025 (where Class XI school-level enquiries go)',
    kind: 'office_contact',
    benefitForm: 'not_a_benefit',
    administeringBody: 'Directorate of Education, Government of Goa',
    sourceUrl: CHARTER_2025,
    publishedOn: null,
    publishedBasis: CHARTER_BASIS,
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: { route: 'not_in_this_document', note: 'The Charter is the office\'s list of schemes and contacts. It does not describe a Laptop-e scheme.', ...noWindow },
    facts: {
      officeRole: fact(
        'The Directorate of Education runs school education in Goa, including higher secondary (Class XI and XII). Its headquarters is at Porvorim, Goa.',
        'The headquarters of the Directorate of Education are located at Porvorim, Goa.',
        'Section 1, Introduction, "Directorate Level"', CHARTER_2025, null, CHARTER_BASIS,
      ),
      officeEmail: fact(
        'The Charter prints the Directorate of Education email address dir-educ.goa@nic.in.',
        'dir-educ.goa@nic.in',
        'Telephone Directory of Directorate of Education and Branch Offices, first entry', CHARTER_2025, null, CHARTER_BASIS,
      ),
    },
    searchNotes: [
      { source: CHARTER_2025, term: 'laptop', matches: 0, note: 'The word "laptop" does not occur anywhere in the Charter text. Its scheme list holds no laptop scheme.' },
      { source: DOE_HOME, term: 'Laptop-e', matches: 0, note: 'The Directorate home page read on 2026-12-07 does not mention "Laptop-e".' },
    ],
    notRead: ['A scheme guideline, circular or notice for Laptop-e'],
  },
  {
    id: 'goa-laptop-e-class-xi-unverified',
    name: 'Goa Laptop-e Scheme (Class XI): no official source found, every detail unverified',
    kind: 'unverified_scheme',
    benefitForm: 'unverified',
    administeringBody: 'Not confirmed. Aggregator sites say the Directorate of Education; no official document read says so.',
    sourceUrl: CM_PORTAL,
    publishedOn: null,
    publishedBasis: 'No official document describing this scheme was found, so there is nothing to date.',
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: { route: 'unverified', note: 'No official application link, deadline or window exists in any source read.', ...noWindow },
    facts: {},
    notRead: ['Official guideline or circular', 'Eligibility', 'Device specification', 'Application route and window', 'Documents', 'Grievance route'],
  },
];

/** Claims made only by non-official aggregator pages. Never shown as fact; shown as things to confirm. */
export const UNVERIFIED_CLAIMS = Object.freeze([
  { id: 'claim-class-xi', topic: 'Who gets it', claim: 'Aggregator pages say the scheme is for students enrolled in Class XI at a recognised higher secondary school in Goa.', howToConfirm: 'Ask the school head or the Directorate of Education for the written guideline.' },
  { id: 'claim-device', topic: 'What is given', claim: 'Aggregator pages say one entry-level laptop or notebook, with a screen of about 15 inches and several years of technical support. The specification differs between those pages.', howToConfirm: 'Ask for the specification in the official guideline. Do not rely on a figure from a third-party site.' },
  { id: 'claim-school-route', topic: 'How to apply', claim: 'Aggregator pages say applications go through the head of the institution rather than an online portal.', howToConfirm: 'Ask the school office whether any notice has been received from the Directorate. No public self-registration link is known.' },
  { id: 'claim-documents', topic: 'Documents', claim: 'Aggregator pages mention a self-attested Secondary School Certificate mark sheet and, if asked, a registration-fee receipt.', howToConfirm: 'Treat any fee request as a warning sign until the Directorate confirms it in writing.' },
  { id: 'claim-ownership-change', topic: 'Ownership of the laptop', claim: 'An aggregator page says a revised Cyberage scheme would make laptops school property, pending state approval. Approval was not confirmed by any official source.', howToConfirm: 'Ask the Directorate whether the scheme was revised and whether the student keeps the laptop.' },
]);

/** The four Goa laptop programmes a citizen may confuse. Fixed list: the guide takes a choice from it, not free text. */
export const SCHEME_BOUNDARIES = Object.freeze([
  { id: 'class-x-sc-st-merit', label: 'Free laptops for top SC/ST Class X students (ITG)', recordIds: ['goa-cm-portal-laptop-boundary', 'goa-sc-st-laptop-2023-notice'], isLaptopE: false },
  { id: 'class-xi-laptop-e', label: 'Laptop-e Scheme for Class XI students', recordIds: ['goa-laptop-e-class-xi-unverified', 'goa-directorate-education-charter-2025'], isLaptopE: true },
  { id: 'cyberage-historical', label: 'Cyberage scheme laptop distribution (2017 release)', recordIds: ['goa-cyberage-dip-release-2017'], isLaptopE: false },
  { id: 'school-ict-laptops', label: 'ICT laptops handed to school managements (2023)', recordIds: ['goa-ict-school-laptops-dip-2023'], isLaptopE: false },
]);

export const SAFETY_WARNINGS = Object.freeze([
  'Civic Help Setu does not collect Aadhaar numbers, OTPs, bank details, passwords or document scans, and never takes an application fee.',
  'This guide is information only. It is not an application, an approval or a promise that any student will receive a laptop.',
  'Apply only through the school, the Directorate of Education or the official Goa government portals. Do not pay agents or anyone who asks for a registration fee, and never share an OTP.',
  'A page on an unofficial site that lists Laptop-e rules, specifications or deadlines is not proof. Confirm in writing with the Directorate of Education.',
]);

export const COVERAGE_GAPS = Object.freeze([
  'No official Laptop-e document was found: eligibility, laptop specification, number of laptops, documents, application route, selection method, dates and grievance route are all unverified.',
  'The CM Scholarship portal page named in the issue lists only the SC/ST Class X laptop scheme.',
  'Which academic year a Laptop-e scheme, if it runs, would cover is unknown. No window is shown as open.',
  'Not built: user interface, multilingual text, persistence, status tracking. No sensitive data is collected.',
]);

export const OFFICIAL_LINKS = Object.freeze([
  { label: 'Goa CM Scholarship portal, scheme details (the page named in the issue)', url: CM_PORTAL },
  { label: 'Directorate of Education, Goa (home page, email on the page)', url: DOE_HOME },
  { label: 'Directorate of Education Citizen\'s Charter 2025', url: CHARTER_2025 },
]);

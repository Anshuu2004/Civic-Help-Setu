/**
 * @file issue2320IshanUdayData.js
 * @description Versioned, source-grounded records for the UGC "Ishan Uday" Special Scholarship Scheme for the North Eastern Region (#2320).
 *
 * Every fact is { value, sourceUrl, publishedOn, locator, quote, lastVerifiedOn }. Facts were read from the official documents named
 * in sourceUrl on 2026-12-07 (PDF text extracted locally; HTML pages fetched). `publishedOn: null` means the document prints no
 * publication date; file-metadata dates are NOT treated as publication dates and are mentioned only in `dateNote`. Anything not read
 * from an official source is absent or marked unverified. Records are `pending_review`: a maintainer must approve them before any
 * deadline can be shown as current.
 *
 * Supersession: the three guideline versions below are ordered by the dates their own text or file metadata show. No official text read
 * states that one replaces another, so each `supersessionNote` says "ordered by date; not stated by the source". Where the versions
 * disagree (amount, institution test, repeat-year rule) the older value is kept as history and is never shown as current.
 */

const V = '2026-12-07';
const UGC_2016 = 'https://www.ugc.gov.in/pdfnews/2648442_final-NER-guidelines.pdf';
const UGC_2017 = 'https://scholarships.gov.in/public/schemeGuidelines/ISHAN_UDAY_GUIDELINE.pdf';
const UGC_2021 = 'https://scholarships.gov.in/public/schemeGuidelines/Guidelines_ISHAN%20UDAY_2324.pdf';
const FAQ_URL = 'https://scholarships.gov.in/public/FAQ/FAQ_Ishanuday.pdf';
const PAGE_URL = 'https://www.ugc.gov.in/Scholarships/stu_Scholarship5';
const NSP_URL = 'https://scholarships.gov.in/All-Scholarships';
const UGC_HOME = 'https://www.ugc.gov.in/';

const fact = (value, sourceUrl, publishedOn, locator, quote) => ({ value, sourceUrl, publishedOn, locator, quote, lastVerifiedOn: V });

export const SCHEME = Object.freeze({
  id: 'ugc-ishan-uday-ner',
  name: 'Ishan Uday Special Scholarship Scheme for North Eastern Region',
  owner: 'University Grants Commission (UGC), New Delhi',
  ownerSource: { url: PAGE_URL, locator: 'Student Scholarship Schemes page', quote: '"IshanUday" Special Scholarship Scheme for North Eastern Region' },
  administeringNote: 'The NSP listing names UGC as the scheme owner ("by UGC"). The 2016 guidelines text says the Ministry of HRD and UGC took special interest and that UGC decided to launch the scheme from 2014-15 (section 1).',
  statusStatement: 'No official source read says the scheme was renamed, merged, paused, discontinued or replaced. It is listed on the National Scholarship Portal for academic year 2026-27.',
  statusSource: { url: NSP_URL, locator: 'Academic Year 2026-27 list, UGC heading', quote: 'Ishan Uday Special Scholarship Scheme For NER (Merit Based Scheme) by UGC' },
  lastVerifiedOn: V,
});

/** Guideline documents, oldest to newest. Same logical id, rising version, so version diffs can be reviewed. */
export const GUIDELINE_VERSIONS = [
  {
    id: 'ishan-uday-guidelines', version: 1, name: 'UGC guidelines for "Ishan Uday" (2016 file)', kind: 'guidelines',
    administeringBody: 'University Grants Commission (UGC)', academicYear: 'from 2014-15 (scheme launch year)',
    sourceUrl: UGC_2016, publishedOn: null, dateNote: 'No date is printed in the text. The PDF file metadata shows 2016-03-17; that is a file date, not a publication date.',
    lastVerifiedOn: V, reviewStatus: 'pending_review', status: 'historical', supersedesVersion: null,
    supersessionNote: 'Ordered by date; not stated by the source. Do not use for the current cycle.',
    application: { status: 'closed', opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, note: 'Guidelines document; states no dates.' },
    facts: {
      amount: fact('Rs 5,400 per month for general degree courses; Rs 7,800 per month for technical and professional courses (including medical and para-medical). Historical figure.', UGC_2016, null, 'section 8', 'Rs.5400/- p.m. for General Degree courses and Rs. 7800/- p.m. for Technical & Professional courses'),
      scope: fact('10,000 fresh scholarships every year from 2014-15 for general degree, technical and professional courses.', UGC_2016, null, 'section 3', 'ten thousand (10,000) fresh scholarships every year'),
      selection: fact('If applicants exceed slots, awardees are selected on Class XII (or equivalent) marks; slots per State by population.', UGC_2016, null, 'section 6', 'selected on the basis of marks scored by them in the Class XII or equivalent exam'),
      repeatYear: fact('A student who fails to be promoted gets the scholarship in the following year; a second failure forfeits it. Historical rule; the 2021 text says non-promotion forfeits.', UGC_2016, null, 'section 9(1)', 'if the student fails again for the second time, he/she would forfeit the scholarship'),
      institutionTest: fact('Institutions recognised under sections 2(f) and 12(B) or section 3 of the UGC Act, institutions of national importance, or recognised by other statutory councils.', UGC_2016, null, 'section 4', 'Section 2(f) and 12(B) of UGC Act, 1956'),
    },
    history: [{ version: 1, at: V, summary: 'Recorded from the UGC-hosted 2016 guidelines file.' }],
  },
  {
    id: 'ishan-uday-guidelines', version: 2, name: 'UGC guidelines for "Ishan Uday" (2017-18 application year file)', kind: 'guidelines',
    administeringBody: 'University Grants Commission (UGC)', academicYear: '2017-18',
    sourceUrl: UGC_2017, publishedOn: null, dateNote: 'No date is printed. The text refers to applications called for in 2017-18; PDF metadata shows 2017-10-25 (file date only).',
    lastVerifiedOn: V, reviewStatus: 'pending_review', status: 'historical', supersedesVersion: 1,
    supersessionNote: 'Ordered by date; not stated by the source. Do not use for the current cycle.',
    application: { status: 'closed', opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, note: 'Guidelines document; states no dates.' },
    facts: {
      amount: fact('Rs 5,400 per month (general degree) and Rs 7,800 per month (technical/medical/professional/paramedical). Historical figure.', UGC_2017, null, 'section 7', 'Rs.5400/- per month for general degree course and Rs.7800/- per month'),
      renewal: fact('Renewal needs an annual progress report from the institution head; a student not promoted forfeits; change of course forfeits.', UGC_2017, null, 'section 12', 'Students failing to get promoted to the next class/ level would forfeit the scholarship'),
      documents: fact('Domicile certificate and proof of annual income issued by the competent authority are uploaded on the portal; renewals need an annual progress report.', UGC_2017, null, 'section 14', 'Domicile certificate to be issued by the competent authority.'),
    },
    history: [{ version: 2, at: V, summary: 'Recorded from the scholarships.gov.in copy of the 2017-18 guidelines.' }],
  },
  {
    id: 'ishan-uday-guidelines', version: 3, name: 'UGC guidelines for Ishan Uday (2021), linked as the scheme specification on the 2026-27 NSP list', kind: 'guidelines',
    administeringBody: 'University Grants Commission (UGC), Selection & Awards Bureau', academicYear: '2021 edition; special note extends the institution test to 2026-27',
    sourceUrl: UGC_2021, publishedOn: null, dateNote: 'The cover prints "(2021)" and no day or month. The special note on page 6 refers to academic years 2025-26 and 2026-27.',
    lastVerifiedOn: V, reviewStatus: 'pending_review', status: 'current_reference', supersedesVersion: 2,
    supersessionNote: 'Ordered by date; not stated by the source. It is the document the 2026-27 NSP listing links under "Specifications".',
    application: { status: 'not_announced', opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, note: 'Guidelines state a yearly call on NSP but no dates; see the cycle record for the NSP listing.' },
    facts: {
      amount: fact('Rs 8,000 per month for 10 months in a year (Rs 80,000 a year). The UGC scheme page says Rs 80,000 per annum. The 2016 and 2017 documents show Rs 5,400 / Rs 7,800 per month; this document states one figure and no course-type split. The sources do not say the older figures were withdrawn.', UGC_2021, null, 'page 2, section 1', 'Rs.8,000/- per month for 10 months in a year'),
      slots: fact('10,000 scholarships; 50% of slots under each category for Arts, Humanities, Social Sciences, Law, Management and 50% for Science, Engineering and Technology, medical, technical, agriculture, forestry.', UGC_2021, null, 'page 2, section 1', '50% of slots under each category are earmarked for Arts, Humanities and Social Sciences'),
      selection: fact('Purely State-wise merit among online applicants on NSP. Tie at the lowest level: Class X marks, then age (older preferred).', UGC_2021, null, 'page 2, section 1', 'purely on the basis of State-wise merit'),
      resultTiming: fact('Result is declared normally in November/December of the same year by NSP and is also uploaded on UGC notices. This is a general statement, not a dated notice.', UGC_2021, null, 'page 2, section 1', 'normally in the month of November/December of the same year'),
      beneficiaries: fact('Passed Class XII or equivalent from a school situated within the North Eastern Region (CBSE, ICSE, NIOS or another recognised Board) and holds a valid domicile certificate of any NER State.', UGC_2021, null, 'page 2 section 2(I); page 3 section 2(X)', 'school situated within NER through a recognized Board of Education'),
      courseLevel: fact('Recognised UG degree programme notified by UGC; student must already be admitted in the first year; first UG degree only; anyone who has already acquired a degree is not eligible.', UGC_2021, null, 'page 2 section 2(II)-(IV)', 'Only the students, who are already admitted in the first year of UG degree programme'),
      mode: fact('Regular/full-time mode only. Open, distance, correspondence, private or part-time mode students are not eligible. Management-quota admissions are not eligible.', UGC_2021, null, 'page 3 section 2(VII)-(VIII)', "Regular/Full Time' mode only"),
      integrated: fact('Integrated and dual-degree programmes: payable for the UG component only.', UGC_2021, null, 'page 2 section 2(VI)', 'payable for the UG component only'),
      income: fact('Parents\' annual income must be below Rs 4.50 lakh; Rs 4.50 lakh or more is not eligible.', UGC_2021, null, 'page 3 section 2(IX)', 'Students, whose parents\' annual income is Rs.04.50 or more, are not eligible to apply.'),
      institutions: fact('UG programme at: universities/colleges/institutes under section 2(f) of the UGC Act 1956; deemed universities under section 3; institutions fully funded by Central or State Government that can award degrees; Institutes of National Importance. Special note: the 2025-26 criteria continue in 2026-27 (the list on page 6 does not mention NAAC accreditation, which the main text of section 3 lists). The institution must hold a valid AISHE code.', UGC_2021, null, 'page 3 section 3 and note; page 6 special note', 'may be continued in the Academic Year 2026-27'),
      oneBenefit: fact('Only one scholarship at a time. If already receiving one, the student may still apply if it is declared, and must relinquish one of them if selected.', UGC_2021, null, 'page 3 section 4', 'eligible to receive only one scholarship at a time'),
      aadhaarSeeding: fact('Aadhaar is used as the identifier for release of grant and the bank account must be Aadhaar-linked/verified. (Civic Help Setu never asks for Aadhaar or bank details.)', UGC_2021, null, 'page 3 section 5', 'bank account of the candidate is required to be Aadhaar linked/verified'),
      application: fact('Applications are invited once a year on the National e-Scholarship Portal; a short notification is also uploaded on the UGC website. Incomplete applications are summarily rejected; only verified applications are considered.', UGC_2021, null, 'page 4 section 6(I)-(II)', 'Applications will be invited once in a year on the National e-Scholarship Portal'),
      documents: fact('Students do not upload certificates on NSP; they give the documents the scheme requires to their institution, which may ask for Domicile/Permanent Resident Certificate, Income Certificate and affidavits issued by competent authorities, and verifies educational qualifications and marks.', UGC_2021, null, 'page 4 section 6(III), (VII); page 6 section 10(VI)', 'Students are not required to upload any certificate/affidavit on NSP'),
      kycBank: fact('A KYC-compliant bank account in the student\'s own name is needed. A mismatch of name, account number or IFSC can stop payment even after selection.', UGC_2021, null, 'page 4 section 6(IV)', 'payment of scholarship may not be generated due to mis-match'),
      institutionVerification: fact('The institution verifies eligibility and the online application within the stipulated time and uploads a scanned certificate (format attached to the guidelines); it keeps records for the scholarship period plus two years.', UGC_2021, null, 'page 4 section 6(VII)-(IX)', 'shall verify the online application on NSP within the stipulated time'),
      noCorrespondence: fact('Wrong information can lead to rejection or stopped payment; no correspondence is entertained after the institution verifies the application.', UGC_2021, null, 'page 4 section 6(V)', 'No correspondence will be entertained in this regard after the application is verified'),
      renewal: fact('Renewed for the next year of study on successful completion of the previous year, subject to good conduct and prescribed attendance; the student must apply for Renewal on NSP; not promoted forfeits; change of course or institution forfeits from the date of change. Normally fresh and renewal windows open together and the institution verifies renewals with a scanned certificate.', UGC_2021, null, 'pages 4-5 section 7(I)-(VI)', "Change in 'course of study' and 'institution' is not permitted."),
      disbursement: fact('Paid by UGC through DBT to the student\'s bank account via PFMS.', UGC_2021, null, 'page 5 section 8', 'disbursed by UGC through DBT (Direct Benefit Transfer) Mode'),
      penalties: fact('Wrong or misleading information leads to action and recovery with interest; bogus or multiple online applications or junk data can attract action under the IT Act.', UGC_2021, null, 'page 6 important note 1 and 3', 'Filing of bogus or multiple on-line applications'),
    },
    history: [{ version: 3, at: V, summary: 'Recorded from the 2021 guidelines linked as Specifications on the 2026-27 NSP list.' }],
  },
];

/** Other official sources. Same field-level provenance. */
export const SOURCE_RECORDS = [
  {
    id: 'ishan-uday-faq-2025', version: 1, name: 'NSP FAQs for Ishan Uday', kind: 'faq', administeringBody: 'University Grants Commission (UGC)',
    academicYear: null, sourceUrl: FAQ_URL, publishedOn: null, dateNote: 'No date is printed. The header shows file no. 1-9/2025(SA-III) and I/16012/2025.',
    lastVerifiedOn: V, reviewStatus: 'pending_review', status: 'current_reference', supersedesVersion: null,
    application: { status: 'not_announced', opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, note: 'FAQ states no dates; says deadlines are displayed on NSP.' },
    facts: {
      domicile: fact('Only students with North Eastern domicile can apply; a valid domicile certificate of any NER State is required.', FAQ_URL, null, 'FAQ 1 and 2', 'No, the students with North Eastern domicile are eligible to apply.'),
      income: fact('Parents\' income must be below Rs 4.50 lakh per annum.', FAQ_URL, null, 'FAQ 1', 'below Rs. 04.50 lakh per annum'),
      amount: fact('Rs 8,000 per month for 10 months in a year.', FAQ_URL, null, 'FAQ 5', 'Rs. 8,000/-per month for 10 months in a year'),
      firstDegreeOnly: fact('Anyone who has already acquired any UG degree is not eligible; first UG degree only.', FAQ_URL, null, 'FAQ 6', 'available for 1st UG degree only'),
      regularModeOnly: fact('Distance-mode UG students cannot apply; regular mode only.', FAQ_URL, null, 'FAQ 7', 'this scholarship is for regular mode students only'),
      oneAtATime: fact('Students can avail only one scholarship at a time.', FAQ_URL, null, 'FAQ 8', 'only one scholarship at a time'),
      selection: fact('State-wise merit among applicants; 50% of slots for Arts, Humanities, Social Sciences, Law, Management and 50% for Science, Engineering and Technology, medical, technical, agriculture, forestry.', FAQ_URL, null, 'FAQ 9', 'purely on the basis of state-wise merit'),
      verificationChain: fact('After submission the application is verified first by the institute nodal officer (INO) and then the State nodal officer (SNO); the merit list follows. The student is eligible only if selected in the merit list.', FAQ_URL, null, 'FAQ 11', 'verified first by INO and then the SNO'),
      disbursement: fact('DBT through PFMS to a bank account seeded with Aadhaar.', FAQ_URL, null, 'FAQ 12', 'seeded with Aadhaar'),
      cancellation: fact('An application may be cancelled if the student or institution provides wrong or misleading information.', FAQ_URL, null, 'FAQ 13', 'wrong/misleading information on the portal'),
      deadlines: fact('Deadlines for submission and verification are displayed on NSP; scheme-wise nodal officer details are under the public link of NSP.', FAQ_URL, null, 'FAQ 15 and 16', 'The deadlines for application submission and verification are displayed on NSP.'),
      renewal: fact('Students apply for Renewal on NSP; subsequent years are not processed without a successful renewal application.', FAQ_URL, null, 'FAQ 17', 'will not be processed without successful submission of renewal application'),
      afterClosing: fact('The application cannot be edited after the closing date; incomplete applications are summarily rejected.', FAQ_URL, null, 'FAQ 18', 'student cannot edit the application after closing date'),
    },
    history: [{ version: 1, at: V, summary: 'Recorded from the NSP FAQ PDF.' }],
  },
  {
    id: 'ishan-uday-ugc-scheme-page', version: 1, name: 'UGC student scholarship page for Ishan Uday', kind: 'scheme_page', administeringBody: 'University Grants Commission (UGC)',
    academicYear: null, sourceUrl: PAGE_URL, publishedOn: null, dateNote: 'The page shows only a site-wide "Website last updated on: 07-12-2026", which is not a scheme notice date.',
    lastVerifiedOn: V, reviewStatus: 'pending_review', status: 'current_reference', supersedesVersion: null,
    application: { status: 'not_announced', opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, note: 'The page lists no application dates and no scheme notices.' },
    facts: {
      objective: fact('To promote higher education in the North Eastern Region by providing financial assistance to the students of the region.', PAGE_URL, null, 'Description', 'promote higher education in the North Eastern Region'),
      slotsAndAmount: fact('10,000 slots per annum; financial assistance Rs 80,000 per annum.', PAGE_URL, null, 'Slots / Financial Assistance fields', 'Rs. 80,000/- per annum'),
      tenure: fact('Tenure shown as "3 to 5 years". The page does not explain how it maps to the UG programme length; the guidelines tie the scholarship to the UG programme duration.', PAGE_URL, null, 'Tenure field', 'Tenure: 3 to 5 years'),
      portalLinkWarning: fact('The page text shows the portal as https://scholarship.canarabank.in while the hyperlink behind it goes to https://scholarships.gov.in/. Use scholarships.gov.in typed into the address bar; do not rely on the displayed text.', PAGE_URL, null, 'Remark field', 'National Scholarship Portal'),
      contacts: fact('UGC phone 011-23604446 and 011-23604200, Bahadur Shah Zafar Marg, New Delhi 110002.', PAGE_URL, null, 'Contacts block', '011-23604446'),
    },
    history: [{ version: 1, at: V, summary: 'Recorded from the UGC scheme page.' }],
  },
  {
    id: 'ishan-uday-helpdesks', version: 1, name: 'UGC home page helplines', kind: 'contacts', administeringBody: 'University Grants Commission (UGC)',
    academicYear: null, sourceUrl: UGC_HOME, publishedOn: null, dateNote: 'Home page shows only "Website last updated on: 07-12-2026".',
    lastVerifiedOn: V, reviewStatus: 'pending_review', status: 'current_reference', supersedesVersion: null,
    application: { status: 'not_announced', opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, note: 'Contacts only.' },
    facts: {
      scholarshipHelpline: fact('Scholarship/Fellowship helpline 011-23604505, email netjrf-ugc@gov.in.', UGC_HOME, null, 'Contact block, home page', 'Scholarship/Fellowship Helpline:011-23604505'),
      nspHelpline: fact('National Scholarship Portal helpline 0120-6619540, email helpdesk@nsp.gov.in.', UGC_HOME, null, 'Contact block, home page', 'National Scholarship Portal Helpline:0120-6619540'),
    },
    history: [{ version: 1, at: V, summary: 'Recorded from the UGC home page.' }],
  },
];

/**
 * Application cycles. The 2026-27 cycle comes from the NSP "All Scholarships" list. The list prints "Last update on November 2026"
 * (no day) and no notice date, so noticeDate is null and the deadlines are shown only as an undated portal listing until a reviewer
 * approves them. The listing does not say whether the window is for fresh applications, renewals or both.
 */
export const CYCLES = [
  {
    id: 'ishan-uday-cycle-2026-27', version: 1, academicYear: '2026-27', sourceUrl: NSP_URL,
    noticeUrl: NSP_URL, noticeDate: null, publishedOn: null, dateNote: 'Listing page shows "Last update on November 2026" only.',
    lastVerifiedOn: V, reviewStatus: 'pending_review', applicantTypes: 'not_stated_in_listing',
    stages: {
      schemeOpenFrom: '2026-09-16',
      studentApplicationClosesOn: '2026-12-31',
      defectiveVerificationClosesOn: '2027-01-15',
      instituteVerificationClosesOn: '2027-01-15',
      officerVerificationClosesOn: '2027-01-31',
    },
    quotes: [
      'Ishan Uday Special Scholarship Scheme For NER (Merit Based Scheme) by UGC',
      'Scheme Open from : 16-09-2026', 'Student Application Open till : 31-12-2026', 'Defective Application Verification Open till:15-01-2027',
      'Institute Verification Open till:15-01-2027', 'DNO/SNO/MNO Verification Open till:31-01-2027',
    ],
    note: 'Official NSP listing. Not independently confirmed by a UGC notice: no UGC notice for this cycle was found on the UGC home page or scholarship pages on 2026-12-07.',
    history: [{ version: 1, at: V, summary: 'Recorded from the NSP All Scholarships list for academic year 2026-27.' }],
  },
  {
    id: 'ishan-uday-cycle-2024-25-result-notice', version: 1, academicYear: '2024-25', sourceUrl: 'https://www.ugc.gov.in/pdfnews/9564512_Public-Notice---Ishan-Uday-result.pdf',
    noticeUrl: null, noticeDate: null, publishedOn: null, dateNote: 'Scanned image PDF; its text was not read, so nothing is summarised and no date is claimed.',
    lastVerifiedOn: V, reviewStatus: 'pending_review', applicantTypes: 'not_stated_in_listing',
    stages: {},
    quotes: [],
    note: 'Listed only as a pointer to a UGC public notice about Ishan Uday results (title only). Content not read.',
    history: [{ version: 1, at: V, summary: 'Pointer only; scanned file not read.' }],
  },
];

/** Documents the guidelines name. Issuing authority and validity wording are given only where the guidelines state them. */
export const DOCUMENT_CHECKLIST = [
  { id: 'domicile', label: 'Domicile Certificate / Permanent Resident Certificate of a North Eastern State', issuer: 'Competent authority (the guidelines do not name the office)', validity: 'Not stated in the guidelines: unverified', format: 'Not stated: unverified', sourceUrl: UGC_2021, locator: 'page 4 section 6(VII); page 3 section 2(X)', whereUsed: 'Shown to your institution; not uploaded to Civic Help Setu' },
  { id: 'income', label: 'Income Certificate showing parents\' annual income below Rs 4.50 lakh', issuer: 'Competent authority (the guidelines do not name the office)', validity: 'Not stated in the guidelines: unverified', format: 'Not stated: unverified', sourceUrl: UGC_2021, locator: 'page 4 section 6(VII)', whereUsed: 'Shown to your institution; not uploaded to Civic Help Setu' },
  { id: 'class-xii', label: 'Class XII (or equivalent) marksheet from a school in the North Eastern Region', issuer: 'Recognised Board (CBSE, ICSE, NIOS or other)', validity: 'Not stated: unverified', format: 'Not stated: unverified', sourceUrl: UGC_2021, locator: 'page 2 section 2(I); page 6 section 10(VI)', whereUsed: 'Institution verifies marks; marks decide the merit rank' },
  { id: 'admission', label: 'Proof of admission to the first year of a regular UG degree', issuer: 'Your institution', validity: 'Not stated: unverified', format: 'Not stated: unverified', sourceUrl: UGC_2021, locator: 'page 2 section 2(III); page 5 section 10', whereUsed: 'Institution verifies' },
  { id: 'bank', label: 'KYC-compliant bank account in the student\'s own name (Aadhaar-linked)', issuer: 'Your bank', validity: 'Not stated: unverified', format: 'Name, account number and IFSC must match across records', sourceUrl: UGC_2021, locator: 'page 3 section 5; page 4 section 6(IV)', whereUsed: 'Entered on NSP only; never shared with Civic Help Setu' },
];

export const MISMATCH_STEPS = [
  { id: 'check-before-submit', text: 'Compare name, date of birth, Class XII details and bank name/account/IFSC across your marksheet, domicile/income certificates and bank record before submitting. The guidelines say a mismatch of name, account number or IFSC can stop payment even after selection.', sourceUrl: UGC_2021, locator: 'page 4 section 6(IV)-(V)' },
  { id: 'defect-window', text: 'NSP lists a "Defective Application Verification" window for this scheme. Ask your institute nodal officer what it covers; the guidelines do not describe it.', sourceUrl: NSP_URL, locator: '2026-27 list, Ishan Uday row' },
  { id: 'after-verification', text: 'After the institution verifies the application the guidelines say no correspondence is entertained; the FAQ says an application cannot be edited after the closing date.', sourceUrl: FAQ_URL, locator: 'FAQ 18; guidelines page 4 section 6(V)' },
  { id: 'record-fix', text: 'How to correct a school, college, board or bank record itself is outside these documents: get it corrected with the issuing board, institution or bank first. Unverified: no official Ishan Uday source describes a correction procedure.', sourceUrl: null, locator: null },
];

export const REJECTION_REASONS = [
  { id: 'incomplete', text: 'Incomplete application (summarily rejected).', sourceUrl: UGC_2021, locator: 'page 4 section 6(II)' },
  { id: 'wrong-info', text: 'Wrong or misleading information by the student or institution (application may be cancelled, payment stopped).', sourceUrl: FAQ_URL, locator: 'FAQ 13; guidelines page 4 section 6(V)' },
  { id: 'not-merit', text: 'Not in the State-wise merit list (submitting an application does not mean you receive the scholarship).', sourceUrl: FAQ_URL, locator: 'FAQ 11' },
  { id: 'excluded-mode-route', text: 'Open/distance/correspondence/private/part-time mode, or management-quota admission.', sourceUrl: UGC_2021, locator: 'page 3 section 2(VII)-(VIII)' },
  { id: 'income', text: 'Parents\' annual income Rs 4.50 lakh or more.', sourceUrl: UGC_2021, locator: 'page 3 section 2(IX)' },
  { id: 'already-degree', text: 'Already holds a degree (first UG degree only).', sourceUrl: UGC_2021, locator: 'page 2 section 2(IV)' },
  { id: 'payment-mismatch', text: 'Name / bank account / IFSC mismatch so payment cannot be generated.', sourceUrl: UGC_2021, locator: 'page 4 section 6(IV)' },
  { id: 'no-renewal', text: 'Renewal not applied for on NSP, student not promoted, or course/institution changed.', sourceUrl: UGC_2021, locator: 'pages 4-5 section 7; FAQ 17' },
];

export const ANTI_FRAUD = [
  { id: 'free', text: 'The official documents describe no fee for applying or being selected. Do not pay anyone to apply or to "guarantee" selection. (Absence of a stated fee is not a legal guarantee; ask your institute nodal officer.)', sourceUrl: UGC_2021, locator: 'page 4 section 6' },
  { id: 'portal', text: 'Apply only on the National Scholarship Portal (scholarships.gov.in). Type the address yourself; the UGC page displays a different portal text than its link target.', sourceUrl: PAGE_URL, locator: 'Remark field' },
  { id: 'secrets', text: 'Never share an OTP, password or bank PIN. Civic Help Setu does not ask for Aadhaar, bank details, OTPs or document scans.', sourceUrl: null, locator: 'Civic Help Setu policy' },
  { id: 'bogus', text: 'Bogus or multiple applications and junk data can attract action under the IT Act.', sourceUrl: UGC_2021, locator: 'page 6 important note 3' },
  { id: 'helplines', text: 'Check anything doubtful with the UGC scholarship helpline 011-23604505 or NSP helpline 0120-6619540 listed on ugc.gov.in.', sourceUrl: UGC_HOME, locator: 'Contact block' },
];

/** Process stages with owner, from the guidelines, FAQ and the NSP listing labels. */
export const PROCESS_STAGES = [
  { id: 'apply', order: 1, owner: 'student', label: 'Online application on NSP (fresh) or Renewal application', sourceUrl: UGC_2021, locator: 'section 6(I); section 7(III)' },
  { id: 'defect', order: 2, owner: 'student/institute', label: 'Defective application verification (NSP window label; scope not described in the guidelines)', sourceUrl: NSP_URL, locator: '2026-27 list' },
  { id: 'institute', order: 3, owner: 'institute', label: 'Institute verification with scanned certificate', sourceUrl: UGC_2021, locator: 'section 6(IX)' },
  { id: 'officer', order: 4, owner: 'DNO/SNO/MNO', label: 'Nodal officer verification', sourceUrl: NSP_URL, locator: '2026-27 list; FAQ 11' },
  { id: 'merit', order: 5, owner: 'UGC/NSP', label: 'State-wise merit list and result', sourceUrl: UGC_2021, locator: 'section 1' },
  { id: 'pay', order: 6, owner: 'UGC via PFMS', label: 'DBT payment to the student\'s bank account', sourceUrl: UGC_2021, locator: 'section 8' },
  { id: 'grievance', order: 7, owner: 'UGC / NSP helpdesk', label: 'Questions and grievances: UGC scholarship helpline, NSP helpline, institute and State nodal officers (FAQ 16)', sourceUrl: UGC_HOME, locator: 'Contact block' },
];

export const NOT_VERIFIED = Object.freeze([
  'Whether the 2026-27 NSP window is for fresh applications, renewals or both (listing does not say).',
  'Any UGC notice dated for the 2026-27 cycle (none found on the UGC home page or scholarship pages).',
  'Page-level publication dates of the guidelines (2016, 2017, 2021 documents print no full date).',
  'Issuing offices, validity periods and formats for domicile and income certificates.',
  'Content of the UGC public notice on Ishan Uday results (scanned image, not read).',
  'The Ishan Uday grievance escalation beyond the helplines and nodal officers named above.',
  'Which of the Rs 8,000 x 10 months and the older Rs 5,400 / Rs 7,800 figures applies to a given student: only the newer figure appears in current-basis documents; no course-type split is stated there.',
]);

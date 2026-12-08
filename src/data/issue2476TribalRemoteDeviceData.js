/**
 * @file issue2476TribalRemoteDeviceData.js
 * @description Source-grounded records on digital device access for tribal (ST) and remote-area students (#2476). They separate
 * three things that are easily confused, because each has a different route:
 * 1. money paid to an individual ST student who applies on the National Scholarship Portal (the Rs 45,000 one-time computer and
 *    accessories component of the Ministry of Tribal Affairs scholarship for higher education of ST students, "Top Class");
 * 2. devices and smart classrooms held by a school, which a student does not apply for (Eklavya Model Residential Schools); and
 * 3. the alternatives the Ministry of Education points to where no device or network is available (DIKSHA, radio, textbooks).
 * The central government gives no laptop or tablet to an individual tribal or remote-area student in the sources read; state tribal
 * laptop schemes were not researched (see `COVERAGE_GAPS`).
 *
 * Fact shape: { value, quote, quoteBasis, locator, sourceUrl, publishedOn, dateBasis, lastVerifiedOn }.
 * `quoteBasis: 'machine_checked_text'`: the quote was matched by script against the text extracted from the fetched file on
 * 2026-12-07. `publishedOn: null` means no date is printed; `dateBasis` then says what the source prints. All records are
 * `pending_review`. Already covered elsewhere and not repeated: the DEPwD Top Class grants for students with disabilities
 * (`depwd-top-class-laptop-aids`, #2477), the broadband and Wi-Fi infrastructure programmes (#2475), and the fake "free laptop"
 * claims (#2439).
 */

export const LAST_VERIFIED = '2026-12-07';

const GUIDELINE = 'https://scholarships.gov.in/public/schemeGuidelines/tribalfellowshipguideline.pdf';
const FAQ = 'https://scholarships.gov.in/public/schemeGuidelines/tribalfellowshipfaq.pdf';
const ANNUAL_REPORT = 'https://tribal.gov.in/uploads/2026/10/c53ef064-f55d-4fbc-9e85-599b645d81a3.pdf';
const NSP = 'https://scholarships.gov.in/';
const PIB_HPCL = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2310584';
const PIB_MOE_2022 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=1844731';
const PIB_MOE_2023 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=1945057';

const TEXT = 'machine_checked_text';

const GUIDE_BASIS = 'The guideline prints no issue date; its cover states the scheme period "2021-22 to 2025-26".';
const FAQ_BASIS = 'The FAQ prints no issue date; its heading says "FAQs for Students for NSP A.Y-2025-26".';
const AR_BASIS = 'The Annual Report 2024-25 prints no publication date; the file sits under a 2026/10 upload folder, which is not a printed date.';
const NSP_BASIS = 'The NSP home page prints no date for this notice; it shows the portal open for academic year 2026-27 from 1 June 2026 and "Last update on November 2026".';

const fact = (value, quote, locator, sourceUrl, publishedOn, dateBasis, extra = {}) => ({
  value, quote, quoteBasis: TEXT, locator, sourceUrl, publishedOn, dateBasis, lastVerifiedOn: LAST_VERIFIED, ...extra,
});
const noWindow = { opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, applyUrl: null };

export const TRIBAL_DEVICE_RECORDS = [
  {
    id: 'mota-st-top-class-computer-grant',
    name: 'Ministry of Tribal Affairs: one-time Rs 45,000 computer and accessories assistance for ST students (National Scholarship for Higher Education, "Top Class")',
    kind: 'scholarship_component',
    routeKind: 'direct_application_institution_verified',
    benefitForm: 'dbt-cash',
    administeringBody: 'Ministry of Tribal Affairs, Government of India; applications on the National Scholarship Portal, verified by the institute',
    sourceUrl: GUIDELINE,
    publishedOn: null,
    publishedBasis: GUIDE_BASIS,
    schemePeriod: { startsOn: '2021-04-01', endsOn: '2026-03-31', basis: 'The cover states the period "2021-22 to 2025-26"; 1 April 2021 and 31 March 2026 are the first and last days of those financial years, derived here.' },
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: {
      route: 'online_nsp_then_institute_verification',
      lastPrintedWindow: { academicYear: '2024-25', opensOn: '2024-06-30', closesOn: '2024-12-15', factField: 'lastPrintedWindow' },
      note: 'Apply online on the National Scholarship Portal after admission to a notified institute. The only window dates printed are those of 2024-25 (30 June to 15 December 2024). No dated notice for 2026-27 was found for this scheme, so no window is shown.',
      ...noWindow,
    },
    facts: {
      computerAmount: fact(
        'One-time assistance of Rs 45,000 during the course tenure for a computer and accessories, which may be a desktop or laptop. It is given without bills or vouchers.',
        'Rs.45000/- (One-time Computer & accessories may',
        'Guideline, Part B, clause 2.5 "Value of Scholarship", table row 4', GUIDELINE, null, GUIDE_BASIS,
      ),
      deviceChoice: fact(
        'The accessories may be a desktop, laptop or similar; the student buys the device. No laptop is handed over and no model is specified.',
        'be Desktop/Laptop etc.',
        'Guideline, Part B, clause 2.5, table row 4 remarks', GUIDELINE, null, GUIDE_BASIS,
      ),
      noBills: fact(
        'The computer and accessories component is paid without bills or vouchers.',
        '(Without bills/vouchers)',
        'Guideline, Part B, clause 2.5, table row 4 remarks', GUIDELINE, null, GUIDE_BASIS,
      ),
      incomeLimit: fact(
        'Total family income of the student from all sources should not exceed Rs 6.0 lakh per annum. The guideline sets out how it is counted (both parents, spouse for married candidates, no limit for an orphan supported by a guardian).',
        'should not exceed Rs.6.0 lakh per annum',
        'Guideline, Part B, clause 2.2 "Income Criteria"', GUIDELINE, null, GUIDE_BASIS,
      ),
      eligibility: fact(
        'ST students who have secured admission in the notified institutions and courses approved by the Ministry. A student who gets this scholarship cannot claim any other Centre or State scholarship for the same study.',
        'Students availing this scholarship are not eligible to claim benefit of any',
        'Guideline, Part B, clause 2.1 "Eligibility", Note 1', GUIDELINE, null, GUIDE_BASIS,
      ),
      institutions: fact(
        'Only institutes on the Ministry\'s notified list qualify. The guideline\'s Annexure-I lists 252 institutions; the Ministry\'s Annual Report 2024-25 says 265. The lists differ in size; check the current list before relying on either.',
        'The present list of 252 notified Institution is given at Annexure- I.',
        'Guideline, Part B, clause 2.3', GUIDELINE, null, GUIDE_BASIS,
      ),
      institutionsAnnualReport: fact(
        'The Annual Report 2024-25 describes the scheme as for students in "notified 265 institutions", with the scheme running since 2007-08.',
        'notified 265 institutions',
        'Annual Report 2024-25, para 8.25, National Scholarship (Top Class)', ANNUAL_REPORT, null, AR_BASIS,
      ),
      applyOnNsp: fact(
        'Applications are invited, processed and approved, and the scholarship is paid, through the National Scholarship Portal. The opening and closing dates are advertised on the portal each year.',
        'Applications are invited, processed, approved and scholarship is disbursed through',
        'Guideline, Part B, clause 3.1 "Online Application through Portal"', GUIDELINE, null, GUIDE_BASIS,
      ),
      lateApplications: fact(
        'Applications submitted after the cut-off date and time are not considered.',
        'The applications submitted after the cut-off date and time shall not be',
        'Guideline, Part B, clause 3.1', GUIDELINE, null, GUIDE_BASIS,
      ),
      documents: fact(
        'Documents uploaded on the portal include an ST or PVTG certificate (fresh candidates, signed and stamped by the competent authority), an income certificate for the financial year before the selection year (fresh candidates), a fee receipt, a scanned bank passbook in the student\'s name, and the marksheet of the qualifying examination. These are uploaded only on the official portal; Civic Help Setu never collects them.',
        'Income Certificate for the F.Y',
        'Guideline, Part B, clause 3.3 "Documents Required", table', GUIDELINE, null, GUIDE_BASIS,
        { items: ['ST or PVTG certificate (fresh candidates)', 'Income certificate for the preceding financial year (fresh candidates)', 'Fee receipt', 'Scanned copy of the bank passbook, in the student\'s name', 'Marksheet or certificate of the qualifying examination'] },
      ),
      payment: fact(
        'The computer and accessories, books, stipend and non-refundable fees are paid directly to the student by Direct Benefit Transfer into an Aadhaar-seeded bank account; tuition and admission fee go to the institute.',
        'will be released to students through PFMS-Direct Benefit Transfer (DBT) mode into their',
        'Guideline, Part B, clause 4.1 "Payment process", Component I', GUIDELINE, null, GUIDE_BASIS,
      ),
      onceOnly: fact(
        'Computer charges are given to a student once during the tenure of the course, even if the computer was lost.',
        'Computer charges will be given to the student once during the',
        'FAQ, "Question 3" on computer charges', FAQ, null, FAQ_BASIS,
      ),
      lastPrintedWindow: fact(
        'For 2024-25 the portal opened on 30 June 2024 and stayed open till 15 December 2024. This is a past window; it does not say when 2026-27 opens.',
        'The NSP portal was opened from 30.06.2024 and remained open till 15.12.2024 for inviting applications.',
        'Annual Report 2024-25, para 8.27', ANNUAL_REPORT, null, AR_BASIS,
      ),
      grievance: fact(
        'Students can register a grievance on the Ministry of Tribal Affairs grievance portal (tribal.nic.in/grievance) or call the Scholarship Division of the Ministry on 011-23345179, which the FAQ says is only for this scheme.',
        'Scholarship Division of this Ministry: 011- 23345179',
        'FAQ, "Handling Grievances", Question 1', FAQ, null, FAQ_BASIS,
      ),
      nspNoticeBoard: fact(
        'The NSP home page notices read on 2026-12-07 print closing dates for other central schemes but none for this scheme, so no 2026-27 window is shown.',
        'The Portal is open for Academic year 2026-27',
        'NSP home page, notice list', NSP, null, NSP_BASIS,
      ),
    },
    notRead: [
      'a 2026-27 guideline or continuation order after the scheme period ended on 31 March 2026',
      'the current notified institute list',
      'the NSP application form itself (login needed)',
      'the NSP closing date for this scheme in 2026-27',
    ],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the Ministry guideline, FAQ, Annual Report 2024-25 and NSP home page.' }],
  },
  {
    id: 'emrs-school-held-digital-facilities',
    name: 'Eklavya Model Residential Schools: school-held tablets, computer labs and smart classrooms (not given to individual students)',
    kind: 'institution_infrastructure',
    routeKind: 'institution_held_no_student_application',
    benefitForm: 'infrastructure',
    administeringBody: 'Ministry of Tribal Affairs with NESTS; NSTFDC and HPCL (Rajasthan project); ERNET India under MeitY (smart classes)',
    sourceUrl: PIB_HPCL,
    publishedOn: '2026-09-15',
    publishedBasis: 'PIB release "Posted On: 15 SEP 2026".',
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: { route: 'none_students_do_not_apply', note: 'These are facilities installed in schools. A student does not apply and nothing is handed to a student to keep.', ...noWindow },
    facts: {
      hpclProject: fact(
        'NSTFDC and HPCL signed an MoU for computer lab-cum-smart classroom facilities in 29 functional Eklavya Model Residential Schools across 11 districts of Rajasthan, at a budget of Rs 16.01 crore, planned to finish within six months of signing.',
        'The project, with a total budget of ₹16.01 crore approved by the HPCL Board',
        'PIB release 2310584, body text', PIB_HPCL, '2026-09-15', 'PIB release "Posted On: 15 SEP 2026".',
      ),
      tablets: fact(
        'Each school gets 10 tablets pre-loaded with competitive-examination coaching material, plus internet with a one-year subscription. The tablets are for the school, not for individual students to keep.',
        'In addition, 10 tablets pre-loaded with coaching material for competitive examinations will be provided in each school.',
        'PIB release 2310584, body text', PIB_HPCL, '2026-09-15', 'PIB release "Posted On: 15 SEP 2026".',
      ),
      reach: fact(
        'The schools benefit more than 10,000 Scheduled Tribe students every year, with equal representation of girls; at full capacity up to 13,920 students in classes VI to XII.',
        'The schools will benefit more than 10,000 Scheduled Tribe students every year',
        'PIB release 2310584, body text', PIB_HPCL, '2026-09-15', 'PIB release "Posted On: 15 SEP 2026".',
      ),
      roles: fact(
        'NSTFDC is responsible for implementation and procurement; NESTS for academic validation; the State EMRS Society and school Principals for site readiness and day-to-day use.',
        'NSTFDC responsible for implementation and procurement',
        'PIB release 2310584, body text', PIB_HPCL, '2026-09-15', 'PIB release "Posted On: 15 SEP 2026".',
      ),
      smartClassPhases: fact(
        'Under the MeitY-ERNET India smart class project, smart classrooms were set up in 174 EMRSs in Phases 1 and 2; Phase 3 aims to extend them to 154 more EMRSs.',
        'The third phase of the project aims to extend smart class enablement to 154 additional EMRSs,',
        'Annual Report 2024-25, "Smart Classroom Establishment in EMRSs"', ANNUAL_REPORT, null, AR_BASIS,
      ),
      smartClassContents: fact(
        'The project provides a digital interactive board, access point, UPS, manpower support and BSNL internet facilities in the school.',
        'provide a digital interactive board, access point, UPS, manpower',
        'Annual Report 2024-25, "Smart Classroom Establishment in EMRSs"', ANNUAL_REPORT, null, AR_BASIS,
      ),
    },
    notRead: ['which individual EMRS has which facilities', 'the status of Phase 3', 'completion of the Rajasthan project (planned within six months of signing)'],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the PIB release of 15 September 2026 and the Annual Report 2024-25.' }],
  },
  {
    id: 'moe-remote-area-learning-without-device',
    name: 'Ministry of Education: learning options where a device or network is not available (PM e-Vidya, radio, textbooks), as stated in 2022 and 2023',
    kind: 'information_only',
    routeKind: 'no_application',
    benefitForm: 'service',
    administeringBody: 'Department of School Education and Literacy, Ministry of Education',
    sourceUrl: PIB_MOE_2022,
    publishedOn: '2022-07-25',
    publishedBasis: 'PIB release "Posted On: 25 JUL 2022" (a Lok Sabha written reply).',
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: { route: 'none_services_not_applied_for', note: 'These are public learning channels, not a benefit with an application.', ...noWindow },
    facts: {
      noDeviceOptions: fact(
        'Where a mobile device or DTH television is not available, the Ministry lists community radio stations, the CBSE podcast Shiksha Vani, textbooks and worksheets supplied to the learner\'s residence, and community or mohalla classes.',
        'Where the digital facility (Mobile Device/ DTH television) is not available',
        'PIB release 1844731, body text', PIB_MOE_2022, '2022-07-25', 'PIB release "Posted On: 25 JUL 2022".',
      ),
      stateTablets: fact(
        'The reply says pre-loaded tablets in various States and UTs are used effectively in remote rural areas where online classes are difficult. It does not say who receives them or give a scheme to apply for.',
        'pre-loaded tablets in various states and UTs are effectively used in remote rural areas where online classes are difficult',
        'PIB release 1844731, body text', PIB_MOE_2022, '2022-07-25', 'PIB release "Posted On: 25 JUL 2022".',
      ),
      teacherTabs: fact(
        'The 1,482,565 tablets mentioned in the same reply were sanctioned to teachers dealing with primary classes, not to students.',
        'Total 1482565 TABs have been sanctioned to the teachers dealing primary classes.',
        'PIB release 1844731, body text', PIB_MOE_2022, '2022-07-25', 'PIB release "Posted On: 25 JUL 2022".',
      ),
      pmEVidyaReach: fact(
        'A 2023 Rajya Sabha reply says the Ministry offers educational programmes through DTH channels and web platforms under PM e-Vidya, particularly for rural, tribal and remote areas.',
        'Ministry of Education offers high quality educational programmes through DTH channels as well as web platforms',
        'PIB release 1945057, body text', PIB_MOE_2023, '2023-08-02', 'PIB release "Posted On: 02 AUG 2023".',
      ),
    },
    notRead: ['the current status of the PM e-Vidya channels (the sources are from 2022 and 2023)'],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from two PIB parliamentary replies.' }],
  },
];

/** Fixed choices for the indicative Top Class screen. Nothing else is accepted. */
export const SCREEN_CHOICES = Object.freeze({
  notifiedInstitute: ['yes', 'no', 'unsure'],
  incomeBand: ['up_to_6_lakh', 'above_6_lakh', 'unsure'],
  alreadyHadComputerGrant: ['yes', 'no', 'unsure'],
  otherScholarshipSameStudy: ['yes', 'no', 'unsure'],
});

/** The route each kind of help takes, so a student knows whether they apply, the school holds it, or nothing is applied for. */
export const ROUTE_MEANING = Object.freeze({
  direct_application_institution_verified: 'You apply online on the National Scholarship Portal after admission; the institute verifies; money is paid to your bank account. You buy the device yourself.',
  institution_held_no_student_application: 'The school gets the equipment. You do not apply and you do not take it home.',
  no_application: 'A public learning service. There is nothing to apply for.',
});

export const OFFICIAL_LINKS = Object.freeze([
  { url: NSP, purpose: 'National Scholarship Portal: where the Top Class application is made and the yearly dates are advertised. A login is needed to apply; it was not used.', httpStatusOn20261207: 200 },
  { url: GUIDELINE, purpose: 'Official Ministry of Tribal Affairs guideline (scheme period 2021-22 to 2025-26).', httpStatusOn20261207: 200 },
  { url: FAQ, purpose: 'Official FAQ for students, A.Y. 2025-26.', httpStatusOn20261207: 200 },
  { url: 'https://tribal.nic.in/Grievance/', purpose: 'Ministry of Tribal Affairs grievance portal named in the FAQ.', httpStatusOn20261207: 200 },
  { url: ANNUAL_REPORT, purpose: 'Ministry of Tribal Affairs Annual Report 2024-25.', httpStatusOn20261207: 200 },
  { url: PIB_HPCL, purpose: 'PIB release of 15 September 2026 on the EMRS computer-lab project in Rajasthan.', httpStatusOn20261207: 200 },
  { url: 'https://www.myscheme.gov.in/', purpose: 'Discovery link named in the issue. Script-rendered; not a registration form and not used as a source.', httpStatusOn20261207: 200 },
]);

export const FETCH_EVIDENCE = Object.freeze([
  { url: GUIDELINE, bytes: 945507, sha256: '038496d08d76dafd333cb553449229b3c69e9a09aed45a36258c7cba0fb58856' },
  { url: FAQ, bytes: 267847, sha256: '3a1160f159832c04770d64bdb53679e668d8097f661dfc5cfb74b0c7d5fcb261' },
  { url: ANNUAL_REPORT, bytes: 16220729, sha256: '87c78422fba8f455ca4d0879082a27c6f5ba31f44a4a1bd9ff79f4bdd4b234b8' },
  { url: PIB_HPCL, bytes: 108737, sha256: '689dd232bcf83f2b0389d51047b9dc47ef6082a1250831ff666dd47368921bd3' },
  { url: PIB_MOE_2022, bytes: 117574, sha256: '1b8cbc7ccc4459a0ebcb724830dde93fe16a0ab943edf2100bef2c76859d8abb' },
  { url: PIB_MOE_2023, bytes: 90224, sha256: '4473325994123fdbc5be5f029f5f6407dd271bbe70d8ce7cd3464bfeb4a87224' },
  { url: NSP, bytes: 110289, sha256: 'e6ea8fb47de79603465478b480f65acc7db81208acc2b14a8b4bf9616d9197b0' },
]);

export const COVERAGE_GAPS = Object.freeze([
  'The Top Class guideline covers 2021-22 to 2025-26. No continuation order or 2026-27 guideline was read, so whether the Rs 45,000 component continues after 31 March 2026 is not confirmed.',
  'No 2026-27 application window for the Top Class scheme is printed on the NSP home page; only the 2024-25 window (30 June to 15 December 2024) is on record.',
  'The notified institute list differs between the guideline (252) and the Annual Report (265); the current list was not read.',
  'No central scheme giving a laptop or tablet to an individual tribal or remote-area student was found. State tribal-welfare laptop and tablet schemes (for example in Odisha, Chhattisgarh, Madhya Pradesh, Jharkhand, Maharashtra) were not researched, so absence here is not proof that none exists.',
  'The PM e-Vidya and tablet statements are from 2022 and 2023 and are not confirmed as current.',
  'The ST Post-Matric scholarship and the National Fellowship (research) are covered by other guides and are not repeated.',
  'myScheme.gov.in is script-rendered and returned no scheme text, so it was not used as a source.',
]);

export const SAFETY_WARNINGS = Object.freeze([
  'The Top Class application is made only on the National Scholarship Portal (scholarships.gov.in) with the help of your institute. No source read asks for a fee or an agent; do not pay anyone to "arrange" a laptop or computer grant.',
  'Civic Help Setu never collects Aadhaar numbers, OTPs, bank details, caste certificates or any document scan. The official portal asks for them; enter them only there.',
  'Tablets and computer labs at Eklavya schools belong to the school. A message offering a free tablet or laptop to a tribal student in return for a form or a fee is not from these programmes. See the PIB fact-check record "viral-free-laptop-claims" (#2439).',
  'This is information, not an approval. Meeting the conditions does not guarantee payment.',
]);

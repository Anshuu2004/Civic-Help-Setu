/**
 * @file issue2461StudentAssetData.js
 * @description Versioned, source-grounded records for State student asset benefits (#2461): bicycle, scooty and tablet/smartphone
 * schemes, plus a record that explains the viral "free student laptop" claim.
 *
 * Every fact is a field-level record { value, quote, locator, sourceUrl, publishedOn, publishedNote, lastVerifiedOn }.
 * - `quote` is a short verbatim fragment of the source text (Hindi where the source is Hindi), so a reviewer can find it.
 * - `publishedOn: null` means the page prints no publication date; `publishedNote` says what it does print. Nothing is guessed.
 * - All sources were read on 2026-12-07. Anything not read from an official page is absent, not invented.
 * `student` holds the filter keys (class or course level, gender, institution type). Each key is taken from the fact named in
 * `student.basisField`; it is a search aid and never an eligibility decision.
 * Records are `pending_review`, so no application route can be shown as open until a maintainer approves them.
 */

export const LAST_VERIFIED = '2026-12-07';

const fact = (value, quote, locator, sourceUrl, publishedOn = null, publishedNote = null) => ({
  value, quote, locator, sourceUrl, publishedOn, publishedNote, lastVerifiedOn: LAST_VERIFIED,
});

const TN_BCW = 'https://bcw.tn.gov.in/sub_page/9';
const WB_PAGE = 'https://wb.gov.in/government-schemes-details-saboojsathi.aspx';
const BIHAR_PAGE = 'https://betastate.bihar.gov.in/womenempowerment';
const RAJ_PAGE = 'https://hte.rajasthan.gov.in/80575';
const UP_FAQ = 'https://digishakti.up.gov.in/en/faq.html';
const UP_ABOUT = 'https://digishakti.up.gov.in/en/about-project.html';
const FAKE_LAPTOP = 'https://www.newsonair.gov.in/govt-warns-public-against-fake-students-laptop-scheme-2026-messages';
const PIB_FC = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2206735&reg=3&lang=1';

const noRoute = (note) => ({ mode: 'not_described', cycle: null, opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, applyUrl: null, note });

export const STUDENT_ASSET_RECORDS = [
  {
    id: 'tn-free-bicycle-class-11',
    name: 'Tamil Nadu: free bicycles for Class 11 students',
    kind: 'scheme',
    assetTypes: ['bicycle'],
    implementingBody: 'Directorate of Backward Classes Welfare, Government of Tamil Nadu',
    coverage: { scope: 'state', states: ['Tamil Nadu'] },
    benefitForm: 'in-kind-asset',
    student: { levels: ['class-11'], genders: ['girls', 'boys'], institutionTypes: ['government', 'government-aided', 'partially-government-aided'], basisField: 'targetGroup' },
    financialYear: null,
    sourceUrl: TN_BCW,
    publishedOn: null,
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: noRoute('The page says bicycles are distributed every year but does not describe how a student gets one, and it names no year or dates. Other Tamil Nadu documents on bicycles for 2026-27 were not read, so this page may not describe the current year.'),
    links: [{ url: TN_BCW, role: 'official department page', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200. The page prints no publication or update date.' }],
    facts: {
      targetGroup: fact(
        'Class 11 students, girls and boys, studying in Government, Government Aided and Partially Government Aided schools across Tamil Nadu.',
        '11th Standard (Girls and Boys) Students Studying in Government',
        'Page "Supply of Bi-Cycles", section "Eligibility", item 1', TN_BCW,
      ),
      incomeCriteria: fact(
        'The page states bicycles go to these students "irrespective of parental Income", so no income limit is stated.',
        'irrespective of parental Income',
        'Page "Supply of Bi-Cycles", "Distribution of Bi-Cycles"', TN_BCW,
      ),
      eligibilityNote: fact(
        'Students who use a free bus pass are also eligible to get bicycles.',
        'Students availing Free Bus Pass also eligible to get Bicycles.',
        'Page "Supply of Bi-Cycles", section "Eligibility", item 2', TN_BCW,
      ),
      exclusions: fact(
        'Students staying in hostels inside the school premises and students in residential schools are not eligible.',
        'are not eligible to get Bicycles.',
        'Page "Supply of Bi-Cycles", section "Eligibility", item 3', TN_BCW,
      ),
    },
    journey: [
      { n: 1, field: 'targetGroup', text: 'Bicycles are for Class 11 students of government and aided schools. Ask your school how distribution is done this year.' },
    ],
    notRead: ['how a student applies or is selected', 'documents', 'year or dates of the current distribution', 'status tracking', 'grievance contact', 'other 2026-27 Tamil Nadu bicycle documents'],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the department page.' }],
  },
  {
    id: 'wb-sabooj-sathi-bicycles',
    name: 'West Bengal: Sabooj Sathi bicycles for Class IX to XII',
    kind: 'scheme',
    assetTypes: ['bicycle'],
    implementingBody: 'Government of West Bengal; West Bengal SC ST Development & Finance Corporation is the nodal agency for procurement and distribution',
    coverage: { scope: 'state', states: ['West Bengal'] },
    benefitForm: 'in-kind-asset',
    student: { levels: ['class-9', 'class-10', 'class-11', 'class-12'], genders: ['girls', 'boys'], institutionTypes: ['government', 'government-aided', 'government-sponsored'], basisField: 'targetGroup' },
    financialYear: null,
    sourceUrl: WB_PAGE,
    publishedOn: '2022-05-02',
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: noRoute('The page describes the launch rollout (Class X to XII in 2015-16, Class IX the next year) and does not describe a student application route or any current year. The page itself says it was last updated on 2 May 2022, so it is an old source.'),
    links: [
      { url: WB_PAGE, role: 'official state schemes page', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200. Page says "Last updated on: Monday, 2nd May, 2022".' },
      { url: 'https://wbsaboojsathi.gov.in/', role: 'portal named by a search result; not confirmed by any page read', checkedOn: LAST_VERIFIED, result: 'unreachable', detail: 'No connection could be made from this check. Do not use until a maintainer confirms it from an official page.' },
    ],
    facts: {
      targetGroup: fact(
        'Students of Class IX to XII in all Government run, Government aided and Government sponsored schools. Target stated on the page: about 40 lakh students.',
        'distribution of bi-cycles to the students of class IX to XII in all Govt. run/ Govt. aided/ Govt. sponsored schools',
        'Page "Schemes - Sabooj Sathi", first paragraph', WB_PAGE, '2022-05-02', 'Printed as "Last updated on: Monday, 2nd May, 2022".',
      ),
      rollout: fact(
        'The page says Class X to XII were covered in the last financial year (2015-16) and Class IX "will be covered in the present financial year". It does not name that year, so no current-year coverage is stated.',
        'Students of Class IX will be covered in the present financial year.',
        'Page "Schemes - Sabooj Sathi", first paragraph', WB_PAGE, '2022-05-02', 'Printed as "Last updated on: Monday, 2nd May, 2022".',
      ),
      implementingAgency: fact(
        'West Bengal SC ST Development & Finance Corporation is the nodal agency for procurement and distribution of bicycles.',
        'has been declared as the nodal agency for procurement and distribution of bi-cycles',
        'Page "Schemes - Sabooj Sathi", first paragraph', WB_PAGE, '2022-05-02', 'Printed as "Last updated on: Monday, 2nd May, 2022".',
      ),
    },
    journey: [
      { n: 1, field: 'targetGroup', text: 'The scheme covers Class IX to XII students of government, aided and government-sponsored schools. Ask your school whether bicycles are being distributed this year.' },
    ],
    notRead: ['student application or selection route', 'documents', 'current year and dates', 'status tracking', 'grievance contact', 'whether the portal wbsaboojsathi.gov.in is real and working'],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the state schemes page dated 2022-05-02.' }],
  },
  {
    id: 'bihar-mukhyamantri-balika-cycle',
    name: 'Bihar: Mukhyamantri Balika Cycle Yojana (Class 9 girls)',
    kind: 'scheme',
    assetTypes: ['bicycle'],
    implementingBody: 'Government of Bihar (the source page does not name the implementing department; not verified)',
    coverage: { scope: 'state', states: ['Bihar'] },
    benefitForm: 'grant',
    student: { levels: ['class-9'], genders: ['girls'], institutionTypes: [], basisField: 'benefit' },
    financialYear: null,
    sourceUrl: BIHAR_PAGE,
    publishedOn: null,
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: noRoute('The page gives a one-time amount and the class, but no application route, documents, dates or contact. The host is a "beta" subdomain of the state portal, so a maintainer should confirm the permanent official page.'),
    links: [{ url: BIHAR_PAGE, role: 'state portal women-empowerment page (beta subdomain)', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200. No publication date printed.' }],
    facts: {
      benefit: fact(
        'A one-time financial aid of Rs 3000 is given to girls studying in standard 9. The page calls this a financial aid; it does not say it is the cycle itself or how it is paid.',
        'a one-time financial aid of rupees 3000 is given to the girls studying in standard 9',
        'Page section "Mukhyamantri Balika Cycle Yojana"', BIHAR_PAGE,
      ),
      background: fact(
        'The scheme started in 2007 to help girls who were dropping out after middle school because high schools were far from home.',
        'has been started in the year 2007',
        'Page section "Mukhyamantri Balika Cycle Yojana"', BIHAR_PAGE,
      ),
    },
    journey: [
      { n: 1, field: 'benefit', text: 'The page names Class 9 girls and a one-time Rs 3000 financial aid. It gives no application steps, so ask your school or the District Education Officer how to claim it.' },
    ],
    notRead: ['application route and documents', 'implementing department', 'income, category or institution conditions', 'whether Rs 3000 is the current amount', 'dates and status tracking', 'grievance contact', 'the Education Department portal text on the Balak and Balika cycle scheme'],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the state portal page.' }],
  },
  {
    id: 'rajasthan-kalibai-bheel-scooty',
    name: 'Rajasthan: Kalibai Bheel Medhavi Chhatra Scooty Yojana',
    kind: 'scheme',
    assetTypes: ['scooter'],
    implementingBody: 'Commissioner, College Education Department, Rajasthan, Jaipur (nodal department as printed in Hindi on the page)',
    coverage: { scope: 'state', states: ['Rajasthan'] },
    benefitForm: 'in-kind-asset',
    student: { levels: ['undergraduate-year-1'], genders: ['girls'], institutionTypes: ['college-in-rajasthan'], basisField: 'mandatoryEligibility' },
    financialYear: null,
    sourceUrl: RAJ_PAGE,
    publishedOn: null,
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: {
      mode: 'window', cycle: null, opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, applyUrl: null,
      note: 'Online application on the State Single Sign-On (SSO) portal, verified by the college principal. The page prints no application dates for any year, so no window is shown. The page is a rules page hosted on a college microsite of the Higher Education department; no SSO link is recorded because none was read.',
    },
    links: [{ url: RAJ_PAGE, role: 'official department rules page (college microsite)', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200. Footer shows "Last Updated Date: 23-11-2026"; that is the site footer, not a notice date.' }],
    facts: {
      benefit: fact(
        'Free scooty for meritorious girl students, with the transport cost of registration and transfer, one year of general insurance and five years of third-party insurance, 2 litres of petrol once and a helmet. Girls with disability may be given a motorised tricycle instead of a scooty if they ask. No rupee amount is stated.',
        'मेधावी छात्राओं को निःशुल्क स्कूटी',
        'Page section 2 "Benefits"', RAJ_PAGE,
      ),
      mandatoryEligibility: fact(
        'Passed Class 12 with at least 65% marks from the Rajasthan Board (RBSE) or at least 75% from CBSE; regularly studying in the first year of a degree course (BA, BSc, BCom, BTech, MBBS, BCA and so on) in a college in Rajasthan; a gap of more than one year after Class 12 makes a student ineligible.',
        'बोर्ड से 12वीं परीक्षा न्यूनतम 65% अंकों से उत्तीर्ण।',
        'Page section 3 "Eligibility Criteria", first to fourth bullets', RAJ_PAGE,
      ),
      incomeCriteria: fact(
        'Total annual income of parent or guardian must be less than Rs 2,50,000.',
        '₹2,50,000/- (ढाई लाख रुपये) से कम होनी चाहिए',
        'Page section 3 "Eligibility Criteria", income bullet', RAJ_PAGE,
      ),
      exclusions: fact(
        'A student who already got a scooty on the basis of any earlier class is not eligible again. The scooty cannot be sold or transferred within 5 years of the registration date. The page also says girls receiving another scholarship are eligible for this scheme.',
        'पूर्व में किसी भी कक्षा के आधार पर स्कूटी का लाभ प्राप्त कर चुकी छात्राएं पुनः स्कूटी हेतु पात्र नहीं होंगी।',
        'Page section 5 "Important rules and warning", item 2; section 3 last bullet', RAJ_PAGE,
      ),
      documents: fact(
        'Class 12 marksheet; certificate of regular Class 12 pass from the head of institution; current college fee receipt and regular-study certificate; domicile certificate; caste or minority/EBC/MBC certificate if applicable; parent or guardian income certificate not older than 6 months; BPL card copy if applicable; Aadhaar and Jan Aadhaar card copies; disability certificate if applicable. Civic Help Setu does not collect any of these.',
        'आधार कार्ड एवं जन आधार कार्ड की प्रति',
        'Page section 4 "Required documents"', RAJ_PAGE,
      ),
      howToApply: fact(
        'Eligible girls fill the application online through the SSO portal. The college principal checks and verifies it and forwards it to the District Nodal Officer, who forwards it to the Commissionerate.',
        'पात्र छात्राओं द्वारा SSO Portal के माध्यम से ऑनलाइन आवेदन भरा जाएगा।',
        'Page section 5 "How to Apply"', RAJ_PAGE,
      ),
      yearInForce: fact(
        'The scheme is effective from financial year 2020-21 (1 April 2020).',
        'यह योजना वित्तीय वर्ष 2020-21 (01 अप्रैल 2020) से प्रभावी है।',
        'Page section 1 "Overview and objectives"', RAJ_PAGE,
      ),
    },
    journey: [
      { n: 1, field: 'mandatoryEligibility', text: 'Check the Class 12 marks condition (65% RBSE or 75% CBSE), first-year degree study in a Rajasthan college, and no gap of more than a year.' },
      { n: 2, field: 'documents', text: 'Gather the documents listed by the department. Keep them with you; Civic Help Setu never collects them.' },
      { n: 3, field: 'howToApply', text: 'Apply online on the State SSO portal. Your college principal verifies the form and sends it on to the district nodal officer.' },
    ],
    notRead: ['application dates for any year', 'the SSO application link', 'status tracking', 'correction and grievance route', 'selection ranking rules when applications exceed scooties'],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the department rules page.' }],
  },
  {
    id: 'up-digishakti-tablet-smartphone-2021-22',
    name: 'Uttar Pradesh: DigiShakti tablet and smartphone distribution (academic year 2021-22)',
    kind: 'scheme',
    assetTypes: ['tablet', 'smartphone'],
    implementingBody: 'Government of Uttar Pradesh through the DigiShakti portal and each college, institute or university (implementing department not named on the pages read)',
    coverage: { scope: 'state', states: ['Uttar Pradesh'] },
    benefitForm: 'in-kind-asset',
    student: { levels: ['graduation', 'post-graduation', 'diploma', 'skill-development', 'iti', 'medical'], genders: ['any'], institutionTypes: ['government', 'private'], basisField: 'targetGroup' },
    financialYear: '2021-22',
    sourceUrl: UP_FAQ,
    publishedOn: null,
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: {
      mode: 'institution_mediated', cycle: '2021-22', opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, applyUrl: null,
      note: 'Students did not apply; institutions sent student data. The scheme text is for academic year 2021-22 only. No later round was found on the pages read, so it is shown as closed.',
    },
    links: [
      { url: UP_FAQ, role: 'official FAQ', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200. Contains a status line "As on date (28th Dec\'21, 5pm)"; no publication date.' },
      { url: UP_ABOUT, role: 'official scheme description', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200. No date printed.' },
    ],
    facts: {
      targetGroup: fact(
        'Students in academic year 21-22 pursuing Graduation, Post-Graduation, Diploma, Skill Development, MSME and other courses in Higher Education, Technical Education, ITIs and Medical Education at government or private universities, colleges or institutes of Uttar Pradesh.',
        'Students in the academic year 21-22, pursing Graduation, Post-Graduation, Diploma',
        'FAQ "Who all are eligible for this scheme?"', UP_FAQ, null, 'No publication date; the FAQ quotes a status as of 28 Dec 2021.',
      ),
      exclusions: fact(
        'A resident of Uttar Pradesh studying in another state is not eligible. The scheme is only for students studying in Uttar Pradesh in academic year 21-22.',
        'This scheme if for the students studying in Uttar Pradesh in academic year 21-22 only.',
        'FAQ, question on residents studying in another state', UP_FAQ, null, 'No publication date; the FAQ quotes a status as of 28 Dec 2021.',
      ),
      benefit: fact(
        'Tablet PCs and smartphones, distributed through the student\'s university, college or institute. No charge was initiated by the Government of Uttar Pradesh.',
        'No charge has been initiated by the GoUP to avail the benefit.',
        'FAQ, question "Do students have to pay any fee..."', UP_FAQ, null, 'No publication date; the FAQ quotes a status as of 28 Dec 2021.',
      ),
      applicationRoute: fact(
        'Students do not register or apply on any portal. Institutions supply student data through their universities, and students are informed by their college, institute or university through SMS, email, notice or website.',
        'Students do not require registering or applying on any portal to avail the scheme benefit.',
        'FAQ, question "Do students have to register on this or any portal..."', UP_FAQ, null, 'No publication date; the FAQ quotes a status as of 28 Dec 2021.',
      ),
      grievance: fact(
        'Students are advised to check the DigiShakti portal and their institution\'s website, or contact their own college, institute or university campus, for the distribution schedule and scheme information.',
        'Students are advised to regularly visit the official portal of DigiShakti',
        'FAQ, question on where to contact', UP_FAQ, null, 'No publication date; the FAQ quotes a status as of 28 Dec 2021.',
      ),
      distribution: fact(
        'The state government will distribute tablets and smartphones to students through their respective university, college or institute.',
        'will distribute tablets/smart phones to the students through their respective university/college/institute',
        'About Scheme page, paragraph 3', UP_ABOUT,
      ),
    },
    journey: [
      { n: 1, field: 'applicationRoute', text: 'There was no student application. Colleges sent student data and told students by SMS, email or notice.' },
      { n: 2, field: 'grievance', text: 'This round was for academic year 2021-22. Ask your own college whether any later distribution is planned; do not pay anyone or share OTPs.' },
    ],
    notRead: ['any round after 2021-22', 'correction route if a student was left out', 'selection rules beyond institution data', 'implementing department'],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the DigiShakti FAQ and About pages.' }],
  },
  {
    id: 'viral-student-laptop-claims',
    name: 'Viral "National Student Laptop Scheme 2026" messages (not a scheme)',
    kind: 'fraud-warning',
    assetTypes: ['laptop'],
    implementingBody: 'Press Information Bureau Fact Check Unit (not a benefit-giving body)',
    coverage: { scope: 'national', states: [] },
    benefitForm: 'none',
    student: { levels: [], genders: [], institutionTypes: [], basisField: 'finding' },
    financialYear: null,
    sourceUrl: FAKE_LAPTOP,
    publishedOn: '2026-01-12',
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: { mode: 'not_a_scheme', cycle: null, opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, applyUrl: null, note: 'There is nothing to apply for.' },
    links: [
      { url: FAKE_LAPTOP, role: 'All India Radio news report of the PIB fact check', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200.' },
      { url: PIB_FC, role: 'PIB Fact Check reporting channels', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200.' },
    ],
    facts: {
      finding: fact(
        'The PIB Fact Check Unit said a message claiming the government offers free laptops under a "Students Laptop Scheme 2026" is fake and part of a scam, that no such scheme has been announced, and that the message asks recipients to share personal details.',
        'no such scheme has been announced by the government',
        'newsonair.gov.in report dated 12 January 2026, paragraph 1', FAKE_LAPTOP, '2026-01-12',
      ),
      reporting: fact(
        'Suspected fake government news can be sent to the PIB Fact Check WhatsApp hotline +918799711259, email factcheck@pib.gov.in, or https://factcheck.pib.gov.in.',
        'WhatsApp Hotline- +918799711259',
        'PIB release of 19 December 2025, paragraph 1', PIB_FC, '2025-12-19',
      ),
    },
    journey: [
      { n: 1, field: 'finding', text: 'Do not click links or share personal details from a "free laptop for all students" message.' },
      { n: 2, field: 'reporting', text: 'Check the claim with the PIB Fact Check Unit, or report it there.' },
    ],
    notRead: ['the original PIB Fact Check post (hosted on a non-government site, not used)'],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the AIR report and PIB release.' }],
  },
];

/** Asset types a citizen can filter by. Labels are plain-language and are not scheme facts. */
export const ASSET_TYPE_LABELS = Object.freeze({
  laptop: 'Laptop (see warning)',
  tablet: 'Tablet',
  smartphone: 'Smartphone',
  bicycle: 'Bicycle',
  scooter: 'Scooter or scooty',
});

/** Plain-language meaning of each benefit form, so grants, in-kind assets and loans are not confused. These are definitions, not scheme facts. */
export const BENEFIT_FORM_GUIDE = Object.freeze({
  grant: 'Money given to you that you do not repay.',
  subsidy: 'The government pays part of the price of an item you buy.',
  reimbursement: 'Money paid back after you have already spent it, against proof.',
  'in-kind-asset': 'The item itself is supplied, wholly or partly free.',
  'loan-linked': 'A benefit that comes with a loan you must repay.',
  concession: 'A lower price or fee than normal.',
  none: 'Not a benefit.',
});

/** Rows of the side-by-side comparison, in order. Each row reads one fact field; a missing or withheld fact is shown as not confirmed. */
export const COMPARISON_ROWS = Object.freeze([
  { key: 'targetGroup', label: 'Who it is for (class or course)', fields: ['targetGroup', 'mandatoryEligibility'] },
  { key: 'incomeCriteria', label: 'Income condition', fields: ['incomeCriteria'] },
  { key: 'exclusions', label: 'Exclusions', fields: ['exclusions'] },
  { key: 'benefit', label: 'What you get', fields: ['benefit'] },
  { key: 'route', label: 'How to get it', fields: ['howToApply', 'applicationRoute', 'distribution'] },
  { key: 'documents', label: 'Documents', fields: ['documents'] },
  { key: 'grievance', label: 'Help and grievance', fields: ['grievance', 'reporting'] },
]);

/**
 * @file issue2473RajasthanStudentLaptopData.js
 * @description Source-grounded records that answer, from official Rajasthan sources only, the question of #2473: what is the current
 * status of the Rajasthan student laptop benefit, which classes and merit cut-offs apply, and how does a student get it.
 *
 * Two different things are on official pages and must not be mixed up:
 * 1. the Rajeev Gandhi Digital Yojna (RGDY), a physical-laptop distribution for class 8 toppers run by the Secondary Education
 *    Department since 2013-14, whose scheme-portal entry was last modified in March 2024; and
 * 2. an announcement in the 2026-27 Budget Speech (11 February 2026) of an e-voucher of up to Rs 20,000 for selected meritorious
 *    students of classes 8, 10 and 12 to buy a tablet or laptop themselves, repeated in a DIPR press release of 15 February 2026.
 *    No order, guideline, selection rule, portal or date for it was found on any official page read.
 *
 * Fact shape: { value, quote, quoteBasis, locator, sourceUrl, publishedOn, dateBasis, lastVerifiedOn }.
 * `quoteBasis: 'machine_checked_text'`: the quote was matched by script against the text of the fetched official page data.
 * `quoteBasis: 'machine_checked_latin_token'`: the PDF stores its Hindi in a legacy font that does not extract as Unicode, so only a
 * Latin-script token printed in it was matched; the Hindi meaning was read from the extracted characters and is stated in `value`.
 * Hindi quotes are kept exactly as printed, including the sources' own spelling slips.
 * Claims about this scheme that appear only on non-official websites were not used (see `UNVERIFIED_CLAIMS`).
 * All records are `pending_review`.
 */

export const LAST_VERIFIED = '2026-12-07';

const RGDY_PAGE = 'https://dipr.rajasthan.gov.in/scheme/detail/249';
const DIPR_RELEASE = 'https://dipr.rajasthan.gov.in/press-release-detail/234746/85';
const BUDGET_SPEECH = 'https://finance.rajasthan.gov.in/docs/budget/statebudget/2026-2027/BudgetSpeech202627.pdf';
const DEBATE_REPLY_17FEB = 'https://finance.rajasthan.gov.in/docs/budget/statebudget/2026-2027/BudgetDebateAnnouncements17Feb2026.pdf';
const APPROPRIATION_REPLY_27FEB = 'https://finance.rajasthan.gov.in/docs/budget/statebudget/2026-2027/AppropriationReplyAnnouncements27Feb2026.pdf';
const JANSOOCHNA = 'https://jansoochna.rajasthan.gov.in/Home/HomePage';

const TEXT = 'machine_checked_text';
const LATIN = 'machine_checked_latin_token';

const RGDY_BASIS = 'The scheme page prints no date. The portal data record behind it carries a last-modified stamp of 2024-03-16 that the page does not display; it is used only as the age of the source.';
const RELEASE_BASIS = 'The release is dated 15 February 2026 (the portal prints "15 फरवरी 2026").';
const SPEECH_BASIS = 'The finance portal lists the file as "Budget Speech 2026-2027 (11.02.2026)".';

const fact = (value, quote, quoteBasis, locator, sourceUrl, publishedOn, dateBasis) => ({
  value, quote, quoteBasis, locator, sourceUrl, publishedOn, dateBasis, lastVerifiedOn: LAST_VERIFIED,
});
const noWindow = { opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, applyUrl: null };

export const RAJASTHAN_LAPTOP_RECORDS = [
  {
    id: 'rajasthan-rgdy-laptop-distribution',
    name: 'Rajasthan: Rajeev Gandhi Digital Yojna (RGDY), laptops for class 8 toppers of government schools (Secondary Education Department)',
    kind: 'running_scheme_per_portal',
    benefitForm: 'in-kind-asset',
    administeringBody: 'Secondary Education Department, Government of Rajasthan (scheme-portal entry listed under School Education)',
    sourceUrl: RGDY_PAGE,
    publishedOn: null,
    publishedBasis: RGDY_BASIS,
    statusKnownOn: '2024-03-16',
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: {
      route: 'no_application_benefit_by_office_records',
      note: 'The portal says the benefit is given as per office records and attaches no documents; no application form, window or portal is described. No window is shown.',
      ...noWindow,
    },
    facts: {
      department: fact(
        'The scheme is the Rajeev Gandhi Digital Yojna (RGDY) of the Secondary Education Department. The portal lists its start as 2013-14 and its delivery as a physical item (a laptop, not cash).',
        'Secondary Education Department',
        TEXT, 'Scheme portal entry 249, department and delivery fields', RGDY_PAGE, null, RGDY_BASIS,
      ),
      distributor: fact(
        'The portal says the laptop distribution work is done by the Secondary Education Department.',
        'लैपटाॅप वितरण का कार्य माध्यमिक शिक्षा विभाग द्वारा किया जाता है।',
        TEXT, 'Scheme portal entry 249, field "योजना का आवेदन पत्र प्राप्त करने का कार्यालय"', RGDY_PAGE, null, RGDY_BASIS,
      ),
      beneficiaries: fact(
        'The beneficiary group is stated as eligible boy and girl students of all categories (no caste or gender limit); the merit rules below decide who is eligible.',
        'समस्त वगों के पात्र छात्र एवं छात्राऐं',
        TEXT, 'Scheme portal entry 249, field "लाभान्वित वर्ग"', RGDY_PAGE, null, RGDY_BASIS,
      ),
      stateLevelCutoff: fact(
        'State-level list: the first 6,000 students of government schools, in the state merit list, who scored at least 75 per cent in the class 8 optional board examination.',
        'न्यूनतम 75 प्रतिशत अंक प्राप्त करने वाले राज्य स्तरी योग्यता सूची केे अनुसार राजकीय विद्यालयों में अघ्ययनरत प्रथम 6000 विद्यार्थियों',
        TEXT, 'Scheme portal entry 249, field "योजना की पात्रता"', RGDY_PAGE, null, RGDY_BASIS,
      ),
      districtLevelCutoff: fact(
        'District-level list: students of government schools who scored 70 per cent in the class 8 optional board examination, taken in the district merit list; 100 students per district get a laptop.',
        'कक्षा 8 में वैकल्पिक बोर्ड परीक्षा में 70 प्रतिशत अंक प्राप्त करनेे वाले जिला स्तरीय योग्यता सूची',
        TEXT, 'Scheme portal entry 249, field "योजना की पात्रता"', RGDY_PAGE, null, RGDY_BASIS,
      ),
      benefit: fact(
        'Good-quality laptops are distributed, 100 per district from the district list. The portal states no laptop price, model or specification. The text does not name a total for the state; do not rely on any total quoted on non-official sites.',
        '100-100 विद्यार्थियों को गुणवत्ता यूक्त लैपटाॅप वितरित किये जाते हैं।',
        TEXT, 'Scheme portal entry 249, field "योजना में देय सुविधाऐं"', RGDY_PAGE, null, RGDY_BASIS,
      ),
      applicationRoute: fact(
        'There is no application described: the benefit is given as per office records. The field for documents to attach says "nil".',
        'कार्यालय रेकार्ड के अनुसार ही इस योजना का लाभ प्रदान किया जाता है।',
        TEXT, 'Scheme portal entry 249, field "आवेदन प्रस्तुत करने के कार्यालय का नाम व पता"', RGDY_PAGE, null, RGDY_BASIS,
      ),
      documents: fact(
        'The documents to attach with an application are stated as nil (शून्य). Do not give anyone documents, an Aadhaar number or a bank detail to "register" for this laptop.',
        'शून्य',
        TEXT, 'Scheme portal entry 249, field "आवेदन के साथ संलग्न किये जाने वाले दस्तावेज"', RGDY_PAGE, null, RGDY_BASIS,
      ),
      whereToAsk: fact(
        'To seek the benefit, the portal names the relevant Secondary or Elementary Education Department offices and all government schools.',
        'माध्यमिक/ प्रारम्भिक शिक्षा विभाग से सम्बन्धित कार्यालय/ समस्त राजकीय विद्यालय',
        TEXT, 'Scheme portal entry 249, field "योजना का लाभ लेने के लिये संपर्क सूत्र"', RGDY_PAGE, null, RGDY_BASIS,
      ),
      nodalContact: fact(
        'The state-level nodal officer is listed (without a name) at Bikaner with a landline-style number 1512226563 and the email scholarship.ele.2013@gmail.com. The email is on a non-government domain; confirm any contact with the school or the department before writing to it.',
        'scholarship.ele.2013@gmail.com',
        TEXT, 'Scheme portal entry 249, nodal officer block', RGDY_PAGE, null, RGDY_BASIS,
      ),
    },
    links: [
      { url: JANSOOCHNA, role: 'official Jan Soochna portal named on the scheme page as the place where beneficiary data is published (not opened; shows no scheme data here)', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200 for the home page only.' },
    ],
    notRead: ['any order or guideline for the 2024-25, 2025-26 or 2026-27 distribution', 'the beneficiary lists on Jan Soochna', 'laptop specification', 'whether the scheme continues or is replaced by the e-voucher'],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the scheme-portal entry.' }],
  },
  {
    id: 'rajasthan-tablet-laptop-evoucher-2026-27',
    name: 'Rajasthan: e-voucher of up to Rs 20,000 for a tablet or laptop for meritorious students of classes 8, 10 and 12 (2026-27 Budget announcement)',
    kind: 'announced_not_operational',
    benefitForm: 'e-voucher',
    administeringBody: 'Government of Rajasthan (school education); implementing department, order and portal not stated in the sources read',
    sourceUrl: BUDGET_SPEECH,
    publishedOn: '2026-02-11',
    publishedBasis: SPEECH_BASIS,
    statusKnownOn: '2026-02-15',
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: {
      route: 'not_announced',
      note: 'No application route, portal, selection rule or date has been published in the sources read. The announcement is in the future tense. No window is shown.',
      ...noWindow,
    },
    facts: {
      budgetSpeech: fact(
        'In paragraph 61 of the Budget Speech, the Finance Minister announces a DBT / e-Voucher facility so that students can get tablets or laptops, bicycles and uniforms transparently and on time. For tablets or laptops: chosen meritorious students of classes 8, 10 and 12 will be given help of up to Rs 20,000 through an e-voucher to buy a tablet or laptop on their own. (The Hindi text is stored in a legacy font; the meaning is read from the extracted characters.)',
        'DBT/e-Voucher',
        LATIN, 'Budget Speech 2026-27, paragraph 61, item I', BUDGET_SPEECH, '2026-02-11', SPEECH_BASIS,
      ),
      tabletLaptopToken: fact(
        'The same paragraph names the device as "Tablet/ Laptop", so the support is for either a tablet or a laptop of the student\'s choice, not for a particular laptop.',
        'Tablet/ Laptop',
        LATIN, 'Budget Speech 2026-27, paragraph 61', BUDGET_SPEECH, '2026-02-11', SPEECH_BASIS,
      ),
      diprRelease: fact(
        'A DIPR press release of 15 February 2026 (the Energy Minister\'s press conference at Baran on the budget) repeats it: help of up to Rs 20,000 through an e-voucher.',
        'ई-वाउचर के माध्यम से 20 हजार रुपए तक की सहायता उपलब्ध कराई जाएगी',
        TEXT, 'DIPR press release 234746, section "टेबलेट के लिए ई-वाउचर"', DIPR_RELEASE, '2026-02-15', RELEASE_BASIS,
      ),
      classesAndSelection: fact(
        'The benefit is for "selected" (चयनित) meritorious students studying in class 8, 10 and 12. The selection rule, marks cut-off and number of students are not stated.',
        'कक्षा आठवीं, दसवीं एवं बाहरवीं में अध्ययन करने वाले चयनित मेधावी विद्यार्थियों को',
        TEXT, 'DIPR press release 234746, section "टेबलेट के लिए ई-वाउचर"', DIPR_RELEASE, '2026-02-15', RELEASE_BASIS,
      ),
      futureTense: fact(
        'Both documents are in the future tense: the help "will be made available". A budget announcement is not an order; no guideline, order or portal for the e-voucher was found.',
        'उपलब्ध कराई जाएगी',
        TEXT, 'DIPR press release 234746, section "टेबलेट के लिए ई-वाउचर"', DIPR_RELEASE, '2026-02-15', RELEASE_BASIS,
      ),
    },
    links: [
      { url: DEBATE_REPLY_17FEB, role: 'official reply announcements of 17 Feb 2026 (searched for tablet, laptop, voucher: no mention)', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200, PDF; no match for the words tablet, laptop or voucher.' },
      { url: APPROPRIATION_REPLY_27FEB, role: 'official reply announcements of 27 Feb 2026 (searched for tablet, laptop, voucher: no mention)', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200, PDF; no match for the words tablet, laptop or voucher.' },
    ],
    notRead: ['any department order, guideline or notification for the e-voucher', 'the voucher platform or portal', 'the eligibility cut-off, the number of students and the start year', 'whether the e-voucher replaces RGDY'],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the Budget Speech and the DIPR press release.' }],
  },
];

/** Claims seen only on non-official websites. The engine answers each with what the official sources do and do not say. */
export const CLAIMS = Object.freeze([
  { id: 'class-10-12-laptop-75-percent', text: 'Class 10 and 12 students with 75 per cent get a laptop.', check: { recordId: 'rajasthan-rgdy-laptop-distribution', field: 'stateLevelCutoff' }, answer: 'The RGDY entry gives the 75 per cent and 70 per cent cut-offs for class 8 only. The e-voucher covers classes 8, 10 and 12 but states no cut-off. No official source read gives 75 per cent for classes 10 and 12.' },
  { id: 'evoucher-20000', text: 'Selected meritorious students of classes 8, 10 and 12 get an e-voucher of up to Rs 20,000.', check: { recordId: 'rajasthan-tablet-laptop-evoucher-2026-27', field: 'diprRelease' }, answer: 'Announced in the 2026-27 Budget Speech and a DIPR press release as future help; it is not shown as running because no order or guideline was found.' },
  { id: 'online-application-sso', text: 'Students apply online for the laptop on the SSO portal.', check: { recordId: 'rajasthan-rgdy-laptop-distribution', field: 'applicationRoute' }, answer: 'The RGDY entry says the benefit is given as per office records and attaches no documents; no online application is described. No official page read describes an SSO application for a laptop or e-voucher.' },
  { id: 'laptop-distribution-2026', text: 'Free laptops are being distributed in 2026.', check: { recordId: 'rajasthan-rgdy-laptop-distribution', field: 'benefit' }, answer: 'The RGDY entry says laptops are distributed, but it was last modified in March 2024 and no 2025 or 2026 order was found, so current distribution is not confirmed.' },
  { id: 'free-laptop-for-all-students', text: 'Every student gets a free laptop.', check: null, answer: 'No official Rajasthan source gives a laptop to every student. See the PIB fact-check record "viral-free-laptop-claims" (#2439).' },
]);

/** The cut-offs and class coverage of each benefit, side by side. A cell names its source fact; `not_stated` means the source states none. */
export const COMPARISON = Object.freeze([
  { id: 'rgdy', recordId: 'rajasthan-rgdy-laptop-distribution', classes: 'Class 8 only (class 8 optional board examination)', classesFact: 'stateLevelCutoff', cutoff: { fact: 'stateLevelCutoff', alsoFact: 'districtLevelCutoff' }, form: 'laptop given (in kind)' },
  { id: 'evoucher', recordId: 'rajasthan-tablet-laptop-evoucher-2026-27', classes: 'Classes 8, 10 and 12', classesFact: 'classesAndSelection', cutoff: { notStated: 'No marks cut-off or number of students is stated.' }, form: 'e-voucher up to Rs 20,000 to buy a tablet or laptop' },
]);

export const OFFICIAL_LINKS = Object.freeze([
  { url: RGDY_PAGE, purpose: 'Official state scheme-portal entry for the Rajeev Gandhi Digital Yojna (script-rendered; its data was read from the portal\'s own data service).', httpStatusOn20261207: 200 },
  { url: DIPR_RELEASE, purpose: 'Official DIPR press release of 15 February 2026 mentioning the e-voucher.', httpStatusOn20261207: 200 },
  { url: BUDGET_SPEECH, purpose: 'Official Budget Speech 2026-27 (11 February 2026), paragraph 61.', httpStatusOn20261207: 200 },
  { url: 'https://education.rajasthan.gov.in/', purpose: 'Official Education Department site (named in the issue as a discovery link). It carried no laptop notice in the text read.', httpStatusOn20261207: 200 },
  { url: JANSOOCHNA, purpose: 'Official Jan Soochna portal, where the scheme page says beneficiary data is published.', httpStatusOn20261207: 200 },
]);

export const FETCH_EVIDENCE = Object.freeze([
  { url: RGDY_PAGE, bytes: 16451, sha256: 'caf8580090880eb5de09922b98a84fece12e25d64f60bbb8c5409900f0a11013', checked: 'JSON from the portal data service for scheme 249, text matched' },
  { url: DIPR_RELEASE, bytes: 59898, sha256: '034f6d407c8db79bdbaac51732ae47c83026c553e353ce642df1e9bb5d0eaa81', checked: 'JSON from the DIPR data service for release 234746, text matched' },
  { url: BUDGET_SPEECH, bytes: 2677384, sha256: '4653e5b328f973e873d92dea7ad46c4e08852ac05e5039a0763685e7171a9c14', checked: 'Latin tokens matched; Hindi in a legacy font read from extracted characters' },
]);

export const UNVERIFIED_CLAIMS = Object.freeze([
  'Claims on non-official websites that class 10 and 12 students with 75 per cent get a laptop, that the benefit is a "27,000 laptop" scheme, or that application is on the SSO portal were not used; no official source read says so.',
]);

export const COVERAGE_GAPS = Object.freeze([
  'No department order, guideline or notification for the 2026-27 e-voucher was found on any official page read, so its cut-off, number of students, start year, portal and application route are unknown.',
  'The RGDY portal entry was last modified in March 2024; no 2024-25, 2025-26 or 2026-27 order for its distribution was found, so whether laptops are still distributed is not confirmed.',
  'The education.rajasthan.gov.in and rajeduboard.rajasthan.gov.in pages returned no laptop text; the Shala Darpan beneficiary portal refused the request.',
  'The reply announcements of 17 and 27 February 2026 do not mention the e-voucher.',
  'The Jan Soochna beneficiary lists were not opened.',
  'The Budget Speech stores its Hindi in a legacy font, so only Latin tokens could be machine-matched in it.',
]);

export const SAFETY_WARNINGS = Object.freeze([
  'No official source read asks for a fee, an agent or documents to get an RGDY laptop. Do not pay anyone to "register" for a laptop or an e-voucher.',
  'No application link exists for the e-voucher yet. A website or message that offers one is not from the Government of Rajasthan; check the school or the Secondary Education Department.',
  'Civic Help Setu never collects Aadhaar numbers, OTPs, bank details or document scans.',
  'This is information, not an approval. A budget announcement is not an order and does not guarantee a benefit.',
]);

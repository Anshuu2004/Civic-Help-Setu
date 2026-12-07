/**
 * @file issue2451MpLaptopData.js
 * @description Source-grounded records for Madhya Pradesh's Class XII laptop incentive (#2451). In official MP documents the scheme
 * is named "Pratibhashali Vidyarthi Protsahan Yojana" (Meritorious Student Incentive Scheme) of the School Education Department.
 * The issue calls it the "Laptop Supply Scheme" with an 80 per cent threshold; the official sources read say 75 per cent in the first
 * attempt, so the 80 per cent figure is kept as an unverified claim, not as a rule.
 *
 * Sources, all read on 2026-12-07 (last verified 2026-12-08):
 * - the MP CM Helpline "Know Your Entitlement" scheme detail page (Hindi; prints a scheme update date of 15-05-2025);
 * - three All India Radio (Prasar Bharati, newsonair.gov.in) items on the payout events of 2025 and 2026.
 * The MP Jansampark (mpinfo.org) release pages load their text by script and returned none; the myScheme page is script-rendered and
 * returned none; the online-application address the CM Helpline page prints (educationportal.mp.gov.in) did not accept a connection
 * from the checking machine. Nothing was read from those three.
 *
 * Fact shape: { value, quote, quoteBasis, locator, sourceUrl, publishedOn, dateBasis, lastVerifiedOn } (the #2535/#2475 engines).
 * `quote` is a short verbatim fragment (25 words or fewer), in the language of the source (Hindi or English), matched by script,
 * case-sensitively and after whitespace normalisation, against the text extracted from the fetched page on 2026-12-07. All records
 * are `pending_review`. No record carries an application window: the CM Helpline page says no student application is needed.
 */

export const LAST_VERIFIED = '2026-12-08';
export const READ_ON = '2026-12-07';

const CMH_DETAIL = 'https://www.cmhelpline.mp.gov.in/KnowYourEntitleDetail.aspx?status=BySchemeFor&pointvalue=2&Schemeid=384';
const CMH_HOME = 'https://www.cmhelpline.mp.gov.in/';
const AIR_2026 = 'https://newsonair.gov.in/madhya-pradesh-to-provide-25-thousand-rupees-for-laptops-to-meritorious-class-12-students/';
const AIR_2025_JUL = 'https://newsonair.gov.in/hi/%E0%A4%AE%E0%A5%81%E0%A4%96%E0%A5%8D%E0%A4%AF%E0%A4%AE%E0%A4%82%E0%A4%A4%E0%A5%8D%E0%A4%B0%E0%A5%80-%E0%A4%A1%E0%A5%89-%E0%A4%AE%E0%A5%8B%E0%A4%B9%E0%A4%A8-%E0%A4%AF%E0%A4%BE%E0%A4%A6%E0%A4%B5-143/';
const AIR_2025_FEB = 'https://newsonair.gov.in/hi/%e0%a4%ae%e0%a5%81%e0%a4%96%e0%a5%8d%e0%a4%af%e0%a4%ae%e0%a4%82%e0%a4%a4%e0%a5%8d%e0%a4%b0%e0%a5%80-%e0%a4%a1%e0%a5%89-%e0%a4%ae%e0%a5%8b%e0%a4%b9%e0%a4%a8-%e0%a4%af%e0%a4%be%e0%a4%a6%e0%a4%b5-21-2/';

const TEXT = 'machine_checked_text';
const CMH_BASIS = 'The page prints "अपडेट दिनांक 15-05-2025 15:14:20" as the scheme update date. The site footer "Last Update" date is site-wide and is not used.';

const fact = (value, quote, locator, sourceUrl, publishedOn, dateBasis, extra = {}) => ({
  value, quote, quoteBasis: TEXT, locator, sourceUrl, publishedOn, dateBasis, lastVerifiedOn: LAST_VERIFIED, ...extra,
});
const cmh = (value, quote, locator) => fact(value, quote, locator, CMH_DETAIL, '2025-05-15', CMH_BASIS, { quoteLanguage: 'hi' });
const noWindow = { opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, applyUrl: null };

export const MP_LAPTOP_RECORDS = [
  {
    id: 'mp-pvpy-cmhelpline-scheme-detail',
    name: 'Madhya Pradesh: Pratibhashali Vidyarthi Protsahan Yojana, scheme detail (School Education Department, via MP CM Helpline)',
    kind: 'scheme_rules',
    benefitForm: 'cash-grant-for-laptop-purchase',
    administeringBody: 'School Education Department, Government of Madhya Pradesh; designated officer Commissioner, Public Instruction (आयुक्त लोक शिक्षण म.प्र.)',
    sourceUrl: CMH_DETAIL,
    publishedOn: '2025-05-15',
    publishedBasis: CMH_BASIS,
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    rule: { minPercent: 75, firstAttemptOnly: true, sourceFact: 'threshold' },
    application: {
      route: 'list_based_no_student_application',
      note: 'The page lists appearing in the MP Board Class 12 examination as the "where to apply" entry, and says money goes to the bank account from the eligibility list received from the Board. No student application form is described.',
      ...noWindow,
    },
    facts: {
      schemeAndDepartment: cmh(
        'The scheme is the "Pratibhashali Vidyarthi Protsahan Yojana" of the School Education Department. It is a state scheme meant for beneficiaries.',
        'स्कूल शिक्षा विभाग योजना का नाम प्रतिभाशाली विद्यार्थी प्रोत्साहन योजना',
        'Scheme Detail, fields "विभाग" and "योजना का नाम"',
      ),
      startYear: cmh('The scheme started in 2022-2023.', 'योजना कब से प्रारंभ की गयी 2022-2023', 'Scheme Detail, field "योजना कब से प्रारंभ की गयी"'),
      objective: cmh(
        'The objective is to provide a laptop or computer facility for higher-education study to students who pass Class 12 of the MP Board.',
        'उच्च शिक्षा अध्य्यन हेतु लैपटॉप / कंप्यूटर की सुविधा उपलब्ध करना',
        'Scheme Detail, field "योजना का उद्येश्य"',
      ),
      threshold: cmh(
        'Condition: score 75 per cent or more in the MP Board Class 12 examination in the first attempt. The page prints no other mark rule.',
        'माध्यमिक शिक्षा मंडल की कक्षा 12 वीं की परीक्षा में प्रथम प्रयास में 75 प्रतिशत या उससे अधिक अंक अर्जित करना',
        'Scheme Detail, field "लाभार्थी के लिए आवश्यक शर्ते / लाभार्थी चयन प्रक्रिया"',
      ),
      beneficiaryClass: cmh(
        'Beneficiary category is "for all"; students and girl students. The page states no income limit, no caste or category rule and no school-type rule.',
        'लाभार्थी वर्ग सभी के लिए',
        'Scheme Detail, field "लाभार्थी वर्ग"',
      ),
      howToApply: cmh(
        'The "where to apply" entry is to appear in the MP Board Class 12 examination. No separate student application is described.',
        'मा.शि.मं.की कक्षा 12वीं में परीक्षा में सम्मिलित होना',
        'Scheme Detail, field "आवेदन/संपर्क/पंजीयन/प्रशिक्षण कहाँ करें"',
      ),
      selectionList: cmh(
        'After the State fixes the pass percentage for eligibility, money is transferred to students\' bank accounts according to the eligibility list the MP Board sends.',
        'राज्य शासन कक्षा 12 वीं की परीक्षा में उत्तीर्ण का पात्रता हेतु प्रतिशत नियत किये जाने पर माध्यमिक शिक्षा मंडल द्वारा प्राप्त पात्रता सूची अनुसार',
        'Scheme Detail, field "आवेदन प्रक्रिया"',
      ),
      timeline: cmh(
        'No fixed date. The State sets the date after the Board declares results.',
        'परीक्षा परिणाम घोषित होने के उपरांत राज्य शासन द्वारा तिथि नियत किये जाने पर',
        'Scheme Detail, field "समय सीमा"',
      ),
      amountAndMode: cmh(
        'Rs 25,000 per eligible student is transferred to the student\'s bank account in one click. It is a cash grant for buying a laptop, not a laptop supplied by the Department. The page states no bill or receipt condition.',
        'राशि 25000 /- प्रति विद्यार्थियों के खातें में वन क्लिक के माध्यम से अंतरित की जाती है',
        'Scheme Detail, field "हितग्राहियों को राशि के भुगतान की प्रक्रिया"',
      ),
      fee: cmh('Application fee: nil (निरंक). The scheme charges nothing.', 'आवेदन शुल्क निरंक', 'Scheme Detail, field "आवेदन शुल्क"'),
      appeal: cmh('Appeal: the page prints "nil" (निरंक); no appeal route is described on it.', 'अपील निरंक', 'Scheme Detail, field "अपील"'),
      designatedOfficer: cmh(
        'The designated officer is the Commissioner, Public Instruction, Madhya Pradesh.',
        'पदभिहित अधिकारी आयुक्त लोक शिक्षण म.प्र.',
        'Scheme Detail, field "पदभिहित अधिकारी"',
      ),
      onlineLinkPrinted: cmh(
        'The page prints www.educationportal.mp.gov.in as the online link. On 2026-12-07 the checking machine could not connect to that address, so it was not opened and is not offered as an application link.',
        'ऑनलाइन आवेदन हेतु लिंक www.educationportal.mp.gov.in',
        'Scheme Detail, field "ऑनलाइन आवेदन हेतु लिंक"',
      ),
    },
    notRead: ['Which bank details the department needs from students (not stated)', 'A correction route for wrong marks or bank details (not stated)', 'The government order that created the scheme'],
  },
  {
    id: 'mp-pvpy-newsonair-2026-08',
    name: 'Madhya Pradesh: 2026 payout announcement for the Meritorious Student Incentive Scheme (All India Radio, 31 August 2026)',
    kind: 'payout_event',
    benefitForm: 'cash-grant-for-laptop-purchase',
    administeringBody: 'School Education Department, Government of Madhya Pradesh (announcement carried by All India Radio)',
    sourceUrl: AIR_2026,
    publishedOn: '2026-08-31',
    publishedBasis: 'The page prints "August 31, 2026 11:37 AM" above the item.',
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    eventDate: '2026-09-01',
    application: { route: 'not_in_this_document', note: 'A news item about a payout event. It describes no application step.', ...noWindow },
    facts: {
      thresholdAndAmount2026: fact(
        'In August 2026 All India Radio reported that students who scored 75 per cent or more in Class 12 get Rs 25,000 to buy laptops. This matches the 75 per cent rule on the CM Helpline page and is not 80 per cent.',
        'who scored 75 percent or more in Class 12 will get 25 thousand rupees to buy laptops',
        'News item, first paragraph', AIR_2026, '2026-08-31', 'The page prints "August 31, 2026".', { quoteLanguage: 'en' },
      ),
      eventDate2026: fact(
        'The item says the Chief Minister will transfer the money to bank accounts on 1 September 2026, at a programme in Bhopal. It is an announcement made before the event; no official source read confirms the transfer was completed or lists who was paid.',
        'will transfer the money to their bank accounts on September 1',
        'News item, first paragraph', AIR_2026, '2026-08-31', 'The page prints "August 31, 2026".', { quoteLanguage: 'en' },
      ),
      scale2026: fact(
        'The item gives the expected scale as around 1.22 lakh students and more than Rs 305 crore. These are the scheme budget and headcount, not a per-student figure.',
        'Around 1.22 lakh students will benefit from the scheme. The government will provide more than 305 crore rupees',
        'News item, second paragraph', AIR_2026, '2026-08-31', 'The page prints "August 31, 2026".', { quoteLanguage: 'en' },
      ),
    },
    notRead: ['Any official list of the students paid', 'The government order for the 2025-26 round'],
  },
  {
    id: 'mp-pvpy-newsonair-2025-07',
    name: 'Madhya Pradesh: July 2025 payout event (All India Radio, 4 July 2025)',
    kind: 'payout_event',
    benefitForm: 'cash-grant-for-laptop-purchase',
    administeringBody: 'School Education Department, Government of Madhya Pradesh (announcement carried by All India Radio)',
    sourceUrl: AIR_2025_JUL,
    publishedOn: '2025-07-04',
    publishedBasis: 'The page prints "जुलाई 4, 2025 10:07 पूर्वाह्न" above the item.',
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    eventDate: '2025-07-04',
    application: { route: 'not_in_this_document', note: 'A news item about a payout event. It describes no application step.', ...noWindow },
    facts: {
      purchaseUse: fact(
        'The students use the Rs 25,000 to buy a laptop. The item describes a payment to the student, not a laptop issued by the Department.',
        'इस राशि से विद्यार्थी लैपटॉप क्रय करते हैं',
        'News item, first paragraph', AIR_2025_JUL, '2025-07-04', 'The page prints "जुलाई 4, 2025".', { quoteLanguage: 'hi' },
      ),
      previousRound: fact(
        'The item says that in the previous year, 2023-24, Rs 224.275 crore (224 crore 27 lakh 50 thousand) was transferred to 89,710 students.',
        '2023-24 में 89 हजार 710 प्रतिभाशाली विद्यार्थियों के बैंक खातों में 224 करोड़ 27 लाख 50 हजार रुपये की राशि अंतरित की गयी थी',
        'News item, first paragraph', AIR_2025_JUL, '2025-07-04', 'The page prints "जुलाई 4, 2025".', { quoteLanguage: 'hi' },
      ),
    },
    notRead: ['The exam year paid on this date (not stated in the item)'],
  },
  {
    id: 'mp-pvpy-newsonair-2025-02',
    name: 'Madhya Pradesh: February 2025 payout event for the 2023-24 Class 12 results (All India Radio, 19 February 2025)',
    kind: 'payout_event',
    benefitForm: 'cash-grant-for-laptop-purchase',
    administeringBody: 'School Education Department, Government of Madhya Pradesh (announcement carried by All India Radio)',
    sourceUrl: AIR_2025_FEB,
    publishedOn: '2025-02-19',
    publishedBasis: 'The page prints "फ़रवरी 19, 2025 1:04 अपराह्न" above the item.',
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    eventDate: '2025-02-21',
    examYear: '2023-24',
    application: { route: 'not_in_this_document', note: 'A news item about a payout event. It describes no application step.', ...noWindow },
    facts: {
      examYearPaid: fact(
        'The item says that for the 2023-24 MP Board Class 12 examination, 89,710 students who passed with 75 per cent or more were to get the money in their bank accounts on 21 February 2025.',
        'कक्षा 12 में 75 प्रतिशत या उससे अधिक अंक से उत्तीर्ण होने वाले 89 हजार 710 प्रतिभाशाली विद्यार्थियों के बैंक खातों में',
        'News item, second paragraph', AIR_2025_FEB, '2025-02-19', 'The page prints "फ़रवरी 19, 2025".', { quoteLanguage: 'hi' },
      ),
      alreadyInCollege: fact(
        'The item says these students were by then studying in higher-education institutions. So payment can arrive after admission to college, not at the time of the result.',
        'ये विद्यार्थी वर्तमान में उच्च शिक्षा संस्थान में अध्ययन कर रहे हैं।',
        'News item, second paragraph', AIR_2025_FEB, '2025-02-19', 'The page prints "फ़रवरी 19, 2025".', { quoteLanguage: 'hi' },
      ),
    },
    notRead: ['Whether the transfer happened on 21 February 2025 (the item is an announcement)'],
  },
  {
    id: 'mp-cm-helpline-grievance',
    name: 'Madhya Pradesh CM Helpline: grievance route (181)',
    kind: 'grievance_route',
    benefitForm: 'not_a_benefit',
    administeringBody: 'CM Helpline, Government of Madhya Pradesh',
    sourceUrl: CMH_HOME,
    publishedOn: null,
    publishedBasis: 'The home page prints no date for this text. The footer "Last Update" date is site-wide and is not used.',
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: { route: 'not_in_this_document', note: 'The page is a general grievance site, not specific to this scheme.', ...noWindow },
    facts: {
      helplineNumber: fact(
        'The CM Helpline site names 181 as the CM Helpline number. It also has a complaint-status page. The site does not say it handles this scheme; no scheme-specific grievance officer is printed.',
        'सीएम हेल्पलाइन 181',
        'Home page, success-story text', CMH_HOME, null,
        'The page prints no publication date for this text; the footer "Last Update" is site-wide.', { quoteLanguage: 'hi' },
      ),
    },
    notRead: ['A scheme-specific correction or grievance procedure'],
  },
  {
    id: 'mp-laptop-claims-unverified',
    name: 'Madhya Pradesh laptop scheme: claims with no official source (80 per cent, laptop in place of cash, documents)',
    kind: 'unverified_claims',
    benefitForm: 'unverified',
    administeringBody: 'Not applicable',
    sourceUrl: CMH_DETAIL,
    publishedOn: null,
    publishedBasis: 'No official document states these claims, so there is nothing to date.',
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: { route: 'unverified', note: 'No official source read states these claims.', ...noWindow },
    facts: {},
    notRead: ['A government order giving 80 per cent', 'A government order replacing cash with a supplied laptop'],
  },
];

/** Claims found in the issue text or on non-official pages. Never shown as fact. */
export const UNVERIFIED_CLAIMS = Object.freeze([
  { id: 'claim-80-percent', topic: 'Mark threshold', claim: 'The issue text, citing myScheme, says the threshold is 80 per cent. Every official source read says 75 per cent in the first attempt. Aggregator pages give 75, 80 and 85 per cent.', howToConfirm: 'Use the threshold in the year\'s order or the MP Board eligibility list. Treat 75 per cent as the figure in the official sources read, not as a guarantee.' },
  { id: 'claim-laptop-instead-of-cash', topic: 'Cash or laptop', claim: 'A news report of 4 July 2025 says the Chief Minister announced that from the next year students would get a laptop of the same value instead of cash. No official document read says this, and the August 2026 All India Radio item still speaks of money to buy laptops.', howToConfirm: 'Ask the School Education Department or the Commissioner, Public Instruction whether the mode has changed for the current year.' },
  { id: 'claim-documents', topic: 'Documents', claim: 'Aggregator pages list Aadhaar, a bank passbook and the Class 12 marksheet. The official page does not list documents and describes no student application.', howToConfirm: 'Share no Aadhaar number, bank detail or document with anyone who says they will process the grant. Ask your school or the Commissioner, Public Instruction.' },
  { id: 'claim-government-school-only', topic: 'School type', claim: 'The issue text says government higher secondary or MP Board-affiliated schools. The official page says only "MP Board Class 12" for all categories and states no school-type rule.', howToConfirm: 'Ask the Commissioner, Public Instruction if a private-school student is in doubt.' },
  { id: 'claim-correction-route', topic: 'Correction route', claim: 'No official source read describes how to correct marks, name or bank details held for this scheme.', howToConfirm: 'Marks come from the MP Board; ask the school or the Board for marks corrections. For bank details ask the school or the Commissioner, Public Instruction.' },
]);

export const ELIGIBILITY_CRITERIA = Object.freeze([
  { id: 'board-class-12', klass: 'mandatory', text: 'Appeared in the MP Board (Madhya Pradesh Madhyamik Shiksha Mandal) Class 12 examination.', recordId: 'mp-pvpy-cmhelpline-scheme-detail', factField: 'howToApply' },
  { id: 'seventy-five-percent', klass: 'mandatory', text: 'Scored 75 per cent or more, in the first attempt.', recordId: 'mp-pvpy-cmhelpline-scheme-detail', factField: 'threshold' },
  { id: 'on-board-list', klass: 'selection', text: 'Names reach the State through the eligibility list the MP Board sends once the State fixes the percentage.', recordId: 'mp-pvpy-cmhelpline-scheme-detail', factField: 'selectionList' },
]);

export const SAFETY_WARNINGS = Object.freeze([
  'Civic Help Setu does not collect Aadhaar numbers, OTPs, bank details, passwords or marksheet scans, and never takes an application fee. The scheme itself charges no fee (official page: nil).',
  'This guide is information only. It is not an application, an approval or a promise that any student will be paid.',
  'The money goes by bank transfer from the State. Nobody needs your OTP, bank password or a fee to release it. Be wary of calls, messages or agents who say they can speed it up.',
  'Rely on the School Education Department, the MP Board and the CM Helpline, not on unofficial sites or social posts quoting thresholds or dates.',
]);

export const COVERAGE_GAPS = Object.freeze([
  'The government order that created the scheme was not read, so the rule is taken from the CM Helpline scheme page (updated 15-05-2025) and from All India Radio items.',
  'The 2025-26 and 2026-27 eligibility lists, the percentage fixed for each year and the payment status of an individual student are not public in any source read.',
  'The online link printed on the CM Helpline page (educationportal.mp.gov.in) did not accept a connection from the checking machine, and the MP Jansampark and myScheme pages returned no text.',
  'Not built: user interface, multilingual text, persistence, status tracking. No sensitive data is collected.',
]);

export const OFFICIAL_LINKS = Object.freeze([
  { label: 'MP CM Helpline, scheme detail (School Education Department)', url: CMH_DETAIL },
  { label: 'MP CM Helpline, complaints (181)', url: CMH_HOME },
  { label: 'All India Radio, 31 August 2026 item', url: AIR_2026 },
]);

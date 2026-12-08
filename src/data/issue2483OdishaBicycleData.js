/**
 * @file issue2483OdishaBicycleData.js
 * @description Source-grounded record for the Odisha Chief Minister's Free Bicycle Distribution scheme for Class IX students (#2483),
 * from the Comptroller and Auditor General's performance audit of school education in Odisha (Chapter 8, entitlements) and the
 * School and Mass Education Department's scheme list. Field-level shape as in the disability-device records (#2477):
 * { value, quote, locator, sourceUrl, publishedOn, publishedNote, lastVerifiedOn }.
 *
 * - `quote` is a short verbatim fragment (25 words or fewer) of the official text read on 2026-12-07. Each quote was machine-checked,
 *   case-sensitively, against the text extracted from the fetched file (see `FETCH_EVIDENCE` for bytes and SHA-256).
 * - `publishedOn: null` means the source prints no publication date; `publishedNote` says what it does print.
 * - The record is `pending_review`, so no route can be shown as open until a maintainer approves it.
 * - What this is, honestly: the rules and the way the money moves are as an official audit describes them for 2018-23 and as the
 *   Department replied in October 2024. No current-year (2025-26 or 2026-27) circular, amount or beneficiary list was found on an
 *   official page, so the record is shown as an audit-period record, never as a current open scheme. The incentive is a cash
 *   payment into a bank account to buy a bicycle, not a bicycle handed over.
 */

export const LAST_VERIFIED = '2026-12-07';

const fact = (value, quote, locator, sourceUrl, publishedOn = null, publishedNote = null) => ({
  value, quote, locator, sourceUrl, publishedOn, publishedNote, lastVerifiedOn: LAST_VERIFIED,
});
const route = (extra) => ({ cycle: null, opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, applyUrl: null, ...extra });

export const CAG_CHAPTER_8 = 'https://cag.gov.in/uploads/download_audit_report/2025/Chapter-8-06938179c654f40.87591301.pdf';
export const SME_SCHEMES = 'https://sme.odisha.gov.in/en/schemes/schemes-gov-orissa';

const CAG_NOTE = 'The chapter prints no publication date. It cites a Department reply of October 2024 and is stored under the site\'s 2025 upload path. It audits 2018-23.';

/**
 * Figures copied from the audit text, kept apart so arithmetic never parses prose. Counts in students; lakh as printed.
 * `printedPercent` is the percentage the audit itself prints, used to check the derived share.
 */
export const AUDIT_FIGURES = Object.freeze({
  state: { eligibleLakh: 28.95, paidLakh: 27.22, deprivedLakh: 1.73, printedPercentDeprived: 6, factField: 'coverage2018_23' },
  sixDistricts: { eligibleLakh: 4.41, paidLakh: 4.22, deprivedLakh: 0.19, printedPercentDeprived: 4, factField: 'recommendationGaps' },
  sampledSchools: { eligible: 15640, paid: 13969, deprived: 1671, printedPercentDeprived: 11, factField: 'recommendationGaps' },
  feedback: { asked: 1247, notPurchased: 778, insufficient: 413, denied: 111, unaware: 55, factField: 'studentFeedback' },
});

export const BICYCLE_RECORDS = [
  {
    id: 'odisha-cm-free-bicycle-class-ix-incentive',
    name: 'Odisha Chief Minister\'s Free Bicycle Distribution scheme: Rs 2,600 incentive for Class IX students (audit period 2018-23; current year not confirmed)',
    kind: 'scheme',
    assetTypes: ['bicycle'],
    implementingBody: 'School and Mass Education Department, Government of Odisha; funds flow through the Directorate of Secondary Education and District Education Officers; schools recommend the students',
    coverage: { scope: 'state', states: ['Odisha'] },
    benefitForm: 'dbt-cash',
    student: { levels: ['class-9'], basisField: 'entitlementTable' },
    financialYear: null,
    sourceUrl: CAG_CHAPTER_8,
    publishedOn: null,
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    historical: true,
    auditPeriod: { from: '2018-19', to: '2022-23' },
    application: route({
      mode: 'institution_mediated',
      note: 'The audit describes a school-mediated route: the headmaster recommends students, funds are paid into bank accounts and the student buys the bicycle. No application form, portal, dates or current-year circular was found, so no form is linked and the route is never shown as open.',
    }),
    links: [
      { url: CAG_CHAPTER_8, role: 'official CAG performance audit chapter "Student\'s Entitlements" (school education, Odisha)', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200, PDF. Section 8.3 "Students deprived of bicycle incentives" is on pages 99 to 100; Table 8.1 is on page 94.' },
      { url: SME_SCHEMES, role: 'official School and Mass Education Department scheme list', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200. Lists a "Free Bicycle Scheme" download whose PDF is an old scan in an Odia font that could not be read as text.' },
    ],
    facts: {
      entitlementTable: fact(
        'The audit\'s table of student entitlements lists, for Class IX, an incentive of Rs 2,600 for purchase of a bicycle, under the Chief Minister\'s Free Bicycle Distribution Scheme 2011, citing School and Mass Education Department circulars of 29 December 2017 and 1 October 2021.',
        'Incentive of 2,600 to students of Class IX',
        'Table 8.1 "Statement showing entitlements of children", page 94', CAG_CHAPTER_8, null, CAG_NOTE,
      ),
      schemeHistory: fact(
        'The scheme was introduced in 2011 for Class X students of Government and Government-aided schools to check dropout at the secondary stage. From 2016-17 it was implemented for Class IX students instead of Class X.',
        'From 2016-17, the scheme was implemented for Class IX students, instead of Class X.',
        'Section 8.3, page 99', CAG_CHAPTER_8, null, CAG_NOTE,
      ),
      incentiveForm: fact(
        'Under the scheme a one-time incentive of Rs 2,600 was given to each student for purchasing a bicycle. It is money to buy a bicycle, not a bicycle handed over, and the audit found that the amount was not enough for some students.',
        'one-time incentive of 2,600 was given to each student for purchasing',
        'Section 8.3, page 99', CAG_CHAPTER_8, null, CAG_NOTE,
      ),
      fundFlow: fact(
        'On the basis of enrolment, the District Education Officer asked the Director of Secondary Education for funds, and the Director allotted funds to the District Education Officer for payment to the bank accounts of the eligible students electronically, as recommended by the school.',
        'DSE allotted funds to the DEO for disbursement of the amount to the bank accounts of the eligible beneficiaries electronically',
        'Section 8.3 "modalities", page 99', CAG_CHAPTER_8, null, CAG_NOTE,
      ),
      purchaseAndUtilisation: fact(
        'The students were required to buy the bicycle, and District Education Officers were required to send a utilisation certificate to the Director. Supply was to be monitored by the District Education Officer or Block Education Officer.',
        'The students were required to purchase the bicycle and DEOs were required to submit UC to DSE.',
        'Section 8.3 "modalities", page 99', CAG_CHAPTER_8, null, CAG_NOTE,
      ),
      headmasterRole: fact(
        'The audit says it was the headmaster\'s responsibility to take steps for opening bank accounts for student beneficiaries so that the incentive could be transferred electronically. The headmaster is also required to check the bank accounts and to collect purchase bills.',
        'it was the responsibility of the Head Master (HM) to take steps for opening bank accounts of student beneficiaries',
        'Section 8.3.1, page 99, and section 8.3.2, page 100', CAG_CHAPTER_8, null, CAG_NOTE,
      ),
      coverage2018_23: fact(
        'During 2018-23, 28.95 lakh students were eligible for the incentive in the State; 27.22 lakh were paid and 1.73 lakh (six per cent) were not, because of invalid or dormant bank accounts or no bank account.',
        '28.95 lakh students were eligible for bicycle incentives in the State, during 2018-23.',
        'Section 8.3.1, page 99', CAG_CHAPTER_8, null, CAG_NOTE,
      ),
      departmentReply: fact(
        'The Department said in October 2024 that after bank accounts were corrected, funds had been credited to 5,41,779 students during 2022-23. The audit replied that the 1.73 lakh students deprived during 2018-23 were still to receive the incentive.',
        'funds had been credited to 5,41,779 students during 2022-23.',
        'Section 8.3.1, pages 99 to 100', CAG_CHAPTER_8, null, CAG_NOTE,
      ),
      recommendationGaps: fact(
        'In six sampled districts 4.41 lakh students were eligible and 4.22 lakh were paid; in 42 of 46 sampled schools 15,640 students were eligible and 13,969 were paid, 1,671 (11 per cent) not. The audit says headmasters recommended fewer students than were eligible, citing non-submission of detailed bank particulars by students and late admission of students.',
        'non-submission of detailed bank particulars by the students, late admission of students, etc.',
        'Section 8.3.2, page 100', CAG_CHAPTER_8, null, CAG_NOTE,
      ),
      purchaseBills: fact(
        'The headmaster is required to check bank accounts to ensure that students receive the incentive and buy bicycles, by collecting purchase bills. In none of the sampled schools had the headmaster ensured actual receipt or purchase through purchase vouchers.',
        'The HM is required to check the bank accounts of the beneficiaries so as to ensure the receipt of incentives and purchase of bicycles',
        'Section 8.3.2, page 100', CAG_CHAPTER_8, null, CAG_NOTE,
      ),
      studentFeedback: fact(
        'Audit asked 1,413 Class IX students in 34 sampled schools in 2022-23. Of 1,247 who received assistance, 778 had not bought bicycles, 413 said the amount was insufficient, 111 denied getting the assistance and 55 were unaware of the scheme benefit (the audit\'s table reports these as separate counts).',
        '778 beneficiaries had not purchased bicycles',
        'Section 8.3.2 and Table 8.5, page 100', CAG_CHAPTER_8, null, CAG_NOTE,
      ),
      departmentListing: fact(
        'The Department\'s list of Odisha schemes carries an entry "Distribution of Free Bicycles to the Students of Class-X" and a "Free Bicycle Scheme" download. The list prints no date, the entry names Class X (the audit says the scheme moved to Class IX in 2016-17), and the download is an old scan that could not be read, so neither is used for any rule.',
        'Distribution of Free Bicycles to the Students of Class-X',
        'SME Department page "Schemes of Government of Odisha", scheme list', SME_SCHEMES, null, 'The page prints no date for the entry.',
      ),
    },
    journey: [
      { n: 1, field: 'entitlementTable', text: 'The audit lists a Rs 2,600 bicycle incentive for Class IX students of Government and Government-aided schools. Whether it is running this year is not confirmed.' },
      { n: 2, field: 'headmasterRole', text: 'Ask the headmaster whether your name has been recommended. The audit describes the school, not the student, as taking the steps.' },
      { n: 3, field: 'coverage2018_23', text: 'Make sure the bank account is valid and active: invalid, dormant or missing accounts were the main reason students were not paid.' },
      { n: 4, field: 'recommendationGaps', text: 'Give the school your bank particulars when asked, and tell it if you were admitted late. These were reasons students were left out.' },
      { n: 5, field: 'purchaseBills', text: 'Buy the bicycle and keep the bill: headmasters are required to collect purchase bills.' },
      { n: 6, field: 'departmentReply', text: 'If the money has not arrived, ask the headmaster and the District Education Officer. The Department reported correcting bank accounts and crediting students.' },
    ],
    notRead: [
      'any 2025-26 or 2026-27 circular, amount, calendar or beneficiary list (none found on an official page)',
      'the School and Mass Education circulars of 29 December 2017 and 1 October 2021 themselves',
      'the "Free Bicycle Scheme" PDF on the Department site (an Odia-font scan that does not extract as text)',
      'whether the amount is still Rs 2,600 and whether the scheme is still for Class IX',
      'any beneficiary lookup or status tool, application form, grievance contact or correction process',
      'the ST and SC Development Department\'s schemes for bicycles (its 2026-27 budget document read contains no bicycle entry)',
    ],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the CAG performance audit chapter on student entitlements and the Department scheme list.' }],
  },
];

/** Bytes and SHA-256 of the fetched files the quotes above were checked against on 2026-12-07. Pages can change after this date. */
export const FETCH_EVIDENCE = Object.freeze([
  { url: CAG_CHAPTER_8, fetchedOn: LAST_VERIFIED, bytes: 400529, sha256: '1d914272b52a259e839fbb0e75cd692e1ddc6897d4be6f33a68a6007d1946f12' },
  { url: SME_SCHEMES, fetchedOn: LAST_VERIFIED, bytes: 66243, sha256: '5d75466d912ce44d24f8d1c07c64f24eb30541e841aafe491761c6e3d9e7532a' },
]);

/** What was searched for and not found or not readable, so no gap is silently filled. */
export const COVERAGE_GAPS = Object.freeze([
  'No official page read gives a 2025-26 or 2026-27 circular, amount, distribution calendar or beneficiary list. The facts describe 2018-23 as audited, with a Department reply of October 2024.',
  'No application form, portal, beneficiary lookup or status tool exists in the sources read, so none is linked. The route described is school-mediated.',
  'Websites that describe a "Gangadhar Meher" free bicycle scheme for 2026 are not official and were not used. Newspaper reports are not official sources and are not recorded as facts.',
  'The Department\'s own scheme PDF could not be read as text, and the circulars the audit cites were not found online.',
  'Whether the Rs 2,600 amount, the class and the school types are unchanged after October 2024 is not confirmed.',
]);

export const SAFETY_NOTES = Object.freeze([
  'The audit describes a payment into a student\'s bank account, after the school recommends the student. No source read asks a student to pay a fee, use an agent or fill an online form. Do not pay anyone to "register" for a bicycle incentive.',
  'Give bank particulars only to your own school, as the audit describes. Civic Help Setu never collects Aadhaar, OTP, bank details or documents.',
  'A message that offers a "free bicycle" through a link or asks for an OTP is not described by any official source read.',
]);

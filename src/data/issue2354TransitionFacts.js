/**
 * @file issue2354TransitionFacts.js
 * @description Source-grounded facts for the school-to-college scholarship continuity checklist (#2354).
 *
 * Every entry is a paraphrase of a statement read in an official document on scholarships.gov.in (National Scholarship Portal, NSP)
 * on the `lastVerifiedOn` day. `publishedOn` is the publication date printed in the document. It is `null` when the document
 * does not print one; the service never shows an undated fact as current. Nothing here is a figure, deadline or eligibility rule
 * that was not read in the cited document. Statements are scoped to the scheme named in `scope`: they are not general rules for
 * every scholarship.
 *
 * Deadlines carry `opensOn` / `closesOn` as written on the portal home page. The page states no time zone and no publication
 * date for these notices, so they are kept as `undated` and `timezoneStated: false`.
 */

export const TRANSITION_FACTS_VERSION = 1;
export const LAST_VERIFIED_ON = '2026-12-05';

const NSP_HOME = 'https://scholarships.gov.in';
const SOP_URL = 'https://scholarships.gov.in/public/FAQ/NSP_SOP.pdf';
const PWD_FAQ_URL = 'https://scholarships.gov.in/public/schemeGuidelines/DEPDFAQ.pdf';
const CSSS_FAQ_URL = 'https://scholarships.gov.in/public/schemeGuidelines/FAQ_DOHE_CSSS.pdf';

const SOP = {
  sourceUrl: SOP_URL,
  sourceTitle: 'Standard Operating Procedures, National Scholarship Portal, Version 1.0',
  issuer: 'NSP Team, NIC (Ministry of Electronics and Information Technology), with DBT Mission and onboarded Central Ministries',
  publishedOn: '2019-07-24',
  academicYear: null,
  scope: 'All schemes onboarded on NSP at the time of the document',
  lastVerifiedOn: LAST_VERIFIED_ON,
};

const PWD = {
  sourceUrl: PWD_FAQ_URL,
  sourceTitle: 'FAQs for applying Scholarships on the National Scholarship Portal (Department of Empowerment of Persons with Disabilities)',
  issuer: 'Department of Empowerment of Persons with Disabilities',
  publishedOn: null,
  academicYear: null,
  scope: 'Scholarship schemes for students with disabilities (pre-matric, post-matric, top class education)',
  lastVerifiedOn: LAST_VERIFIED_ON,
};

const CSSS = {
  sourceUrl: CSSS_FAQ_URL,
  sourceTitle: 'PM-USP Central Sector Scheme of Scholarship for College and University Students (CSSS), FAQs 2025-26',
  issuer: 'Ministry of Education, Department of Higher Education (Scholarship Division)',
  publishedOn: null,
  academicYear: '2025-26',
  scope: 'PM-USP CSSS only',
  lastVerifiedOn: LAST_VERIFIED_ON,
};

const ST_PM = {
  sourceUrl: 'https://scholarships.gov.in/public/schemeGuidelines/Post-matric-guidelines-ST.pdf',
  sourceTitle: 'Post Matric Scholarship (Centrally Sponsored Scheme) for Scheduled Tribe students: Regulation governing the award of scholarship',
  issuer: 'Ministry of Tribal Affairs, Government of India',
  publishedOn: null,
  effectiveFrom: '2022-04-01',
  academicYear: null,
  scope: 'Post Matric Scholarship for Scheduled Tribe students only',
  lastVerifiedOn: LAST_VERIFIED_ON,
};

const MOMA = {
  sourceUrl: 'https://scholarships.gov.in/public/FAQ/FAQ_MOMA.pdf',
  sourceTitle: 'FAQs on Pre-Matric, Post Matric and Merit cum Means based Scholarship Schemes for Minorities',
  issuer: 'Ministry of Minority Affairs (via NSP)',
  publishedOn: null,
  academicYear: null,
  scope: 'Minority pre-matric, post-matric and merit-cum-means schemes only. The FAQ text mentions Academic Year 2019-20, so check for a newer version',
  lastVerifiedOn: LAST_VERIFIED_ON,
};

const HOME = {
  sourceUrl: NSP_HOME,
  sourceTitle: 'National Scholarship Portal home page, Academic Year 2026-27 announcements',
  issuer: 'National Scholarship Portal (NSP)',
  publishedOn: null,
  academicYear: '2026-27',
  scope: 'Schemes named in each announcement',
  lastVerifiedOn: LAST_VERIFIED_ON,
  timezoneStated: false,
};

export const TRANSITION_FACTS = Object.freeze([
  Object.freeze({
    ...SOP,
    id: 'nsp_fresh_vs_renewal',
    kind: 'process',
    statement:
      'NSP calls a student who applies on the portal for the first time a Fresh student, and a student who was granted a scholarship under any NSP scheme in the immediately preceding academic year a Renewal student.',
  }),
  Object.freeze({
    ...SOP,
    id: 'nsp_renewal_same_scheme',
    kind: 'process',
    statement:
      'A Renewal student can renew only in the same scheme in which the scholarship was granted in the previous academic year, and is required to update the marks obtained in the previous year before submitting.',
  }),
  Object.freeze({
    ...SOP,
    id: 'nsp_switch_scheme_withdraw',
    kind: 'process',
    statement:
      'A student who wants a different scheme must log in with the previous year application ID and password, choose the option to withdraw the renewal application, and then register as a Fresh student in the current academic year.',
  }),
  Object.freeze({
    ...SOP,
    id: 'nsp_bank_account_active',
    kind: 'process',
    statement:
      'The account in which the scholarship was received in the previous year must be kept active (not dormant) and able to receive the scholarship amount. Give account details only on the official portal.',
  }),
  Object.freeze({
    ...SOP,
    id: 'nsp_documents_to_institute',
    kind: 'process',
    statement:
      'After final submission of the online application, the student submits the documents to the institute. The institute is part of the verification chain.',
  }),
  Object.freeze({
    ...PWD,
    id: 'pwd_stage_ranges',
    kind: 'eligibility',
    statement:
      'For students with disabilities: the Pre-Matric scheme is for classes IX and X, and the Post-Matric scheme is for recognised schools and institutions from class XI up to post-graduate degree or diploma courses. This split is stated for the disability schemes only.',
  }),
  Object.freeze({
    ...PWD,
    id: 'pwd_no_repeat_class',
    kind: 'eligibility',
    statement:
      'Under the disability schemes, a scholarship for studying in a class is available for one year only; a repeated class does not get a second year of scholarship.',
  }),
  Object.freeze({
    ...PWD,
    id: 'pwd_renewal_not_fresh',
    kind: 'process',
    statement:
      'A Renewal candidate cannot apply as Fresh until the course duration is completed; otherwise the application is rejected.',
  }),
  Object.freeze({
    ...CSSS,
    id: 'csss_fresh_first_year',
    kind: 'eligibility',
    statement:
      'PM-USP CSSS fresh applicants are students in the top 20th percentile list of their Board (State Board, CBSE or CISCE) who got admission in the first year of a regular graduation course. The list is supplied by the respective boards, and students not on it cannot get this scheme.',
  }),
  Object.freeze({
    ...CSSS,
    id: 'csss_renewal_conditions',
    kind: 'eligibility',
    statement:
      'PM-USP CSSS is renewable year to year. The FAQ states that a student must secure at least 50% marks and maintain attendance of at least 75%, and must not receive a scholarship from another department or ministry.',
  }),
  Object.freeze({
    ...CSSS,
    id: 'csss_renewal_apply_on_nsp',
    kind: 'process',
    statement:
      'To receive the PM-USP CSSS renewal, beneficiaries must apply again on NSP as renewal applicants with the previous year marksheet, and have the application verified by the institute and State Nodal Officer before the portal closes.',
  }),
  Object.freeze({
    ...CSSS,
    id: 'csss_missed_renewal',
    kind: 'process',
    statement:
      'For PM-USP CSSS, a student who missed renewal in an academic year can apply for renewal in the following year, subject to the other renewal criteria.',
  }),
  Object.freeze({
    ...CSSS,
    id: 'csss_withdrawal_window',
    kind: 'process',
    statement:
      'For PM-USP CSSS, a student who wants another scholarship scheme must withdraw from the present scheme. Withdrawal is possible before final verification by the State Nodal Agency. The FAQ warns not to use the option unless you want to surrender the scholarship.',
  }),
  Object.freeze({
    ...ST_PM,
    id: 'st_pm_entry_conditions',
    kind: 'eligibility',
    statement:
      'Scheduled Tribe Post Matric scheme: the student must have passed the Matriculation, Higher Secondary or a higher examination of a recognised University or Board, family income from all sources must not exceed Rs 2.50 lakh per annum, and the student must not be getting any other scholarship. The Regulation says it applies from 01-04-2022.',
  }),
  Object.freeze({
    ...ST_PM,
    id: 'st_pm_renewal_year_to_year',
    kind: 'eligibility',
    statement:
      'Scheduled Tribe Post Matric scheme: the scholarship is renewed from year to year provided the student has completed the previous class successfully and moves to the next class. A student who fails a year is not entitled to scholarship until the class is cleared and the student is promoted.',
  }),
  Object.freeze({
    ...ST_PM,
    id: 'st_pm_late_start',
    kind: 'eligibility',
    statement:
      'Scheduled Tribe Post Matric scheme: a student who could not apply in the first year of an eligible course can apply in the second or a later year and is entitled to the scholarship for the remaining duration of the course from the date of application, subject to eligibility.',
  }),
  Object.freeze({
    ...ST_PM,
    id: 'st_pm_suggested_timeline',
    kind: 'process',
    statement:
      'Scheduled Tribe Post Matric Regulation suggests student registration from 1 April to 30 September for both fresh and renewal applications, and calls these timelines only suggestive. Actual dates are announced on the portal.',
  }),
  Object.freeze({
    ...MOMA,
    id: 'moma_renewal_50_percent',
    kind: 'eligibility',
    statement:
      'Minority scholarship FAQ: for renewal for the next academic year the applicant provides a certificate of securing 50% marks in the previous year examination from the same school or institute. For the merit-cum-means scheme the same course must be pursued in the same institute with 50% marks in each semester or trimester.',
  }),
  Object.freeze({
    ...MOMA,
    id: 'moma_application_id_for_renewal',
    kind: 'process',
    statement:
      'Minority scholarship FAQ: an Application ID is sent by SMS after online submission and is needed to apply for renewal in later years. Receiving the ID does not guarantee an award.',
  }),
  Object.freeze({
    ...HOME,
    id: 'nsp_portal_open_2026_27',
    kind: 'window',
    statement: 'The portal home page says the portal is open for Academic Year 2026-27 from 1 June 2026 onwards.',
    opensOn: '2026-06-01',
    closesOn: null,
  }),
  Object.freeze({
    ...HOME,
    id: 'csss_fresh_window_2026_27',
    kind: 'window',
    statement: 'Home page notice for PM-USP CSSS fresh applications: last date for the student to submit is 30-11-2026.',
    opensOn: null,
    closesOn: '2026-11-30',
  }),
  Object.freeze({
    ...HOME,
    id: 'csss_renewal_student_window_2026_27',
    kind: 'window',
    statement: 'Home page notice for PM-USP CSSS renewal: closing date for the student application is 31-10-2026.',
    opensOn: null,
    closesOn: '2026-10-31',
  }),
  Object.freeze({
    ...HOME,
    id: 'csss_renewal_institute_window_2026_27',
    kind: 'window',
    statement: 'Home page notice for PM-USP CSSS renewal: closing date for institute verification is 15-11-2026.',
    opensOn: null,
    closesOn: '2026-11-15',
  }),
  Object.freeze({
    ...HOME,
    id: 'csss_renewal_l2_window_2026_27',
    kind: 'window',
    statement: 'Home page notice for PM-USP CSSS renewal: closing date for L2 verification is 30-11-2026.',
    opensOn: null,
    closesOn: '2026-11-30',
  }),
]);

/**
 * Transition stages and the generic steps under each. Step text is guidance with no figures or dates; any fact a student sees
 * comes from `factIds` and passes through the freshness rules in the service. Where no fact exists the step says so.
 */
export const TRANSITION_STAGES = Object.freeze({
  school_to_post_matric: {
    label: 'Moving from school (pre-matric) to post-matric level',
    steps: [
      { id: 'sp_note_scheme', title: 'Note which scheme paid your scholarship last year', action: 'Find the scheme name on your last NSP application. Renewal is only in the same scheme.', factIds: ['nsp_fresh_vs_renewal', 'nsp_renewal_same_scheme', 'moma_application_id_for_renewal'] },
      { id: 'sp_withdraw_register', title: 'If you need a different scheme, withdraw the renewal and register fresh', action: 'Use the official portal only. Never share your password or OTP with anyone.', factIds: ['nsp_switch_scheme_withdraw', 'pwd_renewal_not_fresh'] },
      { id: 'sp_stage_rule', title: 'Check the class range of the new scheme', action: 'Read the guidelines of the exact scheme. A class range stated for one scheme does not apply to others.', factIds: ['pwd_stage_ranges', 'pwd_no_repeat_class', 'st_pm_entry_conditions'] },
      { id: 'sp_window', title: 'Look up the application window for this academic year', action: 'Open the notice for your scheme on the official portal and note the closing date there.', factIds: ['nsp_portal_open_2026_27', 'st_pm_suggested_timeline'] },
      { id: 'sp_institute', title: 'Give the documents to your new institute after final submission', action: 'Ask the institute which documents it needs and who verifies.', factIds: ['nsp_documents_to_institute', 'nsp_bank_account_active'] },
    ],
  },
  class12_to_degree: {
    label: 'Moving from class 12 into a degree course',
    steps: [
      { id: 'cd_fresh', title: 'Treat a new college-level scheme as a fresh application', action: 'A first-time application on NSP is a Fresh application, even if you had a scholarship at school level.', factIds: ['nsp_fresh_vs_renewal', 'nsp_switch_scheme_withdraw'] },
      { id: 'cd_csss', title: 'Check whether a first-year scheme names your Board list', action: 'Some schemes use lists supplied by the Boards. Confirm on the scheme page whether you appear.', factIds: ['csss_fresh_first_year'] },
      { id: 'cd_window', title: 'Note the fresh-application closing date for your scheme', action: 'Use the notice on the official portal.', factIds: ['csss_fresh_window_2026_27', 'nsp_portal_open_2026_27'] },
      { id: 'cd_institute', title: 'Submit documents to the college after final submission', action: 'Ask the college nodal officer which documents it needs.', factIds: ['nsp_documents_to_institute'] },
    ],
  },
  college_year_renewal: {
    label: 'Renewing a college scholarship for the next year',
    steps: [
      { id: 'cr_same_scheme', title: 'Renew in the same scheme and update last year marks', action: 'Renewal is per scheme and per academic year.', factIds: ['nsp_renewal_same_scheme', 'csss_renewal_apply_on_nsp'] },
      { id: 'cr_conditions', title: 'Check the renewal conditions of your scheme', action: 'Conditions such as marks or attendance are scheme specific; read your scheme guidelines.', factIds: ['csss_renewal_conditions', 'st_pm_renewal_year_to_year', 'moma_renewal_50_percent', 'pwd_no_repeat_class'] },
      { id: 'cr_windows', title: 'Note the student and institute closing dates', action: 'Student, institute and state-level verification have separate closing dates on the portal.', factIds: ['csss_renewal_student_window_2026_27', 'csss_renewal_institute_window_2026_27', 'csss_renewal_l2_window_2026_27'] },
      { id: 'cr_missed', title: 'If you missed a renewal, read the catch-up rule of your scheme', action: 'Do not assume the rule applies to every scheme.', factIds: ['csss_missed_renewal', 'st_pm_late_start'] },
      { id: 'cr_withdraw', title: 'Do not withdraw unless you mean to surrender the scholarship', action: 'Withdraw only to switch schemes, and only before the final verification stage.', factIds: ['csss_withdrawal_window', 'nsp_switch_scheme_withdraw'] },
    ],
  },
});

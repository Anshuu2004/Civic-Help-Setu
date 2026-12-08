/**
 * @file studyModeScholarshipRulesData.js
 * @description Researched records of what official scholarship guidelines say about distance, open, online and part-time study (#2341).
 *
 * Each record was read from the guideline document named in `sourceUrl` on `lastVerifiedOn`. `clause` and `quote` let a reviewer find the
 * wording. `not_stated` means the document was read and has no clause about that mode; it is never read as "included" or "excluded".
 *
 * Dates: `publishedOn` is YYYY-MM-DD and `publishedOnBasis` says where it came from, because several official PDFs print no day:
 * `stated_day` (printed on the document), `stated_month` (month printed, day set to the 1st), `stated_year` (year printed, 1 Jan),
 * `file_name_date` (date in the official file name) or `pdf_metadata` (PDF creation/modification stamp, used when the document prints
 * no date). `publishedOn: null` means no date could be established and the rule is invalid, so it is never shown as current.
 *
 * `reviewStatus` is `pending` for every record: the researcher is the proposer and the service requires a second reviewer (see
 * `approveRule`). Until then the service shows these as "awaiting review", not as facts.
 */

const VERIFIED = '2026-12-05';
const MODES = ['distance', 'open', 'online', 'part_time'];

/** Schemes the records refer to. `directoryId` is set when the scheme is in scholarshipDirectoryData.js. */
export const STUDY_MODE_SCHEMES = [
  { id: 'sch_post_matric_sc_st', name: 'Post-Matric Scholarship for SC/ST Students (SC guideline)', directoryId: 'sch_post_matric_sc_st' },
  { id: 'central_post_matric_st', name: 'Post-Matric Scholarship for ST students (Ministry of Tribal Affairs)', directoryId: null },
  { id: 'central_post_matric_obc', name: 'Post-Matric Scholarship for OBC, EBC and DNT students (PM YASASVI scheme B)', directoryId: null },
  { id: 'sch_merit_cum_means_minorities', name: 'Merit-cum-Means Scholarship for Minorities', directoryId: 'sch_merit_cum_means_minorities' },
  { id: 'sch_inspire_dst', name: 'INSPIRE Scholarship for Higher Education (SHE)', directoryId: 'sch_inspire_dst' },
  { id: 'sch_karnataka_ssp_post_matric', name: 'Karnataka SSP Post-Matric (fee reimbursement, Backward Classes Welfare)', directoryId: 'sch_karnataka_ssp_post_matric' },
  { id: 'central_csss_pm_usp', name: 'PM-USP Central Sector Scheme of Scholarship for College and University Students', directoryId: null },
  { id: 'ugc_national_pg_scholarship', name: 'UGC National Scholarship for Postgraduate Studies', directoryId: null },
  { id: 'ugc_pg_indira_gandhi_sgc', name: 'UGC PG Indira Gandhi Scholarship for Single Girl Child', directoryId: null },
  { id: 'aicte_pragati_degree', name: 'AICTE Pragati Scholarship for Girl Students (Degree)', directoryId: null },
];

/** One document read, with what it says per mode. `modes[mode]` is [treatment, clause, quote, condition?]; omitted modes are not stated. */
const DOCUMENTS = [
  {
    key: 'pmsc',
    schemeId: 'sch_post_matric_sc_st',
    title: 'Guidelines, Post Matric Scholarships to students belonging to Scheduled Castes (2020-21 to 2025-26), Ministry of Social Justice and Empowerment, March 2021',
    sourceUrl: 'https://socialwelfare.goa.gov.in/wp-content/uploads/2024/07/Guidelines-to-post-matric-scholaships-to-the-students-belonging-to-scheduled-castes-for-students-in-India-2020-2021-to-2025-26_0001.pdf',
    hostNote: 'State government copy of the central Ministry guideline; a socialjustice.gov.in copy was not located.',
    academicYear: '2020-21 to 2025-26',
    publishedOn: '2021-03-01',
    publishedOnBasis: 'stated_month',
    notgivenClause: 'Section 5 (Conditions of Eligibility of Students) has no clause on this mode.',
    modes: {
      distance: ['conditional', 'Section 5, para 5.6; Section 7.1 table, Note 2',
        'Students, who pursue their studies through correspondence/online courses, are also eligible. The term correspondence includes distant and continuous education for courses in Central/State Universities only. Non-refundable fees shall be paid and no academic allowance will be paid.',
        'Correspondence/distant/continuous education is covered for courses in Central or State Universities only; non-refundable fees are paid and no academic allowance is paid.'],
      online: ['conditional', 'Section 5, para 5.6; Section 7.1 table, Note 2',
        'Students, who pursue their studies through correspondence/online courses, are also eligible. ... no academic allowance will be paid.',
        'Online courses are eligible; no academic allowance is paid (non-refundable fees are paid).'],
    },
  },
  {
    key: 'pmsobc',
    schemeId: 'central_post_matric_obc',
    title: 'PM YASASVI (2021-22 to 2025-26), part (B) Centrally Sponsored Scheme of Post-Matric Scholarship for OBC, EBC and DNT students, Ministry of Social Justice and Empowerment',
    sourceUrl: 'https://scholarships.gov.in//public/schemeGuidelines/HP_state_scheme/Centrally%20Sponsored%20Scheme%20of%20Post%20Matric%20Scholarship%20Scheme%20for%20OBC_scheme.pdf',
    academicYear: '2021-22 to 2025-26',
    publishedOn: '2022-07-29',
    publishedOnBasis: 'pdf_metadata',
    notgivenClause: 'Section 5 (Conditions of Eligibility) has no clause on this mode.',
    modes: {
      distance: ['conditional', 'Section 5(ix); Section 7.1 Notes 1 and 2',
        'Students, who pursue their studies through correspondence/online courses, are also eligible. The term correspondence includes distant and continuous education for courses in Central/ State Universities only.',
        'Correspondence/distant/continuous education is covered for courses in Central or State Universities only; no academic allowance, but tuition fees are paid.'],
      online: ['conditional', 'Section 5(ix); Section 7.1 Notes 1 and 2',
        'Students, who pursue their studies through correspondence/online courses, are also eligible.',
        'Online courses are eligible; no academic allowance, but tuition fees are paid to online/correspondence students.'],
    },
  },
  {
    key: 'pmsst',
    schemeId: 'central_post_matric_st',
    title: 'Post Matric Scholarship (Centrally Sponsored Scheme) for ST students, Regulation governing the award (applicable from 01-04-2022), Ministry of Tribal Affairs',
    sourceUrl: 'https://tribal.nic.in/downloads/guidelines/post-matric/Post-matric-guidelines-15032023.pdf',
    academicYear: '2022-23 onwards',
    publishedOn: '2023-03-15',
    publishedOnBasis: 'file_name_date',
    notgivenClause: 'Para 3.2 (Conditions of eligibility) lists recognised post-matric courses and institutions and has no clause on this mode.',
    modes: {},
  },
  {
    key: 'mcm',
    schemeId: 'sch_merit_cum_means_minorities',
    title: "Scheme of 'Merit cum Means Based Scholarship' for students belonging to the Minority Communities (2017-18 to 2019-20), Ministry of Minority Affairs",
    sourceUrl: 'https://scholarships.gov.in/public/schemeGuidelines/MoMA_MCM_2018-20.pdf',
    hostNote: 'Older guideline. Newer Ministry guidelines exist and were not read, so this says nothing about the current cycle.',
    academicYear: '2017-18 to 2019-20',
    publishedOn: '2018-07-30',
    publishedOnBasis: 'pdf_metadata',
    notgivenClause: 'Para 2 (Scope) and para 3 (Eligibility) have no clause on this mode.',
    modes: {},
  },
  {
    key: 'inspire',
    schemeId: 'sch_inspire_dst',
    title: 'Post-Offer Implementation Guidelines for Scholarship Holders, INSPIRE Scholarship for Higher Education (SHE), Department of Science and Technology',
    sourceUrl: 'https://www.online-inspire.gov.in/Content/SHEPostofferImplementationGuidelines.pdf',
    hostNote: 'This document has no eligibility section. Eligibility is in the portal FAQ (https://online-inspire.gov.in/account/faq, Q.2 and Q.3), which names B.Sc., B.S. and Int. M.Sc./M.S. courses in basic and natural sciences and says nothing about study mode. The FAQ page prints no date.',
    academicYear: 'unspecified',
    publishedOn: '2022-01-11',
    publishedOnBasis: 'pdf_metadata',
    notgivenClause: 'No clause on this mode in the guideline or in FAQ Q.2/Q.3.',
    modes: {},
  },
  {
    key: 'kafee',
    schemeId: 'sch_karnataka_ssp_post_matric',
    title: 'Fee reimbursement for Backward Classes post-matric students, Backward Classes Welfare Department, Government of Karnataka (web page)',
    sourceUrl: 'https://bcwd.karnataka.gov.in/45/fee-concession/en',
    hostNote: 'Covers fee reimbursement only; the page prints no publication or update date, so the rule cannot be shown as current. The monthly post-matric scholarship is not addressed on this page.',
    academicYear: 'unspecified',
    publishedOn: null,
    publishedOnBasis: 'not_stated',
    notgivenClause: 'Eligibility para 2.2 does not name this mode.',
    modes: {
      distance: ['excludes', 'Eligibility, para 2.2',
        'eligible for fee reimbursement only for students of Government Quota studying in regular Post-Matric Courses. (Students studying under distance education, open university, evening college and management quota ... are not eligible for fee reimbursement under the said programme)'],
      open: ['excludes', 'Eligibility, para 2.2',
        '(Students studying under distance education, open university, evening college and management quota ... are not eligible for fee reimbursement under the said programme)'],
    },
  },
  {
    key: 'csss',
    schemeId: 'central_csss_pm_usp',
    title: 'PM-USP Central Sector Scheme of Scholarship for College and University Students (CSSS), FAQs 2025-26, Department of Higher Education, Ministry of Education',
    sourceUrl: 'https://scholarships.gov.in/public/schemeGuidelines/FAQ_DOHE_CSSS.pdf',
    academicYear: '2025-26',
    publishedOn: '2025-06-18',
    publishedOnBasis: 'pdf_metadata',
    notgivenClause: 'FAQ Q.1 eligibility list says "regular course (not correspondence or distance mode)" and does not name this mode.',
    modes: {
      distance: ['excludes', 'FAQ Q.1, eligibility conditions for fresh application', 'Students pursuing regular course (not correspondence or distance mode)'],
    },
  },
  {
    key: 'ugcpg',
    schemeId: 'ugc_national_pg_scholarship',
    title: 'Guidelines for National Scholarship for Postgraduate Studies (2021), University Grants Commission (as hosted on the National Scholarship Portal under the 2023-24 file name)',
    sourceUrl: 'https://scholarships.gov.in/public/schemeGuidelines/Guidelines_NATIONAL_SCHOLARSHIP_FOR_POSTGRADUATE_STUDIES_UGC_2324.pdf',
    academicYear: '2023-24',
    publishedOn: '2021-01-01',
    publishedOnBasis: 'stated_year',
    notgivenClause: 'Eligibility para 5 does not name this mode.',
    modes: {
      distance: ['excludes', 'Eligibility, para 5', 'The students, who are pursuing any PG programme through open/distance/correspondence mode, private or part-time mode, are not eligible to apply.'],
      open: ['excludes', 'Eligibility, para 5', 'The students, who are pursuing any PG programme through open/distance/correspondence mode, private or part-time mode, are not eligible to apply.'],
      part_time: ['excludes', 'Eligibility, para 5', 'The scholarship is available only for students who are admitted to PG degree programme through `Regular/Full Time\' mode. ... private or part-time mode, are not eligible to apply.'],
    },
  },
  {
    key: 'ugcsgc',
    schemeId: 'ugc_pg_indira_gandhi_sgc',
    title: 'Guidelines for Post Graduate Scholarship for Single Girl Child 2018-19, University Grants Commission',
    sourceUrl: 'https://scholarships.gov.in/public/schemeGuidelines/Guidelines_SGC1819.pdf',
    academicYear: '2018-19',
    publishedOn: '2018-10-23',
    publishedOnBasis: 'pdf_metadata',
    notgivenClause: 'Section 4 (Eligibility) requires admission to a "regular, full-time" first-year Masters course and does not name this mode.',
    modes: {
      distance: ['excludes', 'Section 4 (Eligibility)', 'Admission to PG Course in Distance education mode is not covered under the scheme.'],
    },
  },
  {
    key: 'pragati',
    schemeId: 'aicte_pragati_degree',
    title: 'Guidelines for AICTE Pragati Scholarship Scheme for Girl Students (Degree), 2020-21, AICTE, July 2020',
    sourceUrl: 'https://scholarships.gov.in/public/schemeGuidelines/AICTE/AICTE_2010_G.pdf',
    academicYear: '2020-21',
    publishedOn: '2020-07-01',
    publishedOnBasis: 'stated_month',
    notgivenClause: 'Section 2.0 (Eligibility) requires admission to first year, or second year by lateral entry, in an AICTE approved institution, and does not name this mode.',
    modes: {},
  },
];

const buildRules = () =>
  DOCUMENTS.flatMap((doc) =>
    MODES.map((mode) => {
      const hit = doc.modes[mode];
      const stated = Boolean(hit);
      return {
        id: `${doc.key}-${mode}`,
        schemeId: doc.schemeId,
        mode,
        treatment: stated ? hit[0] : 'not_stated',
        ...(stated && hit[3] ? { condition: hit[3] } : {}),
        academicYear: doc.academicYear,
        sourceUrl: doc.sourceUrl,
        sourceTitle: doc.title,
        clause: stated ? hit[1] : doc.notgivenClause,
        quote: stated ? hit[2] : null,
        publishedOn: doc.publishedOn,
        publishedOnBasis: doc.publishedOnBasis,
        lastVerifiedOn: VERIFIED,
        ...(doc.hostNote ? { notes: doc.hostNote } : {}),
        reviewStatus: 'pending',
        version: 1,
        history: [],
      };
    }),
  );

export const STUDY_MODE_RULES = Object.freeze(buildRules().map((r) => Object.freeze(r)));

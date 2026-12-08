/**
 * @file dntNtSntSupportData.js
 * @description Versioned, source-grounded scheme records for the DNT / NT / SNT student support guide (#2344).
 *
 * Every fact carries its own provenance: official source URL, the publication date the source states (null when the source does
 * not state one), the day an editor last read it, and a verification status. A fact with `verification: 'unverified'` has no
 * official source behind it and is shown only as "not verified". Nothing here is invented: where an official page could not be
 * opened, the record says so instead of filling the gap.
 *
 * Verification notes (last read 2026-12-05):
 *  - PIB backgrounder "PM Young Achievers' Scholarship Award Scheme for Vibrant India (PM YASASVI)", dated 23 October 2024,
 *    read in full (static.pib.gov.in).
 *  - Ministry of Social Justice & Empowerment guideline document "PM YASASVI (2021-2022 to 2025-26)", read in full from the
 *    copy hosted on scholarships.gov.in. The document states no issue date, so `publishedOn` is null.
 *  - SEED (Scheme for Economic Empowerment of DNTs) and SHREYAS: the official pages could not be opened (PIB returned HTTP 403,
 *    the Ministry site returned HTTP 503), so no fact about them is recorded as verified.
 *  - No official notice of a 2026-27 application window or of continuation after 2025-26 was found. Third-party sites that quote
 *    dates were deliberately not used.
 */

export const DNT_GUIDE_DATA_VERSION = 1;

const PIB_PM_YASASVI = 'https://static.pib.gov.in/WriteReadData/specificdocs/documents/2024/oct/doc20241023421901.pdf';
const GUIDELINE_PM_YASASVI = 'https://scholarships.gov.in/public/schemeGuidelines/PRE_MATRIC_OBC_GUIDELINES.pdf';
const GUIDELINE_POST_MATRIC = 'https://scholarships.gov.in/public/schemeGuidelines/HP_state_scheme/Centrally%20Sponsored%20Scheme%20of%20Post%20Matric%20Scholarship%20Scheme%20for%20OBC_scheme.pdf';
const VERIFIED_ON = '2026-12-05';

const pib = (id, text, extra = {}) => ({
  id,
  text,
  sourceUrl: PIB_PM_YASASVI,
  sourceTitle: 'PIB backgrounder: PM YASASVI (Ministry of Social Justice & Empowerment)',
  publishedOn: '2024-10-23',
  lastVerifiedOn: VERIFIED_ON,
  verification: 'verified',
  ...extra,
});

const guideline = (id, text, section, extra = {}) => ({
  id,
  text,
  sourceUrl: GUIDELINE_PM_YASASVI,
  sourceTitle: `PM YASASVI guidelines 2021-22 to 2025-26, ${section}`,
  publishedOn: null,
  lastVerifiedOn: VERIFIED_ON,
  verification: 'verified',
  ...extra,
});

const postMatric = (id, text, section, extra = {}) => ({
  id,
  text,
  sourceUrl: GUIDELINE_POST_MATRIC,
  sourceTitle: `PM YASASVI post-matric guidelines 2021-22 to 2025-26, ${section}`,
  publishedOn: null,
  lastVerifiedOn: VERIFIED_ON,
  verification: 'verified',
  ...extra,
});

const unverified = (id, text, extra = {}) => ({
  id,
  text,
  sourceUrl: null,
  sourceTitle: null,
  publishedOn: null,
  lastVerifiedOn: VERIFIED_ON,
  verification: 'unverified',
  ...extra,
});

export const DNT_SUPPORT_SCHEMES = [
  {
    id: 'pm_yasasvi',
    name: 'PM YASASVI umbrella and Top Class education (PM Young Achievers Scholarship Award Scheme for Vibrant India)',
    benefitCategory: 'scholarship',
    administeringBody: 'Ministry of Social Justice & Empowerment (Department of Social Justice & Empowerment)',
    // The guideline document covers 2021-22 to 2025-26. The Indian financial year 2025-26 ended on 2026-03-31.
    validThrough: '2026-03-31',
    continuationStatus: 'not_verified',
    version: 1,
    changeHistory: [{ version: 1, on: VERIFIED_ON, note: 'Initial record from the PIB backgrounder and the Ministry guidelines.' }],
    facts: [
      pib('pmy_umbrella', 'PM-YASASVI is an umbrella scheme of the Ministry of Social Justice and Empowerment for OBC, EBC and DNT students.'),
      pib(
        'pmy_subsumed',
        'The earlier Dr. Ambedkar Pre-Matric and Post-Matric Scholarship Scheme for DNTs was subsumed under PM-YASASVI from 2021-22.',
      ),
      guideline(
        'pmy_subschemes',
        'Five sub-schemes: Pre-Matric Scholarship, Post-Matric Scholarship, Top Class School Education, Top Class College Education (all for OBC, EBC and DNT students) and Construction of Hostel for OBC Boys and Girls.',
        'section 2',
      ),
      pib(
        'pmy_income_key_point',
        'The backgrounder states eligibility as OBC, EBC and DNT students with total annual family income up to Rs 2.50 lakh, with additional criteria depending on the specific sub-scheme.',
      ),
      pib(
        'pmy_top_class',
        'Top Class School Education covers school students in Classes 9-12 for funding up to Rs 1.25 lakh annually. Selection in the backgrounder is based on the YASASVI Entrance Test (YET) 2023 conducted by the National Testing Agency; the 2026-27 selection route is not verified.',
      ),
      guideline(
        'pmy_guideline_timeline',
        'The guideline sets a general portal timeline (registration opens 1 April and closes 30 June of the financial year). This is a guideline timeline for 2021-22 to 2025-26, not a notified application window for any year.',
        'pre-matric section 10',
      ),
      unverified(
        'pmy_continuation',
        'Whether PM-YASASVI continues in 2026-27 on the same terms has not been verified from an official source.',
      ),
    ],
    // Application windows may be added only from an official dated notice. None was found.
    applicationWindows: [],
    stages: [],
  },
  {
    id: 'pm_yasasvi_pre_matric',
    name: 'PM YASASVI Pre-Matric Scholarship for OBC, EBC and DNT students (classes IX and X)',
    benefitCategory: 'scholarship',
    administeringBody: 'Awarded by the State/UT Government under the Ministry of Social Justice & Empowerment guidelines',
    validThrough: '2026-03-31',
    continuationStatus: 'not_verified',
    version: 1,
    changeHistory: [{ version: 1, on: VERIFIED_ON, note: 'Initial record from the Ministry guidelines.' }],
    facts: [
      guideline(
        'pmy_pre_matric_scope',
        'Pre-matric: students studying full time in class IX and X in Government Schools only; DNT students are covered if they are not covered under SC, ST or OBC, shown through a valid certificate.',
        'pre-matric sections 3.3 and 3.4',
      ),
      guideline(
        'pmy_pre_matric_income',
        'Pre-matric: parents/guardians income from all sources must not exceed Rs 2,50,000 per annum.',
        'pre-matric section 3.2',
      ),
      guideline(
        'pmy_pre_matric_amount',
        'Pre-matric: a consolidated academic allowance of Rs 4,000 per annum is stated in the guideline.',
        'pre-matric section 4.1',
      ),
      guideline(
        'pmy_mode',
        'Applications are online on the portal with no paper applications; the guideline names the National Scholarship Portal.',
        'pre-matric sections 11 and 13.1',
      ),
      guideline(
        'pmy_renewal',
        'Pre-matric renewal depends on promotion, attendance of at least 75% and rejoining the school. A repeated class does not get the scholarship a second time.',
        'pre-matric sections 6.4, 7.2 and 7.4',
      ),
      guideline(
        'pmy_documents',
        'A valid category (caste) certificate and an income certificate are the documents the guideline refers to; the income certificate is taken once, at admission. The guideline says certificates are verified from State/District Administration databases rather than uploaded. Aadhaar-related rules appear in the guideline; this guide never collects Aadhaar.',
        'pre-matric sections 3.4, 3.7 and 13.2',
      ),
      guideline(
        'pmy_grievance',
        'The guideline provides an online grievance mechanism on the scholarship portal and a Grievance Redressal Officer in every institution. It gives no helpline number or e-mail address.',
        'pre-matric section 15',
      ),
      guideline(
        'pmy_false_statement',
        'A scholarship obtained by false statements is cancelled and recovered, and the student can be blacklisted.',
        'pre-matric section 16.7',
      ),
    ],
    applicationWindows: [],
    stages: ['discovery', 'registration', 'fresh_application', 'renewal', 'institute_verification', 'state_verification', 'sanction', 'disbursement', 'grievance'],
  },
  {
    id: 'pm_yasasvi_post_matric',
    name: 'PM YASASVI Post-Matric Scholarship for OBC, EBC and DNT students',
    benefitCategory: 'scholarship',
    administeringBody: 'Awarded by the State/UT Government under the Ministry of Social Justice & Empowerment guidelines',
    validThrough: '2026-03-31',
    continuationStatus: 'not_verified',
    version: 1,
    changeHistory: [{ version: 1, on: VERIFIED_ON, note: 'Initial record from the Ministry guidelines and the PIB backgrounder.' }],
    facts: [
      pib(
        'pmy_post_matric_amount',
        'Post-matric: the backgrounder states academic allowances ranging from Rs 5,000 to Rs 20,000 based on the category of the course. It gives no course-wise table.',
      ),
      postMatric(
        'pmpm_scope',
        'Open to Indian nationals belonging to OBC, EBC and DNT as notified by the Central/State/UT Government, belonging to the State/UT where permanently settled, who have passed matriculation, higher secondary or a higher examination of a recognized University or Board. Studies must be in India.',
        'sections 2 and 5(i)-(iii)',
      ),
      postMatric(
        'pmpm_income',
        'Unemployed students: parents/guardians income from all sources must not exceed Rs 2.50 lakh per annum. Employed students: own income combined with parents/guardians income must not exceed Rs 2.50 lakh per annum. The income certificate is taken once, at admission, for courses lasting more than one year.',
        'section 5(xiv), 5(xv) and Note 1',
      ),
      postMatric(
        'pmpm_courses',
        'Covers recognized post-matriculation or post-secondary courses (Intermediate/Senior Secondary, Diploma, long-term Vocational Training Certificate, Graduate, Post Graduate and similar) in recognized institutions of nine listed categories, including institutions recognized by UGC, NCVT, NMC or AICTE. Correspondence/online students are eligible, but not for academic allowance (tuition fee is paid).',
        'sections 4.2, 5(ix) and 7.1 Note 1',
      ),
      postMatric(
        'pmpm_institution_conditions',
        'Only institutions with an AISHE or UDISE code are eligible. The guideline requires higher education institutions to be NAAC/NBA accredited, to keep Aadhaar-based attendance and to honour the Freeship Card.',
        'section 4.1',
      ),
      postMatric(
        'pmpm_exclusions',
        'Not eligible: studying the same stage again in a different subject (for example B.Sc. after B.A.), a second course in the same professional line, students in class XI or XII of a continuous school course, and seats filled through management quota, NRI quota or spot admission without a transparent merit process. Only two boys of the same parents/guardian may receive the scholarship; the limit does not apply to girls. A holder cannot also hold another scholarship or stipend and must choose one.',
        'sections 5(iv)-(vi), 5(x), 5(xi) and Note 2',
      ),
      postMatric(
        'pmpm_freeship',
        'Eligible students may take admission without pre-payment of fees using a Freeship Card, with the institution paid when the amount is released.',
        'section 8',
      ),
      postMatric(
        'pmpm_renewal',
        'Renewal is automatic on promotion and confirmation by the institution, with satisfactory academic performance and 75% attendance each academic year.',
        'sections 9.3 and 11',
      ),
      postMatric(
        'pmpm_grievance',
        'An online grievance mechanism and a Grievance Redressal Officer in every institution are provided for; unresolved grievances escalate to district and then State level. The guideline gives no helpline number or e-mail address.',
        'section 21',
      ),
      postMatric(
        'pmpm_cancellation',
        'The scholarship can be cancelled or withheld for unsatisfactory progress or misconduct, and on a change of course or institution without prior State approval. A scholarship obtained by false statement is cancelled, recovered and the student blacklisted.',
        'sections 22.1-22.3',
      ),
      postMatric(
        'pmpm_guideline_timeline',
        'The guideline sets a general portal timeline (registration opens 1 April and closes 30 June of the financial year). This is a guideline timeline for 2021-22 to 2025-26, not a notified application window for any year.',
        'section 18',
      ),
      unverified(
        'pmpm_continuation',
        'Whether the post-matric scholarship continues in 2026-27 on the same terms, and its 2026-27 portal dates, have not been verified from an official source.',
      ),
    ],
    applicationWindows: [],
    stages: ['discovery', 'registration', 'fresh_application', 'renewal', 'institute_verification', 'state_verification', 'sanction', 'disbursement', 'grievance'],
  },
  {
    id: 'seed',
    name: 'SEED (Scheme for Economic Empowerment of DNTs)',
    benefitCategory: 'coaching',
    administeringBody: null,
    validThrough: null,
    continuationStatus: 'not_verified',
    version: 1,
    changeHistory: [{ version: 1, on: VERIFIED_ON, note: 'Placeholder. Official pages could not be opened; nothing is recorded as verified.' }],
    facts: [
      unverified(
        'seed_status',
        'Secondary reports describe SEED as a Ministry of Social Justice and Empowerment scheme for DNT, NT and SNT communities with coaching among its components. The official PIB and Ministry pages could not be opened, so the scheme details, eligibility, amounts, portal and dates are not verified here.',
      ),
    ],
    applicationWindows: [],
    stages: [],
  },
  {
    id: 'shreyas',
    name: 'SHREYAS (umbrella of central sector education schemes)',
    benefitCategory: 'umbrella',
    administeringBody: null,
    validThrough: null,
    continuationStatus: 'not_verified',
    version: 1,
    changeHistory: [{ version: 1, on: VERIFIED_ON, note: 'Placeholder. Link to DNT/NT/SNT students not established from an official source.' }],
    facts: [
      unverified(
        'shreyas_dnt_link',
        'It is not verified whether any SHREYAS sub-scheme applies to DNT, NT or SNT students. Official SHREYAS documents could not be opened. Do not assume a benefit.',
      ),
    ],
    applicationWindows: [],
    stages: [],
  },
];

/** The kinds of assistance the guide keeps apart. A scheme never silently changes kind. */
export const BENEFIT_CATEGORY_NOTES = Object.freeze({
  scholarship: 'Money paid to the student for study costs. It is not a loan and not a fee waiver.',
  fellowship: 'Research support. Not covered by the records in this guide.',
  fee_concession: 'Reduction of fees by an institution. Not covered by the records in this guide.',
  coaching: 'Training for entrance or competitive exams. Not a scholarship.',
  stipend: 'Regular payment during training. Not covered by the records in this guide.',
  reimbursement: 'Repayment of costs already paid. Not covered by the records in this guide.',
  loan_assistance: 'Help with loan interest. Not covered by the records in this guide.',
  umbrella: 'A grouping of several schemes. Check each sub-scheme separately.',
});

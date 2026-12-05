/**
 * @file tribalHigherEducationData.js
 * @description Field-level sourced facts for Scheduled Tribe higher-education support (#2345).
 * Every fact carries its own source URL, publication date (or a note when the document states none), last-verified date and
 * status. Facts that could not be confirmed against a current official document are marked `unverified`, never dropped silently.
 * Nothing here is invented: values are quoted or closely paraphrased from the documents named in `sourceUrl`.
 */

export const NSP_GUIDELINES_URL = 'https://scholarships.gov.in/public/schemeGuidelines/tribalfellowshipguideline.pdf';
export const NSP_FAQ_URL = 'https://scholarships.gov.in/public/schemeGuidelines/tribalfellowshipfaq.pdf';
export const MOTA_2017_GUIDELINES_URL = 'https://tribal.nic.in/downloads/guidelines/NFS/GuidelinesFellowshipandScholarship2021.pdf';

export const PMS_ST_GUIDELINES_URL = 'https://scholarships.gov.in/public/schemeGuidelines/Post-matric-guidelines-ST.pdf';
export const NOS_GUIDELINES_URL = 'https://tribal.nic.in/downloads/guidelines/NOS/RevisedGuidelinesNOS07102022.pdf';
export const COACHING_GUIDELINES_URL = 'https://tribal.nic.in/WriteReadData/CMS/Documents/201305030533097010903coaching.pdf';

const VERIFIED_ON = '2026-12-05';

const fact = (id, label, value, sourceUrl, extra = {}) => ({
  id,
  label,
  value,
  sourceUrl,
  publishedOn: null,
  publishedNote: null,
  lastVerifiedOn: VERIFIED_ON,
  status: 'verified',
  ...extra,
});

const GUIDELINES_NOTE = 'No exact publication date stated; the document covers 2021-22 to 2025-26.';
const PMS_NOTE = 'No exact publication date stated; the document says it is applicable from 01-04-2022.';
const NOS_NOTE = 'No exact publication date stated; the document covers 2021-22 to 2025-26 (the file name carries 07102022, not read as a date).';
const FAQ_NOTE = 'No exact publication date stated; the document is headed "FAQs for Students for NSP A.Y-2025-26".';

export const TRIBAL_HE_SCHEMES = Object.freeze([
  {
    id: 'mota_national_fellowship_scholarship',
    name: 'National Fellowship and Scholarship for Higher Education of ST Students',
    schemaVersion: 1,
    owner: 'Ministry of Tribal Affairs, Government of India (Central Sector Scheme)',
    // Applicability of the guideline document, from its cover. Years after this are NOT confirmed by the document.
    guidelinePeriod: { fromAcademicYear: '2021-22', toAcademicYear: '2025-26' },
    benefitKinds: ['scholarship', 'fellowship'],
    changeHistory: [
      { on: VERIFIED_ON, note: 'Initial record created from the three official documents named in the facts.' },
    ],
    facts: [
      fact('owner', 'Responsible ministry', 'Ministry of Tribal Affairs; the scholarship part is described as fully funded by the Ministry.', NSP_GUIDELINES_URL, { publishedNote: GUIDELINES_NOTE, pathway: 'scholarship' }),
      fact('scholarship_target', 'Scholarship: who it is for', 'ST students admitted to Graduate or Post Graduate courses in institutions and courses notified by the Ministry of Tribal Affairs.', NSP_GUIDELINES_URL, { publishedNote: GUIDELINES_NOTE, pathway: 'scholarship' }),
      fact('scholarship_income', 'Scholarship: family income limit', 'Total family income from all sources should not exceed Rs 6.0 lakh per annum (gross income, not taxable income).', NSP_GUIDELINES_URL, { publishedNote: GUIDELINES_NOTE, pathway: 'scholarship' }),
      fact('scholarship_no_double', 'Scholarship: other scholarships', 'A student availing this scholarship cannot claim any other Centre or State Government scholarship for the same study.', NSP_GUIDELINES_URL, { publishedNote: GUIDELINES_NOTE, pathway: 'scholarship' }),
      fact('scholarship_mgmt_quota', 'Scholarship: management quota', 'Students admitted under management quota in a private institute are not entitled to the scholarship.', NSP_GUIDELINES_URL, { publishedNote: GUIDELINES_NOTE, pathway: 'scholarship' }),
      fact('scholarship_post_matric_overlap', 'Scholarship: post-matric overlap', 'Students admitted in the notified institutions are not eligible to apply under the Ministry\'s Post-Matric Scholarship Scheme, to avoid duplication.', NSP_GUIDELINES_URL, { publishedNote: GUIDELINES_NOTE, pathway: 'scholarship' }),
      fact('scholarship_components', 'Scholarship: components as stated in the guidelines', 'Tuition and non-refundable fees (ceiling Rs 2.50 lakh per annum for private institutes), books and stationery Rs 5000 per annum, stipend Rs 3000 per month, one-time computer and accessories Rs 45000. Rates are effective from 1 April 2022 per the document.', NSP_GUIDELINES_URL, { publishedNote: GUIDELINES_NOTE, pathway: 'scholarship', benefitKind: 'mixed: fee reimbursement, stipend, allowance' }),
      fact('scholarship_institutes', 'Scholarship: notified institution list', 'The guidelines annex lists 252 notified institutions; the FAQ for A.Y. 2025-26 refers to a 265-institution list (2023-24 onwards). The two official documents differ, so check the Ministry\'s current list before relying on either count.', NSP_FAQ_URL, { publishedNote: FAQ_NOTE, pathway: 'scholarship', conflict: true }),
      fact('scholarship_apply', 'Scholarship: how to apply', 'Applications are made online on the National Scholarship Portal (scholarships.gov.in), verified by the institute and then by the Ministry. Opening and closing dates are advertised on the portal each year.', NSP_GUIDELINES_URL, { publishedNote: GUIDELINES_NOTE, pathway: 'scholarship' }),
      fact('scholarship_defects', 'Scholarship: defect correction', 'If the Ministry marks an application defective it is visible to the student, who corrects and resubmits at institute level for re-verification.', NSP_GUIDELINES_URL, { publishedNote: GUIDELINES_NOTE, pathway: 'scholarship' }),
      fact('scholarship_decision', 'Scholarship: selection and decision', 'The selection list is published on the Ministry website. The Ministry decision is final and it may withdraw or cancel the scholarship.', NSP_GUIDELINES_URL, { publishedNote: GUIDELINES_NOTE, pathway: 'scholarship' }),
      fact('scholarship_payment', 'Scholarship: payment route', 'Paid through PFMS by direct benefit transfer; tuition and admission fee go to the institute, other components to the student\'s bank account.', NSP_GUIDELINES_URL, { publishedNote: GUIDELINES_NOTE, pathway: 'scholarship' }),
      fact('grievance_portal', 'Grievance channel', 'Ministry grievance portal for students and institutes (https://tribal.nic.in/Grievance/), as named in the FAQ.', NSP_FAQ_URL, { publishedNote: FAQ_NOTE, pathway: 'all' }),
      fact('nsp_helpdesk', 'NSP technical helpdesk', 'Email helpdesk@nsp.gov.in; phone 0120-6619540, 8:00 AM to 8:00 PM on all days except government holidays.', NSP_FAQ_URL, { publishedNote: FAQ_NOTE, pathway: 'all' }),
      // The 2017 document is the only text that could be read for fellowship rules. It predates the 2021-22 to 2025-26 guidelines.
      fact('fellowship_eligibility', 'Fellowship: who it is for (2017 guidelines)', 'ST candidates who have passed a Post-Graduation examination and are admitted and registered in regular, full-time M.Phil or Ph.D courses in listed universities or institutions.', MOTA_2017_GUIDELINES_URL, { publishedOn: '2017-11-23', pathway: 'fellowship', status: 'unverified', unverifiedReason: 'From the 2017 guidelines; the 2021-22 to 2025-26 guidelines could not be machine-read, so whether this still applies is not confirmed.' }),
      fact('fellowship_tenure', 'Fellowship: tenure (2017 guidelines)', 'M.Phil 2 years; Ph.D exclusively 5 years; Ph.D after M.Phil 3 years after completion of M.Phil.', MOTA_2017_GUIDELINES_URL, { publishedOn: '2017-11-23', pathway: 'fellowship', status: 'unverified', unverifiedReason: 'From the 2017 guidelines; current tenure and rates not confirmed.' }),
    ],
  },
  {
    id: 'mota_post_matric_scholarship_st',
    name: 'Post Matric Scholarship for Scheduled Tribe students (Centrally Sponsored Scheme)',
    schemaVersion: 1,
    owner: 'Ministry of Tribal Affairs, Government of India; awarded by the State or Union Territory of domicile',
    guidelinePeriod: null,
    benefitKinds: ['scholarship', 'stipend', 'fee-concession'],
    changeHistory: [{ on: VERIFIED_ON, note: 'Initial record from the Ministry regulations applicable from 01-04-2022.' }],
    facts: [
      fact('pms_scope', 'Who awards it', 'Awarded by the State or Union Territory to which the applicant belongs, as per its domicile terms, and transferred directly to the student\'s account.', PMS_ST_GUIDELINES_URL, { publishedNote: PMS_NOTE, pathway: 'scholarship' }),
      fact('pms_eligibility', 'Eligibility conditions', 'ST student of the domicile State/UT; passed Matriculation, Higher Secondary or a higher examination; family income from all sources not above Rs 2.50 lakh per annum; valid Scheduled Bank account linked with Aadhaar and mobile number; not receiving any other scholarship.', PMS_ST_GUIDELINES_URL, { publishedNote: PMS_NOTE, pathway: 'scholarship' }),
      fact('pms_top_class_overlap', 'Overlap with the top-class scholarship', 'Students in the top-class institutes of the National Fellowship and Scholarship scheme (stated as currently 252) are not entitled to this scholarship; students registered till 2020-21 continue until course completion.', PMS_ST_GUIDELINES_URL, { publishedNote: PMS_NOTE, pathway: 'scholarship' }),
      fact('pms_course_rule', 'Change of stream', 'A student who completes a course in one stream is not eligible for a diploma or degree in a different stream, for example B.Com after B.A.', PMS_ST_GUIDELINES_URL, { publishedNote: PMS_NOTE, pathway: 'scholarship' }),
      fact('pms_income_certificate', 'Income certificate', 'Required once at admission and valid for the whole course; fresh certificate not required at renewal. Income means gross income with no Income Tax deductions or exemptions.', PMS_ST_GUIDELINES_URL, { publishedNote: PMS_NOTE, pathway: 'scholarship' }),
      fact('pms_fee_ceiling', 'Fee component ceilings for private institutes', 'Government of India support ceiling per student per year in private institutes: Rs 2.50 lakh for Engineering, Rs 6.00 lakh for MBBS/MS/MD, Rs 1.00 lakh for other courses. Fees are decided by the State fee fixation committee.', PMS_ST_GUIDELINES_URL, { publishedNote: PMS_NOTE, pathway: 'scholarship', benefitKind: 'fee reimbursement' }),
      fact('pms_stipend_group_i', 'Stipend, Group I professional courses', 'Rs 1200 per month for hostellers and Rs 550 per month for day scholars.', PMS_ST_GUIDELINES_URL, { publishedNote: PMS_NOTE, pathway: 'scholarship', benefitKind: 'stipend' }),
      fact('pms_stipend_group_ii', 'Stipend, Group II non-professional degree courses', 'Rs 820 per month for hostellers and Rs 530 per month for day scholars.', PMS_ST_GUIDELINES_URL, { publishedNote: PMS_NOTE, pathway: 'scholarship', benefitKind: 'stipend' }),
      fact('pms_renewal', 'Renewal and continuation', 'Renewed year to year if the previous class was completed successfully and the student moves to the next class, subject to good conduct and regular attendance. A student who missed year 1 may apply later for the remaining course duration.', PMS_ST_GUIDELINES_URL, { publishedNote: PMS_NOTE, pathway: 'scholarship' }),
      fact('pms_timeline', 'Suggested timeline (not a deadline)', 'The regulations suggest student registration 1 April to 30 September, institute verification by 30 October, institute/State verification by 15 November and disbursement by 31 December, and state that these are only suggestive. Actual dates are set by each State or UT.', PMS_ST_GUIDELINES_URL, { publishedNote: PMS_NOTE, pathway: 'scholarship', suggestiveOnly: true }),
    ],
  },
  {
    id: 'mota_national_overseas_scholarship_st',
    name: 'National Overseas Scholarship for ST students',
    schemaVersion: 1,
    owner: 'Ministry of Tribal Affairs, Government of India (Central Sector Scheme, implemented through Indian Embassies and Missions abroad)',
    guidelinePeriod: { fromAcademicYear: '2021-22', toAcademicYear: '2025-26' },
    benefitKinds: ['scholarship'],
    changeHistory: [{ on: VERIFIED_ON, note: 'Initial record from the guidelines for 2021-22 to 2025-26. Later amendments were not read.' }],
    facts: [
      fact('nos_scope', 'Scope', 'Post graduate courses (Master\'s, Ph.D, post-doctoral research) in reputed universities abroad. Bachelor-level courses are not covered.', NOS_GUIDELINES_URL, { publishedNote: NOS_NOTE, pathway: 'overseas' }),
      fact('nos_slots', 'Awards per year', '20 awards a year: 17 for ST candidates and 3 for Particularly Vulnerable Tribal Groups; 30% earmarked for women, with unused slots opening to others.', NOS_GUIDELINES_URL, { publishedNote: NOS_NOTE, pathway: 'overseas' }),
      fact('nos_income', 'Income limit', 'Family income from all sources not above Rs 6,00,000 per annum.', NOS_GUIDELINES_URL, { publishedNote: NOS_NOTE, pathway: 'overseas' }),
      fact('nos_one_child', 'One child and one award', 'Not more than one child of the same parents is eligible, by self-certification; an individual is eligible for only one award.', NOS_GUIDELINES_URL, { publishedNote: NOS_NOTE, pathway: 'overseas' }),
      fact('nos_duration', 'Maximum duration of award', 'Post-doctoral research 2 years; Ph.D 4 years; Master\'s 1 or 2 years depending on the course, or the prescribed course duration if shorter.', NOS_GUIDELINES_URL, { publishedNote: NOS_NOTE, pathway: 'overseas' }),
      fact('nos_apply', 'How to apply', 'Online on the National Overseas Scholarship Portal (overseas.tribal.gov.in); opening and closing are announced by advertisement and on the Ministry portal. Aadhaar is stated to be mandatory for registration on that portal, so only the portal itself should ever receive it.', NOS_GUIDELINES_URL, { publishedNote: NOS_NOTE, pathway: 'overseas' }),
      {
        id: 'nos_amendment', label: 'Later amendments', value: 'A search result suggested a 2026-27 amendment and instruction manual exist on the Ministry site; these were not read here, so current-year rules are not confirmed.',
        sourceUrl: 'https://overseas.tribal.gov.in/', publishedOn: null, publishedNote: null, lastVerifiedOn: null, status: 'unverified', pathway: 'overseas',
        unverifiedReason: 'Amendment not read.',
      },
    ],
  },
  {
    id: 'mota_coaching_and_other_pathways',
    name: 'Coaching scheme for Scheduled Tribes (status unconfirmed)',
    schemaVersion: 1,
    owner: 'Ministry of Tribal Affairs, Government of India',
    guidelinePeriod: null,
    benefitKinds: ['coaching'],
    changeHistory: [{ on: VERIFIED_ON, note: 'Only the 2007-08 coaching document was read; kept unverified.' }],
    facts: [
      fact('coaching_scope', 'Coaching scheme (2007-08 document)', 'The Ministry supports coaching for disadvantaged ST candidates in quality coaching institutions for competitive examinations, including civil services and entrance exams for medical, engineering, MBA and other professional courses. Income ceiling stated as Rs 2.50 lakh per annum.', COACHING_GUIDELINES_URL, { publishedNote: 'Document headed "w.e.f. 2007-08 onwards"; no publication date.', pathway: 'coaching', status: 'unverified', unverifiedReason: 'Only a 2007-08 document was found; no current coaching guideline was verified, so the scheme status and limits are not confirmed.' }),
    ],
  },
]);

/** Dated application notices. Empty on purpose: no official dated notice was verified, so every year reads as not announced. */
export const TRIBAL_HE_WINDOWS = Object.freeze([]);

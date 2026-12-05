/**
 * Post-matric scholarship for students with benchmark disabilities (#2323).
 *
 * Every rule below was read from an official document and points back at it. Anything that could not be read
 * from one is `null` and is shown as unknown. The rules come from the Department of Empowerment of Persons with
 * Disabilities (DEPwD) umbrella guideline of 25 September 2024, as amended by the office memorandum of 4 September 2025.
 */
import { guideJourney, portalFallback, printableChecklist } from './aicteScholarshipJourneyCore.js';

const GUIDELINE = 'https://scholarships.gov.in/public/schemeGuidelines/DEPDGuidelines_1.pdf';
const AMENDMENT = 'https://cdnbbsr.s3waas.gov.in/s3e58aea67b01fa747687f038dfde066f6/uploads/2025/09/202509111852335844.pdf';
const FAQ = 'https://scholarships.gov.in/public/schemeGuidelines/DEPDFAQ.pdf';
const NSP_LISTING = 'https://scholarships.gov.in/All-Scholarships';
const DEPWD_POST_PAGE = 'https://depwd.gov.in/en/scholarship-post-matric/';
const DEPWD_SCHEME_PAGE = 'https://depwd.gov.in/en/scholarship/';

const answer = (v) => (v === true || v === false ? v : undefined);
const LEVELS = ['class-11-12', 'diploma-or-certificate', 'bachelor', 'master'];
const NOT_LEVELS = ['pre-matric', 'doctoral'];

export const POST_MATRIC_DISABILITY_SCHEME = Object.freeze({
  id: 'depwd-post-matric-disability',
  name: 'Post-matric scholarship for students with benchmark disabilities',
  version: 1,
  administeredBy: 'Department of Empowerment of Persons with Disabilities (Divyangjan), Ministry of Social Justice and Empowerment. A central sector scheme, one of six components of the umbrella scheme "Scholarships for Students with Disabilities"',
  portal: 'National Scholarship Portal (scholarships.gov.in)',
  applyOn: 'the National Scholarship Portal (scholarships.gov.in)',
  decidedBy: 'the Department of Empowerment of Persons with Disabilities, through the National Scholarship Portal',
  applyStep: 'Apply on the National Scholarship Portal. Your institution then verifies the application, and the State Nodal Officer verifies it after that.',
  renewStep: 'Renew on the National Scholarship Portal by logging in with last year\'s application ID and updating only the fee details and the previous year marks.',
  status: 'Active. Listed on the National Scholarship Portal for Academic Year 2026-27. No official page read says it was renamed, merged, paused or discontinued.',
  lastVerifiedOn: '2026-12-05',
  guidelineVersion: '25 September 2024, amended 4 September 2025',
  guidelineIsCurrent: true,
  cycle: Object.freeze({
    label: 'Academic Year 2026-27, as listed on scholarships.gov.in on 2026-12-05',
    opensOn: '2026-07-25',
    studentApplicationUntil: '2026-12-31',
    defectCorrectionUntil: '2027-01-15',
    instituteVerificationUntil: '2027-01-15',
    officerVerificationUntil: '2027-01-31',
  }),
  sources: Object.freeze([
    { label: 'Umbrella scheme guideline, DEPwD, 25 September 2024', url: GUIDELINE, readOn: '2026-12-05' },
    { label: 'Office memorandum revising the guideline, 4 September 2025', url: AMENDMENT, readOn: '2026-12-05' },
    { label: 'FAQs for applying on the National Scholarship Portal (undated)', url: FAQ, readOn: '2026-12-05' },
    { label: 'Scheme dates on the National Scholarship Portal', url: NSP_LISTING, readOn: '2026-12-05' },
    { label: 'DEPwD post-matric page', url: DEPWD_POST_PAGE, readOn: '2026-12-05' },
    { label: 'DEPwD scholarship page (list of orders)', url: DEPWD_SCHEME_PAGE, readOn: '2026-12-05' },
  ]),
  criteria: Object.freeze([
    {
      id: 'benchmark-disability',
      label: 'A person with benchmark disability, that is 40% or more disability as defined in the Rights of Persons with Disabilities Act, 2016',
      test: (p) => answer(p.benchmarkDisability),
      source: `${GUIDELINE} section 2 (ii)`,
      whenNotMet: 'The scheme is open only to students with 40% or more disability.',
      whenUnknown: 'Check the percentage on the disability certificate. The guide asks only whether it is 40% or more and never keeps the certificate or the type of disability.',
    },
    {
      id: 'unique-disability-id',
      label: 'Has a Unique Disability ID (UDID) card',
      test: (p) => answer(p.hasUniqueDisabilityId),
      source: `${AMENDMENT} item 2`,
      whenNotMet: 'The 4 September 2025 revision lists the UDID card as a requirement for all components. The 25 September 2024 text allowed an enrolment number; check on the portal what it accepts now.',
      whenUnknown: 'Check whether you hold a UDID card.',
    },
    {
      id: 'indian-national',
      label: 'An Indian national',
      test: (p) => answer(p.indianNational),
      source: `${GUIDELINE} section 2 (i)`,
      whenNotMet: 'The scholarships are open only to Indian nationals.',
      whenUnknown: 'Answer whether you are an Indian national.',
    },
    {
      id: 'study-level',
      label: 'Studying class XI or XII, a post-matriculation diploma or certificate, a bachelor\'s degree or diploma, or a master\'s degree or diploma, up to master level',
      test: (p) => (LEVELS.includes(p.level) ? true : NOT_LEVELS.includes(p.level) ? false : undefined),
      source: `${GUIDELINE} sections 3 and 5 (a)`,
      whenNotMet: 'Post-matric covers class XI up to master level. Classes IX and X are pre-matric, and M.Phil and Ph.D study falls under the National Fellowship component.',
      whenUnknown: 'Choose your level of study.',
    },
    {
      id: 'recognised-institution',
      label: 'The course is a recognised one at a recognised institution or university (approved by a body such as UGC, the State or Union Territory Government, NMC, RCI or AICTE)',
      test: (p) => answer(p.institutionRecognised),
      source: `${AMENDMENT} item 1, and ${GUIDELINE} section 5 (a)`,
      whenNotMet: 'Post-matric is given only for recognised courses in recognised institutions.',
      whenUnknown: 'Check that the course and the institution are recognised.',
    },
    {
      id: 'not-same-stage-again',
      label: 'Not studying the same stage again in a different subject after passing it (for example B.Com after B.A.). LL.B, B.Ed and B.El.Ed after a bachelor\'s degree are not counted as this',
      test: (p) => answer(p.notSameStageAgain),
      source: `${GUIDELINE} section 5 (a) (i)`,
      whenNotMet: 'A student who passed one stage and studies the same stage in another subject is not eligible.',
      whenUnknown: 'Say whether this course repeats the stage you have already passed.',
    },
    {
      id: 'not-excluded-training',
      label: 'Not a training course that is excluded (Aircraft Maintenance Engineer, Private Pilot Licence, training at Ship Dufferin (now Rajendra), the Military College Dehradun, or pre-examination training centres)',
      test: (p) => answer(p.notExcludedTrainingCourse),
      source: `${GUIDELINE} section 3 note 1`,
      whenNotMet: 'Post-matric is not given for these training courses.',
      whenUnknown: 'Check that the course is not one of the excluded training courses.',
    },
    {
      id: 'family-income',
      label: 'Income of the parents or guardian from all sources is not more than Rs. 2.5 lakh a year. For an employed or intern student the own income is added to the parents\' income and the total must stay within the ceiling',
      test: (p) => answer(p.incomeWithinLimit),
      source: `${GUIDELINE} section 3, ${AMENDMENT} item 3, and ${FAQ} question 4`,
      whenNotMet: 'The ceiling is Rs. 2.5 lakh a year.',
      whenUnknown: 'The income certificate decides this; check the figure on it. Form 16 is not accepted as an income certificate.',
    },
    {
      id: 'no-other-scholarship',
      label: 'Not receiving any other scholarship or stipend',
      test: (p) => answer(p.noOtherScholarship),
      source: `${GUIDELINE} section 2 (vi)`,
      whenNotMet: 'A holder of this scholarship may not take another scholarship or stipend; nothing is paid from the date another is accepted. The FAQ says a student given another may choose the more beneficial one.',
      whenUnknown: 'Check whether any other scholarship or stipend is received.',
    },
    {
      id: 'not-repeating-class',
      label: 'Not repeating the class (the scholarship for a class is paid for one year only)',
      test: (p) => answer(p.notRepeatingClass),
      source: `${GUIDELINE} section 2 (v)`,
      whenNotMet: 'If a class is repeated, no scholarship is paid for it a second time.',
      whenUnknown: 'Say whether this is the first year in this class.',
    },
    {
      id: 'two-child-limit',
      label: 'Not more than two children with disabilities of the same parents receive the scheme (a second child who is a twin is also covered)',
      test: (p) => answer(p.withinTwoChildLimit),
      source: `${GUIDELINE} section 2 (iv)`,
      whenNotMet: 'Only two children with disabilities of the same parents can receive the scheme, unless the second child is a twin.',
      whenUnknown: 'Check how many children of the same parents receive this scheme.',
    },
  ]),
  documentRoutes: Object.freeze({
    default: [
      { id: 'photograph', label: 'Student photograph, uploaded on the portal', issuedBy: null, source: `${FAQ} question 13` },
      { id: 'disability-certificate', label: 'Disability certificate (UDID card) showing 40% or more disability', issuedBy: 'Competent medical authority designated by the District Medical Officer or Civil Surgeon of a Government hospital', source: `${FAQ} question 13, and ${AMENDMENT} item 2` },
      { id: 'income-certificate', label: 'Parent or guardian income certificate. Form 16 is not accepted. For an employed student the certificate is combined with the student\'s own income', issuedBy: 'Revenue authority (tehsildar or the officer authorised by the State or Union Territory)', source: `${FAQ} question 13, ${GUIDELINE} section 3 note 2, and ${AMENDMENT} item 3` },
      { id: 'previous-marksheet', label: 'Previous year mark sheet', issuedBy: 'Institution, university or board', source: `${FAQ} question 13` },
      { id: 'fee-receipt', label: 'Tuition fee receipt of the current course year', issuedBy: 'Institution', source: `${FAQ} question 13` },
      { id: 'aadhaar', label: 'Aadhaar card (or enrolment receipt, which the 2024 FAQ allows). The guide never asks for the number; enter it only on the official portal', issuedBy: 'UIDAI', source: `${FAQ} question 13, and ${AMENDMENT} item 2` },
      { id: 'bank-proof', label: 'Bank passbook or cancelled cheque leaf, to be uploaded only on the official portal, never shared with anyone else', issuedBy: 'Bank', source: `${FAQ} question 13` },
    ],
    'below-50000': [
      { id: 'disability-certificate', label: 'Disability certificate (UDID card), given to the institution rather than uploaded', issuedBy: 'Competent medical authority designated by the District Medical Officer or Civil Surgeon of a Government hospital', source: `${FAQ} question 13` },
      { id: 'income-certificate', label: 'Parent or guardian income certificate, given to the institution. Form 16 is not accepted', issuedBy: 'Revenue authority', source: `${FAQ} question 13` },
      { id: 'previous-marksheet', label: 'Copy of the previous year mark sheet, given to the institution', issuedBy: 'Institution, university or board', source: `${FAQ} question 13` },
      { id: 'fee-receipt', label: 'Tuition fee receipt, given to the institution', issuedBy: 'Institution', source: `${FAQ} question 13` },
      { id: 'aadhaar', label: 'Aadhaar card (or enrolment receipt), given to the institution. The guide never asks for the number', issuedBy: 'UIDAI', source: `${FAQ} question 13` },
    ],
    renewal: [
      { id: 'previous-marksheet', label: 'Previous year marks and promotion to the next class. A renewal updates only the fee details and the previous year marks in the existing application', issuedBy: 'Institution, university or board', source: `${FAQ} question 7, and ${GUIDELINE} section 8` },
      { id: 'fee-receipt', label: 'Fee details of the current year', issuedBy: 'Institution', source: `${FAQ} question 7` },
    ],
  }),
  warnings: Object.freeze([
    'Apply only on the National Scholarship Portal (scholarships.gov.in) and only in the notified window. Never pay an agent, share a password or an OTP, or use a look-alike website.',
    'There are 17,000 slots a year for post-matric, counting renewals, and 50% of them are kept for girls. Renewal cases are processed first and fresh cases are considered only against the slots left. Meeting the conditions does not guarantee a scholarship.',
    'Selection is by the disability percentage on the certificate, and a tie is broken in favour of the older candidate. This is the guideline merit rule; it is not a marks cut-off.',
    'The guideline makes the UDID card and the Aadhaar card requirements. This guide never asks for either number; enter them only on the official portal. A student who gives false information loses the scholarship, may have to repay it and is blacklisted from every scheme.',
    'Renewal: the award continues year to year if the student is promoted. A first failure may still be renewed; after a second or later failure the student bears the expenses until promoted. A student unable to sit the examination because of illness may be renewed on a medical certificate accepted by the head of the institution. Changing the subject of the course can cancel the scholarship, and leaving the course midway can mean a refund.',
    'A fresh application of a student studying in a different State is recommended by the Education or Welfare Department of the State where the student studies (4 September 2025 revision). A renewal needs no State Nodal Officer verification.',
    'If the institution is missing from the portal list, ask it to contact the State Nodal Officer. If a detail is wrong after submitting, tell the institute or the State Nodal Officer; they can edit some fields or mark the application defective with a reason, and you then correct and resubmit within the time given. A wrong bank detail is caught at bank validation on PFMS and the application can be rejected.',
    'Documents: the FAQ says no upload is needed when the amount is under Rs. 50,000 (give the papers to the institution instead) and lists uploads when it is more, while the guideline says documents are uploaded. Follow what the portal asks.',
    'The scholarship is paid by DBT to an Aadhaar-linked bank account. Track a payment on the PFMS portal with the application ID. Raise a technical problem with the complaint form or helpline on the portal home page.',
  ]),
  award(profile) {
    const hostel = profile.accommodation === 'hostel' ? true : profile.accommodation === 'day-scholar' ? false : null;
    return {
      maintenancePerMonthRupees: hostel === null ? null : hostel ? 1200 : 650,
      maintenanceRates: { hostel: 1200, dayScholar: 650 },
      admissionAndTuitionFeeUpToPerYearRupees: 140000,
      otherCompulsoryFeeUpToPerYearRupees: 10000,
      disabilityAllowancePerYearRupees: { visualImpairmentOrIntellectualDisability: 4000, otherDisabilities: 2000 },
      bookAllowancePerYearRupees: 1500,
      maxYears: null,
      note: 'Five components: reimbursement of admission and tuition fee (up to Rs. 1.40 lakh a year, subject to the actual amount), other compulsory fee such as library, sports and medical examination (up to Rs. 10,000 a year, subject to the actual amount), a monthly maintenance allowance, a yearly disability allowance (the rate depends on the type of disability, which this guide never asks) and a yearly book allowance. The number of years is not stated; it follows the length of the course while the student is promoted each year. Maintenance is payable from 1 April or the month of admission, whichever is later; the DEPwD page says it is given for 12 months. Paid by DBT.',
      source: `${GUIDELINE} sections 5 (b), 8 and 9 (iv), and ${DEPWD_POST_PAGE}`,
    };
  },
  history: Object.freeze([]),
});

export function guidePostMatricDisability(profile, options) {
  return guideJourney(POST_MATRIC_DISABILITY_SCHEME, profile, options);
}

export { portalFallback, printableChecklist };

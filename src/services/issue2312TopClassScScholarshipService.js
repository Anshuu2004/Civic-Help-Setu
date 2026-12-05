/**
 * Top Class Education scholarship guide for SC students in notified institutions (#2312).
 *
 * Every rule below was read from an official document and points back at it. Anything that could not be read
 * from one is `null` and is shown as unknown. The guideline on the National Scholarship Portal for this scheme is
 * the "Scheme Guidelines of Scheme of Top Class Scholarship for SC Students, Applicable from 2025-26".
 */
import { guideJourney, portalFallback, printableChecklist } from './aicteScholarshipJourneyCore.js';

const NSP_GUIDELINE = 'https://scholarships.gov.in/public/schemeGuidelines/Top_Class_Education_Scheme_2018.pdf';
const NSP_FAQ = 'https://scholarships.gov.in/public/schemeGuidelines/Top_Class_Education_Scheme_2018_FAQ.pdf';
const NSP_LISTING = 'https://scholarships.gov.in/All-Scholarships';

const answer = (v) => (v === true || v === false ? v : undefined);

const SC_CERTIFICATE_DOC = { id: 'sc-certificate', label: 'Valid caste certificate, uploaded on the National Scholarship Portal', issuedBy: null, source: `${NSP_GUIDELINE} section 5 (c); ${NSP_FAQ} question 9` };
const INCOME_DOC = {
  id: 'income-certificate',
  label: 'Income certificate for total annual family income from all sources. Self-employed parent or guardian: certificate from a revenue officer not below the rank of Tehsildar. Employed parent or guardian: certificate from the employer, plus a consolidated certificate from a revenue officer for any other source of income',
  issuedBy: 'Revenue officer (Tehsildar or above) or employer',
  source: `${NSP_GUIDELINE} section 2 (a)`,
};
const ADMISSION_DOC = { id: 'admission-details', label: 'Admission details, admission rank and fee details, as entered on the portal', issuedBy: 'Institute', source: `${NSP_GUIDELINE} section 5 (c)` };
const SIBLING_DOC = { id: 'sibling-affidavit', label: 'Affidavit, submitted at the institution, that the student is not the third sibling in the family availing the scheme', issuedBy: null, source: `${NSP_GUIDELINE} section 2 (f)` };

export const TOP_CLASS_SC_SCHEME = Object.freeze({
  id: 'top-class-education-sc',
  name: 'Top Class Education scheme for SC students (central sector, notified institutions)',
  version: 1,
  administeredBy: 'Ministry of Social Justice and Empowerment, Department of Social Justice and Empowerment (central sector scheme, funded by the Ministry; institutes verify applications on the National Scholarship Portal)',
  portal: 'National Scholarship Portal (scholarships.gov.in)',
  applyOn: 'the National Scholarship Portal',
  decidedBy: 'the Ministry of Social Justice and Empowerment, with the notified institution that verifies the application on the National Scholarship Portal',
  renewStep: 'Renew on the National Scholarship Portal. Verification by your institution confirms that you were promoted and have taken admission in the next class. The guideline lists no renewal documents.',
  lastVerifiedOn: '2026-12-05',
  guidelineVersion: 'Scheme Guidelines of Scheme of Top Class Scholarship for SC Students, applicable from 2025-26 (linked on the portal for the 2026-27 cycle)',
  guidelineIsCurrent: true,
  cycle: Object.freeze({
    label: 'Academic Year 2026-27, as listed on scholarships.gov.in on 2026-12-05',
    opensOn: '2026-06-01',
    studentApplicationUntil: '2026-12-31',
    defectCorrectionUntil: '2027-01-15',
    instituteVerificationUntil: '2027-01-15',
    officerVerificationUntil: '2027-01-31',
  }),
  sources: Object.freeze([
    { label: 'Top Class Scholarship for SC Students: scheme guideline, applicable from 2025-26', url: NSP_GUIDELINE, readOn: '2026-12-05' },
    { label: 'Top Class Education Scheme for SC Students: FAQ', url: NSP_FAQ, readOn: '2026-12-05' },
    { label: 'Scheme dates on the National Scholarship Portal', url: NSP_LISTING, readOn: '2026-12-05' },
  ]),
  criteria: Object.freeze([
    {
      id: 'covered-group',
      label: 'The student belongs to the group the scheme covers (Scheduled Castes), as shown on the caste certificate',
      test: (p) => answer(p.inCoveredGroup),
      source: `${NSP_GUIDELINE} section 1 (a) and section 2 (a)`,
      whenNotMet: 'The scheme is for SC students only. Other students in the institution can look at the Post-Matric Scholarship, if otherwise eligible.',
      whenUnknown: 'Check the certificate. The guide does not ask which group and keeps no certificate.',
    },
    {
      id: 'family-income',
      label: 'Total annual family income from all sources is up to Rs. 8.00 lakh',
      test: (p) => answer(p.incomeWithinLimit),
      source: `${NSP_GUIDELINE} section 2 (a)`,
      whenNotMet: 'The guideline sets a ceiling of Rs. 8.00 lakh a year.',
      whenUnknown: 'The income certificate decides this; check the figure on it.',
    },
    {
      id: 'notified-institution-course',
      label: 'Admitted to a full-time prescribed course in an institution notified under the scheme',
      test: (p) => (p.instituteNotified === false || p.fullTimeCourse === false ? false : p.instituteNotified === true && p.fullTimeCourse === true ? true : undefined),
      source: `${NSP_GUIDELINE} section 1 (b) and section 2 (a)`,
      whenNotMet: 'Only full-time courses in notified institutions are covered. A student in another institution can look at the Post-Matric Scholarship.',
      whenUnknown: 'Check the notified list for the year with your institute. The list inside the guideline is for 2025-26; a 2026-27 list was not found.',
    },
    {
      id: 'fresh-first-year',
      label: 'A fresh application is only for a first-year student. A renewal is for a student already holding the scholarship',
      test: (p) => {
        if (p.applyingAs === 'renewal') return true;
        if (p.applyingAs !== 'fresh') return undefined;
        if (!Number.isInteger(p.yearOfStudy)) return undefined;
        return p.yearOfStudy === 1;
      },
      source: `${NSP_GUIDELINE} section 2 (c); ${NSP_FAQ} questions 3 and 4`,
      whenNotMet: 'Fresh scholarship is only for 1st year students; 2nd, 3rd and 4th year students are not eligible for a fresh award.',
      whenUnknown: 'Say whether this is a fresh application or a renewal, and the year of study.',
    },
    {
      id: 'siblings-limit',
      label: 'Not more than 2 siblings of the family receive the benefit of the scheme',
      test: (p) => answer(p.withinSiblingLimit),
      source: `${NSP_GUIDELINE} section 2 (f)`,
      whenNotMet: 'The benefit is not provided to more than 2 siblings in a family.',
      whenUnknown: 'Check how many siblings already receive it. The institution takes an affidavit.',
    },
    {
      id: 'no-other-scholarship',
      label: 'Not receiving any other scholarship of a similar scheme of the Centre or a State Government',
      test: (p) => answer(p.noOtherScholarship),
      source: `${NSP_GUIDELINE} section 9`,
      whenNotMet: 'A selected candidate cannot avail any other scholarship benefit of a similar scheme of the Centre or a State Government.',
      whenUnknown: 'Check whether any similar scholarship is received.',
    },
  ]),
  documentRoutes: Object.freeze({
    default: [SC_CERTIFICATE_DOC, INCOME_DOC, ADMISSION_DOC, SIBLING_DOC],
    renewal: [
      { id: 'unlisted', label: 'The guideline lists no documents for renewal. Verification by the institution means that the student has been promoted and has taken admission in the next class. Follow the renewal form on the portal', issuedBy: 'Institute', source: `${NSP_GUIDELINE} section 5 (d)` },
    ],
  }),
  warnings: Object.freeze([
    'Apply only on the National Scholarship Portal and only in the notified window. The institute verifies each application, and only as many as its slots.',
    'Meeting the conditions does not guarantee an award. Scholarships are limited to the slots of each institution and given on inter-se merit of the admission criteria; a tie for the last slot goes to the lower family income. Other eligible students can look at the Post-Matric Scholarship.',
    'Thirty percent of an institution\'s slots are reserved for eligible SC girl students, by merit; unfilled girls\' slots may go to boys.',
    'The guideline and the FAQ make an Aadhaar-seeded bank account mandatory for payment by DBT. This guide never asks for either; enter them only on the official portal.',
    'The scholarship stops if the student fails to be promoted and is released again once promoted. It ends if the student changes institution after selection. A false statement can lead to cancellation and recovery.',
    'The guideline says institute verification closes on 31 October or the date set by the DBT Mission; the dates shown for this cycle are the ones listed on the portal.',
    'Never share a password or an OTP, and never pay an agent. Help comes first from the Institute Nodal Officer, and for technical problems from the NSP Helpdesk.',
    'The list of notified institutions inside the guideline is for 2025-26. Check the list for 2026-27 with your institute; a student whose institute is later de-notified keeps the scholarship till the course ends.',
  ]),
  award(profile) {
    const year = Number.isInteger(profile.yearOfStudy) && profile.yearOfStudy >= 1 ? profile.yearOfStudy : null;
    return {
      components: [
        { name: 'Tuition fee and non-refundable charges, in full', ceilingRupeesPerYear: 200000, ceilingAppliesTo: 'private sector institutions', source: `${NSP_GUIDELINE} section 4 (a)` },
        { name: 'Academic allowance (living expenses, books and stationery, laptop and accessories), a lump sum paid by DBT', amountRupees: year === null ? null : year === 1 ? 86000 : 41000, firstYearRupees: 86000, laterYearsRupees: 41000, source: `${NSP_GUIDELINE} section 4 (a) and section 5 (e)` },
      ],
      amountPerYearRupees: null,
      academicAllowanceRupees: year === null ? null : year === 1 ? 86000 : 41000,
      maxYears: null,
      note: 'Once awarded, the scholarship continues to the end of the course, subject to satisfactory performance. The tuition fee is paid to the student by DBT, who must deposit it with the institute within a month.',
      source: `${NSP_GUIDELINE} section 1 (c) and section 4`,
    };
  },
  supersedes: Object.freeze([
    { name: 'Pre-revised Top Class Scholarship Scheme for SC students', note: 'Beneficiaries under it continue to be assisted till the course ends.', source: `${NSP_GUIDELINE} section 6` },
  ]),
  history: Object.freeze([]),
});

export function guideTopClassSc(profile, options) {
  return guideJourney(TOP_CLASS_SC_SCHEME, profile, options);
}

export { portalFallback, printableChecklist };

/**
 * @file issue2334SchemeComparisonData.js
 * @description Source-linked scheme records for the scheme-comparison service (#2334). Only facts read from the named source page on
 * 2026-12-05 are recorded. Nothing here has been reviewed by a second person, so every record stays "pending_review" and the service
 * will not show it as current. Amounts, eligibility beyond what the page states, and contacts are deliberately left out.
 * Where two official pages read the same day disagreed, the conflict is recorded in `sourceNotes` and no deadline is stated.
 */

const READ_ON = '2026-12-05';
const NSP_LIST = 'https://scholarships.gov.in/All-Scholarships';
const NSP_LIST_NOTE = 'Read from the NSP all-scholarships listing on 2026-12-05. The page shows no publication date for individual entries (footer of the NSP home page says only "Last update on November 2026"). Amount, eligibility and the scheme rules are not on the listing; the listing links to Specifications and FAQ documents that were not read.';
const STANDARD_DATES = 'Listing shows "Scheme Open from: 01-06-2026", "Student Application Open till: 31-12-2026", "Defective Application Verification Open till: 15-01-2027", "Institute Verification Open till: 15-01-2027", "DNO/SNO/MNO Verification Open till: 31-01-2027".';

const nspRecord = (id, name, ministry, instrumentType, label, extraNotes = []) => ({
  id,
  name,
  administeringBody: ministry,
  instrumentType,
  cashPayment: 'not_stated',
  instrumentBasis: null,
  benefitSummary: `Listed on the National Scholarship Portal under ${ministry} as "${label}". The listing does not state the amount or the form of payment.`,
  eligibilitySummary: null,
  renewalSummary: null,
  publishedOn: null,
  lastVerifiedOn: READ_ON,
  sourceUrl: NSP_LIST,
  sourceNotes: [NSP_LIST_NOTE, ...extraNotes],
  reviewStatus: 'pending_review',
  cycles: [],
  version: 0,
  history: [],
});

export const SCHEME_COMPARISON_RECORDS = [
  nspRecord('nsp_pm_usp_csss', 'PM-USP Central Sector Scheme of Scholarship for College and University Students (CSSS)', 'Department of Higher Education', 'scholarship', 'Merit Based Scheme', [
    'Scheme-open date on the listing: 02-06-2026.',
    'CONFLICT: the NSP home page says fresh applications are open with a student last date of 30-11-2026 and renewals close 31-10-2026 (student), 15-11-2026 (institute) and 30-11-2026 (L2 verification), while the listing page shows standard dates ending 31-12-2026 for this scheme. No deadline is recorded until the official notice is read.',
  ]),
  nspRecord('nsp_nmms', 'National Means Cum Merit Scholarship', 'Department of School Education & Literacy', 'scholarship', 'Merit Based Scheme', [
    'Listing: scheme open 01-06-2026; student application "Closed on: 15-11-2026"; defective and institute verification "Closed on: 30-11-2026"; DNO/SNO/MNO "Open till: 15-12-2026".',
  ]),
  nspRecord('nsp_pm_yasasvi_college', 'PM YASASVI Top Class Education in College for OBC, EBC and DNT Students', 'Department of Social Justice & Empowerment (Backward Classes)', 'scholarship', 'Merit Based Scheme', [STANDARD_DATES]),
  nspRecord('nsp_icar_jrf_srf', 'ICAR Junior and Senior Research Fellowships (JRF/SRF)', 'Department of Agriculture Research and Education', 'fellowship', 'Merit Based Scheme', [STANDARD_DATES]),
  nspRecord('nsp_nat_renewable_energy_fellowship', 'National Renewable Energy Fellowship Scheme', 'Ministry of New and Renewable Energy', 'fellowship', 'Merit Based Scheme', [STANDARD_DATES]),
  nspRecord('nsp_isi_kolkata_stipend', 'Stipend Scheme for Undergraduate and Postgraduate Studies in Indian Statistical Institute-Kolkata', 'Ministry of Statistics and Programme Implementation', 'stipend', 'Merit Based Scheme', [STANDARD_DATES]),
  nspRecord('nsp_free_coaching_sc_obc', 'Free Coaching for SCs, OBCs and Beneficiaries of PM CARES Children Scheme', 'Department of Social Justice & Empowerment', 'other_assistance', 'Welfare Based Scheme', ['Coaching support, not a scholarship or stipend, by its name. Listing: scheme opens 03-08-2026; DNO/SNO/MNO "Open till: 31-12-2026".']),
  nspRecord('nsp_beedi_cine_post_matric', 'Financial Assistance for Education to the Wards of Beedi/Cine/IOMC/LSDM Workers, Post Matric', 'Ministry of Labour & Employment', 'other_assistance', 'Welfare Based Scheme', ['The scheme name says "Financial Assistance for Education"; the listing does not say whether it is a scholarship or a fee reimbursement. Left as other assistance. ' + STANDARD_DATES]),
  {
    id: 'ugc_net_jrf',
    name: 'Junior Research Fellowship (JRF) through UGC-NET',
    administeringBody: 'UGC-NET conducted on the National Testing Agency portal (the page does not name the funding body)',
    instrumentType: 'fellowship',
    cashPayment: 'not_stated',
    instrumentBasis: null,
    benefitSummary: 'The UGC-NET page states: "Awarding of Junior Research Fellowship (JRF) and/ or Eligibility for Assistant Professorship depends on the aggregate performance of the candidate in Paper-I and Paper-II of UGC-NET." Candidates qualifying only for Assistant Professorship are "not eligible to be considered for the award of JRF." Amount is not stated on the page.',
    eligibilitySummary: null,
    renewalSummary: null,
    publishedOn: null,
    lastVerifiedOn: READ_ON,
    sourceUrl: 'https://ugcnet.nta.ac.in',
    sourceNotes: ['Home page read 2026-12-05. Notices listed there (UGC NET June 2025 results, cut-offs, certificates) carry no dates in the page text. A fellowship is an award for research, not a scholarship or fee waiver.'],
    reviewStatus: 'pending_review',
    cycles: [],
    version: 0,
    history: [],
  },
  {
    id: 'inspire_she',
    name: 'INSPIRE Scholarship for Higher Education (SHE)',
    administeringBody: 'Department of Science & Technology (the INSPIRE portal says it is "sponsored and managed by the Department of Science & Technology")',
    instrumentType: 'scholarship',
    cashPayment: 'not_stated',
    instrumentBasis: null,
    benefitSummary: 'The INSPIRE portal home page does not state the amount or the payment terms. It does ask existing scholars to link a given SBI account, which suggests bank payment but is not a statement of the rules.',
    eligibilitySummary: null,
    renewalSummary: null,
    publishedOn: null,
    lastVerifiedOn: READ_ON,
    sourceUrl: 'https://online-inspire.gov.in',
    sourceNotes: [
      'Home page read 2026-12-05. It lists a "Call for Applications under INSPIRE-SHE (2025)" that "will remain open till 7th December 2026 (23:59 hrs. IST)" and started on 7th November 2026. The "2025" label does not match the 2026 dates, so no cycle or deadline is recorded until the notice itself is read.',
      'Also listed: a notice on SBI passbook uploading for the 2024 batch, last date 15.11.2026, and closure of the legacy web portal for batches 2013 to 2018 (no date shown).',
    ],
    reviewStatus: 'pending_review',
    cycles: [],
    version: 0,
    history: [],
  },
  {
    id: 'pm_vidyalaxmi',
    name: 'PM-Vidyalaxmi',
    administeringBody: 'Department of Higher Education (portal developed and maintained on its behalf by Canara Bank, per the portal home page)',
    instrumentType: 'loan_interest_subsidy',
    cashPayment: 'not_stated',
    instrumentBasis: {
      quote: 'the scheme will also provide for 3% interest subvention on loans up to Rs 10 lakh',
      sourceUrl: 'https://pmvidyalaxmi.co.in',
    },
    benefitSummary: 'Education-loan support: collateral-free loan guarantee and interest subvention, as worded on the portal home page. It is loan support, not a scholarship.',
    eligibilitySummary: 'Students enrolling in eligible quality higher education institutions (QHEIs) in India, per the portal home page. Income limits for interest subvention are stated on the portal; confirm there.',
    renewalSummary: null,
    // The page shows no publication date, so publishedOn stays null rather than being guessed.
    publishedOn: null,
    lastVerifiedOn: '2026-12-05',
    // The host is co.in, not gov.in or nic.in, so the service reports it as an unofficial-domain source until a maintainer confirms
    // the official link from a gov.in page.
    sourceUrl: 'https://pmvidyalaxmi.co.in',
    reviewStatus: 'pending_review',
    cycles: [],
    version: 0,
    history: [],
  },
];

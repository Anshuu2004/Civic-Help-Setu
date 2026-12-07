/**
 * @file issue2457SelectionMeritListData.js
 * @description Versioned, source-grounded records on how beneficiaries are selected for device, vehicle and housing schemes (#2457):
 * nomination and verification, merit lists and cut-offs, transparent allotment, draws, waiting lists, corrections and grievances.
 *
 * Two schemes were researched from official pages read on 2026-12-07:
 *  - Rajasthan Kalibai Bheel Medhavi Chhatra Scooty Yojana and the Devnarayan scooty scheme: dated official notices from the College
 *    Education Department notice list (final merit lists, a cut-off list, a document-verification circular, the portal opening and
 *    a deadline extension) plus the department rules page.
 *  - PMAY-Urban 2.0: the selection committee, ULB verification, BLC lists, transparent AHP allotment and the portal's published lists.
 * Each scheme lists the canonical selection stages; a stage the sources do not document (a lottery or draw, a waiting list, a
 * correction window) is `not_found` and is never filled in. The merit and cut-off PDFs are published as files; their tables were not
 * transcribed, so no individual cut-off number, merit rank or list entry is recorded here.
 *
 * Every fact is { value, sourceUrl, publishedOn, publishedBasis, locator, quote, lastVerifiedOn }. `quote` is a short verbatim excerpt
 * machine-checked against the fetched text on 2026-12-07. `publishedOn` is the item date printed on the notice list where there is one;
 * otherwise null with the basis stated. Nothing is guessed. Records are `pending_review`, so no window is shown as open.
 */

export const VERIFIED_ON = '2026-12-07';

const RAJ_LIST = 'https://hte.rajasthan.gov.in/DepartmentOfCollegeEducation/10591';
const RAJ_RULES = 'https://hte.rajasthan.gov.in/80575';
const RAJ_CUTOFF = 'https://hte.rajasthan.gov.in/Website/DepartmentOfCollegeEducation/CONTENTFILES/e7ca42be-fcb7-4d19-afe7-4ddf953a3161.pdf';
const RAJ_EXTEND = 'https://hte.rajasthan.gov.in/Website/DepartmentOfCollegeEducation/CONTENTFILES/e62ed782-04fe-43f2-bcdc-c013ab46197d.pdf';
const PMAY_G = 'https://pmaymis.gov.in/PMAYMIS2_2024/Operational-Guidelines-of-PMAY-U-2.pdf';
const PMAY_HOME = 'https://pmaymis.gov.in/PMAYMIS2_2024/PmayDefault.aspx';
const PMAY_FAQ = 'https://pmaymis.gov.in/PMAYMIS2_2024/faq.html';

const f = (value, sourceUrl, publishedOn, publishedBasis, locator, quote) => ({
  value, sourceUrl, publishedOn, publishedBasis, locator, quote, lastVerifiedOn: VERIFIED_ON,
});
const LIST_BASIS = 'Item date printed beside the notice on the department notice list.';
const rajList = (value, date, locator, quote) => f(value, RAJ_LIST, date, LIST_BASIS, locator, quote);
const rajRules = (value, locator, quote) => f(value, RAJ_RULES, null, 'The rules page prints no publication date; its footer shows "Last Updated Date: 23-11-2026", which may be site-wide.', locator, quote);
const g2 = (value, locator, quote) => f(value, PMAY_G, null, 'Cover prints "September 2024"; no day is printed.', locator, quote);
const home = (value, locator, quote) => f(value, PMAY_HOME, null, 'The portal home page prints no publication date.', locator, quote);
const faq = (value, locator, quote) => f(value, PMAY_FAQ, null, 'The FAQ page prints no publication or update date.', locator, quote);
const gap = (topic, note) => ({ topic, status: 'not_specified_in_sources_read', note, checkedOn: VERIFIED_ON });

/** The canonical stages of a selection process, in the order a citizen meets them. */
export const STAGES = Object.freeze([
  { id: 'application', label: 'Application or nomination' },
  { id: 'verification', label: 'Verification and scrutiny' },
  { id: 'merit_list', label: 'Merit or preference list' },
  { id: 'cut_off', label: 'Cut-off marks or score' },
  { id: 'transparent_allotment', label: 'Allotment procedure' },
  { id: 'draw', label: 'Lottery or draw' },
  { id: 'waiting_list', label: 'Waiting list' },
  { id: 'correction', label: 'Correction or objection window' },
  { id: 'grievance', label: 'Grievance route' },
]);

const stage = (id, factKey) => ({ id, factKey });
const notFound = (id) => ({ id, factKey: null });

export const SELECTION_RECORDS = [
  {
    id: 'rajasthan-kalibai-bheel-devnarayan-scooty',
    name: 'Rajasthan: Kalibai Bheel Medhavi Chhatra Scooty Yojana and Devnarayan scooty scheme, selection by merit list',
    kind: 'device_vehicle',
    implementingBody: 'Commissioner, College Education Department, Rajasthan (notice list on the department site)',
    coverage: 'Rajasthan',
    schemeYears: 'Lists for session 2025-26; application portal notices for 2026-27',
    sourceUrl: RAJ_LIST,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    application: {
      status: 'dated_notice_read_review_pending',
      opensOn: null,
      closesOn: '2026-12-31',
      noticeUrl: RAJ_EXTEND,
      noticeDate: '2026-11-30',
      note: 'A notice dated 30/11/2026 extends the student application portal to 31.12.2026 for 2026-27. The opening date was not read (the notice PDFs use legacy fonts and could not be machine-read), and the record is pending review, so no window is shown as open.',
    },
    stages: [
      stage('application', 'portalOpening'),
      stage('verification', 'principalVerification'),
      stage('merit_list', 'finalMeritLists'),
      stage('cut_off', 'cutOff'),
      notFound('transparent_allotment'),
      notFound('draw'),
      notFound('waiting_list'),
      stage('correction', 'documentVerification'),
      notFound('grievance'),
    ],
    notices: [
      { id: 'portal-opening', factKey: 'portalOpening', date: '2026-09-29', kind: 'application_portal', session: '2026-27' },
      { id: 'portal-extension', factKey: 'deadlineExtension', date: '2026-11-30', kind: 'deadline', session: '2026-27', deadline: '2026-12-31' },
      { id: 'document-verification', factKey: 'documentVerification', date: '2026-09-05', kind: 'document_verification', session: '2025-26' },
      { id: 'final-merit-list-12th', factKey: 'finalMeritLists', date: '2026-07-27', kind: 'merit_list', session: '2025-26' },
      { id: 'cut-off', factKey: 'cutOff', date: '2026-07-27', kind: 'cut_off', session: '2025-26' },
      { id: 'devnarayan-merit-list', factKey: 'devnarayanMerit', date: '2026-07-27', kind: 'merit_list', session: '2025-26' },
    ],
    facts: {
      portalOpening: rajList(
        'A circular dated 29/09/2026 announces the opening of the portal for students to apply for the Kalibai and Devnarayan scooty schemes (with several scholarships) for 2026-27.',
        '2026-09-29',
        'Notice list, item "Circular regarding opening of Portal for Students to Apply"',
        'regarding opening of Portal for Students to Apply in Kalibai Scooty/Devnarayan Scooty',
      ),
      deadlineExtension: rajList(
        'A circular dated 30/11/2026 extends the date of that portal till 31.12.2026 for 2026-27.',
        '2026-11-30',
        'Notice list, item "Circular regarding Extend Date till 31.12.2026"',
        'Extend Date till 31.12.2026 of Portal for Students to Apply in Kalibai Scooty/Devnarayan Scooty',
      ),
      principalVerification: rajRules(
        'The student applies online on the SSO portal; the college principal checks and verifies the application, forwards it to the District Nodal Officer, who forwards it to the Commissionerate.',
        'Rules page, section 5 "How to Apply"',
        'जिला नोडल अधिकारी को तथा वहां से आयुक्तालय को फॉरवर्ड किया जाएगा',
      ),
      documentVerification: rajList(
        'A circular dated 05/09/2026 concerns verification of documents for students selected in the final merit list and updating eligibility details in their online applications (session 2025-26). Being on a list is not final: documents are checked after selection.',
        '2026-09-05',
        'Notice list, item on verification of documents for the final merit list',
        'verification of documents for students selected in the final merit list',
      ),
      finalMeritLists: rajList(
        'Final merit lists for 2025-26 were published on 27/07/2026, separately by category and department (for example girls of ST, SC, minority, EBC/EWS and denotified-tribe categories, and all categories under Higher Education). A student looks for her own category list.',
        '2026-07-27',
        'Notice list, items "FINAL MERIT List of Kali Bai Bheel Medhavi Chhatra Scooty Yojana"',
        'FINAL MERIT List of Kali Bai Bheel Medhavi Chhatra Scooty Yojana (12th Pass)',
      ),
      cutOff: f(
        'The 2025-26 cut-off for the Higher Education list is published as a table by district (institute), by board (RBSE or CBSE), by stream (arts, commerce, science), for government or private institutes and for disabled students. There is no single cut-off number: it differs by district, stream and board. The table was not transcribed here.',
        RAJ_CUTOFF, '2026-07-27', 'The cut-off file carries no printed date; the notice list shows "27/07/2026" beside the cut-off item.',
        'Cut-off file, title row (PDF page 2 by text extraction)',
        'KALIBAI BHEEL MEDHAVI CHHATRA SCOOTY SCHEME CUT-OFF YEAR 2025-26 (HIGHER EDUCATION)',
      ),
      devnarayanMerit: rajList(
        'A final merit list for the Devnarayan Girls Scooty and Incentive Scheme for 2025-26 was published on 27/07/2026.',
        '2026-07-27',
        'Notice list, item "FINAL MERIT List of Devnarayan Girls Scooty"',
        'FINAL MERIT List of Devnarayan Girls Scooty and Incentive Scheme Year 2025-26',
      ),
    },
    gaps: [
      gap('lottery, draw or waiting list', 'No lottery, draw or waiting list is mentioned on the notice list or the rules page read. This is unverified, not a statement that none exists.'),
      gap('how ties and ranks are decided within a list', 'The rules page read states no ranking rule and the list PDFs were not transcribed.'),
      gap('the correction or objection window for a merit list', 'No dated objection or correction window was read. The 05/09/2026 circular concerns document verification of selected students, not objections.'),
      gap('grievance route for selection', 'No grievance contact for scooty selection was read.'),
      gap('opening date of the 2026-27 portal and the content of the notices', 'The notice PDFs use legacy fonts and could not be machine-read; only their titles and dates were read.'),
    ],
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the College Education Department notice list (notices of 27/07/2026 to 30/11/2026), the cut-off file title row and the rules page.' }],
  },
  {
    id: 'pmay-u2-beneficiary-selection',
    name: 'PMAY-Urban 2.0: how beneficiaries are selected, verified and listed',
    kind: 'housing',
    implementingBody: 'Ministry of Housing and Urban Affairs, through District/ULB committees, States/UTs and Urban Local Bodies',
    coverage: 'National (urban areas)',
    schemeYears: 'PMAY-U 2.0 (guidelines of September 2024)',
    sourceUrl: PMAY_G,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    application: { status: 'route_stated_window_not_verified', opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, note: 'No dated notice of an application window was read, so no window is shown as open.' },
    stages: [
      stage('application', 'route'),
      stage('verification', 'ulbVerification'),
      notFound('merit_list'),
      notFound('cut_off'),
      stage('transparent_allotment', 'transparentAllotment'),
      notFound('draw'),
      notFound('waiting_list'),
      stage('correction', 'rejectedList'),
      stage('grievance', 'grievance'),
    ],
    notices: [],
    facts: {
      committee: g2(
        'A District/ULB-level committee headed by the District Magistrate, Municipal Commissioner or Executive Officer is responsible for selection of beneficiaries; the Government of India may nominate two non-officials or public representatives to it.',
        'Clause 3.9, PDF page 18',
        'will be responsible for selection of beneficiaries',
      ),
      route: faq(
        'A household applies through the Unified Web Portal, a Common Service Centre or its Urban Local Body.',
        'FAQ, question "How beneficiary can apply for the housing under the scheme?"',
        'through Unified Web Portal of the PMAY-U 2.0, Common Service Centres (CSC) or by visiting the concerned Urban Local Bodies',
      ),
      ulbVerification: g2(
        'For BLC the implementing agency validates the information, the building plan, land ownership documents and economic status, and the condition of the house is checked on the ground.',
        'Clauses 5.1.6 and 5.1.7, PDF page 21',
        'shall validate/verify the information, building plan of the',
      ),
      verifiedList: g2(
        'The implementing agency prepares a city-wide proposal with the list of verified beneficiaries, appraised by the State Level Appraisal Committee and approved by the State Level Sanctioning and Monitoring Committee.',
        'Clause 5.1.8, PDF page 21',
        'The project(s) with the list of verified beneficiaries',
      ),
      transparentAllotment: g2(
        'In AHP projects, houses are allotted to identified eligible beneficiaries by a transparent procedure approved by the State Level Sanctioning and Monitoring Committee; families with a person with disability and senior citizens may be allotted lower floors. The guidelines do not say it is a lottery.',
        'Clause 5.2.12, PDF page 25',
        'following a transparent procedure as approved by SLSMC',
      ),
      rejectedList: home(
        'The portal home page links "List of Applicant" and "List of Rejected Applicant with Reason", so a household can look up whether an application was listed or rejected and why. The page prints no dates for these lists.',
        'Home page navigation',
        'List of Rejected Applicant with Reason',
      ),
      grievance: faq(
        'Complaints can be lodged through CPGRAMS or through the PMAY-U 2.0 portal; complaints received are forwarded to the State/UT concerned. See the grievance directory (#2460) for the researched escalation levels.',
        'FAQ, question on complaints',
        'the applicants also have option of filling complaint through PMAY-U 2.0 portal for redressal of grievance',
      ),
    },
    gaps: [
      gap('merit list, cut-off or lottery for PMAY-U 2.0', 'None of these was found in the guidelines or FAQ read. Selection is by eligibility verification and committee approval, not by marks.'),
      gap('waiting list', 'No waiting list rule was found in the sources read.'),
      gap('dated applicant lists and any correction window', 'The portal lists have no printed dates in the page read and the list pages are login or script driven; no correction window was read.'),
    ],
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from PMAY-U 2.0 guidelines clauses 3.9, 5.1.6 to 5.1.8, 5.2.12, the portal home page and FAQ.' }],
  },
];

/** Static Civic Help Setu safety copy. It is our own guidance, not a fact read from a source. */
export const SAFETY_NOTES = Object.freeze([
  'Civic Help Setu never asks for Aadhaar numbers, bank details, OTPs, passwords or scans of certificates. Do not type them here.',
  'Nobody can "put your name on the merit list" or "move you up the waiting list" for a fee. Do not pay an agent or any person.',
  'Never share an OTP with anyone who says they are helping you check a list or a result.',
  'Check lists only on the official department or portal pages (gov.in or nic.in) that you reach yourself, and check the address in the browser.',
  'Appearing on a list is not the final benefit: documents are verified afterwards and approval is never guaranteed.',
]);

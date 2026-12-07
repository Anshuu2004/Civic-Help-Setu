/**
 * @file issue2497ConstructionWorkerHousingData.js
 * @description Versioned, source-grounded records on housing assistance for registered building and other construction workers (#2497).
 *
 * Covers the statutory basis (Section 22 of the BOCW Act, 1996, as quoted by the Delhi and Haryana boards and a Ministry of Labour
 * release) and three State boards whose own documents describe a housing benefit: Gujarat (housing subsidy paid into the worker's home
 * loan account), Punjab (interest subsidy; two undated board documents that do not agree) and Assam (interest-free refundable advance).
 * Other States were not read and are listed as a gap. There is no central grant for a worker's house in the sources read.
 *
 * Every fact is { value, sourceUrl, publishedOn, publishedBasis, locator, quote, lastVerifiedOn }. `quote` is a short verbatim excerpt
 * machine-checked against the fetched text on 2026-12-07; PDF page numbers count from the first PDF page. `publishedOn: null` means the
 * source prints no full date. Nothing is guessed. Records are `pending_review`; none carries an application window, so none is open.
 * `benefit.type` is Civic Help Setu's plain label (grant, subsidy, loan_linked_subsidy, loan, ...) and is shown only while the fact named
 * by `benefit.typeFactKey` is verified.
 */

export const VERIFIED_ON = '2026-12-07';

const DELHI = 'https://bocw.delhi.gov.in/bocw/duties-and-function-board';
const HARYANA = 'https://hrylabour.gov.in/content/cms/MTQ';
const PIB = 'https://www.labour.gov.in/static/uploads/2025/06/165044a8b4b465b07b9da92fa886d5c0.pdf';
const GUJ = 'https://bocwwb.gujarat.gov.in/Portal/Document/10_241_1_20_eng_04012023.pdf';
const PUN1 = 'https://bocw.punjab.gov.in/userfiles/file/Scheme%20Forms/BOCW%20Schemes%20in%20English%20Final2.pdf';
const PUN2 = 'https://bocw.punjab.gov.in/userfiles/file/Schemes/Twenty%20Welfare%20Sch%20in%20English%20ammended(1).pdf';
const ASSAM = 'https://labour.assam.gov.in/index.php/scheme-page/building-and-other-construction-workers';

const NO_DATE = (what) => `${what} prints no publication date.`;
const f = (value, sourceUrl, publishedOn, publishedBasis, locator, quote) => ({
  value, sourceUrl, publishedOn, publishedBasis, locator, quote, lastVerifiedOn: VERIFIED_ON,
});
const gap = (topic, note) => ({ topic, status: 'not_specified_in_sources_read', note, checkedOn: VERIFIED_ON });

const guj = (value, locator, quote) =>
  f(value, GUJ, null, 'No date is printed on the document; the file name ends 04012023, which is not a printed date. The text cites a board resolution of 29/06/2020.', locator, quote);
const pun1 = (value, locator, quote) => f(value, PUN1, null, NO_DATE('The Punjab board document "Details of Labour Welfare Schemes approved under Rule 265"'), locator, quote);
const pun2 = (value, locator, quote) => f(value, PUN2, null, NO_DATE('The Punjab board document "Details of Welfare Schemes framed by the Punjab Board"'), locator, quote);
const assam = (value, locator, quote) => f(value, ASSAM, '2024-07-03', 'The page prints "Last Updated on: July 03, 2024". It also prints "Launch Date : Not Available".', locator, quote);

export const BENEFIT_TYPES = Object.freeze({
  loan_linked_subsidy: 'Subsidy paid toward a home loan the worker has taken from a bank',
  loan: 'Refundable loan or advance from the board (it must be repaid)',
  statutory_power: 'A power the Act gives a board; the amount and terms are set by State rules',
  rule: 'A rule about how benefits are paid',
});

export const CONSTRUCTION_HOUSING_RECORDS = [
  {
    id: 'bocw-act-section-22-house-loans',
    name: 'Statutory basis: boards may sanction house-construction loans and advances (Section 22, BOCW Act 1996)',
    scope: { level: 'central_law', state: null },
    status: 'current_scheme_document',
    implementingBody: 'State/UT Building and Other Construction Workers Welfare Boards under the Building and Other Construction Workers (Regulation of Employment and Conditions of Service) Act, 1996',
    schemeYears: 'Ongoing statute; not tied to a financial year',
    sourceUrl: DELHI,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    benefit: { type: 'statutory_power', typeFactKey: 'section22', whoPaysWhom: 'The State board pays from its cess fund; the amount and terms are those "prescribed" by State rules.', whoPaysWhomFactKey: 'section22' },
    application: { status: 'not_applicable', opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, note: 'A statutory power, not an application window.' },
    facts: {
      section22: f(
        'Under Section 22 a Welfare Board may sanction loans and advances to a beneficiary for construction of a house, up to an amount and on terms set by rules. It is a power of the board, not a guaranteed grant, and the amount depends on each State\'s rules.',
        DELHI, null, 'The Delhi board page prints no date.',
        'Duties and Function of the Board, "As per Sec.22 of Main Act", third item',
        'sanction loans and advances to a beneficiary for construction of a house',
      ),
      haryanaSame: f(
        'The Haryana board page lists the same function in its own description of the board.',
        HARYANA, null, 'The Haryana board page prints no date for this text.',
        'The Haryana Building And Other Construction Workers Welfare Board page, functions list, third item',
        'sanction loans and advances to a beneficiary for construction of a house',
      ),
      ministryView: f(
        'A Ministry of Labour and Employment release says Section 22(1)(a) to (g) directs boards to spend cess funds on premium for pension, group insurance, scholarships, medical expenses, maternity benefits and loans for house construction.',
        PIB, '2021-03-25', 'The release prints "Posted On: 25 MAR 2021".',
        'Paragraph beginning "Section 22(1) of the Act", PDF page 1',
        'maternity benefits and loans for house construction',
      ),
    },
    gaps: [
      gap('central grant for a worker\'s own house', 'No central housing grant for registered construction workers was found in the sources read. The linked labour.gov.in portal was used only for the Ministry release.'),
      gap('loan ceiling and terms in each State', 'Set by State rules that were not read for most States; see the State records for the three States read.'),
    ],
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the Delhi and Haryana board pages and a Ministry of Labour release (25 Mar 2021).' }],
  },
  {
    id: 'bocw-dbt-no-in-kind-rule',
    name: 'Ministry rule: boards pay assistance by DBT; in-kind benefits only in exceptional circumstances',
    scope: { level: 'central_order', state: null },
    status: 'current_scheme_document',
    implementingBody: 'Ministry of Labour and Employment, directing State BOCW Welfare Boards',
    schemeYears: 'Order circulated 22 March 2021 as described in the release; whether it was later modified was not checked',
    sourceUrl: PIB,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    benefit: { type: 'rule', typeFactKey: 'dbtOnly', whoPaysWhom: 'The board pays money into the worker\'s bank account; it does not hand over goods.', whoPaysWhomFactKey: 'dbtOnly' },
    application: { status: 'not_applicable', opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, note: 'A payment rule, not an application window.' },
    facts: {
      dbtOnly: f(
        'Any monetary assistance from a State Welfare Board has to be given by Direct Benefit Transfer, so a worker should not be asked to pay or collect cash from an agent.',
        PIB, '2021-03-25', 'The release prints "Posted On: 25 MAR 2021".', 'Paragraph 1 and 3 of the release, PDF page 1',
        'any monetary assistance has to be necessarily given through DBT',
      ),
      noInKind: f(
        'The release says no benefit can be provided in kind except in extra-ordinary circumstances such as natural calamities, and only with the State Government\'s prior approval.',
        PIB, '2021-03-25', 'The release prints "Posted On: 25 MAR 2021".', 'Paragraph 3 of the release, PDF page 1',
        'no benefit can be provided in-kind except in extra-ordinary circumstances',
      ),
    },
    gaps: [gap('current status of the 2021 order', 'The release is from March 2021; later amendments were not checked.')],
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the Ministry of Labour release of 25 Mar 2021.' }],
  },
  {
    id: 'gujarat-bocw-housing-subsidy',
    name: 'Gujarat: Housing Subsidy Scheme for registered construction workers (Gujarat BOCW Welfare Board)',
    scope: { level: 'state', state: 'Gujarat' },
    status: 'current_scheme_document',
    implementingBody: 'Gujarat Building and Other Construction Workers Welfare Board, District Office',
    schemeYears: 'Board resolution dated 29/06/2020; the document prints no financial year',
    sourceUrl: GUJ,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    benefit: { type: 'loan_linked_subsidy', typeFactKey: 'benefit', whoPaysWhom: 'The board pays Rs 30,000 a year, by DBT, into the worker\'s own housing loan account at the bank; the bank loan itself is the worker\'s to repay.', whoPaysWhomFactKey: 'dbt' },
    application: { status: 'route_stated_window_not_verified', opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, note: 'The document gives a per-worker time limit (one year from the house registration) but no dated notice of an open window, so no window is shown as open. No public self-registration link was confirmed.' },
    facts: {
      benefit: guj(
        'Rs 30,000 per year for five years, a total of Rs 1,50,000 per beneficiary, to registered workers who took a home loan to buy a house, subject to the scheme conditions.',
        'Purpose and Scheme sections, PDF page 1',
        'assistance of Rs.30,000/- per year for five years',
      ),
      loanLimit: guj(
        'Applies to workers who have taken a loan of up to Rs 15 lakh for purchasing their house.',
        'Scheme section, PDF page 1',
        'taken a loan of maximum up to Rs.15.00 lakh for purchasing their house',
      ),
      dbt: guj(
        'The assistance is credited to the beneficiary\'s housing loan account through DBT.',
        'Scheme section, PDF page 1',
        'This Assistance will be credited to the beneficiary\'s housing loan account through DBT.',
      ),
      loanTerms: guj(
        'The loan must be for 10 years or more and from an RBI-approved bank only; the house must be bought in the worker\'s own name or jointly with the spouse.',
        'Rules section, PDF page 1',
        'The loan should be for 10 years or more.',
      ),
      registration: guj(
        'The worker must have been registered with the board for at least two years and must renew the E-Nirman card in time.',
        'Rules section, PDF page 1',
        'registered for at least two years with the Board',
      ),
      houseDateRule: guj(
        'The house must have been registered after the date of the scheme resolution, 29/06/2020.',
        'Rules section, PDF page 1',
        'after the date of resolution of the scheme (29/06/2020)',
      ),
      applicationWindow: guj(
        'The application has to be made within one year from the date of registration shown in the house purchase document.',
        'Rules section, PDF page 1',
        'within one year from the date of the registration as mentioned in the house purchase document',
      ),
      exclusion: guj(
        'The worker or spouse must not own any other house or property; this is declared by an affidavit in the prescribed format.',
        'Rules section, PDF page 2',
        'should not own any house or property in the name of the registered construction worker',
      ),
      procedure: guj(
        'The worker applies in the prescribed form to the Gujarat board at its District Office.',
        'Procedure section, PDF page 2',
        'in the prescribed form to the Gujarat Building and Other Construction Workers Welfare Board',
      ),
      verification: guj(
        'The decision to approve or deny is taken only after necessary verification.',
        'Procedure section, PDF page 2',
        'approval/denial of scheme assistance will be taken after necessary verification',
      ),
      documents: guj(
        'The document lists seven papers: the board registration card (Red Book), Aadhaar copy, building document, loan sanction letter, annual loan statement or interest certificate, housing loan statement or passbook, and the affidavit. Civic Help Setu names them only and never collects them.',
        'Required Documentary Evidence list, PDF page 2',
        'Copy of Identity Card regarding registration in the Board (Red Book)',
      ),
    },
    gaps: [
      gap('status tracking and grievance route', 'The document names no tracking page or grievance contact. Ask the District Office.'),
      gap('current availability and any later change to the scheme', 'The document is undated and the board portal was not checked for newer circulars.'),
    ],
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the Gujarat board Housing Subsidy Scheme document.' }],
  },
  {
    id: 'punjab-bocw-housing-interest-subsidy',
    name: 'Punjab: housing interest subsidy for registered construction workers (Punjab BOCW Welfare Board)',
    scope: { level: 'state', state: 'Punjab' },
    status: 'current_scheme_document',
    implementingBody: 'Punjab Building and Other Construction Workers Welfare Board (Labour Department Punjab)',
    schemeYears: 'Not printed; one document refers to the "Shahri Awas yojna 2017"',
    sourceUrl: PUN1,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    benefit: { type: 'loan_linked_subsidy', typeFactKey: 'interestSubsidy', whoPaysWhom: 'The board gives an interest subsidy against the loan the worker takes; the worker still repays the loan.', whoPaysWhomFactKey: 'interestSubsidy' },
    application: { status: 'route_stated_window_not_verified', opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, note: 'No dated notice or deadline was read, so no window is shown as open.' },
    facts: {
      interestSubsidy: pun1(
        'Welfare Scheme No. 17 says the board gives interest subsidy at 6.5% on a loan of Rs 6 lakh for 20 years to an urban construction worker with income under Rs 3 lakh (and, in another line, under Rs 6 lakh).',
        'Welfare Scheme No. 17, PDF page 12',
        'interest subsidy @ 6.5% for loan of Rs. 6.00 lakh for 20 years',
      ),
      alloted: pun1(
        'The benefit applies when a house is allotted to the worker under the "Shahri Awas yojna 2017"; for private-developer allotments the board pays the department Rs 5 lakh in place of the Government.',
        'Welfare Scheme No. 17, PDF page 13',
        'In case house is allotted construction worker by the private developer',
      ),
      otherVersion: pun2(
        'A second board document says that under the "Housing for all" scheme the board gives financial help of one third of the interest component on the loan.',
        'Scheme 14, PDF page 5',
        'financial help amounting to 1/3 of the interest',
      ),
      registrationEligibility: pun2(
        'To become a registered beneficiary a worker should be between 18 and 60 years old and have worked 90 days in the last twelve months (50 days for MGNREGA workers).',
        'Who is eligible to become beneficiary, PDF page 1',
        'Is between 18 to 60 year of age and has worked as construction worker for 90 days in last twelve months',
      ),
      registrationFees: pun2(
        'Registration needs form no. 28 to the Assistant Labour Commissioner, Labour-cum-Conciliation Officer or Labour Inspector, with a one-time fee of Rs 25 and Rs 10 per month contribution. These are the official fees; nobody else may charge for registration.',
        'Who is eligible to become beneficiary, PDF page 1',
        'registration fees of Rs. 25/- (one time charge) and contribution fees of Rs. 10/- per month',
      ),
    },
    gaps: [
      gap('which Punjab housing scheme version is current', 'The two board documents are undated and describe different formulas (Rs 6 lakh at 6.5% for 20 years versus one third of the interest). Ask the board which applies; neither is shown as current.'),
      gap('documents, application steps and grievance route for the housing scheme', 'Not stated for the housing scheme in the documents read.'),
    ],
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from two undated Punjab board documents; the disagreement between them is recorded as a gap.' }],
  },
  {
    id: 'assam-bocw-house-advance',
    name: 'Assam: interest-free refundable advance for purchase or construction of a house (Assam BOCW Welfare Board)',
    scope: { level: 'state', state: 'Assam' },
    status: 'current_scheme_document',
    implementingBody: 'Assam Building and Other Construction Workers Welfare Board; page source "Commissionerate of Labour", Labour Welfare Department',
    schemeYears: 'Not printed; "Launch Date : Not Available"',
    sourceUrl: ASSAM,
    lastVerifiedOn: VERIFIED_ON,
    reviewStatus: 'pending_review',
    version: 1,
    benefit: { type: 'loan', typeFactKey: 'advance', whoPaysWhom: 'The board lends the member the amount without interest; the member must repay it ("refundable").', whoPaysWhomFactKey: 'advance' },
    application: { status: 'route_stated_window_not_verified', opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, note: 'The page says registered beneficiaries can apply through the official website but gives no link, deadline or open window.' },
    facts: {
      advance: assam(
        'The board sanctions a one-time, interest-free, refundable loan on application by a member.',
        'Benefit 6 "Advance for Purchase or construction of house"',
        'sanction one time interest free refundable loan amount of',
      ),
      houseAmount: assam('Rs 3 lakh for construction of a house.', 'Benefit 6', 'Rs. 3.00 Lakh for construction of house'),
      flatAmount: assam('Rs 5 lakh for purchase of a flat.', 'Benefit 6', 'Rs. 5.00 Lakh for purchase of flat'),
      landAmount: assam('Rs 2 lakh for purchase of land.', 'Benefit 6', 'Rs.2.00 Lakh for purchase of Land'),
      route: assam(
        'The page says the listed benefits are for registered beneficiaries and can be applied for through the official website.',
        'Introduction above the benefit list',
        'benefits available for Registered beneficiary which can be apply through Official Website',
      ),
    },
    gaps: [
      gap('repayment period and instalments', 'Not stated on the page. "Refundable" means the member must repay; the terms are unverified.'),
      gap('eligibility conditions, documents, selection and grievance route', 'The page lists only the amounts. Ask the board or the district labour office.'),
    ],
    history: [{ version: 1, at: VERIFIED_ON, summary: 'Initial record from the Assam Labour Welfare page last updated 03 Jul 2024.' }],
  },
];

/** States for which a researched record exists. For any other State the answer is unverified, never "no scheme". */
export const STATES_RESEARCHED = Object.freeze(['Gujarat', 'Punjab', 'Assam']);

/** Static Civic Help Setu safety copy. It is our own guidance, not a fact read from a source. */
export const SAFETY_NOTES = Object.freeze([
  'Civic Help Setu never asks for Aadhaar numbers, bank details, OTPs, passwords or scans of loan or property papers. Do not type them here.',
  'Do not pay an agent or any person to get a worker registered or to "arrange" housing assistance. The Punjab document names the only registration fee (Rs 25 once and Rs 10 a month); ask your own board for yours.',
  'Never share an OTP with anyone who says they are helping with a board application.',
  'Use only links on your State government or board website (gov.in or nic.in) and check the address in the browser before signing in.',
  'A subsidy toward a bank loan is not a free house: the loan still has to be repaid to the bank, and an advance from the board is refundable.',
]);

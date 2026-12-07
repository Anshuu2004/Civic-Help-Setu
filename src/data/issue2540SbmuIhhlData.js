/**
 * @file issue2540SbmuIhhlData.js
 * @description Versioned, source-grounded records for Swachh Bharat Mission-Urban 2.0 individual household toilet (IHHL) assistance (#2540).
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from the
 * "Swachh Bharat Mission - Urban 2.0 Operational Guidelines, October 2021" (sbmurban.org, PDF, text extracted with pdftotext), the
 * sbmurban.org home page, and PIB releases of 12 Oct 2021, 20 May 2026 and 19 Jun 2026. `publishedOn: null` means no publication date
 * is printed; `dateBasis` then says what is. `quote` is a short verbatim phrase (25 words or fewer) machine-checked against the
 * fetched text. Anything not read from an official page is absent, not invented. All records are `pending_review`.
 *
 * The guideline PDF's text extraction drops the rupee sign, so amounts such as 4,000 appear without it; the table is a per-unit
 * rupee table and the values are recorded as printed.
 *
 * Status: the Cabinet approved SBM-U 2.0 until 2025-26 (PIB 12 Oct 2021). PIB reports of May and June 2026 show the mission still
 * under review, and the Minister said on 20 May 2026 "We have only 10 months to prepare a focussed plan", which is consistent with a
 * later end date but is not an extension order. None was read. No application window is printed anywhere, so applications are
 * `not_announced`. States and ULBs run the actual application; the central pages give no state-wise forms.
 * Not read: the MoHUA scheme page (it renders in the browser and returned no text), the IHHL page on swachhbharaturban.gov.in
 * (connection failed on 2026-12-07), UMANG and mSBM app screens, state and ULB orders.
 */

export const VERIFIED = '2026-12-07';

const GL = 'https://sbmurban.org/storage/app/media/pdf/swachh-bharat-2.pdf';
const HOME = 'https://sbmurban.org/';
const PIB_2021 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=1763354&reg=3&lang=2';
const PIB_MAY26 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2263419&reg=3&lang=1';
const PIB_JUN26 = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2275467&reg=1&lang=1';

const fact = (value, sourceUrl, publishedOn, dateBasis, locator, quote) => ({
  value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn: VERIFIED,
});
const pib = (value, sourceUrl, posted, iso, locator, quote) => fact(value, sourceUrl, iso, `Printed on the page: "Posted On: ${posted}".`, locator, quote);
const gl = (value, locator, quote) => fact(value, GL, null,
  'No day is printed. The cover prints "October 2021".', locator, quote);
const page = (value, sourceUrl, stamp, locator, quote) => fact(value, sourceUrl, null, `No publication date printed. ${stamp}`, locator, quote);

/**
 * Hosts outside the default official list (gov.in, nic.in, ac.in, edu.in) that the facts here cite. Each needs a recorded reason and
 * a maintainer's confirmation. sbmurban.org is linked as the mission's own portal from the Ministry's pages; the guidelines PDF and
 * home page were read there because the gov.in host that carried the guidelines (swachhbharaturban.gov.in) was unreachable.
 */
export const EXTRA_OFFICIAL_HOSTS = Object.freeze({
  'sbmurban.org': 'Own portal of the Swachh Bharat Mission-Urban (Ministry of Housing and Urban Affairs). Host of the SBM-U 2.0 operational guidelines PDF read here; maintainer to confirm against the MoHUA listing before approval.',
});

/** Plain-language meaning of each assistance type. Definitions, not scheme facts. */
export const BENEFIT_TYPES = Object.freeze({
  incentive: 'Money from the government toward a toilet that is built for your household. The sources read do not say it covers the whole cost.',
  'in-kind': 'You receive the item itself, free of charge.',
  service: 'Information, registration or a helpline rather than money or goods.',
  grant: 'Money given for a purpose; not paid back.',
  loan: 'Money you must repay.',
});

export const SAFETY_WARNINGS = Object.freeze([
  'Official sources read describe central support per household toilet of a fixed amount against an assumed cost of Rs 30,000. They do not say that a free toilet is built for every household. Ask your Urban Local Body (municipality) what you will pay.',
  'Do not pay a contractor, agent or ward official to "approve" a toilet application. Official offices and apps do not ask for your OTP, password or bank PIN outside the official app sign-in. Never share them with anyone.',
  'Apply only through your Urban Local Body or the official UMANG or mSBM apps. Do not use forwarded links.',
  'This service does not collect Aadhaar, OTPs, bank details, photographs or original documents. Show originals only to the Urban Local Body.',
]);

/** Official links labelled by purpose. HTTP status was read on 2026-12-07 with certificate checks on. */
export const OFFICIAL_LINKS = Object.freeze([
  { url: 'https://sbmurban.org/', purpose: 'Swachh Bharat Mission-Urban portal: operational guidelines, dashboards and the link to the public grievance portal. Not itself an application form.', httpStatusOn20261207: 200 },
  { url: 'https://sbmurban.org/storage/app/media/pdf/swachh-bharat-2.pdf', purpose: 'SBM-Urban 2.0 Operational Guidelines, October 2021 (PDF): household toilet rules in Chapter 5.', httpStatusOn20261207: 200 },
  { url: 'https://pgportal.gov.in/', purpose: 'Public Grievances Portal of the Government of India, linked from the SBM-Urban home page as "Public Grievances Portal". Only its HTTP status was read; its content was not.', httpStatusOn20261207: 200 },
]);

export const SBMU_RECORDS = [
  {
    id: 'sbmu-ihhl-central-share',
    name: 'SBM-Urban 2.0: central and State shares per household toilet, and who pays the rest',
    kind: 'central_scheme',
    scheme: 'Swachh Bharat Mission-Urban 2.0',
    benefitType: 'incentive',
    regions: ['central'],
    audiences: ['urban-household'],
    administeringBody: 'Ministry of Housing and Urban Affairs, through States, UTs and Urban Local Bodies',
    geographicCoverage: 'All urban local bodies; shares differ by state group',
    programme: { period: '2021-22 to 2025-26 (approved); later end date not confirmed', statusKnownOn: '2026-05-20', historical: false },
    application: {
      route: 'ulb_and_apps',
      selfRegistration: 'apps_listed_not_opened',
      window: null,
      note: 'Applications window: not announced. The Cabinet approved the mission until 2025-26 and no extension order was read; PIB reports from May and June 2026 show it under review and still being implemented. Ask your Urban Local Body whether household toilet applications are being taken.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    facts: {
      centralShare: gl(
        'Central share per household toilet is 4,000 for other States and for UTs, and 10,800 for North East and Hilly States (rupees, as the guideline table prints them).',
        'Section 4.5.1 For IHHLs (table)',
        'Central Share per unit () 4,000 4,000 10,800 4,000',
      ),
      stateShare: gl(
        'State or UT share per household toilet: 2,667 in other States, 1,200 in North East and Hilly States, and 1,333 in UTs (borne by the Centre in UTs without legislature).',
        'Section 4.5.1 For IHHLs (table)',
        '1,333 (to be borne by Centre) 1,333 1,200 2,667',
      ),
      assumedCost: gl(
        'The guideline assumes the cost of a household toilet to be 30,000 per unit. The shares in the table are well below that, and the sources read do not say who pays the rest or how much a household must contribute, so no beneficiary contribution is stated.',
        'Section 4.5.1, note under the table',
        'Note: - The estimated cost of IHHL is assumed to be 30,000 per unit',
      ),
      privateFunds: gl(
        'States and UTs are asked to invite private sector funds or CSR for any additional household toilets required.',
        'Section 5.1.6.3',
        'States/ UTs to invite private sector funds/ CSR to the maximum extent possible for any additional IHHL',
      ),
      pooling: gl(
        'Where more than one house is beyond 30 metres of a sewer line, the ULB will try to connect them by pooling resources from beneficiary households, the State or UT and the ULB.',
        'Section 5.1.3.2',
        'ULB will endeavor to connect these houses with nearby sewerage system by pooling resources',
      ),
    },
    steps: [],
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the SBM-U 2.0 operational guidelines.' }],
  },
  {
    id: 'sbmu-ihhl-eligibility-and-construction',
    name: 'SBM-Urban 2.0: which households qualify, tenure, design and upkeep (household toilet, not community toilet)',
    kind: 'central_scheme',
    scheme: 'Swachh Bharat Mission-Urban 2.0',
    benefitType: 'incentive',
    regions: ['central'],
    audiences: ['urban-household'],
    administeringBody: 'Urban Local Bodies (verification), States and UTs, Ministry of Housing and Urban Affairs',
    geographicCoverage: 'All urban local bodies',
    programme: { period: null, statusKnownOn: '2026-05-20', historical: false },
    application: { route: 'ulb_and_apps', selfRegistration: 'apps_listed_not_opened', window: null, note: 'Applications window: not announced. This record explains rules only; it does not decide anyone\'s eligibility.' },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    facts: {
      targetGroup: gl(
        'The target group is new independent households, new households that migrated to urban areas, households that had access to community toilets and want their own, and all households with insanitary latrines.',
        'Section 5.1.1 Target Group',
        'new independent households; (ii) all new households who might have migrated to urban areas',
      ),
      gapAnalysis: gl(
        'The ULB conducts a gap analysis to work out how many new household toilets are needed. Selection is by the ULB.',
        'Section 5.1.2.1 (i)',
        'ULBs to conduct gap analysis to evaluate the number of new IHHLs required',
      ),
      priorFunds: gl(
        'A family that received funds for a household toilet under any earlier scheme is not eligible to receive funds for a toilet again.',
        'Section 5.1.2.1 (ii)',
        'the same family would not be eligible to receive funds for toilets again',
      ),
      odfPlus: gl(
        'A ULB already declared at least ODF+ can still request SBM-U 2.0 funds if its survey shows a need for more household toilets.',
        'Section 5.1.2.1 (iii)',
        'provided the survey reveals the need for additional IHHL units.',
      ),
      tenure: gl(
        'Eligible households get toilets whether they live in authorised or unauthorised colonies or notified or non-notified slums. Tenure security issues are de-linked from benefits, so a land title is not a condition in the guideline.',
        'Section 5.1.2.2',
        'irrespective of whether they live in authorized/ unauthorized colonies or notified/ non-notified slums',
      ),
      sewer: gl(
        'Where a sewer line is within 30 metres, only the toilet superstructure may be built and connected to it. Otherwise a septic tank with soak pit is built. The guideline gives no minimum plot size or space measurement.',
        'Section 5.1.3.2 and 5.1.3.1',
        'only the toilet superstructure may be constructed and toilet connected to the existing sewerage system',
      ),
      water: gl(
        'Household toilets should be built together with water supply arrangements in the ULB.',
        'Section 5.1.3.3',
        'All IHHL being constructed should be built in tandem with water supply arrangements in ULBs.',
      ),
      upkeep: gl(
        'Beneficiaries are responsible for operation and maintenance of the household toilet. The ULB carries out periodic desludging of pits.',
        'Sections 5.1.3.3 and 5.1.4',
        'Beneficiaries will be responsible for the operation and maintenance of the household toilets.',
      ),
      communityToilet: gl(
        'Community and public toilets are separate. They are meant for households far from a community toilet and for floating population; ULBs are to give priority to household toilet access and provide community toilets only where land is constrained.',
        'Section 5.2.1 Target Group',
        'ULBs should prioritise IHHL access for all households',
      ),
    },
    steps: [],
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the SBM-U 2.0 operational guidelines.' }],
  },
  {
    id: 'sbmu-ihhl-application-verification-payment',
    name: 'SBM-Urban 2.0: applying for a household toilet, ULB verification, geo-tagged photographs and payment',
    kind: 'central_scheme',
    scheme: 'Swachh Bharat Mission-Urban 2.0',
    benefitType: 'service',
    regions: ['central'],
    audiences: ['urban-household'],
    administeringBody: 'Urban Local Bodies, via the UMANG and mSBM apps and the SBM-Urban 2.0 MIS',
    geographicCoverage: 'All urban local bodies',
    programme: { period: null, statusKnownOn: '2026-05-20', historical: false },
    application: {
      route: 'ulb_and_apps',
      selfRegistration: 'apps_listed_not_opened',
      window: null,
      note: 'Applications window: not announced. The guideline names two apps for applying. Neither app was opened and no app screen, form field or ULB order was read. Where the app route is unavailable, ask the ULB office.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    facts: {
      apply: gl(
        'An application for a household toilet may be made through the UMANG app or the mSBM app and is uploaded online on the SBM portal.',
        'Section 5.1.5.2 Application for IHHL',
        'Application for IHHL may either be made through UMANG app, or through the mSBM app',
      ),
      aadhaarSeeding: gl(
        'The ULB must ensure Aadhaar seeding of all household toilet beneficiaries. Financial incentives are paid directly by electronic clearing into the Aadhaar-linked bank accounts of the beneficiary households. This is done by the ULB and the bank; this service does not take Aadhaar or bank details.',
        'Section 5.1.5.1',
        'ULB must ensure Aadhar seeding of all IHHL beneficiaries.',
      ),
      verification: gl(
        'The ULB verifies each application for genuineness of requirement before releasing any funds, and verification should be completed within 7 working days of submission.',
        'Section 5.1.5.4',
        'Verification of the application should be completed within 7 working days of its submission by the beneficiary.',
      ),
      geoTagged: gl(
        'Final verification of the built toilet is supported by geo-tagged photographs of the construction, taken along with the applicant.',
        'Section 5.1.5.2',
        'geo-tagged photographs of the construction, along with the applicant are taken.',
      ),
      upload: gl(
        'The photographs must be uploaded through the UMANG or mSBM app to the SBM-Urban 2.0 MIS.',
        'Section 5.1.5.3',
        'These photographs must be uploaded through the UMANG or mSBM app',
      ),
      stateRelease: gl(
        'Central funds reach the State or UT in two instalments of 50% each, the second on evidence that 50% of the construction target is complete. This is State-level funding, not a payment to a household.',
        'Section 5.1.6.1 and 5.1.6.2',
        'Documentary evidence of 50% completion of construction target (State/ UT level)',
      ),
    },
    steps: [
      { n: 1, text: 'Ask your Urban Local Body whether household toilet applications are being taken now. Nothing here says they are open.', factKeys: [] },
      { n: 2, text: 'Apply through the UMANG or mSBM app, or at the ULB office if the app route is not available. Keep your documents with you; do not upload them here.', factKeys: ['apply'] },
      { n: 3, text: 'The ULB checks that the toilet is genuinely needed and should finish this within 7 working days of your application.', factKeys: ['verification'] },
      { n: 4, text: 'The toilet is built to the design the ULB approves (sewer connection or septic tank with soak pit).', factKeys: [] },
      { n: 5, text: 'Geo-tagged photographs of the construction, with you, are taken and uploaded by the app for final verification.', factKeys: ['geoTagged', 'upload'] },
      { n: 6, text: 'The incentive is paid by electronic transfer to the Aadhaar-linked bank account of the household, after the ULB has seeded Aadhaar.', factKeys: ['aadhaarSeeding'] },
    ],
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the SBM-U 2.0 operational guidelines.' }],
  },
  {
    id: 'sbmu-status-and-grievance',
    name: 'SBM-Urban 2.0: status of the mission, and complaint routes',
    kind: 'service',
    scheme: 'Swachh Bharat Mission-Urban 2.0',
    benefitType: 'service',
    regions: ['central'],
    audiences: ['urban-household'],
    administeringBody: 'Ministry of Housing and Urban Affairs',
    geographicCoverage: 'All urban local bodies',
    programme: { period: null, statusKnownOn: '2026-06-19', historical: false },
    application: { route: 'contact_only', selfRegistration: 'not_applicable', window: null, note: 'Not an application. Complaint routes as named in the guideline and on the SBM-Urban home page. Start with the ULB office or ward.' },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    facts: {
      cabinet: pib(
        'The Union Cabinet approved the continuation of SBM-Urban (SBM-U 2.0) till 2025-26.',
        PIB_2021, '12 OCT 2021 8:37PM', '2021-10-12', 'First paragraph',
        'approved thecontinuation of Swachh Bharat Mission (Urban) till 2025-26',
      ),
      review: pib(
        'On 19-20 May 2026 the Ministry held a National Review of SBM-U 2.0. The Minister said there were "only 10 months" to prepare a focussed plan and achieve targets, which suggests the mission continues, but it is not an extension order and gives no end date.',
        PIB_MAY26, '20 MAY 2026 7:55PM', '2026-05-20', 'Paragraph beginning "Mentioning the key takeaways"',
        'We have only 10 months to prepare a focussed plan and achieve allotted targets.',
      ),
      stateReview: pib(
        'On 19 June 2026 a state review reported SBM-U 2.0 projects approved for Madhya Pradesh that include construction of toilets.',
        PIB_JUN26, '19 JUN 2026 9:29PM', '2026-06-19', 'Paragraph beginning "During the review"',
        'construction of toilets and used water management',
      ),
      swachhataApp: gl(
        'The Swachhata App lets citizens register sanitation-related complaints and the ULB address them.',
        'Section 10.3.2 Swachhata App',
        'enables citizens to register sanitation related complaints',
      ),
      helpline: gl(
        'The guideline names the Swachhata helpline 1969 together with the Swachhata App as the complaint mechanism for toilet facilities. It appears in the checklist for aspirational public toilets, not in the household toilet section.',
        'Annexure 9, features of aspirational toilets',
        'Swachhata App, Swachhata helpline 1969',
      ),
      pgPortal: page(
        'The SBM-Urban home page lists a "Public Grievances Portal" link under Other Links. It was not opened here.',
        HOME, 'The page prints no date.', 'Other Links list',
        'Public Grievances Portal',
      ),
    },
    steps: [],
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from PIB releases, the guideline and the SBM-Urban home page.' }],
  },
];

/** Notes that are research findings, not source facts. They carry no quote and are labelled as such. */
export const RESEARCH_NOTES = Object.freeze([
  {
    id: 'mission-period-unconfirmed',
    kind: 'research_note',
    text: 'The Cabinet approved SBM-U 2.0 until 2025-26. A search summary mentioned an extension to March 2027, but the MoHUA scheme page that would carry it could not be read, so no end date later than 2025-26 is stated. PIB reports of May and June 2026 show the mission still under review.',
    basis: 'PIB pages and the guideline read on 2026-12-07; the MoHUA page returned no readable text.',
  },
  {
    id: 'no-beneficiary-contribution-stated',
    kind: 'research_note',
    text: 'The guideline assumes a household toilet costs 30,000 and gives central and State shares of at most 12,000 together. It does not say how much a household pays. No contribution is stated here.',
    basis: 'Section 4.5.1 of the guideline.',
  },
  {
    id: 'no-minimum-space-or-document-list',
    kind: 'research_note',
    text: 'The guideline sets no minimum plot size and no document list for a household. Aadhaar seeding is done by the ULB. ULB or state orders may add requirements, which were not read.',
    basis: 'Contributor read of Sections 5.1.1 to 5.1.6 on 2026-12-07.',
  },
]);

/** Sources the issue asked about that could not be read or found, so nothing is stated about them. */
export const NOT_READ = Object.freeze([
  'The MoHUA scheme page for Swachh Bharat Mission (it renders in the browser and returned no text) and any order extending SBM-U 2.0 beyond 2025-26.',
  'The household toilet (IHHL) page on swachhbharaturban.gov.in: the connection failed on 2026-12-07.',
  'The UMANG and mSBM app screens and forms, and any ULB or State order: no state-wise or ULB-wise rule is stated.',
  'The pgportal.gov.in grievance portal: only its listing on the SBM-Urban home page was read.',
  'The beneficiary contribution amount and any required documents beyond those in the guideline: not found.',
]);

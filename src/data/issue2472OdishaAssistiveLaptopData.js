/**
 * @file issue2472OdishaAssistiveLaptopData.js
 * @description Source-grounded records that separate the Odisha benefits students with disabilities often confuse (#2472): the
 * laptop for visually impaired students (record `odisha-ssepd-free-laptop-visually-impaired` of #2477, read by import), the
 * Banishree scholarship for students with disabilities (notification No. 9819 of 29 September 2026), the aids-and-appliances and
 * smart-appliance support, the scholarship for CHILDREN of persons with disabilities, and the merit incentive, all under the
 * Bhima Bhoi Bhinnakshyama Samarthya Abhiyan (BBSA) guidelines revised as on 1 April 2018.
 *
 * Fact shape: { value, quote, quoteBasis, locator, sourceUrl, publishedOn, dateBasis, lastVerifiedOn }.
 * `quoteBasis: 'machine_checked_text'`: the quote was matched by script against the text layer of the fetched file on 2026-12-07.
 * `quoteBasis: 'visual_read_scanned_pdf'`: the file is a scanned image, so the page was rendered and read by eye (not machine-matched).
 * `publishedOn: null` means no date is printed; `dateBasis` then says what the source prints. All records are `pending_review`.
 * Only what the sources state is recorded; amounts are copied from the printed tables and nothing is inferred.
 */

export const LAST_VERIFIED = '2026-12-07';

const BANISHREE_PDF = 'https://ssepd.odisha.gov.in/sites/default/files/2026-12/9819%20-%209824_4.pdf';
const BANISHREE_PAGE = 'https://ssepd.odisha.gov.in/index.php/en/schemes-programmes/schemes/banishree-scholarship-1';
const BBSA_PDF = 'https://ssepd.odisha.gov.in/sites/default/files/2026-03/GUIDELINES%20ON%20BHIMA%20BHOI%20BHINNAKSHYAMA%20SAMARTHYA%20ABHIYAN%20%28BBSA%29.pdf';
const STATE_PORTAL = 'https://scholarship.odisha.gov.in/';

const TEXT = 'machine_checked_text';
const VISUAL = 'visual_read_scanned_pdf';

const BAN_BASIS = 'The notification prints No. 9819/SSEPD and a handwritten date of 29.09.2026 (legible), repeated in the signature block.';
const BBSA_BASIS = 'The cover prints "Revised as on 01.04.2018". No other date is printed.';
const PAGE_BASIS = 'The page prints no date.';

const fact = (value, quote, quoteBasis, locator, sourceUrl, publishedOn, dateBasis) => ({
  value, quote, quoteBasis, locator, sourceUrl, publishedOn, dateBasis, lastVerifiedOn: LAST_VERIFIED,
});
const withItems = (f, items) => ({ ...f, items });
const noWindow = { opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, applyUrl: null };

export const ODISHA_ASSISTIVE_RECORDS = [
  {
    id: 'odisha-banishree-scholarship-2026',
    name: 'Odisha: Banishree scholarship for students with disabilities (notification of 29 September 2026)',
    kind: 'scholarship',
    benefitForm: 'dbt-cash',
    administeringBody: 'Social Security and Empowerment of Persons with Disabilities (SSEPD) Department, Government of Odisha; District Social Security Officer (DSSO) sanctions',
    sourceUrl: BANISHREE_PDF,
    publishedOn: '2026-09-29',
    publishedBasis: BAN_BASIS,
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: {
      route: 'online_state_scholarship_portal_directly_or_via_institution',
      recurringWindow: { opensMonthDay: '08-01', closesMonthDay: '11-30', basisField: 'window' },
      note: 'The notification fixes a yearly window of 1 August to 30 November. It is a standing rule, not a dated notice for a given year, so the engine never shows it as open; it shows where the date falls relative to the rule.',
      ...noWindow,
    },
    facts: {
      supersedes: fact(
        'The notification supersedes the Government Resolution dated 24.12.2025. Older descriptions of Banishree based on that resolution may be out of date.',
        'This notification shall supersede Government Resolution dated 24.12.2025.',
        VISUAL, 'Notification, page 1, third paragraph', BANISHREE_PDF, '2026-09-29', BAN_BASIS,
      ),
      coverage: fact(
        'Students across 21 types of disabilities defined under the RPwD Act, 2016, with benchmark disability of 40% or more, are covered.',
        'Students across 21 types of disabilities defined under the RPwD Act, 2016',
        VISUAL, 'Notification, page 1, second paragraph', BANISHREE_PDF, '2026-09-29', BAN_BASIS,
      ),
      overAndAbove: fact(
        'The benefit is admissible over and above other scholarships or stipends, from the State or the Centre. Unlike the BBSA scholarship for children of persons with disabilities, availing another scholarship does not bar it.',
        'The beneficiaries may apply for the Banishree Scholarship, even if they are',
        VISUAL, 'Notification, clause 6, page 2', BANISHREE_PDF, '2026-09-29', BAN_BASIS,
      ),
      levels: withItems(fact(
        'The scheme applies to students enrolled in primary (I to V), middle and high school (VI to X), colleges and universities, special schools registered under the RPwD Act, distance education through recognised bodies, and technical, vocational or professional education.',
        'Enrolled for studies in special schools registered under the RPwD Act, 2016.',
        VISUAL, 'Notification, clause 4, page 2', BANISHREE_PDF, '2026-09-29', BAN_BASIS,
      ), ['Primary (Std. I to V)', 'Middle and high school (Std. VI to X)', 'Colleges and universities', 'Special schools', 'Distance education', 'Technical, vocational or professional education']),
      eligibility: withItems(fact(
        'The applicant must be a bona fide resident of Odisha, a regular student certified by the institution, hold a valid UDID card with benchmark disability of 40% or above, and neither parent may be an income tax payee. No family income figure is stated.',
        'Either of the parents of the applicant shall not be an income tax payee.',
        VISUAL, 'Notification, clause 5(i) to 5(iv), page 2', BANISHREE_PDF, '2026-09-29', BAN_BASIS,
      ), ['Bona fide resident of Odisha', 'Regular student of an institution in clause 4', 'Valid UDID card with benchmark disability of 40% or above', 'Neither parent an income tax payee']),
      rates: fact(
        'Monthly rates inside the State: Rs 400 (primary), Rs 500 (class VI to X), Rs 600 (class XI and XII), Rs 600 (college or graduation), Rs 700 (post-graduate), Rs 700 (technical and vocational training). Outside the State: Rs 700 for UG or above by distance learning, and Rs 700 for a normal or technical course outside Odisha by a student domiciled in Odisha.',
        'Higher Secondary Schools (Std. XI & XII)',
        VISUAL, 'Notification, clause 7(a) rate tables, page 3', BANISHREE_PDF, '2026-09-29', BAN_BASIS,
      ),
      paidMonths: fact(
        'The scholarship is payable for 10 months in an academic year, through Direct Benefit Transfer into the student\'s Aadhaar-seeded bank account, with an SMS to the student.',
        'The scholarship will be payable for 10 months in an academic year.',
        VISUAL, 'Notification, clause "Sanction Process", page 5', BANISHREE_PDF, '2026-09-29', BAN_BASIS,
      ),
      readerAllowance: fact(
        'For visually impaired students a reader\'s allowance of Rs 200 per month (primary), Rs 300 (middle and high school) and Rs 400 (higher studies) is paid if the Head of the Institution certifies the student continuously employed a reader.',
        'Reader\'s Allowance shall be paid at Rs.200 per month for Primary classes',
        VISUAL, 'Notification, clause 7(b), page 3', BANISHREE_PDF, '2026-09-29', BAN_BASIS,
      ),
      transportAllowance: fact(
        'A student with a locomotor disability of 75% or above needing special transport arrangements may be sanctioned an additional Rs 200 per month.',
        'an additional monthly allowance of Rs.200 per month may be sanctioned for transport.',
        VISUAL, 'Notification, clause 7, page 4', BANISHREE_PDF, '2026-09-29', BAN_BASIS,
      ),
      howToApply: fact(
        'Apply online through the State Scholarship Portal directly or through the Head of the school, college or institution. This is a scholarship; it does not give a laptop or a device.',
        'Students desiring to avail scholarship can apply online through the State Scholarship Portal',
        VISUAL, 'Notification, "Application Process", page 4', BANISHREE_PDF, '2026-09-29', BAN_BASIS,
      ),
      documents: withItems(fact(
        'Four documents are named: a valid UDID certificate of the student, an Aadhaar number, an academic certificate and a bank passbook. These are entered only on the official portal; Civic Help Setu never collects them.',
        'A valid UDID certificate of the student.',
        VISUAL, 'Notification, "Document requirements", page 4', BANISHREE_PDF, '2026-09-29', BAN_BASIS,
      ), ['Valid UDID certificate of the student', 'Aadhaar number', 'Academic certificate', 'Bank passbook']),
      window: fact(
        'The application window shall open on 1 August and close on 30 November every year. This is a standing rule printed in the notification, not a notice for a particular year.',
        'The application window for Banishree Scholarship shall open on 1st August and close on 30th November, every year.',
        VISUAL, 'Notification, "Application Timeline", page 4', BANISHREE_PDF, '2026-09-29', BAN_BASIS,
      ),
      verification: fact(
        'Stage 1: the Head of Institution verifies enrolment and attendance (minimum 75% for continuing eligibility) and the documents uploaded. Stage 2: the District Social Security Officer is the sanctioning authority and approves or rejects.',
        'The District Social Security Officer at the district level shall be the sanctioning authority.',
        VISUAL, 'Notification, "Verification Process", Stages 1 and 2, page 4', BANISHREE_PDF, '2026-09-29', BAN_BASIS,
      ),
      escalation: fact(
        'An application not acted on at the institution for more than 45 days is auto-escalated to the DSSO, who must sanction within 45 days; a penalty of Rs 500 per application per day applies to the DSSO beyond that.',
        'for more than 45 days from the date of submission of the application',
        VISUAL, 'Notification, "Stage-3: Auto-Escalation and Penal Provision", page 5', BANISHREE_PDF, '2026-09-29', BAN_BASIS,
      ),
      grievance: fact(
        'In a dispute about selection, recommendation, sanction or rejection, a complaint can be filed before the concerned Collector and District Magistrate, whose decision is final.',
        'a complaint can be filed before the concerned Collector and District Magistrate',
        VISUAL, 'Notification, clause 8 (General), ii, page 5', BANISHREE_PDF, '2026-09-29', BAN_BASIS,
      ),
      departmentPage: fact(
        'The department\'s Banishree page offers only the notification file for download; it has no registration link, notice or date of its own.',
        '9819 - 9824_4.pdf',
        TEXT, 'Scheme page, download list', BANISHREE_PAGE, null, PAGE_BASIS,
      ),
    },
    notRead: ['the State Scholarship Portal pages (script-rendered, no readable scheme text)', 'whether the portal shows Banishree open on a given date', 'income-tax-payee proof required'],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the scanned notification, read page by page.' }],
  },
  {
    id: 'odisha-bbsa-aids-appliances',
    name: 'Odisha BBSA: supply and fitting of aids and appliances, and smart appliances, for persons with disabilities',
    kind: 'assistive_device_support',
    benefitForm: 'in-kind-asset',
    administeringBody: 'SSEPD Department through the District Collector, the Block Development Officer and the DSSO; fabrication by SIDR and District Disability Rehabilitation Centres',
    sourceUrl: BBSA_PDF,
    publishedOn: '2018-04-01',
    publishedBasis: BBSA_BASIS,
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: {
      route: 'camp_based_collector_mediated',
      note: 'Aids are enlisted in a first camp (Samarthya Sibir) and given in a second camp. No camp dates are printed, so no window is shown.',
      ...noWindow,
    },
    facts: {
      status: fact(
        'The guideline on the department site is the version "Revised as on 01.04.2018". It is more than eight years old and no newer BBSA guideline was found on the department pages read.',
        'Revised as on 01.04.2018',
        TEXT, 'Cover page', BBSA_PDF, '2018-04-01', BBSA_BASIS,
      ),
      whoMayGet: fact(
        'A person with disability, irrespective of age and category of disability, may avail the services provided he or she has not availed the same previously.',
        'irrespective of age and category of disability may avail all',
        TEXT, 'Samarthya Sibir Abhiyan, section C "Eligibility"', BBSA_PDF, '2018-04-01', BBSA_BASIS,
      ),
      twoCamps: fact(
        'Camps run in two phases: identification and certificates in the first camp, and the assistive devices, as assessed in the first camp, in the second.',
        'in the second camp the assistive devices will be provided',
        TEXT, 'Samarthya Sibir Abhiyan, section B "Location & Timeline"', BBSA_PDF, '2018-04-01', BBSA_BASIS,
      ),
      enlist: fact(
        'Those who need aids are enlisted in the first camp along with the devices required.',
        'should be enlisted during the',
        TEXT, 'Supply & Fitting of Aids & Appliances, first paragraph', BBSA_PDF, '2018-04-01', BBSA_BASIS,
      ),
      costShareFree: fact(
        'Persons with disabilities whose family income is up to Rs 2,40,000 a year get aids and appliances free of cost.',
        'PwDs family income up to Rs. 2, 40,000/- per annum will be provided free of cost',
        TEXT, 'Supply & Fitting of Aids & Appliances, first paragraph', BBSA_PDF, '2018-04-01', BBSA_BASIS,
      ),
      costShareHalf: fact(
        'Those with income above Rs 2,40,000 a year get them at 50% of cost.',
        'PwDs having income above Rs. 2, 40,000/- per annum will be provided at 50% of cost.',
        TEXT, 'Supply & Fitting of Aids & Appliances, first paragraph', BBSA_PDF, '2018-04-01', BBSA_BASIS,
      ),
      incomeProof: fact(
        'Income proof is needed; people holding a BPL card, Food Security Card or Pension Book can produce that instead.',
        'PwDs should provide income proof for availing the benefit of aids & appliances.',
        TEXT, 'Supply & Fitting of Aids & Appliances, first paragraph', BBSA_PDF, '2018-04-01', BBSA_BASIS,
      ),
      ceiling: fact(
        'The listed aids are illustrative; other appliances prescribed by rehabilitation or medical professionals may be considered up to a ceiling of Rs 20,000 per appliance (the rupee sign prints as a stray character in the text).',
        'maximum ceiling of ` 20,000/- per appliance',
        TEXT, 'Supply & Fitting of Aids & Appliances, item 1', BBSA_PDF, '2018-04-01', BBSA_BASIS,
      ),
      visualAids: fact(
        'For visual disability the listed aids are a folding stick, long cane, Braille slate, abacus and digital voice recorder. No laptop or computer is on the list.',
        'Folding Stick, Long Cane, Braille Slate, Abacus, Digital Voice Recorder',
        TEXT, 'Supply & Fitting of Aids & Appliances, item 1(iii)', BBSA_PDF, '2018-04-01', BBSA_BASIS,
      ),
      laptopNotAnAid: fact(
        'The word laptop appears in the guideline only for the registration counters at camps. Laptops for visually impaired students come from a separate provision, the "Special Appliances" laptop guideline (#2471, #2477), not from this aids list.',
        'registration counters will be opened with at least two laptops',
        TEXT, 'Samarthya Sibir Abhiyan, organisation of camps, item 6', BBSA_PDF, '2018-04-01', BBSA_BASIS,
      ),
      procurement: fact(
        'Other than appliances fabricated for the person, the Collector buys aids of quality standard (ISI mark or equivalent) from SSEPD-empanelled suppliers, ALIMCO centres, companies with a government rate contract, or by open tender.',
        'the Collector concerned will procure aids and',
        TEXT, 'Supply & Fitting of Aids & Appliances, item 4', BBSA_PDF, '2018-04-01', BBSA_BASIS,
      ),
      smartAppliances: fact(
        'Smart appliances such as myoelectrical hands, modern prosthesis, motorised tricycles and wheelchairs, and laser canes, and complicated surgeries, are considered on an application recommended by the Collector to SSEPD. No amount or cap is stated.',
        'fabrication and fitment of smart appliances including myoelectrical hands',
        TEXT, 'Support for Complicated Surgeries & Smart Appliances', BBSA_PDF, '2018-04-01', BBSA_BASIS,
      ),
      smartRoute: fact(
        'The route for smart appliances is a recommendation by the Collector to the SSEPD Department, which considers such cases every year.',
        'may be duly recommended to SSEPD',
        TEXT, 'Support for Complicated Surgeries & Smart Appliances, second paragraph', BBSA_PDF, '2018-04-01', BBSA_BASIS,
      ),
    },
    notRead: ['the annexure forms (scanned)', 'camp dates for any district', 'the empanelled supplier list', 'free coaching and other BBSA components'],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the BBSA guideline text.' }],
  },
  {
    id: 'odisha-bbsa-education-supports',
    name: 'Odisha BBSA: scholarship for CHILDREN of persons with disabilities, and merit incentive for students with disabilities',
    kind: 'scholarship',
    benefitForm: 'reimbursement',
    administeringBody: 'SSEPD Department; the Head of Institution recommends; the DSSO sanctions with the Collector',
    sourceUrl: BBSA_PDF,
    publishedOn: '2018-04-01',
    publishedBasis: BBSA_BASIS,
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: {
      route: 'institution_mediated',
      note: 'The student applies through the head of the institution to the DSSO. The text says the Department may also invite online applications, but no such notice was found.',
      ...noWindow,
    },
    facts: {
      forWhom: fact(
        'This scholarship is for the CHILDREN of persons with disabilities whose annual family income is below Rs 2,40,000 and who study after class 10. It is not the scholarship for a student who has a disability; that is Banishree.',
        'pursuing higher education after class 10th standard shall be assisted with',
        TEXT, 'Scholarship for Children of PwDs Pursuing Higher Education, introduction', BBSA_PDF, '2018-04-01', BBSA_BASIS,
      ),
      amount: fact(
        'It reimburses admission, tuition and examination fees, hostel charges and books and learning materials, up to Rs 50,000 a year.',
        'subject to maximum of Rs. 50,000/- annually.',
        TEXT, 'Scholarship for Children of PwDs, item a(2)', BBSA_PDF, '2018-04-01', BBSA_BASIS,
      ),
      exclusion: fact(
        'A student who gets a scholarship from the Central or State Government under any other scheme is not considered.',
        'The students availing scholarship from either the Central or State Government under any other scheme shall not be considered.',
        TEXT, 'Scholarship for Children of PwDs, item a(2)', BBSA_PDF, '2018-04-01', BBSA_BASIS,
      ),
      route: fact(
        'The student applies on the prescribed form (Annexure C) through the head of the institution immediately after admission; the head verifies and recommends to the DSSO.',
        'through the head of concerned institution immediately after taking',
        TEXT, 'Scholarship for Children of PwDs, section c(1)', BBSA_PDF, '2018-04-01', BBSA_BASIS,
      ),
      onlinePossible: fact(
        'The text says the Department may also invite online applications through its website. No such invitation was found on the department pages read.',
        'The SSEPD Department may also invite online applications through online portal',
        TEXT, 'Scholarship for Children of PwDs, section c(12)', BBSA_PDF, '2018-04-01', BBSA_BASIS,
      ),
      meritIncentive: fact(
        'Meritorious students with disabilities who could not get a scholarship under other schemes may apply to the SSEPD Department; each case is decided on a case-to-case basis. No amount, criteria or form is stated.',
        'will be decided on case to case basis.',
        TEXT, 'Special Incentive to Meritorious Students', BBSA_PDF, '2018-04-01', BBSA_BASIS,
      ),
    },
    notRead: ['the Annexure C form (scanned)', 'whether the online invitation was ever issued'],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the BBSA guideline text.' }],
  },
];

/** The monthly rates printed in the Banishree notification, as numbers. Used only when the `rates` and `readerAllowance` facts are shown. */
export const BANISHREE_RATES = Object.freeze({
  factField: 'rates',
  inState: Object.freeze({ primary: 400, middle_high: 500, higher_secondary: 600, graduation: 600, postgraduate: 700, technical_vocational: 700 }),
  outOfState: Object.freeze({ distance_ug_or_above: 700, domiciled_in_odisha_studying_outside: 700 }),
  readerAllowance: Object.freeze({ factField: 'readerAllowance', primary: 200, middle_high: 300, higher: 400 }),
  transportAllowance: Object.freeze({ factField: 'transportAllowance', perMonth: 200 }),
  paidMonths: 10,
});

/** The cost-share rule printed in the BBSA guideline. */
export const AIDS_COST_RULE = Object.freeze({
  freeFactField: 'costShareFree',
  halfFactField: 'costShareHalf',
  incomeThresholdRs: 240000,
  ceilingPerApplianceRs: 20000,
});

export const CORE_LAPTOP_RECORD_ID = 'odisha-ssepd-free-laptop-visually-impaired';

/**
 * The benefits students with disabilities in Odisha ask about, separated. `forWhom` is the key difference. Each entry names the
 * record and fact fields that back it; the engine shows only what those verified facts say.
 */
export const BENEFIT_CATEGORIES = Object.freeze([
  {
    id: 'laptop-visually-impaired', label: 'Free laptop (visually impaired UG/PG students)', needs: ['laptop'],
    recordId: CORE_LAPTOP_RECORD_ID, source: 'core',
    forWhom: 'Visually impaired students in a professional, UG or PG course after +2.', benefitForm: 'in-kind-asset',
    whoFact: 'eligibility', routeFact: 'howToApply', documentsFact: 'documents',
    notFor: 'Students with other disabilities: no laptop provision for them was found in the Odisha sources read.',
  },
  {
    id: 'aids-appliances', label: 'Aids and appliances (mobility, hearing, visual, learning kits)', needs: ['assistive_device'],
    recordId: 'odisha-bbsa-aids-appliances', source: 'own',
    forWhom: 'Any person with disability, any age, who has not availed the same before.', benefitForm: 'in-kind-asset',
    whoFact: 'whoMayGet', routeFact: 'twoCamps', documentsFact: 'incomeProof',
    notFor: 'Not a laptop: the aids list has no laptop or computer.',
  },
  {
    id: 'smart-appliances', label: 'Smart appliances and complicated surgeries', needs: ['assistive_device'],
    recordId: 'odisha-bbsa-aids-appliances', source: 'own',
    forWhom: 'Persons with disabilities needing myoelectrical hands, advanced prosthesis, motorised tricycles or wheelchairs, laser canes or cochlear-type surgeries.', benefitForm: 'in-kind-asset',
    whoFact: 'smartAppliances', routeFact: 'smartRoute', documentsFact: null,
    notFor: 'No amount or cap is stated; each case is considered by the Department.',
  },
  {
    id: 'banishree-scholarship', label: 'Banishree scholarship (students with disabilities)', needs: ['scholarship'],
    recordId: 'odisha-banishree-scholarship-2026', source: 'own',
    forWhom: 'Students with UDID-card disability of 40% or above, in school, college or technical education.', benefitForm: 'dbt-cash',
    whoFact: 'eligibility', routeFact: 'howToApply', documentsFact: 'documents',
    notFor: 'A scholarship: money for studying, not a device.',
  },
  {
    id: 'children-of-pwd-scholarship', label: 'Scholarship for children of persons with disabilities', needs: ['scholarship', 'parent_has_disability'],
    recordId: 'odisha-bbsa-education-supports', source: 'own',
    forWhom: 'Children of persons with disabilities (family income below Rs 2,40,000) studying after class 10.', benefitForm: 'reimbursement',
    whoFact: 'forWhom', routeFact: 'route', documentsFact: null,
    notFor: 'Not for a student who has a disability, unless the parent also has one; that student should look at Banishree.',
  },
  {
    id: 'merit-incentive', label: 'Special incentive for meritorious students with disabilities', needs: ['scholarship'],
    recordId: 'odisha-bbsa-education-supports', source: 'own',
    forWhom: 'Meritorious students with disabilities who could not get a scholarship elsewhere.', benefitForm: 'case-by-case',
    whoFact: 'meritIncentive', routeFact: 'meritIncentive', documentsFact: null,
    notFor: 'No criteria, amount or form is stated; decided case by case.',
  },
]);

export const OFFICIAL_LINKS = Object.freeze([
  { url: BANISHREE_PAGE, purpose: 'Official department Banishree page (discovery and the notification download). Not an application.', httpStatusOn20261207: 200 },
  { url: BANISHREE_PDF, purpose: 'Official Banishree notification, 29 September 2026 (scanned).', httpStatusOn20261207: 200 },
  { url: STATE_PORTAL, purpose: 'Odisha State Scholarship Portal, where the notification says to apply for Banishree. The page is script-rendered; its scheme list was not readable here and no login was tried.', httpStatusOn20261207: 200 },
  { url: BBSA_PDF, purpose: 'Official BBSA guideline (aids and appliances, scholarship for children of persons with disabilities), revised as on 1 April 2018.', httpStatusOn20261207: 200 },
  { url: 'https://ssepd.odisha.gov.in/index.php/en/schemes-programme/ssedp-schemes', purpose: 'Official department scheme list (discovery link named in the issue).', httpStatusOn20261207: 200 },
]);

export const FETCH_EVIDENCE = Object.freeze([
  { url: BANISHREE_PDF, bytes: 1276012, sha256: '5a981625d98d40ae085205c083b6db2735d51d5c77bd98deb919ad5d0a7398a8', checked: 'scanned image, no text layer; 6 pages rendered and read by eye' },
  { url: BBSA_PDF, bytes: 693940, sha256: '17a322d1af03efd33add6192cc4e4efc9b34e96befbb67139e917f27da7865c8', checked: 'text layer, quotes machine-matched' },
  { url: BANISHREE_PAGE, bytes: 36320, sha256: '4b099759fa042d7bf8584f2eced8a23dd5184aaddde7403128d0a28378177b9f', checked: 'text' },
]);

export const COVERAGE_GAPS = Object.freeze([
  'The State Scholarship Portal is script-rendered and its scheme pages were not readable, so no live window, form field or status page for Banishree was seen.',
  'The Banishree window (1 August to 30 November) is a standing rule; no dated notice for a specific year was found, so no year is shown as open.',
  'The BBSA guideline is dated "as on 01.04.2018"; whether its income threshold of Rs 2,40,000 and Rs 20,000 ceiling are still current is not confirmed by any newer source.',
  'No camp dates, empanelled suppliers or per-district details for aids and appliances were published on the department pages read.',
  'No official Odisha source read provides a laptop or tablet for students with disabilities other than visual impairment.',
  'The Annexure forms of the BBSA guideline are scanned images and were not read.',
  'No status-tracking page was found for aids and appliances; for Banishree only the State Scholarship Portal is named.',
]);

export const SAFETY_WARNINGS = Object.freeze([
  'Aids, appliances and laptops are given at official camps and through the Collector\'s office; no source read asks for a fee or an agent. Do not pay anyone to "enlist" you or speed up a device or scholarship.',
  'Banishree is applied for only on the official State Scholarship Portal or through your school or college. Civic Help Setu never collects Aadhaar numbers, OTPs, bank details, UDID cards or document scans.',
  'A scholarship is money for study and is not a laptop. Be careful of messages promising a free laptop, tablet or device in return for a scholarship form.',
  'This is information, not an approval. Meeting the conditions does not guarantee a benefit.',
]);

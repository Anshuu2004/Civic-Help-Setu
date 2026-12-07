/**
 * @file issue2477DisabilityDeviceData.js
 * @description Versioned, source-grounded records for laptop, accessible-phone and assistive-device benefits for students with
 * disabilities (#2477). Records use the field-level shape of the asset-benefit directory (#2439):
 * { value, quote, locator, sourceUrl, publishedOn, publishedNote, lastVerifiedOn }.
 *
 * - `quote` is a short verbatim fragment (25 words or fewer) of the fetched official text. Each quote was machine-checked against
 *   the text extracted from the fetched file on 2026-12-07 (see `FETCH_EVIDENCE` for the bytes and SHA-256 that were checked).
 * - `publishedOn: null` means the source prints no publication date; `publishedNote` says what it does print. Nothing is guessed.
 * - Records are `pending_review`, so no application route can be shown as open until a maintainer approves them.
 * - Only what the official text states is recorded. A laptop price, a tablet scheme or a deadline that no official text gave is
 *   absent (see `COVERAGE_GAPS`), never filled in from memory or from non-official sites.
 */

export const LAST_VERIFIED = '2026-12-07';

const fact = (value, quote, locator, sourceUrl, publishedOn = null, publishedNote = null) => ({
  value, quote, locator, sourceUrl, publishedOn, publishedNote, lastVerifiedOn: LAST_VERIFIED,
});

const TOP_PAGE = 'https://depwd.gov.in/?p=20972';
const TOP_OM_2025 = 'https://cdnbbsr.s3waas.gov.in/s3e58aea67b01fa747687f038dfde066f6/uploads/2025/09/202509111852335844.pdf';
const NSP = 'https://scholarships.gov.in/';
const ADIP_PDF = 'https://adip.depwd.gov.in/files/ADIP_English.pdf';
const OD_PDF = 'https://ssepd.odisha.gov.in/sites/default/files/2024-04/GUIDELINE%20ON%20FREE%20LAPTOP.pdf';
const OD_LIST = 'https://ssepd.odisha.gov.in/index.php/en/schemes-programme/ssedp-schemes';
const PY_GAZETTE = 'https://styandptg.py.gov.in/2023/JUNE/EXTRAORDINARYPART-II/1/50-PART-II%20dated%2016-06-2023.pdf';
const AP_PAGE = 'https://apdascac.ap.gov.in/Schemes/laptops';
const AP_FORM = 'https://apdascac.ap.gov.in/Forms/laptops';
const AP_STATUS = 'https://apdascac.ap.gov.in/application-status';

/** Adds the plain list of documents a source names, so a checklist never has to be parsed out of prose. */
const withItems = (f, items) => ({ ...f, items });

const route = (extra) => ({ cycle: null, opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, applyUrl: null, ...extra });

export const DEVICE_BENEFIT_RECORDS = [
  {
    id: 'depwd-top-class-laptop-aids',
    name: 'Top Class scholarship for students with disabilities: one-time computer/laptop and assistive-device grants (DEPwD)',
    kind: 'scheme',
    assetTypes: ['laptop', 'assistive-device'],
    implementingBody: 'Department of Empowerment of Persons with Disabilities (Divyangjan), Ministry of Social Justice and Empowerment; applications on the National Scholarship Portal',
    coverage: { scope: 'national', states: [] },
    benefitForm: 'dbt-cash',
    student: { levels: ['graduate', 'postgraduate', 'diploma'], basisField: 'mandatoryEligibility' },
    disability: { kinds: ['any'], basisField: 'mandatoryEligibility' },
    financialYear: null,
    sourceUrl: TOP_OM_2025,
    publishedOn: '2025-09-04',
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: route({
      mode: 'not_described',
      applyUrl: NSP,
      note: 'The department page says to apply online on the National Scholarship Portal. The NSP home page read on 2026-12-07 shows the portal open for academic year 2026-27 but printed closing dates only for other schemes, none for this one, so the status of this scheme\'s window is not announced here.',
    }),
    links: [
      { url: TOP_PAGE, role: 'official scheme page (DEPwD)', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200. The page prints no scheme publication date; the site footer prints "Last Updated: 10.11.2026", which is a site-wide footer.' },
      { url: TOP_OM_2025, role: 'official office memorandum, 4 September 2025', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200, 7-page PDF.' },
      { url: NSP, role: 'official application portal (NSP)', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200. The portal is where the department page sends students; a login is needed to apply, which was not tried.' },
    ],
    facts: {
      laptopGrant: fact(
        'From the revision dated 4 September 2025: a fixed amount of Rs 45,000 (the memorandum says no document is required) as a one-time grant in the first year of the course, under the Top Class scholarship. The earlier text paid the same Rs 45,000 against a bill or receipt for the laptop or computer.',
        'A fixed amount of Rs. 45,000/- (no document is required) as a one time grant in the first year of the course.',
        'Office Memorandum dated 04.09.2025, Annexure-I, item 4 (para 6.2 ii), revised provision column, PDF page 3', TOP_OM_2025, '2025-09-04',
      ),
      earlierRule: fact(
        'The existing (older) provision shown beside the revision required the student to submit the bill or receipt as proof of purchase of the laptop or computer. The revision replaces this.',
        'bill/receipt as proof of purchase of the Laptop/Computer',
        'Office Memorandum dated 04.09.2025, Annexure-I, item 4 (para 6.2 ii), existing provision column, PDF page 3', TOP_OM_2025, '2025-09-04',
      ),
      aidsGrant: fact(
        'A fixed amount of Rs 30,000 as a one-time grant in the first year of the course for aids and assistive devices, subject to non-availing of the same through the ARJUN portal (the ADIP scheme portal). The memorandum marks the earlier note on the approved list of aids and the three-year ADIP condition as "Deleted".',
        'subject to non-availing of same through ARJUN portal',
        'Office Memorandum dated 04.09.2025, Annexure-I, item 4 (para 6.2 iii) and note marked Deleted, PDF page 3', TOP_OM_2025, '2025-09-04',
      ),
      pageSummary: fact(
        'The department page lists "Computer support up to Rs. 45,000" and aids and assistive devices up to Rs. 30,000 among additional benefits. It says "up to" where the memorandum says a fixed amount; read the memorandum wording as the rule and treat the page as a summary.',
        'Computer support up to Rs. 45,000.',
        'DEPwD page "Scholarship Top Class Fellowship", section "Additional benefits"', TOP_PAGE, null, 'The page prints no publication date. The site footer shows "Last Updated: 10.11.2026".',
      ),
      mandatoryEligibility: fact(
        'Indian nationals with benchmark disability of 40% or more, studying in notified institutes in graduate, post-graduate or diploma courses. The page lists a UDID card and an Aadhaar card as required, and says the student should not receive another scholarship or stipend.',
        'Students with benchmark disability of 40% or more.',
        'DEPwD page "Scholarship Top Class Fellowship", sections "Who can apply?" and "Must have"', TOP_PAGE, null, 'The page prints no publication date. The site footer shows "Last Updated: 10.11.2026".',
      ),
      incomeLimit: fact(
        'Family income up to Rs 8 lakh per year, as printed on the department page. The 2025 memorandum read for this record does not restate an income figure.',
        'Family income up to Rs. 8 lakh per year.',
        'DEPwD page "Scholarship Top Class Fellowship", section "Must have"', TOP_PAGE, null, 'The page prints no publication date. The site footer shows "Last Updated: 10.11.2026".',
      ),
      repeatBenefit: fact(
        'The student should not receive another scholarship or stipend. The page does not say how this applies to a state laptop scheme; do not assume that it is allowed or barred.',
        'Student should not receive another scholarship/stipend.',
        'DEPwD page "Scholarship Top Class Fellowship", section "Must have"', TOP_PAGE, null, 'The page prints no publication date. The site footer shows "Last Updated: 10.11.2026".',
      ),
      identityDocuments: withItems(fact(
        'The 2025 memorandum lists a Unique Disability Identity card (UDID) and an Aadhaar card as what applicants should have. Enter these only on the official National Scholarship Portal.',
        'Unique Disability Identity card (UDID).',
        'Office Memorandum dated 04.09.2025, Annexure-I, item 2 (para 2 ii), revised provision, PDF page 2', TOP_OM_2025, '2025-09-04',
      ), ['Unique Disability Identity card (UDID)', 'Aadhaar card']),
      howToApply: fact(
        'Apply online on the National Scholarship Portal and check that the institute is eligible before applying. The page says the scholarship is disbursed through DBT/PFMS.',
        'Check institute eligibility before applying.',
        'DEPwD page "Scholarship Top Class Fellowship", section "How to apply"', TOP_PAGE, null, 'The page prints no publication date. The site footer shows "Last Updated: 10.11.2026".',
      ),
      udidConsent: fact(
        'The NSP home page notice says disabled students must first log in to the UDID portal and give consent to share their UDID details, then submit the application on NSP; otherwise they cannot submit.',
        'All disabled students must first login in the UDID portal and provide consent to share their UDID details',
        'NSP home page, notice list', NSP, null, 'The notice prints no date. The page shows the portal open for academic year 2026-27 from 1 June 2026.',
      ),
    },
    journey: [
      { n: 1, field: 'mandatoryEligibility', text: 'Check that you have benchmark disability of 40% or more and study a graduate, post-graduate or diploma course at a notified institute.' },
      { n: 2, field: 'udidConsent', text: 'Log in to the official UDID portal and give consent to share your UDID details before applying on the National Scholarship Portal.' },
      { n: 3, field: 'howToApply', text: 'Apply only on the National Scholarship Portal. Check that your institute is eligible first.' },
      { n: 4, field: 'laptopGrant', text: 'The laptop or computer grant is described as a fixed one-time amount in the first year of the course. Ask your institute or the portal help desk how it is paid to you.' },
    ],
    notRead: ['the NSP closing date for this scheme', 'institute verification steps', 'status-tracking steps on NSP', 'grievance route for this scheme', 'the full scheme guidelines beyond the 2025 revision memorandum'],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the DEPwD scheme page, the 4 September 2025 memorandum and the NSP home page.' }],
  },
  {
    id: 'adip-laptop-accessible-phone-students',
    name: 'ADIP scheme text: laptop and accessible mobile phone for students with visual disability',
    kind: 'scheme',
    assetTypes: ['laptop', 'accessible-phone', 'braille-device'],
    implementingBody: 'Department of Empowerment of Persons with Disabilities (Divyangjan); devices supplied through Implementing Agencies',
    coverage: { scope: 'national', states: [] },
    benefitForm: 'in-kind-asset',
    student: { levels: ['class-10-and-above'], basisField: 'laptopProvision' },
    disability: { kinds: ['visual', 'deaf-blind'], basisField: 'laptopProvision' },
    financialYear: null,
    sourceUrl: ADIP_PDF,
    publishedOn: '2024-04-02',
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    schemePeriod: { endsOn: '2026-03-31', factField: 'schemePeriod' },
    application: route({
      mode: 'rolling',
      applyUrl: 'https://adip.depwd.gov.in/',
      note: 'The scheme text says devices go through Implementing Agencies. It states no dates. Its stated scheme period ended on 31 March 2026 and no later continuation notice was read, so intake is shown as unverified rather than ongoing.',
    }),
    links: [
      { url: ADIP_PDF, role: 'official scheme document (office memorandum of 2 April 2024)', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200, 18-page PDF on the ARJUN portal domain.' },
      { url: 'https://adip.depwd.gov.in/', role: 'official portal (ARJUN)', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200 as recorded for the asset-benefit directory (#2439); its forms were not read here.' },
    ],
    facts: {
      laptopProvision: fact(
        'Under the paragraph for persons with visual disability including deaf-blind and with other disabilities, the scheme text lists a laptop, a Braille note taker and a Brallier (spelled as printed) for school-going students with disability.',
        'Laptop, Braille Note Taker and Brallier to school going students',
        'ADIP scheme document applicable from 1 April 2024, para 8.02(a), printed page 7 of 15 (PDF page 10)', ADIP_PDF, '2024-04-02',
      ),
      laptopFrequency: fact(
        'The same sentence limits the laptop to students of class 10 and above, once in 10 years. It gives the accessible mobile phone to visually impaired students once in five years.',
        '(class 10th and above), once in 10 years',
        'ADIP scheme document, para 8.02(a), printed pages 7 to 8 (PDF pages 10 to 11)', ADIP_PDF, '2024-04-02',
      ),
      phoneProvision: fact(
        'An accessible mobile phone is listed for visually impaired students, once in five years.',
        'Accessible Mobile Phone to visually impaired students once in five years',
        'ADIP scheme document, para 8.02(a), printed page 7 of 15 (PDF page 10)', ADIP_PDF, '2024-04-02',
      ),
      amount: fact(
        'Para 8.02(a) states no rupee amount or specification for a laptop. It says the extent of financial support follows para 7.0. No laptop price was found in the text read, so none is given here.',
        'the extent of financial support under the Scheme would be in accordance with the provisions contained in para-7.0',
        'ADIP scheme document, para 8.02(a), printed page 8 (PDF page 11)', ADIP_PDF, '2024-04-02',
      ),
      mandatoryEligibility: fact(
        'A UDID card, or UDID enrolment number, with a disability certificate showing at least 40% disability. The same paragraph also asks for an Aadhaar number or enrolment ID.',
        'Holding a UDID card issued by the Ministry or enrollment number of UDID card alongwith Disability Certificate with atleast 40% disability',
        'ADIP scheme document, para 6.0 (ii), printed page 3 (PDF page 6)', ADIP_PDF, '2024-04-02',
      ),
      incomeLimit: fact(
        'Monthly income from all sources not exceeding Rs 30,000 (and, for dependents, the parents\' or guardians\' income not exceeding the same). The ADIP department page read for #2439 describes a 100% and a 50% subsidy band within this ceiling.',
        'Having monthly income from all sources not exceeding Rs.30,000/-',
        'ADIP scheme document, para 6.0 (iv), printed page 4 (PDF page 7)', ADIP_PDF, '2024-04-02',
      ),
      repeatBenefit: fact(
        'The beneficiary must not have received assistance for the same purpose from any source in the last 3 years (one year for children below 12). The text sets this alongside the longer once-in-10-years rule for a laptop.',
        'Not having received assistance during the last 3 years for the same purpose from any source.',
        'ADIP scheme document, para 6.0 (vi), printed page 4 (PDF page 7)', ADIP_PDF, '2024-04-02',
      ),
      schemePeriod: fact(
        'The memorandum places the revised scheme within the 15th Finance Commission period, which it gives as ending on 31 March 2026. That date has passed. No later continuation notice was read, so whether laptops are still given under this text is unverified.',
        'during the period of 15th Finance Commission i.e. from 01.04.2022 to 31.03.2026',
        'Office Memorandum dated 02.04.2024, subject line, PDF page 1', ADIP_PDF, '2024-04-02',
      ),
    },
    journey: [
      { n: 1, field: 'mandatoryEligibility', text: 'Check that you hold, or can get, a UDID card or UDID enrolment number with at least 40% disability.' },
      { n: 2, field: 'laptopProvision', text: 'The scheme text lists a laptop for school-going students with visual disability from class 10, once in 10 years. Ask the nearest Implementing Agency whether devices are being given now.' },
      { n: 3, field: 'schemePeriod', text: 'The text\'s stated scheme period ended on 31 March 2026. Ask the agency or the department for the current position before relying on it.' },
    ],
    notRead: ['laptop specification or price', 'whether the scheme continued after 31 March 2026', 'the list of Implementing Agencies near you', 'the status-tracking and grievance route for ADIP', 'the comprehensive list of aids (a separate 99-page notice)'],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the ADIP scheme document (office memorandum of 2 April 2024).' }],
  },
  {
    id: 'odisha-ssepd-free-laptop-visually-impaired',
    name: 'Odisha: free laptop for visually impaired students in degree and post-graduate courses (SSEPD special appliances)',
    kind: 'scheme',
    assetTypes: ['laptop'],
    implementingBody: 'Social Security and Empowerment of Persons with Disabilities (SSEPD) Department, Government of Odisha, through the District Collector',
    coverage: { scope: 'state', states: ['Odisha'] },
    benefitForm: 'in-kind-asset',
    student: { levels: ['graduate', 'postgraduate'], basisField: 'eligibility' },
    disability: { kinds: ['visual'], basisField: 'eligibility' },
    financialYear: null,
    sourceUrl: OD_PDF,
    publishedOn: null,
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: route({
      mode: 'institution_mediated',
      note: 'The applicant applies to the Collector; the Collector sends proposals to the Director, SSEPD by 31 July each year. No academic year or date for the applicant was read, so nothing here is shown as open.',
    }),
    links: [
      { url: OD_PDF, role: 'official guideline PDF', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200, 7-page PDF; only page 7 holds text, the other pages are images that were not read.' },
      { url: OD_LIST, role: 'official department scheme list', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200.' },
    ],
    facts: {
      benefit: fact(
        'A branded laptop procured by the Director, SSEPD, with JAWS screen-reader software installed, distributed in camps. The text states no price, specification or amount.',
        'The JAWS Software for visually impaired students will be installed in the laptops.',
        'Guideline "Guidelines for supply free Laptops to Visually Impaired Students pursuing Under Graduate and Post Graduate Courses", PDF page 7', OD_PDF, null, 'The text prints no date. The file sits under a "2024-04" folder in its address, which is not a printed publication date.',
      ),
      eligibility: fact(
        'The applicant must be a resident of Odisha with a disability certificate of 40% or more, and be in the first year or above of a professional course after +2, or an under-graduate or post-graduate course (including M.Phil, PhD, law, management, medicine and other technical courses).',
        'The applicant must have Disability Certificate with 40% and above disability',
        'Guideline, eligibility paragraph, PDF page 7', OD_PDF, null, 'The text prints no date. The file sits under a "2024-04" folder in its address, which is not a printed publication date.',
      ),
      repeatBenefit: fact(
        'The applicant must not have received a free laptop earlier.',
        'The applicant must not have received free laptop earlier.',
        'Guideline, eligibility paragraph, PDF page 7', OD_PDF, null, 'The text prints no date.',
      ),
      howToApply: fact(
        'Apply to the concerned Collector in the prescribed format, with a copy of the disability certificate and the recommendation of the Principal or Head of the Institution. The text does not name an online portal.',
        'The applicant shall apply to the concerned Collector in the prescribed format',
        'Guideline, application paragraph, PDF page 7', OD_PDF, null, 'The text prints no date.',
      ),
      documents: withItems(fact(
        'A copy of the disability certificate and the recommendation of the Principal or Head of the Institution. No other document is named in the text.',
        'enclosing a copy of the Disability Certificate and recommendation of the Principal or Head of the Institution',
        'Guideline, application paragraph, PDF page 7', OD_PDF, null, 'The text prints no date.',
      ), ['Copy of the disability certificate', 'Recommendation of the Principal or Head of the Institution']),
      collectorDeadline: fact(
        'The only date in the text is 31 July each year, by which Collectors send proposals to the Director, SSEPD. It is not stated as the deadline for the applicant, who should ask the Collector\'s office for the date by which to apply.',
        'All such proposals shall be sent to the Director, SSEPD by 31st July every year.',
        'Guideline, last paragraphs, PDF page 7', OD_PDF, null, 'The text prints no date.',
      ),
      listedByDepartment: fact(
        'The department\'s scheme list names "Free Laptop For Visually Impaired Students" as scheme 7 of its list. The page prints no update date.',
        'Free Laptop For Visually Impaired Students',
        'SSEPD page "ssedp schemes", scheme list row 7', OD_LIST, null, 'The page prints no update date.',
      ),
    },
    journey: [
      { n: 1, field: 'eligibility', text: 'Check you live in Odisha, have a disability certificate of 40% or more and study at the courses named in the guideline.' },
      { n: 2, field: 'howToApply', text: 'Apply to your District Collector in the prescribed format. Ask the Collector\'s office for the form and the date by which to apply.' },
      { n: 3, field: 'documents', text: 'Attach a copy of the disability certificate and your Principal\'s or Head\'s recommendation.' },
      { n: 4, field: 'benefit', text: 'The Director, SSEPD buys the laptops and gives them out in camps. Ask the Collector\'s office where and when.' },
    ],
    notRead: ['laptop price or specification', 'the prescribed application format', 'whether a current academic year is open', 'selection criteria when applications exceed laptops', 'grievance or status route'],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the SSEPD guideline PDF and the department scheme list.' }],
  },
  {
    id: 'puducherry-free-laptop-visually-impaired-ug-pg',
    name: 'Puducherry: free laptops for visually impaired students in regular UG/PG courses',
    kind: 'scheme',
    assetTypes: ['laptop'],
    implementingBody: 'Directorate of Social Welfare, Government of Puducherry',
    coverage: { scope: 'state', states: ['Puducherry'] },
    benefitForm: 'in-kind-asset',
    student: { levels: ['graduate', 'postgraduate'], basisField: 'eligibility' },
    disability: { kinds: ['visual'], basisField: 'eligibility' },
    financialYear: null,
    sourceUrl: PY_GAZETTE,
    publishedOn: '2023-06-16',
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: route({
      mode: 'institution_mediated',
      note: 'The rules say the form goes to the Department through the institution or in person. They state no intake dates, so no window is shown.',
    }),
    links: [
      { url: PY_GAZETTE, role: 'official gazette notification (16 June 2023)', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200, 8-page PDF. The rupee sign prints as a stray character in the extracted text; the figure 2,00,000 is clear.' },
    ],
    facts: {
      eligibility: fact(
        'Visually impaired students with disability of not less than 40% on the date of application, belonging to Puducherry by birth or by 5 years of continuous residence, in regular UG/PG courses at institutions recognised by the Government of Puducherry or by UGC/AICTE. Family income should not exceed Rs 2,00,000.',
        'All Visually Impaired Students having disability not less than 40% and above on the date of applications.',
        'Rules, rule 5 (Eligibility Conditions), gazette page 1067, PDF page 3', PY_GAZETTE, '2023-06-16',
      ),
      residence: fact(
        'Residence: by birth or by continuous residence of not less than 5 years before the application date.',
        'Students must belong to the Union territory of Puducherry either by birth or by continuous residence of not less than 5 years',
        'Rules, rule 5(2), PDF page 3', PY_GAZETTE, '2023-06-16',
      ),
      incomeLimit: fact(
        'Family income should not exceed Rs 2,00,000; if it does, the benefit cannot be granted.',
        'Student\'s family income should not exceed',
        'Rules, rule 5(5), PDF page 3', PY_GAZETTE, '2023-06-16',
      ),
      oneTimeOnly: fact(
        'It is a one-time scheme: a student may take the benefit for the UG course, the PG course or a doctoral course once in a lifetime.',
        'Students may avail the benefit either for U.G course, P.G. course or Doctor of Philosophy course once in a lifetime.',
        'Rules, rule 11(1), gazette page 1069, PDF page 5', PY_GAZETTE, '2023-06-16',
      ),
      exclusions: fact(
        'School and higher-secondary students are not considered. Applications from students in correspondence or non-regular courses shall be summarily rejected.',
        'No students pursuing education at School/Higher Secondary level will be considered.',
        'Rules, rule 11(2) and 11(3), PDF page 5', PY_GAZETTE, '2023-06-16',
      ),
      documents: withItems(fact(
        'Six documents are listed: nativity, residence, community and income certificate from an officer not below Deputy Tahsildar; disability certificate; study certificate; Aadhaar card; pension card (if available) or UDID card; family ration card.',
        'The Nativity/Residence/Community and Income Certificate issued by the Competent Authority not below the rank of Deputy Tahsildar',
        'Rules, rule 9, PDF page 4', PY_GAZETTE, '2023-06-16',
      ), ['Nativity, residence, community and income certificate (officer not below Deputy Tahsildar)', 'Disability certificate', 'Study certificate from the institution or university', 'Aadhaar card', 'Pension card (if available) or UDID card', 'Family ration card']),
      howToApply: fact(
        'Fill the prescribed form (Appendix I) with the documents and send it to the Department either through the institution or in person. The Department scrutinises applications and sends the eligible list to the Government for approval. Laptops are bought through the GeM portal.',
        'either through Institution or in person',
        'Rules, rule 8(2) and rule 10, PDF page 4', PY_GAZETTE, '2023-06-16',
      ),
      specification: fact(
        'The rules give no laptop model, specification or price. They leave the specification to the Social Welfare Department.',
        'shall be decided by the Social Welfare Department',
        'Rules, rule 6, PDF page 3', PY_GAZETTE, '2023-06-16',
      ),
    },
    journey: [
      { n: 1, field: 'eligibility', text: 'Check disability of 40% or more, residence in Puducherry, a regular UG/PG course and the family income limit.' },
      { n: 2, field: 'documents', text: 'Collect the six listed documents. Hand them in only to your institution or the Directorate of Social Welfare, never to an agent.' },
      { n: 3, field: 'howToApply', text: 'Send the prescribed form through your institution or in person to the Department of Social Welfare.' },
      { n: 4, field: 'oneTimeOnly', text: 'The benefit is once in a lifetime, so apply in the course for which you want it.' },
    ],
    notRead: ['laptop specification or price', 'any intake dates or academic year', 'any online portal', 'status-tracking or grievance route', 'any amendment after the 16 June 2023 gazette'],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the Puducherry Gazette notification of 16 June 2023.' }],
  },
  {
    id: 'ap-apdascac-laptops-students-with-disabilities',
    name: 'Andhra Pradesh: sanction of laptops to students with disabilities (APDASCAC)',
    kind: 'scheme',
    assetTypes: ['laptop'],
    implementingBody: 'Andhra Pradesh Differently Abled & Senior Citizens Assistance Corporation (APDASCAC)',
    coverage: { scope: 'state', states: ['Andhra Pradesh'] },
    benefitForm: 'in-kind-asset',
    student: { levels: ['graduate', 'postgraduate', 'diploma'], basisField: 'eligibility' },
    disability: { kinds: ['any'], basisField: 'eligibility' },
    financialYear: null,
    sourceUrl: AP_PAGE,
    publishedOn: null,
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: route({
      mode: 'rolling',
      applyUrl: AP_FORM,
      note: 'The page has an Apply Now button and an application-status page but states no dates, academic year or closing day, so the route is shown as unverified rather than ongoing.',
    }),
    links: [
      { url: AP_PAGE, role: 'official scheme page', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200. No publication or update date is printed.' },
      { url: AP_FORM, role: 'official application form', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200. The form asks for an Aadhaar number and mobile number and for document uploads; nothing was submitted.' },
      { url: AP_STATUS, role: 'official application-status page', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200. Asks for an Application Id and a scheme; it was not used.' },
    ],
    facts: {
      eligibility: fact(
        'Students regularly studying graduation and above, or a diploma in ITI or polytechnic; annual family income not more than Rs 3.00 lakh; 40% or above disability under the RPwD Act, 2016; sanctioned once in a lifetime.',
        'Annual Income of family should not be more than Rs.3.00 lakhs',
        'APDASCAC page "Sanction of Laptops", Eligibility list', AP_PAGE, null, 'The page prints no date.',
      ),
      repeatBenefit: fact(
        'A laptop is sanctioned once in a lifetime.',
        'Sanctioned once in a life time.',
        'APDASCAC page "Sanction of Laptops", Eligibility list', AP_PAGE, null, 'The page prints no date.',
      ),
      documents: withItems(fact(
        'Disability certificate; Aadhaar card; SSC certificate; caste certificate in case of SC/ST/BC; passport-size photo; latest income certificate or BPL ration card; bonafide certificate from the institution.',
        'Bonafide Certificate from the institution',
        'APDASCAC page "Sanction of Laptops", Documents required list', AP_PAGE, null, 'The page prints no date.',
      ), ['Disability certificate', 'Aadhaar card', 'SSC certificate', 'Caste certificate (only for SC/ST/BC)', 'Passport-size photo', 'Latest income certificate or BPL ration card', 'Bonafide certificate from the institution']),
      uploadRule: fact(
        'Files are uploaded as JPG, PNG or JPEG, at most 2MB each. The official form also asks for the Aadhaar number and a mobile number. Enter these only on the official apdascac.ap.gov.in site; Civic Help Setu never asks for them.',
        'Upload files in JPG, PNG, or JPEG format, with a maximum size of 2MB.',
        'APDASCAC page "Sanction of Laptops", Note under Documents required', AP_PAGE, null, 'The page prints no date.',
      ),
      statusRoute: fact(
        'The corporation has an application-status page that takes an Application Id and a scheme choice (Laptops is one of the choices). It is the official place to check status; this app does not know your live status.',
        'Application Id',
        'APDASCAC page "Application Status"', AP_STATUS, null, 'The page prints no date.',
      ),
      helpline: fact(
        'The scheme page prints a website helpline number, +91 7013847337, in its footer, with the corporation\'s Vijayawada address. A second helpline number is printed at the top of the page. Confirm both on the official page before calling.',
        'Website Helpline Number : +91 7013847337',
        'APDASCAC page "Sanction of Laptops", page footer', AP_PAGE, null, 'The page prints no date.',
      ),
    },
    journey: [
      { n: 1, field: 'eligibility', text: 'Check graduation or above, or an ITI/polytechnic diploma; 40% or more disability; family income up to Rs 3.00 lakh.' },
      { n: 2, field: 'documents', text: 'Collect the seven listed documents as scans in JPG, PNG or JPEG under 2MB each.' },
      { n: 3, field: 'uploadRule', text: 'Apply only on the corporation\'s official site. It asks for an Aadhaar number and mobile number there; never type them anywhere else.' },
      { n: 4, field: 'statusRoute', text: 'Use the official application-status page with your Application Id. This app cannot show your live status.' },
    ],
    notRead: ['laptop specification or price', 'selection and verification stages', 'any academic year or closing date', 'grievance route beyond the printed helpline'],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the APDASCAC scheme, form and status pages.' }],
  },
];

/** Bytes and SHA-256 of the files whose text the quotes above were checked against on 2026-12-07. Pages can change; the PDFs are stable. */
export const FETCH_EVIDENCE = Object.freeze([
  { url: TOP_OM_2025, fetchedOn: LAST_VERIFIED, bytes: 2985253, sha256: 'a26f688260d03eb31b46261447dbab9d85e859f2dcf900bb5b6b148614d5157d' },
  { url: ADIP_PDF, fetchedOn: LAST_VERIFIED, bytes: 1352417, sha256: '46dc574f7ce6615ef9428ff100976244945c5381f3e6c02e8fbaa487b9419397' },
  { url: OD_PDF, fetchedOn: LAST_VERIFIED, bytes: 630703, sha256: 'e36ed8fa1b4e670377135d296838edd8c4342d1e6194f6d20967ca543858a7f4' },
  { url: PY_GAZETTE, fetchedOn: LAST_VERIFIED, bytes: 100277, sha256: '0a2360e8e6097a0b5b32353efb94c5ce03c93068f6f9da01604e012f29ce55da' },
  { url: TOP_PAGE, fetchedOn: LAST_VERIFIED, bytes: 73128, sha256: '5a3c99a9cba5a61ca1e9e3c7549934bc405551ad320d30b40a164fe15fcddf78' },
  { url: AP_PAGE, fetchedOn: LAST_VERIFIED, bytes: 21816, sha256: '00bcabfcb352d100bee07dd8293d8f1f530f64c08575da126f7f4791adb8a446' },
  { url: AP_STATUS, fetchedOn: LAST_VERIFIED, bytes: 22475, sha256: '306867d71a2b4c83b126c877d101dc7fd927b142d7c47fc0cf93d6fcbd46b5a6' },
  { url: AP_FORM, fetchedOn: LAST_VERIFIED, bytes: 48135, sha256: '41f265c5cbd2726d06d3856db01f0b7e991b670a4336e54647b61cb7e123ea22' },
  { url: OD_LIST, fetchedOn: LAST_VERIFIED, bytes: 52323, sha256: '9bd33daa8f4ca38f7e87c5b5e8ca1422dd97b33aa38123f404ec0042c07611f9' },
  { url: NSP, fetchedOn: LAST_VERIFIED, bytes: 110289, sha256: '8e5998f9bd9fc8682b7b9bddde769c259f9420538b3ad619944aaf1fe209005b' },
]);

/** What was searched for and not found or not readable, so no gap is silently filled. */
export const COVERAGE_GAPS = Object.freeze([
  'Tablets: no official page read states a tablet benefit for students with disabilities. A Telangana department page was named in search results, but its host did not resolve from the research machine, so it was not read; reports about it on non-official sites are not used.',
  'Laptop prices and specifications: none of the five sources states a laptop price or specification, except the central Top Class grant of Rs 45,000.',
  'myScheme.gov.in scheme pages are script-rendered and returned no scheme text, so they were not used.',
  'Other States and Union Territories: no other official laptop or tablet scheme for students with disabilities was read. Absence from this list is not proof that none exists.',
  'The Post-Matric and Pre-Matric disability scholarships are covered by separate guides (#2303, #2304, #2323) and are not repeated here.',
]);

export const DISABILITY_KIND_LABELS = Object.freeze({
  any: 'Any benchmark disability (40% or more)',
  visual: 'Visual disability',
  'deaf-blind': 'Deaf-blind',
});

export const SAFETY_NOTES = Object.freeze([
  'There is no central "free laptop for all students" scheme in the records read. Messages that promise one are covered by the asset-benefit directory record "viral-free-laptop-claims".',
  'Official forms ask for an Aadhaar number, mobile number and documents. Enter them only on the official site or at the office. Civic Help Setu never collects Aadhaar, OTP, bank details or original documents.',
  'No official page read asks for a fee or an agent. Do not pay anyone to "approve" or "speed up" a laptop or assistive device.',
]);

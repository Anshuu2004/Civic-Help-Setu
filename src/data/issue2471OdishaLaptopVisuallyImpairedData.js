/**
 * @file issue2471OdishaLaptopVisuallyImpairedData.js
 * @description Complementary, source-grounded records for the Odisha free laptop support for visually impaired higher-education
 * students (#2471). The core rules (resident of Odisha, 40% disability certificate, course levels, no earlier laptop, apply to the
 * Collector with the Principal's recommendation, JAWS software, camps) already exist in the #2477 record
 * `odisha-ssepd-free-laptop-visually-impaired` and are referenced by import, not copied.
 *
 * This file adds what #2477 did not record, from the same official guideline file read in full on 2026-12-07 (only one page of it has
 * a text layer; the other pages are scanned images that were rendered and read page by page):
 * - the cover letter of 10 January 2018 that says the guidelines were revised with effect from 1 April 2017;
 * - the fact that the same file also holds an older-looking copy with a different forwarding date (30 September, not 31 July);
 * - that the guideline names a disability certificate and no UDID card, and states no income limit, age limit or merit rule;
 * - the scheme's parent ("Special Appliances") and its legal mandate (Section 42(iii));
 * - the department's own scheme page, which offers exactly this one file;
 * - the department's printed contact block as it was in 2018.
 *
 * Fact shape: { value, quote, quoteBasis, locator, sourceUrl, publishedOn, dateBasis, lastVerifiedOn }.
 * `quoteBasis: 'machine_checked_text'` means the quote was matched by script against the text layer of the fetched file;
 * `'visual_read_scanned_pdf'` means the page is an image, so it was read by eye and the quote is not machine-matched.
 * All records are `pending_review`. No record carries an application window, because none is printed.
 */

export const LAST_VERIFIED = '2026-12-07';

const GUIDELINE_PDF = 'https://ssepd.odisha.gov.in/sites/default/files/2024-04/GUIDELINE%20ON%20FREE%20LAPTOP.pdf';
const GUIDELINE_PDF_PAGE_LINK = 'https://ssepd.odisha.gov.in/sites/default/files/2026-03/GUIDELINES%20ON%20FREE%20LAPTOP.pdf';
const SCHEME_PAGE = 'https://ssepd.odisha.gov.in/index.php/en/schemes-programmes/schemes/free-laptop-visually-impaired-students';
const SCHEME_LIST = 'https://ssepd.odisha.gov.in/index.php/en/schemes-programme/ssedp-schemes';

const TEXT = 'machine_checked_text';
const VISUAL = 'visual_read_scanned_pdf';

const COVER_BASIS = 'The cover letter prints its date (Dt. 10-01-2018, handwritten, legible) and No. 309/SSEPD.';
const TYPED_BASIS = 'The typed guideline pages print no date. The cover letter that precedes them is dated 10-01-2018 and says the revised guidelines are enclosed.';
const PAGE_BASIS = 'The page prints no date. The site shows an unrelated site-wide visitor counter only.';

const fact = (value, quote, quoteBasis, locator, sourceUrl, publishedOn, dateBasis) => ({
  value, quote, quoteBasis, locator, sourceUrl, publishedOn, dateBasis, lastVerifiedOn: LAST_VERIFIED,
});

const noWindow = { opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, applyUrl: null };

export const ODISHA_LAPTOP_RECORDS = [
  {
    id: 'odisha-laptop-vi-guideline-revision-2018',
    name: 'Odisha: free laptops for visually impaired higher-education students, revised guideline (cover letter of 10 January 2018)',
    kind: 'guideline',
    benefitForm: 'in-kind-asset',
    administeringBody: 'Social Security and Empowerment of Persons with Disabilities (SSEPD) Department, Government of Odisha; Collectors and the Director, SSEPD',
    sourceUrl: GUIDELINE_PDF,
    publishedOn: '2018-01-10',
    publishedBasis: COVER_BASIS,
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: {
      route: 'collector_with_institution_recommendation',
      note: 'The guideline has the applicant apply to the Collector in a prescribed format. It prints no opening or closing date for the applicant and names no online portal, so no window is shown.',
      ...noWindow,
    },
    facts: {
      coverLetter: fact(
        'The Director, SSEPD sent All Collectors the "Revised Guidelines for Supply of free laptops to Visually Impaired students pursuing Higher Education" on 10 January 2018 (No. 309/SSEPD). It says the guidelines were revised to protect deserving cases and widen coverage, after operational problems were seen.',
        'Revised Guidelines for Supply of free laptops to Visually Impaired students pursuing Higher Education.',
        VISUAL, 'PDF page 1 (cover letter), subject line', GUIDELINE_PDF, '2018-01-10', COVER_BASIS,
      ),
      effectiveFrom: fact(
        'The revised guidelines take effect from 1 April 2017. The scheme had been in operation since 2014-15 under the then Women and Child Development Department, and moved to the SSEPD Department when it was created on 1 July 2015.',
        'guidelines have been revised giving its effect from 1st April 2017.',
        VISUAL, 'PDF page 1 (cover letter), first paragraph', GUIDELINE_PDF, '2018-01-10', COVER_BASIS,
      ),
      prescribedFormatEnclosed: fact(
        'The cover letter says the prescribed formats are enclosed with it. The file read on 2026-12-07 contains no application form or format page, so the form the applicant must fill was not seen.',
        'The revised guidelines with prescribed formats are enclosed here with',
        VISUAL, 'PDF page 1 (cover letter), second paragraph', GUIDELINE_PDF, '2018-01-10', COVER_BASIS,
      ),
      parentScheme: fact(
        'The laptop provision is not a separate scheme. It forms part of the existing scheme "Special Appliances".',
        'forms part of the existing scheme "Special Appliances".',
        TEXT, 'Guideline (typed page), first bullet', GUIDELINE_PDF, null, TYPED_BASIS,
      ),
      legalMandate: fact(
        'The State relies on Section 42(iii) of the Persons with Disabilities Act as the mandate for providing laptops, as special appliances, to visually impaired students in courses after +2.',
        'In order to fulfil the mandate under Section-42(iii) of the Persons with Disabilities Act',
        TEXT, 'Guideline (typed page), second paragraph', GUIDELINE_PDF, null, TYPED_BASIS,
      ),
      certificateNotUdid: fact(
        'The only disability document named is a disability certificate showing 40% or more disability, issued by a competent authority. The guideline does not name a UDID card, so do not tell a student a UDID card is required; ask the Collector\'s office whether it is accepted.',
        'issued by competent authority.',
        TEXT, 'Guideline (typed page), third bullet', GUIDELINE_PDF, null, TYPED_BASIS,
      ),
      forwardingDate: fact(
        'In the typed (revised) text the Collector sends proposals to the Director, SSEPD by 31 July every year. This is a date for the Collector, not a deadline printed for the student.',
        'All such proposals shall be sent to the Director, SSEPD by 31st July every year.',
        TEXT, 'Guideline (typed page), seventh bullet', GUIDELINE_PDF, null, TYPED_BASIS,
      ),
      olderForwardingDate: fact(
        'A second, scanned copy of the guideline in the same file says 30 September instead of 31 July. The two copies agree on everything else read. The cover letter says revised guidelines are enclosed, so the typed 31 July copy is taken as the revised one; this is an inference, so confirm the date with the Collector\'s office.',
        'All such proposals shall be sent to the Director, SSEPD by 30th September every year.',
        VISUAL, 'PDF page 6 (scanned copy of the guideline), first bullet', GUIDELINE_PDF, null, 'The scanned copy prints no date; it is not known when it was issued.',
      ),
      procurement: fact(
        'The Director, SSEPD buys branded laptops of a reputed company after scrutiny and has JAWS installed; no price, model or specification is given.',
        'procure the required no. of branded Laptops of reputed company.',
        TEXT, 'Guideline (typed page), eighth bullet', GUIDELINE_PDF, null, TYPED_BASIS,
      ),
      distribution: fact(
        'Laptops are given to students on proper identification at camps organised in different regions of the State, in the presence of public representatives and Government officers. A student is not told to collect from a shop or pay anyone.',
        'distribute the laptops to the students on proper identification in camps',
        TEXT, 'Guideline (typed page), last bullet', GUIDELINE_PDF, null, TYPED_BASIS,
      ),
      printedContact: fact(
        'The 2018 letterhead prints the department\'s address (SIDR Building, Capital Hospital Campus, Unit-VI, Bhubaneswar-751001) and phone 0674-2390116. It is eight years old; confirm any contact on the department website before using it.',
        'Ph.No.0674-2390116',
        VISUAL, 'PDF page 1, letter footer', GUIDELINE_PDF, '2018-01-10', COVER_BASIS,
      ),
    },
    notRead: [
      'the prescribed application format (not in the file)',
      'any age limit, income limit or merit rule (none is stated)',
      'selection rule if applications exceed the laptops bought',
      'any date by which a student must apply to the Collector',
    ],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the full guideline file, including its scanned pages.' }],
  },
  {
    id: 'odisha-laptop-vi-department-page',
    name: 'Odisha SSEPD website: scheme page and scheme list entry for the free laptop (discovery pages)',
    kind: 'department_page',
    benefitForm: 'in-kind-asset',
    administeringBody: 'Social Security and Empowerment of Persons with Disabilities (SSEPD) Department, Government of Odisha',
    sourceUrl: SCHEME_PAGE,
    publishedOn: null,
    publishedBasis: PAGE_BASIS,
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: { route: 'no_public_self_registration_found', note: 'The scheme page only offers the guideline file for download. No registration form, portal or status page for this scheme exists on it.', ...noWindow },
    facts: {
      schemePage: fact(
        'The department has a page titled "Free Laptop For Visually Impaired Students" that offers one download, "GUIDELINES ON FREE LAPTOP.pdf" (615.92 KB). It has no registration link, no notice and no date.',
        'GUIDELINES ON FREE LAPTOP.pdf',
        TEXT, 'Scheme page, download list', SCHEME_PAGE, null, PAGE_BASIS,
      ),
      sameFileAsEarlierLink: fact(
        'The file the page links (under a 2026-03 folder address) is byte-for-byte the same as the file linked earlier from a 2024-04 folder address (same SHA-256), so the department has not published a newer laptop guideline on this page. The folder names are upload months, not publication dates of the rules.',
        'GUIDELINES ON FREE LAPTOP.pdf',
        TEXT, 'Scheme page, download link target compared by file hash on 2026-12-07', SCHEME_PAGE, null, PAGE_BASIS,
      ),
      listEntry: fact(
        'The department\'s scheme list names "Free Laptop For Visually Impaired Students" as scheme 7 of 20. The same list has Banishree Scholarship (scheme 8) and the Bhima Bhoi Bhinnakshyama Samarthya Abhiyan (scheme 9), which are different benefits.',
        'Free Laptop For Visually Impaired Students',
        TEXT, 'Scheme list, row 7', SCHEME_LIST, null, PAGE_BASIS,
      ),
    },
    notRead: ['any registration form or portal for this scheme (none found)', 'any current academic-year notice'],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the department scheme page and list.' }],
  },
];

/**
 * What the issue asks to be verified, and where each item is answered. `own` points at a fact in this file; `core` points at a fact
 * of the #2477 record `odisha-ssepd-free-laptop-visually-impaired`; `not_stated` means no source read states it.
 */
export const VERIFICATION_ITEMS = Object.freeze([
  { id: 'disability-certificate-udid', label: 'Disability certificate or UDID', answer: { own: 'certificateNotUdid' } },
  { id: 'residency', label: 'Residency', answer: { core: 'eligibility' } },
  { id: 'eligible-courses', label: 'Eligible courses', answer: { core: 'eligibility' } },
  { id: 'household-income', label: 'Household income limit', answer: { not_stated: 'No income limit is stated in the guideline.' } },
  { id: 'age-limit', label: 'Age limit', answer: { not_stated: 'No age limit is stated in the guideline.' } },
  { id: 'merit-rule', label: 'Merit or marks rule', answer: { not_stated: 'No merit or marks condition is stated; no rule for choosing when applications exceed laptops is stated.' } },
  { id: 'prior-benefit', label: 'Earlier laptop', answer: { core: 'repeatBenefit' } },
  { id: 'institution-recommendation', label: 'Institution recommendation and application route', answer: { core: 'howToApply' } },
]);

export const CORE_RECORD_ID = 'odisha-ssepd-free-laptop-visually-impaired';

export const OFFICIAL_LINKS = Object.freeze([
  { url: SCHEME_PAGE, purpose: 'Official department scheme page (discovery and the guideline download). Not a registration form.', httpStatusOn20261207: 200 },
  { url: SCHEME_LIST, purpose: 'Official department scheme list (discovery link named in the issue).', httpStatusOn20261207: 200 },
  { url: GUIDELINE_PDF, purpose: 'Official guideline file (cover letter and scheme text), earlier link.', httpStatusOn20261207: 200 },
  { url: GUIDELINE_PDF_PAGE_LINK, purpose: 'The same guideline file as linked from the scheme page now (identical file hash).', httpStatusOn20261207: 200 },
]);

export const FETCH_EVIDENCE = Object.freeze([
  { url: GUIDELINE_PDF, bytes: 630703, sha256: 'e36ed8fa1b4e670377135d296838edd8c4342d1e6194f6d20967ca543858a7f4', checked: 'text layer of one page machine-matched; other pages scanned and read by eye' },
  { url: GUIDELINE_PDF_PAGE_LINK, bytes: 630703, sha256: 'e36ed8fa1b4e670377135d296838edd8c4342d1e6194f6d20967ca543858a7f4', checked: 'identical to the file above' },
  { url: SCHEME_PAGE, bytes: 36347, sha256: '8943b644451f267fcd1527f6108b049d217cb09d6aeb0c7ffa3a769ec1986a0b', checked: 'text' },
  { url: SCHEME_LIST, bytes: 52323, sha256: '0b42676db951948ea333b346abb62235995664d42272941fc90c1efd411a54c0', checked: 'text' },
]);

export const COVERAGE_GAPS = Object.freeze([
  'The prescribed application format that the cover letter says is enclosed is not in the published file.',
  'No online registration, status-tracking or grievance route exists in any source read for this scheme; the only contact is the 2018 letterhead.',
  'No current academic-year notice, camp schedule or number of laptops is published on the department pages read.',
  'The laptop price, model and specification are not stated.',
  'The guideline is dated January 2018 and nothing newer was found, so whether laptops are still being distributed is unconfirmed.',
  'Most of the guideline file is scanned; the scanned pages were read by eye and their quotes are not machine-matched.',
]);

export const SAFETY_WARNINGS = Object.freeze([
  'The laptops are bought by the Director, SSEPD and given at official camps. Nobody needs to be paid for a laptop or for "registration"; do not pay an agent.',
  'Apply only through the District Collector\'s office and your Principal or Head of Institution. Civic Help Setu never collects Aadhaar, OTP, bank details or document scans.',
  'Do not send a disability certificate to a website or phone number that is not on the official ssepd.odisha.gov.in site or the Collector\'s office.',
  'This is information, not an approval. The guideline states no selection rule, so meeting the conditions does not guarantee a laptop.',
]);

/**
 * @file issue2557VisualImpairmentDevicesData.js
 * @description Source-grounded records for assistive devices for blindness and low vision under the national ADIP scheme (#2557):
 * the department's comprehensive list (visual impairment and deaf-blind sections) with price ceilings and class and repeat
 * conditions, the scheme clauses that govern them, and the national institute for visual disabilities. Field-level shape as in the
 * disability-device records (#2477): { value, quote, locator, sourceUrl, publishedOn, publishedNote, lastVerifiedOn }.
 *
 * - `quote` is a short verbatim fragment (25 words or fewer) of the official text read on 2026-12-07. Each quote was machine-checked
 *   against the text extracted from the fetched file (see `FETCH_EVIDENCE` for bytes and SHA-256).
 * - `publishedOn: null` means the source prints no publication date; `publishedNote` says what it does print.
 * - Records are `pending_review`, so no route can be shown as open until a maintainer approves it.
 * - Not repeated: the 2 April 2024 school laptop and phone clause (#2477), the eligibility, income and documents (#2439, #2465, #2466)
 *   and the Odisha visually impaired laptop scheme (#2471, in review). This data adds the device list itself, which none of those hold.
 * - Prices are the "maximum price including all taxes" ceilings of the list, not what a person pays or receives. Prices of three items
 *   (Braille slate type A, cane for the visually impaired, standard universal Braille kit) are not recorded because the PDF table
 *   layout does not tie each figure to its row without doubt.
 */

export const LAST_VERIFIED = '2026-12-07';

const fact = (value, quote, locator, sourceUrl, publishedOn = null, publishedNote = null) => ({
  value, quote, locator, sourceUrl, publishedOn, publishedNote, lastVerifiedOn: LAST_VERIFIED,
});
const route = (extra) => ({ cycle: null, opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, applyUrl: null, ...extra });

export const COMPREHENSIVE_LIST_PDF = 'https://cdnbbsr.s3waas.gov.in/s3e58aea67b01fa747687f038dfde066f6/uploads/2024/07/20240806576348753.pdf';
export const REVISED_SCHEME_PDF = 'https://cdnbbsr.s3waas.gov.in/s3e58aea67b01fa747687f038dfde066f6/uploads/2024/09/202409271355861874.pdf';
export const APRIL_SCHEME_PDF = 'https://adip.depwd.gov.in/files/ADIP_English.pdf';
export const NIEPVD_HOME = 'https://niepvd.nic.in/';
export const ARJUN = 'https://adip.depwd.gov.in/';

const LIST_DATE = '2024-07-09';
const OM_DATE = '2024-09-26';
const NIEPVD_NOTE = 'The page prints no date for these entries; its footer prints "Last Updated: 04.12.2026", which is a site-wide footer.';

/**
 * Devices as structured data for the engine. Each carries the field of the record that holds its source text. `maxPriceRs` is the
 * list's price ceiling. `classMin`/`classMax` and `repeatYears` are only set where the list prints them.
 */
export const DEVICE_ITEMS = Object.freeze([
  { id: 'smart-cane', name: 'Smart cane for the visually impaired (foldable Braille cane with ultrasonic sensor)', maxPriceRs: 5000, classMin: null, classMax: null, repeatYears: null, factField: 'smartCane', group: 'mobility' },
  { id: 'il-braille-slate', name: 'IL Braille slate (A4, both sides)', maxPriceRs: 300, classMin: null, classMax: null, repeatYears: null, factField: 'ilBrailleSlate', group: 'writing' },
  { id: 'student-smartphone', name: 'Smartphone for students', maxPriceRs: 12000, classMin: 10, classMax: null, repeatYears: 5, factField: 'studentSmartphone', group: 'phone' },
  { id: 'visual-impaired-kit', name: 'Visual Impaired Kit (smartphone with screen reading software and magnifier apps, cane, Bluetooth neckband earphone, bag)', maxPriceRs: 15000, classMin: 10, classMax: null, repeatYears: 5, factField: 'visualImpairedKit', group: 'phone' },
  { id: 'braille-kit', name: 'Braille kit (universal Braille kit, Braille slate, cane, IL Braille slate)', maxPriceRs: 2800, classMin: null, classMax: null, repeatYears: null, factField: 'brailleKit', group: 'writing' },
  { id: 'laptop', name: 'Laptop for students', maxPriceRs: 30000, classMin: 10, classMax: null, repeatYears: 10, factField: 'laptop', group: 'computer' },
  { id: 'primary-kit-blind', name: 'Primary kit (Blind), classes 1 to 5', maxPriceRs: 9500, classMin: 1, classMax: 5, repeatYears: null, factField: 'schoolKits', group: 'learning' },
  { id: 'upper-primary-kit-blind', name: 'Upper primary kit (Blind), classes 6 to 9', maxPriceRs: 9850, classMin: 6, classMax: 9, repeatYears: null, factField: 'schoolKits', group: 'learning' },
  { id: 'refreshable-braille-display', name: 'Refreshable Braille display, 20 cells (deaf-blindness section)', maxPriceRs: 25000, classMin: 6, classMax: null, repeatYears: null, factField: 'refreshableDisplay', group: 'computer', deafBlindOnly: true },
]);

/**
 * The subsidy rule as printed in the scheme text (paras 7.0 and 7.01), as numbers for calculation. The text does not say how the two
 * rules combine; the engine shows the lower of the two as a ceiling and says so.
 */
export const QUANTUM_RULE = Object.freeze({
  fullCostUpToRs: 15000,
  partialCostUpToRs: 30000,
  partialCapRs: 15000,
  fullIncomeUpToRs: 22500,
  halfIncomeUpToRs: 30000,
  factField: 'quantumRules',
});

export const VISUAL_DEVICE_RECORDS = [
  {
    id: 'adip-comprehensive-list-visual-impairment',
    name: 'ADIP comprehensive list: devices for blindness and low vision, with price ceilings and class and repeat conditions',
    kind: 'scheme',
    assetTypes: ['assistive-device', 'braille-device', 'screen-reader', 'white-cane', 'laptop', 'accessible-phone'],
    implementingBody: 'Department of Empowerment of Persons with Disabilities (Divyangjan); devices supplied through Implementing Agencies',
    coverage: { scope: 'national', states: [] },
    benefitForm: 'in-kind-asset',
    student: { levels: ['class-1-and-above'], basisField: 'studentSmartphone' },
    disability: { kinds: ['visual', 'deaf-blind'], basisField: 'visualImpairedKit' },
    financialYear: null,
    sourceUrl: COMPREHENSIVE_LIST_PDF,
    publishedOn: LIST_DATE,
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    schemePeriod: { endsOn: '2026-03-31', factField: 'schemePeriodNote' },
    application: route({
      mode: 'rolling',
      applyUrl: ARJUN,
      note: 'Devices go through Implementing Agencies at assessment camps, agency centres or an ARJUN request. No dates are stated. The scheme\'s stated period ended on 31 March 2026 and no continuation order was read, so intake is shown as unverified.',
    }),
    links: [
      { url: COMPREHENSIVE_LIST_PDF, role: 'official Office Memorandum of 9 July 2024 with the comprehensive list', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200, 99-page PDF. The visual impairment table starts on the page marked 62 of 99.' },
      { url: REVISED_SCHEME_PDF, role: 'official scheme text, Office Memorandum of 26 September 2024', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200, 17-page PDF.' },
      { url: ARJUN, role: 'official request portal (ARJUN)', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200. Login needed; not opened.' },
    ],
    facts: {
      listStatus: fact(
        'The department notified a single comprehensive list of aids and assistive devices, with maximum prices and specifications, to be "strictly adhered to" for distribution under ADIP from 1 July 2024. It supersedes the department\'s earlier memoranda adding devices. The scheme text says the revised scheme\'s own provisions decide who is eligible.',
        'strictly adhered to for distribution of Aids and Assistive Devices under ADIP Scheme w.e.f 01.07.2024',
        'Office Memorandum dated 09.07.2024, para 2, cover pages', COMPREHENSIVE_LIST_PDF, LIST_DATE,
      ),
      maxPriceRule: fact(
        'Each price in the list is the most an agency may pay including taxes. The subsidy is the scheme\'s maximum or the listed price, whichever is lower. The rest can come from CSR, MP-MLA funds, a State scheme, local body funds, the mineral fund or the beneficiary.',
        'a maximum subsidy shall be provided as per scheme guidelines or the maximum indicated price whichever is lower',
        'Annexure, introductory Note, page 1 of 99', COMPREHENSIVE_LIST_PDF, LIST_DATE,
      ),
      quantumRules: fact(
        'Scheme paras 7.0 and 7.01: aids costing up to Rs 15,000 get full assistance; aids costing Rs 15,001 to Rs 30,000 get assistance up to Rs 15,000. By monthly income, up to Rs 22,500 gets the full cost and Rs 22,501 to Rs 30,000 gets 50% of the cost. The text does not say how the two rules combine. This restates what #2439 and #2465 hold, so that the calculation here has its inputs.',
        'Financial assistance upto Rs 15000/-',
        'Scheme text, paras 7.0 (i) and (ii) and 7.01, pages 5 to 7 of 17', REVISED_SCHEME_PDF, OM_DATE,
      ),
      smartCane: fact(
        'The list includes a Smart Cane for the visually impaired: a foldable Braille cane with an ultrasonic sensor, in three lengths, with a Li-ion battery. Maximum price Rs 5,000 including taxes.',
        'Foldable Braille cane with anultrasonic sensor arrangement inside',
        'Annexure, section 8 "Visual Impairment (Blindness & Low Vision)", item 1, page 62 of 99', COMPREHENSIVE_LIST_PDF, LIST_DATE,
      ),
      ilBrailleSlate: fact(
        'The list includes an IL (interline) Braille slate with two hinged ABS plates that holds an A4 page and writes on both sides. Maximum price Rs 300 including taxes.',
        'Improved version of Braille Slate with two plates made of ABS',
        'Annexure, section 8, item 2, pages 62 to 63 of 99', COMPREHENSIVE_LIST_PDF, LIST_DATE,
      ),
      studentSmartphone: fact(
        'A smartphone for students of Class 10 and above, once in five years, maximum price Rs 12,000 including taxes. The listed specification is 6 GB RAM, a display of at least 6.3 inches, Android 12 or higher and 128 GB memory. The list does not say that a screen reader is supplied with this item; the Visual Impaired Kit below names screen reading software.',
        'For Students Class 10th and above, once in Five year',
        'Annexure, section 8, item 3, pages 63 to 64 of 99', COMPREHENSIVE_LIST_PDF, LIST_DATE,
      ),
      visualImpairedKit: fact(
        'The Visual Impaired Kit for Class 10 and above, once in five years, has four items: a smartphone with screen reading software and magnifier apps for a person with blindness or low vision, a cane, a Bluetooth neckband earphone with microphone, and a shoulder bag. Maximum price Rs 15,000 including taxes. The software is named generically; no screen reader product is specified.',
        'Smart Phone with screen reading software and magnifier apps for',
        'Annexure, section 8, item 4, pages 64 to 65 of 99', COMPREHENSIVE_LIST_PDF, LIST_DATE,
      ),
      brailleKit: fact(
        'A Braille kit of four items (a standard universal Braille kit, a Type A Braille slate, a cane for the visually impaired and an IL Braille slate), maximum price Rs 2,800 including taxes. The universal kit is described as a set of tools for visually impaired children to learn Braille and geometry.',
        'comprehensive set of tools designed to aid visuallyimpaired children to learn basics of Braille Language and Geometry',
        'Annexure, section 8, items 7 and 8, pages 66 to 67 of 99', COMPREHENSIVE_LIST_PDF, LIST_DATE,
      ),
      laptop: fact(
        'A laptop for students of Class 10 and above, once in ten years, maximum price Rs 30,000 including taxes, with a listed specification starting at an Intel Core i5 (12th generation), 8 GB RAM and 512 GB SSD, a carry case and 3 years\' warranty. The list names no screen reader for the laptop.',
        'Intel Core i5 (12 Gen) or higher',
        'Annexure, section 8, item 9, page 67 of 99', COMPREHENSIVE_LIST_PDF, LIST_DATE,
      ),
      schoolKits: fact(
        'Two graded kits for blind students: a Primary Kit for Classes 1 to 5 (maximum price Rs 9,500) and an Upper Primary Kit for Classes 6 to 9 (maximum price Rs 9,850). They hold items such as an interline Braille slate, Taylor frame, abacus, tactile geometry material, a white folding cane and a talking or Braille wrist watch.',
        'Kit : Primary Kit (Blind) Class 1st to 5th',
        'Annexure, section 8, items 10 and 11, page 68 of 99', COMPREHENSIVE_LIST_PDF, LIST_DATE,
      ),
      refreshableDisplay: fact(
        'In the deaf-blindness section the list includes a refreshable Braille display (20 cells, 6 dots) for Class 6 and above, maximum price Rs 25,000, working with the screen readers NVDA, VoiceOver and Android Braille Back. It is listed for deaf-blind users, so a person with blindness alone should not assume it applies to them.',
        'Braille Display 20 cells with 06 Dots',
        'Annexure, section 13 "Deaf blindness", item 01, page 100 of 99 as printed', COMPREHENSIVE_LIST_PDF, LIST_DATE,
      ),
      repeatRule: fact(
        'The scheme text keeps the three-year repeat rule for most aids and makes an exception: a motorised tricycle, motorised wheelchair and smartphone may be given once in five years. For children under 18 the gap is one year for customised items. The list\'s own wording for the laptop is once in ten years.',
        'Motorized Tricycle/ Motorized Wheelchair and Smart Phone once in a five',
        'Scheme text, para 6.0 item vi, page 4 of 17', REVISED_SCHEME_PDF, OM_DATE,
      ),
      csrBrailleDisplay: fact(
        'The scheme text invites CSR funders to supply high-end devices including smartphones and refreshable Braille displays, and says beneficiary eligibility under CSR may be relaxed. Such help comes from the funder\'s own terms, not from ADIP\'s.',
        'Phone/Refreshable Braille Display/Customized items and other devices',
        'Scheme text, para 15, page 15 of 17', REVISED_SCHEME_PDF, OM_DATE,
      ),
      earlierCategoryList: fact(
        'The earlier 2 April 2024 scheme text listed visual-disability aids by category, including learning and communication equipment and low vision aids. The September 2024 text replaces category lists with the single comprehensive list, so "low vision aids" as a category is not a listed item in the current list; the list\'s low vision items are the ones named in the section above.',
        'd. Low vision aids.',
        'April 2024 scheme text, para 8.02 items b to f, page 8 of 15', APRIL_SCHEME_PDF, '2024-04-02',
      ),
      schemePeriodNote: fact(
        'The scheme\'s stated period is 1 April 2022 to 31 March 2026. No continuation for later years was found on the pages read, so the position after 31 March 2026 is unconfirmed.',
        'No committed liability to be created beyond 15th Financial Commission',
        'Scheme text, para 14 "Miscellaneous", page 15 of 17', REVISED_SCHEME_PDF, OM_DATE,
      ),
    },
    journey: [
      { n: 1, field: 'listStatus', text: 'Use the comprehensive list as the single reference for what ADIP can supply. Ask the Implementing Agency for the current list.' },
      { n: 2, field: 'visualImpairedKit', text: 'For a smartphone with screen reading software and magnifier apps, the named item is the Visual Impaired Kit (Class 10 and above, once in five years).' },
      { n: 3, field: 'maxPriceRule', text: 'Read each price as a ceiling. The subsidy is the lower of the scheme maximum and the listed price; any gap is met by other funds or by you.' },
      { n: 4, field: 'repeatRule', text: 'Note the repeat gaps: five years for the phone, ten years for the laptop in the list, three years for most other aids.' },
      { n: 5, field: 'refreshableDisplay', text: 'A refreshable Braille display is in the deaf-blindness section; ask the agency whether you qualify.' },
    ],
    notRead: [
      'prices of the Type A Braille slate, the cane for the visually impaired and the standard universal Braille kit (table layout does not tie each figure to its row)',
      'any order continuing ADIP after 31 March 2026',
      'camp dates and locations, the ARJUN form and status tracking',
      'whether agencies currently stock each item',
      'low vision devices outside the list (magnifiers, telescopes) as separate items; none is named as a separate item in section 8',
    ],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the 9 July 2024 comprehensive list and the 26 September 2024 scheme text.' }],
  },
  {
    id: 'niepvd-visual-disability-institute',
    name: 'National Institute for the Empowerment of Persons with Visual Disabilities (NIEPVD), Dehradun: units to ask (not a benefit to apply for)',
    kind: 'directory',
    assetTypes: ['braille-device', 'low-vision', 'screen-reader'],
    implementingBody: 'NIEPVD (Divyangjan), Ministry of Social Justice and Empowerment, Government of India',
    coverage: { scope: 'national', states: [] },
    benefitForm: 'in-kind-asset',
    disability: { kinds: ['visual'], basisField: 'unitsListed' },
    financialYear: null,
    sourceUrl: NIEPVD_HOME,
    publishedOn: null,
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: route({
      mode: 'not_described',
      note: 'The institute page lists units and notices; it describes no device-distribution application. The ADIP routes are in the other record.',
    }),
    links: [
      { url: NIEPVD_HOME, role: 'official institute website (NIC-hosted)', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200. Unit pages for the Centre for Low Vision and Manufacturing Braille Appliances loaded with the menu only and no description.' },
    ],
    facts: {
      unitsListed: fact(
        'The institute\'s menu lists units relevant to blindness and low vision: Manufacturing Braille Appliances, Technology Application and Research, the Centre for Low Vision, the Central Braille Press and the Talking Book Unit. The unit pages read carried no description, so the services each offers, fees and eligibility are not known here. Use the listing only to know whom to ask.',
        'Centre for Low Vision',
        'NIEPVD home page, menu "Departments/Units"', NIEPVD_HOME, null, NIEPVD_NOTE,
      ),
      tenderNotBenefit: fact(
        'A tender listed on the institute\'s own page is for procuring 101 laptops with NVDA (a screen reader) for the institute\'s accessible digital learning. It is institutional purchasing, not a scheme for individuals.',
        'Procurement of 101 Laptops with NVDA for Accessible Digital Learning',
        'NIEPVD home page, section "Tenders"', NIEPVD_HOME, null, NIEPVD_NOTE,
      ),
    },
    journey: [
      { n: 1, field: 'unitsListed', text: 'For low vision assessment or Braille appliances, ask the institute or an ADIP Implementing Agency. This page gives no service details.' },
      { n: 2, field: 'tenderNotBenefit', text: 'A tender for laptops with a screen reader is the institute\'s own purchase. It does not mean individuals can apply for one there.' },
    ],
    notRead: ['service descriptions of the institute\'s units', 'any individual device-distribution scheme at the institute', 'fees, eligibility and contact numbers'],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the NIEPVD home page.' }],
  },
];

/** Bytes and SHA-256 of the fetched files the quotes above were checked against on 2026-12-07. Pages can change after this date. */
export const FETCH_EVIDENCE = Object.freeze([
  { url: COMPREHENSIVE_LIST_PDF, fetchedOn: LAST_VERIFIED, bytes: 1696697, sha256: '5b9153b79ac644e1984d923f46f2775c81073c08e7bbf4d283cfd347bb046860' },
  { url: REVISED_SCHEME_PDF, fetchedOn: LAST_VERIFIED, bytes: 1169668, sha256: '4b5e520c2a834a761aed6083c7c53d17e75e3f22cbbb910d1ea38d31c9ddd367' },
  { url: APRIL_SCHEME_PDF, fetchedOn: LAST_VERIFIED, bytes: 1352417, sha256: '46dc574f7ce6615ef9428ff100976244945c5381f3e6c02e8fbaa487b9419397' },
  { url: NIEPVD_HOME, fetchedOn: LAST_VERIFIED, bytes: 163752, sha256: '3b47ed11c2605ca1cae084fc71c002fe0319df4229d0fb1a7b587d495a568bc0' },
]);

/** What was searched for and not found or not readable, so no gap is silently filled. */
export const COVERAGE_GAPS = Object.freeze([
  'No official page read describes a State scheme for white canes, Braille equipment or screen readers for individuals. State schemes (for example the Odisha laptop scheme for visually impaired students) are in separate records; absence here is not proof that none exists.',
  'Free or low-cost screen readers: the official pages read name NVDA only inside specifications and a tender, not as a scheme for individuals.',
  'Assessment and eligibility for low vision devices beyond the scheme-wide rules (UDID, at least 40% disability): the scheme text read gives no separate low vision test.',
  'Camp dates, the ARJUN request form, status tracking and repair steps for these devices were not read; see the ADIP process records.',
  'The list is dated 9 July 2024 and its price ceilings may have been revised since. No later list was found on the department page read.',
]);

export const SAFETY_NOTES = Object.freeze([
  'The listed prices are ceilings for agencies, not amounts you pay. Do not pay anyone for a device that an Implementing Agency should supply under the scheme, and do not buy a device from a seller who says it is "government approved" for a fee.',
  'Screen reader and magnifier apps are installed by the agency. Never share an OTP, a bank detail or a password to get one.',
  'Official routes ask for a disability certificate or UDID, Aadhaar and an income proof. Give them only to the Implementing Agency or on the official ARJUN portal. Civic Help Setu never collects Aadhaar, OTP, bank details or documents.',
]);

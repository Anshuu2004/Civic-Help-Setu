/**
 * @file issue2555MobilityDevicesData.js
 * @description Source-grounded records for assistive mobility devices: manual and motorised tricycles and wheelchairs under the
 * national ADIP scheme, and the Tamil Nadu department's tricycle, wheelchair and scooter schemes (#2555). Field-level shape as in the
 * disability-device records (#2477): { value, quote, locator, sourceUrl, publishedOn, publishedNote, lastVerifiedOn }.
 *
 * - `quote` is a short verbatim fragment (25 words or fewer) of the official text read on 2026-12-07. Each quote was machine-checked
 *   against the text extracted from the fetched file (see `FETCH_EVIDENCE` for bytes and SHA-256).
 * - `publishedOn: null` means the source prints no publication date; `publishedNote` says what it does print.
 * - Records are `pending_review`, so no route can be shown as open until a maintainer approves it.
 * - Not repeated: the 40% disability, UDID, Aadhaar, income bands and 3-year repeat rule (#2439, #2465, #2466); the Rs 15,000
 *   full-cost ceiling; the camp and request routes (see the ADIP process guide, #2486, by text only). This data adds the mobility
 *   device list, the motorised-device rules and a State scheme set, none of which main holds.
 * - Prices are the comprehensive list's "maximum price including all taxes" ceilings. Prices of the joystick wheelchairs and folding
 *   wheelchairs are not recorded because the PDF table layout does not tie each figure to its row without doubt.
 */

export const LAST_VERIFIED = '2026-12-07';

const fact = (value, quote, locator, sourceUrl, publishedOn = null, publishedNote = null) => ({
  value, quote, locator, sourceUrl, publishedOn, publishedNote, lastVerifiedOn: LAST_VERIFIED,
});
const route = (extra) => ({ cycle: null, opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, applyUrl: null, ...extra });

export const COMPREHENSIVE_LIST_PDF = 'https://cdnbbsr.s3waas.gov.in/s3e58aea67b01fa747687f038dfde066f6/uploads/2024/07/20240806576348753.pdf';
export const REVISED_SCHEME_PDF = 'https://cdnbbsr.s3waas.gov.in/s3e58aea67b01fa747687f038dfde066f6/uploads/2024/09/202409271355861874.pdf';
export const TN_ASSISTIVE = 'https://www.scd.tn.gov.in/assistive_device.php';
export const TN_SPECIAL = 'https://www.scd.tn.gov.in/spcl_assistive_devices.php';
export const ARJUN = 'https://adip.depwd.gov.in/';

const LIST_DATE = '2024-07-09';
const OM_DATE = '2024-09-26';
const TN_NOTE = 'The page prints no date for this entry; its footer prints "Last Update April 2024".';

/** Motorised devices as structured data for the engine. Prices are the list's maximum prices including taxes. */
export const MOTORISED_ITEMS = Object.freeze([
  { id: 'motorised-tricycle-li-ion', name: 'Battery operated motorised tricycle (with Li-ion battery)', maxPriceRs: 63000, factField: 'motorisedTricycleLiIon' },
  { id: 'motorised-tricycle-box', name: 'Battery operated motorised tricycle (with box, lead acid battery)', maxPriceRs: 45000, factField: 'motorisedTricycleBox' },
]);

/** The subsidy limit the scheme text sets for motorised tricycles and wheelchairs, and the income rule printed elsewhere in it. */
export const MOTORISED_RULE = Object.freeze({
  subsidyRs: 50000,
  minAgeYears: 16,
  repeatYears: 5,
  minDisabilityPercent: 80,
  studentMinDisabilityPercent: 40,
  halfIncomeFromRs: 22501,
  factField: 'motorisedCriteria',
});

export const MOBILITY_RECORDS = [
  {
    id: 'adip-mobility-tricycles-wheelchairs',
    name: 'ADIP: manual and motorised tricycles and wheelchairs, with the rules for motorised devices',
    kind: 'scheme',
    assetTypes: ['assistive-device', 'tricycle', 'wheelchair', 'motorised-wheelchair'],
    implementingBody: 'Department of Empowerment of Persons with Disabilities (Divyangjan); motorised tricycles and joystick wheelchairs through ALIMCO, National Institutes and CRCs only',
    coverage: { scope: 'national', states: [] },
    benefitForm: 'in-kind-asset',
    disability: { kinds: ['locomotor'], basisField: 'motorisedCriteria' },
    financialYear: null,
    sourceUrl: REVISED_SCHEME_PDF,
    publishedOn: OM_DATE,
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    schemePeriod: { endsOn: '2026-03-31', factField: 'schemePeriodNote' },
    application: route({
      mode: 'rolling',
      applyUrl: ARJUN,
      note: 'Devices go through Implementing Agencies at assessment camps, agency centres or an ARJUN request; the process is in the ADIP process guide (#2486). No dates are stated. The scheme\'s stated period ended on 31 March 2026 and no continuation order was read, so intake is shown as unverified.',
    }),
    links: [
      { url: REVISED_SCHEME_PDF, role: 'official scheme text, Office Memorandum of 26 September 2024', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200, 17-page PDF.' },
      { url: COMPREHENSIVE_LIST_PDF, role: 'official Office Memorandum of 9 July 2024 with the comprehensive list', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200, 99-page PDF. Locomotor mobility aids are on the first pages of the annexure.' },
      { url: ARJUN, role: 'official request portal (ARJUN)', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200. Login needed; not opened.' },
    ],
    facts: {
      motorisedCriteria: fact(
        'Motorised tricycles and motorised wheelchairs are for persons with severe locomotor disability, stroke, cerebral palsy or hemiplegia where three or four limbs, or one half of the body, are severely impaired. The person must have 80% or more disability, be 16 or older, and may get one once in five years. The extent of subsidy is Rs 50,000.',
        'Extent of subsidy would be Rs.50,000/-. This will be provided to persons aged 16 years and above, once in five years.',
        'Scheme text, para 8.01 (b), page 8 of 17', REVISED_SCHEME_PDF, OM_DATE,
      ),
      eightyPercent: fact(
        'The scheme text sets the disability condition for motorised tricycles and wheelchairs at 80% and above, higher than the 40% condition for ADIP aids in general.',
        '80% and above disability would be eligible for assistance for Motorized tricycle and Motorized wheelchair',
        'Scheme text, para 8.01 (b), page 8 of 17', REVISED_SCHEME_PDF, OM_DATE,
      ),
      cognitiveExclusion: fact(
        'A person aged 16 or more with severe disability who also has cognitive impairment is not eligible for a motorised tricycle or wheelchair, because of the risk of serious accident or physical harm.',
        'having cognitive impairment shall not be eligible for Motorized tricycles and Motorized wheel chairs',
        'Scheme text, para 8.01 (b), page 8 of 17', REVISED_SCHEME_PDF, OM_DATE,
      ),
      studentRelaxation: fact(
        'For students covered under the ADIP-SSA (school) part of the scheme, the 80% condition is relaxed to 40%, with every other condition unchanged. A motorised tricycle may go to school-going students in Class IX to XII who are not below 16 years.',
        'be relaxed to 40% disability only for students covered under ADIP SSA',
        'Scheme text, para 8.01 (b) closing note and para 6.0 Note (g), pages 5 and 8 of 17', REVISED_SCHEME_PDF, OM_DATE,
      ),
      similarItemRule: fact(
        'Where an artificial limb or orthosis is provided, crutches, a wheelchair or a manual tricycle may also be given for outdoor movement, but a tricycle, motorised tricycle or motorised wheelchair may not be given as an additional item for the same purpose.',
        'similar items such as tricycle or Motorized Tricycle or motorized wheelchair may not be provided since this involves same purpose',
        'Scheme text, para 7.0 Note (c), page 6 of 17', REVISED_SCHEME_PDF, OM_DATE,
      ),
      alimcoOnly: fact(
        'In the comprehensive list, the battery operated motorised tricycles and the joystick wheelchairs are marked "to be provided through ALIMCO/NIs/CRCs only", so a general Implementing Agency does not supply them.',
        'to be provided through ALIMCO/ NIs/CRCs only',
        'Annexure, section 1 (a) Mobility aids, items 1, 2, 5 and 6, pages 1 to 4 of 99', COMPREHENSIVE_LIST_PDF, LIST_DATE,
      ),
      motorisedTricycleLiIon: fact(
        'Item 1 of the list: a battery operated motorised tricycle with a Li-ion battery, minimum 40 km on a single charge, 250 W motor, speed up to 25 km/hr, user load up to 75 kg. Maximum price Rs 63,000 including taxes, which is above the Rs 50,000 subsidy limit.',
        'Battery operated Motorized tricycle that can cover a distance of min. 40 km in a single charge',
        'Annexure, section 1 (a), item 1, page 1 of 99', COMPREHENSIVE_LIST_PDF, LIST_DATE,
      ),
      motorisedTricycleBox: fact(
        'Item 2 of the list: a battery operated motorised tricycle (with box) and a lead acid traction battery, minimum 40 km on a single charge, 250 W motor, speed up to 25 km/hr, user load up to 75 kg. Maximum price Rs 45,000 including taxes.',
        'Rechargeable SMF Lead Acid Traction',
        'Annexure, section 1 (a), item 2, page 2 of 99', COMPREHENSIVE_LIST_PDF, LIST_DATE,
      ),
      handTricycle: fact(
        'Item 3 of the list: a conventional hand-propelled tricycle (adult size), chain and sprocket drive on both sides, ISI marked IS:8088, used mainly for outdoor activity. Maximum price Rs 10,000 including taxes.',
        'Hand propelled tricycle (Adult Size)',
        'Annexure, section 1 (a), item 3, pages 2 to 3 of 99', COMPREHENSIVE_LIST_PDF, LIST_DATE,
      ),
      singleHandTricycle: fact(
        'Item 4 of the list: a one-hand-driven tricycle (right or left) with a foldable backrest, used mainly for outdoor activity. Maximum price Rs 8,000 including taxes.',
        'One hand driven tricycle. Used for outdoor activities mainly.',
        'Annexure, section 1 (a), item 4, page 3 of 99', COMPREHENSIVE_LIST_PDF, LIST_DATE,
      ),
      assessmentBeforeFitting: fact(
        'Aids are to be given after assessment, prescription, fitment and user training by a Rehabilitation Council of India registered rehabilitation professional with an active registration number. The text names no separate functional-assessment test for mobility devices.',
        'after assessment, prescription, fitment and user training by RCI Registered Rehab Professional with active CRR No',
        'Scheme text, para 8.0, page 8 of 17', REVISED_SCHEME_PDF, OM_DATE,
      ),
      schemePeriodNote: fact(
        'The scheme\'s stated period is 1 April 2022 to 31 March 2026. No continuation for later years was found on the pages read, so the position after 31 March 2026 is unconfirmed.',
        'No committed liability to be created beyond 15th Financial Commission',
        'Scheme text, para 14 "Miscellaneous", page 15 of 17', REVISED_SCHEME_PDF, OM_DATE,
      ),
    },
    journey: [
      { n: 1, field: 'motorisedCriteria', text: 'For a motorised tricycle or wheelchair the text asks for 80% or more disability, age 16 or above, and one device in five years. The subsidy is up to Rs 50,000.' },
      { n: 2, field: 'cognitiveExclusion', text: 'Cognitive impairment with severe disability rules out a motorised device under the text. A manual tricycle or wheelchair may still be possible.' },
      { n: 3, field: 'studentRelaxation', text: 'School students in Class IX to XII aged 16 or more may qualify at 40% disability under the school (ADIP-SSA) part.' },
      { n: 4, field: 'alimcoOnly', text: 'Motorised tricycles and joystick wheelchairs come only through ALIMCO, a National Institute or a CRC. Ask them for the next assessment camp.' },
      { n: 5, field: 'assessmentBeforeFitting', text: 'Expect an assessment and user training by a registered rehabilitation professional before a device is handed over.' },
    ],
    notRead: [
      'prices of the joystick and folding wheelchairs (table layout does not tie each figure to its row)',
      'any order continuing ADIP after 31 March 2026',
      'camp dates and locations, the ARJUN form, status tracking and repair steps (see the ADIP process guide, #2486)',
      'the document list, eligibility income bands and 3-year rule (already in #2439, #2465, #2466)',
      'whether the 50% income rule of para 7.01 applies to the Rs 50,000 subsidy (the text does not say)',
    ],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the 26 September 2024 scheme text and the 9 July 2024 comprehensive list.' }],
  },
  {
    id: 'tn-welfare-differently-abled-mobility-devices',
    name: 'Tamil Nadu: tricycles, wheelchairs, battery operated wheelchairs and retrofitted scooters (Commissionerate for Welfare of the Differently Abled)',
    kind: 'scheme',
    assetTypes: ['assistive-device', 'tricycle', 'wheelchair', 'motorised-wheelchair', 'scooter'],
    implementingBody: 'Commissionerate for Welfare of the Differently Abled, Government of Tamil Nadu, through District Differently Abled Welfare Officers',
    coverage: { scope: 'state', states: ['Tamil Nadu'] },
    benefitForm: 'in-kind-asset',
    disability: { kinds: ['locomotor'], basisField: 'tricycle' },
    financialYear: null,
    sourceUrl: TN_ASSISTIVE,
    publishedOn: null,
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: route({
      mode: 'institution_mediated',
      note: 'The pages say a prescribed application is available with the District Differently Abled Welfare Officer, to whom it is submitted. No year, window, income limit or fee is stated. Not an online form; not shown as open.',
    }),
    links: [
      { url: TN_ASSISTIVE, role: 'official department page "Assistive Devices"', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200. Footer prints "Last Update April 2024".' },
      { url: TN_SPECIAL, role: 'official department page "Special Assistive Devices"', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200. Footer prints "Last Update April 2024".' },
    ],
    facts: {
      tricycle: fact(
        'Tricycles are for orthopaedically differently abled persons with both lower limbs affected and normal upper limbs, resident of the district, aged more than 12.',
        'The candidate should be affected with both lower limbs and their upper limbs are normal',
        'Page "Assistive Devices", scheme "Tricycles", items 1 and 2', TN_ASSISTIVE, null, TN_NOTE,
      ),
      foldableWheelchair: fact(
        'Foldable wheelchairs are for needy orthopaedically differently abled and paraplegic persons aged above 12 with both lower limbs affected, resident of the district.',
        'Wheel Chairs are given to the needy identified and deserving orthopaedically differently abled and paraplegic persons for their easy mobility.',
        'Page "Assistive Devices", scheme "Foldable Wheel Chairs", items 1 and 2', TN_ASSISTIVE, null, TN_NOTE,
      ),
      batteryWheelchair: fact(
        'Battery operated wheelchairs are for persons affected by muscular dystrophy or tetraplegia. No age, percentage or income condition is printed.',
        'Persons affected by Muscular Dystrophy or Tetra plegia persons.',
        'Page "Special Assistive Devices", scheme "Battery Operated Wheel Chair", item 2', TN_SPECIAL, null, TN_NOTE,
      ),
      cerebralPalsyWheelchair: fact(
        'Modified special wheelchairs are for persons above 12 affected with cerebral palsy, resident of the district.',
        'The persons at the age of above 12, should be affected with Cerebral Palsy and resident of the District / area.',
        'Page "Special Assistive Devices", scheme "Modified Special Wheel Chairs For Persons Affercted With Cerebral Palsy", item 2', TN_SPECIAL, null, TN_NOTE,
      ),
      retrofittedScooter: fact(
        'Retrofitted petrol scooters are for orthopaedically affected persons whose both legs are affected, aged more than 18, who are students, work in private organisations or are self-employed, resident of the district.',
        'Retrofitted petrol scooters are provided for orthopaedically affected persons, whose both legs are affected.',
        'Page "Special Assistive Devices", scheme "Retrofitted Petrol Scooters", items 1 and 2', TN_SPECIAL, null, TN_NOTE,
      ),
      applicationRoute: fact(
        'For each of these schemes the page says the prescribed application is available with the concerned District Differently Abled Welfare Officer, who receives it, and that the National identity card for differently abled is the certificate to be furnished.',
        'Applications are available with concerned District Differently Abled Welfare Officer.',
        'Pages "Assistive Devices" and "Special Assistive Devices", items 3 to 5 of each scheme', TN_ASSISTIVE, null, TN_NOTE,
      ),
      grievanceContact: fact(
        'Grievances are to be addressed to the Technical Officer, Commissionerate for Welfare of the Differently Abled, No. 5 Kamarajar Salai, Chennai 600 005, telephone 044-28444940, as printed on the page. Confirm the number on the official page before calling.',
        'Ph: 044-28444940',
        'Page "Assistive Devices", item 6 of each scheme', TN_ASSISTIVE, null, TN_NOTE,
      ),
    },
    journey: [
      { n: 1, field: 'tricycle', text: 'Match your need with the printed condition: tricycles and foldable wheelchairs for both lower limbs affected (age above 12); battery wheelchairs for muscular dystrophy or tetraplegia.' },
      { n: 2, field: 'applicationRoute', text: 'Collect the prescribed application from the District Differently Abled Welfare Officer in your district and submit it there with the national identity card for differently abled.' },
      { n: 3, field: 'grievanceContact', text: 'For a complaint, write to the Technical Officer at the Chennai address on the page or use the printed telephone number after confirming it.' },
    ],
    notRead: [
      'any year, selection list, income limit or numbers of devices for the current year',
      'the PDF versions of each scheme gist ("Click here to view pdf version")',
      'device prices or specifications for these State devices',
      'whether the State devices are currently being issued (the pages are dated April 2024)',
      'the State disability identity card process',
    ],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the Commissionerate\'s assistive device pages.' }],
  },
];

/** Bytes and SHA-256 of the fetched files the quotes above were checked against on 2026-12-07. Pages can change after this date. */
export const FETCH_EVIDENCE = Object.freeze([
  { url: REVISED_SCHEME_PDF, fetchedOn: LAST_VERIFIED, bytes: 1169668, sha256: '4b5e520c2a834a761aed6083c7c53d17e75e3f22cbbb910d1ea38d31c9ddd367' },
  { url: COMPREHENSIVE_LIST_PDF, fetchedOn: LAST_VERIFIED, bytes: 1696697, sha256: '5b9153b79ac644e1984d923f46f2775c81073c08e7bbf4d283cfd347bb046860' },
  { url: TN_ASSISTIVE, fetchedOn: LAST_VERIFIED, bytes: 46524, sha256: '09c9962a935e10558176d3bc80648ccf33dda5b070d103b4896cfdb7049101d0' },
  { url: TN_SPECIAL, fetchedOn: LAST_VERIFIED, bytes: 40879, sha256: '35b357d88e7440ebe9197bbfad049cd0d727432374fd554cf291cd459f906bf5' },
]);

/** What was searched for and not found or not readable, so no gap is silently filled. */
export const COVERAGE_GAPS = Object.freeze([
  'Only Tamil Nadu\'s department pages were read for State schemes. The Kerala social justice department page for assistive devices returned HTTP 403 and was not read; other States were not searched individually. Absence from this list is not proof that no State scheme exists.',
  'No official page read gives a current-year application window, selection list or camp date for tricycles or wheelchairs.',
  'The ARJUN request form (login needed) and the mobile app were not opened; status tracking, repair and replacement steps for mobility devices are not described in the pages read.',
  'The prices of joystick and folding wheelchairs in the comprehensive list are not recorded because the table layout does not tie them to rows without doubt.',
  'No order continuing ADIP after 31 March 2026 was found.',
]);

export const SAFETY_NOTES = Object.freeze([
  'Motorised tricycles and joystick wheelchairs under ADIP come only through ALIMCO, a National Institute or a CRC. A seller or agent who offers one "under the government scheme" for a fee is not one of them.',
  'The prices in the list are ceilings for agencies, not amounts you pay. Do not pay anyone to "approve" a device or to jump a queue.',
  'Official routes ask for a disability certificate or UDID, an identity card and income proof. Give them only to the agency, the District Differently Abled Welfare Officer or the official portal. Civic Help Setu never collects Aadhaar, OTP, bank details or documents.',
]);

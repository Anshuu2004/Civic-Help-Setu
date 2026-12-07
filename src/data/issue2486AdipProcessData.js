/**
 * @file issue2486AdipProcessData.js
 * @description Source-grounded records for how assistive devices reach a person under the national ADIP scheme (#2486): who
 * implements it, how assessment camps and the other four routes work, what is paid beyond the device, repair, follow-up and
 * the scheme's own stated period. Field-level shape as in the disability-device records (#2477):
 * { value, quote, locator, sourceUrl, publishedOn, publishedNote, lastVerifiedOn }.
 *
 * - `quote` is a short verbatim fragment (25 words or fewer) of the official text read on 2026-12-07. Each quote was machine-checked
 *   against the text extracted from the fetched file (see `FETCH_EVIDENCE` for bytes and SHA-256).
 * - `publishedOn: null` means the source prints no publication date; `publishedNote` says what it does print.
 * - Records are `pending_review`, so no route can be shown as open until a maintainer approves it.
 * - Already on main and NOT repeated here: the 40% disability, UDID, Aadhaar, income bands, 3-year repeat rule and the Rs 15,000
 *   full-cost ceiling (#2439, #2465, #2466), and the school laptop and phone clause (#2477, from the 2 April 2024 text). This data
 *   reads the LATER revision, the Office Memorandum of 26 September 2024, which is the one the department page lists as current.
 */

export const LAST_VERIFIED = '2026-12-07';

const fact = (value, quote, locator, sourceUrl, publishedOn = null, publishedNote = null) => ({
  value, quote, locator, sourceUrl, publishedOn, publishedNote, lastVerifiedOn: LAST_VERIFIED,
});
const withItems = (f, items) => ({ ...f, items });
const route = (extra) => ({ cycle: null, opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, applyUrl: null, ...extra });

export const REVISED_SCHEME_PDF = 'https://cdnbbsr.s3waas.gov.in/s3e58aea67b01fa747687f038dfde066f6/uploads/2024/09/202409271355861874.pdf';
export const COMPREHENSIVE_LIST_PDF = 'https://cdnbbsr.s3waas.gov.in/s3e58aea67b01fa747687f038dfde066f6/uploads/2024/07/20240806576348753.pdf';
export const AGENCIES_2024_25_PDF = 'https://cdnbbsr.s3waas.gov.in/s3e58aea67b01fa747687f038dfde066f6/uploads/2025/12/20251209381487630.pdf';
export const ADIP_PAGE = 'https://depwd.gov.in/en/adip-scheme/';
export const ADIP_DOCS_PAGE = 'https://depwd.gov.in/en/adip/';
export const ARJUN = 'https://adip.depwd.gov.in/';

const OM_DATE = '2024-09-26';

export const ADIP_PROCESS_RECORDS = [
  {
    id: 'adip-2024-revised-scheme-process',
    name: 'ADIP scheme (revision of 26 September 2024): implementing agencies, camps, request routes and follow-up',
    kind: 'scheme',
    assetTypes: ['assistive-device'],
    implementingBody: 'Department of Empowerment of Persons with Disabilities (Divyangjan); devices reach people through Implementing Agencies such as ALIMCO, National Institutes, CRCs and DDRCs',
    coverage: { scope: 'national', states: [] },
    benefitForm: 'in-kind-asset',
    disability: { kinds: ['any'], basisField: 'implementingAgencies' },
    financialYear: null,
    sourceUrl: REVISED_SCHEME_PDF,
    publishedOn: OM_DATE,
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    schemePeriod: { endsOn: '2026-03-31', factField: 'schemePeriod' },
    application: route({
      mode: 'rolling',
      applyUrl: ARJUN,
      note: 'The scheme text names four ways to get a device (district camps, agency headquarters, a mobile app, the ARJUN portal) and states no dates. Its stated period ended on 31 March 2026 and no continuation order for 2026-31 was read, so intake is shown as unverified, never ongoing.',
    }),
    links: [
      { url: REVISED_SCHEME_PDF, role: 'official scheme text, Office Memorandum of 26 September 2024', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200, 17-page PDF.' },
      { url: ADIP_DOCS_PAGE, role: 'official department page listing the scheme documents', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200. Lists the 26/09/2024 revised scheme as the newest scheme text. Page footer prints "Last Updated: 09.12.2025".' },
      { url: ADIP_PAGE, role: 'official department scheme summary page', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200. Footer prints "Last Updated: 10.11.2026" (site-wide footer).' },
      { url: ARJUN, role: 'official request portal (ARJUN)', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200. Only the title was readable without logging in; no form was opened or tried.' },
    ],
    facts: {
      currentRevision: fact(
        'The Office Memorandum dated 26 September 2024 says the revised scheme applies "with immediate effect". It follows the 2 April 2024 memorandum, so where the two differ, the 26 September 2024 text is the later one. The department page lists it as the newest scheme document.',
        'applicable with immediate effect',
        'Office Memorandum dated 26.09.2024, para 2, on the unnumbered cover pages before the scheme text', REVISED_SCHEME_PDF, OM_DATE,
      ),
      schemePeriod: fact(
        'The memorandum places the revision in the period of the 15th Finance Commission, from 01.04.2022 to 31.03.2026, and the scheme text says no liability is to be created beyond that cycle. No order continuing ADIP for the 16th Finance Commission period was found on the pages read, so the position after 31 March 2026 is not confirmed here.',
        'No committed liability to be created beyond 15th Financial Commission',
        'Scheme text, para 14 "Miscellaneous", page 15 of 17', REVISED_SCHEME_PDF, OM_DATE,
      ),
      implementingAgencies: withItems(fact(
        'The scheme runs through Implementing Agencies: ALIMCO, National or Apex Institutes, CRCs, DDRCs and the National Trust under the Social Justice or Health Ministry; registered societies and charitable trusts; Red Cross and autonomous bodies headed by the District Collector; State or national disability corporations; local bodies such as Zila Parishads and Panchayats; registered hospitals recommended by the State or Centre; Nehru Yuva Kendras; and others the department approves.',
        'ALIMCO/National/Apex Institutes/CRCs,/DDRCs/National Trust',
        'Scheme text, para 5.0 "Eligibility of Implementing Agencies", items i to ix, page 3 of 17', REVISED_SCHEME_PDF, OM_DATE,
      ), [
        'ALIMCO, National/Apex Institutes, CRCs, DDRCs, National Trust',
        'Registered societies and their branches',
        'Registered charitable trusts',
        'Indian Red Cross Society and autonomous bodies headed by the District Collector, CEO or District Development Officer',
        'National/State corporations in the field of disabilities',
        'Local bodies such as Zila Parishad, Municipalities and Panchayats',
        'Hospitals registered as separate entities, as recommended by the State/UT/Central Government',
        'Nehru Yuva Kendras',
        'Any other organisation the department approves',
      ]),
      noCommercialSupply: fact(
        'Grant-in-aid is not given for commercial production or supply of aids. A shop or seller that is not an Implementing Agency does not become part of the scheme because it uses its name.',
        'will not be given for commercial production or supply of aids/appliances',
        'Scheme text, para 5.01, page 3 of 17', REVISED_SCHEME_PDF, OM_DATE,
      ),
      fourRoutes: fact(
        'Aids are identified and given in four ways: assessment and distribution camps at district level; the headquarters or regional centres of agencies for people who walk in; a mobile app; and the ARJUN portal. The text says all assessment and distribution activity is carried out through the ARJUN portal.',
        'Through Camp Activity:- Implementing agencies will carry out assessment of beneficiaries in camp mode at district levels',
        'Scheme text, para 10.0 items a to d and Note, page 9 of 17', REVISED_SCHEME_PDF, OM_DATE,
      ),
      campNotice: fact(
        'Before a distribution camp, the agency must tell the District Collector, the BDO, local public representatives, the State Government and the department the date and place. After the camp it must put the list of beneficiaries and aids on the ARJUN portal and on its own website.',
        'before the distribution camp they will inform the District Collector, BDO, local public representatives',
        'Scheme text, para 4.0 "Scope", page 2 of 17', REVISED_SCHEME_PDF, OM_DATE,
      ),
      campDisplay: fact(
        'Camps must display the scheme details and the assistance given, and agencies must put up signboards or banners saying the scheme is run with the help of the Ministry of Social Justice and Empowerment. Local media are to be invited and the camp publicised.',
        'All camps will display the details of the Scheme & assistance received',
        'Scheme text, para 13.0 conditions IX, XI and XIII, page 13 of 17', REVISED_SCHEME_PDF, OM_DATE,
      ),
      requestRouteTiming: fact(
        'For requests made on the portal, the text says eligible beneficiaries should receive aids within 6 months from the date of registration. For requests through the mobile app, the agency nearest the person\'s home takes the required documents at assessment and distributes within six months of registration. The text says the app "will be launched"; whether it has been launched was not checked.',
        'within 6 months from the date of such registration on the Portal',
        'Scheme text, para 10.0 items c and d, page 9 of 17', REVISED_SCHEME_PDF, OM_DATE,
      ),
      repairRoute: fact(
        'The mobile app is described as taking a request for a new device or for repair of an existing device, and the department forwards it to the agency nearest the person\'s residence. Repair through the ARJUN portal is not described in the text read.',
        'or repair of existing devices (existing user)',
        'Scheme text, para 10.0 item c, page 9 of 17', REVISED_SCHEME_PDF, OM_DATE,
      ),
      freeMaintenance: fact(
        'Implementing Agencies must provide free maintenance of the aids they supply, as set out in the comprehensive list of aids. The length of free maintenance is not stated in this paragraph; the earlier April 2024 text said one year.',
        'free of cost maintenance of the aids & assistive devices supplied by them',
        'Scheme text, para 11.0 item i, page 10 of 17', REVISED_SCHEME_PDF, OM_DATE,
      ),
      assessmentBeforeFitting: fact(
        'Aids are to be given after assessment, prescription, fitment and user training by a Rehabilitation Council of India registered rehabilitation professional with an active registration number.',
        'after assessment, prescription, fitment and user training by RCI Registered Rehab Professional with active CRR No',
        'Scheme text, para 8.0, page 8 of 17', REVISED_SCHEME_PDF, OM_DATE,
      ),
      comprehensiveList: fact(
        'The approved aids are those in the comprehensive list notified by the department, treated as the single source of reference. It is on depwd.gov.in and the ARJUN portal. A separate memorandum of 9 July 2024 notified the list, with price ceilings, from 1 July 2024.',
        'This comprehensive list shall be treated as single source of reference',
        'Scheme text, para 8.0, pages 7 to 8 of 17', REVISED_SCHEME_PDF, OM_DATE,
      ),
      travelCost: fact(
        'On top of the aid, travel by rail or bus is admissible for the person and one escort, up to Rs 250 per person however many visits, including for the distribution camp. The person should attend the rehabilitation centre nearest home (the North-East has a stated exception).',
        'subject to a limit of Rs. 250/- per person',
        'Scheme text, para 7.02, page 7 of 17', REVISED_SCHEME_PDF, OM_DATE,
      ),
      boardingLodging: fact(
        'Boarding and lodging at Rs 100 per day is admissible for the beneficiary and one escort only where total income is up to Rs 22,500 per month: up to 15 days for corrective or reconstructive surgery, 5 days for fitting a prosthesis or orthosis, and 5 days for an ear mould.',
        'boarding and lodging expenses at the rate of Rs.100/- per day',
        'Scheme text, para 7.03, page 7 of 17', REVISED_SCHEME_PDF, OM_DATE,
      ),
      surgeryNorms: fact(
        'The scheme includes essential surgical correction before fitting aids: Rs 1,500 for speech and hearing impairment, Rs 3,000 for visual impairment and Rs 15,000 for orthopaedic impairment.',
        'Rs.3,000/- for visually impaired.',
        'Scheme text, para 4.01, page 2 of 17', REVISED_SCHEME_PDF, OM_DATE,
      ),
      topUpFunding: fact(
        'Where an aid costs more than the maximum subsidy, the extra can come from CSR, MP-MLA local area development funds, a State scheme, Panchayat or Municipal funds, the mineral fund or other sources, or from the beneficiary.',
        'Additional funds beyond maximum subsidy limit shall be contributed from CSR/MP LAD FUND',
        'Scheme text, para 7.0 Note (a), page 6 of 17', REVISED_SCHEME_PDF, OM_DATE,
      ),
      publicListAndData: fact(
        'Agencies must upload beneficiary data to the ARJUN portal within 2 days of distribution and display it on their own website. This is the text\'s own transparency step; it does not describe a public search by a beneficiary.',
        'within 02 days of date of distribution of aids and appliances',
        'Scheme text, para 13.0 condition I, page 12 of 17', REVISED_SCHEME_PDF, OM_DATE,
      ),
      grievanceHelpline: fact(
        'The department\'s ADIP page lists the ALIMCO helpline number 1800 180 5129 under "Helpline Numbers". It lists no other ADIP helpline or grievance officer. Check the number on the official page before calling.',
        'ALIMCO: 1800 180 5129',
        'DEPwD page "ADIP Scheme", section "Important Links & Helpline Number"', ADIP_PAGE, null, 'The page prints "last revised on 26.09.2024" in its text; its footer "Last Updated: 10.11.2026" is a site-wide footer.',
      ),
      womenShare: fact(
        'Agencies must see that at least 25% of all beneficiaries are girl children or women, with reservation for SC/ST/OBC as per Government norms. Beneficiaries from anywhere in India may take part in a camp wherever it is held.',
        'at least 25% of the overall beneficiaries need to be girl child/women',
        'Scheme text, para 13.0 condition VIII and Notes 1 and 2, page 13 of 17', REVISED_SCHEME_PDF, OM_DATE,
      ),
    },
    journey: [
      { n: 1, field: 'implementingAgencies', text: 'Find the nearest Implementing Agency (for example a National Institute, CRC, DDRC or ALIMCO centre). Your eligibility facts are in the separate ADIP eligibility and document records.' },
      { n: 2, field: 'fourRoutes', text: 'Choose a route: a district assessment camp, a walk-in visit to an agency, the mobile app, or a request on the ARJUN portal.' },
      { n: 3, field: 'assessmentBeforeFitting', text: 'Expect an assessment and prescription by a registered rehabilitation professional before any device is fitted, followed by user training.' },
      { n: 4, field: 'requestRouteTiming', text: 'For app or portal requests the text expects the device within six months of registration. Note the registration date.' },
      { n: 5, field: 'travelCost', text: 'Ask the agency about travel and boarding payments (Rs 250 travel; Rs 100 a day boarding only up to Rs 22,500 monthly income) before you travel.' },
      { n: 6, field: 'freeMaintenance', text: 'Keep the agency\'s contact for repair; the text requires free maintenance by the agency that supplied the aid.' },
      { n: 7, field: 'grievanceHelpline', text: 'For a complaint, the only helpline the department page lists is the ALIMCO number. Confirm it on the official page.' },
    ],
    notRead: [
      'any order continuing ADIP for 2026-31 (the 16th Finance Commission period)',
      'camp dates and locations for 2026-27',
      'the ARJUN portal request form (login needed; not tried) and the mobile app',
      'status-tracking steps for a request, and how a rejection is corrected or appealed',
      'ALIMCO\'s own website (a .in domain that the official-domain rule does not cover)',
      'the document list, which is in the separate checklist records (#2466)',
    ],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the 26 September 2024 revised scheme text and the DEPwD ADIP pages.' }],
  },
  {
    id: 'adip-implementing-agencies-2024-25',
    name: 'ADIP: implementing agencies that received grants-in-aid in 2024-25 (department list)',
    kind: 'directory',
    assetTypes: ['assistive-device'],
    implementingBody: 'Department of Empowerment of Persons with Disabilities (Divyangjan)',
    coverage: { scope: 'national', states: [] },
    benefitForm: 'in-kind-asset',
    disability: { kinds: ['any'], basisField: 'listTitle' },
    financialYear: '2024-25',
    sourceUrl: AGENCIES_2024_25_PDF,
    publishedOn: '2025-12-09',
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: route({
      mode: 'not_described',
      note: 'This is a list of agencies that received grants in a past year. It is not an application route and is not a statement that any agency runs a camp now.',
    }),
    links: [
      { url: AGENCIES_2024_25_PDF, role: 'official list of agencies receiving grants-in-aid during 2024-25', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200, one-page PDF. The PDF prints no date; the department page lists it as dated 09/12/2025.' },
      { url: ADIP_DOCS_PAGE, role: 'official department page that lists this document', checkedOn: LAST_VERIFIED, result: 'ok', detail: 'HTTP 200.' },
    ],
    facts: {
      listTitle: fact(
        'The department lists the agencies that received grants-in-aid under ADIP during 2024-25. Fund amounts in the PDF are laid out in a way that could not be tied row by row to agencies by text extraction, so no amount is recorded.',
        'List of implementing agencies who received grants-in-aid during 2024-25 under ADIP Scheme',
        'Title line of the one-page PDF', AGENCIES_2024_25_PDF, '2025-12-09', 'The PDF prints no date. The department page "ADIP" lists the document as dated 09/12/2025.',
      ),
      namedBodies: withItems(fact(
        'The list names, among others: Bhagwan Mahaveer Viklang Sahayata Samiti, Jaipur (Rajasthan); Narayan Sewa Sansthan, Udaipur (Rajasthan); and the autonomous bodies NIEPID Secunderabad, AYJNISHD Mumbai, SVNIRTAR Cuttack, NILD Kolkata and ALIMCO Kanpur. It is a list of past grantees, not a camp schedule.',
        'Narayan Sewa Sansthan',
        'Table rows under "Rajasthan" and "Autonomous Bodies"', AGENCIES_2024_25_PDF, '2025-12-09', 'The PDF prints no date. The department page lists the document as dated 09/12/2025.',
      ), [
        'Bhagwan Mahaveer Viklang Sahayata Samiti, Sawai Mansingh Hospital, Jaipur',
        'Narayan Sewa Sansthan, Udaipur',
        'NIEPID, Secunderabad',
        'AYJNISHD, Mumbai',
        'SVNIRTAR, Cuttack',
        'NILD, Kolkata',
        'ALIMCO, Kanpur',
      ]),
    },
    journey: [
      { n: 1, field: 'listTitle', text: 'Use this list only to learn which bodies have been funded to distribute aids. It does not show whether a camp is open.' },
      { n: 2, field: 'namedBodies', text: 'Contact the agency or the district disability office to ask about the next assessment camp. Never pay anyone to put a name on a list.' },
    ],
    notRead: ['the fund amounts per agency', 'any list for 2025-26', 'agency contact details and camp calendars'],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the department list for 2024-25.' }],
  },
];

/** Bytes and SHA-256 of the fetched files the quotes above were checked against on 2026-12-07. Pages can change after this date. */
export const FETCH_EVIDENCE = Object.freeze([
  { url: REVISED_SCHEME_PDF, fetchedOn: LAST_VERIFIED, bytes: 1169668, sha256: '4b5e520c2a834a761aed6083c7c53d17e75e3f22cbbb910d1ea38d31c9ddd367' },
  { url: COMPREHENSIVE_LIST_PDF, fetchedOn: LAST_VERIFIED, bytes: 1696697, sha256: '5b9153b79ac644e1984d923f46f2775c81073c08e7bbf4d283cfd347bb046860' },
  { url: AGENCIES_2024_25_PDF, fetchedOn: LAST_VERIFIED, bytes: 404086, sha256: '5f8d485565f0c6f1fe695f3fbd3724b8829480ae146e7b591bcf1474a9efb0ee' },
  { url: ADIP_PAGE, fetchedOn: LAST_VERIFIED, bytes: 73060, sha256: 'be29b7bbc49f740215e73e236a55206e7ed38f14e7cbee607d1cfc6e5f7917eb' },
  { url: ADIP_DOCS_PAGE, fetchedOn: LAST_VERIFIED, bytes: 112797, sha256: '0d445984e16e14755042d1cf37102bc824e132958b550f134a76acbee2ea7b8c' },
]);

/** What was searched for and not found or not readable, so no gap is silently filled. */
export const COVERAGE_GAPS = Object.freeze([
  'No order continuing ADIP after 31 March 2026 was found on the official pages read. A search for the 2026-31 continuation returned nothing from an official source, so the position after that date is unconfirmed.',
  'No official page read gives camp dates or locations. Camps are organised by Implementing Agencies; ask the nearest agency or the District Collector\'s office.',
  'The ARJUN portal request form needs a login and was not opened. The mobile app was not found or checked.',
  'Status tracking, rejection, correction and appeal steps for an ADIP request are not described in the scheme text read.',
  'The 26 September 2024 text and the 2 April 2024 text differ (for example in the age limit for repeat help to children and in the maintenance wording). Other PRs may quote the April text; this data quotes the later one.',
]);

export const SAFETY_NOTES = Object.freeze([
  'The scheme text and department page read mention no fee or agent. Do not pay anyone to put you on a list, to "approve" an application or to give a device faster.',
  'Official routes ask for a disability certificate or UDID, Aadhaar and an income proof. Give them only to the Implementing Agency at assessment or on the official ARJUN portal. Civic Help Setu never collects Aadhaar, OTP, bank details or documents.',
  'A genuine camp is announced to the District Collector and local officials and shows scheme details and the Ministry\'s name. Absence of these signs is a reason to ask the district disability office, not proof of fraud.',
]);

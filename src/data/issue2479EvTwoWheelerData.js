/**
 * @file issue2479EvTwoWheelerData.js
 * @description Source-grounded records for electric two-wheeler purchase incentives: PM E-DRIVE (central), the Delhi Electric Vehicles
 * Policy 2026 and the Uttar Pradesh EV policy 2022 (#2479).
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from the
 * PM E-DRIVE portal (Ministry of Heavy Industries), two Gazette of India notifications posted on it, a PIB backgrounder, the Delhi
 * Transport Department site (the notified Delhi policy and its operational guidelines) and the Invest UP policy page. `quote` is a
 * short verbatim phrase (25 words or fewer) machine-checked against the fetched text. `publishedOn: null` means no date is printed;
 * `dateBasis` then says what is printed. All records are `pending_review`.
 *
 * These are PURCHASE INCENTIVES on a vehicle you buy. They are not free scooters. The incentive is applied at the dealer (PM E-DRIVE)
 * or claimed on a portal after registration (Delhi); no source read gives a vehicle free of charge.
 *
 * Not read or not stated: the Hindi text of the UP extension order (the PDF text could not be extracted), the Gazette tables for the
 * 10 Aug 2026 PM E-DRIVE amendment (only the legible clauses are quoted), state schemes other than Delhi and Uttar Pradesh, and any
 * dealer-level price list. Anything not read from an official page is absent, not invented.
 */

export const VERIFIED = '2026-12-07';

const PMED_HOME = 'https://pmedrive.heavyindustries.gov.in/';
const PMED_FAQ = 'https://pmedrive.heavyindustries.gov.in/FAQs';
const PMED_NOTIF = 'https://pmedrive.heavyindustries.gov.in/policy_document';
const PMED_AUG26 = 'https://pmedrive.heavyindustries.gov.in/docs/policy_document/Gazette%20Notification%2010%2008%202026%20on%20enhancement%20of%20Outlay%2011900%20cr.pdf';
const PMED_MAR26 = 'https://pmedrive.heavyindustries.gov.in/docs/policy_document/2026-03-27%20e-rickshaw%20&%20e-2w%20extension%20notification.pdf';
const PMED_SUPPORT = 'https://pmedrive.heavyindustries.gov.in/support';
const PIB_BACKGROUNDER = 'https://www.pib.gov.in/PressReleseDetailm.aspx?PRID=2317890&reg=48&lang=2';
const PIB_BACKGROUNDER_PDF = 'https://static.pib.gov.in/WriteReadData/specificdocs/documents/2026/oct/doc_10062_20261001_19244601.pdf';
const DL_POLICY = 'https://transport.delhi.gov.in/sites/default/files/Transport/marquee-files/delhi_ev_policy_2026-30.pdf';
const DL_GUIDE = 'https://transport.delhi.gov.in/sites/default/files/Transport/circulars-orders/operating_guidelines.pdf';
const DL_HOME = 'https://transport.delhi.gov.in/';
const UP_POLICY = 'https://invest.up.gov.in/uttar-pradesh-electric-vehicle-manufacturing-policy-2022/';

const fact = (value, sourceUrl, publishedOn, dateBasis, locator, quote) => ({
  value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn: VERIFIED,
});
const printed = (value, url, iso, basis, locator, quote) => fact(value, url, iso, basis, locator, quote);
const undated = (value, url, locator, quote) => fact(value, url, null, 'No publication date printed on the page; read on the verification date.', locator, quote);

export const BENEFIT_TYPES = Object.freeze({
  'purchase-incentive': 'A reduction in the price of a vehicle you buy, or a payment after you buy it. You still buy the vehicle.',
  concession: 'You pay a reduced tax or fee rather than nothing.',
  'in-kind': 'You receive the item itself, free of charge, instead of money.',
  grant: 'Money given for a purpose; not paid back.',
  loan: 'Money you must repay. A subsidy may reduce its cost.',
  service: 'Training, registration or a helpline rather than money or goods.',
});

export const SAFETY_WARNINGS = Object.freeze([
  'An electric two-wheeler incentive is a discount on a vehicle you buy. It is not a free scooter. Messages offering a "free electric scooty" for a fee or a form are not from these schemes.',
  'The incentive reaches you through the dealer (PM E-DRIVE) or the Transport Department portal (Delhi). Do not pay an agent to "get" a subsidy.',
  'Official portals may ask for Aadhaar authentication on their own pages. Official offices never ask for OTPs, passwords or bank PINs over a call or a forwarded link.',
  'This service does not collect Aadhaar, bank details, OTPs or original documents. Show originals only at the dealer or the official office.',
]);

/** Official links labelled by purpose. HTTP status was read on 2026-12-07 with certificate checks on. */
export const OFFICIAL_LINKS = Object.freeze([
  { url: PMED_HOME, purpose: 'PM E-DRIVE portal: scheme information, notifications, models and FAQs. Not a registration form for buyers; the incentive is applied at the dealer.', httpStatusOn20261207: 200 },
  { url: PMED_NOTIF, purpose: 'PM E-DRIVE scheme notifications, dated list. Information page, not a registration form.', httpStatusOn20261207: 200 },
  { url: PMED_SUPPORT, purpose: 'PM E-DRIVE support page with an office-hours phone number and a technical-support email. Contact page, not a registration form.', httpStatusOn20261207: 200 },
  { url: DL_HOME, purpose: 'Delhi Transport Department: the notified Delhi EV policy and operational guidelines. Information page, not a registration form; the subsidy application is on the Delhi EV subsidy portal named on this site, which was not opened.', httpStatusOn20261207: 200 },
  { url: UP_POLICY, purpose: 'Invest UP page for the Uttar Pradesh EV policy 2022 and related orders. Information page, not a registration form.', httpStatusOn20261207: 200 },
  { url: 'https://www.myscheme.gov.in/', purpose: 'Discovery and verification of central and state schemes. Not a registration form.', httpStatusOn20261207: 200 },
]);

/** Differences between sources, kept visible so an old page is not mistaken for the current rule. */
export const SOURCE_CONFLICTS = Object.freeze([
  {
    id: 'pm-e-drive-faq-terminal-date',
    recordId: 'pm-e-drive-e2w-purchase-incentive',
    summary: 'The PM E-DRIVE FAQ page still says EVs registered after the terminal date "currently 31st September 2024" are not eligible. That page is undated and out of date: the scheme was extended, so do not use that line.',
    sourceUrl: PMED_FAQ,
    quote: 'EVs registered after the scheme\'s terminal date (currently 31st September 2024) are not eligible for incentives.',
  },
  {
    id: 'pm-e-drive-e2w-terminal-date',
    recordId: 'pm-e-drive-e2w-purchase-incentive',
    summary: 'A 27 March 2026 Gazette notification set the e-2W terminal date at 31 July 2026. A 10 August 2026 notification then states 31 March 2028 as the terminal date for all segments (the e-3W L5 segment closed on 26 December 2025). The later notification is used here; its tables were not fully legible, so the rate is quoted from the October 2026 PIB backgrounder.',
    sourceUrl: PMED_AUG26,
    quote: 'Since 31st March 2028 is the terminal date for all segments under the Scheme',
    earlierSourceUrl: PMED_MAR26,
    earlierQuote: 'the terminal date for registered e-2W shall be 31st July 2026',
  },
  {
    id: 'delhi-year-1-rate-mapping',
    recordId: 'delhi-ev-policy-2026-e2w',
    summary: 'The Delhi policy table prints three year-wise rates; the text extraction puts the first rate beside the "Year 2" label. The rates are listed in the printed order (first, second, third year after notification). Confirm the year-to-rate mapping on the notified PDF before relying on it.',
    sourceUrl: DL_POLICY,
    quote: '10,000 per kWh, up to a maximum of 30,000',
  },
  {
    id: 'up-policy-period-ended',
    recordId: 'up-ev-policy-2022-two-wheeler-relief',
    summary: 'The UP policy page gives 100% road tax and registration fee relief for 3 years from policy notification (page entry dated Oct 14, 2022) and a one-year purchase subsidy. Its latest dated item is an Aug 2024 extension notification whose Hindi PDF text could not be read. Whether any relief still applies in December 2026 is not confirmed.',
    sourceUrl: UP_POLICY,
    quote: '@100% on any EV purchased & registered in UP over a period of 3years from policy notification',
  },
]);

export const NOT_FOUND = Object.freeze([
  { item: 'A "free electric scooty" scheme', state: 'not_found', note: 'None found in the sources read; all benefits found are purchase incentives or tax relief.' },
  { item: 'Per-model list of eligible two-wheelers with prices', state: 'not_read', note: 'The PM E-DRIVE Models page lists approved OEMs and models; it was not copied here. Check the dealer and the portal list.' },
  { item: 'Other states\' e-2W incentives and road-tax relief', state: 'not_read', note: 'Only Delhi and Uttar Pradesh were read. Ask the state Transport Department or the dealer.' },
  { item: 'PM E-DRIVE buyer helpline other than the support page', state: 'not_found', note: 'The support page lists an office-hours phone number and a technical-support email for the portal.' },
]);

export const EV_TWO_WHEELER_RECORDS = [
  {
    id: 'pm-e-drive-e2w-purchase-incentive',
    name: 'PM E-DRIVE: demand incentive for registered electric two-wheelers (central)',
    kind: 'central_scheme',
    scheme: 'PM E-DRIVE',
    benefitType: 'purchase-incentive',
    regions: ['central'],
    audiences: ['e2w-buyer'],
    administeringBody: 'Ministry of Heavy Industries, Government of India (portal run with IFCI Ltd.)',
    geographicCoverage: 'Nationwide',
    programme: { period: '2024-04-01 to 2028-03-31', statusKnownOn: '2026-10-01', historical: false },
    application: {
      route: 'dealer_at_purchase',
      selfRegistration: 'not_available',
      window: null,
      note: 'The buyer does not apply separately. At purchase the scheme portal generates an e-Voucher, the buyer signs it and gives it to the dealer, and the dealer uploads it. The scheme is fund-limited and has a terminal date, so check with the dealer that incentive is still being given. No application window is printed; applications window: not announced.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [
      { directory: '#2461', id: 'rajasthan-kalibai-bheel-scooty', note: 'The free-scooty record in the student asset directory is an in-kind benefit for students; it is a different kind of benefit from this purchase incentive.' },
      { directory: '#2464', id: null, note: 'Fake free laptop/phone/scooty claim checker (issue2464FakeSchemeScamService).' },
    ],
    journey: [
      { step: 1, text: 'Choose a model that the scheme lists as approved and priced within the ex-factory limit. Ask the dealer to confirm in writing that the model qualifies.', basis: 'exFactoryLimit' },
      { step: 2, text: 'At purchase the scheme portal generates an e-Voucher after Aadhaar face authentication. This happens on the official portal at the dealer; do not share an OTP with anyone else.', basis: 'eVoucher' },
      { step: 3, text: 'Sign the e-Voucher and hand it to the dealer. The incentive is taken off the price you pay.', basis: 'dealerProcess' },
      { step: 4, text: 'Questions about the portal: use the support page phone and email. Corrections to your record go through the dealer and the portal support.', basis: 'support' },
    ],
    documents: {
      listed: true,
      items: [
        { doc: 'Aadhaar authentication linked to your mobile number (done on the official portal at purchase)', conditional: false, basis: 'individualRule' },
      ],
      note: 'The sources read name no paper documents for the buyer beyond the Aadhaar authentication on the portal. Nothing is requested or collected here.',
    },
    facts: {
      incentiveRate: printed(
        'Registered e-2Ws receive an incentive of Rs 2,500 per kWh, capped at Rs 5,000 per vehicle. This applies to vehicles priced up to Rs 1.5 lakh ex-factory. The incentive is a purchase discount, not a free vehicle.',
        PIB_BACKGROUNDER, '2026-10-01', 'Printed on the page: "Posted On: 01 OCT 2026 7:17PM".',
        'Section "Breaking Down PM E-DRIVE Scheme"',
        'Registered e-2Ws receive an incentive of ₹2,500/kWh (capped at ₹5,000 per vehicle).',
      ),
      exFactoryLimit: printed(
        'The rate applies to vehicles priced up to Rs 1.5 lakh ex-factory. The Gazette also limits the incentive to the stated amount or 15% of the ex-factory price, whichever is lower.',
        PIB_BACKGROUNDER, '2026-10-01', 'Printed on the page: "Posted On: 01 OCT 2026 7:17PM".',
        'Section "Breaking Down PM E-DRIVE Scheme"',
        'This applies to vehicles priced up to ₹1.5 lakh ex-factory',
      ),
      fifteenPercent: printed(
        'The incentive is limited to the per-kWh amount or 15% of the ex-factory price, whichever is lower.',
        PMED_AUG26, '2026-08-10', 'Printed in the Gazette: "New Delhi, the 10th August, 2026".',
        'Notification S.O. 4424(E), footnote *1 to the table in para 3',
        'The incentive shall be limited to as specified above or 15% of ex-factory price of e-2W/ e-3W, whichever is lower.',
      ),
      target: printed(
        'The scheme aims to support 45.79+ lakh registered e-2Ws with Rs 2,767 crore of fund support.',
        PIB_BACKGROUNDER, '2026-10-01', 'Printed on the page: "Posted On: 01 OCT 2026 7:17PM".',
        'Section "Breaking Down PM E-DRIVE Scheme"',
        'The scheme aims to support 45.79+ lakh registered e-2Ws.',
      ),
      terminalDate: printed(
        'The terminal date for all segments is 31 March 2028 and the last date to submit any claim to the Ministry is 31 December 2027. The scheme is fund-limited, so it can close earlier.',
        PMED_AUG26, '2026-08-10', 'Printed in the Gazette: "New Delhi, the 10th August, 2026".',
        'Notification S.O. 4424(E), para 5',
        'the last date for submission of any claim to MHI/PMA for any scheme component shall be 31st December 2027.',
      ),
      fundLimited: printed(
        'If funds for the scheme or a sub-component run out before the terminal date, it is closed and no further claims are entertained.',
        PMED_AUG26, '2026-08-10', 'Printed in the Gazette: "New Delhi, the 10th August, 2026".',
        'Notification S.O. 4424(E), para 5',
        'In case the funds for the Scheme or its relevant sub-components are exhausted prior to the terminal date',
      ),
      notificationList: undated(
        'The portal lists the notification "Enhancement of Scheme outlay and extension of timeline for e-2Ws", released 10 August 2026, as the latest e-2W notification.',
        PMED_NOTIF, 'Scheme Notifications table, row 3',
        'Enhancement of Scheme outlay and extension of timeline for e-2Ws 10th August 2026',
      ),
      eligibleVehicles: undated(
        'Only e-2Ws with advanced batteries qualify. Both commercial and privately or corporately owned registered e-2Ws are eligible.',
        PMED_HOME, 'Home page, Two Wheelers panel',
        'Both commercial and privately or corporately owned registered e-2Ws will be eligible for the scheme.',
      ),
      advancedBattery: undated(
        'Only e-2Ws equipped with advanced batteries qualify for the demand incentive.',
        PMED_HOME, 'Home page, Two Wheelers panel',
        'Only e-2Ws equipped with advanced batteries will qualify for the demand incentive.',
      ),
      individualRule: undated(
        'Only one electric vehicle of a specific category per individual qualifies. Aadhaar authentication linked to the mobile number is needed; each mobile number can be used once. (This FAQ page is undated and parts are out of date; see the source conflicts.)',
        PMED_FAQ, 'FAQ, "Beneficiaries of the Scheme"',
        'Only one electric vehicle (EV) of a specific category per individual will qualify for incentives.',
      ),
      governmentExclusion: undated(
        'Vehicles bought by any Central or State Government department or agency are not eligible for the demand incentive.',
        PMED_FAQ, 'FAQ, "Beneficiaries of the Scheme"',
        'EVs purchased by any Central/State Government department or government agency are not eligible for demand incentives.',
      ),
      resoldExclusion: undated(
        'Resold EVs are not eligible. Only the original purchase qualifies.',
        PMED_FAQ, 'FAQ, "Incentives for Resold EVs"',
        'Resold EVs are not eligible for incentives.',
      ),
      eVoucher: printed(
        'At purchase the scheme portal generates an Aadhaar face-authenticated e-KYC e-Voucher and sends a download link to the buyer\'s registered mobile number.',
        PIB_BACKGROUNDER_PDF, '2026-10-01', 'The document prints "October 01, 2026" under its title.',
        'Section "Digital incentive delivery via PM E-DRIVE"',
        'The Scheme portal generates an Aadhaar Face- authenticated e-KYC e-Voucher at the time of purchase.',
      ),
      dealerProcess: printed(
        'The buyer signs the e-Voucher and gives it to the dealer, who signs and uploads it on the portal. The buyer gets the incentive as an upfront reduction in the price; the Ministry later reimburses the manufacturer.',
        PIB_BACKGROUNDER_PDF, '2026-10-01', 'The document prints "October 01, 2026" under its title.',
        'Section "Digital incentive delivery via PM E-DRIVE"',
        'The buyer signs the e-Voucher and submits it to the dealer to avail the demand incentive under the scheme.',
      ),
      support: undated(
        'The support page gives an office-hours phone number and a technical-support email run by IFCI Ltd. for the portal.',
        PMED_SUPPORT, 'Support page, "For Support"',
        'Office Timings – 09:45 AM – 05:45 PM (on Working Days)',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the PM E-DRIVE portal, two Gazette notifications and a PIB backgrounder.' }],
  },
  {
    id: 'delhi-ev-policy-2026-e2w',
    name: 'Delhi Electric Vehicles Policy 2026: e-two-wheeler purchase incentive, scrapping bonus and road tax relief',
    kind: 'state_scheme',
    scheme: 'Delhi Electric Vehicles Policy 2026',
    benefitType: 'purchase-incentive',
    regions: ['delhi'],
    audiences: ['e2w-buyer'],
    administeringBody: 'Transport Department, Government of NCT of Delhi (EV Cell)',
    geographicCoverage: 'NCT of Delhi',
    programme: { period: '2026-07-01 to 2030 (four years)', statusKnownOn: '2026-07-08', historical: false },
    application: {
      route: 'online_portal_after_registration',
      selfRegistration: 'portal_named_not_opened',
      window: null,
      note: 'After the vehicle is registered in Delhi, the buyer applies on the Transport Department\'s designated portal within 30 days of the Registration Certificate. This is a rolling per-purchase deadline, not a calendar window; the portal itself was not opened here. Applications window: not announced as a calendar date.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [
      { directory: '#2479', id: 'pm-e-drive-e2w-purchase-incentive', note: 'The central PM E-DRIVE incentive is a separate benefit with its own rules; whether the two can be combined is not stated in the sources read.' },
    ],
    journey: [
      { step: 1, text: 'Buy an approved electric two-wheeler from an authorised dealer in Delhi, priced at or below Rs 2.25 lakh ex-showroom, and register it in Delhi. Only models approved and empanelled by the Committee qualify.', basis: 'priceCap' },
      { step: 2, text: 'Within 30 days of the Registration Certificate being generated, apply on the Transport Department\'s designated portal.', basis: 'applyWithin30Days' },
      { step: 3, text: 'The District Transport Office checks the application and documents, and can send a deficiency notice that you answer on the portal within 7 working days.', basis: 'dtoVerification' },
      { step: 4, text: 'The incentive is paid through the Aadhaar Based Payment System within 60 days of submission, if all requirements are met. Status comes through the portal and SMS.', basis: 'disbursal' },
      { step: 5, text: 'For a problem, write to the EV Policy grievance email or use the helpline displayed on the portal. A grievance is acknowledged in 3 working days and disposed of in 7.', basis: 'grievance' },
    ],
    documents: {
      listed: true,
      items: [
        { doc: 'Aadhaar card (the form asks for the number and the Aadhaar-linked mobile)', conditional: false, basis: 'documentsEnclosed' },
        { doc: 'Registration Certificate (RC)', conditional: false, basis: 'documentsEnclosed' },
        { doc: 'Voter ID card', conditional: false, basis: 'documentsEnclosed' },
        { doc: 'Tax invoice for the vehicle', conditional: false, basis: 'documentsEnclosed' },
        { doc: 'Any other document the Transport Department requires', conditional: true, basis: 'documentsEnclosed' },
      ],
      note: 'This is the document list printed on the official individual-applicant form. Companies and firms have a separate form. Nothing is collected here; give documents only on the official portal.',
    },
    facts: {
      inForce: printed(
        'The Lieutenant Governor notified the Delhi Electric Vehicles Policy, 2026 with effect from 1 July 2026. It runs four years (2026 to 2030).',
        DL_POLICY, '2026-06-30', 'Printed in the Delhi Gazette: "Delhi, the 30th June, 2026".',
        'Notification, para 1 and clause 1.1',
        'notifies the Delhi Electric Vehicles Policy, 2026 with effect from 01.07.2026',
      ),
      priceCap: printed(
        'Eligibility: the ex-showroom price of the electric two-wheeler must not exceed Rs 2.25 lakh.',
        DL_POLICY, '2026-06-30', 'Printed in the Delhi Gazette: "Delhi, the 30th June, 2026".',
        'Clause 4.2.1',
        'The ex-showroom price of the electric two-wheeler shall not exceed INR 2.25 lakh.',
      ),
      incentiveRate: printed(
        'Year-wise rates in the printed order: Rs 10,000 per kWh up to Rs 30,000; Rs 6,600 per kWh up to Rs 20,000; Rs 3,300 per kWh up to Rs 10,000, for registrations in the first, second and third year after notification. Applies to plug-in and battery-swapping models. Check the year mapping on the PDF.',
        DL_POLICY, '2026-06-30', 'Printed in the Delhi Gazette: "Delhi, the 30th June, 2026".',
        'Clause 4.2.2, incentive table',
        '10,000 per kWh, up to a maximum of 30,000',
      ),
      residencyDbt: printed(
        'Purchase incentives are paid by direct benefit transfer to buyers who are residents of NCT of Delhi, for a vehicle bought and registered in Delhi.',
        DL_POLICY, '2026-06-30', 'Printed in the Delhi Gazette: "Delhi, the 30th June, 2026".',
        'Clause 4.1.1',
        'disbursed through direct benefit transfer to individual buyer/ proprietary firms/ agencies/ companies being residents of NCT of Delhi',
      ),
      modelApproval: printed(
        'Only models approved and empanelled by the Model Approval Committee are eligible for the purchase incentive.',
        DL_POLICY, '2026-06-30', 'Printed in the Delhi Gazette: "Delhi, the 30th June, 2026".',
        'Clause 4.1.2',
        'Only models approved and empanelled by the Committee shall be eligible',
      ),
      applyWithin30Days: printed(
        'Apply within 30 days of the Registration Certificate being generated.',
        DL_GUIDE, '2026-07-08', 'The Transport Department page lists the guidelines with "Date: 08-07-2026"; the document header carries a date of 02.07.2026 in spaced characters.',
        'Operational Guidelines, clause 17.1',
        'shall submit an application through the designated portal within thirty (30) days from the date of generation of the Registration Certificate (RC).',
      ),
      dtoVerification: printed(
        'The District Transport Office verifies the application and documents. A deficiency is communicated on the portal and the applicant has 7 working days to answer.',
        DL_GUIDE, '2026-07-08', 'The Transport Department page lists the guidelines with "Date: 08-07-2026"; the document header carries a date of 02.07.2026 in spaced characters.',
        'Operational Guidelines, clause 18.1 and 18.3',
        'the concerned DTO shall verify the application and supporting documents',
      ),
      disbursal: printed(
        'Individuals are paid through the Aadhaar Based Payment System within 60 days of submission, subject to verification.',
        DL_GUIDE, '2026-07-08', 'The Transport Department page lists the guidelines with "Date: 08-07-2026"; the document header carries a date of 02.07.2026 in spaced characters.',
        'Operational Guidelines, clauses 19.2 and 19.4',
        'Purchase incentives for individual applicants shall be disbursed through the Aadhaar Based Payment System (ABPS).',
      ),
      statusTracking: printed(
        'Application status, deficiencies, approval, rejection and disbursal are communicated on the portal and by SMS to the registered mobile number.',
        DL_GUIDE, '2026-07-08', 'The Transport Department page lists the guidelines with "Date: 08-07-2026"; the document header carries a date of 02.07.2026 in spaced characters.',
        'Operational Guidelines, clause 19.5',
        'through the designated portal and through SMS alerts on the registered mobile number of the applicant',
      ),
      reapply: printed(
        'A rejected applicant may submit a fresh application if otherwise eligible.',
        DL_GUIDE, '2026-07-08', 'The Transport Department page lists the guidelines with "Date: 08-07-2026"; the document header carries a date of 02.07.2026 in spaced characters.',
        'Operational Guidelines, clause 19.6',
        'Rejection of an application shall not preclude an applicant from submitting a fresh application',
      ),
      documentsEnclosed: printed(
        'The individual-applicant form lists: Aadhaar card, Registration Certificate, Voter ID card and any other document the Transport Department requires, plus the tax invoice in the vehicle details.',
        DL_GUIDE, '2026-07-08', 'The Transport Department page lists the guidelines with "Date: 08-07-2026"; the document header carries a date of 02.07.2026 in spaced characters.',
        'Annexure IX (Application for Purchase Incentive, Individual), Part C',
        'Any other document required by the Transport Department',
      ),
      residentDeclaration: printed(
        'The applicant declares that they are a resident of NCT of Delhi and the lawful purchaser and registered owner.',
        DL_GUIDE, '2026-07-08', 'The Transport Department page lists the guidelines with "Date: 08-07-2026"; the document header carries a date of 02.07.2026 in spaced characters.',
        'Annexure IX, Part D',
        'I am a resident of the National Capital Territory of Delhi.',
      ),
      noTransfer: printed(
        'A vehicle that gets the purchase incentive cannot get a No Objection Certificate to transfer or re-register in another State or UT for three years from the notification of the policy.',
        DL_POLICY, '2026-06-30', 'Printed in the Delhi Gazette: "Delhi, the 30th June, 2026".',
        'Clause 4.1.4',
        'shall not be eligible for issuance of a No Objection Certificate (NoC) for transfer or re-registration in another State/UT',
      ),
      scrapping: printed(
        'A scrapping incentive of Rs 10,000 on buying a new electric two-wheeler within six months of the Certificate of Deposit, for scrapping a Delhi-registered BS-IV or older two-wheeler.',
        DL_POLICY, '2026-06-30', 'Printed in the Delhi Gazette: "Delhi, the 30th June, 2026".',
        'Clause 4.6.1',
        'A scrapping incentive of 10,000 shall be provided upon purchase of a new electric vehicle',
      ),
      roadTax: printed(
        'All EVs bought and registered in Delhi during the policy period get 100% road tax exemption for the life of the vehicle and a registration fee exemption.',
        DL_POLICY, '2026-06-30', 'Printed in the Delhi Gazette: "Delhi, the 30th June, 2026".',
        'Clause 4.7.1',
        'shall be granted 100% exemption from road tax throughout the life of the vehicle and registration fees',
      ),
      petrolPhaseOut: printed(
        'From 1 April 2028 only electric two-wheelers can be newly registered in Delhi.',
        DL_POLICY, '2026-06-30', 'Printed in the Delhi Gazette: "Delhi, the 30th June, 2026".',
        'Clause 8.2.1',
        'From 01 April 2028, only electric two-wheelers shall be permitted for new registration in the NCT of Delhi.',
      ),
      grievance: printed(
        'Grievances go to an EV Policy email address or a helpline displayed on the portal; they are acknowledged within 3 working days and disposed of within 7 working days, then escalated to the Joint Commissioner (Electric Vehicles).',
        DL_GUIDE, '2026-07-08', 'The Transport Department page lists the guidelines with "Date: 08-07-2026"; the document header carries a date of 02.07.2026 in spaced characters.',
        'Operational Guidelines, clauses 23.1 to 23.6',
        'may submit a grievance by email at evpolicy2026@gmail.com or through the dedicated helpline notified by the Transport Department',
      ),
      portalNamed: undated(
        'The Transport Department home page names a "Delhi EV Subsidy Portal" among its services and lists the Delhi EV policy (1 July 2026) and the centralized operating guidelines (8 July 2026).',
        DL_HOME, 'Home page, "Our Services" and "Latest News"',
        'Centralized operating guidelines- Delhi EV policy Date : 08-07-2026',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the notified Delhi policy and the Transport Department operational guidelines.' }],
  },
  {
    id: 'up-ev-policy-2022-two-wheeler-relief',
    name: 'Uttar Pradesh EV Manufacturing and Mobility Policy 2022: road tax and registration relief, one-year purchase subsidy',
    kind: 'state_scheme',
    scheme: 'Uttar Pradesh EV policy 2022',
    benefitType: 'concession',
    regions: ['uttar-pradesh'],
    audiences: ['e2w-buyer'],
    administeringBody: 'Government of Uttar Pradesh (Invest UP page; Transport Department for implementation)',
    geographicCoverage: 'Uttar Pradesh',
    programme: { period: '3 years from policy notification (page entry dated 2022-10-14)', statusKnownOn: '2024-08-22', historical: false },
    application: {
      route: 'not_stated',
      selfRegistration: 'not_found',
      window: null,
      note: 'The policy page does not describe how a buyer claims the relief. The one-time purchase subsidy was valid for one year from notification. Whether any relief applies in December 2026 is not confirmed; ask the UP Transport Department or the dealer.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [],
    journey: [
      { step: 1, text: 'Do not assume the 2022 relief still applies. The policy page is dated 2022 with an extension notice of August 2024 whose text was not readable.', basis: 'roadTaxRelief' },
      { step: 2, text: 'Ask the dealer or the UP Transport Department office whether road tax and registration fee relief currently applies to your vehicle.', basis: 'roadTaxRelief' },
    ],
    documents: { listed: false, note: 'No document list is given on the page read.' },
    facts: {
      roadTaxRelief: printed(
        'Road tax and registration fee relief of 100% for any EV bought and registered in UP over 3 years from policy notification. This period has run out unless an extension is confirmed.',
        UP_POLICY, '2022-10-14', 'The page prints "Last Updated On – Oct 14, 2022" against the policy document download.',
        'Section "For Adoption"',
        '@100% on any EV purchased & registered in UP over a period of 3years from policy notification',
      ),
      purchaseSubsidy: printed(
        'One-time purchase subsidy for 2-wheeler EVs: 15% of ex-factory cost up to Rs 5,000 per vehicle within a budget limit, valid for 1 year from notification.',
        UP_POLICY, '2022-10-14', 'The page prints "Last Updated On – Oct 14, 2022" against the policy document download.',
        'Section "Purchase Subsidy Scheme"',
        '2-Wheeler EV: @15% of ex-factory cost upto Rs 5000 per vehicle',
      ),
      extensionNotice: printed(
        'The page lists a notification titled "Notification of Purchase Incentive Extension of EV Policy" dated August 2024. Its Hindi PDF text could not be read, so its terms are not stated.',
        UP_POLICY, '2024-08-22', 'The page prints "Last Updated On – August 22, 2024" against this entry.',
        'Section "Policy and GO\'s"',
        'Notification of Purchase Incentive Extension of EV Policy',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the Invest UP policy page.' }],
  },
];

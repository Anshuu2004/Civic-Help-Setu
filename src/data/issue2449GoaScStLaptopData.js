/**
 * @file issue2449GoaScStLaptopData.js
 * @description Source-grounded records for the Goa scheme "Providing Free Laptops to meritorious students belonging to Scheduled
 * Tribe (ST) & Scheduled Caste (SC) Communities" (#2449): the 2022 notification, the 2025-26 application cycle as the Info Tech
 * Corporation of Goa (ITG) publishes it, and the Goa CM Scholarship portal listing.
 *
 * Complements, and does not repeat, the document checklist record `goa-sc-st-class-x-laptop-2025-26` of #2466. This file adds what
 * that record does not hold: the notification's rules and funding, the rule that changed since the notification, the ranking rule,
 * the contacts, the three published document lists side by side, and the status of the cycle.
 *
 * Fact shape: { value, quote, quoteBasis, locator, sourceUrl, publishedOn, dateBasis, lastVerifiedOn } (the fields of the #2475 and
 * #2535 engines). `quote` is a short verbatim fragment (25 words or fewer).
 * - `quoteBasis: 'machine_checked_text'` means the quote was matched by script against the text extracted from the fetched file on
 *   2026-12-07 (see FETCH_EVIDENCE).
 * - `quoteBasis: 'visual_read_scanned_pdf'` means the source is a scanned image with no text layer, so the page was read by eye and
 *   the quote could not be machine-matched.
 * - `publishedOn: null` means no date is printed; `dateBasis` then says what the source does print.
 * All records are `pending_review`. No record carries an opening or closing date, because none is printed in any source read.
 */

export const LAST_VERIFIED = '2026-12-07';

const ITG_PAGE = 'https://infotech.goa.gov.in/offerings/other-services/laptop-scheme-for-sc-st';
const ITG_INSTRUCTIONS = 'https://infotech.goa.gov.in/uploads/laptop-scheme-for-sc-st/1785826350646-Instructions_Laptop_Scheme.pdf';
const ITG_CONSENT = 'https://infotech.goa.gov.in/uploads/laptop-scheme-for-sc-st/1785826454076-Consent_Form_Annexure_I.pdf';
const ITG_NOTIFICATION = 'https://infotech.goa.gov.in/uploads/laptop-scheme-for-sc-st/1793186209348-laptop_sceme_notification.pdf';
const CM_PORTAL = 'https://cmscholarship.goa.gov.in/SchemesDetails.aspx';

const TEXT = 'machine_checked_text';
const VISUAL = 'visual_read_scanned_pdf';

const ITG_BASIS = 'No scheme date is printed. The site footer shows a site-wide "Last Updated" date that is not specific to this scheme and is not used.';
const INSTR_BASIS = 'The document prints no date; it states Academic Year 2025-26 for the marksheet.';
const NOTIF_BASIS = 'Handwritten date after "Dated:" with day 25 and year 2022; the month digit is not legible. The text cites a Cabinet decision of 20/07/2022, so it was issued after that.';
const CM_BASIS = 'The page prints no publication or update date.';

const fact = (value, quote, quoteBasis, locator, sourceUrl, publishedOn, dateBasis) => ({
  value, quote, quoteBasis, locator, sourceUrl, publishedOn, dateBasis, lastVerifiedOn: LAST_VERIFIED,
});
const withItems = (f, items) => ({ ...f, items });

const noWindow = { opensOn: null, closesOn: null, noticeUrl: null, noticeDate: null, applyUrl: null };

export const GOA_LAPTOP_RECORDS = [
  {
    id: 'goa-sc-st-laptop-notification-2022',
    name: 'Goa: scheme notification, free laptops for meritorious SC/ST students (Department of Information Technology)',
    kind: 'scheme_rules',
    benefitForm: 'in-kind-asset',
    administeringBody: 'Department of Information Technology, Government of Goa; implementing agency Info Tech Corporation of Goa Ltd. (ITG)',
    sourceUrl: ITG_NOTIFICATION,
    publishedOn: null,
    publishedBasis: NOTIF_BASIS,
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: { route: 'not_in_this_document', note: 'The notification describes the rules and funding. It does not describe how to apply; see the annual cycle record.', ...noWindow },
    facts: {
      objective: fact(
        'The stated objective is to promote IT and digital skills among ST and SC students, and to encourage them to pursue higher education in Information Technology.',
        'To promote Information Technology/ Digital Skills amongst students from Schedule Tribe (ST) and Schedule Caste (SC) Communities.',
        VISUAL, 'Notification, clause 3(a), page 2 of 5', ITG_NOTIFICATION, null, NOTIF_BASIS,
      ),
      scope: fact(
        'Laptops go to the top 10 meritorious students (5 boys and 5 girls) of the ST communities and the top 10 (5 boys and 5 girls) of the SC communities, in each taluka.',
        'Laptops will be provided to top 10 meritorious students (5 boys & 5 girls)',
        VISUAL, 'Notification, clause 4(b), page 2 of 5', ITG_NOTIFICATION, null, NOTIF_BASIS,
      ),
      eligibilityAsNotified: withItems(fact(
        'As notified: born in Goa; belongs to ST or SC; passed Class X of the Goa Board in the first attempt; at least 70 per cent aggregate; schooling in the taluka where considered meritorious; top 5 of the taluka among male, or among female, ST/SC students.',
        'The Student should be born in the State of Goa.',
        VISUAL, 'Notification, clause 5(a) to 5(g), page 2 of 5', ITG_NOTIFICATION, null, NOTIF_BASIS,
      ), [
        'Born in the State of Goa',
        'Belongs to ST or SC community',
        'Passed Class X of the Goa Board in first attempt',
        'At least 70 per cent aggregate in Class X of the Goa Board',
        'Schooling in the taluka in which considered meritorious',
        'Top 5 among Class X male (or female) ST/SC students of the taluka',
      ]),
      benefitNature: fact(
        'The benefit is a laptop given free to the student (an in-kind asset). The notification states no laptop price, brand or specification, and no rupee amount per student.',
        'Laptops will be provided to top 10 meritorious students (5 boys & 5 girls)',
        VISUAL, 'Notification, clause 4, page 2 of 5', ITG_NOTIFICATION, null, NOTIF_BASIS,
      ),
      funding: fact(
        'The Department gives ITG a grant-in-aid of Rs 90,00,000 under the Tribal Sub Plan and Rs 90,00,000 under the Scheduled Caste Sub Plan each year. This is the scheme budget, not an amount paid to a student.',
        'Grant-in-aid amounting to Rs 90,00,000/- (ninety lakhs only) under the Tribal Sub Plan (TSP)',
        VISUAL, 'Notification, clause 6(b), page 3 of 5', ITG_NOTIFICATION, null, NOTIF_BASIS,
      ),
      grantUse: fact(
        'The grant is used only to give laptops to the students; the clause lists procurement of laptops, "SDA charges" (not expanded in the text), advertisement charges and a felicitation programme.',
        'The grants shall be utilized exclusively for providing Laptops to the meritorious students.',
        VISUAL, 'Notification, clause 7(a), page 3 of 5', ITG_NOTIFICATION, null, NOTIF_BASIS,
      ),
      relaxation: fact(
        'The Department of Information Technology may relax or interpret any condition, and the decision of the Director (IT) is final. A condition can therefore change without a new law; check the current ITG notice.',
        'The Government through Department of Information Technology shall be empowered to relax/interpret any of the clauses/conditions of this scheme',
        VISUAL, 'Notification, clause 8, page 4 of 5', ITG_NOTIFICATION, null, NOTIF_BASIS,
      ),
      approvals: fact(
        'The scheme was approved by the Cabinet at its VIIIth meeting of the Council of Ministers held on 20/07/2022, and by the Finance Department on 15/12/2021.',
        'The Cabinet has also approved the scheme vide decision taken in its VIIIth Cabinet meeting of the Council of Ministers held on 20/07/2022.',
        VISUAL, 'Notification, clause 9, page 4 of 5', ITG_NOTIFICATION, null, NOTIF_BASIS,
      ),
    },
    notRead: ['Gazette publication reference of the notification', 'any later amendment notification'],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the scanned notification, read page by page.' }],
  },
  {
    id: 'goa-sc-st-laptop-cycle-2025-26',
    name: 'Goa: free laptops for top SC/ST Class X students, application cycle 2025-26 (Info Tech Corporation of Goa)',
    kind: 'annual_cycle',
    benefitForm: 'in-kind-asset',
    academicYear: '2025-26',
    administeringBody: 'Info Tech Corporation of Goa Ltd. (ITG), for the Department of Information Technology, Government of Goa',
    sourceUrl: ITG_PAGE,
    publishedOn: null,
    publishedBasis: ITG_BASIS,
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: {
      route: 'online_form_institution_not_involved',
      note: 'The page says to fill a prescribed online application form but prints no link to it, no opening date and no closing date, so the cycle is shown as not announced and no apply link is given.',
      ...noWindow,
    },
    facts: {
      cycleYear: fact(
        'The page describes the scheme for Academic Year 2025-26.',
        'Academic Year 2025-26',
        TEXT, 'ITG page, scheme heading line', ITG_PAGE, null, ITG_BASIS,
      ),
      eligibilityNow: withItems(fact(
        'Current wording: the student should be born in Goa OR have at least one parent born in Goa. The 2022 notification said only "born in the State of Goa", so this is wider than the notification.',
        'The student should be born in the State of Goa, or have at least one parent born in Goa',
        TEXT, 'ITG page, "Eligibility Criteria" list', ITG_PAGE, null, ITG_BASIS,
      ), [
        'Born in Goa, or at least one parent born in Goa',
        'Belongs to ST or SC community',
        'Passed Class X of the Goa Board in first attempt',
        'At least 70 per cent (aggregate) in Class X of the Goa Board',
        'Schooling in the taluka in which considered meritorious',
        'Top 5 boys (or top 5 girls) among Class X ST/SC students of the taluka',
      ]),
      firstAttempt: fact(
        'The instruction sheet repeats the first-attempt rule: the student must have passed Class X of the Goa Board in the first attempt, scoring at least 70% in Academic Year 2025-26.',
        'must have passed the Class X examination of the Goa Board in the first attempt',
        TEXT, 'Instruction sheet, section 2 "Eligibility Criteria"', ITG_INSTRUCTIONS, null, INSTR_BASIS,
      ),
      howToApply: fact(
        'Eligible students apply by filling the prescribed online application form. Documents are uploaded with it. There is no school or college route described.',
        'may apply for the scheme by filling the prescribed online application form',
        TEXT, 'ITG page, "Procedure to apply for scheme"', ITG_PAGE, null, ITG_BASIS,
      ),
      dates: fact(
        'Start and last dates are announced by ITG each year. No date for the 2025-26 cycle is printed on the page or in the instruction sheet, so none is shown here.',
        'Start and last date for applying for the scheme will be announced by ITG every year.',
        TEXT, 'ITG page, "Procedure for scrutiny", item 3', ITG_PAGE, null, ITG_BASIS,
      ),
      completeApplicationsOnly: fact(
        'Only complete applications are considered; an incomplete application is not processed.',
        'Incomplete applications will not be considered.',
        TEXT, 'Instruction sheet, closing "Important" note', ITG_INSTRUCTIONS, null, INSTR_BASIS,
      ),
      selection: fact(
        'A scrutinising committee of ITG reviews completed applications and selects the top 5 boys and top 5 girls under the taluka criteria. Selection is by merit rank, so meeting the minimum does not mean a laptop is given.',
        'selecting top 5 boys and top 5 girls under the particular criteria',
        TEXT, 'ITG page, "Procedure for scrutiny", item 2', ITG_PAGE, null, ITG_BASIS,
      ),
      documentsItgPage: withItems(fact(
        'The ITG page lists seven items: passport-size photo (JPG/JPEG), photo ID of the applicant (PDF), SSC marksheet for 2025-26 (PDF), attested caste certificate, birth certificate of the applicant or one parent, parent or guardian photo ID showing a signature, and the parent consent form.',
        'Consent of Parent in the prescribed format only',
        TEXT, 'ITG page, "Documents to be submitted with online application"', ITG_PAGE, null, ITG_BASIS,
      ), [
        'Applicant passport-size photograph',
        'Photo ID proof of applicant',
        'SSC marksheet issued by the Goa Board',
        'Caste certificate',
        'Birth certificate',
        'Parent or guardian photo ID displaying signature',
        'Parent consent form',
      ]),
      guardianIdMatch: fact(
        'The photo ID uploaded must be of the same parent or guardian whose name is on the consent form.',
        'Attach the photo ID of the parent or guardian whose name is mentioned on the consent form.',
        TEXT, 'ITG page, note under the documents list', ITG_PAGE, null, ITG_BASIS,
      ),
      fileFormats: fact(
        'Documents are scanned clearly and uploaded as JPG or PDF within the permitted file size; the page does not print the size limit.',
        'uploaded in the accepted format (JPG / PDF)',
        TEXT, 'Instruction sheet, section 3', ITG_INSTRUCTIONS, null, INSTR_BASIS,
      ),
      consentCondition: fact(
        'The parent consent form states that the laptop shall not be used for any commercial purpose or sold. Read it before signing.',
        'I state that the equipment shall not be used for any commercial purpose or sold.',
        TEXT, 'Consent form, Annexure-I', ITG_CONSENT, null, 'The form prints no date.',
      ),
      helpdesk: fact(
        'Technical support: 9607963089, Monday to Friday except public holidays, 9:45 a.m. to 5:30 p.m.; email topper.helpdesk@gmail.com as printed. The email address is on a non-government domain; confirm it on the official ITG page before writing.',
        'For technical support call 9607963089',
        TEXT, 'ITG page, "Procedure to apply for scheme"', ITG_PAGE, null, ITG_BASIS,
      ),
      itgOffice: fact(
        'ITG office: IT Hub, 3rd Floor, Altinho, Panaji-Goa 403001; phone (0832) 2226024 / 2224192.',
        'IT HUB, 3rd Floor, Altinho, Panaji-Goa, 403001',
        TEXT, 'ITG page footer, "Get in Touch"', ITG_PAGE, null, ITG_BASIS,
      ),
    },
    notRead: [
      'the online application form itself (no link printed on the page)',
      'any opening or closing date for 2025-26 or later',
      'application status tracking steps',
      'a grievance or appeal route (only a technical helpdesk is printed)',
      'the maximum file size for uploads',
      'laptop specification',
    ],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the ITG page, instruction sheet and consent form.' }],
  },
  {
    id: 'goa-cm-scholarship-portal-listing-laptop',
    name: 'Goa CM Scholarship portal: listing of the free laptop scheme under the ST and SC categories (discovery page)',
    kind: 'portal_listing',
    benefitForm: 'in-kind-asset',
    administeringBody: 'Goa CM Scholarship portal, hosted by National Informatics Centre, Goa; scheme owner Department of Information Technology, Electronics and Communications',
    sourceUrl: CM_PORTAL,
    publishedOn: null,
    publishedBasis: CM_BASIS,
    lastVerifiedOn: LAST_VERIFIED,
    reviewStatus: 'pending_review',
    version: 1,
    application: { route: 'portal_is_discovery_only', note: 'The portal lists the scheme and describes it; the application is on the ITG site. No link from this page to the application was found.', ...noWindow },
    facts: {
      listing: fact(
        'The portal lists "Free Laptop Scheme ITG" under both the Scheduled Tribe and the Scheduled Caste category lists, under the Department of Information Technology, Electronics and Communications.',
        'Free Laptop Scheme ITG',
        TEXT, 'Portal page, "Category wise list of eligible schemes", ST and SC lists', CM_PORTAL, null, CM_BASIS,
      ),
      portalObjective: fact(
        'The portal describes the scheme as free laptops for meritorious SC/ST students who passed Class X of the Goa Board.',
        'free laptops are provided to meritorious students of the SC/ST communities who have successfully passed the Class X examination conducted by the Goa Board',
        TEXT, 'Portal page, section for the Department of Information Technology, Electronics and Communications', CM_PORTAL, null, CM_BASIS,
      ),
      documentsCmPortal: withItems(fact(
        'The portal lists seven documents, including the student\'s Apaar card, and does not list a passport-size photograph. The ITG page does not list an Apaar card. Ask the ITG helpdesk which list applies.',
        "Student's Apaar card",
        TEXT, 'Portal page, "Documents Required" under the laptop scheme', CM_PORTAL, null, CM_BASIS,
      ), [
        'Attested caste certificate',
        'Birth certificate of applicant or one parent',
        'Marksheet issued by the Goa Board',
        'Photo ID proof of applicant',
        "Student's Apaar card",
        'Consent form',
        'ID proof of parent displaying signature',
      ]),
      portalEligibilityMatch: fact(
        'The portal repeats the born-in-Goa-or-parent-born-in-Goa wording, so the current rule is consistent across the portal and the ITG page.',
        'The student should be born in the State of Goa, or have at least one parent born in Goa.',
        TEXT, 'Portal page, laptop scheme "Eligibility"', CM_PORTAL, null, CM_BASIS,
      ),
    },
    notRead: ['any apply link or contact on this page for the laptop scheme'],
    history: [{ version: 1, at: LAST_VERIFIED, summary: 'Initial record from the CM Scholarship portal scheme details page.' }],
  },
];

/**
 * How each eligibility condition is classed. `mandatory` is a threshold; `ranking` decides who among the qualifiers gets a laptop;
 * `local_rule` depends on where the student studies. The sources state no priority category or income limit, so none is listed.
 */
export const CRITERIA = Object.freeze([
  { id: 'community', klass: 'mandatory', text: 'Belongs to the Scheduled Tribe or Scheduled Caste community.', recordId: 'goa-sc-st-laptop-cycle-2025-26', factField: 'eligibilityNow' },
  { id: 'birth', klass: 'mandatory', text: 'Born in Goa, or at least one parent born in Goa (the notification said only born in Goa).', recordId: 'goa-sc-st-laptop-cycle-2025-26', factField: 'eligibilityNow' },
  { id: 'first-attempt', klass: 'mandatory', text: 'Passed Class X of the Goa Board in the first attempt.', recordId: 'goa-sc-st-laptop-cycle-2025-26', factField: 'firstAttempt' },
  { id: 'marks', klass: 'mandatory', text: 'At least 70 per cent aggregate in Class X of the Goa Board.', recordId: 'goa-sc-st-laptop-cycle-2025-26', factField: 'eligibilityNow' },
  { id: 'taluka', klass: 'local_rule', text: 'Studying in the taluka in which the student is considered meritorious.', recordId: 'goa-sc-st-laptop-cycle-2025-26', factField: 'eligibilityNow' },
  { id: 'top-five', klass: 'ranking', text: 'Among the top 5 boys, or top 5 girls, of the taluka within the ST or SC group. A student who meets every other condition but ranks lower does not get a laptop.', recordId: 'goa-sc-st-laptop-cycle-2025-26', factField: 'selection' },
]);

/** Conditions whose wording differs between the 2022 notification and the current page. Both facts must be shown to display a row. */
export const RULE_DIFFERENCES = Object.freeze([
  {
    topic: 'Birth in Goa',
    earlier: { recordId: 'goa-sc-st-laptop-notification-2022', factField: 'eligibilityAsNotified' },
    current: { recordId: 'goa-sc-st-laptop-cycle-2025-26', factField: 'eligibilityNow' },
    summary: 'Notification: born in the State of Goa. Current ITG page: born in Goa, or at least one parent born in Goa.',
  },
]);

export const OFFICIAL_LINKS = Object.freeze([
  { url: ITG_PAGE, purpose: 'Official scheme page of Info Tech Corporation of Goa (eligibility, documents, helpdesk). The application form link is not printed on it.', httpStatusOn20261207: 200 },
  { url: CM_PORTAL, purpose: 'Goa CM Scholarship portal scheme details (discovery only, not the application).', httpStatusOn20261207: 200 },
  { url: ITG_NOTIFICATION, purpose: 'Scanned official notification of the scheme.', httpStatusOn20261207: 200 },
  { url: ITG_INSTRUCTIONS, purpose: 'Official instruction sheet for the 2025-26 cycle.', httpStatusOn20261207: 200 },
  { url: ITG_CONSENT, purpose: 'Official parent consent form (Annexure-I).', httpStatusOn20261207: 200 },
]);

/** Bytes and SHA-256 of the files the quotes above were checked against on 2026-12-07. */
export const FETCH_EVIDENCE = Object.freeze([
  { url: ITG_PAGE, bytes: 55684, sha256: 'f4d7494694a1a0c4c4637e3119baa05c2634136fd6bd1d0f29e55b5571f9a676', checked: 'text' },
  { url: CM_PORTAL, bytes: 265791, sha256: '7a49493a654c2cebd7bdeb3206c9c138809aed28999200b8e38970d5b9b1a0e7', checked: 'text' },
  { url: ITG_INSTRUCTIONS, bytes: 3979133, sha256: '0a99f5502648066adbe2a7fdb5688fb81453fa93b919ae9ca9348c47ae80e91c', checked: 'text' },
  { url: ITG_CONSENT, bytes: 2337, sha256: 'fe9e0dab164d63d526246a2a28b3284609f33823506d5635f3c2ba3d460cf2b1', checked: 'text' },
  { url: ITG_NOTIFICATION, bytes: 3261347, sha256: '3eccbeebc52c3b58e0ab23fbd6367f065611fdb162c9aa29f4a1564247ea5277', checked: 'visual (scanned image, no text layer)' },
]);

export const COVERAGE_GAPS = Object.freeze([
  'The 2025-26 online application form was not opened, so the form fields, upload size limit and any declaration are not recorded.',
  'No opening or closing date for any cycle is printed, so no application window is shown and no cycle is shown as open.',
  'No status-tracking page and no grievance or appeal route for this scheme was found; only a technical helpdesk is printed.',
  'The notification is a scanned image; its quotes were read by eye, not machine-matched. Its date is handwritten and the month is not legible.',
  'The laptop model, specification and price are not stated in any source read.',
  'The per-year number of laptops actually given and the names of selected students were not looked up.',
]);

export const SAFETY_WARNINGS = Object.freeze([
  'Apply only on the official Info Tech Corporation of Goa (infotech.goa.gov.in) pages. No source read asks for a fee or an agent; do not pay anyone to get or speed up a laptop.',
  'Civic Help Setu never collects Aadhaar numbers, OTPs, bank credentials, application fees or document scans. The official application asks for documents; upload them only on the official site.',
  'Messages promising a free laptop for all students are fake. See the asset-benefit directory record "viral-free-laptop-claims" (#2439).',
  'This guide is information, not an approval. Meeting the conditions does not guarantee a laptop, because only the top 5 boys and top 5 girls of a taluka are selected.',
]);

/**
 * @file issue2478UpScootyData.js
 * @description Source-grounded records for the Uttar Pradesh Rani Lakshmibai Scooty Yojana (#2478).
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from the
 * News On AIR pages (All India Radio, newsonair.gov.in, English and Hindi) that report the Uttar Pradesh Cabinet decision, and from
 * the home page of the Uttar Pradesh Higher Education Department (uphed.gov.in). `quote` is a short verbatim phrase (25 words or
 * fewer) machine-checked against the fetched page text; the Hindi quotes are Hindi as printed. All records are `pending_review`.
 *
 * What was NOT found in any official source read: the Government Order, an application portal or form, an application window,
 * the household income limit itself, the number of scooters, documents, status tracking or a grievance contact. None of these is
 * stated below. Figures that appear only in news or aggregator sites (an income cap, a scooter count, a budget, 5 litres of petrol,
 * distribution dates) are listed in UNVERIFIED_CLAIMS and are never shown as facts. The scheme is described as approved at the
 * guideline stage only; it is never shown as open for applications.
 */

export const VERIFIED = '2026-12-07';

const AIR_EN = 'https://newsonair.gov.in/uttar-pradesh-cm-approves-guidelines-for-implementation-of-rani-lakshmibai-scooty-yojana/';
const AIR_HI = 'https://newsonair.gov.in/hi/the-uttar-pradesh-government-has-approved-the-rani-laxmibai-scooty-scheme-female-students-will-receive-free-scooters/';
const UPHED = 'https://uphed.gov.in/';

const fact = (value, sourceUrl, publishedOn, dateBasis, locator, quote) => ({
  value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn: VERIFIED,
});
const air = (value, url, posted, iso, locator, quote) => fact(value, url, iso, `Printed on the page: "${posted}".`, locator, quote);
const undated = (value, url, locator, quote) => fact(value, url, null, 'No publication date printed. The page prints "Last Updated" for the site only; read on the verification date.', locator, quote);

export const BENEFIT_TYPES = Object.freeze({
  'in-kind': 'You would receive the vehicle itself, free of charge, instead of money.',
  grant: 'Money given for a purpose; not paid back.',
  concession: 'You pay a reduced price rather than nothing.',
  loan: 'Money you must repay. A subsidy may reduce its cost.',
  service: 'Training, registration or a helpline rather than money or goods.',
});

export const SAFETY_WARNINGS = Object.freeze([
  'No official application portal, form or window for the Rani Lakshmibai Scooty Yojana was found. Any website, agent or message that asks you to "register" or pay for a scooty now is unverified.',
  'Merit selection is from a list of top-scoring graduates; no source read says a student must pay anyone to be listed.',
  'Official offices do not ask for OTPs, passwords or bank PINs. Never share them, and do not click links in forwarded messages.',
  'This service does not collect Aadhaar, bank details, OTPs or original documents. Show originals only at the official office.',
]);

/** Official links labelled by purpose. HTTP status was read on 2026-12-07 with certificate checks on. */
export const OFFICIAL_LINKS = Object.freeze([
  { url: AIR_EN, purpose: 'Discovery and source: All India Radio report of the Cabinet decision (English). Not a registration form.', httpStatusOn20261207: 200 },
  { url: AIR_HI, purpose: 'Discovery and source: All India Radio report of the Cabinet decision (Hindi). Not a registration form.', httpStatusOn20261207: 200 },
  { url: UPHED, purpose: 'Uttar Pradesh Higher Education Department site. No scooty notice, form or registration link was found on its home page on 2026-12-07. Not a registration form.', httpStatusOn20261207: 200 },
  { url: 'https://www.myscheme.gov.in/', purpose: 'Discovery and verification of central and state schemes. Not a registration form.', httpStatusOn20261207: 200 },
]);

/** Things the issue asks for that no official source read states. Shown to the citizen as "not announced / not found". */
export const NOT_FOUND = Object.freeze([
  { item: 'Government Order or detailed guidelines text', state: 'not_found', note: 'Only a news report of the Cabinet approval was read; the guideline document itself was not found.' },
  { item: 'Application portal, form or registration link', state: 'not_found', note: 'None found. Do not treat any link as official until the department publishes it.' },
  { item: 'Application window or last date', state: 'not_announced', note: 'No dated notice found.' },
  { item: 'Household income limit', state: 'not_stated', note: 'The report says the income limit is relaxed for some groups but does not print the limit.' },
  { item: 'Documents required', state: 'not_announced', note: 'No official list found. Do not rely on lists from agents or aggregator sites.' },
  { item: 'Residency, institution and course conditions', state: 'not_stated', note: 'The report says "female graduates" and "meritorious female students" only.' },
  { item: 'Status tracking and grievance contact', state: 'not_found', note: 'No scheme-specific contact found. The department site was read; it names no scooty helpline.' },
]);

/** Claims seen only in non-official pages during the search. Never shown as facts. */
export const UNVERIFIED_CLAIMS = Object.freeze([
  { claim: 'Household income cap of Rs 12 lakh a year', seenIn: 'a scheme-aggregator page', why: 'No official source read prints an income limit.' },
  { claim: 'About 50,000 scooters and about Rs 400 crore', seenIn: 'news pages', why: 'Not in the official reports read.' },
  { claim: '5 litres of petrol instead of 4', seenIn: 'a news page', why: 'The official report read says 4 litres; sources disagree, so only the official wording is used.' },
  { claim: 'Distribution dates (October-November 2026, mid-December 2026)', seenIn: 'news pages', why: 'Reports disagree and no dated official notice was found.' },
  { claim: 'An earlier "Rani Laxmi Bai Yojana 2022" with a 75 percent marks rule', seenIn: 'a search result', why: 'Appears to be a different or older scheme; not mixed into this record.' },
]);

export const UP_SCOOTY_RECORDS = [
  {
    id: 'up-rani-lakshmibai-scooty-yojana-2026',
    name: 'Uttar Pradesh: Rani Lakshmibai Scooty Yojana (Cabinet-approved guidelines, July 2026)',
    kind: 'state_scheme',
    scheme: 'Rani Lakshmibai Scooty Yojana',
    benefitType: 'in-kind',
    regions: ['uttar-pradesh'],
    audiences: ['woman-graduate'],
    administeringBody: 'Higher Education Department, Government of Uttar Pradesh (the Higher Education Minister of State briefed the decision)',
    geographicCoverage: 'Uttar Pradesh',
    programme: { period: null, statusKnownOn: '2026-07-22', historical: false, stage: 'approved_guidelines_only' },
    application: {
      route: 'not_announced',
      selfRegistration: 'not_found',
      window: null,
      note: 'Selection is described as merit-based from a list of top female graduates, not as open self-registration. No application portal, form or window was found in an official source. Nomination by the institution or a university or district list was not stated either; the route is simply not announced.',
    },
    reviewStatus: 'pending_review',
    version: 1,
    related: [
      { directory: '#2461', id: 'rajasthan-kalibai-bheel-scooty', note: 'The Rajasthan scooty record sits in the student asset directory; this record is Uttar Pradesh only and is not repeated there.' },
      { directory: '#2464', id: null, note: 'The fake free laptop/phone/scooty scam checker (issue2464FakeSchemeScamService) applies to forwarded scooty messages.' },
    ],
    journey: [
      { step: 1, text: 'Know the stage: the Cabinet approved the implementation guidelines on the date reported; applications have not been announced.', basis: 'cabinetApproval' },
      { step: 2, text: 'Selection is merit-based from a list of top female graduates. Ask your college or university office how the list is prepared; the report does not say.', basis: 'selection' },
      { step: 3, text: 'Watch the Higher Education Department site (uphed.gov.in) and your institution notice board for the official notice. Do not use any link or agent that offers registration before that.', basis: 'departmentSite' },
    ],
    documents: { listed: false, note: 'No official document list was found. Nothing is requested here and original documents are never collected.' },
    facts: {
      cabinetApproval: air(
        'The Uttar Pradesh Cabinet, chaired by the Chief Minister, approved the guidelines for implementing the Rani Lakshmibai Scooty Yojana. The report is of an approval of guidelines, not of an open application.',
        AIR_EN, 'July 22, 2026 9:01 AM', '2026-07-22', 'Report, first paragraph',
        'approved the guidelines for the implementation of the Rani Lakshmibai Scooty Yojana',
      ),
      selection: air(
        'Eligible female students are to be selected on merit from the list of the top 5 percent of female graduates. This is a mandatory merit condition as reported; whether other conditions apply was not stated.',
        AIR_EN, 'July 22, 2026 9:01 AM', '2026-07-22', 'Report, statement of the Higher Education Minister of State',
        'eligible female students will be selected based on merit from the list comprising the top 5 percent of female graduates',
      ),
      benefit: air(
        'In-kind: a scooter, with insurance, registration, helmets, essential accessories and 4 litres of petrol. No cash value and no beneficiary contribution is stated.',
        AIR_EN, 'July 22, 2026 9:01 AM', '2026-07-22', 'Report, description of the benefit',
        'not only provide scooters but also their insurance, registration, helmets, essential accessories, and 4 litres of petrol',
      ),
      incomeRelaxation: air(
        'An income limit applies, but it is relaxed for disabled girl students, daughters of martyrs and daughters from destitute families. The limit itself is not printed in the report.',
        AIR_EN, 'July 22, 2026 9:01 AM', '2026-07-22', 'Report, final paragraph of the scheme details',
        'The income limit condition will be relaxed for disabled girl students, daughters of martyrs, and daughters from destitute families.',
      ),
      purpose: air(
        'Stated purpose: more women in higher education and fewer dropouts, with easier college access for rural and remote students.',
        AIR_EN, 'July 22, 2026 9:01 AM', '2026-07-22', 'Report, closing paragraph',
        'particularly by making it easier for female students from rural and remote areas to access colleges and universities',
      ),
      hindiReport: air(
        'The Hindi report of the same decision says the state has decided to give free scooties to meritorious female students; it adds nothing on eligibility numbers or how to apply.',
        AIR_HI, 'जुलाई 22, 2026 8:09', '2026-07-22', 'Hindi report, first paragraph',
        'मेधावी छात्राओं को मुफ्त स्कूटी देने का निर्णय लिया है',
      ),
      departmentSite: undated(
        'The department site (Hindi and English) is the official Uttar Pradesh Higher Education Department website. On 2026-12-07 its home page showed no scooty notice, form or registration link.',
        UPHED, 'Home page, site description',
        'उच्च शिक्षा विभाग, उत्तर प्रदेश, भारत के राज्य सरकार के विभाग की आधिकारिक वेबसाइट',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from two All India Radio reports and the department home page.' }],
  },
];

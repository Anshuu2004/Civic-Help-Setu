/**
 * @file issue2469TrackerData.js
 * @description Static configuration for the application status and grievance tracker for device and vehicle benefits (#2469).
 *
 * Nothing here is a researched scheme fact. It holds:
 * - the status lifecycle and the allowed moves between states: Civic Help Setu's own plain model of what a person can record, not the
 *   wording of any official portal (official portals use their own status names, and no mapping to them is claimed);
 * - the four grievance levels. Levels 3 and 4 point to the CPGRAMS records researched in #2460 (src/data/issue2460PmayGrievanceData.js)
 *   by id and carry the label "Official source"; levels 1 and 2 are generic and carry the label "not an official source", because no
 *   office, URL or contact for a particular device or vehicle scheme is stated here;
 * - plain-language guidance texts, which are Civic Help Setu guidance and are labelled as such.
 * No amount, eligibility rule, deadline, contact or URL is invented. Records are `pending_review`.
 */

export const LAST_REVIEWED = '2026-12-07';

export const GUIDANCE_BASIS = 'civic_help_setu_guidance_not_official';

export const STATUSES = Object.freeze({
  submitted: { label: 'Submitted', plain: 'You sent the application, or your school, college or office sent it for you.' },
  under_review: { label: 'Under review', plain: 'You were told it is being checked (for example school or college nomination, district verification or a merit list).' },
  query_raised: { label: 'Query raised', plain: 'The office asked you for a correction, a document or more information.' },
  approved: { label: 'Approved', plain: 'You were told it is approved or selected. This is not the same as receiving the device or vehicle.' },
  rejected: { label: 'Rejected', plain: 'You were told it was rejected. Ask for the reason in writing.' },
  disbursed: { label: 'Disbursed or delivered', plain: 'The device, vehicle or money reached you.' },
  closed: { label: 'Closed', plain: 'The matter is finished or withdrawn, with or without a benefit.' },
});

export const STATUS_ORDER = Object.freeze(['submitted', 'under_review', 'query_raised', 'approved', 'rejected', 'disbursed', 'closed']);

/** Allowed moves. `closed` is final. A rejection can go back to review (reconsideration or appeal) or be closed. */
export const TRANSITIONS = Object.freeze({
  submitted: Object.freeze(['under_review', 'rejected', 'closed']),
  under_review: Object.freeze(['query_raised', 'approved', 'rejected', 'closed']),
  query_raised: Object.freeze(['under_review', 'rejected', 'closed']),
  approved: Object.freeze(['disbursed', 'closed']),
  rejected: Object.freeze(['under_review', 'closed']),
  disbursed: Object.freeze(['closed']),
  closed: Object.freeze([]),
});

export const SCHEME_KINDS = Object.freeze({
  laptop_tablet: 'Laptop or tablet',
  assistive_device: 'Assistive device or aid',
  bicycle_scooter: 'Bicycle or scooter',
  vehicle: 'Vehicle (motorised tricycle, wheelchair or similar)',
  other_device: 'Other device or vehicle benefit',
});

/** Who runs the scheme decides which official grievance channel can apply. The person chooses; the engine does not look it up. */
export const JURISDICTIONS = Object.freeze({
  central: 'A Government of India scheme',
  state: 'A State or Union Territory scheme',
  unknown: 'I do not know',
});

export const OFFICIAL_LABEL = 'Official source';
export const UNOFFICIAL_LABEL = 'Civic Help Setu guidance, not an official source';

/**
 * The four levels. `sourceRecordId` names the #2460 record that carries the official facts for levels 3 and 4. Levels 1 and 2 have no
 * source here on purpose: the office, portal and contact for a given scheme must come from the scheme's own official page or from the
 * acknowledgement the person received, and this engine does not guess them.
 */
export const GRIEVANCE_LEVELS = Object.freeze([
  {
    level: 1,
    id: 'institution-or-implementing-office',
    name: 'Level 1: the school, college or implementing office that handled your application',
    official: false,
    sourceRecordId: null,
    reviewStatus: 'pending_review',
    plain: 'Ask the office or institution named on your acknowledgement or on the official scheme page. Ask for a written reply and write down the date and the name of the person.',
    unverifiedNote: 'No office, contact or time limit for your scheme was verified by this engine.',
  },
  {
    level: 2,
    id: 'state-or-department-nodal',
    name: 'Level 2: the State or department nodal office for the scheme',
    official: false,
    sourceRecordId: null,
    reviewStatus: 'pending_review',
    plain: 'The department that runs the scheme usually has a grievance or nodal officer. Find the name on the official scheme page; do not use a number from an agent or a message.',
    unverifiedNote: 'No State or department grievance portal was verified by this engine, and no time limit was read for this step.',
  },
  {
    level: 3,
    id: 'cpgrams-grievance',
    name: 'Level 3: CPGRAMS public grievance (pgportal.gov.in)',
    official: true,
    sourceRecordId: 'cpgrams-grievance',
    reviewStatus: 'pending_review',
    plain: 'For a Government of India scheme, lodge the grievance on the official CPGRAMS portal. It charges the public no fee.',
    unverifiedNote: null,
  },
  {
    level: 4,
    id: 'cpgrams-appeal',
    name: 'Level 4: CPGRAMS feedback and appeal',
    official: true,
    sourceRecordId: 'cpgrams-appeal',
    reviewStatus: 'pending_review',
    plain: 'If you are not satisfied with the CPGRAMS reply, the portal offers feedback and an appeal.',
    unverifiedNote: null,
  },
]);

/**
 * What kind of problem it is, and which levels are a sensible first stop. This is Civic Help Setu guidance and is labelled so; it is
 * not an official escalation order. `requires` limits a category to the statuses where it makes sense.
 */
export const GRIEVANCE_CATEGORIES = Object.freeze({
  no_status_update: { label: 'No update on my application', firstLevels: [1, 2], requires: null, basis: GUIDANCE_BASIS },
  nomination_not_forwarded: { label: 'School or college has not forwarded or verified my application', firstLevels: [1], requires: null, basis: GUIDANCE_BASIS },
  district_verification_delay: { label: 'District or department verification is taking long', firstLevels: [1, 2], requires: null, basis: GUIDANCE_BASIS },
  merit_list_query: { label: 'Question about a merit or selection list', firstLevels: [1, 2], requires: null, basis: GUIDANCE_BASIS },
  rejection_dispute: { label: 'I disagree with a rejection', firstLevels: [1, 2], requires: { everRecorded: 'rejected' }, basis: GUIDANCE_BASIS },
  correction_request: { label: 'I need a correction made', firstLevels: [1], requires: null, basis: GUIDANCE_BASIS },
  missing_distribution: { label: 'Approved, but the device or vehicle did not reach me', firstLevels: [1, 2], requires: { statusIn: ['approved', 'disbursed'] }, basis: GUIDANCE_BASIS },
});

/** Generic, non-live next steps for the last status a person recorded. Civic Help Setu guidance. */
export const STATUS_CHECK_STEPS = Object.freeze({
  submitted: ['Check the official portal or office where you applied for an acknowledgement.', 'Keep the acknowledgement yourself; do not type its number into this app.'],
  under_review: ['Ask the school, college or office which stage it is at: nomination, district verification or merit list.', 'Ask whether any date is published on the official scheme page.'],
  query_raised: ['Read the query on the official portal or in the letter you received.', 'Reply only through the official portal or the office named on it.'],
  approved: ['Ask the office when and where the device or vehicle is given out.', 'No payment or OTP is needed to receive it; do not pay anyone.'],
  rejected: ['Ask for the reason in writing.', 'Ask the office whether reconsideration or an appeal is possible for this scheme and by when.'],
  disbursed: ['If the device or money did not actually reach you, record a missing-distribution grievance.', 'Keep the receipt or handover note yourself.'],
  closed: ['Nothing further to track. You can remove this record from your device.'],
});

export const SAFETY_NOTES = Object.freeze([
  'This tracker lives only on your device. It never asks for or stores Aadhaar, bank details, OTPs, phone numbers, passwords or the official application number.',
  'Use a nickname for each application. Keep the official application number in your own notes.',
  'This app does not know the live status of any application. Only the official portal or office can tell you.',
  'Do not pay any agent, and never share an OTP, to speed up or fix an application or a grievance.',
]);

/** A reminder threshold chosen by Civic Help Setu, not by any official source: after this many days without a recorded update, suggest re-checking. */
export const RECHECK_AFTER_DAYS = 30;
export const RECHECK_BASIS = 'app_setting_not_official';

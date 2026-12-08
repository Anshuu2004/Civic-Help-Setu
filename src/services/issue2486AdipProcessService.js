/**
 * ADIP assistive-device process guide logic (#2486).
 *
 * A pure, dependency-free layer over src/data/issue2486AdipProcessData.js. It reuses the fact checks, freshness rules, route-status
 * rules, scheme-period check, integrity check and quote check of the disability-device engine (#2477, built on the #2439
 * directory engine) by import, and adds only what is specific to the ADIP process:
 *
 * - the four request routes and which of them are backed by a shown fact;
 * - the six-month delivery expectation the scheme text states for app and portal requests, as a date calculation;
 * - the travel and boarding payments the text allows, by income band and case, as a ceiling and never as a promise;
 * - a camp check against the signs the scheme text says a camp shows, which never certifies a camp as genuine.
 *
 * Dates are calendar days in India Standard Time. Nothing here stores or sends user data and no document, Aadhaar or bank detail
 * is accepted: inputs are a date and fixed choices.
 */

import {
  reviewDeviceRecord, evaluateSchemePeriod, findIntegrityProblems, checkQuotesAgainstText, documentGuide, listDeviceBenefits,
  FRAUD_WARNING, WINDOW_STATUS, QUOTE_MAX_WORDS, istDay,
} from './issue2477DisabilityDeviceService.js';
import { parseDay } from './issue2439AssetBenefitService.js';
import { ADIP_PROCESS_RECORDS, COVERAGE_GAPS, SAFETY_NOTES, FETCH_EVIDENCE, LAST_VERIFIED } from '../data/issue2486AdipProcessData.js';

export {
  reviewDeviceRecord, evaluateSchemePeriod, findIntegrityProblems, checkQuotesAgainstText, documentGuide, listDeviceBenefits,
  FRAUD_WARNING, WINDOW_STATUS, QUOTE_MAX_WORDS, istDay,
  ADIP_PROCESS_RECORDS, COVERAGE_GAPS, SAFETY_NOTES, FETCH_EVIDENCE, LAST_VERIFIED,
};

const DAY_MS = 24 * 60 * 60 * 1000;
const dayDiff = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);

const shownFields = (record, now, options) => new Set(reviewDeviceRecord(record, now, options).facts.map((f) => f.field));

// ---------------------------------------------------------------- routes

export const ROUTES = Object.freeze([
  { id: 'camp', label: 'District assessment and distribution camp', note: 'Run by an Implementing Agency; the camp date and place are announced to district officials.' },
  { id: 'headquarters', label: 'Walk in at an agency headquarters or regional centre', note: 'National Institutes, CRCs, ALIMCO, DDRCs and other agencies serve people who approach them.' },
  { id: 'mobile_app', label: 'Mobile app request (new device or repair)', note: 'The text says the app "will be launched". Whether it is live was not checked.' },
  { id: 'arjun_portal', label: 'Online request on the ARJUN portal', note: 'Login needed; the form was not opened for this record.' },
]);

/** The four routes the scheme text names, each marked as backed or not by a fact that passes the freshness rules today. */
export function routeOptions(record, now, options = {}) {
  const shown = shownFields(record, now, options);
  const backed = shown.has('fourRoutes');
  return {
    recordId: record.id,
    routes: ROUTES.map((r) => ({
      ...r,
      backedByShownFact: backed,
      expectedWithinSixMonths: r.id === 'mobile_app' || r.id === 'arjun_portal',
      showAsOpen: false,
    })),
    note: backed
      ? 'The routes come from the scheme text. None is shown as open: no dated notice was read and the text\'s own period ended on 31 March 2026.'
      : 'The route fact is not currently verified, so no route is listed as supported.',
  };
}

// ---------------------------------------------------------------- six-month expectation

/** Adds whole calendar months to a day, keeping the day of month or clamping to the month end (31 Aug + 6 = 28 Feb). */
export function addMonths(day, months) {
  const d = parseDay(day);
  if (!d) return null;
  const [y, m, dd] = d.split('-').map(Number);
  const total = (m - 1) + months;
  const ny = y + Math.floor(total / 12);
  const nm = ((total % 12) + 12) % 12;
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return `${ny}-${String(nm + 1).padStart(2, '0')}-${String(Math.min(dd, last)).padStart(2, '0')}`;
}

/**
 * The scheme text expects an app or portal request to be served within six months of registration. Given a registration day, this
 * returns that day, the days left or overdue, and a plain statement. It is the text's expectation and not a guarantee, and it says
 * nothing about a request made at a camp or by walk-in.
 */
export function sixMonthTarget(registeredOn, now) {
  const reg = parseDay(registeredOn);
  const today = istDay(now);
  if (!reg) return { valid: false, error: 'invalid_date' };
  if (reg > today) return { valid: false, error: 'registration_in_future' };
  const target = addMonths(reg, 6);
  const left = dayDiff(today, target);
  return {
    valid: true,
    registeredOn: reg,
    targetOn: target,
    daysLeft: left >= 0 ? left : 0,
    daysOverdue: left < 0 ? -left : 0,
    state: left >= 0 ? 'within_expected_period' : 'expected_period_passed',
    statement: left >= 0
      ? `The scheme text expects the request to be served within six months, that is by ${target}. This is an expectation, not a guarantee.`
      : `The six months the scheme text expects ended on ${target}. Ask the Implementing Agency nearest you for the status and the reason; note the date and name of the person you spoke to.`,
    scope: 'Applies to requests registered through the mobile app or the ARJUN portal only.',
  };
}

// ---------------------------------------------------------------- travel and boarding

export const INCOME_BANDS = Object.freeze(['upto_22500', 'from_22501_to_30000', 'above_30000']);
export const BOARDING_CASES = Object.freeze({
  surgery: { label: 'Corrective or reconstructive surgery', maxDays: 15 },
  prosthesis_orthosis: { label: 'Fitment of prosthesis or orthosis', maxDays: 5 },
  ear_mould: { label: 'Fitment of ear mould', maxDays: 5 },
});
export const TRAVEL_LIMIT_RS = 250;
export const BOARDING_RATE_RS = 100;

/**
 * The most the scheme text allows for travel and boarding in a case, from the income band and case type. Ceiling per person, never a
 * promise of payment: the agency decides after assessment. Returns not-admissible for boarding above Rs 22,500 monthly income.
 */
export function travelAndBoardingCeiling(record, incomeBand, caseType, now, options = {}) {
  if (!INCOME_BANDS.includes(incomeBand) || !Object.hasOwn(BOARDING_CASES, caseType)) return { valid: false, error: 'invalid_choice' };
  const shown = shownFields(record, now, options);
  if (!shown.has('travelCost') || !shown.has('boardingLodging')) return { valid: false, error: 'source_facts_not_verified' };
  const c = BOARDING_CASES[caseType];
  const boardingAllowed = incomeBand === 'upto_22500';
  return {
    valid: true,
    travelCeilingRsPerPerson: TRAVEL_LIMIT_RS,
    travelNote: 'For the beneficiary and one escort, however many visits.',
    boarding: boardingAllowed
      ? { admissible: true, ratePerDayRs: BOARDING_RATE_RS, maxDays: c.maxDays, ceilingRsPerPerson: BOARDING_RATE_RS * c.maxDays, case: c.label }
      : { admissible: false, reason: 'The text allows boarding and lodging only where total income is up to Rs 22,500 per month.', case: c.label },
    caveat: 'These are limits in the scheme text. The Implementing Agency decides what is paid. Do not pay or advance money to anyone for these amounts.',
    sourceFields: ['travelCost', 'boardingLodging'],
  };
}

// ---------------------------------------------------------------- camp signs

export const CAMP_SIGNS = Object.freeze([
  { id: 'officials_informed', text: 'District officials (Collector, BDO, local representatives) were told of the camp, or the district disability office knows of it', field: 'campNotice' },
  { id: 'scheme_details_displayed', text: 'The camp displays the scheme details and the assistance given', field: 'campDisplay' },
  { id: 'ministry_banner', text: 'Signboards or banners name the Ministry of Social Justice and Empowerment', field: 'campDisplay' },
  { id: 'assessment_by_professional', text: 'A rehabilitation professional assesses you before any device is fitted', field: 'assessmentBeforeFitting' },
]);

/**
 * Compares what a person saw at a camp with the signs the scheme text says a camp shows. Each sign is `yes`, `no` or `unsure`. This
 * is a prompt to ask the district disability office; it never says a camp is genuine or fake. A request for a fee is reported
 * separately because no source read allows one.
 */
export function campSignsCheck(answers = {}, record, now, options = {}) {
  const shown = shownFields(record, now, options);
  const allowed = new Set(['yes', 'no', 'unsure']);
  const wanted = [...CAMP_SIGNS.map((s) => s.id), 'asked_for_fee'];
  for (const id of wanted) if (!allowed.has(answers[id])) return { valid: false, error: 'invalid_answers' };
  const signs = CAMP_SIGNS.filter((s) => shown.has(s.field)).map((s) => ({ id: s.id, text: s.text, answer: answers[s.id] }));
  const seen = signs.filter((s) => s.answer === 'yes').length;
  const missing = signs.filter((s) => s.answer === 'no').length;
  const feeAsked = answers.asked_for_fee === 'yes';
  let advice = 'Signs match what the scheme text describes. Keep your own copy of any receipt and still confirm the camp with the district disability office.';
  if (feeAsked) advice = 'The scheme text read mentions no fee. Do not pay. Ask for the agency\'s name and contact, and check with the district disability office or the department.';
  else if (missing > 0) advice = 'Some signs the scheme text describes were not seen. That is a reason to ask the district disability office, not proof of fraud.';
  return {
    valid: true,
    signsChecked: signs.length,
    signsSeen: seen,
    signsMissing: missing,
    feeAsked,
    advice,
    certifiesCamp: false,
    fraudWarning: FRAUD_WARNING,
  };
}

// ---------------------------------------------------------------- printable

/** Plain-text lines for a printed or offline hand-out. Each line carries its source; nothing says an application is open. */
export function printableAdipGuide(records, now, options = {}) {
  const lines = [];
  for (const record of records) {
    const view = reviewDeviceRecord(record, now, options);
    lines.push(`${record.name}`);
    lines.push(`  Route status: ${view.window.status}.`);
    if (view.period.state !== 'not_stated') lines.push(`  ${view.period.message}`);
    for (const f of view.facts) lines.push(`  - ${f.value} (source: ${f.sourceUrl}; ${f.locator}; last checked ${f.lastVerifiedOn})`);
    for (const w of view.withheld) lines.push(`  - [withheld: ${w.field} is ${w.state}]`);
    for (const n of record.notRead) lines.push(`  Not read: ${n}`);
  }
  lines.push(...SAFETY_NOTES.map((n) => `Note: ${n}`));
  lines.push(...COVERAGE_GAPS.map((g) => `Not covered: ${g}`));
  lines.push('Offline help: ask at the District Social Welfare or disability office, a National Institute or CRC, or a Common Service Centre. Take your documents with you; do not give them to an agent.');
  return lines;
}

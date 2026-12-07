/**
 * Tamil Nadu free bicycle (Class XI) guide logic (#2484).
 *
 * A pure, dependency-free layer over src/data/issue2484TamilNaduBicycleData.js. It reuses the fact checks, freshness rules,
 * route-status rules, integrity check and quote check of the disability-device engine (#2477, built on the #2439 directory engine)
 * by import, and adds only what is specific to this scheme:
 *
 * - a status label that separates "announced in the budget" from "open": the record is school-mediated and no calendar is known;
 * - the average cost per bicycle worked from the sources' own totals and counts, labelled derived and approximate;
 * - a fixed-answer route finder that compares a student's category and school with the department charters and names who to ask.
 *
 * Nothing here says a person is eligible. Dates are calendar days in India Standard Time. Nothing here stores or sends user data;
 * inputs are fixed choices only.
 */

import {
  reviewDeviceRecord, findIntegrityProblems, checkQuotesAgainstText, documentGuide, listDeviceBenefits,
  FRAUD_WARNING, WINDOW_STATUS, QUOTE_MAX_WORDS, istDay,
} from './issue2477DisabilityDeviceService.js';
import { parseDay } from './issue2439AssetBenefitService.js';
import { BICYCLE_RECORDS, FIGURES, COVERAGE_GAPS, SAFETY_NOTES, FETCH_EVIDENCE, LAST_VERIFIED } from '../data/issue2484TamilNaduBicycleData.js';

export {
  reviewDeviceRecord, findIntegrityProblems, checkQuotesAgainstText, documentGuide, listDeviceBenefits,
  FRAUD_WARNING, WINDOW_STATUS, QUOTE_MAX_WORDS, istDay,
  BICYCLE_RECORDS, FIGURES, COVERAGE_GAPS, SAFETY_NOTES, FETCH_EVIDENCE, LAST_VERIFIED,
};

export const BICYCLE_STATUS = Object.freeze({
  ANNOUNCED_NO_CALENDAR: 'announced_no_calendar',
  UNVERIFIED: 'unverified',
});

const shownFields = (record, now, options) => new Set(reviewDeviceRecord(record, now, options).facts.map((f) => f.field));
const DAY_MS = 24 * 60 * 60 * 1000;
const dayDiff = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);

// ---------------------------------------------------------------- status

/**
 * `announced_no_calendar` when the 2026-27 announcement fact is currently verified: the State has announced the scheme but no
 * official page read gives a distribution date, so it is never `open`. Without a verified announcement the status is `unverified`.
 * Also returns the age of the announcement in days, so a view can say how long ago it was made.
 */
export function bicycleStatus(record, now, options = {}) {
  const shown = shownFields(record, now, options);
  const view = reviewDeviceRecord(record, now, options);
  const announced = shown.has('budgetBrandedBicycles2026_27');
  const published = parseDay(record.publishedOn);
  const today = istDay(now);
  return {
    id: record.id,
    status: announced ? BICYCLE_STATUS.ANNOUNCED_NO_CALENDAR : BICYCLE_STATUS.UNVERIFIED,
    showAsOpen: false,
    windowStatus: view.window.status,
    announcedOn: announced ? published : null,
    announcementAgeDays: announced && published ? dayDiff(published, today) : null,
    message: announced
      ? 'The 2026-27 Revised Budget speech announces bicycles for Class XI students in Government and Government-aided schools. No official page read gives a distribution date, a selection procedure or an application. Ask your school headmaster.'
      : 'The 2026-27 announcement is not currently verified, so nothing is stated about this year.',
  };
}

// ---------------------------------------------------------------- cost per bicycle

const round = (n) => Math.round(n);

/**
 * The average amount per bicycle from a source's own total and student count. A derived figure: it divides an allocation or
 * expenditure by a count, and the allocation may include items other than the bicycle (the 2026-27 total covers helmets and water
 * bottles and its count is "approximately"). It is not a price, a subsidy or a statement by the government.
 */
export function costPerBicycle(record, year, now, options = {}) {
  const shown = shownFields(record, now, options);
  if (year === '2024-25') {
    if (!shown.has('bcPolicyNote2024_25')) return { valid: false, error: 'source_fact_not_verified' };
    const f = FIGURES.y2024_25;
    return {
      valid: true,
      year,
      derived: true,
      approximate: false,
      averageRs: round((f.crore * 1e7) / f.students),
      boysAverageRs: round((f.boys.crore * 1e7) / f.boys.students),
      girlsAverageRs: round((f.girls.crore * 1e7) / f.girls.students),
      basis: 'Rs 180.34 crore divided by 3,74,051 bicycles (Backward Classes, Most Backward Classes and Denotified Communities scheme).',
      caveat: 'Worked out from the Policy Note\'s totals. It is not a stated price or the value to a student.',
    };
  }
  if (year === '2026-27') {
    if (!shown.has('budgetBrandedBicycles2026_27') || !shown.has('budgetAmount2026_27')) return { valid: false, error: 'source_fact_not_verified' };
    const f = FIGURES.y2026_27;
    return {
      valid: true,
      year,
      derived: true,
      approximate: true,
      averageRs: round((f.crore * 1e7) / f.studentsApprox),
      basis: 'Rs 277 crore divided by approximately 5.32 lakh students (the speech\'s own rounded figures).',
      caveat: 'The allocation covers branded bicycles with helmets and water bottles, and the student count is approximate, so this is a rough average and not a price. The speech states no per-bicycle price.',
    };
  }
  return { valid: false, error: 'unsupported_year' };
}

// ---------------------------------------------------------------- route finder

export const CATEGORIES = Object.freeze(['bc_mbc_dnc', 'sc_st_adc', 'other', 'unsure']);
export const SCHOOL_TYPES = Object.freeze(['government', 'government_aided', 'partly_aided', 'private_unaided', 'unsure']);
const YN = new Set(['yes', 'no', 'unsure']);

/**
 * Compares fixed answers with what the sources say and names the department route and the person to ask. `class_xi` is yes,
 * no or unsure; `category` and `schoolType` come from fixed lists; `hostelInSchoolPremisesOrResidential` is yes, no or unsure
 * (the 2023-24 Backward Classes charter excludes such students, which may have changed). The result is `matches_sources`,
 * `does_not_match` or `cannot_tell`. It never says "eligible": the school decides and the sources describe no application.
 */
export function routeFinder(record, answers = {}, now, options = {}) {
  const { class_xi: classXi, category, schoolType, hostelInSchoolPremisesOrResidential: hostel } = answers;
  if (!YN.has(classXi) || !CATEGORIES.includes(category) || !SCHOOL_TYPES.includes(schoolType) || !YN.has(hostel)) return { valid: false, error: 'invalid_answers' };
  const shown = shownFields(record, now, options);
  const reasons = [];
  const add = (clause, met, text, field) => reasons.push({ clause, met, text, field });

  add('class', classXi === 'yes' ? true : classXi === 'no' ? false : null,
    classXi === 'yes' ? 'Class XI is the class in every source read.' : classXi === 'no' ? 'Every source read is for Class XI students.' : 'Whether the student is in Class XI is not clear.', 'budgetBrandedBicycles2026_27');
  const govtSchool = ['government', 'government_aided', 'partly_aided'].includes(schoolType);
  add('school', govtSchool ? true : schoolType === 'private_unaided' ? false : null,
    govtSchool ? 'The sources cover Government, Government-aided and partly aided schools.' : schoolType === 'private_unaided' ? 'The sources cover Government, Government-aided and partly aided schools only.' : 'The school type is not clear.', 'bcCharter');
  add('hostel', hostel === 'no' ? true : hostel === 'yes' ? false : null,
    hostel === 'no' ? 'The 2023-24 Backward Classes charter\'s hostel and residential-school exclusion does not apply.' : hostel === 'yes' ? 'The 2023-24 Backward Classes charter excludes students in hostels inside the school premises and residential schools. That charter may be out of date; ask the school.' : 'Whether the hostel exclusion applies is not clear.', 'bcCharter');

  let result = 'matches_sources';
  if (reasons.some((r) => r.met === false)) result = 'does_not_match';
  else if (reasons.some((r) => r.met === null)) result = 'cannot_tell';

  let route;
  if (category === 'bc_mbc_dnc' && shown.has('bcCharter')) route = { department: 'Backward Classes, Most Backward Classes and Denotified Communities Welfare Department', contact: 'Concerned school headmaster', field: 'bcCharter' };
  else if (category === 'sc_st_adc' && shown.has('adtwCharter')) route = { department: 'Adi Dravidar and Tribal Welfare Department', contact: 'Headmaster of the school', field: 'adtwCharter' };
  else route = { department: null, contact: 'School headmaster', field: 'budgetBrandedBicycles2026_27', note: 'The 2026-27 speech names no department or route for other students; ask the school.' };

  return {
    valid: true,
    result,
    reasons,
    route,
    status: bicycleStatus(record, now, options),
    caveat: 'This only compares your answers with what the sources say. It is not an eligibility decision. The charters are for 2023-24, no source read describes an application, and the school decides.',
    fraudWarning: FRAUD_WARNING,
  };
}

// ---------------------------------------------------------------- printable

/** Plain-text lines for a printed or offline hand-out. Each line carries its source; none says the scheme is open. */
export function printableBicycleGuide(records, now, options = {}) {
  const lines = [];
  for (const record of records) {
    const st = bicycleStatus(record, now, options);
    const view = reviewDeviceRecord(record, now, options);
    lines.push(`${record.name}`);
    lines.push(`  Status: ${st.status}. ${st.message}`);
    for (const f of view.facts) lines.push(`  - ${f.value} (source: ${f.sourceUrl}; ${f.locator}; last checked ${f.lastVerifiedOn})`);
    for (const w of view.withheld) lines.push(`  - [withheld: ${w.field} is ${w.state}]`);
    const c = costPerBicycle(record, '2024-25', now, options);
    if (c.valid) lines.push(`  Derived: ${c.basis} ${c.caveat}`);
    for (const n of record.notRead) lines.push(`  Not read: ${n}`);
  }
  lines.push(...SAFETY_NOTES.map((n) => `Note: ${n}`));
  lines.push(...COVERAGE_GAPS.map((g) => `Not covered: ${g}`));
  lines.push('Offline help: ask your school headmaster, the District Backward Classes and Minorities Welfare Officer or a Common Service Centre. Do not give documents to an agent.');
  return lines;
}

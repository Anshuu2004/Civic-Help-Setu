/**
 * Mobility device guide logic: tricycles and wheelchairs (#2555).
 *
 * A pure, dependency-free layer over src/data/issue2555MobilityDevicesData.js. It reuses the fact checks, freshness rules,
 * route-status rules, scheme-period check, integrity check and quote check of the disability-device engine (#2477, built on the
 * #2439 directory engine) by import, and adds only what is specific to mobility devices:
 *
 * - a screen of fixed answers against the clauses the scheme text sets for motorised tricycles and wheelchairs, one reason per clause;
 * - the gap between a motorised device's listed maximum price and the Rs 50,000 subsidy limit, and a date for the five-year gap;
 * - a match of a functional need with the Tamil Nadu department's printed conditions.
 *
 * None of these says a person is eligible. Dates are calendar days in India Standard Time. Nothing here stores or sends user data
 * and no document, Aadhaar or bank detail is accepted: inputs are fixed choices and a date.
 */

import {
  reviewDeviceRecord, evaluateSchemePeriod, findIntegrityProblems, checkQuotesAgainstText, documentGuide, listDeviceBenefits,
  FRAUD_WARNING, WINDOW_STATUS, QUOTE_MAX_WORDS, istDay,
} from './issue2477DisabilityDeviceService.js';
import { parseDay } from './issue2439AssetBenefitService.js';
import {
  MOBILITY_RECORDS, MOTORISED_ITEMS, MOTORISED_RULE, COVERAGE_GAPS, SAFETY_NOTES, FETCH_EVIDENCE, LAST_VERIFIED,
} from '../data/issue2555MobilityDevicesData.js';

export {
  reviewDeviceRecord, evaluateSchemePeriod, findIntegrityProblems, checkQuotesAgainstText, documentGuide, listDeviceBenefits,
  FRAUD_WARNING, WINDOW_STATUS, QUOTE_MAX_WORDS, istDay,
  MOBILITY_RECORDS, MOTORISED_ITEMS, MOTORISED_RULE, COVERAGE_GAPS, SAFETY_NOTES, FETCH_EVIDENCE, LAST_VERIFIED,
};

const shownFields = (record, now, options) => new Set(reviewDeviceRecord(record, now, options).facts.map((f) => f.field));
const YN = new Set(['yes', 'no', 'unsure']);

// ---------------------------------------------------------------- motorised device screen

export const DISABILITY_BANDS = Object.freeze(['below_40', 'from_40_to_79', 'from_80']);
export const AGE_BANDS = Object.freeze(['under_16', 'from_16']);

/**
 * Compares fixed answers with the clauses the scheme text prints for a motorised tricycle or wheelchair: disability of 80% or more
 * (40% for school students in Class IX to XII aged 16 or more under the school part), age 16 or more, no cognitive impairment
 * with severe disability, and no motorised device in the last five years. The result is `meets_text_conditions`,
 * `does_not_meet` or `cannot_tell`, with one reason per clause. It never says "eligible": UDID, income, the agency's assessment
 * and the scheme's continuation also apply, and the scheme period stated in the text has ended.
 */
export function motorisedScreen(record, answers = {}, now, options = {}) {
  const shown = shownFields(record, now, options);
  const needed = ['motorisedCriteria', 'eightyPercent', 'cognitiveExclusion', 'studentRelaxation'];
  if (!needed.every((f) => shown.has(f))) return { valid: false, error: 'source_facts_not_verified' };
  const { disability, age, student9to12, cognitiveImpairment, motorisedInLastFiveYears } = answers;
  if (!DISABILITY_BANDS.includes(disability) || !AGE_BANDS.includes(age)
      || ![student9to12, cognitiveImpairment, motorisedInLastFiveYears].every((v) => YN.has(v))) {
    return { valid: false, error: 'invalid_answers' };
  }
  const reasons = [];
  const add = (clause, met, text, factField) => reasons.push({ clause, met, text, factField });

  const studentRoute = student9to12 === 'yes' && age === 'from_16';
  if (disability === 'from_80') add('disability', true, 'Disability of 80% or more meets the text\'s condition.', 'eightyPercent');
  else if (disability === 'from_40_to_79') {
    if (studentRoute) add('disability', true, 'The text relaxes the 80% condition to 40% for school students in Class IX to XII aged 16 or more under the school (ADIP-SSA) part.', 'studentRelaxation');
    else if (student9to12 === 'unsure') add('disability', null, 'The 80% condition is relaxed to 40% only for school students in Class IX to XII aged 16 or more; whether you are one is not clear.', 'studentRelaxation');
    else add('disability', false, 'Disability of 40% to 79% is below the 80% condition, and the school relaxation does not apply on these answers.', 'eightyPercent');
  } else add('disability', false, 'Disability below 40% is below every condition in the text.', 'eightyPercent');

  add('age', age === 'from_16', age === 'from_16' ? 'Age 16 or more meets the text\'s condition.' : 'The text provides motorised devices to persons aged 16 years and above.', 'motorisedCriteria');
  add('cognitive', cognitiveImpairment === 'no' ? true : cognitiveImpairment === 'yes' ? false : null,
    cognitiveImpairment === 'no' ? 'No cognitive impairment, so the exclusion does not apply.' : cognitiveImpairment === 'yes' ? 'The text rules out a motorised device where severe disability comes with cognitive impairment.' : 'Whether the cognitive exclusion applies is not clear.', 'cognitiveExclusion');
  add('repeat', motorisedInLastFiveYears === 'no' ? true : motorisedInLastFiveYears === 'yes' ? false : null,
    motorisedInLastFiveYears === 'no' ? 'No motorised device in the last five years meets the once-in-five-years condition.' : motorisedInLastFiveYears === 'yes' ? 'The text allows a motorised device once in five years.' : 'Whether five years have passed is not clear.', 'motorisedCriteria');

  let result = 'meets_text_conditions';
  if (reasons.some((r) => r.met === false)) result = 'does_not_meet';
  else if (reasons.some((r) => r.met === null)) result = 'cannot_tell';
  const period = evaluateSchemePeriod(record, now);
  return {
    valid: true,
    result,
    reasons,
    schemePeriod: period,
    caveat: 'This only compares your answers with the clauses printed in the scheme text. It is not an eligibility decision. A UDID, income proof, the agency\'s assessment and the scheme\'s continuation after its stated period also apply. A manual tricycle or wheelchair has lower conditions in the text; ask the agency.',
    fraudWarning: FRAUD_WARNING,
  };
}

// ---------------------------------------------------------------- price gap

/**
 * The gap between a motorised device's listed maximum price and the Rs 50,000 subsidy limit. The scheme prints a limit of
 * Rs 50,000 but does not say whether the 50% income rule of para 7.01 (monthly income Rs 22,501 to Rs 30,000) also applies to this
 * device, so both figures are given and the result says so. Ceilings at the listed maximum price; the agency's price may be lower.
 */
export function motorisedPriceGap(record, itemId, now, options = {}) {
  const item = MOTORISED_ITEMS.find((i) => i.id === itemId);
  if (!item) return { valid: false, error: 'unknown_item' };
  const shown = shownFields(record, now, options);
  if (!shown.has(item.factField) || !shown.has(MOTORISED_RULE.factField)) return { valid: false, error: 'source_facts_not_verified' };
  const limit = MOTORISED_RULE.subsidyRs;
  const full = Math.min(item.maxPriceRs, limit);
  const half = Math.min(item.maxPriceRs / 2, limit);
  return {
    valid: true,
    itemId,
    maxPriceRs: item.maxPriceRs,
    subsidyLimitRs: limit,
    ceilingIfFullCostRs: full,
    gapIfFullCostRs: item.maxPriceRs - full,
    ceilingIfIncomeHalfRuleAppliesRs: half,
    gapIfIncomeHalfRuleAppliesRs: item.maxPriceRs - half,
    illustrative: true,
    statement: `The listed maximum price is Rs ${item.maxPriceRs.toLocaleString('en-IN')} and the subsidy limit is Rs ${limit.toLocaleString('en-IN')}. The text does not say whether the 50% rule for monthly income from Rs 22,501 also applies, so the gap is Rs ${(item.maxPriceRs - full).toLocaleString('en-IN')} if it does not and Rs ${(item.maxPriceRs - half).toLocaleString('en-IN')} if it does. The agency's actual price may be lower. Extra can come from CSR, MP-MLA funds, a State scheme or you; ask the agency before paying.`,
  };
}

// ---------------------------------------------------------------- five-year gap

/** The first day after the five-year gap the text prints for motorised devices. The agency decides; this applies the wording to a date. */
export function nextMotorisedDate(receivedOn, now) {
  const got = parseDay(receivedOn);
  const today = istDay(now);
  if (!got) return { valid: false, error: 'invalid_date' };
  if (got > today) return { valid: false, error: 'date_in_future' };
  const [y, m, d] = got.split('-').map(Number);
  const ny = y + MOTORISED_RULE.repeatYears;
  const last = new Date(Date.UTC(ny, m, 0)).getUTCDate();
  const next = `${ny}-${String(m).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
  return {
    valid: true,
    receivedOn: got,
    printedGapEndsOn: next,
    gapPassed: next <= today,
    caveat: 'This applies the text\'s "once in five years" wording to the date you give. The Implementing Agency decides.',
  };
}

// ---------------------------------------------------------------- Tamil Nadu need match

export const TN_NEEDS = Object.freeze({
  both_legs_affected_over_12: { label: 'Both lower limbs affected, age above 12', devices: [['tricycle', 'Tricycle (upper limbs normal)'], ['foldableWheelchair', 'Foldable wheelchair']] },
  muscular_dystrophy_or_tetraplegia: { label: 'Muscular dystrophy or tetraplegia', devices: [['batteryWheelchair', 'Battery operated wheelchair']] },
  cerebral_palsy_over_12: { label: 'Cerebral palsy, age above 12', devices: [['cerebralPalsyWheelchair', 'Modified special wheelchair']] },
  both_legs_affected_adult_student_or_working: { label: 'Both legs affected, age above 18, student, working in a private organisation or self-employed', devices: [['retrofittedScooter', 'Retrofitted petrol scooter']] },
});

/**
 * The Tamil Nadu devices whose printed condition matches a functional need. A reading aid that never says a person is eligible;
 * the department decides, the pages are dated April 2024, and no year, number of devices or income rule is stated.
 */
export function tamilNaduDevicesForNeed(record, need, now, options = {}) {
  if (!Object.hasOwn(TN_NEEDS, need)) return { valid: false, error: 'invalid_need' };
  const shown = shownFields(record, now, options);
  const n = TN_NEEDS[need];
  const devices = n.devices.filter(([field]) => shown.has(field)).map(([field, label]) => ({ field, label, value: record.facts[field].value, sourceUrl: record.facts[field].sourceUrl }));
  return {
    valid: true,
    need: n.label,
    devices,
    unverified: n.devices.filter(([field]) => !shown.has(field)).map(([field]) => field),
    applyAt: shown.has('applicationRoute') ? 'The District Differently Abled Welfare Officer of your district (the page says the prescribed application is available there).' : null,
    caveat: 'This only matches a need with the department\'s printed conditions. It is not an eligibility decision. The pages are dated April 2024 and state no year, income limit or number of devices.',
    fraudWarning: FRAUD_WARNING,
  };
}

// ---------------------------------------------------------------- printable

/** Plain-text lines for a printed or offline hand-out. Each line carries its source; no line says an application is open. */
export function printableMobilityGuide(records, now, options = {}) {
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
  lines.push('Offline help: ask at the District Differently Abled Welfare or Social Welfare office, a National Institute, CRC or ALIMCO centre, or a Common Service Centre. Take your documents with you; do not give them to an agent.');
  return lines;
}

/**
 * Assistive devices for blindness and low vision: guide logic (#2557).
 *
 * A pure, dependency-free layer over src/data/issue2557VisualImpairmentDevicesData.js. It reuses the fact checks, freshness rules,
 * route-status rules, scheme-period check, integrity check and quote check of the disability-device engine (#2477, built on the
 * #2439 directory engine) by import, and adds only what is specific to the device list:
 *
 * - a catalogue of the listed devices with price ceilings, shown only while the fact behind each item passes the freshness rules;
 * - a coarse class filter and a repeat-gap date, taken from the "Class X and above, once in N years" wording of the list;
 * - a subsidy ceiling per item and income band, worked from the scheme's two printed rules, labelled as a ceiling and as
 *   illustrative because the text does not say how the rules combine.
 *
 * Nothing here says a person is eligible. Dates are calendar days in India Standard Time. Nothing here stores or sends user data
 * and no document, Aadhaar or bank detail is accepted: inputs are fixed choices and dates.
 */

import {
  reviewDeviceRecord, evaluateSchemePeriod, findIntegrityProblems, checkQuotesAgainstText, documentGuide, listDeviceBenefits,
  FRAUD_WARNING, WINDOW_STATUS, QUOTE_MAX_WORDS, istDay,
} from './issue2477DisabilityDeviceService.js';
import { parseDay } from './issue2439AssetBenefitService.js';
import {
  VISUAL_DEVICE_RECORDS, DEVICE_ITEMS, QUANTUM_RULE, COVERAGE_GAPS, SAFETY_NOTES, FETCH_EVIDENCE, LAST_VERIFIED,
} from '../data/issue2557VisualImpairmentDevicesData.js';

export {
  reviewDeviceRecord, evaluateSchemePeriod, findIntegrityProblems, checkQuotesAgainstText, documentGuide, listDeviceBenefits,
  FRAUD_WARNING, WINDOW_STATUS, QUOTE_MAX_WORDS, istDay,
  VISUAL_DEVICE_RECORDS, DEVICE_ITEMS, QUANTUM_RULE, COVERAGE_GAPS, SAFETY_NOTES, FETCH_EVIDENCE, LAST_VERIFIED,
};

export const INCOME_BANDS = Object.freeze(['upto_22500', 'from_22501_to_30000', 'above_30000']);
export const MAX_CLASS = 12;

const shownFields = (record, now, options) => new Set(reviewDeviceRecord(record, now, options).facts.map((f) => f.field));
const itemById = (id) => DEVICE_ITEMS.find((i) => i.id === id);

// ---------------------------------------------------------------- catalogue

/**
 * The listed devices whose source fact is currently shown. An item whose fact is stale or unverified is left out and named in
 * `withheld`, so a price from an out-of-date check is never presented. `deafBlind` items are only included when asked for.
 */
export function deviceCatalog(record, now, options = {}, { includeDeafBlind = false } = {}) {
  const shown = shownFields(record, now, options);
  const items = [];
  const withheld = [];
  for (const item of DEVICE_ITEMS) {
    if (item.deafBlindOnly && !includeDeafBlind) continue;
    if (shown.has(item.factField)) items.push({ ...item, priceIsCeiling: true });
    else withheld.push({ id: item.id, field: item.factField });
  }
  return {
    items,
    withheld,
    note: 'Prices are the list\'s maximum prices including taxes, not what a person pays. Listing a device does not mean an agency has it in stock or that you qualify.',
  };
}

// ---------------------------------------------------------------- class filter

/**
 * Devices whose printed class window includes `schoolClass` (1 to 12), plus devices that print no class condition. A reading aid:
 * it never says a person is eligible, because disability certification, income and the repeat gap also apply.
 */
export function itemsForClass(record, schoolClass, now, options = {}, { includeDeafBlind = false } = {}) {
  if (!Number.isInteger(schoolClass) || schoolClass < 1 || schoolClass > MAX_CLASS) return { valid: false, error: 'invalid_class' };
  const { items, withheld } = deviceCatalog(record, now, options, { includeDeafBlind });
  const fits = items.filter((i) => (i.classMin == null || schoolClass >= i.classMin) && (i.classMax == null || schoolClass <= i.classMax));
  return {
    valid: true,
    schoolClass,
    items: fits,
    notForThisClass: items.filter((i) => !fits.includes(i)).map((i) => ({ id: i.id, reason: i.classMin != null && schoolClass < i.classMin ? `printed for Class ${i.classMin} and above` : `printed for Classes ${i.classMin} to ${i.classMax}` })),
    withheld,
    caveat: 'This only compares the class with the list\'s printed class conditions. It is not an eligibility decision: a disability certificate or UDID, income and the repeat gap also apply.',
    fraudWarning: FRAUD_WARNING,
  };
}

// ---------------------------------------------------------------- subsidy ceiling

/**
 * An illustrative ceiling on the subsidy for one listed item, at the item's maximum price, from the two rules the scheme prints:
 * the cost rule (paras 7.0 i and ii) and the income rule (para 7.01). The text does not say how they combine, so the lower of the
 * two is shown and the result says so. The beneficiary gap is the part met from other funds or by the person. The actual price
 * paid by an agency may be lower than the ceiling.
 */
export function subsidyCeiling(record, itemId, incomeBand, now, options = {}) {
  const item = itemById(itemId);
  if (!item || !INCOME_BANDS.includes(incomeBand)) return { valid: false, error: 'invalid_choice' };
  const shown = shownFields(record, now, options);
  if (!shown.has(item.factField) || !shown.has(QUANTUM_RULE.factField)) return { valid: false, error: 'source_facts_not_verified' };
  if (incomeBand === 'above_30000') {
    return { valid: true, itemId, maxPriceRs: item.maxPriceRs, subsidyCeilingRs: 0, beneficiaryGapRs: item.maxPriceRs, reason: 'The scheme text sets the income limit at Rs 30,000 per month.', illustrative: true };
  }
  const price = item.maxPriceRs;
  const incomeAmount = incomeBand === 'upto_22500' ? price : price / 2;
  let costAmount;
  if (price <= QUANTUM_RULE.fullCostUpToRs) costAmount = price;
  else if (price <= QUANTUM_RULE.partialCostUpToRs) costAmount = QUANTUM_RULE.partialCapRs;
  else return { valid: true, itemId, maxPriceRs: price, subsidyCeilingRs: null, reason: 'The cost rule in the text stops at Rs 30,000; this price is above it.', illustrative: true };
  const ceiling = Math.min(incomeAmount, costAmount);
  return {
    valid: true,
    itemId,
    maxPriceRs: price,
    incomeRuleAmountRs: incomeAmount,
    costRuleAmountRs: costAmount,
    subsidyCeilingRs: ceiling,
    beneficiaryGapRs: price - ceiling,
    illustrative: true,
    statement: `At the listed maximum price of Rs ${price.toLocaleString('en-IN')}, the lower of the scheme's cost rule (Rs ${costAmount.toLocaleString('en-IN')}) and income rule (Rs ${incomeAmount.toLocaleString('en-IN')}) is Rs ${ceiling.toLocaleString('en-IN')}. The text does not say how the two rules combine, and the agency's actual price may be lower. The gap can be met from CSR, MP-MLA funds, a State scheme or by you; ask the Implementing Agency before paying anything.`,
  };
}

// ---------------------------------------------------------------- repeat gap

/**
 * The first day after the printed repeat gap for an item, from the day help was last received. Only items that print a gap are
 * accepted. The scheme text also has a general three-year rule for other aids; this does not compute that rule. The result is the
 * list's wording applied to a date, and the agency decides.
 */
export function nextRepeatDate(itemId, receivedOn, now) {
  const item = itemById(itemId);
  const got = parseDay(receivedOn);
  const today = istDay(now);
  if (!item) return { valid: false, error: 'unknown_item' };
  if (item.repeatYears == null) return { valid: false, error: 'no_printed_repeat_gap' };
  if (!got) return { valid: false, error: 'invalid_date' };
  if (got > today) return { valid: false, error: 'date_in_future' };
  const [y, m, d] = got.split('-').map(Number);
  const ny = y + item.repeatYears;
  const last = new Date(Date.UTC(ny, m, 0)).getUTCDate();
  const next = `${ny}-${String(m).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
  return {
    valid: true,
    itemId,
    repeatYears: item.repeatYears,
    receivedOn: got,
    printedGapEndsOn: next,
    gapPassed: next <= today,
    caveat: 'This applies the list\'s "once in N years" wording to the date you give. The Implementing Agency decides, and other aids follow a three-year rule that is not calculated here.',
  };
}

// ---------------------------------------------------------------- printable

/** Plain-text lines for a printed or offline hand-out. Each line carries its source; no line says an application is open. */
export function printableVisualGuide(records, now, options = {}) {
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
  lines.push('Offline help: ask at the District Social Welfare or disability office, a National Institute for visual disabilities, a CRC or a Common Service Centre. Take your documents with you; do not give them to an agent.');
  return lines;
}

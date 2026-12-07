/**
 * Gujarat NAMO e-Tablet scheme guide logic (#2485).
 *
 * A pure, dependency-free layer over src/data/issue2485GujaratNamoTabletData.js. It reuses the fact checks, freshness rules,
 * route-status rules, integrity check and quote check of the disability-device engine (#2477, which itself reuses the #2439
 * directory engine) by import, and adds only what is specific to this scheme:
 *
 * - a status label that keeps a scheme whose only dated text is from 2018 as `historical_unconfirmed`, never open;
 * - the token-price versus market-price arithmetic, labelled as derived from the page's own numbers, so that a concession is not
 *   read as a free device or a cash subsidy;
 * - a coarse self-check against the three conditions the page states. It never says a person is eligible.
 *
 * Dates are calendar days in India Standard Time. Nothing here stores or sends user data.
 */

import {
  reviewDeviceRecord, findIntegrityProblems, checkQuotesAgainstText, documentGuide, listDeviceBenefits,
  FRAUD_WARNING, WINDOW_STATUS, QUOTE_MAX_WORDS, istDay,
} from './issue2477DisabilityDeviceService.js';
import { parseDay } from './issue2439AssetBenefitService.js';
import { NAMO_TABLET_RECORDS, COVERAGE_GAPS, SAFETY_NOTES, FETCH_EVIDENCE, LAST_VERIFIED } from '../data/issue2485GujaratNamoTabletData.js';

export {
  findIntegrityProblems, checkQuotesAgainstText, documentGuide, listDeviceBenefits, FRAUD_WARNING, WINDOW_STATUS, QUOTE_MAX_WORDS, istDay,
  NAMO_TABLET_RECORDS, COVERAGE_GAPS, SAFETY_NOTES, FETCH_EVIDENCE, LAST_VERIFIED,
};

export const NAMO_STATUS = Object.freeze({
  HISTORICAL_UNCONFIRMED: 'historical_unconfirmed',
  UNVERIFIED: 'unverified',
});

const DAY_MS = 24 * 60 * 60 * 1000;
const dayDiff = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);

// ---------------------------------------------------------------- status

/**
 * Status of a NAMO tablet record on `now`. A record flagged historical, or whose scheme text is more than two years old, is
 * `historical_unconfirmed`: shown with the age of the text and never as open. A record with no shown fact is `unverified`.
 */
export function namoStatus(record, now, options = {}) {
  const view = reviewDeviceRecord(record, now, options);
  const today = istDay(now);
  const textDate = parseDay(record.schemeTextDate);
  const ageDays = textDate ? dayDiff(textDate, today) : null;
  const old = ageDays != null && ageDays > 730;
  let status;
  if (view.facts.length === 0) status = NAMO_STATUS.UNVERIFIED;
  else if (record.historical || old || textDate == null) status = NAMO_STATUS.HISTORICAL_UNCONFIRMED;
  else status = NAMO_STATUS.UNVERIFIED;
  return {
    id: record.id,
    status,
    showAsOpen: false,
    schemeTextDate: textDate,
    schemeTextAgeYears: ageDays == null ? null : Math.floor(ageDays / 365.25),
    windowStatus: view.window.status,
    message: status === NAMO_STATUS.HISTORICAL_UNCONFIRMED
      ? `The scheme text on the official page is dated ${textDate ?? 'on an unknown date'}. No dated current notice, year or application window was found, so this is shown as historical and not as open.`
      : 'No fact could be shown from the verified sources, so nothing is stated about this scheme.',
  };
}

// ---------------------------------------------------------------- subsidy versus free

const rupees = (n) => `Rs ${n.toLocaleString('en-IN')}`;

/**
 * What the page's own numbers say about the token price. This is arithmetic on the page's figures, not a government statement of
 * the subsidy. It exists to show that the benefit is a concession (the student pays something), not a free tablet.
 */
export function contributionBreakdown(record, now, options = {}) {
  const view = reviewDeviceRecord(record, now, options);
  const shown = view.facts.some((f) => f.field === record.amounts?.factField);
  const a = record.amounts;
  if (!a || !shown) return { available: false, reason: 'price_fact_not_shown' };
  const { tokenRs, marketLowRs, marketHighRs } = a;
  if (![tokenRs, marketLowRs, marketHighRs].every(Number.isFinite) || marketLowRs <= 0 || marketHighRs < marketLowRs || tokenRs > marketLowRs) {
    return { available: false, reason: 'invalid_amounts' };
  }
  const pct = (n) => Math.round(n * 10) / 10;
  return {
    available: true,
    kind: 'concession',
    derived: true,
    studentPaysRs: tokenRs,
    marketPriceRs: { low: marketLowRs, high: marketHighRs },
    studentShareOfMarketPricePercent: { low: pct((tokenRs / marketHighRs) * 100), high: pct((tokenRs / marketLowRs) * 100) },
    impliedConcessionRs: { low: marketLowRs - tokenRs, high: marketHighRs - tokenRs },
    isFree: false,
    isCashPayment: false,
    sourceUrl: record.facts[a.factField].sourceUrl,
    statement: `The page says the student submits ${rupees(tokenRs)} for a tablet it prices at ${rupees(marketLowRs)} to ${rupees(marketHighRs)}. That is about ${pct((tokenRs / marketHighRs) * 100)}% to ${pct((tokenRs / marketLowRs) * 100)}% of the market price, so it is a concession and not a free device. The government's own subsidy figure is not stated; these numbers are worked out from the page.`,
  };
}

// ---------------------------------------------------------------- self-check

export const COURSE_TYPES = Object.freeze(['college-first-year', 'polytechnic-first-year', 'other-year-or-course']);

/**
 * Compares three answers with the three conditions the page states: 12th passed from a recognised board in Gujarat, first year, and a
 * college or polytechnic course. Answers are `yes`, `no` or `unsure`. The result is `meets_page_conditions`, `does_not_meet`
 * or `cannot_tell`. It is a reading aid: it never says "eligible", because the page lists no income rule or selection step and its
 * status is unconfirmed. Nothing is stored.
 */
export function selfCheck(answers = {}) {
  const allowedYn = new Set(['yes', 'no', 'unsure']);
  const passed12 = answers.passed12InGujarat;
  const course = answers.course;
  if (!allowedYn.has(passed12) || !COURSE_TYPES.includes(course)) return { valid: false, error: 'invalid_answers', result: null };
  const checks = [
    { condition: '12th examination passed from a recognised institution and board in Gujarat', met: passed12 === 'yes' ? true : passed12 === 'no' ? false : null },
    { condition: 'First year of college or a polytechnic course', met: course === 'other-year-or-course' ? false : true },
  ];
  let result = 'meets_page_conditions';
  if (checks.some((c) => c.met === false)) result = 'does_not_meet';
  else if (checks.some((c) => c.met === null)) result = 'cannot_tell';
  return {
    valid: true,
    result,
    checks,
    caveat: 'This only compares your answers with the conditions printed on an undated official page. It is not an eligibility decision. The scheme\'s current status is not confirmed, and the page lists no income limit, selection step or document list. Ask your college or the Knowledge Consortium of Gujarat office.',
    fraudWarning: FRAUD_WARNING,
  };
}

// ---------------------------------------------------------------- printable

/** Plain-text lines for a printed or offline hand-out. Every line is tied to its source and none says the scheme is open. */
export function printableNamoGuide(records, now, options = {}) {
  const lines = [];
  for (const record of records) {
    const st = namoStatus(record, now, options);
    lines.push(`${record.name}`);
    lines.push(`  Status: ${st.status}. ${st.message}`);
    const view = reviewDeviceRecord(record, now, options);
    for (const f of view.facts) lines.push(`  - ${f.value} (source: ${f.sourceUrl}; ${f.locator}; last checked ${f.lastVerifiedOn})`);
    for (const w of view.withheld) lines.push(`  - [withheld: ${w.field} is ${w.state}]`);
    const cb = contributionBreakdown(record, now, options);
    if (cb.available) lines.push(`  Derived: ${cb.statement}`);
    for (const n of record.notRead) lines.push(`  Not read: ${n}`);
  }
  lines.push(...SAFETY_NOTES.map((n) => `Note: ${n}`));
  lines.push(...COVERAGE_GAPS.map((g) => `Not covered: ${g}`));
  lines.push('Offline help: ask at your college office, the Knowledge Consortium of Gujarat office or a Common Service Centre. Take your documents with you; do not give them to an agent.');
  return lines;
}

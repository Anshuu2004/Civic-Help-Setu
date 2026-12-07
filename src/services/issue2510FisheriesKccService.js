/**
 * Fisheries Kisan Credit Card guide engine (#2510).
 *
 * A pure, dependency-free service over src/data/issue2510FisheriesKccData.js. It holds no scheme facts. Fact checks, programme status
 * and record views are reused from the #2535 support engine (which reuses #2346). This file adds what is specific to a credit
 * facility: a loan-amount band check against the printed limits, a one-year interest illustration, a bank-led application outline and
 * an indicative activity match. A KCC is a repayable loan; nothing here says a person qualifies or that a loan will be sanctioned.
 * Nothing here sends or stores user data.
 */

import * as base from './issue2535HandloomHandicraftSupportService.js';
import { istDay } from './issue2346ResearchFellowshipService.js';
import { FISHERIES_KCC_RECORDS, NOT_READ, SAFETY_WARNINGS } from '../data/issue2510FisheriesKccData.js';

export const { PROGRAMME_STATUS, diffRecords, MAX_VERIFICATION_AGE_DAYS, TIMEZONE, evaluateRecord, evaluateSupportFact, evaluateProgrammeStatus, listRecords } = base;

const COLLATERAL_FREE_LIMIT = 200_000;
const BUDGET_LIMIT = 500_000;
const NOMINAL_RATE_PERCENT = 7;
const PROMPT_INCENTIVE_PERCENT = 3;

export const ACTIVITIES = Object.freeze(['inland-aquaculture', 'marine-capture', 'group', 'buy-boat-pond-or-equipment']);

const toPaise = (rupees) => {
  const n = Number(rupees);
  if (!Number.isFinite(n) || n <= 0 || n > 100_000_000) throw new Error('amount must be a positive number of rupees (at most 10,00,00,000)');
  return Math.round(n * 100);
};

/**
 * Places an amount against the printed ceilings. It never says the bank will sanction that amount. Up to Rs 2 lakh: within the printed
 * collateral-free limit and within the amount the 2025 PIB release prices at 7% / 4%. Above Rs 2 lakh and up to Rs 5 lakh: within the
 * Budget 2025-26 limit but the sources do not settle whether subvention applies above Rs 2 lakh for fisheries. Above Rs 5 lakh: over
 * the printed limit.
 */
export function checkLoanAmount({ amountRupees }) {
  const paise = toPaise(amountRupees);
  const rupees = paise / 100;
  let band;
  let note;
  if (rupees <= COLLATERAL_FREE_LIMIT) {
    band = 'within_collateral_free_limit';
    note = 'At or below the Rs 2 lakh collateral-free limit printed in official documents. The bank still decides the limit and whether to sanction.';
  } else if (rupees <= BUDGET_LIMIT) {
    band = 'within_budget_limit_subvention_unsettled';
    note = 'Above the Rs 2 lakh collateral-free limit and within the Rs 5 lakh limit announced in Budget 2025-26. The Department of Fisheries report limits subvention to Rs 2 lakh; whether it now applies up to Rs 5 lakh was not settled by the sources. Ask the bank.';
  } else {
    band = 'above_printed_limit';
    note = 'Above the Rs 5 lakh KCC limit in the documents read. A different bank product would apply; ask the bank.';
  }
  return { amountRupees: rupees, band, note, collateralFreeLimitRupees: COLLATERAL_FREE_LIMIT, budgetLimitRupees: BUDGET_LIMIT };
}

/**
 * One year of simple interest on a user-entered amount at the printed rates: 7% a year, or 4% (7% less the 3% prompt repayment
 * incentive) for a borrower who repays on time. Only amounts up to Rs 2 lakh are priced because the 2025 release states the rates for
 * "up to Rs 2.00 lakhs". A real KCC is a revolving limit with day-wise interest; this is a rough guide, not a repayment schedule or a quote.
 */
export function interestIllustration({ principalRupees }) {
  const paise = toPaise(principalRupees);
  if (paise > COLLATERAL_FREE_LIMIT * 100) {
    return {
      priced: false,
      reason: 'The printed 7% / 4% terms are stated for loans up to Rs 2 lakh. For a larger amount no printed rate was read; ask the bank.',
      disclaimer: 'No figure is given.',
    };
  }
  const nominal = Math.round((paise * NOMINAL_RATE_PERCENT) / 100);
  const prompt = Math.round((paise * (NOMINAL_RATE_PERCENT - PROMPT_INCENTIVE_PERCENT)) / 100);
  return {
    priced: true,
    principal: paise / 100,
    oneYearInterestAt7Percent: nominal / 100,
    oneYearInterestAt4PercentIfRepaidOnTime: prompt / 100,
    principalIsRepayable: true,
    disclaimer: 'Rough one-year illustration from rates printed in 2025 documents. The 2026-27 terms were not confirmed. The principal is a loan and must be repaid. Not a quote or a repayment schedule.',
  };
}

/** The bank-led outline. Each step says what was read and what was not. It is guidance, not a form and it collects nothing. */
export function applicationOutline() {
  return [
    { step: 1, text: 'Check that your activity is working-capital for fishing or fish farming (seed, feed, fuel, labour, lease rent). A KCC does not pay for a boat, pond or equipment.', basis: 'fkcc-eligibility-and-activities' },
    { step: 2, text: 'Check the ownership or lease and the fishing or fish-farming licence or permission that your State requires.', basis: 'fkcc-eligibility-and-activities' },
    { step: 3, text: 'Go to a bank branch, or ask a Common Service Centre to help send the application to the branch. A one-page KCC form is on bank websites; it is written for crop KCC.', basis: 'fkcc-application-route' },
    { step: 4, text: 'Ask the bank for its list of documents for fisheries KCC. The documents for a fisheries applicant were not read.', basis: 'not_read' },
    { step: 5, text: 'The bank assesses your limit and decides whether to sanction. Ask for the interest rate and whether subvention and the prompt repayment incentive apply to your amount.', basis: 'fkcc-limits-and-collateral' },
    { step: 6, text: 'Repay on time to keep the prompt repayment incentive. The loan is repayable either way.', basis: 'fkcc-interest-terms' },
    { step: 7, text: 'If something goes wrong, ask the branch for its grievance route; the Department of Fisheries also has a Public Grievances Cell.', basis: 'fkcc-grievance-and-reach' },
  ];
}

const ANSWER_KEYS = Object.freeze(['activity']);

/** Indicative relevance from a fixed list of activities only. Buying a boat, pond or equipment is not working capital. */
export function indicativeMatches(records, answers) {
  const extra = Object.keys(answers || {}).filter((k) => !ANSWER_KEYS.includes(k));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  const { activity } = answers || {};
  if (!ACTIVITIES.includes(activity)) throw new Error('activity must be one of: ' + ACTIVITIES.join(', '));
  const working = activity !== 'buy-boat-pond-or-equipment';
  return records.map((r) => ({
    id: r.id,
    name: r.name,
    relevance: working || r.assetTypes.includes('application') ? 'may_be_relevant' : 'not_matching',
    note: working ? null : 'A KCC is for working capital. Buying a boat, pond or equipment needs a different loan; ask the bank.',
    disclaimer: 'Indicative only. This is not an eligibility decision; the bank decides.',
  }));
}

/** Plain-text lines with source, locator and dates on every fact. Records tied to an ended year are not called current. */
export function printableGuide(records, now, options = {}) {
  const lines = [`Fisheries Kisan Credit Card guide as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[0]}`];
  for (const record of records) {
    const v = evaluateRecord(record, now, options);
    lines.push(`- ${record.name} (${record.administeringBody}); ${v.benefitType}; ${v.programmeText}${v.reviewed ? '' : ' Awaiting maintainer review.'}`);
    lines.push(`    How to apply: ${record.application.route}; self-registration: ${record.application.selfRegistration}; application window: ${record.application.status}. ${record.application.note}`);
    for (const f of v.facts) lines.push(`    ${f.field}: ${f.value} [${f.sourceUrl}; ${f.locator}; published ${f.publishedOn ?? 'not printed'}; verified ${f.lastVerifiedOn}]`);
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  for (const n of NOT_READ) lines.push(`Not read: ${n}`);
  return lines;
}

export { FISHERIES_KCC_RECORDS };

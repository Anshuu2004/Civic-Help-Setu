/**
 * PMEGP margin money guide engine (#2491).
 *
 * A pure, dependency-free service over src/data/issue2491PmegpMarginMoneyData.js. It holds no scheme facts. Fact checks, record
 * status (dated window, historical, stale, source-age rules), freshness and version diffs come from the #2492, #2535 and #2346
 * engines and are reused. A fact is shown only with an official https source, a locator, a quote of at most 25 words, valid dates
 * (or an explicit "not printed" basis) and a recent verification. No record is shown as open without a dated official window.
 *
 * `illustrateCostSplit` shows how a project cost divides between own contribution, bank loan and the subsidy that the bank holds
 * for three years. It uses only the rates in RATE_TABLE, and only while the facts they come from can be shown. It is an
 * illustration, not a sanction: banks decide.
 *
 * Nothing here sends or stores user data. Inputs are numbers and fixed choices, never identifiers or free text.
 */

import {
  evaluateFact,
  evaluateRecord as evaluateBaseRecord,
  evaluateRecordStatus,
  evaluateWindow,
  RECORD_STATUS,
  RECORD_STATUS_TEXT,
  MAX_QUOTE_WORDS,
  MAX_SOURCE_AGE_DAYS,
  diffRecords,
  MAX_VERIFICATION_AGE_DAYS,
  TIMEZONE,
} from './issue2492SewingMachineAssistanceService.js';
import { istDay } from './issue2346ResearchFellowshipService.js';
import { BENEFIT_TYPES, RATE_TABLE, SAFETY_WARNINGS } from '../data/issue2491PmegpMarginMoneyData.js';

export {
  evaluateFact, evaluateRecordStatus, evaluateWindow, RECORD_STATUS, RECORD_STATUS_TEXT, MAX_QUOTE_WORDS, MAX_SOURCE_AGE_DAYS,
  diffRecords, MAX_VERIFICATION_AGE_DAYS, TIMEZONE, BENEFIT_TYPES, SAFETY_WARNINGS,
};

/** The #2492 public view, with this guide's benefit-type wording and warnings. */
export function evaluateRecord(record, now, options = {}) {
  const view = evaluateBaseRecord(record, now, options);
  return { ...view, benefitTypeMeaning: BENEFIT_TYPES[record.benefitType] ?? null, warnings: SAFETY_WARNINGS };
}

/** Records grouped by what may be said about them. */
export function listRecords(records, now, options = {}) {
  const groups = { current: [], closed: [], historical: [], unconfirmed: [], needsAttention: [] };
  for (const record of records) {
    const view = evaluateRecord(record, now, options);
    const s = view.status.status;
    if (view.showAsCurrent) groups.current.push(view);
    else if (s === RECORD_STATUS.CLOSED) groups.closed.push(view);
    else if (s === RECORD_STATUS.HISTORICAL) groups.historical.push(view);
    else if (s === RECORD_STATUS.SOURCE_OLD || s === RECORD_STATUS.SOURCE_UNDATED) groups.unconfirmed.push(view);
    else groups.needsAttention.push(view);
  }
  return groups;
}

// ---------------------------------------------------------------- cost illustration

const SECTORS = Object.freeze(['manufacturing', 'service']);
const CATEGORIES = Object.freeze(['general', 'special']);
const AREAS = Object.freeze(['rural', 'urban']);
const round2 = (n) => Math.round(n * 100) / 100;

const factShown = (records, ref, now, options) => {
  const f = records.find((r) => r.id === ref.recordId)?.facts?.[ref.field];
  return f ? evaluateFact(f, now, options).shown : false;
};

/**
 * Illustrates a new-unit project in lakh rupees. Inputs: `projectCostLakh` (a positive number), `sector`, `category` ("special"
 * means a listed special category) and `area`. Returns the part of the cost that earns subsidy (capped), the margin money, the
 * own contribution and the balance a bank would be asked to lend. If any source fact behind a rate cannot be shown now, it
 * returns `{ available: false }` instead of a number.
 */
export function illustrateCostSplit(records, input, now, options = {}) {
  const extra = Object.keys(input || {}).filter((k) => !['projectCostLakh', 'sector', 'category', 'area'].includes(k));
  if (extra.length) throw new Error(`Inputs not accepted: ${extra.join(', ')}`);
  const { projectCostLakh, sector, category, area } = input || {};
  if (typeof projectCostLakh !== 'number' || !Number.isFinite(projectCostLakh) || projectCostLakh <= 0 || projectCostLakh > 100000) {
    throw new Error('projectCostLakh must be a positive number');
  }
  if (!SECTORS.includes(sector)) throw new Error('sector must be one of: ' + SECTORS.join(', '));
  if (!CATEGORIES.includes(category)) throw new Error('category must be one of: ' + CATEGORIES.join(', '));
  if (!AREAS.includes(area)) throw new Error('area must be one of: ' + AREAS.join(', '));

  const refs = [RATE_TABLE.subsidyPercent[category].factRef, RATE_TABLE.projectCostCapLakh.factRef, RATE_TABLE.ownContributionPercent.factRef];
  const missing = refs.filter((r) => !factShown(records, r, now, options));
  if (missing.length) return { available: false, reason: 'rate_source_not_verified_now', missing, disclaimer: 'No figure is shown because a source for a rate is stale or unverified. Check the official portal.' };

  const cap = RATE_TABLE.projectCostCapLakh[sector];
  const rate = RATE_TABLE.subsidyPercent[category][area];
  const ownPct = RATE_TABLE.ownContributionPercent[category];
  const subsidised = Math.min(projectCostLakh, cap);
  const marginMoney = round2((subsidised * rate) / 100);
  const ownContribution = round2((projectCostLakh * ownPct) / 100);
  return {
    available: true,
    asOf: istDay(now),
    projectCostLakh,
    overCap: projectCostLakh > cap,
    costEarningSubsidyLakh: subsidised,
    subsidyPercent: rate,
    marginMoneyLakh: marginMoney,
    ownContributionPercent: ownPct,
    ownContributionLakh: ownContribution,
    bankLoanAskedLakh: round2(projectCostLakh - ownContribution),
    sources: refs.map((r) => ({ ...r })),
    explanation: 'The bank lends the project cost less your own contribution. The margin money is claimed by the bank from the Government and held in a locked account for 3 years; you still repay the loan. It is not free machinery and not cash to you.',
    disclaimer: 'Illustration only, from rates printed in a PIB reply of 1 Aug 2024. The revised guidelines were not read. A bank decides whether and how much to lend.',
  };
}

// ---------------------------------------------------------------- non-binding self-check

const CHOICES = Object.freeze({
  age18OrMore: ['yes', 'no', 'unsure'],
  newProject: ['yes', 'no', 'unsure'],
  governmentSubsidyBefore: ['yes', 'no', 'unsure'],
  familyMemberAssisted: ['yes', 'no', 'unsure'],
  projectBuysAssets: ['yes', 'no', 'unsure'],
});
export const SELF_CHECK_QUESTIONS = CHOICES;

/** Points to the rules that may rule a project out. Five fixed choices only; never says "eligible". */
export function selfCheck(answers) {
  const extra = Object.keys(answers || {}).filter((k) => !(k in CHOICES));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  for (const [k, allowed] of Object.entries(CHOICES)) if (!allowed.includes(answers?.[k])) throw new Error(`${k} must be one of: ${allowed.join(', ')}`);
  const rules = [
    ['age18OrMore', 'no', 'applicant', 'The applicant must be above 18 years of age.'],
    ['newProject', 'no', 'newProjectsOnly', 'Assistance is for new projects only; existing units are not eligible.'],
    ['governmentSubsidyBefore', 'yes', 'newProjectsOnly', 'A unit that already took a Government subsidy under another scheme is not eligible.'],
    ['familyMemberAssisted', 'yes', 'oneFamilyMember', 'Only one person per family can get assistance for a new enterprise.'],
    ['projectBuysAssets', 'no', 'assetRequired', 'A project without capital expenditure is not eligible.'],
  ];
  const against = [];
  const unknown = [];
  for (const [key, bad, field, text] of rules) {
    if (answers[key] === bad) against.push({ field, text });
    else if (answers[key] === 'unsure') unknown.push({ field, text });
  }
  return {
    result: against.length ? 'may_not_qualify' : unknown.length ? 'cannot_tell' : 'may_be_relevant',
    rulesThatMayApply: against,
    rulesToCheck: unknown,
    disclaimer: 'Indicative only. This is not an eligibility decision; the bank and the implementing agency decide. Read the official portal and ask the implementing office.',
  };
}

// ---------------------------------------------------------------- printable guide

/** Plain-text lines with source and dates for each fact. */
export function printableGuide(records, now, options = {}) {
  const lines = [`PMEGP guide as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[0]}`];
  for (const record of records) {
    const v = evaluateRecord(record, now, options);
    const win = v.applications.state === 'not_announced' ? 'not announced' : `${v.applications.state} (${v.applications.opensOn} to ${v.applications.closesOn})`;
    lines.push(`- ${record.name} (${record.administeringBody}); ${v.benefitType}; ${v.statusText}${v.reviewed ? '' : ' Awaiting maintainer review.'}`);
    lines.push(`    Applications: ${win}; route: ${v.route}. ${v.applicationNote}`);
    for (const f of v.facts) lines.push(`    ${f.field}: ${f.value} [${f.sourceUrl}; ${f.locator}; published ${f.publishedOn ?? 'not printed'}; verified ${f.lastVerifiedOn}]`);
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  return lines;
}

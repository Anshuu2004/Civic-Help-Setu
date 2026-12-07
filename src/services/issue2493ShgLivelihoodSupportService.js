/**
 * Women SHG livelihood support guide engine (#2493).
 *
 * A pure, dependency-free service over src/data/issue2493ShgLivelihoodSupportData.js. It holds no scheme facts. Fact checks, record
 * status (dated window, historical, stale, source-age rules), freshness and version diffs come from the #2492, #2535 and #2346
 * engines and are reused. A fact is shown only with an official https source, a locator, a quote of at most 25 words, valid dates
 * (or an explicit "not printed" basis) and a recent verification. No record is shown as open without a dated official window.
 *
 * `fundAmounts` reports the revolving fund and community investment fund from the facts that can be shown, and flags the
 * disagreement between sources instead of choosing silently. Nothing here sends or stores user data; the self-check takes three
 * fixed choices and never returns an eligibility decision.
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
import { BENEFIT_TYPES, SAFETY_WARNINGS } from '../data/issue2493ShgLivelihoodSupportData.js';

export {
  evaluateFact, evaluateRecordStatus, evaluateWindow, RECORD_STATUS, RECORD_STATUS_TEXT, MAX_QUOTE_WORDS, MAX_SOURCE_AGE_DAYS,
  diffRecords, MAX_VERIFICATION_AGE_DAYS, TIMEZONE, BENEFIT_TYPES, SAFETY_WARNINGS,
};

/** The #2492 public view with this guide's benefit-type wording and warnings. */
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

// ---------------------------------------------------------------- fund amounts

const shownFact = (records, recordId, field, now, options) => {
  const f = records.find((r) => r.id === recordId)?.facts?.[field];
  if (!f || !evaluateFact(f, now, options).shown) return null;
  return { field, value: f.value, sourceUrl: f.sourceUrl, publishedOn: f.publishedOn, locator: f.locator, quote: f.quote, lastVerifiedOn: f.lastVerifiedOn };
};

/**
 * The revolving fund and community investment fund as the shown facts state them. `conflict` is true when the explainer that
 * gives the lower figure can be shown alongside the newer ones; the newer figure is listed first and neither is dropped.
 * Facts that cannot be shown now are left out, and `available` is false when no current figure can be shown.
 */
export function fundAmounts(records, now, options = {}) {
  const id = 'nrlm-shg-capitalisation-support';
  const current = ['revolvingFundCurrent', 'communityInvestmentFundCurrent'].map((f) => shownFact(records, id, f, now, options)).filter(Boolean);
  const supporting = ['revolvingFund2025', 'panchasutra', 'cifPurpose', 'fundsStayWithGroup'].map((f) => shownFact(records, id, f, now, options)).filter(Boolean);
  const older = shownFact(records, id, 'revolvingFundConflict', now, options);
  return {
    asOf: istDay(now),
    available: current.length > 0,
    current,
    supporting,
    conflict: Boolean(older) && current.length > 0,
    olderOrDifferent: older,
    plainWords: 'The fund is paid to the group or its federation and stays with the group. It is not a personal grant and not equipment.',
  };
}

// ---------------------------------------------------------------- numbered route

const ROUTE = Object.freeze([
  { step: 'Check that the household is in a rural area covered by DAY-NRLM (all of the country except Delhi and Chandigarh) and is one the Mission targets.', recordId: 'nrlm-group-eligibility-and-block-route', fields: ['coverage', 'eligibleHouseholds'] },
  { step: 'Ask the State Rural Livelihoods Mission block office (Block Mission Management Unit) how to join or form a self-help group. No public application form was found.', recordId: 'nrlm-group-eligibility-and-block-route', fields: ['implementingStructure'] },
  { step: 'The group practises the five Panchasutra rules; the revolving fund is given to groups that do.', recordId: 'nrlm-shg-capitalisation-support', fields: ['panchasutra'] },
  { step: 'The group may receive a revolving fund and, through its federation, a community investment fund. The amounts differ between sources; confirm with the block office.', recordId: 'nrlm-shg-capitalisation-support', fields: ['revolvingFundCurrent', 'communityInvestmentFundCurrent', 'revolvingFundConflict'] },
  { step: 'The group can seek a bank loan with interest subvention, applied for at a bank branch with help from the Mission or federation. The loan must be repaid.', recordId: 'nrlm-shg-bank-credit-interest-subvention', fields: ['interestUpTo3Lakh', 'interest3to5Lakh'] },
  { step: 'For enterprise or vehicle support (SVEP, AGEY) ask the Mission; the sources read do not give an application route or an equipment list.', recordId: 'nrlm-enterprise-and-asset-support', fields: ['svep', 'agey'] },
]);

/** Numbered steps; a step is withheld when any fact it relies on cannot be shown now. */
export function supportRoute(records, now, options = {}) {
  const steps = [];
  const withheld = [];
  for (const j of ROUTE) {
    const record = records.find((r) => r.id === j.recordId);
    const states = j.fields.map((f) => (record?.facts?.[f] ? evaluateFact(record.facts[f], now, options) : { shown: false, state: 'missing' }));
    if (states.every((s) => s.shown)) {
      steps.push({ number: steps.length + 1, text: j.step, sources: j.fields.map((f) => ({ recordId: j.recordId, field: f, sourceUrl: record.facts[f].sourceUrl, locator: record.facts[f].locator })) });
    } else {
      withheld.push({ text: j.step, recordId: j.recordId, states: states.map((s) => s.state) });
    }
  }
  return { steps, withheld };
}

// ---------------------------------------------------------------- non-binding self-check

const CHOICES = Object.freeze({
  ruralHousehold: ['yes', 'no', 'unsure'],
  inDelhiOrChandigarh: ['yes', 'no', 'unsure'],
  groupFollowsPanchasutra: ['yes', 'no', 'unsure', 'no_group_yet'],
});
export const SELF_CHECK_QUESTIONS = CHOICES;

/** Points to what may rule support out. Three fixed choices only; never says "eligible". */
export function selfCheck(answers) {
  const extra = Object.keys(answers || {}).filter((k) => !(k in CHOICES));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  for (const [k, allowed] of Object.entries(CHOICES)) if (!allowed.includes(answers?.[k])) throw new Error(`${k} must be one of: ${allowed.join(', ')}`);
  const against = [];
  const unknown = [];
  const note = (cond, unsure, field, text) => { if (cond) against.push({ field, text }); else if (unsure) unknown.push({ field, text }); };
  note(answers.ruralHousehold === 'no', answers.ruralHousehold === 'unsure', 'coverage', 'DAY-NRLM covers rural areas.');
  note(answers.inDelhiOrChandigarh === 'yes', answers.inDelhiOrChandigarh === 'unsure', 'coverage', 'DAY-NRLM is implemented in the country except Delhi and Chandigarh.');
  note(answers.groupFollowsPanchasutra === 'no', answers.groupFollowsPanchasutra === 'unsure', 'panchasutra', 'The revolving fund is given to groups practising Panchasutra.');
  const nextStep = answers.groupFollowsPanchasutra === 'no_group_yet' ? 'Ask the block office of the State Rural Livelihoods Mission how to join or form a group.' : null;
  return {
    result: against.length ? 'may_not_qualify' : unknown.length ? 'cannot_tell' : 'may_be_relevant',
    rulesThatMayApply: against,
    rulesToCheck: unknown,
    nextStep,
    disclaimer: 'Indicative only. This is not an eligibility decision; the State Rural Livelihoods Mission decides. Read the official sources and ask the block office.',
  };
}

// ---------------------------------------------------------------- printable guide

/** Plain-text lines with source and dates for each fact. */
export function printableGuide(records, now, options = {}) {
  const lines = [`Women SHG livelihood support guide as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[0]}`];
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

/**
 * DAY-NRLM community investment guide engine: SHG, VO and CLF tiers (#2550).
 *
 * A pure, dependency-free service over src/data/issue2550NrlmCommunityInvestmentData.js. It holds no scheme facts. Fact checks,
 * programme-period status and version diffs are reused from the #2535 service (which reuses #2346) and are not copied. A fact is
 * shown only with an official https source, locator, short quote, valid date or "not printed" basis and a fresh last-verified date.
 * A fact whose value begins with "HISTORICAL" is flagged `historical: true` in the view and is never part of `currentFacts`, so an
 * amount from an old guidance note cannot be presented next to a current one without the flag. `applicationOpen` is always false:
 * these funds are released through the State Mission and no dated notice of a window is held. Nothing here sends or stores user
 * data. The indicative flow takes two fixed choices and never returns an eligibility decision.
 */

import {
  evaluateSupportFact,
  evaluateProgrammeStatus,
  PROGRAMME_STATUS,
  PROGRAMME_STATUS_TEXT,
  diffRecords,
  MAX_VERIFICATION_AGE_DAYS,
  TIMEZONE,
} from './issue2535HandloomHandicraftSupportService.js';
import { istDay } from './issue2346ResearchFellowshipService.js';
import { BENEFIT_TYPES, SAFETY_WARNINGS } from '../data/issue2550NrlmCommunityInvestmentData.js';

export { evaluateSupportFact, evaluateProgrammeStatus, PROGRAMME_STATUS, PROGRAMME_STATUS_TEXT, diffRecords, MAX_VERIFICATION_AGE_DAYS, TIMEZONE, BENEFIT_TYPES, SAFETY_WARNINGS };

export const TIERS = Object.freeze(['shg', 'vo', 'clf']);
export const TOPICS = Object.freeze(['funds_chain', 'readiness', 'vulnerability_fund', 'start_up_fund', 'model_clf']);

const TOPIC_RECORD = Object.freeze({
  funds_chain: 'nrlm-cif-chain-and-repayment',
  readiness: 'nrlm-shg-readiness-criteria',
  vulnerability_fund: 'nrlm-vo-vulnerability-reduction-fund',
  start_up_fund: 'nrlm-federation-start-up-fund',
  model_clf: 'nrlm-model-clf-benchmarks',
});

export const isHistorical = (fact) => typeof fact?.value === 'string' && fact.value.startsWith('HISTORICAL');

const factView = (field, fact, ev) => ({
  field, value: fact.value, historical: isHistorical(fact), sourceUrl: fact.sourceUrl, publishedOn: fact.publishedOn ?? null,
  dateBasis: fact.dateBasis ?? null, locator: fact.locator, quote: fact.quote, lastVerifiedOn: fact.lastVerifiedOn, notes: ev.notes,
});

/** Public view of one record. `currentFacts` excludes historical facts. */
export function evaluateRecord(record, now, options = {}) {
  const programme = evaluateProgrammeStatus(record, now, options);
  const facts = [];
  const withheld = [];
  for (const [field, fact] of Object.entries(record.facts || {})) {
    const ev = evaluateSupportFact(fact, now, options);
    if (ev.shown) facts.push(factView(field, fact, ev));
    else withheld.push({ field, state: ev.state, notes: ev.notes });
  }
  return {
    id: record.id, name: record.name, tier: record.tier, scheme: record.scheme,
    benefitType: record.benefitType, benefitTypeMeaning: BENEFIT_TYPES[record.benefitType] ?? null,
    administeringBody: record.administeringBody, geographicCoverage: record.geographicCoverage,
    programme, programmeText: PROGRAMME_STATUS_TEXT[programme.status],
    showAsCurrent: [PROGRAMME_STATUS.IN_APPROVED_PERIOD, PROGRAMME_STATUS.CONTINUED, PROGRAMME_STATUS.NO_PERIOD].includes(programme.status),
    applicationOpen: false,
    application: record.application,
    facts, currentFacts: facts.filter((f) => !f.historical), historicalFacts: facts.filter((f) => f.historical),
    withheld, reviewed: record.reviewStatus === 'approved', warnings: SAFETY_WARNINGS,
  };
}

/** One topic by fixed id. Unknown topics throw, so free text cannot be used. */
export function getTopic(records, topic, now, options = {}) {
  if (!TOPICS.includes(topic)) throw new Error('topic must be one of: ' + TOPICS.join(', '));
  const record = records.find((r) => r.id === TOPIC_RECORD[topic]);
  if (!record) throw new Error('Record missing for topic');
  return evaluateRecord(record, now, options);
}

/** Records for one tier (shg, vo or clf), or all when no tier is given. */
export function listByTier(records, now, tier, options = {}) {
  if (tier != null && !TIERS.includes(tier)) throw new Error('tier must be one of: ' + TIERS.join(', '));
  return records.filter((r) => !tier || r.audiences.includes(tier)).map((r) => evaluateRecord(r, now, options));
}

/** Current and historical amounts side by side, each with its own date, so that the two are never confused. */
export function amountsComparison(records, now, options = {}) {
  const view = evaluateRecord(records.find((r) => r.id === TOPIC_RECORD.funds_chain), now, options);
  const current = view.facts.find((f) => f.field === 'currentAmounts');
  const historical = view.facts.find((f) => f.field === 'historicalCif');
  return {
    current: current ? { value: current.value, publishedOn: current.publishedOn, sourceUrl: current.sourceUrl } : null,
    historical: historical ? { value: historical.value, dateBasis: historical.dateBasis, sourceUrl: historical.sourceUrl } : null,
    note: 'The two sources disagree on amounts. The dated PIB figure is the newer one; confirm with the Block Mission.',
  };
}

const ANSWER_KEYS = Object.freeze(['tier', 'topic']);

/** Indicative relevance only: two fixed choices, no free text. Returns may_be_relevant or not_matching, never "eligible". */
export function indicativeMatches(records, answers) {
  const extra = Object.keys(answers || {}).filter((k) => !ANSWER_KEYS.includes(k));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  const { tier, topic } = answers || {};
  if (!TIERS.includes(tier)) throw new Error('tier must be one of: ' + TIERS.join(', '));
  if (!TOPICS.includes(topic)) throw new Error('topic must be one of: ' + TOPICS.join(', '));
  return records.map((r) => ({
    id: r.id,
    name: r.name,
    relevance: r.id === TOPIC_RECORD[topic] && r.audiences.includes(tier) ? 'may_be_relevant' : 'not_matching',
    disclaimer: 'Indicative only. This is not an eligibility decision; ask the Block Mission of the State Rural Livelihoods Mission.',
  }));
}

/** Plain-text lines for printing. Historical facts are marked. */
export function printableGuide(records, now, options = {}) {
  const lines = [`DAY-NRLM community investment guide as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[0]}`];
  for (const record of records) {
    const v = evaluateRecord(record, now, options);
    lines.push(`- ${record.name} (${record.administeringBody}); ${v.benefitType}; ${v.programmeText}${v.reviewed ? '' : ' Awaiting maintainer review.'}`);
    lines.push(`    How to apply: ${record.application.route}; ${record.application.note}`);
    for (const f of v.facts) lines.push(`    ${f.historical ? '[HISTORICAL] ' : ''}${f.field}: ${f.value} [${f.sourceUrl}; ${f.locator}; published ${f.publishedOn ?? 'not printed'}; verified ${f.lastVerifiedOn}]`);
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  return lines;
}

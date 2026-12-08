/**
 * PMFME SHG seed capital guide engine (#2512).
 *
 * A pure, dependency-free service over src/data/issue2512PmfmeSeedCapitalData.js. It holds no scheme facts. The fact check,
 * programme status (approved period, continuation source, stale and unverified handling), record grouping and version diffs come
 * from the #2535 and #2346 engines and are reused, with the 25-word quote limit added. A fact is shown only with an official https
 * source, a locator, a short quote, valid dates (or an explicit "not printed" basis) and a recent verification.
 *
 * A programme whose approved period has ended and has no official source saying it continues is shown as
 * `period_ended_continuation_unconfirmed`, never as current. PMFME is in that state on 2026-12-07.
 *
 * Nothing here sends or stores user data. The self-check takes three fixed choices and never returns an eligibility decision.
 */

import {
  evaluateSupportFact,
  evaluateProgrammeStatus,
  evaluateRecord as evaluateBaseRecord,
  PROGRAMME_STATUS,
  PROGRAMME_STATUS_TEXT,
  diffRecords,
  MAX_VERIFICATION_AGE_DAYS,
  TIMEZONE,
} from './issue2535HandloomHandicraftSupportService.js';
import { istDay } from './issue2346ResearchFellowshipService.js';
import { BENEFIT_TYPES, SAFETY_WARNINGS } from '../data/issue2512PmfmeSeedCapitalData.js';

export { evaluateProgrammeStatus, PROGRAMME_STATUS, PROGRAMME_STATUS_TEXT, diffRecords, MAX_VERIFICATION_AGE_DAYS, TIMEZONE, BENEFIT_TYPES, SAFETY_WARNINGS };

export const MAX_QUOTE_WORDS = 25;
const wordCount = (s) => String(s).trim().split(/\s+/).filter(Boolean).length;

/** The #2535 fact check plus the 25-word quote limit. */
export function evaluateFact(fact, now, options = {}) {
  const base = evaluateSupportFact(fact, now, options);
  if (!base.shown) return base;
  if (wordCount(fact.quote) > MAX_QUOTE_WORDS) return { shown: false, state: 'unverified', notes: ['quote_over_25_words'] };
  return base;
}

/** The #2535 public view with this guide's benefit-type wording and warnings. */
export function evaluateRecord(record, now, options = {}) {
  const view = evaluateBaseRecord(record, now, options);
  // The base view uses the #2535 fact check; re-run so the 25-word limit also applies here.
  const facts = [];
  const withheld = [...view.withheld];
  for (const f of view.facts) {
    const ev = evaluateFact(record.facts[f.field], now, options);
    if (ev.shown) facts.push(f);
    else withheld.push({ field: f.field, state: ev.state, notes: ev.notes });
  }
  return { ...view, facts, withheld, benefitTypeMeaning: BENEFIT_TYPES[record.benefitType] ?? null, warnings: SAFETY_WARNINGS };
}

/** Records grouped by what may be said about them. Only `current` may be presented as available now. */
export function listRecords(records, now, options = {}) {
  const groups = { current: [], endedUnconfirmed: [], needsAttention: [] };
  for (const record of records) {
    const view = evaluateRecord(record, now, options);
    if (view.showAsCurrent) groups.current.push(view);
    else if (view.programme.status === PROGRAMME_STATUS.ENDED_UNCONFIRMED) groups.endedUnconfirmed.push(view);
    else groups.needsAttention.push(view);
  }
  return groups;
}

// ---------------------------------------------------------------- seed capital against individual subsidy

const shown = (records, recordId, field, now, options) => {
  const f = records.find((r) => r.id === recordId)?.facts?.[field];
  if (!f || !evaluateFact(f, now, options).shown) return null;
  return { recordId, field, value: f.value, sourceUrl: f.sourceUrl, publishedOn: f.publishedOn, locator: f.locator, quote: f.quote, lastVerifiedOn: f.lastVerifiedOn };
};

/**
 * Side by side, so the two benefits are not confused. Each row lists the facts behind it that can be shown now; a row with no
 * shown fact is dropped. The wording of the rows is fixed text that points at facts, not a new claim.
 */
export function compareSeedCapitalAndSubsidy(records, now, options = {}) {
  const S = 'pmfme-shg-seed-capital';
  const I = 'pmfme-individual-credit-linked-subsidy';
  const rows = [
    { aspect: 'Who it is for', seedCapital: 'SHG members presently engaged in food processing.', individualSubsidy: 'An existing micro food processing unit that is in operation.', seedFacts: [[S, 'memberEligibility']], subsidyFacts: [[I, 'existingUnitsOnly']] },
    { aspect: 'How much', seedCapital: 'Up to Rs 40,000 per member (MoFPI page: up to Rs 4 lakh per SHG).', individualSubsidy: '35% of eligible project cost, up to Rs 10 lakh per unit.', seedFacts: [[S, 'amount'], [S, 'perGroupCap']], subsidyFacts: [[I, 'subsidy']] },
    { aspect: 'Who gets the money', seedCapital: 'The SHG federation, as a grant; the member gets a loan repaid to the SHG.', individualSubsidy: 'The bank loan funds the unit; the subsidy is credited to the loan account after conditions are met.', seedFacts: [[S, 'federationRoute']], subsidyFacts: [[I, 'subsidyTimingFaq']] },
    { aspect: 'Bank loan needed', seedCapital: 'No bank loan is named in the seed capital rules.', individualSubsidy: 'Yes: at least 10% own contribution and the balance a bank loan.', seedFacts: [[S, 'federationRoute']], subsidyFacts: [[I, 'contribution']] },
  ];
  const out = [];
  for (const r of rows) {
    const seed = r.seedFacts.map(([id, f]) => shown(records, id, f, now, options)).filter(Boolean);
    const sub = r.subsidyFacts.map(([id, f]) => shown(records, id, f, now, options)).filter(Boolean);
    if (!seed.length && !sub.length) continue;
    out.push({ aspect: r.aspect, seedCapital: seed.length ? r.seedCapital : null, individualSubsidy: sub.length ? r.individualSubsidy : null, sources: [...seed, ...sub] });
  }
  return { asOf: istDay(now), rows: out, note: 'Seed capital is not the individual credit-linked subsidy. They are separate components; one does not replace the other.' };
}

// ---------------------------------------------------------------- numbered journey

const JOURNEY = Object.freeze([
  { step: 'Check whether the scheme is still taking seed capital proposals. The newest official source says it was extended only till September 2026 and no later source was found; ask the State Nodal Agency or State Rural Livelihoods Mission.', recordId: 'pmfme-scheme-period-and-status', fields: ['extension'] },
  { step: 'Confirm you are an SHG member who is presently engaged in food processing. Priority for One District One Product produce is priority only, not a condition.', recordId: 'pmfme-shg-seed-capital', fields: ['memberEligibility', 'priority'] },
  { step: 'Ask your SHG federation. Seed capital goes to the federation as a grant, and the federation lends it to members.', recordId: 'pmfme-shg-seed-capital', fields: ['federationRoute', 'whyFederation'] },
  { step: 'The federation collects your product, other activities, annual turnover and sources of raw material and marketing. You give a commitment to use the money for working capital and small tools.', recordId: 'pmfme-shg-seed-capital', fields: ['detailsCollected', 'commitment'] },
  { step: 'The amount is up to Rs 40,000 per member, repaid to the SHG. No fee is charged for applying or handholding.', recordId: 'pmfme-shg-seed-capital', fields: ['amount', 'federationRoute'] },
  { step: 'Attend the 1-day (8-hour) training for seed capital beneficiaries.', recordId: 'pmfme-shg-seed-capital', fields: ['training'] },
  { step: 'For help, contact the State Rural Livelihoods Mission resource persons or the District Resource Person. The contact lists were not opened here.', recordId: 'pmfme-shg-seed-capital', fields: ['handholding', 'districtResourcePerson'] },
]);

/** Numbered steps; a step is withheld when any fact behind it cannot be shown now. */
export function applicationJourney(records, now, options = {}) {
  const steps = [];
  const withheld = [];
  for (const j of JOURNEY) {
    const record = records.find((r) => r.id === j.recordId);
    const states = j.fields.map((f) => (record?.facts?.[f] ? evaluateFact(record.facts[f], now, options) : { shown: false, state: 'missing' }));
    if (states.every((s) => s.shown)) {
      steps.push({ number: steps.length + 1, text: j.step, sources: j.fields.map((f) => ({ recordId: j.recordId, field: f, sourceUrl: record.facts[f].sourceUrl, locator: record.facts[f].locator })) });
    } else {
      withheld.push({ text: j.step, recordId: j.recordId, states: states.map((s) => s.state) });
    }
  }
  const seed = records.find((r) => r.id === 'pmfme-shg-seed-capital');
  const programme = seed ? evaluateProgrammeStatus(seed, now, options) : null;
  return { steps, withheld, programmeStatus: programme?.status ?? null, programmeText: programme ? PROGRAMME_STATUS_TEXT[programme.status] : null };
}

// ---------------------------------------------------------------- non-binding self-check

const CHOICES = Object.freeze({
  inShg: ['yes', 'no', 'unsure'],
  presentlyDoingFoodProcessing: ['yes', 'no', 'unsure'],
  shgHasFederation: ['yes', 'no', 'unsure'],
});
export const SELF_CHECK_QUESTIONS = CHOICES;

/** Points to what may rule seed capital out. Three fixed choices only; never says "eligible". */
export function selfCheck(answers) {
  const extra = Object.keys(answers || {}).filter((k) => !(k in CHOICES));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  for (const [k, allowed] of Object.entries(CHOICES)) if (!allowed.includes(answers?.[k])) throw new Error(`${k} must be one of: ${allowed.join(', ')}`);
  const rules = [
    ['inShg', 'no', 'memberEligibility', 'Seed capital is for SHG members.'],
    ['presentlyDoingFoodProcessing', 'no', 'memberEligibility', 'Only SHG members presently engaged in food processing are eligible.'],
    ['shgHasFederation', 'no', 'federationRoute', 'Seed capital is routed through the SHG federation.'],
  ];
  const against = [];
  const unknown = [];
  for (const [k, bad, field, text] of rules) {
    if (answers[k] === bad) against.push({ field, text });
    else if (answers[k] === 'unsure') unknown.push({ field, text });
  }
  return {
    result: against.length ? 'may_not_qualify' : unknown.length ? 'cannot_tell' : 'may_be_relevant',
    rulesThatMayApply: against,
    rulesToCheck: unknown,
    disclaimer: 'Indicative only. This is not an eligibility decision; the State Nodal Agency, Rural Livelihoods Mission and federation decide. The scheme period read has ended, so confirm that it is still running.',
  };
}

// ---------------------------------------------------------------- printable guide

/** Plain-text lines with source and dates for each fact. */
export function printableGuide(records, now, options = {}) {
  const lines = [`PMFME seed capital guide as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[0]}`];
  for (const record of records) {
    const v = evaluateRecord(record, now, options);
    lines.push(`- ${record.name} (${record.administeringBody}); ${v.benefitType}; ${v.programmeText}${v.reviewed ? '' : ' Awaiting maintainer review.'}`);
    lines.push(`    How to apply: ${record.application.route}; self-registration: ${record.application.selfRegistration}. ${record.application.note}`);
    for (const f of v.facts) lines.push(`    ${f.field}: ${f.value} [${f.sourceUrl}; ${f.locator}; published ${f.publishedOn ?? 'not printed'}; verified ${f.lastVerifiedOn}]`);
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  return lines;
}

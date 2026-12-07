/**
 * Handloom and handicraft support guide engine for looms, work sheds and tools (#2535).
 *
 * A pure, dependency-free service over the records in src/data/issue2535HandloomHandicraftSupportData.js. It holds no scheme facts.
 * It decides what may be shown: a fact is shown only with an https official-domain source, a locator, a short quote, a valid
 * publication date (or an explicit "not printed" basis) and a last-verified date within the freshness limit. A programme is shown
 * as continuing only when an official source read says so; a programme whose approved period has ended and has no such source is
 * shown as `period_ended_continuation_unconfirmed`, never as current. Stale or unverified facts are withheld.
 *
 * Source checks, fact freshness, date parsing and version diffs come from the #2346 engine and are reused, not copied.
 * Nothing here sends or stores user data. The indicative flow accepts two fixed choices and never returns an eligibility decision.
 */

import { evaluateFact, istDay, parseDay, diffRecords, MAX_VERIFICATION_AGE_DAYS, TIMEZONE } from './issue2346ResearchFellowshipService.js';
import { BENEFIT_TYPES, SAFETY_WARNINGS } from '../data/issue2535HandloomHandicraftSupportData.js';

export { diffRecords, MAX_VERIFICATION_AGE_DAYS, TIMEZONE, BENEFIT_TYPES, SAFETY_WARNINGS };

export const PROGRAMME_STATUS = Object.freeze({
  IN_APPROVED_PERIOD: 'in_approved_period',
  CONTINUED: 'continued_per_official_source',
  ENDED_UNCONFIRMED: 'period_ended_continuation_unconfirmed',
  NO_PERIOD: 'no_period_stated',
  STALE: 'stale',
  UNVERIFIED: 'unverified',
});

export const SECTORS = Object.freeze(['handloom', 'handicraft', 'unsure']);
export const NEEDS = Object.freeze(['loom', 'workshed', 'lighting', 'toolkit', 'loan', 'yarn', 'registration', 'help']);
const MAX_QUOTE_LENGTH = 300;

// ---------------------------------------------------------------- facts

/**
 * Evaluates one fact with its provenance. On top of the #2346 checks (official https source, valid and not-future dates, freshness),
 * it needs a locator and a short quote, and a publication date or an explicit basis when none is printed.
 */
export function evaluateSupportFact(fact, now, options = {}) {
  if (!fact) return { shown: false, state: 'missing', notes: ['missing_fact'] };
  const base = evaluateFact(fact, now, options);
  if (!base.shown) return base;
  const notes = base.notes.filter((n) => n !== 'publication_date_not_shown');
  if (!fact.locator || !String(fact.locator).trim()) return { shown: false, state: 'unverified', notes: ['missing_locator'] };
  if (!fact.quote || !String(fact.quote).trim()) return { shown: false, state: 'unverified', notes: ['missing_quote'] };
  if (String(fact.quote).length > MAX_QUOTE_LENGTH) return { shown: false, state: 'unverified', notes: ['quote_too_long'] };
  if (fact.publishedOn == null) {
    if (!fact.dateBasis || !String(fact.dateBasis).trim()) return { shown: false, state: 'unverified', notes: ['publication_date_basis_missing'] };
    notes.push('publication_date_not_printed');
  }
  return { shown: true, state: 'verified', notes };
}

const factView = (field, fact, ev) => ({
  field,
  value: fact.value,
  sourceUrl: fact.sourceUrl,
  publishedOn: fact.publishedOn ?? null,
  dateBasis: fact.dateBasis ?? null,
  locator: fact.locator,
  quote: fact.quote,
  lastVerifiedOn: fact.lastVerifiedOn,
  notes: ev.notes,
});

// ---------------------------------------------------------------- programme status

/**
 * How the programme behind a record may be described on `now`.
 * - A record with no shown fact is `unverified` (or `stale` when facts exist but are all too old).
 * - Any stale fact keeps the record from being called current: the status becomes `stale`.
 * - No approved period (a card, a helpline): `no_period_stated`.
 * - Approved period not over: `in_approved_period`.
 * - Period over and an official source read says it continues: `continued_per_official_source`.
 * - Period over and no such source: `period_ended_continuation_unconfirmed`.
 */
export function evaluateProgrammeStatus(record, now, options = {}) {
  const today = istDay(now);
  const entries = Object.values(record.facts || {});
  const evals = entries.map((f) => evaluateSupportFact(f, now, options));
  const shown = evals.filter((e) => e.shown).length;
  if (!shown) return { status: evals.some((e) => e.state === 'stale') ? PROGRAMME_STATUS.STALE : PROGRAMME_STATUS.UNVERIFIED, reasons: ['no_fact_could_be_shown'] };
  if (evals.some((e) => e.state === 'stale')) return { status: PROGRAMME_STATUS.STALE, reasons: ['a_fact_is_stale'] };
  const p = record.programme || {};
  if (p.periodEndsOn == null) return { status: PROGRAMME_STATUS.NO_PERIOD, reasons: [] };
  if (!parseDay(p.periodEndsOn)) return { status: PROGRAMME_STATUS.UNVERIFIED, reasons: ['invalid_period_end'] };
  if (p.periodEndsOn >= today) return { status: PROGRAMME_STATUS.IN_APPROVED_PERIOD, reasons: [] };
  const cont = p.continuation ? evaluateSupportFact(p.continuation, now, options) : null;
  if (cont?.shown) return { status: PROGRAMME_STATUS.CONTINUED, reasons: [], continuation: factView('continuation', p.continuation, cont) };
  return { status: PROGRAMME_STATUS.ENDED_UNCONFIRMED, reasons: [cont ? `continuation_${cont.state}` : 'no_continuation_source'] };
}

/** Plain wording for each programme status. None of them says that a person qualifies. */
export const PROGRAMME_STATUS_TEXT = Object.freeze({
  in_approved_period: 'Inside the approved period of the guidelines read.',
  continued_per_official_source: 'The approved period has ended, but an official source read says the scheme continues. Revised guidelines were not read.',
  period_ended_continuation_unconfirmed: 'The approved period of the guidelines read has ended and no official source read confirms it continues. Treat as not confirmed and ask the official office.',
  no_period_stated: 'Not tied to a stated scheme period.',
  stale: 'The facts were last checked too long ago to be shown as current. Re-check on the official site.',
  unverified: 'No fact could be verified. Nothing is shown as current.',
});

// ---------------------------------------------------------------- record views

/** The public view of one record: programme status, facts with provenance, withheld facts and the application route. */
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
    id: record.id,
    name: record.name,
    sector: record.sector,
    scheme: record.scheme,
    benefitType: record.benefitType,
    benefitTypeMeaning: BENEFIT_TYPES[record.benefitType] ?? null,
    administeringBody: record.administeringBody,
    geographicCoverage: record.geographicCoverage,
    programme,
    programmeText: PROGRAMME_STATUS_TEXT[programme.status],
    showAsCurrent: [PROGRAMME_STATUS.IN_APPROVED_PERIOD, PROGRAMME_STATUS.CONTINUED, PROGRAMME_STATUS.NO_PERIOD].includes(programme.status),
    application: record.application,
    facts,
    withheld,
    reviewed: record.reviewStatus === 'approved',
    warnings: SAFETY_WARNINGS,
  };
}

/** Records grouped by what may be said about them. Only `current` may be presented as available now. */
export function listRecords(records, now, filters = {}, options = {}) {
  const groups = { current: [], endedUnconfirmed: [], needsAttention: [] };
  for (const record of records) {
    if (filters.sector && record.sector !== filters.sector) continue;
    if (filters.assetType && !record.assetTypes.includes(filters.assetType)) continue;
    const view = evaluateRecord(record, now, options);
    if (view.showAsCurrent) groups.current.push(view);
    else if (view.programme.status === PROGRAMME_STATUS.ENDED_UNCONFIRMED) groups.endedUnconfirmed.push(view);
    else groups.needsAttention.push(view);
  }
  return groups;
}

// ---------------------------------------------------------------- indicative, non-binding flow

const ANSWER_KEYS = Object.freeze(['sector', 'need']);

/**
 * Indicative relevance only. Accepts `sector` and `need`, both from fixed lists, and nothing else; free text is not accepted, so
 * identifiers cannot be entered. The result is `may_be_relevant` or `not_matching`, never "eligible". Answers stay in the caller's
 * memory; nothing is stored or sent.
 */
export function indicativeMatches(records, answers) {
  const extra = Object.keys(answers || {}).filter((k) => !ANSWER_KEYS.includes(k));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  const { sector, need } = answers || {};
  if (!SECTORS.includes(sector)) throw new Error('sector must be one of: ' + SECTORS.join(', '));
  if (!NEEDS.includes(need)) throw new Error('need must be one of: ' + NEEDS.join(', '));
  return records.map((r) => {
    const sectorOk = sector === 'unsure' || r.sector === sector;
    const needOk = r.assetTypes.includes(need);
    return {
      id: r.id,
      name: r.name,
      relevance: sectorOk && needOk ? 'may_be_relevant' : 'not_matching',
      disclaimer: 'Indicative only. This is not an eligibility decision; read the official guideline and ask the official office.',
    };
  });
}

// ---------------------------------------------------------------- printable checklist

/** Plain-text lines. Each fact carries its source and dates; a programme is called current only when verified as such. */
export function printableGuide(records, now, options = {}) {
  const lines = [`Handloom and handicraft support guide as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[0]}`];
  for (const record of records) {
    const v = evaluateRecord(record, now, options);
    lines.push(`- ${record.name} (${record.administeringBody}); ${v.benefitType}; ${v.programmeText}${v.reviewed ? '' : ' Awaiting maintainer review.'}`);
    lines.push(`    How to apply: ${record.application.route}; self-registration: ${record.application.selfRegistration}. ${record.application.note}`);
    for (const f of v.facts) {
      lines.push(`    ${f.field}: ${f.value} [${f.sourceUrl}; ${f.locator}; published ${f.publishedOn ?? 'not printed'}; verified ${f.lastVerifiedOn}]`);
    }
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  return lines;
}

/**
 * Smartphone and mobile-data assistance guide engine (#2475).
 *
 * A pure, dependency-free service over the records in src/data/issue2475SmartphoneMobileDataData.js. It holds no scheme facts.
 * It decides what may be shown. A fact is shown only with an https official-domain source, a locator, a quote of at most 25 words,
 * valid dates (or an explicit "not printed" basis) and a last-verified date within the freshness limit. A record may be described
 * as ongoing only when an official source read is recent enough to say so; a source with no date, or older than one year, never
 * makes a scheme "current". A fact-check record is shown as a warning, never as a benefit. Stale or unverified facts are withheld.
 *
 * Fact checks, freshness, date parsing and version diffs come from the #2346 engine and the #2535 engine and are reused, not copied.
 * Nothing here sends or stores user data. The indicative flow accepts two fixed choices and never returns an eligibility decision.
 */

import { istDay, parseDay, diffRecords, MAX_VERIFICATION_AGE_DAYS, TIMEZONE } from './issue2346ResearchFellowshipService.js';
import { evaluateSupportFact as evaluateBaseFact } from './issue2535HandloomHandicraftSupportService.js';
import { BENEFIT_TYPES, SAFETY_WARNINGS } from '../data/issue2475SmartphoneMobileDataData.js';

export { diffRecords, MAX_VERIFICATION_AGE_DAYS, TIMEZONE, BENEFIT_TYPES, SAFETY_WARNINGS };

export const MAX_QUOTE_WORDS = 25;
/** A source older than this cannot make a scheme "ongoing": the engine does not know what changed since. */
export const MAX_SOURCE_AGE_DAYS = 365;

export const RECORD_STATUS = Object.freeze({
  ONGOING_PER_SOURCE: 'ongoing_per_source',
  WARNING: 'warning',
  HISTORICAL: 'historical',
  SOURCE_OLD: 'source_old_status_unconfirmed',
  SOURCE_UNDATED: 'source_undated_status_unconfirmed',
  STALE: 'stale',
  UNVERIFIED: 'unverified',
});

export const NEEDS = Object.freeze(['smartphone', 'tablet', 'data', 'wifi', 'recharge']);
export const STATES = Object.freeze(['central', 'west-bengal', 'gujarat', 'rajasthan', 'kerala', 'unsure']);

const DAY_MS = 24 * 60 * 60 * 1000;
const dayDiff = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
const wordCount = (s) => String(s).trim().split(/\s+/).filter(Boolean).length;

// ---------------------------------------------------------------- facts

/** The #2535 fact check (official https source, dates, locator, quote, freshness) plus the 25-word quote limit. */
export function evaluateFact(fact, now, options = {}) {
  const base = evaluateBaseFact(fact, now, options);
  if (!base.shown) return base;
  if (wordCount(fact.quote) > MAX_QUOTE_WORDS) return { shown: false, state: 'unverified', notes: ['quote_over_25_words'] };
  return base;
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

// ---------------------------------------------------------------- record status

/**
 * How a record may be described on `now`.
 * - No fact shown: `unverified`, or `stale` when facts exist but are all too old. Any stale fact makes the record `stale`.
 * - `fake_claim` records are `warning`.
 * - A record marked historical is `historical`.
 * - Otherwise the date of the latest official source describing the scheme (`statusKnownOn`) decides: none means
 *   `source_undated_status_unconfirmed`; older than 365 days means `source_old_status_unconfirmed`; otherwise `ongoing_per_source`,
 *   which says the source describes it as running, not that a person qualifies or that applications are open.
 */
export function evaluateRecordStatus(record, now, options = {}) {
  const today = istDay(now);
  const evals = Object.values(record.facts || {}).map((f) => evaluateFact(f, now, options));
  if (!evals.some((e) => e.shown)) return { status: evals.some((e) => e.state === 'stale') ? RECORD_STATUS.STALE : RECORD_STATUS.UNVERIFIED, reasons: ['no_fact_could_be_shown'] };
  if (evals.some((e) => e.state === 'stale')) return { status: RECORD_STATUS.STALE, reasons: ['a_fact_is_stale'] };
  const p = record.programme || {};
  if (record.kind === 'fake_claim') return { status: RECORD_STATUS.WARNING, reasons: [] };
  if (p.historical === true) return { status: RECORD_STATUS.HISTORICAL, reasons: ['marked_historical'] };
  if (p.statusKnownOn == null) return { status: RECORD_STATUS.SOURCE_UNDATED, reasons: ['no_dated_source_for_status'] };
  if (!parseDay(p.statusKnownOn)) return { status: RECORD_STATUS.UNVERIFIED, reasons: ['invalid_status_date'] };
  if (p.statusKnownOn > today) return { status: RECORD_STATUS.UNVERIFIED, reasons: ['status_date_in_future'] };
  if (dayDiff(p.statusKnownOn, today) > MAX_SOURCE_AGE_DAYS) return { status: RECORD_STATUS.SOURCE_OLD, reasons: ['status_source_older_than_1_year'] };
  return { status: RECORD_STATUS.ONGOING_PER_SOURCE, reasons: [] };
}

/** Plain wording for each status. None of them says that a person qualifies or that applications are open. */
export const RECORD_STATUS_TEXT = Object.freeze({
  ongoing_per_source: 'A dated official source read describes it as running. Whether applications are open was not announced there; ask the school, college or office.',
  warning: 'Official fact-check says this claim is fake. There is nothing to apply for.',
  historical: 'Historical. The only dated source is old and no current source was read. Do not treat as available.',
  source_old_status_unconfirmed: 'The latest official source read is more than a year old. Not confirmed as running.',
  source_undated_status_unconfirmed: 'The official source read prints no date, so it is not confirmed as running. Ask the official office.',
  stale: 'The facts were last checked too long ago to be shown as current. Re-check on the official site.',
  unverified: 'No fact could be verified. Nothing is shown as current.',
});

/** What the record says about applications. This engine never invents a window: with no printed dates it says `not_announced`. */
export function applicationState(record) {
  const w = record.application?.window;
  if (!w) return { state: record.application?.route === 'none' || record.application?.route === 'not_open_to_public' || record.application?.route === 'not_a_benefit_application' ? 'not_applicable' : 'not_announced', note: record.application?.note ?? '' };
  return { state: 'dated_window_present', note: record.application.note };
}

// ---------------------------------------------------------------- record views

/** The public view of one record. */
export function evaluateRecord(record, now, options = {}) {
  const status = evaluateRecordStatus(record, now, options);
  const facts = [];
  const withheld = [];
  for (const [field, fact] of Object.entries(record.facts || {})) {
    const ev = evaluateFact(fact, now, options);
    if (ev.shown) facts.push(factView(field, fact, ev));
    else withheld.push({ field, state: ev.state, notes: ev.notes });
  }
  return {
    id: record.id,
    name: record.name,
    kind: record.kind,
    scheme: record.scheme,
    benefitType: record.benefitType,
    benefitTypeMeaning: BENEFIT_TYPES[record.benefitType] ?? null,
    deviceTypes: record.deviceTypes,
    administeringBody: record.administeringBody,
    geographicCoverage: record.geographicCoverage,
    status,
    statusText: RECORD_STATUS_TEXT[status.status],
    showAsOngoing: status.status === RECORD_STATUS.ONGOING_PER_SOURCE && record.kind !== 'fake_claim',
    isWarning: status.status === RECORD_STATUS.WARNING,
    application: applicationState(record),
    facts,
    withheld,
    reviewed: record.reviewStatus === 'approved',
    warnings: SAFETY_WARNINGS,
  };
}

/** Records grouped by what may be said about them. Only `ongoing` may be described as running, and never as open. */
export function listRecords(records, now, filters = {}, options = {}) {
  const groups = { ongoing: [], warnings: [], historical: [], unconfirmed: [], needsAttention: [] };
  for (const record of records) {
    if (filters.deviceType && !record.deviceTypes.includes(filters.deviceType)) continue;
    const view = evaluateRecord(record, now, options);
    const s = view.status.status;
    if (view.showAsOngoing) groups.ongoing.push(view);
    else if (s === RECORD_STATUS.WARNING) groups.warnings.push(view);
    else if (s === RECORD_STATUS.HISTORICAL) groups.historical.push(view);
    else if (s === RECORD_STATUS.SOURCE_OLD || s === RECORD_STATUS.SOURCE_UNDATED) groups.unconfirmed.push(view);
    else groups.needsAttention.push(view);
  }
  return groups;
}

// ---------------------------------------------------------------- indicative, non-binding flow

const ANSWER_KEYS = Object.freeze(['need', 'region']);
const REGION_BY_ID = Object.freeze({
  'wb-taruner-swapna-device-grant': 'west-bengal',
  'gujarat-namo-e-tablet': 'gujarat',
  'rajasthan-mukhyamantri-digital-seva-smartphone': 'rajasthan',
  'kerala-kfon-free-internet-economically-backward': 'kerala',
});

/**
 * Indicative relevance only. Accepts `need` and `region`, both from fixed lists, and nothing else; free text is not accepted, so
 * identifiers cannot be entered. The result is `may_be_relevant`, `not_matching`, or `warning` for fake-claim records; never
 * "eligible". Answers stay in the caller's memory; nothing is stored or sent. Worker-only records are never offered to the public.
 */
export function indicativeMatches(records, answers) {
  const extra = Object.keys(answers || {}).filter((k) => !ANSWER_KEYS.includes(k));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  const { need, region } = answers || {};
  if (!NEEDS.includes(need)) throw new Error('need must be one of: ' + NEEDS.join(', '));
  if (!STATES.includes(region)) throw new Error('region must be one of: ' + STATES.join(', '));
  return records.map((r) => {
    const rec = REGION_BY_ID[r.id] ?? 'central';
    const needOk = r.deviceTypes.includes(need);
    let relevance = 'not_matching';
    if (r.kind === 'fake_claim') relevance = needOk ? 'warning' : 'not_matching';
    else if (r.kind === 'official_tool') relevance = 'not_matching';
    else if (needOk && (region === 'unsure' || rec === region || rec === 'central')) relevance = 'may_be_relevant';
    return {
      id: r.id,
      name: r.name,
      relevance,
      disclaimer: 'Indicative only. This is not an eligibility decision; read the official source and ask the official office.',
    };
  });
}

// ---------------------------------------------------------------- printable checklist

/** Plain-text lines. Each fact carries its source and dates; a record is called ongoing only when verified as such. */
export function printableGuide(records, now, options = {}) {
  const lines = [`Smartphone and mobile-data assistance guide as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[0]}`];
  for (const record of records) {
    const v = evaluateRecord(record, now, options);
    lines.push(`- ${record.name} (${record.administeringBody}); ${v.benefitType}; ${v.statusText}${v.reviewed ? '' : ' Awaiting maintainer review.'}`);
    lines.push(`    Applications: ${v.application.state}. ${v.application.note}`);
    for (const f of v.facts) {
      lines.push(`    ${f.field}: ${f.value} [${f.sourceUrl}; ${f.locator}; published ${f.publishedOn ?? 'not printed'}; verified ${f.lastVerifiedOn}]`);
    }
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  return lines;
}

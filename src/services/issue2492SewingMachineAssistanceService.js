/**
 * Sewing machine and tailoring equipment assistance guide engine (#2492).
 *
 * A pure, dependency-free service over the records in src/data/issue2492SewingMachineAssistanceData.js. It holds no scheme facts.
 * It decides what may be shown. A fact is shown only with an https official-domain source, a locator, a quote of at most 25 words,
 * valid dates (or an explicit "not printed" basis) and a last-verified date within the freshness limit. Applications are shown as
 * open only for a dated window printed on an official notice, with an approved review; a window whose closing day has passed is
 * `closed`, a record with no window says `not_announced`. A scheme page with no date, or older than one year, never makes a scheme
 * "ongoing", and a record marked historical is never shown as current. Stale or unverified facts are withheld.
 *
 * Fact checks, freshness, date parsing and version diffs come from the #2346 and #2535 engines and are reused, not copied.
 * Nothing here sends or stores user data. The indicative flow accepts two fixed choices and never returns an eligibility decision.
 */

import { istDay, parseDay, diffRecords, MAX_VERIFICATION_AGE_DAYS, TIMEZONE } from './issue2346ResearchFellowshipService.js';
import { evaluateSupportFact as evaluateBaseFact } from './issue2535HandloomHandicraftSupportService.js';
import { BENEFIT_TYPES, SAFETY_WARNINGS } from '../data/issue2492SewingMachineAssistanceData.js';

export { diffRecords, MAX_VERIFICATION_AGE_DAYS, TIMEZONE, BENEFIT_TYPES, SAFETY_WARNINGS };

export const MAX_QUOTE_WORDS = 25;
/** A source older than this cannot make a scheme "ongoing": the engine does not know what changed since. */
export const MAX_SOURCE_AGE_DAYS = 365;

export const RECORD_STATUS = Object.freeze({
  OPEN: 'open',
  DATES_IN_RANGE_PENDING_REVIEW: 'dates_in_range_pending_review',
  UPCOMING: 'upcoming',
  CLOSED: 'closed',
  ONGOING_PER_SOURCE: 'ongoing_per_source',
  HISTORICAL: 'historical',
  SOURCE_OLD: 'source_old_status_unconfirmed',
  SOURCE_UNDATED: 'source_undated_status_unconfirmed',
  STALE: 'stale',
  UNVERIFIED: 'unverified',
});

export const REGIONS = Object.freeze(['central', 'karnataka', 'maharashtra', 'tamil-nadu', 'haryana', 'unsure']);
export const AUDIENCES = Object.freeze(['woman', 'construction-worker', 'tailor-artisan', 'sc-woman', 'unsure']);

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

// ---------------------------------------------------------------- application window

/**
 * The state of the dated window printed on an official notice. No window means `not_announced`; the engine never guesses one.
 * `open` needs an approved review; the same dates on an unreviewed record are `dates_in_range_pending_review`. A closing day that
 * has passed is `closed`. Dates that are missing one end, invalid, or in the wrong order are `invalid`.
 */
export function evaluateWindow(record, now) {
  const w = record.application?.window;
  const today = istDay(now);
  if (!w) return { state: 'not_announced', opensOn: null, closesOn: null };
  const opens = parseDay(w.opensOn);
  const closes = parseDay(w.closesOn);
  if (!opens || !closes || opens > closes) return { state: 'invalid', opensOn: w.opensOn ?? null, closesOn: w.closesOn ?? null };
  if (!w.noticeUrl) return { state: 'invalid', opensOn: opens, closesOn: closes, reason: 'no_notice_link' };
  if (closes < today) return { state: 'closed', opensOn: opens, closesOn: closes, noticeUrl: w.noticeUrl };
  if (opens > today) return { state: 'upcoming', opensOn: opens, closesOn: closes, noticeUrl: w.noticeUrl };
  return {
    state: record.reviewStatus === 'approved' ? 'open' : 'dates_in_range_pending_review',
    opensOn: opens,
    closesOn: closes,
    noticeUrl: w.noticeUrl,
  };
}

// ---------------------------------------------------------------- record status

/**
 * How a record may be described on `now`.
 * - No fact shown: `unverified`, or `stale` when facts exist but are all too old. Any stale fact makes the record `stale`.
 * - A record marked historical is `historical`.
 * - A dated window decides next: `open` (approved only), `dates_in_range_pending_review`, `upcoming` or `closed`.
 * - With no window, the date of the latest official source (`statusKnownOn`) decides: none means
 *   `source_undated_status_unconfirmed`; older than 365 days means `source_old_status_unconfirmed`; otherwise `ongoing_per_source`,
 *   which says the source describes it as running, not that a person qualifies or that applications are open.
 */
export function evaluateRecordStatus(record, now, options = {}) {
  const today = istDay(now);
  const evals = Object.values(record.facts || {}).map((f) => evaluateFact(f, now, options));
  if (!evals.some((e) => e.shown)) return { status: evals.some((e) => e.state === 'stale') ? RECORD_STATUS.STALE : RECORD_STATUS.UNVERIFIED, reasons: ['no_fact_could_be_shown'] };
  if (evals.some((e) => e.state === 'stale')) return { status: RECORD_STATUS.STALE, reasons: ['a_fact_is_stale'] };
  const p = record.programme || {};
  if (p.historical === true) return { status: RECORD_STATUS.HISTORICAL, reasons: ['marked_historical'] };
  const win = evaluateWindow(record, now);
  if (win.state === 'invalid') return { status: RECORD_STATUS.UNVERIFIED, reasons: ['invalid_window'] };
  if (win.state !== 'not_announced') {
    const map = { open: RECORD_STATUS.OPEN, dates_in_range_pending_review: RECORD_STATUS.DATES_IN_RANGE_PENDING_REVIEW, upcoming: RECORD_STATUS.UPCOMING, closed: RECORD_STATUS.CLOSED };
    return { status: map[win.state], reasons: [] };
  }
  if (p.statusKnownOn == null) return { status: RECORD_STATUS.SOURCE_UNDATED, reasons: ['no_dated_source_for_status'] };
  if (!parseDay(p.statusKnownOn)) return { status: RECORD_STATUS.UNVERIFIED, reasons: ['invalid_status_date'] };
  if (p.statusKnownOn > today) return { status: RECORD_STATUS.UNVERIFIED, reasons: ['status_date_in_future'] };
  if (dayDiff(p.statusKnownOn, today) > MAX_SOURCE_AGE_DAYS) return { status: RECORD_STATUS.SOURCE_OLD, reasons: ['status_source_older_than_1_year'] };
  return { status: RECORD_STATUS.ONGOING_PER_SOURCE, reasons: [] };
}

/** Plain wording for each status. None of them says that a person qualifies. */
export const RECORD_STATUS_TEXT = Object.freeze({
  open: 'Applications are open for the dated window printed on an official notice. Check the notice before applying.',
  dates_in_range_pending_review: 'The notice dates cover today, but this record is not yet reviewed, so it is not shown as open. Check the official notice.',
  upcoming: 'A dated window is printed on the official notice but has not started.',
  closed: 'The application window printed on the official notice has closed. A later round was not found; ask the official office.',
  ongoing_per_source: 'A dated official source read describes it as running. Whether applications are open was not announced there; ask the office.',
  historical: 'Historical. The only dated source is old and no current source was read. Do not treat as available.',
  source_old_status_unconfirmed: 'The latest official source read is more than a year old. Not confirmed as running.',
  source_undated_status_unconfirmed: 'The official source read prints no date, so it is not confirmed as running. Ask the official office.',
  stale: 'The facts were last checked too long ago to be shown as current. Re-check on the official site.',
  unverified: 'No fact could be verified. Nothing is shown as current.',
});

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
  const window = evaluateWindow(record, now);
  return {
    id: record.id,
    name: record.name,
    kind: record.kind,
    scheme: record.scheme,
    benefitType: record.benefitType,
    benefitTypeMeaning: BENEFIT_TYPES[record.benefitType] ?? null,
    administeringBody: record.administeringBody,
    geographicCoverage: record.geographicCoverage,
    status,
    statusText: RECORD_STATUS_TEXT[status.status],
    showAsCurrent: [RECORD_STATUS.OPEN, RECORD_STATUS.ONGOING_PER_SOURCE].includes(status.status),
    applications: window,
    route: record.application.route,
    selfRegistration: record.application.selfRegistration,
    applicationNote: record.application.note,
    facts,
    withheld,
    related: record.related ?? [],
    reviewed: record.reviewStatus === 'approved',
    warnings: SAFETY_WARNINGS,
  };
}

/** Records grouped by what may be said about them. Only `current` may be described as available, and only with its caveats. */
export function listRecords(records, now, filters = {}, options = {}) {
  const groups = { current: [], closed: [], historical: [], unconfirmed: [], needsAttention: [] };
  for (const record of records) {
    if (filters.region && !record.regions.includes(filters.region)) continue;
    if (filters.audience && !record.audiences.includes(filters.audience)) continue;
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

// ---------------------------------------------------------------- indicative, non-binding flow

const ANSWER_KEYS = Object.freeze(['region', 'audience']);

/**
 * Indicative relevance only. Accepts `region` and `audience`, both from fixed lists, and nothing else; free text is not accepted,
 * so identifiers cannot be entered. The result is `may_be_relevant` or `not_matching`, never "eligible". A central record is
 * relevant to every region. Answers stay in the caller's memory; nothing is stored or sent.
 */
export function indicativeMatches(records, answers) {
  const extra = Object.keys(answers || {}).filter((k) => !ANSWER_KEYS.includes(k));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  const { region, audience } = answers || {};
  if (!REGIONS.includes(region)) throw new Error('region must be one of: ' + REGIONS.join(', '));
  if (!AUDIENCES.includes(audience)) throw new Error('audience must be one of: ' + AUDIENCES.join(', '));
  return records.map((r) => {
    const regionOk = region === 'unsure' || r.regions.includes('central') || r.regions.includes(region);
    const audienceOk = audience === 'unsure' || r.audiences.includes(audience);
    return {
      id: r.id,
      name: r.name,
      relevance: regionOk && audienceOk ? 'may_be_relevant' : 'not_matching',
      disclaimer: 'Indicative only. This is not an eligibility decision; read the official source and ask the official office.',
    };
  });
}

// ---------------------------------------------------------------- printable checklist

/** Plain-text lines. Each fact carries its source and dates; a record is called current only when verified as such. */
export function printableGuide(records, now, options = {}) {
  const lines = [`Sewing machine and tailoring assistance guide as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[0]}`];
  for (const record of records) {
    const v = evaluateRecord(record, now, options);
    const win = v.applications.state === 'not_announced' ? 'not announced' : `${v.applications.state} (${v.applications.opensOn} to ${v.applications.closesOn})`;
    lines.push(`- ${record.name} (${record.administeringBody}); ${v.benefitType}; ${v.statusText}${v.reviewed ? '' : ' Awaiting maintainer review.'}`);
    lines.push(`    Applications: ${win}; route: ${v.route}. ${v.applicationNote}`);
    for (const f of v.facts) {
      lines.push(`    ${f.field}: ${f.value} [${f.sourceUrl}; ${f.locator}; published ${f.publishedOn ?? 'not printed'}; verified ${f.lastVerifiedOn}]`);
    }
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  return lines;
}

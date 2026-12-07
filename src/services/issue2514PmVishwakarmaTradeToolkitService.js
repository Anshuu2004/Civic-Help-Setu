/**
 * PM Vishwakarma per-trade toolkit guide engine (#2514).
 *
 * A pure, dependency-free service over src/data/issue2514PmVishwakarmaTradeToolkitData.js. It holds no scheme facts. Fact checks,
 * record status (dated window, historical, stale, source-age rules), freshness and version diffs come from the #2492, #2535 and
 * #2346 engines and are reused. A fact is shown only with an official https source, a locator, a quote of at most 25 words, valid
 * dates (or an explicit "not printed" basis) and a recent verification. A tool list is shown only while the fact that carries it
 * can be shown; otherwise it is withheld, never shown from the structured list alone.
 *
 * A trade with no booklet found says so; the engine never fills a list from another trade. Nothing here sends or stores user data.
 * Search takes a short text made of letters, digits and a few separators, never an identifier.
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
import { BENEFIT_TYPES, SAFETY_WARNINGS } from '../data/issue2514PmVishwakarmaTradeToolkitData.js';

export {
  evaluateFact, evaluateRecordStatus, evaluateWindow, RECORD_STATUS, RECORD_STATUS_TEXT, MAX_QUOTE_WORDS, MAX_SOURCE_AGE_DAYS,
  diffRecords, MAX_VERIFICATION_AGE_DAYS, TIMEZONE, BENEFIT_TYPES, SAFETY_WARNINGS,
};

export const COMMON_RECORD_ID = 'pmv-trade-toolkit-common';
const isTrade = (r) => r.kind === 'trade_toolkit' && r.id !== COMMON_RECORD_ID;
const cap = (key) => key.split('-').map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join('');

/** The #2492 public view with this guide's warnings. */
export function evaluateRecord(record, now, options = {}) {
  return { ...evaluateBaseRecord(record, now, options), warnings: SAFETY_WARNINGS };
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

const shownFact = (record, field, now, options) => {
  const f = record?.facts?.[field];
  if (!f || !evaluateFact(f, now, options).shown) return null;
  return { field, value: f.value, sourceUrl: f.sourceUrl, publishedOn: f.publishedOn ?? null, dateBasis: f.dateBasis ?? null, locator: f.locator, quote: f.quote, lastVerifiedOn: f.lastVerifiedOn };
};

// ---------------------------------------------------------------- trade index

/** One row per notified trade, in guideline order, with what is known about its toolkit booklet. */
export function tradeIndex(records, now, options = {}) {
  return records.filter(isTrade).sort((a, b) => a.guidelineRow - b.guidelineRow).map((r) => {
    const view = evaluateRecord(r, now, options);
    const hasBooklet = r.toolkit.listStatus === 'booklet_found';
    const toolFactShown = hasBooklet && r.toolkit.booklets.some((b) => shownFact(r, `tools${r.toolkit.booklets.length > 1 ? cap(b.key) : ''}`, now, options));
    return {
      id: r.id,
      trade: r.trade,
      category: r.tradeCategory,
      guidelineRow: r.guidelineRow,
      booklets: r.toolkit.booklets.length,
      toolkitStatus: !hasBooklet ? 'booklet_not_found' : toolFactShown ? 'booklet_found' : 'withheld',
      status: view.status.status,
      showAsCurrent: view.showAsCurrent,
    };
  });
}

// ---------------------------------------------------------------- one trade

/**
 * The toolkit guide for one trade. Lists are included only while the fact carrying them can be shown. `caveats` carries the
 * common facts that can be shown (a tool may differ from its picture; the e-voucher is not cash).
 */
export function toolkitForTrade(records, tradeId, now, options = {}) {
  const r = records.find((x) => x.id === `trade-toolkit-${tradeId}` || x.id === tradeId);
  if (!r || !isTrade(r)) throw new Error(`Unknown trade: ${String(tradeId).slice(0, 60)}`);
  const view = evaluateRecord(r, now, options);
  const multi = r.toolkit.booklets.length > 1;
  const booklets = r.toolkit.booklets.map((b) => {
    const tf = shownFact(r, `tools${multi ? cap(b.key) : ''}`, now, options);
    const af = b.advancedTools ? shownFact(r, `advancedTools${multi ? cap(b.key) : ''}`, now, options) : null;
    return {
      label: b.label,
      url: b.url,
      chapterTools: tf ? b.chapterTools : null,
      chapterToolsSource: tf,
      advancedTools: af ? b.advancedTools : null,
      advancedToolsSource: af,
      advancedToolsNote: b.advancedTools ? (af ? null : 'withheld: the fact behind this list cannot be shown now') : b.advancedToolsNote,
      withheld: !tf,
    };
  });
  const common = records.find((x) => x.id === COMMON_RECORD_ID);
  const caveats = ['makeMayVary', 'knowledgeCentre'].map((f) => shownFact(common, f, now, options)).filter(Boolean);
  return {
    asOf: istDay(now),
    id: r.id,
    trade: r.trade,
    category: r.tradeCategory,
    description: shownFact(r, 'trade', now, options),
    toolkitStatus: r.toolkit.listStatus,
    booklets,
    noBookletNote: r.toolkit.listStatus === 'booklet_not_found' ? r.application.note : null,
    caveats,
    status: view.status,
    statusText: view.statusText,
    applications: view.applications,
    relatedTo: r.related,
    warnings: SAFETY_WARNINGS,
  };
}

// ---------------------------------------------------------------- search by tool

const QUERY = /^[A-Za-z0-9 &/\-.,()]{2,40}$/;

/**
 * Finds trades whose shown booklet lists name a tool. `query` is 2 to 40 characters from letters, digits, spaces and & / - . , ( ).
 * Only lists whose fact can be shown are searched. A match says the booklet lists the tool, nothing about what an e-voucher may buy.
 */
export function findTradesByTool(records, query, now, options = {}) {
  if (typeof query !== 'string' || !QUERY.test(query.trim())) throw new Error('query must be 2 to 40 characters: letters, digits, spaces and & / - . , ( )');
  const needle = query.trim().toLowerCase();
  const hits = [];
  for (const r of records.filter(isTrade)) {
    const g = toolkitForTrade(records, r.id, now, options);
    for (const b of g.booklets) {
      for (const [list, names] of [['chapter', b.chapterTools], ['advanced', b.advancedTools]]) {
        for (const name of names ?? []) if (name.toLowerCase().includes(needle)) hits.push({ tradeId: r.id, trade: r.trade, booklet: b.label, list, tool: name, sourceUrl: b.url });
      }
    }
  }
  return { query: query.trim(), hits, note: 'A match means the official booklet lists the tool. It does not say that an e-voucher can or must be used to buy it.' };
}

// ---------------------------------------------------------------- where sources differ

/** The common facts on trade naming and e-voucher statistics, shown only while verified. */
export function tradeListDifferences(records, now, options = {}) {
  const common = records.find((x) => x.id === COMMON_RECORD_ID);
  const facts = ['tradeNameDiffersPib', 'portalMetalNote', 'dashboardColumns'].map((f) => shownFact(common, f, now, options)).filter(Boolean);
  return { asOf: istDay(now), facts, note: 'The sources name the iron and metal trade differently. The guidelines list 18 trades; the booklet used here for that trade is titled Blacksmith.' };
}

// ---------------------------------------------------------------- printable guide

/** Plain-text lines with source and dates for each fact. */
export function printableGuide(records, now, options = {}) {
  const lines = [`PM Vishwakarma trade toolkit guide as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[0]}`];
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

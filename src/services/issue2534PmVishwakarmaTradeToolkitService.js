/**
 * PM Vishwakarma trade-by-trade toolkit guide engine (#2534).
 *
 * A pure, dependency-free service over src/data/issue2534PmVishwakarmaTradeToolkitData.js. It holds no scheme facts. Fact checks,
 * programme-period status and version diffs are reused from the #2535 service (which reuses #2346) and are not copied. A fact is
 * shown only with an official https source, a locator, a short quote, a valid date or an explicit "not printed" basis and a fresh
 * last-verified date. Per-trade toolkit contents, values and designated centres are `not_announced` in the data and are surfaced
 * as such; this service never fills them in. `applicationOpen` is always false: no dated official notice of a window is held.
 * Nothing here sends or stores user data. Trade lookup takes a fixed trade id, never free text.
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
import { BENEFIT_TYPES, SAFETY_WARNINGS } from '../data/issue2534PmVishwakarmaTradeToolkitData.js';

export { evaluateSupportFact, evaluateProgrammeStatus, PROGRAMME_STATUS, PROGRAMME_STATUS_TEXT, diffRecords, MAX_VERIFICATION_AGE_DAYS, TIMEZONE, BENEFIT_TYPES, SAFETY_WARNINGS };

const factView = (field, fact, ev) => ({
  field, value: fact.value, sourceUrl: fact.sourceUrl, publishedOn: fact.publishedOn ?? null, dateBasis: fact.dateBasis ?? null,
  locator: fact.locator, quote: fact.quote, lastVerifiedOn: fact.lastVerifiedOn, notes: ev.notes,
});

/** Public view of one record: programme status, facts with provenance, withheld facts, and the unpublished toolkit details. */
export function evaluateRecord(record, now, options = {}) {
  const programme = evaluateProgrammeStatus(record, now, options);
  const facts = [];
  const withheld = [];
  for (const [field, fact] of Object.entries(record.facts || {})) {
    const ev = evaluateSupportFact(fact, now, options);
    if (ev.shown) facts.push(factView(field, fact, ev));
    else withheld.push({ field, state: ev.state, notes: ev.notes });
  }
  const detail = record.toolkitDetail || {};
  return {
    id: record.id, name: record.name, kind: record.kind, trade: record.trade, localNames: record.localNames, tradeGroup: record.tradeGroup,
    scheme: record.scheme, benefitType: record.benefitType, benefitTypeMeaning: BENEFIT_TYPES[record.benefitType] ?? null,
    administeringBody: record.administeringBody, geographicCoverage: record.geographicCoverage,
    programme, programmeText: PROGRAMME_STATUS_TEXT[programme.status],
    showAsCurrent: [PROGRAMME_STATUS.IN_APPROVED_PERIOD, PROGRAMME_STATUS.CONTINUED, PROGRAMME_STATUS.NO_PERIOD].includes(programme.status),
    applicationOpen: false,
    application: record.application,
    toolkitDetail: {
      contentsForThisTrade: detail.contentsForThisTrade ?? 'not_announced',
      valueForThisTrade: detail.valueForThisTrade ?? 'not_announced',
      designatedCentres: detail.designatedCentres ?? 'not_announced',
    },
    facts, withheld, reviewed: record.reviewStatus === 'approved', warnings: SAFETY_WARNINGS,
  };
}

/** Trade records only (the cross-trade record is excluded), optionally one trade group. */
export function listTrades(records, now, filters = {}, options = {}) {
  return records
    .filter((r) => r.kind === 'trade' && (!filters.group || r.tradeGroup === filters.group))
    .map((r) => evaluateRecord(r, now, options));
}

/** Distinct trade groups, in the order of the official table. */
export function tradeGroups(records) {
  return [...new Set(records.filter((r) => r.kind === 'trade').map((r) => r.tradeGroup))];
}

/** One trade by fixed id. Unknown ids throw, so free text cannot be used to look people up. */
export function getTrade(records, tradeId, now, options = {}) {
  const record = records.find((r) => r.kind === 'trade' && r.id === `pmv-trade-${tradeId}`);
  if (!record) throw new Error('Unknown trade id');
  return evaluateRecord(record, now, options);
}

/** Records grouped by what may be said. Tailor (Darzi) is not a record here; see the #2492 records. */
export function groupByStatus(records, now, options = {}) {
  const groups = { current: [], needsAttention: [] };
  for (const r of records) {
    const v = evaluateRecord(r, now, options);
    (v.showAsCurrent ? groups.current : groups.needsAttention).push(v);
  }
  return groups;
}

/** Plain-text lines for printing. */
export function printableGuide(records, now, options = {}) {
  const lines = [`PM Vishwakarma trade toolkit guide as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[0]}`];
  for (const record of records) {
    const v = evaluateRecord(record, now, options);
    lines.push(`- ${record.name}${record.tradeGroup ? ` [${record.tradeGroup}]` : ''}; ${v.programmeText}${v.reviewed ? '' : ' Awaiting maintainer review.'}`);
    if (record.kind === 'trade') lines.push(`    Toolkit contents: ${v.toolkitDetail.contentsForThisTrade}; value: ${v.toolkitDetail.valueForThisTrade}; designated centres: ${v.toolkitDetail.designatedCentres}`);
    for (const f of v.facts) lines.push(`    ${f.field}: ${f.value} [${f.sourceUrl}; ${f.locator}; published ${f.publishedOn ?? 'not printed'}; verified ${f.lastVerifiedOn}]`);
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  return lines;
}

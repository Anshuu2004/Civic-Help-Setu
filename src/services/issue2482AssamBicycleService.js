/**
 * Assam student bicycle guide engine (#2482).
 *
 * A pure, dependency-free service over the records in src/data/issue2482AssamBicycleData.js. It holds no scheme facts. It decides what may be
 * shown. Fact checks, freshness, window rules and record status come from the #2492 engine (which reuses the #2346 and #2535
 * engines) and are reused, not copied. This file adds the citizen view: the journey, the documents note, the source conflicts that
 * concern each record, and a "not found" list for everything the issue asks for that no official source states. A record at the
 * `page_updated_figures_old` stage (a page with a recent update stamp whose figures are years old) is shown as not confirmed for
 * this year, never as running. A record whose
 * latest dated source is over a year old is never shown as current, and a record marked historical is never shown as available.
 *
 * Nothing here sends or stores user data, and nothing returns an eligibility decision.
 */

import {
  evaluateRecord as evaluateBaseRecord,
  evaluateRecordStatus,
  evaluateWindow,
  evaluateFact,
  RECORD_STATUS,
  RECORD_STATUS_TEXT,
  MAX_QUOTE_WORDS,
  MAX_SOURCE_AGE_DAYS,
  diffRecords,
  MAX_VERIFICATION_AGE_DAYS,
  TIMEZONE,
} from './issue2492SewingMachineAssistanceService.js';
import { istDay } from './issue2346ResearchFellowshipService.js';
import { BENEFIT_TYPES, SAFETY_WARNINGS, NOT_FOUND, SOURCE_CONFLICTS, UNVERIFIED_CLAIMS } from '../data/issue2482AssamBicycleData.js';

export {
  evaluateRecordStatus, evaluateWindow, evaluateFact, RECORD_STATUS, MAX_QUOTE_WORDS, MAX_SOURCE_AGE_DAYS, diffRecords,
  MAX_VERIFICATION_AGE_DAYS, TIMEZONE, BENEFIT_TYPES, SAFETY_WARNINGS, NOT_FOUND, SOURCE_CONFLICTS, UNVERIFIED_CLAIMS,
};

export const PAGE_OLD_STAGE = 'page_updated_figures_old_unconfirmed';

export const STATUS_TEXT = Object.freeze({
  ...RECORD_STATUS_TEXT,
  [PAGE_OLD_STAGE]: 'The official page was updated recently, but its distribution figures end years ago and it prints no rule, date or application for this year. Not confirmed for this year; ask the Inspector of Schools or the school.',
});

/** The public view of one record, with the journey, documents, the source conflicts that concern it, and what was not found. */
export function evaluateRecord(record, now, options = {}) {
  const base = evaluateBaseRecord(record, now, options);
  let { status, statusText, showAsCurrent } = base;
  if (record.programme?.stage === 'page_updated_figures_old' && status.status === RECORD_STATUS.ONGOING_PER_SOURCE) {
    status = { status: PAGE_OLD_STAGE, reasons: ['page_figures_older_than_page_stamp'] };
    statusText = STATUS_TEXT[PAGE_OLD_STAGE];
    showAsCurrent = false;
  }
  return {
    ...base,
    status,
    statusText,
    showAsCurrent,
    benefitTypeMeaning: BENEFIT_TYPES[record.benefitType] ?? null,
    journey: record.journey ?? [],
    documents: record.documents ?? { listed: false, note: 'No official document list found.' },
    sourceConflicts: SOURCE_CONFLICTS.filter((c) => c.recordId === record.id),
    notFound: NOT_FOUND,
    warnings: SAFETY_WARNINGS,
  };
}

/** Records grouped by what may be said about them. Only `current` may be described as available, and only with its caveats. */
export function listRecords(records, now, filters = {}, options = {}) {
  const groups = { current: [], closed: [], historical: [], unconfirmed: [], needsAttention: [] };
  for (const record of records) {
    if (filters.region && !record.regions.includes(filters.region)) continue;
    const view = evaluateRecord(record, now, options);
    const s = view.status.status;
    if (view.showAsCurrent) groups.current.push(view);
    else if (s === PAGE_OLD_STAGE) groups.unconfirmed.push(view);
    else if (s === RECORD_STATUS.CLOSED) groups.closed.push(view);
    else if (s === RECORD_STATUS.HISTORICAL) groups.historical.push(view);
    else if (s === RECORD_STATUS.SOURCE_OLD || s === RECORD_STATUS.SOURCE_UNDATED) groups.unconfirmed.push(view);
    else groups.needsAttention.push(view);
  }
  return groups;
}

/** Plain-text lines. Each fact carries its source and dates. Nothing is called open without a dated, approved window. */
export function printableGuide(records, now, options = {}) {
  const lines = [`Assam student bicycle guide as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[0]}`];
  for (const record of records) {
    const v = evaluateRecord(record, now, options);
    lines.push(`- ${record.name} (${record.administeringBody}); ${v.benefitType}; ${v.statusText}${v.reviewed ? '' : ' Awaiting maintainer review.'}`);
    lines.push(`    Applications: ${v.applications.state === 'not_announced' ? 'not announced' : v.applications.state}; route: ${v.route}. ${v.applicationNote}`);
    for (const s of v.journey) lines.push(`    Step ${s.step}: ${s.text}`);
    for (const f of v.facts) lines.push(`    ${f.field}: ${f.value} [${f.sourceUrl}; ${f.locator}; published ${f.publishedOn ?? 'not printed'}; verified ${f.lastVerifiedOn}]`);
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
    for (const n of v.notFound) lines.push(`    Not found: ${n.item} (${n.state}). ${n.note}`);
  }
  return lines;
}

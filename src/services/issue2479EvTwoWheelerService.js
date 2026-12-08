/**
 * Electric two-wheeler incentive guide engine (#2479).
 *
 * A pure, dependency-free service over the records in src/data/issue2479EvTwoWheelerData.js. It holds no scheme facts. It decides
 * what may be shown. Fact checks, freshness, window rules and record status come from the #2492 engine (which reuses the #2346 and
 * #2535 engines) and are reused, not copied. This file adds the citizen view (journey, documents, source conflicts, a not-found
 * list) and one rule: a purchase incentive or tax concession is never described as a free vehicle (`isFreeVehicle` is true only for
 * an in-kind record, and none was found). A record whose only dated source is over a year old is never shown as current.
 *
 * Nothing here sends or stores user data, and nothing returns an eligibility decision.
 */

import {
  evaluateRecord as evaluateBaseRecord,
  evaluateRecordStatus,
  evaluateWindow,
  evaluateFact,
  RECORD_STATUS,
  MAX_QUOTE_WORDS,
  MAX_SOURCE_AGE_DAYS,
  diffRecords,
  MAX_VERIFICATION_AGE_DAYS,
  TIMEZONE,
} from './issue2492SewingMachineAssistanceService.js';
import { istDay } from './issue2346ResearchFellowshipService.js';
import { BENEFIT_TYPES, SAFETY_WARNINGS, NOT_FOUND, SOURCE_CONFLICTS, OFFICIAL_LINKS } from '../data/issue2479EvTwoWheelerData.js';

export {
  evaluateRecordStatus, evaluateWindow, evaluateFact, RECORD_STATUS, MAX_QUOTE_WORDS, MAX_SOURCE_AGE_DAYS, diffRecords,
  MAX_VERIFICATION_AGE_DAYS, TIMEZONE, BENEFIT_TYPES, SAFETY_WARNINGS, NOT_FOUND, SOURCE_CONFLICTS, OFFICIAL_LINKS,
};

/** The public view of one record, with the journey, documents, the source conflicts that concern it, and what was not found. */
export function evaluateRecord(record, now, options = {}) {
  const base = evaluateBaseRecord(record, now, options);
  return {
    ...base,
    isFreeVehicle: record.benefitType === 'in-kind',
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
    else if (s === RECORD_STATUS.CLOSED) groups.closed.push(view);
    else if (s === RECORD_STATUS.HISTORICAL) groups.historical.push(view);
    else if (s === RECORD_STATUS.SOURCE_OLD || s === RECORD_STATUS.SOURCE_UNDATED) groups.unconfirmed.push(view);
    else groups.needsAttention.push(view);
  }
  return groups;
}

/** Plain-text lines. Each fact carries its source and dates. Nothing is called open without a dated, approved window. */
export function printableGuide(records, now, options = {}) {
  const lines = [`Electric two-wheeler incentive guide as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[0]}`];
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

/**
 * Uttar Pradesh Rani Lakshmibai Scooty Yojana guide engine (#2478).
 *
 * A pure, dependency-free service over the records in src/data/issue2478UpScootyData.js. It holds no scheme facts. It decides what
 * may be shown. Fact checks, freshness, window rules and record status come from the #2492 engine (which reuses the #2346 and #2535
 * engines) and are reused, not copied. This file adds one rule: a record whose programme stage is `approved_guidelines_only` is
 * never "ongoing" and never "open"; it is shown as approved with applications not announced. It also adds the citizen view: the
 * journey, the documents note, and a "not found" list for everything the issue asks for that no official source states.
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
import { BENEFIT_TYPES, SAFETY_WARNINGS, NOT_FOUND, UNVERIFIED_CLAIMS } from '../data/issue2478UpScootyData.js';

export {
  evaluateRecordStatus, evaluateWindow, evaluateFact, RECORD_STATUS, MAX_QUOTE_WORDS, MAX_SOURCE_AGE_DAYS, diffRecords,
  MAX_VERIFICATION_AGE_DAYS, TIMEZONE, BENEFIT_TYPES, SAFETY_WARNINGS, NOT_FOUND, UNVERIFIED_CLAIMS,
};

export const APPROVED_STAGE = 'approved_applications_not_announced';

export const STATUS_TEXT = Object.freeze({
  ...RECORD_STATUS_TEXT,
  [APPROVED_STAGE]: 'The guidelines are approved. No application window, portal or form was found in an official source, so applications are not open here. Ask your institution or the Higher Education Department.',
});

/** The public view of one record. A guideline-stage record is never current. */
export function evaluateRecord(record, now, options = {}) {
  const base = evaluateBaseRecord(record, now, options);
  let { status, statusText, showAsCurrent } = base;
  if (record.programme?.stage === 'approved_guidelines_only' && status.status === RECORD_STATUS.ONGOING_PER_SOURCE) {
    status = { status: APPROVED_STAGE, reasons: ['guidelines_approved_applications_not_announced'] };
    statusText = STATUS_TEXT[APPROVED_STAGE];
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
    notFound: NOT_FOUND,
    warnings: SAFETY_WARNINGS,
  };
}

/** Records grouped by what may be said about them. `current` stays empty for a guideline-stage scheme. */
export function listRecords(records, now, filters = {}, options = {}) {
  const groups = { current: [], approvedNotOpen: [], closed: [], historical: [], unconfirmed: [], needsAttention: [] };
  for (const record of records) {
    if (filters.region && !record.regions.includes(filters.region)) continue;
    const view = evaluateRecord(record, now, options);
    const s = view.status.status;
    if (view.showAsCurrent) groups.current.push(view);
    else if (s === APPROVED_STAGE) groups.approvedNotOpen.push(view);
    else if (s === RECORD_STATUS.CLOSED) groups.closed.push(view);
    else if (s === RECORD_STATUS.HISTORICAL) groups.historical.push(view);
    else if (s === RECORD_STATUS.SOURCE_OLD || s === RECORD_STATUS.SOURCE_UNDATED) groups.unconfirmed.push(view);
    else groups.needsAttention.push(view);
  }
  return groups;
}

/** Plain-text lines. Each fact carries its source and dates. Nothing is called open without a dated, approved window. */
export function printableGuide(records, now, options = {}) {
  const lines = [`Uttar Pradesh Rani Lakshmibai Scooty Yojana guide as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[0]}`];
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

/**
 * PM-DAKSH skill-linked tool and equipment support guide engine (#2543).
 *
 * A pure, dependency-free service over src/data/issue2543PmDakshSkillToolSupportData.js. It holds no scheme facts. Fact checks,
 * programme-period status and version diffs are reused from the #2535 service (which reuses #2346) and are not copied. A fact is
 * shown only with an official https source, locator, short quote, valid date or "not printed" basis and a fresh last-verified date.
 * The programme period ended on 2026-03-31 with no source extending it, so every record is `period_ended_continuation_unconfirmed`
 * and is never shown as current. `toolKitAnswer` states plainly that no tool, kit or equipment entitlement was found, and that this
 * is "not found", never "confirmed absent". Nothing here sends or stores user data.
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
import { BENEFIT_TYPES, SAFETY_WARNINGS } from '../data/issue2543PmDakshSkillToolSupportData.js';

export { evaluateSupportFact, evaluateProgrammeStatus, PROGRAMME_STATUS, PROGRAMME_STATUS_TEXT, diffRecords, MAX_VERIFICATION_AGE_DAYS, TIMEZONE, BENEFIT_TYPES, SAFETY_WARNINGS };

export const FOCUS = Object.freeze(['status', 'eligibility', 'benefits', 'tools_boundary']);

const factView = (field, fact, ev) => ({
  field, value: fact.value, sourceUrl: fact.sourceUrl, publishedOn: fact.publishedOn ?? null, dateBasis: fact.dateBasis ?? null,
  locator: fact.locator, quote: fact.quote, lastVerifiedOn: fact.lastVerifiedOn, notes: ev.notes,
});

/** Public view of one record. `applicationOpen` is always false: no dated official notice of a window is held. */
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
    id: record.id, name: record.name, focus: record.focus, scheme: record.scheme,
    benefitType: record.benefitType, benefitTypeMeaning: BENEFIT_TYPES[record.benefitType] ?? null,
    administeringBody: record.administeringBody, geographicCoverage: record.geographicCoverage,
    toolKitEntitlement: record.toolKitEntitlement,
    programme, programmeText: PROGRAMME_STATUS_TEXT[programme.status],
    showAsCurrent: [PROGRAMME_STATUS.IN_APPROVED_PERIOD, PROGRAMME_STATUS.CONTINUED, PROGRAMME_STATUS.NO_PERIOD].includes(programme.status),
    applicationOpen: false,
    application: record.application, facts, withheld, reviewed: record.reviewStatus === 'approved', warnings: SAFETY_WARNINGS,
  };
}

/** Records grouped by what may be said; optionally one focus. */
export function listRecords(records, now, filters = {}, options = {}) {
  if (filters.focus && !FOCUS.includes(filters.focus)) throw new Error('focus must be one of: ' + FOCUS.join(', '));
  const groups = { current: [], endedUnconfirmed: [], needsAttention: [] };
  for (const record of records) {
    if (filters.focus && record.focus !== filters.focus) continue;
    const view = evaluateRecord(record, now, options);
    if (view.showAsCurrent) groups.current.push(view);
    else if (view.programme.status === PROGRAMME_STATUS.ENDED_UNCONFIRMED) groups.endedUnconfirmed.push(view);
    else groups.needsAttention.push(view);
  }
  return groups;
}

/**
 * The plain answer to "does PM-DAKSH give tools or kits?". It is built from the records, not typed in: if any record carried an
 * entitlement other than `not_found_in_sources_read` the answer would change.
 */
export function toolKitAnswer(records) {
  const states = [...new Set(records.map((r) => r.toolKitEntitlement))];
  const allNotFound = states.length === 1 && states[0] === 'not_found_in_sources_read';
  return {
    status: allNotFound ? 'not_found_in_sources_read' : 'review_needed',
    text: allNotFound
      ? 'No tool, kit or equipment entitlement was found in the official documents read. This means not found, not confirmed absent. Training, stipend (historical amounts), certification, placement help and corporation loans are described instead.'
      : 'The records disagree about a tool or kit entitlement. Review before showing any answer.',
    confirmedInKindToolkitElsewhere: 'PM Vishwakarma gives a toolkit e-voucher to artisans in 18 listed trades; see the #2490 and #2534 records. That is a different scheme.',
  };
}

/** Plain-text lines for printing. */
export function printableGuide(records, now, options = {}) {
  const lines = [`PM-DAKSH skill-linked tool support guide as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[0]}`];
  for (const record of records) {
    const v = evaluateRecord(record, now, options);
    lines.push(`- ${record.name} (${record.administeringBody}); ${v.benefitType}; tool/kit entitlement: ${v.toolKitEntitlement}; ${v.programmeText}${v.reviewed ? '' : ' Awaiting maintainer review.'}`);
    lines.push(`    How to apply: ${record.application.route}; ${record.application.note}`);
    for (const f of v.facts) lines.push(`    ${f.field}: ${f.value} [${f.sourceUrl}; ${f.locator}; published ${f.publishedOn ?? 'not printed'}; verified ${f.lastVerifiedOn}]`);
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  return lines;
}

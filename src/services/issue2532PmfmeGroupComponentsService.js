/**
 * PMFME group components guide engine: common infrastructure, incubation centres, branding and marketing, training (#2532).
 *
 * A pure, dependency-free service over src/data/issue2532PmfmeGroupComponentsData.js. It holds no scheme facts. Fact checks, the
 * programme-period status rules and version diffs are reused from the #2535 service (which reuses #2346) and are not copied: a fact
 * is shown only with an official https source, locator, short quote, valid date or "not printed" basis and a fresh last-verified
 * date; a programme whose approved period has ended with no continuation source is `period_ended_continuation_unconfirmed`.
 * Nothing here sends or stores user data. The indicative flow takes two fixed choices and never returns an eligibility decision.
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
import { BENEFIT_TYPES, SAFETY_WARNINGS } from '../data/issue2532PmfmeGroupComponentsData.js';

export { evaluateSupportFact, evaluateProgrammeStatus, PROGRAMME_STATUS, PROGRAMME_STATUS_TEXT, diffRecords, MAX_VERIFICATION_AGE_DAYS, TIMEZONE, BENEFIT_TYPES, SAFETY_WARNINGS };

export const APPLICANTS = Object.freeze(['shg-member', 'shg-federation', 'fpo', 'cooperative', 'micro-enterprise']);
export const COMPONENTS = Object.freeze(['common_infrastructure', 'incubation_centre', 'branding_marketing', 'capacity_building']);

const factView = (field, fact, ev) => ({
  field, value: fact.value, sourceUrl: fact.sourceUrl, publishedOn: fact.publishedOn ?? null, dateBasis: fact.dateBasis ?? null,
  locator: fact.locator, quote: fact.quote, lastVerifiedOn: fact.lastVerifiedOn, notes: ev.notes,
});

/** Public view of one record. Only an in-period or officially continued programme may be shown as current. */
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
    id: record.id, name: record.name, scheme: record.scheme, component: record.component,
    benefitType: record.benefitType, benefitTypeMeaning: BENEFIT_TYPES[record.benefitType] ?? null,
    administeringBody: record.administeringBody, geographicCoverage: record.geographicCoverage,
    programme, programmeText: PROGRAMME_STATUS_TEXT[programme.status],
    showAsCurrent: [PROGRAMME_STATUS.IN_APPROVED_PERIOD, PROGRAMME_STATUS.CONTINUED, PROGRAMME_STATUS.NO_PERIOD].includes(programme.status),
    applicationOpen: false,
    application: record.application, facts, withheld, reviewed: record.reviewStatus === 'approved', warnings: SAFETY_WARNINGS,
  };
}

/** Records grouped by what may be said. `applicationOpen` is always false: no dated official notice is held for any window. */
export function listRecords(records, now, filters = {}, options = {}) {
  const groups = { current: [], endedUnconfirmed: [], needsAttention: [] };
  for (const record of records) {
    if (filters.component && record.component !== filters.component) continue;
    if (filters.audience && !record.audiences.includes(filters.audience)) continue;
    const view = evaluateRecord(record, now, options);
    if (view.showAsCurrent) groups.current.push(view);
    else if (view.programme.status === PROGRAMME_STATUS.ENDED_UNCONFIRMED) groups.endedUnconfirmed.push(view);
    else groups.needsAttention.push(view);
  }
  return groups;
}

const ANSWER_KEYS = Object.freeze(['applicant', 'component']);

/** Indicative relevance only: two fixed choices, no free text. Returns may_be_relevant or not_matching, never "eligible". */
export function indicativeMatches(records, answers) {
  const extra = Object.keys(answers || {}).filter((k) => !ANSWER_KEYS.includes(k));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  const { applicant, component } = answers || {};
  if (!APPLICANTS.includes(applicant)) throw new Error('applicant must be one of: ' + APPLICANTS.join(', '));
  if (!COMPONENTS.includes(component)) throw new Error('component must be one of: ' + COMPONENTS.join(', '));
  return records.map((r) => ({
    id: r.id,
    name: r.name,
    relevance: r.component === component && r.audiences.includes(applicant) ? 'may_be_relevant' : 'not_matching',
    disclaimer: 'Indicative only. This is not an eligibility decision; read the official guideline and ask the State Nodal Agency.',
  }));
}

/** Plain-text lines for printing. Each fact carries source, locator and dates. */
export function printableGuide(records, now, options = {}) {
  const lines = [`PMFME group components guide as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[0]}`];
  for (const record of records) {
    const v = evaluateRecord(record, now, options);
    lines.push(`- ${record.name} (${record.administeringBody}); ${v.benefitType}; ${v.programmeText}${v.reviewed ? '' : ' Awaiting maintainer review.'}`);
    lines.push(`    How to apply: ${record.application.route}; ${record.application.note}`);
    for (const f of v.facts) lines.push(`    ${f.field}: ${f.value} [${f.sourceUrl}; ${f.locator}; published ${f.publishedOn ?? 'not printed'}; verified ${f.lastVerifiedOn}]`);
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  return lines;
}

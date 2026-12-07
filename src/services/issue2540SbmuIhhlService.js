/**
 * SBM-Urban 2.0 individual household toilet assistance guide engine (#2540).
 *
 * A pure, dependency-free service over the records in src/data/issue2540SbmuIhhlData.js. It holds no scheme facts. It decides what
 * may be shown. Fact checks (official https source, locator, quote of at most 25 words, valid dates or an explicit "not printed"
 * basis, verification within 90 days), application-window states and record statuses are reused from the #2492 engine, which
 * itself reuses #2346 and #2535; nothing is copied. This file adds the record view, the numbered application journey (each step
 * is shown only with the facts that passed the checks), grouping and a printable list.
 *
 * Applications are shown as open only for a dated window printed on an official notice with an approved review. No such window
 * was found for any record, so every record reads `not_announced`. Nothing here sends or stores user data and no eligibility decision
 * is made.
 */

import { istDay, diffRecords, MAX_VERIFICATION_AGE_DAYS, TIMEZONE, EXTRA_OFFICIAL_HOSTS as BASE_EXTRA_HOSTS } from './issue2346ResearchFellowshipService.js';
import {
  evaluateFact as evaluateBaseFact,
  evaluateWindow,
  evaluateRecordStatus as evaluateBaseRecordStatus,
  RECORD_STATUS,
  RECORD_STATUS_TEXT,
  MAX_QUOTE_WORDS,
} from './issue2492SewingMachineAssistanceService.js';
import { BENEFIT_TYPES, SAFETY_WARNINGS, EXTRA_OFFICIAL_HOSTS } from '../data/issue2540SbmuIhhlData.js';

export { diffRecords, evaluateWindow, RECORD_STATUS, RECORD_STATUS_TEXT, MAX_QUOTE_WORDS, MAX_VERIFICATION_AGE_DAYS, TIMEZONE, BENEFIT_TYPES, SAFETY_WARNINGS };

/** The accepted extra hosts: those of the shared engine plus this file's own, each with a recorded reason in the data file. */
const hostOptions = (options = {}) => ({ extraHosts: [...Object.keys(BASE_EXTRA_HOSTS), ...Object.keys(EXTRA_OFFICIAL_HOSTS)], ...options });

/** The fact check of the shared engine, accepting the hosts listed in EXTRA_OFFICIAL_HOSTS. */
export const evaluateFact = (fact, now, options = {}) => evaluateBaseFact(fact, now, hostOptions(options));
export const evaluateRecordStatus = (record, now, options = {}) => evaluateBaseRecordStatus(record, now, hostOptions(options));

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

/**
 * The numbered journey of a record. A step lists the facts behind it; a fact that is withheld (stale or unverified) is dropped
 * from the step and the step is marked `fullySourced: false`. A step with no fact keys is guidance and is marked as such.
 */
export function journeyFor(record, now, options = {}) {
  return (record.steps || []).map((s) => {
    const shown = [];
    const withheld = [];
    for (const key of s.factKeys || []) {
      const fact = record.facts?.[key];
      if (!fact) { withheld.push({ field: key, state: 'missing' }); continue; }
      const ev = evaluateFact(fact, now, options);
      if (ev.shown) shown.push({ field: key, sourceUrl: fact.sourceUrl, locator: fact.locator });
      else withheld.push({ field: key, state: ev.state });
    }
    return {
      n: s.n,
      text: s.text,
      basis: s.factKeys?.length ? 'sourced' : 'guidance',
      sources: shown,
      withheld,
      fullySourced: withheld.length === 0,
    };
  });
}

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
    administeringBody: record.administeringBody,
    geographicCoverage: record.geographicCoverage,
    status,
    statusText: RECORD_STATUS_TEXT[status.status],
    showAsCurrent: [RECORD_STATUS.OPEN, RECORD_STATUS.ONGOING_PER_SOURCE].includes(status.status),
    applications: evaluateWindow(record, now),
    route: record.application.route,
    selfRegistration: record.application.selfRegistration,
    applicationNote: record.application.note,
    journey: journeyFor(record, now, options),
    facts,
    withheld,
    related: record.related ?? [],
    reviewed: record.reviewStatus === 'approved',
    warnings: SAFETY_WARNINGS,
  };
}

/** Records grouped by what may be said about them. Only `current` may be described as available, and only with its caveats. */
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

/** Plain-text lines for offline use. Each fact carries its source and dates; a record is called current only when verified so. */
export function printableGuide(records, now, options = {}) {
  const lines = [`SBM-Urban 2.0 household toilet guide as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[1]}`];
  for (const record of records) {
    const v = evaluateRecord(record, now, options);
    const win = v.applications.state === 'not_announced' ? 'not announced' : `${v.applications.state} (${v.applications.opensOn} to ${v.applications.closesOn})`;
    lines.push(`- ${record.name} (${record.administeringBody}); ${v.benefitType}; ${v.statusText}${v.reviewed ? '' : ' Awaiting maintainer review.'}`);
    lines.push(`    Applications: ${win}; route: ${v.route}. ${v.applicationNote}`);
    for (const s of v.journey) lines.push(`    Step ${s.n}: ${s.text}${s.fullySourced ? '' : ' (a source for this step is withheld)'}`);
    for (const f of v.facts) {
      lines.push(`    ${f.field}: ${f.value} [${f.sourceUrl}; ${f.locator}; published ${f.publishedOn ?? 'not printed'}; verified ${f.lastVerifiedOn}]`);
    }
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  return lines;
}

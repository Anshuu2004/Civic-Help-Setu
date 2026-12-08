/**
 * NSKFDC loan and support guide engine for safai karamcharis and manual-scavenger dependants (#2546).
 *
 * A pure, dependency-free layer over the versioned records in src/data/issue2546NskfdcData.js. It reuses the date, source and
 * fact checks from the research-fellowship engine (#2346) instead of duplicating them, and adds what this guide needs:
 * - facts read from a dated capture of an official page are shown as `snapshot`, never as current;
 * - a verification older than the limit is `stale` and withheld;
 * - official pages that disagree are surfaced as conflicts instead of one figure being picked silently;
 * - loans, subsidies and information are labelled so a repayable loan is never presented as a grant;
 * - the indicative flow takes only two coarse answers and never decides eligibility.
 * Nothing here sends or stores user data.
 */

import { checkSourceUrl, diffRecords, evaluateFact, istDay, parseDay, MAX_VERIFICATION_AGE_DAYS, TIMEZONE } from './issue2346ResearchFellowshipService.js';
import { BENEFIT_KIND_GUIDE, NEEDS, OCCUPATIONS, SAFETY_WARNINGS } from '../data/issue2546NskfdcData.js';

export { checkSourceUrl, diffRecords, istDay, parseDay, MAX_VERIFICATION_AGE_DAYS, TIMEZONE, BENEFIT_KIND_GUIDE, SAFETY_WARNINGS };

export const SCHEMA_VERSION = 1;

/** Presentation states of one fact. Only `verified_live` may be called current; it needs a live re-check, which no record has yet. */
export const FACT_STATE = Object.freeze({
  VERIFIED_LIVE: 'verified_live',
  SNAPSHOT: 'snapshot',
  STALE: 'stale',
  UNVERIFIED: 'unverified',
  MISSING: 'missing',
});

const FACT_FIELDS = ['value', 'sourceUrl', 'publishedOn', 'publishedBasis', 'locator', 'quote', 'lastVerifiedOn', 'capturedOn', 'captureUrl', 'readVia'];

/**
 * Evaluates one fact for display. `shown` is true for a verified fact whether live or snapshot. `presentedAsCurrent` is true only
 * for a live read inside the freshness window. A snapshot (read from a dated capture) carries its capture date and is never current.
 * Locator and quote are required, so a fact with no clause/page locator or quote is withheld as unverified.
 */
export function evaluateGuideFact(fact, now, options = {}) {
  const base = evaluateFact(fact, now, options);
  if (!base.shown) return { ...base, state: base.state === 'stale' ? FACT_STATE.STALE : base.state === 'missing' ? FACT_STATE.MISSING : FACT_STATE.UNVERIFIED, presentedAsCurrent: false };
  const notes = [...base.notes];
  if (!fact.locator || !fact.quote) return { shown: false, state: FACT_STATE.UNVERIFIED, notes: [...notes, 'missing_locator_or_quote'], presentedAsCurrent: false };
  if (fact.capturedOn != null) {
    const captured = parseDay(fact.capturedOn);
    if (!captured || captured > parseDay(fact.lastVerifiedOn)) return { shown: false, state: FACT_STATE.UNVERIFIED, notes: [...notes, 'invalid_capture_date'], presentedAsCurrent: false };
    notes.push('read_from_dated_capture', 'live_page_not_rechecked');
    return { shown: true, state: FACT_STATE.SNAPSHOT, notes, presentedAsCurrent: false };
  }
  return { shown: true, state: FACT_STATE.VERIFIED_LIVE, notes, presentedAsCurrent: true };
}

/** Public view of one record: shown facts with full provenance, withheld facts listed separately, and the benefit label. */
export function evaluateGuideRecord(record, now, options = {}) {
  const facts = [];
  const withheld = [];
  for (const [field, fact] of Object.entries(record.facts || {})) {
    const ev = evaluateGuideFact(fact, now, options);
    if (ev.shown) {
      const out = { field, state: ev.state, presentedAsCurrent: ev.presentedAsCurrent, notes: ev.notes };
      for (const k of FACT_FIELDS) out[k] = fact[k] ?? null;
      facts.push(out);
    } else withheld.push({ field, state: ev.state, notes: ev.notes });
  }
  const application = record.application || {};
  return {
    id: record.id,
    name: record.name,
    kind: record.kind,
    benefitKind: record.benefitKind,
    benefitMeaning: BENEFIT_KIND_GUIDE[record.benefitKind] || null,
    isRepayable: record.benefitKind === 'loan',
    reviewed: record.reviewStatus === 'approved',
    // No record has dated application windows; nothing is ever reported as open.
    applicationStatus: application.opensOn && application.closesOn ? 'dated_window_unverified' : 'no_dated_window',
    showAsOpen: false,
    facts,
    withheld,
    conflicts: facts.filter((f) => f.field === 'conflictingFigures').map((f) => f.field),
  };
}

/** Records with the same scheme figure stated differently on different official pages. Used so the UI can show both, not one. */
export function findConflicts(records) {
  const out = [];
  for (const r of records) {
    const c = r.facts?.conflictingFigures;
    if (c) out.push({ id: r.id, name: r.name, schemeFact: r.facts.limitAndRates || r.facts.ratesAndRepayment || null, conflictFact: c });
  }
  return out;
}

// ---------------------------------------------------------------- indicative, non-binding flow

const SENSITIVE = [/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/, /\b[6-9]\d{9}\b/, /[^\s@]+@[^\s@]+\.[^\s@]+/, /\b(otp|password|passcode|pin)\b/i, /\b\d{9,18}\b/];
const ANSWER_KEYS = Object.freeze(['occupation', 'need']);

/**
 * Indicative relevance only. Accepts `occupation` and `need`, nothing else, and rejects anything that looks like an identifier.
 * Returns the records that speak to the stated need, labelled loan / subsidy, with the reminder that the guide cannot decide
 * eligibility. It never returns "eligible".
 */
export function indicativeRoute(records, answers) {
  const extra = Object.keys(answers || {}).filter((k) => !ANSWER_KEYS.includes(k));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  const { occupation, need } = answers || {};
  if (!OCCUPATIONS.includes(occupation)) throw new Error('occupation must be one of: ' + OCCUPATIONS.join(', '));
  if (!NEEDS.includes(need)) throw new Error('need must be one of: ' + NEEDS.join(', '));
  if ([occupation, need].some((v) => SENSITIVE.some((re) => re.test(v)))) throw new Error('Answers must not contain identifiers');
  const matches = records
    .filter((r) => (r.needs || []).includes(need) && r.benefitKind !== 'information')
    .map((r) => ({
      id: r.id,
      name: r.name,
      benefitKind: r.benefitKind,
      isRepayable: r.benefitKind === 'loan',
      relevance: occupation === 'unsure' ? 'unclear' : 'may_be_relevant',
      disclaimer: 'Indicative only. This is not an eligibility decision; the channelising agency decides after appraisal.',
    }));
  const guides = records.filter((r) => r.benefitKind === 'information').map((r) => r.id);
  return { matches, readFirst: guides, warnings: [...SAFETY_WARNINGS] };
}

// ---------------------------------------------------------------- printable checklist

/** Plain-text lines. Every fact carries its source, locator, publication basis, capture and verification date. */
export function printableGuide(records, now, options = {}) {
  const lines = [`NSKFDC loan and support guide as of ${istDay(now)} (${TIMEZONE}). Figures are from dated copies of official pages, not a live check; confirm with your State Channelizing Agency. ${SAFETY_WARNINGS[0]} ${SAFETY_WARNINGS[1]}`];
  for (const record of records) {
    const v = evaluateGuideRecord(record, now, options);
    lines.push(`- ${v.name} [${v.benefitKind}${v.isRepayable ? ', repayable' : ''}]; applications: ${v.applicationStatus.replace(/_/g, ' ')}${v.reviewed ? '' : '; awaiting maintainer review'}`);
    for (const f of v.facts) {
      lines.push(`    ${f.field} (${f.state}): ${f.value} [source ${f.sourceUrl}; ${f.locator}; page date ${f.publishedOn ?? 'not printed'}; read from capture of ${f.capturedOn ?? 'live'}; verified ${f.lastVerifiedOn}]`);
    }
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  return lines;
}

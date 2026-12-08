/**
 * Madhya Pradesh Class XII laptop incentive (Pratibhashali Vidyarthi Protsahan Yojana) guide engine (#2451).
 *
 * A pure, dependency-free layer over src/data/issue2451MpLaptopData.js. Fact checks (official https source, locator, quote, dates,
 * freshness) come from the #2535 engine, reused by import. The window rules of #2346 are not needed: the official page describes
 * no student application window, so nothing here is ever "open"; the guide says so instead of inventing a window.
 *
 * What this file decides:
 * - the scheme status: a list-based cash transfer described by the official page, or `unverified` / `stale` when that page's facts
 *   cannot be shown. It is never an open application window;
 * - a coarse mark check against the published 75 per cent first-attempt rule. It is not an eligibility decision: the State fixes the
 *   percentage each year and the MP Board sends the list;
 * - the payout events the official media items announce, with their dates, never marked as completed payments;
 * - which claims (80 per cent, laptop in place of cash, document lists) have no official source and stay unverified;
 * - the money path, the grievance route and the steps no source describes.
 *
 * Nothing here stores or sends user data. The only inputs are a percentage and a yes/no/unsure answer. No function accepts an
 * identity number, a bank detail or a document.
 */

import { evaluateSupportFact } from './issue2535HandloomHandicraftSupportService.js';
import { istDay, parseDay, MAX_VERIFICATION_AGE_DAYS } from './issue2346ResearchFellowshipService.js';
import {
  MP_LAPTOP_RECORDS, UNVERIFIED_CLAIMS, ELIGIBILITY_CRITERIA, SAFETY_WARNINGS, COVERAGE_GAPS, OFFICIAL_LINKS,
} from '../data/issue2451MpLaptopData.js';

export { MAX_VERIFICATION_AGE_DAYS, istDay, SAFETY_WARNINGS, COVERAGE_GAPS, OFFICIAL_LINKS, UNVERIFIED_CLAIMS };

export const MAX_QUOTE_WORDS = 25;
const MAIN_RECORD_ID = 'mp-pvpy-cmhelpline-scheme-detail';
const wordCount = (s) => String(s).trim().split(/\s+/).filter(Boolean).length;
const DAY_MS = 24 * 60 * 60 * 1000;
const dayDiff = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);

/** The #2535 fact check plus the 25-word quote limit and a required machine-checked quote basis. */
export function evaluateFact(fact, now, options = {}) {
  const base = evaluateSupportFact(fact, now, options);
  if (!base.shown) return base;
  if (wordCount(fact.quote) > MAX_QUOTE_WORDS) return { shown: false, state: 'unverified', notes: ['quote_over_25_words'] };
  if (fact.quoteBasis !== 'machine_checked_text') return { shown: false, state: 'unverified', notes: ['quote_basis_missing'] };
  return base;
}

const factView = (field, fact, ev) => ({
  field, value: fact.value, quoteLanguage: fact.quoteLanguage ?? null, sourceUrl: fact.sourceUrl, publishedOn: fact.publishedOn ?? null,
  dateBasis: fact.dateBasis ?? null, locator: fact.locator, quote: fact.quote, quoteBasis: fact.quoteBasis,
  lastVerifiedOn: fact.lastVerifiedOn, notes: ev.notes,
});

/** The facts of one record, split into shown and withheld. */
export function evaluateRecordFacts(record, now, options = {}) {
  const facts = {};
  const withheld = [];
  for (const [field, fact] of Object.entries(record.facts || {})) {
    const ev = evaluateFact(fact, now, options);
    if (ev.shown) facts[field] = factView(field, fact, ev);
    else withheld.push({ field, state: ev.state, notes: ev.notes });
  }
  return { facts, withheld };
}

const mainRecord = (records) => records.find((r) => r.id === MAIN_RECORD_ID);

// ---------------------------------------------------------------- status

export const SCHEME_STATUS_TEXT = Object.freeze({
  list_based_transfer: 'The official scheme page describes a list-based cash transfer of Rs 25,000 after the MP Board sends an eligibility list. It describes no student application window, so nothing is shown as open and no payment date is promised.',
  stale: 'The scheme page was last checked too long ago to be shown as current. Re-check on the official site.',
  unverified: 'The official scheme page could not be verified. Nothing is shown as current.',
});

/**
 * The status of the scheme on `now`. `list_based_transfer` needs the threshold and the amount facts of the CM Helpline page to be
 * shown. `showAsOpen` is always false: no source read describes an application window.
 */
export function schemeStatus(records, now, options = {}) {
  const rec = mainRecord(records);
  const base = { showAsOpen: false, applicationWindow: 'none_described', asOf: istDay(now) };
  if (!rec) return { ...base, status: 'unverified', reasons: ['record_missing'], text: SCHEME_STATUS_TEXT.unverified };
  const need = ['threshold', 'amountAndMode'];
  const evals = need.map((f) => evaluateFact(rec.facts?.[f], now, options));
  if (evals.every((e) => e.shown)) {
    return { ...base, status: 'list_based_transfer', reasons: [], scheme: 'Pratibhashali Vidyarthi Protsahan Yojana', text: SCHEME_STATUS_TEXT.list_based_transfer };
  }
  const stale = evals.some((e) => e.state === 'stale');
  return { ...base, status: stale ? 'stale' : 'unverified', reasons: evals.flatMap((e) => e.notes ?? []), text: stale ? SCHEME_STATUS_TEXT.stale : SCHEME_STATUS_TEXT.unverified };
}

// ---------------------------------------------------------------- eligibility

/**
 * Eligibility conditions grouped by class. A condition appears only if the fact behind it is shown. States what the sources do not
 * say (income limit, category, school type) so none is invented, and lists the conflicting threshold claims. Not a decision.
 */
export function eligibilityConditions(records, now, options = {}) {
  const byId = Object.fromEntries(records.map((r) => [r.id, r]));
  const groups = { mandatory: [], selection: [] };
  const withheld = [];
  for (const c of ELIGIBILITY_CRITERIA) {
    const fact = byId[c.recordId]?.facts?.[c.factField];
    const ev = evaluateFact(fact, now, options);
    if (ev.shown) groups[c.klass].push({ id: c.id, text: c.text, sourceUrl: fact.sourceUrl, locator: fact.locator, lastVerifiedOn: fact.lastVerifiedOn });
    else withheld.push({ id: c.id, state: ev.state, notes: ev.notes });
  }
  return {
    ...groups,
    withheld,
    incomeLimit: 'not_stated_in_sources_read',
    categoryRule: 'not_stated_in_sources_read',
    schoolTypeRule: 'not_stated_in_sources_read',
    conflictingThresholds: UNVERIFIED_CLAIMS.find((c) => c.id === 'claim-80-percent'),
    notADecision: 'Information only. This is not an eligibility decision or an approval. The State fixes the percentage and the MP Board sends the list.',
  };
}

/**
 * A coarse check of a percentage against the published rule. `percent` is a number from 0 to 100; `firstAttempt` is 'yes', 'no' or
 * 'unsure'. Returns what the published rule says, never a decision. The rule comes from the record only while its threshold fact is
 * shown.
 */
export function markRuleCheck(percent, firstAttempt, records, now, options = {}) {
  const rec = mainRecord(records);
  const notADecision = 'This only compares a number with the rule printed on the official page. It is not an eligibility decision.';
  if (typeof percent !== 'number' || !Number.isFinite(percent) || percent < 0 || percent > 100) return { result: 'invalid_input', notADecision };
  if (!['yes', 'no', 'unsure'].includes(firstAttempt)) return { result: 'invalid_input', notADecision };
  if (!rec?.rule || !evaluateFact(rec.facts?.[rec.rule.sourceFact], now, options).shown) return { result: 'rule_not_available', notADecision };
  const min = rec.rule.minPercent;
  if (percent < min) return { result: 'below_published_mark_rule', minPercent: min, notADecision };
  if (firstAttempt === 'no') return { result: 'not_first_attempt', minPercent: min, notADecision };
  if (firstAttempt === 'unsure') return { result: 'marks_meet_rule_first_attempt_unconfirmed', minPercent: min, notADecision };
  return { result: 'marks_meet_published_rule', minPercent: min, stillNeeds: 'The State fixes the percentage for the year and the MP Board list decides who is paid.', notADecision };
}

// ---------------------------------------------------------------- payout events

/**
 * The payout events the official media items announce, oldest first. Each is an announcement; none is shown as a completed payment.
 * `daysSinceEvent` is negative for an event still ahead.
 */
export function paymentTimeline(records, now, options = {}) {
  const today = istDay(now);
  const events = [];
  const withheld = [];
  for (const r of records.filter((x) => x.kind === 'payout_event')) {
    const { facts } = evaluateRecordFacts(r, now, options);
    if (!Object.keys(facts).length || !parseDay(r.eventDate)) { withheld.push({ id: r.id, reason: 'no_fact_shown_or_invalid_event_date' }); continue; }
    events.push({
      id: r.id,
      eventDate: r.eventDate,
      examYearStated: r.examYear ?? null,
      publishedOn: r.publishedOn,
      daysSinceEvent: dayDiff(r.eventDate, today),
      announcedNotConfirmed: true,
      sourceUrl: r.sourceUrl,
    });
  }
  events.sort((a, b) => a.eventDate.localeCompare(b.eventDate));
  const latest = events.length ? events[events.length - 1] : null;
  return {
    events,
    withheld,
    latestEvent: latest,
    latestIsOlderThanYear: latest ? latest.daysSinceEvent > 365 : null,
    note: 'Dates are the ones the announcements give. Payouts are announced well after the exam year (for the 2023-24 exam, a payout was announced for February 2025). No official source read gives a payment date for any later year.',
  };
}

// ---------------------------------------------------------------- journey

/**
 * The money path, built only from shown facts. The steps no source describes are returned as `notDescribed`, never filled in.
 */
export function moneyPath(records, now, options = {}) {
  const rec = mainRecord(records);
  const { facts } = rec ? evaluateRecordFacts(rec, now, options) : { facts: {} };
  const steps = [];
  const add = (field, text) => { if (facts[field]) steps.push({ n: steps.length + 1, text, field, sourceUrl: facts[field].sourceUrl, locator: facts[field].locator }); };
  add('howToApply', 'Appear in the MP Board Class 12 examination. The page lists this as the "where to apply" entry; it describes no separate student application.');
  add('threshold', 'Score 75 per cent or more in the first attempt.');
  add('timeline', 'Wait for the State to fix the eligibility percentage and the date after the Board declares results.');
  add('selectionList', 'The MP Board sends the eligibility list. Students on the list are paid; you do not submit a claim form according to this page.');
  add('amountAndMode', 'Rs 25,000 goes to the student\'s bank account in one click, as a grant to buy a laptop.');
  add('fee', 'Pay no fee. The page prints application fee as nil.');
  return {
    steps,
    publicApplicationUrl: null,
    onlineLinkPrintedButNotOffered: facts.onlineLinkPrinted ? 'www.educationportal.mp.gov.in (could not be opened on 2026-12-07)' : null,
    notDescribed: ['Online application form (none described)', 'Bank details needed and how to correct them', 'Marksheet correction route', 'Status check for an individual payment', 'Documents (none listed on the official page)'],
  };
}

/** The grievance route from shown facts. */
export function grievanceRoute(records, now, options = {}) {
  const rec = mainRecord(records);
  const main = rec ? evaluateRecordFacts(rec, now, options).facts : {};
  const helpRec = records.find((r) => r.id === 'mp-cm-helpline-grievance');
  const help = helpRec ? evaluateRecordFacts(helpRec, now, options).facts : {};
  const route = [];
  if (main.designatedOfficer) route.push({ level: 1, who: 'Commissioner, Public Instruction, Madhya Pradesh (designated officer on the scheme page)', sourceUrl: main.designatedOfficer.sourceUrl, locator: main.designatedOfficer.locator });
  if (help.helplineNumber) route.push({ level: 2, who: 'MP CM Helpline, 181', sourceUrl: help.helplineNumber.sourceUrl, locator: help.helplineNumber.locator });
  return {
    route,
    appealRoute: main.appeal ? 'The scheme page prints nil for appeal; no appeal route is described.' : 'not_available',
    notDescribed: ['A scheme-specific grievance officer or phone number', 'A deadline for complaints'],
  };
}

/** Claims from the issue text or non-official pages, to be confirmed. Never carries a verified value. */
export function claimsToConfirm() {
  return UNVERIFIED_CLAIMS.map((c) => ({ ...c, status: 'unverified', verified: false }));
}

// ---------------------------------------------------------------- guide

export function buildGuide(records = MP_LAPTOP_RECORDS, now = new Date(), options = {}) {
  return {
    asOf: istDay(now),
    status: schemeStatus(records, now, options),
    records: records.map((r) => ({
      id: r.id,
      name: r.name,
      kind: r.kind,
      benefitForm: r.benefitForm,
      reviewed: r.reviewStatus === 'approved',
      ...evaluateRecordFacts(r, now, options),
      notRead: r.notRead,
    })),
    eligibility: eligibilityConditions(records, now, options),
    payments: paymentTimeline(records, now, options),
    path: moneyPath(records, now, options),
    grievance: grievanceRoute(records, now, options),
    claimsToConfirm: claimsToConfirm(),
    safetyWarnings: SAFETY_WARNINGS,
    gaps: COVERAGE_GAPS,
    links: OFFICIAL_LINKS,
  };
}

/** Plain-text lines for printing. The status comes first so nothing reads as open by accident. */
export function printableGuide(records = MP_LAPTOP_RECORDS, now = new Date(), options = {}) {
  const g = buildGuide(records, now, options);
  const lines = [`Madhya Pradesh Class 12 laptop incentive, as of ${g.asOf} (Asia/Kolkata). ${g.status.text}`, SAFETY_WARNINGS[1]];
  for (const r of g.records) {
    lines.push(`- ${r.name}`);
    for (const f of Object.values(r.facts)) {
      lines.push(`    ${f.field}: ${f.value} [${f.sourceUrl}; ${f.locator}; published ${f.publishedOn ?? 'not printed'}; verified ${f.lastVerifiedOn}]`);
    }
    for (const x of r.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  for (const c of g.claimsToConfirm) lines.push(`- Unverified (${c.topic}): ${c.claim}`);
  return lines;
}

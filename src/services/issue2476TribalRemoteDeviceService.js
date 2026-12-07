/**
 * Digital device access for tribal and remote-area students: route and status engine (#2476).
 *
 * A pure, dependency-free layer over src/data/issue2476TribalRemoteDeviceData.js. Fact checks come from the #2535 engine, window
 * rules and day arithmetic from the #2346 engine, both by import.
 *
 * The question of #2476 is whether support is direct to the student or mediated by an institution. The engine keeps three routes apart:
 * - the Top Class computer grant: the student applies on the National Scholarship Portal, the institute verifies, money goes to the
 *   student's bank account and the student buys the device (its scheme period ended on 31 March 2026, so continuation is unconfirmed);
 * - school-held tablets and smart classrooms at Eklavya schools: the student does not apply and nothing is handed over;
 * - public learning options where there is no device or network: nothing to apply for.
 * It never shows a window as open without a dated official notice and an approved review, and the 2024-25 window it holds is shown
 * as a past window that predicts nothing. Nothing here stores or sends user data; the indicative screen takes four fixed choices.
 */

import { evaluateSupportFact } from './issue2535HandloomHandicraftSupportService.js';
import { evaluateApplicationWindow, WINDOW_STATUS, istDay, parseDay, MAX_VERIFICATION_AGE_DAYS } from './issue2346ResearchFellowshipService.js';
import {
  TRIBAL_DEVICE_RECORDS, SCREEN_CHOICES, ROUTE_MEANING, SAFETY_WARNINGS, COVERAGE_GAPS, OFFICIAL_LINKS,
} from '../data/issue2476TribalRemoteDeviceData.js';

export { WINDOW_STATUS, MAX_VERIFICATION_AGE_DAYS, istDay, SAFETY_WARNINGS, COVERAGE_GAPS, OFFICIAL_LINKS, SCREEN_CHOICES, ROUTE_MEANING };

export const MAX_QUOTE_WORDS = 25;
export const MAX_SOURCE_AGE_DAYS = 365;
const DAY_MS = 24 * 60 * 60 * 1000;
const dayDiff = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
const wordCount = (s) => String(s).trim().split(/\s+/).filter(Boolean).length;

/** The #2535 fact check plus the 25-word limit and a recorded quote basis. */
export function evaluateFact(fact, now, options = {}) {
  const base = evaluateSupportFact(fact, now, options);
  if (!base.shown) return base;
  if (wordCount(fact.quote) > MAX_QUOTE_WORDS) return { shown: false, state: 'unverified', notes: ['quote_over_25_words'] };
  if (fact.quoteBasis !== 'machine_checked_text') return { shown: false, state: 'unverified', notes: ['quote_basis_missing'] };
  return base;
}

const factView = (field, fact, ev) => ({
  field, value: fact.value, items: fact.items ?? null, sourceUrl: fact.sourceUrl, publishedOn: fact.publishedOn ?? null,
  dateBasis: fact.dateBasis ?? null, locator: fact.locator, quote: fact.quote, quoteBasis: fact.quoteBasis,
  lastVerifiedOn: fact.lastVerifiedOn, notes: ev.notes,
});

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

// ---------------------------------------------------------------- status

export const STATUS_TEXT = Object.freeze({
  period_ended_continuation_unconfirmed: 'The scheme period stated in the guideline has ended (31 March 2026) and no continuation order or 2026-27 guideline was read. Whether the computer grant continues is not confirmed. Check the National Scholarship Portal.',
  within_scheme_period: 'The guideline\'s stated scheme period has not ended. This does not say that applications are open.',
  infrastructure_not_individual_benefit: 'Equipment and smart classrooms installed in schools. Not a benefit a student applies for, and nothing is handed to a student.',
  source_old_status_unconfirmed: 'The sources are more than a year old. Not confirmed as current.',
  within_a_year: 'The source is less than a year old. There is still nothing to apply for.',
  source_undated_status_unconfirmed: 'The source prints no date, so it is not confirmed as current.',
  unverified: 'No fact could be verified. Nothing is shown as current.',
  stale: 'The facts were last checked too long ago to be shown as current. Re-check the official pages.',
});

/** How a record may be described on `now`. Never "open" or "current". */
export function recordStatus(record, now, options = {}) {
  const today = istDay(now);
  const evals = Object.values(record.facts || {}).map((f) => evaluateFact(f, now, options));
  let status;
  if (!evals.some((e) => e.shown)) status = evals.some((e) => e.state === 'stale') ? 'stale' : 'unverified';
  else if (evals.some((e) => e.state === 'stale')) status = 'stale';
  else if (record.schemePeriod) {
    const end = parseDay(record.schemePeriod.endsOn);
    if (!end) status = 'unverified';
    else status = end < today ? 'period_ended_continuation_unconfirmed' : 'within_scheme_period';
  } else if (record.kind === 'institution_infrastructure') status = 'infrastructure_not_individual_benefit';
  else if (!record.publishedOn) status = 'source_undated_status_unconfirmed';
  else if (!parseDay(record.publishedOn) || record.publishedOn > today) status = 'unverified';
  else status = dayDiff(record.publishedOn, today) > MAX_SOURCE_AGE_DAYS ? 'source_old_status_unconfirmed' : 'within_a_year';
  return { id: record.id, status, schemePeriodEndsOn: record.schemePeriod?.endsOn ?? null, showAsCurrent: false, showAsOpen: false, text: STATUS_TEXT[status] };
}

/** The window of a record: `not_announced` unless a dated official notice and an approved review exist. */
export function windowStatus(record, now, options = {}) {
  const w = evaluateApplicationWindow(record, now, options);
  return { status: w.status, showAsOpen: w.showAsOpen, reasons: w.reasons };
}

/**
 * The last window dates printed for an earlier year. It is always labelled a past window that does not predict the next one, and it
 * never makes the current cycle open. Needs the `lastPrintedWindow` fact to be verified.
 */
export function pastWindow(record, now, options = {}) {
  const w = record.application?.lastPrintedWindow;
  if (!w) return { available: false, reason: 'no_printed_window' };
  if (!evaluateFact(record.facts?.[w.factField], now, options).shown) return { available: false, reason: 'window_fact_not_verified' };
  const today = istDay(now);
  return {
    available: true,
    academicYear: w.academicYear,
    opensOn: w.opensOn,
    closesOn: w.closesOn,
    state: today > w.closesOn ? 'closed' : today < w.opensOn ? 'not_yet_in_that_year' : 'inside_dates_of_that_year',
    daysSinceClose: today > w.closesOn ? dayDiff(w.closesOn, today) : null,
    predictsNextWindow: false,
    showAsOpen: false,
    note: 'This is the window printed for an earlier academic year. It does not say when the next one opens; the portal advertises the dates each year.',
  };
}

// ---------------------------------------------------------------- routes

/** The three routes side by side: who applies, who holds the equipment, what form the help takes, and its status. */
export function compareRoutes(records, now, options = {}) {
  return records.map((r) => ({
    id: r.id,
    name: r.name,
    routeKind: r.routeKind,
    routeMeaning: ROUTE_MEANING[r.routeKind] ?? null,
    studentApplies: r.routeKind === 'direct_application_institution_verified',
    institutionMediated: r.routeKind === 'direct_application_institution_verified' || r.routeKind === 'institution_held_no_student_application',
    benefitForm: r.benefitForm,
    administeringBody: r.administeringBody,
    status: recordStatus(r, now, options),
    window: windowStatus(r, now, options),
    pastWindow: pastWindow(r, now, options),
  }));
}

/** The institute-list size in the guideline and in the Annual Report, shown together because they disagree. */
export function institutionListConflict(records, now, options = {}) {
  const r = records.find((x) => x.id === 'mota-st-top-class-computer-grant');
  const a = r?.facts?.institutions;
  const b = r?.facts?.institutionsAnnualReport;
  if (!evaluateFact(a, now, options).shown || !evaluateFact(b, now, options).shown) return null;
  return {
    guideline: { count: 252, source: a.sourceUrl, locator: a.locator },
    annualReport: { count: 265, source: b.sourceUrl, locator: b.locator },
    advice: 'The two official sources give different numbers. Check the current notified list on the Ministry or National Scholarship Portal pages before relying on either.',
  };
}

// ---------------------------------------------------------------- indicative screen

/**
 * An indicative, non-binding screen of the Top Class computer grant. It accepts four fixed choices and nothing else (free text and
 * identity numbers are rejected). The result is `may_be_relevant`, `not_matching`, `unsure`, `scheme_period_ended_unconfirmed` or
 * `unverified`; it is never "eligible". Each reason names its source fact. Answers stay in the caller's memory.
 */
export function screenComputerGrant(records, answers, now, options = {}) {
  const keys = Object.keys(SCREEN_CHOICES);
  const extra = Object.keys(answers || {}).filter((k) => !keys.includes(k));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  for (const k of keys) {
    if (!SCREEN_CHOICES[k].includes(answers?.[k])) throw new Error(`${k} must be one of: ${SCREEN_CHOICES[k].join(', ')}`);
  }
  const rec = records.find((x) => x.id === 'mota-st-top-class-computer-grant');
  const need = ['incomeLimit', 'institutions', 'onceOnly', 'eligibility'];
  const shown = (f) => evaluateFact(rec?.facts?.[f], now, options).shown;
  if (!need.every(shown)) return { relevance: 'unverified', reasons: [], notADecision: 'The facts behind this screen could not be verified.' };
  const status = recordStatus(rec, now, options);
  const reasons = [];
  let relevance = 'may_be_relevant';
  const fail = (field, text) => { relevance = 'not_matching'; reasons.push({ text, field, source: rec.facts[field].sourceUrl, locator: rec.facts[field].locator }); };
  if (answers.notifiedInstitute === 'no') fail('institutions', 'Only students admitted to a notified institute qualify.');
  if (answers.incomeBand === 'above_6_lakh') fail('incomeLimit', 'Family income above Rs 6.0 lakh a year is above the stated limit.');
  if (answers.alreadyHadComputerGrant === 'yes') fail('onceOnly', 'The computer grant is given once during the course tenure.');
  if (answers.otherScholarshipSameStudy === 'yes') fail('eligibility', 'A student cannot claim another Centre or State scholarship for the same study while on this scholarship.');
  if (relevance === 'may_be_relevant' && Object.values(answers).includes('unsure')) relevance = 'unsure';
  if (relevance !== 'not_matching' && status.status === 'period_ended_continuation_unconfirmed') {
    reasons.push({ text: 'The scheme period in the guideline ended on 31 March 2026 and no continuation was read.', field: 'schemePeriod', source: rec.facts.computerAmount.sourceUrl, locator: 'Guideline cover' });
    if (relevance === 'may_be_relevant') relevance = 'scheme_period_ended_unconfirmed';
  }
  return { relevance, reasons, status, notADecision: 'Indicative only. This is not an eligibility decision or an approval; the institute and the Ministry verify on the portal.' };
}

// ---------------------------------------------------------------- remote-area options

/** The non-device options the Ministry of Education names, and what the sources say about State tablets. Nothing to apply for. */
export function remoteAreaOptions(records, now, options = {}) {
  const rec = records.find((x) => x.id === 'moe-remote-area-learning-without-device');
  const pick = (f) => (evaluateFact(rec?.facts?.[f], now, options).shown ? rec.facts[f] : null);
  const rows = ['noDeviceOptions', 'stateTablets', 'teacherTabs', 'pmEVidyaReach'].map((f) => {
    const fact = pick(f);
    return fact ? { field: f, text: fact.value, source: fact.sourceUrl, publishedOn: fact.publishedOn } : { field: f, text: null, state: 'withheld' };
  });
  return { rows, status: rec ? recordStatus(rec, now, options) : null, applyUrl: null, note: 'Public learning services from 2022 and 2023 sources; nothing is applied for and none is confirmed as current.' };
}

// ---------------------------------------------------------------- whole guide

export function buildGuide(records = TRIBAL_DEVICE_RECORDS, now = new Date(), options = {}) {
  return {
    asOf: istDay(now),
    records: records.map((r) => ({
      id: r.id,
      name: r.name,
      kind: r.kind,
      routeKind: r.routeKind,
      reviewed: r.reviewStatus === 'approved',
      status: recordStatus(r, now, options),
      window: windowStatus(r, now, options),
      pastWindow: pastWindow(r, now, options),
      ...evaluateRecordFacts(r, now, options),
      notRead: r.notRead,
    })),
    routes: compareRoutes(records, now, options),
    institutionLists: institutionListConflict(records, now, options),
    remoteAreaOptions: remoteAreaOptions(records, now, options),
    safetyWarnings: SAFETY_WARNINGS,
    gaps: COVERAGE_GAPS,
    links: OFFICIAL_LINKS,
  };
}

export function printableGuide(records = TRIBAL_DEVICE_RECORDS, now = new Date(), options = {}) {
  const g = buildGuide(records, now, options);
  const lines = [`Digital device access for tribal and remote-area students, as of ${g.asOf} (Asia/Kolkata). ${SAFETY_WARNINGS[1]}`];
  for (const r of g.records) {
    lines.push(`- ${r.name}: ${r.status.text} Application window: ${r.window.status}.`);
    for (const f of Object.values(r.facts)) {
      lines.push(`    ${f.field}: ${f.value} [${f.sourceUrl}; ${f.locator}; published ${f.publishedOn ?? 'not printed'}; verified ${f.lastVerifiedOn}]`);
    }
    for (const x of r.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  return lines;
}

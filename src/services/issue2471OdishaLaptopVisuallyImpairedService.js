/**
 * Odisha free laptop for visually impaired higher-education students: guide engine (#2471).
 *
 * A pure, dependency-free layer over src/data/issue2471OdishaLaptopVisuallyImpairedData.js and the #2477 record
 * `odisha-ssepd-free-laptop-visually-impaired`, which is read by import and never copied. Fact checks come from the #2535 engine,
 * window rules and day arithmetic from the #2346 engine.
 *
 * What this file adds:
 * - a currency check: a guideline whose own date is older than a year is `source_old_status_unconfirmed`, never "current";
 * - the Collector's yearly forwarding date (31 July) computed on its own, and labelled as the Collector's date, not the student's;
 * - the verification checklist the issue asks for (UDID, residency, courses, income, age, merit, earlier laptop, institution route),
 *   with every item either answered by a verified fact or stated as not stated in the sources;
 * - the who-does-what chain (student, Principal, Collector, Director SSEPD) built only from verified facts;
 * - the two forwarding dates in the file (31 July and 30 September), shown together instead of picking one silently.
 *
 * Nothing here stores or sends user data and no function accepts an identity number, a bank detail or a document.
 */

import { evaluateSupportFact } from './issue2535HandloomHandicraftSupportService.js';
import { evaluateApplicationWindow, WINDOW_STATUS, istDay, parseDay, MAX_VERIFICATION_AGE_DAYS } from './issue2346ResearchFellowshipService.js';
import { DEVICE_BENEFIT_RECORDS } from '../data/issue2477DisabilityDeviceData.js';
import {
  ODISHA_LAPTOP_RECORDS, VERIFICATION_ITEMS, CORE_RECORD_ID, SAFETY_WARNINGS, COVERAGE_GAPS, OFFICIAL_LINKS,
} from '../data/issue2471OdishaLaptopVisuallyImpairedData.js';

export { WINDOW_STATUS, MAX_VERIFICATION_AGE_DAYS, istDay, SAFETY_WARNINGS, COVERAGE_GAPS, OFFICIAL_LINKS };

export const MAX_QUOTE_WORDS = 25;
/** A guideline older than this cannot make a scheme "current": the engine does not know what changed since. */
export const MAX_SOURCE_AGE_DAYS = 365;
const DAY_MS = 24 * 60 * 60 * 1000;
const dayDiff = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
const wordCount = (s) => String(s).trim().split(/\s+/).filter(Boolean).length;

/** The #2535 fact check plus the 25-word limit and a recorded quote basis (machine-checked text or a scanned page read by eye). */
export function evaluateFact(fact, now, options = {}) {
  const base = evaluateSupportFact(fact, now, options);
  if (!base.shown) return base;
  if (wordCount(fact.quote) > MAX_QUOTE_WORDS) return { shown: false, state: 'unverified', notes: ['quote_over_25_words'] };
  if (fact.quoteBasis !== 'machine_checked_text' && fact.quoteBasis !== 'visual_read_scanned_pdf') {
    return { shown: false, state: 'unverified', notes: ['quote_basis_missing'] };
  }
  return base;
}

const factView = (field, fact, ev) => ({
  field, value: fact.value, items: fact.items ?? null, sourceUrl: fact.sourceUrl, publishedOn: fact.publishedOn ?? null,
  dateBasis: fact.dateBasis ?? null, locator: fact.locator, quote: fact.quote, quoteBasis: fact.quoteBasis ?? null,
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

// ---------------------------------------------------------------- currency

export const CURRENCY_TEXT = Object.freeze({
  source_old_status_unconfirmed: 'The newest dated source read is more than a year old. Whether laptops are still being distributed is not confirmed. Ask the District Collector\'s office or the SSEPD Department.',
  source_undated_status_unconfirmed: 'The source prints no date, so it is not confirmed as current.',
  within_a_year: 'A dated source read is less than a year old. This still does not say that applications are open.',
  unverified: 'No fact could be verified. Nothing is shown as current.',
  stale: 'The facts were last checked too long ago to be shown as current. Re-check the official page.',
});

/** How current the guideline may be called on `now`. Never says that applications are open. */
export function guidelineCurrency(record, now, options = {}) {
  const today = istDay(now);
  const evals = Object.values(record.facts || {}).map((f) => evaluateFact(f, now, options));
  let status;
  const reasons = [];
  if (!evals.some((e) => e.shown)) status = evals.some((e) => e.state === 'stale') ? 'stale' : 'unverified';
  else if (evals.some((e) => e.state === 'stale')) status = 'stale';
  else if (record.publishedOn == null) status = 'source_undated_status_unconfirmed';
  else if (!parseDay(record.publishedOn) || record.publishedOn > today) { status = 'unverified'; reasons.push('invalid_or_future_source_date'); }
  else if (dayDiff(record.publishedOn, today) > MAX_SOURCE_AGE_DAYS) status = 'source_old_status_unconfirmed';
  else status = 'within_a_year';
  return {
    id: record.id,
    status,
    sourceDate: record.publishedOn ?? null,
    ageInDays: record.publishedOn && parseDay(record.publishedOn) ? dayDiff(record.publishedOn, today) : null,
    showAsCurrent: false,
    reasons,
    text: CURRENCY_TEXT[status],
  };
}

/** The application window of a record: always `not_announced` unless a dated official notice and an approved review exist. */
export function windowStatus(record, now, options = {}) {
  const w = evaluateApplicationWindow(record, now, options);
  return { status: w.status, showAsOpen: w.showAsOpen, reasons: w.reasons };
}

// ---------------------------------------------------------------- collector date

/**
 * The next 31 July on or after `now` (India Standard Time). The guideline says the Collector sends proposals to the Director
 * by this day each year. It is not an application deadline for the student; the student's own date is not printed.
 */
export function collectorForwardingDate(now) {
  const today = istDay(now);
  const year = Number(today.slice(0, 4));
  const thisYear = `${year}-07-31`;
  const date = today <= thisYear ? thisYear : `${year + 1}-07-31`;
  return {
    date,
    daysAway: dayDiff(today, date),
    audience: 'collector',
    isStudentDeadline: false,
    note: 'This is the date the Collector forwards proposals to the Director, SSEPD, as printed in the revised text. Apply to the Collector well before it; the Collector\'s office sets the date for students.',
  };
}

// ---------------------------------------------------------------- verification checklist

/** The #2477 facts name the printed-date explanation `publishedNote`; the shared fact check calls it `dateBasis`. Mapped, not copied. */
const withDateBasis = (fact) => (fact && fact.dateBasis == null && fact.publishedNote ? { ...fact, dateBasis: fact.publishedNote } : fact);

const coreRecord = (records = DEVICE_BENEFIT_RECORDS) => {
  const r = records.find((x) => x.id === CORE_RECORD_ID);
  if (!r) return null;
  return { ...r, facts: Object.fromEntries(Object.entries(r.facts).map(([k, f]) => [k, withDateBasis(f)])) };
};

/**
 * The attributes the issue asks to verify, each answered by a verified fact (from this file or the #2477 record) or marked as not
 * stated in the sources. An item whose fact is withheld is reported as `unverified`, not as stated.
 */
export function verificationChecklist(ownRecords, now, options = {}, coreRecords = DEVICE_BENEFIT_RECORDS) {
  const own = ownRecords.find((r) => r.kind === 'guideline');
  const core = coreRecord(coreRecords);
  return VERIFICATION_ITEMS.map((item) => {
    const a = item.answer;
    if (a.not_stated) return { id: item.id, label: item.label, status: 'not_stated', text: a.not_stated, source: null };
    const record = a.own ? own : core;
    const field = a.own ?? a.core;
    const fact = record?.facts?.[field];
    const ev = a.own ? evaluateFact(fact, now, options) : evaluateSupportFact(fact, now, options);
    if (!ev.shown) return { id: item.id, label: item.label, status: 'unverified', text: 'No verified fact could be shown.', source: null };
    return { id: item.id, label: item.label, status: 'stated', text: fact.value, source: { url: fact.sourceUrl, locator: fact.locator, lastVerifiedOn: fact.lastVerifiedOn } };
  });
}

// ---------------------------------------------------------------- journey

/**
 * Who does what, in order, from verified facts only. A step whose fact is withheld is dropped. Steps no source describes are
 * returned as `notDescribed`. The student is never told to pay, register on a website or upload a document.
 */
export function applicationJourney(ownRecords, now, options = {}, coreRecords = DEVICE_BENEFIT_RECORDS) {
  const own = ownRecords.find((r) => r.kind === 'guideline');
  const core = coreRecord(coreRecords);
  const pick = (rec, field, own_) => {
    const fact = rec?.facts?.[field];
    const ev = own_ ? evaluateFact(fact, now, options) : evaluateSupportFact(fact, now, options);
    return ev.shown ? fact : null;
  };
  const defs = [
    { actor: 'student', fact: pick(core, 'eligibility'), text: 'Check you live in Odisha, have a disability certificate of 40% or more and study a listed course after +2.' },
    { actor: 'student', fact: pick(own, 'certificateNotUdid', true), text: 'Keep your disability certificate ready. The guideline does not name a UDID card; ask the Collector\'s office whether it is accepted.' },
    { actor: 'student', fact: pick(core, 'howToApply'), text: 'Ask the District Collector\'s office for the prescribed form and the date by which to apply, then apply to the Collector.' },
    { actor: 'principal', fact: pick(core, 'documents'), text: 'Get the recommendation of your Principal or Head of Institution, and attach a copy of the disability certificate.' },
    { actor: 'collector', fact: pick(own, 'forwardingDate', true), text: 'The Collector recommends proposals and sends them to the Director, SSEPD by 31 July each year (a 30 September version is also in the file; confirm the date).' },
    { actor: 'director_ssepd', fact: pick(own, 'procurement', true), text: 'After scrutiny the Director, SSEPD buys the laptops, with JAWS software installed.' },
    { actor: 'director_ssepd', fact: pick(own, 'distribution', true), text: 'Laptops are given on proper identification at official camps. Ask the Collector\'s office where and when.' },
  ];
  const steps = defs.filter((d) => d.fact).map((d, i) => ({ n: i + 1, actor: d.actor, text: d.text, source: d.fact.sourceUrl, locator: d.fact.locator }));
  return {
    steps,
    routeKind: 'institution_and_collector_mediated',
    applyUrl: null,
    selfRegistration: 'none_found',
    notDescribed: ['the prescribed application format', 'the date by which a student must apply', 'status tracking', 'grievance or appeal route', 'what happens if applications exceed laptops'],
    offlineAssistance: 'The route is offline: through your institution and the District Collector\'s office. No online registration or CSC route is described.',
  };
}

// ---------------------------------------------------------------- the two forwarding dates

/** Both forwarding dates in the file, side by side, so a person sees the conflict instead of one date presented as certain. */
export function forwardingDateConflict(ownRecords, now, options = {}) {
  const own = ownRecords.find((r) => r.kind === 'guideline');
  const a = own?.facts?.forwardingDate;
  const b = own?.facts?.olderForwardingDate;
  if (!evaluateFact(a, now, options).shown || !evaluateFact(b, now, options).shown) return null;
  return {
    revisedText: { date: '31 July', source: a.sourceUrl, locator: a.locator, quoteBasis: a.quoteBasis },
    otherCopy: { date: '30 September', source: b.sourceUrl, locator: b.locator, quoteBasis: b.quoteBasis },
    inference: 'The revised (31 July) copy is taken as current because the cover letter says revised guidelines are enclosed. This is an inference; confirm with the Collector\'s office.',
  };
}

// ---------------------------------------------------------------- whole guide

export function buildGuide(records = ODISHA_LAPTOP_RECORDS, now = new Date(), options = {}) {
  return {
    asOf: istDay(now),
    records: records.map((r) => ({
      id: r.id,
      name: r.name,
      kind: r.kind,
      benefitForm: r.benefitForm,
      reviewed: r.reviewStatus === 'approved',
      currency: guidelineCurrency(r, now, options),
      window: windowStatus(r, now, options),
      ...evaluateRecordFacts(r, now, options),
      notRead: r.notRead,
    })),
    verification: verificationChecklist(records, now, options),
    journey: applicationJourney(records, now, options),
    collectorDate: collectorForwardingDate(now),
    forwardingDates: forwardingDateConflict(records, now, options),
    safetyWarnings: SAFETY_WARNINGS,
    gaps: COVERAGE_GAPS,
    links: OFFICIAL_LINKS,
  };
}

export function printableGuide(records = ODISHA_LAPTOP_RECORDS, now = new Date(), options = {}) {
  const g = buildGuide(records, now, options);
  const lines = [`Odisha free laptop for visually impaired students, as of ${g.asOf} (Asia/Kolkata). ${SAFETY_WARNINGS[1]}`];
  for (const r of g.records) {
    lines.push(`- ${r.name}: ${r.currency.text} Application window: ${r.window.status}.`);
    for (const f of Object.values(r.facts)) {
      lines.push(`    ${f.field}: ${f.value} [${f.sourceUrl}; ${f.locator}; published ${f.publishedOn ?? 'not printed'}; verified ${f.lastVerifiedOn}]`);
    }
    for (const x of r.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  return lines;
}

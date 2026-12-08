/**
 * Goa Laptop-e Scheme (Class XI) guide engine (#2450).
 *
 * A pure, dependency-free layer over src/data/issue2450GoaLaptopEData.js. Fact checks (official https source, locator, quote,
 * dates, freshness) come from the #2535 engine and the application-window rules from the #2346 engine, both reused by import.
 *
 * What it decides:
 * - the Laptop-e status. While no official Laptop-e document backs a record, the status is `no_official_source`: not open, not
 *   closed, not upcoming. A window can only be `open` through the #2346 rules (dated official notice, approved review, fresh check);
 * - which of five similar-sounding Goa laptop programmes a citizen is looking at, from a fixed list, so the SC/ST Class X
 *   rules are never applied to Class XI;
 * - whether a past date belongs to a window that has already closed (a 2023 Class X date is never read as a Laptop-e window);
 * - the plain "what to do" route, built only from verified facts, with every step no source describes returned as a gap.
 *
 * Nothing here stores or sends user data and no function accepts an identity number, a bank detail or a document.
 */

import { evaluateSupportFact } from './issue2535HandloomHandicraftSupportService.js';
import { evaluateApplicationWindow, WINDOW_STATUS, istDay, parseDay, MAX_VERIFICATION_AGE_DAYS } from './issue2346ResearchFellowshipService.js';
import {
  GOA_LAPTOP_E_RECORDS, UNVERIFIED_CLAIMS, SCHEME_BOUNDARIES, SAFETY_WARNINGS, COVERAGE_GAPS, OFFICIAL_LINKS,
} from '../data/issue2450GoaLaptopEData.js';

export { WINDOW_STATUS, MAX_VERIFICATION_AGE_DAYS, istDay, SAFETY_WARNINGS, COVERAGE_GAPS, OFFICIAL_LINKS, UNVERIFIED_CLAIMS, SCHEME_BOUNDARIES };

export const MAX_QUOTE_WORDS = 25;
const wordCount = (s) => String(s).trim().split(/\s+/).filter(Boolean).length;

/** The #2535 fact check plus the 25-word quote limit and a required machine-checked quote basis. */
export function evaluateFact(fact, now, options = {}) {
  const base = evaluateSupportFact(fact, now, options);
  if (!base.shown) return base;
  if (wordCount(fact.quote) > MAX_QUOTE_WORDS) return { shown: false, state: 'unverified', notes: ['quote_over_25_words'] };
  if (fact.quoteBasis !== 'machine_checked_text') return { shown: false, state: 'unverified', notes: ['quote_basis_missing'] };
  return base;
}

const factView = (field, fact, ev) => ({
  field, value: fact.value, sourceUrl: fact.sourceUrl, publishedOn: fact.publishedOn ?? null, dateBasis: fact.dateBasis ?? null,
  locator: fact.locator, quote: fact.quote, quoteBasis: fact.quoteBasis, lastVerifiedOn: fact.lastVerifiedOn, notes: ev.notes,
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

// ---------------------------------------------------------------- Laptop-e status

export const LAPTOP_E_STATUS_TEXT = Object.freeze({
  no_official_source: 'No official Goa document describing a Class XI Laptop-e scheme was found. Nothing about it is shown as open, upcoming or current. Ask the school head or the Directorate of Education for the written guideline.',
  open: 'A dated official notice and an approved review say the window is open.',
  upcoming: 'A dated official notice and an approved review say the window has not yet opened.',
  closed: 'The closing day printed in the official notice has passed.',
  not_announced: 'An official Laptop-e source exists but prints no dates. Not shown as open.',
  unverified: 'The window could not be verified. Not shown as open.',
  stale: 'The window was last verified too long ago. Not shown as open.',
  invalid: 'The record is not valid enough to say anything about the window. Not shown as open.',
});

/**
 * The Laptop-e status on `now`. Only a record of kind `laptop_e_official` can give a window state; it goes through the #2346 rules.
 * With no such record, or with a record that has no shown fact, the answer is `no_official_source` and `showAsOpen` is false.
 */
export function laptopEStatus(records, now, options = {}) {
  const official = records.filter((r) => r.kind === 'laptop_e_official');
  const base = { showAsOpen: false, applyUrl: null, academicYear: null, asOf: istDay(now) };
  if (!official.length) return { ...base, status: 'no_official_source', reasons: ['no_official_laptop_e_record'], text: LAPTOP_E_STATUS_TEXT.no_official_source };
  const rec = official[0];
  const { facts } = evaluateRecordFacts(rec, now, options);
  if (!Object.keys(facts).length) return { ...base, status: 'no_official_source', reasons: ['no_fact_could_be_shown'], text: LAPTOP_E_STATUS_TEXT.no_official_source };
  const w = evaluateApplicationWindow(rec, now, options);
  return {
    ...base,
    status: w.status,
    showAsOpen: w.showAsOpen,
    reasons: w.reasons,
    academicYear: rec.academicYear ?? null,
    applyUrl: w.showAsOpen ? (rec.application?.applyUrl ?? null) : null,
    text: LAPTOP_E_STATUS_TEXT[w.status] ?? LAPTOP_E_STATUS_TEXT.unverified,
  };
}

// ---------------------------------------------------------------- scheme boundary

/**
 * Which programme the citizen means. `choiceId` must be one of SCHEME_BOUNDARIES. Returns the programme, whether it is Laptop-e,
 * the shown facts of its records and the rule that the SC/ST Class X conditions must not be applied to Class XI.
 */
export function schemeBoundary(choiceId, records, now, options = {}) {
  const choice = SCHEME_BOUNDARIES.find((c) => c.id === choiceId);
  if (!choice) return { found: false, reason: 'unknown_choice', choices: SCHEME_BOUNDARIES.map((c) => ({ id: c.id, label: c.label })) };
  const byId = Object.fromEntries(records.map((r) => [r.id, r]));
  const shown = [];
  const withheld = [];
  for (const id of choice.recordIds) {
    const r = byId[id];
    if (!r) { withheld.push({ recordId: id, state: 'missing' }); continue; }
    const ev = evaluateRecordFacts(r, now, options);
    shown.push(...Object.values(ev.facts).map((f) => ({ recordId: id, ...f })));
    withheld.push(...ev.withheld.map((w) => ({ recordId: id, ...w })));
  }
  return {
    found: true,
    id: choice.id,
    label: choice.label,
    isLaptopE: choice.isLaptopE,
    facts: shown,
    withheld,
    doNotReuse: choice.isLaptopE
      ? 'Class XI Laptop-e: use only what an official Directorate document says. The SC/ST Class X conditions do not apply.'
      : 'This is not the Class XI Laptop-e scheme. Do not apply its eligibility, documents or dates to Laptop-e.',
  };
}

// ---------------------------------------------------------------- dates that have passed

/**
 * A closing date printed for a different scheme is history, never a Laptop-e window. Returns the record's printed closing day,
 * whether it has passed on `now`, and a reminder that it is not Laptop-e. Needs the last-date fact to be shown.
 */
export function pastWindowNote(record, now, options = {}) {
  if (!record?.lastDateIso) return { id: record?.id ?? null, hasDate: false };
  const { facts } = evaluateRecordFacts(record, now, options);
  if (!facts.lastDate) return { id: record.id, hasDate: false, reason: 'fact_not_shown' };
  const day = parseDay(record.lastDateIso);
  if (!day) return { id: record.id, hasDate: false, reason: 'invalid_date' };
  const today = istDay(now);
  return {
    id: record.id,
    hasDate: true,
    closingDay: record.lastDateIso,
    hasPassed: record.lastDateIso < today,
    forLaptopE: false,
    text: record.lastDateIso < today
      ? `The closing date ${record.lastDateIso} belongs to the SC/ST Class X scheme and has passed. It says nothing about Laptop-e.`
      : `The closing date ${record.lastDateIso} belongs to the SC/ST Class X scheme, not to Laptop-e. Check the official page for its current status.`,
  };
}

// ---------------------------------------------------------------- route

/**
 * What a citizen can do. Steps are built only from shown facts. Steps no source describes are returned as `notDescribed`.
 */
export function enquiryRoute(records, now, options = {}) {
  const byId = Object.fromEntries(records.map((r) => [r.id, r]));
  const charter = byId['goa-directorate-education-charter-2025'];
  const { facts } = charter ? evaluateRecordFacts(charter, now, options) : { facts: {} };
  const steps = [
    { n: 1, text: 'Check which scheme you mean. The SC/ST laptop scheme is for Class X; Laptop-e is described for Class XI by unofficial pages only.' },
    { n: 2, text: 'Ask your school office whether the Directorate of Education has sent a notice about a Class XI laptop scheme this year.' },
  ];
  if (facts.officeEmail) {
    steps.push({ n: 3, text: `Write to the Directorate of Education at ${facts.officeEmail.quote} and ask for the written guideline, the eligibility, the documents and the dates.`, sourceUrl: facts.officeEmail.sourceUrl, locator: facts.officeEmail.locator });
  }
  steps.push({ n: steps.length + 1, text: 'Apply only if an official notice names the route. Pay no fee and share no OTP, Aadhaar number or bank detail with anyone.' });
  return {
    steps,
    publicApplicationUrl: null,
    notDescribed: ['Online application link', 'Application window', 'Selection and verification process', 'Status tracking', 'Grievance route specific to Laptop-e', 'Document list'],
  };
}

/** Claims from non-official pages, to be confirmed. Never carries a value that looks verified. */
export function claimsToConfirm() {
  return UNVERIFIED_CLAIMS.map((c) => ({ ...c, status: 'unverified', verified: false }));
}

// ---------------------------------------------------------------- guide

export function buildGuide(records = GOA_LAPTOP_E_RECORDS, now = new Date(), options = {}) {
  const window2023 = records.find((r) => r.kind === 'historical_window');
  return {
    asOf: istDay(now),
    laptopE: laptopEStatus(records, now, options),
    records: records.map((r) => ({
      id: r.id,
      name: r.name,
      kind: r.kind,
      benefitForm: r.benefitForm,
      reviewed: r.reviewStatus === 'approved',
      ...evaluateRecordFacts(r, now, options),
      searchNotes: r.searchNotes ?? [],
      notRead: r.notRead,
    })),
    boundaries: SCHEME_BOUNDARIES.map((c) => schemeBoundary(c.id, records, now, options)),
    pastWindow: window2023 ? pastWindowNote(window2023, now, options) : null,
    route: enquiryRoute(records, now, options),
    claimsToConfirm: claimsToConfirm(),
    safetyWarnings: SAFETY_WARNINGS,
    gaps: COVERAGE_GAPS,
    links: OFFICIAL_LINKS,
  };
}

/** Plain-text lines for printing. The Laptop-e status comes first so nothing reads as open by accident. */
export function printableGuide(records = GOA_LAPTOP_E_RECORDS, now = new Date(), options = {}) {
  const g = buildGuide(records, now, options);
  const lines = [`Goa Laptop-e Scheme (Class XI), as of ${g.asOf} (Asia/Kolkata). ${g.laptopE.text}`, SAFETY_WARNINGS[1]];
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

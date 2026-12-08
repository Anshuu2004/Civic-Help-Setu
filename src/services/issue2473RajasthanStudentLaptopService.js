/**
 * Rajasthan student laptop benefit: status and route engine (#2473).
 *
 * A pure, dependency-free layer over src/data/issue2473RajasthanStudentLaptopData.js. Fact checks come from the #2535 engine, window
 * rules and day arithmetic from the #2346 engine, and the "free laptop for everyone" scam warning from the #2439 directory (all by
 * import).
 *
 * The question of #2473 is "is it active, for which classes, with what cut-off, and how do I get it?". The engine answers each part
 * only from verified official facts, and keeps two things apart that are easily mixed up:
 * - the Rajeev Gandhi Digital Yojna laptop distribution (class 8 toppers; portal entry last modified March 2024), whose current
 *   status is `source_old_status_unconfirmed`; and
 * - the 2026-27 Budget e-voucher (up to Rs 20,000, classes 8, 10, 12), which is `announced_not_operational` because no order,
 *   guideline, portal or date has been published in the sources read.
 * Neither is ever shown as open, running or current. Nothing here stores or sends user data.
 */

import { evaluateSupportFact } from './issue2535HandloomHandicraftSupportService.js';
import { evaluateApplicationWindow, WINDOW_STATUS, istDay, parseDay, MAX_VERIFICATION_AGE_DAYS } from './issue2346ResearchFellowshipService.js';
import { evaluateRecord as evaluateDirectoryRecord } from './issue2439AssetBenefitService.js';
import { ASSET_BENEFIT_RECORDS } from '../data/issue2439AssetBenefitData.js';
import {
  RAJASTHAN_LAPTOP_RECORDS, CLAIMS, COMPARISON, SAFETY_WARNINGS, COVERAGE_GAPS, OFFICIAL_LINKS, UNVERIFIED_CLAIMS,
} from '../data/issue2473RajasthanStudentLaptopData.js';

export { WINDOW_STATUS, MAX_VERIFICATION_AGE_DAYS, istDay, SAFETY_WARNINGS, COVERAGE_GAPS, OFFICIAL_LINKS, UNVERIFIED_CLAIMS };

export const MAX_QUOTE_WORDS = 25;
/** A source older than this cannot make a scheme "current": the engine does not know what changed since. */
export const MAX_SOURCE_AGE_DAYS = 365;
const QUOTE_BASES = Object.freeze(['machine_checked_text', 'machine_checked_latin_token']);
const DAY_MS = 24 * 60 * 60 * 1000;
const dayDiff = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
const wordCount = (s) => String(s).trim().split(/\s+/).filter(Boolean).length;

/** The #2535 fact check plus the 25-word limit and a recorded quote basis. */
export function evaluateFact(fact, now, options = {}) {
  const base = evaluateSupportFact(fact, now, options);
  if (!base.shown) return base;
  if (wordCount(fact.quote) > MAX_QUOTE_WORDS) return { shown: false, state: 'unverified', notes: ['quote_over_25_words'] };
  if (!QUOTE_BASES.includes(fact.quoteBasis)) return { shown: false, state: 'unverified', notes: ['quote_basis_missing'] };
  return base;
}

const factView = (field, fact, ev) => ({
  field, value: fact.value, sourceUrl: fact.sourceUrl, publishedOn: fact.publishedOn ?? null, dateBasis: fact.dateBasis ?? null,
  locator: fact.locator, quote: fact.quote, quoteBasis: fact.quoteBasis, lastVerifiedOn: fact.lastVerifiedOn, notes: ev.notes,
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
  source_old_status_unconfirmed: 'The scheme is listed on the state scheme portal, but that entry was last modified more than a year ago and no current order was found. Whether laptops are still distributed is not confirmed. Ask the school or the Secondary Education Department.',
  announced_not_operational: 'Announced in the 2026-27 Budget as future help. No order, guideline, portal, cut-off or date has been published in the sources read, so nothing can be applied for and it is not running.',
  announced_old_no_order_found: 'Announced in a budget more than a year ago and no order or guideline was found since. Not running as far as the sources read show.',
  listed_within_a_year: 'The scheme-portal entry was modified less than a year ago. That still does not say that applications are open or that laptops are being distributed now.',
  source_undated_status_unconfirmed: 'The source prints no date, so it is not confirmed as current.',
  unverified: 'No fact could be verified. Nothing is shown as current.',
  stale: 'The facts were last checked too long ago to be shown as current. Re-check the official pages.',
});

/** How a record may be described on `now`. Never "open", "running" or "current". */
export function recordStatus(record, now, options = {}) {
  const today = istDay(now);
  const evals = Object.values(record.facts || {}).map((f) => evaluateFact(f, now, options));
  let status;
  if (!evals.some((e) => e.shown)) status = evals.some((e) => e.state === 'stale') ? 'stale' : 'unverified';
  else if (evals.some((e) => e.state === 'stale')) status = 'stale';
  else if (!record.statusKnownOn) status = 'source_undated_status_unconfirmed';
  else if (!parseDay(record.statusKnownOn) || record.statusKnownOn > today) status = 'unverified';
  else if (record.kind === 'announced_not_operational') status = dayDiff(record.statusKnownOn, today) > MAX_SOURCE_AGE_DAYS ? 'announced_old_no_order_found' : 'announced_not_operational';
  else status = dayDiff(record.statusKnownOn, today) > MAX_SOURCE_AGE_DAYS ? 'source_old_status_unconfirmed' : 'listed_within_a_year';
  return { id: record.id, status, statusKnownOn: record.statusKnownOn ?? null, ageInDays: record.statusKnownOn && parseDay(record.statusKnownOn) ? dayDiff(record.statusKnownOn, today) : null, showAsRunning: false, showAsOpen: false, text: STATUS_TEXT[status] };
}

/** The application window of a record: `not_announced` unless a dated official notice and an approved review exist. */
export function windowStatus(record, now, options = {}) {
  const w = evaluateApplicationWindow(record, now, options);
  return { status: w.status, showAsOpen: w.showAsOpen, reasons: w.reasons };
}

// ---------------------------------------------------------------- comparison

const byId = (records, id) => records.find((r) => r.id === id);

/** Classes, cut-offs and the form of benefit of each, side by side. A cell appears only if its backing fact is verified. */
export function compareBenefits(records, now, options = {}) {
  return COMPARISON.map((c) => {
    const rec = byId(records, c.recordId);
    const classesOk = evaluateFact(rec?.facts?.[c.classesFact], now, options).shown;
    let cutoff;
    if (c.cutoff.notStated) cutoff = { status: 'not_stated', text: c.cutoff.notStated };
    else {
      const a = rec?.facts?.[c.cutoff.fact];
      const b = rec?.facts?.[c.cutoff.alsoFact];
      const ok = evaluateFact(a, now, options).shown && evaluateFact(b, now, options).shown;
      cutoff = ok ? { status: 'stated', text: `${a.value} ${b.value}`, source: a.sourceUrl } : { status: 'unverified', text: 'No verified fact could be shown.' };
    }
    return {
      id: c.id,
      classes: classesOk ? c.classes : 'unverified',
      cutoff,
      form: c.form,
      status: rec ? recordStatus(rec, now, options) : null,
      window: rec ? windowStatus(rec, now, options) : null,
    };
  });
}

/**
 * The one-line answer to #2473 for a given day, built from the two statuses. It never says a laptop or voucher can be applied for.
 */
export function statusSummary(records, now, options = {}) {
  const rgdy = byId(records, 'rajasthan-rgdy-laptop-distribution');
  const ev = byId(records, 'rajasthan-tablet-laptop-evoucher-2026-27');
  const a = rgdy ? recordStatus(rgdy, now, options) : null;
  const b = ev ? recordStatus(ev, now, options) : null;
  const anyOpen = [rgdy, ev].some((r) => r && windowStatus(r, now, options).showAsOpen);
  return {
    asOf: istDay(now),
    rgdy: a,
    evoucher: b,
    canApplyNow: anyOpen,
    headline: anyOpen
      ? 'A dated official window is recorded as open for one of the benefits.'
      : 'No official source read shows an open application for a Rajasthan student laptop or tablet benefit. The old laptop scheme is not confirmed as running and the e-voucher is only announced.',
  };
}

// ---------------------------------------------------------------- route

/** The route, from verified facts only. RGDY has no application; the e-voucher has no published route. */
export function routeGuide(records, now, options = {}) {
  const rgdy = byId(records, 'rajasthan-rgdy-laptop-distribution');
  const ev = byId(records, 'rajasthan-tablet-laptop-evoucher-2026-27');
  const pick = (rec, field) => (evaluateFact(rec?.facts?.[field], now, options).shown ? rec.facts[field] : null);
  const rgdySteps = [
    { fact: pick(rgdy, 'stateLevelCutoff'), text: 'The rule is merit in the class 8 optional board examination in a government school: 75 per cent for the state list, 70 per cent for the district list.' },
    { fact: pick(rgdy, 'applicationRoute'), text: 'No application is described; the benefit is given as per office records. Do not pay or register with anyone.' },
    { fact: pick(rgdy, 'whereToAsk'), text: 'Ask your government school or the related Secondary or Elementary Education Department office whether laptops are being given this year.' },
  ].filter((s) => s.fact).map((s, i) => ({ n: i + 1, text: s.text, source: s.fact.sourceUrl, locator: s.fact.locator }));
  const evSteps = [
    { fact: pick(ev, 'classesAndSelection'), text: 'The announcement covers selected meritorious students of classes 8, 10 and 12; the selection rule is not published.' },
    { fact: pick(ev, 'futureTense'), text: 'Wait for the department order. Until an order and a portal are published there is nothing to apply for.' },
  ].filter((s) => s.fact).map((s, i) => ({ n: i + 1, text: s.text, source: s.fact.sourceUrl, locator: s.fact.locator }));
  return {
    rgdy: { steps: rgdySteps, routeKind: 'no_application_office_records', applyUrl: null, documents: pick(rgdy, 'documents')?.value ?? null },
    evoucher: { steps: evSteps, routeKind: 'not_announced', applyUrl: null },
    offlineAssistance: 'Your school and the Secondary Education Department office are the places to ask. No CSC or online route is described for either benefit.',
  };
}

// ---------------------------------------------------------------- claims

export const CLAIM_IDS = Object.freeze(CLAIMS.map((c) => c.id));

/**
 * Checks one of a fixed list of claims that circulate on non-official sites against the official facts. It returns what the official
 * sources do and do not say and whether the backing fact is verified. Free text is not accepted.
 */
export function checkClaim(records, claimId, now, options = {}) {
  const claim = CLAIMS.find((c) => c.id === claimId);
  if (!claim) throw new Error('claimId must be one of: ' + CLAIM_IDS.join(', '));
  let backing = 'none';
  if (claim.check) {
    const fact = byId(records, claim.check.recordId)?.facts?.[claim.check.field];
    backing = evaluateFact(fact, now, options).shown ? 'verified' : 'unverified';
  }
  return { id: claim.id, claim: claim.text, officialAnswer: backing === 'unverified' ? 'The backing fact could not be verified; check the official pages.' : claim.answer, backing, sourceStatus: 'claims_come_from_non_official_sites' };
}

/** The "free laptop for everyone" warning, taken from the #2439 directory instead of being restated. */
export function fakeClaimNotice(now, options = {}) {
  const record = ASSET_BENEFIT_RECORDS.find((r) => r.id === 'viral-free-laptop-claims');
  if (!record) return { available: false };
  const view = evaluateDirectoryRecord(record, now, options);
  return { available: true, id: record.id, name: record.name, status: view.window.status, facts: view.facts };
}

// ---------------------------------------------------------------- whole guide

export function buildGuide(records = RAJASTHAN_LAPTOP_RECORDS, now = new Date(), options = {}) {
  return {
    asOf: istDay(now),
    summary: statusSummary(records, now, options),
    records: records.map((r) => ({
      id: r.id,
      name: r.name,
      kind: r.kind,
      benefitForm: r.benefitForm,
      reviewed: r.reviewStatus === 'approved',
      status: recordStatus(r, now, options),
      window: windowStatus(r, now, options),
      ...evaluateRecordFacts(r, now, options),
      notRead: r.notRead,
    })),
    comparison: compareBenefits(records, now, options),
    route: routeGuide(records, now, options),
    claims: CLAIM_IDS.map((id) => checkClaim(records, id, now, options)),
    fakeClaimNotice: fakeClaimNotice(now, options),
    safetyWarnings: SAFETY_WARNINGS,
    gaps: COVERAGE_GAPS,
    unverifiedClaims: UNVERIFIED_CLAIMS,
    links: OFFICIAL_LINKS,
  };
}

export function printableGuide(records = RAJASTHAN_LAPTOP_RECORDS, now = new Date(), options = {}) {
  const g = buildGuide(records, now, options);
  const lines = [`Rajasthan student laptop benefit, as of ${g.asOf} (Asia/Kolkata). ${g.summary.headline} ${SAFETY_WARNINGS[2]}`];
  for (const r of g.records) {
    lines.push(`- ${r.name}: ${r.status.text} Application window: ${r.window.status}.`);
    for (const f of Object.values(r.facts)) {
      lines.push(`    ${f.field}: ${f.value} [${f.sourceUrl}; ${f.locator}; published ${f.publishedOn ?? 'not printed'}; verified ${f.lastVerifiedOn}]`);
    }
    for (const x of r.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  return lines;
}

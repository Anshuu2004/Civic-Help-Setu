/**
 * Odisha assistive technology, laptop and scholarship support for students with disabilities: comparison engine (#2472).
 *
 * A pure, dependency-free layer over src/data/issue2472OdishaAssistiveLaptopData.js and the #2477 record
 * `odisha-ssepd-free-laptop-visually-impaired` (read by import). Fact checks come from the #2535 engine and window rules and day
 * arithmetic from the #2346 engine.
 *
 * What this file adds:
 * - a comparison that keeps a laptop, an assistive device, a smart appliance and two different scholarships apart, because each has
 *   a different audience, form of benefit, authority and route;
 * - the Banishree yearly window (1 August to 30 November) as a standing rule: where today falls against it, never "open";
 * - amounts looked up from the printed tables (Banishree monthly rates and allowances; the BBSA aids cost share) by fixed choices,
 *   shown only while the backing fact is verified;
 * - a currency check, so a 2018 guideline is never shown as current;
 * - side-by-side income and document conditions.
 *
 * Nothing here stores or sends user data. Inputs are fixed choices, never an identity number, an income figure or a document.
 */

import { evaluateSupportFact } from './issue2535HandloomHandicraftSupportService.js';
import { evaluateApplicationWindow, WINDOW_STATUS, istDay, parseDay, MAX_VERIFICATION_AGE_DAYS } from './issue2346ResearchFellowshipService.js';
import { DEVICE_BENEFIT_RECORDS } from '../data/issue2477DisabilityDeviceData.js';
import {
  ODISHA_ASSISTIVE_RECORDS, BENEFIT_CATEGORIES, BANISHREE_RATES, AIDS_COST_RULE, CORE_LAPTOP_RECORD_ID,
  SAFETY_WARNINGS, COVERAGE_GAPS, OFFICIAL_LINKS,
} from '../data/issue2472OdishaAssistiveLaptopData.js';

export { WINDOW_STATUS, MAX_VERIFICATION_AGE_DAYS, istDay, SAFETY_WARNINGS, COVERAGE_GAPS, OFFICIAL_LINKS };

export const MAX_QUOTE_WORDS = 25;
export const MAX_SOURCE_AGE_DAYS = 365;
export const NEEDS = Object.freeze(['laptop', 'assistive_device', 'scholarship', 'parent_has_disability', 'unsure']);
const DAY_MS = 24 * 60 * 60 * 1000;
const dayDiff = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
const wordCount = (s) => String(s).trim().split(/\s+/).filter(Boolean).length;

/** Plain meaning of each benefit form, so cash, an item and a reimbursement are not confused. Definitions, not scheme facts. */
export const BENEFIT_FORM_MEANING = Object.freeze({
  'in-kind-asset': 'You receive the item itself (a laptop, an aid, an appliance). No cash is paid to you.',
  'dbt-cash': 'Money is paid into your bank account by Direct Benefit Transfer. It is not a device.',
  reimbursement: 'Money is paid back against fees and costs you have had. It is not a device.',
  'case-by-case': 'Decided case by case by the Department; no fixed benefit is stated.',
});

// ---------------------------------------------------------------- facts

/** The #2535 fact check plus the 25-word limit and a recorded quote basis. */
export function evaluateFact(fact, now, options = {}) {
  const base = evaluateSupportFact(fact, now, options);
  if (!base.shown) return base;
  if (wordCount(fact.quote) > MAX_QUOTE_WORDS) return { shown: false, state: 'unverified', notes: ['quote_over_25_words'] };
  if (fact.quoteBasis !== 'machine_checked_text' && fact.quoteBasis !== 'visual_read_scanned_pdf') {
    return { shown: false, state: 'unverified', notes: ['quote_basis_missing'] };
  }
  return base;
}

const withDateBasis = (fact) => (fact && fact.dateBasis == null && fact.publishedNote ? { ...fact, dateBasis: fact.publishedNote } : fact);

/** The #2477 laptop record with its printed-date explanation mapped to the shared name. Mapped, not copied. */
export function coreLaptopRecord(records = DEVICE_BENEFIT_RECORDS) {
  const r = records.find((x) => x.id === CORE_LAPTOP_RECORD_ID);
  if (!r) return null;
  return { ...r, facts: Object.fromEntries(Object.entries(r.facts).map(([k, f]) => [k, withDateBasis(f)])) };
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
  source_old_status_unconfirmed: 'The newest dated source read is more than a year old. Its amounts and rules are not confirmed as current. Ask the District Collector\'s office or the SSEPD Department.',
  source_undated_status_unconfirmed: 'The source prints no date, so it is not confirmed as current.',
  within_a_year: 'A dated source read is less than a year old. This does not say that an application window is open.',
  unverified: 'No fact could be verified. Nothing is shown as current.',
  stale: 'The facts were last checked too long ago to be shown as current. Re-check the official page.',
});

export function recordCurrency(record, now, options = {}) {
  const today = istDay(now);
  const evals = Object.values(record.facts || {}).map((f) => evaluateFact(withDateBasis(f), now, options));
  let status;
  if (!evals.some((e) => e.shown)) status = evals.some((e) => e.state === 'stale') ? 'stale' : 'unverified';
  else if (evals.some((e) => e.state === 'stale')) status = 'stale';
  else if (record.publishedOn == null) status = 'source_undated_status_unconfirmed';
  else if (!parseDay(record.publishedOn) || record.publishedOn > today) status = 'unverified';
  else if (dayDiff(record.publishedOn, today) > MAX_SOURCE_AGE_DAYS) status = 'source_old_status_unconfirmed';
  else status = 'within_a_year';
  return { id: record.id, status, sourceDate: record.publishedOn ?? null, showAsCurrent: false, text: CURRENCY_TEXT[status] };
}

// ---------------------------------------------------------------- windows

export const SCHEDULE_TEXT = Object.freeze({
  before_notification: 'The standing rule had not been issued yet on this date.',
  before_window: 'The yearly window per the standing rule has not started. Check the State Scholarship Portal for the actual opening.',
  in_scheduled_window_unconfirmed: 'Today falls inside the yearly window printed in the standing rule. This is not a notice that the portal is open: check the State Scholarship Portal.',
  closed_for_this_year: 'The yearly window printed in the standing rule has ended for this year. The next scheduled opening is shown; it is a rule, not an announced date.',
  rule_unverified: 'The window rule could not be verified. Nothing is shown.',
});

/**
 * Where `now` falls against a yearly window printed as a standing rule (month and day only). It is never `open`: a rule is not a dated
 * notice for a given year. A dated notice in the record's `application` fields is handled by the #2346 window rules instead.
 */
export function scheduledWindow(record, now, options = {}) {
  const rule = record.application?.recurringWindow;
  if (!rule) return { applicable: false, status: 'no_standing_rule', showAsOpen: false };
  const fact = record.facts?.[rule.basisField];
  if (!evaluateFact(fact, now, options).shown) return { applicable: true, status: 'rule_unverified', showAsOpen: false, text: SCHEDULE_TEXT.rule_unverified };
  const today = istDay(now);
  const year = Number(today.slice(0, 4));
  const opens = `${year}-${rule.opensMonthDay}`;
  const closes = `${year}-${rule.closesMonthDay}`;
  let status;
  if (record.publishedOn && today < record.publishedOn) status = 'before_notification';
  else if (today < opens) status = 'before_window';
  else if (today <= closes) status = 'in_scheduled_window_unconfirmed';
  else status = 'closed_for_this_year';
  const nextYear = status === 'closed_for_this_year' ? year + 1 : year;
  return {
    applicable: true,
    status,
    showAsOpen: false,
    thisYear: { opens, closes },
    nextScheduledOpening: `${nextYear}-${rule.opensMonthDay}`,
    basis: 'standing_rule_in_notification_not_a_dated_notice',
    ruleSource: fact.sourceUrl,
    text: SCHEDULE_TEXT[status],
  };
}

/** The #2346 window status of a record (always `not_announced` without a dated official notice and an approved review). */
export function windowStatus(record, now, options = {}) {
  const w = evaluateApplicationWindow(record, now, options);
  return { status: w.status, showAsOpen: w.showAsOpen, reasons: w.reasons };
}

// ---------------------------------------------------------------- amounts from the printed tables

export const SCHOOL_LEVELS = Object.freeze(['primary', 'middle_high', 'higher_secondary', 'graduation', 'postgraduate', 'technical_vocational']);
export const LOCATIONS = Object.freeze(['in_state', 'distance_ug_or_above', 'domiciled_in_odisha_studying_outside']);
const READER_GROUP = Object.freeze({ primary: 'primary', middle_high: 'middle_high', higher_secondary: 'higher', graduation: 'higher', postgraduate: 'higher', technical_vocational: 'higher' });

const byRecordId = (records, id) => records.find((r) => r.id === id);

/**
 * Banishree monthly amounts looked up from the printed tables. Accepts only fixed choices (`level`, `location`, and two yes/no
 * flags); rejects anything else. Money is shown only while the `rates` fact is verified. The figures are the printed rates; the
 * yearly figure is simple arithmetic (rate times the 10 payable months) and is labelled as such.
 */
export function banishreeAmount(records, answers, now, options = {}) {
  const allowed = ['level', 'location', 'visuallyImpaired', 'locomotor75'];
  const extra = Object.keys(answers || {}).filter((k) => !allowed.includes(k));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  const { level, location = 'in_state', visuallyImpaired = false, locomotor75 = false } = answers || {};
  if (!SCHOOL_LEVELS.includes(level)) throw new Error('level must be one of: ' + SCHOOL_LEVELS.join(', '));
  if (!LOCATIONS.includes(location)) throw new Error('location must be one of: ' + LOCATIONS.join(', '));
  const rec = byRecordId(records, 'odisha-banishree-scholarship-2026');
  const ratesShown = evaluateFact(rec?.facts?.rates, now, options).shown;
  if (!ratesShown) return { available: false, reason: 'rates_fact_not_verified' };
  let monthly;
  if (location === 'in_state') monthly = BANISHREE_RATES.inState[level];
  else if (location === 'distance_ug_or_above') monthly = ['graduation', 'postgraduate'].includes(level) ? BANISHREE_RATES.outOfState.distance_ug_or_above : null;
  else monthly = BANISHREE_RATES.outOfState.domiciled_in_odisha_studying_outside;
  if (monthly == null) return { available: false, reason: 'distance_rate_applies_to_ug_or_above_only' };
  const extras = [];
  if (visuallyImpaired && evaluateFact(rec.facts.readerAllowance, now, options).shown) {
    extras.push({ kind: 'readers_allowance', monthlyRs: BANISHREE_RATES.readerAllowance[READER_GROUP[level]], condition: 'Paid if the Head of the Institution certifies the student continuously employed a reader.' });
  }
  if (locomotor75 && evaluateFact(rec.facts.transportAllowance, now, options).shown) {
    extras.push({ kind: 'transport_allowance', monthlyRs: BANISHREE_RATES.transportAllowance.perMonth, condition: 'May be sanctioned for a locomotor disability of 75% or above needing special transport arrangements.' });
  }
  return {
    available: true,
    monthlyRs: monthly,
    payableMonthsPerYear: BANISHREE_RATES.paidMonths,
    yearlyRsAtBaseRate: monthly * BANISHREE_RATES.paidMonths,
    yearlyNote: 'Arithmetic on the printed rate (rate times 10 payable months); the notification does not print a yearly figure.',
    extras,
    source: rec.facts.rates.sourceUrl,
    locator: rec.facts.rates.locator,
    lastVerifiedOn: rec.facts.rates.lastVerifiedOn,
    notAnApproval: 'Printed rates only. This is not an approval or a guarantee of payment.',
  };
}

export const INCOME_BANDS = Object.freeze(['up_to_2_40_lakh', 'above_2_40_lakh', 'unsure']);

/** The BBSA aids cost share for a chosen family-income band (fixed choice, no figure entered). */
export function aidsCostShare(records, band, now, options = {}) {
  if (!INCOME_BANDS.includes(band)) throw new Error('band must be one of: ' + INCOME_BANDS.join(', '));
  const rec = byRecordId(records, 'odisha-bbsa-aids-appliances');
  const free = evaluateFact(rec?.facts?.[AIDS_COST_RULE.freeFactField], now, options).shown;
  const half = evaluateFact(rec?.facts?.[AIDS_COST_RULE.halfFactField], now, options).shown;
  if (!free || !half) return { available: false, reason: 'cost_share_facts_not_verified' };
  const common = {
    available: true,
    ceilingPerApplianceRs: AIDS_COST_RULE.ceilingPerApplianceRs,
    currency: recordCurrency(rec, now, options),
    source: rec.facts.costShareFree.sourceUrl,
    locator: rec.facts.costShareFree.locator,
    notAnApproval: 'Printed rule from a guideline revised as on 1 April 2018. Not an approval; ask the Collector\'s office.',
  };
  if (band === 'up_to_2_40_lakh') return { ...common, share: 'free_of_cost' };
  if (band === 'above_2_40_lakh') return { ...common, share: 'fifty_percent_of_cost' };
  return { ...common, share: 'depends_on_income', note: 'Up to Rs 2,40,000 a year is free; above it is 50% of cost.' };
}

// ---------------------------------------------------------------- comparison

const recordFor = (category, own, core) => (category.source === 'core' ? core : byRecordId(own, category.recordId));

/**
 * The benefit categories for a need, each with who it is for, what form the benefit takes, the authority, the route, the documents and
 * what it is NOT. A field appears only if its backing fact is verified. `unsure` returns every category. Not an eligibility decision.
 */
export function compareBenefits(ownRecords, need, now, options = {}, coreRecords = DEVICE_BENEFIT_RECORDS) {
  if (!NEEDS.includes(need)) throw new Error('need must be one of: ' + NEEDS.join(', '));
  const core = coreLaptopRecord(coreRecords);
  const rows = [];
  for (const c of BENEFIT_CATEGORIES) {
    if (need !== 'unsure' && !c.needs.includes(need)) continue;
    const rec = recordFor(c, ownRecords, core);
    const pick = (field) => {
      if (!field || !rec?.facts?.[field]) return null;
      const ev = c.source === 'core' ? evaluateSupportFact(rec.facts[field], now, options) : evaluateFact(rec.facts[field], now, options);
      return ev.shown ? { text: rec.facts[field].value, items: rec.facts[field].items ?? null, source: rec.facts[field].sourceUrl, locator: rec.facts[field].locator, lastVerifiedOn: rec.facts[field].lastVerifiedOn } : null;
    };
    rows.push({
      id: c.id,
      label: c.label,
      forWhom: c.forWhom,
      benefitForm: c.benefitForm,
      benefitFormMeaning: BENEFIT_FORM_MEANING[c.benefitForm],
      authority: rec?.administeringBody ?? null,
      who: pick(c.whoFact),
      route: pick(c.routeFact),
      documents: pick(c.documentsFact),
      notFor: c.notFor,
      currency: rec ? recordCurrency(rec, now, options) : null,
      scheduledWindow: rec ? scheduledWindow(rec, now, options) : { applicable: false, status: 'no_standing_rule', showAsOpen: false },
      showAsOpen: false,
    });
  }
  const laptopFocus = need === 'laptop' ? 'Only one Odisha laptop provision was found, for visually impaired students. A scholarship or an aid is not a laptop.' : null;
  return { need, rows, note: laptopFocus, notADecision: 'Information only. Not an eligibility decision or an approval.' };
}

/** Income and exclusion conditions of each category side by side, so the different tests are not mixed up. */
export function conditionsSideBySide(ownRecords, now, options = {}, coreRecords = DEVICE_BENEFIT_RECORDS) {
  const own = (id, f) => {
    const fact = byRecordId(ownRecords, id)?.facts?.[f];
    return evaluateFact(fact, now, options).shown ? fact : null;
  };
  const defs = [
    { id: 'laptop-visually-impaired', income: 'No income limit is stated.', exclusion: (() => {
      const fact = coreLaptopRecord(coreRecords)?.facts?.repeatBenefit;
      return evaluateSupportFact(fact, now, options).shown ? fact.value : null;
    })() },
    { id: 'aids-appliances', income: own('odisha-bbsa-aids-appliances', 'costShareFree') ? 'Free up to Rs 2,40,000 a year of family income; 50% of cost above it.' : null, exclusion: own('odisha-bbsa-aids-appliances', 'whoMayGet')?.value ?? null },
    { id: 'banishree-scholarship', income: own('odisha-banishree-scholarship-2026', 'eligibility') ? 'No family income figure is stated; neither parent may be an income tax payee.' : null, exclusion: own('odisha-banishree-scholarship-2026', 'overAndAbove')?.value ?? null },
    { id: 'children-of-pwd-scholarship', income: own('odisha-bbsa-education-supports', 'forWhom') ? 'Annual family income below Rs 2,40,000.' : null, exclusion: own('odisha-bbsa-education-supports', 'exclusion')?.value ?? null },
  ];
  return defs.map((d) => ({ id: d.id, income: d.income ?? 'unverified', exclusionOrRepeatRule: d.exclusion ?? 'unverified' }));
}

// ---------------------------------------------------------------- documents

const SENSITIVE = /aadhaar|udid|passbook|bank/i;

/** The documents each route names, with the sensitive ones marked as official-portal-only. Nothing is collected here. */
export function documentsByCategory(ownRecords, now, options = {}, coreRecords = DEVICE_BENEFIT_RECORDS) {
  const core = coreLaptopRecord(coreRecords);
  const out = [];
  for (const c of BENEFIT_CATEGORIES) {
    if (!c.documentsFact) continue;
    const rec = recordFor(c, ownRecords, core);
    const fact = rec?.facts?.[c.documentsFact];
    const ev = c.source === 'core' ? evaluateSupportFact(fact, now, options) : evaluateFact(fact, now, options);
    if (!ev.shown) { out.push({ id: c.id, documents: null, state: ev.state }); continue; }
    const items = fact.items ?? [fact.value];
    out.push({ id: c.id, documents: items.map((label) => ({ label, sensitive: SENSITIVE.test(label), enterOnlyOnOfficialPortalOrOffice: SENSITIVE.test(label) })), source: fact.sourceUrl, locator: fact.locator });
  }
  return { byCategory: out, collectedHere: 'none: Civic Help Setu does not collect or store these documents or any identity number.' };
}

// ---------------------------------------------------------------- whole guide

export function buildGuide(records = ODISHA_ASSISTIVE_RECORDS, now = new Date(), options = {}) {
  return {
    asOf: istDay(now),
    records: records.map((r) => ({
      id: r.id,
      name: r.name,
      kind: r.kind,
      benefitForm: r.benefitForm,
      reviewed: r.reviewStatus === 'approved',
      currency: recordCurrency(r, now, options),
      window: windowStatus(r, now, options),
      scheduledWindow: scheduledWindow(r, now, options),
      ...evaluateRecordFacts(r, now, options),
      notRead: r.notRead,
    })),
    comparison: compareBenefits(records, 'unsure', now, options),
    conditions: conditionsSideBySide(records, now, options),
    documents: documentsByCategory(records, now, options),
    safetyWarnings: SAFETY_WARNINGS,
    gaps: COVERAGE_GAPS,
    links: OFFICIAL_LINKS,
  };
}

export function printableGuide(records = ODISHA_ASSISTIVE_RECORDS, now = new Date(), options = {}) {
  const g = buildGuide(records, now, options);
  const lines = [`Odisha assistive technology, laptop and scholarship support, as of ${g.asOf} (Asia/Kolkata). ${SAFETY_WARNINGS[1]}`];
  for (const r of g.records) {
    lines.push(`- ${r.name}: ${r.currency.text}${r.scheduledWindow.applicable ? ` ${r.scheduledWindow.text}` : ''} Application window: ${r.window.status}.`);
    for (const f of Object.values(r.facts)) {
      lines.push(`    ${f.field}: ${f.value} [${f.sourceUrl}; ${f.locator}; published ${f.publishedOn ?? 'not printed'}; verified ${f.lastVerifiedOn}]`);
    }
    for (const x of r.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  return lines;
}

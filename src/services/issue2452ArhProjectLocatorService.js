/**
 * Affordable rental housing (ARH / ARHC) project locator engine (#2452).
 *
 * A pure, dependency-free layer over src/data/issue2452ArhProjectLocatorData.js. Fact checks (official https source, locator, quote,
 * dates, freshness) come from the #2535 engine, reused by import. The window rules of #2346 are not needed: no source read describes a
 * tenant application window, so nothing here is ever "open" and no home is ever shown as available.
 *
 * What it decides:
 * - which projects are shown: only a record with at least one shown (verified, fresh, quoted) fact is listed; the rest are withheld;
 * - how a place is described: "converted" (Ministry count of vacant houses made into rental units), "sanctioned" (a 2022 proposal),
 *   "completed, occupancy unpublished", or "allotment operating" (an operator's own page). None of them says a home is vacant;
 * - a lookup by state and city that never turns "not listed" into "none exists";
 * - cross-checks of the printed totals (the Model-1 city counts add up to the Ministry's 5,648; Gujarat's three cities to 2,467);
 * - an illustrative rent path from the published escalation rule (8 per cent every two years, capped at 20 per cent over 5 years).
 *   It is arithmetic on a rule, not a bill, and is limited to the first five years;
 * - a boundary list of housing that must not be shown as ARH.
 *
 * Nothing here stores or sends user data. Inputs are a state, a city name chosen from the list, or two numbers. No function accepts
 * an identity number, a bank detail or a document.
 */

import { evaluateSupportFact } from './issue2535HandloomHandicraftSupportService.js';
import { istDay, MAX_VERIFICATION_AGE_DAYS, EXTRA_OFFICIAL_HOSTS } from './issue2346ResearchFellowshipService.js';
import {
  ARH_RECORDS, TOTAL_CHECKS, STATUS_CATEGORIES, NOT_ARH, TENANT_GROUPS, RENT_RULE, SAFETY_WARNINGS, COVERAGE_GAPS, OFFICIAL_LINKS,
} from '../data/issue2452ArhProjectLocatorData.js';

export { MAX_VERIFICATION_AGE_DAYS, istDay, SAFETY_WARNINGS, COVERAGE_GAPS, OFFICIAL_LINKS, STATUS_CATEGORIES, NOT_ARH };

export const MAX_QUOTE_WORDS = 25;

/**
 * Hosts accepted beyond the default official domains, each with the reason, as the #2346 engine asks. chbonline.in is the own website
 * of the Chandigarh Housing Board, an undertaking of the Chandigarh Administration. It is not a gov.in host, so a maintainer must
 * confirm it before any record is approved.
 */
export const LOCATOR_EXTRA_HOSTS = Object.freeze({
  ...EXTRA_OFFICIAL_HOSTS,
  'chbonline.in': 'Own website of the Chandigarh Housing Board, a Chandigarh Administration undertaking and the ARHC nodal agency; maintainer to confirm before approval.',
});
const withHosts = (options) => ({ ...options, extraHosts: options.extraHosts ?? Object.keys(LOCATOR_EXTRA_HOSTS) });
const wordCount = (s) => String(s).trim().split(/\s+/).filter(Boolean).length;

/** The #2535 fact check plus the 25-word quote limit and a required machine-checked quote basis. */
export function evaluateFact(fact, now, options = {}) {
  const base = evaluateSupportFact(fact, now, withHosts(options));
  if (!base.shown) return base;
  if (wordCount(fact.quote) > MAX_QUOTE_WORDS) return { shown: false, state: 'unverified', notes: ['quote_over_25_words'] };
  if (fact.quoteBasis !== 'machine_checked_text') return { shown: false, state: 'unverified', notes: ['quote_basis_missing'] };
  return base;
}

const factView = (field, fact, ev) => ({
  field, value: fact.value, sourceUrl: fact.sourceUrl, publishedOn: fact.publishedOn ?? null, dateBasis: fact.dateBasis ?? null,
  locator: fact.locator, quote: fact.quote, quoteBasis: fact.quoteBasis, lastVerifiedOn: fact.lastVerifiedOn, notes: ev.notes,
});

// ---------------------------------------------------------------- records

/** The public view of one record. `verified` is true when at least one fact is shown. */
export function evaluateRecord(record, now, options = {}) {
  const facts = {};
  const withheld = [];
  for (const [field, fact] of Object.entries(record.facts || {})) {
    const ev = evaluateFact(fact, now, options);
    if (ev.shown) facts[field] = factView(field, fact, ev);
    else withheld.push({ field, state: ev.state, notes: ev.notes });
  }
  const verified = Object.keys(facts).length > 0;
  return {
    id: record.id,
    name: record.name,
    state: record.state,
    city: record.city,
    project: record.project,
    model: record.model,
    operator: record.operator,
    statusCategory: record.statusCategory,
    statusText: STATUS_CATEGORIES[record.statusCategory] ?? null,
    verified,
    reviewed: record.reviewStatus === 'approved',
    units: record.units,
    availability: record.vacancies,
    showAsOpen: false,
    applyUrl: null,
    application: record.application?.note ?? null,
    facts,
    withheld,
    notPublished: record.notPublished,
  };
}

/**
 * Lists verified projects, optionally filtered by `state` and `city` (exact, case-insensitive) and `statusCategory`. A record whose
 * facts are all withheld is not listed, so stale or unquoted projects never appear.
 */
export function listProjects(records, now, filters = {}, options = {}) {
  const lc = (x) => String(x ?? '').trim().toLowerCase();
  const out = [];
  const hidden = [];
  for (const r of records) {
    if (filters.state && lc(r.state) !== lc(filters.state)) continue;
    if (filters.city && lc(r.city) !== lc(filters.city)) continue;
    if (filters.statusCategory && r.statusCategory !== filters.statusCategory) continue;
    const v = evaluateRecord(r, now, options);
    if (v.verified) out.push(v);
    else hidden.push({ id: r.id, reason: 'no_fact_could_be_shown' });
  }
  return { projects: out, hidden };
}

/** States and cities that have at least one record. The only valid inputs to `lookup`. */
export function placeIndex(records) {
  const byState = {};
  for (const r of records) {
    if (!r.city) continue;
    (byState[r.state] ||= new Set()).add(r.city);
  }
  return Object.fromEntries(Object.entries(byState).sort(([a], [b]) => a.localeCompare(b)).map(([s, c]) => [s, [...c].sort()]));
}

/**
 * Looks a city up. A city with no verified record gets `listed: false` and a pointer to the official routes. That is never stated
 * as "no project exists".
 */
export function lookup(state, city, records, now, options = {}) {
  const { projects } = listProjects(records, now, { state, city }, options);
  if (projects.length) return { listed: true, state, city, projects, showAsOpen: false, notAnOffer: SAFETY_WARNINGS[1] };
  return {
    listed: false,
    state,
    city,
    projects: [],
    showAsOpen: false,
    text: 'No project is listed for this place in the sources read. That is not proof that none exists. Check the Urban Local Body website and the PMAY-U 2.0 portal.',
    routes: OFFICIAL_LINKS,
    notAnOffer: SAFETY_WARNINGS[1],
  };
}

// ---------------------------------------------------------------- cross-checks

const unitFact = (check) => ({ value: check.note, quote: check.quote, quoteBasis: check.quoteBasis ?? 'machine_checked_text', locator: 'see note', sourceUrl: check.sourceUrl, publishedOn: check.publishedOn, dateBasis: null, lastVerifiedOn: ARH_RECORDS[0].lastVerifiedOn });

function sumConverted(records, now, options, state) {
  let sum = 0;
  const cities = [];
  for (const r of records) {
    if (state && r.state !== state) continue;
    if (!r.units?.converted) continue;
    const ev = evaluateRecord(r, now, options);
    const has = ev.facts.converted ?? ev.facts.convertedMarch2022;
    if (!has) continue;
    sum += r.units.converted;
    cities.push(r.city);
  }
  return { sum, cities };
}

/**
 * Checks that the city counts of the shown Model-1 records add up to the Ministry's printed total (5,648, PIB 24 March 2025) and that
 * Gujarat's three cities add up to the state figure (2,467, PIB 21 March 2022). A mismatch means a record was withheld or is wrong.
 */
export function reconcileTotals(records, now, options = {}) {
  const t1 = TOTAL_CHECKS.model1Converted;
  const t2 = TOTAL_CHECKS.gujaratConverted;
  const national = sumConverted(records, now, options);
  const gujarat = sumConverted(records, now, options, 'Gujarat');
  const ev1 = evaluateFact(unitFact(t1), now, options);
  const ev2 = evaluateFact(unitFact(t2), now, options);
  return {
    model1: { expected: t1.expected, sum: national.sum, cities: national.cities, matches: ev1.shown && national.sum === t1.expected, expectedShown: ev1.shown },
    gujarat: { expected: t2.expected, sum: gujarat.sum, cities: gujarat.cities, matches: ev2.shown && gujarat.sum === t2.expected, expectedShown: ev2.shown },
    note: 'These are Ministry counts of converted vacant houses. They are not counts of homes available to rent.',
  };
}

/** Sanctioned Model-2 units by place against the completed pool the Ministry reports for three Tamil Nadu places. */
export function model2Summary(records, now, options = {}) {
  const tn = ['Sriperumbudur', 'Hosur', 'Chennai'];
  const places = [];
  let sanctionedTn = 0;
  for (const r of records.filter((x) => x.units?.sanctionedModel2)) {
    const ev = evaluateRecord(r, now, options);
    if (!ev.verified) continue;
    places.push({ city: r.city, state: r.state, sanctionedUnits: r.units.sanctionedModel2, category: r.statusCategory });
    if (tn.includes(r.city)) sanctionedTn += r.units.sanctionedModel2;
  }
  const pool = records.filter((r) => tn.includes(r.city)).map((r) => evaluateRecord(r, now, options).facts.completedPool).find(Boolean);
  return {
    places,
    sanctionedTamilNadu: sanctionedTn,
    completedPoolTamilNadu: pool ? 35425 : null,
    note: 'Completed units are reported for three Tamil Nadu places together and are "ready for inauguration". Per-place completion and occupancy are not published. All other Model-2 places here are sanctioned only.',
  };
}

// ---------------------------------------------------------------- rent illustration

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * Illustrates the published rent escalation for the first five years: +8 per cent at the end of year 2 and again at the end of year
 * 4, never above +20 per cent over the five years. `initialRent` is a rupee amount above 0. The rule fact must be shown. This is not
 * a rent bill and does not say what any operator charges after the first term.
 */
export function rentPath(initialRent, records, now, options = {}) {
  const notABill = 'Arithmetic on the published escalation rule. Not a rent bill; the operator\'s rent agreement governs.';
  if (typeof initialRent !== 'number' || !Number.isFinite(initialRent) || initialRent <= 0 || initialRent > 1_000_000) return { result: 'invalid_input', notABill };
  if (!evaluateFact({ ...RENT_RULE }, now, options).shown) return { result: 'rule_not_available', notABill };
  const cap = initialRent * 1.2;
  const steps = [{ fromYear: 0, toYear: 2, monthlyRent: round2(initialRent) }];
  let rent = initialRent;
  for (const [from, to] of [[2, 4], [4, 5]]) {
    rent = Math.min(round2(rent * 1.08), cap);
    steps.push({ fromYear: from, toYear: to, monthlyRent: round2(rent) });
  }
  return {
    result: 'illustration',
    steps,
    ruleQuote: RENT_RULE.quote,
    ruleSource: RENT_RULE.sourceUrl,
    notComputed: 'Years 5 to 25 are not computed: the sources say the same mechanism runs over the 25-year concession but not how the cap resets.',
    notABill,
  };
}

/** The Chandigarh rent illustration, built from the shown Chandigarh rent fact. */
export function chandigarhRentPath(records, now, options = {}) {
  const rec = records.find((r) => r.id === 'arh-chandigarh-maloya');
  const ev = rec ? evaluateRecord(rec, now, options) : null;
  if (!ev?.facts.rent) return { result: 'rent_fact_not_available' };
  return { ...rentPath(3000, records, now, options), basis: ev.facts.rent };
}

// ---------------------------------------------------------------- boundary and tenants

/** Housing that must not be shown as ARH. `id` must be one of NOT_ARH. */
export function boundaryCheck(id) {
  const b = NOT_ARH.find((x) => x.id === id);
  if (!b) return { found: false, choices: NOT_ARH.map((x) => ({ id: x.id, label: x.label })) };
  return { found: true, ...b, showAsArh: false };
}

/** The tenant groups the Ministry names, and what no source gives (a tenant form, a documents list). */
export function tenantGroups(now, options = {}) {
  const ev = evaluateFact({ ...TENANT_GROUPS, value: TENANT_GROUPS.statedByMinistry }, now, options);
  return {
    groups: ev.shown ? { text: TENANT_GROUPS.statedByMinistry, sourceUrl: TENANT_GROUPS.sourceUrl, locator: TENANT_GROUPS.locator, publishedOn: TENANT_GROUPS.publishedOn, lastVerifiedOn: TENANT_GROUPS.lastVerifiedOn } : null,
    withheld: ev.shown ? null : { state: ev.state, notes: ev.notes },
    notPublished: ['A national tenant application form', 'A documents list for tenants', 'A selection or waiting-list rule common to all projects'],
    perProject: 'Each project sets its own tenant group. Chandigarh Maloya was used to relocate occupants of identified pre-fab shelters.',
  };
}

// ---------------------------------------------------------------- guide

export function buildGuide(records = ARH_RECORDS, now = new Date(), options = {}) {
  const { projects, hidden } = listProjects(records, now, {}, options);
  return {
    asOf: istDay(now),
    projects,
    hidden,
    places: placeIndex(records),
    totals: reconcileTotals(records, now, options),
    model2: model2Summary(records, now, options),
    tenants: tenantGroups(now, options),
    chandigarhRent: chandigarhRentPath(records, now, options),
    notArh: NOT_ARH,
    safetyWarnings: SAFETY_WARNINGS,
    gaps: COVERAGE_GAPS,
    links: OFFICIAL_LINKS,
  };
}

/** Plain-text lines for printing. States that nothing is offered or open first. */
export function printableGuide(records = ARH_RECORDS, now = new Date(), options = {}) {
  const g = buildGuide(records, now, options);
  const lines = [`Affordable rental housing project locator, as of ${g.asOf} (Asia/Kolkata). ${SAFETY_WARNINGS[1]}`];
  for (const p of g.projects) {
    lines.push(`- ${p.name} [${p.statusCategory}] ${p.statusText}`);
    for (const f of Object.values(p.facts)) {
      lines.push(`    ${f.field}: ${f.value} [${f.sourceUrl}; ${f.locator}; published ${f.publishedOn ?? 'not printed'}; verified ${f.lastVerifiedOn}]`);
    }
    for (const x of p.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
    lines.push(`    not published: ${p.notPublished.join('; ')}`);
  }
  return lines;
}

/**
 * Goa free laptop scheme for meritorious SC/ST students: guide engine (#2449).
 *
 * A pure, dependency-free layer over src/data/issue2449GoaScStLaptopData.js. Fact checks (official https source, locator, quote,
 * dates, freshness) come from the #2535 engine and the application-window rules from the #2346 engine, both reused by import.
 *
 * What this file adds:
 * - the cycle status of an academic year (a cycle with no printed dates is `not_announced`; nothing is `open` without a dated
 *   official notice and an approved review);
 * - eligibility split into mandatory thresholds, a ranking rule and a local rule, each shown only if its backing fact is verified;
 * - the application journey, built only from verified facts, with the steps no source describes listed as gaps;
 * - the three published document lists compared side by side, so a difference between sources is visible instead of hidden;
 * - the conditions that changed since the 2022 notification;
 * - a reminder that selection is by rank, so the guide never reads as an approval.
 *
 * Nothing here stores or sends user data and no function accepts an identity number, a bank detail or a document.
 */

import { evaluateSupportFact } from './issue2535HandloomHandicraftSupportService.js';
import { evaluateApplicationWindow, WINDOW_STATUS, istDay, MAX_VERIFICATION_AGE_DAYS } from './issue2346ResearchFellowshipService.js';
import {
  GOA_LAPTOP_RECORDS, CRITERIA, RULE_DIFFERENCES, SAFETY_WARNINGS, COVERAGE_GAPS, OFFICIAL_LINKS,
} from '../data/issue2449GoaScStLaptopData.js';

export { WINDOW_STATUS, MAX_VERIFICATION_AGE_DAYS, istDay, SAFETY_WARNINGS, COVERAGE_GAPS, OFFICIAL_LINKS };

export const MAX_QUOTE_WORDS = 25;
const wordCount = (s) => String(s).trim().split(/\s+/).filter(Boolean).length;

/** The #2535 fact check plus the 25-word quote limit. */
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

// ---------------------------------------------------------------- cycle status

export const CYCLE_STATUS_TEXT = Object.freeze({
  not_announced: 'Dates for this cycle are not printed in any official source read. Not shown as open. ITG announces the dates each year; ask the ITG helpdesk.',
  open: 'A dated official notice and an approved review say the window is open.',
  upcoming: 'A dated official notice and an approved review say the window has not yet opened.',
  closed: 'The closing day printed in the official notice has passed.',
  unverified: 'The window could not be verified. Not shown as open.',
  stale: 'The window was last verified too long ago. Not shown as open.',
  invalid: 'The record is not valid enough to say anything about the window. Not shown as open.',
  not_a_cycle: 'This record is not an application cycle (rules or a discovery listing).',
});

/**
 * The status of one record's application cycle on `now`. Only the annual-cycle record can have one; the other records are not
 * cycles. The academic year printed in the source is carried so a past cycle is never presented as the current one.
 */
export function cycleStatus(record, now, options = {}) {
  if (record.kind !== 'annual_cycle') return { id: record.id, status: 'not_a_cycle', showAsOpen: false, academicYear: null, text: CYCLE_STATUS_TEXT.not_a_cycle };
  const w = evaluateApplicationWindow(record, now, options);
  const status = w.status;
  return {
    id: record.id,
    status,
    showAsOpen: w.showAsOpen,
    academicYear: record.academicYear ?? null,
    reasons: w.reasons,
    applyUrl: w.showAsOpen ? (record.application?.applyUrl ?? null) : null,
    text: CYCLE_STATUS_TEXT[status] ?? CYCLE_STATUS_TEXT.unverified,
  };
}

// ---------------------------------------------------------------- eligibility

export const CRITERION_CLASS_TEXT = Object.freeze({
  mandatory: 'Must be met. A threshold, not a ranking.',
  ranking: 'Decides who among those who qualify gets a laptop. Meeting the thresholds alone is not enough.',
  local_rule: 'Depends on where the student studies.',
});

/**
 * Eligibility conditions grouped by class. A condition appears only if the fact that backs it is verified. The result states that
 * no income limit and no priority category are stated by the sources, so none is invented. It is not an eligibility decision.
 */
export function eligibilityConditions(records, now, options = {}) {
  const byId = Object.fromEntries(records.map((r) => [r.id, r]));
  const groups = { mandatory: [], ranking: [], local_rule: [] };
  const withheld = [];
  for (const c of CRITERIA) {
    const fact = byId[c.recordId]?.facts?.[c.factField];
    const ev = evaluateFact(fact, now, options);
    if (ev.shown) groups[c.klass].push({ id: c.id, text: c.text, sourceUrl: fact.sourceUrl, locator: fact.locator, lastVerifiedOn: fact.lastVerifiedOn });
    else withheld.push({ id: c.id, state: ev.state, notes: ev.notes });
  }
  return {
    ...groups,
    withheld,
    incomeLimit: 'not_stated_in_sources_read',
    priorityCategories: 'not_stated_in_sources_read',
    notADecision: 'Information only. This is not an eligibility decision or an approval; selection is by rank within each taluka.',
  };
}

// ---------------------------------------------------------------- journey

const JOURNEY_STEPS = Object.freeze([
  { n: 1, field: 'eligibilityNow', text: 'Check the conditions above, including the 70 per cent mark, first-attempt pass and taluka rank.' },
  { n: 2, field: 'dates', text: 'Wait for ITG to announce the start and last dates for the year. No date is printed for 2025-26.' },
  { n: 3, field: 'documentsItgPage', text: 'Get the listed documents ready as clear scans, and the parent consent form signed.' },
  { n: 4, field: 'guardianIdMatch', text: 'Attach the photo ID of the same parent or guardian who signed the consent form.' },
  { n: 5, field: 'howToApply', text: 'Fill the prescribed online application form on the official ITG site and upload the documents there.' },
  { n: 6, field: 'completeApplicationsOnly', text: 'Check the application is complete; incomplete applications are not considered.' },
  { n: 7, field: 'selection', text: 'The ITG scrutinising committee selects the top 5 boys and top 5 girls under the taluka criteria.' },
  { n: 8, field: 'helpdesk', text: 'For technical help use the ITG helpdesk number printed on the official page.' },
]);

/**
 * The application journey for the annual-cycle record. A step is included only when its backing fact is verified. The steps the
 * sources do not describe (status tracking, grievance, appeal) are returned as `notDescribed`, never filled in.
 */
export function applicationJourney(record, now, options = {}) {
  const { facts } = evaluateRecordFacts(record, now, options);
  const steps = JOURNEY_STEPS.filter((s) => facts[s.field]).map((s) => ({ ...s, source: facts[s.field].sourceUrl, locator: facts[s.field].locator }));
  return {
    steps,
    cycle: cycleStatus(record, now, options),
    routeKind: 'online_form_on_official_site_no_institution_route_described',
    applyUrl: null,
    notDescribed: ['status tracking', 'grievance or appeal route', 'who verifies the school marks', 'the application form link'],
    offlineOrCsc: 'Neither a school route nor a CSC route is described in any source read; ask the ITG helpdesk before using a third-party centre.',
  };
}

// ---------------------------------------------------------------- documents

const normaliseDoc = (s) => String(s).toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();

const DOCUMENT_GROUPS = Object.freeze([
  { id: 'passport-photo', match: /passport/ },
  { id: 'applicant-photo-id', match: /photo id proof of applicant/ },
  { id: 'marksheet', match: /marksheet|mark sheet/ },
  { id: 'caste-certificate', match: /caste/ },
  { id: 'birth-certificate', match: /birth/ },
  { id: 'parent-photo-id', match: /parent.*(id|signature)/ },
  { id: 'consent-form', match: /consent form|parent consent/ },
  { id: 'apaar-card', match: /apaar/ },
]);

const groupOf = (label) => DOCUMENT_GROUPS.find((g) => g.match.test(normaliseDoc(label)))?.id ?? normaliseDoc(label);

/**
 * The three published document lists side by side. A document that only some sources list is flagged `differs`, so a person is
 * told to ask the helpdesk instead of being shown one list as if it were the only one. Only verified facts are compared.
 */
export function documentComparison(records, now, options = {}) {
  const sources = [
    { key: 'ITG page', recordId: 'goa-sc-st-laptop-cycle-2025-26', field: 'documentsItgPage' },
    { key: 'CM Scholarship portal', recordId: 'goa-cm-scholarship-portal-listing-laptop', field: 'documentsCmPortal' },
  ];
  const used = [];
  const rows = new Map();
  for (const s of sources) {
    const record = records.find((r) => r.id === s.recordId);
    const fact = record?.facts?.[s.field];
    if (!evaluateFact(fact, now, options).shown) continue;
    used.push(s.key);
    for (const label of fact.items ?? []) {
      const id = groupOf(label);
      const row = rows.get(id) ?? { id, label, listedBy: [] };
      row.listedBy.push(s.key);
      rows.set(id, row);
    }
  }
  const list = [...rows.values()].map((r) => ({ ...r, differs: used.length > 1 && r.listedBy.length < used.length }));
  return {
    sourcesCompared: used,
    documents: list,
    anyDifference: list.some((r) => r.differs),
    advice: list.some((r) => r.differs)
      ? 'The published lists differ. Ask the ITG helpdesk which list applies before you collect documents.'
      : 'The lists compared agree.',
    collectedHere: 'none: Civic Help Setu does not collect or store any of these documents or any identity number.',
  };
}

// ---------------------------------------------------------------- changed rules

/** Conditions whose wording changed since the 2022 notification. A row is returned only when both facts are verified. */
export function changedRules(records, now, options = {}) {
  const rows = [];
  for (const d of RULE_DIFFERENCES) {
    const a = records.find((r) => r.id === d.earlier.recordId)?.facts?.[d.earlier.factField];
    const b = records.find((r) => r.id === d.current.recordId)?.facts?.[d.current.factField];
    if (evaluateFact(a, now, options).shown && evaluateFact(b, now, options).shown) {
      rows.push({ topic: d.topic, summary: d.summary, earlierSource: a.sourceUrl, currentSource: b.sourceUrl });
    }
  }
  return rows;
}

// ---------------------------------------------------------------- whole guide

/** Everything the guide may show on `now`, in one object. */
export function buildGuide(records = GOA_LAPTOP_RECORDS, now = new Date(), options = {}) {
  const cycleRecord = records.find((r) => r.kind === 'annual_cycle');
  return {
    asOf: istDay(now),
    records: records.map((r) => ({
      id: r.id,
      name: r.name,
      kind: r.kind,
      benefitForm: r.benefitForm,
      reviewed: r.reviewStatus === 'approved',
      cycle: cycleStatus(r, now, options),
      ...evaluateRecordFacts(r, now, options),
      notRead: r.notRead,
    })),
    eligibility: eligibilityConditions(records, now, options),
    journey: cycleRecord ? applicationJourney(cycleRecord, now, options) : null,
    documents: documentComparison(records, now, options),
    changedRules: changedRules(records, now, options),
    safetyWarnings: SAFETY_WARNINGS,
    gaps: COVERAGE_GAPS,
    links: OFFICIAL_LINKS,
  };
}

/** Plain-text lines for printing. States the cycle status first so nothing reads as open by accident. */
export function printableGuide(records = GOA_LAPTOP_RECORDS, now = new Date(), options = {}) {
  const g = buildGuide(records, now, options);
  const lines = [`Goa free laptop scheme for SC/ST students, as of ${g.asOf} (Asia/Kolkata). ${SAFETY_WARNINGS[1]}`];
  for (const r of g.records) {
    lines.push(`- ${r.name}: ${r.cycle.text}`);
    for (const f of Object.values(r.facts)) {
      lines.push(`    ${f.field}: ${f.value} [${f.sourceUrl}; ${f.locator}; published ${f.publishedOn ?? 'not printed'}; verified ${f.lastVerifiedOn}]`);
    }
    for (const x of r.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  return lines;
}

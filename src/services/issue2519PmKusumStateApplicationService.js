/**
 * PM-KUSUM State application route engine (#2519): per-State registration route, documents, vendor and payment steps, and what
 * happens after installation.
 *
 * A pure, dependency-free service over src/data/issue2519PmKusumStateApplicationData.js. It holds no scheme facts. A fact is shown
 * only with an https official source, a locator, a short quote, valid dates (or an explicit "not printed" basis) and a last-verified
 * date inside the freshness limit. A State chart older than 365 days is never shown as current: it is `older_than_one_year`, with
 * the instruction to confirm the route with the State agency. No record shows an open application window and no registration
 * address is given. States without a chart are reported as "not read", never guessed.
 *
 * Fact checks, programme status, dates and diffs are reused from the #2535 and #2346 engines; the State list is reused from #2465.
 * `routeForState`, `documentChecklist` and `applicationJourney` accept only a listed State name, store nothing and never say
 * "eligible". Documents are listed by name only; nothing is uploaded or collected.
 */

import {
  evaluateSupportFact,
  evaluateProgrammeStatus,
  PROGRAMME_STATUS,
  PROGRAMME_STATUS_TEXT,
  diffRecords,
  MAX_VERIFICATION_AGE_DAYS,
  TIMEZONE,
} from './issue2535HandloomHandicraftSupportService.js';
import { EXTRA_OFFICIAL_HOSTS, istDay, parseDay } from './issue2346ResearchFellowshipService.js';
import { STATES } from '../data/issue2465AssetEligibilityData.js';
import {
  BENEFIT_TYPES, SAFETY_WARNINGS, ROUTE_KINDS, MAX_ROUTE_AGE_DAYS, NOT_FOUND, STATES_WITH_ROUTE,
} from '../data/issue2519PmKusumStateApplicationData.js';

export { diffRecords, PROGRAMME_STATUS, PROGRAMME_STATUS_TEXT, MAX_VERIFICATION_AGE_DAYS, TIMEZONE, BENEFIT_TYPES, SAFETY_WARNINGS, ROUTE_KINDS, MAX_ROUTE_AGE_DAYS, NOT_FOUND, STATES_WITH_ROUTE };

/** Parliament's own site hosts the Lok Sabha answer used as a source; it is accepted in addition to the #2346 hosts. */
export const SOURCE_HOSTS = Object.freeze([...Object.keys(EXTRA_OFFICIAL_HOSTS), 'sansad.in']);
const withHosts = (options = {}) => ({ extraHosts: SOURCE_HOSTS, ...options });

export const ROUTE_STATUS = Object.freeze({
  RECENT: 'recent_chart',
  OLD: 'older_than_one_year_confirm_with_state_agency',
  NOT_A_STATE_CHART: 'not_a_state_chart',
});

export const ROUTE_STATUS_TEXT = Object.freeze({
  recent_chart: 'The State chart is no more than one year old. Confirm the steps with the State agency anyway.',
  older_than_one_year_confirm_with_state_agency: 'The State chart is more than one year old (the file names show October 2022). Steps, portals, offices and fees may have changed. Confirm with your State agency before acting.',
  not_a_state_chart: 'General process from the MNRE guideline and training slides, not tied to one State.',
});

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

const DAY_MS = 24 * 60 * 60 * 1000;
function routeAgeDays(documentDate, now) {
  const d = parseDay(documentDate);
  if (!d) return null;
  return Math.round((Date.parse(`${istDay(now)}T00:00:00Z`) - Date.parse(`${documentDate}T00:00:00Z`)) / DAY_MS);
}

/** Public view of one record. A State route is `showAsCurrent` only when its programme status is current AND its chart is recent. */
export function evaluateRecord(record, now, options = {}) {
  const o = withHosts(options);
  const programme = evaluateProgrammeStatus(record, now, o);
  const facts = [];
  const withheld = [];
  for (const [field, fact] of Object.entries(record.facts || {})) {
    const ev = evaluateSupportFact(fact, now, o);
    if (ev.shown) facts.push(factView(field, fact, ev));
    else withheld.push({ field, state: ev.state, notes: ev.notes });
  }
  const age = record.routeDocumentDate ? routeAgeDays(record.routeDocumentDate, now) : null;
  const routeStatus = !record.routeDocumentDate
    ? ROUTE_STATUS.NOT_A_STATE_CHART
    : age !== null && age >= 0 && age <= MAX_ROUTE_AGE_DAYS ? ROUTE_STATUS.RECENT : ROUTE_STATUS.OLD;
  const programmeCurrent = [PROGRAMME_STATUS.IN_APPROVED_PERIOD, PROGRAMME_STATUS.CONTINUED, PROGRAMME_STATUS.NO_PERIOD].includes(programme.status);
  return {
    id: record.id,
    name: record.name,
    topic: record.topic,
    state: record.state ?? null,
    routeKind: record.routeKind ?? null,
    benefitType: record.benefitType,
    benefitTypeMeaning: BENEFIT_TYPES[record.benefitType] ?? null,
    administeringBody: record.administeringBody,
    programme,
    programmeText: PROGRAMME_STATUS_TEXT[programme.status],
    routeDocumentDate: record.routeDocumentDate ?? null,
    routeAgeDays: age,
    routeStatus,
    routeStatusText: ROUTE_STATUS_TEXT[routeStatus],
    showAsCurrent: programmeCurrent && routeStatus !== ROUTE_STATUS.OLD,
    application: { ...record.application, windowStatus: 'not_announced' },
    facts,
    withheld,
    reviewed: record.reviewStatus === 'approved',
    warnings: SAFETY_WARNINGS,
  };
}

/** Records grouped by what may be said about them. State charts older than a year land in `oldCharts`. */
export function listRecords(records, now, filters = {}, options = {}) {
  const groups = { current: [], oldCharts: [], needsAttention: [] };
  for (const record of records) {
    if (filters.topic && record.topic !== filters.topic) continue;
    if (filters.routeKind && record.routeKind !== filters.routeKind) continue;
    const view = evaluateRecord(record, now, options);
    if (view.showAsCurrent) groups.current.push(view);
    else if (view.routeStatus === ROUTE_STATUS.OLD && ['in_approved_period', 'continued_per_official_source', 'no_period_stated'].includes(view.programme.status)) groups.oldCharts.push(view);
    else groups.needsAttention.push(view);
  }
  return groups;
}

// ---------------------------------------------------------------- State lookups

function assertState(state) {
  if (!STATES.includes(state)) throw new Error('state must be one of the listed States and Union Territories');
}

/** The route record view for a State, or a plain "not read" answer. Only a listed State name is accepted. */
export function routeForState(records, now, state, options = {}) {
  assertState(state);
  const record = records.find((r) => r.state === state);
  if (!record) {
    return {
      state,
      listed: false,
      message: 'No State chart for this State or Union Territory was read. Ask your State implementing agency (for example the State renewable energy agency, discom or agriculture department) how to apply.',
      generalProcess: 'route-generic-sia-journey',
      notFound: NOT_FOUND,
      warnings: SAFETY_WARNINGS,
    };
  }
  return { state, listed: true, view: evaluateRecord(record, now, options), notFound: NOT_FOUND };
}

/**
 * The document names a State chart lists, as named in that chart. Names only: nothing is requested, uploaded or stored here, and a
 * chart naming Aadhaar as one accepted ID does not mean it is the only accepted ID.
 */
export function documentChecklist(records, now, state, options = {}) {
  assertState(state);
  const r = routeForState(records, now, state, options);
  if (!r.listed) return { state, listed: false, documents: [], message: r.message };
  const docs = r.view.facts.filter((f) => ['documents', 'addressProof', 'scCertificate', 'microIrrigation'].includes(f.field));
  return {
    state,
    listed: true,
    routeStatus: r.view.routeStatus,
    routeStatusText: r.view.routeStatusText,
    documents: docs.map((f) => ({ field: f.field, text: f.value, sourceUrl: f.sourceUrl, locator: f.locator, lastVerifiedOn: f.lastVerifiedOn })),
    privacy: 'This service does not collect or store any document or identity number. Show originals only at the official office when asked.',
  };
}

// ---------------------------------------------------------------- journey

const STATE_STEP_FIELDS = Object.freeze({
  register: ['register', 'submit', 'info'],
  vendor: ['vendor', 'vendorChoice'],
  share: ['beneficiaryShare', 'farmerContribution'],
});

const firstShown = (record, fields, now, o) => {
  for (const f of fields) {
    const fact = record?.facts?.[f];
    if (fact && evaluateSupportFact(fact, now, o).shown) return { field: f, fact };
  }
  return null;
};

const stepOf = (n, text, hit, extra = {}) => (hit
  ? { n, text, sourced: true, field: hit.field, detail: hit.fact.value, sourceUrl: hit.fact.sourceUrl, locator: hit.fact.locator, lastVerifiedOn: hit.fact.lastVerifiedOn, ...extra }
  : { n, text, sourced: false, ...extra });

/**
 * The numbered journey for a State. Every step carries its source or says it was not read. State steps carry the chart age and the
 * instruction to confirm; none of them says an application window is open.
 */
export function applicationJourney(records, now, state, options = {}) {
  assertState(state);
  const o = withHosts(options);
  const rec = records.find((r) => r.state === state);
  const generic = records.find((r) => r.id === 'route-generic-sia-journey');
  const status = records.find((r) => r.id === 'route-status-and-grievance');
  if (!rec) {
    return { state, listed: false, steps: [], message: 'No State chart was read for this State or Union Territory, so no State-specific steps are given. Ask your State implementing agency.', warnings: SAFETY_WARNINGS };
  }
  const view = evaluateRecord(rec, now, options);
  const chartNote = { chartStatus: view.routeStatus };
  const steps = [
    stepOf(1, 'Find out from the State agency how and where to register.', firstShown(rec, STATE_STEP_FIELDS.register, now, o), chartNote),
    stepOf(2, 'Collect the documents the State names (listed by name only).', firstShown(rec, ['documents'], now, o), chartNote),
    stepOf(3, 'The State agency empanels vendors through a tender and issues letters of award.', firstShown(generic, ['registration'], now, o)),
    stepOf(4, 'Choose or be given a vendor as the State chart describes.', firstShown(rec, STATE_STEP_FIELDS.vendor, now, o), chartNote),
    stepOf(5, 'Pay your share only to the payee the State names, against a receipt.', firstShown(rec, STATE_STEP_FIELDS.share, now, o) ?? firstShown(generic, ['farmerShare'], now, o), chartNote),
    stepOf(6, 'Inspection before dispatch, then installation after the notice to proceed.', firstShown(generic, ['inspection'], now, o)),
    stepOf(7, 'After installation use the vendor\'s helpline and service centre; the vendor must maintain the pump for 5 years.', firstShown(status, ['helplineOnPump', 'vendorDuties'], now, o)),
  ];
  return {
    state,
    listed: true,
    routeKind: rec.routeKind,
    routeStatus: view.routeStatus,
    routeStatusText: view.routeStatusText,
    windowStatus: 'not_announced',
    steps,
    notFound: NOT_FOUND,
    warnings: SAFETY_WARNINGS,
  };
}

/** One row per State chart: route kind, agency and chart age. No State is called current unless its chart is under a year old. */
export function compareRoutes(records, now, options = {}) {
  return records.filter((r) => r.state).map((r) => {
    const v = evaluateRecord(r, now, options);
    return { state: r.state, routeKind: r.routeKind, agency: r.administeringBody, routeDocumentDate: r.routeDocumentDate, routeAgeDays: v.routeAgeDays, routeStatus: v.routeStatus, showAsCurrent: v.showAsCurrent };
  });
}

export function printableGuide(records, now, options = {}) {
  const lines = [`PM-KUSUM State application routes as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[0]}`, `Not found: ${NOT_FOUND.join('; ')}.`];
  for (const record of records) {
    const v = evaluateRecord(record, now, options);
    lines.push(`- ${record.name} (${record.administeringBody}); ${v.benefitType}; ${v.routeStatusText}${v.reviewed ? '' : ' Awaiting maintainer review.'}`);
    lines.push(`    How to apply: ${record.application.route}; window status: not announced. ${record.application.note}`);
    for (const f of v.facts) {
      lines.push(`    ${f.field}: ${f.value} [${f.sourceUrl}; ${f.locator}; published ${f.publishedOn ?? 'not printed'}; verified ${f.lastVerifiedOn}]`);
    }
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  return lines;
}

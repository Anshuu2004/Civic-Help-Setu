/**
 * PM Surya Ghar household guide engine (#2487): household subsidy, vendor choice, application journey and grievance routes.
 *
 * A pure, dependency-free service over src/data/issue2487PmSuryaGharHouseholdData.js. It holds no scheme facts. A fact is shown only
 * with an https official source, a locator, a short quote, valid dates (or an explicit "not printed" basis) and a last-verified date
 * inside the freshness limit. Stale or unverified facts are withheld, and a record is shown as current only while its facts are fresh
 * and its approved period has not ended. Nothing here ever shows an application window as open: an open window needs a dated
 * official notice and none was read, so every record carries `windowStatus: 'not_announced'`.
 *
 * Fact checks, programme status, date handling and version diffs are reused from the #2535 and #2346 engines, not copied.
 * The only calculation is `estimateCfa`, which applies the printed rate table to a capacity the caller types in. Nothing is stored
 * or sent; no personal identifier is accepted.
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
import { EXTRA_OFFICIAL_HOSTS, istDay } from './issue2346ResearchFellowshipService.js';
import { BENEFIT_TYPES, SAFETY_WARNINGS, CFA_RATES, CROSS_REFERENCES } from '../data/issue2487PmSuryaGharHouseholdData.js';

export { diffRecords, PROGRAMME_STATUS, PROGRAMME_STATUS_TEXT, MAX_VERIFICATION_AGE_DAYS, TIMEZONE, BENEFIT_TYPES, SAFETY_WARNINGS, CROSS_REFERENCES };

/** Parliament's own site hosts the Lok Sabha answer used as a source; it is accepted here in addition to the #2346 hosts. */
export const SOURCE_HOSTS = Object.freeze([...Object.keys(EXTRA_OFFICIAL_HOSTS), 'sansad.in']);
const withHosts = (options = {}) => ({ extraHosts: SOURCE_HOSTS, ...options });

export const REGIONS = Object.freeze(['special_category', 'other', 'unsure']);
export const TOPICS = Object.freeze(['household-subsidy', 'vendor', 'application', 'grievance']);

// ---------------------------------------------------------------- views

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

/** Public view of one record: programme status, facts with provenance, withheld facts and the application route. */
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
  return {
    id: record.id,
    name: record.name,
    topic: record.topic,
    benefitType: record.benefitType,
    benefitTypeMeaning: BENEFIT_TYPES[record.benefitType] ?? null,
    administeringBody: record.administeringBody,
    geographicCoverage: record.geographicCoverage,
    programme,
    programmeText: PROGRAMME_STATUS_TEXT[programme.status],
    showAsCurrent: [PROGRAMME_STATUS.IN_APPROVED_PERIOD, PROGRAMME_STATUS.CONTINUED, PROGRAMME_STATUS.NO_PERIOD].includes(programme.status),
    application: { ...record.application, windowStatus: 'not_announced' },
    facts,
    withheld,
    reviewed: record.reviewStatus === 'approved',
    warnings: SAFETY_WARNINGS,
  };
}

/** Records grouped by what may be said about them. Only `current` may be presented as available in the stated period. */
export function listRecords(records, now, filters = {}, options = {}) {
  const groups = { current: [], needsAttention: [] };
  for (const record of records) {
    if (filters.topic && record.topic !== filters.topic) continue;
    const view = evaluateRecord(record, now, options);
    (view.showAsCurrent ? groups.current : groups.needsAttention).push(view);
  }
  return groups;
}

// ---------------------------------------------------------------- application journey

const JOURNEY = Object.freeze([
  { n: 1, recordId: 'psg-application-journey', field: 'step1Apply', text: 'Apply on the national portal with your electricity consumer account number.' },
  { n: 2, recordId: 'psg-application-journey', field: 'step2Feasibility', text: 'Feasibility: up to 10 kW is deemed accepted, but some States still ask for documents.' },
  { n: 3, recordId: 'psg-vendor-registration', field: 'vendorOnly', text: 'Choose a vendor who is registered on the portal and agree the design and price with them.' },
  { n: 4, recordId: 'psg-application-journey', field: 'step3Install', text: 'After installation, update the system details and photographs on the portal.' },
  { n: 5, recordId: 'psg-application-journey', field: 'step4Inspect', text: 'The electricity company inspects and approves, sends back for correction, or rejects with reasons.' },
  { n: 6, recordId: 'psg-application-journey', field: 'step5Meter', text: 'The company installs the meter and the metering agreement is signed.' },
  { n: 7, recordId: 'psg-application-journey', field: 'step6Token', text: 'Redeem the e-token on your portal profile. Give bank proof on the official portal only.' },
]);

/**
 * The numbered journey. A step carries its source only when the underlying fact is shown; otherwise it is listed as withheld so the
 * reader is not given an unsourced step. No step says that an application window is open.
 */
export function applicationJourney(records, now, options = {}) {
  const o = withHosts(options);
  return JOURNEY.map((step) => {
    const record = records.find((r) => r.id === step.recordId);
    const fact = record?.facts?.[step.field];
    const ev = evaluateSupportFact(fact, now, o);
    return ev.shown
      ? { n: step.n, text: step.text, sourced: true, sourceUrl: fact.sourceUrl, locator: fact.locator, lastVerifiedOn: fact.lastVerifiedOn }
      : { n: step.n, text: step.text, sourced: false, withheld: ev.state };
  });
}

// ---------------------------------------------------------------- illustrative estimate

const ESTIMATE_KEYS = Object.freeze(['capacityKWp', 'region']);

function estimateFor(capacity, rates) {
  const first = Math.min(capacity, 2) * rates.first2kWp;
  const third = Math.min(Math.max(capacity - 2, 0), 1) * rates.thirdKWp;
  return Math.round(first + third);
}

/**
 * Illustrative arithmetic only. Applies the per-kWp rates printed in guideline section 5(h) to a household capacity. It does not
 * know the benchmark cost, any State top-up, whether the modules are domestically made, or whether the DISCOM will approve, so the
 * result is a ceiling on one printed rule and never a promise. Accepts only `capacityKWp` (a number from 0.5 to 3 or more) and
 * `region` from a fixed list; anything else is rejected so identifiers cannot be entered.
 */
export function estimateCfa(answers) {
  const extra = Object.keys(answers || {}).filter((k) => !ESTIMATE_KEYS.includes(k));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  const { capacityKWp, region } = answers || {};
  if (typeof capacityKWp !== 'number' || !Number.isFinite(capacityKWp) || capacityKWp < 0.5 || capacityKWp > 100) {
    throw new Error('capacityKWp must be a number from 0.5 to 100');
  }
  if (!REGIONS.includes(region)) throw new Error('region must be one of: ' + REGIONS.join(', '));
  const counted = Math.min(capacityKWp, CFA_RATES.cappedAtKWp);
  const standard = estimateFor(counted, CFA_RATES.standard);
  const special = estimateFor(counted, CFA_RATES.specialCategory);
  const out = {
    capacityKWp,
    capacityCountedKWp: counted,
    capNote: capacityKWp > CFA_RATES.cappedAtKWp ? 'The guideline gives no additional assistance beyond 3 kWp.' : null,
    region,
    amountRupees: region === 'special_category' ? special : region === 'other' ? standard : null,
    rangeRupees: region === 'unsure' ? { standard, specialCategory: special } : null,
    source: 'MNRE guideline section 5(h), rates per kWp. The portal and the electricity company decide the actual amount.',
    disclaimer: 'Illustrative only. Not an eligibility decision or a promise of money. Excludes any State top-up, needs domestically made modules and a DISCOM inspection, and the benchmark cost can be revised.',
  };
  return out;
}

/** Fixed questions to put to a vendor, each tied to a fact. A question is listed only while its fact is shown. */
const VENDOR_QUESTIONS = Object.freeze([
  { field: 'vendorOnly', ask: 'Are you registered on the national portal? Show me your portal profile.' },
  { field: 'vendorServices', ask: 'Will you repair and maintain the plant free for 5 years from commissioning, in writing?' },
  { field: 'agreement', ask: 'May I read the agreement before I sign, and does it match the sample in the guideline?' },
  { field: 'vendorProfile', ask: 'What are your quoted system specifications, price and rating on the portal?' },
]);

export function vendorChecklist(records, now, options = {}) {
  const o = withHosts(options);
  const rec = records.find((r) => r.id === 'psg-vendor-registration');
  return VENDOR_QUESTIONS
    .filter((q) => evaluateSupportFact(rec?.facts?.[q.field], now, o).shown)
    .map((q) => ({ ask: q.ask, basedOn: `psg-vendor-registration.${q.field}` }));
}

// ---------------------------------------------------------------- printable text

export function printableGuide(records, now, options = {}) {
  const lines = [`PM Surya Ghar household guide as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[0]}`];
  for (const record of records) {
    const v = evaluateRecord(record, now, options);
    lines.push(`- ${record.name} (${record.administeringBody}); ${v.benefitType}; ${v.programmeText}${v.reviewed ? '' : ' Awaiting maintainer review.'}`);
    lines.push(`    How to apply: ${record.application.route}; window status: not announced. ${record.application.note}`);
    for (const f of v.facts) {
      lines.push(`    ${f.field}: ${f.value} [${f.sourceUrl}; ${f.locator}; published ${f.publishedOn ?? 'not printed'}; verified ${f.lastVerifiedOn}]`);
    }
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  return lines;
}

/**
 * National Bioenergy Programme guide engine (#2517): household biogas, medium and community plants, commercial waste to energy,
 * the GOBARdhan successor scheme, and who to ask.
 *
 * A pure, dependency-free service over src/data/issue2517NationalBioenergyBiogasData.js. It holds no scheme facts. A fact is shown
 * only with an https official source, a locator, a short quote, valid dates (or an explicit "not printed" basis) and a last-verified
 * date inside the freshness limit. A record whose approved period has ended and has no official continuation source is shown as
 * `period_ended_continuation_unconfirmed`, never as current, and stale facts are withheld. No record shows an open application
 * window; the commercial route is shown as `closed`.
 *
 * Fact checks, programme status, dates and diffs are reused from the #2535 and #2346 engines; the State list is reused from #2465.
 * `classifyPlantSize` and `routeFinder` take only a number or a fixed choice, store nothing and never return "eligible".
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
import { istDay } from './issue2346ResearchFellowshipService.js';
import { STATES } from '../data/issue2465AssetEligibilityData.js';
import {
  BENEFIT_TYPES, SAFETY_WARNINGS, SIZE_BANDS, SCALES, CFA_TABLE_I, STATE_PIAS,
} from '../data/issue2517NationalBioenergyBiogasData.js';

export { diffRecords, PROGRAMME_STATUS, PROGRAMME_STATUS_TEXT, MAX_VERIFICATION_AGE_DAYS, TIMEZONE, BENEFIT_TYPES, SAFETY_WARNINGS, SIZE_BANDS, SCALES };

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

const CURRENT = [PROGRAMME_STATUS.IN_APPROVED_PERIOD, PROGRAMME_STATUS.CONTINUED, PROGRAMME_STATUS.NO_PERIOD];

/** Public view of one record: programme status, facts with provenance, withheld facts and the application route. */
export function evaluateRecord(record, now, options = {}) {
  const programme = evaluateProgrammeStatus(record, now, options);
  const facts = [];
  const withheld = [];
  for (const [field, fact] of Object.entries(record.facts || {})) {
    const ev = evaluateSupportFact(fact, now, options);
    if (ev.shown) facts.push(factView(field, fact, ev));
    else withheld.push({ field, state: ev.state, notes: ev.notes });
  }
  return {
    id: record.id,
    name: record.name,
    scale: record.scale,
    benefitType: record.benefitType,
    benefitTypeMeaning: BENEFIT_TYPES[record.benefitType] ?? null,
    administeringBody: record.administeringBody,
    geographicCoverage: record.geographicCoverage,
    programme,
    programmeText: PROGRAMME_STATUS_TEXT[programme.status],
    showAsCurrent: CURRENT.includes(programme.status),
    application: { ...record.application, windowStatus: record.application.windowStatus === 'closed' ? 'closed' : 'not_announced' },
    facts,
    withheld,
    reviewed: record.reviewStatus === 'approved',
    warnings: SAFETY_WARNINGS,
  };
}

/** Records grouped by what may be said about them. Only `current` may be presented as running now. */
export function listRecords(records, now, filters = {}, options = {}) {
  const groups = { current: [], endedUnconfirmed: [], needsAttention: [] };
  for (const record of records) {
    if (filters.scale && record.scale !== filters.scale) continue;
    const view = evaluateRecord(record, now, options);
    if (view.showAsCurrent) groups.current.push(view);
    else if (view.programme.status === PROGRAMME_STATUS.ENDED_UNCONFIRMED) groups.endedUnconfirmed.push(view);
    else groups.needsAttention.push(view);
  }
  return groups;
}

// ---------------------------------------------------------------- household versus commercial

/**
 * Which route a plant size belongs to, from the printed boundaries: up to 25 cubic metres a day is a small plant, above 25 up to
 * 2500 is a medium plant, and both are under the Biogas Programme; above 2500 is outside it and is the commercial waste-to-energy
 * route. Accepts only a number of cubic metres of biogas a day.
 */
export function classifyPlantSize(m3PerDay) {
  if (typeof m3PerDay !== 'number' || !Number.isFinite(m3PerDay) || m3PerDay <= 0 || m3PerDay > 1000000) {
    throw new Error('m3PerDay must be a positive number up to 1000000');
  }
  const base = { m3PerDay, note: 'Indicative only. This is not an eligibility decision; the State agency decides.' };
  if (m3PerDay <= SIZE_BANDS.smallMaxM3PerDay) return { ...base, route: 'household_small_plant', recordId: 'nbp-household-biogas', individualApplies: true };
  if (m3PerDay <= SIZE_BANDS.mediumMaxM3PerDay) return { ...base, route: 'community_or_farm_medium_plant', recordId: 'nbp-medium-community-biogas', individualApplies: false };
  return { ...base, route: 'commercial_waste_to_energy', recordId: 'nbp-waste-to-energy-commercial', individualApplies: false };
}

/** Closed-choice router. Returns the record for a scale with its programme status, never an eligibility decision. */
export function routeFinder(records, now, scale, options = {}) {
  if (!SCALES.includes(scale)) throw new Error('scale must be one of: ' + SCALES.join(', '));
  const record = records.find((r) => r.scale === scale);
  const view = evaluateRecord(record, now, options);
  return {
    scale,
    recordId: view.id,
    name: view.name,
    programmeStatus: view.programme.status,
    programmeText: view.programmeText,
    showAsCurrent: view.showAsCurrent,
    windowStatus: view.application.windowStatus,
    howToApply: view.application.note,
    disclaimer: 'Indicative only. This is not an eligibility decision and not an offer of a subsidy.',
  };
}

// ---------------------------------------------------------------- subsidy table and State agency

/**
 * The printed Table-I amounts, only while the `cfa` fact is shown. Band labels are as printed on the portal, and the corrigendum
 * relabels them, so the table says to confirm the band. It returns the numbers as printed and does not choose a row for anyone.
 */
export function cfaTable(records, now, options = {}) {
  const rec = records.find((r) => r.id === 'nbp-household-biogas');
  const cfa = evaluateSupportFact(rec?.facts?.cfa, now, options);
  if (!cfa.shown) return { shown: false, state: cfa.state };
  const note = evaluateSupportFact(rec.facts.sizeBands, now, options);
  return {
    shown: true,
    bandsAsPrinted: CFA_TABLE_I.bandsAsPrinted,
    rowsRupeesPerPlant: CFA_TABLE_I.rows,
    sourceUrl: rec.facts.cfa.sourceUrl,
    locator: rec.facts.cfa.locator,
    lastVerifiedOn: rec.facts.cfa.lastVerifiedOn,
    bandCaveat: note.shown ? rec.facts.sizeBands.value : 'Confirm the size band with the State agency.',
    programmeNote: 'The Phase-I period ended on 31 March 2026 and no source read says it continues; these amounts are historical until the State agency confirms.',
  };
}

/** The State agency name as printed on the portal help-desk page. Only a listed State or Union Territory name is accepted. */
export function piaForState(state) {
  if (!STATES.includes(state)) throw new Error('state must be one of the listed States and Union Territories');
  const row = STATE_PIAS.find((r) => r.state === state);
  if (!row) {
    return { state, listed: false, note: 'No agency is printed for this State or Union Territory on the help-desk page. Ask the MNRE Biogas Division (see record nbp-state-pias-and-help).' };
  }
  return {
    state,
    listed: true,
    agencyAsPrinted: row.agency,
    sourceUrl: row.sourceUrl,
    locator: row.locator,
    lastVerifiedOn: row.lastVerifiedOn,
    note: 'Name as printed; the page also gives address and phone numbers. Contact the agency yourself and do not pay anyone for a target or a plant.',
  };
}

// ---------------------------------------------------------------- printable text

export function printableGuide(records, now, options = {}) {
  const lines = [`National Bioenergy Programme guide as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[0]}`];
  for (const record of records) {
    const v = evaluateRecord(record, now, options);
    lines.push(`- ${record.name} (${record.administeringBody}); ${v.benefitType}; ${v.programmeText}${v.reviewed ? '' : ' Awaiting maintainer review.'}`);
    lines.push(`    How to apply: ${record.application.route}; window status: ${v.application.windowStatus.replace('_', ' ')}. ${record.application.note}`);
    for (const f of v.facts) {
      lines.push(`    ${f.field}: ${f.value} [${f.sourceUrl}; ${f.locator}; published ${f.publishedOn ?? 'not printed'}; verified ${f.lastVerifiedOn}]`);
    }
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  return lines;
}

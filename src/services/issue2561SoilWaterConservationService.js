/**
 * Soil and water conservation support guide for farmers under WDC-PMKSY 2.0 (#2561).
 *
 * A pure, dependency-free layer over src/data/issue2561SoilWaterConservationData.js. It holds no scheme facts beyond the
 * percentages and per-hectare norms that are checked, in the tests, against the quotes in the records. Fact checks, programme status
 * (ended / continued / stale), record views and version diffs are reused from the #2535 engine (which reuses #2346). New here:
 * a farmer-contribution lookup with an arithmetic illustration, a per-hectare project cap helper, and an office ladder. All inputs
 * are fixed choices or numbers; nothing is stored or sent, nothing returns an eligibility decision, and nothing says a farmer may
 * start work first and claim later.
 */

import {
  PROGRAMME_STATUS,
  evaluateRecord,
  evaluateProgrammeStatus,
  evaluateSupportFact,
  listRecords,
  diffRecords,
  MAX_VERIFICATION_AGE_DAYS,
  TIMEZONE,
} from './issue2535HandloomHandicraftSupportService.js';
import { istDay } from './issue2346ResearchFellowshipService.js';
import { ACTIVITY_KINDS, AREA_KINDS, BENEFIT_TYPES, FARMER_CATEGORIES, SAFETY_WARNINGS } from '../data/issue2561SoilWaterConservationData.js';

export { PROGRAMME_STATUS, evaluateRecord, evaluateProgrammeStatus, evaluateSupportFact, listRecords, diffRecords, MAX_VERIFICATION_AGE_DAYS, TIMEZONE, BENEFIT_TYPES, ACTIVITY_KINDS, AREA_KINDS, FARMER_CATEGORIES, SAFETY_WARNINGS };

/** Per-hectare project unit cost norms, rupees, as printed in guidelines para 20.6.1 (plain; hilly and difficult). */
export const UNIT_COST_PER_HA = Object.freeze({ plain: 22000, hilly_or_difficult: 28000 });

/** Contribution percentages (of cost) as printed in guidelines paras 26.1 and 26.9. null means the text read does not say. */
const CONTRIBUTION_PERCENT = Object.freeze({
  soil_and_water_conservation_works: Object.freeze({ general: 10, sc_st: 5, small_or_marginal_not_sc_st: 5 }),
  individual_livelihood_activity: Object.freeze({ general: 20, sc_st: 10, small_or_marginal_not_sc_st: null }),
});

const RECORD_FOR_ACTIVITY = Object.freeze({ soil_and_water_conservation_works: 'nrmContribution', individual_livelihood_activity: 'livelihoodShare' });

const isMoney = (n) => typeof n === 'number' && Number.isFinite(n) && n > 0;

/**
 * Farmer contribution for an activity kind and farmer category. Returns the printed percentage with its source, or null with a
 * reason when the text read does not say. When `estimatedCostRupees` (a number) is given, adds the arithmetic share as an
 * illustration only: the real estimate comes from the project. Withheld when the source fact is stale.
 */
export function contributionFor(records, answers, now, options = {}) {
  const extra = Object.keys(answers || {}).filter((k) => !['activityKind', 'farmerCategory', 'estimatedCostRupees'].includes(k));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  const { activityKind, farmerCategory, estimatedCostRupees } = answers || {};
  if (!ACTIVITY_KINDS.includes(activityKind)) throw new Error('activityKind must be one of: ' + ACTIVITY_KINDS.join(', '));
  if (!FARMER_CATEGORIES.includes(farmerCategory)) throw new Error('farmerCategory must be one of: ' + FARMER_CATEGORIES.join(', '));
  if (estimatedCostRupees !== undefined && !isMoney(estimatedCostRupees)) throw new Error('estimatedCostRupees must be a positive number');
  const rec = records.find((r) => r.id === 'wdc-farmer-contribution');
  const status = evaluateProgrammeStatus(rec, now, options).status;
  const fact = rec.facts[RECORD_FOR_ACTIVITY[activityKind]];
  const ev = evaluateSupportFact(fact, now, options);
  const percent = ev.shown ? CONTRIBUTION_PERCENT[activityKind][farmerCategory] : null;
  const out = {
    asOf: istDay(now),
    activityKind,
    farmerCategory,
    percentOfCost: percent,
    reason: !ev.shown ? `source fact ${ev.state}` : percent === null ? 'the guidelines read do not state a share for this category' : null,
    programmeStatus: status,
    showAsCurrent: [PROGRAMME_STATUS.IN_APPROVED_PERIOD, PROGRAMME_STATUS.CONTINUED, PROGRAMME_STATUS.NO_PERIOD].includes(status),
    source: ev.shown ? { sourceUrl: fact.sourceUrl, locator: fact.locator, quote: fact.quote, lastVerifiedOn: fact.lastVerifiedOn } : null,
    caveat: 'Percentage from the 2021 guidelines. Confirm with the district Watershed Cell; one annexure words the SC/ST share differently. It is paid into the village Watershed Development Fund.',
    warnings: SAFETY_WARNINGS,
  };
  if (percent !== null && estimatedCostRupees !== undefined) {
    out.illustration = { estimatedCostRupees, farmerShareRupees: Math.round((estimatedCostRupees * percent) / 100), note: 'Arithmetic illustration only. The real estimate comes from the project plan.' };
  }
  return out;
}

/** The ceiling on project money for one individual livelihood activity per hectare: twice the unit cost norm (para 26.9). Numbers only. */
export function individualActivityCapPerHa(areaKind) {
  if (!AREA_KINDS.includes(areaKind)) throw new Error('areaKind must be one of: ' + AREA_KINDS.join(', '));
  return { areaKind, unitCostPerHaRupees: UNIT_COST_PER_HA[areaKind], projectMoneyCapPerHaRupees: 2 * UNIT_COST_PER_HA[areaKind], note: 'Cap on project money per hectare for individual livelihood activities under para 26.9; it is not an amount payable to a farmer.' };
}

/** Where to ask, in order. A level is included only when its fact may be shown on `now`. The order is built from the offices the guidelines name. */
export const OFFICE_LADDER = Object.freeze([
  { level: 1, office: 'Gram Panchayat and the Watershed Committee set up by the Gram Sabha', recordId: 'wdc-project-selection-and-route', field: 'gramSabha' },
  { level: 2, office: 'District Watershed Cell cum Data Centre (WCDC), chaired by the District Collector or Deputy Commissioner', recordId: 'wdc-project-selection-and-route', field: 'districtCell' },
  { level: 3, office: 'State Level Nodal Agency for watershed development', recordId: 'wdc-project-selection-and-route', field: 'stateSanction' },
  { level: 4, office: 'Department of Land Resources portal Contact Us (list of State nodal agency co-ordinators)', recordId: 'wdc-project-selection-and-route', field: 'portalContacts' },
]);

export function officeLadder(records, now, options = {}) {
  const levels = [];
  const withheld = [];
  for (const l of OFFICE_LADDER) {
    const rec = records.find((r) => r.id === l.recordId);
    const fact = rec.facts[l.field];
    const ev = evaluateSupportFact(fact, now, options);
    if (!ev.shown) {
      withheld.push({ level: l.level, state: ev.state, notes: ev.notes });
      continue;
    }
    const status = evaluateProgrammeStatus(rec, now, options).status;
    levels.push({
      level: l.level,
      office: l.office,
      programmeStatus: status,
      showAsCurrent: [PROGRAMME_STATUS.IN_APPROVED_PERIOD, PROGRAMME_STATUS.CONTINUED, PROGRAMME_STATUS.NO_PERIOD].includes(status),
      sourceUrl: fact.sourceUrl,
      locator: fact.locator,
      quote: fact.quote,
      lastVerifiedOn: fact.lastVerifiedOn,
    });
  }
  return { asOf: istDay(now), levels, withheld, disclaimer: 'Built from offices the guidelines name. No individual application form, fee or toll-free number was found.', warnings: SAFETY_WARNINGS };
}

/** Plain-text guide. Each line carries its source and dates; nothing is called current unless verified as such. */
export function printableGuide(records, now, options = {}) {
  const lines = [`Soil and water conservation support guide as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[0]}`];
  for (const record of records) {
    const v = evaluateRecord(record, now, options);
    lines.push(`- ${record.name} (${record.administeringBody}); ${v.benefitType}; ${v.programmeText}${v.reviewed ? '' : ' Awaiting maintainer review.'}`);
    lines.push(`    Route: ${record.application.route}; ${record.application.note}`);
    for (const f of v.facts) lines.push(`    ${f.field}: ${f.value} [${f.sourceUrl}; ${f.locator}; published ${f.publishedOn ?? 'not printed'}; verified ${f.lastVerifiedOn}]`);
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  return lines;
}

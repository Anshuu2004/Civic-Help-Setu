/**
 * Household and community biogas process guide (#2537).
 *
 * A pure, dependency-free layer over src/data/issue2537BiogasHouseholdCommunityProcessData.js. It holds no scheme facts.
 * Fact checks, programme status (ended / continued / stale), record views and version diffs are reused from the #2535 engine, which
 * in turn reuses #2346; nothing is copied. What is new here: a numbered journey assembled only from facts that may be shown, a
 * stage finder, a size-routing helper that separates household plants from medium and commercial ones, and a warranty-period
 * helper. Nothing here sends or stores user data, and nothing returns an eligibility decision.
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
import { BENEFIT_TYPES, CATEGORIES, SAFETY_WARNINGS, STAGES } from '../data/issue2537BiogasHouseholdCommunityProcessData.js';

export { PROGRAMME_STATUS, evaluateRecord, evaluateProgrammeStatus, evaluateSupportFact, listRecords, diffRecords, MAX_VERIFICATION_AGE_DAYS, TIMEZONE, BENEFIT_TYPES, CATEGORIES, SAFETY_WARNINGS, STAGES };

/** Boundaries read from the guideline: small plants up to 25, medium plants above 25 to 2,500 cubic metres of biogas a day. */
export const SIZE_LIMITS = Object.freeze({ smallMax: 25, mediumMax: 2500 });

/**
 * Journey order: which record and fact field supply each numbered step. The text is a short instruction; the proof sits in the fact.
 */
export const HOUSEHOLD_JOURNEY = Object.freeze([
  { step: 1, recordId: 'biogas-programme-help-desk', field: 'stateAgencyList', text: 'Find your State Programme Implementing Agency on the official help-desk page and ask whether targets exist for you.' },
  { step: 2, recordId: 'biogas-household-apply', field: 'applyChannel', text: 'Register your interest on the MNRE biogas portal or app, or through the State agency. The agency processes applications after targets are allocated.' },
  { step: 3, recordId: 'biogas-household-apply', field: 'verification', text: 'Be available for verification with the details you registered. Show originals only to the verifying officer.' },
  { step: 4, recordId: 'biogas-household-installation', field: 'approvedModels', text: 'Accept only an MNRE-approved plant model installed through the agency or an installer it identified.' },
  { step: 5, recordId: 'biogas-household-installation', field: 'commissioningMeaning', text: 'Do not treat the plant as complete until pipeline, stove, gas generation and the Completion Certificate are in place.' },
  { step: 6, recordId: 'biogas-household-subsidy-payment', field: 'paidAfterCommissioning', text: 'The subsidy is credited after commissioning; you pay the rest of the cost.' },
  { step: 7, recordId: 'biogas-household-warranty-complaint', field: 'userCard', text: 'Keep the Biogas User\'s Service-cum-Warranty Card for the five-year free warranty.' },
  { step: 8, recordId: 'biogas-household-warranty-complaint', field: 'complaintPortal', text: 'If the plant stops working, complain to the installer or agency, or on the biogas portal.' },
]);

/** Numbered steps for a household plant. A step is included only when its fact may be shown on `now`; others are listed as withheld. */
export function householdJourney(records, now, options = {}) {
  const steps = [];
  const withheld = [];
  for (const j of HOUSEHOLD_JOURNEY) {
    const rec = records.find((r) => r.id === j.recordId);
    const fact = rec?.facts?.[j.field];
    const ev = evaluateSupportFact(fact, now, options);
    if (!ev.shown) {
      withheld.push({ step: j.step, state: ev.state, notes: ev.notes });
      continue;
    }
    const status = evaluateProgrammeStatus(rec, now, options).status;
    steps.push({
      step: j.step,
      text: j.text,
      programmeStatus: status,
      showAsCurrent: [PROGRAMME_STATUS.IN_APPROVED_PERIOD, PROGRAMME_STATUS.CONTINUED, PROGRAMME_STATUS.NO_PERIOD].includes(status),
      sourceUrl: fact.sourceUrl,
      locator: fact.locator,
      quote: fact.quote,
      lastVerifiedOn: fact.lastVerifiedOn,
    });
  }
  return { asOf: istDay(now), steps, withheld, warnings: SAFETY_WARNINGS };
}

/** Records for one stage of the journey (for example `complaint`). */
export function recordsForStage(records, stage) {
  if (!STAGES.includes(stage)) throw new Error('stage must be one of: ' + STAGES.join(', '));
  return records.filter((r) => r.stage === stage);
}

/**
 * Routes a plant size, in cubic metres of biogas a day, to the right kind of guide. It accepts a number only. It never says that a
 * person is eligible: it says which part of the guideline describes a plant of that size.
 */
export function routeBySize(sizeM3PerDay) {
  if (typeof sizeM3PerDay !== 'number' || !Number.isFinite(sizeM3PerDay) || sizeM3PerDay <= 0) throw new Error('size must be a positive number of cubic metres a day');
  if (sizeM3PerDay <= SIZE_LIMITS.smallMax) {
    return { category: 'household_small_plant', recordIds: ['biogas-household-apply', 'biogas-household-installation', 'biogas-household-subsidy-payment', 'biogas-household-warranty-complaint'], note: 'Described in the small-plant (1 to 25 cubic metres) part of the guidelines.' };
  }
  if (sizeM3PerDay <= SIZE_LIMITS.mediumMax) {
    return { category: 'community_or_farm_medium_plant', recordIds: ['biogas-community-medium-plant'], note: 'Described in the medium-plant part of the guidelines. The process is agency-led, not a household form.' };
  }
  return { category: 'outside_biogas_programme_size_range', recordIds: [], note: 'Above 2,500 cubic metres a day is outside the sizes in these guidelines. See the separate waste-to-energy records (#2517) and ask the official office.' };
}

/**
 * The guideline's warranty is five years from commissioning. Given years since commissioning (a number), says whether that is inside
 * the five years. It does not judge whether a given repair is covered; that is for the installer or State agency.
 */
export function warrantyWindow(yearsSinceCommissioning) {
  if (typeof yearsSinceCommissioning !== 'number' || !Number.isFinite(yearsSinceCommissioning) || yearsSinceCommissioning < 0) throw new Error('years must be a number of zero or more');
  const inside = yearsSinceCommissioning <= 5;
  return {
    insideFiveYearWarranty: inside,
    text: inside
      ? 'Inside the five-year free warranty period stated in the guidelines. Contact the installer or State agency, and keep your warranty card.'
      : 'Past the five-year warranty period stated in the guidelines. MNRE gives no repair money for non-functional plants; ask the State agency what is available.',
  };
}

/** Plain-text guide. Each line carries its source and dates; nothing is called current unless verified as such. */
export function printableGuide(records, now, options = {}) {
  const lines = [`Biogas household and community process guide as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[0]}`];
  for (const record of records) {
    const v = evaluateRecord(record, now, options);
    lines.push(`- ${record.name} (${record.administeringBody}); ${v.benefitType}; ${v.programmeText}${v.reviewed ? '' : ' Awaiting maintainer review.'}`);
    lines.push(`    How to apply: ${record.application.route}; ${record.application.note}`);
    for (const f of v.facts) lines.push(`    ${f.field}: ${f.value} [${f.sourceUrl}; ${f.locator}; published ${f.publishedOn ?? 'not printed'}; verified ${f.lastVerifiedOn}]`);
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  return lines;
}

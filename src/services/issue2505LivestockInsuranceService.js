/**
 * Livestock insurance subsidy guide engine (#2505).
 *
 * A pure, dependency-free service over src/data/issue2505LivestockInsuranceData.js. It holds no scheme facts. Fact checks, programme
 * status and record views are reused from the #2535 support engine (which itself reuses the #2346 engine); this file adds only what is
 * specific to livestock insurance: a state/UT lookup, a premium-share splitter and a cattle-unit cap check. Nothing here sends or
 * stores user data. No function returns an eligibility decision or a premium quote.
 */

import * as base from './issue2535HandloomHandicraftSupportService.js';
import { istDay } from './issue2346ResearchFellowshipService.js';
import { LIVESTOCK_INSURANCE_RECORDS, REGION_SPLITS, SAFETY_WARNINGS, STATES_AND_UTS, NOT_READ } from '../data/issue2505LivestockInsuranceData.js';

const { PROGRAMME_STATUS, diffRecords, MAX_VERIFICATION_AGE_DAYS, TIMEZONE } = base;
export { PROGRAMME_STATUS, diffRecords, MAX_VERIFICATION_AGE_DAYS, TIMEZONE };

/**
 * sansad.in is Parliament's own site (Lok Sabha answers) and is not under gov.in or nic.in, so it is added as an accepted host here.
 * Maintainer to confirm before approval. All other hosts follow the #2346 default list.
 */
export const EXTRA_HOSTS = Object.freeze(['sansad.in']);
const withHosts = (options = {}) => ({ extraHosts: EXTRA_HOSTS, ...options });
export const evaluateSupportFact = (fact, now, options) => base.evaluateSupportFact(fact, now, withHosts(options));
export const evaluateProgrammeStatus = (record, now, options) => base.evaluateProgrammeStatus(record, now, withHosts(options));
export const evaluateRecord = (record, now, options) => base.evaluateRecord(record, now, withHosts(options));
export const listRecords = (records, now, filters, options) => base.listRecords(records, now, filters, withHosts(options));

const FARMER_PERCENT = 15;
const CATTLE_UNIT_CAP = Object.freeze({ standard: 10, pig_rabbit: 5 });
export const SPECIES_GROUPS = Object.freeze(Object.keys(CATTLE_UNIT_CAP));
export const REGIONS = Object.freeze(Object.keys(REGION_SPLITS));
export const NEEDS = Object.freeze(['premium-subsidy', 'tagging', 'valuation']);

const toPaise = (rupees) => {
  const n = Number(rupees);
  if (!Number.isFinite(n) || n <= 0 || n > 10_000_000) throw new Error('premium must be a positive number of rupees (at most 1,00,00,000)');
  return Math.round(n * 100);
};
const rupees = (paise) => paise / 100;

/**
 * Splits a premium amount the user read on their own quote into the farmer share (15%) and the Centre/State shares of the rest, using
 * the funding pattern the data records. Whole paise arithmetic, with the remainder going to the State so the parts add up. This is an
 * illustration, not a quote: the insurer and the State notice decide the real amount, and a State may differ (see the state lookup).
 */
export function splitPremium({ premiumRupees, region }) {
  if (!REGIONS.includes(region)) throw new Error('region must be one of: ' + REGIONS.join(', '));
  const total = toPaise(premiumRupees);
  const farmer = Math.round((total * FARMER_PERCENT) / 100);
  const government = total - farmer;
  const split = REGION_SPLITS[region];
  const central = Math.round((government * split.central) / 100);
  const state = government - central;
  return {
    region,
    regionLabel: split.label,
    premium: rupees(total),
    farmerShare: rupees(farmer),
    centralShare: rupees(central),
    stateShare: rupees(state),
    fundingPattern: `${split.central}:${split.state} of the remaining ${100 - FARMER_PERCENT}%`,
    disclaimer: 'Illustration only, worked from the funding pattern in the guideline. It is not a quote and not a promise of subsidy. The insurer and your State notice decide the real amount.',
  };
}

/**
 * Checks a count of cattle units against the subsidy cap. The user supplies cattle units, not a free-text animal list. One cattle unit
 * is 10 small animals (sheep, goat, pig, rabbit) per the PIB text; how many units a single large animal counts for was not read, so
 * this function never converts animals to units for large animals.
 */
export function checkCattleUnitCap({ cattleUnits, speciesGroup }) {
  if (!SPECIES_GROUPS.includes(speciesGroup)) throw new Error('speciesGroup must be one of: ' + SPECIES_GROUPS.join(', '));
  const n = Number(cattleUnits);
  if (!Number.isFinite(n) || n < 0 || n > 10_000) throw new Error('cattleUnits must be a number from 0 to 10000');
  const cap = CATTLE_UNIT_CAP[speciesGroup];
  const withinCap = n <= cap;
  return {
    cap,
    cattleUnits: n,
    withinSubsidyCap: withinCap,
    extra: withinCap ? 0 : n - cap,
    message: withinCap
      ? `Within the cap of ${cap} cattle units per household for this group. This is not a confirmation of subsidy.`
      : `Above the cap of ${cap} cattle units. The guideline allows insuring more by paying the full premium for the extra animals without subsidy.`,
  };
}

/** Small animals to cattle units using the printed definition 1 cattle unit = 10 small animals. */
export function smallAnimalsToCattleUnits(count) {
  const n = Number(count);
  if (!Number.isInteger(n) || n < 0 || n > 100_000) throw new Error('count must be a whole number from 0 to 100000');
  return n / 10;
}

/**
 * What is recorded for one State or UT. The central record always applies as the base; a state record is returned only when one was read.
 * A State without a record says so; it never inherits another State's figures.
 */
export function stateGuide(state, now, records = LIVESTOCK_INSURANCE_RECORDS, options = {}) {
  if (!STATES_AND_UTS.includes(state)) throw new Error('state must be one of the 36 States/UTs in the list');
  const central = records.filter((r) => r.scope === 'central').map((r) => evaluateRecord(r, now, options));
  const own = records.filter((r) => r.scope === 'state' && r.state === state).map((r) => evaluateRecord(r, now, options));
  return {
    state,
    asOf: istDay(now),
    central,
    stateRecords: own,
    stateRecordStatus: own.length ? 'state_record_read' : 'no_state_record_read',
    advice: own.length
      ? 'A State record was read. Where it differs from the central text, the State notification applies in that State.'
      : 'No State notification was read for this State. Ask the State Animal Husbandry Department which insurer and rate apply and whether the central pattern is used unchanged.',
    notRead: NOT_READ,
    warnings: SAFETY_WARNINGS,
  };
}

const ANSWER_KEYS = Object.freeze(['need']);

/** Indicative relevance from a fixed list of needs only. Never an eligibility decision. */
export function indicativeMatches(records, answers) {
  const extra = Object.keys(answers || {}).filter((k) => !ANSWER_KEYS.includes(k));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  const { need } = answers || {};
  if (!NEEDS.includes(need)) throw new Error('need must be one of: ' + NEEDS.join(', '));
  return records.map((r) => ({
    id: r.id,
    name: r.name,
    relevance: r.assetTypes.includes(need) ? 'may_be_relevant' : 'not_matching',
    disclaimer: 'Indicative only. This is not an eligibility decision; read the official guideline and ask the State Animal Husbandry Department.',
  }));
}

/** Plain-text lines with source, locator and dates on every fact. Ended or unverified records are not called current. */
export function printableGuide(records, now, options = {}) {
  const lines = [`Livestock insurance subsidy guide as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[0]}`];
  for (const record of records) {
    const v = evaluateRecord(record, now, options);
    lines.push(`- ${record.name} (${record.administeringBody}); ${v.benefitType}; ${v.programmeText}${v.reviewed ? '' : ' Awaiting maintainer review.'}`);
    lines.push(`    How to apply: ${record.application.route}; self-registration: ${record.application.selfRegistration}; application window: ${record.application.status}. ${record.application.note}`);
    for (const f of v.facts) lines.push(`    ${f.field}: ${f.value} [${f.sourceUrl}; ${f.locator}; published ${f.publishedOn ?? 'not printed'}; verified ${f.lastVerifiedOn}]`);
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  for (const n of NOT_READ) lines.push(`Not read: ${n}`);
  return lines;
}

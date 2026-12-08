/**
 * Rashtriya Gokul Mission guide engine (#2506).
 *
 * A pure, dependency-free service over src/data/issue2506RashtriyaGokulMissionData.js. It holds no scheme facts. Fact checks, programme
 * status and record views are reused from the #2535 support engine (which reuses #2346). This file adds what is specific to the
 * mission: the split between farmer-facing benefits and institution-only infrastructure, and two small illustrations worked from
 * printed rules. Nothing here sends or stores user data. No function returns an eligibility decision or a price quote.
 */

import * as base from './issue2535HandloomHandicraftSupportService.js';
import { istDay } from './issue2346ResearchFellowshipService.js';
import { AUDIENCES, NOT_READ, PROGRAMME_NOTES, RGM_RECORDS, SAFETY_WARNINGS } from '../data/issue2506RashtriyaGokulMissionData.js';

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

export const NEEDS = Object.freeze(['ai-service', 'sex-sorted-semen', 'ivf', 'loan', 'heifer', 'infrastructure']);
const SEMEN_ASSISTANCE_PERCENT = 50;
const IVF_INCENTIVE_RUPEES = 5000;

/**
 * Separates what a dairy farmer can ask for from what only institutions receive. Each record view carries `audience`. Records that
 * are not currently verified are still placed in their group but flagged by `showAsCurrent`.
 */
export function listByAudience(records, now, options = {}) {
  const groups = { farmerFacing: [], infrastructure: [] };
  for (const record of records) {
    const view = { ...evaluateRecord(record, now, options), audience: record.audience };
    if (record.audience === AUDIENCES.farmer) groups.farmerFacing.push(view);
    else groups.infrastructure.push(view);
  }
  return groups;
}

/**
 * Illustration of the sex-sorted semen assistance: the guideline says assistance of "up to 50%" of the cost. The user enters a price they
 * were quoted. The result is the most the assistance could be, never a promise; the guideline read gives no price per dose.
 */
export function sexSortedSemenAssistance({ costPerDoseRupees, doses }) {
  const cost = Number(costPerDoseRupees);
  const n = Number(doses);
  if (!Number.isFinite(cost) || cost <= 0 || cost > 100_000) throw new Error('costPerDoseRupees must be a positive number up to 100000');
  if (!Number.isInteger(n) || n < 1 || n > 1000) throw new Error('doses must be a whole number from 1 to 1000');
  const totalPaise = Math.round(cost * 100) * n;
  const maxAssistance = Math.floor((totalPaise * SEMEN_ASSISTANCE_PERCENT) / 100);
  return {
    totalCost: totalPaise / 100,
    assistanceAtMost: maxAssistance / 100,
    farmerPaysAtLeast: (totalPaise - maxAssistance) / 100,
    assistancePercentCeiling: SEMEN_ASSISTANCE_PERCENT,
    disclaimer: 'Illustration only. The guideline says assistance "up to" 50% of the cost and does not state the price per dose. The implementing agency decides the actual amount.',
  };
}

/**
 * Rs 5000 per assured pregnancy, as the Lok Sabha answer of 4 August 2026 states. The count is entered by the user; conditions for
 * the incentive were not read, so the result is labelled as the stated rate times the count, not as an entitlement.
 */
export function ivfIncentiveAtRate({ assuredPregnancies }) {
  const n = Number(assuredPregnancies);
  if (!Number.isInteger(n) || n < 0 || n > 10_000) throw new Error('assuredPregnancies must be a whole number from 0 to 10000');
  return {
    assuredPregnancies: n,
    statedRatePerPregnancy: IVF_INCENTIVE_RUPEES,
    amountAtStatedRate: n * IVF_INCENTIVE_RUPEES,
    disclaimer: 'The stated rate multiplied by your count. Conditions and the payment route were not read, so this is not an entitlement.',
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
    audience: r.audience,
    relevance: r.assetTypes.includes(need) ? 'may_be_relevant' : 'not_matching',
    disclaimer: 'Indicative only. This is not an eligibility decision; read the official guideline and ask the State Animal Husbandry Department.',
  }));
}

/** Plain-text lines with source, locator and dates on every fact. */
export function printableGuide(records, now, options = {}) {
  const lines = [`Rashtriya Gokul Mission guide as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[0]}`];
  for (const record of records) {
    const v = evaluateRecord(record, now, options);
    lines.push(`- [${record.audience}] ${record.name} (${record.administeringBody}); ${v.benefitType}; ${v.programmeText}${v.reviewed ? '' : ' Awaiting maintainer review.'}`);
    lines.push(`    How to apply: ${record.application.route}; self-registration: ${record.application.selfRegistration}; application window: ${record.application.status}. ${record.application.note}`);
    for (const f of v.facts) lines.push(`    ${f.field}: ${f.value} [${f.sourceUrl}; ${f.locator}; published ${f.publishedOn ?? 'not printed'}; verified ${f.lastVerifiedOn}]`);
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  for (const n of PROGRAMME_NOTES) lines.push(`Programme note: ${n.value} [${n.sourceUrl}; ${n.locator}]`);
  for (const n of NOT_READ) lines.push(`Not read: ${n}`);
  return lines;
}

export { RGM_RECORDS };

/**
 * Rashtriya Gokul Mission access-and-cost guide engine (#2526).
 *
 * A pure, dependency-free service over src/data/issue2526GokulMissionAccessGuideData.js. It holds no scheme facts. Fact checks,
 * programme status and record views are reused from the #2535 support engine (which reuses #2346). This file adds what is specific to
 * reaching the services: a per-service cost view and numbered journey, and a State lookup of breeding infrastructure on record. It
 * never gives a telephone number (none was read), never says a person qualifies and never says a payment will be made. Nothing here
 * sends or stores user data.
 */

import * as base from './issue2535HandloomHandicraftSupportService.js';
import { istDay } from './issue2346ResearchFellowshipService.js';
import { ACCESS_RECORDS, NOT_READ, PROGRAMME_NOTES, SAFETY_WARNINGS, SERVICES, STATES_AND_UTS } from '../data/issue2526GokulMissionAccessGuideData.js';

const { PROGRAMME_STATUS, diffRecords, MAX_VERIFICATION_AGE_DAYS, TIMEZONE } = base;
export { PROGRAMME_STATUS, diffRecords, MAX_VERIFICATION_AGE_DAYS, TIMEZONE, SERVICES };

/**
 * sansad.in is Parliament's own site (Lok Sabha answers) and is not under gov.in or nic.in, so it is added as an accepted host here.
 * Maintainer to confirm before approval. All other hosts follow the #2346 default list.
 */
export const EXTRA_HOSTS = Object.freeze(['sansad.in']);
const withHosts = (options = {}) => ({ extraHosts: EXTRA_HOSTS, ...options });
export const evaluateSupportFact = (fact, now, options) => base.evaluateSupportFact(fact, now, withHosts(options));
export const evaluateProgrammeStatus = (record, now, options) => base.evaluateProgrammeStatus(record, now, withHosts(options));
export const evaluateRecord = (record, now, options) => base.evaluateRecord(record, now, withHosts(options));

const byId = (records, id) => records.find((r) => r.id === id);

/** For each service: the record and fact fields that answer "what do I pay", and a plain caution. */
const COST_MAP = Object.freeze({
  'doorstep-ai': {
    recordId: 'rgm26-what-farmers-pay',
    fields: ['doorstepFree', 'technicianIncentive', 'maitriMayCharge'],
    caution: 'The guideline calls doorstep AI free, but also says MAITRIs may collect the cost of goods and services. Ask what any charge is for before paying.',
  },
  'sex-sorted-semen': {
    recordId: 'rgm26-what-farmers-pay',
    fields: ['sexSortedSemen'],
    caution: 'Assistance is "up to" 50% and the price per dose was not read, so the amount you pay is not stated here.',
  },
  'ivf-incentive': {
    recordId: 'rgm26-what-farmers-pay',
    fields: ['ivfIncentive'],
    caution: 'The Rs 5,000 is an incentive per assured pregnancy. Conditions and the payment route were not read.',
  },
  'heifer-loan': {
    recordId: 'rgm26-what-farmers-pay',
    fields: ['loan'],
    caution: 'This is a repayable bank loan. The subvention lowers the interest cost only.',
  },
  'maitri-training': {
    recordId: 'rgm26-maitri-training',
    fields: ['support', 'selection'],
    caution: 'Candidates are selected by a district committee; there is no open application window on record.',
  },
});

/** What a farmer pays for one service from a fixed list, with the sourced facts and the caution. Not a quote. */
export function costView(service, now, records = ACCESS_RECORDS, options = {}) {
  if (!SERVICES.includes(service)) throw new Error('service must be one of: ' + SERVICES.join(', '));
  const map = COST_MAP[service];
  const record = byId(records, map.recordId);
  if (!record) throw new Error('record missing');
  const view = evaluateRecord(record, now, options);
  return {
    service,
    benefitType: view.benefitType,
    showAsCurrent: view.showAsCurrent,
    programmeText: view.programmeText,
    facts: view.facts.filter((f) => map.fields.includes(f.field)),
    caution: map.caution,
    warnings: SAFETY_WARNINGS,
  };
}

const JOURNEYS = Object.freeze({
  'doorstep-ai': [
    { step: 1, text: 'Look for the village display board and the list of AI technicians for your village. Ask the local veterinary hospital if you cannot find it.', basis: 'rgm26-ai-access-points' },
    { step: 2, text: 'Ask the technician for AI for an eligible female cow or buffalo. The animal is identified with a Pashu Aadhaar ear tag (the animal\'s ID).', basis: 'rgm26-ai-access-points' },
    { step: 3, text: 'After AI, ask for the empty semen straw and check the bull details in the Sire Directory.', basis: 'rgm26-ai-access-points' },
    { step: 4, text: 'Ask before paying anything. The guideline calls doorstep AI free, and also says private technicians may collect the cost of goods and services.', basis: 'rgm26-what-farmers-pay' },
    { step: 5, text: 'Track your animal on the 1962 app or ask the technician; progress is recorded on Bharat Pashudhan.', basis: 'rgm26-ai-access-points' },
    { step: 6, text: 'If there is a problem, write to the District Animal Husbandry Officer or the District Monitoring Committee. No grievance phone number was read.', basis: 'rgm26-monitoring-and-contacts' },
  ],
  'sex-sorted-semen': [
    { step: 1, text: 'Ask the village AI technician of the implementing agency whether sex-sorted semen is available in your area. Heifers and normal cyclic cows in their first to third lactation are the ones the guideline names.', basis: 'rgm26-ai-access-points' },
    { step: 2, text: 'Ask what the semen costs and what share the programme meets. The assistance is "up to" 50% and the price was not read.', basis: 'rgm26-what-farmers-pay' },
    { step: 3, text: 'Ask for the empty straw after AI.', basis: 'rgm26-ai-access-points' },
    { step: 4, text: 'There is no application form or open window on record.', basis: 'not_read' },
  ],
  'ivf-incentive': [
    { step: 1, text: 'Ask the State Animal Husbandry Department or the local veterinary hospital whether an IVF service point operates near you.', basis: 'rgm26-state-tamil-nadu' },
    { step: 2, text: 'Ask how the Rs 5,000 incentive per assured pregnancy is claimed. The conditions and the payment route were not read.', basis: 'not_read' },
  ],
  'heifer-loan': [
    { step: 1, text: 'Ask a milk union, bank or financial institution about a loan for IVF heifers. The guideline allows support for up to 6 heifers per farmer.', basis: 'rgm26-what-farmers-pay' },
    { step: 2, text: 'Ask the lender for the interest rate. It should not exceed 200 basis points over the benchmark rate; the 3% subvention is paid to the lender.', basis: 'rgm26-what-farmers-pay' },
    { step: 3, text: 'The loan is repayable. Repay on time; a defaulter does not get the subvention.', basis: 'rgm26-what-farmers-pay' },
    { step: 4, text: 'The lender\'s document list was not read; ask the lender.', basis: 'not_read' },
  ],
  'maitri-training': [
    { step: 1, text: 'Ask the District Veterinary Officer when candidates are being selected. A district committee selects with Gram Panchayat involvement.', basis: 'rgm26-maitri-training' },
    { step: 2, text: 'If selected, training is 3 months at an accredited institute. A certificate and registration number are issued afterwards and the State registers the technician.', basis: 'rgm26-maitri-training' },
    { step: 3, text: 'The scheme gives Rs 31,000 for training and Rs 50,000 for equipment.', basis: 'rgm26-maitri-training' },
    { step: 4, text: 'There is no open application window on record.', basis: 'not_read' },
  ],
});

/** The numbered journey for one service. Each step names the record it rests on, or says it was not read. */
export function journeyFor(service) {
  if (!SERVICES.includes(service)) throw new Error('service must be one of: ' + SERVICES.join(', '));
  return JOURNEYS[service].map((s) => ({ ...s }));
}

/**
 * What is recorded for one State or UT. Central records are always returned. A State record is returned only when one was read; a State
 * with none says so and never borrows another State's items. No contact details are returned for any State.
 */
export function stateAccessGuide(state, now, records = ACCESS_RECORDS, options = {}) {
  if (!STATES_AND_UTS.includes(state)) throw new Error('state must be one of the 36 States/UTs in the list');
  const central = records.filter((r) => r.scope === 'central').map((r) => evaluateRecord(r, now, options));
  const own = records.filter((r) => r.scope === 'state' && r.states.includes(state)).map((r) => evaluateRecord(r, now, options));
  return {
    state,
    asOf: istDay(now),
    central,
    stateRecords: own,
    stateRecordStatus: own.length ? 'state_record_read' : 'no_state_record_read',
    contacts: 'not_read',
    advice: own.length
      ? 'Infrastructure on record for this State is shown. No contact number was read; ask the State Animal Husbandry Department.'
      : 'No infrastructure record was read for this State. That does not mean there is none. Ask the State Animal Husbandry Department; no contact number was read.',
    notRead: NOT_READ,
    warnings: SAFETY_WARNINGS,
  };
}

export const NEEDS = Object.freeze(['access', 'cost', 'ai-service', 'sex-sorted-semen', 'ivf-incentive', 'heifer-loan', 'maitri-training', 'grievance']);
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

/** Plain-text lines with source, locator and dates on every fact. No telephone number appears because none was read. */
export function printableGuide(records, now, options = {}) {
  const lines = [`Rashtriya Gokul Mission access guide as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[0]}`];
  for (const record of records) {
    const v = evaluateRecord(record, now, options);
    const where = record.scope === 'state' ? ` [${record.states.join(', ')}]` : '';
    lines.push(`- ${record.name}${where} (${record.administeringBody}); ${v.benefitType}; ${v.programmeText}${v.reviewed ? '' : ' Awaiting maintainer review.'}`);
    lines.push(`    How to apply: ${record.application.route}; self-registration: ${record.application.selfRegistration}; application window: ${record.application.status}. ${record.application.note}`);
    for (const f of v.facts) lines.push(`    ${f.field}: ${f.value} [${f.sourceUrl}; ${f.locator}; published ${f.publishedOn ?? 'not printed'}; verified ${f.lastVerifiedOn}]`);
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  for (const n of PROGRAMME_NOTES) lines.push(`Programme note: ${n.value} [${n.sourceUrl}; ${n.locator}]`);
  for (const n of NOT_READ) lines.push(`Not read: ${n}`);
  return lines;
}

export { ACCESS_RECORDS };

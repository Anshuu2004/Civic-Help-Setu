/**
 * Cattle insurance claim guide engine (#2525).
 *
 * A pure, dependency-free service over src/data/issue2525CattleInsuranceClaimGuideData.js. It holds no scheme facts. Fact checks,
 * programme status and record views are reused from the #2535 support engine (which reuses #2346). This file adds the claim-journey
 * logic: a date calculator for the waiting period and the settlement targets, a four-document checklist, a numbered claim journey and a
 * State lookup. It never says a claim is payable. Nothing here sends or stores user data; the calculator takes dates only.
 */

import * as base from './issue2535HandloomHandicraftSupportService.js';
import { istDay, parseDay } from './issue2346ResearchFellowshipService.js';
import { CLAIM_DOCUMENTS, CLAIM_RECORDS, NOT_READ, SAFETY_WARNINGS, STATES_AND_UTS } from '../data/issue2525CattleInsuranceClaimGuideData.js';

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

export const NEEDS = Object.freeze(['pre-claim', 'documents', 'timeline', 'grievance', 'premium-subsidy']);
const WAITING_DAYS = 21;
const SETTLEMENT_SHORT_DAYS = 15;
const SETTLEMENT_LONG_MIN_DAYS = 21;
const SETTLEMENT_LONG_MAX_DAYS = 25;

const DAY_MS = 86_400_000;
const dayNumber = (iso) => {
  const p = parseDay(iso);
  if (!p) return null;
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / DAY_MS;
};
const addDays = (iso, n) => new Date((dayNumber(iso) + n) * DAY_MS).toISOString().slice(0, 10);

function requireDay(value, name) {
  if (typeof value !== 'string' || dayNumber(value) === null) throw new Error(`${name} must be a real calendar date as YYYY-MM-DD`);
  return value;
}

/**
 * Dates from the guideline's printed numbers, worked out from days the user enters. These are guideline targets read on 2026-12-07,
 * not the insurer's promise: the guideline prints two different settlement periods (15 days and 21 to 25 days), so both are returned.
 * - `earliestClaimDate`: policy issue date plus 21 days (no claim is considered before 21 days from issue). Whether the 21st day itself
 *   counts is not stated; the insurer's policy wording decides.
 * - `settlementTargets`: documents-submitted date plus 15 days, and plus 21 to 25 days.
 */
export function claimTimeline({ policyIssuedOn, lossOn, documentsSubmittedOn } = {}) {
  const issued = requireDay(policyIssuedOn, 'policyIssuedOn');
  const out = {
    policyIssuedOn: issued,
    earliestClaimDate: addDays(issued, WAITING_DAYS),
    waitingPeriodDays: WAITING_DAYS,
    notes: ['Dates follow numbers printed in the January 2025 NLM guideline. The insurer\'s policy wording and its contract with the State decide the real dates.'],
  };
  if (lossOn !== undefined && lossOn !== null) {
    const loss = requireDay(lossOn, 'lossOn');
    if (dayNumber(loss) < dayNumber(issued)) throw new Error('lossOn cannot be before policyIssuedOn');
    out.lossOn = loss;
    out.lossWithinWaitingPeriod = dayNumber(loss) < dayNumber(out.earliestClaimDate);
    if (out.lossWithinWaitingPeriod) out.notes.push('The loss date falls inside the 21-day period. The guideline says no claim is considered before 21 days from issue; ask the insurer how this applies. Do not assume the claim is lost, and do not assume it is payable.');
  }
  if (documentsSubmittedOn !== undefined && documentsSubmittedOn !== null) {
    const submitted = requireDay(documentsSubmittedOn, 'documentsSubmittedOn');
    if (dayNumber(submitted) < dayNumber(issued)) throw new Error('documentsSubmittedOn cannot be before policyIssuedOn');
    out.documentsSubmittedOn = submitted;
    out.settlementTargets = {
      within15Days: addDays(submitted, SETTLEMENT_SHORT_DAYS),
      within21To25Days: { from: addDays(submitted, SETTLEMENT_LONG_MIN_DAYS), to: addDays(submitted, SETTLEMENT_LONG_MAX_DAYS) },
      printedTwice: 'The guideline prints both a 15-day and a 21-25-day period. Ask the insurer in writing which applies.',
      latePenalty: 'The guideline says an insurer that fails to settle in time is liable to pay 12% compound interest a year to the beneficiary.',
    };
  }
  return out;
}

/** Compares documents the user says they hold, from a fixed list, with the four the guideline names. Not an assessment of the claim. */
export function checkClaimDocuments(have = []) {
  if (!Array.isArray(have)) throw new Error('have must be a list of document ids');
  const ids = CLAIM_DOCUMENTS.map((d) => d.id);
  const unknown = have.filter((h) => !ids.includes(h));
  if (unknown.length) throw new Error(`Document ids not accepted: ${unknown.join(', ')}. Allowed: ${ids.join(', ')}`);
  const held = new Set(have);
  return {
    required: CLAIM_DOCUMENTS.length,
    held: CLAIM_DOCUMENTS.filter((d) => held.has(d.id)),
    missing: CLAIM_DOCUMENTS.filter((d) => !held.has(d.id)),
    complete: ids.every((i) => held.has(i)),
    note: 'The guideline names these four documents. The insurer\'s own form and wording were not read, so ask the insurer whether anything else applies. This is a checklist, not a decision on the claim.',
  };
}

/** The numbered claim journey. Each step names the record it rests on, or says it was not read. */
export function claimJourney() {
  return [
    { step: 1, text: 'Keep the policy paper, the ear tag and the tag number safe. If the policy paper is lost, ask the insurer for a duplicate.', basis: 'lis-claim-before-you-claim' },
    { step: 2, text: 'If the insured animal dies, inform the insurance company as soon as you can. This is the "intimation" the guideline lists.', basis: 'lis-claim-documents-and-timeline' },
    { step: 3, text: 'Ask a veterinary practitioner for the post-mortem report. Do not remove or destroy the ear tag.', basis: 'lis-claim-documents-and-timeline' },
    { step: 4, text: 'Fill in the claim form. Forms must be available in the local language or English.', basis: 'lis-claim-before-you-claim' },
    { step: 5, text: 'Give the four documents to the insurer: intimation, policy paper, claim form and post-mortem report. Keep a dated copy or receipt.', basis: 'lis-claim-documents-and-timeline' },
    { step: 6, text: 'Note the date you submitted the documents and ask the insurer for the settlement date in writing. The guideline prints two periods (15 days and 21 to 25 days).', basis: 'lis-claim-documents-and-timeline' },
    { step: 7, text: 'If the claim is delayed or rejected, the insurer must justify it to you. You can also write to the District Monitoring Committee, the State agency, DAHD and the insurance regulator IRDA. No contact numbers were read.', basis: 'lis-claim-grievance' },
    { step: 8, text: 'A public claim portal run by DAHD was not confirmed. Use the insurer and the State Animal Husbandry Department.', basis: 'not_read' },
  ];
}

/** What is recorded for one State or UT; a State without a record says so and never borrows another State's figures. */
export function stateGuide(state, now, records = CLAIM_RECORDS, options = {}) {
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
      : 'No State notification was read for this State. Ask the State Animal Husbandry Department which insurer applies and how claims are made.',
    notRead: NOT_READ,
    warnings: SAFETY_WARNINGS,
  };
}

const ANSWER_KEYS = Object.freeze(['need']);

/** Indicative relevance from a fixed list of needs only. Never a decision on a claim. */
export function indicativeMatches(records, answers) {
  const extra = Object.keys(answers || {}).filter((k) => !ANSWER_KEYS.includes(k));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  const { need } = answers || {};
  if (!NEEDS.includes(need)) throw new Error('need must be one of: ' + NEEDS.join(', '));
  return records.map((r) => ({
    id: r.id,
    name: r.name,
    relevance: r.assetTypes.includes(need) ? 'may_be_relevant' : 'not_matching',
    disclaimer: 'Indicative only. This is not a decision on any claim; read the official guideline and ask the insurer.',
  }));
}

/** Plain-text lines with source, locator and dates on every fact. */
export function printableGuide(records, now, options = {}) {
  const lines = [`Cattle insurance claim guide as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[0]}`];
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

export { CLAIM_RECORDS, CLAIM_DOCUMENTS };

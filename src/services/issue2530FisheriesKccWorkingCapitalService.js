/**
 * Fisheries KCC working-capital journey engine (#2530).
 *
 * A pure, dependency-free service over src/data/issue2530FisheriesKccWorkingCapitalData.js. It holds no scheme facts. Fact checks and
 * programme status come from the #2535 engine (which reuses #2346). This file adds only what is specific to the credit journey:
 *   - the RBI regulator host as an accepted official source (the #2346 default list has only government domains);
 *   - "not yet in force" and "superseded" statuses, so the RBI Directions of June 2026 (effective 1 January 2027) and the 2019 scheme are
 *     never shown as current;
 *   - which rule set applies to a loan sanction date;
 *   - the 2025-26 interest-subvention base for a crop plus allied limit (the circular's own worked rules);
 *   - a collateral band note; and
 *   - the bank-first then RBI Ombudsman complaint timeline.
 * A KCC is a repayable loan. Nothing here says a person qualifies or that a loan will be sanctioned. Nothing here sends or stores user
 * data, and answers are plain numbers and dates only.
 */

import * as base from './issue2535HandloomHandicraftSupportService.js';
import { istDay, parseDay, DEFAULT_OFFICIAL_DOMAINS } from './issue2346ResearchFellowshipService.js';
import { FISHERIES_KCC_WC_RECORDS, NOT_READ, SAFETY_WARNINGS } from '../data/issue2530FisheriesKccWorkingCapitalData.js';

export const { PROGRAMME_STATUS, diffRecords, MAX_VERIFICATION_AGE_DAYS, TIMEZONE, evaluateProgrammeStatus, evaluateSupportFact } = base;

/** The Reserve Bank of India is the issuer of every document read here; its own host is accepted next to the government domains. */
export const OFFICIAL_OPTIONS = Object.freeze({ officialDomains: Object.freeze([...DEFAULT_OFFICIAL_DOMAINS, 'rbi.org.in']) });
const withOfficial = (options = {}) => ({ ...OFFICIAL_OPTIONS, ...options });

export const JOURNEY_STATUS = Object.freeze({
  ...PROGRAMME_STATUS,
  NOT_YET_IN_FORCE: 'not_yet_in_force',
  SUPERSEDED: 'superseded_historical',
});

const JOURNEY_TEXT = Object.freeze({
  not_yet_in_force: 'These RBI rules start on a later date and are not yet in force. Loans sanctioned before that date stay on the older rules. Ask the bank which rules apply.',
  superseded_historical: 'Historical only. This scheme period is over and later terms replaced it. Do not use these figures for a loan today.',
});

/** The public view of one record with journey statuses added. Only `showAsCurrent` may be presented as applying now. */
export function evaluateRecord(record, now, options = {}) {
  const opts = withOfficial(options);
  const view = base.evaluateRecord(record, now, opts);
  const today = istDay(now);
  if (record.historical) {
    return { ...view, programme: { ...view.programme, status: JOURNEY_STATUS.SUPERSEDED }, programmeText: JOURNEY_TEXT.superseded_historical, showAsCurrent: false };
  }
  const from = record.programme?.effectiveFrom;
  if (from && !parseDay(from)) {
    return { ...view, programme: { status: JOURNEY_STATUS.UNVERIFIED, reasons: ['invalid_effective_date'] }, programmeText: base.PROGRAMME_STATUS_TEXT.unverified, showAsCurrent: false };
  }
  if (from && from > today && view.showAsCurrent) {
    return { ...view, programme: { ...view.programme, status: JOURNEY_STATUS.NOT_YET_IN_FORCE, effectiveFrom: from }, programmeText: JOURNEY_TEXT.not_yet_in_force, showAsCurrent: false };
  }
  return view;
}

/** Records grouped by what may be said about them. Only `current` may be presented as applying now. */
export function listRecords(records, now, filters = {}, options = {}) {
  const groups = { current: [], notYetInForce: [], endedUnconfirmed: [], historical: [], needsAttention: [] };
  for (const record of records) {
    if (filters.assetType && !record.assetTypes.includes(filters.assetType)) continue;
    const view = evaluateRecord(record, now, options);
    const s = view.programme.status;
    if (view.showAsCurrent) groups.current.push(view);
    else if (s === JOURNEY_STATUS.NOT_YET_IN_FORCE) groups.notYetInForce.push(view);
    else if (s === JOURNEY_STATUS.SUPERSEDED) groups.historical.push(view);
    else if (s === JOURNEY_STATUS.ENDED_UNCONFIRMED) groups.endedUnconfirmed.push(view);
    else groups.needsAttention.push(view);
  }
  return groups;
}

// ---------------------------------------------------------------- numbers

const LAKH = 100_000;
const RULES_EFFECTIVE_FROM = '2027-01-01';
const OVERALL_LIMIT = 3 * LAKH;
const ALLIED_ONLY_SUBLIMIT = 2 * LAKH;
const COLLATERAL_FREE = 2 * LAKH;
const TIE_UP_WAIVER = 3 * LAKH;
const LENDING_RATE = 7;
const PROMPT_INCENTIVE = 3;

const toPaise = (rupees, { allowZero = false } = {}) => {
  const n = Number(rupees);
  if (typeof rupees === 'boolean' || rupees === null || rupees === '' || !Number.isFinite(n) || n < 0 || (n === 0 && !allowZero) || n > 100_000_000) {
    throw new Error('amount must be a number of rupees' + (allowZero ? ' (0 allowed)' : ' above 0') + ', at most 10,00,00,000');
  }
  return Math.round(n * 100);
};

// ---------------------------------------------------------------- which rules apply

/**
 * Which RBI rule set a KCC loan falls under, by sanction date. The 2026 Directions apply to loans sanctioned from 1 January 2027;
 * earlier loans stay on the older rules until maturity or next renewal. It does not say what the bank will offer.
 */
export function rulesForSanctionDate({ sanctionedOn }) {
  if (!parseDay(sanctionedOn)) throw new Error('sanctionedOn must be a real date in YYYY-MM-DD form');
  const newRules = sanctionedOn >= RULES_EFFECTIVE_FROM;
  return {
    sanctionedOn,
    ruleSet: newRules ? 'rbi_kcc_directions_2026' : 'earlier_rules_until_maturity_or_next_renewal',
    note: newRules
      ? 'Sanctioned on or after 1 January 2027: the RBI KCC Directions, 2026 apply to the loan.'
      : 'Sanctioned before 1 January 2027: the earlier RBI guidelines continue until maturity or next renewal. The Directions apply to a renewal sanctioned later; ask the bank.',
    basis: 'fkcc2-facility-structure',
  };
}

// ---------------------------------------------------------------- subvention base

/**
 * The part of a short-term KCC limit that the 2025-26 circular counts for interest subvention and prompt-repayment incentive:
 * crop credit comes first up to Rs 3 lakh, and the allied (fisheries) part gets what is left, but never more than Rs 2 lakh. It
 * reproduces the circular's five illustrations. It is a reading of the 2025-26 circular; no 2026-27 circular was found, so it is not
 * a promise that subvention applies to a loan taken now, and the lender decides the rate on the rest.
 */
export function subventionBase({ cropLimitRupees = 0, alliedLimitRupees }) {
  const crop = toPaise(cropLimitRupees, { allowZero: true });
  const allied = toPaise(alliedLimitRupees);
  const cropCovered = Math.min(crop, OVERALL_LIMIT * 100);
  const room = OVERALL_LIMIT * 100 - cropCovered;
  const alliedCovered = Math.min(allied, ALLIED_ONLY_SUBLIMIT * 100, room);
  const r = (p) => p / 100;
  return {
    cropLimit: r(crop),
    alliedLimit: r(allied),
    cropCoveredForSubvention: r(cropCovered),
    alliedCoveredForSubvention: r(alliedCovered),
    alliedNotCovered: r(allied - alliedCovered),
    totalCovered: r(cropCovered + alliedCovered),
    oneYearInterestOnCoveredAlliedAt7Percent: r(Math.round((alliedCovered * LENDING_RATE) / 100)),
    oneYearInterestOnCoveredAlliedAt4PercentIfRepaidOnTime: r(Math.round((alliedCovered * (LENDING_RATE - PROMPT_INCENTIVE)) / 100)),
    principalIsRepayable: true,
    basis: 'fkcc2-subvention-mechanics',
    disclaimer: 'Reading of the RBI circular of 13 January 2026 for 2025-26. No 2026-27 circular was found. Simple one-year interest on the covered part only, not a quote or a repayment schedule. The rate on the part not covered is the bank\'s own and is not computed here. The principal is a loan and must be repaid.',
  };
}

// ---------------------------------------------------------------- collateral

/**
 * What the 2026 Directions say about collateral at a given loan amount. Up to Rs 2 lakh banks must waive collateral and margin;
 * above that the bank decides under its policy. It never says that a loan will be sanctioned.
 */
export function collateralNote({ amountRupees }) {
  const paise = toPaise(amountRupees);
  const rupees = paise / 100;
  let band;
  let note;
  if (rupees <= COLLATERAL_FREE) {
    band = 'collateral_and_margin_to_be_waived';
    note = 'At or below Rs 2 lakh per borrower the RBI Directions require banks to waive collateral security and margin. This does not cover the asset the loan finances. The bank still decides whether to sanction.';
  } else {
    band = 'bank_decides_under_its_policy';
    note = rupees <= TIE_UP_WAIVER
      ? 'Above Rs 2 lakh the bank decides collateral and margin under its credit policy. Where a loan against hypothecation of crops or stock has a tie-up arrangement for recovery, banks may waive collateral up to Rs 3 lakh; that is a "may".'
      : 'Above Rs 2 lakh the bank decides collateral and margin under its credit policy and RBI guidelines.';
  }
  return { amountRupees: rupees, band, note, basis: 'fkcc2-collateral-documents-charges' };
}

// ---------------------------------------------------------------- complaint timeline

const addDays = (day, n) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/**
 * Dates for the bank-first, then RBI Ombudsman route, from the RB-IOS 2026 FAQ. Escalation is possible after 30 days with no reply
 * (or earlier if you got a reply and are not satisfied), and must be made within 90 days from when that period ends or from the bank's
 * last reply, whichever is later. If RBI or a network rule sets a longer reply time, that longer time applies. Dates are a reading of the
 * FAQ wording, not legal advice.
 */
export function complaintTimeline({ complainedToBankOn, bankLastReplyOn = null }) {
  if (!parseDay(complainedToBankOn)) throw new Error('complainedToBankOn must be a real date in YYYY-MM-DD form');
  if (bankLastReplyOn !== null && !parseDay(bankLastReplyOn)) throw new Error('bankLastReplyOn must be a real date in YYYY-MM-DD form or null');
  if (bankLastReplyOn !== null && bankLastReplyOn < complainedToBankOn) throw new Error('bankLastReplyOn cannot be before complainedToBankOn');
  const replyPeriodEnds = addDays(complainedToBankOn, 30);
  const anchor = bankLastReplyOn && bankLastReplyOn > replyPeriodEnds ? bankLastReplyOn : replyPeriodEnds;
  return {
    complainedToBankOn,
    noReplyEscalationFrom: replyPeriodEnds,
    unsatisfiedWithReplyMayEscalateFrom: bankLastReplyOn,
    mustEscalateBy: addDays(anchor, 90),
    steps: [
      'Complain to the bank in writing and keep proof of the date.',
      'If there is no reply in 30 days (or a longer time RBI sets), or you are not satisfied with the reply, you may file with the RBI Ombudsman at cms.rbi.org.in or by e-mail to crpc@rbi.org.in.',
      'There is no fee. Do not pay anyone to file it.',
    ],
    basis: 'fkcc2-grievance-escalation',
    disclaimer: 'Reading of the RB-IOS 2026 FAQ. Check the FAQ for exceptions and the exact current rules.',
  };
}

// ---------------------------------------------------------------- journey outline

/** The bank-led journey. Each step says which record supports it, or that it was not read. It is guidance and collects nothing. */
export function journeyOutline() {
  return [
    { step: 1, text: 'Know what you are asking for: a KCC is a revolving bank credit limit for working capital (seed, feed, fuel, labour and similar), and from 1 January 2027 it can also carry an investment part. It is a loan.', basis: 'fkcc2-facility-structure' },
    { step: 2, text: 'Ask the branch whether your activity has a scale of finance notified in your State. Without one the loan is outside the KCC framework.', basis: 'fkcc2-limit-assessment' },
    { step: 3, text: 'Ask the branch for its document list in writing. The RBI Directions name land record, tenancy certificate or equivalent as per the bank\'s policy; no fisheries-specific list was read.', basis: 'fkcc2-collateral-documents-charges' },
    { step: 4, text: 'Ask about collateral and charges. Up to Rs 2 lakh collateral and margin are to be waived; ask for processing and inspection charges in writing.', basis: 'fkcc2-collateral-documents-charges' },
    { step: 5, text: 'Ask whether interest subvention and the prompt-repayment incentive apply to your amount. The 2025-26 rules count crop credit first and cap an allied-only borrower at Rs 2 lakh.', basis: 'fkcc2-subvention-mechanics' },
    { step: 6, text: 'Get the repayment date and renewal date in writing. Repay on time to keep the incentive; the principal is repayable either way.', basis: 'fkcc2-operation-repayment-renewal' },
    { step: 7, text: 'Use the account for the sanctioned activity only; the bank checks end use. Do not share OTPs or card PINs.', basis: 'fkcc2-operation-repayment-renewal' },
    { step: 8, text: 'If something goes wrong, complain to the bank first and keep proof. After 30 days without a reply you may go to the RBI Ombudsman, free of charge.', basis: 'fkcc2-grievance-escalation' },
    { step: 9, text: 'The bank\'s own grievance officer contact and a fisheries-specific document list were not read; ask the branch.', basis: 'not_read' },
  ];
}

// ---------------------------------------------------------------- printable

/** Plain-text lines with source, locator and dates on every fact. Records not in force or superseded are labelled, never called current. */
export function printableGuide(records, now, options = {}) {
  const lines = [`Fisheries KCC working-capital journey as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[0]}`];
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

export { FISHERIES_KCC_WC_RECORDS };

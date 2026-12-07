/**
 * Fodder and chaff-cutter support guide engine (#2565).
 *
 * A pure, dependency-free service over src/data/issue2565FodderChaffCutterData.js. It holds no scheme facts. Fact checks and programme
 * status come from the #2535 engine (which reuses #2346). This file adds only what is specific to fodder support:
 *   - the Parliament and NLM portal hosts as accepted official sources next to government domains (see OFFICIAL_OPTIONS);
 *   - a "superseded_historical" status so a past-year State sheet is never shown as an offer;
 *   - a subsidy illustration for the NLM entrepreneurship rate (50%, capped at Rs 50 lakh, bank-financed);
 *   - a deadline check for projects already approved under the NLM portal timelines of 2026; and
 *   - an indicative route finder from fixed choices that sends a household chaff-cutter need to the right scheme.
 * Nothing here says a person qualifies, that a loan or subsidy will be approved, or that an application window is open.
 * Nothing here sends or stores user data; inputs are fixed choices, plain numbers and dates only.
 */

import * as base from './issue2535HandloomHandicraftSupportService.js';
import { istDay, DEFAULT_OFFICIAL_DOMAINS } from './issue2346ResearchFellowshipService.js';
import { FODDER_RECORDS, NOT_READ, SAFETY_WARNINGS } from '../data/issue2565FodderChaffCutterData.js';

export const { PROGRAMME_STATUS, diffRecords, MAX_VERIFICATION_AGE_DAYS, TIMEZONE, evaluateProgrammeStatus, evaluateSupportFact } = base;

/**
 * Hosts accepted beyond the government domains in the #2346 list. sansad.in is the Parliament of India (Lok Sabha answers).
 * udyamimitra.in hosts the DAHD National Livestock Mission portal that the NLM guidelines name as the place for applications.
 * A maintainer should confirm both before approval.
 */
export const OFFICIAL_OPTIONS = Object.freeze({ officialDomains: Object.freeze([...DEFAULT_OFFICIAL_DOMAINS, 'sansad.in', 'udyamimitra.in']) });
const withOfficial = (options = {}) => ({ ...OFFICIAL_OPTIONS, ...options });

export const JOURNEY_STATUS = Object.freeze({ ...PROGRAMME_STATUS, SUPERSEDED: 'superseded_historical' });

const HISTORICAL_TEXT = 'Historical example only. This State scheme year is over and no current-year page was found. Do not treat it as an offer or use its prices today.';

/** The public view of one record. Only `showAsCurrent` may be presented as applying now; past-year examples never are. */
export function evaluateRecord(record, now, options = {}) {
  const view = base.evaluateRecord(record, now, withOfficial(options));
  if (record.historical) {
    return { ...view, programme: { ...view.programme, status: JOURNEY_STATUS.SUPERSEDED }, programmeText: HISTORICAL_TEXT, showAsCurrent: false };
  }
  return view;
}

/** Records grouped by what may be said about them. Only `current` may be presented as available now. */
export function listRecords(records, now, filters = {}, options = {}) {
  const groups = { current: [], endedUnconfirmed: [], historical: [], needsAttention: [] };
  for (const record of records) {
    if (filters.assetType && !record.assetTypes.includes(filters.assetType)) continue;
    const view = evaluateRecord(record, now, options);
    const s = view.programme.status;
    if (view.showAsCurrent) groups.current.push(view);
    else if (s === JOURNEY_STATUS.SUPERSEDED) groups.historical.push(view);
    else if (s === JOURNEY_STATUS.ENDED_UNCONFIRMED) groups.endedUnconfirmed.push(view);
    else groups.needsAttention.push(view);
  }
  return groups;
}

// ---------------------------------------------------------------- NLM subsidy illustration

const LAKH = 100_000;
const SUBSIDY_PERCENT = 50;
const SUBSIDY_CAP = 50 * LAKH;
const MARGIN_PERCENT = 10;
const MAX_PROJECT = 1_000_000_000;

const toPaise = (rupees) => {
  const n = Number(rupees);
  if (typeof rupees === 'boolean' || rupees === null || rupees === '' || !Number.isFinite(n) || n <= 0 || n > MAX_PROJECT) {
    throw new Error('amount must be a number of rupees above 0, at most 100,00,00,000');
  }
  return Math.round(n * 100);
};

/**
 * What the NLM entrepreneurship rule gives for a project of a stated cost: 50% capital subsidy, capped at Rs 50 lakh, in two equal
 * instalments, with the rest from a bank loan or self-finance and at least 10% margin money. It is arithmetic on the printed rule for
 * a business-scale fodder unit (hay, silage, fodder block, with machinery such as a heavy-duty chaff cutter). It is not for a single
 * household chaff cutter, and it never says a project will be approved. The subsidy is released through a bank; the loan is repayable.
 */
export function nlmSubsidyIllustration({ projectCostRupees }) {
  const cost = toPaise(projectCostRupees);
  const half = Math.round((cost * SUBSIDY_PERCENT) / 100);
  const subsidy = Math.min(half, SUBSIDY_CAP * 100);
  const first = Math.floor(subsidy / 2);
  const second = subsidy - first;
  const r = (p) => p / 100;
  return {
    projectCost: r(cost),
    subsidyAtMost: r(subsidy),
    cappedAtFiftyLakh: half > SUBSIDY_CAP * 100,
    applicantMustArrange: r(cost - subsidy),
    marginMoneyAtLeast: r(Math.ceil((cost * MARGIN_PERCENT) / 100)),
    twoEqualInstalments: [r(first), r(second)],
    loanComponentIsRepayable: true,
    basis: 'fodder-nlm-silage-chaff-cutter-subsidy',
    disclaimer: 'Arithmetic on the January 2025 NLM guideline for entrepreneur-scale fodder units. Not for a single household chaff cutter. The project needs a bank loan or self-finance, a bank guarantee for self-financed projects, and DAHD approval. No new application window was announced on 2026-12-07.',
  };
}

// ---------------------------------------------------------------- deadlines for projects already approved

export const NLM_PROJECT_STATES = Object.freeze(['first-instalment-released-fy2022-23-to-2025-26', 'approved-by-2026-03-31-no-instalment']);
const PORTAL_DEADLINE = '2026-12-31';
const OM_EARLIER_DEADLINE = '2026-09-30';

const dayNumber = (day) => {
  const [y, m, d] = day.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
};

/**
 * For a project that DAHD has already approved on the NLM portal: the completion and document deadline stated on the portal
 * (31 December 2026) and how many days remain on `now`. It does not apply to a new applicant. The portal notice is undated; an
 * April 2026 memorandum gave 30 September 2026 for the same step, so the later date is used and the State agency should confirm.
 */
export function nlmDeadlineCheck({ projectState }, now) {
  if (!NLM_PROJECT_STATES.includes(projectState)) throw new Error('projectState must be one of: ' + NLM_PROJECT_STATES.join(', '));
  const today = istDay(now);
  const left = dayNumber(PORTAL_DEADLINE) - dayNumber(today);
  const status = left >= 0 ? 'deadline_not_passed' : 'deadline_passed';
  return {
    projectState,
    deadline: PORTAL_DEADLINE,
    earlierDateInApril2026Memorandum: OM_EARLIER_DEADLINE,
    daysRemaining: Math.max(left, 0),
    status,
    consequence: status === 'deadline_passed'
      ? 'The deadline stated on the portal has passed. The portal says the project is then liable for cancellation and refund of released subsidy with interest at 10% a year. Contact the State Implementing Agency now.'
      : 'Complete the project and submit all required documents to the State Implementing Agency before the deadline. The portal says no more extension will be given.',
    applicableToNewApplicants: false,
    basis: 'fodder-nlm-application-and-2026-timelines',
    disclaimer: 'The portal notice carries no date; confirm the deadline with the State Implementing Agency. This does not say your project qualifies.',
  };
}

// ---------------------------------------------------------------- indicative routes

export const GOALS = Object.freeze(['household-chaff-cutter', 'silage-or-hay-business', 'fodder-block-or-tmr-business', 'fodder-seed-production', 'fodder-land-development', 'buy-fodder-locally']);
export const WHO = Object.freeze(['individual-farmer', 'group-or-company']);
const ANSWER_KEYS = Object.freeze(['goal', 'who']);

const ROUTES = {
  'household-chaff-cutter': {
    'fodder-smam-chaff-cutter-individual': 'Chaff cutters are in the individual-ownership machine list under the farm mechanization scheme; the rate depends on your category and the State decides the plan. Ask the State agriculture office for the cap for the model.',
    'fodder-odisha-2020-21-examples': 'A past-year State example of how a chaff-cutter scheme ran. Not an offer today.',
  },
  'silage-or-hay-business': {
    'fodder-nlm-silage-chaff-cutter-subsidy': 'The NLM subsidy is for entrepreneur-scale units with a bank loan, own or leased land and at least 10% margin money. A small household silage pit is not what the guideline prices.',
    'fodder-nlm-application-and-2026-timelines': 'No new application window was announced; read the steps and the 2026 timelines.',
  },
  'fodder-block-or-tmr-business': {
    'fodder-nlm-silage-chaff-cutter-subsidy': 'Fodder-block and TMR units are named in the same 50% entrepreneur subsidy.',
    'fodder-nlm-application-and-2026-timelines': 'No new application window was announced; read the steps and the 2026 timelines.',
  },
  'fodder-seed-production': {
    'fodder-nlm-seed-and-land': 'Seed incentives go to seed-producing agencies; farmers engaged by those agencies are to receive 75% of the subsidy. Ask the State animal husbandry or seed corporation office.',
  },
  'fodder-land-development': {
    'fodder-nlm-seed-and-land': 'Individual farmers can join the land component through the State, from one hectare, with a 3-year grassland agreement. Ask the State animal husbandry or agriculture department.',
  },
  'buy-fodder-locally': {
    'fodder-rgm-institutional-only': 'Heifer rearing centres are to sell surplus fodder, blocks and silage to farmers at a reasonable price, where a centre exists.',
  },
};

/**
 * Indicative relevance from two fixed choices only. Never an eligibility decision. A group or company is pointed at the same
 * records as an individual; the guideline lists the entity types and the State agency decides.
 */
export function indicativeRoutes(records, answers) {
  const extra = Object.keys(answers || {}).filter((k) => !ANSWER_KEYS.includes(k));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  const { goal, who } = answers || {};
  if (!GOALS.includes(goal)) throw new Error('goal must be one of: ' + GOALS.join(', '));
  if (!WHO.includes(who)) throw new Error('who must be one of: ' + WHO.join(', '));
  const picks = ROUTES[goal];
  return records.map((r) => ({
    id: r.id,
    name: r.name,
    relevance: picks[r.id] ? 'may_be_relevant' : 'not_matching',
    note: picks[r.id] ?? null,
    disclaimer: 'Indicative only. This is not an eligibility decision; ask the State animal husbandry or agriculture office.',
  }));
}

// ---------------------------------------------------------------- journey outline

/** The route, with the record behind each step or "not_read". It is guidance and collects nothing. */
export function journeyOutline() {
  return [
    { step: 1, text: 'Decide what you need. A single household chaff cutter, a silage or hay business, fodder seed and fodder land each have a different scheme and office.', basis: 'fodder-nlm-sub-mission-overview' },
    { step: 2, text: 'For a household chaff cutter, ask your State agriculture office about the farm mechanization scheme. The rate is 40% or 50% of machine cost depending on category, up to a machine-wise cap.', basis: 'fodder-smam-chaff-cutter-individual' },
    { step: 3, text: 'For a silage, hay or fodder-block business, the NLM gives 50% capital subsidy up to Rs 50 lakh on a bank-financed project. You need a loan, land and at least 10% margin money.', basis: 'fodder-nlm-silage-chaff-cutter-subsidy' },
    { step: 4, text: 'Check the NLM portal for an opening date. On 2026-12-07 it said online loan applications "shall be started soon" with no date, so do not pay anyone who says a window is open.', basis: 'fodder-nlm-application-and-2026-timelines' },
    { step: 5, text: 'For fodder seed or fodder land, go through the State animal husbandry office; seed money goes to agencies and the land component needs a State agreement.', basis: 'fodder-nlm-seed-and-land' },
    { step: 6, text: 'Rashtriya Gokul Mission fodder facilities belong to institutions such as heifer rearing centres; ask whether a centre near you sells surplus fodder.', basis: 'fodder-rgm-institutional-only' },
    { step: 7, text: 'Treat any State page from a past year, such as Odisha 2020-21, as an example only.', basis: 'fodder-odisha-2020-21-examples' },
    { step: 8, text: 'State veterinary or agriculture office contacts, approved supplier lists and current State schemes were not read; ask the district office.', basis: 'not_read' },
  ];
}

// ---------------------------------------------------------------- printable

/** Plain-text lines with source, locator and dates on every fact. Past-year examples are labelled, never called current. */
export function printableGuide(records, now, options = {}) {
  const lines = [`Fodder and chaff-cutter support guide as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[0]}`];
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

export { FODDER_RECORDS };

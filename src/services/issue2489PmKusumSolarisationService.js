/**
 * PM-KUSUM agriculture solarisation overview engine (#2489): components A, B and C, who pays what, and what is not promised.
 *
 * A pure, dependency-free service over src/data/issue2489PmKusumSolarisationData.js. It holds no scheme facts. A fact is shown only
 * with an https official source, a locator, a short quote, valid dates (or an explicit "not printed" basis) and a last-verified date
 * inside the freshness limit. Stale or unverified facts are withheld and a record is never shown as current unless its facts are
 * fresh and its stated period has not ended. No record shows an open application window: that needs a dated official notice and
 * none was read, so every record carries `windowStatus: 'not_announced'`.
 *
 * Fact checks, programme status, dates and diffs are reused from the #2535 and #2346 engines. The only calculation is
 * `splitCost`, which applies the printed percentage split to a cost the caller types in. Nothing is stored or sent.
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
import {
  BENEFIT_TYPES, SAFETY_WARNINGS, COMPONENTS, REGION_GROUPS, STATE_SHARE, SPLIT_RULES, CROSS_REFERENCES,
} from '../data/issue2489PmKusumSolarisationData.js';

export { diffRecords, PROGRAMME_STATUS, PROGRAMME_STATUS_TEXT, MAX_VERIFICATION_AGE_DAYS, TIMEZONE, BENEFIT_TYPES, SAFETY_WARNINGS, COMPONENTS, REGION_GROUPS, STATE_SHARE, CROSS_REFERENCES };

/** Parliament's own site hosts the Lok Sabha answer used as a source; it is accepted in addition to the #2346 hosts. */
export const SOURCE_HOSTS = Object.freeze([...Object.keys(EXTRA_OFFICIAL_HOSTS), 'sansad.in']);
const withHosts = (options = {}) => ({ extraHosts: SOURCE_HOSTS, ...options });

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
    component: record.component,
    benefitType: record.benefitType,
    benefitTypeMeaning: BENEFIT_TYPES[record.benefitType] ?? null,
    administeringBody: record.administeringBody,
    geographicCoverage: record.geographicCoverage,
    programme,
    programmeText: PROGRAMME_STATUS_TEXT[programme.status],
    showAsCurrent: [PROGRAMME_STATUS.IN_APPROVED_PERIOD, PROGRAMME_STATUS.CONTINUED, PROGRAMME_STATUS.NO_PERIOD].includes(programme.status),
    guaranteedFree: false,
    application: { ...record.application, windowStatus: 'not_announced' },
    facts,
    withheld,
    reviewed: record.reviewStatus === 'approved',
    warnings: SAFETY_WARNINGS,
  };
}

/** Records grouped by what may be said about them; only `current` may be presented as running in the stated period. */
export function listRecords(records, now, filters = {}, options = {}) {
  const groups = { current: [], needsAttention: [] };
  for (const record of records) {
    if (filters.component && record.component !== filters.component) continue;
    const view = evaluateRecord(record, now, options);
    (view.showAsCurrent ? groups.current : groups.needsAttention).push(view);
  }
  return groups;
}

// ---------------------------------------------------------------- who pays what

const SPLIT_KEYS = Object.freeze(['component', 'regionGroup', 'stateShare', 'costRupees']);
const SPLIT_COMPONENTS = Object.freeze(['B', 'C-IPS']);

/**
 * Illustrative arithmetic for Components B and C (individual pump). Applies the printed percentage split (central, State, farmer)
 * to a cost the caller types in. For Component C the cost is that of the solar PV part. The real base is the benchmark cost or the
 * tender cost, whichever is lower, which this service does not know, so the rupee figures are a worked example and never a quote.
 * Where the sources do not state a split (listed areas with no State share) the result says so instead of guessing.
 * Accepts only `component`, `regionGroup`, `stateShare` from fixed lists and an optional `costRupees`; anything else is rejected.
 */
export function splitCost(answers) {
  const extra = Object.keys(answers || {}).filter((k) => !SPLIT_KEYS.includes(k));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  const { component, regionGroup, stateShare, costRupees } = answers || {};
  if (!COMPONENTS.includes(component)) throw new Error('component must be one of: ' + COMPONENTS.join(', '));
  if (!SPLIT_COMPONENTS.includes(component)) {
    throw new Error(`No farmer cost split applies to component ${component}: see the record for how it is paid`);
  }
  if (!REGION_GROUPS.includes(regionGroup)) throw new Error('regionGroup must be one of: ' + REGION_GROUPS.join(', '));
  if (!STATE_SHARE.includes(stateShare)) throw new Error('stateShare must be one of: ' + STATE_SHARE.join(', '));
  if (costRupees !== undefined && (typeof costRupees !== 'number' || !Number.isFinite(costRupees) || costRupees <= 0 || costRupees > 100000000)) {
    throw new Error('costRupees must be a positive number up to 100000000');
  }
  const disclaimer = 'Illustrative only. The real base is the benchmark or tender cost, whichever is lower, and the State decides its share. Not a quote and not an eligibility decision.';
  if (regionGroup === 'unsure' || stateShare === 'unsure') {
    return { component, determined: false, reason: 'Say whether your State or Union Territory is in the 50% central-share list and whether it gives a 30% State share.', disclaimer };
  }
  const rule = SPLIT_RULES[regionGroup][stateShare];
  if (!rule) {
    return { component, determined: false, reason: 'The sources read do not state the split for a listed area without a State share.', disclaimer };
  }
  const amounts = costRupees === undefined ? null : {
    central: Math.round((costRupees * rule.central) / 100),
    state: Math.round((costRupees * rule.state) / 100),
    farmer: Math.round((costRupees * rule.farmer) / 100),
  };
  return {
    component,
    determined: true,
    percent: { ...rule },
    amountsRupees: amounts,
    bankFinanceNote: stateShare === 'state_30'
      ? 'The guideline says bank finance may let the farmer pay only 10% up front and borrow the rest of the farmer share. A loan is repayable.'
      : 'No bank-finance split is stated for this case in the sources read.',
    stateAboveThirtyNote: 'If a State gives more than 30%, the farmer share falls by the same amount (guideline).',
    disclaimer,
  };
}

// ---------------------------------------------------------------- comparison and printable text

/** One row per component: what the farmer receives, benefit type and who runs it. Built only from shown facts. */
export function componentSummary(records, now, options = {}) {
  return records.filter((r) => COMPONENTS.includes(r.component)).map((r) => {
    const v = evaluateRecord(r, now, options);
    const get = (f) => v.facts.find((x) => x.field === f)?.value ?? null;
    return {
      component: r.component,
      name: r.name,
      benefitType: v.benefitType,
      benefitTypeMeaning: v.benefitTypeMeaning,
      showAsCurrent: v.showAsCurrent,
      centralShare: get('centralShare'),
      farmerShare: get('farmerShare'),
      earnings: get('earnings'),
      administeringBody: v.administeringBody,
      guaranteedFree: false,
    };
  });
}

export function printableGuide(records, now, options = {}) {
  const lines = [`PM-KUSUM solarisation overview as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[0]}`];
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

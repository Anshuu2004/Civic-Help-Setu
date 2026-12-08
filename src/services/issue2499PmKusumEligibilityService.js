/**
 * PM-KUSUM component-wise eligibility engine (#2499): which conditions apply to which component, which are priority only, and a
 * non-binding pathway finder.
 *
 * A pure, dependency-free service over src/data/issue2499PmKusumEligibilityData.js. It holds no scheme facts. A fact is shown only
 * with an https official source, a locator, a short quote, valid dates (or an explicit "not printed" basis) and a last-verified date
 * inside the freshness limit. Stale or unverified facts are withheld and a record is never shown as current unless its facts are
 * fresh and its stated period has not ended. No record shows an open application window.
 *
 * `suggestPathways` takes three closed answers, stores nothing and never returns "eligible": only `may_be_relevant`, `conditional`
 * or `not_matching`, each with the sourced condition behind it. The list of States with a 50% central share is reused from the
 * #2465 entry, and fact checks, programme status and diffs from the #2535 and #2346 engines.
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
import { ASSET_SCHEME_RECORDS, STATES } from '../data/issue2465AssetEligibilityData.js';
import {
  BENEFIT_TYPES, SAFETY_WARNINGS, PATHWAYS, CROSS_REFERENCES, NOT_FOUND_CONDITIONS, NOT_FOUND_NOTE,
} from '../data/issue2499PmKusumEligibilityData.js';

export { diffRecords, PROGRAMME_STATUS, PROGRAMME_STATUS_TEXT, MAX_VERIFICATION_AGE_DAYS, TIMEZONE, BENEFIT_TYPES, SAFETY_WARNINGS, PATHWAYS, CROSS_REFERENCES, NOT_FOUND_CONDITIONS, NOT_FOUND_NOTE };

/** Parliament's own site hosts the Lok Sabha answer used as a source; it is accepted in addition to the #2346 hosts. */
export const SOURCE_HOSTS = Object.freeze([...Object.keys(EXTRA_OFFICIAL_HOSTS), 'sansad.in']);
const withHosts = (options = {}) => ({ extraHosts: SOURCE_HOSTS, ...options });

export const APPLICANT_TYPES = Object.freeze(['individual_farmer', 'farmer_group', 'landowner_for_plant']);
export const PUMP_NOW = Object.freeze(['none', 'diesel', 'grid_electric', 'solar_already', 'unsure']);
export const ZONES = Object.freeze(['dark', 'not_dark', 'unsure']);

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
    application: { ...record.application, windowStatus: 'not_announced' },
    facts,
    withheld,
    notFound: NOT_FOUND_NOTE,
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

// ---------------------------------------------------------------- State-aware rate area

/** The States and Union Territories with a 50% central share, taken from the #2465 entry (not copied). */
export function rateAreaStates() {
  const rec = ASSET_SCHEME_RECORDS.find((r) => r.id === CROSS_REFERENCES.questionnaire.recordId);
  return rec?.stateRateRule?.states ?? [];
}

/**
 * Whether a State or UT is in the 50% central-share list. Only a name from the fixed list is accepted. The answer is the central
 * percentage only; the State share and the farmer share depend on the State, and the "North Eastern States" expansion is the
 * reading used in #2465, so the maintainer should confirm it against the official list.
 */
export function centralShareArea(state) {
  if (!STATES.includes(state)) throw new Error('state must be one of the listed States and Union Territories');
  const listed = rateAreaStates().includes(state);
  return {
    state,
    centralSharePercent: listed ? 50 : 30,
    inFiftyPercentList: listed,
    note: 'Percentage of the benchmark or tender cost, whichever is lower, for Components B and C (individual pump). Your State decides its own share and who is chosen.',
    caveat: 'The list comes from the 2024 MNRE annexure; "North Eastern States" is expanded as in #2465 and should be confirmed by a maintainer. Not an eligibility decision.',
  };
}

// ---------------------------------------------------------------- indicative pathway finder

const ANSWER_KEYS = Object.freeze(['applicantType', 'pumpNow', 'zone']);
const DISCLAIMER = 'Indicative only. This is not an eligibility decision. Eligibility, priority and selection are decided by your State implementing agency under the MNRE guideline.';

const out = (pathway, relevance, reasons, basedOn) => ({ pathway, relevance, reasons, basedOn });

/**
 * Closed-answer pathway finder. Accepts `applicantType`, `pumpNow` and `zone` from fixed lists and nothing else, so identifiers
 * cannot be entered. Each result gives sourced reasons by record and fact name. A pump already installed before sanction matches
 * no pathway because the guideline does not consider such proposals.
 */
export function suggestPathways(answers) {
  const extra = Object.keys(answers || {}).filter((k) => !ANSWER_KEYS.includes(k));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  const { applicantType, pumpNow, zone } = answers || {};
  if (!APPLICANT_TYPES.includes(applicantType)) throw new Error('applicantType must be one of: ' + APPLICANT_TYPES.join(', '));
  if (!PUMP_NOW.includes(pumpNow)) throw new Error('pumpNow must be one of: ' + PUMP_NOW.join(', '));
  if (!ZONES.includes(zone)) throw new Error('zone must be one of: ' + ZONES.join(', '));

  let results;
  if (applicantType === 'landowner_for_plant') {
    results = [
      out('A', 'may_be_relevant', ['You need your own land, preferably within 5 km of a sub-station, and the DISCOM must have invited applications.'], ['elig-a-power-plant.ownLand', 'elig-a-power-plant.landType']),
      out('C-FLS', 'may_be_relevant', ['You do not apply for a feeder plant, but you may lease land for one and earn lease rent.'], ['elig-c-feeder-level-solarisation.landLease']),
      out('B', 'not_matching', ['This answer describes land for a power plant, not a pump.'], []),
      out('C-IPS', 'not_matching', ['This answer describes land for a power plant, not a pump.'], []),
    ];
  } else if (pumpNow === 'solar_already') {
    const why = ['Systems already installed before sanction are not considered. Ask the State agency before changing anything.'];
    results = [
      out('B', 'not_matching', why, ['elig-priority-and-exclusions.preInstalled']),
      out('C-IPS', 'not_matching', why, ['elig-c-individual-pump-solarisation.notAlreadySolarised']),
    ];
  } else {
    const dark = zone === 'dark';
    const darkUnknown = zone === 'unsure';
    const b = (() => {
      if (pumpNow === 'grid_electric') return out('B', 'not_matching', ['Component B is for land without a grid-connected agriculture pump.'], ['elig-b-standalone-pump.landCondition']);
      if (pumpNow === 'diesel') {
        return out('B', dark || darkUnknown ? 'conditional' : 'may_be_relevant',
          dark ? ['In a dark zone an existing diesel pump may be converted only with micro-irrigation.'] : darkUnknown ? ['Check whether your area is a dark zone; it affects conditions.'] : ['Replacing a diesel pump is the core use of Component B.'],
          ['elig-b-standalone-pump.pumpCondition', 'elig-b-standalone-pump.darkZone']);
      }
      if (pumpNow === 'none') {
        if (dark) return out('B', 'not_matching', ['A new stand-alone solar pump is not allowed in a dark zone.'], ['elig-b-standalone-pump.darkZone']);
        return out('B', darkUnknown ? 'conditional' : 'may_be_relevant', darkUnknown ? ['New pumps are not allowed in dark zones; check your area.'] : ['New pumps are allowed outside dark zones.'], ['elig-b-standalone-pump.pumpCondition']);
      }
      return out('B', 'conditional', ['Depends on whether you have a diesel pump, a grid pump or none.'], ['elig-b-standalone-pump.landCondition']);
    })();
    const c = (() => {
      if (pumpNow === 'grid_electric') {
        return out('C-IPS', dark ? 'conditional' : 'may_be_relevant',
          dark ? ['In a dark zone only existing grid-connected pumps are solarised, with micro-irrigation.'] : ['You already have a grid-connected pump, which Component C needs.'],
          ['elig-c-individual-pump-solarisation.pumpCondition', 'elig-c-individual-pump-solarisation.darkZone']);
      }
      if (pumpNow === 'unsure') return out('C-IPS', 'conditional', ['Component C needs an existing grid-connected pump.'], ['elig-c-individual-pump-solarisation.pumpCondition']);
      return out('C-IPS', 'not_matching', ['Component C (individual) needs an existing grid-connected pump.'], ['elig-c-individual-pump-solarisation.pumpCondition']);
    })();
    results = [b, c];
    if (applicantType === 'farmer_group') {
      results.push(out('GROUP_NOTE', 'conditional', ['Water User Associations, Farmer Producer Organisations, Primary Agriculture Credit Societies and cluster systems are covered; assistance counts up to 5 HP for each person in the group.'], ['elig-b-standalone-pump.groups']));
    }
  }
  return { answers: { applicantType, pumpNow, zone }, results, notFound: NOT_FOUND_NOTE, disclaimer: DISCLAIMER };
}

// ---------------------------------------------------------------- comparison and printable text

/** One row per pathway: pump condition and who is covered, from shown facts only. */
export function componentComparison(records, now, options = {}) {
  return records.filter((r) => PATHWAYS.includes(r.component)).map((r) => {
    const v = evaluateRecord(r, now, options);
    const get = (f) => v.facts.find((x) => x.field === f)?.value ?? null;
    return {
      component: r.component,
      name: r.name,
      who: get('who') ?? get('whoApplies'),
      pumpOrLandCondition: get('pumpCondition') ?? get('ownLand') ?? get('landLease'),
      darkZone: get('darkZone'),
      showAsCurrent: v.showAsCurrent,
    };
  });
}

export function printableGuide(records, now, options = {}) {
  const lines = [`PM-KUSUM component-wise eligibility as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[0]} ${NOT_FOUND_NOTE}`];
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

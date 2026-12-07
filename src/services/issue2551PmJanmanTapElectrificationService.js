/**
 * PM-JANMAN household tap water and electrification convergence guide (#2551).
 *
 * A pure, dependency-free layer over src/data/issue2551PmJanmanTapElectrificationData.js. It holds no scheme facts. Fact checks,
 * programme status (ended / continued / stale), record views and version diffs are reused from the #2535 engine (which reuses
 * #2346). New here: a convergence route finder that sends a household question to the department that delivers the connection,
 * and a numbered route with sources. There is no PM-JANMAN application form, so nothing here collects an identifier and the finder
 * accepts only fixed choices. It never returns an eligibility decision.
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
import { BENEFIT_TYPES, CONNECTION_STATES, NEEDS, SAFETY_WARNINGS } from '../data/issue2551PmJanmanTapElectrificationData.js';

export { PROGRAMME_STATUS, evaluateRecord, evaluateProgrammeStatus, evaluateSupportFact, listRecords, diffRecords, MAX_VERIFICATION_AGE_DAYS, TIMEZONE, BENEFIT_TYPES, CONNECTION_STATES, NEEDS, SAFETY_WARNINGS };

const ANSWER_KEYS = Object.freeze(['need', 'connectionState']);

/** Which record explains each need, and the department that delivers it. The department names are labels; each is proved by a fact. */
const ROUTES = Object.freeze({
  tap_water: { recordIds: ['pm-janman-tap-water', 'pm-janman-identification-route', 'pm-janman-grievance-route'], deliveredBy: 'State rural water department under Jal Jeevan Mission' },
  electricity: { recordIds: ['pm-janman-grid-electrification', 'pm-janman-solar-offgrid', 'pm-janman-identification-route', 'pm-janman-grievance-route'], deliveredBy: 'Power distribution company (grid) or the MNRE off-grid solar scheme where grid is not feasible' },
  unsure_what_applies: { recordIds: ['pm-janman-scope', 'pm-janman-identification-route'], deliveredBy: 'District Level Committee and block team' },
  complaint: { recordIds: ['pm-janman-grievance-route', 'pm-janman-identification-route'], deliveredBy: 'Ministry of Tribal Affairs grievance route and the local nodal officer' },
});

/**
 * Convergence route finder. Accepts only `need` and `connectionState`, both from fixed lists; anything else is rejected so that no
 * identifier can be entered. Returns the relevant records (each with its own status and sources) and general next steps. The
 * result is a pointer to the right office, not an eligibility decision, and is never presented as an approval.
 */
export function convergenceRoute(records, answers, now, options = {}) {
  const extra = Object.keys(answers || {}).filter((k) => !ANSWER_KEYS.includes(k));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  const { need, connectionState } = answers || {};
  if (!NEEDS.includes(need)) throw new Error('need must be one of: ' + NEEDS.join(', '));
  if (!CONNECTION_STATES.includes(connectionState)) throw new Error('connectionState must be one of: ' + CONNECTION_STATES.join(', '));
  const route = ROUTES[need];
  const views = route.recordIds.map((id) => records.find((r) => r.id === id)).filter(Boolean).map((r) => evaluateRecord(r, now, options));
  const steps = [];
  if (connectionState === 'connection_not_working') {
    steps.push('Report the fault first to the delivering office or your Gram Panchayat, and keep the date you reported it.');
  } else {
    steps.push('Ask the District Collector\'s office or the block welfare officer whether your habitation was in the PVTG habitation survey and who is the nodal officer for it.');
  }
  steps.push(`The connection is delivered by: ${route.deliveredBy}.`);
  steps.push('If the local office does not help, the Ministry of Tribal Affairs grievance route in the records can be used.');
  return {
    asOf: istDay(now),
    need,
    connectionState,
    deliveredBy: route.deliveredBy,
    steps,
    records: views,
    disclaimer: 'Pointer only. This is not an eligibility decision and nothing here guarantees a connection.',
    warnings: SAFETY_WARNINGS,
  };
}

/** Counts reported by officials are statements about the whole programme, never about one household. Returns those facts with that label. */
export function programmeProgressFacts(records, now, options = {}) {
  const out = [];
  for (const r of records) {
    for (const [field, fact] of Object.entries(r.facts)) {
      if (!/^progress/.test(field)) continue;
      const ev = evaluateSupportFact(fact, now, options);
      out.push({ recordId: r.id, field, shown: ev.shown, value: ev.shown ? fact.value : null, sourceUrl: fact.sourceUrl, publishedOn: fact.publishedOn, note: 'Programme-level count; says nothing about any individual household.' });
    }
  }
  return out;
}

/** Plain-text guide. Each line carries its source and dates; nothing is called current unless verified as such. */
export function printableGuide(records, now, options = {}) {
  const lines = [`PM-JANMAN household tap and electricity convergence guide as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[3]}`];
  for (const record of records) {
    const v = evaluateRecord(record, now, options);
    lines.push(`- ${record.name} (${record.administeringBody}); ${v.benefitType}; ${v.programmeText}${v.reviewed ? '' : ' Awaiting maintainer review.'}`);
    lines.push(`    Route: ${record.application.route}; self-registration: ${record.application.selfRegistration}. ${record.application.note}`);
    for (const f of v.facts) lines.push(`    ${f.field}: ${f.value} [${f.sourceUrl}; ${f.locator}; published ${f.publishedOn ?? 'not printed'}; verified ${f.lastVerifiedOn}]`);
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  return lines;
}

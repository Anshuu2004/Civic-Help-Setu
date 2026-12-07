/**
 * Jal Jeevan Mission household tap connection guide (#2552).
 *
 * A pure, dependency-free layer over src/data/issue2552JjmTapConnectionData.js. It holds no scheme facts. Fact checks, programme
 * status (ended / continued / stale), record views and version diffs are reused from the #2535 engine (which reuses #2346).
 * New here: an issue finder that returns the records for a tap problem, an escalation ladder built from the offices the guidelines
 * name, and a contribution-rule lookup that is always shown with its "2019 rule, may be revised" status. Inputs are fixed
 * choices only, so no identifier can be entered. Nothing is stored or sent, nothing logs in to a portal, and no result is an
 * eligibility decision.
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
import { BENEFIT_TYPES, ISSUES, SAFETY_WARNINGS, VILLAGE_KINDS } from '../data/issue2552JjmTapConnectionData.js';

export { PROGRAMME_STATUS, evaluateRecord, evaluateProgrammeStatus, evaluateSupportFact, listRecords, diffRecords, MAX_VERIFICATION_AGE_DAYS, TIMEZONE, BENEFIT_TYPES, ISSUES, SAFETY_WARNINGS, VILLAGE_KINDS };

/** Percentages as printed in the December 2019 guidelines para 6.1.2. They are data of the rule, checked against the quote in the record. */
const CONTRIBUTION_PERCENT = Object.freeze({ hilly_forest_ne_himalayan_or_majority_sc_st: 5, other: 10 });

/** Escalation order. Each level names the office the guidelines mention and the record that proves it. */
export const ESCALATION_LADDER = Object.freeze([
  { level: 1, office: 'Gram Panchayat or village water committee (VWSC / Paani Samiti)', recordId: 'jjm-gram-panchayat-vwsc-role', field: 'localRole' },
  { level: 2, office: 'District Water and Sanitation Mission or the State rural water department', recordId: 'jjm-complaint-escalation', field: 'grievanceRoute' },
  { level: 3, office: 'State Water and Sanitation Mission, or a State water-supply ombudsman where one exists', recordId: 'jjm-complaint-escalation', field: 'ombudsman' },
  { level: 4, office: 'Office of Mission Director, National Jal Jeevan Mission, New Delhi', recordId: 'jjm-complaint-escalation', field: 'nationalOffice' },
]);

/** Records that speak to one tap problem, each with its own status and sources. Accepts only a fixed issue. */
export function recordsForIssue(records, issue, now, options = {}) {
  if (!ISSUES.includes(issue)) throw new Error('issue must be one of: ' + ISSUES.join(', '));
  return records.filter((r) => r.issues.includes(issue)).map((r) => evaluateRecord(r, now, options));
}

/**
 * Escalation ladder for a tap problem. A level is included only when the fact that names its office may be shown on `now`; the
 * others are listed as withheld. The order is built from the offices the guidelines name. It is not an official complaint
 * procedure and the guidelines print no toll-free number, so none is given.
 */
export function escalationLadder(records, issue, now, options = {}) {
  if (!ISSUES.includes(issue)) throw new Error('issue must be one of: ' + ISSUES.join(', '));
  const levels = [];
  const withheld = [];
  for (const l of ESCALATION_LADDER) {
    const rec = records.find((r) => r.id === l.recordId);
    const fact = rec?.facts?.[l.field];
    const ev = evaluateSupportFact(fact, now, options);
    if (!ev.shown) {
      withheld.push({ level: l.level, state: ev.state, notes: ev.notes });
      continue;
    }
    const status = evaluateProgrammeStatus(rec, now, options).status;
    levels.push({
      level: l.level,
      office: l.office,
      programmeStatus: status,
      showAsCurrent: [PROGRAMME_STATUS.IN_APPROVED_PERIOD, PROGRAMME_STATUS.CONTINUED, PROGRAMME_STATUS.NO_PERIOD].includes(status),
      sourceUrl: fact.sourceUrl,
      locator: fact.locator,
      quote: fact.quote,
      lastVerifiedOn: fact.lastVerifiedOn,
    });
  }
  const tips = ['Note the date and name of the person you spoke to, and ask for a written acknowledgement.'];
  if (issue === 'contribution_demand') tips.push('Ask the Gram Panchayat where the amount is recorded in its contribution register before paying.');
  return {
    asOf: istDay(now),
    issue,
    levels,
    withheld,
    tips,
    disclaimer: 'Ladder built from the offices the guidelines name; it is not an official complaint procedure. No toll-free number was printed in the text read.',
    warnings: SAFETY_WARNINGS,
  };
}

/**
 * The December 2019 community-contribution percentage for a village kind, always with its status. Because the JJM 2.0 guidelines could
 * not be read, the status is `period_ended_continuation_unconfirmed` and `showAsCurrent` is false. It is a village-level share of
 * in-village infrastructure cost, never an individual connection fee.
 */
export function contributionRule(records, villageKind, now, options = {}) {
  if (!VILLAGE_KINDS.includes(villageKind)) throw new Error('villageKind must be one of: ' + VILLAGE_KINDS.join(', '));
  const rec = records.find((r) => r.id === 'jjm-community-contribution');
  const view = evaluateRecord(rec, now, options);
  const percentFact = view.facts.find((f) => f.field === 'percent');
  return {
    villageKind,
    percentOfCapitalCost: percentFact ? CONTRIBUTION_PERCENT[villageKind] : null,
    status: view.programme.status,
    showAsCurrent: view.showAsCurrent,
    caveat: 'Rule of the December 2019 guidelines, shared by the village, not an individual fee. JJM 2.0 guidelines (22 March 2026) could not be read; confirm the present rule locally.',
    source: percentFact ? { sourceUrl: percentFact.sourceUrl, locator: percentFact.locator, quote: percentFact.quote, lastVerifiedOn: percentFact.lastVerifiedOn } : null,
  };
}

/** Plain-text guide. Each line carries its source and dates; nothing is called current unless verified as such. */
export function printableGuide(records, now, options = {}) {
  const lines = [`Jal Jeevan Mission household tap guide as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[0]}`];
  for (const record of records) {
    const v = evaluateRecord(record, now, options);
    lines.push(`- ${record.name} (${record.administeringBody}); ${v.benefitType}; ${v.programmeText}${v.reviewed ? '' : ' Awaiting maintainer review.'}`);
    lines.push(`    Route: ${record.application.route}; ${record.application.note}`);
    for (const f of v.facts) lines.push(`    ${f.field}: ${f.value} [${f.sourceUrl}; ${f.locator}; published ${f.publishedOn ?? 'not printed'}; verified ${f.lastVerifiedOn}]`);
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  return lines;
}

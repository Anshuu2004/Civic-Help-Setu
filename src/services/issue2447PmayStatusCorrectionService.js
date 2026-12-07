/**
 * PMAY-U 2.0 application status, rejection-reason and correction guide engine (#2447).
 *
 * A thin, dependency-free layer over the evaluation rules already on main in issue2460PmayGrievanceService.js (official https domain,
 * clause locator, short quote, fresh last-verified date). It holds no facts (see src/data/issue2447PmayStatusCorrectionData.js) and
 * adds only the situation-to-guidance mapping. It never decides on an application, never promises approval, and refuses any input
 * that looks like an identifier (Aadhaar, phone, e-mail, OTP, bank number). Escalation levels are not repeated: a situation lists the
 * ids of the #2460 levels, which the caller resolves through that service.
 */
import { evaluateRecord, findIntegrityProblems, istDay, checkSourceUrl, evaluateFact, diffRecords } from './issue2460PmayGrievanceService.js';

export { evaluateRecord, findIntegrityProblems, istDay, checkSourceUrl, evaluateFact, diffRecords };

const SENSITIVE = [/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/, /\b[6-9]\d{9}\b/, /[^\s@]+@[^\s@]+\.[^\s@]+/, /\b(otp|password|passcode|pin|aadhaar|aadhar)\b/i, /\b\d{9,18}\b/];

/** The situations a citizen can pick. */
export function listSituations(situations) {
  return Object.entries(situations).map(([key, s]) => ({ key, label: s.label }));
}

/**
 * Guidance for one situation key. Facts that fail verification or are stale are withheld and named, never shown as current.
 * Unknown keys and any extra answers throw. The result always has decision: 'none'.
 */
export function guidanceForSituation(records, situations, answers, now, options = {}) {
  const extra = Object.keys(answers || {}).filter((k) => k !== 'situation');
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  const key = answers?.situation;
  if (typeof key !== 'string' || SENSITIVE.some((re) => re.test(key))) throw new Error('A situation key is required and must not contain identifiers');
  const situation = situations[key];
  if (!situation) throw new Error(`Unknown situation: ${key}`);
  const byId = new Map(records.map((r) => [r.id, r]));
  const topics = situation.records.filter((id) => byId.has(id)).map((id) => {
    const v = evaluateRecord(byId.get(id), now, options);
    return { id: v.id, name: v.name, status: v.status, reviewed: v.reviewed, facts: v.facts, withheld: v.withheld, gaps: v.gaps };
  });
  return {
    situation: key,
    label: situation.label,
    topics,
    escalationLevelIds: [...situation.grievanceLevels],
    decision: 'none',
    disclaimer: 'Information and navigation only. This cannot say whether your application will be approved; the ULB, PLI or portal decides.',
  };
}

/** Plain-text printable summary: every fact with source, locator, publication basis and verification date; gaps marked UNVERIFIED. */
export function printableGuide(records, now, { safetyNotes = [], referenceHelp = [] } = {}, options = {}) {
  const lines = [`PMAY-U 2.0 status, rejection and correction guide as of ${istDay(now)} (Asia/Kolkata). Confirm everything on the official portal.`];
  for (const n of safetyNotes) lines.push(`Safety: ${n}`);
  for (const r of records) {
    const v = evaluateRecord(r, now, options);
    lines.push(`- ${v.name} [${v.status.replace('_', ' ')}]${v.reviewed ? '' : '; awaiting maintainer review'}`);
    for (const f of v.facts) lines.push(`    ${f.value} [${f.sourceUrl}; ${f.locator}; ${f.publishedOn ?? f.publishedBasis ?? 'date not printed'}; verified ${f.lastVerifiedOn}]`);
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
    for (const g of v.gaps) lines.push(`    UNVERIFIED - ${g.topic}: ${g.note}`);
  }
  for (const h of referenceHelp) lines.push(`Note: ${h}`);
  return lines;
}

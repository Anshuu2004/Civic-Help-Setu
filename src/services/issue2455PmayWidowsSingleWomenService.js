/**
 * PMAY-U 2.0 housing support guide engine for widows and single women (#2455).
 *
 * A thin, dependency-free layer over the evaluation rules already on main in issue2460PmayGrievanceService.js (official https domain,
 * clause locator, short quote, fresh last-verified date). It holds no facts (see src/data/issue2455PmayWidowsSingleWomenData.js) and
 * adds only the situation-to-guidance mapping. It never decides on an application, never ranks, never defines "single woman" where no source does, never promises approval, and refuses any input
 * that looks like an identifier (Aadhaar, phone, e-mail, OTP, bank number). Preference, title, document and grievance facts already on main are
 * not repeated; the JOURNEY in the data file points to them.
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
    decision: 'none',
    disclaimer: 'Information and navigation only. Preference is not a guarantee of sanction and this cannot say whether you qualify; the ULB or lender decides.',
  };
}

/** Plain-text printable summary: every fact with source, locator, publication basis and verification date; gaps marked UNVERIFIED. */
export function printableGuide(records, now, { safetyNotes = [], crossReferences = [] } = {}, options = {}) {
  const lines = [`PMAY-U 2.0 widows and single women guide as of ${istDay(now)} (Asia/Kolkata). Confirm everything on the official portal and with your ULB.`];
  for (const n of safetyNotes) lines.push(`Safety: ${n}`);
  for (const r of records) {
    const v = evaluateRecord(r, now, options);
    lines.push(`- ${v.name} [${v.status.replace('_', ' ')}]${v.reviewed ? '' : '; awaiting maintainer review'}`);
    for (const f of v.facts) lines.push(`    ${f.value} [${f.sourceUrl}; ${f.locator}; ${f.publishedOn ?? f.publishedBasis ?? 'date not printed'}; verified ${f.lastVerifiedOn}]`);
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
    for (const g of v.gaps) lines.push(`    UNVERIFIED - ${g.topic}: ${g.note}`);
  }
  for (const c of crossReferences) lines.push(`See also: ${c}`);
  return lines;
}

/** The journey with each step's main-branch record ids verified against the records the caller passes in; unknown ids are reported, not hidden. */
export function journeyWithChecks(journey, mainRecordIdsByFile) {
  return journey.map((s) => {
    const refs = s.mainRecords;
    const known = refs ? new Set(mainRecordIdsByFile[refs.file] || []) : null;
    const missing = refs ? refs.ids.filter((id) => !known.has(id)) : [];
    return { ...s, missingReferences: missing, referencesOk: missing.length === 0 };
  });
}

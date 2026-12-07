/**
 * Fisherfolk and coastal-household housing support engine (#2498).
 *
 * A pure, dependency-free service over versioned records (see src/data/issue2498FisherfolkHousingData.js). It holds no scheme facts.
 * Source, locator, quote and freshness checks come from the grievance engine (#2460): a fact is shown only with an https
 * official-domain source, a clause locator, a short verbatim quote and a fresh last-verified date.
 *
 * What it adds: a record is either a current document or an ended (legacy) programme, and an ended programme is never presented as
 * something a household can apply for; a village-level project is kept apart from a household grant; and the guidance for a household
 * type says plainly that no current individual-household fisher housing grant is verified, instead of guessing. Nothing is sent or stored.
 */
import { evaluateFact, findIntegrityProblems, diffRecords, istDay, parseDay, checkSourceUrl, MAX_VERIFICATION_AGE_DAYS } from './issue2460PmayGrievanceService.js';

export { findIntegrityProblems, diffRecords, istDay, checkSourceUrl, MAX_VERIFICATION_AGE_DAYS };

export const HOUSEHOLD_TYPES = Object.freeze(['fisher_family', 'coastal_household', 'disaster_affected', 'unsure']);
const SENSITIVE = [/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/, /\b[6-9]\d{9}\b/, /[^\s@]+@[^\s@]+\.[^\s@]+/, /\b(otp|password|passcode|pin)\b/i, /\b\d{9,18}\b/];

function windowFor(record, now, options) {
  if (record.status === 'legacy_document' || record.application?.status === 'ended_programme') return { status: 'ended', showAsOpen: false };
  if (record.application?.status === 'not_applicable') return { status: 'not_applicable', showAsOpen: false };
  const today = istDay(now);
  const app = record.application || {};
  const opens = app.opensOn == null ? null : parseDay(app.opensOn);
  const closes = app.closesOn == null ? null : parseDay(app.closesOn);
  if (!(opens && closes)) return { status: 'not_announced', showAsOpen: false };
  const verified = parseDay(record.lastVerifiedOn);
  const maxAge = options.maxVerificationAgeDays ?? MAX_VERIFICATION_AGE_DAYS;
  const age = verified ? Math.round((new Date(`${today}T00:00:00Z`) - new Date(`${verified}T00:00:00Z`)) / 86400000) : Infinity;
  if (closes < today) return { status: 'closed', showAsOpen: false };
  if (!app.noticeUrl || !checkSourceUrl(app.noticeUrl, options).ok || record.reviewStatus !== 'approved' || age > maxAge) return { status: 'unverified', showAsOpen: false };
  return opens > today ? { status: 'upcoming', showAsOpen: false } : { status: 'open', showAsOpen: true };
}

/** The public view of one record. The benefit kind and who-pays line appear only while the backing fact is verified. */
export function evaluateRecord(record, now, options = {}) {
  const facts = [];
  const withheld = [];
  for (const [field, fact] of Object.entries(record.facts || {})) {
    const ev = evaluateFact(fact, now, options);
    if (ev.shown) {
      facts.push({
        field, value: fact.value, sourceUrl: fact.sourceUrl, publishedOn: fact.publishedOn ?? null, publishedBasis: fact.publishedBasis ?? null,
        locator: fact.locator, quote: fact.quote, lastVerifiedOn: fact.lastVerifiedOn, notes: ev.notes,
      });
    } else withheld.push({ field, state: ev.state, notes: ev.notes });
  }
  const shown = new Set(facts.map((x) => x.field));
  const b = record.benefit || {};
  return {
    id: record.id,
    name: record.name,
    scope: record.scope,
    legacy: record.status === 'legacy_document',
    implementingBody: record.implementingBody,
    benefitKind: shown.has(b.kindFactKey) ? b.kind : 'unverified',
    whoPaysWhom: shown.has(b.whoPaysWhomFactKey) ? b.whoPaysWhom : null,
    window: windowFor(record, now, options),
    facts,
    withheld,
    gaps: (record.gaps || []).map((g) => ({ topic: g.topic, status: 'unverified', note: g.note, checkedOn: g.checkedOn })),
    reviewed: record.reviewStatus === 'approved',
  };
}

/** Current records apart from ended ones; an ended programme never appears among the current ones. */
export function listRecords(records, now, options = {}) {
  const groups = { current: [], ended: [], needsAttention: [] };
  for (const r of records) {
    const v = evaluateRecord(r, now, options);
    if (v.legacy) groups.ended.push(v);
    else if (v.withheld.length && !v.facts.length) groups.needsAttention.push(v);
    else groups.current.push(v);
  }
  return groups;
}

/**
 * Indicative pointers for one household type. Accepts `householdType` only. It never says a household "qualifies": it states that no
 * current individual-household fisher housing grant is verified, shows the village-level project and the ended programme with their
 * labels, and lists the unanswered topics for the household type.
 */
export function householdGuidance(records, unanswered, answers, now, options = {}) {
  const extra = Object.keys(answers || {}).filter((k) => k !== 'householdType');
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  const { householdType } = answers || {};
  if (!HOUSEHOLD_TYPES.includes(householdType)) throw new Error('householdType must be one of: ' + HOUSEHOLD_TYPES.join(', '));
  if (SENSITIVE.some((re) => re.test(householdType))) throw new Error('Answers must not contain identifiers');
  const groups = listRecords(records, now, options);
  const needle = householdType === 'disaster_affected' ? /disaster/i : householdType === 'fisher_family' ? /(State-level|land and tenure)/i : null;
  const topics = unanswered.filter((g) => (needle ? needle.test(g.topic) : true)).map((g) => ({ topic: g.topic, status: 'unverified', note: g.note }));
  return {
    householdType,
    currentIndividualHouseholdGrant: 'not_verified',
    statement: 'No current individual-household housing grant for fishers or coastal households is verified in the sources read. A village project is not a form you can fill in, and an ended programme cannot be applied for.',
    villageProjects: groups.current.map((v) => ({ id: v.id, name: v.name, benefitKind: v.benefitKind, whoPaysWhom: v.whoPaysWhom, window: v.window.status })),
    endedProgrammes: groups.ended.map((v) => ({ id: v.id, name: v.name, window: v.window.status })),
    unanswered: topics,
    askWho: 'Your State Fisheries Department office, the village panchayat or Urban Local Body, and for disaster-affected households the district disaster management authority.',
    decision: 'none',
    disclaimer: 'Indicative only. This is not an eligibility decision.',
  };
}

/** Plain-text guide with provenance on every fact and every gap listed as unverified. */
export function printableGuide(records, now, safetyNotes = [], unanswered = [], options = {}) {
  const lines = [`Fisherfolk and coastal-household housing guide as of ${istDay(now)} (Asia/Kolkata). Confirm everything with the State Fisheries Department.`];
  for (const n of safetyNotes) lines.push(`Safety: ${n}`);
  for (const r of records) {
    const v = evaluateRecord(r, now, options);
    lines.push(`- ${v.name}; ${v.legacy ? 'ENDED programme, not current' : 'current document'}; kind ${v.benefitKind}; application window ${v.window.status.replace('_', ' ')}${v.reviewed ? '' : '; awaiting maintainer review'}`);
    if (v.whoPaysWhom) lines.push(`    who pays whom: ${v.whoPaysWhom}`);
    for (const f of v.facts) lines.push(`    ${f.field}: ${f.value} [${f.locator}; published ${f.publishedOn ?? f.publishedBasis ?? 'date not printed'}; verified ${f.lastVerifiedOn}]`);
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
    for (const g of v.gaps) lines.push(`    UNVERIFIED - ${g.topic}: ${g.note}`);
  }
  for (const g of unanswered) lines.push(`UNVERIFIED - ${g.topic}: ${g.note}`);
  return lines;
}

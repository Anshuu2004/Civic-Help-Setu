/**
 * PMAY-Urban document glossary engine for first-time applicants (#2458).
 *
 * A pure, dependency-free service over versioned records (see src/data/issue2458HousingDocumentGlossaryData.js). It holds no scheme facts.
 * Source, locator, quote and freshness checks are reused from the grievance engine (#2460) so one rule set applies everywhere: a fact
 * is shown only with an https official-domain source, a clause locator, a short verbatim quote and a fresh last-verified date.
 *
 * What it adds: for each term it separates a mandatory application paper, a "may include" paper, a priority-group proof (a preference,
 * never an eligibility condition) and a paper the sources never name for a vertical. A paper the sources do not name is reported as
 * `not_listed` (unverified), never as "not required". Nothing is sent or stored; lookups accept a term and a vertical only.
 */
import { evaluateFact, findIntegrityProblems, diffRecords, istDay, checkSourceUrl, MAX_VERIFICATION_AGE_DAYS } from './issue2460PmayGrievanceService.js';

export { findIntegrityProblems, diffRecords, istDay, checkSourceUrl, MAX_VERIFICATION_AGE_DAYS };

export const VERTICALS = Object.freeze(['blc', 'ahp', 'arh', 'iss']);
export const REQUIREMENT_LEVELS = Object.freeze(['required', 'may_be_required', 'priority_proof', 'local', 'not_listed']);

export const REQUIREMENT_TEXT = Object.freeze({
  required: 'An official source lists this as an application paper or declaration for this vertical.',
  may_be_required: 'An official source says the documents "may include" this. Your lender or ULB decides.',
  priority_proof: 'This only proves a preference group. It is not an eligibility condition and does not guarantee approval.',
  local: 'The State or ULB decides. Ask the Urban Local Body.',
  not_listed: 'The official sources read do not name this for this vertical. That is unverified, not a statement that it is not needed.',
});

const SENSITIVE = [/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/, /\b[6-9]\d{9}\b/, /[^\s@]+@[^\s@]+\.[^\s@]+/, /\b(otp|password|passcode|pin)\b/i, /\b\d{9,18}\b/];

function shownFacts(record, now, options) {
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
  return { facts, withheld };
}

/** The requirement for one vertical. If the fact that backs it is not verified, it falls back to `not_listed` and says why. */
export function requirementFor(record, vertical, now, options = {}) {
  if (!VERTICALS.includes(vertical)) throw new Error('vertical must be one of: ' + VERTICALS.join(', '));
  const entry = record.requirements?.[vertical];
  if (!entry || entry.level === 'not_listed' || !entry.factKey) {
    return { vertical, level: 'not_listed', explanation: REQUIREMENT_TEXT.not_listed, backedBy: null };
  }
  const fact = record.facts?.[entry.factKey];
  const ev = evaluateFact(fact, now, options);
  if (!ev.shown) {
    return { vertical, level: 'not_listed', explanation: REQUIREMENT_TEXT.not_listed, backedBy: null, withheld: ev.state };
  }
  return { vertical, level: entry.level, explanation: REQUIREMENT_TEXT[entry.level], backedBy: { field: entry.factKey, sourceUrl: fact.sourceUrl, locator: fact.locator } };
}

/** The full public view of one term: meaning facts with provenance, the per-vertical requirement, withheld facts and unanswered gaps. */
export function evaluateTerm(record, now, options = {}) {
  const { facts, withheld } = shownFacts(record, now, options);
  const src = checkSourceUrl(record.sourceUrl, options);
  return {
    id: record.id,
    term: record.term,
    kind: record.kind,
    sensitive: Boolean(record.sensitive),
    sourceOk: src.ok,
    requirements: Object.fromEntries(VERTICALS.map((v) => [v, requirementFor(record, v, now, options)])),
    facts,
    withheld,
    gaps: (record.gaps || []).map((g) => ({ topic: g.topic, status: 'unverified', note: g.note, checkedOn: g.checkedOn })),
    reviewed: record.reviewStatus === 'approved',
    handlingNote: record.sensitive
      ? 'This paper carries identity, health or banking details. Name it, keep it ready, but never type it, photograph it or send it to anyone but the official office or portal.'
      : null,
  };
}

/** All terms, optionally narrowed to those with a listed requirement for one vertical (priority-only papers are kept apart). */
export function listTerms(records, now, filters = {}, options = {}) {
  const { vertical } = filters;
  if (vertical !== undefined && !VERTICALS.includes(vertical)) throw new Error('vertical must be one of: ' + VERTICALS.join(', '));
  const groups = { required: [], mayBeRequired: [], priorityProof: [], localOrUnlisted: [] };
  for (const record of records) {
    const view = evaluateTerm(record, now, options);
    const level = vertical ? view.requirements[vertical].level : null;
    if (level === 'required') groups.required.push(view);
    else if (level === 'may_be_required') groups.mayBeRequired.push(view);
    else if (level === 'priority_proof') groups.priorityProof.push(view);
    else if (vertical) groups.localOrUnlisted.push(view);
    else groups.required.push(view);
  }
  return groups;
}

/** Looks a term up by id or by a case-insensitive match on its name or a word of it. Rejects identifier-like input. */
export function findTerm(records, query, now, options = {}) {
  if (typeof query !== 'string' || !query.trim()) throw new Error('A search term is required');
  if (query.length > 60) throw new Error('Search term is too long');
  if (SENSITIVE.some((re) => re.test(query))) throw new Error('Search must not contain identifiers');
  const q = query.trim().toLowerCase();
  const hits = records.filter((r) => r.id === q || r.term.toLowerCase().includes(q) || q.split(/\s+/).some((w) => w.length > 3 && r.term.toLowerCase().includes(w)));
  return hits.map((r) => evaluateTerm(r, now, options));
}

/**
 * First-time applicant route from the portal facts: which routes the sources name, that no window is announced, and the grievance entry.
 * `routes.windowStatus` is never `open` here because no dated official notice exists in the data.
 */
export function applicationRoute(routes, now, options = {}) {
  const wrap = (fact) => {
    const ev = evaluateFact(fact, now, options);
    return ev.shown ? { value: fact.value, sourceUrl: fact.sourceUrl, locator: fact.locator, lastVerifiedOn: fact.lastVerifiedOn, publishedBasis: fact.publishedBasis } : { withheld: ev.state };
  };
  return {
    asOf: istDay(now),
    routes: wrap(routes.routeFact),
    portal: wrap(routes.homeFact),
    grievance: wrap(routes.grievanceFact),
    windowStatus: routes.windowStatus === 'open' ? 'unverified' : routes.windowStatus,
    note: routes.note,
    noPublicSelfRegistrationClaim: 'Self-registration exists on the Unified Web Portal per the FAQ, but this guide does not link a registration page as open without a dated notice.',
  };
}

/** Plain-text glossary for a vertical. Every line carries its source, locator and dates; gaps are listed as unverified. */
export function printableGlossary(records, vertical, now, safetyNotes = [], options = {}) {
  if (!VERTICALS.includes(vertical)) throw new Error('vertical must be one of: ' + VERTICALS.join(', '));
  const lines = [`PMAY-Urban 2.0 document glossary for ${vertical.toUpperCase()} as of ${istDay(now)} (Asia/Kolkata). Confirm everything with your Urban Local Body (ULB).`];
  for (const n of safetyNotes) lines.push(`Safety: ${n}`);
  for (const record of records) {
    const v = evaluateTerm(record, now, options);
    const r = v.requirements[vertical];
    lines.push(`- ${v.term} [${r.level.replace('_', ' ')}]${v.reviewed ? '' : '; awaiting maintainer review'}`);
    for (const f of v.facts) lines.push(`    ${f.field}: ${f.value} [${f.locator}; published ${f.publishedOn ?? f.publishedBasis ?? 'date not printed'}; verified ${f.lastVerifiedOn}]`);
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
    for (const g of v.gaps) lines.push(`    UNVERIFIED - ${g.topic}: ${g.note}`);
  }
  return lines;
}

/**
 * Construction-worker housing assistance engine (#2497).
 *
 * A pure, dependency-free service over versioned records (see src/data/issue2497ConstructionWorkerHousingData.js). It holds no scheme
 * facts. Source, locator, quote and freshness checks come from the grievance engine (#2460): a fact is shown only with an https
 * official-domain source, a clause locator, a short verbatim quote and a fresh last-verified date.
 *
 * What it adds: a plain benefit-type label and a "who pays whom" line that are shown only while the backing fact is verified (so a
 * loan-linked subsidy or a refundable advance is never presented as a free grant); a State view that says "unverified" for States not
 * researched instead of "no scheme"; and an indicative Gujarat time-limit check derived from the printed rule (one year from the house
 * registration, house registered after 29/06/2020). No window is open without a dated notice. Nothing is sent or stored.
 */
import { evaluateFact, findIntegrityProblems, diffRecords, istDay, parseDay, checkSourceUrl, MAX_VERIFICATION_AGE_DAYS } from './issue2460PmayGrievanceService.js';

export { findIntegrityProblems, diffRecords, istDay, checkSourceUrl, MAX_VERIFICATION_AGE_DAYS };

export const WINDOW_STATUS = Object.freeze({ OPEN: 'open', NOT_ANNOUNCED: 'not_announced', NOT_APPLICABLE: 'not_applicable', UNVERIFIED: 'unverified', STALE: 'stale', INVALID: 'invalid' });
const SENSITIVE = [/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/, /\b[6-9]\d{9}\b/, /[^\s@]+@[^\s@]+\.[^\s@]+/, /\b(otp|password|passcode|pin)\b/i, /\b\d{9,18}\b/];
const DAY_MS = 24 * 60 * 60 * 1000;

function evaluateWindow(record, now, options) {
  const today = istDay(now);
  const app = record.application || {};
  if (app.status === 'not_applicable') return { status: WINDOW_STATUS.NOT_APPLICABLE, showAsOpen: false };
  const opens = app.opensOn == null ? null : parseDay(app.opensOn);
  const closes = app.closesOn == null ? null : parseDay(app.closesOn);
  if ((app.opensOn != null && !opens) || (app.closesOn != null && !closes) || (opens && closes && closes < opens)) return { status: WINDOW_STATUS.INVALID, showAsOpen: false };
  if (!(opens && closes)) return { status: WINDOW_STATUS.NOT_ANNOUNCED, showAsOpen: false };
  if (closes < today) return { status: 'closed', showAsOpen: false };
  const verified = parseDay(record.lastVerifiedOn);
  const maxAge = options.maxVerificationAgeDays ?? MAX_VERIFICATION_AGE_DAYS;
  if (!app.noticeUrl || !checkSourceUrl(app.noticeUrl, options).ok || record.reviewStatus !== 'approved' || !verified) return { status: WINDOW_STATUS.UNVERIFIED, showAsOpen: false };
  if (Math.round((new Date(`${today}T00:00:00Z`) - new Date(`${verified}T00:00:00Z`)) / DAY_MS) > maxAge) return { status: WINDOW_STATUS.STALE, showAsOpen: false };
  if (opens > today) return { status: 'upcoming', showAsOpen: false };
  return { status: WINDOW_STATUS.OPEN, showAsOpen: true };
}

/** The public view of one record. Type label and who-pays line appear only when the fact that backs them is verified. */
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
    implementingBody: record.implementingBody,
    benefitType: shown.has(b.typeFactKey) ? b.type : 'unverified',
    whoPaysWhom: shown.has(b.whoPaysWhomFactKey) ? b.whoPaysWhom : null,
    window: evaluateWindow(record, now, options),
    facts,
    withheld,
    gaps: (record.gaps || []).map((g) => ({ topic: g.topic, status: 'unverified', note: g.note, checkedOn: g.checkedOn })),
    reviewed: record.reviewStatus === 'approved',
  };
}

/** Records that apply to a State, plus the central ones. A State that was not researched is reported as unverified, never as "no scheme". */
export function recordsForState(records, state, researchedStates, now, options = {}) {
  if (typeof state !== 'string' || !state.trim() || state.length > 40 || SENSITIVE.some((re) => re.test(state))) throw new Error('A State name is required');
  const wanted = state.trim().toLowerCase();
  const views = records.map((r) => evaluateRecord(r, now, options));
  const stateViews = views.filter((v) => v.scope.level === 'state' && v.scope.state.toLowerCase() === wanted);
  const central = views.filter((v) => v.scope.level !== 'state');
  const researched = researchedStates.some((s) => s.toLowerCase() === wanted);
  return {
    state: state.trim(),
    researched,
    stateRecords: stateViews,
    centralRecords: central,
    status: researched ? 'researched' : 'unverified',
    note: researched
      ? 'Only the schemes in the records are listed; the board may have newer circulars.'
      : 'This State was not researched. That is unverified; it does not mean there is no scheme. Ask your State Building and Other Construction Workers Welfare Board.',
  };
}

/** Side-by-side labels so a loan-linked subsidy or a refundable advance is not mistaken for a free grant. */
export function compareBenefits(records, benefitTypes, now, options = {}) {
  return records
    .filter((r) => r.scope.level === 'state')
    .map((r) => {
      const v = evaluateRecord(r, now, options);
      return { id: v.id, state: v.scope.state, benefitType: v.benefitType, typeMeaning: benefitTypes[v.benefitType] ?? null, whoPaysWhom: v.whoPaysWhom, freeGrant: false };
    });
}

function addOneYear(day) {
  const [y, m, d] = day.split('-').map(Number);
  const last = new Date(Date.UTC(y + 1, m, 0)).getUTCDate();
  return new Date(Date.UTC(y + 1, m - 1, Math.min(d, last))).toISOString().slice(0, 10);
}

/**
 * Indicative Gujarat time-limit check from the printed rule: the application is to be made within one year from the date of the house
 * registration, and the house registered after the scheme resolution of 29/06/2020. The inputs are one calendar day each. The result is
 * derived from the rule and never a decision; the board decides. Returns `withheld` if the carrying facts are not verified.
 */
export function gujaratTimeLimit(record, { houseRegistrationDate }, now, options = {}) {
  const day = parseDay(houseRegistrationDate);
  if (!day) throw new Error('houseRegistrationDate must be a calendar day YYYY-MM-DD');
  const rule = evaluateFact(record.facts?.applicationWindow, now, options);
  const after = evaluateFact(record.facts?.houseDateRule, now, options);
  if (!rule.shown || !after.shown) return { status: 'withheld', reason: 'rule_facts_not_verified', decision: 'none' };
  const today = istDay(now);
  if (day > today) throw new Error('houseRegistrationDate cannot be in the future');
  const base = { decision: 'none', derivedFrom: record.facts.applicationWindow.locator, disclaimer: 'Indicative only; derived from the printed rule. The Gujarat board decides.' };
  if (day <= '2020-06-29') return { ...base, status: 'before_scheme_resolution_date', note: 'The rule asks for a house registered after 29/06/2020; the board decides.' };
  const limit = addOneYear(day);
  return { ...base, status: limit < today ? 'one_year_passed' : 'within_one_year', applyBy: limit };
}

const ANSWER_KEYS = Object.freeze(['state', 'hasHomeLoan', 'registeredYears']);

/** Indicative pointers only. Accepts state, hasHomeLoan (boolean) and registeredYears (0-60); never returns an eligibility decision. */
export function screening(records, researchedStates, answers, now, options = {}) {
  const extra = Object.keys(answers || {}).filter((k) => !ANSWER_KEYS.includes(k));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  const { state, hasHomeLoan, registeredYears } = answers || {};
  if (typeof hasHomeLoan !== 'boolean') throw new Error('hasHomeLoan must be true or false');
  if (!Number.isInteger(registeredYears) || registeredYears < 0 || registeredYears > 60) throw new Error('registeredYears must be a whole number from 0 to 60');
  const view = recordsForState(records, state, researchedStates, now, options);
  const hints = [];
  for (const v of view.stateRecords) {
    if (v.scope.state === 'Gujarat') {
      hints.push(
        registeredYears >= 2
          ? 'The Gujarat scheme asks for at least two years of registration; your answer meets that one condition only.'
          : 'The Gujarat scheme asks for at least two years of registration; your answer is below that.',
      );
      if (!hasHomeLoan) hints.push('The Gujarat subsidy is paid into a housing loan account, so a bank home loan is part of it.');
    }
    if (v.benefitType === 'loan') hints.push(`${v.scope.state}: the board advance is refundable, so it must be repaid.`);
  }
  return { state: view.state, status: view.status, hints, records: view.stateRecords.map((v) => ({ id: v.id, benefitType: v.benefitType })), decision: 'none', disclaimer: 'Indicative only. This is not an eligibility decision; the State board decides after verification.' };
}

/** Plain-text guide with provenance on every fact and every gap listed as unverified. */
export function printableGuide(records, now, safetyNotes = [], options = {}) {
  const lines = [`Construction-worker housing assistance guide as of ${istDay(now)} (Asia/Kolkata). Confirm everything with your State board.`];
  for (const n of safetyNotes) lines.push(`Safety: ${n}`);
  for (const r of records) {
    const v = evaluateRecord(r, now, options);
    lines.push(`- ${v.name}; type ${v.benefitType}; application window ${v.window.status.replace('_', ' ')}${v.reviewed ? '' : '; awaiting maintainer review'}`);
    if (v.whoPaysWhom) lines.push(`    who pays whom: ${v.whoPaysWhom}`);
    for (const f of v.facts) lines.push(`    ${f.field}: ${f.value} [${f.locator}; published ${f.publishedOn ?? f.publishedBasis ?? 'date not printed'}; verified ${f.lastVerifiedOn}]`);
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
    for (const g of v.gaps) lines.push(`    UNVERIFIED - ${g.topic}: ${g.note}`);
  }
  return lines;
}

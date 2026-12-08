/**
 * Non-binding eligibility questionnaire for physical-asset welfare schemes (#2465).
 *
 * A pure, dependency-free service over source-grounded rule records (see src/data/issue2465AssetEligibilityData.js). It holds no
 * scheme facts itself. It accepts only the closed list of coarse answers in QUESTIONS, rejects anything else (including anything
 * that looks like an identifier), and never says a person IS eligible. The strongest statement is "may be eligible: verify at the
 * official source". A rule or scheme whose source is not official, whose quote or locator is missing, whose verification is stale,
 * or whose stated scheme period has ended is withheld or labelled, never shown as current.
 *
 * Date, source and staleness helpers are reused from the research-fellowship engine (#2346). Dates are calendar days in India
 * Standard Time. Nothing here stores or sends answers; they stay in the caller's memory.
 */

import { MAX_VERIFICATION_AGE_DAYS, checkSourceUrl, istDay, parseDay } from './issue2346ResearchFellowshipService.js';
import { QUESTIONS } from '../data/issue2465AssetEligibilityData.js';

export { MAX_VERIFICATION_AGE_DAYS };

export const OUTCOME = Object.freeze({
  MAY_BE_ELIGIBLE: 'may_be_eligible_verify_at_official_source',
  DOES_NOT_APPEAR_TO_MATCH: 'does_not_appear_to_match_stated_rule',
  NEEDS_MORE_ANSWERS: 'needs_more_answers',
  PERIOD_ENDED: 'scheme_period_ended_verify_status',
  STALE: 'withheld_stale_verification',
  UNVERIFIED: 'withheld_unverified_source',
});

/** The only sentences shown for a decision. None of them says "eligible" without "may be" and "verify". */
export const STATEMENTS = Object.freeze({
  [OUTCOME.MAY_BE_ELIGIBLE]: 'May be eligible: verify at the official source. This is not a decision and no approval is promised.',
  [OUTCOME.DOES_NOT_APPEAR_TO_MATCH]: 'Your answers do not appear to match a rule the official source states. Check the official source before deciding.',
  [OUTCOME.NEEDS_MORE_ANSWERS]: 'Some answers are missing or unsure, so nothing can be said yet. Check the official source.',
  [OUTCOME.PERIOD_ENDED]: 'The scheme period stated in the source has ended and no extension was verified. Do not treat these rules as current; check the department.',
  [OUTCOME.STALE]: 'The source was last verified too long ago to be shown as current. Check the official source.',
  [OUTCOME.UNVERIFIED]: 'The source could not be validated as an official page, so no guidance is shown.',
});

export const SAFETY_WARNING =
  'Apply only through the official source. Never pay an agent or fee for approval, and never share an OTP, password, Aadhaar number or bank details with anyone who contacts you. This tool does not ask for them.';

const EXTRA_HOSTS = [];

// ---------------------------------------------------------------- provenance

/** A rule/fact is usable only with an official https source, a quote, a locator, an explicit published basis and a fresh check. */
export function evaluateProvenance(item, now, options = {}) {
  const maxAge = options.maxVerificationAgeDays ?? MAX_VERIFICATION_AGE_DAYS;
  const today = istDay(now);
  const notes = [];
  const src = checkSourceUrl(item?.sourceUrl, { extraHosts: EXTRA_HOSTS });
  if (!src.ok) return { usable: false, state: 'unverified', notes: [src.reason] };
  if (typeof item.quote !== 'string' || !item.quote.trim()) return { usable: false, state: 'unverified', notes: ['missing_quote'] };
  if (typeof item.locator !== 'string' || !item.locator.trim()) return { usable: false, state: 'unverified', notes: ['missing_locator'] };
  const verified = parseDay(item.lastVerifiedOn);
  if (!verified) return { usable: false, state: 'unverified', notes: ['missing_or_invalid_last_verified_date'] };
  if (verified > today) return { usable: false, state: 'unverified', notes: ['verified_in_future'] };
  if (item.publishedOn == null) {
    if (typeof item.publishedBasis !== 'string' || !item.publishedBasis.trim()) return { usable: false, state: 'unverified', notes: ['publication_date_missing_without_basis'] };
    notes.push('publication_date_not_printed');
  } else {
    const published = parseDay(item.publishedOn);
    if (!published) return { usable: false, state: 'unverified', notes: ['invalid_published_date'] };
    if (published > today) return { usable: false, state: 'unverified', notes: ['published_in_future'] };
    if (verified < published) return { usable: false, state: 'unverified', notes: ['verified_before_published'] };
  }
  const age = Math.round((new Date(`${today}T00:00:00Z`) - new Date(`${verified}T00:00:00Z`)) / 86400000);
  if (age > maxAge) return { usable: false, state: 'stale', notes: [...notes, 'verification_too_old'] };
  return { usable: true, state: 'verified', notes };
}

// ---------------------------------------------------------------- answers

const SENSITIVE = [/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/, /\b[6-9]\d{9}\b/, /[^\s@]+@[^\s@]+\.[^\s@]+/, /\b(otp|password|passcode|pin)\b/i, /\b\d{9,18}\b/];

/**
 * Validates answers against the closed question list. Unknown keys, unknown options and identifier-like values throw. Undefined values are
 * treated as not answered. Returns a plain copy with only accepted keys, in sorted order.
 */
export function validateAnswers(answers) {
  if (answers == null || typeof answers !== 'object' || Array.isArray(answers)) throw new Error('Answers must be an object');
  const clean = {};
  for (const [key, value] of Object.entries(answers).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (value === undefined) continue;
    const q = QUESTIONS[key];
    if (!q) throw new Error(`Answer not accepted: ${key}`);
    if (typeof value !== 'string') throw new Error(`Answer for ${key} must be one of the listed options`);
    if (SENSITIVE.some((re) => re.test(value))) throw new Error('Answers must not contain identifiers');
    if (!q.options.includes(value)) throw new Error(`Answer for ${key} must be one of: ${q.options.join(', ')}`);
    clean[key] = value;
  }
  return clean;
}

// ---------------------------------------------------------------- evaluation

const DAY_MS = 86400000;
const dayDiff = (a, b) => Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / DAY_MS);

/** The questions a scheme actually uses, so a caller can ask only those. */
export function questionsForScheme(scheme) {
  const ids = [...new Set(scheme.rules.map((r) => r.questionId))];
  if (scheme.stateRateRule) ids.push('state');
  return ids.map((id) => ({ id, prompt: QUESTIONS[id].prompt, options: QUESTIONS[id].options, optional: Boolean(QUESTIONS[id].optional) }));
}

function schemeStatusGate(scheme, now, options) {
  const today = istDay(now);
  const src = checkSourceUrl(scheme.sourceUrl, { extraHosts: EXTRA_HOSTS });
  if (!src.ok) return OUTCOME.UNVERIFIED;
  if (scheme.validThrough && parseDay(scheme.validThrough) && scheme.validThrough < today) return OUTCOME.PERIOD_ENDED;
  const parts = [...scheme.rules, ...scheme.facts];
  let worst = null;
  for (const p of parts) {
    const ev = evaluateProvenance(p, now, options);
    if (ev.state === 'unverified') return OUTCOME.UNVERIFIED;
    if (ev.state === 'stale') worst = OUTCOME.STALE;
  }
  return worst;
}

/**
 * One scheme's result for the given answers. Order of precedence: unverified source, period ended, stale, then rule matching. A
 * failed rule wins over missing answers (the person learns early that a stated rule does not match); only when every rule is
 * answered and met does the result say "may be eligible". The rules that decided the result are returned with their provenance.
 */
export function evaluateScheme(scheme, answers, now, options = {}) {
  const clean = validateAnswers(answers);
  const gate = schemeStatusGate(scheme, now, options);
  const base = {
    id: scheme.id, name: scheme.name, assetType: scheme.assetType, implementingBody: scheme.implementingBody,
    periodNote: scheme.periodNote, reviewed: scheme.reviewStatus === 'approved', sourceUrl: scheme.sourceUrl,
    warning: SAFETY_WARNING,
  };
  if (gate) {
    // Rules are still listed for an ended scheme so people can see what was stated, but they are marked as not current.
    const rules = gate === OUTCOME.PERIOD_ENDED
      ? scheme.rules.map((r) => ({ id: r.id, plain: r.plain, current: false, sourceUrl: r.sourceUrl, locator: r.locator, quote: r.quote, publishedOn: r.publishedOn, publishedBasis: r.publishedBasis, lastVerifiedOn: r.lastVerifiedOn }))
      : [];
    return { ...base, outcome: gate, statement: STATEMENTS[gate], checks: [], missing: [], rules, notes: [] };
  }
  const checks = [];
  const missing = [];
  let failed = false;
  for (const rule of scheme.rules) {
    const answer = clean[rule.questionId];
    let result;
    if (answer == null || answer === 'unsure') { result = 'unknown'; missing.push(rule.questionId); }
    else if (rule.meets.includes(answer)) result = 'meets_stated_rule';
    else if (rule.fails.includes(answer)) { result = 'does_not_meet_stated_rule'; failed = true; }
    else { result = 'unknown'; missing.push(rule.questionId); }
    checks.push({
      ruleId: rule.id, questionId: rule.questionId, result, plain: rule.plain,
      sourceUrl: rule.sourceUrl, locator: rule.locator, quote: rule.quote,
      publishedOn: rule.publishedOn ?? null, publishedBasis: rule.publishedOn == null ? rule.publishedBasis : null, lastVerifiedOn: rule.lastVerifiedOn,
    });
  }
  const notes = [];
  for (const rule of scheme.rules) {
    const note = rule.answerNotes?.[clean[rule.questionId]];
    if (note) notes.push({ text: note.text, sourceUrl: note.sourceUrl, locator: note.locator, quote: note.quote, lastVerifiedOn: note.lastVerifiedOn });
  }
  if (scheme.stateRateRule && clean.state && scheme.stateRateRule.states.includes(clean.state)) {
    const s = scheme.stateRateRule;
    notes.push({ text: s.text, sourceUrl: s.sourceUrl, locator: s.locator, quote: s.quote, lastVerifiedOn: s.lastVerifiedOn });
  }
  let outcome;
  if (failed) outcome = OUTCOME.DOES_NOT_APPEAR_TO_MATCH;
  else if (missing.length) outcome = OUTCOME.NEEDS_MORE_ANSWERS;
  else outcome = OUTCOME.MAY_BE_ELIGIBLE;
  return { ...base, outcome, statement: STATEMENTS[outcome], checks, missing: [...new Set(missing)], rules: [], notes };
}

/** Results for every scheme, in record order. Pure and deterministic. */
export function runQuestionnaire(schemes, answers, now, options = {}) {
  const clean = validateAnswers(answers);
  return {
    asOf: istDay(now),
    timezone: 'Asia/Kolkata',
    answersUsed: clean,
    results: schemes.map((s) => evaluateScheme(s, clean, now, options)),
    disclaimer: 'Non-binding and indicative. Only the implementing department decides. ' + SAFETY_WARNING,
  };
}

/** Plain-text lines with provenance for each decisive rule. Never states a window or eligibility as certain. */
export function printableSummary(report) {
  const lines = [`Asset scheme questionnaire as of ${report.asOf} (${report.timezone}). ${report.disclaimer}`];
  for (const r of report.results) {
    lines.push(`- ${r.name}: ${r.statement}${r.reviewed ? '' : ' (awaiting maintainer review)'}`);
    for (const c of r.checks) lines.push(`    ${c.result}: ${c.plain} [${c.locator}; ${c.sourceUrl}; published ${c.publishedOn ?? 'date not printed'}; verified ${c.lastVerifiedOn}]`);
    for (const n of r.notes) lines.push(`    note: ${n.text} [${n.locator}; ${n.sourceUrl}]`);
  }
  return lines;
}

/** Days since a scheme's oldest rule or fact verification, for the maintainer review queue. */
export function verificationAgeDays(scheme, now) {
  const dates = [...scheme.rules, ...scheme.facts].map((p) => parseDay(p.lastVerifiedOn)).filter(Boolean).sort();
  if (!dates.length) return null;
  return dayDiff(dates[0], istDay(now));
}

/**
 * School-to-college scholarship continuity checklist (#2354).
 *
 * A pure, dependency-free service. Scheme facts live in `src/data/issue2354TransitionFacts.js`; this service only decides whether
 * each fact may be shown as current and builds a checklist from facts that pass. A fact is shown as current only when it has an
 * https source on an official domain, a printed publication date, a last-verified date that is recent enough, a matching academic
 * year (when it names one) and, for windows, a closing day that has not passed. Everything else is shown with its real status and
 * reason: undated, stale, historical, closed, unverified or invalid. Nothing is guessed.
 *
 * Dates are calendar days (YYYY-MM-DD) in India Standard Time (Asia/Kolkata, UTC+05:30). A closing day is valid until 23:59:59.999
 * IST. Local progress is a plain object of step ids the caller keeps on the device; no identifier or free text is accepted.
 */

import { TRANSITION_FACTS, TRANSITION_STAGES } from '../data/issue2354TransitionFacts.js';

export const TIMEZONE = 'Asia/Kolkata';
const IST_OFFSET = '+05:30';
const DAY_MS = 24 * 60 * 60 * 1000;

/** A fact verified longer ago than this is stale. */
export const MAX_VERIFICATION_AGE_DAYS = 30;
export const OFFICIAL_DOMAINS = Object.freeze(['gov.in', 'nic.in']);

export const FACT_STATUS = Object.freeze({
  CURRENT: 'current',
  UNDATED: 'undated',
  STALE: 'stale',
  HISTORICAL: 'historical',
  CLOSED: 'closed',
  UNVERIFIED: 'unverified',
  INVALID: 'invalid',
});

export const STAGE_IDS = Object.freeze(Object.keys(TRANSITION_STAGES));

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const AY_RE = /^(\d{4})-(\d{2})$/;

/** Strict calendar day, or null. */
export function parseDay(value) {
  if (typeof value !== 'string') return null;
  const m = DATE_RE.exec(value);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) return null;
  return value;
}

const startOfDay = (day) => new Date(`${day}T00:00:00.000${IST_OFFSET}`).getTime();
const endOfDay = (day) => new Date(`${day}T23:59:59.999${IST_OFFSET}`).getTime();
const dayDiff = (from, to) => Math.round((startOfDay(to) - startOfDay(from)) / DAY_MS);

/** The calendar day in India for a moment in time. */
export function istDay(now) {
  const t = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (Number.isNaN(t)) throw new TypeError('A valid date is required');
  return new Date(t + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * Academic year label for a day, e.g. 2026-27. The year is taken to start on 1 June, matching the portal opening in the cited
 * home page. This is a convention for comparing labels, not an official rule; pass `currentAcademicYear` to override.
 */
export function academicYearFor(day) {
  const [y, m] = day.split('-').map(Number);
  const start = m >= 6 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export function isValidAcademicYear(value) {
  const m = typeof value === 'string' ? AY_RE.exec(value) : null;
  return Boolean(m) && (Number(m[1]) + 1) % 100 === Number(m[2]);
}

function hostOf(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' ? u.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
}

function isOfficialHost(host, domains) {
  return domains.some((d) => host === d || host.endsWith(`.${d}`));
}

/**
 * Decides how one fact may be shown. Returns { status, showAsCurrent, reasons, windowState }.
 * Order: invalid, unverified, historical, stale, undated, closed, current.
 */
export function evaluateFact(fact, now, options = {}) {
  const maxAge = options.maxVerificationAgeDays ?? MAX_VERIFICATION_AGE_DAYS;
  const domains = options.officialDomains ?? OFFICIAL_DOMAINS;
  const today = istDay(now);
  const reasons = [];
  const out = (status, windowState = null) => ({ status, showAsCurrent: status === FACT_STATUS.CURRENT, reasons, windowState });

  const host = fact && typeof fact.sourceUrl === 'string' ? hostOf(fact.sourceUrl) : null;
  if (!host) reasons.push('source_missing_or_not_https');
  else if (!isOfficialHost(host, domains)) reasons.push('source_not_official_domain');
  if (!fact || !fact.statement || !String(fact.statement).trim()) reasons.push('statement_missing');
  if (!fact || !fact.issuer) reasons.push('issuer_missing');
  const verified = fact ? parseDay(fact.lastVerifiedOn) : null;
  if (!verified) reasons.push('last_verified_missing_or_malformed');
  else if (verified > today) reasons.push('last_verified_in_future');
  if (fact && fact.publishedOn != null) {
    if (!parseDay(fact.publishedOn)) reasons.push('published_malformed');
    else if (parseDay(fact.publishedOn) > today) reasons.push('published_in_future');
  }
  for (const key of ['opensOn', 'closesOn']) {
    if (fact && fact[key] != null && !parseDay(fact[key])) reasons.push(`${key}_malformed`);
  }
  if (fact && fact.academicYear != null && !isValidAcademicYear(fact.academicYear)) reasons.push('academic_year_malformed');
  if (reasons.length) return out(FACT_STATUS.INVALID);

  if (fact.reviewStatus === 'unverified') {
    reasons.push('not_reviewed');
    return out(FACT_STATUS.UNVERIFIED);
  }

  let windowState = null;
  if (fact.closesOn) windowState = endOfDay(fact.closesOn) < startOfDay(today) ? 'closed' : 'open';
  else if (fact.opensOn) windowState = 'open_ended';
  if (fact.opensOn && today < fact.opensOn) windowState = 'not_started';

  const currentYear = options.currentAcademicYear ?? academicYearFor(today);
  if (fact.academicYear && fact.academicYear !== currentYear) {
    reasons.push(`academic_year_${fact.academicYear}_is_not_${currentYear}`);
    return out(FACT_STATUS.HISTORICAL, windowState);
  }
  if (dayDiff(verified, today) > maxAge) {
    reasons.push(`last_verified_more_than_${maxAge}_days_ago`);
    return out(FACT_STATUS.STALE, windowState);
  }
  if (!fact.publishedOn) {
    reasons.push('publication_date_not_printed_in_source');
    return out(FACT_STATUS.UNDATED, windowState);
  }
  if (windowState === 'closed') {
    reasons.push('closing_day_passed');
    return out(FACT_STATUS.CLOSED, windowState);
  }
  if (fact.timezoneStated === false) reasons.push('timezone_not_stated_by_source_ist_assumed');
  return out(FACT_STATUS.CURRENT, windowState);
}

function factView(fact, evaluation) {
  return {
    id: fact.id,
    kind: fact.kind,
    statement: evaluation.showAsCurrent ? fact.statement : null,
    statementIfOfficiallyConfirmed: evaluation.showAsCurrent ? undefined : fact.statement,
    status: evaluation.status,
    showAsCurrent: evaluation.showAsCurrent,
    reasons: evaluation.reasons,
    windowState: evaluation.windowState,
    scope: fact.scope,
    issuer: fact.issuer,
    sourceUrl: fact.sourceUrl,
    sourceTitle: fact.sourceTitle,
    publishedOn: fact.publishedOn ?? null,
    academicYear: fact.academicYear ?? null,
    lastVerifiedOn: fact.lastVerifiedOn,
  };
}

/**
 * Builds the checklist for a stage. A fact that is not current is listed with its status and reason but its text is held back
 * under `statementIfOfficiallyConfirmed`, so a UI cannot print it as current by accident. A step with no current fact is marked
 * `needsOfficialCheck`.
 */
export function buildChecklist(stageId, now, options = {}) {
  const stage = TRANSITION_STAGES[stageId];
  if (!stage) throw new Error(`Unknown stage: ${stageId}`);
  const facts = options.facts ?? TRANSITION_FACTS;
  const byId = new Map(facts.map((f) => [f.id, f]));
  const steps = stage.steps.map((step) => {
    const views = step.factIds.map((id) => {
      const fact = byId.get(id);
      if (!fact) return { id, status: 'missing', showAsCurrent: false, statement: null, reasons: ['fact_not_found'] };
      return factView(fact, evaluateFact(fact, now, options));
    });
    return {
      id: step.id,
      title: step.title,
      action: step.action,
      facts: views,
      needsOfficialCheck: !views.some((v) => v.showAsCurrent),
    };
  });
  return {
    stageId,
    label: stage.label,
    asOf: istDay(now),
    timezone: TIMEZONE,
    disclaimer:
      'Public information only, not legal or eligibility advice. Check the scheme guidelines and the official portal. This tool never asks for Aadhaar, bank details, passwords or OTPs.',
    steps,
  };
}

// ---------------------------------------------------------------- local progress

/** Progress is a set of checked step ids. No labels, names or free text. */
export function createProgress() {
  return { stageId: null, done: [] };
}

const allStepIds = (stageId) => TRANSITION_STAGES[stageId].steps.map((s) => s.id);

export function markStep(progress, stageId, stepId, done = true) {
  if (!TRANSITION_STAGES[stageId]) throw new Error(`Unknown stage: ${stageId}`);
  if (!allStepIds(stageId).includes(stepId)) throw new Error(`Unknown step for ${stageId}: ${stepId}`);
  const base = progress && progress.stageId === stageId ? progress.done : [];
  const set = new Set(base);
  if (done) set.add(stepId);
  else set.delete(stepId);
  return { stageId, done: [...set] };
}

/** Counts only steps that belong to the stage, so a stale saved list cannot inflate the figure. */
export function progressSummary(progress, stageId) {
  const ids = allStepIds(stageId);
  const done = progress && progress.stageId === stageId ? ids.filter((id) => progress.done.includes(id)) : [];
  return { done: done.length, total: ids.length, remaining: ids.filter((id) => !done.includes(id)) };
}

// ---------------------------------------------------------------- printable text

/** Plain text for print or screen readers. Held-back facts are shown only as "needs official check". */
export function printableChecklist(checklist) {
  const lines = [checklist.label, `As of ${checklist.asOf} (${checklist.timezone})`, ''];
  checklist.steps.forEach((step, i) => {
    lines.push(`${i + 1}. ${step.title}`, `   ${step.action}`);
    for (const f of step.facts) {
      if (f.showAsCurrent) {
        lines.push(`   - ${f.statement} [${f.issuer}; published ${f.publishedOn}; verified ${f.lastVerifiedOn}; ${f.sourceUrl}]`);
      } else {
        lines.push(`   - Not confirmed as current (${f.status}: ${f.reasons.join(', ')}). Check ${f.sourceUrl || 'the official portal'}.`);
      }
    }
    lines.push('');
  });
  lines.push(checklist.disclaimer);
  return lines.join('\n');
}

/** Summary for editors: how many facts are in each status today. */
export function freshnessReport(now, options = {}) {
  const facts = options.facts ?? TRANSITION_FACTS;
  const counts = {};
  const items = facts.map((f) => {
    const e = evaluateFact(f, now, options);
    counts[e.status] = (counts[e.status] || 0) + 1;
    return { id: f.id, status: e.status, reasons: e.reasons };
  });
  return { asOf: istDay(now), counts, items };
}

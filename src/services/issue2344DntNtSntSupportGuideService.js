/**
 * DNT, NT and SNT student support guide: provenance, freshness and indicative-eligibility engine (#2344).
 *
 * A pure, dependency-free service. Scheme facts live in src/data/dntNtSntSupportData.js, each with an official source URL, the
 * publication date the source states, a last-verified day and a verification status. This service never adds a fact. It only
 * decides whether a fact or an application window may be shown as current, and it says why when it may not.
 *
 * A fact is shown as current only when it is marked verified, has an https official-domain source, a stated publication date, a
 * last-verified day that is recent enough, and the scheme's stated validity period has not ended. Otherwise it is shown as
 * "not verified", "period ended", "publication date missing" or "stale", never as current.
 *
 * An application window exists only from an official dated notice. With no notice the state is `not_announced`; a window is
 * never guessed from last year's dates. Deadline extensions count only when they carry their own official source.
 *
 * Dates are calendar days (YYYY-MM-DD) in India Standard Time (Asia/Kolkata, UTC+05:30). A closing day is open until 23:59:59.999
 * IST on that day.
 *
 * The indicative check is non-binding. It accepts four coarse, non-identifying answers, keeps nothing, sends nothing, and never
 * says a student is eligible or will be approved. It does not ask for community, Aadhaar, bank, phone, OTP or any certificate.
 */

export const GUIDE_SCHEMA_VERSION = 1;
export const TIMEZONE = 'Asia/Kolkata';
const IST_OFFSET = '+05:30';
const DAY_MS = 24 * 60 * 60 * 1000;

/** A fact or window last verified longer ago than this many days is stale, never current. */
export const MAX_FACT_AGE_DAYS = 90;
export const MAX_WINDOW_AGE_DAYS = 30;

export const OFFICIAL_DOMAINS = Object.freeze(['gov.in', 'nic.in']);

export const FACT_STATUS = Object.freeze({
  CURRENT: 'current',
  UNVERIFIED: 'unverified',
  INVALID: 'invalid',
  PERIOD_ENDED: 'period_ended',
  DATE_MISSING: 'publication_date_missing',
  STALE: 'stale',
});

export const WINDOW_STATUS = Object.freeze({
  NOT_ANNOUNCED: 'not_announced',
  INVALID: 'invalid',
  STALE: 'stale',
  UPCOMING: 'upcoming',
  OPEN: 'open',
  CLOSED: 'closed',
});

// ---------------------------------------------------------------- dates

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Parses a strict calendar day. Returns null for anything that is not a real date. */
export function parseDay(value) {
  if (typeof value !== 'string') return null;
  const m = DATE_RE.exec(value);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) return null;
  return value;
}

/** The calendar day in India for a moment in time. */
export function istDay(now) {
  const t = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (Number.isNaN(t)) throw new TypeError('A valid date is required');
  return new Date(t + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

const startOfDay = (day) => new Date(`${day}T00:00:00.000${IST_OFFSET}`).getTime();
const dayDiff = (fromDay, toDay) => Math.round((startOfDay(toDay) - startOfDay(fromDay)) / DAY_MS);

/** A parsed academic year such as 2025-26, or null. The second part must be the year after the first, modulo 100. */
export function parseAcademicYear(value) {
  if (typeof value !== 'string') return null;
  const m = /^(\d{4})-(\d{2})$/.exec(value);
  if (!m) return null;
  const start = Number(m[1]);
  return (start + 1) % 100 === Number(m[2]) ? { start, label: value } : null;
}

// ---------------------------------------------------------------- sources

/** True for an https URL whose host is an official domain or a subdomain of one (fakegov.in and gov.in.evil.com fail). */
export function isOfficialHttpsUrl(url, domains = OFFICIAL_DOMAINS) {
  if (typeof url !== 'string') return false;
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' || u.username || u.password) return false;
  const host = u.hostname.toLowerCase();
  return domains.some((d) => host === d || host.endsWith(`.${d}`));
}

// ---------------------------------------------------------------- facts

/**
 * Decides whether one fact may be shown as current. Returns { status, showAsCurrent, reasons }.
 * Order: invalid, unverified, period_ended, publication_date_missing, stale, current.
 */
export function evaluateFact(fact, scheme, now, { maxAgeDays = MAX_FACT_AGE_DAYS } = {}) {
  const today = istDay(now);
  const reasons = [];
  const result = (status) => ({ status, showAsCurrent: status === FACT_STATUS.CURRENT, reasons });

  if (!fact || typeof fact.id !== 'string' || !fact.id || typeof fact.text !== 'string' || !fact.text.trim()) {
    reasons.push('Fact needs an id and text.');
    return result(FACT_STATUS.INVALID);
  }
  if (fact.verification !== 'verified' || !fact.sourceUrl) {
    reasons.push('No official source verified this statement.');
    return result(FACT_STATUS.UNVERIFIED);
  }
  if (!isOfficialHttpsUrl(fact.sourceUrl)) reasons.push('Source is not an https gov.in or nic.in link.');
  const verified = parseDay(fact.lastVerifiedOn);
  if (!verified) reasons.push('Last-verified day is missing or malformed.');
  else if (verified > today) reasons.push('Last-verified day is in the future.');
  if (fact.publishedOn != null && !parseDay(fact.publishedOn)) reasons.push('Publication date is malformed.');
  else if (fact.publishedOn && fact.publishedOn > today) reasons.push('Publication date is in the future.');
  if (reasons.length) return result(FACT_STATUS.INVALID);

  const end = scheme && scheme.validThrough;
  if (end != null) {
    if (!parseDay(end)) {
      reasons.push('Scheme validity end is malformed.');
      return result(FACT_STATUS.INVALID);
    }
    if (today > end) {
      reasons.push(`The scheme period in the source ended on ${end}; continuation is not verified.`);
      return result(FACT_STATUS.PERIOD_ENDED);
    }
  }
  if (!fact.publishedOn) {
    reasons.push('The source does not state a publication date.');
    return result(FACT_STATUS.DATE_MISSING);
  }
  if (dayDiff(verified, today) > maxAgeDays) {
    reasons.push(`Last verified ${dayDiff(verified, today)} days ago (limit ${maxAgeDays}).`);
    return result(FACT_STATUS.STALE);
  }
  return result(FACT_STATUS.CURRENT);
}

// ---------------------------------------------------------------- application windows

/**
 * Evaluates the official dated notices for one scheme and academic year. With no valid notice the result is `not_announced`.
 * A window needs academicYear, opensOn, closesOn, publishedOn, lastVerifiedOn and an official https sourceUrl. An extension
 * (`extensions: [{ closesOn, publishedOn, sourceUrl }]`) replaces the closing day only when it has its own official source,
 * is published on or before the day it extends to, and moves the day later. Invalid extensions are ignored and reported.
 */
export function evaluateWindow(scheme, academicYear, now, { maxAgeDays = MAX_WINDOW_AGE_DAYS } = {}) {
  const today = istDay(now);
  const base = { schemeId: scheme && scheme.id, academicYear, sourceUrl: null, publishedOn: null, lastVerifiedOn: null, opensOn: null, closesOn: null, showAsOpen: false, warnings: [] };
  if (!parseAcademicYear(academicYear)) return { ...base, status: WINDOW_STATUS.INVALID, reasons: ['Academic year must look like 2025-26.'] };

  const notices = ((scheme && scheme.applicationWindows) || []).filter((w) => w && w.academicYear === academicYear);
  if (!notices.length) return { ...base, status: WINDOW_STATUS.NOT_ANNOUNCED, reasons: ['No official dated notice has been recorded for this academic year.'] };

  // The notice published most recently supersedes earlier ones for the same year.
  const win = [...notices].sort((a, b) => String(b.publishedOn).localeCompare(String(a.publishedOn)))[0];
  const reasons = [];
  if (!isOfficialHttpsUrl(win.sourceUrl)) reasons.push('Notice has no https gov.in or nic.in source.');
  for (const k of ['opensOn', 'closesOn', 'publishedOn', 'lastVerifiedOn']) if (!parseDay(win[k])) reasons.push(`${k} is missing or malformed.`);
  if (!reasons.length) {
    if (win.closesOn < win.opensOn) reasons.push('Closing day is before the opening day.');
    if (win.publishedOn > today || win.lastVerifiedOn > today) reasons.push('Notice or verification date is in the future.');
  }
  const filled = { ...base, sourceUrl: win.sourceUrl || null, publishedOn: win.publishedOn || null, lastVerifiedOn: win.lastVerifiedOn || null };
  if (reasons.length) return { ...filled, status: WINDOW_STATUS.INVALID, reasons };

  let closesOn = win.closesOn;
  const warnings = [];
  for (const ext of win.extensions || []) {
    const ok = ext && isOfficialHttpsUrl(ext.sourceUrl) && parseDay(ext.closesOn) && parseDay(ext.publishedOn) && ext.closesOn > closesOn && ext.publishedOn <= ext.closesOn && ext.publishedOn <= today;
    if (ok) closesOn = ext.closesOn;
    else warnings.push('An extension without a valid official source, date or later closing day was ignored.');
  }
  const out = { ...filled, opensOn: win.opensOn, closesOn, warnings };
  // A passed closing day is final whatever the verification age; only upcoming/open claims need a fresh verification.
  if (today > closesOn) return { ...out, status: WINDOW_STATUS.CLOSED, reasons: [] };
  if (dayDiff(win.lastVerifiedOn, today) > maxAgeDays) return { ...out, status: WINDOW_STATUS.STALE, reasons: ['Notice was last verified too long ago to show as open.'] };
  if (today < win.opensOn) return { ...out, status: WINDOW_STATUS.UPCOMING, reasons: [] };
  return { ...out, status: WINDOW_STATUS.OPEN, showAsOpen: true, reasons: [] };
}

// ---------------------------------------------------------------- guide

/**
 * Builds the guide for a date. Facts go to `confirmed` (shown as current) or `notCurrent` (with status and reasons), so an
 * unverified, stale or period-ended statement can never appear among the confirmed ones.
 */
export function buildGuide(schemes, now, { academicYear = null } = {}) {
  return (schemes || []).map((scheme) => {
    const confirmed = [];
    const notCurrent = [];
    for (const fact of scheme.facts || []) {
      const ev = evaluateFact(fact, scheme, now);
      const entry = { id: fact.id, text: fact.text, sourceUrl: fact.sourceUrl || null, publishedOn: fact.publishedOn || null, lastVerifiedOn: fact.lastVerifiedOn || null, status: ev.status, reasons: ev.reasons };
      (ev.showAsCurrent ? confirmed : notCurrent).push(entry);
    }
    return {
      id: scheme.id,
      name: scheme.name,
      benefitCategory: scheme.benefitCategory,
      version: scheme.version,
      continuationStatus: scheme.continuationStatus || 'not_verified',
      confirmed,
      notCurrent,
      window: academicYear ? evaluateWindow(scheme, academicYear, now) : null,
    };
  });
}

/** Facts whose last verification is older than the limit, for the review queue. A stale fact is a prompt to re-check, not to publish. */
export function staleSources(schemes, now, { maxAgeDays = MAX_FACT_AGE_DAYS } = {}) {
  const today = istDay(now);
  const out = [];
  for (const scheme of schemes || []) {
    for (const fact of scheme.facts || []) {
      const day = parseDay(fact.lastVerifiedOn);
      if (fact.verification === 'verified' && (!day || dayDiff(day, today) > maxAgeDays)) out.push({ schemeId: scheme.id, factId: fact.id, lastVerifiedOn: fact.lastVerifiedOn || null });
    }
  }
  return out;
}

// ---------------------------------------------------------------- change alerts and human review

/** Lists what differs between two versions of a scheme's facts. Every entry needs human review before it is published. */
export function diffFacts(previous, next) {
  const before = new Map(((previous && previous.facts) || []).map((f) => [f.id, f]));
  const after = new Map(((next && next.facts) || []).map((f) => [f.id, f]));
  const changes = [];
  for (const [id, f] of after) {
    if (!before.has(id)) changes.push({ factId: id, kind: 'added', fields: ['text'], requiresReview: true });
    else {
      const old = before.get(id);
      const fields = ['text', 'sourceUrl', 'publishedOn', 'verification'].filter((k) => (old[k] ?? null) !== (f[k] ?? null));
      if (fields.length) changes.push({ factId: id, kind: 'changed', fields, requiresReview: true });
    }
  }
  for (const id of before.keys()) if (!after.has(id)) changes.push({ factId: id, kind: 'removed', fields: [], requiresReview: true });
  return changes;
}

/**
 * Publishes a proposed revision only with a named editor, a different named reviewer and a note. Returns a new scheme record
 * with a higher version and a change-history entry; the inputs are not modified. Nothing is published without the reviewer.
 */
export function publishRevision(current, proposed, { editor, reviewer, note, now }) {
  const name = (s) => (typeof s === 'string' ? s.trim() : '');
  if (!name(editor) || !name(reviewer)) throw new Error('Editor and reviewer are both required');
  if (name(editor).toLowerCase() === name(reviewer).toLowerCase()) throw new Error('The reviewer must be a different person from the editor');
  if (!name(note)) throw new Error('A review note is required');
  const changes = diffFacts(current, proposed);
  if (!changes.length) throw new Error('Nothing changed');
  const on = istDay(now);
  return {
    ...proposed,
    version: (current.version || 0) + 1,
    changeHistory: [...(current.changeHistory || []), { version: (current.version || 0) + 1, on, editor: name(editor), reviewer: name(reviewer), note: name(note), changes }],
  };
}

// ---------------------------------------------------------------- indicative, non-binding check

const ANSWER_VALUES = Object.freeze({
  studyStage: ['class_9_10', 'after_class_10', 'unsure'],
  institutionType: ['government_school', 'other_institution', 'unsure'],
  familyIncomeBand: ['up_to_2_5_lakh', 'above_2_5_lakh', 'unsure'],
  hasValidCategoryCertificate: ['yes', 'no', 'unsure'],
});

/**
 * Compares four coarse answers with the pre-matric conditions recorded for PM YASASVI. It never asks about community, never
 * stores anything, and never returns "eligible": the result is `indicative_match`, `indicative_mismatch` or `incomplete`,
 * with a reminder that the administering authority decides. After class 10 only the income answer can be compared, because the
 * post-matric conditions are not recorded in full.
 */
export function indicativeCheck(answers) {
  const input = answers || {};
  const unknownKeys = Object.keys(input).filter((k) => !(k in ANSWER_VALUES));
  if (unknownKeys.length) throw new Error(`Answers not accepted: ${unknownKeys.join(', ')}`);
  for (const [k, allowed] of Object.entries(ANSWER_VALUES)) {
    if (input[k] !== undefined && !allowed.includes(input[k])) throw new Error(`Invalid answer for ${k}`);
  }
  const a = { studyStage: 'unsure', institutionType: 'unsure', familyIncomeBand: 'unsure', hasValidCategoryCertificate: 'unsure', ...input };
  const checks = [];
  const check = (id, ok, label) => checks.push({ id, result: ok === null ? 'unknown' : ok ? 'matches' : 'does_not_match', label });

  const preMatric = a.studyStage === 'class_9_10';
  check('stage', a.studyStage === 'unsure' ? null : a.studyStage !== 'unsure', 'Study stage chosen');
  check('income', a.familyIncomeBand === 'unsure' ? null : a.familyIncomeBand === 'up_to_2_5_lakh', 'Family income not above Rs 2,50,000 a year (as stated in the guideline)');
  check('certificate', a.hasValidCategoryCertificate === 'unsure' ? null : a.hasValidCategoryCertificate === 'yes', 'A valid category certificate is available');
  if (preMatric) check('institution', a.institutionType === 'unsure' ? null : a.institutionType === 'government_school', 'Studying in a Government School (pre-matric condition)');

  const decisive = checks.filter((c) => c.id !== 'stage');
  let outcome = 'incomplete';
  if (a.studyStage !== 'unsure') {
    if (decisive.some((c) => c.result === 'does_not_match')) outcome = 'indicative_mismatch';
    else if (decisive.every((c) => c.result === 'matches')) outcome = 'indicative_match';
  }
  return {
    outcome,
    checks,
    nonBinding: true,
    stored: false,
    notice: 'This is an indicative guide only. It does not decide eligibility or promise approval. The administering authority decides. Never share Aadhaar, bank details, OTPs or passwords with anyone who offers to apply for you.',
  };
}

// ---------------------------------------------------------------- printable checklist

/** Plain-text checklist. Confirmed facts and not-current facts are printed under separate headings so they cannot be confused. */
export function printableChecklist(guide) {
  const lines = ['DNT, NT and SNT student support guide (indicative; check the official source before acting)', ''];
  for (const s of guide || []) {
    lines.push(`${s.name} [${s.benefitCategory}]`);
    lines.push('  Confirmed from an official source:');
    if (!s.confirmed.length) lines.push('    (none)');
    for (const f of s.confirmed) lines.push(`    - ${f.text} (source: ${f.sourceUrl}; published ${f.publishedOn}; last verified ${f.lastVerifiedOn})`);
    lines.push('  NOT confirmed as current:');
    if (!s.notCurrent.length) lines.push('    (none)');
    for (const f of s.notCurrent) lines.push(`    - [${f.status}] ${f.text}${f.sourceUrl ? ` (source: ${f.sourceUrl})` : ''}`);
    if (s.window) lines.push(`  Application window ${s.window.academicYear}: ${s.window.status}${s.window.closesOn ? ` (${s.window.opensOn} to ${s.window.closesOn})` : ''}`);
    lines.push('');
  }
  lines.push('Never share Aadhaar, bank details, OTPs or passwords with agents. Applications are made only on the official portal.');
  return lines.join('\n');
}

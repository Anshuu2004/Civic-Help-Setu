/**
 * Tribal higher-education support navigator (#2345).
 *
 * Pure, dependency-free. Scheme facts live in src/data/tribalHigherEducationData.js with field-level provenance; this service only
 * decides whether a fact may be shown as current, reports application-window state, runs an indicative non-binding pathway check on
 * coarse answers, and applies human-reviewed record changes. It never decides eligibility and never invents a date, amount or contact.
 *
 * Dates are calendar days (YYYY-MM-DD) in India Standard Time. A closing day is open until 23:59:59.999 IST.
 */
import { TRIBAL_HE_SCHEMES, TRIBAL_HE_WINDOWS } from '../data/tribalHigherEducationData.js';

export const TIMEZONE = 'Asia/Kolkata';
const IST_OFFSET = '+05:30';
const DAY_MS = 24 * 60 * 60 * 1000;

/** A fact last verified longer ago than this is stale and is never shown as current. */
export const MAX_VERIFICATION_AGE_DAYS = 90;

export const FACT_STATUS = Object.freeze({
  CURRENT: 'current',
  STALE: 'stale',
  UNVERIFIED: 'unverified',
  NOT_APPLICABLE_YEAR: 'not_applicable_year',
  NO_SOURCE: 'no_source',
});

export const WINDOW_STATE = Object.freeze({
  NOT_ANNOUNCED: 'not_announced',
  UPCOMING: 'upcoming',
  OPEN: 'open',
  CLOSED: 'closed',
  UNVERIFIED: 'unverified',
});

export const BENEFIT_KINDS = Object.freeze({
  scholarship: 'Scholarship: a grant towards study costs, awarded on stated criteria.',
  fellowship: 'Fellowship: a research stipend for M.Phil or Ph.D scholars.',
  coaching: 'Coaching: support for exam or entrance preparation.',
  stipend: 'Stipend: a regular monthly payment, often one component of a scholarship or fellowship.',
  'fee-concession': 'Fee concession: a reduction or waiver of fees by the institute.',
  reimbursement: 'Reimbursement: fees paid first by the student and repaid later on proof.',
  loan: 'Loan assistance: repayable credit or interest subsidy; this is not a grant.',
});

// ---------------------------------------------------------------- dates

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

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

export function istDay(now) {
  const t = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (Number.isNaN(t)) throw new TypeError('A valid date is required');
  return new Date(t + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

const dayDiff = (fromDay, toDay) => Math.round((startOfDay(toDay) - startOfDay(fromDay)) / DAY_MS);

/** Academic year label for a day. The year is taken to start on 1 June (documented assumption); pass an explicit year to override. */
export function academicYearOf(day) {
  const [y, m] = day.split('-').map(Number);
  const start = m >= 6 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

const yearStart = (label) => (/^\d{4}-\d{2}$/.test(label || '') ? Number(label.slice(0, 4)) : null);

const isHttps = (url) => {
  try { return new URL(url).protocol === 'https:'; } catch { return false; }
};

// ---------------------------------------------------------------- facts

/**
 * Decides whether one fact may be shown as current. Order: no usable source, unverified, bad/future verification date, stale,
 * outside the guideline period. A fact is shown as current only when status is `current`.
 */
export function evaluateFact(fact, now, { academicYear, guidelinePeriod = null, maxAgeDays = MAX_VERIFICATION_AGE_DAYS } = {}) {
  const reasons = [];
  const warnings = [];
  const today = istDay(now);
  const result = (status) => ({ id: fact.id, status, showAsCurrent: status === FACT_STATUS.CURRENT, reasons, warnings });

  if (!fact.sourceUrl || !isHttps(fact.sourceUrl)) {
    reasons.push('No https official source link is recorded.');
    return result(FACT_STATUS.NO_SOURCE);
  }
  if (fact.status !== 'verified') {
    reasons.push(fact.unverifiedReason || 'Marked unverified by the editor.');
    return result(FACT_STATUS.UNVERIFIED);
  }
  const verified = parseDay(fact.lastVerifiedOn);
  if (!verified) {
    reasons.push('Last-verified date is missing or malformed.');
    return result(FACT_STATUS.UNVERIFIED);
  }
  if (verified > today) {
    reasons.push('Last-verified date is in the future.');
    return result(FACT_STATUS.UNVERIFIED);
  }
  if (fact.publishedOn != null) {
    const pub = parseDay(fact.publishedOn);
    if (!pub || pub > today || pub > verified) {
      reasons.push('Publication date is malformed, in the future, or after the verification date.');
      return result(FACT_STATUS.UNVERIFIED);
    }
  } else if (fact.publishedNote) {
    warnings.push(`Publication date not stated by the source. ${fact.publishedNote}`);
  } else {
    reasons.push('Neither a publication date nor a note explaining its absence is recorded.');
    return result(FACT_STATUS.UNVERIFIED);
  }
  const age = dayDiff(verified, today);
  if (age > maxAgeDays) {
    reasons.push(`Last verified ${age} days ago; the limit is ${maxAgeDays}.`);
    return result(FACT_STATUS.STALE);
  }
  if (guidelinePeriod && academicYear) {
    const y = yearStart(academicYear);
    const from = yearStart(guidelinePeriod.fromAcademicYear);
    const to = yearStart(guidelinePeriod.toAcademicYear);
    if (y === null || from === null || to === null || y < from || y > to) {
      reasons.push(`The source covers ${guidelinePeriod.fromAcademicYear} to ${guidelinePeriod.toAcademicYear}; ${academicYear} is not confirmed.`);
      return result(FACT_STATUS.NOT_APPLICABLE_YEAR);
    }
  }
  if (fact.conflict) warnings.push('Official documents disagree on this point.');
  return result(FACT_STATUS.CURRENT);
}

/** Splits a scheme's facts into those safe to show as current and those withheld, each with reasons. */
export function evaluateScheme(scheme, now, { academicYear } = {}) {
  const year = academicYear || academicYearOf(istDay(now));
  const current = [];
  const withheld = [];
  for (const f of scheme.facts) {
    const r = evaluateFact(f, now, { academicYear: year, guidelinePeriod: scheme.guidelinePeriod });
    (r.showAsCurrent ? current : withheld).push({ fact: f, evaluation: r });
  }
  return { schemeId: scheme.id, academicYear: year, current, withheld };
}

// ---------------------------------------------------------------- application windows

/**
 * State of an application window for a scheme and academic year. Only a dated official notice with an https link, a publication
 * date and a recent verification date can produce open/upcoming/closed. With no notice the state is `not_announced`.
 */
export function windowState(schemeId, academicYear, now, { windows = TRIBAL_HE_WINDOWS, maxAgeDays = MAX_VERIFICATION_AGE_DAYS } = {}) {
  const matches = windows.filter((w) => w.schemeId === schemeId && w.academicYear === academicYear);
  if (!matches.length) return { state: WINDOW_STATE.NOT_ANNOUNCED, academicYear, reasons: ['No dated official notice is recorded.'] };
  // The latest published notice wins, so an extension replaces the earlier closing day.
  const w = [...matches].sort((a, b) => String(b.publishedOn).localeCompare(String(a.publishedOn)))[0];
  const today = istDay(now);
  const bad = (reason) => ({ state: WINDOW_STATE.UNVERIFIED, academicYear, reasons: [reason], window: w });
  if (!w.noticeUrl || !isHttps(w.noticeUrl)) return bad('The notice has no https source link.');
  if (!parseDay(w.publishedOn)) return bad('The notice has no valid publication date.');
  if (!parseDay(w.lastVerifiedOn) || w.lastVerifiedOn > today) return bad('The last-verified date is missing, malformed or in the future.');
  if (dayDiff(w.lastVerifiedOn, today) > maxAgeDays) return bad('The notice was last verified too long ago; confirm it on the official portal.');
  if (!parseDay(w.opensOn) || !parseDay(w.closesOn) || w.closesOn < w.opensOn) return bad('Opening or closing day is missing or out of order.');
  const now_ = now instanceof Date ? now.getTime() : new Date(now).getTime();
  let state = WINDOW_STATE.OPEN;
  if (now_ < startOfDay(w.opensOn)) state = WINDOW_STATE.UPCOMING;
  else if (now_ > endOfDay(w.closesOn)) state = WINDOW_STATE.CLOSED;
  return { state, academicYear, reasons: [], window: w, extended: matches.length > 1 };
}

// ---------------------------------------------------------------- indicative navigator

const SENSITIVE_PATTERNS = Object.freeze([
  { code: 'aadhaar_like', re: /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/ },
  { code: 'phone_like', re: /(?:\+?91[\s-]?)?\b[6-9]\d{9}\b/ },
  { code: 'email', re: /[^\s@]+@[^\s@]+\.[^\s@]+/ },
  { code: 'otp_or_password', re: /\b(otp|password|passcode|pin)\b\s*[:=]?\s*\S+/i },
  { code: 'account_number_like', re: /\b\d{9,18}\b/ },
  { code: 'ifsc_like', re: /\b[A-Z]{4}0[A-Z0-9]{6}\b/ },
]);

export function findSensitiveIdentifiers(text) {
  if (typeof text !== 'string') return [];
  return SENSITIVE_PATTERNS.filter((p) => p.re.test(text)).map((p) => p.code);
}

export const STUDY_LEVELS = Object.freeze(['graduate', 'postgraduate', 'mphil_phd', 'other']);
export const COURSE_MODES = Object.freeze(['regular_full_time', 'part_time', 'distance_online', 'unsure']);
export const INSTITUTION_STATUS = Object.freeze(['on_ministry_list', 'not_on_ministry_list', 'unsure']);
/** Answers are deliberately coarse: no caste, income, identity number, name or document is asked for or kept. */
export const ANSWER_KEYS = Object.freeze(['studyLevel', 'courseMode', 'institutionStatus', 'admissionRoute']);
export const ADMISSION_ROUTES = Object.freeze(['merit', 'management_quota', 'unsure']);

const ENUMS = { studyLevel: STUDY_LEVELS, courseMode: COURSE_MODES, institutionStatus: INSTITUTION_STATUS, admissionRoute: ADMISSION_ROUTES };

/**
 * Indicative, non-binding pathway check. Returns which pathway to read about first, never an eligibility decision. Answers stay in
 * memory with the caller; nothing is sent or stored here. Unknown keys or sensitive-looking values are refused.
 */
export function suggestPathways(answers, now, { schemes = TRIBAL_HE_SCHEMES } = {}) {
  if (!answers || typeof answers !== 'object') throw new Error('Answers are required');
  for (const [k, v] of Object.entries(answers)) {
    if (!ANSWER_KEYS.includes(k)) throw new Error(`Answer not allowed: ${k}`);
    if (findSensitiveIdentifiers(String(v)).length) throw new Error(`Answer for ${k} looks like a sensitive identifier`);
    if (!ENUMS[k].includes(v)) throw new Error(`Unknown value for ${k}`);
  }
  const { studyLevel = 'other', courseMode = 'unsure', institutionStatus = 'unsure', admissionRoute = 'unsure' } = answers;
  const out = [];
  const notes = [];

  if (studyLevel === 'mphil_phd') {
    const unsureMode = courseMode === 'unsure';
    if (courseMode === 'part_time' || courseMode === 'distance_online') {
      out.push({ pathway: 'fellowship', fit: 'does_not_match', why: 'The 2017 guidelines describe regular, full-time M.Phil/Ph.D courses; this is unconfirmed for the current guidelines.' });
    } else {
      out.push({ pathway: 'fellowship', fit: unsureMode ? 'check_details' : 'worth_reading', why: 'Fellowship rules in the only text read are from 2017 and are unverified; confirm on the Ministry portal.' });
    }
  } else if (studyLevel === 'graduate' || studyLevel === 'postgraduate') {
    if (institutionStatus === 'not_on_ministry_list') {
      out.push({ pathway: 'scholarship', fit: 'does_not_match', why: 'The scholarship covers institutions notified by the Ministry.' });
    } else if (admissionRoute === 'management_quota') {
      out.push({ pathway: 'scholarship', fit: 'does_not_match', why: 'Management-quota admission in a private institute is not entitled, per the guidelines.' });
    } else {
      const unsure = institutionStatus === 'unsure' || admissionRoute === 'unsure';
      out.push({ pathway: 'scholarship', fit: unsure ? 'check_details' : 'worth_reading', why: 'Check that the institution and course are on the Ministry list and that the admission was on merit.' });
    }
    if (institutionStatus !== 'on_ministry_list') {
      out.push({ pathway: 'post_matric_st', fit: 'check_details', why: "Students outside the Ministry's top-class institutes may fall under the State/UT-run Post Matric Scholarship; the State portal sets dates." });
    }
    if (studyLevel === 'postgraduate') {
      out.push({ pathway: 'overseas', fit: 'check_details', why: "Only if you plan a Master's, Ph.D or post-doctoral course abroad; Bachelor-level study abroad is not covered." });
    }
    if (courseMode === 'part_time' || courseMode === 'distance_online') notes.push('The guidelines read do not say how part-time or distance courses are treated; confirm with the institute and the Ministry.');
  } else {
    notes.push('The pathways recorded here cover Graduate, Post Graduate and M.Phil/Ph.D study only.');
  }
  out.push({ pathway: 'coaching', fit: 'not_verified', why: 'Only a 2007-08 coaching document was found; current status is unconfirmed.' });
  notes.push('This is not an eligibility decision and does not promise approval. Category, income and institute checks are done by the official portal and institute.');
  notes.push('Never share Aadhaar, bank details, OTPs or passwords with anyone claiming to help with a scholarship, and never pay an agent.');
  const schemeStatus = schemes.map((s) => evaluateScheme(s, now));
  return { indicative: true, pathways: out, notes, sources: schemeStatus };
}

// ---------------------------------------------------------------- human-reviewed change

/**
 * Applies an editor's change to a scheme record only after a different person approves it. Returns a new record with a history entry;
 * the input is never mutated. Editors may change a fact's value, source, dates and status, nothing else.
 */
export function applyReviewedChange(scheme, change, { now }) {
  const { factId, fields, proposer, reviewer, note } = change;
  if (!proposer || !reviewer) throw new Error('Proposer and reviewer are required');
  if (proposer === reviewer) throw new Error('A different person must review the change');
  if (!note || !String(note).trim()) throw new Error('A review note is required');
  const allowed = ['value', 'sourceUrl', 'publishedOn', 'publishedNote', 'lastVerifiedOn', 'status', 'unverifiedReason'];
  const bad = Object.keys(fields || {}).filter((k) => !allowed.includes(k));
  if (bad.length) throw new Error(`Fields not allowed: ${bad.join(', ')}`);
  const target = scheme.facts.find((f) => f.id === factId);
  if (!target) throw new Error(`Unknown fact: ${factId}`);
  for (const v of Object.values(fields)) {
    if (findSensitiveIdentifiers(String(v)).some((c) => c !== 'phone_like' && c !== 'email')) throw new Error('Change contains a sensitive identifier');
  }
  const changed = Object.entries(fields).map(([k, v]) => ({ field: k, before: target[k] ?? null, after: v }));
  return {
    ...scheme,
    facts: scheme.facts.map((f) => (f.id === factId ? { ...f, ...fields } : f)),
    changeHistory: [...scheme.changeHistory, { on: istDay(now), factId, proposer, reviewer, note, changed }],
  };
}

// ---------------------------------------------------------------- printable checklist

/** Plain-text checklist of only the facts that may be shown as current, plus what is withheld and why. */
export function printableChecklist(scheme, now, opts = {}) {
  const ev = evaluateScheme(scheme, now, opts);
  const lines = [`${scheme.name} (academic year ${ev.academicYear})`, 'Indicative information only. Confirm everything on the official portal.', ''];
  for (const { fact, evaluation } of ev.current) {
    lines.push(`- ${fact.label}: ${fact.value}`);
    lines.push(`  Source: ${fact.sourceUrl} | Last verified: ${fact.lastVerifiedOn}${evaluation.warnings.length ? ` | Note: ${evaluation.warnings.join(' ')}` : ''}`);
  }
  if (ev.withheld.length) {
    lines.push('', 'Not shown as current:');
    for (const { fact, evaluation } of ev.withheld) lines.push(`- ${fact.label}: ${evaluation.reasons.join(' ')}`);
  }
  return lines.join('\n');
}

/**
 * UGC Ishan Uday (North Eastern Region) scholarship guide engine (#2320).
 *
 * Pure, dependency-free logic over the versioned records in src/data/issue2320IshanUdayData.js. It holds no scheme facts itself.
 * It reuses the date, source and fact-freshness helpers of the research-fellowship engine (#2346) so both guides follow one rule set:
 * a fact is shown as current only with an official https source and a recent last-verified date; a deadline is shown as current
 * only from an approved, dated, fresh record; historical guideline versions are never shown as current.
 *
 * Dates are calendar days (YYYY-MM-DD) in India Standard Time; a closing day is valid through that whole day.
 * Nothing here stores or sends user data. The indicative flow takes fixed multiple-choice answers only (no free text, so no
 * identifier can be entered) and never returns an eligibility decision.
 */

import { MAX_VERIFICATION_AGE_DAYS, TIMEZONE, checkSourceUrl, diffRecords, evaluateFact, istDay, parseDay } from './issue2346ResearchFellowshipService.js';
import {
  ANTI_FRAUD, CYCLES, DOCUMENT_CHECKLIST, GUIDELINE_VERSIONS, MISMATCH_STEPS, NOT_VERIFIED, PROCESS_STAGES, REJECTION_REASONS, SCHEME, SOURCE_RECORDS,
} from '../data/issue2320IshanUdayData.js';

export { MAX_VERIFICATION_AGE_DAYS, TIMEZONE, istDay, parseDay, checkSourceUrl };

export const CLOSING_SOON_DAYS = 7;
/** Parents' income must be strictly below this many rupees a year (guidelines page 3 section 2(IX)). */
export const INCOME_LIMIT_RUPEES = 450000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const TIMELINE_STATE = Object.freeze({
  NOT_ANNOUNCED: 'not_announced',
  UPCOMING: 'upcoming',
  OPEN: 'open',
  CLOSING_SOON: 'closing_soon',
  RENEWAL: 'renewal',
  UNDER_VERIFICATION: 'under_verification',
  CLOSED: 'closed',
  UNVERIFIED: 'unverified',
  STALE: 'stale',
  INVALID: 'invalid',
});

const startOfDay = (day) => new Date(`${day}T00:00:00.000+05:30`).getTime();
const dayDiff = (from, to) => Math.round((startOfDay(to) - startOfDay(from)) / DAY_MS);
export const addDays = (day, n) => new Date(startOfDay(day) + n * DAY_MS + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);

export const allRecords = () => [...GUIDELINE_VERSIONS, ...SOURCE_RECORDS];

// ---------------------------------------------------------------- facts

/** Evaluates every fact of a record. Facts of a historical record are marked historical and never current. */
export function evaluateRecordFacts(record, now, options = {}) {
  const historical = record.status === 'historical';
  const shown = [];
  const withheld = [];
  for (const [field, fact] of Object.entries(record.facts || {})) {
    const ev = evaluateFact(fact, now, options);
    if (ev.shown) {
      shown.push({
        field, value: fact.value, sourceUrl: fact.sourceUrl, publishedOn: fact.publishedOn ?? null, locator: fact.locator ?? null, quote: fact.quote ?? null,
        lastVerifiedOn: fact.lastVerifiedOn, notes: ev.notes, historical, currentBasis: !historical,
      });
    } else withheld.push({ field, state: ev.state, notes: ev.notes });
  }
  return { id: record.id, version: record.version, name: record.name, status: record.status, reviewed: record.reviewStatus === 'approved', shown, withheld };
}

/** What may be said as current, and what is historical, on `now`. Historical versions are listed separately with their dates. */
export function currentGuide(now, options = {}) {
  const current = [];
  const historical = [];
  for (const record of allRecords()) {
    const view = evaluateRecordFacts(record, now, options);
    (record.status === 'historical' ? historical : current).push(view);
  }
  const latest = GUIDELINE_VERSIONS.reduce((a, b) => (b.version > a.version ? b : a));
  return { asOf: istDay(now), scheme: SCHEME, latestGuidelineVersion: latest.version, current, historical, notVerified: NOT_VERIFIED };
}

// ---------------------------------------------------------------- timeline

const AY_RE = /^(\d{4})-(\d{2})$/;
function validAcademicYear(ay) {
  const m = AY_RE.exec(ay || '');
  return Boolean(m) && (Number(m[1]) + 1) % 100 === Number(m[2]);
}

/**
 * Timeline state of an application cycle on `now`.
 * Phase from dates: upcoming, open, closing_soon (7 days or fewer to the student closing day), under_verification (student window
 * over, a verification window still running), closed. A cycle whose last window has ended is `closed` whatever its review state, so an
 * expired listing never looks active. For any other phase the cycle is `unverified` unless it is approved AND carries a dated notice,
 * and `stale` when last verified more than 90 days ago. Missing dates give `not_announced`. Invalid or reversed dates give `invalid`.
 */
export function evaluateCycle(cycle, now, options = {}) {
  const maxAge = options.maxVerificationAgeDays ?? MAX_VERIFICATION_AGE_DAYS;
  const today = istDay(now);
  const reasons = [];
  const base = { id: cycle.id, academicYear: cycle.academicYear, reasons, showDeadlines: false, daysToClose: null, listedPhase: null, openVerificationStages: [] };
  const done = (status, extra = {}) => ({ ...base, status, showDeadlines: status === TIMELINE_STATE.OPEN || status === TIMELINE_STATE.CLOSING_SOON || status === TIMELINE_STATE.RENEWAL || status === TIMELINE_STATE.UNDER_VERIFICATION, ...extra });

  if (!validAcademicYear(cycle.academicYear)) reasons.push('invalid_academic_year');
  const src = checkSourceUrl(cycle.sourceUrl, options);
  if (!src.ok) reasons.push(src.reason);
  const verified = parseDay(cycle.lastVerifiedOn);
  if (!verified) reasons.push('missing_or_invalid_last_verified_date');
  else if (verified > today) reasons.push('verified_in_future');
  if (cycle.noticeDate != null && !parseDay(cycle.noticeDate)) reasons.push('invalid_notice_date');

  const s = cycle.stages || {};
  const keys = ['schemeOpenFrom', 'studentApplicationClosesOn', 'defectiveVerificationClosesOn', 'instituteVerificationClosesOn', 'officerVerificationClosesOn'];
  const present = keys.filter((k) => s[k] != null);
  const d = {};
  for (const k of present) {
    d[k] = parseDay(s[k]);
    if (!d[k]) reasons.push(`invalid_${k}`);
  }
  if (reasons.length) return done(TIMELINE_STATE.INVALID);
  if (present.length === 0) {
    reasons.push('no_dates');
    return done(TIMELINE_STATE.NOT_ANNOUNCED);
  }
  if (present.length < keys.length) {
    reasons.push('incomplete_dates');
    return done(TIMELINE_STATE.NOT_ANNOUNCED);
  }
  if (d.schemeOpenFrom > d.studentApplicationClosesOn || d.studentApplicationClosesOn > d.instituteVerificationClosesOn
    || d.instituteVerificationClosesOn > d.officerVerificationClosesOn || d.defectiveVerificationClosesOn < d.studentApplicationClosesOn) {
    reasons.push('stage_dates_out_of_order');
    return done(TIMELINE_STATE.INVALID);
  }

  const last = [d.defectiveVerificationClosesOn, d.instituteVerificationClosesOn, d.officerVerificationClosesOn].sort().pop();
  const daysToClose = dayDiff(today, d.studentApplicationClosesOn);
  let phase;
  const openVerificationStages = [];
  if (today > last) phase = TIMELINE_STATE.CLOSED;
  else if (today < d.schemeOpenFrom) phase = TIMELINE_STATE.UPCOMING;
  else if (today <= d.studentApplicationClosesOn) {
    phase = daysToClose <= CLOSING_SOON_DAYS ? TIMELINE_STATE.CLOSING_SOON : TIMELINE_STATE.OPEN;
    if (cycle.applicantTypes === 'renewal') phase = TIMELINE_STATE.RENEWAL;
  } else {
    phase = TIMELINE_STATE.UNDER_VERIFICATION;
    if (today <= d.defectiveVerificationClosesOn) openVerificationStages.push('defective_application_verification');
    if (today <= d.instituteVerificationClosesOn) openVerificationStages.push('institute_verification');
    if (today <= d.officerVerificationClosesOn) openVerificationStages.push('officer_verification');
  }
  const info = { listedPhase: phase, daysToClose: phase === TIMELINE_STATE.CLOSED ? null : daysToClose, openVerificationStages };
  if (phase === TIMELINE_STATE.CLOSED) {
    reasons.push('all_windows_ended');
    return done(TIMELINE_STATE.CLOSED, info);
  }
  if (cycle.reviewStatus !== 'approved') reasons.push('not_reviewed');
  if (!cycle.noticeDate) reasons.push('undated_portal_listing');
  if (reasons.length) return done(TIMELINE_STATE.UNVERIFIED, info);
  if (dayDiff(verified, today) > maxAge) {
    reasons.push('verification_too_old');
    return done(TIMELINE_STATE.STALE, info);
  }
  return done(phase, info);
}

// ---------------------------------------------------------------- indicative, non-binding flow

export const ANSWER_OPTIONS = Object.freeze({
  nerDomicile: ['yes', 'no', 'unsure'],
  class12InNer: ['yes', 'no', 'unsure'],
  admissionStage: ['first_year_ug', 'later_year_ug', 'not_yet_admitted', 'not_ug_degree'],
  studyMode: ['regular_full_time', 'open_distance_part_time', 'unsure'],
  admissionRoute: ['regular_merit', 'management_quota', 'unsure'],
  priorDegree: ['none', 'already_has_degree', 'unsure'],
  parentIncomeBand: ['below_limit', 'at_or_above_limit', 'unsure'],
  institutionType: ['listed_type', 'not_listed_type', 'unsure'],
  otherScholarship: ['none', 'receiving_other', 'unsure'],
});

const DISCLAIMER = 'Indicative only. This is not an eligibility decision and not a promise of selection. Rules and windows can change; read the official guidelines and the live notice on scholarships.gov.in.';
const G = 'ishan-uday-guidelines v3';

/** Converts a yearly rupee figure into the coarse band the flow accepts. Exactly Rs 4.50 lakh is NOT below the limit. */
export function incomeBand(rupeesPerYear) {
  if (typeof rupeesPerYear !== 'number' || !Number.isFinite(rupeesPerYear) || rupeesPerYear < 0) throw new TypeError('A non-negative number is required');
  return rupeesPerYear < INCOME_LIMIT_RUPEES ? 'below_limit' : 'at_or_above_limit';
}

/**
 * Indicative relevance. Accepts only the keys and values in ANSWER_OPTIONS; anything else throws, so identifiers, caste, religion,
 * disability, Aadhaar, bank details or OTPs cannot be entered. Result is `likely_not_matching` (a stated exclusion applies),
 * `unclear` (an answer is unsure or a declared benefit needs checking) or `may_be_relevant`; never "eligible".
 */
export function indicativeEligibility(answers) {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) throw new TypeError('answers must be an object');
  const extra = Object.keys(answers).filter((k) => !(k in ANSWER_OPTIONS));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  for (const key of Object.keys(ANSWER_OPTIONS)) {
    if (!ANSWER_OPTIONS[key].includes(answers[key])) throw new Error(`${key} must be one of: ${ANSWER_OPTIONS[key].join(', ')}`);
  }
  const blockers = [];
  const unclear = [];
  const a = answers;
  const add = (list, code, text, locator) => list.push({ code, text, source: `${G}, ${locator}` });
  if (a.nerDomicile === 'no') add(blockers, 'domicile', 'Needs a valid domicile certificate of a North Eastern State.', 'page 3 section 2(X); FAQ 1-2');
  if (a.class12InNer === 'no') add(blockers, 'class12', 'Class XII or equivalent must be passed from a school situated within the North Eastern Region.', 'page 2 section 2(I)');
  if (a.admissionStage === 'later_year_ug') add(blockers, 'not_first_year', 'Only students already admitted in the first year of a UG degree apply fresh. Students in later years use Renewal if they already hold the scholarship.', 'page 2 section 2(III); section 7');
  if (a.admissionStage === 'not_yet_admitted') add(blockers, 'not_admitted', 'Admission to the first year of a UG degree is required before applying.', 'page 2 section 2(III)');
  if (a.admissionStage === 'not_ug_degree') add(blockers, 'not_ug_degree', 'The scheme covers recognised UG degree programmes only.', 'page 2 section 2(II)');
  if (a.studyMode === 'open_distance_part_time') add(blockers, 'mode', 'Open, distance, correspondence, private or part-time mode is not eligible.', 'page 3 section 2(VII)');
  if (a.admissionRoute === 'management_quota') add(blockers, 'quota', 'Management-quota admissions are not eligible.', 'page 3 section 2(VIII)');
  if (a.priorDegree === 'already_has_degree') add(blockers, 'prior_degree', 'First UG degree only; anyone who already acquired a degree is not eligible.', 'page 2 section 2(IV)');
  if (a.parentIncomeBand === 'at_or_above_limit') add(blockers, 'income', 'Parents\' annual income must be below Rs 4.50 lakh.', 'page 3 section 2(IX)');
  if (a.institutionType === 'not_listed_type') add(blockers, 'institution', 'The UG programme must be in a listed institution type with a valid AISHE code.', 'page 3 section 3; page 6 special note');
  const open = ['nerDomicile', 'class12InNer', 'studyMode', 'admissionRoute', 'priorDegree', 'parentIncomeBand', 'institutionType'];
  for (const k of open) if (a[k] === 'unsure') add(unclear, `${k}_unsure`, `Not sure about ${k}: check the guideline condition.`, 'page 2-3 section 2-3');
  if (a.otherScholarship === 'receiving_other') add(unclear, 'other_scholarship', 'Only one scholarship at a time: it may be declared on the application but one must be relinquished if selected.', 'page 3 section 4');
  if (a.otherScholarship === 'unsure') add(unclear, 'other_scholarship_unsure', 'Check whether any scholarship or monetary benefit is being received.', 'page 3 section 4');
  const relevance = blockers.length ? 'likely_not_matching' : unclear.length ? 'unclear' : 'may_be_relevant';
  return { relevance, blockers, unclear, merit: 'Selection is by State-wise merit (Class XII marks), so meeting the conditions does not guarantee a scholarship.', disclaimer: DISCLAIMER };
}

/**
 * Indicative renewal outcome for a current awardee, from guidelines section 7. Not a decision. Rules differ in the older 2016 text
 * (one repeat year allowed) but the current-basis document says non-promotion forfeits, so that is what is applied.
 */
export function evaluateRenewal(input) {
  const opts = { promoted: ['yes', 'no', 'unsure'], changedCourse: ['no', 'yes'], changedInstitution: ['no', 'yes'], appliedForRenewalOnNsp: ['yes', 'no', 'not_yet_open'], conductAndAttendanceOk: ['yes', 'no', 'unsure'] };
  if (!input || typeof input !== 'object') throw new TypeError('input must be an object');
  const extra = Object.keys(input).filter((k) => !(k in opts));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  for (const [k, v] of Object.entries(opts)) if (!v.includes(input[k])) throw new Error(`${k} must be one of: ${v.join(', ')}`);
  const forfeits = [];
  const checks = [];
  if (input.promoted === 'no') forfeits.push('Not promoted to the next class/level: the scholarship is forfeited (section 7(IV)).');
  if (input.changedCourse === 'yes') forfeits.push('Change of course: forfeited from the date of change (section 7(V)).');
  if (input.changedInstitution === 'yes') forfeits.push('Change of institution: forfeited from the date of change (section 7(V)).');
  if (input.conductAndAttendanceOk === 'no') forfeits.push('Renewal is subject to good conduct and prescribed attendance (section 7(I)).');
  if (input.promoted === 'unsure') checks.push('Renewal needs successful completion of the previous year (section 7(II)).');
  if (input.conductAndAttendanceOk === 'unsure') checks.push('Confirm conduct and attendance requirements with your institution.');
  if (input.appliedForRenewalOnNsp === 'no') checks.push('Subsequent years are not processed without a Renewal application on NSP (FAQ 17).');
  if (input.appliedForRenewalOnNsp === 'not_yet_open') checks.push('Watch NSP and the UGC site; the guidelines say fresh and renewal windows normally open together (section 7(VI)).');
  const outcome = forfeits.length ? 'may_be_forfeited' : checks.length ? 'action_needed_or_unclear' : 'renewal_may_continue';
  return { outcome, forfeits, checks, disclaimer: DISCLAIMER };
}

// ---------------------------------------------------------------- reviewer workflow and expiry warnings

/** When a fact stops being treated as current: last verified day plus the maximum age. */
export function factExpiryDay(fact, maxAge = MAX_VERIFICATION_AGE_DAYS) {
  const v = parseDay(fact?.lastVerifiedOn);
  return v ? addDays(v, maxAge) : null;
}

/**
 * Source-expiry warnings for the reviewer queue: for each record the earliest fact expiry, flagged `expired`, `expiring_soon`
 * (within `warnDays`) or `ok`. Records with an unreadable verification date are `invalid`. Sorted most urgent first.
 */
export function expiryWarnings(records, now, { warnDays = 14, maxAge = MAX_VERIFICATION_AGE_DAYS } = {}) {
  const today = istDay(now);
  const out = records.map((r) => {
    const days = Object.values(r.facts || {}).map((f) => factExpiryDay(f, maxAge));
    const recDay = parseDay(r.lastVerifiedOn) ? addDays(r.lastVerifiedOn, maxAge) : null;
    const all = [...days, recDay];
    if (!all.length || all.includes(null)) return { id: r.id, version: r.version, level: 'invalid', expiresOn: null, daysLeft: null };
    const expiresOn = all.sort()[0];
    const daysLeft = dayDiff(today, expiresOn);
    const level = daysLeft < 0 ? 'expired' : daysLeft <= warnDays ? 'expiring_soon' : 'ok';
    return { id: r.id, version: r.version, level, expiresOn, daysLeft };
  });
  const rank = { invalid: 0, expired: 1, expiring_soon: 2, ok: 3 };
  return out.sort((x, y) => rank[x.level] - rank[y.level] || (x.daysLeft ?? 0) - (y.daysLeft ?? 0));
}

/** Changes between two versions of the same guideline record; always marked for human review. */
export function compareVersions(before, after) {
  return diffRecords(before, after);
}

/**
 * Publish gate for a new record version. Returns blockers; empty blockers means a human may approve. It checks: higher version,
 * a history entry for the new version, official https source on every fact, valid not-future verification dates, a supersession note,
 * and that author and reviewer are two different people. It never approves anything itself.
 */
export function reviewGate(prev, next, { author, reviewer } = {}, now = new Date(), options = {}) {
  const blockers = [];
  const today = istDay(now);
  let changes = [];
  if (prev) {
    try { changes = compareVersions(prev, next).changes; } catch (e) { blockers.push(e.message); }
  }
  if (!Array.isArray(next.history) || !next.history.some((h) => h.version === next.version)) blockers.push('missing_history_entry_for_version');
  if (!next.supersessionNote && next.kind === 'guidelines') blockers.push('missing_supersession_note');
  for (const [field, fact] of Object.entries(next.facts || {})) {
    if (!checkSourceUrl(fact.sourceUrl, options).ok) blockers.push(`${field}:source_not_official_https`);
    const v = parseDay(fact.lastVerifiedOn);
    if (!v || v > today) blockers.push(`${field}:bad_verified_date`);
    if (!fact.locator || !fact.quote) blockers.push(`${field}:missing_locator_or_quote`);
  }
  if (!author || !reviewer) blockers.push('author_and_reviewer_required');
  else if (author === reviewer) blockers.push('reviewer_must_differ_from_author');
  return { canPublish: blockers.length === 0, blockers, changes };
}

// ---------------------------------------------------------------- language-ready text

export const MESSAGES = Object.freeze({
  en: {
    not_announced: 'Dates not announced in an official notice we have read.',
    upcoming: 'Opens soon. Check the portal.',
    open: 'Open according to the verified notice.',
    closing_soon: 'Closing soon.',
    renewal: 'Renewal window.',
    under_verification: 'Student window ended; verification in progress.',
    closed: 'Closed.',
    unverified: 'Listed on the portal but not yet verified by a reviewer or not dated: confirm on scholarships.gov.in.',
    stale: 'This information is out of date and must be re-checked.',
    invalid: 'The record is invalid and is hidden.',
  },
});

/** Text for a timeline state in a language; falls back to English and says so, never to an empty string. */
export function statusMessage(state, lang = 'en') {
  const table = MESSAGES[lang];
  const text = table?.[state] ?? MESSAGES.en[state];
  if (!text) throw new Error(`Unknown state: ${state}`);
  return { text, lang: table?.[state] ? lang : 'en', fallback: !table?.[state] };
}

// ---------------------------------------------------------------- printable

/** Plain-text summary with provenance. Deadlines are printed only when the cycle may show them. */
export function printableGuide(now, options = {}) {
  const lines = [`Ishan Uday (NER) guide as of ${istDay(now)} (${TIMEZONE}). Indicative only; confirm on scholarships.gov.in. Never pay anyone or share OTP, Aadhaar or bank details to get a scholarship.`];
  for (const c of CYCLES) {
    const v = evaluateCycle(c, now, options);
    const dates = v.showDeadlines ? `student application closes ${c.stages.studentApplicationClosesOn}` : `deadlines not shown (${v.reasons.join(', ') || v.status})`;
    lines.push(`- Cycle ${c.academicYear}: ${v.status}; ${dates}; source ${c.sourceUrl}; verified ${c.lastVerifiedOn}`);
  }
  for (const r of allRecords()) {
    const view = evaluateRecordFacts(r, now, options);
    lines.push(`- ${r.name} [${r.status}] ${r.sourceUrl}`);
    for (const f of view.shown) lines.push(`    ${f.field}: ${f.value} [${f.locator}; published ${f.publishedOn ?? 'date not printed'}; verified ${f.lastVerifiedOn}${f.historical ? '; HISTORICAL, not current' : ''}]`);
    for (const x of view.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  return lines;
}

export { ANTI_FRAUD, CYCLES, DOCUMENT_CHECKLIST, GUIDELINE_VERSIONS, MISMATCH_STEPS, NOT_VERIFIED, PROCESS_STAGES, REJECTION_REASONS, SCHEME, SOURCE_RECORDS };

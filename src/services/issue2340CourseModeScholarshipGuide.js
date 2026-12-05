/**
 * Scholarship eligibility guide for integrated, diploma and lateral-entry courses (#2340).
 *
 * A pure, dependency-free service. It invents no scheme rules. Every statement is a coverage record with field-level provenance
 * (source URL, publication date, last-verified date, record status). The service decides whether a record may be shown as
 * current, and otherwise shows it as stale, unverified, or "not announced". Where no record exists for a course mode, the guide
 * says so instead of guessing.
 *
 * Dates are calendar days (YYYY-MM-DD) in India Standard Time. Nothing is sent anywhere and no user answers are stored here.
 */

import { COURSE_MODE_SCHOLARSHIP_RULES } from '../data/courseModeScholarshipRules.js';

export const GUIDE_SCHEMA_VERSION = 2;
const IST_OFFSET = '+05:30';
const DAY_MS = 24 * 60 * 60 * 1000;

/** A record last verified longer ago than this many days is stale and never shown as current. */
export const MAX_VERIFICATION_AGE_DAYS = 90;

export const COURSE_MODES = Object.freeze(['integrated', 'diploma', 'lateral_entry']);
export const ENTRY_POINTS = Object.freeze(['first_year', 'lateral_second_year', 'later_year']);
export const RECORD_STATUS = Object.freeze({
  OFFICIAL_VERIFIED: 'official-verified',
  REPO_RECORDED: 'repo-recorded',
  UNVERIFIED: 'unverified',
});
export const GUIDE_STATUS = Object.freeze({
  CURRENT: 'current',
  STALE: 'stale',
  UNVERIFIED: 'unverified',
  INVALID: 'invalid',
});
/** 'stated' = the cited clause addresses the course mode; 'not-stated' = the official text was read and does not address it. */
export const RULE_STATUS = Object.freeze({ STATED: 'stated', NOT_STATED: 'not-stated' });
/** How a record's publication date was obtained. 'not-printed' records carry no publishedOn and rely on the document's own academic year. */
export const PUBLISHED_ON_BASIS = Object.freeze(['printed', 'printed-month-only', 'not-printed']);
export const DEFAULT_OFFICIAL_DOMAINS = Object.freeze(['gov.in', 'nic.in', 'ac.in', 'edu.in']);

/** Words that must stay distinct so a stipend or loan is never described as a scholarship. */
export const BENEFIT_KINDS = Object.freeze([
  'scholarship', 'fellowship', 'fee-concession', 'coaching', 'stipend', 'reimbursement', 'loan-related',
]);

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

export function istDay(now) {
  const t = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (Number.isNaN(t)) throw new TypeError('A valid date is required');
  return new Date(t + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

const dayDiff = (fromDay, toDay) => Math.round((startOfDay(toDay) - startOfDay(fromDay)) / DAY_MS);

// ---------------------------------------------------------------- links and sensitive data

export function isOfficialHttpsUrl(url, domains = DEFAULT_OFFICIAL_DOMAINS) {
  if (typeof url !== 'string') return false;
  let u;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== 'https:' || u.username || u.password) return false;
  const host = u.hostname.toLowerCase();
  return domains.some((d) => host === d || host.endsWith(`.${d}`));
}

const SENSITIVE_PATTERNS = Object.freeze([
  { code: 'aadhaar_like', re: /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/ },
  { code: 'phone_like', re: /(?:\+?91[\s-]?)?\b[6-9]\d{9}\b/ },
  { code: 'email', re: /[^\s@]+@[^\s@]+\.[^\s@]+/ },
  { code: 'otp_or_password', re: /\b(otp|password|passcode|pin)\b\s*[:=]?\s*\S+/i },
  { code: 'account_number_like', re: /\b\d{9,18}\b/ },
]);

export function findSensitiveIdentifiers(text) {
  if (typeof text !== 'string') return [];
  return SENSITIVE_PATTERNS.filter((p) => p.re.test(text)).map((p) => p.code);
}

// ---------------------------------------------------------------- record evaluation

/**
 * Coverage record shape:
 *  id, schemeId, schemeName, courseMode, entryPoint ('first_year' | 'lateral_second_year' | 'later_year' | 'any'),
 *  benefitKind, statement (what the source says about this course mode), continuationNote (optional, what the source says
 *  about renewal/continuation), academicYear, provenance { sourceUrl, publishedOn, lastVerifiedOn, status }, version, changeLog.
 */
export function evaluateRecord(record, now, options = {}) {
  const maxAge = options.maxVerificationAgeDays ?? MAX_VERIFICATION_AGE_DAYS;
  const domains = options.officialDomains ?? DEFAULT_OFFICIAL_DOMAINS;
  const reasons = [];
  const today = istDay(now);
  const p = (record && record.provenance) || {};

  if (!record || typeof record !== 'object') return { status: GUIDE_STATUS.INVALID, showAsCurrent: false, reasons: ['record_missing'] };
  if (!record.id || !record.schemeId) reasons.push('missing_id');
  if (!COURSE_MODES.includes(record.courseMode)) reasons.push('unknown_course_mode');
  if (!BENEFIT_KINDS.includes(record.benefitKind)) reasons.push('unknown_benefit_kind');
  if (!record.statement || !String(record.statement).trim()) reasons.push('missing_statement');
  if (!record.academicYear) reasons.push('missing_academic_year');
  if (!p.sourceUrl) reasons.push('missing_source');
  else if (!isOfficialHttpsUrl(p.sourceUrl, domains)) reasons.push('source_not_official_https');
  const published = parseDay(p.publishedOn);
  const verified = parseDay(p.lastVerifiedOn);
  if (record.ruleStatus !== undefined && !Object.values(RULE_STATUS).includes(record.ruleStatus)) reasons.push('unknown_rule_status');
  if (p.publishedOnBasis !== undefined && !PUBLISHED_ON_BASIS.includes(p.publishedOnBasis)) reasons.push('unknown_published_on_basis');
  // A missing publication date is accepted only when the record says outright that the document prints none.
  const dateNotPrinted = p.publishedOnBasis === 'not-printed' && p.publishedOn === undefined;
  if (!published && !dateNotPrinted) reasons.push('missing_or_bad_published_date');
  if (!verified) reasons.push('missing_or_bad_verified_date');
  if (published && published > today) reasons.push('published_in_future');
  if (verified && verified > today) reasons.push('verified_in_future');
  if (published && verified && verified < published) reasons.push('verified_before_published');
  for (const f of [record.statement, record.continuationNote]) {
    if (findSensitiveIdentifiers(f).length) reasons.push('sensitive_text');
  }
  if (reasons.length) return { status: GUIDE_STATUS.INVALID, showAsCurrent: false, reasons: [...new Set(reasons)] };

  if (p.status !== RECORD_STATUS.OFFICIAL_VERIFIED && p.status !== RECORD_STATUS.REPO_RECORDED) {
    return { status: GUIDE_STATUS.UNVERIFIED, showAsCurrent: false, reasons: ['status_not_verified'] };
  }
  const age = dayDiff(verified, today);
  if (age > maxAge) return { status: GUIDE_STATUS.STALE, showAsCurrent: false, reasons: ['verification_too_old'], ageDays: age };
  return { status: GUIDE_STATUS.CURRENT, showAsCurrent: true, reasons: [], ageDays: age };
}

// ---------------------------------------------------------------- directory import

const isDiploma = (c) => /diploma/i.test(c);
const isIntegrated = (c) => /^int(\.|egrated)(\s|$)/i.test(c.trim());

/**
 * Turns entries of src/data/scholarshipDirectoryData.js into coverage records. It only restates the directory: a scheme's
 * eligibleCourses list a diploma or integrated course. Records are marked 'repo-recorded' with the directory's own
 * verificationDate; they are NOT independently re-verified against the official page. publishedOn is not held in the directory,
 * so it is left unset and the record is invalid (withheld) until an editor supplies it from the official notice.
 */
export function recordsFromDirectory(directory, { publishedOnBySchemeId = {}, academicYearBySchemeId = {} } = {}) {
  const out = [];
  for (const s of directory || []) {
    for (const [mode, test] of [['diploma', isDiploma], ['integrated', isIntegrated]]) {
      const course = (s.eligibleCourses || []).find(test);
      if (!course) continue;
      out.push({
        id: `${s.id}:${mode}`,
        schemeId: s.id,
        schemeName: s.name,
        courseMode: mode,
        entryPoint: 'any',
        benefitKind: 'scholarship',
        statement: `The repository directory lists "${course}" among eligible courses. Entry-year and continuation rules are not recorded.`,
        continuationNote: s.applicationPortal && s.applicationPortal.renewalCycle ? `Directory renewal note: ${s.applicationPortal.renewalCycle}` : undefined,
        academicYear: academicYearBySchemeId[s.id],
        provenance: {
          sourceUrl: s.guidelineSourceUrl,
          publishedOn: publishedOnBySchemeId[s.id],
          lastVerifiedOn: s.verificationDate,
          status: RECORD_STATUS.REPO_RECORDED,
        },
        version: 1,
        changeLog: [],
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------- entry-year handling

/**
 * Works out, from the student's own timeline, what year of the programme they are in and what stage they are at. This is only
 * arithmetic on the numbers supplied. Whether a scheme treats a lateral entrant as a fresh or renewal applicant is a scheme rule
 * and is never decided here: `ruleStatus` always tells the student to check the scheme's own guidelines.
 */
export function resolveEntryYear({ courseMode, durationYears, entryPoint, yearOfStudy }) {
  if (!COURSE_MODES.includes(courseMode)) throw new Error('Unknown course mode');
  if (!ENTRY_POINTS.includes(entryPoint)) throw new Error('Unknown entry point');
  if (!Number.isInteger(durationYears) || durationYears < 1 || durationYears > 8) throw new Error('Duration must be a whole number of years from 1 to 8');
  if (!Number.isInteger(yearOfStudy) || yearOfStudy < 1 || yearOfStudy > durationYears) throw new Error('Year of study must fall within the course duration');
  if (courseMode === 'lateral_entry' && entryPoint === 'first_year') throw new Error('A lateral-entry student does not enter at the first year');
  if (entryPoint === 'lateral_second_year' && yearOfStudy < 2) throw new Error('Lateral entry starts at year 2 of the programme');
  const yearsRemaining = durationYears - yearOfStudy + 1;
  const lateralEntrantInEntryYear = entryPoint === 'lateral_second_year' && yearOfStudy === 2;
  return {
    programmeYear: yearOfStudy,
    yearsRemaining,
    entryPoint,
    isFirstYearAtThisInstitution: entryPoint === 'first_year' ? yearOfStudy === 1 : lateralEntrantInEntryYear,
    likelyStage: lateralEntrantInEntryYear ? 'entry_year_check_fresh_vs_renewal' : yearOfStudy === 1 ? 'fresh_application' : 'continuation_check',
    ruleStatus: 'check_scheme_guidelines',
    note: 'Indicative only. Fresh versus renewal treatment, and any shortened duration for lateral entrants, are set by each scheme and are not decided here.',
  };
}

// ---------------------------------------------------------------- guide

const ALLOWED_ANSWER_KEYS = Object.freeze(['courseMode', 'entryPoint', 'durationYears', 'yearOfStudy']);

/**
 * Builds the guide for one course mode. Returns shown (current), history (stale), withheld (invalid or unverified) and a
 * notAnnounced entry when nothing is current for the requested mode and entry point. Answers carry only course facts: any other
 * key, or a value that looks like an identifier, is refused.
 */
export function buildGuide(records, answers, now, options = {}) {
  const extra = Object.keys(answers || {}).filter((k) => !ALLOWED_ANSWER_KEYS.includes(k));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  for (const v of Object.values(answers || {})) {
    if (findSensitiveIdentifiers(String(v)).length) throw new Error('Answers must not contain identifiers');
  }
  const entry = resolveEntryYear(answers);
  const shown = []; const notStated = []; const history = []; const withheld = [];
  for (const r of records || []) {
    if (!r || r.courseMode !== answers.courseMode) continue;
    if (r.entryPoint && r.entryPoint !== 'any' && r.entryPoint !== answers.entryPoint) continue;
    const ev = evaluateRecord(r, now, options);
    const item = { id: r.id, schemeName: r.schemeName, benefitKind: r.benefitKind, ruleStatus: r.ruleStatus || RULE_STATUS.STATED,
      statement: r.statement, continuationNote: r.continuationNote, quote: r.quote, limitations: r.limitations,
      academicYear: r.academicYear, source: r.provenance && r.provenance.sourceUrl, documentTitle: r.provenance && r.provenance.documentTitle,
      clause: r.provenance && r.provenance.clause, publishedOn: r.provenance && r.provenance.publishedOn,
      publishedOnBasis: r.provenance && r.provenance.publishedOnBasis,
      lastVerifiedOn: r.provenance && r.provenance.lastVerifiedOn, recordStatus: r.provenance && r.provenance.status, evaluation: ev };
    if (ev.status === GUIDE_STATUS.CURRENT && item.ruleStatus === RULE_STATUS.NOT_STATED) notStated.push(item);
    else if (ev.status === GUIDE_STATUS.CURRENT) shown.push(item);
    else if (ev.status === GUIDE_STATUS.STALE) history.push(item);
    else withheld.push(item);
  }
  const notAnnounced = shown.length === 0
    ? { courseMode: answers.courseMode, entryPoint: answers.entryPoint, message: 'No current verified rule is recorded for this course mode and entry point. Check the scheme\'s official page; nothing is assumed.' }
    : null;
  return { schemaVersion: GUIDE_SCHEMA_VERSION, asOf: istDay(now), entry, shown, notStated, history, withheld, notAnnounced,
    safetyNotice: 'This is information, not an eligibility decision and not a promise of approval. Never share OTPs, passwords, Aadhaar or bank details with anyone offering help.' };
}

// ---------------------------------------------------------------- change detection

const WATCHED = Object.freeze(['ruleStatus', 'statement', 'continuationNote', 'academicYear', 'entryPoint', 'benefitKind', 'courseMode']);

/** Field-level differences between two versions of a record, for the reviewer's audit trail. Provenance changes are included. */
export function diffRecords(before, after) {
  const changes = [];
  for (const f of WATCHED) if (before?.[f] !== after?.[f]) changes.push({ field: f, from: before?.[f] ?? null, to: after?.[f] ?? null });
  for (const f of ['sourceUrl', 'publishedOn', 'lastVerifiedOn', 'status']) {
    if (before?.provenance?.[f] !== after?.provenance?.[f]) changes.push({ field: `provenance.${f}`, from: before?.provenance?.[f] ?? null, to: after?.provenance?.[f] ?? null });
  }
  return changes;
}

/** Plain-text checklist for printing. Withheld and stale records are labelled, never presented as current. */
export function printableGuide(guide) {
  const lines = [`Scholarship guide as of ${guide.asOf} (information only)`];
  const published = (i) => (i.publishedOnBasis === 'not-printed' ? `no publication date printed (academic year ${i.academicYear})`
    : `published ${i.publishedOn}${i.publishedOnBasis === 'printed-month-only' ? ' (month only)' : ''}`);
  for (const i of guide.shown) lines.push(`[current] ${i.schemeName} (${i.benefitKind}): ${i.statement} Source: ${i.source}${i.clause ? ` (${i.clause})` : ''}, ${published(i)}, verified ${i.lastVerifiedOn}.`);
  for (const i of guide.notStated || []) lines.push(`[not stated in source] ${i.schemeName}: ${i.statement} Source: ${i.source}${i.clause ? ` (${i.clause})` : ''}, ${published(i)}, verified ${i.lastVerifiedOn}.`);
  for (const i of guide.history) lines.push(`[STALE - re-check] ${i.schemeName}: last verified ${i.lastVerifiedOn}. Source: ${i.source}`);
  for (const i of guide.withheld) lines.push(`[not shown: ${i.evaluation.reasons.join(', ')}] ${i.schemeName || i.id}`);
  if (guide.notAnnounced) lines.push(`[not announced] ${guide.notAnnounced.message}`);
  lines.push(guide.safetyNotice);
  return lines.join('\n');
}

// ---------------------------------------------------------------- researched rules

/** The researched records from src/data/courseModeScholarshipRules.js (official scheme documents read on their verification date). */
export const RESEARCHED_RULES = COURSE_MODE_SCHOLARSHIP_RULES;

/** Guide for one student's course facts, built from the researched records. */
export function buildResearchedGuide(answers, now, options = {}) {
  return buildGuide(RESEARCHED_RULES, answers, now, options);
}

/**
 * Scholarship guide for students displaced by notified disasters or conflict situations (#2353).
 *
 * Pure, dependency-light service. It holds no scheme facts of its own: facts come from src/data/displacedStudentsGuideData.js
 * (and, for renewal cycles, the existing scholarship directory) and the service decides whether each may be shown as current.
 * A fact is current only when it has an https source on an official domain, a source publication date, a last-verified date that
 * is recent enough, `verification === 'read_in_full'` (the document itself was read), `inForce === 'confirmed'` (an editor checked
 * that the notice still applies) and any event window it has has not ended. Dated event notices therefore read as past until
 * someone confirms them.
 * Everything else is shown as historical, stale or withheld, with reasons. Unknown deadlines, amounts and relaxations are
 * reported as "not announced", never guessed.
 *
 * Dates are calendar days (YYYY-MM-DD) in India Standard Time (Asia/Kolkata, UTC+05:30). A validUntil day stays valid to the end
 * of that day and is closed from the next day.
 *
 * The discovery flow keeps only coarse multiple-choice answers on the device. No Aadhaar, bank details, OTP, password, phone,
 * e-mail or documents are accepted, and free text is refused.
 */

import { DISPLACED_STUDENT_FACTS, NOT_ANNOUNCED } from '../data/displacedStudentsGuideData.js';
import { SCHOLARSHIP_DIRECTORY } from '../data/scholarshipDirectoryData.js';

export const TIMEZONE = 'Asia/Kolkata';
/** A fact verified longer ago than this is stale and never shown as current. */
export const MAX_VERIFICATION_AGE_DAYS = 30;
export const DEFAULT_OFFICIAL_DOMAINS = Object.freeze(['gov.in', 'nic.in']);

export const FACT_TOPICS = Object.freeze(['document_replacement', 'relaxed_rule', 'continuation', 'support_scheme']);
export const BENEFIT_KINDS = Object.freeze(['scholarship', 'fellowship', 'internship', 'apprenticeship', 'coaching', 'skill-training', 'fee-concession', 'stipend']);

export const FACT_STATUS = Object.freeze({
  CURRENT: 'current',
  HISTORICAL: 'historical',
  STALE: 'stale',
  UNVERIFIED: 'unverified',
  INVALID: 'invalid',
});

const IST_OFFSET = '+05:30';
const DAY_MS = 24 * 60 * 60 * 1000;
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

export function istDay(now) {
  const t = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (Number.isNaN(t)) throw new TypeError('A valid date is required');
  return new Date(t + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

const dayDiff = (a, b) => Math.round((new Date(`${b}T00:00:00.000${IST_OFFSET}`).getTime() - new Date(`${a}T00:00:00.000${IST_OFFSET}`).getTime()) / DAY_MS);

const hostOf = (url) => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' ? u.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
};

export const isOfficialUrl = (url, domains = DEFAULT_OFFICIAL_DOMAINS) => {
  const host = hostOf(url);
  return Boolean(host) && domains.some((d) => host === d || host.endsWith(`.${d}`));
};

// ---------------------------------------------------------------- sensitive data

const SENSITIVE = Object.freeze([
  { code: 'aadhaar_like', re: /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/ },
  { code: 'phone_like', re: /(?:\+?91[\s-]?)?\b[6-9]\d{9}\b/ },
  { code: 'email', re: /[^\s@]+@[^\s@]+\.[^\s@]+/ },
  { code: 'otp_or_password', re: /\b(otp|password|passcode|pin)\b\s*[:=]?\s*\S+/i },
  { code: 'account_number_like', re: /\b\d{9,18}\b/ },
  { code: 'ifsc_like', re: /\b[A-Z]{4}0[A-Z0-9]{6}\b/ },
]);

export function findSensitiveIdentifiers(text) {
  if (typeof text !== 'string') return [];
  return SENSITIVE.filter((p) => p.re.test(text)).map((p) => p.code);
}

// ---------------------------------------------------------------- fact evaluation

/**
 * Decides how one fact may be shown on `now`. Order: invalid (missing source, owner, statement or bad dates), unverified (the
 * document was not read in full, or no verification date), historical (event window ended), stale (verified too long ago),
 * otherwise current. Only `current` sets `showAsCurrent`.
 */
export function evaluateFact(fact, now, options = {}) {
  const maxAge = options.maxVerificationAgeDays ?? MAX_VERIFICATION_AGE_DAYS;
  const today = istDay(now);
  const reasons = [];
  const result = (status) => ({ id: fact.id, status, reasons, showAsCurrent: status === FACT_STATUS.CURRENT });

  if (!fact.sourceUrl) reasons.push('missing_source');
  else if (!isOfficialUrl(fact.sourceUrl, options.officialDomains)) reasons.push('source_not_official_https');
  if (!fact.programmeOwner) reasons.push('missing_programme_owner');
  if (!fact.statement) reasons.push('missing_statement');
  if (!FACT_TOPICS.includes(fact.topic)) reasons.push('unknown_topic');
  const published = fact.sourcePublishedOn == null ? null : parseDay(fact.sourcePublishedOn);
  const verified = fact.lastVerifiedOn == null ? null : parseDay(fact.lastVerifiedOn);
  const until = fact.validUntil == null ? null : parseDay(fact.validUntil);
  if (fact.sourcePublishedOn != null && !published) reasons.push('invalid_published_date');
  if (fact.lastVerifiedOn != null && !verified) reasons.push('invalid_verified_date');
  if (fact.validUntil != null && !until) reasons.push('invalid_valid_until');
  if (published && published > today) reasons.push('published_in_future');
  if (verified && verified > today) reasons.push('verified_in_future');
  if (published && verified && verified < published) reasons.push('verified_before_published');
  if (reasons.length) return result(FACT_STATUS.INVALID);

  if (fact.verification !== 'read_in_full') reasons.push('source_document_not_read_in_full');
  if (!published) reasons.push('missing_publication_date');
  if (!verified) reasons.push('missing_last_verified_date');
  if (reasons.length) return result(FACT_STATUS.UNVERIFIED);

  if (fact.inForce === 'ended' || (until && until < today)) {
    reasons.push('event_window_ended');
    return result(FACT_STATUS.HISTORICAL);
  }
  if (fact.inForce !== 'confirmed') {
    reasons.push('in_force_not_confirmed');
    return result(FACT_STATUS.HISTORICAL);
  }
  if (dayDiff(verified, today) > maxAge) {
    reasons.push('verification_too_old');
    return result(FACT_STATUS.STALE);
  }
  return result(FACT_STATUS.CURRENT);
}

/** Checks the change history of a record: versions run 1..n with valid dates and a note. */
export function validateChangeHistory(fact) {
  const h = fact.changeHistory;
  if (!Array.isArray(h) || !h.length) return { ok: false, problem: 'missing_change_history' };
  for (let i = 0; i < h.length; i += 1) {
    if (h[i].version !== i + 1) return { ok: false, problem: `version_gap_at_${i + 1}` };
    if (!parseDay(h[i].on)) return { ok: false, problem: `invalid_date_at_${i + 1}` };
    if (!h[i].note) return { ok: false, problem: `missing_note_at_${i + 1}` };
  }
  return { ok: true, problem: null };
}

/** Renewal cycles from the existing scholarship directory, shown under the same freshness rules. */
export function continuationFromDirectory(now, options = {}) {
  return SCHOLARSHIP_DIRECTORY.map((s) => {
    const fact = {
      id: `directory-${s.id}`,
      topic: 'continuation',
      statement: `${s.name}: renewal cycle "${s.applicationPortal.renewalCycle}" (as recorded in the repository directory).`,
      programmeOwner: s.administeringBody,
      sourceUrl: s.guidelineSourceUrl,
      sourcePublishedOn: s.verificationDate,
      lastVerifiedOn: s.verificationDate,
      verification: 'read_in_full',
      inForce: 'confirmed',
      validUntil: null,
    };
    return { fact, ...evaluateFact(fact, now, options) };
  });
}

// ---------------------------------------------------------------- guide

const JOURNEY = Object.freeze([
  'Find the official notice for your situation on the issuing board, university, ministry or district site (gov.in or nic.in).',
  'Read the notice itself, its date and who it applies to. A forwarded message is not a notice.',
  'Ask the institution you are joining or leaving which documents it accepts in place of lost ones and who issues them.',
  'Apply only through the official channel named in the notice. Never pay anyone to get or speed up a scholarship or document.',
  'Keep the acknowledgement. If a step is delayed, use the grievance route named on the same official page.',
]);

const COUNSELLOR_CHECKLIST = Object.freeze([
  'Note the notice number, date and issuing office for every relaxation you rely on.',
  'Record whether each fact was checked on the official page and on which date.',
  'Do not collect Aadhaar numbers, bank details, OTPs, passwords or document scans from students.',
  'Separate each student: one profile per student, never merged across siblings.',
]);

export const ANTI_FRAUD_WARNINGS = Object.freeze([
  'Official scholarship and document-replacement processes do not ask you to pay a fee to a private person.',
  'Never share an OTP, password, Aadhaar number or bank details in a chat, call or form that is not the official portal.',
  'A promise of a guaranteed award, or links not on gov.in or nic.in, are warning signs.',
]);

/**
 * Builds the guide for one date. `current` holds only verified, in-window facts; `historical`, `stale` and `withheld` carry
 * reasons. Deadlines, amounts and relaxations always carry the not-announced text unless a current fact exists for the topic.
 */
export function buildGuide(now, { facts = DISPLACED_STUDENT_FACTS, topic, options = {} } = {}) {
  const guide = { asOf: istDay(now), timezone: TIMEZONE, current: [], historical: [], stale: [], withheld: [], journey: JOURNEY, counsellorChecklist: COUNSELLOR_CHECKLIST, antiFraud: ANTI_FRAUD_WARNINGS };
  for (const fact of facts) {
    if (topic && fact.topic !== topic) continue;
    const ev = evaluateFact(fact, now, options);
    const row = { fact, ...ev };
    if (ev.status === FACT_STATUS.CURRENT) guide.current.push(row);
    else if (ev.status === FACT_STATUS.HISTORICAL) guide.historical.push(row);
    else if (ev.status === FACT_STATUS.STALE) guide.stale.push(row);
    else guide.withheld.push(row);
  }
  guide.notAnnounced = {
    deadline: NOT_ANNOUNCED.deadline,
    benefitAmount: NOT_ANNOUNCED.benefitAmount,
    eligibilityRelaxation: guide.current.some((r) => r.fact.topic === 'relaxed_rule') ? null : NOT_ANNOUNCED.eligibilityRelaxation,
  };
  guide.benefitNote = `Benefit types are never assumed. Only ${BENEFIT_KINDS.join(', ')} labels taken from an official source may be used, and a programme is not a cash scholarship unless its official rules say so.`;
  return guide;
}

/** Printable plain-text lines. Every current line carries its source and dates; everything else is labelled. */
export function printableGuide(now, opts = {}) {
  const g = buildGuide(now, opts);
  const lines = [`Guide for displaced students as of ${g.asOf} (${TIMEZONE}). Confirm everything on the official page before acting.`];
  for (const { fact } of g.current) lines.push(`- ${fact.statement} Owner: ${fact.programmeOwner}. Published ${fact.sourcePublishedOn}; verified ${fact.lastVerifiedOn}. Source: ${fact.sourceUrl}`);
  if (!g.current.length) lines.push('No verified, current rule is held for this topic.');
  for (const { fact } of g.historical) lines.push(`- PAST, not current: ${fact.statement} Source: ${fact.sourceUrl}`);
  lines.push(`Deadline: ${g.notAnnounced.deadline}`, `Benefit amount: ${g.notAnnounced.benefitAmount}`);
  if (g.notAnnounced.eligibilityRelaxation) lines.push(`Relaxation: ${g.notAnnounced.eligibilityRelaxation}`);
  return lines;
}

// ---------------------------------------------------------------- local discovery flow

export const DISCOVERY_QUESTIONS = Object.freeze({
  situation: ['natural_disaster', 'conflict_displacement', 'other_notified_event', 'not_sure'],
  need: ['replace_documents', 'continue_studies_elsewhere', 'scholarship_renewal', 'find_official_notice'],
  studyLevel: ['school', 'undergraduate', 'postgraduate', 'diploma', 'research'],
});

const norm = (s) => String(s).trim().toLowerCase().replace(/\s+/g, ' ');

/** Local progress for several students. Nothing leaves the device; only a label and enumerated answers are kept. */
export function createProgress() {
  return { version: 1, profiles: [] };
}

export function addStudentProfile(progress, label) {
  if (typeof label !== 'string' || !label.trim()) throw new Error('A profile label is required');
  const found = findSensitiveIdentifiers(label);
  if (found.length) throw new Error(`Label looks like a sensitive identifier (${found.join(', ')})`);
  if (progress.profiles.some((p) => norm(p.label) === norm(label))) throw new Error('A profile with this label already exists');
  return { ...progress, profiles: [...progress.profiles, { id: `profile-${progress.profiles.length + 1}`, label: label.trim(), answers: {} }] };
}

export function recordAnswer(progress, profileId, question, answer) {
  if (!DISCOVERY_QUESTIONS[question]) throw new Error(`Unknown question: ${question}`);
  if (!DISCOVERY_QUESTIONS[question].includes(answer)) throw new Error('Answer must be one of the listed choices');
  if (!progress.profiles.some((p) => p.id === profileId)) throw new Error('Unknown profile');
  return { ...progress, profiles: progress.profiles.map((p) => (p.id === profileId ? { ...p, answers: { ...p.answers, [question]: answer } } : p)) };
}

const NEED_TOPIC = { replace_documents: 'document_replacement', continue_studies_elsewhere: 'continuation', scholarship_renewal: 'continuation', find_official_notice: null };

/** Non-binding: returns the guide for the student's chosen need. It never says the student is or is not eligible. */
export function discoveryResult(progress, profileId, now, opts = {}) {
  const profile = progress.profiles.find((p) => p.id === profileId);
  if (!profile) throw new Error('Unknown profile');
  const topic = NEED_TOPIC[profile.answers.need] ?? undefined;
  return { profileId, nonBinding: true, disclaimer: 'This is information, not an eligibility decision. The issuing authority decides.', guide: buildGuide(now, { ...opts, topic }) };
}

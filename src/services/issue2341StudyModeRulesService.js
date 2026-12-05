/**
 * Scholarship rules for distance, open, online and part-time higher education (#2341).
 *
 * A pure, dependency-free service. It holds no scheme facts of its own. A rule says whether one scheme includes, excludes or
 * conditionally covers one study mode, and is data supplied by an editor with its source. A rule is shown as current only when it
 * has an https source on an official domain, a publication date, a last-verified date that is recent enough and an approved review.
 * Anything else is shown as "not verified" or "not stated"; a missing rule is never read as "included" or as "excluded".
 *
 * Dates are calendar days (YYYY-MM-DD) in India Standard Time. Nothing here collects or stores student answers.
 */

export const RULES_SCHEMA_VERSION = 1;
const IST_OFFSET = '+05:30';
const DAY_MS = 24 * 60 * 60 * 1000;

/** A rule whose last verification is older than this many days is stale and is never shown as current. */
export const MAX_VERIFICATION_AGE_DAYS = 180;

export const STUDY_MODES = Object.freeze(['regular', 'distance', 'open', 'online', 'part_time']);
/** `not_stated` records that the official document was read and has no clause about the mode. It is never read as included or excluded. */
export const TREATMENTS = Object.freeze(['includes', 'excludes', 'conditional', 'not_stated']);
export const OFFICIAL_DOMAINS = Object.freeze(['gov.in', 'nic.in', 'ac.in', 'edu.in']);

export const RULE_STATUS = Object.freeze({
  CURRENT: 'current',
  STALE: 'stale',
  UNVERIFIED: 'unverified',
  INVALID: 'invalid',
  NOT_STATED: 'not_stated',
});

export const MODE_LABELS = Object.freeze({
  regular: 'Regular (on-campus, full-time)',
  distance: 'Distance education',
  open: 'Open university / open schooling mode',
  online: 'Online programme',
  part_time: 'Part-time programme',
});

// ---------------------------------------------------------------- dates

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Returns the string for a real calendar day, otherwise null. */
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

const dayDiff = (a, b) => Math.round((new Date(`${b}T00:00:00.000${IST_OFFSET}`) - new Date(`${a}T00:00:00.000${IST_OFFSET}`)) / DAY_MS);

const hostOf = (url) => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' ? u.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
};

/** True only for an https URL whose host is an official domain or a subdomain of one. */
export function isOfficialSource(url, domains = OFFICIAL_DOMAINS) {
  const host = hostOf(url);
  return Boolean(host) && domains.some((d) => host === d || host.endsWith(`.${d}`));
}

// ---------------------------------------------------------------- academic years

const YEAR_RE = /^(\d{4})-(\d{2})$/;
const RANGE_RE = /^(\d{4})-\d{2}(?: (to) (\d{4})-\d{2}| (onwards))?$/;

/** True when a rule's academic year ("2025-26", "2021-22 to 2025-26" or "2022-23 onwards") includes `year` ("2025-26"). */
export function coversAcademicYear(ruleYear, year) {
  if (typeof ruleYear !== 'string' || typeof year !== 'string') return false;
  if (ruleYear === year) return true;
  const target = YEAR_RE.exec(year);
  const m = RANGE_RE.exec(ruleYear);
  if (!target || !m) return false;
  const t = Number(target[1]);
  const from = Number(m[1]);
  if (m[4]) return t >= from;
  if (m[2]) return t >= from && t <= Number(m[3]);
  return t === from;
}

// ---------------------------------------------------------------- rule evaluation

/**
 * Decides how one rule may be shown on `now`, in this order: invalid (missing or non-official source, bad dates, unknown mode or
 * treatment, a conditional rule with no condition text), unverified (not approved by a reviewer), stale (verification too old),
 * current. Only `current` may be presented as a fact.
 */
export function evaluateRule(rule, now, { maxVerificationAgeDays = MAX_VERIFICATION_AGE_DAYS, officialDomains = OFFICIAL_DOMAINS } = {}) {
  const today = istDay(now);
  const reasons = [];
  if (!STUDY_MODES.includes(rule.mode)) reasons.push('unknown_mode');
  if (!TREATMENTS.includes(rule.treatment)) reasons.push('unknown_treatment');
  if (rule.treatment === 'conditional' && !(typeof rule.condition === 'string' && rule.condition.trim())) reasons.push('missing_condition');
  if (!rule.sourceUrl) reasons.push('missing_source');
  else if (!hostOf(rule.sourceUrl)) reasons.push('source_not_https');
  else if (!isOfficialSource(rule.sourceUrl, officialDomains)) reasons.push('source_not_official');
  if (!rule.academicYear) reasons.push('missing_academic_year');
  const published = parseDay(rule.publishedOn);
  const verified = parseDay(rule.lastVerifiedOn);
  if (!published) reasons.push('missing_or_invalid_published_date');
  if (!verified) reasons.push('missing_or_invalid_last_verified_date');
  if (published && published > today) reasons.push('published_in_future');
  if (verified && verified > today) reasons.push('verified_in_future');
  if (published && verified && verified < published) reasons.push('verified_before_published');
  const done = (status, extra = []) => ({ status, reasons: [...reasons, ...extra], showAsFact: status === RULE_STATUS.CURRENT });
  if (reasons.length) return done(RULE_STATUS.INVALID);
  if (rule.reviewStatus !== 'approved') return done(RULE_STATUS.UNVERIFIED, ['not_reviewed']);
  if (dayDiff(verified, today) > maxVerificationAgeDays) return done(RULE_STATUS.STALE, ['verification_too_old']);
  return done(RULE_STATUS.CURRENT);
}

/**
 * What a student may be told about one scheme and one study mode. Several current rules for the same mode and academic year that
 * disagree are reported as a conflict and no answer is given. A current rule for an older academic year is reported as such and is
 * not applied to the requested year.
 */
export function resolveMode(scheme, mode, rules, now, { academicYear, ...options } = {}) {
  if (!STUDY_MODES.includes(mode)) throw new Error(`Unknown study mode: ${mode}`);
  const mine = rules.filter((r) => r.schemeId === scheme.id && r.mode === mode);
  const evaluated = mine.map((rule) => ({ rule, ...evaluateRule(rule, now, options) }));
  const current = evaluated.filter((e) => e.showAsFact);
  const sameYear = academicYear ? current.filter((e) => coversAcademicYear(e.rule.academicYear, academicYear)) : current;
  const base = { schemeId: scheme.id, mode, label: MODE_LABELS[mode] };
  const needsCheck = 'Not verified. Check the scheme guidelines on the official portal or ask your institution.';
  if (sameYear.length) {
    const treatments = new Set(sameYear.map((e) => `${e.rule.treatment}|${e.rule.condition || ''}`));
    if (treatments.size > 1) return { ...base, outcome: 'conflict', message: 'Official sources on file disagree. Check the latest notice.', rules: sameYear.map((e) => e.rule) };
    const { rule } = sameYear[0];
    if (rule.treatment === 'not_stated') {
      return {
        ...base,
        outcome: 'not_stated',
        message: `The guideline on file does not address this mode (${rule.clause}). ${needsCheck}`,
        academicYear: rule.academicYear,
        source: { url: rule.sourceUrl, publishedOn: rule.publishedOn, lastVerifiedOn: rule.lastVerifiedOn },
      };
    }
    return {
      ...base,
      outcome: rule.treatment,
      condition: rule.condition || null,
      academicYear: rule.academicYear,
      source: { url: rule.sourceUrl, publishedOn: rule.publishedOn, lastVerifiedOn: rule.lastVerifiedOn },
    };
  }
  if (current.length) return { ...base, outcome: 'other_year_only', message: `Verified only for ${[...new Set(current.map((e) => e.rule.academicYear))].join(', ')}, not ${academicYear}. ${needsCheck}` };
  if (evaluated.some((e) => e.status === RULE_STATUS.STALE)) return { ...base, outcome: 'stale', message: `Last check is out of date. ${needsCheck}` };
  if (evaluated.some((e) => e.status === RULE_STATUS.UNVERIFIED)) return { ...base, outcome: 'unverified', message: `Awaiting review. ${needsCheck}` };
  if (evaluated.length) return { ...base, outcome: 'invalid', message: `Record is incomplete. ${needsCheck}`, reasons: evaluated.flatMap((e) => e.reasons) };
  return { ...base, outcome: 'not_stated', message: `No study-mode rule has been recorded. ${needsCheck}` };
}

/** Every scheme against every study mode. A scheme with no rules gets `not_stated` for each mode, never a guess. */
export function buildMatrix(schemes, rules, now, options = {}) {
  return schemes.map((scheme) => ({
    schemeId: scheme.id,
    name: scheme.name,
    modes: STUDY_MODES.map((mode) => resolveMode(scheme, mode, rules, now, options)),
  }));
}

/** Schemes with a current "includes" or "conditional" answer for a mode (the answer is never inferred from other modes). */
export function schemesFor(mode, schemes, rules, now, options = {}) {
  return schemes
    .map((s) => ({ scheme: s, result: resolveMode(s, mode, rules, now, options) }))
    .filter(({ result }) => result.outcome === 'includes' || result.outcome === 'conditional');
}

// ---------------------------------------------------------------- indicative, non-binding flow

const ANSWER_KEYS = Object.freeze(['studyMode', 'schemeId', 'academicYear']);

/**
 * Indicative check. It accepts only a study mode, a scheme id and an academic year; any other field (name, Aadhaar, phone, bank
 * detail and so on) is refused, so nothing sensitive can be passed in. The result is not an eligibility decision and nothing is
 * stored or sent.
 */
export function indicativeCheck(answers, schemes, rules, now, options = {}) {
  const extra = Object.keys(answers || {}).filter((k) => !ANSWER_KEYS.includes(k));
  if (extra.length) throw new Error(`Fields not accepted: ${extra.join(', ')}`);
  const scheme = schemes.find((s) => s.id === answers.schemeId);
  if (!scheme) throw new Error('Unknown scheme');
  const result = resolveMode(scheme, answers.studyMode, rules, now, { ...options, academicYear: answers.academicYear });
  return { ...result, notice: 'Indicative only. This is not an eligibility decision and approval is not promised. The administering authority decides.' };
}

// ---------------------------------------------------------------- editorial review

/**
 * Applies an editorial change to a rule list without mutating it. The reviewer must differ from the proposer. The new rule
 * is stored as approved only through this function, and the change is added to its history.
 */
export function approveRule(rules, { rule, proposer, reviewer, note, now }) {
  if (!proposer || !reviewer) throw new Error('proposer and reviewer are required');
  if (proposer === reviewer) throw new Error('The reviewer must be a different person from the proposer');
  if (!note || !String(note).trim()) throw new Error('A review note is required');
  const clean = { ...rule };
  delete clean.reviewStatus;
  delete clean.history;
  const at = new Date(now).toISOString();
  const existing = rules.find((r) => r.id === clean.id);
  const version = existing ? existing.version + 1 : 1;
  const next = { ...clean, reviewStatus: 'approved', version, history: [...(existing ? existing.history : []), { version, at, proposer, reviewer, note }] };
  const check = evaluateRule(next, now);
  if (check.status === RULE_STATUS.INVALID) throw new Error(`Rule is incomplete: ${check.reasons.join(', ')}`);
  return [...rules.filter((r) => r.id !== clean.id), next];
}

/** Printable plain-text checklist. Only current facts carry a source; the rest says to confirm with the official source. */
export function printableChecklist(scheme, rules, now, options = {}) {
  const lines = [`${scheme.name}: study-mode rules as of ${istDay(now)} (Asia/Kolkata). Confirm on the official portal before applying.`];
  for (const mode of STUDY_MODES) {
    const r = resolveMode(scheme, mode, rules, now, options);
    if (r.source) lines.push(`- ${r.label}: ${r.outcome}${r.condition ? ` (${r.condition})` : ''}; academic year ${r.academicYear}; published ${r.source.publishedOn}; verified ${r.source.lastVerifiedOn}; source ${r.source.url}`);
    else lines.push(`- ${r.label}: ${r.outcome.replace(/_/g, ' ')}. ${r.message}`);
  }
  return lines;
}

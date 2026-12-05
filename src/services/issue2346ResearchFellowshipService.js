/**
 * National research fellowship discovery guide engine (#2346).
 *
 * A pure, dependency-free service over versioned fellowship records (see src/data/issue2346ResearchFellowshipData.js). It holds no
 * scheme facts itself. It decides what may be shown: a fact is shown as verified only with an https official-domain source and a
 * valid last-verified date; an application window is shown as open only from a dated official notice, an approved review, a
 * fresh verification and a window that contains today. Everything else is shown as closed, not announced, stale or unverified.
 *
 * Dates are calendar days (YYYY-MM-DD) in India Standard Time. A closing day is valid until the end of that day (23:59:59.999 IST).
 * Nothing here sends or stores user data; the indicative flow accepts only two coarse answers and never returns an eligibility
 * decision.
 */

export const SCHEMA_VERSION = 1;
export const TIMEZONE = 'Asia/Kolkata';
const IST_OFFSET = '+05:30';
const DAY_MS = 24 * 60 * 60 * 1000;

/** A record or fact verified longer ago than this many days is stale and is never presented as current. */
export const MAX_VERIFICATION_AGE_DAYS = 90;

export const DEFAULT_OFFICIAL_DOMAINS = Object.freeze(['gov.in', 'nic.in', 'ac.in', 'edu.in']);
/** Hosts outside the default list that a maintainer has accepted as a body's own site. Each needs a recorded reason. */
export const EXTRA_OFFICIAL_HOSTS = Object.freeze({
  'icssr.org': 'Own website of the Indian Council of Social Science Research; maintainer to confirm against the Ministry of Education listing before approval.',
});

export const WINDOW_STATUS = Object.freeze({
  OPEN: 'open',
  UPCOMING: 'upcoming',
  CLOSED: 'closed',
  NOT_ANNOUNCED: 'not_announced',
  UNVERIFIED: 'unverified',
  STALE: 'stale',
  INVALID: 'invalid',
});

export const STUDY_LEVELS = Object.freeze(['postgraduate', 'doctoral', 'post-doctoral']);
export const STREAMS = Object.freeze(['social-science', 'science', 'other', 'unsure']);

// ---------------------------------------------------------------- dates

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Strict calendar day or null. */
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

// ---------------------------------------------------------------- sources

const hostOf = (url) => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' ? u.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
};

/** Checks a source link: https, an exact official host or subdomain, and not a shortener or IP address. */
export function checkSourceUrl(url, { officialDomains = DEFAULT_OFFICIAL_DOMAINS, extraHosts = Object.keys(EXTRA_OFFICIAL_HOSTS) } = {}) {
  if (!url) return { ok: false, reason: 'missing_source' };
  const host = hostOf(url);
  if (!host) return { ok: false, reason: 'source_not_https_or_invalid' };
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || /^(bit\.ly|tinyurl\.com|t\.co|goo\.gl|rb\.gy|cutt\.ly|is\.gd)$/.test(host)) {
    return { ok: false, reason: 'shortened_or_ip_link' };
  }
  const official = [...officialDomains, ...extraHosts].some((d) => host === d || host.endsWith(`.${d}`));
  return official ? { ok: true, host } : { ok: false, reason: 'non_official_domain', host };
}

// ---------------------------------------------------------------- facts

/**
 * Evaluates one field-level fact. `shown` is true only when the source is official, the value is present, the last-verified date is
 * valid and not in the future and not older than the limit. `publishedOn` may be null (the page shows none); that is allowed and is
 * reported as `publication_date_not_shown` rather than guessed. A stale or unsourced fact is withheld, never shown as current.
 */
export function evaluateFact(fact, now, options = {}) {
  const maxAge = options.maxVerificationAgeDays ?? MAX_VERIFICATION_AGE_DAYS;
  const today = istDay(now);
  const notes = [];
  if (!fact || typeof fact.value !== 'string' || !fact.value.trim()) return { shown: false, state: 'missing', notes: ['missing_value'] };
  const src = checkSourceUrl(fact.sourceUrl, options);
  if (!src.ok) return { shown: false, state: 'unverified', notes: [src.reason] };
  const verified = parseDay(fact.lastVerifiedOn);
  if (!verified) return { shown: false, state: 'unverified', notes: ['missing_or_invalid_last_verified_date'] };
  if (verified > today) return { shown: false, state: 'unverified', notes: ['verified_in_future'] };
  if (fact.publishedOn == null) notes.push('publication_date_not_shown');
  else {
    const published = parseDay(fact.publishedOn);
    if (!published) return { shown: false, state: 'unverified', notes: ['invalid_published_date'] };
    if (published > today) return { shown: false, state: 'unverified', notes: ['published_in_future'] };
    if (verified < published) return { shown: false, state: 'unverified', notes: ['verified_before_published'] };
  }
  if (dayDiff(verified, today) > maxAge) return { shown: false, state: 'stale', notes: [...notes, 'verification_too_old'] };
  return { shown: true, state: 'verified', notes };
}

// ---------------------------------------------------------------- application window

/**
 * Decides how an application window may be shown on `now`. `open` needs: valid source, approved review, fresh verification,
 * an official notice link and notice date, and opensOn <= today <= closesOn. A window whose closing day has passed is `closed`
 * even if the record is otherwise stale; a record with no dates is `not_announced`. Academic-year transitions are handled by
 * comparing each record's own dates, so a closed 2022 window never becomes open for a later year.
 */
export function evaluateApplicationWindow(record, now, options = {}) {
  const maxAge = options.maxVerificationAgeDays ?? MAX_VERIFICATION_AGE_DAYS;
  const today = istDay(now);
  const reasons = [];
  const out = (status, extra = {}) => ({ id: record.id, status, reasons, showAsOpen: status === WINDOW_STATUS.OPEN, daysToClose: null, ...extra });

  const src = checkSourceUrl(record.sourceUrl, options);
  if (!src.ok) reasons.push(src.reason);
  const verified = parseDay(record.lastVerifiedOn);
  if (!verified) reasons.push('missing_or_invalid_last_verified_date');
  else if (verified > today) reasons.push('verified_in_future');
  if (!record.administeringBody) reasons.push('missing_administering_body');
  const app = record.application || {};
  const opens = app.opensOn == null ? null : parseDay(app.opensOn);
  const closes = app.closesOn == null ? null : parseDay(app.closesOn);
  if (app.opensOn != null && !opens) reasons.push('invalid_opens_on');
  if (app.closesOn != null && !closes) reasons.push('invalid_closes_on');
  if (opens && closes && closes < opens) reasons.push('closes_before_opens');
  if (reasons.length) return out(WINDOW_STATUS.INVALID);

  const hasDates = Boolean(opens && closes);
  if (!hasDates) {
    reasons.push(opens || closes ? 'incomplete_dates' : 'no_dates_in_official_notice');
    return out(WINDOW_STATUS.NOT_ANNOUNCED);
  }
  if (closes < today) {
    reasons.push('closing_day_passed');
    return out(WINDOW_STATUS.CLOSED, { daysToClose: dayDiff(today, closes) });
  }
  if (!app.noticeUrl || !checkSourceUrl(app.noticeUrl, options).ok) {
    reasons.push('no_official_notice_link');
    return out(WINDOW_STATUS.UNVERIFIED);
  }
  if (record.reviewStatus !== 'approved') {
    reasons.push('not_reviewed');
    return out(WINDOW_STATUS.UNVERIFIED);
  }
  if (dayDiff(verified, today) > maxAge) {
    reasons.push('verification_too_old');
    return out(WINDOW_STATUS.STALE);
  }
  if (opens > today) return out(WINDOW_STATUS.UPCOMING, { daysToClose: dayDiff(today, closes) });
  return out(WINDOW_STATUS.OPEN, { daysToClose: dayDiff(today, closes) });
}

/** The full public view of one record: window state plus every fact with its provenance, withheld facts listed separately. */
export function evaluateRecord(record, now, options = {}) {
  const window = evaluateApplicationWindow(record, now, options);
  const facts = [];
  const withheld = [];
  for (const [field, fact] of Object.entries(record.facts || {})) {
    const ev = evaluateFact(fact, now, options);
    if (ev.shown) {
      facts.push({ field, value: fact.value, sourceUrl: fact.sourceUrl, publishedOn: fact.publishedOn ?? null, lastVerifiedOn: fact.lastVerifiedOn, notes: ev.notes });
    } else withheld.push({ field, state: ev.state, notes: ev.notes });
  }
  return { id: record.id, name: record.name, window, facts, withheld, reviewed: record.reviewStatus === 'approved' };
}

/** Records grouped by what may be said about their application window. Only `open` is presented as open now. */
export function listRecords(records, now, filters = {}, options = {}) {
  const groups = { open: [], upcoming: [], closed: [], notAnnounced: [], needsAttention: [] };
  for (const record of records) {
    if (filters.academicYear && record.academicYear !== filters.academicYear) continue;
    if (filters.studyLevel && record.studyLevels.length && !record.studyLevels.includes(filters.studyLevel)) continue;
    const view = evaluateRecord(record, now, options);
    const s = view.window.status;
    if (s === WINDOW_STATUS.OPEN) groups.open.push(view);
    else if (s === WINDOW_STATUS.UPCOMING) groups.upcoming.push(view);
    else if (s === WINDOW_STATUS.CLOSED) groups.closed.push(view);
    else if (s === WINDOW_STATUS.NOT_ANNOUNCED) groups.notAnnounced.push(view);
    else groups.needsAttention.push(view);
  }
  return groups;
}

// ---------------------------------------------------------------- indicative, non-binding flow

const SENSITIVE = [/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/, /\b[6-9]\d{9}\b/, /[^\s@]+@[^\s@]+\.[^\s@]+/, /\b(otp|password|passcode|pin)\b/i, /\b\d{9,18}\b/];
const ANSWER_KEYS = Object.freeze(['studyLevel', 'stream']);

/**
 * Indicative relevance only. Accepts studyLevel and stream, nothing else, and rejects anything that looks like an identifier. The
 * result is never "eligible": it is `may_be_relevant`, `unclear` (the record does not state the level or stream) or `not_matching`.
 * Answers stay in the caller's memory; nothing is stored or sent.
 */
export function indicativeMatches(records, answers) {
  const extra = Object.keys(answers || {}).filter((k) => !ANSWER_KEYS.includes(k));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  const { studyLevel, stream } = answers || {};
  if (!STUDY_LEVELS.includes(studyLevel)) throw new Error('studyLevel must be one of: ' + STUDY_LEVELS.join(', '));
  if (!STREAMS.includes(stream)) throw new Error('stream must be one of: ' + STREAMS.join(', '));
  if ([studyLevel, stream].some((v) => SENSITIVE.some((re) => re.test(v)))) throw new Error('Answers must not contain identifiers');
  return records.map((r) => {
    let relevance = 'may_be_relevant';
    if (r.studyLevels.length && !r.studyLevels.includes(studyLevel)) relevance = 'not_matching';
    else if (r.streams.length && stream !== 'unsure' && !r.streams.includes(stream)) relevance = 'not_matching';
    else if (!r.studyLevels.length || !r.streams.length) relevance = 'unclear';
    return { id: r.id, name: r.name, relevance, disclaimer: 'Indicative only. This is not an eligibility decision; read the official page and notice.' };
  });
}

// ---------------------------------------------------------------- change detection

const TRACKED = ['application', 'sourceUrl', 'academicYear', 'administeringBody'];

/**
 * Compares two versions of a record and lists what changed, so a human reviewer sees it before anything is published. Any change to
 * the application window, source, year, owner or the value of a fact is reported; a new version number is required.
 */
export function diffRecords(before, after) {
  if (before.id !== after.id) throw new Error('Records must have the same id');
  if (!(after.version > before.version)) throw new Error('The new record must have a higher version');
  const changes = [];
  for (const key of TRACKED) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) changes.push({ field: key, from: before[key] ?? null, to: after[key] ?? null });
  }
  const names = new Set([...Object.keys(before.facts || {}), ...Object.keys(after.facts || {})]);
  for (const n of names) {
    const a = before.facts?.[n]?.value ?? null;
    const b = after.facts?.[n]?.value ?? null;
    if (a !== b) changes.push({ field: `facts.${n}`, from: a, to: b });
  }
  return { id: after.id, fromVersion: before.version, toVersion: after.version, changes, requiresHumanReview: changes.length > 0 };
}

// ---------------------------------------------------------------- printable checklist

/** Plain-text lines. Every line carries its source and verification date; no line states a window as open unless verified. */
export function printableGuide(records, now, options = {}) {
  const lines = [`Research fellowship guide as of ${istDay(now)} (${TIMEZONE}). Confirm everything on the official page. Never pay anyone or share OTP, Aadhaar or bank details to get a fellowship.`];
  for (const record of records) {
    const v = evaluateRecord(record, now, options);
    const w = v.window;
    const win = w.status === WINDOW_STATUS.OPEN ? `OPEN until ${record.application.closesOn}` : `application window: ${w.status.replace('_', ' ')}`;
    lines.push(`- ${record.name} (${record.administeringBody}); ${win}; source ${record.sourceUrl}; verified ${record.lastVerifiedOn}${v.reviewed ? '' : '; awaiting maintainer review'}`);
    for (const f of v.facts) lines.push(`    ${f.field}: ${f.value} [published ${f.publishedOn ?? 'date not shown on source'}; verified ${f.lastVerifiedOn}]`);
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  return lines;
}

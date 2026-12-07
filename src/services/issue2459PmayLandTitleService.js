/**
 * PMAY-Urban land-title and ownership document explainer engine (#2459).
 *
 * A pure, dependency-free service over versioned records (see src/data/issue2459PmayLandTitleData.js). It holds no scheme facts itself.
 * It decides what may be shown: a fact is shown as verified only with an https official-domain source, a last-verified date that is
 * valid and fresh, and a clause locator plus a short verbatim quote. Topics the sources do not address stay listed as gaps and are
 * never answered. An application window is shown as open only from a dated official notice, an approved review, a fresh verification
 * and a window that contains today; otherwise it is closed, not announced, legacy, stale or unverified.
 *
 * Dates are calendar days (YYYY-MM-DD) in India Standard Time. Nothing here sends or stores user data; the indicative flow accepts two
 * coarse answers and never returns an eligibility decision.
 */

export const SCHEMA_VERSION = 1;
export const TIMEZONE = 'Asia/Kolkata';
const IST_OFFSET = '+05:30';
const DAY_MS = 24 * 60 * 60 * 1000;

/** A record or fact verified longer ago than this many days is stale and is never presented as current. */
export const MAX_VERIFICATION_AGE_DAYS = 90;
/** A quote must be a short excerpt, not a copied passage. */
export const MAX_QUOTE_LENGTH = 125;

export const DEFAULT_OFFICIAL_DOMAINS = Object.freeze(['gov.in', 'nic.in']);

export const WINDOW_STATUS = Object.freeze({
  OPEN: 'open',
  UPCOMING: 'upcoming',
  CLOSED: 'closed',
  NOT_ANNOUNCED: 'not_announced',
  NOT_APPLICABLE: 'not_applicable',
  LEGACY: 'legacy',
  UNVERIFIED: 'unverified',
  STALE: 'stale',
  INVALID: 'invalid',
});

export const PATHWAYS = Object.freeze(['blc', 'ahp', 'arh', 'iss', 'unsure']);
export const LAND_SITUATIONS = Object.freeze(['own_land', 'inherited_land', 'co_owned_land', 'patta_or_lease', 'landless', 'unsure']);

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
export function checkSourceUrl(url, { officialDomains = DEFAULT_OFFICIAL_DOMAINS } = {}) {
  if (!url) return { ok: false, reason: 'missing_source' };
  const host = hostOf(url);
  if (!host) return { ok: false, reason: 'source_not_https_or_invalid' };
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || /^(bit\.ly|tinyurl\.com|t\.co|goo\.gl|rb\.gy|cutt\.ly|is\.gd)$/.test(host)) {
    return { ok: false, reason: 'shortened_or_ip_link' };
  }
  const official = officialDomains.some((d) => host === d || host.endsWith(`.${d}`));
  return official ? { ok: true, host } : { ok: false, reason: 'non_official_domain', host };
}

// ---------------------------------------------------------------- facts

/**
 * Evaluates one field-level fact. `shown` is true only when the value is present, the source is official, a clause locator and a short
 * quote are recorded, the last-verified date is valid, not in the future and not older than the limit. `publishedOn` may be null (the
 * source prints no full date); that is reported as `publication_date_not_printed`, never guessed. A stale or unsourced fact is withheld.
 */
export function evaluateFact(fact, now, options = {}) {
  const maxAge = options.maxVerificationAgeDays ?? MAX_VERIFICATION_AGE_DAYS;
  const today = istDay(now);
  const notes = [];
  if (!fact || typeof fact.value !== 'string' || !fact.value.trim()) return { shown: false, state: 'missing', notes: ['missing_value'] };
  const src = checkSourceUrl(fact.sourceUrl, options);
  if (!src.ok) return { shown: false, state: 'unverified', notes: [src.reason] };
  if (typeof fact.locator !== 'string' || !fact.locator.trim()) return { shown: false, state: 'unverified', notes: ['missing_locator'] };
  if (typeof fact.quote !== 'string' || !fact.quote.trim()) return { shown: false, state: 'unverified', notes: ['missing_quote'] };
  if (fact.quote.length > MAX_QUOTE_LENGTH) return { shown: false, state: 'unverified', notes: ['quote_too_long'] };
  const verified = parseDay(fact.lastVerifiedOn);
  if (!verified) return { shown: false, state: 'unverified', notes: ['missing_or_invalid_last_verified_date'] };
  if (verified > today) return { shown: false, state: 'unverified', notes: ['verified_in_future'] };
  if (fact.publishedOn == null) notes.push('publication_date_not_printed');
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
 * Decides how an application window may be shown on `now`. `open` needs: valid source, approved review, fresh verification, an official
 * notice link, and opensOn <= today <= closesOn. Legacy and not-applicable records are never open. A window whose closing day has
 * passed is `closed`; a record with no dates is `not_announced`.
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
  if (!record.implementingBody) reasons.push('missing_implementing_body');
  const app = record.application || {};
  const opens = app.opensOn == null ? null : parseDay(app.opensOn);
  const closes = app.closesOn == null ? null : parseDay(app.closesOn);
  if (app.opensOn != null && !opens) reasons.push('invalid_opens_on');
  if (app.closesOn != null && !closes) reasons.push('invalid_closes_on');
  if (opens && closes && closes < opens) reasons.push('closes_before_opens');
  if (reasons.length) return out(WINDOW_STATUS.INVALID);

  if (record.status === 'legacy_document') {
    reasons.push('legacy_document_not_current');
    return out(WINDOW_STATUS.LEGACY);
  }
  if (app.status === 'not_applicable') {
    reasons.push('not_an_application_route');
    return out(WINDOW_STATUS.NOT_APPLICABLE);
  }
  if (!(opens && closes)) {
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

/** The full public view of one record: window, facts with provenance, withheld facts and the unanswered gaps. */
export function evaluateRecord(record, now, options = {}) {
  const window = evaluateApplicationWindow(record, now, options);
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
  const gaps = (record.gaps || []).map((g) => ({ topic: g.topic, status: 'unverified', note: g.note, checkedOn: g.checkedOn }));
  return {
    id: record.id, name: record.name, pathway: record.pathway, legacy: record.status === 'legacy_document',
    window, facts, withheld, gaps, reviewed: record.reviewStatus === 'approved',
  };
}

/** Records grouped by what may be said about them. Only `open` is presented as open now; legacy records never appear as current. */
export function listRecords(records, now, filters = {}, options = {}) {
  const groups = { open: [], upcoming: [], current: [], legacy: [], needsAttention: [] };
  for (const record of records) {
    if (filters.pathway && record.pathway !== filters.pathway && record.pathway !== 'all') continue;
    const view = evaluateRecord(record, now, options);
    const s = view.window.status;
    if (s === WINDOW_STATUS.OPEN) groups.open.push(view);
    else if (s === WINDOW_STATUS.UPCOMING) groups.upcoming.push(view);
    else if (s === WINDOW_STATUS.LEGACY) groups.legacy.push(view);
    else if (s === WINDOW_STATUS.STALE || s === WINDOW_STATUS.INVALID || s === WINDOW_STATUS.UNVERIFIED) groups.needsAttention.push(view);
    else groups.current.push(view);
  }
  return groups;
}

// ---------------------------------------------------------------- indicative, non-binding flow

const SENSITIVE = [/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/, /\b[6-9]\d{9}\b/, /[^\s@]+@[^\s@]+\.[^\s@]+/, /\b(otp|password|passcode|pin)\b/i, /\b\d{9,18}\b/];
const ANSWER_KEYS = Object.freeze(['pathway', 'landSituation']);

const SITUATION_TO_GAP = {
  inherited_land: 'inherited land',
  co_owned_land: 'co-owned',
  patta_or_lease: 'lease or other tenure',
  own_land: 'accepted types of land',
  landless: 'state-specific',
};

/**
 * Indicative guidance only. Accepts `pathway` and `landSituation`, nothing else, and rejects anything that looks like an identifier.
 * The result is never "eligible" or "accepted". For BLC it shows what the guidelines say about land documents and, for inherited,
 * co-owned or lease/patta situations, the matching unanswered gap so the citizen asks the ULB instead of assuming.
 */
export function landDocumentGuidance(records, answers, now, options = {}) {
  const extra = Object.keys(answers || {}).filter((k) => !ANSWER_KEYS.includes(k));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  const { pathway, landSituation } = answers || {};
  if (!PATHWAYS.includes(pathway)) throw new Error('pathway must be one of: ' + PATHWAYS.join(', '));
  if (!LAND_SITUATIONS.includes(landSituation)) throw new Error('landSituation must be one of: ' + LAND_SITUATIONS.join(', '));
  if ([pathway, landSituation].some((v) => SENSITIVE.some((re) => re.test(v)))) throw new Error('Answers must not contain identifiers');

  const views = records
    .filter((r) => r.status !== 'legacy_document' && (pathway === 'unsure' ? true : r.pathway === pathway))
    .map((r) => evaluateRecord(r, now, options));
  const needle = SITUATION_TO_GAP[landSituation];
  const askUlb = [];
  for (const v of views) {
    for (const g of v.gaps) {
      if (!needle || g.topic.toLowerCase().includes(needle)) askUlb.push({ recordId: v.id, topic: g.topic, note: g.note, status: g.status });
    }
  }
  const landless = landSituation === 'landless';
  return {
    pathway,
    landSituation,
    records: views.map((v) => ({ id: v.id, name: v.name, facts: v.facts, window: v.window })),
    askUlb,
    landlessNote: landless
      ? 'For BLC, landless families depend on a State/UT choosing to grant a patta; AHP and ISS are the other verticals named. Whether your State does this is unverified here.'
      : null,
    decision: 'none',
    disclaimer: 'Indicative only. This is not an eligibility or acceptance decision; the Urban Local Body (ULB) decides what land document it accepts.',
  };
}

// ---------------------------------------------------------------- change detection

const TRACKED = ['application', 'sourceUrl', 'schemeYears', 'implementingBody', 'status'];

/** Compares two versions of a record and lists what changed, so a human reviewer sees it before publication. */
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

// ---------------------------------------------------------------- integrity

/** Lists structural problems in a set of records (duplicate ids, facts missing provenance, missing history). Empty means clean. */
export function findIntegrityProblems(records, now, options = {}) {
  const problems = [];
  const seen = new Set();
  for (const r of records) {
    if (seen.has(r.id)) problems.push({ id: r.id, problem: 'duplicate_id' });
    seen.add(r.id);
    if (!Array.isArray(r.history) || !r.history.length) problems.push({ id: r.id, problem: 'missing_history' });
    if (!Number.isInteger(r.version) || r.version < 1) problems.push({ id: r.id, problem: 'bad_version' });
    for (const [field, fact] of Object.entries(r.facts || {})) {
      const ev = evaluateFact(fact, now, options);
      if (!ev.shown && ev.state !== 'stale') problems.push({ id: r.id, field, problem: ev.notes.join(',') });
    }
  }
  return problems;
}

// ---------------------------------------------------------------- printable checklist

/** Plain-text lines. Every fact carries its source, locator and dates; gaps are listed as unverified; no line claims a window is open unless verified. */
export function printableGuide(records, now, safetyNotes = [], options = {}) {
  const lines = [`PMAY-Urban land-title guide as of ${istDay(now)} (${TIMEZONE}). Confirm everything with your Urban Local Body (ULB) and the official pages.`];
  for (const n of safetyNotes) lines.push(`Safety: ${n}`);
  for (const record of records) {
    const v = evaluateRecord(record, now, options);
    const w = v.window;
    const label = v.legacy ? 'LEGACY document, not current' : `application window: ${w.status.replace('_', ' ')}`;
    lines.push(`- ${record.name}; ${label}; source ${record.sourceUrl}; verified ${record.lastVerifiedOn}${v.reviewed ? '' : '; awaiting maintainer review'}`);
    for (const f of v.facts) lines.push(`    ${f.field}: ${f.value} [${f.locator}; published ${f.publishedOn ?? f.publishedBasis ?? 'date not printed'}; verified ${f.lastVerifiedOn}]`);
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
    for (const g of v.gaps) lines.push(`    UNVERIFIED - ${g.topic}: ${g.note}`);
  }
  return lines;
}

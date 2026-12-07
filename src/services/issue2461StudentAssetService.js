/**
 * National student asset-benefit directory engine (#2461): laptop, tablet, cycle and scooty schemes compared by class or course,
 * gender, institution type, income, merit, asset benefit, annual status and application route.
 *
 * A pure, dependency-free service over versioned records (see src/data/issue2461StudentAssetData.js). It holds no scheme facts
 * itself. It decides what may be shown: a fact is shown as verified only with an https official-domain source, a verbatim quote,
 * a locator and a valid last-verified date; an application route is shown as open or ongoing only from a dated official notice,
 * an approved review and a fresh verification. Everything else is shown as closed, upcoming, institution-mediated, not announced,
 * stale, unverified, or "not a scheme" (viral claims).
 *
 * Dates are calendar days (YYYY-MM-DD) in India Standard Time. A closing day is valid until the end of that day (23:59:59.999 IST).
 * Nothing here sends or stores user data. The only user input accepted is a coarse filter, and anything that looks like an
 * identifier, OTP or bank detail is refused.
 */

export const SCHEMA_VERSION = 1;
export const TIMEZONE = 'Asia/Kolkata';
const IST_OFFSET = '+05:30';
const DAY_MS = 24 * 60 * 60 * 1000;

/** A record or fact verified longer ago than this many days is stale and is never presented as current. */
export const MAX_VERIFICATION_AGE_DAYS = 90;
/** A source whose own printed date is older than this many days is flagged as an old source (still shown, with a warning). */
export const OLD_SOURCE_DAYS = 730;

export const DEFAULT_OFFICIAL_DOMAINS = Object.freeze(['gov.in', 'nic.in']);

export const WINDOW_STATUS = Object.freeze({
  OPEN: 'open',
  ONGOING: 'ongoing',
  UPCOMING: 'upcoming',
  CLOSED: 'closed',
  INSTITUTION_MEDIATED: 'institution_mediated',
  NOT_ANNOUNCED: 'not_announced',
  UNVERIFIED: 'unverified',
  STALE: 'stale',
  INVALID: 'invalid',
  NOT_A_SCHEME: 'not_a_scheme',
});

export const FRAUD_WARNING = 'Civic Help Setu never asks for your Aadhaar number, OTP, bank or card details, password or any fee, and it does not submit applications for you. Apply only on the official government portal or at an authorised office. Be careful of agents, fees and "free for everyone" messages.';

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

/** Last day (YYYY-MM-DD) of an Indian financial or academic year written "2021-22", or null. The year ends on 31 March. */
export function cycleEndDay(cycle) {
  const m = /^(\d{4})-(\d{2})$/.exec(cycle || '');
  if (!m) return null;
  const end = Number(m[1]) + 1;
  if (Number(m[2]) !== end % 100) return null;
  return `${end}-03-31`;
}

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
 * Evaluates one field-level fact. `shown` is true only when the source is official, the value, quote and locator are present, the
 * last-verified date is valid, not in the future and not older than the limit. `publishedOn` may be null (the page prints none);
 * that is reported as `publication_date_not_shown`. A source printed more than two years ago gets `old_source`. A stale or
 * unsourced fact is withheld, never shown as current.
 */
export function evaluateFact(fact, now, options = {}) {
  const maxAge = options.maxVerificationAgeDays ?? MAX_VERIFICATION_AGE_DAYS;
  const today = istDay(now);
  const notes = [];
  if (!fact || typeof fact.value !== 'string' || !fact.value.trim()) return { shown: false, state: 'missing', notes: ['missing_value'] };
  const src = checkSourceUrl(fact.sourceUrl, options);
  if (!src.ok) return { shown: false, state: 'unverified', notes: [src.reason] };
  if (typeof fact.quote !== 'string' || !fact.quote.trim()) return { shown: false, state: 'unverified', notes: ['missing_quote'] };
  if (typeof fact.locator !== 'string' || !fact.locator.trim()) return { shown: false, state: 'unverified', notes: ['missing_locator'] };
  const verified = parseDay(fact.lastVerifiedOn);
  if (!verified) return { shown: false, state: 'unverified', notes: ['missing_or_invalid_last_verified_date'] };
  if (verified > today) return { shown: false, state: 'unverified', notes: ['verified_in_future'] };
  if (fact.publishedOn == null) notes.push('publication_date_not_shown');
  else {
    const published = parseDay(fact.publishedOn);
    if (!published) return { shown: false, state: 'unverified', notes: ['invalid_published_date'] };
    if (published > today) return { shown: false, state: 'unverified', notes: ['published_in_future'] };
    if (verified < published) return { shown: false, state: 'unverified', notes: ['verified_before_published'] };
    if (dayDiff(published, today) > OLD_SOURCE_DAYS) notes.push('old_source');
  }
  if (dayDiff(verified, today) > maxAge) return { shown: false, state: 'stale', notes: [...notes, 'verification_too_old'] };
  return { shown: true, state: 'verified', notes };
}

// ---------------------------------------------------------------- application route

/**
 * Decides how an application route may be shown on `now`. Modes:
 * - `not_a_scheme`: viral claims; there is nothing to apply for.
 * - `window`: needs both dates, an official notice link, an approved review and fresh verification to be `open` or `upcoming`.
 * - `rolling`: continuous intake; `ongoing` only with an official dated notice, approved review and fresh verification.
 * - `institution_mediated`: the school, college, office or State agency handles it; never shown as open. A cycle that has ended is `closed`.
 * - anything else (`not_described`): `not_announced`.
 * A closing day that has passed is `closed` whatever else is true.
 */
export function evaluateApplicationWindow(record, now, options = {}) {
  const maxAge = options.maxVerificationAgeDays ?? MAX_VERIFICATION_AGE_DAYS;
  const today = istDay(now);
  const reasons = [];
  const out = (status, extra = {}) => ({ id: record.id, status, reasons, showAsOpen: status === WINDOW_STATUS.OPEN || status === WINDOW_STATUS.ONGOING, daysToClose: null, ...extra });

  const app = record.application || {};
  if (app.mode === 'not_a_scheme' || record.kind === 'fraud-warning') return out(WINDOW_STATUS.NOT_A_SCHEME);

  const src = checkSourceUrl(record.sourceUrl, options);
  if (!src.ok) reasons.push(src.reason);
  const verified = parseDay(record.lastVerifiedOn);
  if (!verified) reasons.push('missing_or_invalid_last_verified_date');
  else if (verified > today) reasons.push('verified_in_future');
  if (!record.implementingBody) reasons.push('missing_implementing_body');
  const opens = app.opensOn == null ? null : parseDay(app.opensOn);
  const closes = app.closesOn == null ? null : parseDay(app.closesOn);
  if (app.opensOn != null && !opens) reasons.push('invalid_opens_on');
  if (app.closesOn != null && !closes) reasons.push('invalid_closes_on');
  if (opens && closes && closes < opens) reasons.push('closes_before_opens');
  if (reasons.length) return out(WINDOW_STATUS.INVALID);

  const oldSource = Boolean(record.publishedOn && parseDay(record.publishedOn) && dayDiff(record.publishedOn, today) > OLD_SOURCE_DAYS);
  if (oldSource) reasons.push('source_older_than_2_years');
  const noticeOk = Boolean(app.noticeUrl && checkSourceUrl(app.noticeUrl, options).ok && parseDay(app.noticeDate));
  const fresh = dayDiff(verified, today) <= maxAge;

  if (app.mode === 'institution_mediated') {
    const end = cycleEndDay(app.cycle);
    if (end && end < today) {
      reasons.push('cycle_ended_no_later_cycle_found');
      return out(WINDOW_STATUS.CLOSED);
    }
    if (!fresh) { reasons.push('verification_too_old'); return out(WINDOW_STATUS.STALE); }
    reasons.push('applied_through_institution_or_office');
    if (oldSource) reasons.push('check_current_year_with_institution');
    return out(WINDOW_STATUS.INSTITUTION_MEDIATED);
  }

  if (app.mode === 'rolling') {
    if (closes && closes < today) { reasons.push('closing_day_passed'); return out(WINDOW_STATUS.CLOSED); }
    if (oldSource) return out(WINDOW_STATUS.UNVERIFIED);
    if (!noticeOk) { reasons.push('rolling_intake_not_confirmed_by_dated_notice'); return out(WINDOW_STATUS.UNVERIFIED); }
    if (record.reviewStatus !== 'approved') { reasons.push('not_reviewed'); return out(WINDOW_STATUS.UNVERIFIED); }
    if (!fresh) { reasons.push('verification_too_old'); return out(WINDOW_STATUS.STALE); }
    return out(WINDOW_STATUS.ONGOING);
  }

  if (app.mode === 'window') {
    if (!(opens && closes)) { reasons.push(opens || closes ? 'incomplete_dates' : 'no_dates_in_official_notice'); return out(WINDOW_STATUS.NOT_ANNOUNCED); }
    if (closes < today) { reasons.push('closing_day_passed'); return out(WINDOW_STATUS.CLOSED, { daysToClose: dayDiff(today, closes) }); }
    if (oldSource) return out(WINDOW_STATUS.UNVERIFIED);
    if (!noticeOk) { reasons.push('no_official_dated_notice'); return out(WINDOW_STATUS.UNVERIFIED); }
    if (record.reviewStatus !== 'approved') { reasons.push('not_reviewed'); return out(WINDOW_STATUS.UNVERIFIED); }
    if (!fresh) { reasons.push('verification_too_old'); return out(WINDOW_STATUS.STALE); }
    if (opens > today) return out(WINDOW_STATUS.UPCOMING, { daysToClose: dayDiff(today, closes) });
    return out(WINDOW_STATUS.OPEN, { daysToClose: dayDiff(today, closes) });
  }

  reasons.push('application_route_not_described_by_source');
  return out(WINDOW_STATUS.NOT_ANNOUNCED);
}

// ---------------------------------------------------------------- links

/** Link-health flags from recorded checks. A link that was unreachable, or never checked, is flagged and never offered as an apply link. */
export function linkFlags(record) {
  return (record.links || []).map((l) => ({
    url: l.url,
    role: l.role,
    checkedOn: l.checkedOn ?? null,
    flagged: l.result !== 'ok',
    result: l.result ?? 'unchecked',
    detail: l.detail ?? null,
  }));
}

/** The apply link, only if it is official and its recorded check was ok. Otherwise null with a plain explanation. */
export function officialApplyLink(record, options = {}) {
  const url = record.application?.applyUrl;
  if (!url) return { url: null, explanation: 'No public self-registration link was verified for this benefit. Ask the implementing office or use the official page named in the source.' };
  if (!checkSourceUrl(url, options).ok) return { url: null, explanation: 'The recorded link is not an official government address, so it is not offered.' };
  const check = (record.links || []).find((l) => l.url === url);
  if (!check || check.result !== 'ok') return { url: null, explanation: 'The official link could not be confirmed as working on the last check, so it is not offered. Use the implementing department\'s own page.' };
  return { url, explanation: 'Official link; confirm the page opens on the official domain before entering anything.' };
}

// ---------------------------------------------------------------- views

/** The full public view of one record: route state, facts with provenance, withheld facts, link flags, and the plain-language journey. */
export function evaluateRecord(record, now, options = {}) {
  const window = evaluateApplicationWindow(record, now, options);
  const facts = [];
  const withheld = [];
  for (const [field, fact] of Object.entries(record.facts || {})) {
    const ev = evaluateFact(fact, now, options);
    if (ev.shown) {
      facts.push({
        field, value: fact.value, quote: fact.quote, locator: fact.locator, sourceUrl: fact.sourceUrl,
        publishedOn: fact.publishedOn ?? null, publishedNote: fact.publishedNote ?? null, lastVerifiedOn: fact.lastVerifiedOn, notes: ev.notes,
      });
    } else withheld.push({ field, state: ev.state, notes: ev.notes });
  }
  const shown = new Set(facts.map((f) => f.field));
  const journey = (record.journey || []).filter((s) => shown.has(s.field)).map(({ n, text }) => ({ n, text }));
  const oldSource = facts.some((f) => f.notes.includes('old_source'));
  return {
    id: record.id,
    name: record.name,
    kind: record.kind,
    implementingBody: record.implementingBody,
    assetTypes: record.assetTypes,
    student: record.student ?? null,
    benefitForm: record.benefitForm,
    coverage: record.coverage,
    financialYear: record.financialYear ?? null,
    lastVerifiedOn: record.lastVerifiedOn,
    window,
    facts,
    withheld,
    journey,
    applyLink: officialApplyLink(record, options),
    links: linkFlags(record),
    notRead: record.notRead || [],
    oldSource,
    reviewed: record.reviewStatus === 'approved',
    fraudWarning: FRAUD_WARNING,
  };
}

/** True if a record covers a State or UT. National records cover all; State records only their listed States. */
export function coversState(record, state) {
  if (!state) return true;
  const c = record.coverage || {};
  return c.scope === 'national' || (c.states || []).includes(state);
}

const matchesStudent = (record, filters) => {
  const st = record.student;
  const wants = [['level', 'levels'], ['gender', 'genders'], ['institutionType', 'institutionTypes']];
  for (const [filterKey, field] of wants) {
    if (!filters[filterKey]) continue;
    const list = st?.[field] ?? [];
    // A record that does not state this dimension is kept (unclear), not hidden: hiding it could hide a scheme the student can use.
    if (list.length && !list.includes(filters[filterKey]) && !(field === 'genders' && list.includes('any'))) return false;
  }
  return true;
};

/** Records grouped by what may be said about their application route. Only `open` and `ongoing` are presented as accepting applications. */
export function listRecords(records, now, filters = {}, options = {}) {
  const groups = { open: [], ongoing: [], upcoming: [], institutionMediated: [], closed: [], notAnnounced: [], notAScheme: [], needsAttention: [] };
  for (const record of records) {
    if (filters.assetType && !record.assetTypes.includes(filters.assetType)) continue;
    if (filters.benefitForm && record.benefitForm !== filters.benefitForm) continue;
    if (!coversState(record, filters.state)) continue;
    if (!matchesStudent(record, filters)) continue;
    const view = evaluateRecord(record, now, options);
    const s = view.window.status;
    if (s === WINDOW_STATUS.OPEN) groups.open.push(view);
    else if (s === WINDOW_STATUS.ONGOING) groups.ongoing.push(view);
    else if (s === WINDOW_STATUS.UPCOMING) groups.upcoming.push(view);
    else if (s === WINDOW_STATUS.INSTITUTION_MEDIATED) groups.institutionMediated.push(view);
    else if (s === WINDOW_STATUS.CLOSED) groups.closed.push(view);
    else if (s === WINDOW_STATUS.NOT_ANNOUNCED) groups.notAnnounced.push(view);
    else if (s === WINDOW_STATUS.NOT_A_SCHEME) groups.notAScheme.push(view);
    else groups.needsAttention.push(view);
  }
  return groups;
}

// ---------------------------------------------------------------- side-by-side comparison

const NOT_CONFIRMED = 'Not confirmed by the official source that was read.';

/**
 * Side-by-side comparison of two to four records. Every cell is built only from facts that pass evaluateFact; a fact that is
 * missing, stale or unsourced shows "not confirmed" instead of a value, so a gap is never mistaken for "no condition". Each cell keeps
 * its source URL, locator and dates. Route status, year, source age and flagged links are shown per record.
 */
export function compareRecords(records, ids, rows, now, options = {}) {
  if (!Array.isArray(ids) || ids.length < 2 || ids.length > 4) throw new Error('Choose between 2 and 4 records to compare');
  if (new Set(ids).size !== ids.length) throw new Error('Each record can be compared only once');
  const chosen = ids.map((id) => {
    const record = records.find((r) => r.id === id);
    if (!record) throw new Error(`Unknown record: ${id}`);
    return record;
  });
  const views = chosen.map((r) => evaluateRecord(r, now, options));
  const table = rows.map((row) => ({
    key: row.key,
    label: row.label,
    cells: views.map((v) => {
      const f = row.fields.map((name) => v.facts.find((x) => x.field === name)).filter(Boolean);
      if (!f.length) return { id: v.id, confirmed: false, text: NOT_CONFIRMED };
      return {
        id: v.id,
        confirmed: true,
        text: f.map((x) => x.value).join(' '),
        sources: f.map((x) => ({ sourceUrl: x.sourceUrl, locator: x.locator, publishedOn: x.publishedOn, lastVerifiedOn: x.lastVerifiedOn })),
      };
    }),
  }));
  return {
    asOf: istDay(now),
    records: views.map((v) => ({
      id: v.id, name: v.name, state: v.coverage.states.join(', ') || (v.coverage.scope === 'national' ? 'National' : ''), asset: v.assetTypes.join(', '),
      benefitForm: v.benefitForm, routeStatus: v.window.status, routeReasons: v.window.reasons, financialYear: v.financialYear,
      oldSource: v.oldSource, flaggedLinks: v.links.filter((l) => l.flagged).map((l) => l.url), lastVerifiedOn: v.lastVerifiedOn,
    })),
    rows: table,
    notice: `Comparison only. It is not an eligibility decision or a guarantee of selection. ${FRAUD_WARNING}`,
  };
}

// ---------------------------------------------------------------- safe search

const SENSITIVE = [/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/, /\b[6-9]\d{9}\b/, /[^\s@]+@[^\s@]+\.[^\s@]+/, /\b(otp|password|passcode|pin|cvv)\b/i, /\b\d{9,18}\b/];

/**
 * Text search over names, assets and implementing bodies. The query is checked first: anything that looks like an Aadhaar number,
 * phone number, email, OTP/password word or account number is refused, so such text never reaches a log or a URL.
 */
export function searchRecords(records, query) {
  const q = String(query ?? '').trim();
  if (q.length > 80) throw new Error('Search text is too long');
  if (SENSITIVE.some((re) => re.test(q))) throw new Error('Search text must not contain identifiers or credentials');
  const needle = q.toLowerCase();
  if (!needle) return records.slice();
  return records.filter((r) => [r.name, r.implementingBody, ...r.assetTypes].some((v) => String(v).toLowerCase().includes(needle)));
}

// ---------------------------------------------------------------- change detection

const TRACKED = ['application', 'sourceUrl', 'financialYear', 'implementingBody', 'coverage', 'benefitForm'];

/** Compares two versions of a record and lists what changed, so a human reviewer sees it before anything is published. */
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

/** Plain-text lines. Every line carries its source and verification date; no line states a route as open unless verified. */
export function printableGuide(records, now, options = {}) {
  const lines = [`Student asset-benefit guide as of ${istDay(now)} (${TIMEZONE}). Confirm everything on the official page. ${FRAUD_WARNING}`];
  for (const record of records) {
    const v = evaluateRecord(record, now, options);
    const w = v.window;
    const label = w.status.replace(/_/g, ' ');
    lines.push(`- ${record.name} (${record.implementingBody}); application route: ${label}; source ${record.sourceUrl}; verified ${record.lastVerifiedOn}${v.reviewed ? '' : '; awaiting maintainer review'}${v.oldSource ? '; source is more than 2 years old' : ''}`);
    for (const f of v.facts) lines.push(`    ${f.field}: ${f.value} [${f.locator}; published ${f.publishedOn ?? f.publishedNote ?? 'date not shown on source'}; verified ${f.lastVerifiedOn}]`);
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
    for (const l of v.links.filter((x) => x.flagged)) lines.push(`    link flagged: ${l.url} (${l.result})`);
  }
  return lines;
}

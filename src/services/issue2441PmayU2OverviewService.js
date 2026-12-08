/**
 * PMAY-U 2.0 overview and four-pathway guide engine (#2441).
 *
 * A pure, dependency-free service over versioned records (see src/data/issue2441PmayU2OverviewData.js). It holds no scheme facts
 * itself. It decides what may be shown: a fact is shown as verified only with an https official-domain source, a quoted passage, a
 * clause/page locator and a valid last-verified date; an application window is shown as open only from a dated official notice, an
 * approved review, a fresh verification and a window that contains today. Everything else is shown as not announced, closed,
 * stale or unverified. The scheme period never makes a window "open" by itself.
 *
 * Dates are calendar days (YYYY-MM-DD) in India Standard Time. A closing day is valid until the end of that day. A publication date
 * may also be a month (YYYY-MM) when the source prints only the month. Nothing here sends or stores user data; the indicative
 * pathway finder accepts four coarse answers and never returns an eligibility decision.
 */

export const SCHEMA_VERSION = 1;
export const TIMEZONE = 'Asia/Kolkata';
const IST_OFFSET = '+05:30';
const DAY_MS = 24 * 60 * 60 * 1000;

/** A record or fact verified longer ago than this many days is stale and is never presented as current. */
export const MAX_VERIFICATION_AGE_DAYS = 90;

export const DEFAULT_OFFICIAL_DOMAINS = Object.freeze(['gov.in', 'nic.in']);

export const WINDOW_STATUS = Object.freeze({
  OPEN: 'open',
  UPCOMING: 'upcoming',
  CLOSED: 'closed',
  NOT_ANNOUNCED: 'not_announced',
  UNVERIFIED: 'unverified',
  STALE: 'stale',
  INVALID: 'invalid',
});

export const VERTICALS = Object.freeze(['BLC', 'AHP', 'ARH', 'ISS']);
export const INCOME_BANDS = Object.freeze(['up_to_3_lakh', 'above_3_up_to_6_lakh', 'above_6_up_to_9_lakh', 'above_9_lakh']);
export const GOALS = Object.freeze(['build_on_own_land', 'buy_house_in_project', 'rent', 'buy_or_build_with_home_loan']);
export const OWNS_PUCCA = Object.freeze(['yes', 'no', 'unsure']);

// ---------------------------------------------------------------- dates

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_RE = /^(\d{4})-(\d{2})$/;

/** Strict calendar day or null. */
export function parseDay(value) {
  if (typeof value !== 'string') return null;
  const m = DAY_RE.exec(value);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) return null;
  return value;
}

/** A publication date: a strict day, or a month (YYYY-MM) mapped to its first day. Returns { day, monthOnly } or null. */
export function parsePublished(value) {
  if (parseDay(value)) return { day: value, monthOnly: false };
  const m = typeof value === 'string' ? MONTH_RE.exec(value) : null;
  if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) return { day: `${value}-01`, monthOnly: true };
  return null;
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

const nonEmpty = (s) => typeof s === 'string' && s.trim().length > 0;

/**
 * Evaluates one field-level fact. `shown` is true only when the value, the quoted passage and the locator are present, the source is
 * official, the last-verified date is valid and not in the future, and it is not older than the limit. `publishedOn` may be null (the
 * source shows no date); that is allowed and reported as `publication_date_not_shown`, never guessed. A stale or unsourced fact is
 * withheld, never shown as current.
 */
export function evaluateFact(fact, now, options = {}) {
  const maxAge = options.maxVerificationAgeDays ?? MAX_VERIFICATION_AGE_DAYS;
  const today = istDay(now);
  const notes = [];
  if (!fact || !nonEmpty(fact.value)) return { shown: false, state: 'missing', notes: ['missing_value'] };
  const src = checkSourceUrl(fact.sourceUrl, options);
  if (!src.ok) return { shown: false, state: 'unverified', notes: [src.reason] };
  if (!nonEmpty(fact.quote)) return { shown: false, state: 'unverified', notes: ['missing_quote'] };
  if (!nonEmpty(fact.locator)) return { shown: false, state: 'unverified', notes: ['missing_locator'] };
  const verified = parseDay(fact.lastVerifiedOn);
  if (!verified) return { shown: false, state: 'unverified', notes: ['missing_or_invalid_last_verified_date'] };
  if (verified > today) return { shown: false, state: 'unverified', notes: ['verified_in_future'] };
  if (fact.publishedOn == null) {
    notes.push('publication_date_not_shown');
    if (!nonEmpty(fact.publicationBasis)) return { shown: false, state: 'unverified', notes: ['missing_publication_basis'] };
  } else {
    const published = parsePublished(fact.publishedOn);
    if (!published) return { shown: false, state: 'unverified', notes: ['invalid_published_date'] };
    if (published.monthOnly) notes.push('publication_month_only');
    if (published.day > today) return { shown: false, state: 'unverified', notes: ['published_in_future'] };
    if (verified < published.day) return { shown: false, state: 'unverified', notes: ['verified_before_published'] };
  }
  if (dayDiff(verified, today) > maxAge) return { shown: false, state: 'stale', notes: [...notes, 'verification_too_old'] };
  return { shown: true, state: 'verified', notes };
}

// ---------------------------------------------------------------- application window

/**
 * Decides how an application window may be shown on `now`. `open` needs: valid source, approved review, fresh verification,
 * an official notice link, both dates, and opensOn <= today <= closesOn. A record with no dates is `not_announced` (which is the
 * state of every record at the time of writing). A window whose closing day has passed is `closed` even if the record is stale.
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

  if (!(opens && closes)) {
    reasons.push(opens || closes ? 'incomplete_dates' : 'no_window_announced_in_sources_read');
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

/**
 * Scheme-period label for the scheme record. It says only that the scheme period has started and is not stated to have ended; it
 * never says applications are open. `periodEndNotStated` stays true because the guidelines paragraph gives a start and a length only.
 */
export function evaluateSchemePeriod(record, now) {
  const from = parseDay(record?.schemePeriod?.from);
  const today = istDay(now);
  if (!from) return { label: 'unverified', started: null, periodEndNotStated: true };
  return { label: from <= today ? 'scheme_period_started' : 'scheme_period_not_yet_started', started: from <= today, periodEndNotStated: true };
}

/** The full public view of one record: window state plus every fact with its provenance, withheld facts listed separately. */
export function evaluateRecord(record, now, options = {}) {
  const window = evaluateApplicationWindow(record, now, options);
  const facts = [];
  const withheld = [];
  for (const [field, fact] of Object.entries(record.facts || {})) {
    const ev = evaluateFact(fact, now, options);
    if (ev.shown) {
      facts.push({
        field,
        value: fact.value,
        quote: fact.quote,
        locator: fact.locator,
        sourceUrl: fact.sourceUrl,
        publishedOn: fact.publishedOn ?? null,
        publicationBasis: fact.publicationBasis ?? null,
        lastVerifiedOn: fact.lastVerifiedOn,
        notes: ev.notes,
      });
    } else withheld.push({ field, state: ev.state, notes: ev.notes });
  }
  return {
    id: record.id,
    name: record.name,
    kind: record.kind,
    vertical: record.vertical ?? null,
    incomeBands: record.incomeBands ?? null,
    benefitType: record.benefitType ?? null,
    window,
    facts,
    withheld,
    reviewed: record.reviewStatus === 'approved',
  };
}

/** The scheme overview: the scheme-wide record first, then the four verticals in fixed order. */
export function buildOverview(records, now, options = {}) {
  const scheme = records.find((r) => r.kind === 'scheme');
  const views = VERTICALS.map((v) => records.find((r) => r.vertical === v)).filter(Boolean).map((r) => evaluateRecord(r, now, options));
  return {
    asOf: istDay(now),
    timezone: TIMEZONE,
    scheme: scheme ? { ...evaluateRecord(scheme, now, options), period: evaluateSchemePeriod(scheme, now) } : null,
    verticals: views,
    missingVerticals: VERTICALS.filter((v) => !records.some((r) => r.vertical === v)),
  };
}

// ---------------------------------------------------------------- indicative, non-binding pathway finder

const SENSITIVE = [/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/, /\b[6-9]\d{9}\b/, /[^\s@]+@[^\s@]+\.[^\s@]+/, /\b(otp|password|passcode|pin)\b/i, /\b\d{9,18}\b/];
const ANSWER_KEYS = Object.freeze(['ownsPuccaHouse', 'incomeBand', 'goal']);

const BAND_RANK = { up_to_3_lakh: 'EWS', above_3_up_to_6_lakh: 'LIG', above_6_up_to_9_lakh: 'MIG' };
const GOAL_VERTICAL = {
  build_on_own_land: 'BLC',
  buy_house_in_project: 'AHP',
  rent: 'ARH',
  buy_or_build_with_home_loan: 'ISS',
};

/**
 * Indicative relevance of each vertical. Accepts ownsPuccaHouse, incomeBand and goal, nothing else, and rejects anything that looks
 * like an identifier. The result is never "eligible": it is `may_be_relevant`, `not_matching_stated_conditions` or `check_with_ulb`,
 * with the reason taken from the records' conditions. A family that owns a pucca house or is above the highest band matches nothing.
 * Answers stay in the caller's memory; nothing is stored or sent.
 */
export function indicativePathways(records, answers) {
  const extra = Object.keys(answers || {}).filter((k) => !ANSWER_KEYS.includes(k));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  const { ownsPuccaHouse, incomeBand, goal } = answers || {};
  if (!OWNS_PUCCA.includes(ownsPuccaHouse)) throw new Error('ownsPuccaHouse must be one of: ' + OWNS_PUCCA.join(', '));
  if (!INCOME_BANDS.includes(incomeBand)) throw new Error('incomeBand must be one of: ' + INCOME_BANDS.join(', '));
  if (!GOALS.includes(goal)) throw new Error('goal must be one of: ' + GOALS.join(', '));
  if ([ownsPuccaHouse, incomeBand, goal].some((v) => SENSITIVE.some((re) => re.test(v)))) throw new Error('Answers must not contain identifiers');

  const band = BAND_RANK[incomeBand] ?? null;
  const preferred = GOAL_VERTICAL[goal];
  const disclaimer = 'Indicative only. This is not an eligibility decision or an approval; the ULB, State committee and lender decide. Read the official guidelines.';
  return VERTICALS.map((v) => {
    const record = records.find((r) => r.vertical === v);
    const bands = record?.incomeBands ?? [];
    let relevance = 'may_be_relevant';
    let reason = 'Matches the stated goal and income band.';
    if (ownsPuccaHouse === 'yes') {
      relevance = 'not_matching_stated_conditions';
      reason = 'The scheme requires that the family owns no pucca house anywhere in India (guidelines para 1.3).';
    } else if (!band) {
      relevance = 'not_matching_stated_conditions';
      reason = 'The highest income band in the guidelines is MIG, up to Rs 9 lakh a year (para 3.3). States may redefine only the EWS limit.';
    } else if (!bands.includes(band)) {
      relevance = 'not_matching_stated_conditions';
      reason = `This vertical lists ${bands.join('/') || 'no'} households; the stated income band is ${band}.`;
    } else if (v !== preferred) {
      relevance = 'may_be_relevant';
      reason = 'Income band fits, but it is not the route that matches the stated goal.';
    } else if (ownsPuccaHouse === 'unsure') {
      relevance = 'check_with_ulb';
      reason = 'Whether a pucca house is owned decides everything; the ULB verifies this on the ground.';
    }
    return { vertical: v, id: record?.id ?? null, relevance, matchesGoal: v === preferred, reason, disclaimer };
  });
}

// ---------------------------------------------------------------- change detection

const TRACKED = ['application', 'sourceUrl', 'publishedOn', 'administeringBody', 'incomeBands', 'benefitType', 'schemePeriod'];

/**
 * Compares two versions of a record and lists what changed, so a human reviewer sees it before anything is published. Any change to
 * the application window, source, owner, income bands or the value or quote of a fact is reported; a higher version is required.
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
    for (const part of ['value', 'quote', 'locator']) {
      const a = before.facts?.[n]?.[part] ?? null;
      const b = after.facts?.[n]?.[part] ?? null;
      if (a !== b) changes.push({ field: `facts.${n}.${part}`, from: a, to: b });
    }
  }
  return { id: after.id, fromVersion: before.version, toVersion: after.version, changes, requiresHumanReview: changes.length > 0 };
}

// ---------------------------------------------------------------- printable overview

/** Plain-text lines. Every fact line carries its locator, source and dates; no line states a window as open unless verified. */
export function printableOverview(records, now, fraudWarning, options = {}) {
  const lines = [
    `PMAY-U 2.0 overview as of ${istDay(now)} (${TIMEZONE}). This is a guide, not an approval or an application.`,
    fraudWarning,
  ];
  const ordered = [...records].sort((a, b) => {
    const rank = (r) => (r.kind === 'scheme' ? -1 : VERTICALS.indexOf(r.vertical));
    return rank(a) - rank(b);
  });
  for (const record of ordered) {
    const v = evaluateRecord(record, now, options);
    const w = v.window;
    const win = w.status === WINDOW_STATUS.OPEN ? `OPEN until ${record.application.closesOn}` : `application window: ${w.status.replace('_', ' ')}`;
    lines.push(`- ${record.name} (${record.administeringBody}); ${win}${v.reviewed ? '' : '; awaiting maintainer review'}`);
    for (const f of v.facts) {
      lines.push(`    ${f.field}: ${f.value} [${f.locator}; ${f.sourceUrl}; published ${f.publishedOn ?? 'date not shown on source'}; verified ${f.lastVerifiedOn}]`);
    }
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  return lines;
}

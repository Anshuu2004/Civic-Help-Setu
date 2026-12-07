/**
 * PMAY-U 2.0 document checklist engine, one checklist per vertical (#2446).
 *
 * A pure, dependency-free service over versioned checklist records (see src/data/issue2446PmayU2DocumentsData.js). It holds no
 * scheme facts itself. It decides what may be shown: an item is shown as sourced only with an https official-domain source, a quoted
 * passage, a clause/page locator and a valid last-verified date; an item with no official source is shown as unverified, never as
 * required or optional; a stale item is withheld. An application window is shown as open only from a dated official notice, an
 * approved review, a fresh verification and a window that contains today.
 *
 * The self-check takes only item ids that the user ticks locally. It never accepts document numbers, names, bank or identity details,
 * never stores or sends anything, and never returns an eligibility or approval decision.
 *
 * Dates are calendar days (YYYY-MM-DD) in India Standard Time. A publication date may be a month (YYYY-MM) when the source prints
 * only the month.
 */

export const SCHEMA_VERSION = 1;
export const TIMEZONE = 'Asia/Kolkata';
const IST_OFFSET = '+05:30';
const DAY_MS = 24 * 60 * 60 * 1000;

/** An item or record verified longer ago than this many days is stale and is never presented as current. */
export const MAX_VERIFICATION_AGE_DAYS = 90;

export const DEFAULT_OFFICIAL_DOMAINS = Object.freeze(['gov.in', 'nic.in']);
export const VERTICALS = Object.freeze(['BLC', 'AHP', 'ARH', 'ISS']);
export const ITEM_KINDS = Object.freeze(['mandatory', 'conditional', 'local_specific', 'unverified']);
export const KIND_LABELS = Object.freeze({
  mandatory: 'Named by an official source for this vertical',
  conditional: 'Only in a stated situation, or worded as "may include"',
  local_specific: 'Set by your State, ULB, lender or agency; ask them',
  unverified: 'Not stated in the official sources read; confirm locally',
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

/** A publication date: a strict day, or a month (YYYY-MM) mapped to its first day. */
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

// ---------------------------------------------------------------- evidence

const nonEmpty = (s) => typeof s === 'string' && s.trim().length > 0;

/**
 * Evaluates the evidence behind one checklist item. `shown` is true only when the value, quote and locator are present, the source is
 * official, the last-verified date is valid and not in the future, and it is not older than the limit. A missing publication date is
 * allowed only with an explained basis and is never guessed. Stale or unsourced evidence is withheld, never shown as current.
 */
export function evaluateEvidence(evidence, now, options = {}) {
  const maxAge = options.maxVerificationAgeDays ?? MAX_VERIFICATION_AGE_DAYS;
  const today = istDay(now);
  const notes = [];
  if (!evidence || !nonEmpty(evidence.value)) return { shown: false, state: 'missing', notes: ['missing_value'] };
  const src = checkSourceUrl(evidence.sourceUrl, options);
  if (!src.ok) return { shown: false, state: 'unverified', notes: [src.reason] };
  if (!nonEmpty(evidence.quote)) return { shown: false, state: 'unverified', notes: ['missing_quote'] };
  if (!nonEmpty(evidence.locator)) return { shown: false, state: 'unverified', notes: ['missing_locator'] };
  const verified = parseDay(evidence.lastVerifiedOn);
  if (!verified) return { shown: false, state: 'unverified', notes: ['missing_or_invalid_last_verified_date'] };
  if (verified > today) return { shown: false, state: 'unverified', notes: ['verified_in_future'] };
  if (evidence.publishedOn == null) {
    notes.push('publication_date_not_shown');
    if (!nonEmpty(evidence.publicationBasis)) return { shown: false, state: 'unverified', notes: ['missing_publication_basis'] };
  } else {
    const published = parsePublished(evidence.publishedOn);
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
 * Decides how an application window may be shown on `now`. `open` needs: valid source, approved review, fresh verification, an
 * official notice link, both dates, and opensOn <= today <= closesOn. A record with no dates is `not_announced`, which is the state of
 * every checklist at the time of writing. A window whose closing day has passed is `closed` even if the record is stale.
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

// ---------------------------------------------------------------- checklist

const findRecord = (records, vertical) => {
  if (!VERTICALS.includes(vertical)) throw new Error('vertical must be one of: ' + VERTICALS.join(', '));
  const record = records.find((r) => r.vertical === vertical);
  if (!record) throw new Error(`No checklist for ${vertical}`);
  return record;
};

/**
 * The public checklist for one vertical, grouped by what may be said about each item. An item of kind `unverified` is listed as
 * unverified. Any other item whose evidence fails the checks is `withheld` with the reason (for example stale), not shown as
 * required. The window state is included so no checklist implies applications are open.
 */
export function buildChecklist(records, vertical, now, options = {}) {
  const record = findRecord(records, vertical);
  const groups = { mandatory: [], conditional: [], local_specific: [], unverified: [] };
  const withheld = [];
  for (const it of record.items) {
    if (!ITEM_KINDS.includes(it.kind)) {
      withheld.push({ id: it.id, state: 'invalid_kind', notes: ['unknown_kind'] });
      continue;
    }
    if (it.kind === 'unverified') {
      groups.unverified.push({ id: it.id, label: it.label, kind: it.kind, sensitive: Boolean(it.sensitive), note: it.note || '', evidence: null });
      continue;
    }
    const e = evaluateEvidence(it.evidence, now, options);
    if (!e.shown) {
      withheld.push({ id: it.id, state: e.state, notes: e.notes });
      continue;
    }
    groups[it.kind].push({
      id: it.id,
      label: it.label,
      kind: it.kind,
      sensitive: Boolean(it.sensitive),
      note: it.note || '',
      evidence: {
        value: it.evidence.value,
        quote: it.evidence.quote,
        locator: it.evidence.locator,
        sourceUrl: it.evidence.sourceUrl,
        publishedOn: it.evidence.publishedOn ?? null,
        publicationBasis: it.evidence.publicationBasis ?? null,
        lastVerifiedOn: it.evidence.lastVerifiedOn,
        notes: e.notes,
      },
    });
  }
  return {
    id: record.id,
    vertical,
    name: record.name,
    asOf: istDay(now),
    timezone: TIMEZONE,
    window: evaluateApplicationWindow(record, now, options),
    reviewed: record.reviewStatus === 'approved',
    ...groups,
    withheld,
  };
}

/** Item ids of one checklist, in order. */
export const itemIds = (records, vertical) => findRecord(records, vertical).items.map((i) => i.id);

const SENSITIVE = [/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/, /\b[6-9]\d{9}\b/, /[^\s@]+@[^\s@]+\.[^\s@]+/, /\b(otp|password|passcode|pin)\b/i, /\b\d{9,18}\b/];

/**
 * Local readiness self-check. `haveIds` is the list of checklist item ids the user ticked as "I have this". Only known ids are
 * accepted; anything that looks like a document or identity number is rejected, so details can never pass through this function.
 * The result lists listed items still missing, conditional items to think about, local items to ask about and unverified items. It
 * never says eligible, approved or ready to be sanctioned.
 */
export function selfCheck(records, vertical, haveIds, now, options = {}) {
  if (!Array.isArray(haveIds)) throw new Error('haveIds must be an array of checklist item ids');
  const known = new Set(itemIds(records, vertical));
  for (const id of haveIds) {
    if (typeof id !== 'string' || SENSITIVE.some((re) => re.test(id))) throw new Error('Only checklist item ids are accepted, not document or identity details');
    if (!known.has(id)) throw new Error(`Unknown checklist item: ${id.slice(0, 40)}`);
  }
  const have = new Set(haveIds);
  const list = buildChecklist(records, vertical, now, options);
  const missing = (group) => group.filter((i) => !have.has(i.id)).map((i) => i.id);
  const mandatoryMissing = missing(list.mandatory);
  return {
    vertical,
    asOf: list.asOf,
    windowStatus: list.window.status,
    mandatoryTotal: list.mandatory.length,
    mandatoryHave: list.mandatory.length - mandatoryMissing.length,
    mandatoryMissing,
    conditionalToConsider: missing(list.conditional),
    askLocally: missing(list.local_specific),
    unverifiedToConfirm: list.unverified.map((i) => i.id),
    withheld: list.withheld.map((w) => w.id),
    summary: mandatoryMissing.length
      ? 'Some items named by the official sources are not yet marked as ready.'
      : 'All items named by the official sources are marked as ready. Confirm the conditional, local and unverified items with your ULB or lender.',
    disclaimer: 'This is a personal reminder list, not an eligibility check or an approval. Eligibility is decided by the ULB, State committee or lender.',
  };
}

// ---------------------------------------------------------------- change detection

const TRACKED = ['application', 'sourceUrl', 'publishedOn', 'administeringBody'];

/**
 * Compares two versions of a checklist record and lists what changed, so a human reviewer sees it before anything is published. Any
 * change to the window, source, owner, an item's kind or label, or an item's evidence value, quote or locator is reported; a higher
 * version is required.
 */
export function diffRecords(before, after) {
  if (before.id !== after.id) throw new Error('Records must have the same id');
  if (!(after.version > before.version)) throw new Error('The new record must have a higher version');
  const changes = [];
  for (const key of TRACKED) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) changes.push({ field: key, from: before[key] ?? null, to: after[key] ?? null });
  }
  const byId = (r) => new Map((r.items || []).map((i) => [i.id, i]));
  const a = byId(before);
  const b = byId(after);
  for (const id of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(id);
    const y = b.get(id);
    if (!x) changes.push({ field: `items.${id}`, from: null, to: 'added' });
    else if (!y) changes.push({ field: `items.${id}`, from: 'present', to: 'removed' });
    else {
      for (const part of ['label', 'kind']) if (x[part] !== y[part]) changes.push({ field: `items.${id}.${part}`, from: x[part], to: y[part] });
      for (const part of ['value', 'quote', 'locator']) {
        const p = x.evidence?.[part] ?? null;
        const q = y.evidence?.[part] ?? null;
        if (p !== q) changes.push({ field: `items.${id}.evidence.${part}`, from: p, to: q });
      }
    }
  }
  return { id: after.id, fromVersion: before.version, toVersion: after.version, changes, requiresHumanReview: changes.length > 0 };
}

// ---------------------------------------------------------------- printable checklist

const GROUP_TITLES = {
  mandatory: 'Named by an official source for this vertical',
  conditional: 'Only in a stated situation, or "may include"',
  local_specific: 'Set locally: ask your State, ULB, lender or agency',
  unverified: 'Not stated in the sources read: confirm locally',
};

/** Plain-text, print-friendly lines. Every sourced line carries its locator, source and dates; no line states a window as open unless verified. */
export function printableChecklist(records, vertical, now, fraudWarning, options = {}) {
  const c = buildChecklist(records, vertical, now, options);
  const win = c.window.status === WINDOW_STATUS.OPEN ? `OPEN until ${findRecord(records, vertical).application.closesOn}` : `application window: ${c.window.status.replace('_', ' ')}`;
  const lines = [`${c.name}`, `As of ${c.asOf} (${TIMEZONE}); ${win}${c.reviewed ? '' : '; awaiting maintainer review'}.`, fraudWarning, 'Keep the originals. Do not send photos of documents to anyone who is not an official office or your lender.'];
  for (const kind of ITEM_KINDS) {
    if (!c[kind].length) continue;
    lines.push('', `${GROUP_TITLES[kind]}:`);
    for (const i of c[kind]) {
      lines.push(`[ ] ${i.label}${i.sensitive ? ' (carries identity or bank details: show only to official offices or your lender)' : ''}`);
      if (i.evidence) lines.push(`      ${i.evidence.locator}; ${i.evidence.sourceUrl}; published ${i.evidence.publishedOn ?? 'date not shown on source'}; verified ${i.evidence.lastVerifiedOn}`);
      if (i.note) lines.push(`      Note: ${i.note}`);
    }
  }
  for (const w of c.withheld) lines.push(`    ${w.id}: withheld (${w.state})`);
  return lines;
}

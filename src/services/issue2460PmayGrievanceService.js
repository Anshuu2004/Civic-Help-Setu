/**
 * PMAY-Urban application appeal and grievance escalation directory engine (#2460).
 *
 * A pure, dependency-free service over versioned records (see src/data/issue2460PmayGrievanceData.js). It holds no facts itself.
 * A fact is shown as verified only with an https official-domain source, a clause or question locator, a short verbatim quote and a
 * fresh last-verified date. A timeline (for example 21 days to redress, 30 days to appeal) is shown only when the fact that carries it
 * is verified; otherwise it is withheld. Offices, contacts and appellate officers that no source named stay listed as unverified gaps.
 * The order of levels is not official for PMAY, and the engine labels it as a suggestion.
 *
 * Dates are calendar days (YYYY-MM-DD) in India Standard Time. Nothing here sends or stores user data; the indicative flow accepts
 * a stage and an optional elapsed-days count, and never returns a decision about an application or grievance.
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

export const LEVEL_STATUS = Object.freeze({
  VERIFIED: 'verified',
  PARTLY_VERIFIED: 'partly_verified',
  UNVERIFIED: 'unverified',
  STALE: 'stale',
  LEGACY: 'legacy',
});

export const STAGES = Object.freeze([
  'application_pending',
  'application_rejected',
  'grievance_lodged_no_reply',
  'grievance_closed_not_satisfied',
  'appeal_filed',
]);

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

// ---------------------------------------------------------------- records

/** How a level may be described: verified only when every fact passes, partly when some do, stale or unverified otherwise. */
export function evaluateRecord(record, now, options = {}) {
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
  const src = checkSourceUrl(record.sourceUrl, options);
  let status;
  if (record.status === 'legacy_document') status = LEVEL_STATUS.LEGACY;
  else if (!src.ok || !record.implementingBody || !facts.length) status = withheld.some((w) => w.state === 'stale') ? LEVEL_STATUS.STALE : LEVEL_STATUS.UNVERIFIED;
  else if (withheld.length) status = withheld.some((w) => w.state === 'stale') ? LEVEL_STATUS.STALE : LEVEL_STATUS.PARTLY_VERIFIED;
  else status = LEVEL_STATUS.VERIFIED;
  const gaps = (record.gaps || []).map((g) => ({ topic: g.topic, status: 'unverified', note: g.note, checkedOn: g.checkedOn }));
  const timelines = evaluateTimelines(record, facts);
  return {
    id: record.id, name: record.name, level: record.level ?? null, kind: record.kind ?? null, status,
    legacy: record.status === 'legacy_document', facts, withheld, gaps, timelines, reviewed: record.reviewStatus === 'approved',
  };
}

/**
 * A timeline is returned with its day count only when the fact named by `factKey` is verified. Otherwise it is listed as withheld.
 * Only timelines marked `basis: 'official'` in the record can appear; the engine never computes or assumes a deadline.
 */
function evaluateTimelines(record, shownFacts) {
  const out = {};
  for (const [key, t] of Object.entries(record.timelines || {})) {
    const carrier = shownFacts.find((f) => f.field === t.factKey);
    if (t.basis === 'official' && Number.isInteger(t.days) && t.days > 0 && carrier) {
      out[key] = { shown: true, days: t.days, sourceUrl: carrier.sourceUrl, locator: carrier.locator, lastVerifiedOn: carrier.lastVerifiedOn };
    } else out[key] = { shown: false, days: null, reason: 'carrier_fact_not_verified' };
  }
  return out;
}

/** All records as public views, legacy kept apart so it never appears among current levels. */
export function listLevels(records, now, options = {}) {
  const groups = { current: [], legacy: [], needsAttention: [] };
  for (const record of records) {
    const v = evaluateRecord(record, now, options);
    if (v.status === LEVEL_STATUS.LEGACY) groups.legacy.push(v);
    else if (v.status === LEVEL_STATUS.VERIFIED || v.status === LEVEL_STATUS.PARTLY_VERIFIED) groups.current.push(v);
    else groups.needsAttention.push(v);
  }
  groups.current.sort((a, b) => (a.level ?? 99) - (b.level ?? 99));
  return groups;
}

/** The suggested order of levels, each with its verification state. `official` is always false for the order itself. */
export function escalationPath(records, order, now, options = {}) {
  const byId = new Map(records.map((r) => [r.id, r]));
  const steps = order.levels.map((id, i) => {
    const record = byId.get(id);
    if (!record) return { step: i + 1, id, status: LEVEL_STATUS.UNVERIFIED, missing: true };
    const v = evaluateRecord(record, now, options);
    return { step: i + 1, id, name: v.name, status: v.status, facts: v.facts, gaps: v.gaps, timelines: v.timelines };
  });
  return { official: false, orderBasis: order.basis, note: order.note, steps };
}

// ---------------------------------------------------------------- indicative, non-binding flow

const SENSITIVE = [/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/, /\b[6-9]\d{9}\b/, /[^\s@]+@[^\s@]+\.[^\s@]+/, /\b(otp|password|passcode|pin)\b/i, /\b\d{9,18}\b/];
const ANSWER_KEYS = Object.freeze(['stage', 'daysSince']);

const STAGE_LEVELS = {
  application_pending: ['pmay-u2-ulb-implementing-agency', 'pmay-u2-state-mission', 'pmay-u2-portal-grievance'],
  application_rejected: ['pmay-u2-ulb-implementing-agency', 'pmay-u2-state-mission', 'pmay-u2-portal-grievance'],
  grievance_lodged_no_reply: ['cpgrams-grievance', 'cpgrams-appeal'],
  grievance_closed_not_satisfied: ['cpgrams-appeal', 'cpgrams-grievance'],
  appeal_filed: ['cpgrams-appeal'],
};

/**
 * Indicative guidance only. Accepts `stage` and an optional `daysSince` (whole days since the application, grievance or closure; 0-3650).
 * It returns the relevant levels with their provenance and, where an official timeline is verified, whether that many days have passed.
 * When the official window has passed, or when no official timeline exists, it says so and does not guess what happens next.
 */
export function escalationGuidance(records, answers, now, options = {}) {
  const extra = Object.keys(answers || {}).filter((k) => !ANSWER_KEYS.includes(k));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  const { stage, daysSince } = answers || {};
  if (!STAGES.includes(stage)) throw new Error('stage must be one of: ' + STAGES.join(', '));
  if (SENSITIVE.some((re) => re.test(stage))) throw new Error('Answers must not contain identifiers');
  if (daysSince !== undefined && (!Number.isInteger(daysSince) || daysSince < 0 || daysSince > 3650)) throw new Error('daysSince must be a whole number from 0 to 3650');

  const byId = new Map(records.map((r) => [r.id, r]));
  const levels = STAGE_LEVELS[stage].filter((id) => byId.has(id)).map((id) => evaluateRecord(byId.get(id), now, options));
  const notes = [];
  const timelineOf = (recordId, key) => levels.find((l) => l.id === recordId)?.timelines[key];

  if (stage === 'grievance_lodged_no_reply') {
    const t = timelineOf('cpgrams-grievance', 'redressalDays');
    if (daysSince === undefined) notes.push('Tell us how many days ago you lodged it to compare with the official limit.');
    else if (t?.shown) {
      notes.push(daysSince > t.days
        ? `More than the official ${t.days} days have passed. The CPGRAMS FAQ says you may take it up with the Director of Public Grievances of the Ministry concerned.`
        : `The official limit is ${t.days} days (an interim reply with reasons is required if it takes longer). ${t.days - daysSince} day(s) remain.`);
    } else notes.push('The official 21-day limit could not be verified, so no deadline is shown.');
  }
  if (stage === 'grievance_closed_not_satisfied') {
    const t = timelineOf('cpgrams-appeal', 'appealFilingDays');
    if (daysSince === undefined) notes.push('Tell us how many days ago it was closed to compare with the official appeal window.');
    else if (t?.shown) {
      notes.push(daysSince > t.days
        ? `More than the official ${t.days} days have passed. The sources read do not say whether a late appeal is accepted (unverified). The CPGRAMS FAQ says a closed grievance cannot be reopened and a fresh grievance referring to it is lodged.`
        : `The appeal must be filed within ${t.days} days (stated in the CPGRAMS FAQ); ${t.days - daysSince} day(s) remain.`);
    } else notes.push('The official 30-day appeal window could not be verified, so no deadline is shown.');
  }
  if (stage === 'application_pending' || stage === 'application_rejected') {
    notes.push('No official time limit for a ULB to answer an application query was found; none is shown.');
  }
  return {
    stage,
    levels: levels.map((l) => ({ id: l.id, name: l.name, status: l.status, facts: l.facts, gaps: l.gaps, timelines: l.timelines })),
    notes,
    decision: 'none',
    disclaimer: 'Indicative only. This is not advice on the merits of your case and cannot promise any outcome; the office or authority decides.',
  };
}

// ---------------------------------------------------------------- change detection

const TRACKED = ['sourceUrl', 'schemeYears', 'implementingBody', 'status', 'timelines', 'level'];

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

/** Lists structural problems (duplicate ids, unverifiable facts, timelines whose carrier fact is missing). Empty means clean. */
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
    for (const [key, t] of Object.entries(r.timelines || {})) {
      if (!r.facts?.[t.factKey]) problems.push({ id: r.id, field: key, problem: 'timeline_without_carrier_fact' });
      if (t.basis !== 'official') problems.push({ id: r.id, field: key, problem: 'timeline_not_official' });
    }
  }
  return problems;
}

// ---------------------------------------------------------------- printable checklist

/** Plain-text lines. Every fact carries source, locator and dates; gaps are unverified; the order is labelled a suggestion. */
export function printableGuide(records, order, now, { safetyNotes = [], referenceChecklist = [] } = {}, options = {}) {
  const lines = [`PMAY-Urban appeal and grievance guide as of ${istDay(now)} (${TIMEZONE}). Confirm everything on the official pages.`];
  for (const n of safetyNotes) lines.push(`Safety: ${n}`);
  lines.push(`Order (${order.basis.replace(/_/g, ' ')}): ${order.note}`);
  const byId = new Map(records.map((r) => [r.id, r]));
  for (const id of order.levels) {
    const record = byId.get(id);
    if (!record) continue;
    const v = evaluateRecord(record, now, options);
    lines.push(`- ${v.name} [${v.status.replace('_', ' ')}]; source ${record.sourceUrl}; verified ${record.lastVerifiedOn}${v.reviewed ? '' : '; awaiting maintainer review'}`);
    for (const f of v.facts) lines.push(`    ${f.field}: ${f.value} [${f.locator}; published ${f.publishedOn ?? f.publishedBasis ?? 'date not printed'}; verified ${f.lastVerifiedOn}]`);
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
    for (const g of v.gaps) lines.push(`    UNVERIFIED - ${g.topic}: ${g.note}`);
  }
  for (const record of records.filter((r) => r.status === 'legacy_document')) lines.push(`- ${record.name}: LEGACY document, not current`);
  if (referenceChecklist.length) {
    lines.push('Before escalating, note down (in your own notes):');
    for (const c of referenceChecklist) lines.push(`  * ${c}`);
  }
  return lines;
}

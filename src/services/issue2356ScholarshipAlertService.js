/**
 * Verified scholarship opportunity alerts with consent, expiry and anti-fraud controls (#2356).
 *
 * A pure, dependency-free service. It holds no scheme facts: every alert is data supplied by an editor, and the service only
 * decides whether that data may be shown as current. An alert is shown as current only when it has an https source URL, a
 * publication date, a last-verified date that is recent enough, a stated expiry that has not passed, an approved review, and no
 * high-risk fraud flag. Everything else is withheld or shown as expired/stale with the reason.
 *
 * Dates are calendar days (YYYY-MM-DD) in India Standard Time (Asia/Kolkata, UTC+05:30). An expiry day is valid until the end of
 * that day (23:59:59.999 IST), so the alert is still current on its expiry day and expired from the next day.
 *
 * Consent is explicit, revocable and local: it is a plain object the caller keeps on the device. Nothing here sends data anywhere,
 * and free text that looks like a sensitive identifier (Aadhaar, phone, e-mail, OTP, account number, password) is rejected.
 */

export const ALERT_SCHEMA_VERSION = 1;
export const TIMEZONE = 'Asia/Kolkata';
const IST_OFFSET = '+05:30';
const DAY_MS = 24 * 60 * 60 * 1000;

/** An alert whose last verification is older than this many days is stale, never current. */
export const MAX_VERIFICATION_AGE_DAYS = 30;
/** Days at or under which a still-valid alert is marked closing soon. */
export const CLOSING_SOON_DAYS = 7;

export const OPPORTUNITY_KINDS = Object.freeze([
  'scholarship',
  'fellowship',
  'internship',
  'apprenticeship',
  'coaching',
  'skill-training',
  'fee-concession',
  'stipend',
]);

export const ALERT_STATUS = Object.freeze({
  CURRENT: 'current',
  CLOSING_SOON: 'closing_soon',
  EXPIRED: 'expired',
  STALE: 'stale',
  UNVERIFIED: 'unverified',
  INVALID: 'invalid',
  BLOCKED: 'blocked',
});

export const DEFAULT_OFFICIAL_DOMAINS = Object.freeze(['gov.in', 'nic.in', 'ac.in', 'edu.in']);

/** Fields an editorial change may set. Anything else is refused. */
export const EDITABLE_FIELDS = Object.freeze([
  'title',
  'summary',
  'kind',
  'programmeOwner',
  'sourceUrl',
  'academicYear',
  'publishedOn',
  'lastVerifiedOn',
  'expiresOn',
  'eligibilityNote',
  'applyUrl',
]);
const NOTIFY_FIELDS = Object.freeze(['expiresOn', 'eligibilityNote']);
const CONSENT_TOPICS = Object.freeze(['scholarship', 'fellowship', 'internship', 'apprenticeship', 'coaching', 'skill-training', 'fee-concession', 'stipend']);

// ---------------------------------------------------------------- dates

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Parses a strict calendar day. Returns null for anything that is not a real date. */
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
const endOfDay = (day) => new Date(`${day}T23:59:59.999${IST_OFFSET}`).getTime();

/** The calendar day in India for a moment in time. */
export function istDay(now) {
  const t = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (Number.isNaN(t)) throw new TypeError('A valid date is required');
  return new Date(t + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

const dayDiff = (fromDay, toDay) => Math.round((startOfDay(toDay) - startOfDay(fromDay)) / DAY_MS);

// ---------------------------------------------------------------- sensitive data

const SENSITIVE_PATTERNS = Object.freeze([
  { code: 'aadhaar_like', re: /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/ },
  { code: 'phone_like', re: /(?:\+?91[\s-]?)?\b[6-9]\d{9}\b/ },
  { code: 'email', re: /[^\s@]+@[^\s@]+\.[^\s@]+/ },
  { code: 'otp_or_password', re: /\b(otp|password|passcode|pin)\b\s*[:=]?\s*\S+/i },
  { code: 'account_number_like', re: /\b\d{9,18}\b/ },
  { code: 'ifsc_like', re: /\b[A-Z]{4}0[A-Z0-9]{6}\b/ },
]);

/** Returns the codes of sensitive-identifier patterns found in a piece of text. */
export function findSensitiveIdentifiers(text) {
  if (typeof text !== 'string') return [];
  return SENSITIVE_PATTERNS.filter((p) => p.re.test(text)).map((p) => p.code);
}

// ---------------------------------------------------------------- consent

/** A fresh consent state: nothing is stored and no alerts may be queued for this person. */
export function createConsentState() {
  return { schemaVersion: ALERT_SCHEMA_VERSION, optedIn: false, grantedAt: null, revokedAt: null, topics: [], profiles: [] };
}

export function hasConsent(state) {
  return Boolean(state && state.optedIn === true && state.grantedAt);
}

/**
 * Explicit opt-in. `explicit` must be exactly true: no default, no inferred consent. Topics must come from the known list.
 */
export function grantConsent(state, { explicit, topics = [], now }) {
  if (explicit !== true) throw new Error('Consent must be explicit');
  const clean = [...new Set(topics)];
  const unknown = clean.filter((t) => !CONSENT_TOPICS.includes(t));
  if (unknown.length) throw new Error(`Unknown topics: ${unknown.join(', ')}`);
  if (!clean.length) throw new Error('Choose at least one topic');
  return { ...(state || createConsentState()), optedIn: true, grantedAt: new Date(now).toISOString(), revokedAt: null, topics: clean };
}

/** Revoking removes the topics and every saved student profile. It cannot be partial. */
export function revokeConsent(state, { now }) {
  return { ...(state || createConsentState()), optedIn: false, revokedAt: new Date(now).toISOString(), topics: [], profiles: [] };
}

const PROFILE_KEYS = Object.freeze(['label', 'studyLevel', 'stateOrUt', 'language']);
const norm = (s) => String(s).trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Adds a separate local student profile (for example one per child). Only a nickname-style label and coarse, non-identifying
 * preferences are kept. Labels that match an existing profile after trimming and case-folding are refused as duplicates.
 */
export function addStudentProfile(state, profile) {
  if (!hasConsent(state)) throw new Error('Consent is required before saving a profile');
  const extra = Object.keys(profile).filter((k) => !PROFILE_KEYS.includes(k));
  if (extra.length) throw new Error(`Fields not allowed: ${extra.join(', ')}`);
  if (!profile.label || !String(profile.label).trim()) throw new Error('A profile label is required');
  for (const key of PROFILE_KEYS) {
    const found = findSensitiveIdentifiers(profile[key]);
    if (found.length) throw new Error(`Profile field ${key} looks like a sensitive identifier (${found.join(', ')})`);
  }
  if (state.profiles.some((p) => norm(p.label) === norm(profile.label))) throw new Error('A profile with this label already exists');
  const id = `profile-${state.profiles.length + 1}`;
  return { ...state, profiles: [...state.profiles, { id, ...profile, label: String(profile.label).trim() }] };
}

// ---------------------------------------------------------------- alert evaluation

const isHttps = (url) => {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
};

const hostOf = (url) => {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
};

/**
 * Deterministic anti-scam rules. Each flag has a code, a severity (high or medium) and a plain reason. Rules only look at the
 * alert text and links; they do not claim an alert is genuine, and an alert with no flags is not thereby verified.
 */
export function assessFraudRisk(alert, { officialDomains = DEFAULT_OFFICIAL_DOMAINS } = {}) {
  const flags = [];
  const text = [alert.title, alert.summary, alert.eligibilityNote].filter(Boolean).join(' \n ');
  const add = (code, severity, reason) => flags.push({ code, severity, reason });

  if (/\b(registration|application|processing|admission|advance|release|handling)\s+(fee|charge|payment)\b|\bpay\b[^.]{0,40}\b(fee|rs\.?|inr|rupees|₹)|\bsend\s+(money|rs\.?|₹)|\bdeposit\b/i.test(text)) {
    add('fee_demanded', 'high', 'Asks for a fee or payment; official scholarship applications do not ask students to pay to receive an award.');
  }
  if (/\b(otp|aadhaar|aadhar|password|pin number|cvv|bank account|account number|card number)\b/i.test(text)) {
    add('sensitive_info_request', 'high', 'Mentions collecting an OTP, password, Aadhaar or bank details.');
  }
  if (/\b(guaranteed|100\s*%\s*(selection|approval|success)|assured (award|selection|scholarship)|no (eligibility|criteria) (needed|required)|everyone (gets|qualifies))\b/i.test(text)) {
    add('guaranteed_award', 'high', 'Promises a guaranteed award or removes eligibility conditions.');
  }
  if (/\b(lakh|lakhs|crore|\d{2,}\s*,?\d{3,})\b[^.]{0,40}\b(free|instantly|within \d+ (hours|days)|immediately)\b|\bwin\b[^.]{0,30}\b(cash|laptop|prize)\b/i.test(text)) {
    add('too_good_to_be_true', 'medium', 'Offers a large amount or prize with unusually easy terms.');
  }
  if (/\b(last chance|hurry|only today|expires in \d+ (hours|minutes)|act now|limited seats?)\b/i.test(text)) {
    add('urgency_pressure', 'medium', 'Uses pressure wording to rush the student.');
  }
  if (/\b(whatsapp|telegram|upi|google ?pay|phonepe|paytm)\b/i.test(text)) {
    add('informal_channel', 'medium', 'Directs the student to a chat app or a personal payment channel.');
  }

  const links = [alert.sourceUrl, alert.applyUrl].filter(Boolean);
  for (const link of links) {
    const host = hostOf(link);
    if (!host) {
      add('invalid_link', 'high', `Link is not a valid URL: ${link}`);
      continue;
    }
    if (!isHttps(link)) add('insecure_link', 'medium', `Link is not https: ${link}`);
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || /^(bit\.ly|tinyurl\.com|t\.co|goo\.gl|rb\.gy|cutt\.ly|is\.gd)$/.test(host)) {
      add('shortened_or_ip_link', 'high', `Link hides its destination: ${host}`);
      continue;
    }
    const official = officialDomains.some((d) => host === d || host.endsWith(`.${d}`));
    if (!official) add('non_official_domain', 'high', `Link host ${host} is not on the official domain list.`);
  }

  const level = flags.some((f) => f.severity === 'high') ? 'high' : flags.length ? 'medium' : 'none';
  return { level, flags };
}

/**
 * Decides how one alert may be shown on `now`. Order matters: a missing or malformed source is invalid, an alert that has not been
 * reviewed is unverified, high fraud risk blocks, then expiry, staleness and closing-soon are applied. `current` and
 * `closing_soon` are the only statuses that may be presented as current.
 */
export function evaluateAlert(alert, now, options = {}) {
  const maxAge = options.maxVerificationAgeDays ?? MAX_VERIFICATION_AGE_DAYS;
  const closingSoonDays = options.closingSoonDays ?? CLOSING_SOON_DAYS;
  const today = istDay(now);
  const reasons = [];
  const result = (status) => ({ id: alert.id, status, reasons, showAsCurrent: status === ALERT_STATUS.CURRENT || status === ALERT_STATUS.CLOSING_SOON, daysToExpiry: null, fraud: null });

  if (!alert.sourceUrl) reasons.push('missing_source');
  else if (!isHttps(alert.sourceUrl)) reasons.push('source_not_https');
  const published = parseDay(alert.publishedOn);
  const verified = parseDay(alert.lastVerifiedOn);
  const expires = alert.expiresOn == null ? null : parseDay(alert.expiresOn);
  if (!published) reasons.push('missing_or_invalid_published_date');
  if (!verified) reasons.push('missing_or_invalid_last_verified_date');
  if (alert.expiresOn == null) reasons.push('missing_expiry');
  else if (!expires) reasons.push('invalid_expiry_date');
  if (!alert.programmeOwner) reasons.push('missing_programme_owner');
  if (!alert.academicYear) reasons.push('missing_academic_year');
  if (published && published > today) reasons.push('published_in_future');
  if (verified && verified > today) reasons.push('verified_in_future');
  if (published && verified && verified < published) reasons.push('verified_before_published');
  if (published && expires && expires < published) reasons.push('expiry_before_published');
  if (reasons.length) return result(ALERT_STATUS.INVALID);

  const fraud = assessFraudRisk(alert, options);
  const out = (status) => ({ ...result(status), daysToExpiry: dayDiff(today, expires), fraud });
  if (fraud.level === 'high') {
    reasons.push(...fraud.flags.filter((f) => f.severity === 'high').map((f) => f.code));
    return out(ALERT_STATUS.BLOCKED);
  }
  if (alert.reviewStatus !== 'approved') {
    reasons.push('not_reviewed');
    return out(ALERT_STATUS.UNVERIFIED);
  }
  if (expires < today) {
    reasons.push('expired');
    return out(ALERT_STATUS.EXPIRED);
  }
  if (dayDiff(verified, today) > maxAge) {
    reasons.push('verification_too_old');
    return out(ALERT_STATUS.STALE);
  }
  const left = dayDiff(today, expires);
  if (left <= closingSoonDays) {
    reasons.push('closing_soon');
    return out(ALERT_STATUS.CLOSING_SOON);
  }
  return out(ALERT_STATUS.CURRENT);
}

/** Moment (ms since epoch) at which an alert's expiry day ends in India. Null if the expiry is missing or malformed. */
export function expiryInstant(alert) {
  const day = parseDay(alert.expiresOn);
  return day ? endOfDay(day) : null;
}

/**
 * Splits the store's alerts into what may be shown as current, what is past or needs attention, and what is withheld, each with
 * reasons. A student never sees a stale, expired, unverified, blocked or invalid alert in `current`.
 */
export function listAlerts(store, now, filters = {}, options = {}) {
  const out = { current: [], history: [], withheld: [] };
  for (const alert of Object.values(store.alerts)) {
    if (filters.kind && alert.kind !== filters.kind) continue;
    if (filters.academicYear && alert.academicYear !== filters.academicYear) continue;
    const ev = evaluateAlert(alert, now, options);
    const row = { alert, ...ev };
    if (ev.showAsCurrent) out.current.push(row);
    else if (ev.status === ALERT_STATUS.EXPIRED || ev.status === ALERT_STATUS.STALE) out.history.push(row);
    else out.withheld.push(row);
  }
  const byExpiry = (a, b) => (a.alert.expiresOn || '').localeCompare(b.alert.expiresOn || '') || a.alert.id.localeCompare(b.alert.id);
  out.current.sort(byExpiry);
  return out;
}

/** Printable plain-text lines for current alerts. Every line carries its source and verification date. */
export function printableAlerts(store, now, options = {}) {
  const { current } = listAlerts(store, now, {}, options);
  const lines = [`Scholarship and opportunity alerts as of ${istDay(now)} (${TIMEZONE}). Confirm every item on the source page before acting.`];
  for (const { alert, status, daysToExpiry } of current) {
    lines.push(`- ${alert.title} [${alert.kind}] owner: ${alert.programmeOwner}; academic year ${alert.academicYear}; last date ${alert.expiresOn} (${daysToExpiry} day(s) left${status === ALERT_STATUS.CLOSING_SOON ? ', closing soon' : ''}); published ${alert.publishedOn}; verified ${alert.lastVerifiedOn}; source ${alert.sourceUrl}`);
  }
  if (lines.length === 1) lines.push('No alert is currently verified and open.');
  return lines;
}

// ---------------------------------------------------------------- editorial workflow and audit log

/** An empty store. Alerts only enter it through an approved change. */
export function createStore() {
  return { schemaVersion: ALERT_SCHEMA_VERSION, alerts: {}, changes: {}, notifications: [], auditLog: [], nextChange: 1 };
}

const fnv = (str) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
};

function audit(store, entry) {
  const prev = store.auditLog[store.auditLog.length - 1];
  const body = { seq: store.auditLog.length + 1, ...entry, prevHash: prev ? prev.hash : null };
  return { ...store, auditLog: [...store.auditLog, { ...body, hash: fnv(JSON.stringify(body)) }] };
}

/** Verifies the audit log is intact: sequence numbers run 1..n and each hash matches its entry and its predecessor. */
export function verifyAuditLog(store) {
  let prevHash = null;
  for (let i = 0; i < store.auditLog.length; i += 1) {
    const { hash, ...body } = store.auditLog[i];
    if (body.seq !== i + 1 || body.prevHash !== prevHash || fnv(JSON.stringify(body)) !== hash) return { ok: false, brokenAt: i + 1 };
    prevHash = hash;
  }
  return { ok: true, brokenAt: null };
}

const need = (v, name) => {
  if (!v || !String(v).trim()) throw new Error(`${name} is required`);
};

/**
 * Proposes an editorial change. Nothing is applied until a different person approves it. `type` is `create` (a whole new alert) or
 * `update` (a set of allowed fields on an existing alert). Free text is refused if it contains a sensitive identifier.
 */
export function proposeChange(store, { type, alertId, fields, proposer, reason, now }) {
  need(proposer, 'proposer');
  need(reason, 'reason');
  need(alertId, 'alertId');
  if (type !== 'create' && type !== 'update') throw new Error('type must be create or update');
  if (type === 'create' && store.alerts[alertId]) throw new Error('Alert already exists');
  if (type === 'update' && !store.alerts[alertId]) throw new Error('Alert does not exist');
  const bad = Object.keys(fields || {}).filter((k) => !EDITABLE_FIELDS.includes(k));
  if (bad.length) throw new Error(`Fields not allowed: ${bad.join(', ')}`);
  if (type === 'create' && fields.kind && !OPPORTUNITY_KINDS.includes(fields.kind)) throw new Error('Unknown opportunity kind');
  if (fields.kind && !OPPORTUNITY_KINDS.includes(fields.kind)) throw new Error('Unknown opportunity kind');
  for (const [k, v] of Object.entries(fields)) {
    if (typeof v !== 'string' && v !== null) throw new Error(`Field ${k} must be text or null`);
    const found = k.endsWith('Url') ? [] : findSensitiveIdentifiers(typeof v === 'string' && DATE_RE.test(v) ? '' : v);
    if (found.length) throw new Error(`Field ${k} looks like a sensitive identifier (${found.join(', ')})`);
  }
  const id = `change-${store.nextChange}`;
  const change = { id, type, alertId, fields: { ...fields }, proposer, reason, proposedAt: new Date(now).toISOString(), status: 'pending', reviewer: null, reviewNote: null, decidedAt: null };
  const next = { ...store, nextChange: store.nextChange + 1, changes: { ...store.changes, [id]: change } };
  return audit(next, { at: change.proposedAt, action: 'proposed', actor: proposer, changeId: id, alertId, detail: reason });
}

/**
 * Reviews a pending change. The reviewer must not be the proposer. Approval applies the change, bumps the alert version, records
 * the before/after of each field in the alert's history and the audit log, and, when a deadline or eligibility text changed on an
 * existing alert, queues a notification that can only go out to people who have consented. Rejection leaves the alert untouched.
 */
export function reviewChange(store, changeId, { reviewer, decision, note, now }) {
  const change = store.changes[changeId];
  if (!change) throw new Error('Unknown change');
  if (change.status !== 'pending') throw new Error('Change was already decided');
  need(reviewer, 'reviewer');
  need(note, 'note');
  if (reviewer === change.proposer) throw new Error('The reviewer must be a different person from the proposer');
  if (decision !== 'approve' && decision !== 'reject') throw new Error('decision must be approve or reject');
  const at = new Date(now).toISOString();
  const decided = { ...change, status: decision === 'approve' ? 'approved' : 'rejected', reviewer, reviewNote: note, decidedAt: at };
  let next = { ...store, changes: { ...store.changes, [changeId]: decided } };
  if (decision === 'reject') return audit(next, { at, action: 'rejected', actor: reviewer, changeId, alertId: change.alertId, detail: note });

  const before = store.alerts[change.alertId] || null;
  const diffs = Object.entries(change.fields)
    .filter(([k, v]) => (before ? before[k] : undefined) !== v)
    .map(([field, to]) => ({ field, from: before && field in before ? before[field] : null, to }));
  const version = before ? before.version + 1 : 1;
  const alert = {
    ...(before || { id: change.alertId, schemaVersion: ALERT_SCHEMA_VERSION, history: [] }),
    ...change.fields,
    reviewStatus: 'approved',
    version,
    history: [...(before ? before.history : []), { version, changeId, at, proposer: change.proposer, reviewer, diffs }],
  };
  next = { ...next, alerts: { ...next.alerts, [change.alertId]: alert } };
  if (before && diffs.some((d) => NOTIFY_FIELDS.includes(d.field))) {
    const fieldsChanged = diffs.filter((d) => NOTIFY_FIELDS.includes(d.field)).map((d) => d.field);
    next = { ...next, notifications: [...next.notifications, { id: `notice-${next.notifications.length + 1}`, alertId: change.alertId, version, fieldsChanged, approvedAt: at }] };
  }
  return audit(next, { at, action: 'approved', actor: reviewer, changeId, alertId: change.alertId, detail: note, diffs });
}

/**
 * Notifications that may be delivered now. Without consent there are none. A notice is only due when the alert it refers to is
 * still current, at the version it was approved at, and matches one of the person's chosen topics, so no one is told about a
 * deadline that has since passed or an alert that has since been blocked.
 */
export function dueNotifications(store, consent, now, options = {}) {
  if (!hasConsent(consent)) return [];
  const due = [];
  for (const notice of store.notifications) {
    const alert = store.alerts[notice.alertId];
    if (!alert || alert.version !== notice.version) continue;
    if (!consent.topics.includes(alert.kind)) continue;
    const ev = evaluateAlert(alert, now, options);
    if (!ev.showAsCurrent) continue;
    due.push({ ...notice, title: alert.title, sourceUrl: alert.sourceUrl, lastVerifiedOn: alert.lastVerifiedOn, expiresOn: alert.expiresOn });
  }
  return due;
}

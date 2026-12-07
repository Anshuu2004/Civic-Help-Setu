/**
 * Scheme deadline and registration-window tracker (#2462).
 *
 * A pure, dependency-free service. It holds no scheme facts: every window is data supplied by an editor. The service only decides
 * whether that data may be shown as an open window. A window is `open` or `closing_soon` only when it has a start day, an end day,
 * an https official notice that carries its own issue date, a recent verification and an approved review. Anything else is shown
 * as not announced, end date not announced, upcoming, unconfirmed, stale, closed or invalid, with the reasons. The tracker never
 * guesses a date.
 *
 * Dates are calendar days (YYYY-MM-DD) in India Standard Time (UTC+05:30). A window is open from 00:00:00.000 IST on its start day
 * to 23:59:59.999 IST on its end day, so it is still open on the last day and closed from the next day.
 *
 * Date parsing, IST day handling, sensitive-identifier detection and link/anti-fraud rules are reused from the scholarship alert
 * service (#2356) rather than duplicated. Nothing here sends data anywhere: notifications are queued records, never delivered.
 */

import {
  CLOSING_SOON_DAYS,
  DEFAULT_OFFICIAL_DOMAINS,
  MAX_VERIFICATION_AGE_DAYS,
  TIMEZONE,
  assessFraudRisk,
  findSensitiveIdentifiers,
  istDay,
  parseDay,
} from './issue2356ScholarshipAlertService.js';

export { CLOSING_SOON_DAYS, MAX_VERIFICATION_AGE_DAYS, TIMEZONE, istDay, parseDay };

export const TRACKER_SCHEMA_VERSION = 1;
const IST_OFFSET = '+05:30';
const DAY_MS = 24 * 60 * 60 * 1000;

export const WINDOW_STATUS = Object.freeze({
  NOT_ANNOUNCED: 'not_announced',
  END_NOT_ANNOUNCED: 'end_not_announced',
  UPCOMING: 'upcoming',
  OPEN: 'open',
  CLOSING_SOON: 'closing_soon',
  CLOSED: 'closed',
  UNCONFIRMED: 'unconfirmed',
  STALE: 'stale',
  INVALID: 'invalid',
});

/** Which step of a scheme a window controls. A scheme normally has several, each with its own dates. */
export const WINDOW_KINDS = Object.freeze([
  'student_application',
  'renewal',
  'institution_verification',
  'level_verification',
  'document_upload',
  'registration',
  'other',
]);

/** Fields an editorial change may set. Anything else is refused. */
export const EDITABLE_FIELDS = Object.freeze([
  'schemeName',
  'department',
  'yearLabel',
  'windowKind',
  'opensOn',
  'closesOn',
  'noticeUrl',
  'noticeTitle',
  'noticeIssuedOn',
  'lastVerifiedOn',
  'note',
]);
const DATE_FIELDS = Object.freeze(['opensOn', 'closesOn', 'noticeIssuedOn', 'lastVerifiedOn']);
const DEADLINE_FIELDS = Object.freeze(['opensOn', 'closesOn']);

const startOfDay = (day) => new Date(`${day}T00:00:00.000${IST_OFFSET}`).getTime();
const endOfDay = (day) => new Date(`${day}T23:59:59.999${IST_OFFSET}`).getTime();
const dayDiff = (fromDay, toDay) => Math.round((startOfDay(toDay) - startOfDay(fromDay)) / DAY_MS);

const isHttps = (url) => {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
};

/** Moment (ms since epoch) at which the window's last day ends in India. Null when the end day is missing or malformed. */
export function closingInstant(window) {
  const day = parseDay(window.closesOn);
  return day ? endOfDay(day) : null;
}

/** Moment (ms since epoch) at which the window's first day starts in India. Null when missing or malformed. */
export function openingInstant(window) {
  const day = parseDay(window.opensOn);
  return day ? startOfDay(day) : null;
}

/** True only for the exact span from the start of the first day to the end of the last day, IST. Ignores notice and review. */
export function isInsideDates(window, instant) {
  const from = openingInstant(window);
  const to = closingInstant(window);
  const t = instant instanceof Date ? instant.getTime() : new Date(instant).getTime();
  return from !== null && to !== null && !Number.isNaN(t) && t >= from && t <= to;
}

/**
 * Checks the official notice behind a window. A notice needs an https URL on an official domain with no high-risk link flag, and
 * its own valid issue day that is not in the future.
 */
export function assessNotice(window, today, options = {}) {
  const problems = [];
  if (!window.noticeUrl) problems.push('missing_notice');
  else {
    if (!isHttps(window.noticeUrl)) problems.push('notice_not_https');
    const risk = assessFraudRisk({ sourceUrl: window.noticeUrl }, options);
    for (const f of risk.flags) if (f.severity === 'high') problems.push(`notice_${f.code}`);
  }
  const issued = parseDay(window.noticeIssuedOn);
  if (!issued) problems.push('notice_undated');
  else if (issued > today) problems.push('notice_issued_in_future');
  return { ok: problems.length === 0, problems: [...new Set(problems)] };
}

/**
 * Decides how one window may be shown on `now`. Order: dates that are absent or contradictory come first, then a closed window is
 * closed whatever else is true; after that anything without an official dated notice, an approved review or a recent verification
 * is withheld; only then are upcoming, open and closing-soon decided.
 */
export function evaluateWindow(window, now, options = {}) {
  const maxAge = options.maxVerificationAgeDays ?? MAX_VERIFICATION_AGE_DAYS;
  const closingSoonDays = options.closingSoonDays ?? CLOSING_SOON_DAYS;
  const today = istDay(now);
  const reasons = [];
  const opens = window.opensOn == null ? null : parseDay(window.opensOn);
  const closes = window.closesOn == null ? null : parseDay(window.closesOn);
  const base = { id: window.id, reasons, showAsOpen: false, daysToClose: null, daysToOpen: null, notice: null };
  const done = (status, extra = {}) => {
    const showAsOpen = status === WINDOW_STATUS.OPEN || status === WINDOW_STATUS.CLOSING_SOON;
    return { ...base, ...extra, status, showAsOpen };
  };

  if (window.opensOn != null && !opens) reasons.push('invalid_opening_date');
  if (window.closesOn != null && !closes) reasons.push('invalid_closing_date');
  if (opens && closes && closes < opens) reasons.push('closing_before_opening');
  if (reasons.length) return done(WINDOW_STATUS.INVALID);

  if (!opens && !closes) {
    reasons.push('no_dates_announced');
    return done(WINDOW_STATUS.NOT_ANNOUNCED);
  }

  const notice = assessNotice(window, today, options);
  const extra = { notice, daysToClose: closes ? dayDiff(today, closes) : null, daysToOpen: opens ? dayDiff(today, opens) : null };

  if (closes && closes < today) {
    reasons.push('closing_day_passed');
    if (!notice.ok) reasons.push(...notice.problems);
    return done(WINDOW_STATUS.CLOSED, extra);
  }
  if (!notice.ok) {
    reasons.push(...notice.problems);
    return done(WINDOW_STATUS.UNCONFIRMED, extra);
  }
  if (window.reviewStatus !== 'approved') {
    reasons.push('not_reviewed');
    return done(WINDOW_STATUS.UNCONFIRMED, extra);
  }
  const verified = parseDay(window.lastVerifiedOn);
  if (!verified) {
    reasons.push('missing_or_invalid_last_verified_date');
    return done(WINDOW_STATUS.INVALID, extra);
  }
  if (verified > today) {
    reasons.push('verified_in_future');
    return done(WINDOW_STATUS.INVALID, extra);
  }
  if (dayDiff(verified, today) > maxAge) {
    reasons.push('verification_too_old');
    return done(WINDOW_STATUS.STALE, extra);
  }
  if (!closes) {
    reasons.push('closing_day_not_announced');
    return done(opens && opens > today ? WINDOW_STATUS.UPCOMING : WINDOW_STATUS.END_NOT_ANNOUNCED, extra);
  }
  if (!opens) {
    reasons.push('opening_day_not_announced');
  } else if (opens > today) {
    reasons.push('not_open_yet');
    return done(WINDOW_STATUS.UPCOMING, extra);
  }
  if (dayDiff(today, closes) <= closingSoonDays) {
    reasons.push('closing_soon');
    return done(WINDOW_STATUS.CLOSING_SOON, extra);
  }
  return done(WINDOW_STATUS.OPEN, extra);
}

const PLAIN = Object.freeze({
  not_announced: 'Not announced. No official dates have been published; do not assume one.',
  end_not_announced: 'Open per the notice, but no closing day is stated. Check the official page before relying on it.',
  upcoming: 'Not open yet.',
  open: 'Open.',
  closing_soon: 'Open, closing soon.',
  closed: 'Closed. Check the official notice for any later round or extension.',
  unconfirmed: 'Not confirmed. The dates are not backed by a reviewed, dated official notice, so they are not shown as open.',
  stale: 'Not recently verified. Confirm on the official page.',
  invalid: 'Record problem. Not shown.',
});

/** A one-sentence plain-language label for a status. */
export const plainStatus = (status) => PLAIN[status] || PLAIN.invalid;

/** Splits records into what may be shown open, what is upcoming, what has ended and what is withheld or undated. */
export function groupWindows(records, now, options = {}) {
  const out = { open: [], upcoming: [], closed: [], notAnnounced: [], withheld: [] };
  for (const window of records) {
    const ev = evaluateWindow(window, now, options);
    const row = { window, ...ev, plain: plainStatus(ev.status) };
    if (ev.showAsOpen) out.open.push(row);
    else if (ev.status === WINDOW_STATUS.UPCOMING) out.upcoming.push(row);
    else if (ev.status === WINDOW_STATUS.CLOSED) out.closed.push(row);
    else if (ev.status === WINDOW_STATUS.NOT_ANNOUNCED || ev.status === WINDOW_STATUS.END_NOT_ANNOUNCED) out.notAnnounced.push(row);
    else out.withheld.push(row);
  }
  const byClose = (a, b) => (a.window.closesOn || '9999-99-99').localeCompare(b.window.closesOn || '9999-99-99') || a.window.id.localeCompare(b.window.id);
  out.open.sort(byClose);
  out.upcoming.sort((a, b) => (a.window.opensOn || '').localeCompare(b.window.opensOn || '') || a.window.id.localeCompare(b.window.id));
  return out;
}

/** Printable plain-text lines. Every line carries its notice, notice date and verification date. */
export function printableWindows(records, now, options = {}) {
  const g = groupWindows(records, now, options);
  const lines = [`Scheme windows as of ${istDay(now)} (${TIMEZONE}). Confirm every date on the official notice before acting. Never pay an agent, and never share an OTP, Aadhaar number or bank details.`];
  const line = (r) => `- ${r.window.schemeName} [${r.window.windowKind}] ${r.window.yearLabel}: ${r.plain} dates ${r.window.opensOn || '?'} to ${r.window.closesOn || '?'}; notice ${r.window.noticeUrl || 'none'} (issued ${r.window.noticeIssuedOn || 'undated'}); verified ${r.window.lastVerifiedOn || 'never'}`;
  for (const [title, rows] of [['Open', g.open], ['Upcoming', g.upcoming], ['Closed', g.closed], ['No announced dates', g.notAnnounced], ['Withheld', g.withheld]]) {
    if (!rows.length) continue;
    lines.push(`${title}:`);
    rows.forEach((r) => lines.push(line(r)));
  }
  if (!g.open.length) lines.push('No window is currently verified and open.');
  return lines;
}

// ---------------------------------------------------------------- store, changed-deadline review workflow and audit log

/** Loads reviewed-or-pending records into a store as version 1. Records are copied; the input is never mutated. */
export function createTracker(records = [], { actor = 'seed', now } = {}) {
  let store = { schemaVersion: TRACKER_SCHEMA_VERSION, windows: {}, changes: {}, reviewItems: [], notifications: [], auditLog: [], nextChange: 1 };
  for (const r of records) {
    if (store.windows[r.id]) throw new Error(`Duplicate window id ${r.id}`);
    store = { ...store, windows: { ...store.windows, [r.id]: { ...r, version: r.version || 1, history: [...(r.history || [])] } } };
    store = audit(store, { at: new Date(now ?? 0).toISOString(), action: 'seeded', actor, windowId: r.id, detail: `version ${r.version || 1}` });
  }
  return store;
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

/** Verifies the audit log: sequence numbers run 1..n and each hash matches its entry and its predecessor. */
export function verifyTrackerAudit(store) {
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
 * Proposes a change. Nothing is applied until a different person approves it. A change to `opensOn` or `closesOn` must carry the
 * official notice behind it (`noticeUrl` and `noticeIssuedOn`) in the same change, so a moved deadline always has a dated source.
 */
export function proposeWindowChange(store, { type, windowId, fields, proposer, reason, now }) {
  need(proposer, 'proposer');
  need(reason, 'reason');
  need(windowId, 'windowId');
  if (type !== 'create' && type !== 'update') throw new Error('type must be create or update');
  if (type === 'create' && store.windows[windowId]) throw new Error('Window already exists');
  if (type === 'update' && !store.windows[windowId]) throw new Error('Window does not exist');
  const data = fields || {};
  const bad = Object.keys(data).filter((k) => !EDITABLE_FIELDS.includes(k));
  if (bad.length) throw new Error(`Fields not allowed: ${bad.join(', ')}`);
  if (data.windowKind && !WINDOW_KINDS.includes(data.windowKind)) throw new Error('Unknown window kind');
  for (const [k, v] of Object.entries(data)) {
    if (typeof v !== 'string' && v !== null) throw new Error(`Field ${k} must be text or null`);
    if (DATE_FIELDS.includes(k) && v !== null && !parseDay(v)) throw new Error(`Field ${k} is not a real YYYY-MM-DD date`);
    if (k !== 'noticeUrl' && !DATE_FIELDS.includes(k)) {
      const found = findSensitiveIdentifiers(v);
      if (found.length) throw new Error(`Field ${k} looks like a sensitive identifier (${found.join(', ')})`);
    }
  }
  const touchesDeadline = DEADLINE_FIELDS.some((k) => k in data);
  if (touchesDeadline && type === 'update' && !(data.noticeUrl && data.noticeIssuedOn)) {
    throw new Error('A changed opening or closing day needs noticeUrl and noticeIssuedOn from the official notice');
  }
  if (type === 'create') for (const k of ['schemeName', 'department', 'yearLabel', 'windowKind']) need(data[k], k);
  const id = `change-${store.nextChange}`;
  const change = { id, type, windowId, fields: { ...data }, proposer, reason, proposedAt: new Date(now).toISOString(), status: 'pending', reviewer: null, reviewNote: null, decidedAt: null };
  const next = { ...store, nextChange: store.nextChange + 1, changes: { ...store.changes, [id]: change } };
  return audit(next, { at: change.proposedAt, action: 'proposed', actor: proposer, changeId: id, windowId, detail: reason });
}

/**
 * Reviews a pending change. The reviewer must not be the proposer. Approval applies the change, bumps the version, records the
 * before and after of each field in the window history and the audit log. When an existing opening or closing day moved, a review
 * item and a queued (never delivered) notification are created, flagged `earlier` when the closing day moved earlier. Any applied
 * change resets the window's own review: a created or edited window needs `approve` again through `approveWindow` before it can
 * be shown as open.
 */
export function reviewWindowChange(store, changeId, { reviewer, decision, note, now }) {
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
  if (decision === 'reject') return audit(next, { at, action: 'rejected', actor: reviewer, changeId, windowId: change.windowId, detail: note });

  const before = store.windows[change.windowId] || null;
  const diffs = Object.entries(change.fields)
    .filter(([k, v]) => (before ? before[k] : undefined) !== v)
    .map(([field, to]) => ({ field, from: before ? before[field] ?? null : null, to }));
  const version = before ? before.version + 1 : 1;
  const history = [...(before ? before.history : []), { version, at, changeId, reviewer, diffs }];
  const applied = { ...(before || { id: change.windowId }), ...change.fields, version, history, reviewStatus: 'pending_review' };
  next = { ...next, windows: { ...next.windows, [change.windowId]: applied } };
  next = audit(next, { at, action: 'approved', actor: reviewer, changeId, windowId: change.windowId, detail: note, fields: diffs.map((d) => d.field) });

  const deadlineDiffs = before ? diffs.filter((d) => DEADLINE_FIELDS.includes(d.field)) : [];
  if (deadlineDiffs.length) {
    const closing = deadlineDiffs.find((d) => d.field === 'closesOn');
    const earlier = Boolean(closing && closing.from && closing.to && closing.to < closing.from);
    const item = {
      id: `review-${next.reviewItems.length + 1}`,
      windowId: change.windowId,
      changeId,
      kind: 'deadline_changed',
      earlier,
      diffs: deadlineDiffs,
      noticeUrl: change.fields.noticeUrl,
      noticeIssuedOn: change.fields.noticeIssuedOn,
      createdAt: at,
      status: 'open',
    };
    next = {
      ...next,
      reviewItems: [...next.reviewItems, item],
      notifications: [...next.notifications, { id: `note-${next.notifications.length + 1}`, windowId: change.windowId, reviewItemId: item.id, queuedAt: at, delivered: false, priority: earlier ? 'high' : 'normal' }],
    };
    next = audit(next, { at, action: 'deadline_changed', actor: reviewer, changeId, windowId: change.windowId, detail: earlier ? 'closing day moved earlier' : 'deadline moved' });
  }
  return next;
}

/**
 * Marks a window's current data as reviewed against its official notice. Requires a person other than the editor who last changed
 * it, and refuses a window whose notice is not acceptable. Until this runs, the window can only evaluate as unconfirmed.
 */
export function approveWindow(store, windowId, { reviewer, note, now }, options = {}) {
  const window = store.windows[windowId];
  if (!window) throw new Error('Window does not exist');
  need(reviewer, 'reviewer');
  need(note, 'note');
  const lastProposer = Object.values(store.changes).filter((c) => c.windowId === windowId && c.status === 'approved').map((c) => c.proposer).pop();
  if (reviewer === lastProposer) throw new Error('The window must be approved by someone who did not change it');
  const at = new Date(now).toISOString();
  const notice = assessNotice(window, istDay(now), options);
  if (!notice.ok) throw new Error(`Notice not acceptable: ${notice.problems.join(', ')}`);
  if (!parseDay(window.lastVerifiedOn)) throw new Error('lastVerifiedOn is required');
  const next = { ...store, windows: { ...store.windows, [windowId]: { ...window, reviewStatus: 'approved' } } };
  return audit(next, { at, action: 'window_approved', actor: reviewer, windowId, detail: note });
}

/** Closes a deadline-changed review item once a person has confirmed it against the notice. */
export function resolveReviewItem(store, itemId, { reviewer, note, now }) {
  const item = store.reviewItems.find((i) => i.id === itemId);
  if (!item) throw new Error('Unknown review item');
  if (item.status !== 'open') throw new Error('Review item already resolved');
  need(reviewer, 'reviewer');
  need(note, 'note');
  const at = new Date(now).toISOString();
  const next = { ...store, reviewItems: store.reviewItems.map((i) => (i.id === itemId ? { ...i, status: 'resolved', resolvedBy: reviewer, resolvedAt: at, resolutionNote: note } : i)) };
  return audit(next, { at, action: 'review_item_resolved', actor: reviewer, windowId: item.windowId, detail: note });
}

/** Evaluates every window in a store. */
export function evaluateStore(store, now, options = {}) {
  return groupWindows(Object.values(store.windows), now, options);
}

export { DEFAULT_OFFICIAL_DOMAINS };

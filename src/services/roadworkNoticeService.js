/**
 * Local roadwork schedule and temporary diversion noticeboard (#2841).
 *
 * Ward-filtered notices with start and end dates, affected road segments, diversion details and the
 * department contact. Citizens can suggest a notice; a moderator publishes it with an official
 * source. Published notices whose end date has passed are flagged for review and stay visible to
 * moderators until they extend (correct) or close them. Every change is kept in an append-only
 * history. Dates are calendar dates (YYYY-MM-DD) and "today" is read in India Standard Time.
 *
 * Notice shape:
 * {
 *   id, title, ward, segments: [{ road, from, to }], diversion, startDate, endDate,
 *   department: { name, phone, email }, officialSource: { name, url, referenceDate },
 *   reviewStatus: 'pending'|'published'|'closed'|'rejected', lastVerifiedAt, createdAt,
 *   history: [{ id, at, action, actorRole, actorId, reason, changes }]
 * }
 */

export const SERVICE_VERSION = 'roadwork-noticeboard.v1';
export const MODERATION_ACTIONS = ['confirm', 'correct', 'reject', 'close'];
export const MAX_SEGMENTS = 10;
export const MAX_DURATION_DAYS = 730;
export const MIN_REASON_LENGTH = 10;
export const MAX_HISTORY_KEPT = 200;
export const IST_OFFSET_MINUTES = 330;

const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EDITABLE_FIELDS = ['title', 'ward', 'segments', 'diversion', 'startDate', 'endDate', 'department'];

const PII_PATTERNS = [
  { re: /\b\d{4}\s?\d{4}\s?\d{4}\b/, label: 'an Aadhaar-like number' },
  { re: /(?<!\d)(?:\+?91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/, label: 'a phone number' },
  { re: /[^\s@]+@[^\s@]+\.[^\s@]+/, label: 'an email address' },
];

export class NoticeError extends Error {
  constructor(code, message, details) {
    super(message);
    this.name = 'NoticeError';
    this.code = code;
    this.details = details || null;
  }
}

const clean = (value, max) => {
  if (typeof value !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
};
const hasMarkup = (v) => /[<>]/.test(v);
const norm = (v) => String(v || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const ms = (iso) => new Date(iso).getTime();

function text(field, value, errors, { max, required = false, label, pii = true }) {
  const t = clean(value, max + 1);
  if (!t) {
    if (required) errors.push({ field, message: `${label} is required.` });
    return '';
  }
  if (t.length > max) errors.push({ field, message: `${label} must be at most ${max} characters.` });
  if (hasMarkup(t)) errors.push({ field, message: `${label} must not contain < or > characters.` });
  if (pii) {
    for (const p of PII_PATTERNS) {
      if (p.re.test(t)) errors.push({ field, message: `${label} appears to contain ${p.label}; give the department contact in the contact fields instead.` });
    }
  }
  return t.slice(0, max);
}

/** Calendar date to day number, or NaN when the string is not a real date. */
export function dayNumber(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return NaN;
  const [y, m, d] = value.split('-').map(Number);
  const t = Date.UTC(y, m - 1, d);
  const back = new Date(t);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== m - 1 || back.getUTCDate() !== d) return NaN;
  return Math.round(t / DAY_MS);
}

/** Today's calendar date in India (or the given offset). */
export function todayIn(now = new Date().toISOString(), offsetMinutes = IST_OFFSET_MINUTES) {
  return new Date(ms(now) + offsetMinutes * 60000).toISOString().slice(0, 10);
}

function checkSegments(list, errors) {
  if (!Array.isArray(list) || list.length === 0) {
    errors.push({ field: 'segments', message: 'Give at least one affected road segment.' });
    return null;
  }
  if (list.length > MAX_SEGMENTS) {
    errors.push({ field: 'segments', message: `At most ${MAX_SEGMENTS} segments per notice.` });
    return null;
  }
  const out = [];
  list.forEach((s, i) => {
    const o = s && typeof s === 'object' ? s : {};
    const e0 = errors.length;
    const road = text(`segments[${i}].road`, o.road, errors, { max: 80, required: true, label: `Segment ${i + 1} road` });
    const from = text(`segments[${i}].from`, o.from, errors, { max: 80, label: `Segment ${i + 1} start point` });
    const to = text(`segments[${i}].to`, o.to, errors, { max: 80, label: `Segment ${i + 1} end point` });
    if (errors.length === e0) out.push({ road, from, to });
  });
  return errors.some((e) => e.field.startsWith('segments[')) ? null : out;
}

function checkDepartment(d, errors) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) {
    errors.push({ field: 'department', message: 'Department name and contact are required.' });
    return null;
  }
  const name = text('department.name', d.name, errors, { max: 80, required: true, label: 'Department name', pii: false });
  const phone = clean(d.phone, 30);
  const email = clean(d.email, 80);
  if (phone && !/^[0-9+()\- ]{6,20}$/.test(phone)) errors.push({ field: 'department.phone', message: 'Department phone may only contain digits, spaces, + ( ) and -.' });
  if (email && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) errors.push({ field: 'department.email', message: 'Department email is not a valid address.' });
  if (!phone && !email) errors.push({ field: 'department', message: 'Give a department phone number or email address.' });
  return { name, phone, email };
}

function checkSource(source, errors, { required }) {
  if (source === undefined || source === null) {
    if (required) errors.push({ field: 'officialSource', message: 'An official source (order or circular) is required to publish or correct a notice.' });
    return null;
  }
  if (typeof source !== 'object' || Array.isArray(source)) {
    errors.push({ field: 'officialSource', message: 'officialSource must be an object with a name.' });
    return null;
  }
  const name = text('officialSource.name', source.name, errors, { max: 120, required: true, label: 'Official source name', pii: false });
  let url = '';
  if (source.url !== undefined && source.url !== null && String(source.url).trim() !== '') {
    try {
      const p = new URL(String(source.url).trim());
      if (p.protocol !== 'https:') throw new Error('not https');
      url = p.toString();
    } catch {
      errors.push({ field: 'officialSource.url', message: 'Official source link must be a valid https:// address.' });
    }
  }
  let referenceDate = null;
  if (source.referenceDate) {
    const t = ms(source.referenceDate);
    if (Number.isNaN(t)) errors.push({ field: 'officialSource.referenceDate', message: 'Reference date is not a valid date.' });
    else referenceDate = new Date(t).toISOString();
  }
  return name ? { name, url, referenceDate } : null;
}

/** Validate and normalise a notice submission. Returns { valid, errors, value }. */
export function validateNoticeInput(input, { requireOfficialSource = false } = {}) {
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { valid: false, errors: [{ field: 'body', message: 'Submission must be an object.' }], value: null };
  }
  const title = text('title', input.title, errors, { max: 100, required: true, label: 'Title' });
  if (title && title.length < 5) errors.push({ field: 'title', message: 'Title must be at least 5 characters.' });
  const ward = text('ward', input.ward, errors, { max: 60, required: true, label: 'Ward' });
  const diversion = text('diversion', input.diversion, errors, { max: 400, required: true, label: 'Diversion details' });
  if (diversion && diversion.length < 10) errors.push({ field: 'diversion', message: 'Diversion details must be at least 10 characters. Write "No diversion" with the reason if traffic is not diverted.' });
  const segments = checkSegments(input.segments, errors);
  const department = checkDepartment(input.department, errors);

  const s = dayNumber(input.startDate);
  const e = dayNumber(input.endDate);
  if (Number.isNaN(s)) errors.push({ field: 'startDate', message: 'Start date must be a real date written as YYYY-MM-DD.' });
  if (Number.isNaN(e)) errors.push({ field: 'endDate', message: 'End date must be a real date written as YYYY-MM-DD.' });
  if (!Number.isNaN(s) && !Number.isNaN(e)) {
    if (e < s) errors.push({ field: 'endDate', message: 'End date cannot be before the start date.' });
    else if (e - s > MAX_DURATION_DAYS) errors.push({ field: 'endDate', message: `A notice can cover at most ${MAX_DURATION_DAYS} days.` });
  }
  const officialSource = checkSource(input.officialSource, errors, { required: requireOfficialSource });

  if (errors.length) return { valid: false, errors, value: null };
  return { valid: true, errors: [], value: { title, ward, segments, diversion, startDate: input.startDate, endDate: input.endDate, department, officialSource } };
}

/** Lifecycle of a published notice on a given day: upcoming, active or expired. */
export function noticeStatus(notice, today) {
  const t = dayNumber(today);
  const s = dayNumber(notice.startDate);
  const e = dayNumber(notice.endDate);
  if (Number.isNaN(t) || Number.isNaN(s) || Number.isNaN(e)) return 'unknown';
  if (t < s) return 'upcoming';
  return t <= e ? 'active' : 'expired';
}

/** Existing notices for the same ward and road with overlapping dates. */
export function findDuplicateNotices(notices, candidate, { ignoreId = null } = {}) {
  const roads = new Set((candidate.segments || []).map((s) => norm(s.road)));
  const cs = dayNumber(candidate.startDate);
  const ce = dayNumber(candidate.endDate);
  const found = [];
  for (const n of notices || []) {
    if (n.id === ignoreId || n.reviewStatus === 'rejected' || n.reviewStatus === 'closed') continue;
    if (norm(n.ward) !== norm(candidate.ward)) continue;
    const sharedRoad = (n.segments || []).find((s) => roads.has(norm(s.road)));
    if (!sharedRoad) continue;
    if (dayNumber(n.startDate) <= ce && cs <= dayNumber(n.endDate)) {
      found.push({ id: n.id, title: n.title, road: sharedRoad.road, startDate: n.startDate, endDate: n.endDate });
    }
  }
  return found;
}

let counter = 0;
function entry(action, actor, now, { reason = '', changes = {} } = {}) {
  counter += 1;
  return {
    id: `h-${ms(now).toString(36)}-${counter.toString(36)}`,
    at: now,
    action,
    actorRole: actor && actor.role === 'admin' ? 'admin' : 'citizen',
    actorId: String((actor && actor.id) || 'anonymous').slice(0, 80),
    reason: clean(reason, 300),
    changes,
  };
}
const withHistory = (n, h) => ({ ...n, history: [...(n.history || []), h].slice(-MAX_HISTORY_KEPT) });

/** A new notice: pending for citizens, published at once for a moderator who sets `publish` and gives a source. */
export function createNotice(existing, input, actor, { now = new Date().toISOString(), id } = {}) {
  const mod = Boolean(actor && actor.role === 'admin');
  const wantsPublish = mod && Boolean(input && input.publish);
  const r = validateNoticeInput(input, { requireOfficialSource: wantsPublish });
  if (!r.valid) throw new NoticeError('VALIDATION_FAILED', 'The notice details are not valid.', r.errors);
  const duplicates = findDuplicateNotices(existing, r.value);
  if (duplicates.length) {
    throw new NoticeError('DUPLICATE_NOTICE', 'A notice for the same road and dates already exists. Ask a moderator to correct that one.', duplicates);
  }
  const publish = wantsPublish && Boolean(r.value.officialSource);
  const notice = {
    id: id || `rw-${ms(now).toString(36)}-${(existing || []).length + 1}`,
    ...r.value,
    reviewStatus: publish ? 'published' : 'pending',
    lastVerifiedAt: publish ? now : null,
    createdAt: now,
    history: [],
  };
  return withHistory(notice, entry(publish ? 'published' : 'suggested', actor, now, { reason: publish ? 'Published by moderator with official source.' : 'Suggested by a citizen.' }));
}

function assertModerator(actor, notice) {
  if (!actor || actor.role !== 'admin') throw new NoticeError('FORBIDDEN', 'Only a moderator can change or confirm roadwork notices.');
  const scope = String(actor.jurisdiction || '*').trim().toLowerCase();
  if (scope !== '*' && scope !== String(notice.ward).trim().toLowerCase()) {
    throw new NoticeError('OUT_OF_SCOPE', `Your moderation scope (${actor.jurisdiction}) does not cover ward ${notice.ward}.`);
  }
}

/**
 *  - confirm: publish a pending notice or re-verify a published one (needs an official source)
 *  - correct: change fields (needs official source and reason); extending an expired notice here reopens it
 *  - reject: refuse a suggestion
 *  - close: end a notice early or archive an expired one
 */
export function moderateNotice(notice, action, actor, payload = {}, { now = new Date().toISOString(), existing = [] } = {}) {
  if (!notice) throw new NoticeError('NOT_FOUND', 'Notice not found.');
  assertModerator(actor, notice);
  if (!MODERATION_ACTIONS.includes(action)) {
    throw new NoticeError('VALIDATION_FAILED', `Action must be one of: ${MODERATION_ACTIONS.join(', ')}.`, [{ field: 'action', message: 'Unknown action.' }]);
  }
  const reason = clean(payload.reason, 300);
  if (reason.length < MIN_REASON_LENGTH || hasMarkup(reason)) {
    throw new NoticeError('VALIDATION_FAILED', `A reason of at least ${MIN_REASON_LENGTH} characters (without < or >) is required.`, [
      { field: 'reason', message: `Reason must be at least ${MIN_REASON_LENGTH} characters and must not contain < or >.` },
    ]);
  }
  if (notice.reviewStatus === 'closed' || notice.reviewStatus === 'rejected') {
    throw new NoticeError('ALREADY_REVIEWED', `This notice is already ${notice.reviewStatus}.`);
  }
  if (action === 'reject') {
    if (notice.reviewStatus !== 'pending') throw new NoticeError('VALIDATION_FAILED', 'Only a pending suggestion can be rejected. Close a published notice instead.', [{ field: 'action', message: 'Not pending.' }]);
    return withHistory({ ...notice, reviewStatus: 'rejected' }, entry('rejected', actor, now, { reason }));
  }
  if (action === 'close') {
    if (notice.reviewStatus !== 'published') throw new NoticeError('VALIDATION_FAILED', 'Only a published notice can be closed. Reject a pending suggestion instead.', [{ field: 'action', message: 'Not published.' }]);
    return withHistory({ ...notice, reviewStatus: 'closed' }, entry('closed', actor, now, { reason }));
  }

  const errors = [];
  const source = checkSource(payload.officialSource ?? notice.officialSource, errors, { required: true });
  if (errors.length) throw new NoticeError('VALIDATION_FAILED', 'An official source is required.', errors);

  if (action === 'confirm') {
    const next = { ...notice, reviewStatus: 'published', officialSource: source, lastVerifiedAt: now };
    return withHistory(next, entry('confirmed', actor, now, { reason, changes: { lastVerifiedAt: { from: notice.lastVerifiedAt, to: now } } }));
  }

  const requested = payload.changes && typeof payload.changes === 'object' ? payload.changes : {};
  const keys = Object.keys(requested);
  const unknown = keys.filter((k) => !EDITABLE_FIELDS.includes(k));
  if (!keys.length || unknown.length) {
    throw new NoticeError('VALIDATION_FAILED', unknown.length ? `These fields cannot be corrected: ${unknown.join(', ')}.` : 'No changes were given.', [
      { field: 'changes', message: unknown.length ? 'Unknown field.' : 'Give at least one field to correct.' },
    ]);
  }
  const merged = {
    title: notice.title, ward: notice.ward, segments: notice.segments, diversion: notice.diversion,
    startDate: notice.startDate, endDate: notice.endDate, department: notice.department, officialSource: source, ...requested,
  };
  const checked = validateNoticeInput(merged, { requireOfficialSource: true });
  if (!checked.valid) throw new NoticeError('VALIDATION_FAILED', 'The corrected details are not valid.', checked.errors);
  const duplicates = findDuplicateNotices(existing, checked.value, { ignoreId: notice.id });
  if (duplicates.length) throw new NoticeError('DUPLICATE_NOTICE', 'The corrected details match another notice.', duplicates);
  const changes = {};
  for (const k of keys) {
    if (JSON.stringify(notice[k]) !== JSON.stringify(checked.value[k])) changes[k] = { from: notice[k], to: checked.value[k] };
  }
  if (!Object.keys(changes).length) throw new NoticeError('VALIDATION_FAILED', 'The corrections do not change anything.', [{ field: 'changes', message: 'No difference from the current record.' }]);
  return withHistory({ ...notice, ...checked.value, reviewStatus: 'published', lastVerifiedAt: now }, entry('corrected', actor, now, { reason, changes }));
}

/** Public projection of one notice: no actor ids. */
export function describeNotice(notice, now = new Date().toISOString()) {
  const today = todayIn(now);
  const status = noticeStatus(notice, today);
  const s = dayNumber(notice.startDate);
  const e = dayNumber(notice.endDate);
  const t = dayNumber(today);
  return {
    id: notice.id,
    title: notice.title,
    ward: notice.ward,
    segments: notice.segments,
    diversion: notice.diversion,
    startDate: notice.startDate,
    endDate: notice.endDate,
    department: notice.department,
    officialSource: notice.officialSource || null,
    lastVerifiedAt: notice.lastVerifiedAt || null,
    reviewStatus: notice.reviewStatus,
    status,
    needsReview: notice.reviewStatus === 'published' && status === 'expired',
    daysToStart: status === 'upcoming' ? s - t : null,
    daysLeft: status === 'active' ? e - t : null,
    daysOverdue: status === 'expired' ? t - e : null,
    history: (notice.history || []).map((h) => ({ id: h.id, at: h.at, action: h.action, actorRole: h.actorRole, reason: h.reason, changedFields: Object.keys(h.changes || {}) })),
  };
}

/**
 * Search published notices. `status`: 'current' (active and upcoming, default), 'active', 'upcoming',
 * 'expired' or 'all'. Sorted by start date, then title.
 */
export function searchNotices(notices, filters = {}, now = new Date().toISOString()) {
  const wardKey = norm(filters.ward);
  const q = norm(filters.query);
  const want = filters.status || 'current';
  const rows = [];
  for (const n of notices || []) {
    if (n.reviewStatus !== 'published') continue;
    if (wardKey && norm(n.ward) !== wardKey) continue;
    if (q && !norm([n.title, n.ward, n.diversion, ...(n.segments || []).flatMap((s) => [s.road, s.from, s.to])].join(' ')).includes(q)) continue;
    const view = describeNotice(n, now);
    if (want === 'current' ? view.status === 'expired' : want !== 'all' && view.status !== want) continue;
    rows.push(view);
  }
  return rows.sort((a, b) => dayNumber(a.startDate) - dayNumber(b.startDate) || a.title.localeCompare(b.title));
}

export function listWards(notices) {
  return [...new Set((notices || []).filter((n) => n.reviewStatus === 'published').map((n) => n.ward))].sort((a, b) => a.localeCompare(b));
}

/** Moderator queue: pending suggestions and expired published notices awaiting review, oldest first. */
export function buildModerationQueue(notices, now = new Date().toISOString()) {
  const today = todayIn(now);
  const items = [];
  for (const n of notices || []) {
    const detail = { noticeId: n.id, title: n.title, ward: n.ward, segments: n.segments, diversion: n.diversion, startDate: n.startDate, endDate: n.endDate, department: n.department };
    if (n.reviewStatus === 'pending') items.push({ kind: 'pending', ...detail, at: n.createdAt });
    else if (n.reviewStatus === 'published' && noticeStatus(n, today) === 'expired') {
      items.push({ kind: 'expired', ...detail, at: `${n.endDate}T00:00:00.000Z` });
    }
  }
  return items.sort((a, b) => ms(a.at) - ms(b.at));
}

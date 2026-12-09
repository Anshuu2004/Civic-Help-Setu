/**
 * Ward-wise public drinking-water point locator (#2839).
 *
 * A registry of public taps and water kiosks with opening hours, accessibility notes, an official
 * source, a last-verified time and an append-only change history. Citizens can suggest a point and
 * report an outage; both stay "pending" until a moderator confirms or corrects them. Moderation is
 * limited to the admin role and, when the moderator has a ward scope, to that ward.
 *
 * It reuses the status and distance helpers of the older directory logic
 * (`drinkingWaterPointService.js`) and adds what that module leaves out: the writable registry,
 * duplicate handling, moderation and history.
 *
 * Point shape:
 * {
 *   id, name, ward, locality, lat, lng, sourceType: 'tap'|'kiosk'|'handpump'|'tank'|'dispenser',
 *   hours: { allDay: boolean, open: 'HH:MM', close: 'HH:MM' },
 *   accessibilityNotes, officialSource: { name, url, referenceDate },
 *   reviewStatus: 'pending'|'published'|'rejected', lastVerifiedAt, createdAt,
 *   statusReports: [{ id, status: 'working'|'broken'|'no_supply', note, reportedAt,
 *                     moderation: 'pending'|'approved'|'rejected', reporterKey }],
 *   history: [{ id, at, action, actorRole, actorId, reason, changes }]
 * }
 *
 * All timestamps are ISO strings. Opening hours are read in India Standard Time (UTC+05:30).
 */

import { distanceMetres, getOperationalStatus } from './drinkingWaterPointService.js';

export const SERVICE_VERSION = 'water-point-locator.v1';
export const POINT_TYPES = ['tap', 'kiosk', 'handpump', 'tank', 'dispenser'];
export const REPORT_STATUSES = ['working', 'broken', 'no_supply'];
export const MODERATION_ACTIONS = ['confirm', 'correct', 'reject'];
export const DUPLICATE_RADIUS_M = 30;
export const DUPLICATE_REPORT_HOURS = 6;
export const STALE_AFTER_DAYS = 90;
export const MAX_REPORTS_KEPT = 100;
export const MAX_HISTORY_KEPT = 200;
export const MIN_REASON_LENGTH = 10;
export const IST_OFFSET_MINUTES = 330;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const NAME_RE = /^[\p{L}\p{N}][\p{L}\p{N} .,'()/&-]*$/u;
const EDITABLE_FIELDS = ['name', 'ward', 'locality', 'lat', 'lng', 'sourceType', 'hours', 'accessibilityNotes'];

const PII_PATTERNS = [
  { re: /\b\d{4}\s?\d{4}\s?\d{4}\b/, label: 'an Aadhaar-like number' },
  { re: /(?<!\d)(?:\+?91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/, label: 'a phone number' },
  { re: /[^\s@]+@[^\s@]+\.[^\s@]+/, label: 'an email address' },
];

export class LocatorError extends Error {
  constructor(code, message, details) {
    super(message);
    this.name = 'LocatorError';
    this.code = code;
    this.details = details || null;
  }
}

const clean = (value, max) => {
  if (typeof value !== 'string') return '';
  // Drop control characters and collapse whitespace; markup is rejected separately in validation.
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
};

const hasMarkup = (value) => /[<>]/.test(value);
const normalizeText = (value) => String(value || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const toTime = (iso) => new Date(iso).getTime();

function checkFreeText(field, value, errors, { max, required = false, label }) {
  const text = clean(value, max + 1);
  if (!text) {
    if (required) errors.push({ field, message: `${label} is required.` });
    return '';
  }
  if (text.length > max) errors.push({ field, message: `${label} must be at most ${max} characters.` });
  if (hasMarkup(text)) errors.push({ field, message: `${label} must not contain < or > characters.` });
  for (const p of PII_PATTERNS) {
    if (p.re.test(text)) errors.push({ field, message: `${label} appears to contain ${p.label}; remove personal details.` });
  }
  return text.slice(0, max);
}

function checkHours(hours, errors) {
  if (hours === undefined || hours === null) {
    errors.push({ field: 'hours', message: 'Opening hours are required (all day, or an opening and closing time).' });
    return null;
  }
  if (typeof hours !== 'object' || Array.isArray(hours)) {
    errors.push({ field: 'hours', message: 'Opening hours must be an object.' });
    return null;
  }
  if (hours.allDay === true) return { allDay: true, open: '00:00', close: '23:59' };
  if (!TIME_RE.test(String(hours.open || '')) || !TIME_RE.test(String(hours.close || ''))) {
    errors.push({ field: 'hours', message: 'Opening and closing times must be written as HH:MM (24 hour clock).' });
    return null;
  }
  if (hours.open >= hours.close) {
    errors.push({ field: 'hours', message: 'Closing time must be later than opening time on the same day.' });
    return null;
  }
  return { allDay: false, open: hours.open, close: hours.close };
}

function checkOfficialSource(source, errors, { required }) {
  if (source === undefined || source === null) {
    if (required) errors.push({ field: 'officialSource', message: 'An official source is required to publish or correct a point.' });
    return null;
  }
  if (typeof source !== 'object' || Array.isArray(source)) {
    errors.push({ field: 'officialSource', message: 'officialSource must be an object with a name.' });
    return null;
  }
  const name = checkFreeText('officialSource.name', source.name, errors, { max: 120, required: true, label: 'Official source name' });
  let url = '';
  if (source.url !== undefined && source.url !== null && String(source.url).trim() !== '') {
    try {
      const parsed = new URL(String(source.url).trim());
      if (parsed.protocol !== 'https:') throw new Error('not https');
      url = parsed.toString();
    } catch {
      errors.push({ field: 'officialSource.url', message: 'Official source link must be a valid https:// address.' });
    }
  }
  let referenceDate = null;
  if (source.referenceDate) {
    const t = toTime(source.referenceDate);
    if (Number.isNaN(t)) errors.push({ field: 'officialSource.referenceDate', message: 'Reference date is not a valid date.' });
    else referenceDate = new Date(t).toISOString();
  }
  return name ? { name, url, referenceDate } : null;
}

/**
 * Validate and normalise a point submission. Returns { valid, errors, value }.
 * `requireOfficialSource` is true for moderator-created and corrected points.
 */
export function validatePointInput(input, { requireOfficialSource = false } = {}) {
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { valid: false, errors: [{ field: 'body', message: 'Submission must be an object.' }], value: null };
  }
  const name = checkFreeText('name', input.name, errors, { max: 80, required: true, label: 'Name' });
  if (name && name.length < 3) errors.push({ field: 'name', message: 'Name must be at least 3 characters.' });
  if (name && !NAME_RE.test(name)) errors.push({ field: 'name', message: 'Name contains characters that are not allowed.' });
  const ward = checkFreeText('ward', input.ward, errors, { max: 60, required: true, label: 'Ward' });
  const locality = checkFreeText('locality', input.locality, errors, { max: 80, label: 'Locality' });
  const accessibilityNotes = checkFreeText('accessibilityNotes', input.accessibilityNotes, errors, {
    max: 300,
    label: 'Accessibility notes',
  });

  const lat = typeof input.lat === 'number' ? input.lat : Number(input.lat);
  const lng = typeof input.lng === 'number' ? input.lng : Number(input.lng);
  if (input.lat === '' || input.lat === null || input.lat === undefined || !Number.isFinite(lat) || lat < -90 || lat > 90) {
    errors.push({ field: 'lat', message: 'Latitude must be a number between -90 and 90.' });
  }
  if (input.lng === '' || input.lng === null || input.lng === undefined || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    errors.push({ field: 'lng', message: 'Longitude must be a number between -180 and 180.' });
  }
  if (!POINT_TYPES.includes(input.sourceType)) {
    errors.push({ field: 'sourceType', message: `Type must be one of: ${POINT_TYPES.join(', ')}.` });
  }
  const hours = checkHours(input.hours, errors);
  const officialSource = checkOfficialSource(input.officialSource, errors, { required: requireOfficialSource });

  if (errors.length) return { valid: false, errors, value: null };
  return {
    valid: true,
    errors: [],
    value: {
      name,
      ward,
      locality,
      lat: Math.round(lat * 1e6) / 1e6,
      lng: Math.round(lng * 1e6) / 1e6,
      sourceType: input.sourceType,
      hours,
      accessibilityNotes,
      officialSource,
    },
  };
}

/** Existing points that look like the same physical point: same name in the ward, or very close by. */
export function findDuplicatePoints(points, candidate, { radiusM = DUPLICATE_RADIUS_M, ignoreId = null } = {}) {
  const found = [];
  const wardKey = normalizeText(candidate.ward);
  const nameKey = normalizeText(candidate.name);
  for (const p of points || []) {
    if (p.id === ignoreId || p.reviewStatus === 'rejected') continue;
    const sameName = normalizeText(p.ward) === wardKey && normalizeText(p.name) === nameKey;
    const metres =
      Number.isFinite(p.lat) && Number.isFinite(p.lng) && Number.isFinite(candidate.lat) && Number.isFinite(candidate.lng)
        ? Math.round(distanceMetres(candidate, p))
        : null;
    const near = metres !== null && metres <= radiusM && p.sourceType === candidate.sourceType;
    if (sameName || near) found.push({ id: p.id, name: p.name, ward: p.ward, metres, reason: sameName ? 'same_name_in_ward' : 'within_radius' });
  }
  return found.sort((a, b) => (a.metres ?? Infinity) - (b.metres ?? Infinity));
}

let historyCounter = 0;
function historyEntry(action, actor, now, { reason = '', changes = {} } = {}) {
  historyCounter += 1;
  return {
    id: `h-${toTime(now).toString(36)}-${historyCounter.toString(36)}`,
    at: now,
    action,
    actorRole: actor.role === 'admin' ? 'admin' : 'citizen',
    actorId: String(actor.id || 'anonymous').slice(0, 80),
    reason: clean(reason, 300),
    changes,
  };
}

const withHistory = (point, entry) => ({ ...point, history: [...(point.history || []), entry].slice(-MAX_HISTORY_KEPT) });

/**
 * A new point. Citizens (or a moderator without a source) create a `pending` point; a moderator who
 * supplies an official source publishes it at once. `existingPoints` is used for duplicate handling.
 */
export function createPoint(existingPoints, input, actor, { now = new Date().toISOString(), id } = {}) {
  const isModerator = actor && actor.role === 'admin';
  const result = validatePointInput(input, { requireOfficialSource: isModerator && Boolean(input && input.publish) });
  if (!result.valid) throw new LocatorError('VALIDATION_FAILED', 'The point details are not valid.', result.errors);
  const duplicates = findDuplicatePoints(existingPoints, result.value);
  if (duplicates.length) {
    throw new LocatorError('DUPLICATE_POINT', 'A matching water point already exists. Report on it instead of adding a new one.', duplicates);
  }
  const publish = Boolean(isModerator && input.publish && result.value.officialSource);
  const point = {
    id: id || `wp-${toTime(now).toString(36)}-${(existingPoints || []).length + 1}`,
    ...result.value,
    reviewStatus: publish ? 'published' : 'pending',
    lastVerifiedAt: publish ? now : null,
    createdAt: now,
    statusReports: [],
    history: [],
  };
  return withHistory(point, historyEntry(publish ? 'published' : 'suggested', actor || {}, now, { reason: publish ? 'Published by moderator with official source.' : 'Suggested by a citizen.' }));
}

/** A short, non-reversible key so one reporter cannot flood a point (FNV-1a, not a security hash). */
export function reporterKeyFor(identity) {
  let h = 0x811c9dc5;
  const s = String(identity || 'anonymous');
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `r-${(h >>> 0).toString(36)}`;
}

/** Add an outage/working report to a published point. Rejects a repeat from the same reporter. */
export function addStatusReport(point, input, reporterKey, { now = new Date().toISOString() } = {}) {
  if (!point || point.reviewStatus !== 'published') {
    throw new LocatorError('POINT_NOT_PUBLISHED', 'Reports can only be added to a published water point.');
  }
  const errors = [];
  if (!input || typeof input !== 'object') errors.push({ field: 'body', message: 'Report must be an object.' });
  else {
    if (!REPORT_STATUSES.includes(input.status)) {
      errors.push({ field: 'status', message: `Status must be one of: ${REPORT_STATUSES.join(', ')}.` });
    }
  }
  const note = input && typeof input === 'object' ? checkFreeText('note', input.note, errors, { max: 200, label: 'Note' }) : '';
  if (errors.length) throw new LocatorError('VALIDATION_FAILED', 'The report is not valid.', errors);

  const cutoff = toTime(now) - DUPLICATE_REPORT_HOURS * HOUR_MS;
  const repeat = (point.statusReports || []).find(
    (r) => r.reporterKey === reporterKey && r.moderation !== 'rejected' && toTime(r.reportedAt) >= cutoff
  );
  if (repeat) {
    throw new LocatorError(
      'DUPLICATE_REPORT',
      `You already reported this point in the last ${DUPLICATE_REPORT_HOURS} hours. A moderator will review it.`,
      { existingReportId: repeat.id }
    );
  }
  const report = {
    id: `rep-${toTime(now).toString(36)}-${(point.statusReports || []).length + 1}`,
    status: input.status,
    note,
    reportedAt: now,
    moderation: 'pending',
    reporterKey,
  };
  const reports = [...(point.statusReports || []), report].slice(-MAX_REPORTS_KEPT);
  return { point: { ...point, statusReports: reports }, report };
}

function assertModerator(actor, point) {
  if (!actor || actor.role !== 'admin') {
    throw new LocatorError('FORBIDDEN', 'Only a moderator can change or confirm water point records.');
  }
  const scope = String(actor.jurisdiction || '*').trim().toLowerCase();
  if (scope !== '*' && scope !== normalizeText(point.ward) && scope !== String(point.ward).trim().toLowerCase()) {
    throw new LocatorError('OUT_OF_SCOPE', `Your moderation scope (${actor.jurisdiction}) does not cover ward ${point.ward}.`);
  }
}

/**
 * Moderator action on a point.
 *  - confirm: marks the point verified now and publishes it (needs an official source on file or in the call)
 *  - correct: applies field changes (needs reason and official source), keeps old values in history
 *  - reject: hides a suggestion (needs reason)
 */
export function moderatePoint(point, action, actor, payload = {}, { now = new Date().toISOString(), existingPoints = [] } = {}) {
  if (!point) throw new LocatorError('NOT_FOUND', 'Water point not found.');
  assertModerator(actor, point);
  if (!MODERATION_ACTIONS.includes(action)) {
    throw new LocatorError('VALIDATION_FAILED', `Action must be one of: ${MODERATION_ACTIONS.join(', ')}.`, [{ field: 'action', message: 'Unknown action.' }]);
  }
  const reason = clean(payload.reason, 300);
  if (reason.length < MIN_REASON_LENGTH) {
    throw new LocatorError('VALIDATION_FAILED', `A reason of at least ${MIN_REASON_LENGTH} characters is required.`, [
      { field: 'reason', message: `Reason must be at least ${MIN_REASON_LENGTH} characters.` },
    ]);
  }
  if (hasMarkup(reason)) {
    throw new LocatorError('VALIDATION_FAILED', 'Reason must not contain < or > characters.', [{ field: 'reason', message: 'Remove < and > characters.' }]);
  }

  if (action === 'reject') {
    const next = { ...point, reviewStatus: 'rejected' };
    return withHistory(next, historyEntry('rejected', actor, now, { reason }));
  }

  const errors = [];
  const source = checkOfficialSource(payload.officialSource ?? point.officialSource, errors, { required: true });
  if (errors.length) throw new LocatorError('VALIDATION_FAILED', 'An official source is required.', errors);

  if (action === 'confirm') {
    const next = { ...point, reviewStatus: 'published', officialSource: source, lastVerifiedAt: now };
    return withHistory(next, historyEntry('confirmed', actor, now, { reason, changes: { lastVerifiedAt: { from: point.lastVerifiedAt, to: now } } }));
  }

  // correct
  const requested = payload.changes && typeof payload.changes === 'object' ? payload.changes : {};
  const keys = Object.keys(requested);
  const unknown = keys.filter((k) => !EDITABLE_FIELDS.includes(k));
  if (!keys.length || unknown.length) {
    throw new LocatorError('VALIDATION_FAILED', unknown.length ? `These fields cannot be corrected: ${unknown.join(', ')}.` : 'No changes were given.', [
      { field: 'changes', message: unknown.length ? 'Unknown field.' : 'Give at least one field to correct.' },
    ]);
  }
  const merged = {
    name: point.name,
    ward: point.ward,
    locality: point.locality,
    lat: point.lat,
    lng: point.lng,
    sourceType: point.sourceType,
    hours: point.hours,
    accessibilityNotes: point.accessibilityNotes,
    officialSource: source,
    ...requested,
  };
  const checked = validatePointInput(merged, { requireOfficialSource: true });
  if (!checked.valid) throw new LocatorError('VALIDATION_FAILED', 'The corrected details are not valid.', checked.errors);
  const duplicates = findDuplicatePoints(existingPoints, checked.value, { ignoreId: point.id });
  if (duplicates.length) throw new LocatorError('DUPLICATE_POINT', 'The corrected details match another water point.', duplicates);

  const changes = {};
  for (const k of keys) {
    const from = point[k];
    const to = checked.value[k];
    if (JSON.stringify(from) !== JSON.stringify(to)) changes[k] = { from, to };
  }
  if (!Object.keys(changes).length) {
    throw new LocatorError('VALIDATION_FAILED', 'The corrections do not change anything.', [{ field: 'changes', message: 'No difference from the current record.' }]);
  }
  const next = { ...point, ...checked.value, reviewStatus: 'published', lastVerifiedAt: now };
  return withHistory(next, historyEntry('corrected', actor, now, { reason, changes }));
}

/** Approve or reject one citizen report. Only approved reports affect the public status. */
export function moderateReport(point, reportId, decision, actor, { now = new Date().toISOString(), reason = '' } = {}) {
  if (!point) throw new LocatorError('NOT_FOUND', 'Water point not found.');
  assertModerator(actor, point);
  if (!['approve', 'reject'].includes(decision)) {
    throw new LocatorError('VALIDATION_FAILED', 'Decision must be approve or reject.', [{ field: 'decision', message: 'Unknown decision.' }]);
  }
  const report = (point.statusReports || []).find((r) => r.id === reportId);
  if (!report) throw new LocatorError('NOT_FOUND', 'Report not found.');
  if (report.moderation !== 'pending') throw new LocatorError('ALREADY_REVIEWED', 'This report has already been reviewed.');
  const moderation = decision === 'approve' ? 'approved' : 'rejected';
  const next = {
    ...point,
    statusReports: point.statusReports.map((r) => (r.id === reportId ? { ...r, moderation } : r)),
  };
  return withHistory(next, historyEntry(`report_${moderation}`, actor, now, { reason, changes: { report: { id: reportId, status: report.status, moderation } } }));
}

/** True when the point is open at `now` (India Standard Time unless an offset is given). */
export function isOpenNow(hours, now = new Date().toISOString(), offsetMinutes = IST_OFFSET_MINUTES) {
  if (!hours) return null;
  if (hours.allDay) return true;
  const local = new Date(toTime(now) + offsetMinutes * 60 * 1000);
  const minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
  const [oh, om] = hours.open.split(':').map(Number);
  const [ch, cm] = hours.close.split(':').map(Number);
  return minutes >= oh * 60 + om && minutes < ch * 60 + cm;
}

/** How fresh the last verification is. */
export function verificationFreshness(point, now = new Date().toISOString()) {
  const t = point && point.lastVerifiedAt ? toTime(point.lastVerifiedAt) : NaN;
  if (Number.isNaN(t)) return { state: 'unverified', ageDays: null };
  const ageDays = Math.floor((toTime(now) - t) / DAY_MS);
  return { state: ageDays > STALE_AFTER_DAYS ? 'stale' : 'fresh', ageDays };
}

/** Public projection of one point: no reporter keys and no actor ids; rejected reports hidden. */
export function describePoint(point, now = new Date().toISOString()) {
  const t = toTime(now);
  const pending = (point.statusReports || []).filter((r) => r.moderation === 'pending').length;
  return {
    id: point.id,
    name: point.name,
    ward: point.ward,
    locality: point.locality || '',
    lat: point.lat,
    lng: point.lng,
    sourceType: point.sourceType,
    hours: point.hours,
    openNow: isOpenNow(point.hours, now),
    accessibilityNotes: point.accessibilityNotes || '',
    officialSource: point.officialSource || null,
    lastVerifiedAt: point.lastVerifiedAt || null,
    freshness: verificationFreshness(point, now),
    operational: getOperationalStatus(point, t),
    pendingReports: pending,
    history: (point.history || []).map((h) => ({
      id: h.id,
      at: h.at,
      action: h.action,
      actorRole: h.actorRole,
      reason: h.reason,
      changedFields: Object.keys(h.changes || {}),
    })),
  };
}

/** Search published points. Filters: ward, query, openNow, accessibleOnly, sourceType, near. */
export function searchPoints(points, filters = {}, now = new Date().toISOString()) {
  const wardKey = normalizeText(filters.ward);
  const q = normalizeText(filters.query);
  const rows = [];
  for (const p of points || []) {
    if (p.reviewStatus !== 'published') continue;
    if (wardKey && normalizeText(p.ward) !== wardKey) continue;
    if (filters.sourceType && p.sourceType !== filters.sourceType) continue;
    if (q && !normalizeText([p.name, p.locality, p.ward, p.sourceType].join(' ')).includes(q)) continue;
    if (filters.accessibleOnly && !normalizeText(p.accessibilityNotes)) continue;
    const view = describePoint(p, now);
    if (filters.openNow && view.openNow !== true) continue;
    if (filters.near && Number.isFinite(filters.near.lat) && Number.isFinite(filters.near.lng) && Number.isFinite(p.lat) && Number.isFinite(p.lng)) {
      view.distanceM = Math.round(distanceMetres(filters.near, p));
    }
    rows.push(view);
  }
  return rows.sort((a, b) =>
    a.distanceM !== undefined && b.distanceM !== undefined
      ? a.distanceM - b.distanceM
      : a.ward.localeCompare(b.ward) || a.name.localeCompare(b.name)
  );
}

/** Distinct ward names across published points, sorted. */
export function listWards(points) {
  return [...new Set((points || []).filter((p) => p.reviewStatus === 'published').map((p) => p.ward))].sort((a, b) => a.localeCompare(b));
}

/** Moderator queue: pending suggestions and pending reports, oldest first. */
export function buildModerationQueue(points) {
  const items = [];
  for (const p of points || []) {
    if (p.reviewStatus === 'pending') items.push({ kind: 'point', pointId: p.id, name: p.name, ward: p.ward, at: p.createdAt });
    for (const r of p.statusReports || []) {
      if (r.moderation === 'pending') items.push({ kind: 'report', pointId: p.id, reportId: r.id, name: p.name, ward: p.ward, status: r.status, note: r.note, at: r.reportedAt });
    }
  }
  return items.sort((a, b) => toTime(a.at) - toTime(b.at));
}

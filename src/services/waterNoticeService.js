import { isOfficialSource } from './correctionBannerService.js';

export const NOTICE_KINDS = [
  { id: 'outage', label: 'Supply interruption' },
  { id: 'restoration', label: 'Supply restored' },
  { id: 'quality', label: 'Water quality notice' },
];

/** A notice not re-issued within this time is flagged, even before it expires. */
export const STALE_HOURS = 48;

const HOUR = 3600000;
const text = (value) => (typeof value === 'string' ? value.trim() : '');
// A time without a zone would mean a different moment on every device.
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})$/;

export const timeOf = (value) => (TIMESTAMP.test(value || '') ? Date.parse(value) : Number.NaN);

export const areaKey = (area) => text(area).toLowerCase().replace(/\s+/g, ' ');

export function validateNotice(notice = {}, now = Date.now()) {
  const errors = [];
  if (!text(notice.id)) errors.push('The notice needs an identifier.');
  if (!text(notice.area)) errors.push('Name the affected area.');
  if (!NOTICE_KINDS.some((kind) => kind.id === notice.kind)) errors.push('Choose the kind of notice.');
  if (!text(notice.message)) errors.push('Copy the wording of the notice.');
  if (!text(notice.sourceName)) errors.push('Name the issuing office.');
  if (!isOfficialSource(notice.sourceUrl)) errors.push('Give an https link to a .gov.in or .nic.in source.');
  const issued = timeOf(notice.issuedAt);
  const expires = timeOf(notice.expiresAt);
  if (Number.isNaN(issued)) errors.push('Give the issue time with a time zone.');
  else if (issued > now) errors.push('The issue time cannot be in the future.');
  if (Number.isNaN(expires)) errors.push('Give the expiry time with a time zone.');
  else if (expires <= issued) errors.push('The notice must expire after it was issued.');
  return { ok: errors.length === 0, errors };
}

/** Adds a notice without editing earlier ones. A correction names the notice it replaces. */
export function addNotice(notices, notice, now = Date.now()) {
  const checked = validateNotice(notice, now);
  if (!checked.ok) return checked;
  if (notices.some((item) => item.id === notice.id)) {
    return { ok: false, errors: ['A notice with this identifier already exists.'] };
  }
  if (notice.corrects) {
    const target = notices.find((item) => item.id === notice.corrects);
    if (!target) return { ok: false, errors: ['The notice being corrected was not found.'] };
    if (new URL(target.sourceUrl).hostname !== new URL(notice.sourceUrl).hostname) {
      return { ok: false, errors: ['Only the same source site can correct its notice.'] };
    }
    if (timeOf(notice.issuedAt) <= timeOf(target.issuedAt)) {
      return { ok: false, errors: ['A correction must be issued after the notice it corrects.'] };
    }
  }
  return { ok: true, errors: [], notices: [...notices, { ...notice }] };
}

/**
 * Sorts notices into current, archived (expired or corrected) and rejected, and lists areas where
 * current notices from different sources do not agree. It draws no conclusion about water safety.
 */
export function buildBoard(notices = [], now = Date.now()) {
  const valid = [];
  const rejected = [];
  notices.forEach((notice) => {
    const checked = validateNotice(notice, now);
    if (checked.ok) valid.push(notice);
    else rejected.push({ notice, errors: checked.errors });
  });

  const correctedBy = new Map(valid.filter((n) => n.corrects).map((n) => [n.corrects, n.id]));
  const current = [];
  const archived = [];
  [...valid]
    .sort((a, b) => timeOf(b.issuedAt) - timeOf(a.issuedAt))
    .forEach((notice) => {
      if (correctedBy.has(notice.id)) archived.push({ ...notice, archivedBecause: 'corrected' });
      else if (timeOf(notice.expiresAt) <= now) archived.push({ ...notice, archivedBecause: 'expired' });
      else current.push({ ...notice, stale: now - timeOf(notice.issuedAt) > STALE_HOURS * HOUR });
    });

  return { current, archived, rejected, conflicts: findConflicts(current) };
}

/**
 * Different sources disagree when, for one area, one reports an interruption and another a
 * restoration, or two quality notices carry different wording.
 */
export function findConflicts(current) {
  const conflicts = [];
  current.forEach((a, i) => {
    current.slice(i + 1).forEach((b) => {
      if (areaKey(a.area) !== areaKey(b.area) || a.sourceUrl === b.sourceUrl) return;
      const supply = [a.kind, b.kind].sort().join() === 'outage,restoration';
      const quality = a.kind === 'quality' && b.kind === 'quality' && text(a.message) !== text(b.message);
      if (supply || quality) conflicts.push({ area: a.area, ids: [a.id, b.id] });
    });
  });
  return conflicts;
}

export const forArea = (items, query) => items.filter((item) => areaKey(item.area).includes(areaKey(query)));

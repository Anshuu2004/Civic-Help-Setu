import { isOfficialSource } from './correctionBannerService.js';

export const NOTICE_KINDS = [
  { id: 'delayed', label: 'Collection delayed' },
  { id: 'cancelled', label: 'Collection cancelled' },
  { id: 'rescheduled', label: 'Collection moved' },
  { id: 'resumed', label: 'Collection resumed' },
];

/** A notice older than this is flagged for checking, even before it expires. */
export const STALE_HOURS = 72;

const HOUR = 3600000;
const text = (value) => (typeof value === 'string' ? value.trim() : '');
// A time without a zone would mean a different moment on every device.
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})$/;

export const timeOf = (value) => (TIMESTAMP.test(value || '') ? Date.parse(value) : Number.NaN);
const areaKey = (area) => text(area).toLowerCase().replace(/\s+/g, ' ');

export function validateNotice(notice = {}, now = Date.now()) {
  const errors = [];
  if (!text(notice.id)) errors.push('The notice needs an identifier.');
  if (!text(notice.area)) errors.push('Name the affected area.');
  if (!NOTICE_KINDS.some((kind) => kind.id === notice.kind)) errors.push('Choose the kind of change.');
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

/**
 * Splits notices into current, expired and rejected, and lists areas where current notices do not
 * agree. Alternatives are passed through only as the notice states them; none are added here.
 */
export function buildBoard(notices = [], now = Date.now()) {
  const current = [];
  const expired = [];
  const rejected = [];
  [...notices]
    .sort((a, b) => (timeOf(b.issuedAt) || 0) - (timeOf(a.issuedAt) || 0))
    .forEach((notice) => {
      const checked = validateNotice(notice, now);
      if (!checked.ok) rejected.push({ notice, errors: checked.errors });
      else if (timeOf(notice.expiresAt) <= now) expired.push({ ...notice, expired: true });
      else {
        current.push({
          ...notice,
          alternative: text(notice.alternative),
          stale: now - timeOf(notice.issuedAt) > STALE_HOURS * HOUR,
        });
      }
    });
  return { current, expired, rejected, conflicts: findConflicts(current) };
}

/** One area has a conflict when current notices report different changes or different alternatives. */
export function findConflicts(current) {
  const byArea = new Map();
  current.forEach((notice) => {
    const key = areaKey(notice.area);
    byArea.set(key, [...(byArea.get(key) || []), notice]);
  });
  return [...byArea.values()]
    .filter((group) => {
      const kinds = new Set(group.map((notice) => notice.kind));
      const alternatives = new Set(group.map((notice) => text(notice.alternative)).filter(Boolean));
      return kinds.size > 1 || alternatives.size > 1;
    })
    .map((group) => ({ area: group[0].area, ids: group.map((notice) => notice.id) }));
}

export const forArea = (items, query) => items.filter((item) => areaKey(item.area).includes(areaKey(query)));

const PHONE_OR_ID = /(?:\d[\s-]?){10,}/;

/** Builds the text of a mismatch report. Nothing is sent or stored. */
export function mismatchReport({ area, date, observed } = {}, today, notice) {
  const errors = [];
  if (!text(area)) errors.push('Name your area.');
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? new Date(`${date}T00:00:00Z`) : null;
  if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    errors.push('Give the date you noticed the problem.');
  } else if (date > today) errors.push('The date cannot be in the future.');
  if (!text(observed)) errors.push('Describe what happened.');
  else if (PHONE_OR_ID.test(observed) || PHONE_OR_ID.test(area || '')) {
    errors.push('Remove phone or ID numbers.');
  }
  if (errors.length) return { ok: false, errors };
  const lines = [
    'Waste collection mismatch report',
    `Area: ${text(area)}`,
    `Date noticed: ${date}`,
    `What happened: ${text(observed)}`,
  ];
  if (notice) lines.push(`Notice it differs from: ${notice.sourceName}, ${notice.sourceUrl}`);
  return { ok: true, errors: [], text: lines.join('\n') };
}

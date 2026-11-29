/**
 * Document expiry calendar with reminders the citizen chooses.
 *
 * Only a document name, its expiry date and the reminder lead times are stored, on this device.
 * Document numbers are not asked for. Dates are compared as calendar days, so the result does not
 * change with the time of day or the time zone offset.
 */
import { buildIcsContent, escapeIcsText, formatIcsUtcTimestamp, parseIsoDate } from '../utils/icsText.js';
import { sanitizePlainText } from '../utils/safeContent.js';

export const EXPIRY_STORAGE_KEY = 'civic_document_expiry_v1';
export const EXPIRY_NAME_MAX = 60;
export const EXPIRY_LIMIT = 100;
export const LEAD_DAY_CHOICES = [1, 7, 15, 30, 60, 90, 180];
export const DEFAULT_LEAD_DAYS = [30, 7];

const DAY_MS = 24 * 60 * 60 * 1000;
// Long runs of digits are document or identity numbers, which this tool must not collect.
const LONG_NUMBER = /(?:\d[\s-]?){8,}/;

const toDayNumber = ({ year, month, day }) => Date.UTC(year, month - 1, day) / DAY_MS;

export const todayIso = (now = new Date()) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

export const normaliseLeadDays = (values) =>
  [...new Set((Array.isArray(values) ? values : []).map(Number))]
    .filter((n) => LEAD_DAY_CHOICES.includes(n))
    .sort((a, b) => b - a);

const isStoredEntry = (e) =>
  Boolean(e) && typeof e.id === 'string' && typeof e.name === 'string' && Boolean(parseIsoDate(e.expiryDate));

/** @returns {{ ok: boolean, documents: object[], error?: string }} */
export const loadExpiryDocuments = (storage = globalThis.localStorage) => {
  const failed = { ok: false, documents: [], error: 'Saved documents could not be read.' };
  try {
    const raw = storage?.getItem(EXPIRY_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return failed;
    return {
      ok: true,
      documents: parsed.filter(isStoredEntry).map((e) => ({
        id: e.id,
        name: sanitizePlainText(e.name, { max: EXPIRY_NAME_MAX, multiline: false }),
        expiryDate: e.expiryDate,
        leadDays: normaliseLeadDays(e.leadDays),
      })),
    };
  } catch {
    return failed;
  }
};

const save = (documents, storage) => {
  try {
    storage.setItem(EXPIRY_STORAGE_KEY, JSON.stringify(documents));
    return { ok: true, documents };
  } catch {
    return { ok: false, error: 'This browser could not save the change.' };
  }
};

export const addExpiryDocument = ({ name, expiryDate, leadDays }, storage = globalThis.localStorage) => {
  const text = sanitizePlainText(name, { max: EXPIRY_NAME_MAX, multiline: false }).trim();
  if (!text) return { ok: false, error: 'Name the document, for example "Driving licence".' };
  if (LONG_NUMBER.test(text)) return { ok: false, error: 'Leave document numbers out of the name.' };
  if (!parseIsoDate(expiryDate)) return { ok: false, error: 'Choose a valid expiry date.' };
  const days = normaliseLeadDays(leadDays);
  if (days.length === 0) return { ok: false, error: 'Choose at least one reminder.' };
  const current = loadExpiryDocuments(storage);
  if (!current.ok) return current;
  if (current.documents.length >= EXPIRY_LIMIT) return { ok: false, error: 'Document limit reached.' };
  const entry = {
    id: `doc-${Date.now().toString(36)}-${current.documents.length}`,
    name: text,
    expiryDate,
    leadDays: days,
  };
  return save([...current.documents, entry], storage);
};

export const removeExpiryDocument = (id, storage = globalThis.localStorage) => {
  const current = loadExpiryDocuments(storage);
  if (!current.ok) return current;
  return save(
    current.documents.filter((d) => d.id !== id),
    storage
  );
};

/** Adds days left and a state of "expired", "due" (a chosen reminder has started) or "later". */
export const describeDocument = (doc, today = todayIso()) => {
  const daysLeft = toDayNumber(parseIsoDate(doc.expiryDate)) - toDayNumber(parseIsoDate(today));
  const widest = Math.max(...doc.leadDays, 0);
  let state = 'later';
  if (daysLeft < 0) state = 'expired';
  else if (daysLeft <= widest) state = 'due';
  return { ...doc, daysLeft, state };
};

/** Documents grouped by expiry month, soonest first. */
export const buildExpiryCalendar = (documents, today = todayIso()) => {
  const months = new Map();
  [...documents]
    .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate) || a.name.localeCompare(b.name))
    .forEach((doc) => {
      const month = doc.expiryDate.slice(0, 7);
      if (!months.has(month)) months.set(month, []);
      months.get(month).push(describeDocument(doc, today));
    });
  return [...months].map(([month, items]) => ({ month, items }));
};

const compactDate = (date) => date.toISOString().slice(0, 10).replace(/-/g, '');

/** One all-day event per document, with an alarm for each chosen lead time. */
export const buildExpiryIcs = (documents, now = new Date()) => {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Civic Help Setu//Document Expiry Calendar//EN'];
  documents.forEach((doc) => {
    const { year, month, day } = parseIsoDate(doc.expiryDate);
    const start = new Date(Date.UTC(year, month - 1, day));
    const title = escapeIcsText(`${doc.name} expires`);
    lines.push(
      'BEGIN:VEVENT',
      `UID:${doc.id}@civic-help-setu`,
      `DTSTAMP:${formatIcsUtcTimestamp(now)}`,
      `DTSTART;VALUE=DATE:${compactDate(start)}`,
      // DTEND is exclusive for all-day events.
      `DTEND;VALUE=DATE:${compactDate(new Date(start.getTime() + DAY_MS))}`,
      `SUMMARY:${title}`
    );
    doc.leadDays.forEach((days) => {
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${title}`, `TRIGGER:-P${days}D`, 'END:VALARM');
    });
    lines.push('END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  return buildIcsContent(lines);
};

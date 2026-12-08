/**
 * Privacy-conscious document expiry calendar.
 * Stores only document names, dates and reminder preferences in local storage.
 */
import { buildIcsContent, formatIcsUtcTimestamp, parseIsoDate } from '../utils/icsText.js';
import { sanitizePlainText } from '../utils/safeContent.js';

export const EXPIRY_STORAGE_KEY = 'civic_document_expiry_v1';
export const EXPIRY_NAME_MAX = 60;
export const EXPIRY_LIMIT = 100;
export const LEAD_DAY_CHOICES = [1, 7, 15, 30, 60, 90, 180];
export const DEFAULT_LEAD_DAYS = [30, 7];
const DAY_MS = 86400000;
const LONG_NUMBER = /(?:\\d[\\s-]?){8,}/;

const localStorageOrNull = () => {
  try { return globalThis.localStorage ?? null; } catch { return null; }
};
const dayNumber = (date) => Date.UTC(date.year, date.month - 1, date.day) / DAY_MS;
export const todayIso = (now = new Date()) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
export const normaliseLeadDays = (values) =>
  [...new Set((Array.isArray(values) ? values : []).map(Number))]
    .filter((n) => LEAD_DAY_CHOICES.includes(n)).sort((a, b) => b - a);

const validEntry = (entry) => Boolean(entry) && typeof entry.id === 'string' &&
  typeof entry.name === 'string' && Boolean(parseIsoDate(entry.expiryDate));

export const loadExpiryDocuments = (storage = localStorageOrNull()) => {
  const failed = { ok: false, documents: [], error: 'Saved documents could not be read.' };
  try {
    if (!storage) return failed;
    const raw = storage.getItem(EXPIRY_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return failed;
    return { ok: true, documents: parsed.filter(validEntry).map((entry) => ({
      id: entry.id,
      name: sanitizePlainText(entry.name, { max: EXPIRY_NAME_MAX, multiline: false }),
      expiryDate: entry.expiryDate,
      leadDays: normaliseLeadDays(entry.leadDays),
    })) };
  } catch { return failed; }
};

const save = (documents, storage) => {
  try {
    if (!storage) return { ok: false, error: 'This browser could not save the change.' };
    storage.setItem(EXPIRY_STORAGE_KEY, JSON.stringify(documents));
    return { ok: true, documents };
  } catch { return { ok: false, error: 'This browser could not save the change.' }; }
};

export const addExpiryDocument = ({ name, expiryDate, leadDays }, storage = localStorageOrNull()) => {
  const text = sanitizePlainText(name, { max: EXPIRY_NAME_MAX, multiline: false }).trim();
  if (!text) return { ok: false, error: 'Name the document, for example "Driving licence".' };
  if (LONG_NUMBER.test(text)) return { ok: false, error: 'Leave document numbers out of the name.' };
  const parsedDate = parseIsoDate(expiryDate);
  if (!parsedDate || !/^\\d{4}-\\d{2}-\\d{2}$/.test(expiryDate)) return { ok: false, error: 'Choose a valid expiry date.' };
  const days = normaliseLeadDays(leadDays);
  if (!days.length) return { ok: false, error: 'Choose at least one reminder.' };
  const current = loadExpiryDocuments(storage);
  if (!current.ok) return current;
  if (current.documents.length >= EXPIRY_LIMIT) return { ok: false, error: 'Document limit reached.' };
  const entry = { id: `doc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, name: text, expiryDate, leadDays: days };
  return save([...current.documents, entry], storage);
};

export const removeExpiryDocument = (id, storage = localStorageOrNull()) => {
  const current = loadExpiryDocuments(storage);
  if (!current.ok) return current;
  return save(current.documents.filter((doc) => doc.id !== id), storage);
};

export const describeDocument = (doc, today = todayIso()) => {
  const expiry = parseIsoDate(doc.expiryDate);
  const current = parseIsoDate(today);
  if (!expiry || !current) return { ...doc, daysLeft: NaN, state: 'later' };
  const daysLeft = dayNumber(expiry) - dayNumber(current);
  const state = daysLeft < 0 ? 'expired' : daysLeft <= Math.max(...doc.leadDays, 0) ? 'due' : 'later';
  return { ...doc, daysLeft, state };
};

export const buildExpiryCalendar = (documents, today = todayIso()) => {
  const groups = new Map();
  [...documents].sort((a, b) => a.expiryDate.localeCompare(b.expiryDate) || a.name.localeCompare(b.name))
    .forEach((doc) => {
      const month = doc.expiryDate.slice(0, 7);
      if (!groups.has(month)) groups.set(month, []);
      groups.get(month).push(describeDocument(doc, today));
    });
  return [...groups].map(([month, items]) => ({ month, items }));
};

const compactDate = (date) => date.toISOString().slice(0, 10).replace(/-/g, '');
const escapeIcs = (value) => String(value).replace(/\\\\/g, '\\\\\\\\').replace(/\n/g, '\\\\n').replace(/,/g, '\\\\,').replace(/;/g, '\\\\;');

export const buildExpiryIcs = (documents, now = new Date()) => {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Civic Help Setu//Document Expiry Calendar//EN'];
  documents.forEach((doc) => {
    const date = parseIsoDate(doc.expiryDate);
    if (!date) return;
    const start = new Date(Date.UTC(date.year, date.month - 1, date.day));
    const summary = escapeIcs(`${doc.name} expires`);
    lines.push('BEGIN:VEVENT', `UID:${doc.id}@civic-help-setu`, `DTSTAMP:${formatIcsUtcTimestamp(now)}`,
      `DTSTART;VALUE=DATE:${compactDate(start)}`, `DTEND;VALUE=DATE:${compactDate(new Date(start.getTime() + DAY_MS))}`,
      `SUMMARY:${summary}`);
    normaliseLeadDays(doc.leadDays).forEach((days) =>
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${summary}`, `TRIGGER:-P${days}D`, 'END:VALARM'));
    lines.push('END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  return buildIcsContent(lines);
};

/** Legacy class API retained for existing callers/tests. */
export class DocumentExpiryCalendarService {
  constructor() { this.documents = new Map(); }
  registerDocument(data = {}) {
    const { documentName, issuingAuthority, expiryDate, reminderDaysBefore = [60, 30, 7],
      renewalPortalUrl = 'https://parivahan.gov.in' } = data;
    if (!documentName || !expiryDate) throw new Error('documentName and expiryDate are required.');
    const docId = `DOC-EXP-${Math.random().toString(16).slice(2, 14).toUpperCase().padEnd(12, '0')}`;
    const entry = { docId, documentName, issuingAuthority: issuingAuthority || 'State / Central Department',
      expiryDate, reminderDaysBefore, renewalPortalUrl, createdAt: new Date().toISOString() };
    this.documents.set(docId, entry);
    return entry;
  }
  evaluateReminders(currentDate = new Date()) {
    const today = new Date(currentDate);
    const day = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
    const alerts = [];
    for (const doc of this.documents.values()) {
      const expiry = parseIsoDate(doc.expiryDate);
      if (!expiry) continue;
      const days = dayNumber(expiry) - day / DAY_MS;
      const status = days < 0 ? 'EXPIRED' :
        (doc.reminderDaysBefore.some((threshold) => days <= threshold) || days <= 7) ? 'RENEWAL_DUE' : null;
      if (status) alerts.push({ docId: doc.docId, documentName: doc.documentName, status,
        message: status === 'EXPIRED' ? `${doc.documentName} expired ${Math.abs(days)} days ago. Immediate renewal required.` :
          `${doc.documentName} expires in ${days} days. Begin renewal workflow.`,
        daysRemaining: days, renewalPortalUrl: doc.renewalPortalUrl });
    }
    return alerts;
  }
}

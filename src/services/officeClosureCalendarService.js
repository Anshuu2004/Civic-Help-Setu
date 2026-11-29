/**
 * Public service holiday and closure calendar.
 *
 * Only the three national holidays with a fixed date are built in. Festival, state and local office
 * holidays change every year and by place, so they are never guessed: the citizen can add them from
 * their office notice, and those entries are always labelled as their own. A date with no entry is
 * "not known", never "open".
 */
import { parseIsoDate } from '../utils/icsText.js';
import { sanitizePlainText } from '../utils/safeContent.js';

export const CLOSURE_STORAGE_KEY = 'civic_office_closures_v1';
export const CLOSURE_LABEL_MAX = 80;
export const CLOSURE_LIMIT = 200;

export const NATIONAL_HOLIDAY_SOURCE = {
  name: 'National holidays of India',
  url: 'https://www.india.gov.in/',
  lastVerified: '2026-11-29',
};

const NATIONAL_HOLIDAYS = [
  { monthDay: '01-26', label: 'Republic Day' },
  { monthDay: '08-15', label: 'Independence Day' },
  { monthDay: '10-02', label: 'Gandhi Jayanti' },
];

export const nationalHolidaysForYear = (year) => {
  if (!Number.isInteger(year) || year < 1950 || year > 9999) return [];
  return NATIONAL_HOLIDAYS.map((h) => ({
    id: `national-${year}-${h.monthDay}`,
    date: `${year}-${h.monthDay}`,
    label: h.label,
    origin: 'national',
  }));
};

const isStoredEntry = (entry) =>
  Boolean(entry) &&
  typeof entry.id === 'string' &&
  typeof entry.label === 'string' &&
  typeof entry.date === 'string' &&
  Boolean(parseIsoDate(entry.date));

/** @returns {{ ok: boolean, closures: object[], error?: string }} */
export const loadUserClosures = (storage = globalThis.localStorage) => {
  try {
    const raw = storage?.getItem(CLOSURE_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return { ok: false, closures: [], error: 'Saved closures could not be read.' };
    const closures = parsed.filter(isStoredEntry).map((e) => ({
      id: e.id,
      date: e.date,
      label: sanitizePlainText(e.label, { max: CLOSURE_LABEL_MAX, multiline: false }),
      origin: 'user',
    }));
    return { ok: true, closures };
  } catch {
    return { ok: false, closures: [], error: 'Saved closures could not be read.' };
  }
};

const save = (closures, storage) => {
  try {
    storage.setItem(CLOSURE_STORAGE_KEY, JSON.stringify(closures));
    return { ok: true, closures };
  } catch {
    return { ok: false, error: 'This browser could not save the closure.' };
  }
};

export const addUserClosure = ({ date, label }, storage = globalThis.localStorage) => {
  if (!parseIsoDate(date)) return { ok: false, error: 'Choose a valid date.' };
  const text = sanitizePlainText(label, { max: CLOSURE_LABEL_MAX, multiline: false }).trim();
  if (!text) return { ok: false, error: 'Describe the closure, for example "Local election".' };
  const current = loadUserClosures(storage);
  if (!current.ok) return current;
  if (current.closures.length >= CLOSURE_LIMIT) return { ok: false, error: 'Closure limit reached. Remove an old one.' };
  if (current.closures.some((c) => c.date === date && c.label.toLowerCase() === text.toLowerCase())) {
    return { ok: false, error: 'That closure is already on your calendar.' };
  }
  const entry = { id: `user-${date}-${Date.now().toString(36)}`, date, label: text, origin: 'user' };
  return save([...current.closures, entry], storage);
};

export const removeUserClosure = (id, storage = globalThis.localStorage) => {
  const current = loadUserClosures(storage);
  if (!current.ok) return current;
  return save(
    current.closures.filter((c) => c.id !== id),
    storage
  );
};

export const closuresForYear = (year, userClosures = []) =>
  [...nationalHolidaysForYear(year), ...userClosures.filter((c) => c.date.startsWith(`${year}-`))].sort(
    (a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label)
  );

/** @returns {{ ok: boolean, status?: 'closed'|'not-known', entries?: object[], error?: string }} */
export const checkDate = (date, userClosures = []) => {
  const parsed = parseIsoDate(date);
  if (!parsed) return { ok: false, error: 'Choose a valid date.' };
  const entries = closuresForYear(parsed.year, userClosures).filter((c) => c.date === date);
  return { ok: true, status: entries.length ? 'closed' : 'not-known', entries };
};

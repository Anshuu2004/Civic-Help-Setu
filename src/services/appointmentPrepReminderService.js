/**
 * Local appointment preparation reminder service (#1941).
 *
 * Stores reminders strictly in this browser's localStorage. Does not send
 * notifications or transmit data over the network.
 */

import { parseIsoDate } from '../utils/icsText.js';
import { sanitizePlainText } from '../utils/safeContent.js';

export const APPOINTMENT_REMINDER_STORAGE_KEY = 'civic_appointment_prep_reminders_v1';
export const MAX_REMINDERS_PER_BROWSER = 100;
export const MAX_REMINDER_NOTES_LENGTH = 500;
export const DEFAULT_TIMEZONE = 'Asia/Kolkata';

export const COMMON_TIMEZONES = [
  'Asia/Kolkata',
  'UTC',
  'Asia/Dubai',
  'Asia/Singapore',
  'Europe/London',
  'America/New_York',
];

export const STORAGE_DISCLOSURE =
  'Saved locally in this browser on this device only. No notifications are sent and no data is transmitted.';

const DAY_MS = 86400000;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

const getDefaultStorage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

export const isValidTimeZone = (timeZone) => {
  if (typeof timeZone !== 'string' || !timeZone.trim()) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timeZone.trim() });
    return true;
  } catch {
    return false;
  }
};

export const getLocalTimeZone = () => {
  try {
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return isValidTimeZone(detected) ? detected : DEFAULT_TIMEZONE;
  } catch {
    return DEFAULT_TIMEZONE;
  }
};

export const getTimezoneChoices = (currentTimeZone = '') => {
  const choices = [getLocalTimeZone()];
  if (isValidTimeZone(currentTimeZone)) {
    choices.push(currentTimeZone.trim());
  }
  choices.push(...COMMON_TIMEZONES);
  return [...new Set(choices)];
};

export const parseReminderDate = (value) => {
  const parsed = parseIsoDate(value);
  if (!parsed) return null;
  if (parsed.year < 1900 || parsed.year > 2100) return null;
  return parsed;
};

export const parseReminderTime = (value) => {
  if (value === null || value === undefined || value === '') {
    return { ok: true, value: '' };
  }
  if (typeof value !== 'string') {
    return { ok: false, error: 'Enter a valid 24-hour time (HH:MM), or leave it blank.' };
  }
  const trimmed = value.trim();
  if (!trimmed) return { ok: true, value: '' };
  if (!TIME_PATTERN.test(trimmed)) {
    return { ok: false, error: 'Enter a valid 24-hour time (HH:MM), or leave it blank.' };
  }
  return { ok: true, value: trimmed };
};

const calendarDayNumber = (dateStr) => {
  const parsed = parseReminderDate(dateStr);
  if (!parsed) return null;
  return Date.UTC(parsed.year, parsed.month - 1, parsed.day) / DAY_MS;
};

export const getTodayInTimeZone = (timeZone = getLocalTimeZone(), now = new Date()) => {
  const safeZone = isValidTimeZone(timeZone) ? timeZone.trim() : DEFAULT_TIMEZONE;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const year = parts.find((part) => part.type === 'year')?.value;
  const month = parts.find((part) => part.type === 'month')?.value;
  const day = parts.find((part) => part.type === 'day')?.value;
  return `${year}-${month}-${day}`;
};

export const getTimeZoneAbbreviation = (timeZone, dateStr) => {
  const safeZone = isValidTimeZone(timeZone) ? timeZone.trim() : DEFAULT_TIMEZONE;
  const parsed = parseReminderDate(dateStr);
  const anchor = parsed
    ? new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day, 12, 0, 0))
    : new Date();

  try {
    const parts = new Intl.DateTimeFormat('en-IN', {
      timeZone: safeZone,
      timeZoneName: 'short',
    }).formatToParts(anchor);
    const abbr = parts.find((part) => part.type === 'timeZoneName')?.value;
    if (abbr && abbr !== safeZone) {
      return `${safeZone} (${abbr})`;
    }
  } catch {
    // Fall back to the IANA zone name below.
  }
  return safeZone;
};

export const validateAppointmentReminderInput = (input = {}, options = {}) => {
  const fieldErrors = {};
  const errors = [];

  const addError = (field, message) => {
    if (!fieldErrors[field]) fieldErrors[field] = message;
    errors.push(message);
  };

  const serviceId = typeof input.serviceId === 'string' ? input.serviceId.trim() : '';
  if (!serviceId) {
    addError('serviceId', 'Choose a civic service before setting a reminder.');
  }

  const serviceName = sanitizePlainText(input.serviceName || serviceId, {
    max: 160,
    multiline: false,
  });

  const rawTimeZone = typeof input.timezone === 'string' ? input.timezone.trim() : '';
  const timezone = rawTimeZone || getLocalTimeZone();
  if (!isValidTimeZone(timezone)) {
    addError('timezone', 'Select a valid timezone.');
  }

  const rawDate = typeof input.date === 'string' ? input.date.trim() : '';
  const parsedDate = parseReminderDate(rawDate);
  if (!rawDate) {
    addError('date', 'Appointment date is required.');
  } else if (!parsedDate) {
    addError('date', 'Enter a valid calendar date (YYYY-MM-DD).');
  } else if (!options.allowPast) {
    const effectiveZone = isValidTimeZone(timezone) ? timezone : getLocalTimeZone();
    const today = options.today || getTodayInTimeZone(effectiveZone, options.now);
    const targetDay = calendarDayNumber(rawDate);
    const todayDay = calendarDayNumber(today);
    if (todayDay !== null && targetDay !== null && targetDay < todayDay) {
      addError('date', 'Appointment date cannot be in the past.');
    }
  }

  const timeCheck = parseReminderTime(input.time);
  if (!timeCheck.ok) {
    addError('time', timeCheck.error);
  }

  const rawNotes = typeof input.notes === 'string' ? input.notes : '';
  const cleanNotes = sanitizePlainText(rawNotes, {
    max: MAX_REMINDER_NOTES_LENGTH + 1,
    multiline: true,
  });
  if (cleanNotes.length > MAX_REMINDER_NOTES_LENGTH) {
    addError(
      'notes',
      `Preparation notes must be ${MAX_REMINDER_NOTES_LENGTH} characters or fewer.`
    );
  }

  if (errors.length > 0) {
    return { ok: false, errors, fieldErrors };
  }

  return {
    ok: true,
    errors: [],
    fieldErrors: {},
    value: {
      serviceId,
      serviceName,
      date: rawDate,
      time: timeCheck.value,
      timezone,
      notes: cleanNotes.slice(0, MAX_REMINDER_NOTES_LENGTH),
    },
  };
};

export const formatReminderDate = (dateStr, locale = 'en-IN') => {
  const parsed = parseReminderDate(dateStr);
  if (!parsed) return dateStr || '';
  const utcDate = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day));
  return new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(utcDate);
};

export const formatReminderTime = (timeStr, locale = 'en-IN') => {
  const checked = parseReminderTime(timeStr);
  if (!checked.ok || !checked.value) return '';
  const [hour, minute] = checked.value.split(':').map(Number);
  const utcTime = new Date(Date.UTC(2026, 0, 1, hour, minute));
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'UTC',
  }).format(utcTime);
};

export const describeReminderTiming = (reminder, options = {}) => {
  const targetDay = calendarDayNumber(reminder?.date);
  if (targetDay === null) return '';
  const effectiveZone = isValidTimeZone(reminder?.timezone)
    ? reminder.timezone
    : getLocalTimeZone();
  const todayStr = options.today || getTodayInTimeZone(effectiveZone, options.now);
  const todayDay = calendarDayNumber(todayStr);
  if (todayDay === null) return '';

  const diff = targetDay - todayDay;
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff > 1) return `In ${diff} days`;
  if (diff === -1) return '1 day ago';
  return `${Math.abs(diff)} days ago`;
};

export const formatReminderDisplay = (reminder, options = {}) => {
  const locale = options.locale || 'en-IN';
  const dateLabel = formatReminderDate(reminder?.date, locale);
  const formattedTime = formatReminderTime(reminder?.time, locale);
  const timeLabel = formattedTime || 'No specific time (all day)';
  const timezoneLabel = getTimeZoneAbbreviation(reminder?.timezone, reminder?.date);
  const timingLabel = describeReminderTiming(reminder, options);

  return {
    dateLabel,
    timeLabel,
    timezoneLabel,
    timingLabel,
    summary: `${dateLabel} · ${timeLabel} · ${timezoneLabel}`,
  };
};

const normalizeStoredReminder = (entry) => {
  if (!entry || typeof entry !== 'object') return null;
  if (typeof entry.id !== 'string' || !entry.id.trim()) return null;
  if (typeof entry.serviceId !== 'string' || !entry.serviceId.trim()) return null;
  if (!parseReminderDate(entry.date)) return null;

  const timeResult = parseReminderTime(entry.time || '');
  if (!timeResult.ok) return null;

  const timezone = isValidTimeZone(entry.timezone) ? entry.timezone.trim() : getLocalTimeZone();

  return {
    id: entry.id.trim(),
    serviceId: entry.serviceId.trim(),
    serviceName: sanitizePlainText(entry.serviceName || entry.serviceId, {
      max: 160,
      multiline: false,
    }),
    date: entry.date.trim(),
    time: timeResult.value,
    timezone,
    notes: sanitizePlainText(entry.notes || '', {
      max: MAX_REMINDER_NOTES_LENGTH,
      multiline: true,
    }),
    createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : '',
    updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : '',
  };
};

const sortReminders = (list) =>
  [...list].sort((a, b) => {
    const byDate = a.date.localeCompare(b.date);
    if (byDate !== 0) return byDate;
    return (a.time || '99:99').localeCompare(b.time || '99:99');
  });

const readAllFromStorage = (storage) => {
  if (!storage || typeof storage.getItem !== 'function') {
    return {
      ok: false,
      problem: 'unavailable',
      reminders: [],
      error: 'Browser storage is unavailable, so reminders cannot be loaded or saved.',
    };
  }

  let raw;
  try {
    raw = storage.getItem(APPOINTMENT_REMINDER_STORAGE_KEY);
  } catch {
    return {
      ok: false,
      problem: 'unavailable',
      reminders: [],
      error: 'Browser storage blocked access to saved reminders.',
    };
  }

  if (!raw) {
    return { ok: true, problem: null, reminders: [], skipped: 0 };
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      ok: false,
      problem: 'unreadable',
      reminders: [],
      error: 'Saved reminders in this browser could not be read. Your existing data was left untouched.',
    };
  }

  if (!Array.isArray(parsed)) {
    return {
      ok: false,
      problem: 'unreadable',
      reminders: [],
      error: 'Saved reminders in this browser have an unexpected format. Your existing data was left untouched.',
    };
  }

  const reminders = [];
  let skipped = 0;
  for (const entry of parsed) {
    const normalized = normalizeStoredReminder(entry);
    if (normalized) reminders.push(normalized);
    else skipped += 1;
  }

  return {
    ok: true,
    problem: null,
    reminders: sortReminders(reminders),
    skipped,
  };
};

const writeAllToStorage = (reminders, storage) => {
  if (!storage || typeof storage.setItem !== 'function') {
    return {
      ok: false,
      problem: 'unavailable',
      error: 'Browser storage is unavailable, so the reminder could not be saved.',
    };
  }

  try {
    if (reminders.length === 0 && typeof storage.removeItem === 'function') {
      storage.removeItem(APPOINTMENT_REMINDER_STORAGE_KEY);
    } else {
      storage.setItem(APPOINTMENT_REMINDER_STORAGE_KEY, JSON.stringify(reminders));
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      problem: 'write_failed',
      error:
        'Could not save your reminder in browser storage. Free up storage or allow site data and try again.',
    };
  }
};

export const loadAppointmentReminders = (
  storage = getDefaultStorage(),
  serviceId = null
) => {
  const result = readAllFromStorage(storage);
  if (!result.ok) return result;
  const filtered = serviceId
    ? result.reminders.filter((item) => item.serviceId === serviceId)
    : result.reminders;
  return {
    ok: true,
    problem: null,
    reminders: filtered,
    skipped: result.skipped,
  };
};

const createReminderId = () =>
  `appt_rem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

export const createAppointmentReminder = (
  input,
  storage = getDefaultStorage(),
  options = {}
) => {
  const validation = validateAppointmentReminderInput(input, options);
  if (!validation.ok) {
    return {
      ok: false,
      problem: 'validation',
      errors: validation.errors,
      fieldErrors: validation.fieldErrors,
    };
  }

  const current = readAllFromStorage(storage);
  if (!current.ok) {
    return {
      ok: false,
      problem: current.problem,
      errors: [current.error],
      fieldErrors: {},
    };
  }

  if (current.reminders.length >= MAX_REMINDERS_PER_BROWSER) {
    const msg = `Reminder limit (${MAX_REMINDERS_PER_BROWSER}) reached. Delete an older reminder first.`;
    return {
      ok: false,
      problem: 'limit',
      errors: [msg],
      fieldErrors: {},
    };
  }

  const nowIso = (options.now || new Date()).toISOString();
  const reminder = {
    id: createReminderId(),
    ...validation.value,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const nextAll = sortReminders([...current.reminders, reminder]);
  const writeResult = writeAllToStorage(nextAll, storage);
  if (!writeResult.ok) {
    return {
      ok: false,
      problem: writeResult.problem,
      errors: [writeResult.error],
      fieldErrors: {},
    };
  }

  const serviceReminders = nextAll.filter((item) => item.serviceId === reminder.serviceId);
  return { ok: true, reminder, reminders: serviceReminders };
};

export const updateAppointmentReminder = (
  id,
  input,
  storage = getDefaultStorage(),
  options = {}
) => {
  if (typeof id !== 'string' || !id.trim()) {
    return {
      ok: false,
      problem: 'not_found',
      errors: ['Reminder could not be found.'],
      fieldErrors: {},
    };
  }

  const validation = validateAppointmentReminderInput(input, options);
  if (!validation.ok) {
    return {
      ok: false,
      problem: 'validation',
      errors: validation.errors,
      fieldErrors: validation.fieldErrors,
    };
  }

  const current = readAllFromStorage(storage);
  if (!current.ok) {
    return {
      ok: false,
      problem: current.problem,
      errors: [current.error],
      fieldErrors: {},
    };
  }

  const existing = current.reminders.find((item) => item.id === id);
  if (!existing) {
    return {
      ok: false,
      problem: 'not_found',
      errors: ['Reminder could not be found.'],
      fieldErrors: {},
    };
  }

  const updated = {
    ...existing,
    ...validation.value,
    id: existing.id,
    createdAt: existing.createdAt,
    updatedAt: (options.now || new Date()).toISOString(),
  };

  const nextAll = sortReminders(
    current.reminders.map((item) => (item.id === id ? updated : item))
  );
  const writeResult = writeAllToStorage(nextAll, storage);
  if (!writeResult.ok) {
    return {
      ok: false,
      problem: writeResult.problem,
      errors: [writeResult.error],
      fieldErrors: {},
    };
  }

  const serviceReminders = nextAll.filter((item) => item.serviceId === updated.serviceId);
  return { ok: true, reminder: updated, reminders: serviceReminders };
};

export const deleteAppointmentReminder = (
  id,
  storage = getDefaultStorage(),
  serviceId = null
) => {
  if (typeof id !== 'string' || !id.trim()) {
    return {
      ok: false,
      problem: 'not_found',
      errors: ['Reminder could not be found.'],
    };
  }

  const current = readAllFromStorage(storage);
  if (!current.ok) {
    return {
      ok: false,
      problem: current.problem,
      errors: [current.error],
    };
  }

  const target = current.reminders.find((item) => item.id === id);
  if (!target) {
    return {
      ok: false,
      problem: 'not_found',
      errors: ['Reminder could not be found.'],
    };
  }

  const nextAll = current.reminders.filter((item) => item.id !== id);
  const writeResult = writeAllToStorage(nextAll, storage);
  if (!writeResult.ok) {
    return {
      ok: false,
      problem: writeResult.problem,
      errors: [writeResult.error],
    };
  }

  const effectiveServiceId = serviceId || target.serviceId;
  const serviceReminders = effectiveServiceId
    ? nextAll.filter((item) => item.serviceId === effectiveServiceId)
    : nextAll;

  return { ok: true, deletedId: id, reminders: serviceReminders };
};

export const clearUnreadableReminderStorage = (storage = getDefaultStorage()) => {
  if (!storage) {
    return {
      ok: false,
      error: 'Browser storage is unavailable.',
    };
  }
  try {
    if (typeof storage.removeItem === 'function') {
      storage.removeItem(APPOINTMENT_REMINDER_STORAGE_KEY);
    } else if (typeof storage.setItem === 'function') {
      storage.setItem(APPOINTMENT_REMINDER_STORAGE_KEY, '[]');
    } else {
      return { ok: false, error: 'Browser storage cannot be cleared.' };
    }
    return { ok: true, reminders: [] };
  } catch {
    return { ok: false, error: 'Could not clear unreadable reminder data from browser storage.' };
  }
};

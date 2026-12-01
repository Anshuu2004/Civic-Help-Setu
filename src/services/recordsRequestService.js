/**
 * Records (RTI) request tracker (#1907).
 *
 * Keeps the authority, reference number and dates of requests a resident has filed, works out the
 * statutory dates from src/data/rtiStatutoryTimelineData.js and stores everything in this browser
 * only. The text of a request is never asked for or stored, and fields that are not on the list
 * below are dropped on save, load and import.
 */
import { RTI_STATUTORY_CITATIONS, RTI_STATUTORY_RULES } from '../data/rtiStatutoryTimelineData.js';
import { redactPersonalData } from '../utils/dataMinimization.js';

export const STORAGE_KEY = 'civic_records_requests_v1';
export const EXPORT_FORMAT = 'civic-records-requests';
export const EXPORT_VERSION = 1;
export const MAX_REQUESTS = 200;
export const REMINDER_LEAD_DAYS = [1, 3, 7, 14];
// Already listed as an official source for RTI in src/data/services.js.
export const RTI_ONLINE_PORTAL = 'https://rtionline.gov.in';

const LIMITS = { agency: 120, reference: 60, label: 80 };
const REFERENCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9/._ -]*$/;
const DAY = 86400000;

const text = (value) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '');

/** Days since 1970 for a real YYYY-MM-DD date, otherwise null. */
export function dayNumber(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return null;
  const time = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== value) return null;
  return time / DAY;
}

export const addDays = (value, days) => new Date((dayNumber(value) + days) * DAY).toISOString().slice(0, 10);

/** Today's date on this device as YYYY-MM-DD (not UTC, so late evening in India is still today). */
export function localDate(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const hasPersonalData = (value) => redactPersonalData(value) !== value;

function checkDate(value, label, { required, notBefore, notBeforeLabel, today }, errors) {
  if (!value) {
    if (required) errors.push(`${label} is required.`);
    return null;
  }
  const day = dayNumber(value);
  if (day === null) errors.push(`${label} must be a real date.`);
  else if (day > dayNumber(today)) errors.push(`${label} cannot be in the future.`);
  else if (notBefore && day < dayNumber(notBefore)) errors.push(`${label} cannot be before ${notBeforeLabel}.`);
  else return value;
  return null;
}

/**
 * Checks one request and returns it with only the stored fields. Unknown fields (for example the
 * text of the request or the applicant's name) are not copied.
 */
export function validateRequest(input = {}, today) {
  const errors = [];
  const agency = text(input.agency);
  const reference = text(input.reference);
  const label = text(input.label);

  if (!agency) errors.push('Public authority is required.');
  else if (agency.length > LIMITS.agency) errors.push(`Public authority must be ${LIMITS.agency} characters or fewer.`);
  else if (hasPersonalData(agency)) errors.push('Public authority must not contain phone numbers, emails or ID numbers.');

  if (reference.length > LIMITS.reference) errors.push(`Reference number must be ${LIMITS.reference} characters or fewer.`);
  else if (reference && !REFERENCE_PATTERN.test(reference)) {
    errors.push('Reference number can only use letters, digits, spaces and / . _ -');
  }

  if (label.length > LIMITS.label) errors.push(`Short label must be ${LIMITS.label} characters or fewer.`);
  else if (hasPersonalData(label)) errors.push('Short label must not contain phone numbers, emails or ID numbers.');

  const filedOn = checkDate(input.filedOn, 'Date filed', { required: true, today }, errors);
  const afterFiling = { notBefore: filedOn, notBeforeLabel: 'the date filed', today };
  const replyOn = checkDate(input.replyOn, 'Reply date', afterFiling, errors);
  // An appeal can come before a late reply (after a deemed refusal), so it is only checked against filing.
  const appealOn = checkDate(input.appealOn, 'First appeal date', afterFiling, errors);

  const noReminder = input.reminderDays === null || input.reminderDays === undefined || input.reminderDays === '';
  const reminderDays = noReminder ? null : Number(input.reminderDays);
  if (reminderDays !== null && !REMINDER_LEAD_DAYS.includes(reminderDays)) {
    errors.push(`Reminder must be ${REMINDER_LEAD_DAYS.join(', ')} days before a date, or off.`);
  }

  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    errors,
    request: {
      id: text(input.id),
      agency,
      reference,
      label,
      filedOn,
      replyOn: replyOn || '',
      appealOn: appealOn || '',
      lifeOrLiberty: input.lifeOrLiberty === true,
      reminderDays,
    },
  };
}

const citation = (section) => RTI_STATUTORY_CITATIONS.find((item) => item.section === section) || null;

/**
 * The statutory dates for one request, counted in calendar days from the dates the resident gave.
 * Every date is an estimate: see `docs/RECORDS_REQUEST_TRACKER.md` for what can move it.
 */
export function milestones(request, today) {
  const rules = RTI_STATUTORY_RULES;
  const replyDue = request.lifeOrLiberty
    ? addDays(request.filedOn, rules.LIFE_AND_LIBERTY_PIO_HOURS / 24)
    : addDays(request.filedOn, rules.STANDARD_PIO_RESPONSE_DAYS);
  const list = [
    {
      id: 'reply',
      label: request.lifeOrLiberty ? 'Reply due (life or liberty, 48 hours)' : 'Reply due from the PIO',
      due: replyDue,
      doneOn: request.replyOn,
      section: 'Section 7(1)',
    },
    {
      id: 'appeal',
      label: 'Last day to file a first appeal',
      due: addDays(request.replyOn || replyDue, rules.FIRST_APPEAL_LIMITATION_DAYS),
      doneOn: request.appealOn,
      section: 'Section 19(1)',
    },
  ];
  if (request.appealOn) {
    list.push({
      id: 'decision',
      label: `First appeal decision expected (up to ${rules.FIRST_APPEAL_DISPOSAL_EXTENDED_DAYS} days with written reasons)`,
      due: addDays(request.appealOn, rules.FIRST_APPEAL_DISPOSAL_DAYS),
      doneOn: '',
      section: 'Section 19(6)',
    });
  }
  return list.map((item) => {
    const daysLeft = dayNumber(item.due) - dayNumber(today);
    let status = 'upcoming';
    if (item.doneOn) status = 'done';
    else if (daysLeft < 0) status = 'passed';
    else if (daysLeft === 0) status = 'today';
    return { ...item, daysLeft, status, citation: citation(item.section) };
  });
}

/** Open dates that fall inside a request's reminder window, soonest first. */
export function dueReminders(requests, today) {
  return requests
    .filter((request) => request.reminderDays)
    .flatMap((request) =>
      milestones(request, today)
        .filter((item) => (item.status === 'upcoming' || item.status === 'today') && item.daysLeft <= request.reminderDays)
        .map((item) => ({ request, milestone: item }))
    )
    .sort((a, b) => a.milestone.daysLeft - b.milestone.daysLeft);
}

const sameRequest = (a, b) =>
  Boolean(a.reference && b.reference) &&
  a.agency.toLowerCase() === b.agency.toLowerCase() &&
  a.reference.toLowerCase() === b.reference.toLowerCase();

const newId = () =>
  globalThis.crypto?.randomUUID?.() ?? `rr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Adds a request, or replaces the one with the same id. Returns a new list; the old one is not changed. */
export function upsertRequest(requests, input, today) {
  const checked = validateRequest(input, today);
  if (!checked.ok) return checked;
  const request = checked.request;
  const existing = request.id ? requests.find((item) => item.id === request.id) : null;
  if (request.id && !existing) return { ok: false, errors: ['That request is no longer saved on this device.'] };
  if (requests.some((item) => item.id !== request.id && sameRequest(item, request))) {
    return { ok: false, errors: ['You already track this reference number for this authority.'] };
  }
  if (!existing && requests.length >= MAX_REQUESTS) {
    return { ok: false, errors: [`You can track up to ${MAX_REQUESTS} requests. Delete an old one first.`] };
  }
  if (existing) {
    return { ok: true, errors: [], request, requests: requests.map((item) => (item.id === request.id ? request : item)) };
  }
  const added = { ...request, id: newId() };
  return { ok: true, errors: [], request: added, requests: [...requests, added] };
}

/** Turns a reminder on (`days` from REMINDER_LEAD_DAYS) or off (`null`). Turning it off clears the setting. */
export function setReminder(requests, id, days) {
  const request = requests.find((item) => item.id === id);
  if (!request) return { ok: false, errors: ['That request is no longer saved on this device.'] };
  if (days !== null && !REMINDER_LEAD_DAYS.includes(days)) {
    return { ok: false, errors: [`Reminder must be ${REMINDER_LEAD_DAYS.join(', ')} days before a date, or off.`] };
  }
  return { ok: true, errors: [], requests: requests.map((item) => (item.id === id ? { ...item, reminderDays: days } : item)) };
}

export const removeRequest = (requests, id) => requests.filter((item) => item.id !== id);

/** The browser's localStorage, or null when it is blocked (private mode, disabled storage). */
export function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Reads saved requests. `problem` is 'unavailable' when storage cannot be used and 'unreadable'
 * when the saved value is not a list; `skipped` counts saved entries that failed validation.
 */
export function loadRequests(storage, today) {
  if (!storage) return { requests: [], skipped: 0, problem: 'unavailable' };
  let raw;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    return { requests: [], skipped: 0, problem: 'unavailable' };
  }
  if (raw === null) return { requests: [], skipped: 0, problem: null };
  let saved;
  try {
    saved = JSON.parse(raw);
  } catch {
    return { requests: [], skipped: 0, problem: 'unreadable' };
  }
  if (!Array.isArray(saved)) return { requests: [], skipped: 0, problem: 'unreadable' };
  const requests = [];
  saved.forEach((item) => {
    const checked = validateRequest(item, today);
    if (checked.ok && checked.request.id && !requests.some((r) => r.id === checked.request.id)) {
      requests.push(checked.request);
    }
  });
  return { requests, skipped: saved.length - requests.length, problem: null };
}

export function saveRequests(storage, requests) {
  if (!storage) return { ok: false, error: 'Saving is blocked in this browser, so nothing was stored.' };
  try {
    if (requests.length) storage.setItem(STORAGE_KEY, JSON.stringify(requests));
    else storage.removeItem(STORAGE_KEY);
    return { ok: true, error: null };
  } catch {
    return { ok: false, error: 'This browser would not save the change. Nothing was stored.' };
  }
}

/** JSON text for the resident to keep. It holds the stored fields only. */
export const exportText = (requests, today) =>
  JSON.stringify({ format: EXPORT_FORMAT, version: EXPORT_VERSION, exportedOn: today, requests }, null, 2);

/**
 * Adds the requests from an export file to `requests`. Invalid entries and ones already tracked
 * (same id, or same authority and reference) are skipped and counted.
 */
export function importText(raw, requests, today) {
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, errors: ['That file is not a records request export.'] };
  }
  if (data?.format !== EXPORT_FORMAT || !Array.isArray(data.requests)) {
    return { ok: false, errors: ['That file is not a records request export.'] };
  }
  if (data.version !== EXPORT_VERSION) return { ok: false, errors: ['That export was made by a newer version of this page.'] };
  let next = requests;
  let added = 0;
  data.requests.forEach((item) => {
    const checked = validateRequest(item, today);
    if (!checked.ok || next.length >= MAX_REQUESTS) return;
    const incoming = { ...checked.request, id: checked.request.id || newId() };
    if (next.some((r) => r.id === incoming.id || sameRequest(r, incoming))) return;
    next = [...next, incoming];
    added += 1;
  });
  return { ok: true, errors: [], requests: next, added, skipped: data.requests.length - added };
}

/**
 * src/services/officeServiceHoursService.js
 *
 * Municipal office service hours and holiday calendar (#2843).
 *
 * Pure, deterministic logic for verified counter hours, weekly closures, public holidays,
 * service availability and last-updated timestamps. Published records always carry an
 * official source, a last-verified timestamp and an append-only change history.
 *
 * Edits are role-gated: only role "admin" may create or change a record. Citizens can only
 * submit a correction report, which an admin accepts or rejects.
 *
 * All dates are plain "YYYY-MM-DD" strings and all times are "HH:MM" strings in the
 * office's own local time. No clock is read inside the logic: callers pass `now`.
 */

export const OFFICE_HOURS_SCHEMA_VERSION = 1;
export const WEEK_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
export const HOLIDAY_SCOPES = ['national', 'state', 'local'];
export const SOURCE_KINDS = ['official_notice', 'official_website', 'gazette', 'synthetic_fixture'];
export const CORRECTION_STATUS = { PENDING: 'pending', ACCEPTED: 'accepted', REJECTED: 'rejected' };
export const STALE_AFTER_DAYS = 90;
export const MAX_HISTORY = 100;

const LIMITS = { name: 80, jurisdiction: 60, counterName: 60, label: 80, note: 240, sourceName: 120 };
const MAX_COUNTERS = 12;
const MAX_HOLIDAYS = 60;
const MAX_CORRECTIONS = 100;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const EMAIL_RE = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const LONG_DIGITS_RE = /\d[\d\s-]{8,}\d/;

export class OfficeHoursError extends Error {
  constructor(code, message, details = []) {
    super(message);
    this.name = 'OfficeHoursError';
    this.code = code;
    this.details = details;
  }
}

const fail = (code, message, details) => {
  throw new OfficeHoursError(code, message, details);
};

const clean = (value, max) =>
  String(value ?? '')
    .replace(/[\p{Cc}<>]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

export const isValidDate = (value) => {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

export const isValidTime = (value) => typeof value === 'string' && TIME_RE.test(value);

const toMinutes = (time) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

/** Day key ("mon".."sun") for a valid YYYY-MM-DD date. */
export const dayKeyOf = (date) => {
  const [y, m, d] = date.split('-').map(Number);
  const js = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  return WEEK_DAYS[(js + 6) % 7];
};

/** 1-based occurrence of the weekday inside its month (the 2nd Saturday returns 2). */
export const nthWeekdayOfMonth = (date) => Math.floor((Number(date.split('-')[2]) - 1) / 7) + 1;

const slugify = (text) =>
  String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

export const officeKey = (name, jurisdiction) =>
  `${slugify(jurisdiction)}--${slugify(name)}`;

const containsPii = (text) => EMAIL_RE.test(text) || LONG_DIGITS_RE.test(text);

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

function validateWeeklyHours(raw, errors) {
  const weekly = {};
  for (const day of WEEK_DAYS) {
    const entry = raw?.[day];
    if (entry === null || entry === undefined || entry.closed === true) {
      weekly[day] = null;
      continue;
    }
    if (!isValidTime(entry.open) || !isValidTime(entry.close)) {
      errors.push(`weeklyHours.${day}: open and close must be HH:MM, or mark the day closed.`);
      continue;
    }
    if (toMinutes(entry.close) <= toMinutes(entry.open)) {
      errors.push(`weeklyHours.${day}: closing time must be after opening time.`);
      continue;
    }
    weekly[day] = { open: entry.open, close: entry.close };
  }
  return weekly;
}

function validateNthClosures(raw, errors) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    errors.push('nthClosures must be a list.');
    return [];
  }
  const out = [];
  for (const item of raw) {
    const nth = Array.isArray(item?.nth) ? [...new Set(item.nth.map(Number))].sort() : [];
    if (!WEEK_DAYS.includes(item?.day) || !nth.length || nth.some((n) => !Number.isInteger(n) || n < 1 || n > 5)) {
      errors.push('nthClosures entries need a weekday and occurrence numbers from 1 to 5.');
      continue;
    }
    out.push({ day: item.day, nth });
  }
  return out;
}

function validateCounters(raw, errors) {
  if (!Array.isArray(raw)) return [];
  if (raw.length > MAX_COUNTERS) errors.push(`At most ${MAX_COUNTERS} counters are allowed.`);
  const seen = new Set();
  const out = [];
  for (const c of raw.slice(0, MAX_COUNTERS)) {
    const name = clean(c?.name, LIMITS.counterName);
    if (name.length < 2) {
      errors.push('Each counter needs a name of at least 2 characters.');
      continue;
    }
    const key = name.toLowerCase();
    if (seen.has(key)) {
      errors.push(`Duplicate counter name: ${name}.`);
      continue;
    }
    seen.add(key);
    if (!isValidTime(c.open) || !isValidTime(c.close) || toMinutes(c.close) <= toMinutes(c.open)) {
      errors.push(`Counter "${name}": opening and closing times must be HH:MM with closing after opening.`);
      continue;
    }
    out.push({
      counterId: `ctr-${slugify(name)}`,
      name,
      open: c.open,
      close: c.close,
      available: c.available !== false,
    });
  }
  return out;
}

function validateHolidays(raw, errors) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    errors.push('holidays must be a list.');
    return [];
  }
  if (raw.length > MAX_HOLIDAYS) errors.push(`At most ${MAX_HOLIDAYS} holidays are allowed.`);
  const seen = new Set();
  const out = [];
  for (const h of raw.slice(0, MAX_HOLIDAYS)) {
    const label = clean(h?.label, LIMITS.label);
    if (!isValidDate(h?.date)) {
      errors.push(`Holiday "${label || 'unnamed'}": date must be a real YYYY-MM-DD date.`);
      continue;
    }
    if (label.length < 2) {
      errors.push(`Holiday on ${h.date}: a label of at least 2 characters is required.`);
      continue;
    }
    if (seen.has(h.date)) {
      errors.push(`Duplicate holiday date: ${h.date}.`);
      continue;
    }
    seen.add(h.date);
    const scope = HOLIDAY_SCOPES.includes(h.scope) ? h.scope : 'local';
    out.push({ date: h.date, label, scope });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

function validateSource(raw, errors) {
  const name = clean(raw?.name, LIMITS.sourceName);
  const kind = SOURCE_KINDS.includes(raw?.kind) ? raw.kind : null;
  let url = null;
  if (raw?.url) {
    try {
      const parsed = new URL(String(raw.url));
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') url = parsed.toString();
      else errors.push('source.url must be an http or https link.');
    } catch {
      errors.push('source.url is not a valid link.');
    }
  }
  if (name.length < 3) errors.push('An official source name is required (at least 3 characters).');
  if (!kind) errors.push(`source.kind must be one of: ${SOURCE_KINDS.join(', ')}.`);
  return { name, kind, url };
}

/**
 * Validate an office record payload. Returns { ok, errors, value }; never throws.
 * `now` is an ISO timestamp used to reject a last-verified time in the future.
 */
export function validateOfficeInput(input, { now } = {}) {
  const errors = [];
  const raw = input && typeof input === 'object' ? input : {};
  const name = clean(raw.name, LIMITS.name);
  const jurisdiction = clean(raw.jurisdiction, LIMITS.jurisdiction);
  if (name.length < 3) errors.push('Office name must be at least 3 characters.');
  if (jurisdiction.length < 2) errors.push('Jurisdiction is required (for example a city or district name).');

  const weeklyHours = validateWeeklyHours(raw.weeklyHours, errors);
  const nthClosures = validateNthClosures(raw.nthClosures, errors);
  const counters = validateCounters(raw.counters, errors);
  const holidays = validateHolidays(raw.holidays, errors);
  const source = validateSource(raw.source, errors);

  const lastVerifiedAt = typeof raw.lastVerifiedAt === 'string' ? raw.lastVerifiedAt : '';
  const verifiedMs = Date.parse(lastVerifiedAt);
  if (!lastVerifiedAt || Number.isNaN(verifiedMs)) {
    errors.push('lastVerifiedAt must be an ISO timestamp.');
  } else if (now && verifiedMs > Date.parse(now) + 5 * 60 * 1000) {
    errors.push('lastVerifiedAt cannot be in the future.');
  }

  const notes = clean(raw.notes, LIMITS.note);
  const freeText = [name, jurisdiction, notes, source.name, ...counters.map((c) => c.name), ...holidays.map((h) => h.label)];
  if (freeText.some(containsPii)) {
    errors.push('Personal data (email addresses or long phone-like numbers) is not allowed in office records.');
  }

  return {
    ok: errors.length === 0,
    errors,
    value: {
      name,
      jurisdiction,
      weeklyHours,
      nthClosures,
      counters,
      holidays,
      source,
      lastVerifiedAt,
      notes,
    },
  };
}

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */

const emptyState = () => ({
  schemaVersion: OFFICE_HOURS_SCHEMA_VERSION,
  offices: [],
  corrections: [],
});

/** Normalise any stored value into a safe state object. Never throws. */
export function migrateOfficeHoursState(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.offices)) return emptyState();
  return {
    schemaVersion: OFFICE_HOURS_SCHEMA_VERSION,
    offices: raw.offices.filter((o) => o && typeof o.officeId === 'string' && o.weeklyHours),
    corrections: Array.isArray(raw.corrections)
      ? raw.corrections.filter((c) => c && typeof c.correctionId === 'string')
      : [],
  };
}

const requireAdmin = (actor) => {
  if (!actor || actor.role !== 'admin') {
    fail('FORBIDDEN', 'Only an administrator can create or change office records.');
  }
  if (!actor.actorId) fail('FORBIDDEN', 'An authenticated administrator id is required.');
};

const findOffice = (state, officeId) => {
  const office = state.offices.find((o) => o.officeId === officeId);
  if (!office) fail('NOT_FOUND', 'Office not found.');
  return office;
};

const pushHistory = (office, entry) => {
  const history = [entry, ...office.history].slice(0, MAX_HISTORY);
  return history;
};

const changedFields = (before, after) => {
  const fields = ['name', 'jurisdiction', 'weeklyHours', 'nthClosures', 'counters', 'holidays', 'source', 'lastVerifiedAt', 'notes'];
  return fields.filter((f) => JSON.stringify(before[f]) !== JSON.stringify(after[f]));
};

/** Create a new published office record. Rejects a duplicate name in the same jurisdiction. */
export function createOffice(stateInput, input, actor, { now } = {}) {
  requireAdmin(actor);
  const state = migrateOfficeHoursState(stateInput);
  const result = validateOfficeInput(input, { now });
  if (!result.ok) fail('INVALID_INPUT', 'Office record failed validation.', result.errors);
  const officeId = officeKey(result.value.name, result.value.jurisdiction);
  if (state.offices.some((o) => o.officeId === officeId)) {
    fail('DUPLICATE', 'An office with this name already exists in this jurisdiction.', [officeId]);
  }
  const stamp = now || result.value.lastVerifiedAt;
  const office = {
    officeId,
    ...result.value,
    updatedAt: stamp,
    history: [{ at: stamp, actorId: actor.actorId, action: 'created', fields: ['*'], summary: 'Record published.' }],
  };
  return { state: { ...state, offices: [...state.offices, office] }, office };
}

/** Replace the editable fields of an office. Records exactly which fields changed. */
export function updateOffice(stateInput, officeId, patch, actor, { now } = {}) {
  requireAdmin(actor);
  const state = migrateOfficeHoursState(stateInput);
  const existing = findOffice(state, officeId);
  const merged = { ...existing, ...(patch && typeof patch === 'object' ? patch : {}) };
  const result = validateOfficeInput(merged, { now });
  if (!result.ok) fail('INVALID_INPUT', 'Office record failed validation.', result.errors);
  const nextId = officeKey(result.value.name, result.value.jurisdiction);
  if (nextId !== existing.officeId && state.offices.some((o) => o.officeId === nextId)) {
    fail('DUPLICATE', 'Another office already uses this name in this jurisdiction.', [nextId]);
  }
  const fields = changedFields(existing, result.value);
  if (!fields.length) fail('NO_CHANGE', 'No fields changed.');
  const stamp = now || result.value.lastVerifiedAt;
  const updated = {
    ...result.value,
    officeId: nextId,
    updatedAt: stamp,
    history: pushHistory(existing, {
      at: stamp,
      actorId: actor.actorId,
      action: 'updated',
      fields,
      summary: clean(patch?.changeNote, LIMITS.note) || `Updated ${fields.join(', ')}.`,
    }),
  };
  return {
    state: { ...state, offices: state.offices.map((o) => (o.officeId === officeId ? updated : o)) },
    office: updated,
    changedFields: fields,
  };
}

/** Add one holiday to an office (admin only), rejecting duplicate dates. */
export function addHoliday(stateInput, officeId, holiday, actor, { now } = {}) {
  requireAdmin(actor);
  const state = migrateOfficeHoursState(stateInput);
  const office = findOffice(state, officeId);
  if (office.holidays.some((h) => h.date === holiday?.date)) {
    fail('DUPLICATE', `A holiday is already listed on ${holiday.date}.`, [holiday.date]);
  }
  return updateOffice(state, officeId, { holidays: [...office.holidays, holiday], changeNote: `Added holiday ${holiday?.date || ''}.` }, actor, { now });
}

/** Remove one holiday by date (admin only). */
export function removeHoliday(stateInput, officeId, date, actor, { now } = {}) {
  requireAdmin(actor);
  const state = migrateOfficeHoursState(stateInput);
  const office = findOffice(state, officeId);
  if (!office.holidays.some((h) => h.date === date)) fail('NOT_FOUND', `No holiday is listed on ${date}.`);
  return updateOffice(state, officeId, { holidays: office.holidays.filter((h) => h.date !== date), changeNote: `Removed holiday ${date}.` }, actor, { now });
}

/** A citizen reports a wrong or outdated entry. It never changes the published record. */
export function submitCorrection(stateInput, officeId, input, { now, reporterId = 'anonymous' } = {}) {
  const state = migrateOfficeHoursState(stateInput);
  findOffice(state, officeId);
  const message = clean(input?.message, LIMITS.note);
  const field = ['weekly_hours', 'counter', 'holiday', 'closure', 'other'].includes(input?.field) ? input.field : null;
  const errors = [];
  if (!field) errors.push('Choose what the correction is about.');
  if (message.length < 10) errors.push('Describe the problem in at least 10 characters.');
  if (containsPii(message)) errors.push('Do not include email addresses or phone numbers.');
  if (errors.length) fail('INVALID_INPUT', 'Correction failed validation.', errors);
  const open = state.corrections.filter((c) => c.officeId === officeId && c.status === CORRECTION_STATUS.PENDING);
  if (open.some((c) => c.field === field && c.message.toLowerCase() === message.toLowerCase())) {
    fail('DUPLICATE', 'The same correction is already waiting for review.');
  }
  if (state.corrections.length >= MAX_CORRECTIONS) fail('LIMIT', 'The correction queue is full. Try again later.');
  const stamp = now || new Date().toISOString();
  const correction = {
    correctionId: `cor-${state.corrections.length + 1}-${Date.parse(stamp) || 0}`,
    officeId,
    field,
    message,
    reporterId: clean(reporterId, 64),
    status: CORRECTION_STATUS.PENDING,
    submittedAt: stamp,
    resolvedAt: null,
    resolvedBy: null,
    resolutionNote: '',
  };
  return { state: { ...state, corrections: [...state.corrections, correction] }, correction };
}

/** An admin accepts or rejects a correction. The decision is added to the office history. */
export function resolveCorrection(stateInput, correctionId, decision, note, actor, { now } = {}) {
  requireAdmin(actor);
  const state = migrateOfficeHoursState(stateInput);
  const correction = state.corrections.find((c) => c.correctionId === correctionId);
  if (!correction) fail('NOT_FOUND', 'Correction not found.');
  if (correction.status !== CORRECTION_STATUS.PENDING) fail('CONFLICT', 'This correction was already resolved.');
  if (![CORRECTION_STATUS.ACCEPTED, CORRECTION_STATUS.REJECTED].includes(decision)) {
    fail('INVALID_INPUT', 'Decision must be accepted or rejected.');
  }
  const stamp = now || new Date().toISOString();
  const resolved = {
    ...correction,
    status: decision,
    resolvedAt: stamp,
    resolvedBy: actor.actorId,
    resolutionNote: clean(note, LIMITS.note),
  };
  const offices = state.offices.map((o) =>
    o.officeId === correction.officeId
      ? {
          ...o,
          history: pushHistory(o, {
            at: stamp,
            actorId: actor.actorId,
            action: `correction_${decision}`,
            fields: [],
            summary: `Correction ${correctionId} ${decision}.`,
          }),
        }
      : o
  );
  return {
    state: { ...state, offices, corrections: state.corrections.map((c) => (c.correctionId === correctionId ? resolved : c)) },
    correction: resolved,
  };
}

/* ------------------------------------------------------------------ */
/* Reading                                                             */
/* ------------------------------------------------------------------ */

/** Whole days since the record was last verified, or null when the timestamp is unusable. */
export function daysSinceVerified(office, now) {
  const verified = Date.parse(office?.lastVerifiedAt);
  const current = Date.parse(now);
  if (Number.isNaN(verified) || Number.isNaN(current)) return null;
  return Math.max(0, Math.floor((current - verified) / 86400000));
}

export function freshnessOf(office, now) {
  const days = daysSinceVerified(office, now);
  if (days === null) return { label: 'unverified', days: null };
  return { label: days > STALE_AFTER_DAYS ? 'stale' : 'fresh', days };
}

/** Why a date is a closure day for an office, or null when the office runs a normal day. */
export function closureReason(office, date) {
  if (!isValidDate(date)) return null;
  const holiday = office.holidays.find((h) => h.date === date);
  if (holiday) return { kind: 'holiday', label: holiday.label, scope: holiday.scope };
  const day = dayKeyOf(date);
  if (!office.weeklyHours[day]) return { kind: 'weekly_off', label: 'Weekly closure' };
  const nth = nthWeekdayOfMonth(date);
  const rule = (office.nthClosures || []).find((r) => r.day === day && r.nth.includes(nth));
  if (rule) return { kind: 'weekly_off', label: `Closed on occurrence ${nth} of this weekday in the month` };
  return null;
}

/**
 * Status of the office and each counter at a given local date and time.
 * Returns state "open", "closed" or "unknown" (invalid input). Never throws.
 */
export function getOfficeStatus(office, { date, time }) {
  if (!office || !isValidDate(date) || !isValidTime(time)) {
    return { state: 'unknown', reason: 'Enter a valid date and time.', counters: [] };
  }
  const closure = closureReason(office, date);
  if (closure) {
    return {
      state: 'closed',
      reason: closure.kind === 'holiday' ? `Holiday: ${closure.label}` : closure.label,
      closure,
      counters: office.counters.map((c) => ({ counterId: c.counterId, name: c.name, state: 'closed' })),
    };
  }
  const hours = office.weeklyHours[dayKeyOf(date)];
  const minute = toMinutes(time);
  const officeOpen = minute >= toMinutes(hours.open) && minute < toMinutes(hours.close);
  const counters = office.counters.map((c) => ({
    counterId: c.counterId,
    name: c.name,
    state:
      officeOpen && c.available && minute >= toMinutes(c.open) && minute < toMinutes(c.close)
        ? 'open'
        : 'closed',
    available: c.available,
  }));
  return {
    state: officeOpen ? 'open' : 'closed',
    reason: officeOpen ? `Open until ${hours.close}` : `Office hours are ${hours.open} to ${hours.close}`,
    hours,
    counters,
  };
}

/** Next `limit` holidays on or after `fromDate`. */
export function upcomingHolidays(office, fromDate, limit = 5) {
  return office.holidays.filter((h) => h.date >= fromDate).slice(0, limit);
}

/** Case-insensitive search by name or jurisdiction. */
export function searchOffices(stateInput, { query = '', jurisdiction = '' } = {}) {
  const state = migrateOfficeHoursState(stateInput);
  const q = String(query).trim().toLowerCase();
  const j = String(jurisdiction).trim().toLowerCase();
  return state.offices.filter(
    (o) =>
      (!q || o.name.toLowerCase().includes(q) || o.jurisdiction.toLowerCase().includes(q)) &&
      (!j || o.jurisdiction.toLowerCase() === j)
  );
}

/** Public view of an office: never includes reporter ids or correction text. */
export function toPublicOffice(office) {
  const { history, ...rest } = office;
  return { ...rest, history: history.map(({ at, action, fields, summary }) => ({ at, action, fields, summary })) };
}

/* ------------------------------------------------------------------ */
/* Synthetic fixtures                                                  */
/* ------------------------------------------------------------------ */

const SAMPLE_WEEK = {
  mon: { open: '10:00', close: '17:00' },
  tue: { open: '10:00', close: '17:00' },
  wed: { open: '10:00', close: '17:00' },
  thu: { open: '10:00', close: '17:00' },
  fri: { open: '10:00', close: '17:00' },
  sat: { open: '10:00', close: '13:00' },
  sun: null,
};

/** Clearly synthetic sample records so the screen is usable before real data is entered. */
export function createSampleOfficeHoursState() {
  const sampleSource = {
    name: 'Synthetic sample data - not an official notice',
    kind: 'synthetic_fixture',
    url: null,
  };
  const make = (name, jurisdiction, extra) => {
    const result = validateOfficeInput(
      {
        name,
        jurisdiction,
        weeklyHours: SAMPLE_WEEK,
        source: sampleSource,
        lastVerifiedAt: '2026-11-01T09:00:00.000Z',
        notes: 'Sample record for demonstration only.',
        ...extra,
      },
      {}
    );
    return {
      officeId: officeKey(name, jurisdiction),
      ...result.value,
      updatedAt: result.value.lastVerifiedAt,
      history: [
        { at: result.value.lastVerifiedAt, actorId: 'seed', action: 'created', fields: ['*'], summary: 'Sample record published.' },
      ],
    };
  };
  return {
    schemaVersion: OFFICE_HOURS_SCHEMA_VERSION,
    offices: [
      make('Sample Ward Office A', 'Sample City', {
        nthClosures: [{ day: 'sat', nth: [2, 4] }],
        counters: [
          { name: 'Certificates', open: '10:30', close: '15:30', available: true },
          { name: 'Property tax', open: '10:00', close: '16:00', available: true },
          { name: 'Grievance help desk', open: '11:00', close: '16:30', available: false },
        ],
        holidays: [
          { date: '2026-12-25', label: 'Sample holiday', scope: 'national' },
          { date: '2027-01-26', label: 'Sample Republic Day closure', scope: 'national' },
          { date: '2027-03-14', label: 'Sample local festival closure', scope: 'local' },
        ],
      }),
      make('Sample Zonal Office B', 'Sample District', {
        counters: [{ name: 'Licences', open: '10:00', close: '14:00', available: true }],
        holidays: [{ date: '2026-12-31', label: 'Sample year-end closure', scope: 'state' }],
      }),
    ],
    corrections: [],
  };
}

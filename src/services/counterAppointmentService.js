/**
 * src/services/counterAppointmentService.js
 *
 * Citizen appointment booking and cancellation for selected civic counters (#2844).
 *
 * Pure, deterministic logic: appointment slots, booking with a confirmation code, cancellation,
 * rescheduling and per-day capacity controls. Nothing here reads a clock or random numbers:
 * callers pass `now` as { date: "YYYY-MM-DD", time: "HH:MM" } in the counter's local time.
 *
 * A booking is tied to an opaque holder id, never to a name or phone number. Only role "admin"
 * may create or change a counter or its capacity. A holder can manage only their own bookings.
 */

export const COUNTER_SCHEMA_VERSION = 1;
export const WEEK_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
export const SLOT_MINUTES_OPTIONS = [10, 15, 20, 30, 60];
export const SOURCE_KINDS = ['official_notice', 'official_website', 'gazette', 'synthetic_fixture'];
export const BOOKING_STATUS = { CONFIRMED: 'confirmed', CANCELLED: 'cancelled' };
export const MAX_RESCHEDULES = 2;
export const MAX_HISTORY = 100;
export const DEFAULT_UTC_OFFSET_MINUTES = 330;

const MAX_BOOKINGS = 5000;
const LIMITS = { name: 80, jurisdiction: 60, purpose: 80, note: 240, sourceName: 120 };
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const EMAIL_RE = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const LONG_DIGITS_RE = /\d[\d\s-]{8,}\d/;

export class CounterAppointmentError extends Error {
  constructor(code, message, details = []) {
    super(message);
    this.name = 'CounterAppointmentError';
    this.code = code;
    this.details = details;
  }
}

const fail = (code, message, details) => {
  throw new CounterAppointmentError(code, message, details);
};

const clean = (value, max) =>
  String(value ?? '')
    .replace(/[\p{Cc}<>]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

const containsPii = (text) => EMAIL_RE.test(text) || LONG_DIGITS_RE.test(text);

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

const fromMinutes = (total) =>
  `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;

const dayNumber = (date) => {
  const [y, m, d] = date.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
};

export const dayKeyOf = (date) => WEEK_DAYS[(dayNumber(date) + 3) % 7]; // 1970-01-01 was a Thursday

export const addDays = (date, days) => {
  const d = new Date((dayNumber(date) + days) * 86400000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
};

/** Convert an ISO instant into the counter's local { date, time }. */
export function localNow(iso, offsetMinutes = DEFAULT_UTC_OFFSET_MINUTES) {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  const d = new Date(ms + offsetMinutes * 60000);
  return {
    date: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`,
    time: `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`,
    iso,
  };
}

const slugify = (text) =>
  String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

export const counterKey = (name, jurisdiction) => `${slugify(jurisdiction)}--${slugify(name)}`;

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

export function validateCounterInput(input, { now } = {}) {
  const errors = [];
  const raw = input && typeof input === 'object' ? input : {};
  const name = clean(raw.name, LIMITS.name);
  const jurisdiction = clean(raw.jurisdiction, LIMITS.jurisdiction);
  if (name.length < 3) errors.push('Counter name must be at least 3 characters.');
  if (jurisdiction.length < 2) errors.push('Jurisdiction is required (for example a city or district name).');

  if (!isValidTime(raw.open) || !isValidTime(raw.close)) {
    errors.push('Opening and closing times must be HH:MM.');
  } else if (toMinutes(raw.close) <= toMinutes(raw.open)) {
    errors.push('Closing time must be after opening time.');
  }
  const slotMinutes = Number(raw.slotMinutes);
  if (!SLOT_MINUTES_OPTIONS.includes(slotMinutes)) {
    errors.push(`Slot length must be one of ${SLOT_MINUTES_OPTIONS.join(', ')} minutes.`);
  } else if (isValidTime(raw.open) && isValidTime(raw.close) && toMinutes(raw.close) - toMinutes(raw.open) < slotMinutes) {
    errors.push('Opening hours are shorter than one slot.');
  }
  const capacityPerSlot = Number(raw.capacityPerSlot);
  if (!Number.isInteger(capacityPerSlot) || capacityPerSlot < 1 || capacityPerSlot > 20) {
    errors.push('Capacity per slot must be a whole number from 1 to 20.');
  }
  const dailyCapacity = Number(raw.dailyCapacity);
  if (!Number.isInteger(dailyCapacity) || dailyCapacity < 1 || dailyCapacity > 500) {
    errors.push('Daily capacity must be a whole number from 1 to 500.');
  }
  const bookingWindowDays = Number(raw.bookingWindowDays ?? 14);
  if (!Number.isInteger(bookingWindowDays) || bookingWindowDays < 1 || bookingWindowDays > 60) {
    errors.push('Booking window must be 1 to 60 days.');
  }
  const cancelCutoffHours = Number(raw.cancelCutoffHours ?? 2);
  if (!Number.isInteger(cancelCutoffHours) || cancelCutoffHours < 0 || cancelCutoffHours > 48) {
    errors.push('Cancellation cut-off must be 0 to 48 hours.');
  }

  const openDays = Array.isArray(raw.openDays) ? [...new Set(raw.openDays)].filter((d) => WEEK_DAYS.includes(d)) : [];
  if (!openDays.length) errors.push('Choose at least one open weekday.');

  const closedDates = [];
  for (const d of Array.isArray(raw.closedDates) ? raw.closedDates : []) {
    if (!isValidDate(d)) errors.push(`Closed date "${clean(d, 20)}" must be a real YYYY-MM-DD date.`);
    else if (!closedDates.includes(d)) closedDates.push(d);
  }
  closedDates.sort();

  const capacityOverrides = {};
  const rawOverrides = raw.capacityOverrides && typeof raw.capacityOverrides === 'object' ? raw.capacityOverrides : {};
  for (const [date, cap] of Object.entries(rawOverrides)) {
    if (!isValidDate(date) || !Number.isInteger(Number(cap)) || Number(cap) < 0 || Number(cap) > 500) {
      errors.push(`Capacity override for "${clean(date, 20)}" is invalid.`);
    } else {
      capacityOverrides[date] = Number(cap);
    }
  }

  const sourceName = clean(raw.source?.name, LIMITS.sourceName);
  const kind = SOURCE_KINDS.includes(raw.source?.kind) ? raw.source.kind : null;
  if (sourceName.length < 3) errors.push('An official source name is required (at least 3 characters).');
  if (!kind) errors.push(`source.kind must be one of: ${SOURCE_KINDS.join(', ')}.`);

  const lastVerifiedAt = typeof raw.lastVerifiedAt === 'string' ? raw.lastVerifiedAt : '';
  const verifiedMs = Date.parse(lastVerifiedAt);
  if (!lastVerifiedAt || Number.isNaN(verifiedMs)) errors.push('lastVerifiedAt must be an ISO timestamp.');
  else if (now?.iso && verifiedMs > Date.parse(now.iso) + 5 * 60 * 1000) errors.push('lastVerifiedAt cannot be in the future.');

  const notes = clean(raw.notes, LIMITS.note);
  if ([name, jurisdiction, notes, sourceName].some(containsPii)) {
    errors.push('Personal data (email addresses or long phone-like numbers) is not allowed in counter records.');
  }

  return {
    ok: errors.length === 0,
    errors,
    value: {
      name,
      jurisdiction,
      open: raw.open,
      close: raw.close,
      slotMinutes,
      capacityPerSlot,
      dailyCapacity,
      bookingWindowDays,
      cancelCutoffHours,
      openDays: WEEK_DAYS.filter((d) => openDays.includes(d)),
      closedDates,
      capacityOverrides,
      source: { name: sourceName, kind },
      lastVerifiedAt,
      notes,
    },
  };
}

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */

const emptyState = () => ({ schemaVersion: COUNTER_SCHEMA_VERSION, counters: [], bookings: [] });

export function migrateCounterState(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.counters)) return emptyState();
  return {
    schemaVersion: COUNTER_SCHEMA_VERSION,
    counters: raw.counters.filter((c) => c && typeof c.counterId === 'string' && Array.isArray(c.openDays)),
    bookings: Array.isArray(raw.bookings) ? raw.bookings.filter((b) => b && typeof b.bookingId === 'string') : [],
  };
}

const requireAdmin = (actor) => {
  if (!actor || actor.role !== 'admin' || !actor.actorId) {
    fail('FORBIDDEN', 'Only an administrator can create or change counters and capacity.');
  }
};

const requireHolder = (actor) => {
  if (!actor || !actor.actorId) fail('FORBIDDEN', 'A holder id is required to manage appointments.');
};

const findCounter = (state, counterId) => {
  const counter = state.counters.find((c) => c.counterId === counterId);
  if (!counter) fail('NOT_FOUND', 'Counter not found.');
  return counter;
};

const pushHistory = (list, entry) => [entry, ...list].slice(0, MAX_HISTORY);

const COUNTER_FIELDS = ['name', 'jurisdiction', 'open', 'close', 'slotMinutes', 'capacityPerSlot', 'dailyCapacity', 'bookingWindowDays', 'cancelCutoffHours', 'openDays', 'closedDates', 'capacityOverrides', 'source', 'lastVerifiedAt', 'notes'];
const changedFields = (a, b) => COUNTER_FIELDS.filter((f) => JSON.stringify(a[f]) !== JSON.stringify(b[f]));

const stampOf = (now) => now?.iso || '';

export function createCounter(stateInput, input, actor, { now } = {}) {
  requireAdmin(actor);
  const state = migrateCounterState(stateInput);
  const result = validateCounterInput(input, { now });
  if (!result.ok) fail('INVALID_INPUT', 'Counter record failed validation.', result.errors);
  const counterId = counterKey(result.value.name, result.value.jurisdiction);
  if (state.counters.some((c) => c.counterId === counterId)) {
    fail('DUPLICATE', 'A counter with this name already exists in this jurisdiction.', [counterId]);
  }
  const counter = {
    counterId,
    ...result.value,
    updatedAt: stampOf(now) || result.value.lastVerifiedAt,
    history: [{ at: stampOf(now) || result.value.lastVerifiedAt, actorId: actor.actorId, action: 'created', fields: ['*'], summary: 'Counter published.' }],
  };
  return { state: { ...state, counters: [...state.counters, counter] }, counter };
}

/**
 * Change counter settings. Lowering capacity below what is already booked on a future date is
 * refused so that no confirmed booking is silently orphaned.
 */
export function updateCounter(stateInput, counterId, patch, actor, { now } = {}) {
  requireAdmin(actor);
  const state = migrateCounterState(stateInput);
  const existing = findCounter(state, counterId);
  const merged = { ...existing, ...(patch && typeof patch === 'object' ? patch : {}) };
  const result = validateCounterInput(merged, { now });
  if (!result.ok) fail('INVALID_INPUT', 'Counter record failed validation.', result.errors);
  const fields = changedFields(existing, result.value);
  if (!fields.length) fail('NO_CHANGE', 'No fields changed.');

  const draft = { ...existing, ...result.value };
  const today = now?.date || '0000-00-00';
  const dates = [...new Set(activeBookings(state, counterId).filter((b) => b.date >= today).map((b) => b.date))];
  for (const date of dates) {
    const issue = capacityConflict(draft, state.bookings, date);
    if (issue) fail('CONFLICT', issue, [date]);
  }

  const stamp = stampOf(now) || result.value.lastVerifiedAt;
  const updated = {
    ...draft,
    updatedAt: stamp,
    history: pushHistory(existing.history, {
      at: stamp,
      actorId: actor.actorId,
      action: 'updated',
      fields,
      summary: clean(patch?.changeNote, LIMITS.note) || `Updated ${fields.join(', ')}.`,
    }),
  };
  return {
    state: { ...state, counters: state.counters.map((c) => (c.counterId === counterId ? updated : c)) },
    counter: updated,
    changedFields: fields,
  };
}

/** Set (or clear with null) the capacity for one date, for example a reduced-staff day. */
export function setDailyCapacity(stateInput, counterId, date, capacity, actor, { now } = {}) {
  requireAdmin(actor);
  const state = migrateCounterState(stateInput);
  const counter = findCounter(state, counterId);
  if (!isValidDate(date)) fail('INVALID_INPUT', 'Choose a real date.', ['date']);
  const overrides = { ...counter.capacityOverrides };
  if (capacity === null) delete overrides[date];
  else overrides[date] = capacity;
  return updateCounter(
    state,
    counterId,
    { capacityOverrides: overrides, changeNote: capacity === null ? `Cleared capacity override for ${date}.` : `Capacity for ${date} set to ${capacity}.` },
    actor,
    { now }
  );
}

/* ------------------------------------------------------------------ */
/* Slots                                                               */
/* ------------------------------------------------------------------ */

const activeBookings = (state, counterId, date) =>
  state.bookings.filter(
    (b) => b.counterId === counterId && b.status === BOOKING_STATUS.CONFIRMED && (date === undefined || b.date === date)
  );

/** Capacity allowed for a date: 0 on closed days, an override if set, otherwise the daily default. */
export function capacityForDate(counter, date) {
  if (!isValidDate(date)) return 0;
  if (!counter.openDays.includes(dayKeyOf(date)) || counter.closedDates.includes(date)) return 0;
  return counter.capacityOverrides[date] ?? counter.dailyCapacity;
}

function capacityConflict(counter, bookings, date) {
  const confirmed = bookings.filter((b) => b.counterId === counter.counterId && b.date === date && b.status === BOOKING_STATUS.CONFIRMED);
  if (!confirmed.length) return '';
  const cap = capacityForDate(counter, date);
  if (cap === 0) return `${confirmed.length} confirmed booking(s) exist on ${date}. Cancel or move them before closing that day.`;
  if (confirmed.length > cap) return `${confirmed.length} bookings already exist on ${date}, more than the new capacity of ${cap}.`;
  const times = slotTimes(counter);
  const perTime = {};
  for (const b of confirmed) perTime[b.time] = (perTime[b.time] || 0) + 1;
  for (const [time, n] of Object.entries(perTime)) {
    if (!times.includes(time)) return `A booking at ${time} on ${date} no longer matches the slot times.`;
    if (n > counter.capacityPerSlot) return `${n} bookings at ${time} on ${date} exceed the new slot capacity.`;
  }
  return '';
}

export function slotTimes(counter) {
  const out = [];
  for (let t = toMinutes(counter.open); t + counter.slotMinutes <= toMinutes(counter.close); t += counter.slotMinutes) {
    out.push(fromMinutes(t));
  }
  return out;
}

/** Why a date cannot be booked, or '' when it can. */
export function dateProblem(counter, date, now) {
  if (!isValidDate(date)) return 'Choose a real date.';
  if (!now || !isValidDate(now.date)) return 'The current date is unknown.';
  if (date < now.date) return 'This date has passed.';
  if (date > addDays(now.date, counter.bookingWindowDays)) return `Bookings open ${counter.bookingWindowDays} days ahead.`;
  if (counter.closedDates.includes(date)) return 'The counter is closed on this date.';
  if (!counter.openDays.includes(dayKeyOf(date))) return 'The counter does not work on this weekday.';
  if (capacityForDate(counter, date) === 0) return 'No appointments are offered on this date.';
  return '';
}

/**
 * Slots for a date with remaining capacity. A slot is unavailable when full, in the past,
 * or when the day's total capacity is used up.
 * `ignoreBookingId` lets a reschedule treat its own booking as free.
 */
export function getSlots(stateInput, counterId, date, now, { ignoreBookingId } = {}) {
  const state = migrateCounterState(stateInput);
  const counter = findCounter(state, counterId);
  const problem = dateProblem(counter, date, now);
  if (problem) return { date, problem, slots: [], dayRemaining: 0 };
  const confirmed = activeBookings(state, counterId, date).filter((b) => b.bookingId !== ignoreBookingId);
  const dayCap = capacityForDate(counter, date);
  const dayRemaining = Math.max(0, dayCap - confirmed.length);
  const slots = slotTimes(counter).map((time) => {
    const booked = confirmed.filter((b) => b.time === time).length;
    const past = date === now.date && toMinutes(time) <= toMinutes(now.time);
    const remaining = Math.max(0, Math.min(counter.capacityPerSlot - booked, dayRemaining));
    return { time, booked, remaining, available: !past && remaining > 0, past };
  });
  return { date, problem: '', slots, dayRemaining };
}

/* ------------------------------------------------------------------ */
/* Booking, cancelling, rescheduling                                   */
/* ------------------------------------------------------------------ */

const checkSlotAvailable = (state, counterId, date, time, now, ignoreBookingId) => {
  if (!isValidTime(time)) fail('INVALID_INPUT', 'Choose a valid time slot.', ['time']);
  const info = getSlots(state, counterId, date, now, { ignoreBookingId });
  if (info.problem) fail('INVALID_INPUT', info.problem, ['date']);
  const slot = info.slots.find((s) => s.time === time);
  if (!slot) fail('INVALID_INPUT', 'That time is not one of the counter slots.', ['time']);
  if (slot.past) fail('INVALID_INPUT', 'That time has already passed.', ['time']);
  if (slot.remaining <= 0) fail('FULL', info.dayRemaining <= 0 ? 'The counter is fully booked for this day.' : 'This slot is full. Choose another time.', ['time']);
};

const nextSequence = (state) =>
  state.bookings.reduce((max, b) => Math.max(max, Number(String(b.code).replace(/\D/g, '')) || 0), 0) + 1;

export function bookAppointment(stateInput, counterId, input, actor, { now } = {}) {
  requireHolder(actor);
  const state = migrateCounterState(stateInput);
  findCounter(state, counterId);
  const purpose = clean(input?.purpose, LIMITS.purpose);
  const errors = [];
  if (purpose.length < 3) errors.push('Say briefly what the visit is for (at least 3 characters).');
  if (containsPii(purpose)) errors.push('Do not include phone numbers or email addresses.');
  if (errors.length) fail('INVALID_INPUT', 'Booking failed validation.', errors);
  if (state.bookings.length >= MAX_BOOKINGS) fail('LIMIT', 'Booking storage is full. Try again later.');
  checkSlotAvailable(state, counterId, input?.date, input?.time, now);
  const sameDay = activeBookings(state, counterId, input.date).find((b) => b.holderId === actor.actorId);
  if (sameDay) fail('DUPLICATE', `You already have a booking at ${sameDay.time} on this date (code ${sameDay.code}). Reschedule it instead.`, [sameDay.bookingId]);
  const seq = nextSequence(state);
  const stamp = stampOf(now);
  const booking = {
    bookingId: `bk-${seq}`,
    code: `APT-${String(seq).padStart(6, '0')}`,
    counterId,
    date: input.date,
    time: input.time,
    purpose,
    holderId: String(actor.actorId).slice(0, 64),
    status: BOOKING_STATUS.CONFIRMED,
    reschedules: 0,
    createdAt: stamp,
    updatedAt: stamp,
    history: [{ at: stamp, actorId: actor.actorId, action: 'booked', summary: `Booked ${input.date} ${input.time}.` }],
  };
  return { state: { ...state, bookings: [...state.bookings, booking] }, booking };
}

const findOwnedBooking = (state, bookingId, actor) => {
  requireHolder(actor);
  const booking = state.bookings.find((b) => b.bookingId === bookingId);
  // A different holder gets the same answer as a missing booking so ids cannot be probed.
  if (!booking || (actor.role !== 'admin' && booking.holderId !== actor.actorId)) fail('NOT_FOUND', 'Appointment not found.');
  if (booking.status !== BOOKING_STATUS.CONFIRMED) fail('CONFLICT', 'This appointment is already cancelled.');
  return booking;
};

/** Minutes until the appointment start, in the counter's local time. */
const minutesUntil = (booking, now) =>
  (dayNumber(booking.date) - dayNumber(now.date)) * 1440 + toMinutes(booking.time) - toMinutes(now.time);

const enforceCutoff = (counter, booking, actor, now) => {
  if (actor.role === 'admin') return;
  const left = minutesUntil(booking, now);
  if (left <= 0) fail('TOO_LATE', 'This appointment has already started or passed.');
  if (left < counter.cancelCutoffHours * 60) {
    fail('TOO_LATE', `Changes are not allowed within ${counter.cancelCutoffHours} hour(s) of the appointment.`);
  }
};

const replaceBooking = (state, next) => ({ ...state, bookings: state.bookings.map((b) => (b.bookingId === next.bookingId ? next : b)) });

export function cancelAppointment(stateInput, bookingId, actor, { now, reason } = {}) {
  const state = migrateCounterState(stateInput);
  const booking = findOwnedBooking(state, bookingId, actor);
  enforceCutoff(findCounter(state, booking.counterId), booking, actor, now);
  const stamp = stampOf(now);
  const next = {
    ...booking,
    status: BOOKING_STATUS.CANCELLED,
    updatedAt: stamp,
    cancelledAt: stamp,
    history: pushHistory(booking.history, { at: stamp, actorId: actor.actorId, action: 'cancelled', summary: clean(reason, LIMITS.note) || 'Cancelled.' }),
  };
  return { state: replaceBooking(state, next), booking: next };
}

export function rescheduleAppointment(stateInput, bookingId, input, actor, { now } = {}) {
  const state = migrateCounterState(stateInput);
  const booking = findOwnedBooking(state, bookingId, actor);
  const counter = findCounter(state, booking.counterId);
  enforceCutoff(counter, booking, actor, now);
  if (booking.date === input?.date && booking.time === input?.time) fail('NO_CHANGE', 'Choose a different date or time.');
  if (actor.role !== 'admin' && booking.reschedules >= MAX_RESCHEDULES) {
    fail('LIMIT', `An appointment can be rescheduled at most ${MAX_RESCHEDULES} times. Cancel and book again instead.`);
  }
  checkSlotAvailable(state, booking.counterId, input?.date, input?.time, now, booking.bookingId);
  const clash = activeBookings(state, booking.counterId, input.date).find((b) => b.holderId === booking.holderId && b.bookingId !== booking.bookingId);
  if (clash) fail('DUPLICATE', `You already have a booking at ${clash.time} on that date.`, [clash.bookingId]);
  const stamp = stampOf(now);
  const next = {
    ...booking,
    date: input.date,
    time: input.time,
    reschedules: booking.reschedules + 1,
    updatedAt: stamp,
    history: pushHistory(booking.history, { at: stamp, actorId: actor.actorId, action: 'rescheduled', summary: `Moved from ${booking.date} ${booking.time} to ${input.date} ${input.time}.` }),
  };
  return { state: replaceBooking(state, next), booking: next };
}

/* ------------------------------------------------------------------ */
/* Reading                                                             */
/* ------------------------------------------------------------------ */

/** A holder sees only their own bookings; an admin may filter by counter and date. */
export function listBookings(stateInput, actor, { counterId, date } = {}) {
  requireHolder(actor);
  const state = migrateCounterState(stateInput);
  const mine = actor.role === 'admin' ? state.bookings : state.bookings.filter((b) => b.holderId === actor.actorId);
  return mine
    .filter((b) => (!counterId || b.counterId === counterId) && (!date || b.date === date))
    .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
}

/** Per-date usage for the admin capacity table. */
export function dayUsage(stateInput, counterId, date) {
  const state = migrateCounterState(stateInput);
  const counter = findCounter(state, counterId);
  const booked = activeBookings(state, counterId, date).length;
  const capacity = capacityForDate(counter, date);
  return { date, booked, capacity, remaining: Math.max(0, capacity - booked) };
}

export function searchCounters(stateInput, { query = '', jurisdiction = '' } = {}) {
  const state = migrateCounterState(stateInput);
  const q = String(query).trim().toLowerCase();
  const j = String(jurisdiction).trim().toLowerCase();
  return state.counters.filter(
    (c) => (!q || c.name.toLowerCase().includes(q) || c.jurisdiction.toLowerCase().includes(q)) && (!j || c.jurisdiction.toLowerCase() === j)
  );
}

export function toPublicCounter(counter) {
  return { ...counter, history: counter.history.map(({ at, action, fields, summary }) => ({ at, action, fields, summary })) };
}

/** The booking as its holder sees it: no internal history actor ids. */
export function toPublicBooking(booking) {
  const out = { ...booking };
  delete out.holderId;
  out.history = booking.history.map(({ at, action, summary }) => ({ at, action, summary }));
  return out;
}

/* ------------------------------------------------------------------ */
/* Synthetic fixtures                                                  */
/* ------------------------------------------------------------------ */

export function createSampleCounterState() {
  const source = { name: 'Synthetic sample data - not an official notice', kind: 'synthetic_fixture' };
  const make = (name, jurisdiction, extra) => {
    const r = validateCounterInput({
      name,
      jurisdiction,
      open: '10:00',
      close: '13:00',
      slotMinutes: 30,
      capacityPerSlot: 2,
      dailyCapacity: 10,
      bookingWindowDays: 14,
      cancelCutoffHours: 2,
      openDays: ['mon', 'tue', 'wed', 'thu', 'fri'],
      closedDates: [],
      source,
      lastVerifiedAt: '2026-11-01T09:00:00.000Z',
      notes: 'Sample counter for demonstration only.',
      ...extra,
    });
    return {
      counterId: counterKey(name, jurisdiction),
      ...r.value,
      updatedAt: r.value.lastVerifiedAt,
      history: [{ at: r.value.lastVerifiedAt, actorId: 'seed', action: 'created', fields: ['*'], summary: 'Sample counter published.' }],
    };
  };
  return {
    schemaVersion: COUNTER_SCHEMA_VERSION,
    counters: [
      make('Sample Certificates Counter', 'Sample City', {}),
      make('Sample Property Tax Counter', 'Sample City', { open: '11:00', close: '15:00', slotMinutes: 60, capacityPerSlot: 3, dailyCapacity: 9, closedDates: ['2026-12-25'] }),
    ],
    bookings: [],
  };
}

import { describe, it, expect } from 'vitest';
import {
  CounterAppointmentError,
  addDays,
  bookAppointment,
  cancelAppointment,
  capacityForDate,
  createCounter,
  createSampleCounterState,
  dayKeyOf,
  dayUsage,
  getSlots,
  isValidDate,
  listBookings,
  localNow,
  migrateCounterState,
  rescheduleAppointment,
  searchCounters,
  setDailyCapacity,
  slotTimes,
  toPublicBooking,
  updateCounter,
  validateCounterInput,
} from './counterAppointmentService.js';

const admin = { actorId: 'admin-1', role: 'admin' };
const alice = { actorId: 'holder-a', role: 'citizen' };
const bob = { actorId: 'holder-b', role: 'citizen' };
// 2026-12-09 is a Wednesday.
const NOW = { date: '2026-12-09', time: '09:00', iso: '2026-12-09T03:30:00.000Z' };
const ID = 'test-city--test-counter';

const counterInput = (over = {}) => ({
  name: 'Test Counter',
  jurisdiction: 'Test City',
  open: '10:00',
  close: '12:00',
  slotMinutes: 30,
  capacityPerSlot: 2,
  dailyCapacity: 6,
  bookingWindowDays: 14,
  cancelCutoffHours: 2,
  openDays: ['mon', 'tue', 'wed', 'thu', 'fri'],
  closedDates: ['2026-12-25'],
  source: { name: 'Synthetic test notice', kind: 'official_notice' },
  lastVerifiedAt: '2026-12-01T00:00:00.000Z',
  ...over,
});

const setup = (over) => createCounter({}, counterInput(over), admin, { now: NOW }).state;

const expectCode = (fn, code) => {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(CounterAppointmentError);
    expect(err.code).toBe(code);
    return err;
  }
  throw new Error(`expected ${code}`);
};

const book = (state, who, date, time, purpose = 'Income certificate') =>
  bookAppointment(state, ID, { date, time, purpose }, who, { now: NOW });

describe('date helpers', () => {
  it('computes weekdays, date math and local time', () => {
    expect(dayKeyOf('2026-12-09')).toBe('wed');
    expect(dayKeyOf('2026-12-13')).toBe('sun');
    expect(dayKeyOf('1970-01-01')).toBe('thu');
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(isValidDate('2026-02-30')).toBe(false);
    expect(localNow('2026-12-09T20:00:00.000Z')).toMatchObject({ date: '2026-12-10', time: '01:30' });
    expect(localNow('nope')).toBeNull();
  });

  it('generates slot times that fit inside opening hours', () => {
    expect(slotTimes({ open: '10:00', close: '11:30', slotMinutes: 30 })).toEqual(['10:00', '10:30', '11:00']);
    expect(slotTimes({ open: '10:00', close: '11:15', slotMinutes: 30 })).toEqual(['10:00', '10:30']);
  });
});

describe('validateCounterInput', () => {
  it('accepts a valid counter', () => {
    const r = validateCounterInput(counterInput(), { now: NOW });
    expect(r.ok).toBe(true);
    expect(r.value.openDays).toEqual(['mon', 'tue', 'wed', 'thu', 'fri']);
  });

  it('lists every problem with a useful message', () => {
    const r = validateCounterInput(
      counterInput({
        name: 'x',
        jurisdiction: '',
        open: '12:00',
        close: '10:00',
        slotMinutes: 25,
        capacityPerSlot: 0,
        dailyCapacity: 9999,
        bookingWindowDays: 90,
        cancelCutoffHours: -1,
        openDays: [],
        closedDates: ['2026-02-30'],
        capacityOverrides: { '2026-12-10': -3 },
        source: { name: '', kind: 'blog' },
        lastVerifiedAt: 'bad',
      }),
      { now: NOW }
    );
    const text = r.errors.join(' | ');
    for (const piece of ['Counter name', 'Jurisdiction is required', 'Closing time must be after', 'Slot length', 'Capacity per slot', 'Daily capacity', 'Booking window', 'cut-off', 'open weekday', 'real YYYY-MM-DD', 'override', 'official source name', 'source.kind', 'lastVerifiedAt']) {
      expect(text).toContain(piece);
    }
  });

  it('blocks personal data and future verification', () => {
    expect(validateCounterInput(counterInput({ notes: 'ring 9876543210' }), { now: NOW }).errors.join(' ')).toContain('Personal data');
    expect(validateCounterInput(counterInput({ lastVerifiedAt: '2027-01-01T00:00:00.000Z' }), { now: NOW }).errors.join(' ')).toContain('future');
    expect(validateCounterInput(null).ok).toBe(false);
  });
});

describe('counter administration', () => {
  it('only administrators can create or change counters', () => {
    expectCode(() => createCounter({}, counterInput(), alice, { now: NOW }), 'FORBIDDEN');
    expectCode(() => createCounter({}, counterInput(), null, { now: NOW }), 'FORBIDDEN');
    const state = setup();
    expectCode(() => updateCounter(state, ID, { dailyCapacity: 4 }, alice, { now: NOW }), 'FORBIDDEN');
    expectCode(() => setDailyCapacity(state, ID, '2026-12-10', 3, alice, { now: NOW }), 'FORBIDDEN');
  });

  it('rejects duplicates and invalid input', () => {
    const state = setup();
    expectCode(() => createCounter(state, counterInput({ name: 'TEST counter' }), admin, { now: NOW }), 'DUPLICATE');
    expectCode(() => createCounter({}, counterInput({ name: '' }), admin, { now: NOW }), 'INVALID_INPUT');
    expectCode(() => updateCounter(state, ID, {}, admin, { now: NOW }), 'NO_CHANGE');
    expectCode(() => updateCounter(state, 'missing', { dailyCapacity: 3 }, admin, { now: NOW }), 'NOT_FOUND');
  });

  it('records changed fields in the history', () => {
    const state = setup();
    const r = updateCounter(state, ID, { dailyCapacity: 4, changeNote: 'Staff leave.' }, admin, { now: NOW });
    expect(r.changedFields).toEqual(['dailyCapacity']);
    expect(r.counter.history[0]).toMatchObject({ action: 'updated', summary: 'Staff leave.', actorId: 'admin-1' });
    expect(state.counters[0].dailyCapacity).toBe(6);
  });

  it('applies a capacity override for one date and clears it', () => {
    let state = setup();
    ({ state } = setDailyCapacity(state, ID, '2026-12-10', 2, admin, { now: NOW }));
    expect(capacityForDate(state.counters[0], '2026-12-10')).toBe(2);
    expect(capacityForDate(state.counters[0], '2026-12-11')).toBe(6);
    ({ state } = setDailyCapacity(state, ID, '2026-12-10', null, admin, { now: NOW }));
    expect(capacityForDate(state.counters[0], '2026-12-10')).toBe(6);
    expectCode(() => setDailyCapacity(state, ID, 'bad', 2, admin, { now: NOW }), 'INVALID_INPUT');
  });

  it('refuses to cut capacity below what is already booked', () => {
    let state = setup();
    ({ state } = book(state, alice, '2026-12-10', '10:00'));
    ({ state } = book(state, bob, '2026-12-10', '10:30'));
    expectCode(() => setDailyCapacity(state, ID, '2026-12-10', 1, admin, { now: NOW }), 'CONFLICT');
    expectCode(() => updateCounter(state, ID, { closedDates: ['2026-12-10'] }, admin, { now: NOW }), 'CONFLICT');
    expect(setDailyCapacity(state, ID, '2026-12-10', 2, admin, { now: NOW }).counter.capacityOverrides['2026-12-10']).toBe(2);
  });
});

describe('slots', () => {
  it('lists slots with remaining capacity', () => {
    const state = setup();
    const info = getSlots(state, ID, '2026-12-10', NOW);
    expect(info.problem).toBe('');
    expect(info.slots.map((s) => s.time)).toEqual(['10:00', '10:30', '11:00', '11:30']);
    expect(info.slots[0]).toMatchObject({ remaining: 2, available: true });
    expect(info.dayRemaining).toBe(6);
  });

  it('explains unbookable dates', () => {
    const state = setup();
    expect(getSlots(state, ID, '2026-12-08', NOW).problem).toContain('passed');
    expect(getSlots(state, ID, '2026-12-12', NOW).problem).toContain('weekday');
    expect(getSlots(setup({ closedDates: ['2026-12-18'] }), ID, '2026-12-18', NOW).problem).toContain('closed');
    expect(getSlots(state, ID, '2027-02-01', NOW).problem).toContain('days ahead');
    expect(getSlots(state, ID, 'x', NOW).problem).toContain('real date');
    expect(getSlots(state, ID, '2026-12-10', null).problem).toContain('unknown');
    expectCode(() => getSlots(state, 'nope', '2026-12-10', NOW), 'NOT_FOUND');
  });

  it('marks earlier times on the same day as passed', () => {
    const state = setup();
    const info = getSlots(state, ID, '2026-12-09', { ...NOW, time: '10:45' });
    expect(info.slots.map((s) => s.past)).toEqual([true, true, false, false]);
    expect(info.slots[0].available).toBe(false);
  });

  it('shows a slot as full at slot capacity and the whole day full at daily capacity', () => {
    let state = setup({ dailyCapacity: 3 });
    ({ state } = book(state, alice, '2026-12-10', '10:00'));
    ({ state } = book(state, bob, '2026-12-10', '10:00'));
    let info = getSlots(state, ID, '2026-12-10', NOW);
    expect(info.slots[0]).toMatchObject({ remaining: 0, available: false });
    expect(info.slots[1].remaining).toBe(1);
    ({ state } = book(state, { actorId: 'holder-c', role: 'citizen' }, '2026-12-10', '10:30'));
    info = getSlots(state, ID, '2026-12-10', NOW);
    expect(info.dayRemaining).toBe(0);
    expect(info.slots.every((s) => !s.available)).toBe(true);
  });
});

describe('booking', () => {
  it('books a slot with a sequential confirmation code', () => {
    let state = setup();
    const first = book(state, alice, '2026-12-10', '10:00');
    expect(first.booking).toMatchObject({ code: 'APT-000001', status: 'confirmed', counterId: ID, holderId: 'holder-a' });
    ({ state } = first);
    const second = book(state, bob, '2026-12-10', '10:30');
    expect(second.booking.code).toBe('APT-000002');
  });

  it('validates the slot, date and purpose', () => {
    const state = setup();
    expectCode(() => book(state, alice, '2026-12-10', '10:15'), 'INVALID_INPUT');
    expectCode(() => book(state, alice, '2026-12-10', '99:99'), 'INVALID_INPUT');
    expectCode(() => book(state, alice, '2026-12-12', '10:00'), 'INVALID_INPUT');
    expectCode(() => book(state, alice, '2026-12-10', '10:00', 'x'), 'INVALID_INPUT');
    expectCode(() => book(state, alice, '2026-12-10', '10:00', 'call 9876543210'), 'INVALID_INPUT');
    expectCode(() => bookAppointment(state, ID, { date: '2026-12-10', time: '10:00', purpose: 'Certificate' }, null, { now: NOW }), 'FORBIDDEN');
    expectCode(() => bookAppointment(state, 'nope', { date: '2026-12-10', time: '10:00', purpose: 'Certificate' }, alice, { now: NOW }), 'NOT_FOUND');
  });

  it('rejects a past time today and a full slot', () => {
    let state = setup();
    expectCode(() => bookAppointment(state, ID, { date: '2026-12-09', time: '10:00', purpose: 'Certificate' }, alice, { now: { ...NOW, time: '10:10' } }), 'INVALID_INPUT');
    ({ state } = book(state, alice, '2026-12-10', '10:00'));
    ({ state } = book(state, bob, '2026-12-10', '10:00'));
    const err = expectCode(() => book(state, { actorId: 'holder-c', role: 'citizen' }, '2026-12-10', '10:00'), 'FULL');
    expect(err.message).toContain('full');
  });

  it('stops one holder taking two bookings on the same day', () => {
    let state = setup();
    ({ state } = book(state, alice, '2026-12-10', '10:00'));
    const err = expectCode(() => book(state, alice, '2026-12-10', '11:00'), 'DUPLICATE');
    expect(err.message).toContain('APT-000001');
    expect(book(state, alice, '2026-12-11', '11:00').booking.code).toBe('APT-000002');
  });

  it('never leaks the holder id in the public projection', () => {
    const { booking } = book(setup(), alice, '2026-12-10', '10:00');
    expect(toPublicBooking(booking)).not.toHaveProperty('holderId');
    expect(toPublicBooking(booking).history[0]).not.toHaveProperty('actorId');
  });
});

describe('cancellation', () => {
  const booked = () => book(setup(), alice, '2026-12-10', '10:00');

  it('cancels, frees the slot and keeps the record', () => {
    const { state } = booked();
    const r = cancelAppointment(state, 'bk-1', alice, { now: NOW });
    expect(r.booking.status).toBe('cancelled');
    expect(r.booking.history[0].action).toBe('cancelled');
    expect(getSlots(r.state, ID, '2026-12-10', NOW).slots[0].remaining).toBe(2);
    expect(r.state.bookings).toHaveLength(1);
  });

  it('keeps bookings private between holders but lets an administrator act', () => {
    const { state } = booked();
    expectCode(() => cancelAppointment(state, 'bk-1', bob, { now: NOW }), 'NOT_FOUND');
    expectCode(() => cancelAppointment(state, 'bk-1', null, { now: NOW }), 'FORBIDDEN');
    expect(cancelAppointment(state, 'bk-1', admin, { now: NOW }).booking.status).toBe('cancelled');
  });

  it('cannot cancel twice or after the cut-off, but an administrator can', () => {
    const { state } = booked();
    const done = cancelAppointment(state, 'bk-1', alice, { now: NOW }).state;
    expectCode(() => cancelAppointment(done, 'bk-1', alice, { now: NOW }), 'CONFLICT');
    const late = { date: '2026-12-10', time: '09:00', iso: NOW.iso };
    expectCode(() => cancelAppointment(state, 'bk-1', alice, { now: late }), 'TOO_LATE');
    expect(cancelAppointment(state, 'bk-1', admin, { now: late }).booking.status).toBe('cancelled');
    expectCode(() => cancelAppointment(state, 'bk-1', alice, { now: { date: '2026-12-11', time: '09:00', iso: NOW.iso } }), 'TOO_LATE');
  });

  it('lets a cancelled slot be booked by someone else', () => {
    let { state } = book(setup(), alice, '2026-12-10', '10:00');
    ({ state } = book(state, bob, '2026-12-10', '10:00'));
    expectCode(() => book(state, { actorId: 'holder-c', role: 'citizen' }, '2026-12-10', '10:00'), 'FULL');
    ({ state } = cancelAppointment(state, 'bk-1', alice, { now: NOW }));
    expect(book(state, { actorId: 'holder-c', role: 'citizen' }, '2026-12-10', '10:00').booking.code).toBe('APT-000003');
  });
});

describe('rescheduling', () => {
  const start = () => book(setup(), alice, '2026-12-10', '10:00').state;

  it('moves a booking, keeps its code and records history', () => {
    const r = rescheduleAppointment(start(), 'bk-1', { date: '2026-12-11', time: '11:00' }, alice, { now: NOW });
    expect(r.booking).toMatchObject({ date: '2026-12-11', time: '11:00', code: 'APT-000001', reschedules: 1 });
    expect(r.booking.history[0].action).toBe('rescheduled');
    expect(getSlots(r.state, ID, '2026-12-10', NOW).slots[0].remaining).toBe(2);
  });

  it('can move within the same day to another slot, and a full slot is refused', () => {
    let state = start();
    ({ state } = book(state, bob, '2026-12-10', '10:30'));
    ({ state } = book(state, { actorId: 'holder-c', role: 'citizen' }, '2026-12-10', '10:30'));
    expectCode(() => rescheduleAppointment(state, 'bk-1', { date: '2026-12-10', time: '10:30' }, alice, { now: NOW }), 'FULL');
    expect(rescheduleAppointment(state, 'bk-1', { date: '2026-12-10', time: '11:00' }, alice, { now: NOW }).booking.time).toBe('11:00');
  });

  it('rejects no-op, wrong owner, cancelled bookings and invalid targets', () => {
    const state = start();
    expectCode(() => rescheduleAppointment(state, 'bk-1', { date: '2026-12-10', time: '10:00' }, alice, { now: NOW }), 'NO_CHANGE');
    expectCode(() => rescheduleAppointment(state, 'bk-1', { date: '2026-12-11', time: '10:00' }, bob, { now: NOW }), 'NOT_FOUND');
    expectCode(() => rescheduleAppointment(state, 'bk-1', { date: '2026-12-12', time: '10:00' }, alice, { now: NOW }), 'INVALID_INPUT');
    const cancelled = cancelAppointment(state, 'bk-1', alice, { now: NOW }).state;
    expectCode(() => rescheduleAppointment(cancelled, 'bk-1', { date: '2026-12-11', time: '10:00' }, alice, { now: NOW }), 'CONFLICT');
  });

  it('refuses a clash with the holder own booking on the target day', () => {
    let state = start();
    ({ state } = book(state, alice, '2026-12-11', '10:00'));
    expectCode(() => rescheduleAppointment(state, 'bk-1', { date: '2026-12-11', time: '11:00' }, alice, { now: NOW }), 'DUPLICATE');
  });

  it('limits reschedules for citizens but not administrators', () => {
    let state = start();
    ({ state } = rescheduleAppointment(state, 'bk-1', { date: '2026-12-11', time: '10:00' }, alice, { now: NOW }));
    ({ state } = rescheduleAppointment(state, 'bk-1', { date: '2026-12-14', time: '10:00' }, alice, { now: NOW }));
    expectCode(() => rescheduleAppointment(state, 'bk-1', { date: '2026-12-15', time: '10:00' }, alice, { now: NOW }), 'LIMIT');
    expect(rescheduleAppointment(state, 'bk-1', { date: '2026-12-15', time: '10:00' }, admin, { now: NOW }).booking.reschedules).toBe(3);
  });

  it('is blocked inside the cut-off window', () => {
    const state = start();
    expectCode(() => rescheduleAppointment(state, 'bk-1', { date: '2026-12-11', time: '10:00' }, alice, { now: { date: '2026-12-10', time: '08:30', iso: NOW.iso } }), 'TOO_LATE');
  });
});

describe('listing and state', () => {
  it('shows a holder only their own bookings and an administrator everything', () => {
    let { state } = book(setup(), alice, '2026-12-10', '10:00');
    ({ state } = book(state, bob, '2026-12-10', '10:30'));
    expect(listBookings(state, alice)).toHaveLength(1);
    expect(listBookings(state, admin)).toHaveLength(2);
    expect(listBookings(state, admin, { date: '2026-12-11' })).toHaveLength(0);
    expectCode(() => listBookings(state, null), 'FORBIDDEN');
    expect(dayUsage(state, ID, '2026-12-10')).toEqual({ date: '2026-12-10', booked: 2, capacity: 6, remaining: 4 });
  });

  it('migrates junk safely and does not mutate input state', () => {
    expect(migrateCounterState(null).counters).toEqual([]);
    expect(migrateCounterState({ counters: [null, { counterId: 'a' }] }).counters).toEqual([]);
    const state = setup();
    const before = JSON.stringify(state);
    book(state, alice, '2026-12-10', '10:00');
    expect(JSON.stringify(state)).toBe(before);
  });

  it('ships clearly synthetic samples that validate and search', () => {
    const state = createSampleCounterState();
    expect(state.counters.length).toBeGreaterThanOrEqual(2);
    for (const c of state.counters) {
      expect(c.source.kind).toBe('synthetic_fixture');
      expect(validateCounterInput(c).ok).toBe(true);
    }
    expect(searchCounters(state, { query: 'property' })).toHaveLength(1);
    expect(searchCounters(state, { jurisdiction: 'sample city' })).toHaveLength(2);
    expect(searchCounters(state, { query: 'zzz' })).toHaveLength(0);
  });
});

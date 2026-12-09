import { describe, it, expect, beforeEach } from 'vitest';
import { createCounterAppointmentsHandler } from '../api/_lib/handlers/counter-appointments.js';
import { InMemoryCounterStore, resetDefaultCounterStoreForTests } from '../api/_lib/counterAppointmentStore.js';
import { createRateLimiter } from '../api/_lib/abuseGuard.js';

function createMockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) {
      this.headers[k] = v;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

// 2026-12-09 15:00 in India (a Wednesday). The sample counters open Monday to Friday.
const NOW_ISO = '2026-12-09T09:30:00.000Z';
const COUNTER = 'sample-city--sample-certificates-counter';
const newCounter = (over = {}) => ({
  name: 'Api Test Counter',
  jurisdiction: 'Sample City',
  open: '10:00',
  close: '12:00',
  slotMinutes: 30,
  capacityPerSlot: 1,
  dailyCapacity: 4,
  openDays: ['mon', 'tue', 'wed', 'thu', 'fri'],
  source: { name: 'Synthetic API notice', kind: 'official_notice' },
  lastVerifiedAt: '2026-12-01T00:00:00.000Z',
  ...over,
});

describe('Counter appointments API (#2844)', () => {
  let store;
  let handler;
  const call = async (method, url, { token, body } = {}) => {
    const res = createMockRes();
    await handler({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, body }, res);
    return res;
  };

  beforeEach(() => {
    resetDefaultCounterStoreForTests();
    store = new InMemoryCounterStore();
    handler = createCounterAppointmentsHandler({
      getStore: async () => store,
      now: () => NOW_ISO,
      rateLimiter: createRateLimiter({ limit: 300, windowMs: 60000 }),
      verifyActor: async (req) => {
        const auth = req.headers?.authorization;
        if (!auth) return { ok: false, status: 401, error: 'Authentication required.' };
        const map = {
          'Bearer alice': { actorId: 'a-1', role: 'citizen', jurisdiction: '*' },
          'Bearer bob': { actorId: 'b-1', role: 'citizen', jurisdiction: '*' },
          'Bearer admin': { actorId: 'adm-1', role: 'admin', jurisdiction: '*' },
          'Bearer admin-other': { actorId: 'adm-2', role: 'admin', jurisdiction: 'Other Town' },
        };
        return map[auth] ? { ok: true, ...map[auth] } : { ok: false, status: 401, error: 'Invalid or expired authentication token.' };
      },
    });
  });

  it('serves health, counters and slots publicly', async () => {
    expect((await call('GET', '/api/counter-appointments')).body.status).toBe('healthy');
    const list = await call('GET', '/api/counter-appointments/counters');
    expect(list.body.counters.length).toBeGreaterThan(1);
    expect(list.body.counters[0].history[0]).not.toHaveProperty('actorId');
    expect((await call('GET', '/api/counter-appointments/counters?q=property')).body.counters).toHaveLength(1);
    const slots = await call('GET', `/api/counter-appointments/counters/${COUNTER}/slots?date=2026-12-10`);
    expect(slots.statusCode).toBe(200);
    expect(slots.body.slots.length).toBe(6);
    const closed = await call('GET', `/api/counter-appointments/counters/${COUNTER}/slots?date=2026-12-12`);
    expect(closed.body.problem).toContain('weekday');
    expect((await call('GET', '/api/counter-appointments/counters/nope-none')).statusCode).toBe(404);
  });

  it('requires sign-in to book and validates the request', async () => {
    const body = { counterId: COUNTER, date: '2026-12-10', time: '10:00', purpose: 'Income certificate' };
    expect((await call('POST', '/api/counter-appointments/bookings', { body })).statusCode).toBe(401);
    expect((await call('POST', '/api/counter-appointments/bookings', { token: 'alice', body: '{bad' })).statusCode).toBe(400);
    expect((await call('POST', '/api/counter-appointments/bookings', { token: 'alice', body: { ...body, counterId: '!!' } })).statusCode).toBe(400);
    const badTime = await call('POST', '/api/counter-appointments/bookings', { token: 'alice', body: { ...body, time: '10:10' } });
    expect(badTime.statusCode).toBe(400);
    const pii = await call('POST', '/api/counter-appointments/bookings', { token: 'alice', body: { ...body, purpose: 'call 9876543210' } });
    expect(pii.statusCode).toBe(400);
  });

  it('books, blocks duplicates and full slots, then cancels and reschedules', async () => {
    const book = (token, time = '10:00', counterId = COUNTER) =>
      call('POST', '/api/counter-appointments/bookings', { token, body: { counterId, date: '2026-12-10', time, purpose: 'Income certificate' } });
    const first = await book('alice');
    expect(first.statusCode).toBe(201);
    expect(first.body.booking.code).toBe('APT-000001');
    expect(first.body.booking).not.toHaveProperty('holderId');
    expect((await book('alice', '11:00')).statusCode).toBe(409);
    await book('bob'); // slot capacity is 2 for this sample counter
    const third = await book('admin');
    expect(third.statusCode).toBe(409);
    expect(third.body.code).toBe('FULL');

    const id = first.body.booking.bookingId;
    expect((await call('POST', `/api/counter-appointments/bookings/${id}/cancel`, { token: 'bob', body: {} })).statusCode).toBe(404);
    const moved = await call('POST', `/api/counter-appointments/bookings/${id}/reschedule`, { token: 'alice', body: { date: '2026-12-11', time: '11:00' } });
    expect(moved.statusCode).toBe(200);
    expect(moved.body.booking).toMatchObject({ date: '2026-12-11', time: '11:00', code: 'APT-000001' });
    const cancelled = await call('POST', `/api/counter-appointments/bookings/${id}/cancel`, { token: 'alice', body: {} });
    expect(cancelled.body.booking.status).toBe('cancelled');
    expect((await call('POST', `/api/counter-appointments/bookings/${id}/cancel`, { token: 'alice', body: {} })).statusCode).toBe(409);
  });

  it('shows holders only their own bookings, and administrators all', async () => {
    const book = (token) => call('POST', '/api/counter-appointments/bookings', { token, body: { counterId: COUNTER, date: '2026-12-10', time: '10:00', purpose: 'Certificate' } });
    await book('alice');
    await book('bob');
    expect((await call('GET', '/api/counter-appointments/bookings', { token: 'alice' })).body.bookings).toHaveLength(1);
    expect((await call('GET', '/api/counter-appointments/bookings', { token: 'admin' })).body.bookings).toHaveLength(2);
    expect((await call('GET', '/api/counter-appointments/bookings')).statusCode).toBe(401);
  });

  it('keeps counter and capacity edits admin-only and jurisdiction-scoped', async () => {
    expect((await call('POST', '/api/counter-appointments/counters', { token: 'alice', body: newCounter() })).statusCode).toBe(403);
    expect((await call('POST', '/api/counter-appointments/counters', { token: 'admin-other', body: newCounter() })).statusCode).toBe(403);
    const made = await call('POST', '/api/counter-appointments/counters', { token: 'admin', body: newCounter() });
    expect(made.statusCode).toBe(201);
    expect((await call('POST', '/api/counter-appointments/counters', { token: 'admin', body: newCounter() })).statusCode).toBe(409);
    expect((await call('POST', '/api/counter-appointments/counters', { token: 'admin', body: newCounter({ name: '' }) })).statusCode).toBe(400);

    const cap = `/api/counter-appointments/counters/${COUNTER}/capacity`;
    expect((await call('PUT', cap, { token: 'alice', body: { date: '2026-12-10', capacity: 1 } })).statusCode).toBe(403);
    expect((await call('PUT', cap, { token: 'admin-other', body: { date: '2026-12-10', capacity: 1 } })).statusCode).toBe(403);
    const ok = await call('PUT', cap, { token: 'admin', body: { date: '2026-12-10', capacity: 1 } });
    expect(ok.statusCode).toBe(200);
    const slots = await call('GET', `/api/counter-appointments/counters/${COUNTER}/slots?date=2026-12-10`);
    expect(slots.body.dayRemaining).toBe(1);
    expect((await call('PUT', cap, { token: 'admin', body: { date: 'bad', capacity: 1 } })).statusCode).toBe(400);
  });

  it('refuses a capacity cut below existing bookings and writes an audit log', async () => {
    const book = (token, time) => call('POST', '/api/counter-appointments/bookings', { token, body: { counterId: COUNTER, date: '2026-12-10', time, purpose: 'Certificate' } });
    await book('alice', '10:00');
    await book('bob', '10:30');
    const cut = await call('PUT', `/api/counter-appointments/counters/${COUNTER}/capacity`, { token: 'admin', body: { date: '2026-12-10', capacity: 1 } });
    expect(cut.statusCode).toBe(409);
    expect(cut.body.code).toBe('CONFLICT');
    const audit = await call('GET', '/api/counter-appointments/audit-log', { token: 'admin' });
    expect(audit.body.entries[0].action).toBe('BOOK');
    expect((await call('GET', '/api/counter-appointments/audit-log', { token: 'alice' })).statusCode).toBe(403);
  });

  it('returns 404, 429 and 503 where expected', async () => {
    expect((await call('GET', '/api/counter-appointments/unknown', { token: 'admin' })).statusCode).toBe(404);
    const limited = createCounterAppointmentsHandler({ getStore: async () => store, rateLimiter: createRateLimiter({ limit: 1, windowMs: 60000 }) });
    const a = createMockRes();
    await limited({ method: 'GET', url: '/api/counter-appointments', headers: {} }, a);
    const b = createMockRes();
    await limited({ method: 'GET', url: '/api/counter-appointments', headers: {} }, b);
    expect([a.statusCode, b.statusCode]).toEqual([200, 429]);
    const down = createCounterAppointmentsHandler({ getStore: async () => { throw new Error('down'); }, rateLimiter: createRateLimiter({ limit: 5, windowMs: 60000 }) });
    const c = createMockRes();
    await down({ method: 'GET', url: '/api/counter-appointments', headers: {} }, c);
    expect(c.statusCode).toBe(503);
  });
});

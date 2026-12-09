/* global process */
/**
 * api/_lib/handlers/counter-appointments.js
 *
 * Serverless API for citizen appointment booking at civic counters (#2844):
 *   GET  /api/counter-appointments                               health
 *   GET  /api/counter-appointments/counters?q=&jurisdiction=     public list
 *   GET  /api/counter-appointments/counters/:id                  public record + change history
 *   GET  /api/counter-appointments/counters/:id/slots?date=      public slots with remaining capacity
 *   POST /api/counter-appointments/counters                      admin: create
 *   PUT  /api/counter-appointments/counters/:id                  admin: update settings
 *   PUT  /api/counter-appointments/counters/:id/capacity         admin: set or clear one date's capacity
 *   GET  /api/counter-appointments/bookings                      signed-in: own bookings (admin: any, filterable)
 *   POST /api/counter-appointments/bookings                      signed-in: book a slot
 *   POST /api/counter-appointments/bookings/:id/cancel           holder or admin
 *   POST /api/counter-appointments/bookings/:id/reschedule       holder or admin
 *   GET  /api/counter-appointments/audit-log                     admin
 */

import { createRateLimiter, clientKey } from '../abuseGuard.js';
import { bearerToken } from '../firebaseToken.js';
import { resolveRole } from '../../../src/services/roleService.js';
import {
  COUNTER_SCHEMA_VERSION,
  CounterAppointmentError,
  DEFAULT_UTC_OFFSET_MINUTES,
  bookAppointment,
  cancelAppointment,
  createCounter,
  getSlots,
  listBookings,
  localNow,
  rescheduleAppointment,
  searchCounters,
  setDailyCapacity,
  toPublicBooking,
  toPublicCounter,
  updateCounter,
} from '../../../src/services/counterAppointmentService.js';
import { getProductionCounterStore } from '../counterAppointmentStore.js';

const ID_SEGMENT = /^[a-z0-9][a-z0-9_-]{1,127}$/i;
const defaultRateLimiter = createRateLimiter({ limit: 60, windowMs: 60 * 1000 });

const STATUS_BY_CODE = {
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  DUPLICATE: 409,
  CONFLICT: 409,
  NO_CHANGE: 409,
  FULL: 409,
  TOO_LATE: 409,
  INVALID_INPUT: 400,
  LIMIT: 429,
};

function parseBody(body) {
  if (typeof body === 'string') {
    try {
      const parsed = JSON.parse(body);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }
  return body && typeof body === 'object' ? body : null;
}

function parseUrlQuery(url) {
  const q = {};
  const idx = (url || '').indexOf('?');
  if (idx === -1) return q;
  for (const pair of url.slice(idx + 1).split('&')) {
    if (!pair) continue;
    const eq = pair.indexOf('=');
    try {
      if (eq === -1) q[decodeURIComponent(pair)] = '';
      else q[decodeURIComponent(pair.slice(0, eq))] = decodeURIComponent(pair.slice(eq + 1));
    } catch {
      // Ignore malformed escape sequences.
    }
  }
  return q;
}

export async function defaultVerifyCounterActor(req) {
  const token = bearerToken(req.headers || {});
  if (!token) return { ok: false, status: 401, error: 'Authentication required.' };

  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) return { ok: false, status: 503, error: 'Authentication service is not configured.' };

  try {
    const { verifyToken, createClerkClient } = await import('@clerk/backend');
    const claims = await verifyToken(token, { secretKey });
    const clerk = createClerkClient({ secretKey });
    const user = await clerk.users.getUser(claims.sub);
    const role = resolveRole(user?.publicMetadata);
    const jurisdiction =
      typeof user?.publicMetadata?.jurisdiction === 'string' && user.publicMetadata.jurisdiction.trim()
        ? user.publicMetadata.jurisdiction.trim()
        : '*';
    return { ok: true, actorId: claims.sub, role, jurisdiction };
  } catch {
    return { ok: false, status: 401, error: 'Invalid or expired authentication token.' };
  }
}

function isJurisdictionAuthorized(operatorJurisdiction, targetJurisdiction) {
  if (!operatorJurisdiction || operatorJurisdiction === '*') return true;
  if (!targetJurisdiction) return false;
  return operatorJurisdiction.toLowerCase() === String(targetJurisdiction).trim().toLowerCase();
}

function sendError(res, err) {
  if (err instanceof CounterAppointmentError) {
    return res.status(STATUS_BY_CODE[err.code] || 400).json({ error: err.message, code: err.code, details: err.details });
  }
  return res.status(500).json({ error: 'Unexpected error.' });
}

export function createCounterAppointmentsHandler({
  verifyActor = defaultVerifyCounterActor,
  getStore = getProductionCounterStore,
  rateLimiter = defaultRateLimiter,
  now = () => new Date().toISOString(),
} = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json');

    const method = (req.method || 'GET').toUpperCase();
    const url = req.url || '';
    const query = { ...parseUrlQuery(url), ...(req.query || {}) };
    const segments = url.split('?')[0].split('/').filter(Boolean);
    const rest = segments[0] === 'api' ? segments.slice(2) : segments.slice(1);
    const body0 = rest[0];
    const out = (status, payload) => res.status(status).json({ schemaVersion: COUNTER_SCHEMA_VERSION, ...payload });

    const rate = rateLimiter.take(clientKey(req));
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      return res.status(429).json({ error: 'Rate limit exceeded.', code: 'ERR_RATE_LIMIT' });
    }

    let store;
    try {
      store = await getStore();
    } catch {
      return res.status(503).json({ error: 'Appointment store unavailable.' });
    }

    try {
      if (method === 'GET' && rest.length === 0) {
        return out(200, { service: 'counter-appointments', status: 'healthy' });
      }

      if (method === 'GET' && body0 === 'counters') {
        const state = await store.getState();
        if (rest.length === 1) {
          return out(200, { counters: searchCounters(state, { query: query.q, jurisdiction: query.jurisdiction }).map(toPublicCounter) });
        }
        if (!ID_SEGMENT.test(rest[1])) return res.status(400).json({ error: 'Invalid counter id.' });
        const counter = state.counters.find((c) => c.counterId === rest[1]);
        if (!counter) return res.status(404).json({ error: 'Counter not found.' });
        if (rest.length === 2) return out(200, { counter: toPublicCounter(counter) });
        if (rest.length === 3 && rest[2] === 'slots') {
          const local = localNow(now(), DEFAULT_UTC_OFFSET_MINUTES);
          return out(200, getSlots(state, counter.counterId, query.date, local));
        }
      }

      const auth = await verifyActor(req);
      if (!auth?.ok) return res.status(auth?.status || 401).json({ error: auth?.error || 'Authentication required.' });
      const role = auth.role === 'admin' ? 'admin' : 'citizen';
      const actor = { actorId: auth.actorId, role };
      const local = localNow(now(), DEFAULT_UTC_OFFSET_MINUTES);
      const nowArg = { now: local };

      if (method === 'GET' && body0 === 'audit-log' && rest.length === 1) {
        if (role !== 'admin') return res.status(403).json({ error: 'Admin role required.' });
        return out(200, { entries: await store.listAuditLog({ limit: query.limit }) });
      }

      if (method === 'GET' && body0 === 'bookings' && rest.length === 1) {
        const state = await store.getState();
        const list = listBookings(state, actor, { counterId: query.counterId, date: query.date });
        return out(200, { bookings: role === 'admin' ? list : list.map(toPublicBooking) });
      }

      if (method !== 'POST' && method !== 'PUT') return res.status(404).json({ error: 'Counter appointments endpoint not found.' });
      const body = parseBody(req.body);
      if (!body) return res.status(400).json({ error: 'Request body must be valid JSON.' });
      const state = await store.getState();
      const audit = (action, targetId, summary) => store.appendAuditLog({ action, actorId: auth.actorId, role, targetId, summary });

      if (method === 'POST' && body0 === 'counters' && rest.length === 1) {
        if (role !== 'admin') return res.status(403).json({ error: 'Admin role required to publish counters.' });
        if (!isJurisdictionAuthorized(auth.jurisdiction, body.jurisdiction)) {
          return res.status(403).json({ error: `Operator jurisdiction '${auth.jurisdiction}' cannot publish for '${body.jurisdiction}'.` });
        }
        const result = createCounter(state, body, actor, nowArg);
        await store.setState(result.state);
        await audit('CREATE_COUNTER', result.counter.counterId, 'Published counter.');
        return out(201, { counter: toPublicCounter(result.counter) });
      }

      if (method === 'PUT' && body0 === 'counters' && (rest.length === 2 || (rest.length === 3 && rest[2] === 'capacity'))) {
        if (role !== 'admin') return res.status(403).json({ error: 'Admin role required to change counters.' });
        if (!ID_SEGMENT.test(rest[1])) return res.status(400).json({ error: 'Invalid counter id.' });
        const existing = state.counters.find((c) => c.counterId === rest[1]);
        if (!existing) return res.status(404).json({ error: 'Counter not found.' });
        if (!isJurisdictionAuthorized(auth.jurisdiction, existing.jurisdiction)) {
          return res.status(403).json({ error: `Operator jurisdiction '${auth.jurisdiction}' cannot edit '${existing.jurisdiction}'.` });
        }
        const result =
          rest.length === 3
            ? setDailyCapacity(state, rest[1], body.date, body.capacity === undefined ? null : body.capacity, actor, nowArg)
            : updateCounter(state, rest[1], body, actor, nowArg);
        await store.setState(result.state);
        await audit('UPDATE_COUNTER', rest[1], `Changed ${result.changedFields.join(', ')}.`);
        return out(200, { counter: toPublicCounter(result.counter) });
      }

      if (method === 'POST' && body0 === 'bookings' && rest.length === 1) {
        if (!ID_SEGMENT.test(String(body.counterId || ''))) return res.status(400).json({ error: 'Invalid counter id.' });
        const result = bookAppointment(state, body.counterId, body, actor, nowArg);
        await store.setState(result.state);
        await audit('BOOK', result.booking.bookingId, `Booked ${result.booking.date} ${result.booking.time}.`);
        return out(201, { booking: toPublicBooking(result.booking) });
      }

      if (method === 'POST' && body0 === 'bookings' && rest.length === 3 && (rest[2] === 'cancel' || rest[2] === 'reschedule')) {
        if (!ID_SEGMENT.test(rest[1])) return res.status(400).json({ error: 'Invalid booking id.' });
        const result =
          rest[2] === 'cancel'
            ? cancelAppointment(state, rest[1], actor, { ...nowArg, reason: body.reason })
            : rescheduleAppointment(state, rest[1], body, actor, nowArg);
        await store.setState(result.state);
        await audit(rest[2] === 'cancel' ? 'CANCEL' : 'RESCHEDULE', rest[1], `Booking ${rest[2]}.`);
        return out(200, { booking: toPublicBooking(result.booking) });
      }
    } catch (err) {
      return sendError(res, err);
    }

    return res.status(404).json({ error: 'Counter appointments endpoint not found.' });
  };
}

export default createCounterAppointmentsHandler();

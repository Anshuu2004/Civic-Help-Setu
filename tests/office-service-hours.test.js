import { describe, it, expect, beforeEach } from 'vitest';
import { createOfficeServiceHoursHandler } from '../api/_lib/handlers/office-service-hours.js';
import {
  InMemoryOfficeHoursStore,
  resetDefaultOfficeHoursStoreForTests,
} from '../api/_lib/officeServiceHoursStore.js';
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

const NOW = '2026-12-09T10:00:00.000Z';
const day = { open: '10:00', close: '17:00' };
const newOffice = (over = {}) => ({
  name: 'Api Test Office',
  jurisdiction: 'Sample City',
  weeklyHours: { mon: day, tue: day, wed: day, thu: day, fri: day, sat: null, sun: null },
  counters: [],
  holidays: [],
  source: { name: 'Synthetic API notice', kind: 'official_notice' },
  lastVerifiedAt: '2026-12-01T00:00:00.000Z',
  ...over,
});

describe('Office service hours API (#2843)', () => {
  let store;
  let handler;

  const call = async (method, url, { token, body } = {}) => {
    const res = createMockRes();
    await handler({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, body }, res);
    return res;
  };

  beforeEach(() => {
    resetDefaultOfficeHoursStoreForTests();
    store = new InMemoryOfficeHoursStore();
    handler = createOfficeServiceHoursHandler({
      getStore: async () => store,
      now: () => NOW,
      rateLimiter: createRateLimiter({ limit: 200, windowMs: 60000 }),
      verifyActor: async (req) => {
        const auth = req.headers?.authorization;
        if (!auth) return { ok: false, status: 401, error: 'Authentication required.' };
        if (auth === 'Bearer citizen') return { ok: true, actorId: 'c-1', role: 'citizen', jurisdiction: '*' };
        if (auth === 'Bearer admin') return { ok: true, actorId: 'a-1', role: 'admin', jurisdiction: '*' };
        if (auth === 'Bearer admin-other') return { ok: true, actorId: 'a-2', role: 'admin', jurisdiction: 'Other Town' };
        return { ok: false, status: 401, error: 'Invalid or expired authentication token.' };
      },
    });
  });

  it('serves health and the public list without authentication', async () => {
    expect((await call('GET', '/api/office-service-hours')).body.status).toBe('healthy');
    const list = await call('GET', '/api/office-service-hours/offices');
    expect(list.statusCode).toBe(200);
    expect(list.body.offices.length).toBeGreaterThan(0);
    expect(list.body.offices[0].history[0]).not.toHaveProperty('actorId');
    const filtered = await call('GET', '/api/office-service-hours/offices?q=zonal');
    expect(filtered.body.offices).toHaveLength(1);
    const one = await call('GET', `/api/office-service-hours/offices/${list.body.offices[0].officeId}`);
    expect(one.statusCode).toBe(200);
    expect((await call('GET', '/api/office-service-hours/offices/does-not-exist')).statusCode).toBe(404);
  });

  it('rejects unauthenticated and citizen edits, allows an admin', async () => {
    const anon = await call('POST', '/api/office-service-hours/offices', { body: newOffice() });
    expect(anon.statusCode).toBe(401);
    const cit = await call('POST', '/api/office-service-hours/offices', { token: 'citizen', body: newOffice() });
    expect(cit.statusCode).toBe(403);
    const bad = await call('POST', '/api/office-service-hours/offices', { token: 'bogus', body: newOffice() });
    expect(bad.statusCode).toBe(401);
    const ok = await call('POST', '/api/office-service-hours/offices', { token: 'admin', body: newOffice() });
    expect(ok.statusCode).toBe(201);
    expect(ok.body.office.officeId).toBe('sample-city--api-test-office');
    const dup = await call('POST', '/api/office-service-hours/offices', { token: 'admin', body: newOffice() });
    expect(dup.statusCode).toBe(409);
    expect(dup.body.code).toBe('DUPLICATE');
  });

  it('returns validation errors for invalid input and malformed JSON', async () => {
    const invalid = await call('POST', '/api/office-service-hours/offices', { token: 'admin', body: newOffice({ name: '' }) });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.body.details.join(' ')).toContain('Office name');
    const garbage = await call('POST', '/api/office-service-hours/offices', { token: 'admin', body: '{not json' });
    expect(garbage.statusCode).toBe(400);
  });

  it('enforces jurisdiction scope for operators', async () => {
    const res = await call('POST', '/api/office-service-hours/offices', { token: 'admin-other', body: newOffice() });
    expect(res.statusCode).toBe(403);
    const list = await call('GET', '/api/office-service-hours/offices');
    const id = list.body.offices[0].officeId;
    const edit = await call('PUT', `/api/office-service-hours/offices/${id}`, { token: 'admin-other', body: { notes: 'Changed by wrong operator' } });
    expect(edit.statusCode).toBe(403);
  });

  it('updates a record, appends history and the audit log', async () => {
    const list = await call('GET', '/api/office-service-hours/offices');
    const id = list.body.offices[0].officeId;
    const edit = await call('PUT', `/api/office-service-hours/offices/${id}`, {
      token: 'admin',
      body: { notes: 'Updated notice', changeNote: 'Notes refreshed.' },
    });
    expect(edit.statusCode).toBe(200);
    expect(edit.body.office.history[0].summary).toBe('Notes refreshed.');
    const noop = await call('PUT', `/api/office-service-hours/offices/${id}`, { token: 'admin', body: { notes: 'Updated notice' } });
    expect(noop.statusCode).toBe(409);
    const missing = await call('PUT', '/api/office-service-hours/offices/nope-office', { token: 'admin', body: { notes: 'x' } });
    expect(missing.statusCode).toBe(404);
    const audit = await call('GET', '/api/office-service-hours/audit-log', { token: 'admin' });
    expect(audit.body.entries[0].action).toBe('UPDATE_OFFICE');
    expect((await call('GET', '/api/office-service-hours/audit-log', { token: 'citizen' })).statusCode).toBe(403);
  });

  it('runs the correction workflow end to end', async () => {
    const list = await call('GET', '/api/office-service-hours/offices');
    const id = list.body.offices[0].officeId;
    const path = `/api/office-service-hours/offices/${id}/corrections`;
    expect((await call('POST', path, { body: { field: 'other', message: 'Hours on the door differ.' } })).statusCode).toBe(401);
    expect((await call('POST', path, { token: 'citizen', body: { field: 'other', message: 'short' } })).statusCode).toBe(400);
    const sent = await call('POST', path, { token: 'citizen', body: { field: 'other', message: 'Hours on the door differ.' } });
    expect(sent.statusCode).toBe(201);
    expect((await call('POST', path, { token: 'citizen', body: { field: 'other', message: 'Hours on the door differ.' } })).statusCode).toBe(409);

    expect((await call('GET', '/api/office-service-hours/corrections', { token: 'citizen' })).statusCode).toBe(403);
    const queue = await call('GET', '/api/office-service-hours/corrections', { token: 'admin' });
    expect(queue.body.corrections).toHaveLength(1);

    const cid = sent.body.correction.correctionId;
    const resolvePath = `/api/office-service-hours/corrections/${cid}/resolve`;
    expect((await call('POST', resolvePath, { token: 'citizen', body: { decision: 'accepted' } })).statusCode).toBe(403);
    const done = await call('POST', resolvePath, { token: 'admin', body: { decision: 'accepted', note: 'Checked.' } });
    expect(done.statusCode).toBe(200);
    expect(done.body.correction.status).toBe('accepted');
    expect((await call('POST', resolvePath, { token: 'admin', body: { decision: 'rejected' } })).statusCode).toBe(409);
  });

  it('returns 404 for unknown routes, 429 when rate limited and 503 when the store is down', async () => {
    expect((await call('GET', '/api/office-service-hours/unknown', { token: 'admin' })).statusCode).toBe(404);

    const limited = createOfficeServiceHoursHandler({
      getStore: async () => store,
      rateLimiter: createRateLimiter({ limit: 1, windowMs: 60000 }),
    });
    const r1 = createMockRes();
    await limited({ method: 'GET', url: '/api/office-service-hours', headers: {} }, r1);
    const r2 = createMockRes();
    await limited({ method: 'GET', url: '/api/office-service-hours', headers: {} }, r2);
    expect(r1.statusCode).toBe(200);
    expect(r2.statusCode).toBe(429);

    const down = createOfficeServiceHoursHandler({
      getStore: async () => {
        throw new Error('down');
      },
      rateLimiter: createRateLimiter({ limit: 10, windowMs: 60000 }),
    });
    const r3 = createMockRes();
    await down({ method: 'GET', url: '/api/office-service-hours', headers: {} }, r3);
    expect(r3.statusCode).toBe(503);
  });
});

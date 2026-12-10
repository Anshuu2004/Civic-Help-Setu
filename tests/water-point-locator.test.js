/* global process */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createWaterPointLocatorHandler, defaultResolveActor } from '../api/_lib/handlers/water-point-locator.js';
import { InMemoryWaterPointStore } from '../api/_lib/waterPointLocatorStore.js';
import { createRateLimiter } from '../api/_lib/abuseGuard.js';

const NOW = '2026-12-09T06:30:00.000Z';
const source = { name: 'Demo Water Department (synthetic)', url: 'https://example.org/register' };

function call(handler, { method = 'GET', url, body, headers = {} }) {
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      headers: {},
      setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
      status(c) { this.statusCode = c; return this; },
      json(payload) { resolve({ status: this.statusCode, body: payload, headers: this.headers }); return this; },
    };
    Promise.resolve(handler({ method, url, body, headers }, res)).catch(reject);
  });
}

const as = (role, id = `${role}-1`, extra = {}) => ({ 'x-user-role': role, 'x-user-id': id, ...extra });
const goodPoint = (over = {}) => ({
  name: 'Test Tap by Demo Temple', ward: 'Ward 4 (demo)', locality: 'Demo Temple Road', lat: 26.9, lng: 81.0,
  sourceType: 'tap', hours: { open: '06:00', close: '20:00' }, accessibilityNotes: 'Level approach.', ...over,
});

describe('api/water-point-locator', () => {
  let store;
  let handler;
  const env = { ...process.env };

  beforeEach(() => {
    delete process.env.CLERK_SECRET_KEY;
    process.env.NODE_ENV = 'test';
    delete process.env.VERCEL_ENV;
    store = new InMemoryWaterPointStore();
    handler = createWaterPointLocatorHandler({
      getStore: async () => store,
      now: () => NOW,
      rateLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
      writeLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
    });
  });
  afterEach(() => {
    process.env = { ...env };
  });

  it('lists published points publicly with wards, and filters by ward and search', async () => {
    const all = await call(handler, { url: '/api/water-point-locator/points' });
    expect(all.status).toBe(200);
    expect(all.body.count).toBe(6);
    expect(all.body.wards).toEqual(['Ward 4 (demo)', 'Ward 7 (demo)', 'Ward 9 (demo)']);
    expect(all.headers['cache-control']).toBe('no-store');
    const w7 = await call(handler, { url: '/api/water-point-locator/points?ward=Ward%207%20(demo)&q=tank' });
    expect(w7.body.points.map((p) => p.id)).toEqual(['wp-seed-005']);
    const empty = await call(handler, { url: '/api/water-point-locator/points?q=nothing-here' });
    expect(empty.body.count).toBe(0);
  });

  it('sorts by distance with lat and lng, and ignores bad coordinates', async () => {
    const near = await call(handler, { url: '/api/water-point-locator/points?lat=26.8711&lng=80.9555' });
    expect(near.body.points[0].id).toBe('wp-seed-006');
    const bad = await call(handler, { url: '/api/water-point-locator/points?lat=abc&lng=1' });
    expect(bad.status).toBe(200);
    expect(bad.body.points[0].distanceM).toBeUndefined();
  });

  it('returns one point, 404 for unknown and 400 for a bad id', async () => {
    expect((await call(handler, { url: '/api/water-point-locator/points/wp-seed-001' })).body.point.name).toMatch(/Demo Park/);
    expect((await call(handler, { url: '/api/water-point-locator/points/wp-nope-1' })).status).toBe(404);
    expect((await call(handler, { url: '/api/water-point-locator/points/..%2Fx' })).status).toBe(400);
  });

  it('does not expose pending points publicly', async () => {
    const made = await call(handler, { method: 'POST', url: '/api/water-point-locator/points', body: goodPoint(), headers: as('citizen') });
    expect(made.status).toBe(201);
    expect(made.body.status).toBe('pending');
    const id = made.body.point.id;
    expect((await call(handler, { url: `/api/water-point-locator/points/${id}` })).status).toBe(404);
    expect((await call(handler, { url: '/api/water-point-locator/points' })).body.count).toBe(6);
  });

  it('requires sign in for writes', async () => {
    const r = await call(handler, { method: 'POST', url: '/api/water-point-locator/points', body: goodPoint() });
    expect(r.status).toBe(401);
    const q = await call(handler, { url: '/api/water-point-locator/moderation/queue' });
    expect(q.status).toBe(401);
  });

  it('never trusts dev headers in production', async () => {
    process.env.NODE_ENV = 'production';
    const r = await call(handler, { method: 'POST', url: '/api/water-point-locator/points', body: goodPoint(), headers: as('admin') });
    expect(r.status).toBe(503);
  });

  it('requires a bearer token when Clerk is configured', async () => {
    process.env.CLERK_SECRET_KEY = 'sk_test_synthetic';
    const r = await defaultResolveActor({ headers: as('admin') });
    expect(r).toMatchObject({ ok: false, status: 401 });
    const bad = await defaultResolveActor({ headers: { authorization: 'Bearer not-a-real-token' } });
    expect(bad).toMatchObject({ ok: false, status: 401 });
  });

  it('returns field errors for invalid input and rejects bad bodies', async () => {
    const r = await call(handler, { method: 'POST', url: '/api/water-point-locator/points', body: goodPoint({ lat: 200, name: '' }), headers: as('citizen') });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('VALIDATION_FAILED');
    expect(r.body.details.map((d) => d.field)).toEqual(expect.arrayContaining(['name', 'lat']));
    const bad = await call(handler, { method: 'POST', url: '/api/water-point-locator/points', body: '{not json', headers: as('citizen') });
    expect(bad.status).toBe(400);
    const big = await call(handler, { method: 'POST', url: '/api/water-point-locator/points', body: { name: 'x'.repeat(9000) }, headers: as('citizen') });
    expect(big.status).toBe(400);
    const arr = await call(handler, { method: 'POST', url: '/api/water-point-locator/points', body: [], headers: as('citizen') });
    expect(arr.status).toBe(400);
  });

  it('answers 409 for a duplicate point with the matching point named', async () => {
    const r = await call(handler, { method: 'POST', url: '/api/water-point-locator/points', body: goodPoint({ name: 'Sample Tap near Demo Park' }), headers: as('citizen') });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('DUPLICATE_POINT');
    expect(r.body.details[0].id).toBe('wp-seed-001');
  });

  it('takes a citizen report as pending and refuses a repeat with 409', async () => {
    const url = '/api/water-point-locator/points/wp-seed-001/reports';
    const first = await call(handler, { method: 'POST', url, body: { status: 'broken', note: 'No flow' }, headers: as('citizen', 'cit-9') });
    expect(first.status).toBe(201);
    expect(first.body.moderation).toBe('pending');
    expect(first.body.point.operational.status).toBe('unknown');
    const again = await call(handler, { method: 'POST', url, body: { status: 'broken' }, headers: as('citizen', 'cit-9') });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('DUPLICATE_REPORT');
    const other = await call(handler, { method: 'POST', url, body: { status: 'broken' }, headers: as('citizen', 'cit-10') });
    expect(other.status).toBe(201);
    const none = await call(handler, { method: 'POST', url: '/api/water-point-locator/points/wp-seed-999/reports', body: { status: 'broken' }, headers: as('citizen') });
    expect(none.status).toBe(404);
  });

  it('blocks citizens from the queue and from every moderation endpoint', async () => {
    expect((await call(handler, { url: '/api/water-point-locator/moderation/queue', headers: as('citizen') })).status).toBe(403);
    const m = await call(handler, { method: 'POST', url: '/api/water-point-locator/points/wp-seed-001/moderation', body: { action: 'confirm', reason: 'I say it is fine' }, headers: as('citizen') });
    expect(m.status).toBe(403);
    expect(m.body.code).toBe('FORBIDDEN');
    const r = await call(handler, { method: 'POST', url: '/api/water-point-locator/points/wp-seed-001/reports/rep-1/moderation', body: { decision: 'approve' }, headers: as('citizen') });
    expect(r.status).toBe(403);
    // the stored record is unchanged
    expect((await store.getPoint('wp-seed-001')).history).toHaveLength(1);
  });

  it('lets a moderator confirm, correct and review reports, and keeps history', async () => {
    const base = '/api/water-point-locator/points/wp-seed-001';
    await call(handler, { method: 'POST', url: `${base}/reports`, body: { status: 'no_supply' }, headers: as('citizen', 'c1') });
    await call(handler, { method: 'POST', url: `${base}/reports`, body: { status: 'no_supply' }, headers: as('citizen', 'c2') });
    const queue = await call(handler, { url: '/api/water-point-locator/moderation/queue', headers: as('admin') });
    expect(queue.body.items.filter((i) => i.kind === 'report')).toHaveLength(2);

    for (const item of queue.body.items) {
      const out = await call(handler, { method: 'POST', url: `${base}/reports/${item.reportId}/moderation`, body: { decision: 'approve' }, headers: as('admin') });
      expect(out.status).toBe(200);
    }
    expect((await call(handler, { url: base })).body.point.operational.status).toBe('no_supply');
    const twice = await call(handler, { method: 'POST', url: `${base}/reports/${queue.body.items[0].reportId}/moderation`, body: { decision: 'reject' }, headers: as('admin') });
    expect(twice.status).toBe(409);

    const bad = await call(handler, { method: 'POST', url: `${base}/moderation`, body: { action: 'correct', reason: 'short' }, headers: as('admin') });
    expect(bad.status).toBe(400);
    const fixed = await call(handler, {
      method: 'POST', url: `${base}/moderation`, headers: as('admin'),
      body: { action: 'correct', reason: 'timings changed on notice', officialSource: source, changes: { hours: { open: '07:00', close: '19:00' } } },
    });
    expect(fixed.status).toBe(200);
    expect(fixed.body.point.hours.open).toBe('07:00');
    const last = fixed.body.point.history.at(-1);
    expect(last).toMatchObject({ action: 'corrected', actorRole: 'admin', changedFields: ['hours'] });
    expect(JSON.stringify(fixed.body)).not.toContain('mod-');
    const conf = await call(handler, { method: 'POST', url: `${base}/moderation`, body: { action: 'confirm', reason: 'checked on site today' }, headers: as('admin') });
    expect(conf.body.point.lastVerifiedAt).toBe(NOW);
    expect(store.audit.length).toBeGreaterThanOrEqual(6);
  });

  it('publishes a suggestion only through a moderator with an official source', async () => {
    const made = await call(handler, { method: 'POST', url: '/api/water-point-locator/points', body: goodPoint(), headers: as('citizen') });
    const id = made.body.point.id;
    const noSource = await call(handler, { method: 'POST', url: `/api/water-point-locator/points/${id}/moderation`, body: { action: 'confirm', reason: 'visited and checked' }, headers: as('admin') });
    expect(noSource.status).toBe(400);
    const ok = await call(handler, { method: 'POST', url: `/api/water-point-locator/points/${id}/moderation`, body: { action: 'confirm', reason: 'visited and checked', officialSource: source }, headers: as('admin') });
    expect(ok.status).toBe(200);
    expect((await call(handler, { url: `/api/water-point-locator/points/${id}` })).status).toBe(200);
  });

  it('scopes a ward moderator to their ward in the queue and in actions', async () => {
    const made = await call(handler, { method: 'POST', url: '/api/water-point-locator/points', body: goodPoint({ ward: 'Ward 9 (demo)', name: 'Other Tap', lat: 26.95, lng: 81.05 }), headers: as('citizen') });
    expect(made.status).toBe(201);
    const scoped = as('admin', 'mod-w4', { 'x-user-jurisdiction': 'Ward 4 (demo)' });
    const q = await call(handler, { url: '/api/water-point-locator/moderation/queue', headers: scoped });
    expect(q.body.items).toEqual([]);
    const act = await call(handler, { method: 'POST', url: `/api/water-point-locator/points/${made.body.point.id}/moderation`, body: { action: 'reject', reason: 'not in my ward at all' }, headers: scoped });
    expect(act.status).toBe(403);
    expect(act.body.code).toBe('OUT_OF_SCOPE');
  });

  it('answers 429 with Retry-After when the rate limit is hit', async () => {
    const limited = createWaterPointLocatorHandler({ getStore: async () => store, now: () => NOW, rateLimiter: createRateLimiter({ limit: 2, windowMs: 60000 }) });
    const headers = { 'x-real-ip': '203.0.113.9' };
    await call(limited, { url: '/api/water-point-locator/points', headers });
    await call(limited, { url: '/api/water-point-locator/points', headers });
    const third = await call(limited, { url: '/api/water-point-locator/points', headers });
    expect(third.status).toBe(429);
    expect(Number(third.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('limits write bursts per user', async () => {
    const h = createWaterPointLocatorHandler({ getStore: async () => store, now: () => NOW, writeLimiter: createRateLimiter({ limit: 2, windowMs: 60000 }) });
    const post = () => call(h, { method: 'POST', url: '/api/water-point-locator/points', body: goodPoint({ lat: 'x' }), headers: as('citizen', 'burst') });
    await post();
    await post();
    expect((await post()).status).toBe(429);
  });

  it('reports a store failure as 503 and an unexpected error as 500', async () => {
    const down = createWaterPointLocatorHandler({ getStore: async () => { throw new Error('db down'); } });
    const r = await call(down, { url: '/api/water-point-locator/points' });
    expect(r.status).toBe(503);
    expect(r.body.error).not.toMatch(/db down/);
    const broken = createWaterPointLocatorHandler({ getStore: async () => ({ listPoints: async () => { throw new Error('boom'); } }) });
    const r2 = await call(broken, { url: '/api/water-point-locator/points' });
    expect(r2.status).toBe(500);
    expect(r2.body.error).not.toMatch(/boom/);
  });

  it('rejects unsupported methods and unknown routes', async () => {
    const del = await call(handler, { method: 'DELETE', url: '/api/water-point-locator/points/wp-seed-001', headers: as('admin') });
    expect(del.status).toBe(405);
    expect(del.headers.allow).toBe('GET, POST');
    const unknown = await call(handler, { method: 'POST', url: '/api/water-point-locator/nowhere', body: {}, headers: as('admin') });
    expect(unknown.status).toBe(404);
  });

  it('is registered in the API router', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../api/[...path].js', import.meta.url), 'utf8');
    expect(src).toContain('"water-point-locator": waterPointLocator');
    expect(src.match(/"water-point-locator"/g).length).toBe(2);
    vi.restoreAllMocks();
  });
});

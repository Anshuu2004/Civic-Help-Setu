/* global process */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createRoadworkNoticesHandler, defaultResolveActor } from '../api/_lib/handlers/roadwork-notices.js';
import { InMemoryRoadworkNoticeStore } from '../api/_lib/roadworkNoticeStore.js';
import { createRateLimiter } from '../api/_lib/abuseGuard.js';

const NOW = '2026-12-09T06:30:00.000Z';
const source = { name: 'Demo PWD order (synthetic)', url: 'https://example.org/order' };
const B = '/api/roadwork-notices';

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
const goodNotice = (over = {}) => ({
  title: 'Cable laying on Demo Temple Road',
  ward: 'Ward 4 (demo)',
  segments: [{ road: 'Demo Temple Road', from: 'Demo Gate', to: 'Demo Corner' }],
  diversion: 'Use Demo Lane 5 for both directions.',
  startDate: '2026-12-15',
  endDate: '2026-12-30',
  department: { name: 'Demo Power Unit', phone: '0000 000 0003' },
  ...over,
});

describe('api/roadwork-notices', () => {
  let store;
  let handler;
  const env = { ...process.env };

  beforeEach(() => {
    delete process.env.CLERK_SECRET_KEY;
    process.env.NODE_ENV = 'test';
    delete process.env.VERCEL_ENV;
    store = new InMemoryRoadworkNoticeStore();
    handler = createRoadworkNoticesHandler({
      getStore: async () => store,
      now: () => NOW,
      rateLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
      writeLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
    });
  });
  afterEach(() => {
    process.env = { ...env };
  });

  it('lists current notices publicly, with wards, and filters', async () => {
    const r = await call(handler, { url: `${B}/notices` });
    expect(r.status).toBe(200);
    expect(r.body.count).toBe(3);
    expect(r.body.wards).toEqual(['Ward 4 (demo)', 'Ward 7 (demo)', 'Ward 9 (demo)']);
    expect(r.headers['cache-control']).toBe('no-store');
    expect((await call(handler, { url: `${B}/notices?status=expired` })).body.notices[0].needsReview).toBe(true);
    expect((await call(handler, { url: `${B}/notices?status=all` })).body.count).toBe(4);
    expect((await call(handler, { url: `${B}/notices?ward=Ward%207%20(demo)` })).body.notices.map((n) => n.id)).toEqual(['rw-seed-002']);
    expect((await call(handler, { url: `${B}/notices?q=nothing-here` })).body.count).toBe(0);
  });

  it('rejects an unknown status filter', async () => {
    const r = await call(handler, { url: `${B}/notices?status=soon` });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('VALIDATION_FAILED');
  });

  it('returns one notice, 404 for unknown and 400 for a bad id', async () => {
    expect((await call(handler, { url: `${B}/notices/rw-seed-001` })).body.notice.title).toMatch(/Demo Market Road/);
    expect((await call(handler, { url: `${B}/notices/rw-nope-1` })).status).toBe(404);
    expect((await call(handler, { url: `${B}/notices/..%2Fx` })).status).toBe(400);
  });

  it('keeps suggestions private until published', async () => {
    const made = await call(handler, { method: 'POST', url: `${B}/notices`, body: goodNotice(), headers: as('citizen') });
    expect(made.status).toBe(201);
    expect(made.body.status).toBe('pending');
    expect((await call(handler, { url: `${B}/notices/${made.body.notice.id}` })).status).toBe(404);
    expect((await call(handler, { url: `${B}/notices?status=all` })).body.count).toBe(4);
  });

  it('requires sign in for writes and the queue', async () => {
    expect((await call(handler, { method: 'POST', url: `${B}/notices`, body: goodNotice() })).status).toBe(401);
    expect((await call(handler, { url: `${B}/moderation/queue` })).status).toBe(401);
  });

  it('never trusts dev headers in production and needs a token when Clerk is configured', async () => {
    process.env.NODE_ENV = 'production';
    expect((await call(handler, { method: 'POST', url: `${B}/notices`, body: goodNotice(), headers: as('admin') })).status).toBe(503);
    process.env.NODE_ENV = 'test';
    process.env.CLERK_SECRET_KEY = 'sk_test_synthetic';
    expect(await defaultResolveActor({ headers: as('admin') })).toMatchObject({ ok: false, status: 401 });
    expect(await defaultResolveActor({ headers: { authorization: 'Bearer not-a-real-token' } })).toMatchObject({ ok: false, status: 401 });
  });

  it('returns field errors for invalid input and rejects bad bodies', async () => {
    const r = await call(handler, { method: 'POST', url: `${B}/notices`, body: goodNotice({ endDate: '2026-12-01', title: '' }), headers: as('citizen') });
    expect(r.status).toBe(400);
    expect(r.body.details.map((d) => d.field)).toEqual(expect.arrayContaining(['title', 'endDate']));
    expect((await call(handler, { method: 'POST', url: `${B}/notices`, body: '{nope', headers: as('citizen') })).status).toBe(400);
    expect((await call(handler, { method: 'POST', url: `${B}/notices`, body: { title: 'x'.repeat(9000) }, headers: as('citizen') })).status).toBe(400);
    expect((await call(handler, { method: 'POST', url: `${B}/notices`, body: [], headers: as('citizen') })).status).toBe(400);
  });

  it('answers 409 for a duplicate notice and names the existing one', async () => {
    const r = await call(handler, { method: 'POST', url: `${B}/notices`, body: goodNotice({ segments: [{ road: 'Demo Market Road' }], startDate: '2026-12-20' }), headers: as('citizen') });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('DUPLICATE_NOTICE');
    expect(r.body.details[0].id).toBe('rw-seed-001');
  });

  it('blocks citizens from the queue and from moderation, leaving the record unchanged', async () => {
    expect((await call(handler, { url: `${B}/moderation/queue`, headers: as('citizen') })).status).toBe(403);
    const m = await call(handler, { method: 'POST', url: `${B}/notices/rw-seed-004/moderation`, body: { action: 'close', reason: 'I think it is done' }, headers: as('citizen') });
    expect(m.status).toBe(403);
    expect(m.body.code).toBe('FORBIDDEN');
    expect((await store.getNotice('rw-seed-004')).reviewStatus).toBe('published');
  });

  it('lets a moderator work the queue: publish a suggestion, extend and close expired notices', async () => {
    const made = await call(handler, { method: 'POST', url: `${B}/notices`, body: goodNotice(), headers: as('citizen') });
    const id = made.body.notice.id;
    const q = await call(handler, { url: `${B}/moderation/queue`, headers: as('admin') });
    expect(q.body.items.map((i) => i.kind).sort()).toEqual(['expired', 'pending']);

    const noSource = await call(handler, { method: 'POST', url: `${B}/notices/${id}/moderation`, body: { action: 'confirm', reason: 'matches the order' }, headers: as('admin') });
    expect(noSource.status).toBe(400);
    const pub = await call(handler, { method: 'POST', url: `${B}/notices/${id}/moderation`, body: { action: 'confirm', reason: 'matches the order', officialSource: source }, headers: as('admin') });
    expect(pub.status).toBe(200);
    expect((await call(handler, { url: `${B}/notices/${id}` })).status).toBe(200);

    const ext = await call(handler, { method: 'POST', url: `${B}/notices/rw-seed-004/moderation`, body: { action: 'correct', reason: 'work extended per new order', officialSource: source, changes: { endDate: '2026-12-31' } }, headers: as('admin') });
    expect(ext.status).toBe(200);
    expect(ext.body.notice).toMatchObject({ status: 'active', needsReview: false });
    expect(ext.body.notice.history.at(-1)).toMatchObject({ action: 'corrected', actorRole: 'admin', changedFields: ['endDate'] });
    expect(JSON.stringify(ext.body)).not.toContain('admin-1');

    const closed = await call(handler, { method: 'POST', url: `${B}/notices/rw-seed-002/moderation`, body: { action: 'close', reason: 'work finished early, verified' }, headers: as('admin') });
    expect(closed.body.notice.reviewStatus).toBe('closed');
    expect((await call(handler, { url: `${B}/notices/rw-seed-002` })).status).toBe(404);
    const again = await call(handler, { method: 'POST', url: `${B}/notices/rw-seed-002/moderation`, body: { action: 'close', reason: 'closing it a second time' }, headers: as('admin') });
    expect(again.status).toBe(409);
    expect(store.audit.map((a) => a.action)).toEqual(["notice_close", "notice_correct", "notice_confirm", "notice_suggested"]);
  });

  it('scopes a ward moderator in the queue and in actions', async () => {
    const scoped = as('admin', 'mod-w9', { 'x-user-jurisdiction': 'Ward 9 (demo)' });
    const q = await call(handler, { url: `${B}/moderation/queue`, headers: scoped });
    expect(q.body.items.map((i) => i.noticeId)).toEqual(['rw-seed-004']);
    const act = await call(handler, { method: 'POST', url: `${B}/notices/rw-seed-001/moderation`, body: { action: 'close', reason: 'not in my ward at all' }, headers: scoped });
    expect(act.status).toBe(403);
    expect(act.body.code).toBe('OUT_OF_SCOPE');
  });

  it('answers 429 with Retry-After on read bursts and write bursts', async () => {
    const limited = createRoadworkNoticesHandler({ getStore: async () => store, now: () => NOW, rateLimiter: createRateLimiter({ limit: 2, windowMs: 60000 }) });
    const headers = { 'x-real-ip': '203.0.113.9' };
    await call(limited, { url: `${B}/notices`, headers });
    await call(limited, { url: `${B}/notices`, headers });
    const third = await call(limited, { url: `${B}/notices`, headers });
    expect(third.status).toBe(429);
    expect(Number(third.headers['retry-after'])).toBeGreaterThan(0);
    const h = createRoadworkNoticesHandler({ getStore: async () => store, now: () => NOW, writeLimiter: createRateLimiter({ limit: 2, windowMs: 60000 }) });
    const post = () => call(h, { method: 'POST', url: `${B}/notices`, body: goodNotice({ title: '' }), headers: as('citizen', 'burst') });
    await post();
    await post();
    expect((await post()).status).toBe(429);
  });

  it('reports a store failure as 503 and an unexpected error as 500 without leaking details', async () => {
    const down = createRoadworkNoticesHandler({ getStore: async () => { throw new Error('db down'); } });
    const r = await call(down, { url: `${B}/notices` });
    expect(r.status).toBe(503);
    expect(r.body.error).not.toMatch(/db down/);
    const broken = createRoadworkNoticesHandler({ getStore: async () => ({ listNotices: async () => { throw new Error('boom'); } }) });
    const r2 = await call(broken, { url: `${B}/notices` });
    expect(r2.status).toBe(500);
    expect(r2.body.error).not.toMatch(/boom/);
  });

  it('rejects unsupported methods and unknown routes', async () => {
    const del = await call(handler, { method: 'DELETE', url: `${B}/notices/rw-seed-001`, headers: as('admin') });
    expect(del.status).toBe(405);
    expect(del.headers.allow).toBe('GET, POST');
    expect((await call(handler, { method: 'POST', url: `${B}/nowhere`, body: {}, headers: as('admin') })).status).toBe(404);
  });

  it('is registered in the API router', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../api/[...path].js', import.meta.url), 'utf8');
    expect(src).toContain('"roadwork-notices": roadworkNotices');
    expect(src.match(/"roadwork-notices"/g).length).toBe(2);
  });
});

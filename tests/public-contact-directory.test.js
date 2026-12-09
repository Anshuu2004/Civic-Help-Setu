import { describe, it, expect, beforeEach } from 'vitest';
import { createPublicContactDirectoryHandler } from '../api/_lib/handlers/public-contact-directory.js';
import { createSeedState } from '../src/services/publicContactDirectoryService.js';
import { createRateLimiter } from '../api/_lib/abuseGuard.js';

const NOW = new Date('2026-12-09T10:00:00Z');

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
  };
}

const payload = (over = {}) => ({
  name: 'Test helpline',
  category: 'helpline',
  department: 'Test Department',
  jurisdiction: 'Test City',
  phone: '1800 222 3333',
  sourceName: 'Test source',
  sourceUrl: 'https://example.org/source',
  lastVerifiedAt: '2026-12-02',
  ...over,
});

describe('public-contact-directory API handler (#2848)', () => {
  let current;
  let handler;
  let failStore;

  const call = async (method, url, { body, token } = {}) => {
    const res = mockRes();
    await handler({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, body, socket: { remoteAddress: '203.0.113.9' } }, res);
    return res;
  };

  beforeEach(() => {
    current = createSeedState(NOW);
    failStore = false;
    handler = createPublicContactDirectoryHandler({
      now: () => NOW,
      getStore: async () => {
        if (failStore) throw new Error('down');
        return { getState: async () => current, setState: async (s) => { current = s; return s; } };
      },
      readRateLimiter: createRateLimiter({ limit: 100, windowMs: 60000 }),
      writeRateLimiter: createRateLimiter({ limit: 100, windowMs: 60000 }),
      verifyActor: async (req) => {
        const auth = req.headers?.authorization;
        if (!auth) return { ok: false, status: 401, error: 'Authentication required.' };
        if (auth === 'Bearer admin') return { ok: true, actor: { id: 'ad1', username: 'Admin One', role: 'admin' } };
        if (auth === 'Bearer citizen') return { ok: true, actor: { id: 'c1', username: 'Cit', role: 'citizen' } };
        return { ok: false, status: 401, error: 'Invalid or expired authentication token.' };
      },
    });
  });

  it('serves the public list without authentication, with no-store caching and no history', async () => {
    const res = await call('GET', '/api/public-contact-directory');
    expect(res.statusCode).toBe(200);
    expect(res.headers['Cache-Control']).toBe('no-store');
    expect(res.body.contacts.length).toBeGreaterThan(0);
    expect(res.body.contacts[0]).not.toHaveProperty('history');
  });

  it('filters the public list by query and category, ignoring unknown categories', async () => {
    const byQuery = await call('GET', '/api/public-contact-directory?q=appeal');
    expect(byQuery.body.contacts.map((c) => c.id)).toEqual(['pcd_sample_escalation']);
    const byCategory = await call('GET', '/api/public-contact-directory?category=office');
    expect(byCategory.body.contacts).toHaveLength(1);
    const unknown = await call('GET', '/api/public-contact-directory?category=bogus');
    expect(unknown.body.contacts.length).toBe(3);
  });

  it('requires authentication, then the editor role, for every write and for the admin list', async () => {
    expect((await call('POST', '/api/public-contact-directory', { body: payload() })).statusCode).toBe(401);
    expect((await call('GET', '/api/public-contact-directory/admin', { token: 'garbage' })).statusCode).toBe(401);
    const asCitizen = await call('POST', '/api/public-contact-directory', { token: 'citizen', body: payload() });
    expect(asCitizen.statusCode).toBe(403);
    expect((await call('GET', '/api/public-contact-directory/admin', { token: 'citizen' })).statusCode).toBe(403);
    expect((await call('DELETE', '/api/public-contact-directory/pcd_sample_office', { token: 'citizen' })).statusCode).toBe(403);
    expect(current.records).toHaveLength(3);
  });

  it('creates, edits, publishes, withdraws and deletes as an editor, recording history', async () => {
    const created = await call('POST', '/api/public-contact-directory', { token: 'admin', body: payload() });
    expect(created.statusCode).toBe(201);
    const id = created.body.contact.id;
    expect(created.body.contact.state).toBe('draft');

    const hidden = await call('GET', '/api/public-contact-directory?q=Test helpline');
    expect(hidden.body.contacts).toEqual([]);

    const edited = await call('PUT', `/api/public-contact-directory/${id}`, { token: 'admin', body: { ...payload({ hours: '24x7' }), expectedVersion: 1 } });
    expect(edited.statusCode).toBe(200);
    expect(edited.body.contact.version).toBe(2);

    expect((await call('POST', `/api/public-contact-directory/${id}/publish`, { token: 'admin', body: {} })).statusCode).toBe(200);
    const visible = await call('GET', '/api/public-contact-directory?q=Test helpline');
    expect(visible.body.contacts).toHaveLength(1);

    expect((await call('DELETE', `/api/public-contact-directory/${id}`, { token: 'admin' })).statusCode).toBe(409);
    expect((await call('POST', `/api/public-contact-directory/${id}/withdraw`, { token: 'admin', body: {} })).statusCode).toBe(200);
    expect((await call('DELETE', `/api/public-contact-directory/${id}`, { token: 'admin' })).statusCode).toBe(200);

    const admin = await call('GET', '/api/public-contact-directory/admin', { token: 'admin' });
    expect(admin.body.contacts).toHaveLength(3);
  });

  it('returns useful errors for invalid input, duplicates, stale versions and missing records', async () => {
    const bad = await call('POST', '/api/public-contact-directory', { token: 'admin', body: { name: '' } });
    expect(bad.statusCode).toBe(400);
    expect(bad.body.details.length).toBeGreaterThan(0);

    const first = await call('POST', '/api/public-contact-directory', { token: 'admin', body: payload() });
    const dup = await call('POST', '/api/public-contact-directory', { token: 'admin', body: payload({ name: 'Copy' }) });
    expect(dup.statusCode).toBe(409);
    expect(dup.body.code).toBe('ERR_DUPLICATE');

    const stale = await call('PUT', `/api/public-contact-directory/${first.body.contact.id}`, { token: 'admin', body: { ...payload({ hours: 'x' }), expectedVersion: 7 } });
    expect(stale.statusCode).toBe(409);
    expect(stale.body.code).toBe('ERR_CONFLICT');

    expect((await call('POST', '/api/public-contact-directory/pcd_missing/publish', { token: 'admin', body: {} })).statusCode).toBe(404);
    expect((await call('POST', '/api/public-contact-directory', { token: 'admin', body: '{broken' })).statusCode).toBe(400);
    expect((await call('PUT', '/api/public-contact-directory/..%2Fetc', { token: 'admin', body: payload() })).statusCode).toBe(400);
    expect((await call('GET', '/api/public-contact-directory/unknown/path', { token: 'admin' })).statusCode).toBe(404);
  });

  it('rejects an oversized body and ignores a role claimed in the body', async () => {
    const big = await call('POST', '/api/public-contact-directory', { token: 'admin', body: JSON.stringify({ name: 'x'.repeat(20000) }) });
    expect(big.statusCode).toBe(400);
    const claim = await call('POST', '/api/public-contact-directory', { token: 'citizen', body: payload({ role: 'admin' }) });
    expect(claim.statusCode).toBe(403);
  });

  it('answers 503 with a retry-friendly message when the store is down', async () => {
    failStore = true;
    const res = await call('GET', '/api/public-contact-directory');
    expect(res.statusCode).toBe(503);
    expect(res.body.error).toMatch(/retry/i);
  });

  it('rate limits per client', async () => {
    const limited = createPublicContactDirectoryHandler({
      getStore: async () => ({ getState: async () => current, setState: async () => current }),
      readRateLimiter: createRateLimiter({ limit: 2, windowMs: 60000 }),
    });
    const hit = async () => {
      const res = mockRes();
      await limited({ method: 'GET', url: '/api/public-contact-directory', headers: {} }, res);
      return res;
    };
    await hit();
    await hit();
    const third = await hit();
    expect(third.statusCode).toBe(429);
    expect(third.headers['Retry-After']).toBeTruthy();
  });
});

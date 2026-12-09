import { describe, it, expect, beforeEach } from 'vitest';
import { createCategoryGuideHandler } from '../api/_lib/handlers/civic-issue-category-guide.js';
import { createSeedState } from '../src/services/civicIssueCategoryGuideService.js';
import { createRateLimiter } from '../api/_lib/abuseGuard.js';

const NOW = new Date('2026-12-09T10:00:00Z');

function mockRes() {
  return {
    statusCode: 200, headers: {}, body: null,
    setHeader(k, v) { this.headers[k] = v; },
    status(c) { this.statusCode = c; return this; },
    json(p) { this.body = p; return this; },
  };
}

const payload = (over = {}) => ({
  title: 'Test category',
  summary: 'A test summary.',
  examples: ['Example one'],
  requiredDetails: ['Location', 'Photo'],
  department: 'Test department',
  sourceName: 'Test source',
  sourceUrl: 'https://example.org/source',
  ...over,
});

describe('civic-issue-category-guide API handler (#2849)', () => {
  let current;
  let handler;
  let down;

  const call = async (method, url, { body, token } = {}) => {
    const res = mockRes();
    await handler({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, body, socket: { remoteAddress: '203.0.113.7' } }, res);
    return res;
  };

  beforeEach(() => {
    current = createSeedState();
    down = false;
    handler = createCategoryGuideHandler({
      now: () => NOW,
      getStore: async () => {
        if (down) throw new Error('down');
        return { getState: async () => current, setState: async (s) => { current = s; return s; } };
      },
      readRateLimiter: createRateLimiter({ limit: 200, windowMs: 60000 }),
      writeRateLimiter: createRateLimiter({ limit: 200, windowMs: 60000 }),
      verifyActor: async (req) => {
        const a = req.headers?.authorization;
        if (!a) return { ok: false, status: 401, error: 'Authentication required.' };
        if (a === 'Bearer alice') return { ok: true, actor: { id: 'alice', username: 'Alice', role: 'admin' } };
        if (a === 'Bearer bob') return { ok: true, actor: { id: 'bob', username: 'Bob', role: 'admin' } };
        if (a === 'Bearer citizen') return { ok: true, actor: { id: 'c1', role: 'citizen' } };
        return { ok: false, status: 401, error: 'Invalid or expired authentication token.' };
      },
    });
  });

  it('serves official entries publicly, searchable, without audit data', async () => {
    const res = await call('GET', '/api/civic-issue-category-guide');
    expect(res.statusCode).toBe(200);
    expect(res.headers['Cache-Control']).toBe('no-store');
    expect(res.body.categories.length).toBe(5);
    expect(res.body.categories[0]).not.toHaveProperty('audit');
    const q = await call('GET', '/api/civic-issue-category-guide?q=pothole');
    expect(q.body.categories.map((c) => c.id)).toEqual(['road-damage']);
  });

  it('requires authentication and the admin role for the admin list and every write', async () => {
    expect((await call('POST', '/api/civic-issue-category-guide', { body: payload() })).statusCode).toBe(401);
    expect((await call('GET', '/api/civic-issue-category-guide/admin', { token: 'bad' })).statusCode).toBe(401);
    expect((await call('GET', '/api/civic-issue-category-guide/admin', { token: 'citizen' })).statusCode).toBe(403);
    expect((await call('POST', '/api/civic-issue-category-guide', { token: 'citizen', body: payload() })).statusCode).toBe(403);
    expect((await call('DELETE', '/api/civic-issue-category-guide/road-damage', { token: 'citizen' })).statusCode).toBe(403);
    expect(current.entries.length).toBe(5);
  });

  it('runs the full draft, submit, approve flow with two admins and records the audit trail', async () => {
    const created = await call('POST', '/api/civic-issue-category-guide', { token: 'alice', body: payload() });
    expect(created.statusCode).toBe(201);
    const id = created.body.category.id;
    expect((await call('GET', '/api/civic-issue-category-guide?q=Test category')).body.categories).toEqual([]);

    expect((await call('PUT', `/api/civic-issue-category-guide/${id}`, { token: 'alice', body: { ...payload({ summary: 'Updated' }), expectedVersion: 1 } })).statusCode).toBe(200);
    expect((await call('POST', `/api/civic-issue-category-guide/${id}/submit`, { token: 'alice', body: {} })).statusCode).toBe(200);

    const self = await call('POST', `/api/civic-issue-category-guide/${id}/approve`, { token: 'alice', body: {} });
    expect(self.statusCode).toBe(403);
    expect(self.body.code).toBe('ERR_SELF_APPROVAL');

    const ok = await call('POST', `/api/civic-issue-category-guide/${id}/approve`, { token: 'bob', body: {} });
    expect(ok.statusCode).toBe(200);
    expect(ok.body.category.status).toBe('official');
    expect(ok.body.category.audit.map((a) => a.action)).toEqual(['approve', 'submit', 'edited', 'created']);
    expect((await call('GET', '/api/civic-issue-category-guide?q=Test category')).body.categories).toHaveLength(1);

    const noReason = await call('POST', `/api/civic-issue-category-guide/${id}/withdraw`, { token: 'bob', body: {} });
    expect(noReason.statusCode).toBe(400);
    expect((await call('POST', `/api/civic-issue-category-guide/${id}/withdraw`, { token: 'bob', body: { reason: 'Outdated' } })).statusCode).toBe(200);
    expect((await call('DELETE', `/api/civic-issue-category-guide/${id}`, { token: 'bob' })).statusCode).toBe(200);
  });

  it('returns useful errors for invalid input, duplicates, wrong state, stale version and unknown ids', async () => {
    const bad = await call('POST', '/api/civic-issue-category-guide', { token: 'alice', body: { title: '' } });
    expect(bad.statusCode).toBe(400);
    expect(bad.body.details.length).toBeGreaterThan(0);
    const first = await call('POST', '/api/civic-issue-category-guide', { token: 'alice', body: payload() });
    expect((await call('POST', '/api/civic-issue-category-guide', { token: 'alice', body: payload() })).statusCode).toBe(409);
    expect((await call('POST', `/api/civic-issue-category-guide/${first.body.category.id}/approve`, { token: 'bob', body: {} })).statusCode).toBe(409);
    expect((await call('PUT', `/api/civic-issue-category-guide/${first.body.category.id}`, { token: 'alice', body: { ...payload({ summary: 'x' }), expectedVersion: 9 } })).statusCode).toBe(409);
    expect((await call('POST', '/api/civic-issue-category-guide/nope-nope/submit', { token: 'alice', body: {} })).statusCode).toBe(404);
    expect((await call('POST', '/api/civic-issue-category-guide/..%2Fx/submit', { token: 'alice', body: {} })).statusCode).toBe(400);
    expect((await call('POST', '/api/civic-issue-category-guide', { token: 'alice', body: '{bad' })).statusCode).toBe(400);
    expect((await call('GET', '/api/civic-issue-category-guide/what/ever', { token: 'alice' })).statusCode).toBe(404);
  });

  it('never trusts a role in the body and 503s when the store is down', async () => {
    expect((await call('POST', '/api/civic-issue-category-guide', { token: 'citizen', body: payload({ role: 'admin' }) })).statusCode).toBe(403);
    down = true;
    const res = await call('GET', '/api/civic-issue-category-guide');
    expect(res.statusCode).toBe(503);
    expect(res.body.error).toMatch(/retry/i);
  });

  it('rate limits per client', async () => {
    const limited = createCategoryGuideHandler({ getStore: async () => ({ getState: async () => current, setState: async () => current }), readRateLimiter: createRateLimiter({ limit: 1, windowMs: 60000 }) });
    const hit = async () => { const r = mockRes(); await limited({ method: 'GET', url: '/api/civic-issue-category-guide', headers: {} }, r); return r; };
    await hit();
    const second = await hit();
    expect(second.statusCode).toBe(429);
    expect(second.headers['Retry-After']).toBeTruthy();
  });
});

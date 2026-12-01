import { describe, it, expect, beforeEach } from 'vitest';
import handler from '../api/_lib/handlers/offline-directory-cache.js';
import { clearOfflineDirectoryForTesting } from '../src/services/offlineServiceDirectoryCacheService.js';

function makeRes() {
  return {
    statusCode: 200,
    body: null,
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

describe('offline-directory-cache API handler', () => {
  beforeEach(() => {
    clearOfflineDirectoryForTesting();
  });

  it('returns read-only directory snapshot on GET and enforces auth on POST /sync and /purge', async () => {
    const getRes = makeRes();
    await handler({ method: 'GET', url: '/api/offline-directory-cache', headers: {} }, getRes);
    expect(getRes.statusCode).toBe(200);
    expect(getRes.body.readOnly).toBe(true);
    expect(getRes.body.items.length).toBeGreaterThan(0);

    const unauthPurge = makeRes();
    await handler({ method: 'POST', url: '/api/offline-directory-cache/purge', headers: {} }, unauthPurge);
    expect(unauthPurge.statusCode).toBe(401);

    const citizenPurge = makeRes();
    await handler(
      { method: 'POST', url: '/api/offline-directory-cache/purge', headers: { 'x-actor-role': 'citizen' } },
      citizenPurge
    );
    expect(citizenPurge.statusCode).toBe(403);
  });

  it('allows admin sync and purge of the offline directory cache', async () => {
    const syncRes = makeRes();
    await handler(
      { method: 'POST', url: '/api/offline-directory-cache/sync', headers: { 'x-actor-role': 'admin' } },
      syncRes
    );
    expect(syncRes.statusCode).toBe(200);
    expect(syncRes.body.snapshot.readOnly).toBe(true);

    const purgeRes = makeRes();
    await handler(
      { method: 'POST', url: '/api/offline-directory-cache/purge', headers: { 'x-actor-role': 'admin' } },
      purgeRes
    );
    expect(purgeRes.statusCode).toBe(200);
    expect(purgeRes.body.purged).toBe(true);
  });
});

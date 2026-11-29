import { describe, it, expect, beforeEach } from 'vitest';
import handler from '../api/_lib/handlers/service-archive-restore.js';
import { clearArchiveOverridesForTesting } from '../src/services/serviceArchiveRestoreService.js';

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

describe('service-archive-restore API handler', () => {
  beforeEach(() => {
    clearArchiveOverridesForTesting();
  });

  it('lists services on GET and enforces auth and PII validation on POST /archive', async () => {
    const getRes = makeRes();
    await handler({ method: 'GET', url: '/api/service-archive-restore?filter=all', headers: {} }, getRes);
    expect(getRes.statusCode).toBe(200);
    expect(getRes.body.ok).toBe(true);
    expect(getRes.body.services.length).toBeGreaterThan(0);

    const targetId = getRes.body.services[0].id;

    const unauthRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/service-archive-restore/archive',
        headers: {},
        body: { serviceId: targetId, reason: 'Portal migrated' },
      },
      unauthRes
    );
    expect(unauthRes.statusCode).toBe(401);

    const piiRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/service-archive-restore/archive',
        headers: { 'x-actor-role': 'admin' },
        body: { serviceId: targetId, reason: 'Contact admin@example.org' },
      },
      piiRes
    );
    expect(piiRes.statusCode).toBe(400);
    expect(piiRes.body.error).toBe('pii_rejected');
  });

  it('archives and restores a real service entry and records audit log', async () => {
    const listRes = makeRes();
    await handler({ method: 'GET', url: '/api/service-archive-restore', headers: {} }, listRes);
    const targetId = listRes.body.services[0].id;

    const archRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/service-archive-restore/archive',
        headers: { 'x-actor-role': 'admin' },
        body: { serviceId: targetId, reason: 'Temporarily paused for portal upgrade' },
      },
      archRes
    );
    expect(archRes.statusCode).toBe(200);
    expect(archRes.body.service.archived).toBe(true);
    expect(archRes.body.reversible).toBe(true);

    const restoreRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/service-archive-restore/restore',
        headers: { 'x-actor-role': 'admin' },
        body: { serviceId: targetId, reason: 'Upgrade completed' },
      },
      restoreRes
    );
    expect(restoreRes.statusCode).toBe(200);
    expect(restoreRes.body.service.archived).toBe(false);

    const logRes = makeRes();
    await handler(
      {
        method: 'GET',
        url: '/api/service-archive-restore/audit-log',
        headers: { 'x-actor-role': 'admin' },
      },
      logRes
    );
    expect(logRes.statusCode).toBe(200);
    expect(logRes.body.entries.length).toBe(2);
  });
});

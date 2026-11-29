import { describe, it, expect } from 'vitest';
import handler from '../api/_lib/handlers/draft-retention-cleanup.js';

function mockRes() {
  const out = { statusCode: 200, body: null };
  return {
    status(code) {
      out.statusCode = code;
      return this;
    },
    json(payload) {
      out.body = payload;
      return out;
    },
  };
}

describe('draft-retention-cleanup API handler', () => {
  it('lists policies, enforces auth (401), and rejects PII (400)', async () => {
    const policies = await handler({ method: 'GET', url: '/policies', headers: {} }, mockRes());
    expect(policies.statusCode).toBe(200);
    expect(policies.body.policies.length).toBeGreaterThanOrEqual(3);

    const unauth = await handler({ method: 'POST', url: '/cleanup', headers: {}, body: { mode: 'dry-run' } }, mockRes());
    expect(unauth.statusCode).toBe(401);

    const pii = await handler(
      {
        method: 'POST',
        url: '/drafts',
        headers: { 'x-user-id': 'user-api-1' },
        body: { title: 'Aadhaar 1234 5678 9012' },
      },
      mockRes()
    );
    expect(pii.statusCode).toBe(400);
    expect(pii.body.error).toBe('pii_rejected');
  });

  it('enforces role authorization on enforce cleanup and supports dry-run', async () => {
    const reg = await handler(
      {
        method: 'POST',
        url: '/drafts',
        headers: { 'x-user-id': 'user-api-1' },
        body: {
          draftId: 'api-old-1',
          policyId: 'abandoned_sync_drafts',
          title: 'Old Sync Draft',
          updatedAt: new Date(Date.now() - 30 * 86_400_000).toISOString(),
        },
      },
      mockRes()
    );
    expect(reg.statusCode).toBe(201);

    const citizenEnforce = await handler(
      {
        method: 'POST',
        url: '/cleanup',
        headers: { 'x-user-id': 'user-api-1', 'x-user-role': 'citizen' },
        body: { mode: 'enforce' },
      },
      mockRes()
    );
    expect(citizenEnforce.statusCode).toBe(403);

    const maintEnforce = await handler(
      {
        method: 'POST',
        url: '/cleanup',
        headers: { 'x-user-id': 'maint-api-1', 'x-user-role': 'maintainer' },
        body: { mode: 'enforce' },
      },
      mockRes()
    );
    expect(maintEnforce.statusCode).toBe(200);
    expect(maintEnforce.body.purgedCount).toBe(1);
  });
});

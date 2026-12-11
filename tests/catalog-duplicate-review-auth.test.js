/* global process */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const clerk = vi.hoisted(() => ({
  verifyToken: vi.fn(),
  getUser: vi.fn(),
}));
vi.mock('@clerk/backend', () => ({
  verifyToken: clerk.verifyToken,
  createClerkClient: () => ({ users: { getUser: clerk.getUser } }),
}));

import handler, {
  createCatalogDuplicateReviewHandler,
  defaultVerifyDuplicateReviewer,
} from '../api/_lib/handlers/catalog-duplicate-review.js';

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

const call = async (h, req) => {
  const res = makeRes();
  await h({ headers: {}, socket: { remoteAddress: `test-${Math.random()}` }, ...req }, res);
  return res;
};

const reviewBody = { pairId: 'svc-x___svc-y', decision: 'MARKED_DISTINCT', notes: 'Different offices.' };

let savedKey;
beforeEach(() => {
  savedKey = process.env.CLERK_SECRET_KEY;
  clerk.verifyToken.mockReset();
  clerk.getUser.mockReset();
});
afterEach(() => {
  if (savedKey === undefined) delete process.env.CLERK_SECRET_KEY;
  else process.env.CLERK_SECRET_KEY = savedKey;
});

describe('catalog-duplicate-review API: who may review (#1973)', () => {
  it('ignores a self-declared role in headers or body', async () => {
    process.env.CLERK_SECRET_KEY = 'sk_test_example';
    const viaHeader = await call(handler, {
      method: 'POST',
      url: '/api/catalog-duplicate-review/review',
      headers: { 'x-actor-role': 'admin', 'x-actor-jurisdiction': 'National' },
      body: reviewBody,
    });
    expect(viaHeader.statusCode).toBe(401);

    const viaBody = await call(handler, {
      method: 'POST',
      url: '/api/catalog-duplicate-review/merge',
      body: { ...reviewBody, actor: { role: 'admin' }, primaryId: 'a', secondaryId: 'b', confirmed: true },
    });
    expect(viaBody.statusCode).toBe(401);
    expect(clerk.verifyToken).not.toHaveBeenCalled();
  });

  it('answers 503 rather than letting anyone in when Clerk is not configured', async () => {
    delete process.env.CLERK_SECRET_KEY;
    const res = await call(handler, {
      method: 'GET',
      url: '/api/catalog-duplicate-review/audit-log',
      headers: { authorization: 'Bearer some-session-token' },
    });
    expect(res.statusCode).toBe(503);
    expect(res.body.error).toBe('auth_unavailable');
  });

  it('takes the role from the verified account, not from the request', async () => {
    process.env.CLERK_SECRET_KEY = 'sk_test_example';
    clerk.verifyToken.mockResolvedValue({ sub: 'user_1' });
    clerk.getUser.mockResolvedValue({ publicMetadata: { role: 'admin', jurisdiction: ' National ' } });
    const result = await defaultVerifyDuplicateReviewer({
      headers: { authorization: 'Bearer good-token', 'x-actor-role': 'citizen' },
    });
    expect(result).toEqual({ ok: true, actor: { id: 'user_1', role: 'admin', jurisdiction: 'National' } });
    expect(clerk.verifyToken).toHaveBeenCalledWith('good-token', { secretKey: 'sk_test_example' });
  });

  it('turns an unknown role in account metadata into citizen, which may not review', async () => {
    process.env.CLERK_SECRET_KEY = 'sk_test_example';
    clerk.verifyToken.mockResolvedValue({ sub: 'user_2' });
    clerk.getUser.mockResolvedValue({ publicMetadata: { role: 'maintainer' } });
    const res = await call(handler, {
      method: 'POST',
      url: '/api/catalog-duplicate-review/review',
      headers: { authorization: 'Bearer citizen-session-token' },
      body: reviewBody,
    });
    expect(res.statusCode).toBe(403);
    expect(res.body.error).toBe('forbidden');
  });

  it('refuses an invalid or expired token', async () => {
    process.env.CLERK_SECRET_KEY = 'sk_test_example';
    clerk.verifyToken.mockRejectedValue(new Error('jwt expired'));
    const res = await call(handler, {
      method: 'POST',
      url: '/api/catalog-duplicate-review/review',
      headers: { authorization: 'Bearer expired-session-token' },
      body: reviewBody,
    });
    expect(res.statusCode).toBe(401);
    expect(res.body.message).toBe('Invalid or expired authentication token.');
  });

  it('records a decision for a verified admin', async () => {
    process.env.CLERK_SECRET_KEY = 'sk_test_example';
    clerk.verifyToken.mockResolvedValue({ sub: 'user_3' });
    clerk.getUser.mockResolvedValue({ publicMetadata: { role: 'admin' } });
    const res = await call(handler, {
      method: 'POST',
      url: '/api/catalog-duplicate-review/review',
      headers: { authorization: 'Bearer admin-session' },
      body: reviewBody,
    });
    expect(res.statusCode).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.auditEntry.reviewerRole).toBe('admin');
  });

  it('keeps the candidate list open without signing in (catalogue data only)', async () => {
    const res = await call(handler, { method: 'GET', url: '/api/catalog-duplicate-review?threshold=0.5' });
    expect(res.statusCode).toBe(200);
    expect(Array.isArray(res.body.candidates)).toBe(true);
  });

  it('uses the injected verifier for every protected action', async () => {
    const verifyActor = vi.fn(async () => ({ ok: true, actor: { id: 'c1', role: 'citizen' } }));
    const h = createCatalogDuplicateReviewHandler({ verifyActor });
    const log = await call(h, { method: 'GET', url: '/api/catalog-duplicate-review/audit-log' });
    const merge = await call(h, {
      method: 'POST',
      url: '/api/catalog-duplicate-review/merge',
      body: { primaryId: 'a', secondaryId: 'b', confirmed: true },
    });
    expect(log.statusCode).toBe(403);
    expect(merge.statusCode).toBe(403);
    expect(verifyActor).toHaveBeenCalledTimes(2);
  });
});

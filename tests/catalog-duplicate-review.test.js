import { describe, it, expect } from 'vitest';
import handler from '../api/_lib/handlers/catalog-duplicate-review.js';

function makeRes() {
  const res = {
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
  return res;
}

describe('catalog-duplicate-review API handler', () => {
  it('lists duplicate candidates on GET and enforces role + PII validation on POST /review', async () => {
    const getRes = makeRes();
    await handler(
      { method: 'GET', url: '/api/catalog-duplicate-review?threshold=0.5', headers: {} },
      getRes
    );
    expect(getRes.statusCode).toBe(200);
    expect(getRes.body.ok).toBe(true);
    expect(Array.isArray(getRes.body.candidates)).toBe(true);

    const unauthRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/catalog-duplicate-review/review',
        headers: {},
        body: { pairId: 'a___b', decision: 'MARKED_DISTINCT' },
      },
      unauthRes
    );
    expect(unauthRes.statusCode).toBe(401);

    const piiRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/catalog-duplicate-review/review',
        headers: { 'x-actor-role': 'admin' },
        body: {
          pairId: 'a___b',
          decision: 'MARKED_DISTINCT',
          notes: 'Email admin@test.org',
        },
      },
      piiRes
    );
    expect(piiRes.statusCode).toBe(400);
    expect(piiRes.body.error).toBe('pii_rejected');
  });

  it('persists valid maintainer decision and returns audit log for admin', async () => {
    const postRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/catalog-duplicate-review/review',
        headers: { 'x-actor-role': 'maintainer', 'x-actor-jurisdiction': 'National' },
        body: {
          pairId: 'svc-a___svc-b',
          decision: 'CONFIRMED_DUPLICATE',
          jurisdiction: 'National',
          notes: 'Verified same official service portal.',
        },
      },
      postRes
    );
    expect(postRes.statusCode).toBe(200);
    expect(postRes.body.ok).toBe(true);
    expect(postRes.body.catalogMutated).toBe(false);

    const logRes = makeRes();
    await handler(
      {
        method: 'GET',
        url: '/api/catalog-duplicate-review/audit-log',
        headers: { 'x-actor-role': 'admin' },
      },
      logRes
    );
    expect(logRes.statusCode).toBe(200);
    expect(logRes.body.entries.length).toBeGreaterThanOrEqual(1);
  });
});

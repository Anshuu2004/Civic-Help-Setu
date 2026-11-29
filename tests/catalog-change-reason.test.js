import { describe, it, expect, beforeEach } from 'vitest';
import handler from '../api/_lib/handlers/catalog-change-reason.js';
import { clearChangeReasonStateForTesting } from '../src/services/catalogChangeReasonService.js';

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

describe('catalog-change-reason API handler', () => {
  beforeEach(() => {
    clearChangeReasonStateForTesting();
  });

  it('lists services on GET and enforces auth and PII validation on POST', async () => {
    const getRes = makeRes();
    await handler({ method: 'GET', url: '/api/catalog-change-reason', headers: {} }, getRes);
    expect(getRes.statusCode).toBe(200);
    expect(getRes.body.ok).toBe(true);
    expect(getRes.body.services.length).toBeGreaterThan(0);

    const targetId = getRes.body.services[0].id;

    const unauthRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/catalog-change-reason',
        headers: {},
        body: {
          serviceId: targetId,
          category: 'policy_update',
          reason: 'Updated official eligibility threshold.',
        },
      },
      unauthRes
    );
    expect(unauthRes.statusCode).toBe(401);

    const piiRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/catalog-change-reason',
        headers: { 'x-actor-role': 'admin' },
        body: {
          serviceId: targetId,
          category: 'policy_update',
          reason: 'Call +91 9876543210 for updated forms.',
        },
      },
      piiRes
    );
    expect(piiRes.statusCode).toBe(400);
    expect(piiRes.body.error).toBe('pii_rejected');
  });

  it('records valid admin change reason and returns it in GET history', async () => {
    const listRes = makeRes();
    await handler({ method: 'GET', url: '/api/catalog-change-reason', headers: {} }, listRes);
    const targetId = listRes.body.services[0].id;

    const postRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/catalog-change-reason',
        headers: { 'x-actor-role': 'admin' },
        body: {
          serviceId: targetId,
          category: 'url_or_source_update',
          reason: 'Updated official portal link after department domain migration.',
          sourceUrl: 'https://services.india.gov.in',
        },
      },
      postRes
    );
    expect(postRes.statusCode).toBe(200);
    expect(postRes.body.changeEntry.category).toBe('url_or_source_update');

    const histRes = makeRes();
    await handler(
      { method: 'GET', url: `/api/catalog-change-reason?serviceId=${encodeURIComponent(targetId)}`, headers: {} },
      histRes
    );
    expect(histRes.statusCode).toBe(200);
    expect(histRes.body.history.length).toBe(1);
  });
});

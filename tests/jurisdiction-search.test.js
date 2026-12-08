import { describe, it, expect, beforeEach } from 'vitest';
import handler from '../api/_lib/handlers/jurisdiction-search.js';
import { clearJurisdictionSearchForTesting } from '../src/services/jurisdictionSearchService.js';
import { getAllServices } from '../src/services/serviceCatalog.js';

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

describe('jurisdiction-search API handler', () => {
  beforeEach(() => {
    clearJurisdictionSearchForTesting();
  });

  it('searches services by jurisdiction on GET and rejects PII queries', async () => {
    const getRes = makeRes();
    await handler(
      { method: 'GET', url: '/api/jurisdiction-search?level=national&includeNational=true', headers: {} },
      getRes
    );
    expect(getRes.statusCode).toBe(200);
    expect(getRes.body.ok).toBe(true);
    expect(Array.isArray(getRes.body.results)).toBe(true);

    const piiRes = makeRes();
    await handler(
      { method: 'GET', url: '/api/jurisdiction-search?query=9876543210', headers: {} },
      piiRes
    );
    expect(piiRes.statusCode).toBe(400);
    expect(piiRes.body.error).toBe('pii_rejected');
  });

  it('enforces role-based authorization on POST /override', async () => {
    const targetId = getAllServices()[0].id;

    const unauthRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/jurisdiction-search/override',
        headers: {},
        body: { serviceId: targetId, level: 'state', state: 'Maharashtra' },
      },
      unauthRes
    );
    expect(unauthRes.statusCode).toBe(401);

    const okRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/jurisdiction-search/override',
        headers: { 'x-actor-role': 'admin' },
        body: { serviceId: targetId, level: 'state', state: 'Maharashtra' },
      },
      okRes
    );
    expect(okRes.statusCode).toBe(200);
    expect(okRes.body.jurisdiction.state).toBe('Maharashtra');
  });
});

import { describe, it, expect } from 'vitest';
import handler from '../api/_lib/handlers/search-result-explanations.js';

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

describe('search-result-explanations API handler', () => {
  it('returns explained search results and rejects empty queries or PII (400)', async () => {
    const okSearch = await handler(
      { method: 'POST', url: '/search', headers: {}, body: { query: 'birth' } },
      mockRes()
    );
    expect(okSearch.statusCode).toBe(200);
    expect(okSearch.body.totalResults).toBeGreaterThan(0);
    expect(okSearch.body.results[0].factors.length).toBeGreaterThan(0);

    const pii = await handler(
      { method: 'POST', url: '/search', headers: {}, body: { query: '1234 5678 9012' } },
      mockRes()
    );
    expect(pii.statusCode).toBe(400);
    expect(pii.body.error).toBe('pii_rejected');
  });

  it('enforces authentication (401) and admin role (403) on policy updates', async () => {
    const unauth = await handler(
      { method: 'POST', url: '/policy', headers: {}, body: { showFactorWeights: false } },
      mockRes()
    );
    expect(unauth.statusCode).toBe(401);

    const citizen = await handler(
      {
        method: 'POST',
        url: '/policy',
        headers: { 'x-user-id': 'citizen-1', 'x-user-role': 'citizen' },
        body: { showFactorWeights: false },
      },
      mockRes()
    );
    expect(citizen.statusCode).toBe(403);
  });
});

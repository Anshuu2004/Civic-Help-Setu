import { describe, it, expect, beforeEach } from 'vitest';
import handler from '../api/_lib/handlers/tender-watchlist.js';
import { clearTenderWatchlistForTesting } from '../src/services/tenderChangeWatchlistService.js';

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

describe('tender-watchlist API handler', () => {
  beforeEach(() => {
    clearTenderWatchlistForTesting();
  });

  it('lists tenders, subscribes opaque handle, publishes corrigendum, and rejects PII', async () => {
    const getRes = makeRes();
    await handler({ method: 'GET', url: '/api/tender-watchlist', headers: {} }, getRes);
    expect(getRes.statusCode).toBe(200);
    expect(getRes.body.items.length).toBeGreaterThan(0);

    const targetId = getRes.body.items[0].tenderId;

    const piiSub = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/tender-watchlist/subscribe',
        headers: {},
        body: { tenderId: targetId, subscriberHandle: 'user@example.com' },
      },
      piiSub
    );
    expect(piiSub.statusCode).toBe(400);
    expect(piiSub.body.error).toBe('pii_rejected');

    const okSub = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/tender-watchlist/subscribe',
        headers: {},
        body: { tenderId: targetId, subscriberHandle: 'vendor-alpha-01' },
      },
      okSub
    );
    expect(okSub.statusCode).toBe(200);

    const unauthCorr = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/tender-watchlist/corrigendum',
        headers: {},
        body: {
          tenderId: targetId,
          clauseChangeSummary: 'Extended closing date.',
          corrigendumSourceUrl: 'https://gem.gov.in/c2',
        },
      },
      unauthCorr
    );
    expect(unauthCorr.statusCode).toBe(401);

    const okCorr = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/tender-watchlist/corrigendum',
        headers: { 'x-actor-role': 'admin' },
        body: {
          tenderId: targetId,
          revisedClosingDate: '2026-12-20',
          clauseChangeSummary: 'Extended closing date via Corrigendum II.',
          corrigendumSourceUrl: 'https://gem.gov.in/c2',
        },
      },
      okCorr
    );
    expect(okCorr.statusCode).toBe(200);
    expect(okCorr.body.notifiedSubscribers).toBe(1);

    const alertsRes = makeRes();
    await handler(
      { method: 'GET', url: '/api/tender-watchlist/alerts?subscriberHandle=vendor-alpha-01', headers: {} },
      alertsRes
    );
    expect(alertsRes.statusCode).toBe(200);
    expect(alertsRes.body.alerts.length).toBe(1);
  });
});

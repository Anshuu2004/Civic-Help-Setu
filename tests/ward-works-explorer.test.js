import { describe, it, expect, beforeEach } from 'vitest';
import handler from '../api/_lib/handlers/ward-works-explorer.js';
import { clearWardWorksForTesting } from '../src/services/wardWorksBudgetOutcomeService.js';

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

describe('ward-works-explorer API handler', () => {
  beforeEach(() => {
    clearWardWorksForTesting();
  });

  it('lists ward works and downloadable summary, rejects PII, and enforces auth on /correction', async () => {
    const getRes = makeRes();
    await handler({ method: 'GET', url: '/api/ward-works-explorer', headers: {} }, getRes);
    expect(getRes.statusCode).toBe(200);
    expect(getRes.body.works.length).toBeGreaterThanOrEqual(2);

    const sumRes = makeRes();
    await handler({ method: 'GET', url: '/api/ward-works-explorer/summary?ward=all', headers: {} }, sumRes);
    expect(sumRes.statusCode).toBe(200);
    expect(sumRes.body.textSummary).toContain('WARD PUBLIC WORKS SUMMARY');

    const piiVer = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/ward-works-explorer/verify',
        headers: {},
        body: {
          workId: 'WW-BLR-W150-001',
          status: 'in_progress',
          observation: 'Email observer@example.com',
        },
      },
      piiVer
    );
    expect(piiVer.statusCode).toBe(400);
    expect(piiVer.body.error).toBe('pii_rejected');

    const unauthCorr = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/ward-works-explorer/correction',
        headers: {},
        body: { workId: 'WW-BLR-W150-001', reportedSpendInr: 3500000, correctionReason: 'Q3 update' },
      },
      unauthCorr
    );
    expect(unauthCorr.statusCode).toBe(401);

    const okCorr = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/ward-works-explorer/correction',
        headers: { 'x-actor-role': 'admin' },
        body: {
          workId: 'WW-BLR-W150-001',
          reportedSpendInr: 3500000,
          correctionReason: 'Updated certified bill total.',
        },
      },
      okCorr
    );
    expect(okCorr.statusCode).toBe(200);
    expect(okCorr.body.work.correctionHistory.length).toBe(1);
  });
});

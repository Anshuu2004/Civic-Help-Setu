import { describe, it, expect, beforeEach } from 'vitest';
import handler from '../api/_lib/handlers/fee-receipt-directory.js';
import { clearFeeDirectoryForTesting } from '../src/services/feeReceiptDirectoryService.js';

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

describe('fee-receipt-directory API handler', () => {
  beforeEach(() => {
    clearFeeDirectoryForTesting();
  });

  it('lists directory on GET, rejects PII on POST /report, and enforces auth on POST /moderate', async () => {
    const getRes = makeRes();
    await handler({ method: 'GET', url: '/api/fee-receipt-directory?search=Aadhaar', headers: {} }, getRes);
    expect(getRes.statusCode).toBe(200);
    expect(getRes.body.entries.length).toBeGreaterThanOrEqual(1);

    const piiRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/fee-receipt-directory/report',
        headers: {},
        body: {
          serviceId: 'aadhaar-card',
          discrepancyType: 'overcharge_above_statutory',
          description: 'Contact test@example.com for details.',
        },
      },
      piiRes
    );
    expect(piiRes.statusCode).toBe(400);
    expect(piiRes.body.error).toBe('pii_rejected');

    const repRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/fee-receipt-directory/report',
        headers: {},
        body: {
          serviceId: 'aadhaar-card',
          jurisdiction: 'National',
          discrepancyType: 'unofficial_payment_requested',
          paymentChannel: 'Personal UPI',
          description: 'Requested personal UPI payment without receipt.',
        },
      },
      repRes
    );
    expect(repRes.statusCode).toBe(200);
    expect(repRes.body.report.unofficialPaymentWarning).toBe(true);

    const unauthMod = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/fee-receipt-directory/moderate',
        headers: {},
        body: { reportId: repRes.body.report.reportId, status: 'verified_issue' },
      },
      unauthMod
    );
    expect(unauthMod.statusCode).toBe(401);

    const okMod = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/fee-receipt-directory/moderate',
        headers: { 'x-actor-role': 'admin' },
        body: { reportId: repRes.body.report.reportId, status: 'verified_issue' },
      },
      okMod
    );
    expect(okMod.statusCode).toBe(200);

    const logRes = makeRes();
    await handler(
      { method: 'GET', url: '/api/fee-receipt-directory/audit-log', headers: { 'x-actor-role': 'admin' } },
      logRes
    );
    expect(logRes.statusCode).toBe(200);
    expect(logRes.body.entries.length).toBe(1);
  });
});

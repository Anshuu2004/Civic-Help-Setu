import { describe, it, expect, beforeEach } from 'vitest';
import handler from '../api/_lib/handlers/submission-receipts.js';
import { clearSubmissionReceiptsForTesting } from '../src/services/submissionReceiptNextStepsService.js';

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

describe('submission-receipts API handler', () => {
  beforeEach(() => {
    clearSubmissionReceiptsForTesting();
  });

  it('issues receipt with reference and next steps, and rejects PII', async () => {
    const piiRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/submission-receipts/issue',
        headers: {},
        body: { applicationId: 'app-700', citizenNote: 'Email test@example.com' },
      },
      piiRes
    );
    expect(piiRes.statusCode).toBe(400);
    expect(piiRes.body.error).toBe('pii_rejected');

    const issueRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/submission-receipts/issue',
        headers: {},
        body: { applicationId: 'app-700', citizenNote: 'Submitted at kiosk' },
      },
      issueRes
    );
    expect(issueRes.statusCode).toBe(200);
    expect(issueRes.body.receipt.receiptNumber).toMatch(/^REC-APP-700-/);
    expect(issueRes.body.receipt.nextSteps.length).toBeGreaterThanOrEqual(3);
  });

  it('enforces auth on POST /reissue and returns audit log for admin', async () => {
    const issueRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/submission-receipts/issue',
        headers: {},
        body: { applicationId: 'app-701' },
      },
      issueRes
    );
    const receiptNumber = issueRes.body.receipt.receiptNumber;

    const unauthReissue = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/submission-receipts/reissue',
        headers: {},
        body: { receiptNumber, reason: 'Unauth reissue' },
      },
      unauthReissue
    );
    expect(unauthReissue.statusCode).toBe(401);

    const okReissue = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/submission-receipts/reissue',
        headers: { 'x-actor-role': 'admin' },
        body: { receiptNumber, reason: 'Updated service timeline' },
      },
      okReissue
    );
    expect(okReissue.statusCode).toBe(200);
    expect(okReissue.body.voidedOriginal.status).toBe('voided');
    expect(okReissue.body.reissued.reissuedFromReceiptNumber).toBe(receiptNumber);

    const logRes = makeRes();
    await handler(
      {
        method: 'GET',
        url: '/api/submission-receipts/audit-log',
        headers: { 'x-actor-role': 'admin' },
      },
      logRes
    );
    expect(logRes.statusCode).toBe(200);
    expect(logRes.body.entries.length).toBeGreaterThanOrEqual(2);
  });
});

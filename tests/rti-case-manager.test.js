import { describe, it, expect, beforeEach } from 'vitest';
import handler from '../api/_lib/handlers/rti-case-manager.js';
import { clearRtiCasesForTesting } from '../src/services/rtiCaseManagerService.js';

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

describe('rti-case-manager API handler', () => {
  beforeEach(() => {
    clearRtiCasesForTesting();
  });

  it('creates RTI case, rejects PII, generates First Appeal draft, and enforces auth on /rule', async () => {
    const piiRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/rti-case-manager/case',
        headers: {},
        body: { caseId: 'rti-200', filingDate: '2026-11-01', citizenNotes: 'Email test@example.com' },
      },
      piiRes
    );
    expect(piiRes.statusCode).toBe(400);
    expect(piiRes.body.error).toBe('pii_rejected');

    const caseRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/rti-case-manager/case',
        headers: {},
        body: {
          caseId: 'rti-200',
          profileName: 'Central (RTI Act 2005)',
          filingDate: '2026-10-01',
          replyOutcome: 'partial_reply',
        },
      },
      caseRes
    );
    expect(caseRes.statusCode).toBe(200);
    expect(caseRes.body.rtiCase.deadlines.pioDeadlineDate).toBe('2026-10-31');

    const draftRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/rti-case-manager/appeal-draft',
        headers: {},
        body: { caseId: 'rti-200' },
      },
      draftRes
    );
    expect(draftRes.statusCode).toBe(200);
    expect(draftRes.body.draft.isDraftSuggestion).toBe(true);

    const unauthRule = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/rti-case-manager/rule',
        headers: {},
        body: { profileName: 'Central (RTI Act 2005)', pioReplyDays: 30, firstAppealDays: 30 },
      },
      unauthRule
    );
    expect(unauthRule.statusCode).toBe(401);

    const okRule = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/rti-case-manager/rule',
        headers: { 'x-actor-role': 'admin' },
        body: {
          profileName: 'Central (RTI Act 2005)',
          pioReplyDays: 30,
          firstAppealDays: 30,
          sourceUrl: 'https://rtionline.gov.in',
        },
      },
      okRule
    );
    expect(okRule.statusCode).toBe(200);
  });
});

import { describe, it, expect, beforeEach } from 'vitest';
import handler from '../api/_lib/handlers/structured-feedback.js';
import { clearStructuredFeedbackForTesting } from '../src/services/structuredFeedbackCategoriesService.js';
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

describe('structured-feedback API handler', () => {
  beforeEach(() => {
    clearStructuredFeedbackForTesting();
  });

  it('validates categories + PII on POST /submit and enforces auth on POST /moderate', async () => {
    const targetId = getAllServices()[0].id;

    const piiRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/structured-feedback/submit',
        headers: {},
        body: {
          serviceId: targetId,
          categoryId: 'outdated_official_link',
          summary: 'Call +91 9876543210 for updated URL',
        },
      },
      piiRes
    );
    expect(piiRes.statusCode).toBe(400);
    expect(piiRes.body.error).toBe('pii_rejected');

    const submitRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/structured-feedback/submit',
        headers: {},
        body: {
          serviceId: targetId,
          categoryId: 'outdated_official_link',
          summary: 'Portal link returned 404 on mobile.',
        },
      },
      submitRes
    );
    expect(submitRes.statusCode).toBe(200);
    expect(submitRes.body.entry.isOfficialClaim).toBe(false);

    const unauthMod = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/structured-feedback/moderate',
        headers: {},
        body: { feedbackId: submitRes.body.entry.feedbackId, status: 'reviewed' },
      },
      unauthMod
    );
    expect(unauthMod.statusCode).toBe(401);

    const okMod = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/structured-feedback/moderate',
        headers: { 'x-actor-role': 'moderator' },
        body: { feedbackId: submitRes.body.entry.feedbackId, status: 'resolved' },
      },
      okMod
    );
    expect(okMod.statusCode).toBe(200);
    expect(okMod.body.entry.status).toBe('resolved');

    const logRes = makeRes();
    await handler(
      {
        method: 'GET',
        url: '/api/structured-feedback/audit-log',
        headers: { 'x-actor-role': 'admin' },
      },
      logRes
    );
    expect(logRes.statusCode).toBe(200);
    expect(logRes.body.entries.length).toBe(1);
  });
});

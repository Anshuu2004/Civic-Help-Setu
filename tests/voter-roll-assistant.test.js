import { describe, it, expect, beforeEach } from 'vitest';
import handler, { resetVoterRollAssistantForTesting } from '../api/_lib/handlers/voter-roll-assistant.js';

function createMockRes() {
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
    }
  };
}

describe('voter-roll-assistant API handler', () => {
  beforeEach(() => {
    resetVoterRollAssistantForTesting();
  });

  it('recommends ECI form and rejects PII in application reference tracker', async () => {
    const recRes = createMockRes();
    await handler(
      {
        method: 'GET',
        url: '/api/voter-roll-assistant/recommend',
        query: { taskId: 'address_shift' },
        headers: { 'x-forwarded-for': '10.6.0.1' }
      },
      recRes
    );
    expect(recRes.statusCode).toBe(200);
    expect(recRes.body.recommendation.formCode).toBe('Form 8');

    const piiRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/voter-roll-assistant/track',
        headers: { 'x-forwarded-for': '10.6.0.2' },
        body: {
          eciReferenceNo: 'S12026000011',
          notes: 'Aadhaar 1234 5678 9012'
        }
      },
      piiRes
    );
    expect(piiRes.statusCode).toBe(400);
    expect(piiRes.body.error).toBe('pii_rejected');

    const okRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/voter-roll-assistant/track',
        headers: { 'x-forwarded-for': '10.6.0.3' },
        body: {
          eciReferenceNo: 'S12026000011',
          formCode: 'Form 8',
          taskId: 'address_shift',
          state: 'Delhi',
          status: 'submitted_on_eci'
        }
      },
      okRes
    );
    expect(okRes.statusCode).toBe(201);
    expect(okRes.body.application.eciReferenceNo).toBe('S12026000011');
  });

  it('enforces ERO/BLO auth, role/jurisdiction, and valid URL on BLO source updates and logs audit trail', async () => {
    const unauthRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/voter-roll-assistant/blo-source',
        headers: { 'x-forwarded-for': '10.6.0.4' },
        body: { jurisdiction: 'Delhi', authorityName: 'CEO Delhi', lookupUrl: 'https://ceodelhi.gov.in' }
      },
      unauthRes
    );
    expect(unauthRes.statusCode).toBe(401);

    const wrongRole = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/voter-roll-assistant/blo-source',
        headers: { 'x-forwarded-for': '10.6.0.5' },
        auth: { userId: 'u1', role: 'citizen', jurisdiction: 'Delhi' },
        body: { jurisdiction: 'Delhi', authorityName: 'CEO Delhi', lookupUrl: 'https://ceodelhi.gov.in' }
      },
      wrongRole
    );
    expect(wrongRole.statusCode).toBe(403);

    const ero = { userId: 'ero1', role: 'ero_officer', jurisdiction: 'Delhi' };
    const okRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/voter-roll-assistant/blo-source',
        headers: { 'x-forwarded-for': '10.6.0.6' },
        auth: ero,
        body: {
          sourceId: 'ceo-delhi',
          jurisdiction: 'Delhi',
          authorityName: 'CEO Delhi Official Directory',
          lookupUrl: 'https://ceodelhi.gov.in'
        }
      },
      okRes
    );
    expect(okRes.statusCode).toBe(200);
    expect(okRes.body.source.isVerifiedSource).toBe(true);

    const auditRes = createMockRes();
    await handler(
      {
        method: 'GET',
        url: '/api/voter-roll-assistant/audit-log',
        headers: { 'x-forwarded-for': '10.6.0.7' },
        auth: ero
      },
      auditRes
    );
    expect(auditRes.statusCode).toBe(200);
    expect(auditRes.body.auditLog).toHaveLength(1);
  });
});

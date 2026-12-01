import { describe, it, expect, beforeEach } from 'vitest';
import handler, { resetObservatoryForTesting } from '../api/_lib/handlers/office-queue-observatory.js';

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

describe('office-queue-observatory API handler', () => {
  beforeEach(() => {
    resetObservatoryForTesting();
  });

  it('rejects PII in citizen observations and accepts anonymized opt-in observations', async () => {
    const piiRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/office-queue-observatory/observe',
        headers: { 'x-forwarded-for': '10.0.0.1' },
        body: {
          officeId: 'delhi-south-collectorate',
          officeName: 'District Magistrate Office - South Delhi',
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
        url: '/api/office-queue-observatory/observe',
        headers: { 'x-forwarded-for': '10.0.0.2' },
        body: {
          officeId: 'delhi-south-collectorate',
          officeName: 'District Magistrate Office - South Delhi',
          state: 'Delhi',
          district: 'South Delhi',
          serviceCounter: 'certificates',
          estimatedWaitMinutes: 25,
          notes: 'Counter 1 moving steadily'
        }
      },
      okRes
    );
    expect(okRes.statusCode).toBe(201);
    expect(okRes.body.report.isOfficialSource).toBe(false);
  });

  it('enforces auth, role/jurisdiction, and valid sourceUrl on operator updates and audits them', async () => {
    const unauthRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/office-queue-observatory/operator-update',
        headers: { 'x-forwarded-for': '10.0.0.3' },
        body: { officeId: 'delhi-south-collectorate', officeName: 'DM South' }
      },
      unauthRes
    );
    expect(unauthRes.statusCode).toBe(401);

    const forbiddenRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/office-queue-observatory/operator-update',
        headers: { 'x-forwarded-for': '10.0.0.4' },
        auth: { userId: 'u1', role: 'citizen', jurisdiction: 'South Delhi' },
        body: {
          officeId: 'delhi-south-collectorate',
          officeName: 'DM South',
          jurisdiction: 'South Delhi, Delhi',
          sourceUrl: 'https://edistrict.delhigovt.nic.in'
        }
      },
      forbiddenRes
    );
    expect(forbiddenRes.statusCode).toBe(403);

    const badUrlRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/office-queue-observatory/operator-update',
        headers: { 'x-forwarded-for': '10.0.0.5' },
        auth: { userId: 'op1', role: 'operator', jurisdiction: 'South Delhi' },
        body: {
          officeId: 'delhi-south-collectorate',
          officeName: 'DM South',
          jurisdiction: 'South Delhi, Delhi',
          sourceUrl: 'javascript:alert(1)'
        }
      },
      badUrlRes
    );
    expect(badUrlRes.statusCode).toBe(400);
    expect(badUrlRes.body.error).toBe('invalid_source_url');

    const okRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/office-queue-observatory/operator-update',
        headers: { 'x-forwarded-for': '10.0.0.6' },
        auth: { userId: 'op1', role: 'operator', jurisdiction: 'South Delhi' },
        body: {
          officeId: 'delhi-south-collectorate',
          officeName: 'District Magistrate Office - South Delhi',
          state: 'Delhi',
          district: 'South Delhi',
          jurisdiction: 'South Delhi, Delhi',
          serviceCounter: 'certificates',
          sourceUrl: 'https://edistrict.delhigovt.nic.in',
          estimatedWaitMinutes: 15,
          tokensRemaining: 50
        }
      },
      okRes
    );
    expect(okRes.statusCode).toBe(201);
    expect(okRes.body.report.isOfficialSource).toBe(true);

    const auditRes = createMockRes();
    await handler(
      {
        method: 'GET',
        url: '/api/office-queue-observatory/audit-log',
        headers: { 'x-forwarded-for': '10.0.0.7' },
        auth: { userId: 'op1', role: 'operator', jurisdiction: 'South Delhi' }
      },
      auditRes
    );
    expect(auditRes.statusCode).toBe(200);
    expect(auditRes.body.auditLog).toHaveLength(1);
  });
});

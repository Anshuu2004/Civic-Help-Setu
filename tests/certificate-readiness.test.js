import { describe, it, expect, beforeEach } from 'vitest';
import handler, { resetCertificateReadinessForTesting } from '../api/_lib/handlers/certificate-readiness.js';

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

describe('certificate-readiness API handler', () => {
  beforeEach(() => {
    resetCertificateReadinessForTesting();
  });

  it('rejects PII in evaluation payloads and evaluates conditional rules cleanly', async () => {
    const piiRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/certificate-readiness/evaluate',
        headers: { 'x-forwarded-for': '10.11.0.1' },
        body: {
          certificateType: 'income',
          jurisdictionId: 'IN-DL',
          answers: { note: 'Aadhaar 1234 5678 9012' }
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
        url: '/api/certificate-readiness/evaluate',
        headers: { 'x-forwarded-for': '10.11.0.2' },
        body: {
          certificateType: 'caste',
          jurisdictionId: 'IN-KA',
          circumstances: { isMarriedWoman: true }
        }
      },
      okRes
    );
    expect(okRes.statusCode).toBe(200);
    expect(okRes.body.isVerifiedRule).toBe(true);
    expect(okRes.body.rule.documents.some((d) => d.includes('isMarriedWoman'))).toBe(true);
  });

  it('enforces revenue_officer auth/jurisdiction and valid sourceUrl on rule updates and logs audit trail', async () => {
    const unauthRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/certificate-readiness/rule',
        headers: { 'x-forwarded-for': '10.11.0.3' },
        body: { certificateType: 'income', jurisdictionId: 'IN-DL', sourceUrl: 'https://edistrict.delhigovt.nic.in' }
      },
      unauthRes
    );
    expect(unauthRes.statusCode).toBe(401);

    const wrongRole = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/certificate-readiness/rule',
        headers: { 'x-forwarded-for': '10.11.0.4' },
        auth: { userId: 'u1', role: 'citizen', jurisdiction: 'Delhi' },
        body: { certificateType: 'income', jurisdictionId: 'IN-DL', sourceUrl: 'https://edistrict.delhigovt.nic.in' }
      },
      wrongRole
    );
    expect(wrongRole.statusCode).toBe(403);

    const officer = { userId: 'ro1', role: 'revenue_officer', jurisdiction: 'Delhi' };
    const okRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/certificate-readiness/rule',
        headers: { 'x-forwarded-for': '10.11.0.5' },
        auth: officer,
        body: {
          certificateType: 'income',
          jurisdictionId: 'IN-DL',
          jurisdiction: 'Delhi (Revenue Department)',
          sourceUrl: 'https://edistrict.delhigovt.nic.in',
          eligibility: ['Resident of Delhi'],
          documents: ['Identity proof']
        }
      },
      okRes
    );
    expect(okRes.statusCode).toBe(200);
    expect(okRes.body.rule.isVerifiedRule).toBe(true);

    const auditRes = createMockRes();
    await handler(
      {
        method: 'GET',
        url: '/api/certificate-readiness/audit-log',
        headers: { 'x-forwarded-for': '10.11.0.6' },
        auth: officer
      },
      auditRes
    );
    expect(auditRes.statusCode).toBe(200);
    expect(auditRes.body.auditLog).toHaveLength(1);
  });
});

import { describe, it, expect, beforeEach } from 'vitest';
import handler, { resetBirthDeathCorrectionForTesting } from '../api/_lib/handlers/birth-death-correction.js';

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

describe('birth-death-correction API handler', () => {
  beforeEach(() => {
    resetBirthDeathCorrectionForTesting();
  });

  it('rejects PII and builds printable correction case packet for valid requests', async () => {
    const piiRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/birth-death-correction/case',
        headers: { 'x-forwarded-for': '10.7.0.1' },
        body: {
          recordType: 'birth',
          requestedChangeSummary: 'Correct name with Aadhaar 1234 5678 9012'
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
        url: '/api/birth-death-correction/case',
        headers: { 'x-forwarded-for': '10.7.0.2' },
        body: {
          recordType: 'birth',
          categoryId: 'clerical_spelling',
          registrarId: 'CRS_NATIONAL_URBAN',
          maskedRegistrationNo: 'REG-XXXX-2211',
          requestedChangeSummary: 'Correct spelling of father name per discharge card.'
        }
      },
      okRes
    );
    expect(okRes.statusCode).toBe(201);
    expect(okRes.body.packet.competentRegistrar.isVerifiedRule).toBe(true);
    expect(okRes.body.packet.legalReviewDisclaimer).toContain('Guidance Only');
  });

  it('enforces registrar auth/role/jurisdiction and valid sourceUrl on updates and logs audit trail', async () => {
    const unauthRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/birth-death-correction/registrar',
        headers: { 'x-forwarded-for': '10.7.0.3' },
        body: { registrarId: 'CRS_NATIONAL_URBAN', sourceUrl: 'https://dc.crsorgi.gov.in' }
      },
      unauthRes
    );
    expect(unauthRes.statusCode).toBe(401);

    const wrongRole = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/birth-death-correction/registrar',
        headers: { 'x-forwarded-for': '10.7.0.4' },
        auth: { userId: 'u1', role: 'citizen', jurisdiction: 'CRS' },
        body: { registrarId: 'CRS_NATIONAL_URBAN', sourceUrl: 'https://dc.crsorgi.gov.in' }
      },
      wrongRole
    );
    expect(wrongRole.statusCode).toBe(403);

    const registrarActor = { userId: 'r1', role: 'registrar_officer', jurisdiction: 'CRS' };
    const okRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/birth-death-correction/registrar',
        headers: { 'x-forwarded-for': '10.7.0.5' },
        auth: registrarActor,
        body: {
          registrarId: 'CRS_NATIONAL_URBAN',
          jurisdiction: 'Municipal / Urban Local Body (All India CRS)',
          sourceUrl: 'https://dc.crsorgi.gov.in',
          affidavitAndFeeSourceUrl: 'https://crsorgi.gov.in'
        }
      },
      okRes
    );
    expect(okRes.statusCode).toBe(200);
    expect(okRes.body.registrar.isVerifiedRule).toBe(true);

    const auditRes = createMockRes();
    await handler(
      {
        method: 'GET',
        url: '/api/birth-death-correction/audit-log',
        headers: { 'x-forwarded-for': '10.7.0.6' },
        auth: registrarActor
      },
      auditRes
    );
    expect(auditRes.statusCode).toBe(200);
    expect(auditRes.body.auditLog).toHaveLength(1);
  });
});

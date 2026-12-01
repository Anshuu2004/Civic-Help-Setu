import { describe, it, expect, beforeEach } from 'vitest';
import handler, { resetPropertyTaxObjectionForTesting } from '../api/_lib/handlers/property-tax-objection.js';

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

describe('property-tax-objection API handler', () => {
  beforeEach(() => {
    resetPropertyTaxObjectionForTesting();
  });

  it('rejects PII and invalid arithmetic bounds and returns calculation dossier for valid input', async () => {
    const piiRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/property-tax-objection/calculate',
        headers: { 'x-forwarded-for': '10.5.0.1' },
        body: {
          jurisdictionId: 'IN-DL-MCD',
          coveredAreaSqM: 80,
          objectionReason: 'Aadhaar 1234 5678 9012'
        }
      },
      piiRes
    );
    expect(piiRes.statusCode).toBe(400);
    expect(piiRes.body.error).toBe('pii_rejected');

    const badAreaRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/property-tax-objection/calculate',
        headers: { 'x-forwarded-for': '10.5.0.2' },
        body: {
          jurisdictionId: 'IN-DL-MCD',
          coveredAreaSqM: -5
        }
      },
      badAreaRes
    );
    expect(badAreaRes.statusCode).toBe(400);

    const okRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/property-tax-objection/calculate',
        headers: { 'x-forwarded-for': '10.5.0.3' },
        body: {
          jurisdictionId: 'IN-DL-MCD',
          coveredAreaSqM: 80,
          assessedAnnualTaxInr: 3200,
          earlyPaymentEligible: true,
          objectionReason: 'Wrong occupancy category'
        }
      },
      okRes
    );
    expect(okRes.statusCode).toBe(200);
    expect(okRes.body.dossier.calculation.isVerifiedRule).toBe(true);
  });

  it('enforces tax assessor auth/role/jurisdiction and valid sourceUrl on rate updates and logs audit trail', async () => {
    const unauthRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/property-tax-objection/rate',
        headers: { 'x-forwarded-for': '10.5.0.4' },
        body: { jurisdictionId: 'IN-DL-MCD', unitAreaRatePerSqM: 35 }
      },
      unauthRes
    );
    expect(unauthRes.statusCode).toBe(401);

    const wrongRoleRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/property-tax-objection/rate',
        headers: { 'x-forwarded-for': '10.5.0.5' },
        auth: { userId: 'u1', role: 'citizen', jurisdiction: 'Delhi' },
        body: {
          jurisdictionId: 'IN-DL-MCD',
          unitAreaRatePerSqM: 35,
          sourceUrl: 'https://mcdonline.nic.in'
        }
      },
      wrongRoleRes
    );
    expect(wrongRoleRes.statusCode).toBe(403);

    const assessor = { userId: 'ta1', role: 'tax_assessor', jurisdiction: 'Delhi' };
    const okRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/property-tax-objection/rate',
        headers: { 'x-forwarded-for': '10.5.0.6' },
        auth: assessor,
        body: {
          jurisdictionId: 'IN-DL-MCD',
          unitAreaRatePerSqM: 35,
          sourceUrl: 'https://mcdonline.nic.in/rates-2026',
          effectiveDate: '2026-04-01'
        }
      },
      okRes
    );
    expect(okRes.statusCode).toBe(200);
    expect(okRes.body.rule.unitAreaRatePerSqM).toBe(35);

    const auditRes = createMockRes();
    await handler(
      {
        method: 'GET',
        url: '/api/property-tax-objection/audit-log',
        headers: { 'x-forwarded-for': '10.5.0.7' },
        auth: assessor
      },
      auditRes
    );
    expect(auditRes.statusCode).toBe(200);
    expect(auditRes.body.auditLog).toHaveLength(1);
  });
});

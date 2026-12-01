import { describe, it, expect, beforeEach } from 'vitest';
import handler, { resetWaterMeterDisputeForTesting } from '../api/_lib/handlers/water-meter-dispute.js';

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

describe('water-meter-dispute API handler', () => {
  beforeEach(() => {
    resetWaterMeterDisputeForTesting();
  });

  it('rejects PII in readings and returns chronological state with anomaly comparison', async () => {
    const piiRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/water-meter-dispute/reading',
        headers: { 'x-forwarded-for': '10.4.0.1' },
        body: {
          boardKey: 'DJB_DELHI',
          readingDate: '2026-12-01',
          meterValueKl: 170,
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
        url: '/api/water-meter-dispute/reading',
        headers: { 'x-forwarded-for': '10.4.0.2' },
        body: {
          boardKey: 'DJB_DELHI',
          readingDate: '2026-12-01',
          readingType: 'user_actual',
          meterValueKl: 140,
          consumptionKl: 20,
          billedAmountInr: 450,
          photoRef: 'local-ref:meter-01'
        }
      },
      okRes
    );
    expect(okRes.statusCode).toBe(201);

    const getRes = createMockRes();
    await handler(
      {
        method: 'GET',
        url: '/api/water-meter-dispute',
        query: { boardKey: 'DJB_DELHI' },
        headers: { 'x-forwarded-for': '10.4.0.3' }
      },
      getRes
    );
    expect(getRes.statusCode).toBe(200);
    expect(getRes.body.readings.length).toBeGreaterThanOrEqual(3);
  });

  it('enforces inspector auth/role/jurisdiction on dispute reviews and logs audit trail', async () => {
    const disputeRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/water-meter-dispute/dispute',
        headers: { 'x-forwarded-for': '10.4.0.4' },
        body: {
          boardKey: 'DJB_DELHI',
          disputeReason: 'Estimated bill spike while meter dial shows lower index.',
          maskedConsumerRef: 'XXXX-4821'
        }
      },
      disputeRes
    );
    expect(disputeRes.statusCode).toBe(201);
    const disputeId = disputeRes.body.dispute.disputeId;

    const unauthRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/water-meter-dispute/review',
        headers: { 'x-forwarded-for': '10.4.0.5' },
        body: { disputeId, decision: 'inspection_scheduled' }
      },
      unauthRes
    );
    expect(unauthRes.statusCode).toBe(401);

    const wrongJurisdiction = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/water-meter-dispute/review',
        headers: { 'x-forwarded-for': '10.4.0.6' },
        auth: { userId: 'i1', role: 'water_inspector', jurisdiction: 'Pune' },
        body: { disputeId, decision: 'inspection_scheduled' }
      },
      wrongJurisdiction
    );
    expect(wrongJurisdiction.statusCode).toBe(403);

    const inspector = { userId: 'i2', role: 'water_inspector', jurisdiction: 'Delhi' };
    const reviewRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/water-meter-dispute/review',
        headers: { 'x-forwarded-for': '10.4.0.7' },
        auth: inspector,
        body: {
          disputeId,
          decision: 'inspection_scheduled',
          inspectorNotes: 'Meter re-read assigned to zonal team.'
        }
      },
      reviewRes
    );
    expect(reviewRes.statusCode).toBe(200);
    expect(reviewRes.body.dispute.status).toBe('inspection_scheduled');

    const auditRes = createMockRes();
    await handler(
      {
        method: 'GET',
        url: '/api/water-meter-dispute/audit-log',
        headers: { 'x-forwarded-for': '10.4.0.8' },
        auth: inspector
      },
      auditRes
    );
    expect(auditRes.statusCode).toBe(200);
    expect(auditRes.body.auditLog).toHaveLength(1);
  });
});

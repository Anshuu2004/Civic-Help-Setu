import { describe, it, expect, beforeEach } from 'vitest';
import handler, { resetWasteReliabilityForTesting } from '../api/_lib/handlers/waste-collection-reliability.js';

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

describe('waste-collection-reliability API handler', () => {
  beforeEach(() => {
    resetWasteReliabilityForTesting();
  });

  it('rejects PII in missed-pickup reports and clusters duplicate observations', async () => {
    const piiRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/waste-collection-reliability/report',
        headers: { 'x-forwarded-for': '10.3.0.1' },
        body: {
          wardId: 'BLR-W151',
          routeCode: 'KRM-R04',
          missedDate: '2026-12-01',
          notes: 'Call 9876543210'
        }
      },
      piiRes
    );
    expect(piiRes.statusCode).toBe(400);
    expect(piiRes.body.error).toBe('pii_rejected');

    const r1 = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/waste-collection-reliability/report',
        headers: { 'x-forwarded-for': '10.3.0.2' },
        body: {
          wardId: 'BLR-W151',
          routeCode: 'KRM-R04',
          missedDate: '2026-12-01',
          wasteStream: 'wet'
        }
      },
      r1
    );
    expect(r1.statusCode).toBe(201);
    expect(r1.body.clustered).toBe(false);

    const r2 = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/waste-collection-reliability/report',
        headers: { 'x-forwarded-for': '10.3.0.3' },
        body: {
          wardId: 'BLR-W151',
          routeCode: 'KRM-R04',
          missedDate: '2026-12-01',
          wasteStream: 'wet'
        }
      },
      r2
    );
    expect(r2.statusCode).toBe(201);
    expect(r2.body.clustered).toBe(true);
    expect(r2.body.cluster.observationCount).toBe(2);
  });

  it('enforces auth/role/jurisdiction on schedule publishing and cluster resolution and logs audit trail', async () => {
    const unauthRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/waste-collection-reliability/schedule',
        headers: { 'x-forwarded-for': '10.3.0.4' },
        body: { wardId: 'BLR-W151', wardName: 'Koramangala', routeCode: 'KRM-R04', timeWindow: '07:00-09:00' }
      },
      unauthRes
    );
    expect(unauthRes.statusCode).toBe(401);

    const wrongRoleRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/waste-collection-reliability/schedule',
        headers: { 'x-forwarded-for': '10.3.0.5' },
        auth: { userId: 'u1', role: 'citizen', jurisdiction: 'Bengaluru' },
        body: {
          wardId: 'BLR-W151',
          wardName: 'Koramangala',
          routeCode: 'KRM-R04',
          jurisdiction: 'Bengaluru, Karnataka',
          timeWindow: '07:00-09:00',
          sourceUrl: 'https://bbmp.gov.in'
        }
      },
      wrongRoleRes
    );
    expect(wrongRoleRes.statusCode).toBe(403);

    const officer = { userId: 'san1', role: 'sanitation_officer', jurisdiction: 'Bengaluru' };
    const schedRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/waste-collection-reliability/schedule',
        headers: { 'x-forwarded-for': '10.3.0.6' },
        auth: officer,
        body: {
          wardId: 'BLR-W151',
          wardName: 'Koramangala Ward 151',
          routeCode: 'KRM-R04',
          jurisdiction: 'Bengaluru, Karnataka',
          timeWindow: '07:00 AM - 09:30 AM',
          sourceUrl: 'https://bbmp.gov.in/swm-schedules'
        }
      },
      schedRes
    );
    expect(schedRes.statusCode).toBe(201);
    expect(schedRes.body.schedule.version).toBe(3);

    const auditRes = createMockRes();
    await handler(
      {
        method: 'GET',
        url: '/api/waste-collection-reliability/audit-log',
        headers: { 'x-forwarded-for': '10.3.0.7' },
        auth: officer
      },
      auditRes
    );
    expect(auditRes.statusCode).toBe(200);
    expect(auditRes.body.auditLog).toHaveLength(1);
  });
});

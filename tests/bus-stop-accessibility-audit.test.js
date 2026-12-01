import { describe, it, expect, beforeEach } from 'vitest';
import handler, { resetBusStopAuditForTesting } from '../api/_lib/handlers/bus-stop-accessibility-audit.js';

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

describe('bus-stop-accessibility-audit API handler', () => {
  beforeEach(() => {
    resetBusStopAuditForTesting();
  });

  it('rejects PII and unredacted photos in community audit reports', async () => {
    const piiRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/bus-stop-accessibility-audit/report',
        headers: { 'x-forwarded-for': '10.2.0.1' },
        body: {
          stopId: 'BMTC_1042',
          observedDiscrepancy: 'Ramp blocked; call 9876543210'
        }
      },
      piiRes
    );
    expect(piiRes.statusCode).toBe(400);
    expect(piiRes.body.error).toBe('pii_rejected');

    const photoRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/bus-stop-accessibility-audit/report',
        headers: { 'x-forwarded-for': '10.2.0.2' },
        body: {
          stopId: 'BMTC_1042',
          observedDiscrepancy: 'Tactile paving tiles broken near north bay.',
          photoMeta: { exifStripped: false, facesAndPlatesRedacted: true }
        }
      },
      photoRes
    );
    expect(photoRes.statusCode).toBe(400);
    expect(photoRes.body.error).toBe('photo_privacy_violation');
  });

  it('enforces moderator auth/jurisdiction for resolving reports and records audit log', async () => {
    const reportRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/bus-stop-accessibility-audit/report',
        headers: { 'x-forwarded-for': '10.2.0.3' },
        body: {
          stopId: 'BMTC_1042',
          featureCode: 'NIGHT_LIGHTING',
          observedDiscrepancy: 'LED light pole at south shelter is out of service.',
          photoMeta: { exifStripped: true, facesAndPlatesRedacted: true }
        }
      },
      reportRes
    );
    expect(reportRes.statusCode).toBe(201);
    const reportId = reportRes.body.correctionReport.reportId;

    const unauthRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/bus-stop-accessibility-audit/moderate',
        headers: { 'x-forwarded-for': '10.2.0.4' },
        body: { reportId, action: 'ACCEPT' }
      },
      unauthRes
    );
    expect(unauthRes.statusCode).toBe(401);

    const wrongJurisdictionRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/bus-stop-accessibility-audit/moderate',
        headers: { 'x-forwarded-for': '10.2.0.5' },
        auth: { userId: 'mod1', role: 'transit_auditor', jurisdiction: 'Delhi' },
        body: { reportId, action: 'ACCEPT' }
      },
      wrongJurisdictionRes
    );
    expect(wrongJurisdictionRes.statusCode).toBe(403);

    const okRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/bus-stop-accessibility-audit/moderate',
        headers: { 'x-forwarded-for': '10.2.0.6' },
        auth: { userId: 'mod2', role: 'transit_auditor', jurisdiction: 'Bengaluru' },
        body: { reportId, action: 'ACCEPT', operatorNotes: 'Verified by depot supervisor' }
      },
      okRes
    );
    expect(okRes.statusCode).toBe(200);
    expect(okRes.body.updatedStop.amenities).not.toContain('NIGHT_LIGHTING');

    const auditRes = createMockRes();
    await handler(
      {
        method: 'GET',
        url: '/api/bus-stop-accessibility-audit/audit-log',
        headers: { 'x-forwarded-for': '10.2.0.7' },
        auth: { userId: 'mod2', role: 'transit_auditor', jurisdiction: 'Bengaluru' }
      },
      auditRes
    );
    expect(auditRes.statusCode).toBe(200);
    expect(auditRes.body.auditLog).toHaveLength(1);
  });
});

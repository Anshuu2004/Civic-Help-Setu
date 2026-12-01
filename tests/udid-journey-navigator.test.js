import { describe, it, expect, beforeEach } from 'vitest';
import handler, { resetUdidNavigatorForTesting } from '../api/_lib/handlers/udid-journey-navigator.js';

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

describe('udid-journey-navigator API handler', () => {
  beforeEach(() => {
    resetUdidNavigatorForTesting();
  });

  it('rejects PII in diary/correction payloads and saves privacy-safe diary entries', async () => {
    const piiRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/udid-journey-navigator/diary',
        headers: { 'x-forwarded-for': '10.8.0.1' },
        body: {
          milestoneDate: '2026-12-01',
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
        url: '/api/udid-journey-navigator/diary',
        headers: { 'x-forwarded-for': '10.8.0.2' },
        body: {
          stageId: 'assessment_appointment',
          jurisdictionId: 'IN-DL',
          milestoneDate: '2026-12-01',
          status: 'appointment_scheduled',
          documentRef: 'local-ref:slip-2026'
        }
      },
      okRes
    );
    expect(okRes.statusCode).toBe(201);
    expect(okRes.body.entry.documentRef).toBe('local-ref:slip-2026');
  });

  it('enforces medical_board_admin auth/jurisdiction and valid sourceUrl on rule updates and logs audit trail', async () => {
    const unauthRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/udid-journey-navigator/rule',
        headers: { 'x-forwarded-for': '10.8.0.3' },
        body: { jurisdictionId: 'IN-DL', sourceUrl: 'https://www.swavlambancard.gov.in' }
      },
      unauthRes
    );
    expect(unauthRes.statusCode).toBe(401);

    const wrongRole = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/udid-journey-navigator/rule',
        headers: { 'x-forwarded-for': '10.8.0.4' },
        auth: { userId: 'u1', role: 'citizen', jurisdiction: 'Delhi' },
        body: { jurisdictionId: 'IN-DL', sourceUrl: 'https://www.swavlambancard.gov.in' }
      },
      wrongRole
    );
    expect(wrongRole.statusCode).toBe(403);

    const adminActor = { userId: 'mb1', role: 'medical_board_admin', jurisdiction: 'Delhi' };
    const okRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/udid-journey-navigator/rule',
        headers: { 'x-forwarded-for': '10.8.0.5' },
        auth: adminActor,
        body: {
          jurisdictionId: 'IN-DL',
          jurisdiction: 'Delhi (Notified District Medical Boards)',
          sourceUrl: 'https://www.swavlambancard.gov.in',
          guidelinesUrl: 'https://socialwelfare.delhi.gov.in'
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
        url: '/api/udid-journey-navigator/audit-log',
        headers: { 'x-forwarded-for': '10.8.0.6' },
        auth: adminActor
      },
      auditRes
    );
    expect(auditRes.statusCode).toBe(200);
    expect(auditRes.body.auditLog).toHaveLength(1);
  });
});

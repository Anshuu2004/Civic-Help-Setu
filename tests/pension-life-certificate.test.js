import { describe, it, expect, beforeEach } from 'vitest';
import handler, { resetPensionNavigatorForTesting } from '../api/_lib/handlers/pension-life-certificate.js';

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

describe('pension-life-certificate API handler', () => {
  beforeEach(() => {
    resetPensionNavigatorForTesting();
  });

  it('rejects PII/OTP in reminders and saves preparation reminders without claiming submission', async () => {
    const piiRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/pension-life-certificate/reminder',
        headers: { 'x-forwarded-for': '10.10.0.1' },
        body: {
          reminderDate: '2026-11-05',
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
        url: '/api/pension-life-certificate/reminder',
        headers: { 'x-forwarded-for': '10.10.0.2' },
        body: {
          pathway: 'CENTRAL_CIVIL',
          reminderDate: '2026-11-05',
          notes: 'Check FaceRD lighting with helper'
        }
      },
      okRes
    );
    expect(okRes.statusCode).toBe(201);
    expect(okRes.body.reminder.verificationSubmittedClaimed).toBe(false);
  });

  it('enforces pension_officer auth/jurisdiction and valid sourceUrl on rule updates and logs audit trail', async () => {
    const unauthRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/pension-life-certificate/rule',
        headers: { 'x-forwarded-for': '10.10.0.3' },
        body: { pathway: 'CENTRAL_CIVIL', sourceUrl: 'https://cpao.nic.in' }
      },
      unauthRes
    );
    expect(unauthRes.statusCode).toBe(401);

    const wrongRole = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/pension-life-certificate/rule',
        headers: { 'x-forwarded-for': '10.10.0.4' },
        auth: { userId: 'u1', role: 'citizen', jurisdiction: 'CPAO' },
        body: { pathway: 'CENTRAL_CIVIL', sourceUrl: 'https://cpao.nic.in' }
      },
      wrongRole
    );
    expect(wrongRole.statusCode).toBe(403);

    const officer = { userId: 'p1', role: 'pension_officer', jurisdiction: 'CPAO' };
    const okRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/pension-life-certificate/rule',
        headers: { 'x-forwarded-for': '10.10.0.5' },
        auth: officer,
        body: {
          pathway: 'CENTRAL_CIVIL',
          jurisdiction: 'All India (Central Civil - CPAO)',
          sourceUrl: 'https://cpao.nic.in'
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
        url: '/api/pension-life-certificate/audit-log',
        headers: { 'x-forwarded-for': '10.10.0.6' },
        auth: officer
      },
      auditRes
    );
    expect(auditRes.statusCode).toBe(200);
    expect(auditRes.body.auditLog).toHaveLength(1);
  });
});

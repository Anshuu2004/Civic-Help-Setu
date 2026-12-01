import { describe, it, expect, beforeEach } from 'vitest';
import handler, { resetScholarshipDelayTrackerForTesting } from '../api/_lib/handlers/scholarship-delay-tracker.js';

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

describe('scholarship-delay-tracker API handler', () => {
  beforeEach(() => {
    resetScholarshipDelayTrackerForTesting();
  });

  it('rejects PII/bank credentials and records unverified applicant timeline entries', async () => {
    const piiRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/scholarship-delay-tracker/entry',
        headers: { 'x-forwarded-for': '10.9.0.1' },
        body: {
          stageDate: '2026-11-01',
          maskedReferenceNo: 'NSP-XXXX-111',
          notes: 'IFSC SBIN0001234'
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
        url: '/api/scholarship-delay-tracker/entry',
        headers: { 'x-forwarded-for': '10.9.0.2' },
        body: {
          schemeId: 'sch_post_matric_sc_st',
          stageId: 'institute_verified',
          stageDate: '2026-11-01',
          maskedReferenceNo: 'NSP-XXXX-111',
          evidenceRef: 'local-ref:bonafide-1'
        }
      },
      okRes
    );
    expect(okRes.statusCode).toBe(201);
    expect(okRes.body.entry.verificationStatus).toBe('unverified_user_entered');
  });

  it('enforces nodal officer auth/jurisdiction and valid sourceUrl on SLA updates and logs audit trail', async () => {
    const unauthRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/scholarship-delay-tracker/sla',
        headers: { 'x-forwarded-for': '10.9.0.3' },
        body: { schemeId: 'sch_post_matric_sc_st', stageId: 'institute_verified', expectedMaxDays: 15 }
      },
      unauthRes
    );
    expect(unauthRes.statusCode).toBe(401);

    const wrongRole = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/scholarship-delay-tracker/sla',
        headers: { 'x-forwarded-for': '10.9.0.4' },
        auth: { userId: 'u1', role: 'citizen', jurisdiction: 'ALL_INDIA' },
        body: {
          schemeId: 'sch_post_matric_sc_st',
          stageId: 'institute_verified',
          expectedMaxDays: 15,
          sourceUrl: 'https://scholarships.gov.in'
        }
      },
      wrongRole
    );
    expect(wrongRole.statusCode).toBe(403);

    const nodal = { userId: 'n1', role: 'nodal_officer', jurisdiction: 'ALL_INDIA' };
    const okRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/scholarship-delay-tracker/sla',
        headers: { 'x-forwarded-for': '10.9.0.5' },
        auth: nodal,
        body: {
          schemeId: 'sch_post_matric_sc_st',
          stageId: 'institute_verified',
          expectedMaxDays: 18,
          sourceUrl: 'https://scholarships.gov.in'
        }
      },
      okRes
    );
    expect(okRes.statusCode).toBe(200);
    expect(okRes.body.sla.expectedMaxDays).toBe(18);

    const auditRes = createMockRes();
    await handler(
      {
        method: 'GET',
        url: '/api/scholarship-delay-tracker/audit-log',
        headers: { 'x-forwarded-for': '10.9.0.6' },
        auth: nodal
      },
      auditRes
    );
    expect(auditRes.statusCode).toBe(200);
    expect(auditRes.body.auditLog).toHaveLength(1);
  });
});

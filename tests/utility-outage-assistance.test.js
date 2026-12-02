import { describe, it, expect, beforeEach } from 'vitest';
import handler, { resetUtilityOutageForTesting } from '../api/_lib/handlers/utility-outage-assistance.js';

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

describe('utility-outage-assistance API handler', () => {
  beforeEach(() => {
    resetUtilityOutageForTesting();
  });

  it('rejects PII in outage reports and flags stale contacts in GET responses', async () => {
    const staleRes = createMockRes();
    await handler(
      {
        method: 'GET',
        url: '/api/utility-outage-assistance',
        query: { utilityType: 'electricity', jurisdictionId: 'IN-UP' },
        headers: { 'x-forwarded-for': '10.13.0.1' }
      },
      staleRes
    );
    expect(staleRes.statusCode).toBe(200);
    expect(staleRes.body.officialChannels[0].freshness.isStale).toBe(true);

    const piiRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/utility-outage-assistance/report',
        headers: { 'x-forwarded-for': '10.13.0.2' },
        body: {
          localityCorridor: 'Saket Feeder',
          notes: 'Call 9876543210'
        }
      },
      piiRes
    );
    expect(piiRes.statusCode).toBe(400);
    expect(piiRes.body.error).toBe('pii_rejected');
  });

  it('enforces operator auth/jurisdiction for report review and contact re-verification and logs audit trail', async () => {
    const repRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/utility-outage-assistance/report',
        headers: { 'x-forwarded-for': '10.13.0.3' },
        body: {
          utilityType: 'electricity',
          jurisdictionId: 'IN-DL',
          localityCorridor: 'Saket Feeder 2'
        }
      },
      repRes
    );
    const reportId = repRes.body.report.reportId;

    const unauthRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/utility-outage-assistance/review',
        headers: { 'x-forwarded-for': '10.13.0.4' },
        body: { reportId, decision: 'verify' }
      },
      unauthRes
    );
    expect(unauthRes.statusCode).toBe(401);

    const wrongJurisdiction = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/utility-outage-assistance/review',
        headers: { 'x-forwarded-for': '10.13.0.5' },
        auth: { userId: 'u1', role: 'utility_operator', jurisdiction: 'IN-KA' },
        body: { reportId, decision: 'verify' }
      },
      wrongJurisdiction
    );
    expect(wrongJurisdiction.statusCode).toBe(403);

    const dlOperator = { userId: 'u2', role: 'utility_operator', jurisdiction: 'IN-DL' };
    const reviewRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/utility-outage-assistance/review',
        headers: { 'x-forwarded-for': '10.13.0.6' },
        auth: dlOperator,
        body: { reportId, decision: 'verify', officialNoticeUrl: 'https://www.bsesdelhi.com' }
      },
      reviewRes
    );
    expect(reviewRes.statusCode).toBe(200);
    expect(reviewRes.body.report.moderationStatus).toBe('verified_outage');

    const upOperator = { userId: 'u3', role: 'utility_operator', jurisdiction: 'Uttar Pradesh' };
    const verifyContactRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/utility-outage-assistance/verify-contact',
        headers: { 'x-forwarded-for': '10.13.0.7' },
        auth: upOperator,
        body: { contactId: 'elec_up_uppcl', sourceUrl: 'https://uppcl.org' }
      },
      verifyContactRes
    );
    expect(verifyContactRes.statusCode).toBe(200);
    expect(verifyContactRes.body.contact.freshness.isStale).toBe(false);

    const auditRes = createMockRes();
    await handler(
      {
        method: 'GET',
        url: '/api/utility-outage-assistance/audit-log',
        headers: { 'x-forwarded-for': '10.13.0.8' },
        auth: dlOperator
      },
      auditRes
    );
    expect(auditRes.statusCode).toBe(200);
    expect(auditRes.body.auditLog).toHaveLength(2);
  });
});

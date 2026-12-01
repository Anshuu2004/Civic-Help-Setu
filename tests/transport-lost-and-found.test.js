import { describe, it, expect, beforeEach } from 'vitest';
import handler, { resetLostAndFoundForTesting } from '../api/_lib/handlers/transport-lost-and-found.js';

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

describe('transport-lost-and-found API handler', () => {
  beforeEach(() => {
    resetLostAndFoundForTesting();
  });

  it('rejects Aadhaar/OTP in reports and redacts phone numbers on public responses', async () => {
    const piiRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/transport-lost-and-found/report',
        headers: { 'x-forwarded-for': '10.1.0.1' },
        body: {
          reportType: 'lost',
          routeLabel: 'Yellow Line',
          stopCorridor: 'Saket - Hauz Khas',
          itemSummary: 'Wallet with Aadhaar 1234 5678 9012'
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
        url: '/api/transport-lost-and-found/report',
        headers: { 'x-forwarded-for': '10.1.0.2' },
        body: {
          reportType: 'lost',
          category: 'baggage_backpack',
          jurisdiction: 'Delhi NCR',
          routeLabel: 'Yellow Line',
          stopCorridor: 'Saket - Hauz Khas',
          itemSummary: 'Black bag, call 9876543210'
        }
      },
      okRes
    );
    expect(okRes.statusCode).toBe(201);
    expect(okRes.body.report.itemSummary).toContain('[redacted-phone]');
  });

  it('enforces operator auth/role/jurisdiction for matching and claim decisions and logs audit trail', async () => {
    const unauthRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/transport-lost-and-found/match',
        headers: { 'x-forwarded-for': '10.1.0.3' },
        body: { lostReportId: 'a', foundReportId: 'b' }
      },
      unauthRes
    );
    expect(unauthRes.statusCode).toBe(401);

    const operator = { userId: 'op1', role: 'police_desk', jurisdiction: 'Delhi' };

    const lostRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/transport-lost-and-found/report',
        headers: { 'x-forwarded-for': '10.1.0.4' },
        body: {
          reportType: 'lost',
          jurisdiction: 'Delhi NCR',
          routeLabel: 'DTC 534',
          stopCorridor: 'AIIMS - Nehru Place',
          itemSummary: 'Grey umbrella'
        }
      },
      lostRes
    );

    const foundRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/transport-lost-and-found/report',
        headers: { 'x-forwarded-for': '10.1.0.5' },
        auth: operator,
        body: {
          reportType: 'found',
          isOfficialRecord: true,
          jurisdiction: 'Delhi NCR',
          routeLabel: 'DTC 534',
          stopCorridor: 'Nehru Place Terminal',
          itemSummary: 'Grey umbrella deposited at depot',
          sourceUrl: 'https://dtc.delhi.gov.in'
        }
      },
      foundRes
    );
    expect(foundRes.statusCode).toBe(201);

    const forbiddenMatch = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/transport-lost-and-found/match',
        headers: { 'x-forwarded-for': '10.1.0.6' },
        auth: { userId: 'c1', role: 'citizen', jurisdiction: 'Delhi' },
        body: {
          lostReportId: lostRes.body.report.reportId,
          foundReportId: foundRes.body.report.reportId
        }
      },
      forbiddenMatch
    );
    expect(forbiddenMatch.statusCode).toBe(403);

    const matchRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/transport-lost-and-found/match',
        headers: { 'x-forwarded-for': '10.1.0.7' },
        auth: operator,
        body: {
          lostReportId: lostRes.body.report.reportId,
          foundReportId: foundRes.body.report.reportId,
          rationale: 'Same route and item type'
        }
      },
      matchRes
    );
    expect(matchRes.statusCode).toBe(201);

    const decisionRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/transport-lost-and-found/decision',
        headers: { 'x-forwarded-for': '10.1.0.8' },
        auth: operator,
        body: {
          claimId: matchRes.body.claim.claimId,
          decision: 'verified_claim_approved',
          verificationNotes: 'Owner verified unique sticker inside handle'
        }
      },
      decisionRes
    );
    expect(decisionRes.statusCode).toBe(200);
    expect(decisionRes.body.claim.status).toBe('verified_claim_approved');

    const auditRes = createMockRes();
    await handler(
      {
        method: 'GET',
        url: '/api/transport-lost-and-found/audit-log',
        headers: { 'x-forwarded-for': '10.1.0.9' },
        auth: operator
      },
      auditRes
    );
    expect(auditRes.statusCode).toBe(200);
    expect(auditRes.body.auditLog.length).toBeGreaterThanOrEqual(3);
  });
});

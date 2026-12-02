import { describe, it, expect, beforeEach } from 'vitest';
import handler, { resetPublicNoticeArchiveForTesting } from '../api/_lib/handlers/public-notice-archive.js';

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

describe('public-notice-archive API handler', () => {
  beforeEach(() => {
    resetPublicNoticeArchiveForTesting();
  });

  it('filters notices by effective asOfDate and rejects invalid dates', async () => {
    const pastRes = createMockRes();
    await handler(
      {
        method: 'GET',
        url: '/api/public-notice-archive',
        query: { asOfDate: '2025-05-01', jurisdictionCode: 'IN-DL' },
        headers: { 'x-forwarded-for': '10.14.0.1' }
      },
      pastRes
    );
    expect(pastRes.statusCode).toBe(200);
    expect(pastRes.body.notices).toHaveLength(1);
    expect(pastRes.body.notices[0].isCurrentGuidance).toBe(false);

    const badDateRes = createMockRes();
    await handler(
      {
        method: 'GET',
        url: '/api/public-notice-archive',
        query: { asOfDate: 'not-a-date' },
        headers: { 'x-forwarded-for': '10.14.0.2' }
      },
      badDateRes
    );
    expect(badDateRes.statusCode).toBe(400);
  });

  it('enforces archivist auth/jurisdiction and valid sourceFileUrl on publish and logs audit trail', async () => {
    const unauthRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/public-notice-archive/publish',
        headers: { 'x-forwarded-for': '10.14.0.3' },
        body: { topicKey: 't1', title: 'Test', issuingAuthority: 'MCD', jurisdictionCode: 'IN-DL' }
      },
      unauthRes
    );
    expect(unauthRes.statusCode).toBe(401);

    const wrongRole = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/public-notice-archive/publish',
        headers: { 'x-forwarded-for': '10.14.0.4' },
        auth: { userId: 'u1', role: 'citizen', jurisdiction: 'IN-DL' },
        body: { topicKey: 't1', title: 'Test', issuingAuthority: 'MCD', jurisdictionCode: 'IN-DL' }
      },
      wrongRole
    );
    expect(wrongRole.statusCode).toBe(403);

    const archivist = { userId: 'a1', role: 'archivist', jurisdiction: 'IN-DL' };
    const okRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/public-notice-archive/publish',
        headers: { 'x-forwarded-for': '10.14.0.5' },
        auth: archivist,
        body: {
          topicKey: 'property_tax_rebate',
          title: 'MCD Rebate Extension Notice',
          issuingAuthority: 'MCD',
          jurisdictionCode: 'IN-DL',
          effectiveFrom: '2026-07-01T00:00:00+05:30',
          supersedes: 'not_dl_tax_2026_v2',
          sourceFileUrl: 'https://mcdonline.nic.in/notices/rebate-ext.pdf'
        }
      },
      okRes
    );
    expect(okRes.statusCode).toBe(201);
    expect(okRes.body.notice.supersedes).toBe('not_dl_tax_2026_v2');

    const auditRes = createMockRes();
    await handler(
      {
        method: 'GET',
        url: '/api/public-notice-archive/audit-log',
        headers: { 'x-forwarded-for': '10.14.0.6' },
        auth: archivist
      },
      auditRes
    );
    expect(auditRes.statusCode).toBe(200);
    expect(auditRes.body.auditLog).toHaveLength(1);
  });
});

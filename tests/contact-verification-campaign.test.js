import { describe, it, expect, beforeEach } from 'vitest';
import handler, { resetContactCampaignForTesting } from '../api/_lib/handlers/contact-verification-campaign.js';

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

describe('contact-verification-campaign API handler', () => {
  beforeEach(() => {
    resetContactCampaignForTesting();
  });

  it('rejects PII/invalid URLs and flags conflicting evidence for human review', async () => {
    const badUrlRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/contact-verification-campaign/evidence',
        headers: { 'x-forwarded-for': '10.15.0.1' },
        body: {
          campaignId: 'camp_seed_1914',
          officeId: 'delhi-south-collectorate',
          sourceUrl: 'javascript:alert(1)'
        }
      },
      badUrlRes
    );
    expect(badUrlRes.statusCode).toBe(400);
    expect(badUrlRes.body.error).toBe('invalid_source_url');

    const conflictRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/contact-verification-campaign/evidence',
        headers: { 'x-forwarded-for': '10.15.0.2' },
        body: {
          campaignId: 'camp_seed_1914',
          officeId: 'delhi-south-collectorate',
          sourceUrl: 'https://edistrict.delhigovt.nic.in',
          proposedContact: { phone: '+91 11 2953 8888' }
        }
      },
      conflictRes
    );
    expect(conflictRes.statusCode).toBe(201);
    expect(conflictRes.body.hasConflict).toBe(true);
    expect(conflictRes.body.office.verificationStatus).toBe('CONFLICT_PENDING_HUMAN_REVIEW');
  });

  it('enforces reviewer auth/jurisdiction for conflict resolution and logs audit trail', async () => {
    await handler(
      {
        method: 'POST',
        url: '/api/contact-verification-campaign/evidence',
        headers: { 'x-forwarded-for': '10.15.0.3' },
        body: {
          campaignId: 'camp_seed_1914',
          officeId: 'delhi-south-collectorate',
          sourceUrl: 'https://edistrict.delhigovt.nic.in',
          proposedContact: { phone: '+91 11 2953 8888' }
        }
      },
      createMockRes()
    );

    const unauthRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/contact-verification-campaign/resolve',
        headers: { 'x-forwarded-for': '10.15.0.4' },
        body: { campaignId: 'camp_seed_1914', officeId: 'delhi-south-collectorate', decision: 'APPROVE' }
      },
      unauthRes
    );
    expect(unauthRes.statusCode).toBe(401);

    const wrongJurisdiction = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/contact-verification-campaign/resolve',
        headers: { 'x-forwarded-for': '10.15.0.5' },
        auth: { userId: 'r1', role: 'campaign_reviewer', jurisdiction: 'Mumbai' },
        body: { campaignId: 'camp_seed_1914', officeId: 'delhi-south-collectorate', decision: 'APPROVE' }
      },
      wrongJurisdiction
    );
    expect(wrongJurisdiction.statusCode).toBe(403);

    const reviewer = { userId: 'r2', role: 'campaign_reviewer', jurisdiction: 'Delhi' };
    const okRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/contact-verification-campaign/resolve',
        headers: { 'x-forwarded-for': '10.15.0.6' },
        auth: reviewer,
        body: {
          campaignId: 'camp_seed_1914',
          officeId: 'delhi-south-collectorate',
          decision: 'APPROVE',
          useProposedContact: true
        }
      },
      okRes
    );
    expect(okRes.statusCode).toBe(200);
    expect(okRes.body.office.verificationStatus).toBe('VERIFIED');
    expect(okRes.body.office.contactSnapshot.phone).toBe('+91 11 2953 8888');

    const auditRes = createMockRes();
    await handler(
      {
        method: 'GET',
        url: '/api/contact-verification-campaign/audit-log',
        headers: { 'x-forwarded-for': '10.15.0.7' },
        auth: reviewer
      },
      auditRes
    );
    expect(auditRes.statusCode).toBe(200);
    expect(auditRes.body.auditLog).toHaveLength(1);
  });
});

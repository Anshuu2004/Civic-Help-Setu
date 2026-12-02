import { describe, it, expect, beforeEach } from 'vitest';
import handler, { resetAccommodationDirectoryForTesting } from '../api/_lib/handlers/accessibility-accommodation.js';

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

describe('accessibility-accommodation API handler', () => {
  beforeEach(() => {
    resetAccommodationDirectoryForTesting();
  });

  it('rejects personal disability/PII data and queues valid infrastructure-only corrections', async () => {
    const disabRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/accessibility-accommodation/correction',
        headers: { 'x-forwarded-for': '10.12.0.1' },
        body: {
          officeId: 'delhi-south-collectorate',
          channelKey: 'wheelchairRamp',
          observedStatus: 'verified',
          notes: 'Applicant diagnosis: 50% disability'
        }
      },
      disabRes
    );
    expect(disabRes.statusCode).toBe(400);
    expect(disabRes.body.error).toBe('forbidden_personal_or_disability_data');

    const okRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/accessibility-accommodation/correction',
        headers: { 'x-forwarded-for': '10.12.0.2' },
        body: {
          officeId: 'delhi-south-collectorate',
          channelKey: 'tactilePaving',
          observedStatus: 'verified',
          notes: 'Tactile paving installed along main corridor.'
        }
      },
      okRes
    );
    expect(okRes.statusCode).toBe(201);
    expect(okRes.body.correction.moderationStatus).toBe('pending_human_review');
  });

  it('enforces reviewer auth/jurisdiction for human review and logs audit trail', async () => {
    const corrRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/accessibility-accommodation/correction',
        headers: { 'x-forwarded-for': '10.12.0.3' },
        body: {
          officeId: 'delhi-south-collectorate',
          channelKey: 'tactilePaving',
          observedStatus: 'verified',
          notes: 'Tactile paving installed'
        }
      },
      corrRes
    );
    const correctionId = corrRes.body.correction.correctionId;

    const unauthRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/accessibility-accommodation/review',
        headers: { 'x-forwarded-for': '10.12.0.4' },
        body: { correctionId, decision: 'approve' }
      },
      unauthRes
    );
    expect(unauthRes.statusCode).toBe(401);

    const wrongJurisdiction = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/accessibility-accommodation/review',
        headers: { 'x-forwarded-for': '10.12.0.5' },
        auth: { userId: 'r1', role: 'accessibility_reviewer', jurisdiction: 'Mumbai' },
        body: { correctionId, decision: 'approve' }
      },
      wrongJurisdiction
    );
    expect(wrongJurisdiction.statusCode).toBe(403);

    const reviewer = { userId: 'r2', role: 'accessibility_reviewer', jurisdiction: 'Delhi' };
    const okRes = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/accessibility-accommodation/review',
        headers: { 'x-forwarded-for': '10.12.0.6' },
        auth: reviewer,
        body: {
          correctionId,
          decision: 'approve',
          sourceUrl: 'https://edistrict.delhigovt.nic.in/audit',
          reviewNotes: 'Confirmed on site.'
        }
      },
      okRes
    );
    expect(okRes.statusCode).toBe(200);
    expect(okRes.body.record.accommodationChannels.tactilePaving).toBe('verified');

    const auditRes = createMockRes();
    await handler(
      {
        method: 'GET',
        url: '/api/accessibility-accommodation/audit-log',
        headers: { 'x-forwarded-for': '10.12.0.7' },
        auth: reviewer
      },
      auditRes
    );
    expect(auditRes.statusCode).toBe(200);
    expect(auditRes.body.auditLog).toHaveLength(1);
  });
});

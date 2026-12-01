import { describe, it, expect, beforeEach } from 'vitest';
import handler from '../api/_lib/handlers/application-status-audit.js';
import { clearStatusAuditTrailForTesting } from '../src/services/applicationStatusAuditService.js';

function makeRes() {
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
    },
  };
}

describe('application-status-audit API handler', () => {
  beforeEach(() => {
    clearStatusAuditTrailForTesting();
  });

  it('enforces role auth on official transitions and PII validation on citizen notes', async () => {
    const unauthRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/application-status-audit/transition',
        headers: {},
        body: { applicationId: 'app-900', toStatus: 'approved', reason: 'Unauth attempt' },
      },
      unauthRes
    );
    expect(unauthRes.statusCode).toBe(401);

    const piiNoteRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/application-status-audit/note',
        headers: {},
        body: { applicationId: 'app-900', note: 'Call +91 9876543210' },
      },
      piiNoteRes
    );
    expect(piiNoteRes.statusCode).toBe(400);
    expect(piiNoteRes.body.error).toBe('pii_rejected');
  });

  it('records official transition, citizen note, and superseding correction, and returns trail on GET', async () => {
    const transRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/application-status-audit/transition',
        headers: { 'x-actor-role': 'officer', 'x-actor-jurisdiction': 'National' },
        body: {
          applicationId: 'app-900',
          fromStatus: 'submitted',
          toStatus: 'under_review',
          reason: 'Initial verification started.',
          sourceUrl: 'https://services.india.gov.in',
        },
      },
      transRes
    );
    expect(transRes.statusCode).toBe(200);
    expect(transRes.body.entry.isOfficial).toBe(true);

    const noteRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/application-status-audit/note',
        headers: {},
        body: { applicationId: 'app-900', note: 'Submitted acknowledgement slip.' },
      },
      noteRes
    );
    expect(noteRes.statusCode).toBe(200);
    expect(noteRes.body.entry.isOfficial).toBe(false);

    const corrRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/application-status-audit/correction',
        headers: { 'x-actor-role': 'admin' },
        body: {
          applicationId: 'app-900',
          supersedesEntryId: transRes.body.entry.entryId,
          correctedToStatus: 'acknowledged',
          reason: 'Corrected initial stage label.',
        },
      },
      corrRes
    );
    expect(corrRes.statusCode).toBe(200);

    const getRes = makeRes();
    await handler(
      { method: 'GET', url: '/api/application-status-audit?applicationId=app-900', headers: {} },
      getRes
    );
    expect(getRes.statusCode).toBe(200);
    expect(getRes.body.total).toBe(3);
    expect(getRes.body.officialCount).toBe(2);
    expect(getRes.body.citizenNoteCount).toBe(1);
  });
});

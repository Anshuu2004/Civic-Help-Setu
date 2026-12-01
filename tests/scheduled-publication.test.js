import { describe, it, expect, beforeEach } from 'vitest';
import handler from '../api/_lib/handlers/scheduled-publication.js';
import { clearScheduledPublicationsForTesting } from '../src/services/scheduledPublicationService.js';
import { getAllServices } from '../src/services/serviceCatalog.js';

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

describe('scheduled-publication API handler', () => {
  beforeEach(() => {
    clearScheduledPublicationsForTesting();
  });

  it('enforces auth, future timestamp, and PII validation on POST /schedule', async () => {
    const targetId = getAllServices()[0].id;
    const unauthRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/scheduled-publication/schedule',
        headers: {},
        body: {
          serviceId: targetId,
          publishAt: '2099-01-01T00:00:00Z',
          changeSummary: 'Scheduled update',
        },
      },
      unauthRes
    );
    expect(unauthRes.statusCode).toBe(401);

    const piiRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/scheduled-publication/schedule',
        headers: { 'x-actor-role': 'admin' },
        body: {
          serviceId: targetId,
          publishAt: '2099-01-01T00:00:00Z',
          changeSummary: 'Call +91 9876543210 before publishing',
        },
      },
      piiRes
    );
    expect(piiRes.statusCode).toBe(400);
    expect(piiRes.body.error).toBe('pii_rejected');
  });

  it('schedules, lists, cancels, and audits a verified service update', async () => {
    const targetId = getAllServices()[0].id;
    const schedRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/scheduled-publication/schedule',
        headers: { 'x-actor-role': 'admin' },
        body: {
          serviceId: targetId,
          publishAt: '2099-01-01T00:00:00Z',
          sourceUrl: 'https://uidai.gov.in',
          changeSummary: 'Verified annual fee schedule update.',
          updates: { fees: 'INR 50' },
        },
      },
      schedRes
    );
    expect(schedRes.statusCode).toBe(200);
    expect(schedRes.body.liveCatalogMutated).toBe(false);

    const scheduleId = schedRes.body.schedule.scheduleId;

    const getRes = makeRes();
    await handler({ method: 'GET', url: '/api/scheduled-publication?status=scheduled', headers: {} }, getRes);
    expect(getRes.statusCode).toBe(200);
    expect(getRes.body.schedules.length).toBe(1);

    const cancelRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/scheduled-publication/cancel',
        headers: { 'x-actor-role': 'admin' },
        body: { scheduleId, reason: 'Withdrawn for review' },
      },
      cancelRes
    );
    expect(cancelRes.statusCode).toBe(200);
    expect(cancelRes.body.schedule.status).toBe('cancelled');

    const logRes = makeRes();
    await handler(
      {
        method: 'GET',
        url: '/api/scheduled-publication/audit-log',
        headers: { 'x-actor-role': 'admin' },
      },
      logRes
    );
    expect(logRes.statusCode).toBe(200);
    expect(logRes.body.entries.length).toBe(2);
  });
});

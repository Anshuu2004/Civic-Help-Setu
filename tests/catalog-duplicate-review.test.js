import { describe, it, expect } from 'vitest';
import { createCatalogDuplicateReviewHandler } from '../api/_lib/handlers/catalog-duplicate-review.js';

// Stands in for the Clerk check (#1973): the reviewer comes from a verified session token, never
// from x-actor-role headers. See tests/catalog-duplicate-review-auth.test.js for the real verifier.
const TEST_REVIEWERS = {
  'admin-token': { id: 'user_admin', role: 'admin' },
  'maintainer-token': { id: 'user_maintainer', role: 'maintainer', jurisdiction: 'National' },
};
const verifyActor = async (req) => {
  const token = String(req.headers?.authorization || '').replace(/^Bearer\s+/i, '');
  const actor = TEST_REVIEWERS[token];
  return actor ? { ok: true, actor } : { ok: false, status: 401, error: 'Authentication required.' };
};
const handler = createCatalogDuplicateReviewHandler({ verifyActor });

function makeRes() {
  const res = {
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
  return res;
}

describe('catalog-duplicate-review API handler (#1580, #1953)', () => {
  it('lists duplicate candidates on GET and enforces role + PII validation on POST /review', async () => {
    const getRes = makeRes();
    await handler(
      { method: 'GET', url: '/api/catalog-duplicate-review?threshold=0.5', headers: {} },
      getRes
    );
    expect(getRes.statusCode).toBe(200);
    expect(getRes.body.ok).toBe(true);
    expect(Array.isArray(getRes.body.candidates)).toBe(true);

    const unauthRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/catalog-duplicate-review/review',
        headers: {},
        body: { pairId: 'a___b', decision: 'MARKED_DISTINCT' },
      },
      unauthRes
    );
    expect(unauthRes.statusCode).toBe(401);

    const piiRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/catalog-duplicate-review/review',
        headers: { authorization: 'Bearer admin-token' },
        body: {
          pairId: 'a___b',
          decision: 'MARKED_DISTINCT',
          notes: 'Email admin@test.org',
        },
      },
      piiRes
    );
    expect(piiRes.statusCode).toBe(400);
    expect(piiRes.body.error).toBe('pii_rejected');
  });

  it('persists valid maintainer decision and returns audit log for admin', async () => {
    const postRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/catalog-duplicate-review/review',
        headers: { authorization: 'Bearer maintainer-token' },
        body: {
          pairId: 'svc-a___svc-b',
          decision: 'CONFIRMED_DUPLICATE',
          jurisdiction: 'National',
          notes: 'Verified same official service portal.',
        },
      },
      postRes
    );
    expect(postRes.statusCode).toBe(200);
    expect(postRes.body.ok).toBe(true);
    expect(postRes.body.catalogMutated).toBe(false);

    const logRes = makeRes();
    await handler(
      {
        method: 'GET',
        url: '/api/catalog-duplicate-review/audit-log',
        headers: { authorization: 'Bearer admin-token' },
      },
      logRes
    );
    expect(logRes.statusCode).toBe(200);
    expect(logRes.body.entries.length).toBeGreaterThanOrEqual(1);
  });

  it('requires human confirmation on POST /merge and preserves source attributions without deletion', async () => {
    const services = [
      {
        id: 'dup-1',
        name: 'Birth Certificate',
        department: 'Civil Registry',
        jurisdiction: 'National',
        officialSources: [{ name: 'Primary Portal', url: 'https://crsorgi.gov.in', verified: true }],
        attribution: 'Office of Registrar General',
      },
      {
        id: 'dup-2',
        name: 'Birth Certificate Registration',
        department: 'Civil Registry',
        jurisdiction: 'National',
        officialSources: [{ name: 'Secondary Mirror', url: 'https://services.india.gov.in/birth', verified: false }],
        attribution: 'National Portal of India',
      },
    ];
    const reports = [
      { id: 'rep-9', serviceId: 'dup-2', serviceName: 'Birth Certificate Registration', description: 'Link fix' },
    ];

    const unconfirmed = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/catalog-duplicate-review/merge',
        headers: { authorization: 'Bearer maintainer-token' },
        body: {
          primaryId: 'dup-1',
          secondaryId: 'dup-2',
          services,
          reports,
          jurisdiction: 'National',
          confirmed: false,
        },
      },
      unconfirmed
    );
    expect(unconfirmed.statusCode).toBe(400);
    expect(unconfirmed.body.error).toBe('human_confirmation_required');

    const confirmedRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/catalog-duplicate-review/merge',
        headers: { authorization: 'Bearer maintainer-token' },
        body: {
          primaryId: 'dup-1',
          secondaryId: 'dup-2',
          services,
          reports,
          jurisdiction: 'National',
          notes: 'Merged duplicate guide while preserving both official references.',
          confirmed: true,
        },
      },
      confirmedRes
    );
    expect(confirmedRes.statusCode).toBe(200);
    expect(confirmedRes.body.ok).toBe(true);
    expect(confirmedRes.body.deletedCount).toBe(0);
    expect(confirmedRes.body.secondaryArchivedRecord.archived).toBe(true);
    expect(confirmedRes.body.secondaryArchivedRecord.mergedIntoId).toBe('dup-1');
    expect(confirmedRes.body.preservedSources).toHaveLength(2);
    expect(confirmedRes.body.relinkedReportCount).toBe(1);
    expect(confirmedRes.body.relinkedReports[0].serviceId).toBe('dup-1');
    expect(confirmedRes.body.relinkedReports[0].originalServiceId).toBe('dup-2');
  });
});

import { describe, it, expect, beforeEach } from 'vitest';
import handler, {
  resetIntegrationSandboxForTesting
} from '../api/_lib/handlers/civic-tech-integration-sandbox.js';

function createMockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) {
      this.headers[k] = v;
    },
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

describe('civic-tech-integration-sandbox API handler (#1916)', () => {
  beforeEach(() => {
    resetIntegrationSandboxForTesting();
  });

  it('serves public synthetic fixtures, enforces least privilege, blocks prod/PII, and supports revoke/reset', async () => {
    const resFixtures = createMockRes();
    await handler({ method: 'GET', url: '/api/civic-tech-integration-sandbox/fixtures', headers: {} }, resFixtures);
    expect(resFixtures.statusCode).toBe(200);
    expect(resFixtures.body.isSyntheticFixture).toBe(true);

    // Unauthenticated credential issuance -> 401
    const resUnauth = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/civic-tech-integration-sandbox/credentials',
        headers: {},
        body: { consumerName: 'ExternalOrg' }
      },
      resUnauth
    );
    expect(resUnauth.statusCode).toBe(401);

    // Non-operator role -> 403
    const resForbidden = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/civic-tech-integration-sandbox/credentials',
        headers: { 'x-user-id': 'dev-1', 'x-user-role': 'citizen' },
        body: { consumerName: 'ExternalOrg' }
      },
      resForbidden
    );
    expect(resForbidden.statusCode).toBe(403);

    // Maintainer issues scoped token
    const resIssue = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/civic-tech-integration-sandbox/credentials',
        headers: { 'x-user-id': 'maint-1', 'x-user-role': 'sandbox_maintainer' },
        body: { consumerName: 'ExternalOrg', tenantId: 'ext-org', scope: ['SERVICES_READ'], rateLimitRpm: 2 }
      },
      resIssue
    );
    expect(resIssue.statusCode).toBe(201);
    const apiKey = resIssue.body.credential.apiKey;

    // Production target or key blocked -> 403
    const resProd = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/civic-tech-integration-sandbox/execute',
        headers: { 'x-sandbox-key': 'PROD_LIVE_KEY' },
        body: { endpoint: '/api/v1/sandbox/services' }
      },
      resProd
    );
    expect(resProd.statusCode).toBe(403);

    // PII rejected -> 400
    const resPii = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/civic-tech-integration-sandbox/execute',
        headers: { 'x-sandbox-key': apiKey },
        body: { endpoint: '/api/v1/sandbox/services', params: { phone: '9999999999' } }
      },
      resPii
    );
    expect(resPii.statusCode).toBe(400);

    // Valid execution -> 200
    const resExec = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/civic-tech-integration-sandbox/execute',
        headers: { 'x-sandbox-key': apiKey },
        body: { endpoint: '/api/v1/sandbox/services' }
      },
      resExec
    );
    expect(resExec.statusCode).toBe(200);
    expect(resExec.body.data.isSyntheticFixture).toBe(true);

    // Revoke token -> 200, then subsequent execute -> 403
    const resRevoke = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/civic-tech-integration-sandbox/credentials/revoke',
        headers: { 'x-user-id': 'maint-1', 'x-user-role': 'sandbox_maintainer' },
        body: { apiKey, reason: 'Test complete' }
      },
      resRevoke
    );
    expect(resRevoke.statusCode).toBe(200);
    expect(resRevoke.body.revoked).toBe(true);

    const resAfterRevoke = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/civic-tech-integration-sandbox/execute',
        headers: { 'x-sandbox-key': apiKey },
        body: { endpoint: '/api/v1/sandbox/services' }
      },
      resAfterRevoke
    );
    expect(resAfterRevoke.statusCode).toBe(403);
  });
});

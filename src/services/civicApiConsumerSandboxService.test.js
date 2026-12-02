import { describe, it, expect, beforeEach } from 'vitest';
import {
  CivicApiConsumerSandboxService,
  authorizeSandboxOperator,
  containsProhibitedRealCitizenData,
  isProductionCredentialOrTarget
} from './civicApiConsumerSandboxService.js';

describe('CivicApiConsumerSandboxService (#1453 & #1916)', () => {
  let sandbox;

  beforeEach(() => {
    sandbox = new CivicApiConsumerSandboxService();
  });

  it('issues scoped test credentials with strict rate limits and synthetic responses', () => {
    const cred = sandbox.issueSandboxCredentials('PartnerNGO_Portal');
    expect(cred.apiKey).toMatch(/^SBX_KEY_[0-9a-f]{32}$/);
    expect(cred.isSandbox).toBe(true);

    const val = sandbox.validateSandboxRequest(cred.apiKey, '/api/v1/sandbox/services');
    expect(val.allowed).toBe(true);
    expect(val.consumer).toBe('PartnerNGO_Portal');

    const fixture = sandbox.getDeterministicSyntheticResponse('/api/v1/sandbox/services');
    expect(fixture.isSyntheticFixture).toBe(true);
    expect(fixture.data.length).toBe(2);
    expect(fixture.data[0].serviceId).toBe('SYN-SRV-01');
  });

  it('rejects invalid or unauthorized API key requests', () => {
    const val = sandbox.validateSandboxRequest('SBX_KEY_FAKE_NOT_FOUND', '/api/v1/sandbox/services');
    expect(val.allowed).toBe(false);
    expect(val.errorStatus).toBe(401);
  });

  it('prevents production access, enforces scopes, and blocks real citizen PII (#1916)', () => {
    expect(isProductionCredentialOrTarget({ apiKey: 'PROD_SECRET_123' })).toBe(true);
    expect(isProductionCredentialOrTarget({ environment: 'production' })).toBe(true);
    expect(isProductionCredentialOrTarget({ endpoint: '/api/v1/citizens/profile' })).toBe(true);
    expect(containsProhibitedRealCitizenData({ params: { aadhaar: '123456789012' } })).toBe(true);

    const cred = sandbox.issueSandboxCredentials('CivicLab', ['SERVICES_READ'], {
      tenantId: 'civic-lab',
      rateLimitRpm: 2
    });

    const deniedScope = sandbox.executeSandboxRequest({
      apiKey: cred.apiKey,
      endpoint: '/api/v1/sandbox/webhooks/test'
    });
    expect(deniedScope.ok).toBe(false);
    expect(deniedScope.errorStatus).toBe(403);

    const piiBlocked = sandbox.executeSandboxRequest({
      apiKey: cred.apiKey,
      endpoint: '/api/v1/sandbox/services',
      params: { aadhaar: '000011112222' }
    });
    expect(piiBlocked.ok).toBe(false);
    expect(piiBlocked.errorStatus).toBe(400);
  });

  it('supports credential revocation, abuse rate limiting, and isolated tenant reset (#1916)', () => {
    const teamA = sandbox.issueSandboxCredentials('TeamA', ['SERVICES_READ'], {
      tenantId: 'team-a',
      rateLimitRpm: 2
    });
    const teamB = sandbox.issueSandboxCredentials('TeamB', ['SERVICES_READ'], {
      tenantId: 'team-b',
      rateLimitRpm: 2
    });

    expect(sandbox.executeSandboxRequest({ apiKey: teamA.apiKey, endpoint: '/api/v1/sandbox/services' }).ok).toBe(true);
    expect(sandbox.executeSandboxRequest({ apiKey: teamA.apiKey, endpoint: '/api/v1/sandbox/services' }).ok).toBe(true);

    const throttled = sandbox.executeSandboxRequest({ apiKey: teamA.apiKey, endpoint: '/api/v1/sandbox/services' });
    expect(throttled.ok).toBe(false);
    expect(throttled.errorStatus).toBe(429);

    // Team B remains isolated from Team A rate exhaustion
    expect(sandbox.executeSandboxRequest({ apiKey: teamB.apiKey, endpoint: '/api/v1/sandbox/services' }).ok).toBe(true);

    // Resetting Team A restores Team A quota without touching Team B
    const resetRes = sandbox.resetSandboxState({
      tenantId: 'team-a',
      actor: { id: 'maint-1', role: 'sandbox_maintainer' }
    });
    expect(resetRes.reset).toBe(true);
    expect(sandbox.executeSandboxRequest({ apiKey: teamA.apiKey, endpoint: '/api/v1/sandbox/services' }).ok).toBe(true);

    // Revoking Team A blocks further requests immediately
    const revokeRes = sandbox.revokeSandboxCredentials(teamA.apiKey, {
      actor: { id: 'maint-1', role: 'sandbox_maintainer' },
      reason: 'Key rotated'
    });
    expect(revokeRes.revoked).toBe(true);

    const afterRevoke = sandbox.executeSandboxRequest({ apiKey: teamA.apiKey, endpoint: '/api/v1/sandbox/services' });
    expect(afterRevoke.ok).toBe(false);
    expect(afterRevoke.errorStatus).toBe(403);

    expect(authorizeSandboxOperator({ id: 'u1', role: 'guest' }, 'revoke').allowed).toBe(false);
  });
});

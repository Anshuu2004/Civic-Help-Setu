import crypto from 'node:crypto';

export const SANDBOX_SCOPES = Object.freeze([
  'SERVICES_READ',
  'ELIGIBILITY_SIMULATE',
  'FIXTURES_READ',
  'WEBHOOK_TEST'
]);

export const ENDPOINT_REQUIRED_SCOPE = Object.freeze({
  '/api/v1/sandbox/services': 'SERVICES_READ',
  '/api/v1/sandbox/eligibility/evaluate': 'ELIGIBILITY_SIMULATE',
  '/api/v1/sandbox/fixtures': 'FIXTURES_READ',
  '/api/v1/sandbox/webhooks/test': 'WEBHOOK_TEST'
});

export const PROHIBITED_PII_FIELDS = Object.freeze([
  'aadhaar',
  'pan',
  'phone',
  'email',
  'citizenId',
  'realCitizenRecord',
  'bankAccount',
  'password',
  'otp'
]);

export const SYNTHETIC_FIXTURE_CATALOG = Object.freeze([
  {
    fixtureId: 'SYN-FIX-SERVICES-01',
    endpoint: '/api/v1/sandbox/services',
    title: 'Synthetic Civic Service Directory',
    jurisdiction: 'TEST_STATE',
    isSyntheticFixture: true,
    sourceBasis: 'Synthetic contract modeled on public state service charter schemas',
    uncertaintyNote: 'Synthetic test values only; statutory days and fees do not represent live district schedules.',
    requiresHumanReview: false,
    lastVerifiedAt: '2026-11-01T00:00:00.000Z'
  },
  {
    fixtureId: 'SYN-FIX-ELIGIBILITY-01',
    endpoint: '/api/v1/sandbox/eligibility/evaluate',
    title: 'Synthetic Eligibility Evaluation Fixture',
    jurisdiction: 'TEST_STATE',
    isSyntheticFixture: true,
    sourceBasis: 'Synthetic threshold fixture (annualIncome <= 100000)',
    uncertaintyNote: 'Rule thresholds are synthetic placeholders; official eligibility requires department verification.',
    requiresHumanReview: true,
    lastVerifiedAt: '2026-11-01T00:00:00.000Z'
  },
  {
    fixtureId: 'SYN-FIX-WEBHOOK-01',
    endpoint: '/api/v1/sandbox/webhooks/test',
    title: 'Synthetic Webhook Delivery Receipt',
    jurisdiction: 'TEST_STATE',
    isSyntheticFixture: true,
    sourceBasis: 'Synthetic webhook payload contract',
    uncertaintyNote: 'No external network call is dispatched in sandbox isolation mode.',
    requiresHumanReview: false,
    lastVerifiedAt: '2026-11-01T00:00:00.000Z'
  }
]);

const PRODUCTION_PREFIXES = ['PROD_', 'LIVE_', 'sk_live_', 'pk_live_'];
const OPERATOR_ROLES = new Set(['sandbox_maintainer', 'integration_admin', 'admin']);

export function isProductionCredentialOrTarget({ apiKey = '', endpoint = '', environment = 'sandbox' } = {}) {
  const normalizedEnv = String(environment || 'sandbox').trim().toLowerCase();
  if (normalizedEnv && normalizedEnv !== 'sandbox') {
    return true;
  }
  const keyStr = String(apiKey || '');
  if (PRODUCTION_PREFIXES.some((prefix) => keyStr.startsWith(prefix))) {
    return true;
  }
  const epStr = String(endpoint || '').trim().toLowerCase();
  if (epStr && !epStr.startsWith('/api/v1/sandbox/')) {
    return true;
  }
  return false;
}

export function containsProhibitedRealCitizenData(payload) {
  if (!payload || typeof payload !== 'object') return false;
  if (Array.isArray(payload)) {
    return payload.some((item) => containsProhibitedRealCitizenData(item));
  }
  for (const [key, value] of Object.entries(payload)) {
    if (PROHIBITED_PII_FIELDS.includes(key)) {
      return true;
    }
    if (value && typeof value === 'object' && containsProhibitedRealCitizenData(value)) {
      return true;
    }
  }
  return false;
}

export function authorizeSandboxOperator(actor, action) {
  const role = String(actor?.role || 'guest').trim().toLowerCase();
  if (action === 'read_catalog' || action === 'execute_sandbox') {
    return { allowed: true, role };
  }
  if (!actor || !actor.id || !OPERATOR_ROLES.has(role)) {
    return {
      allowed: false,
      errorStatus: 403,
      message: `Least-privilege denial: role "${role}" is not authorized for "${action}".`
    };
  }
  return { allowed: true, role };
}

export class CivicApiConsumerSandboxService {
  constructor() {
    this.sandboxCredentials = new Map();
    this.rateLimitTracker = new Map();
    this.tenantFixtures = new Map();
    this.auditLog = [];
  }

  _recordAudit(entry) {
    this.auditLog.push({
      id: `SBX-AUD-${this.auditLog.length + 1}`,
      timestamp: new Date().toISOString(),
      ...entry
    });
    if (this.auditLog.length > 500) {
      this.auditLog.shift();
    }
  }

  issueSandboxCredentials(consumerName, scope = ['SERVICES_READ', 'ELIGIBILITY_SIMULATE'], options = {}) {
    if (!consumerName || typeof consumerName !== 'string' || !consumerName.trim()) {
      throw new Error('consumerName is required.');
    }

    const normalizedScopes = Array.isArray(scope) ? scope : [scope];
    const invalidScopes = normalizedScopes.filter((s) => !SANDBOX_SCOPES.includes(s));
    if (normalizedScopes.length === 0 || invalidScopes.length > 0) {
      throw new Error(`Invalid sandbox scope(s): ${invalidScopes.join(', ') || 'empty'}`);
    }

    const rateLimitRpm = Number.isInteger(options.rateLimitRpm) && options.rateLimitRpm > 0
      ? Math.min(options.rateLimitRpm, 120)
      : 60;
    const ttlMs = Number.isFinite(options.ttlMs) && options.ttlMs > 0
      ? options.ttlMs
      : (30 * 24 * 60 * 60 * 1000);

    const apiKey = `SBX_KEY_${crypto.randomBytes(16).toString('hex')}`;
    const tokenId = `tok_${crypto.randomBytes(8).toString('hex')}`;
    const tenantId = String(options.tenantId || consumerName.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-'));
    const expiresAt = Date.now() + ttlMs;

    const cred = {
      tokenId,
      apiKey,
      consumerName: consumerName.trim(),
      tenantId,
      scope: [...normalizedScopes],
      rateLimitRpm,
      isSandbox: true,
      productionAccessBlocked: true,
      revoked: false,
      revokedAt: null,
      revokedReason: null,
      expiresAt
    };

    this.sandboxCredentials.set(apiKey, cred);
    this._recordAudit({
      action: 'ISSUE_CREDENTIAL',
      tenantId,
      tokenId,
      consumerName: cred.consumerName,
      scope: cred.scope
    });
    return cred;
  }

  revokeSandboxCredentials(apiKey, { actor = null, reason = 'Manual revocation' } = {}) {
    if (actor) {
      const auth = authorizeSandboxOperator(actor, 'revoke');
      if (!auth.allowed) {
        return { revoked: false, errorStatus: auth.errorStatus, message: auth.message };
      }
    }

    const cred = this.sandboxCredentials.get(apiKey);
    if (!cred) {
      return { revoked: false, errorStatus: 404, message: 'Sandbox credential not found.' };
    }

    cred.revoked = true;
    cred.revokedAt = new Date().toISOString();
    cred.revokedReason = String(reason || 'Manual revocation').slice(0, 200);

    this._recordAudit({
      action: 'REVOKE_CREDENTIAL',
      tenantId: cred.tenantId,
      tokenId: cred.tokenId,
      reason: cred.revokedReason,
      actorId: actor?.id || 'system'
    });

    return {
      revoked: true,
      tokenId: cred.tokenId,
      tenantId: cred.tenantId,
      revokedAt: cred.revokedAt
    };
  }

  listSandboxCredentials({ tenantId = null, includeRevoked = true } = {}) {
    const results = [];
    for (const cred of this.sandboxCredentials.values()) {
      if (tenantId && cred.tenantId !== tenantId) continue;
      if (!includeRevoked && cred.revoked) continue;
      results.push({
        tokenId: cred.tokenId,
        maskedKey: `${cred.apiKey.slice(0, 12)}...${cred.apiKey.slice(-4)}`,
        consumerName: cred.consumerName,
        tenantId: cred.tenantId,
        scope: [...cred.scope],
        rateLimitRpm: cred.rateLimitRpm,
        isSandbox: true,
        revoked: cred.revoked,
        revokedAt: cred.revokedAt,
        expiresAt: cred.expiresAt
      });
    }
    return results;
  }

  validateSandboxRequest(apiKey, endpoint, options = {}) {
    if (isProductionCredentialOrTarget({ apiKey, endpoint, environment: options.environment || 'sandbox' })) {
      return {
        allowed: false,
        errorStatus: 403,
        message: 'Production credentials and non-sandbox targets are strictly blocked in the integration sandbox.'
      };
    }

    const cred = this.sandboxCredentials.get(apiKey);
    if (!cred) {
      return { allowed: false, errorStatus: 401, message: 'Invalid or missing sandbox API key.' };
    }

    if (cred.revoked) {
      return { allowed: false, errorStatus: 403, message: 'Sandbox API key has been revoked.' };
    }

    if (Date.now() > cred.expiresAt) {
      return { allowed: false, errorStatus: 403, message: 'Sandbox API key has expired.' };
    }

    if (endpoint && ENDPOINT_REQUIRED_SCOPE[endpoint]) {
      const requiredScope = ENDPOINT_REQUIRED_SCOPE[endpoint];
      if (!cred.scope.includes(requiredScope)) {
        return {
          allowed: false,
          errorStatus: 403,
          message: `Insufficient sandbox scope: requires ${requiredScope}.`
        };
      }
    }

    // Rate limit check
    const currentMin = Math.floor(Date.now() / 60000);
    const rlKey = `${apiKey}:${currentMin}`;
    const count = (this.rateLimitTracker.get(rlKey) || 0) + 1;
    this.rateLimitTracker.set(rlKey, count);

    if (count > cred.rateLimitRpm) {
      return {
        allowed: false,
        errorStatus: 429,
        message: `Sandbox rate limit exceeded (${cred.rateLimitRpm} requests per minute).`
      };
    }

    return {
      allowed: true,
      consumer: cred.consumerName,
      tenantId: cred.tenantId,
      tokenId: cred.tokenId,
      scope: cred.scope,
      remainingQuota: Math.max(0, cred.rateLimitRpm - count)
    };
  }

  executeSandboxRequest({ apiKey, endpoint, params = {}, environment = 'sandbox' } = {}) {
    if (containsProhibitedRealCitizenData(params)) {
      return {
        ok: false,
        errorStatus: 400,
        message: 'Prohibited real-citizen PII fields are not permitted in sandbox requests. Use synthetic fixtures only.'
      };
    }

    const validation = this.validateSandboxRequest(apiKey, endpoint, { environment });
    if (!validation.allowed) {
      return {
        ok: false,
        errorStatus: validation.errorStatus,
        message: validation.message
      };
    }

    const response = this.getDeterministicSyntheticResponse(endpoint, params, validation.tenantId);
    this._recordAudit({
      action: 'SANDBOX_REQUEST',
      tenantId: validation.tenantId,
      tokenId: validation.tokenId,
      endpoint
    });

    return {
      ok: true,
      status: 200,
      tenantId: validation.tenantId,
      remainingQuota: validation.remainingQuota,
      data: response
    };
  }

  resetSandboxState({ tenantId, actor = null } = {}) {
    if (actor) {
      const auth = authorizeSandboxOperator(actor, 'reset');
      if (!auth.allowed) {
        return { reset: false, errorStatus: auth.errorStatus, message: auth.message };
      }
    }
    if (!tenantId) {
      return { reset: false, errorStatus: 400, message: 'tenantId is required for isolated sandbox reset.' };
    }

    let clearedRateKeys = 0;
    for (const [apiKey, cred] of this.sandboxCredentials.entries()) {
      if (cred.tenantId === tenantId) {
        for (const rlKey of this.rateLimitTracker.keys()) {
          if (rlKey.startsWith(`${apiKey}:`)) {
            this.rateLimitTracker.delete(rlKey);
            clearedRateKeys += 1;
          }
        }
      }
    }

    const hadCustomFixtures = this.tenantFixtures.delete(tenantId);
    this._recordAudit({
      action: 'RESET_TENANT_SANDBOX',
      tenantId,
      clearedRateKeys,
      hadCustomFixtures,
      actorId: actor?.id || 'system'
    });

    return {
      reset: true,
      tenantId,
      clearedRateKeys,
      hadCustomFixtures,
      isolatedToTenant: true
    };
  }

  getSandboxAuditLog({ tenantId = null, limit = 50 } = {}) {
    const filtered = tenantId
      ? this.auditLog.filter((entry) => entry.tenantId === tenantId)
      : this.auditLog;
    return filtered.slice(-Math.max(1, Math.min(limit, 200))).reverse();
  }

  getDeterministicSyntheticResponse(endpoint, params = {}, tenantId = null) {
    if (endpoint === '/api/v1/sandbox/services') {
      return {
        isSyntheticFixture: true,
        sandboxTenant: tenantId || 'default',
        uncertaintyNote: 'Synthetic test fixture; not a live government service registry.',
        total: 2,
        data: [
          {
            serviceId: 'SYN-SRV-01',
            title: 'Synthetic Ration Card Issuance',
            jurisdiction: 'TEST_STATE',
            statutoryDays: 15,
            feeInr: 25
          },
          {
            serviceId: 'SYN-SRV-02',
            title: 'Synthetic Income Certificate Verification',
            jurisdiction: 'TEST_STATE',
            statutoryDays: 7,
            feeInr: 50
          }
        ]
      };
    }

    if (endpoint === '/api/v1/sandbox/eligibility/evaluate') {
      const isEligible = (params.annualIncome || 50000) <= 100000;
      return {
        isSyntheticFixture: true,
        sandboxTenant: tenantId || 'default',
        serviceId: params.serviceId || 'SYN-SRV-01',
        isEligible,
        requiresHumanReview: true,
        uncertaintyNote: 'Synthetic eligibility rule evaluation; official determination requires human/department review.',
        evaluationTimestamp: new Date().toISOString()
      };
    }

    if (endpoint === '/api/v1/sandbox/fixtures') {
      return {
        isSyntheticFixture: true,
        sandboxTenant: tenantId || 'default',
        fixtures: SYNTHETIC_FIXTURE_CATALOG
      };
    }

    if (endpoint === '/api/v1/sandbox/webhooks/test') {
      return {
        isSyntheticFixture: true,
        sandboxTenant: tenantId || 'default',
        delivered: true,
        networkIsolated: true,
        eventType: String(params.eventType || 'application.status.updated'),
        receiptId: 'SYN-WH-001'
      };
    }

    return { isSyntheticFixture: true, error: 'Endpoint contract not defined in sandbox registry.' };
  }
}

export const civicTechIntegrationSandboxService = new CivicApiConsumerSandboxService();

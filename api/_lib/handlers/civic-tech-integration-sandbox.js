/**
 * api/_lib/handlers/civic-tech-integration-sandbox.js
 *
 * Civic-Tech Integration Sandbox API (#1916).
 *
 * Enforces:
 *   - Production isolation (rejects non-sandbox environments, PROD_/LIVE_ keys, and non-sandbox targets)
 *   - Data minimization (rejects real-citizen PII fields in sandbox payloads)
 *   - Scoped test tokens, expiration, revocation, and per-token rate limiting
 *   - Least-privilege operator authorization for token issuance, revocation, reset, and audit log
 *   - Per-IP abuse rate limiting (429)
 */

import { createRateLimiter } from '../abuseGuard.js';
import {
  CivicApiConsumerSandboxService,
  SYNTHETIC_FIXTURE_CATALOG,
  SANDBOX_SCOPES,
  authorizeSandboxOperator,
  containsProhibitedRealCitizenData,
  isProductionCredentialOrTarget
} from '../../../src/services/civicApiConsumerSandboxService.js';

const limiter = createRateLimiter({ limit: 60, windowMs: 60_000 });
let sandboxService = new CivicApiConsumerSandboxService();

export function resetIntegrationSandboxForTesting() {
  sandboxService = new CivicApiConsumerSandboxService();
}

function getActor(req) {
  const id = req.user?.id || req.headers?.['x-user-id'] || null;
  const role = req.user?.role || req.headers?.['x-user-role'] || 'guest';
  return {
    id: id ? String(id).trim() : null,
    role: String(role).trim()
  };
}

export default async function handler(req, res) {
  res.setHeader?.('Cache-Control', 'no-store');

  const clientIp = req.headers?.['x-forwarded-for'] || 'local';
  const rate = limiter.take(clientIp);
  if (!rate.allowed) {
    return res.status(429).json({
      error: 'rate_limit_exceeded',
      message: 'Too many requests to integration sandbox.'
    });
  }

  const url = String(req.url || '/');
  const path = url.split('?')[0];
  const body = req.body || {};
  const query = req.query || {};
  const actor = getActor(req);

  if (isProductionCredentialOrTarget({
    apiKey: req.headers?.['x-sandbox-key'] || body.apiKey || '',
    endpoint: body.endpoint || '',
    environment: body.environment || query.environment || 'sandbox'
  })) {
    return res.status(403).json({
      error: 'production_blocked',
      message: 'Production credentials and non-sandbox targets are strictly blocked in the integration sandbox.'
    });
  }

  if (containsProhibitedRealCitizenData(body)) {
    return res.status(400).json({
      error: 'pii_rejected',
      message: 'Real citizen PII fields are forbidden in sandbox payloads. Use synthetic fixtures only.'
    });
  }

  if (req.method === 'GET' && path.endsWith('/fixtures')) {
    return res.status(200).json({
      isSyntheticFixture: true,
      supportedScopes: SANDBOX_SCOPES,
      fixtures: SYNTHETIC_FIXTURE_CATALOG
    });
  }

  if (req.method === 'POST' && path.endsWith('/execute')) {
    const apiKey = req.headers?.['x-sandbox-key'] || body.apiKey;
    const result = sandboxService.executeSandboxRequest({
      apiKey,
      endpoint: body.endpoint,
      params: body.params || {},
      environment: body.environment || 'sandbox'
    });
    return res.status(result.ok ? 200 : result.errorStatus || 400).json(result);
  }

  if (!actor.id) {
    return res.status(401).json({
      error: 'unauthorized',
      message: 'Authentication required for sandbox administration.'
    });
  }

  if (req.method === 'POST' && path.endsWith('/credentials')) {
    const auth = authorizeSandboxOperator(actor, 'issue');
    if (!auth.allowed) {
      return res.status(403).json({ error: 'forbidden', message: auth.message });
    }
    try {
      const cred = sandboxService.issueSandboxCredentials(
        body.consumerName,
        body.scope,
        {
          tenantId: body.tenantId,
          rateLimitRpm: body.rateLimitRpm,
          ttlMs: body.ttlMs
        }
      );
      return res.status(201).json({ ok: true, credential: cred });
    } catch (err) {
      return res.status(400).json({ error: 'validation_error', message: err.message });
    }
  }

  if (req.method === 'POST' && path.endsWith('/credentials/revoke')) {
    const auth = authorizeSandboxOperator(actor, 'revoke');
    if (!auth.allowed) {
      return res.status(403).json({ error: 'forbidden', message: auth.message });
    }
    const result = sandboxService.revokeSandboxCredentials(body.apiKey, {
      actor,
      reason: body.reason
    });
    return res.status(result.revoked ? 200 : result.errorStatus || 400).json(result);
  }

  if (req.method === 'GET' && path.endsWith('/credentials')) {
    const auth = authorizeSandboxOperator(actor, 'list');
    if (!auth.allowed) {
      return res.status(403).json({ error: 'forbidden', message: auth.message });
    }
    const credentials = sandboxService.listSandboxCredentials({
      tenantId: query.tenantId || null,
      includeRevoked: query.includeRevoked !== 'false'
    });
    return res.status(200).json({ credentials });
  }

  if (req.method === 'POST' && path.endsWith('/reset')) {
    const auth = authorizeSandboxOperator(actor, 'reset');
    if (!auth.allowed) {
      return res.status(403).json({ error: 'forbidden', message: auth.message });
    }
    const result = sandboxService.resetSandboxState({
      tenantId: body.tenantId,
      actor
    });
    return res.status(result.reset ? 200 : result.errorStatus || 400).json(result);
  }

  if (req.method === 'GET' && path.endsWith('/audit-log')) {
    const auth = authorizeSandboxOperator(actor, 'audit');
    if (!auth.allowed) {
      return res.status(403).json({ error: 'forbidden', message: auth.message });
    }
    const entries = sandboxService.getSandboxAuditLog({
      tenantId: query.tenantId || null,
      limit: Number(query.limit) || 50
    });
    return res.status(200).json({ entries });
  }

  return res.status(404).json({
    error: 'not_found',
    message: 'Unknown civic-tech integration sandbox endpoint.'
  });
}

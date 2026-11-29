/**
 * api/_lib/handlers/official-url-validator.js
 *
 * Automated Validation for Official Service URLs API (#1581).
 *
 * Enforces:
 *   - URL safety & zero-PII validation (POST /validate -> 400)
 *   - Batch catalog validation (GET /batch)
 *   - Admin/maintainer authorization on domain allowlisting & audit logs (401/403)
 *   - Rate limiting (429)
 */

import { createRateLimiter } from '../abuseGuard.js';
import {
  validateOfficialServiceUrl,
  runBatchOfficialUrlValidation,
  registerAllowedOfficialDomain,
  getUrlValidationAuditLog,
  hasForbiddenPII,
} from '../../../src/services/officialUrlValidatorService.js';
import { MOCK_SERVICES } from '../../../src/data/services.js';

const limiter = createRateLimiter({ limit: 40, windowMs: 60_000 });

const memoryMap = new Map();
const serverStorage = {
  getItem: (k) => (memoryMap.has(k) ? memoryMap.get(k) : null),
  setItem: (k, v) => memoryMap.set(k, String(v)),
  removeItem: (k) => memoryMap.delete(k),
};

function getActor(req) {
  const id = req.user?.id || req.headers?.['x-user-id'] || null;
  const role = req.user?.role || req.headers?.['x-user-role'] || 'citizen';
  return { actorId: id ? String(id).trim() : null, role: String(role).trim() };
}

export default async function handler(req, res) {
  const clientIp = req.headers?.['x-forwarded-for'] || 'local';
  const rate = limiter.take(clientIp);
  if (!rate.allowed) {
    return res.status(429).json({ error: 'rate_limit_exceeded', message: 'Too many requests.' });
  }

  const { actorId, role } = getActor(req);
  const url = String(req.url || '/');
  const path = url.split('?')[0];
  const body = req.body || {};

  if (hasForbiddenPII(body)) {
    return res.status(400).json({ error: 'pii_rejected', message: 'Sensitive PII is forbidden.' });
  }

  if (req.method === 'GET' && path.endsWith('/audit-log')) {
    const result = getUrlValidationAuditLog({ actorId, role, storage: serverStorage });
    return res.status(result.ok ? 200 : result.code || 400).json(result);
  }

  if (req.method === 'GET') {
    return res.status(200).json(runBatchOfficialUrlValidation({ records: MOCK_SERVICES, storage: serverStorage }));
  }

  if (req.method === 'POST' && path.endsWith('/validate')) {
    if (!body.url) {
      return res.status(400).json({ error: 'missing_url', message: 'url is required.' });
    }
    const result = validateOfficialServiceUrl(body.url);
    return res.status(200).json({ ok: true, ...result });
  }

  if (!actorId) {
    return res.status(401).json({ error: 'unauthorized', message: 'Authentication required.' });
  }

  if (req.method === 'POST' && path.endsWith('/domains')) {
    const result = registerAllowedOfficialDomain({ ...body, actorId, role, storage: serverStorage });
    return res.status(result.ok ? 200 : result.code || 400).json(result);
  }

  return res.status(405).json({ error: 'method_not_allowed' });
}

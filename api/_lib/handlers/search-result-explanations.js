/**
 * api/_lib/handlers/search-result-explanations.js
 *
 * Service Directory Search Result Explanations API (#1589).
 *
 * Enforces:
 *   - Input validation & zero-PII guard (400)
 *   - Admin/maintainer authorization on policy updates & audit logs (401/403)
 *   - Rate limiting (429)
 */

import { createRateLimiter } from '../abuseGuard.js';
import {
  searchWithExplanations,
  updateExplanationDisplayPolicy,
  getExplanationAuditLog,
  hasForbiddenPII,
} from '../../../src/services/searchResultExplanationService.js';
import { MOCK_SERVICES } from '../../../src/data/services.js';

const limiter = createRateLimiter({ limit: 60, windowMs: 60_000 });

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

  if (req.method === 'POST' && path.endsWith('/search')) {
    const result = searchWithExplanations({
      ...body,
      servicesOverride: MOCK_SERVICES,
      storage: serverStorage,
    });
    return res.status(result.ok ? 200 : result.code || 400).json(result);
  }

  if (!actorId) {
    return res.status(401).json({ error: 'unauthorized', message: 'Authentication required.' });
  }

  if (req.method === 'POST' && path.endsWith('/policy')) {
    const result = updateExplanationDisplayPolicy({ ...body, actorId, role, storage: serverStorage });
    return res.status(result.ok ? 200 : result.code || 400).json(result);
  }

  if (req.method === 'GET' && path.endsWith('/audit-log')) {
    const result = getExplanationAuditLog({ actorId, role, storage: serverStorage });
    return res.status(result.ok ? 200 : result.code || 400).json(result);
  }

  return res.status(405).json({ error: 'method_not_allowed' });
}

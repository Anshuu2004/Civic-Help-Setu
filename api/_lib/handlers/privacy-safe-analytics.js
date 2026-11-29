/**
 * api/_lib/handlers/privacy-safe-analytics.js
 *
 * Privacy-Safe Analytics for Feature Usage API (#1587).
 *
 * Enforces:
 *   - Strict allowlist & zero-PII validation on event ingestion (POST /event -> 400)
 *   - Admin/maintainer/analyst authorization on summaries (GET /summary -> 401/403)
 *   - Admin/maintainer authorization on config updates (POST /config -> 401/403)
 *   - Rate limiting (429)
 */

import { createRateLimiter } from '../abuseGuard.js';
import {
  recordFeatureUsageEvent,
  getFeatureUsageSummary,
  updateAnalyticsConfig,
  hasForbiddenPII,
} from '../../../src/services/privacySafeFeatureAnalyticsService.js';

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
    return res.status(400).json({ error: 'pii_rejected', message: 'PII and user identifiers are forbidden in analytics.' });
  }

  if (req.method === 'POST' && path.endsWith('/event')) {
    const result = recordFeatureUsageEvent({ ...body, storage: serverStorage });
    return res.status(result.ok ? 201 : result.code || 400).json(result);
  }

  if (!actorId) {
    return res.status(401).json({ error: 'unauthorized', message: 'Authentication required.' });
  }

  if (req.method === 'GET' && path.endsWith('/summary')) {
    const query = req.query || {};
    const enforceK = query.enforceKAnonymity !== 'false';
    const result = getFeatureUsageSummary({ actorId, role, enforceKAnonymity: enforceK, storage: serverStorage });
    return res.status(result.ok ? 200 : result.code || 400).json(result);
  }

  if (req.method === 'POST' && path.endsWith('/config')) {
    const result = updateAnalyticsConfig({ ...body, actorId, role, storage: serverStorage });
    return res.status(result.ok ? 200 : result.code || 400).json(result);
  }

  return res.status(405).json({ error: 'method_not_allowed' });
}

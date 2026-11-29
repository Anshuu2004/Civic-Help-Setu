/**
 * api/_lib/handlers/draft-retention-cleanup.js
 *
 * Data Retention Policy and Cleanup Job for Drafts API (#1595).
 *
 * Enforces:
 *   - Public/authenticated read of retention policies (GET /policies)
 *   - Authentication (401)
 *   - Admin/maintainer authorization for enforce cleanup & audit logs (403)
 *   - Owner authorization for legal-hold toggles (403)
 *   - Zero-PII validation (400)
 *   - Rate limiting (429)
 */

import { createRateLimiter } from '../abuseGuard.js';
import {
  listDraftRetentionPolicies,
  registerDraftForRetention,
  setDraftLegalHold,
  runDraftCleanupJob,
  getDraftRetentionAuditLog,
  hasForbiddenPII,
} from '../../../src/services/draftRetentionPolicyService.js';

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
    return res.status(400).json({ error: 'pii_rejected', message: 'Sensitive PII (Aadhaar, PAN, OTP, password) is forbidden.' });
  }

  if (req.method === 'GET' && path.endsWith('/policies')) {
    return res.status(200).json({ ok: true, policies: listDraftRetentionPolicies(serverStorage) });
  }

  if (!actorId) {
    return res.status(401).json({ error: 'unauthorized', message: 'Authentication required.' });
  }

  if (req.method === 'POST' && path.endsWith('/drafts')) {
    const result = registerDraftForRetention({ ...body, ownerId: actorId, storage: serverStorage });
    return res.status(result.ok ? 201 : result.code || 400).json(result);
  }

  if (req.method === 'POST' && path.endsWith('/legal-hold')) {
    const result = setDraftLegalHold({ ...body, actorId, storage: serverStorage });
    return res.status(result.ok ? 200 : result.code || 400).json(result);
  }

  if (req.method === 'POST' && path.endsWith('/cleanup')) {
    const result = runDraftCleanupJob({ ...body, actorId, role, storage: serverStorage });
    return res.status(result.ok ? 200 : result.code || 400).json(result);
  }

  if (req.method === 'GET' && path.endsWith('/audit-log')) {
    const result = getDraftRetentionAuditLog({ actorId, role, storage: serverStorage });
    return res.status(result.ok ? 200 : result.code || 400).json(result);
  }

  return res.status(405).json({ error: 'method_not_allowed' });
}

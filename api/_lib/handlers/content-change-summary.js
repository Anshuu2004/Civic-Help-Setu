/**
 * api/_lib/handlers/content-change-summary.js
 *
 * Maintainer Service Content Change Summary API (#1957).
 *
 * Enforces:
 *   - Maintainer/admin authentication & least-privilege authorization (401/403)
 *   - Public-field-only diffing (never retains personal data in change history)
 *   - Conditional actor attribution only when audit policy permits
 *   - Rate limiting per IP (60 req/min)
 */

import { createRateLimiter } from '../abuseGuard.js';
import {
  ContentChangeSummaryService,
  authorizeChangeSummaryActor
} from '../../../src/services/contentChangeSummaryService.js';

const limiter = createRateLimiter({ limit: 60, windowMs: 60_000 });
let changeSummaryStore = new ContentChangeSummaryService();

export function resetContentChangeSummaryForTesting() {
  changeSummaryStore = new ContentChangeSummaryService();
}

function getActor(req) {
  const id = req.user?.id || req.headers?.['x-user-id'] || null;
  const role = req.user?.role || req.headers?.['x-user-role'] || 'citizen';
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
      message: 'Too many requests.'
    });
  }

  const actor = getActor(req);
  if (!actor.id) {
    return res.status(401).json({
      error: 'unauthorized',
      message: 'Maintainer authentication required.'
    });
  }

  const auth = authorizeChangeSummaryActor(actor, req.method === 'POST' ? 'write' : 'read');
  if (!auth.allowed) {
    return res.status(403).json({
      error: 'forbidden',
      message: auth.message
    });
  }

  const url = String(req.url || '/');
  const path = url.split('?')[0];
  const body = req.body || {};
  const query = req.query || {};

  if (req.method === 'POST' && path.endsWith('/record')) {
    const auditPolicyPermitsActor =
      req.headers?.['x-audit-policy-permits-actor'] === 'true' ||
      body.auditPolicyPermitsActor === true;

    const result = changeSummaryStore.recordChangeSummary({
      serviceId: body.serviceId,
      previousRecord: body.previousRecord || {},
      currentRecord: body.currentRecord || {},
      actor,
      auditPolicyPermitsActor
    });
    return res.status(result.ok ? 201 : result.errorStatus || 400).json(result);
  }

  if (req.method === 'GET' && path.endsWith('/history')) {
    const result = changeSummaryStore.listChangeSummaries({
      serviceId: query.serviceId || null,
      actor
    });
    return res.status(result.ok ? 200 : result.errorStatus || 403).json(result);
  }

  return res.status(404).json({
    error: 'not_found',
    message: 'Unknown content-change-summary endpoint.'
  });
}

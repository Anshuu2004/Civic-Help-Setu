/**
 * api/_lib/handlers/privacy-safe-service-feedback.js
 *
 * Privacy-Safe Civic Service Feedback API (#1947).
 *
 * Enforces:
 *   - Capture only category, publicRecordRef, and optional non-sensitive note
 *   - Reject personal/case-specific fields and sensitive patterns (Aadhaar, PAN, phone, email)
 *   - Rate limiting per IP (30 req/min)
 *   - Maintainer/admin authorization to view queued feedback
 */

import { createRateLimiter } from '../abuseGuard.js';
import { validateServiceFeedbackPayload } from '../../../src/services/privacySafeServiceFeedbackService.js';

const limiter = createRateLimiter({ limit: 30, windowMs: 60_000 });
const feedbackQueue = [];

export function resetServiceFeedbackForTesting() {
  feedbackQueue.length = 0;
}

function getActor(req) {
  const id = req.user?.id || req.headers?.['x-user-id'] || null;
  const role = req.user?.role || req.headers?.['x-user-role'] || 'guest';
  return {
    id: id ? String(id).trim() : null,
    role: String(role).trim().toLowerCase()
  };
}

export default async function handler(req, res) {
  res.setHeader?.('Cache-Control', 'no-store');

  const clientIp = req.headers?.['x-forwarded-for'] || 'local';
  const rate = limiter.take(clientIp);
  if (!rate.allowed) {
    return res.status(429).json({
      error: 'rate_limit_exceeded',
      message: 'Too many feedback submissions. Please try again shortly.'
    });
  }

  const url = String(req.url || '/');
  const path = url.split('?')[0];

  if (req.method === 'POST' && path.endsWith('/submit')) {
    const validation = validateServiceFeedbackPayload(req.body);
    if (!validation.ok) {
      return res.status(400).json({
        ok: false,
        error: validation.errorCode,
        warnings: validation.warnings || [],
        message: validation.message
      });
    }

    const record = {
      id: `SFB-${Date.now().toString(36)}-${feedbackQueue.length + 1}`,
      category: validation.sanitizedPayload.category,
      publicRecordRef: validation.sanitizedPayload.publicRecordRef,
      note: validation.sanitizedPayload.note,
      receivedAt: new Date().toISOString(),
      reviewStatus: 'pending_maintainer_review'
    };

    feedbackQueue.push(record);
    if (feedbackQueue.length > 500) {
      feedbackQueue.shift();
    }

    return res.status(201).json({
      ok: true,
      feedback: record
    });
  }

  if (req.method === 'GET' && path.endsWith('/queue')) {
    const actor = getActor(req);
    if (!actor.id) {
      return res.status(401).json({ error: 'unauthorized', message: 'Authentication required.' });
    }
    if (!['maintainer', 'admin'].includes(actor.role)) {
      return res.status(403).json({ error: 'forbidden', message: 'Maintainer or admin role required.' });
    }
    return res.status(200).json({
      total: feedbackQueue.length,
      items: [...feedbackQueue].reverse()
    });
  }

  return res.status(404).json({
    error: 'not_found',
    message: 'Unknown privacy-safe service feedback endpoint.'
  });
}

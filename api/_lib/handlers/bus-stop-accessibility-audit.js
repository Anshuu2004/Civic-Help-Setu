/* global process */
/**
 * api/_lib/handlers/bus-stop-accessibility-audit.js
 *
 * Server-side API handler for Public Bus Stop Accessibility and Amenity Audit (#1409).
 *
 * Routes (under /api/bus-stop-accessibility-audit):
 *   GET  /api/bus-stop-accessibility-audit           -> list/filter bus stops with provenance & caveats
 *   GET  /api/bus-stop-accessibility-audit/audit-log -> moderator/admin audit log
 *   POST /api/bus-stop-accessibility-audit/report    -> submit moderated community audit + photo privacy check
 *   POST /api/bus-stop-accessibility-audit/moderate  -> operator/auditor resolution (auth + role + jurisdiction)
 */

import { createRateLimiter, clientKey } from '../abuseGuard.js';
import {
  BusStopAccessibilityAuditStore,
  authorizeBusStopModerator
} from '../../../src/services/transitAccessibilityService.js';

const rateLimiter = createRateLimiter({ limit: 40, windowMs: 60 * 1000 });
const auditStore = new BusStopAccessibilityAuditStore({ seed: true });

async function resolveActor(req) {
  if (req?.auth && req.auth.userId) {
    return req.auth;
  }
  try {
    if (!process.env.CLERK_SECRET_KEY) return null;
    const { createClerkClient } = await import('@clerk/clerk-sdk-node');
    const clerkClient = createClerkClient({ secretKey: process.env.CLERK_SECRET_KEY });
    const authHeader = req.headers?.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
    if (!token) return null;
    const { sub: userId, role, publicMetadata } = await clerkClient.verifyToken(token);
    return {
      userId,
      role: role || publicMetadata?.role || 'citizen',
      jurisdiction: publicMetadata?.jurisdiction || ''
    };
  } catch {
    return null;
  }
}

function getSubRoute(req) {
  const rawUrl = String(req.url || '/');
  const pathname = rawUrl.split('?')[0];
  const idx = pathname.indexOf('/bus-stop-accessibility-audit');
  if (idx === -1) return '/';
  const sub = pathname.slice(idx + '/bus-stop-accessibility-audit'.length);
  return sub || '/';
}

export default async function handler(req, res) {
  const key = clientKey(req);
  const rate = rateLimiter.take(key);
  if (!rate.allowed) {
    return res.status(429).json({
      error: 'rate_limit_exceeded',
      retryAfterSeconds: rate.retryAfterSeconds,
      message: 'Too many requests. Please retry shortly.'
    });
  }

  const method = String(req.method || 'GET').toUpperCase();
  const subRoute = getSubRoute(req);

  if (method === 'GET' && subRoute === '/') {
    const query = req.query || {};
    const stops = auditStore.listStops({
      query: query.query || '',
      wheelchairAccessibleOnly: query.wheelchairAccessibleOnly === 'true',
      strollerFriendlyOnly: query.strollerFriendlyOnly === 'true',
      verificationStatus: query.verificationStatus || 'all'
    });
    return res.status(200).json({
      stops,
      photoPrivacyPolicy: 'EXIF stripped and faces/license plates redacted before publication.'
    });
  }

  if (method === 'GET' && subRoute === '/audit-log') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const auth = authorizeBusStopModerator(actor);
    if (!auth.allowed) return res.status(403).json({ error: auth.reason });
    return res.status(200).json({ auditLog: auditStore.getAuditLog() });
  }

  if (method === 'POST' && subRoute === '/report') {
    const body = req.body || {};
    const result = auditStore.submitModeratedAuditReport({
      stopId: body.stopId,
      observedDiscrepancy: body.observedDiscrepancy,
      featureCode: body.featureCode || 'GENERAL',
      suggestedStatus: body.suggestedStatus || 'DAMAGED_OR_MISSING',
      photoMeta: body.photoMeta || null
    });
    if (!result.success) {
      return res.status(400).json({
        error: result.error || 'invalid_report',
        message: result.message || result.error
      });
    }
    return res.status(201).json(result);
  }

  if (method === 'POST' && subRoute === '/moderate') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const body = req.body || {};
    const result = auditStore.moderateAuditReport({
      reportId: body.reportId,
      action: body.action,
      operatorNotes: body.operatorNotes || '',
      actor
    });
    if (!result.success) {
      return res.status(result.statusCode || 400).json({ error: result.error });
    }
    return res.status(200).json(result);
  }

  return res.status(405).json({ error: 'method_not_allowed' });
}

export function resetBusStopAuditForTesting() {
  const fresh = new BusStopAccessibilityAuditStore({ seed: true });
  auditStore.stops = fresh.stops;
  auditStore.reports = [];
  auditStore.auditLog = [];
}

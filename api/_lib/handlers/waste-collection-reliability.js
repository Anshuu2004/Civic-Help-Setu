/* global process */
/**
 * api/_lib/handlers/waste-collection-reliability.js
 *
 * Server-side API handler for Household Waste Collection Missed-Pickup Reliability Tracker (#1408).
 *
 * Routes (under /api/waste-collection-reliability):
 *   GET  /api/waste-collection-reliability           -> list schedules, missed clusters & reliability metrics
 *   GET  /api/waste-collection-reliability/audit-log -> sanitation operator/admin audit log
 *   POST /api/waste-collection-reliability/schedule  -> publish verified schedule version (auth + role + jurisdiction)
 *   POST /api/waste-collection-reliability/report    -> report missed household pickup (clustered by ward/route/date/stream)
 *   POST /api/waste-collection-reliability/respond   -> authority response & resolution (auth + role + jurisdiction)
 */

import { createRateLimiter, clientKey } from '../abuseGuard.js';
import {
  WasteCollectionReliabilityService,
  authorizeSanitationActor,
  hasForbiddenWastePII
} from '../../../src/services/wasteCollectionReliabilityService.js';

const rateLimiter = createRateLimiter({ limit: 40, windowMs: 60 * 1000 });
const trackerService = new WasteCollectionReliabilityService({ seed: true });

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
  const idx = pathname.indexOf('/waste-collection-reliability');
  if (idx === -1) return '/';
  const sub = pathname.slice(idx + '/waste-collection-reliability'.length);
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
    const wardId = req.query?.wardId || 'all';
    const data = trackerService.listDashboardData({ wardId });
    return res.status(200).json(data);
  }

  if (method === 'GET' && subRoute === '/audit-log') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const auth = authorizeSanitationActor(actor);
    if (!auth.allowed) return res.status(403).json({ error: auth.reason });
    return res.status(200).json({ auditLog: trackerService.getAuditLog() });
  }

  if (method === 'POST' && subRoute === '/schedule') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const body = req.body || {};
    if (hasForbiddenWastePII(body)) {
      return res.status(400).json({ error: 'pii_rejected', message: 'Schedule contains forbidden PII.' });
    }
    try {
      const schedule = trackerService.publishScheduleVersion({ ...body, actor });
      return res.status(201).json({ schedule });
    } catch (err) {
      const status = err.message.startsWith('Unauthorized') ? 403 : 400;
      const code = err.message.includes('sourceUrl') ? 'invalid_source_url' : 'invalid_schedule';
      return res.status(status).json({ error: status === 403 ? 'forbidden' : code, message: err.message });
    }
  }

  if (method === 'POST' && subRoute === '/report') {
    const body = req.body || {};
    if (hasForbiddenWastePII(body)) {
      return res.status(400).json({
        error: 'pii_rejected',
        message: 'Reports must not include Aadhaar, PAN, phone, email, OTP, or biometrics.'
      });
    }
    try {
      const result = trackerService.reportMissedPickup(body);
      return res.status(201).json(result);
    } catch (err) {
      return res.status(400).json({ error: 'invalid_report', message: err.message });
    }
  }

  if (method === 'POST' && subRoute === '/respond') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const body = req.body || {};
    if (hasForbiddenWastePII(body)) {
      return res.status(400).json({ error: 'pii_rejected', message: 'Response contains forbidden PII.' });
    }
    try {
      const cluster = trackerService.respondToCluster({
        clusterId: body.clusterId,
        status: body.status,
        note: body.note || '',
        actor
      });
      return res.status(200).json({ cluster });
    } catch (err) {
      const status = err.message.startsWith('Unauthorized') ? 403 : 400;
      return res.status(status).json({ error: status === 403 ? 'forbidden' : 'invalid_response', message: err.message });
    }
  }

  return res.status(405).json({ error: 'method_not_allowed' });
}

export function resetWasteReliabilityForTesting() {
  const fresh = new WasteCollectionReliabilityService({ seed: true });
  trackerService.schedules = fresh.schedules;
  trackerService.clusters = fresh.clusters;
  trackerService.auditLog = [];
}

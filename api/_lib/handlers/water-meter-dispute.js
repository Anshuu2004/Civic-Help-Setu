/* global process */
/**
 * api/_lib/handlers/water-meter-dispute.js
 *
 * Server-side API handler for Municipal Water-Bill Meter Reading Dispute Workspace (#1407).
 *
 * Routes (under /api/water-meter-dispute):
 *   GET  /api/water-meter-dispute           -> reading chronology, anomaly comparison & authority provenance
 *   GET  /api/water-meter-dispute/audit-log -> inspector/admin audit log
 *   POST /api/water-meter-dispute/reading   -> add timestamped meter reading (citizen or billed)
 *   POST /api/water-meter-dispute/dispute   -> create complaint packet & submit inspection request
 *   POST /api/water-meter-dispute/review    -> inspector/billing_officer review (auth + role + jurisdiction)
 */

import { createRateLimiter, clientKey } from '../abuseGuard.js';
import {
  WaterMeterDisputeService,
  authorizeWaterInspector,
  hasForbiddenWaterDisputePII
} from '../../../src/services/waterMeterDisputeService.js';

const rateLimiter = createRateLimiter({ limit: 40, windowMs: 60 * 1000 });
const disputeService = new WaterMeterDisputeService({ seed: true });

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
  const idx = pathname.indexOf('/water-meter-dispute');
  if (idx === -1) return '/';
  const sub = pathname.slice(idx + '/water-meter-dispute'.length);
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
    const boardKey = req.query?.boardKey || 'DJB_DELHI';
    return res.status(200).json(disputeService.getDashboardState(String(boardKey)));
  }

  if (method === 'GET' && subRoute === '/audit-log') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const auth = authorizeWaterInspector(actor);
    if (!auth.allowed) return res.status(403).json({ error: auth.reason });
    return res.status(200).json({ auditLog: disputeService.getAuditLog() });
  }

  if (method === 'POST' && subRoute === '/reading') {
    const body = req.body || {};
    if (hasForbiddenWaterDisputePII(body)) {
      return res.status(400).json({
        error: 'pii_rejected',
        message: 'Readings must not include Aadhaar, PAN, OTP, password, or biometric data.'
      });
    }
    try {
      const reading = disputeService.addReading(body);
      return res.status(201).json({ reading });
    } catch (err) {
      return res.status(400).json({ error: 'invalid_reading', message: err.message });
    }
  }

  if (method === 'POST' && subRoute === '/dispute') {
    const body = req.body || {};
    if (hasForbiddenWaterDisputePII(body)) {
      return res.status(400).json({
        error: 'pii_rejected',
        message: 'Disputes must not include Aadhaar, PAN, OTP, password, or biometric data.'
      });
    }
    try {
      const dispute = disputeService.submitDispute(body);
      return res.status(201).json({ dispute });
    } catch (err) {
      return res.status(400).json({ error: 'invalid_dispute', message: err.message });
    }
  }

  if (method === 'POST' && subRoute === '/review') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const body = req.body || {};
    if (hasForbiddenWaterDisputePII(body)) {
      return res.status(400).json({ error: 'pii_rejected', message: 'Prohibited PII detected.' });
    }
    try {
      const dispute = disputeService.reviewDispute({
        disputeId: body.disputeId,
        decision: body.decision,
        inspectorNotes: body.inspectorNotes || '',
        actor
      });
      return res.status(200).json({ dispute });
    } catch (err) {
      const status = err.message.startsWith('Unauthorized') ? 403 : 400;
      return res.status(status).json({ error: status === 403 ? 'forbidden' : 'invalid_review', message: err.message });
    }
  }

  return res.status(405).json({ error: 'method_not_allowed' });
}

export function resetWaterMeterDisputeForTesting() {
  const fresh = new WaterMeterDisputeService({ seed: true });
  disputeService.readings = fresh.readings;
  disputeService.disputes = [];
  disputeService.auditLog = [];
}

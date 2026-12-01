/* global process */
/**
 * api/_lib/handlers/voter-roll-assistant.js
 *
 * Server-side API handler for Voter Roll Inclusion & Electoral Detail Correction Assistant (#1405).
 *
 * Routes (under /api/voter-roll-assistant):
 *   GET  /api/voter-roll-assistant            -> forms, BLO/ERO sources, and tracked references
 *   GET  /api/voter-roll-assistant/recommend  -> recommend ECI form + checklist for taskId
 *   GET  /api/voter-roll-assistant/audit-log  -> ERO/admin audit log
 *   POST /api/voter-roll-assistant/track      -> add/update ECI application reference tracker
 *   POST /api/voter-roll-assistant/blo-source -> upsert BLO/ERO official lookup source (auth + role + jurisdiction)
 */

import { createRateLimiter, clientKey } from '../abuseGuard.js';
import {
  VoterRollAssistantService,
  authorizeElectoralAdmin,
  hasForbiddenElectoralPII,
  recommendElectoralForm
} from '../../../src/services/voterRollAssistantService.js';

const rateLimiter = createRateLimiter({ limit: 40, windowMs: 60 * 1000 });
const assistantService = new VoterRollAssistantService({ seed: true });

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
  const idx = pathname.indexOf('/voter-roll-assistant');
  if (idx === -1) return '/';
  const sub = pathname.slice(idx + '/voter-roll-assistant'.length);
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
    return res.status(200).json(assistantService.getDashboardData());
  }

  if (method === 'GET' && subRoute === '/recommend') {
    const taskId = String(req.query?.taskId || 'new_inclusion');
    return res.status(200).json({ recommendation: recommendElectoralForm(taskId) });
  }

  if (method === 'GET' && subRoute === '/audit-log') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const auth = authorizeElectoralAdmin(actor);
    if (!auth.allowed) return res.status(403).json({ error: auth.reason });
    return res.status(200).json({ auditLog: assistantService.getAuditLog() });
  }

  if (method === 'POST' && subRoute === '/track') {
    const body = req.body || {};
    if (hasForbiddenElectoralPII(body)) {
      return res.status(400).json({
        error: 'pii_rejected',
        message: 'Tracker entries must not include Aadhaar, PAN, phone, email, OTP, or biometrics.'
      });
    }
    try {
      const result = assistantService.trackApplication(body);
      return res.status(201).json(result);
    } catch (err) {
      return res.status(400).json({ error: 'invalid_tracker_entry', message: err.message });
    }
  }

  if (method === 'POST' && subRoute === '/blo-source') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const body = req.body || {};
    if (hasForbiddenElectoralPII(body)) {
      return res.status(400).json({ error: 'pii_rejected', message: 'Prohibited PII detected.' });
    }
    try {
      const source = assistantService.upsertBloSource({ ...body, actor });
      return res.status(200).json({ source });
    } catch (err) {
      const status = err.message.startsWith('Unauthorized') ? 403 : 400;
      const code = err.message.includes('lookupUrl') ? 'invalid_source_url' : 'invalid_blo_source';
      return res.status(status).json({ error: status === 403 ? 'forbidden' : code, message: err.message });
    }
  }

  return res.status(405).json({ error: 'method_not_allowed' });
}

export function resetVoterRollAssistantForTesting() {
  const fresh = new VoterRollAssistantService({ seed: true });
  assistantService.bloSources = fresh.bloSources;
  assistantService.trackedApplications = fresh.trackedApplications;
  assistantService.auditLog = [];
}

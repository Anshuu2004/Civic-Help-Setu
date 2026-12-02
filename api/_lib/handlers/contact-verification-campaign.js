/* global process */
/**
 * api/_lib/handlers/contact-verification-campaign.js
 *
 * Server-side API handler for Civic Public-Service Contact Verification Campaign (#1914).
 *
 * Routes (under /api/contact-verification-campaign):
 *   GET  /api/contact-verification-campaign           -> list campaigns, verification dates, unverified & conflict badges
 *   GET  /api/contact-verification-campaign/audit-log -> reviewer/admin audit log
 *   POST /api/contact-verification-campaign/evidence  -> submit official-source contact evidence (with conflict detection)
 *   POST /api/contact-verification-campaign/resolve   -> human review / conflict resolution (auth + role + jurisdiction)
 */

import { createRateLimiter, clientKey } from '../abuseGuard.js';
import {
  ContactVerificationCampaignManager,
  authorizeCampaignReviewer,
  hasForbiddenCampaignPayloadPII
} from '../../../src/services/officeVerificationCampaignService.js';

const rateLimiter = createRateLimiter({ limit: 40, windowMs: 60 * 1000 });
const manager = new ContactVerificationCampaignManager();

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
  const idx = pathname.indexOf('/contact-verification-campaign');
  if (idx === -1) return '/';
  const sub = pathname.slice(idx + '/contact-verification-campaign'.length);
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
    return res.status(200).json({ campaigns: manager.listCampaigns() });
  }

  if (method === 'GET' && subRoute === '/audit-log') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const auth = authorizeCampaignReviewer(actor);
    if (!auth.allowed) return res.status(403).json({ error: auth.reason });
    return res.status(200).json({ auditLog: manager.getAuditLog() });
  }

  if (method === 'POST' && subRoute === '/evidence') {
    const body = req.body || {};
    if (hasForbiddenCampaignPayloadPII(body)) {
      return res.status(400).json({
        error: 'pii_rejected',
        message: 'Evidence must not contain Aadhaar, PAN, OTP, password, or biometrics.'
      });
    }
    try {
      const result = manager.submitEvidenceWithConflictCheck(body);
      return res.status(201).json(result);
    } catch (err) {
      const code = err.message.includes('sourceUrl') ? 'invalid_source_url' : 'invalid_evidence';
      return res.status(400).json({ error: code, message: err.message });
    }
  }

  if (method === 'POST' && subRoute === '/resolve') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const body = req.body || {};
    if (hasForbiddenCampaignPayloadPII(body)) {
      return res.status(400).json({ error: 'pii_rejected', message: 'Prohibited PII detected.' });
    }
    try {
      const office = manager.resolveVerificationOrConflict({ ...body, actor });
      return res.status(200).json({ office });
    } catch (err) {
      const status = err.message.startsWith('Unauthorized') ? 403 : 400;
      return res.status(status).json({ error: status === 403 ? 'forbidden' : 'invalid_resolution', message: err.message });
    }
  }

  return res.status(405).json({ error: 'method_not_allowed' });
}

export function resetContactCampaignForTesting() {
  const fresh = new ContactVerificationCampaignManager();
  manager.campaigns = fresh.campaigns;
  manager.auditLog = [];
}

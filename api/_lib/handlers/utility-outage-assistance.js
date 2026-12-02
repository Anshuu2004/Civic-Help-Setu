/* global process */
/**
 * api/_lib/handlers/utility-outage-assistance.js
 *
 * Server-side API handler for Civic Utility Outage Assistance Pathway (#1910).
 *
 * Routes (under /api/utility-outage-assistance):
 *   GET  /api/utility-outage-assistance                -> jurisdiction outage guidance, emergency vs routine & stale flags
 *   GET  /api/utility-outage-assistance/audit-log      -> operator/admin audit log
 *   POST /api/utility-outage-assistance/report         -> submit anonymized locality outage observation (human-reviewed)
 *   POST /api/utility-outage-assistance/review         -> verify/reject outage report (auth + role + jurisdiction)
 *   POST /api/utility-outage-assistance/verify-contact -> refresh stale official contact timestamp (auth + role + jurisdiction)
 */

import { createRateLimiter, clientKey } from '../abuseGuard.js';
import {
  UTILITY_CONTACTS_CATALOG,
  UtilityOutageAssistanceService,
  authorizeUtilityReviewer,
  hasForbiddenOutagePII
} from '../../../src/services/utilityOutageAssistanceService.js';

const rateLimiter = createRateLimiter({ limit: 40, windowMs: 60 * 1000 });
const outageService = new UtilityOutageAssistanceService();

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
  const idx = pathname.indexOf('/utility-outage-assistance');
  if (idx === -1) return '/';
  const sub = pathname.slice(idx + '/utility-outage-assistance'.length);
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
    const pathway = outageService.getOutagePathway({
      utilityType: query.utilityType || 'electricity',
      jurisdictionId: query.jurisdictionId || 'IN-DL',
      urgency: query.urgency || 'routine_outage'
    });
    return res.status(200).json(pathway);
  }

  if (method === 'GET' && subRoute === '/audit-log') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const auth = authorizeUtilityReviewer(actor);
    if (!auth.allowed) return res.status(403).json({ error: auth.reason });
    return res.status(200).json({ auditLog: outageService.getAuditLog() });
  }

  if (method === 'POST' && subRoute === '/report') {
    const body = req.body || {};
    if (hasForbiddenOutagePII(body)) {
      return res.status(400).json({
        error: 'pii_rejected',
        message: 'Outage reports must not contain Aadhaar, PAN, phone, email, OTP, or biometrics.'
      });
    }
    try {
      const report = outageService.submitOutageReport(body);
      return res.status(201).json({ report });
    } catch (err) {
      return res.status(400).json({ error: 'invalid_outage_report', message: err.message });
    }
  }

  if (method === 'POST' && subRoute === '/review') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const body = req.body || {};
    if (hasForbiddenOutagePII(body)) {
      return res.status(400).json({ error: 'pii_rejected', message: 'Prohibited PII detected.' });
    }
    try {
      const report = outageService.reviewOutageReport({ ...body, actor });
      return res.status(200).json({ report });
    } catch (err) {
      const status = err.message.startsWith('Unauthorized') ? 403 : 400;
      const code = err.message.includes('Url') ? 'invalid_source_url' : 'invalid_review';
      return res.status(status).json({ error: status === 403 ? 'forbidden' : code, message: err.message });
    }
  }

  if (method === 'POST' && subRoute === '/verify-contact') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const body = req.body || {};
    try {
      const contact = outageService.verifyContactFreshness({ ...body, actor });
      return res.status(200).json({ contact });
    } catch (err) {
      const status = err.message.startsWith('Unauthorized') ? 403 : 400;
      return res.status(status).json({ error: status === 403 ? 'forbidden' : 'invalid_contact_update', message: err.message });
    }
  }

  return res.status(405).json({ error: 'method_not_allowed' });
}

export function resetUtilityOutageForTesting() {
  outageService.contacts = UTILITY_CONTACTS_CATALOG.map((c) => ({ ...c }));
  outageService.reports = [];
  outageService.auditLog = [];
}

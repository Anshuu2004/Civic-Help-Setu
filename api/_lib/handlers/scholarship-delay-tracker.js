/* global process */
/**
 * api/_lib/handlers/scholarship-delay-tracker.js
 *
 * Server-side API handler for Scholarship Disbursement Delay & Appeal Tracker (#1402).
 *
 * Routes (under /api/scholarship-delay-tracker):
 *   GET  /api/scholarship-delay-tracker            -> schemes, stages, and timeline entries with elapsed days
 *   GET  /api/scholarship-delay-tracker/audit-log  -> nodal officer/admin audit log
 *   POST /api/scholarship-delay-tracker/entry      -> record applicant stage entry (labeled unverified)
 *   POST /api/scholarship-delay-tracker/escalate   -> generate follow-up representation draft
 *   POST /api/scholarship-delay-tracker/sla        -> update published stage SLA (auth + role + jurisdiction)
 */

import { createRateLimiter, clientKey } from '../abuseGuard.js';
import {
  ScholarshipDelayTrackerService,
  authorizeScholarshipOfficer,
  hasForbiddenScholarshipPII
} from '../../../src/services/scholarshipDelayTrackerService.js';

const rateLimiter = createRateLimiter({ limit: 40, windowMs: 60 * 1000 });
const trackerService = new ScholarshipDelayTrackerService({ seed: true });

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
  const idx = pathname.indexOf('/scholarship-delay-tracker');
  if (idx === -1) return '/';
  const sub = pathname.slice(idx + '/scholarship-delay-tracker'.length);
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
    return res.status(200).json(trackerService.getDashboardData());
  }

  if (method === 'GET' && subRoute === '/audit-log') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const auth = authorizeScholarshipOfficer(actor);
    if (!auth.allowed) return res.status(403).json({ error: auth.reason });
    return res.status(200).json({ auditLog: trackerService.getAuditLog() });
  }

  if (method === 'POST' && subRoute === '/entry') {
    const body = req.body || {};
    if (hasForbiddenScholarshipPII(body)) {
      return res.status(400).json({
        error: 'pii_rejected',
        message: 'Entries must not include Aadhaar, PAN, bank account/IFSC, phone, email, OTP, or biometrics.'
      });
    }
    try {
      const entry = trackerService.recordStageEntry(body);
      return res.status(201).json({ entry });
    } catch (err) {
      return res.status(400).json({ error: 'invalid_timeline_entry', message: err.message });
    }
  }

  if (method === 'POST' && subRoute === '/escalate') {
    const body = req.body || {};
    if (hasForbiddenScholarshipPII(body)) {
      return res.status(400).json({ error: 'pii_rejected', message: 'Prohibited PII detected.' });
    }
    const draft = trackerService.prepareEscalationDraft(body);
    return res.status(200).json({ draft });
  }

  if (method === 'POST' && subRoute === '/sla') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const body = req.body || {};
    if (hasForbiddenScholarshipPII(body)) {
      return res.status(400).json({ error: 'pii_rejected', message: 'Prohibited PII detected.' });
    }
    try {
      const sla = trackerService.publishOfficialSlaUpdate({ ...body, actor });
      return res.status(200).json({ sla });
    } catch (err) {
      const status = err.message.startsWith('Unauthorized') ? 403 : 400;
      const code = err.message.includes('sourceUrl') ? 'invalid_source_url' : 'invalid_sla_update';
      return res.status(status).json({ error: status === 403 ? 'forbidden' : code, message: err.message });
    }
  }

  return res.status(405).json({ error: 'method_not_allowed' });
}

export function resetScholarshipDelayTrackerForTesting() {
  const fresh = new ScholarshipDelayTrackerService({ seed: true });
  trackerService.schemeSlaOverrides = new Map();
  trackerService.timelineEntries = fresh.timelineEntries;
  trackerService.auditLog = [];
}

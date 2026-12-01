/* global process */
/**
 * api/_lib/handlers/udid-journey-navigator.js
 *
 * Server-side API handler for Disability Certificate and UDID Journey Navigator (#1403).
 *
 * Routes (under /api/udid-journey-navigator):
 *   GET  /api/udid-journey-navigator            -> stage guide, checklist, jurisdiction rules & status diary
 *   GET  /api/udid-journey-navigator/audit-log  -> medical board admin audit log
 *   POST /api/udid-journey-navigator/diary      -> add privacy-safe status diary entry
 *   POST /api/udid-journey-navigator/correction -> prepare correction/renewal/appeal draft
 *   POST /api/udid-journey-navigator/rule       -> update jurisdiction rule (auth + role + jurisdiction)
 */

import { createRateLimiter, clientKey } from '../abuseGuard.js';
import {
  UDID_JURISDICTIONS,
  UdidJourneyNavigatorService,
  authorizeUdidAdmin,
  hasForbiddenUdidPII
} from '../../../src/services/udidJourneyNavigatorService.js';

const rateLimiter = createRateLimiter({ limit: 40, windowMs: 60 * 1000 });
const navigatorService = new UdidJourneyNavigatorService({ seed: true });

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
  const idx = pathname.indexOf('/udid-journey-navigator');
  if (idx === -1) return '/';
  const sub = pathname.slice(idx + '/udid-journey-navigator'.length);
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
    const stageId = String(req.query?.stageId || 'new_application');
    const jurisdictionId = String(req.query?.jurisdictionId || 'IN-CENTRAL');
    return res.status(200).json(navigatorService.getDashboardData(stageId, jurisdictionId));
  }

  if (method === 'GET' && subRoute === '/audit-log') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const auth = authorizeUdidAdmin(actor);
    if (!auth.allowed) return res.status(403).json({ error: auth.reason });
    return res.status(200).json({ auditLog: navigatorService.getAuditLog() });
  }

  if (method === 'POST' && subRoute === '/diary') {
    const body = req.body || {};
    if (hasForbiddenUdidPII(body)) {
      return res.status(400).json({
        error: 'pii_rejected',
        message: 'Diary entries must not include Aadhaar, PAN, phone, email, OTP, or biometrics.'
      });
    }
    try {
      const entry = navigatorService.addDiaryEntry(body);
      return res.status(201).json({ entry });
    } catch (err) {
      return res.status(400).json({ error: 'invalid_diary_entry', message: err.message });
    }
  }

  if (method === 'POST' && subRoute === '/correction') {
    const body = req.body || {};
    if (hasForbiddenUdidPII(body)) {
      return res.status(400).json({
        error: 'pii_rejected',
        message: 'Correction drafts must not include Aadhaar, PAN, phone, email, OTP, or biometrics.'
      });
    }
    try {
      const draft = navigatorService.prepareCorrectionDraft(body);
      return res.status(201).json({ draft });
    } catch (err) {
      return res.status(400).json({ error: 'invalid_correction_draft', message: err.message });
    }
  }

  if (method === 'POST' && subRoute === '/rule') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const body = req.body || {};
    if (hasForbiddenUdidPII(body)) {
      return res.status(400).json({ error: 'pii_rejected', message: 'Prohibited PII detected.' });
    }
    try {
      const rule = navigatorService.updateJurisdictionRule({ ...body, actor });
      return res.status(200).json({ rule });
    } catch (err) {
      const status = err.message.startsWith('Unauthorized') ? 403 : 400;
      const code = err.message.includes('Url') ? 'invalid_source_url' : 'invalid_rule_update';
      return res.status(status).json({ error: status === 403 ? 'forbidden' : code, message: err.message });
    }
  }

  return res.status(405).json({ error: 'method_not_allowed' });
}

export function resetUdidNavigatorForTesting() {
  const fresh = new UdidJourneyNavigatorService({ seed: true });
  navigatorService.jurisdictions = { ...UDID_JURISDICTIONS };
  navigatorService.diaryEntries = fresh.diaryEntries;
  navigatorService.correctionRequests = [];
  navigatorService.auditLog = [];
}

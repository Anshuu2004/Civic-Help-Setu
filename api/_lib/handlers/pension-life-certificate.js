/* global process */
/**
 * api/_lib/handlers/pension-life-certificate.js
 *
 * Server-side API handler for Pension Life-Certificate & Annual Verification Navigator (#1401).
 *
 * Routes (under /api/pension-life-certificate):
 *   GET  /api/pension-life-certificate           -> pathway calendar, channels, proxy guidance & reminders
 *   GET  /api/pension-life-certificate/audit-log -> pension officer/admin audit log
 *   POST /api/pension-life-certificate/reminder  -> save preparation reminder (zero-PII, never claims submitted)
 *   POST /api/pension-life-certificate/rule      -> update official pathway provenance (auth + role + jurisdiction)
 */

import { createRateLimiter, clientKey } from '../abuseGuard.js';
import {
  PENSION_PROVENANCE_RULES,
  PensionLifeCertificateNavigatorStore,
  authorizePensionAdmin,
  hasForbiddenPensionPII
} from '../../../src/services/jeevanPramaanReadinessService.js';

const rateLimiter = createRateLimiter({ limit: 40, windowMs: 60 * 1000 });
const navStore = new PensionLifeCertificateNavigatorStore();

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
  const idx = pathname.indexOf('/pension-life-certificate');
  if (idx === -1) return '/';
  const sub = pathname.slice(idx + '/pension-life-certificate'.length);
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
    const pathway = String(req.query?.pathway || 'CENTRAL_CIVIL');
    return res.status(200).json(navStore.getNavigatorBundle(pathway));
  }

  if (method === 'GET' && subRoute === '/audit-log') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const auth = authorizePensionAdmin(actor);
    if (!auth.allowed) return res.status(403).json({ error: auth.reason });
    return res.status(200).json({ auditLog: navStore.getAuditLog() });
  }

  if (method === 'POST' && subRoute === '/reminder') {
    const body = req.body || {};
    if (hasForbiddenPensionPII(body)) {
      return res.status(400).json({
        error: 'pii_rejected',
        message: 'Reminders must not include Aadhaar, PAN, phone, email, OTP, passwords, or biometrics.'
      });
    }
    try {
      const reminder = navStore.addReminder(body);
      return res.status(201).json({ reminder });
    } catch (err) {
      return res.status(400).json({ error: 'invalid_reminder', message: err.message });
    }
  }

  if (method === 'POST' && subRoute === '/rule') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const body = req.body || {};
    if (hasForbiddenPensionPII(body)) {
      return res.status(400).json({ error: 'pii_rejected', message: 'Prohibited PII detected.' });
    }
    try {
      const rule = navStore.updateProvenanceRule({ ...body, actor });
      return res.status(200).json({ rule });
    } catch (err) {
      const status = err.message.startsWith('Unauthorized') ? 403 : 400;
      const code = err.message.includes('sourceUrl') ? 'invalid_source_url' : 'invalid_rule_update';
      return res.status(status).json({ error: status === 403 ? 'forbidden' : code, message: err.message });
    }
  }

  return res.status(405).json({ error: 'method_not_allowed' });
}

export function resetPensionNavigatorForTesting() {
  navStore.provenanceRules = { ...PENSION_PROVENANCE_RULES };
  navStore.reminders = [];
  navStore.auditLog = [];
}

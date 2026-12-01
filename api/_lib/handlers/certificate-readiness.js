/* global process */
/**
 * api/_lib/handlers/certificate-readiness.js
 *
 * Server-side API handler for Unified Government Certificate Application Readiness Checker (#1400).
 *
 * Routes (under /api/certificate-readiness):
 *   GET  /api/certificate-readiness           -> certificate types, jurisdictions & rule lookup
 *   GET  /api/certificate-readiness/audit-log -> revenue/admin audit log
 *   POST /api/certificate-readiness/evaluate  -> file-free checklist & readiness evaluation
 *   POST /api/certificate-readiness/rule      -> upsert configurable document rule (auth + role + jurisdiction)
 */

import { createRateLimiter, clientKey } from '../abuseGuard.js';
import {
  CERTIFICATE_JURISDICTIONS,
  CERTIFICATE_RULES_CATALOG,
  CERTIFICATE_TYPES,
  CertificateReadinessService,
  authorizeCertificateRuleAdmin,
  hasForbiddenCertificatePII
} from '../../../src/services/certificateReadinessService.js';

const rateLimiter = createRateLimiter({ limit: 40, windowMs: 60 * 1000 });
const readinessService = new CertificateReadinessService();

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
  const idx = pathname.indexOf('/certificate-readiness');
  if (idx === -1) return '/';
  const sub = pathname.slice(idx + '/certificate-readiness'.length);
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
    const certificateType = String(req.query?.certificateType || 'income');
    const jurisdictionId = String(req.query?.jurisdictionId || 'IN-DL');
    const result = readinessService.evaluateCertificateReadiness({
      certificateType,
      jurisdictionId
    });
    return res.status(200).json({
      certificateTypes: CERTIFICATE_TYPES,
      jurisdictions: CERTIFICATE_JURISDICTIONS,
      ...result
    });
  }

  if (method === 'GET' && subRoute === '/audit-log') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const auth = authorizeCertificateRuleAdmin(actor);
    if (!auth.allowed) return res.status(403).json({ error: auth.reason });
    return res.status(200).json({ auditLog: readinessService.getAuditLog() });
  }

  if (method === 'POST' && subRoute === '/evaluate') {
    const body = req.body || {};
    if (hasForbiddenCertificatePII(body)) {
      return res.status(400).json({
        error: 'pii_rejected',
        message: 'Readiness checks must not include Aadhaar, PAN, phone, email, OTP, or biometrics.'
      });
    }
    const result = readinessService.evaluateCertificateReadiness({
      certificateType: body.certificateType || 'income',
      jurisdictionId: body.jurisdictionId || 'IN-DL',
      circumstances: body.circumstances || {},
      answers: body.answers || {}
    });
    return res.status(200).json(result);
  }

  if (method === 'POST' && subRoute === '/rule') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const body = req.body || {};
    if (hasForbiddenCertificatePII(body)) {
      return res.status(400).json({ error: 'pii_rejected', message: 'Prohibited PII detected.' });
    }
    try {
      const rule = readinessService.upsertCertificateRule({ ...body, actor });
      return res.status(200).json({ rule });
    } catch (err) {
      const status = err.message.startsWith('Unauthorized') ? 403 : 400;
      const code = err.message.includes('sourceUrl') ? 'invalid_source_url' : 'invalid_rule_update';
      return res.status(status).json({ error: status === 403 ? 'forbidden' : code, message: err.message });
    }
  }

  return res.status(405).json({ error: 'method_not_allowed' });
}

export function resetCertificateReadinessForTesting() {
  readinessService.rules = { ...CERTIFICATE_RULES_CATALOG };
  readinessService.auditLog = [];
}

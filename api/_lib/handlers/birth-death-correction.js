/* global process */
/**
 * api/_lib/handlers/birth-death-correction.js
 *
 * Server-side API handler for Birth & Death Record Correction Case Builder (#1404).
 *
 * Routes (under /api/birth-death-correction):
 *   GET  /api/birth-death-correction           -> list competent registrars & categories
 *   GET  /api/birth-death-correction/audit-log -> registrar/admin audit log
 *   POST /api/birth-death-correction/case      -> build printable correction case packet
 *   POST /api/birth-death-correction/registrar -> update registrar/fee provenance (auth + role + jurisdiction)
 */

import { createRateLimiter, clientKey } from '../abuseGuard.js';
import {
  BirthDeathCorrectionCaseService,
  COMPETENT_REGISTRARS,
  CORRECTION_CATEGORIES,
  authorizeRegistrarAdmin,
  hasForbiddenCivilRecordPII
} from '../../../src/services/birthDeathCorrectionCaseService.js';

const rateLimiter = createRateLimiter({ limit: 40, windowMs: 60 * 1000 });
const caseService = new BirthDeathCorrectionCaseService();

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
  const idx = pathname.indexOf('/birth-death-correction');
  if (idx === -1) return '/';
  const sub = pathname.slice(idx + '/birth-death-correction'.length);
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
    return res.status(200).json({
      categories: CORRECTION_CATEGORIES,
      registrars: caseService.listRegistrars()
    });
  }

  if (method === 'GET' && subRoute === '/audit-log') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const auth = authorizeRegistrarAdmin(actor);
    if (!auth.allowed) return res.status(403).json({ error: auth.reason });
    return res.status(200).json({ auditLog: caseService.getAuditLog() });
  }

  if (method === 'POST' && subRoute === '/case') {
    const body = req.body || {};
    if (hasForbiddenCivilRecordPII(body)) {
      return res.status(400).json({
        error: 'pii_rejected',
        message: 'Case packets must not include Aadhaar, PAN, OTP, password, or biometric data.'
      });
    }
    try {
      const packet = caseService.createCase(body);
      return res.status(201).json({ packet });
    } catch (err) {
      return res.status(400).json({ error: 'invalid_case_input', message: err.message });
    }
  }

  if (method === 'POST' && subRoute === '/registrar') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const body = req.body || {};
    if (hasForbiddenCivilRecordPII(body)) {
      return res.status(400).json({ error: 'pii_rejected', message: 'Prohibited PII detected.' });
    }
    try {
      const registrar = caseService.updateRegistrarSource({ ...body, actor });
      return res.status(200).json({ registrar });
    } catch (err) {
      const status = err.message.startsWith('Unauthorized') ? 403 : 400;
      const code = err.message.includes('Url') ? 'invalid_source_url' : 'invalid_registrar_update';
      return res.status(status).json({ error: status === 403 ? 'forbidden' : code, message: err.message });
    }
  }

  return res.status(405).json({ error: 'method_not_allowed' });
}

export function resetBirthDeathCorrectionForTesting() {
  caseService.registrars = { ...COMPETENT_REGISTRARS };
  caseService.cases = [];
  caseService.auditLog = [];
}

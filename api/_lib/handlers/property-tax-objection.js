/* global process */
/**
 * api/_lib/handlers/property-tax-objection.js
 *
 * Server-side API handler for Property-Tax Assessment Objection & Rebate Calculator (#1406).
 *
 * Routes (under /api/property-tax-objection):
 *   GET  /api/property-tax-objection           -> list municipal rules & provenance
 *   GET  /api/property-tax-objection/audit-log -> assessor/admin audit log
 *   POST /api/property-tax-objection/calculate -> breakdown & objection dossier generation
 *   POST /api/property-tax-objection/rate      -> update municipal rate schedule (auth + role + jurisdiction)
 */

import { createRateLimiter, clientKey } from '../abuseGuard.js';
import {
  MUNICIPAL_RATE_SCHEDULES,
  PropertyTaxObjectionService,
  authorizeTaxAssessor,
  hasForbiddenPropertyTaxPII
} from '../../../src/services/propertyTaxObjectionCalculatorService.js';

const rateLimiter = createRateLimiter({ limit: 40, windowMs: 60 * 1000 });
const taxService = new PropertyTaxObjectionService();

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
  const idx = pathname.indexOf('/property-tax-objection');
  if (idx === -1) return '/';
  const sub = pathname.slice(idx + '/property-tax-objection'.length);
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
    return res.status(200).json({ rules: taxService.listRules() });
  }

  if (method === 'GET' && subRoute === '/audit-log') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const auth = authorizeTaxAssessor(actor);
    if (!auth.allowed) return res.status(403).json({ error: auth.reason });
    return res.status(200).json({ auditLog: taxService.getAuditLog() });
  }

  if (method === 'POST' && subRoute === '/calculate') {
    const body = req.body || {};
    if (hasForbiddenPropertyTaxPII(body)) {
      return res.status(400).json({
        error: 'pii_rejected',
        message: 'Assessment payloads must not contain Aadhaar, PAN, OTP, password, or biometric data.'
      });
    }
    try {
      const dossier = taxService.createObjectionDossier(body);
      return res.status(200).json({ dossier });
    } catch (err) {
      return res.status(400).json({ error: 'invalid_assessment_input', message: err.message });
    }
  }

  if (method === 'POST' && subRoute === '/rate') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const body = req.body || {};
    if (hasForbiddenPropertyTaxPII(body)) {
      return res.status(400).json({ error: 'pii_rejected', message: 'Prohibited PII detected.' });
    }
    try {
      const updated = taxService.updateMunicipalRate({ ...body, actor });
      return res.status(200).json({ rule: updated });
    } catch (err) {
      const status = err.message.startsWith('Unauthorized') ? 403 : 400;
      const code = err.message.includes('sourceUrl') ? 'invalid_source_url' : 'invalid_rate_update';
      return res.status(status).json({ error: status === 403 ? 'forbidden' : code, message: err.message });
    }
  }

  return res.status(405).json({ error: 'method_not_allowed' });
}

export function resetPropertyTaxObjectionForTesting() {
  taxService.schedules = { ...MUNICIPAL_RATE_SCHEDULES };
  taxService.dossiers = [];
  taxService.auditLog = [];
}

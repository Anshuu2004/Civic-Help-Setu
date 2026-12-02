/* global process */
/**
 * api/_lib/handlers/accessibility-accommodation.js
 *
 * Server-side API handler for Civic Service Accessibility Accommodation Directory (#1908).
 *
 * Routes (under /api/accessibility-accommodation):
 *   GET  /api/accessibility-accommodation             -> list accommodation records with freshness & evidence
 *   GET  /api/accessibility-accommodation/audit-log   -> reviewer/admin audit log
 *   POST /api/accessibility-accommodation/correction  -> submit infrastructure-only correction (no disability/PII data)
 *   POST /api/accessibility-accommodation/review      -> human review & approval (auth + role + jurisdiction)
 */

import { createRateLimiter, clientKey } from '../abuseGuard.js';
import {
  AccessibilityAccommodationDirectoryStore,
  authorizeAccommodationReviewer,
  hasForbiddenAccommodationData
} from '../../../src/services/civicOfficeAccessibilityDirectoryService.js';

const rateLimiter = createRateLimiter({ limit: 40, windowMs: 60 * 1000 });
const store = new AccessibilityAccommodationDirectoryStore();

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
  const idx = pathname.indexOf('/accessibility-accommodation');
  if (idx === -1) return '/';
  const sub = pathname.slice(idx + '/accessibility-accommodation'.length);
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
    const records = store.listRecords({
      query: query.query || '',
      channel: query.channel || 'all',
      includeStale: query.includeStale !== 'false'
    });
    return res.status(200).json({
      records,
      maxEvidenceAgeDays: store.maxEvidenceAgeDays,
      privacyNotice: 'Infrastructure accessibility only; personal disability or medical data is never collected.'
    });
  }

  if (method === 'GET' && subRoute === '/audit-log') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const auth = authorizeAccommodationReviewer(actor);
    if (!auth.allowed) return res.status(403).json({ error: auth.reason });
    return res.status(200).json({ auditLog: store.getAuditLog() });
  }

  if (method === 'POST' && subRoute === '/correction') {
    const body = req.body || {};
    if (hasForbiddenAccommodationData(body)) {
      return res.status(400).json({
        error: 'forbidden_personal_or_disability_data',
        message: 'Do not submit personal disability/diagnosis details, Aadhaar, PAN, phone, email, OTP, or biometrics.'
      });
    }
    try {
      const correction = store.submitCorrection(body);
      return res.status(201).json({ correction });
    } catch (err) {
      const code = err.message.includes('evidenceUrl') ? 'invalid_source_url' : 'invalid_correction';
      return res.status(400).json({ error: code, message: err.message });
    }
  }

  if (method === 'POST' && subRoute === '/review') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const body = req.body || {};
    if (hasForbiddenAccommodationData(body)) {
      return res.status(400).json({ error: 'forbidden_personal_or_disability_data' });
    }
    try {
      const result = store.reviewCorrection({
        correctionId: body.correctionId,
        decision: body.decision,
        sourceUrl: body.sourceUrl || '',
        reviewNotes: body.reviewNotes || '',
        actor
      });
      return res.status(200).json(result);
    } catch (err) {
      const status = err.message.startsWith('Unauthorized') ? 403 : 400;
      return res.status(status).json({ error: status === 403 ? 'forbidden' : 'invalid_review', message: err.message });
    }
  }

  return res.status(405).json({ error: 'method_not_allowed' });
}

export function resetAccommodationDirectoryForTesting() {
  const fresh = new AccessibilityAccommodationDirectoryStore();
  store.records = fresh.records;
  store.corrections = [];
  store.auditLog = [];
}

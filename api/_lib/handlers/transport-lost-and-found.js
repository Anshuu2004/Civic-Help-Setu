/* global process */
/**
 * api/_lib/handlers/transport-lost-and-found.js
 *
 * Server-side API handler for Public Transport Lost-and-Found Claim Coordination (#1410).
 *
 * Routes (under /api/transport-lost-and-found):
 *   GET  /api/transport-lost-and-found           -> list redacted reports & official operator desks
 *   GET  /api/transport-lost-and-found/audit-log -> operator/admin audit log
 *   POST /api/transport-lost-and-found/report    -> submit lost/found report (citizen or authenticated official depot)
 *   POST /api/transport-lost-and-found/match     -> operator-controlled match proposal (auth + role + jurisdiction)
 *   POST /api/transport-lost-and-found/decision  -> proof-of-ownership claim decision (auth + role + jurisdiction)
 */

import { createRateLimiter, clientKey } from '../abuseGuard.js';
import {
  TransportLostAndFoundService,
  authorizeLostFoundOperator,
  hasForbiddenLostFoundPII
} from '../../../src/services/transportLostAndFoundService.js';

const rateLimiter = createRateLimiter({ limit: 40, windowMs: 60 * 1000 });
const portalService = new TransportLostAndFoundService({ seed: true });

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
  const idx = pathname.indexOf('/transport-lost-and-found');
  if (idx === -1) return '/';
  const sub = pathname.slice(idx + '/transport-lost-and-found'.length);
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
    const reports = portalService.listPublicReports({
      category: query.category || 'all',
      transitMode: query.transitMode || 'all',
      reportType: query.reportType || 'all',
      routeQuery: query.routeQuery || ''
    });
    return res.status(200).json({
      reports,
      officialDesks: portalService.getOfficialDesks(),
      privacyNotice: 'Contact details and exact seat/GPS locations are redacted in public views.'
    });
  }

  if (method === 'GET' && subRoute === '/audit-log') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const auth = authorizeLostFoundOperator(actor);
    if (!auth.allowed) return res.status(403).json({ error: auth.reason });
    return res.status(200).json({ auditLog: portalService.getAuditLog() });
  }

  if (method === 'POST' && subRoute === '/report') {
    const body = req.body || {};
    if (hasForbiddenLostFoundPII(body)) {
      return res.status(400).json({
        error: 'pii_rejected',
        message: 'Reports must not include Aadhaar, PAN, OTP, password, or biometric data.'
      });
    }

    let actor = null;
    if (body.isOfficialRecord) {
      actor = await resolveActor(req);
      if (!actor) return res.status(401).json({ error: 'authentication_required' });
      const auth = authorizeLostFoundOperator(actor, body.jurisdiction);
      if (!auth.allowed) return res.status(403).json({ error: auth.reason });
    }

    try {
      const report = portalService.submitReport({
        reportType: body.reportType || 'lost',
        category: body.category || 'other',
        transitMode: body.transitMode,
        jurisdiction: body.jurisdiction || 'Unverified',
        routeLabel: body.routeLabel,
        stopCorridor: body.stopCorridor,
        approximateTime: body.approximateTime,
        itemSummary: body.itemSummary,
        privateContactRef: body.privateContactRef || '',
        isOfficialRecord: Boolean(body.isOfficialRecord),
        deskId: body.deskId || null,
        sourceUrl: body.sourceUrl || null,
        effectiveDate: body.effectiveDate || null,
        actor
      });
      return res.status(201).json({ report });
    } catch (err) {
      const code = err.message.includes('sourceUrl') ? 'invalid_source_url' : 'invalid_report';
      return res.status(400).json({ error: code, message: err.message });
    }
  }

  if (method === 'POST' && subRoute === '/match') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const body = req.body || {};
    if (hasForbiddenLostFoundPII(body)) {
      return res.status(400).json({ error: 'pii_rejected', message: 'Prohibited PII detected.' });
    }
    try {
      const claim = portalService.proposeOperatorMatch({
        lostReportId: body.lostReportId,
        foundReportId: body.foundReportId,
        rationale: body.rationale || '',
        actor
      });
      return res.status(201).json({ claim });
    } catch (err) {
      const status = err.message.startsWith('Unauthorized') ? 403 : 400;
      return res.status(status).json({ error: status === 403 ? 'forbidden' : 'invalid_match', message: err.message });
    }
  }

  if (method === 'POST' && subRoute === '/decision') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const body = req.body || {};
    if (hasForbiddenLostFoundPII(body)) {
      return res.status(400).json({ error: 'pii_rejected', message: 'Prohibited PII detected.' });
    }
    try {
      const claim = portalService.decideClaim({
        claimId: body.claimId,
        decision: body.decision,
        verificationNotes: body.verificationNotes || '',
        actor
      });
      return res.status(200).json({ claim });
    } catch (err) {
      const status = err.message.startsWith('Unauthorized') ? 403 : 400;
      return res.status(status).json({ error: status === 403 ? 'forbidden' : 'invalid_decision', message: err.message });
    }
  }

  return res.status(405).json({ error: 'method_not_allowed' });
}

export function resetLostAndFoundForTesting() {
  portalService.reports = [];
  portalService.claims = [];
  portalService.auditLog = [];
}

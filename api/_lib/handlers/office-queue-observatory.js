/* global process */
/**
 * api/_lib/handlers/office-queue-observatory.js
 *
 * Server-side API handler for the Government Office Queue and Token
 * Wait-Time Observatory (#1411).
 *
 * Routes (under /api/office-queue-observatory):
 *   GET  /api/office-queue-observatory                 -> list active/filtered queue observations
 *   GET  /api/office-queue-observatory/status          -> get office status + manual fallback
 *   GET  /api/office-queue-observatory/audit-log       -> operator/admin audit log
 *   POST /api/office-queue-observatory/observe         -> submit anonymized opt-in citizen observation
 *   POST /api/office-queue-observatory/operator-update -> submit verified official operator update (auth + role + jurisdiction)
 */

import { createRateLimiter, clientKey } from '../abuseGuard.js';
import {
  CivicOfficeQueueStatusBoardService,
  QUEUE_SOURCE_TYPE,
  authorizeQueueOperator,
  hasForbiddenQueuePII
} from '../../../src/services/civicOfficeQueueStatusBoardService.js';
import { safeHttpUrl } from '../../../src/utils/safeContent.js';

const rateLimiter = createRateLimiter({ limit: 40, windowMs: 60 * 1000 });
const observatoryService = new CivicOfficeQueueStatusBoardService(60, { seed: true });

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
  const idx = pathname.indexOf('/office-queue-observatory');
  if (idx === -1) return '/';
  const sub = pathname.slice(idx + '/office-queue-observatory'.length);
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
    const entries = observatoryService.listObservatoryEntries({
      serviceCounter: query.serviceCounter || 'all',
      state: query.state || 'all',
      sourceFilter: query.sourceFilter || 'all',
      includeExpired: query.includeExpired === 'true',
      search: query.search || ''
    });
    return res.status(200).json({
      entries,
      staleThresholdMinutes: observatoryService.staleThresholdMinutes,
      privacyGuarantee: 'Opt-in observations only; zero Aadhaar, OTP, biometric, or personal token IDs stored.'
    });
  }

  if (method === 'GET' && subRoute === '/status') {
    const officeId = req.query?.officeId;
    if (!officeId) {
      return res.status(400).json({ error: 'missing_office_id', message: 'officeId query parameter is required.' });
    }
    const status = observatoryService.getActiveOfficeStatus(String(officeId));
    return res.status(200).json(status);
  }

  if (method === 'GET' && subRoute === '/audit-log') {
    const actor = await resolveActor(req);
    if (!actor) {
      return res.status(401).json({ error: 'authentication_required' });
    }
    const auth = authorizeQueueOperator(actor);
    if (!auth.allowed) {
      return res.status(403).json({ error: auth.reason });
    }
    return res.status(200).json({ auditLog: observatoryService.getQueueAuditLog() });
  }

  if (method === 'POST' && subRoute === '/observe') {
    const body = req.body || {};
    if (hasForbiddenQueuePII(body)) {
      return res.status(400).json({
        error: 'pii_rejected',
        message: 'Observations must not contain Aadhaar, PAN, phone, email, OTP, password, biometric, or token IDs.'
      });
    }
    if (!body.officeId || !body.officeName) {
      return res.status(400).json({ error: 'invalid_input', message: 'officeId and officeName are required.' });
    }
    try {
      const report = observatoryService.postQueueStatus({
        officeId: body.officeId,
        officeName: body.officeName,
        state: body.state || 'Unverified',
        district: body.district || 'Unverified',
        serviceCounter: body.serviceCounter || 'general_helpdesk',
        sourceType: QUEUE_SOURCE_TYPE.CROWDSOURCED_COMMUNITY,
        sourceAttribution: 'Anonymized Resident Observation (Opt-in)',
        crowdLevel: body.crowdLevel,
        estimatedWaitMinutes: body.estimatedWaitMinutes ?? 30,
        counterInterruption: body.counterInterruption,
        notes: body.notes || ''
      });
      return res.status(201).json({ report });
    } catch (err) {
      return res.status(400).json({ error: 'invalid_observation', message: err.message });
    }
  }

  if (method === 'POST' && subRoute === '/operator-update') {
    const actor = await resolveActor(req);
    if (!actor) {
      return res.status(401).json({ error: 'authentication_required' });
    }
    const body = req.body || {};
    if (hasForbiddenQueuePII(body)) {
      return res.status(400).json({
        error: 'pii_rejected',
        message: 'Updates must not contain personal citizen or staff PII.'
      });
    }
    const auth = authorizeQueueOperator(actor, body.jurisdiction || `${body.district || ''}, ${body.state || ''}`);
    if (!auth.allowed) {
      return res.status(403).json({ error: auth.reason });
    }
    if (!body.sourceUrl || !safeHttpUrl(body.sourceUrl)) {
      return res.status(400).json({
        error: 'invalid_source_url',
        message: 'Official operator updates require a valid http/https sourceUrl.'
      });
    }
    try {
      const report = observatoryService.postQueueStatus({
        officeId: body.officeId,
        officeName: body.officeName,
        state: body.state || 'Unverified',
        district: body.district || 'Unverified',
        jurisdiction: body.jurisdiction,
        serviceCounter: body.serviceCounter || 'general_helpdesk',
        sourceType: body.sourceType === QUEUE_SOURCE_TYPE.OFFICIAL_TOKEN_SYSTEM
          ? QUEUE_SOURCE_TYPE.OFFICIAL_TOKEN_SYSTEM
          : QUEUE_SOURCE_TYPE.VERIFIED_OFFICE_DISPATCH,
        sourceAttribution: body.sourceAttribution || 'Verified Office Operator',
        sourceUrl: body.sourceUrl,
        effectiveDate: body.effectiveDate,
        lastVerifiedAt: body.lastVerifiedAt,
        crowdLevel: body.crowdLevel,
        estimatedWaitMinutes: body.estimatedWaitMinutes ?? 20,
        openCountersCount: body.openCountersCount ?? null,
        tokensRemaining: body.tokensRemaining ?? null,
        tokenDistributionStatus: body.tokenDistributionStatus,
        counterInterruption: body.counterInterruption,
        notes: body.notes || '',
        actor
      });
      return res.status(201).json({ report });
    } catch (err) {
      return res.status(400).json({ error: 'invalid_operator_update', message: err.message });
    }
  }

  return res.status(405).json({ error: 'method_not_allowed' });
}

export function resetObservatoryForTesting() {
  observatoryService.statusReports = new Map();
  observatoryService.auditLog = [];
}

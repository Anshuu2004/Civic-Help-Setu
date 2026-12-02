/* global process */
/**
 * api/_lib/handlers/public-notice-archive.js
 *
 * Server-side API handler for Civic Public Notice Archive with Effective-Date Search (#1911).
 *
 * Routes (under /api/public-notice-archive):
 *   GET  /api/public-notice-archive           -> search versioned notices as of effective date
 *   GET  /api/public-notice-archive/audit-log -> archivist/admin audit log
 *   POST /api/public-notice-archive/publish   -> publish versioned notice with supersession link (auth + role + jurisdiction)
 */

import { createRateLimiter, clientKey } from '../abuseGuard.js';
import {
  PublicNoticeArchiveService,
  authorizeArchiveEditor,
  hasForbiddenArchivePII
} from '../../../src/services/publicNoticeArchiveService.js';

const rateLimiter = createRateLimiter({ limit: 40, windowMs: 60 * 1000 });
const archiveService = new PublicNoticeArchiveService({ seed: true });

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
  const idx = pathname.indexOf('/public-notice-archive');
  if (idx === -1) return '/';
  const sub = pathname.slice(idx + '/public-notice-archive'.length);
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
    try {
      const notices = archiveService.searchNotices({
        asOfDate: query.asOfDate || '',
        query: query.query || '',
        jurisdictionCode: query.jurisdictionCode || 'all',
        includeArchived: query.includeArchived !== 'false'
      });
      return res.status(200).json({ notices });
    } catch (err) {
      return res.status(400).json({ error: 'invalid_query', message: err.message });
    }
  }

  if (method === 'GET' && subRoute === '/audit-log') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const auth = authorizeArchiveEditor(actor);
    if (!auth.allowed) return res.status(403).json({ error: auth.reason });
    return res.status(200).json({ auditLog: archiveService.getAuditLog() });
  }

  if (method === 'POST' && subRoute === '/publish') {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: 'authentication_required' });
    const body = req.body || {};
    if (hasForbiddenArchivePII(body)) {
      return res.status(400).json({ error: 'pii_rejected', message: 'Notices must not contain personal PII.' });
    }
    try {
      const notice = archiveService.publishNotice({ ...body, actor });
      return res.status(201).json({ notice });
    } catch (err) {
      const status = err.message.startsWith('Unauthorized') ? 403 : 400;
      const code = err.message.includes('sourceFileUrl') ? 'invalid_source_url' : 'invalid_notice';
      return res.status(status).json({ error: status === 403 ? 'forbidden' : code, message: err.message });
    }
  }

  return res.status(405).json({ error: 'method_not_allowed' });
}

export function resetPublicNoticeArchiveForTesting() {
  const fresh = new PublicNoticeArchiveService({ seed: true });
  archiveService.notices = fresh.notices;
  archiveService.auditLog = [];
}

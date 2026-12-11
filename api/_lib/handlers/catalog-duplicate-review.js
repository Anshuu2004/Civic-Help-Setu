/* global process */
import {
  listDuplicateReviewCandidates,
  submitDuplicateReviewDecision,
  mergeDuplicateRecords,
  getDuplicateReviewAuditLog,
  authorizeDuplicateReviewer,
} from '../../../src/services/catalogDuplicateReviewService.js';
import { bearerToken } from '../firebaseToken.js';
import { resolveRole } from '../../../src/services/roleService.js';

const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 40;
const rateBuckets = new Map();

function getClientKey(req) {
  const fwd = req.headers?.['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
  return req.socket?.remoteAddress || 'local';
}

function isRateLimited(req) {
  const now = Date.now();
  const key = getClientKey(req);
  const bucket = rateBuckets.get(key) || { count: 0, resetAt: now + RATE_WINDOW_MS };
  if (now > bucket.resetAt) {
    bucket.count = 0;
    bucket.resetAt = now + RATE_WINDOW_MS;
  }
  bucket.count += 1;
  rateBuckets.set(key, bucket);
  return bucket.count > RATE_MAX;
}

/**
 * Who is calling, from a verified Clerk session token (#1973). The role and jurisdiction come from
 * the account's public metadata. Request headers such as `x-actor-role` and an `actor` in the body
 * are ignored: before #1973 anyone could send `x-actor-role: admin` and record or merge decisions.
 *
 * @returns {Promise<{ ok: true, actor: object } | { ok: false, status: number, error: string }>}
 */
export async function defaultVerifyDuplicateReviewer(req) {
  const token = bearerToken(req.headers || {});
  if (!token) return { ok: false, status: 401, error: 'Authentication required for duplicate review actions.' };

  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) return { ok: false, status: 503, error: 'Authentication service is not configured.' };

  try {
    const { verifyToken, createClerkClient } = await import('@clerk/backend');
    const claims = await verifyToken(token, { secretKey });
    const clerk = createClerkClient({ secretKey });
    const user = await clerk.users.getUser(claims.sub);
    const jurisdiction = user?.publicMetadata?.jurisdiction;
    return {
      ok: true,
      actor: {
        id: claims.sub,
        role: resolveRole(user?.publicMetadata),
        jurisdiction: typeof jurisdiction === 'string' && jurisdiction.trim() ? jurisdiction.trim() : undefined,
      },
    };
  } catch {
    return { ok: false, status: 401, error: 'Invalid or expired authentication token.' };
  }
}

function getActionPath(req) {
  const url = new URL(req.url || '/', 'http://localhost');
  const trimmed = url.pathname.replace(/^\/api\/catalog-duplicate-review\/?/, '').replace(/^\/+/, '');
  return { action: trimmed, searchParams: url.searchParams };
}

/**
 * Listing candidates is open (it shows catalogue data only). The audit log, review decisions and
 * merges need a verified reviewer; `verifyActor` can be replaced in tests.
 */
export function createCatalogDuplicateReviewHandler({ verifyActor = defaultVerifyDuplicateReviewer } = {}) {
  return async function handler(req, res) {
    if (isRateLimited(req)) {
      return res.status(429).json({ error: 'rate_limit_exceeded', message: 'Too many requests.' });
    }

    const method = (req.method || 'GET').toUpperCase();
    const { action, searchParams } = getActionPath(req);
    const needsReviewer = (method === 'GET' && action === 'audit-log') || method === 'POST';

    let actor = null;
    if (needsReviewer) {
      const verified = await verifyActor(req);
      if (!verified?.ok) {
        const status = verified?.status || 401;
        return res.status(status).json({
          error: status === 401 ? 'unauthorized' : status === 503 ? 'auth_unavailable' : 'forbidden',
          message: verified?.error || 'Authentication required for duplicate review actions.',
        });
      }
      actor = verified.actor;
    }

    try {
      if (method === 'GET' && action === 'audit-log') {
        const entries = getDuplicateReviewAuditLog({ actor });
        return res.status(200).json({ ok: true, count: entries.length, entries });
      }

      if (method === 'GET') {
        const thresholdParam = searchParams.get('threshold');
        const threshold = thresholdParam !== null ? Number(thresholdParam) : undefined;
        const statusFilter = searchParams.get('status') || 'ALL';
        const jurisdiction = searchParams.get('jurisdiction') || '';
        const search = searchParams.get('search') || '';
        const candidates = listDuplicateReviewCandidates({
          threshold,
          statusFilter,
          jurisdiction,
          search,
        });
        return res.status(200).json({ ok: true, count: candidates.length, candidates });
      }

      if (method === 'POST' && action === 'merge') {
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const auth = authorizeDuplicateReviewer(actor, body.jurisdiction || null);
        if (!auth.authorized) {
          return res.status(auth.status).json({ error: auth.status === 401 ? 'unauthorized' : 'forbidden', message: auth.error });
        }
        const result = mergeDuplicateRecords({
          pairId: body.pairId,
          primaryId: body.primaryId,
          secondaryId: body.secondaryId,
          services: Array.isArray(body.services) ? body.services : null,
          reports: Array.isArray(body.reports) ? body.reports : null,
          notes: body.notes,
          jurisdiction: body.jurisdiction || null,
          actor,
          confirmed: body.confirmed === true,
          persistToCatalog: false,
        });
        return res.status(200).json(result);
      }

      if (method === 'POST' && (action === 'review' || action === '')) {
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const auth = authorizeDuplicateReviewer(actor, body.jurisdiction || null);
        if (!auth.authorized) {
          return res.status(auth.status).json({ error: auth.status === 401 ? 'unauthorized' : 'forbidden', message: auth.error });
        }
        const result = submitDuplicateReviewDecision({
          pairId: body.pairId,
          decision: body.decision,
          notes: body.notes,
          jurisdiction: body.jurisdiction || null,
          actor,
          confirmed: body.confirmed !== undefined ? body.confirmed === true : true,
        });
        return res.status(200).json({ ok: true, ...result });
      }

      return res.status(405).json({ error: 'method_not_allowed' });
    } catch (err) {
      const status = err.status || 400;
      return res.status(status).json({
        error: err.code || (status === 401 ? 'unauthorized' : status === 403 ? 'forbidden' : 'bad_request'),
        message: err.message || 'Duplicate review request failed.',
      });
    }
  };
}

export default createCatalogDuplicateReviewHandler();

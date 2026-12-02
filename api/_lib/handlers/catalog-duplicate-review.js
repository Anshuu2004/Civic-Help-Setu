import {
  listDuplicateReviewCandidates,
  submitDuplicateReviewDecision,
  mergeDuplicateRecords,
  getDuplicateReviewAuditLog,
  authorizeDuplicateReviewer,
} from '../../../src/services/catalogDuplicateReviewService.js';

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

function getActor(req) {
  const role = req.headers?.['x-actor-role'] || req.body?.actor?.role;
  const jurisdiction = req.headers?.['x-actor-jurisdiction'] || req.body?.actor?.jurisdiction;
  return role ? { role: String(role), jurisdiction: jurisdiction ? String(jurisdiction) : undefined } : null;
}

function getActionPath(req) {
  const url = new URL(req.url || '/', 'http://localhost');
  const trimmed = url.pathname.replace(/^\/api\/catalog-duplicate-review\/?/, '').replace(/^\/+/, '');
  return { action: trimmed, searchParams: url.searchParams };
}

export default async function handler(req, res) {
  if (isRateLimited(req)) {
    return res.status(429).json({ error: 'rate_limit_exceeded', message: 'Too many requests.' });
  }

  const method = (req.method || 'GET').toUpperCase();
  const { action, searchParams } = getActionPath(req);
  const actor = getActor(req);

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
}

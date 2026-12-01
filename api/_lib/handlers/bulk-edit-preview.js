import {
  listCatalogServicesForBulkEdit,
  previewBulkCatalogEdit,
  applyBulkEditPreview,
  rollbackBulkEditBatch,
  getBulkEditAuditLog,
} from '../../../src/services/bulkEditPreviewService.js';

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
  return url.pathname.replace(/^\/api\/bulk-edit-preview\/?/, '').replace(/^\/+/, '');
}

export default async function handler(req, res) {
  if (isRateLimited(req)) {
    return res.status(429).json({ error: 'rate_limit_exceeded', message: 'Too many requests.' });
  }

  const method = (req.method || 'GET').toUpperCase();
  const actionPath = getActionPath(req);
  const actor = getActor(req);

  try {
    if (method === 'GET' && actionPath === 'audit-log') {
      const entries = getBulkEditAuditLog({ actor });
      return res.status(200).json({ ok: true, count: entries.length, entries });
    }

    if (method === 'GET') {
      const services = listCatalogServicesForBulkEdit();
      return res.status(200).json({ ok: true, count: services.length, services });
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    if (method === 'POST' && (actionPath === 'preview' || actionPath === '')) {
      const preview = previewBulkCatalogEdit({
        operations: body.operations,
        actor,
      });
      return res.status(200).json({ ok: true, ...preview });
    }

    if (method === 'POST' && actionPath === 'apply') {
      const result = applyBulkEditPreview({
        operations: body.operations,
        changeReason: body.changeReason,
        confirmed: body.confirmed,
        actor,
      });
      return res.status(200).json({ ok: true, ...result });
    }

    if (method === 'POST' && actionPath === 'rollback') {
      const result = rollbackBulkEditBatch({
        batchId: body.batchId,
        actor,
      });
      return res.status(200).json({ ok: true, ...result });
    }

    return res.status(405).json({ error: 'method_not_allowed' });
  } catch (err) {
    const status = err.status || 400;
    return res.status(status).json({
      error: err.code || (status === 401 ? 'unauthorized' : status === 403 ? 'forbidden' : status === 404 ? 'not_found' : 'bad_request'),
      message: err.message || 'Bulk edit preview request failed.',
    });
  }
}

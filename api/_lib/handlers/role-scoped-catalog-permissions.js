import {
  CATALOG_ROLE_MATRIX,
  evaluateCatalogPermission,
  applyScopedCatalogEdit,
  assignCatalogRoleScope,
  getCatalogPermissionAuditLog,
} from '../../../src/services/roleScopedCatalogPermissionService.js';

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
  const jurHeader = req.headers?.['x-actor-jurisdiction'];
  const jurisdictions = jurHeader
    ? String(jurHeader).split(',').map((s) => s.trim()).filter(Boolean)
    : req.body?.actor?.jurisdictions || (req.body?.actor?.jurisdiction ? [req.body.actor.jurisdiction] : []);
  return role ? { role: String(role), jurisdictions } : null;
}

function getActionPath(req) {
  const url = new URL(req.url || '/', 'http://localhost');
  return url.pathname.replace(/^\/api\/role-scoped-catalog-permissions\/?/, '').replace(/^\/+/, '');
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
      const entries = getCatalogPermissionAuditLog({ actor });
      return res.status(200).json({ ok: true, count: entries.length, entries });
    }

    if (method === 'GET') {
      return res.status(200).json({
        ok: true,
        roles: CATALOG_ROLE_MATRIX,
        actorEvaluation: actor ? evaluateCatalogPermission({ actor, action: 'edit' }) : null,
      });
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    if (method === 'POST' && actionPath === 'evaluate') {
      const result = evaluateCatalogPermission({
        actor,
        action: body.action || 'edit',
        targetJurisdiction: body.targetJurisdiction || null,
      });
      return res.status(result.status).json({ ok: result.allowed, ...result });
    }

    if (method === 'POST' && actionPath === 'assign') {
      const assignment = assignCatalogRoleScope({
        targetActorId: body.targetActorId,
        role: body.role,
        jurisdictions: body.jurisdictions || [],
        actor,
      });
      return res.status(200).json({ ok: true, assignment });
    }

    if (method === 'POST' && (actionPath === 'edit' || actionPath === '')) {
      const result = applyScopedCatalogEdit({
        serviceId: body.serviceId,
        updates: body.updates,
        action: body.action || 'edit',
        actor,
      });
      return res.status(200).json({ ok: true, ...result });
    }

    return res.status(405).json({ error: 'method_not_allowed' });
  } catch (err) {
    const status = err.status || 400;
    return res.status(status).json({
      error: err.code || (status === 401 ? 'unauthorized' : status === 403 ? 'forbidden' : status === 404 ? 'not_found' : 'bad_request'),
      message: err.message || 'Catalog permission request failed.',
    });
  }
}

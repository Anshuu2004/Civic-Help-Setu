import {
  queryOfflineServiceDirectory,
  syncOfflineServiceDirectoryCache,
  purgeOfflineServiceDirectoryCache,
} from '../../../src/services/offlineServiceDirectoryCacheService.js';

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
  return role ? { role: String(role) } : null;
}

function getActionPath(req) {
  const url = new URL(req.url || '/', 'http://localhost');
  const action = url.pathname.replace(/^\/api\/offline-directory-cache\/?/, '').replace(/^\/+/, '');
  return { action, searchParams: url.searchParams };
}

export default async function handler(req, res) {
  if (isRateLimited(req)) {
    return res.status(429).json({ error: 'rate_limit_exceeded', message: 'Too many requests.' });
  }

  const method = (req.method || 'GET').toUpperCase();
  const { action, searchParams } = getActionPath(req);
  const actor = getActor(req);

  try {
    if (method === 'GET') {
      const search = searchParams.get('search') || '';
      const jurisdiction = searchParams.get('jurisdiction') || 'all';
      const category = searchParams.get('category') || 'all';
      const result = queryOfflineServiceDirectory({ search, jurisdiction, category });
      return res.status(200).json({ ok: true, ...result });
    }

    if (method === 'POST' && action === 'sync') {
      const snapshot = syncOfflineServiceDirectoryCache({ actor, requireAdmin: true });
      return res.status(200).json({ ok: true, snapshot });
    }

    if (method === 'POST' && action === 'purge') {
      const result = purgeOfflineServiceDirectoryCache({ actor });
      return res.status(200).json({ ok: true, ...result });
    }

    return res.status(405).json({ error: 'method_not_allowed' });
  } catch (err) {
    const status = err.status || 400;
    return res.status(status).json({
      error: status === 401 ? 'unauthorized' : status === 403 ? 'forbidden' : 'bad_request',
      message: err.message || 'Offline directory cache request failed.',
    });
  }
}

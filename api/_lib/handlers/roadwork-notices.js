/* global process */
/**
 * api/_lib/handlers/roadwork-notices.js
 *
 * Serverless API for the roadwork schedule and diversion noticeboard (#2841):
 *   GET  /api/roadwork-notices/notices?ward=&q=&status=current|active|upcoming|expired|all   (public, published only)
 *   GET  /api/roadwork-notices/notices/:id                                                    (public, published only)
 *   POST /api/roadwork-notices/notices                       (signed in) suggest a notice; a moderator may publish
 *   GET  /api/roadwork-notices/moderation/queue              (admin) pending suggestions and expired notices
 *   POST /api/roadwork-notices/notices/:id/moderation        (admin) { action: confirm|correct|reject|close, reason, ... }
 *
 * Writes need a verified Clerk session. When no Clerk secret is configured (local development and
 * tests only) the x-user-role, x-user-id and x-user-jurisdiction headers are accepted; production
 * never reaches that branch.
 */

import { createRateLimiter, clientKey } from '../abuseGuard.js';
import { bearerToken } from '../firebaseToken.js';
import { resolveRole } from '../../../src/services/roleService.js';
import {
  SERVICE_VERSION,
  NoticeError,
  buildModerationQueue,
  createNotice,
  describeNotice,
  listWards,
  moderateNotice,
  searchNotices,
} from '../../../src/services/roadworkNoticeService.js';
import { getDefaultRoadworkNoticeStore } from '../roadworkNoticeStore.js';

const ID_SEGMENT = /^[a-z0-9][a-z0-9_-]{1,80}$/i;
const STATUS_FILTERS = ['current', 'active', 'upcoming', 'expired', 'all'];
const defaultRateLimiter = createRateLimiter({ limit: 60, windowMs: 60 * 1000 });
const defaultWriteLimiter = createRateLimiter({ limit: 10, windowMs: 60 * 1000 });
const MAX_BODY_CHARS = 8000;

const STATUS_BY_CODE = {
  VALIDATION_FAILED: 400,
  DUPLICATE_NOTICE: 409,
  ALREADY_REVIEWED: 409,
  FORBIDDEN: 403,
  OUT_OF_SCOPE: 403,
  NOT_FOUND: 404,
};

const header = (headers, name) => {
  const v = headers?.[name];
  return typeof v === 'string' ? v.trim() : '';
};

export async function defaultResolveActor(req) {
  const headers = req.headers || {};
  const secretKey = process.env.CLERK_SECRET_KEY;
  if (secretKey) {
    const token = bearerToken(headers);
    if (!token) return { ok: false, status: 401, error: 'Sign in to continue.' };
    try {
      const { verifyToken, createClerkClient } = await import('@clerk/backend');
      const claims = await verifyToken(token, { secretKey });
      const user = await createClerkClient({ secretKey }).users.getUser(claims.sub);
      const jurisdiction =
        typeof user?.publicMetadata?.jurisdiction === 'string' && user.publicMetadata.jurisdiction.trim()
          ? user.publicMetadata.jurisdiction.trim()
          : '*';
      return { ok: true, actor: { id: claims.sub, role: resolveRole(user?.publicMetadata), jurisdiction } };
    } catch {
      return { ok: false, status: 401, error: 'Your session could not be verified. Sign in again.' };
    }
  }
  if (process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production') {
    return { ok: false, status: 503, error: 'Authentication is not configured on this deployment.' };
  }
  const role = header(headers, 'x-user-role').toLowerCase();
  if (!role) return { ok: false, status: 401, error: 'Sign in to continue.' };
  return {
    ok: true,
    actor: {
      id: header(headers, 'x-user-id').slice(0, 80) || 'dev-user',
      role: role === 'admin' ? 'admin' : 'citizen',
      jurisdiction: header(headers, 'x-user-jurisdiction') || '*',
    },
  };
}

function parseBody(body) {
  let value = body;
  if (typeof value === 'string') {
    if (value.length > MAX_BODY_CHARS) return null;
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return JSON.stringify(value).length > MAX_BODY_CHARS ? null : value;
}

const queryOf = (req) => {
  const q = { ...(req.query || {}) };
  const url = req.url || '';
  const i = url.indexOf('?');
  if (i !== -1) {
    for (const [k, v] of new URLSearchParams(url.slice(i + 1))) if (!(k in q)) q[k] = v;
  }
  return q;
};

export function createRoadworkNoticesHandler({
  resolveActor = defaultResolveActor,
  getStore = async () => getDefaultRoadworkNoticeStore(),
  rateLimiter = defaultRateLimiter,
  writeLimiter = defaultWriteLimiter,
  now = () => new Date().toISOString(),
} = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json');

    const method = (req.method || 'GET').toUpperCase();
    const pathname = (req.url || '').split('?')[0];
    const segments = pathname.split('/').filter(Boolean);
    const rest = segments[0] === 'api' ? segments.slice(2) : segments.slice(1);
    const ip = clientKey(req.headers || {});

    const rate = ip ? rateLimiter.take(ip) : { allowed: true };
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      return res.status(429).json({ error: 'Too many requests. Try again shortly.', code: 'RATE_LIMITED' });
    }

    let store;
    try {
      store = await getStore();
    } catch {
      return res.status(503).json({ error: 'The roadwork noticeboard is unavailable. Try again later.', code: 'STORE_UNAVAILABLE' });
    }

    const stamp = now();
    const fail = (err) => {
      if (err instanceof NoticeError) {
        return res.status(STATUS_BY_CODE[err.code] || 400).json({ error: err.message, code: err.code, details: err.details });
      }
      return res.status(500).json({ error: 'Something went wrong. Try again.', code: 'INTERNAL' });
    };

    try {
      if (method === 'GET' && rest[0] === 'notices' && rest.length === 1) {
        const q = queryOf(req);
        if (q.status !== undefined && !STATUS_FILTERS.includes(q.status)) {
          return res.status(400).json({ error: `status must be one of: ${STATUS_FILTERS.join(', ')}.`, code: 'VALIDATION_FAILED' });
        }
        const all = await store.listNotices();
        const items = searchNotices(all, { ward: q.ward, query: q.q, status: q.status }, stamp);
        return res.status(200).json({ serviceVersion: SERVICE_VERSION, wards: listWards(all), count: items.length, notices: items });
      }

      if (method === 'GET' && rest[0] === 'notices' && rest.length === 2) {
        if (!ID_SEGMENT.test(rest[1])) return res.status(400).json({ error: 'Invalid notice id.', code: 'VALIDATION_FAILED' });
        const notice = await store.getNotice(rest[1]);
        if (!notice || notice.reviewStatus !== 'published') return res.status(404).json({ error: 'Notice not found.', code: 'NOT_FOUND' });
        return res.status(200).json({ serviceVersion: SERVICE_VERSION, notice: describeNotice(notice, stamp) });
      }

      if (method !== 'GET' && method !== 'POST') {
        res.setHeader('Allow', 'GET, POST');
        return res.status(405).json({ error: 'Method not allowed.', code: 'METHOD_NOT_ALLOWED' });
      }

      const auth = await resolveActor(req);
      if (!auth?.ok) return res.status(auth?.status || 401).json({ error: auth?.error || 'Sign in to continue.', code: 'AUTH_REQUIRED' });
      const actor = auth.actor;

      if (method === 'GET' && rest[0] === 'moderation' && rest[1] === 'queue' && rest.length === 2) {
        if (actor.role !== 'admin') return res.status(403).json({ error: 'Moderator role required.', code: 'FORBIDDEN' });
        const scope = String(actor.jurisdiction || '*').toLowerCase();
        const queue = buildModerationQueue(await store.listNotices(), stamp).filter((i) => scope === '*' || String(i.ward).toLowerCase() === scope);
        return res.status(200).json({ serviceVersion: SERVICE_VERSION, count: queue.length, items: queue });
      }

      if (method !== 'POST') return res.status(404).json({ error: 'Endpoint not found.', code: 'NOT_FOUND' });

      const wr = writeLimiter.take(`${actor.id}:${ip || 'none'}`);
      if (!wr.allowed) {
        res.setHeader('Retry-After', String(wr.retryAfterSeconds));
        return res.status(429).json({ error: 'You are sending changes too quickly. Wait a moment.', code: 'RATE_LIMITED' });
      }
      const body = parseBody(req.body);
      if (!body) return res.status(400).json({ error: 'Request body must be a JSON object under 8000 characters.', code: 'VALIDATION_FAILED' });

      if (rest[0] === 'notices' && rest.length === 1) {
        const notice = createNotice(await store.listNotices(), body, actor, { now: stamp });
        await store.saveNotice(notice);
        await store.appendAudit({ action: notice.reviewStatus === 'published' ? 'notice_published' : 'notice_suggested', actorRole: actor.role, noticeId: notice.id });
        return res.status(201).json({ serviceVersion: SERVICE_VERSION, status: notice.reviewStatus, notice: describeNotice(notice, stamp) });
      }

      if (rest[0] === 'notices' && rest.length === 3 && rest[2] === 'moderation' && ID_SEGMENT.test(rest[1] || '')) {
        const notice = await store.getNotice(rest[1]);
        if (!notice) return res.status(404).json({ error: 'Notice not found.', code: 'NOT_FOUND' });
        const next = moderateNotice(notice, body.action, actor, body, { now: stamp, existing: await store.listNotices() });
        await store.saveNotice(next);
        await store.appendAudit({ action: `notice_${body.action}`, actorRole: actor.role, noticeId: notice.id });
        return res.status(200).json({ serviceVersion: SERVICE_VERSION, notice: describeNotice(next, stamp) });
      }

      return res.status(404).json({ error: 'Endpoint not found.', code: 'NOT_FOUND' });
    } catch (err) {
      return fail(err);
    }
  };
}

export default createRoadworkNoticesHandler();

/* global process */
/**
 * api/_lib/handlers/water-point-locator.js
 *
 * Serverless API for the ward-wise drinking-water point locator (#2839):
 *   GET  /api/water-point-locator/points?ward=&q=&openNow=&accessible=&type=   (public, published only)
 *   GET  /api/water-point-locator/points/:id                                   (public, published only)
 *   POST /api/water-point-locator/points                  (signed in) suggest a point; moderator may publish
 *   POST /api/water-point-locator/points/:id/reports      (signed in) outage or working report
 *   GET  /api/water-point-locator/moderation/queue        (admin) pending suggestions and reports
 *   POST /api/water-point-locator/points/:id/moderation   (admin) { action: confirm|correct|reject, reason, ... }
 *   POST /api/water-point-locator/points/:id/reports/:reportId/moderation   (admin) { decision, reason }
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
  LocatorError,
  addStatusReport,
  buildModerationQueue,
  createPoint,
  describePoint,
  listWards,
  moderatePoint,
  moderateReport,
  reporterKeyFor,
  searchPoints,
} from '../../../src/services/waterPointLocatorService.js';
import { getDefaultWaterPointStore } from '../waterPointLocatorStore.js';

const ID_SEGMENT = /^[a-z0-9][a-z0-9_-]{1,80}$/i;
const defaultRateLimiter = createRateLimiter({ limit: 60, windowMs: 60 * 1000 });
const defaultWriteLimiter = createRateLimiter({ limit: 10, windowMs: 60 * 1000 });
const MAX_BODY_CHARS = 8000;

const STATUS_BY_CODE = {
  VALIDATION_FAILED: 400,
  DUPLICATE_POINT: 409,
  DUPLICATE_REPORT: 409,
  ALREADY_REVIEWED: 409,
  POINT_NOT_PUBLISHED: 409,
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

const flag = (v) => v === '1' || v === 'true' || v === true;

export function createWaterPointLocatorHandler({
  resolveActor = defaultResolveActor,
  getStore = async () => getDefaultWaterPointStore(),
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
      return res.status(503).json({ error: 'The water point register is unavailable. Try again later.', code: 'STORE_UNAVAILABLE' });
    }

    const stamp = now();
    const fail = (err) => {
      if (err instanceof LocatorError) {
        return res.status(STATUS_BY_CODE[err.code] || 400).json({ error: err.message, code: err.code, details: err.details });
      }
      return res.status(500).json({ error: 'Something went wrong. Try again.', code: 'INTERNAL' });
    };

    try {
      if (method === 'GET' && rest[0] === 'points' && rest.length === 1) {
        const q = queryOf(req);
        const points = await store.listPoints();
        const lat = Number(q.lat);
        const lng = Number(q.lng);
        const items = searchPoints(
          points,
          {
            ward: q.ward,
            query: q.q,
            openNow: flag(q.openNow),
            accessibleOnly: flag(q.accessible),
            sourceType: q.type,
            near: q.lat !== undefined && q.lng !== undefined && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null,
          },
          stamp
        );
        return res.status(200).json({ serviceVersion: SERVICE_VERSION, wards: listWards(points), count: items.length, points: items });
      }

      if (method === 'GET' && rest[0] === 'points' && rest.length === 2) {
        if (!ID_SEGMENT.test(rest[1])) return res.status(400).json({ error: 'Invalid water point id.', code: 'VALIDATION_FAILED' });
        const point = await store.getPoint(rest[1]);
        if (!point || point.reviewStatus !== 'published') return res.status(404).json({ error: 'Water point not found.', code: 'NOT_FOUND' });
        return res.status(200).json({ serviceVersion: SERVICE_VERSION, point: describePoint(point, stamp) });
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
        const queue = buildModerationQueue(await store.listPoints()).filter((i) => scope === '*' || String(i.ward).toLowerCase() === scope);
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

      if (rest[0] === 'points' && rest.length === 1) {
        const point = createPoint(await store.listPoints(), body, actor, { now: stamp });
        await store.savePoint(point);
        await store.appendAudit({ action: point.reviewStatus === 'published' ? 'point_published' : 'point_suggested', actorRole: actor.role, pointId: point.id });
        return res.status(201).json({ serviceVersion: SERVICE_VERSION, status: point.reviewStatus, point: describePoint(point, stamp) });
      }

      if (rest[0] === 'points' && ID_SEGMENT.test(rest[1] || '')) {
        const point = await store.getPoint(rest[1]);
        if (!point) return res.status(404).json({ error: 'Water point not found.', code: 'NOT_FOUND' });

        if (rest.length === 3 && rest[2] === 'reports') {
          const { point: next, report } = addStatusReport(point, body, reporterKeyFor(actor.id), { now: stamp });
          await store.savePoint(next);
          await store.appendAudit({ action: 'report_added', actorRole: actor.role, pointId: point.id });
          return res.status(201).json({ serviceVersion: SERVICE_VERSION, reportId: report.id, moderation: 'pending', point: describePoint(next, stamp) });
        }

        if (rest.length === 3 && rest[2] === 'moderation') {
          const next = moderatePoint(point, body.action, actor, body, { now: stamp, existingPoints: await store.listPoints() });
          await store.savePoint(next);
          await store.appendAudit({ action: `point_${body.action}`, actorRole: actor.role, pointId: point.id });
          return res.status(200).json({ serviceVersion: SERVICE_VERSION, point: describePoint(next, stamp) });
        }

        if (rest.length === 5 && rest[2] === 'reports' && rest[4] === 'moderation') {
          const next = moderateReport(point, rest[3], body.decision, actor, { now: stamp, reason: body.reason });
          await store.savePoint(next);
          await store.appendAudit({ action: `report_${body.decision}`, actorRole: actor.role, pointId: point.id });
          return res.status(200).json({ serviceVersion: SERVICE_VERSION, point: describePoint(next, stamp) });
        }
      }

      return res.status(404).json({ error: 'Endpoint not found.', code: 'NOT_FOUND' });
    } catch (err) {
      return fail(err);
    }
  };
}

export default createWaterPointLocatorHandler();

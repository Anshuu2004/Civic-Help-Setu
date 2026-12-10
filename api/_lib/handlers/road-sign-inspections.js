/* global process */
/**
 * api/_lib/handlers/road-sign-inspections.js
 *
 * Road-sign inspection workflow API (#2750). A thin HTTP layer over
 * src/services/roadSignInspectionWorkflowService.js, which reuses the road-sign
 * inventory core merged in #2881 (src/services/roadSignInventoryService.js).
 *
 *   GET  /api/road-sign-inspections                          health, storage and versions (public)
 *   GET  /api/road-sign-inspections/summary                   dashboard counts and the caller's role
 *   GET  /api/road-sign-inspections/segments                  road segments (location records)
 *   GET  /api/road-sign-inspections/inventory?segmentId=      signs in the inventory
 *   GET  /api/road-sign-inspections/inventory/match?lat=&lng=&signClass=&headingDeg=&accuracyM=
 *   GET  /api/road-sign-inspections/reports?status=&assetId=&limit=&cursor=
 *   POST /api/road-sign-inspections/reports                   record an inspection
 *   GET  /api/road-sign-inspections/reports/:id               one report with history and audit check
 *   POST /api/road-sign-inspections/reports/:id/review        approve | reject | correct
 *   GET  /api/road-sign-inspections/tasks?status=
 *   POST /api/road-sign-inspections/tasks/:id/status
 *   GET  /api/road-sign-inspections/inventory-changes?status=
 *   POST /api/road-sign-inspections/inventory-changes         propose an inventory change
 *   POST /api/road-sign-inspections/inventory-changes/:id/review
 *   GET  /api/road-sign-inspections/notifications
 *   POST /api/road-sign-inspections/notifications/:id/read
 *
 * Security:
 *  - Every route except health needs a Clerk session (Bearer token). The role comes
 *    only from Clerk publicMetadata: role "admin" is a supervisor; otherwise
 *    `roadSignRole` must be "inspector" or "supervisor". Everyone else gets 403.
 *  - Jurisdiction comes from publicMetadata.jurisdiction (for example "IN-KA").
 *    An admin without one sees every jurisdiction; inspectors and supervisors
 *    without one are refused.
 *  - The Clerk user id is never stored. The workflow gets a salted SHA-256 reference.
 *  - Mutations go through the dispatcher's CSRF / Origin checks (requestSecurity.js).
 *  - Per-address and per-person rate limits; request bodies over 16 KB are refused.
 */
import { createHash } from 'node:crypto';
import { createRateLimiter, clientKey } from '../abuseGuard.js';
import { bearerToken } from '../firebaseToken.js';
import { resolveRole } from '../../../src/services/roleService.js';
import { RULES_VERSION } from '../../../src/services/roadSignInventoryService.js';
import {
  STAFF_ROLES,
  WORKFLOW_VERSION,
  createRoadSignInspectionWorkflow,
  statusForErrorCode,
} from '../../../src/services/roadSignInspectionWorkflowService.js';
import { createSeedInventoryProvider } from '../../../src/data/roadSignSeedInventory.js';

export const SERVICE_NAME = 'road-sign-inspections';
const MAX_BODY_BYTES = 16 * 1024;
const ID_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;

const defaultRateLimiter = createRateLimiter({ limit: 120, windowMs: 60 * 1000 });
const defaultWriteLimiter = createRateLimiter({ limit: 30, windowMs: 60 * 1000 });
const defaultInventory = createSeedInventoryProvider();

/** Staff role for road signs from Clerk publicMetadata only. */
export function resolveRoadSignStaffRole(publicMetadata) {
  if (resolveRole(publicMetadata) === 'admin') return 'supervisor';
  const value = typeof publicMetadata?.roadSignRole === 'string' ? publicMetadata.roadSignRole.trim().toLowerCase() : '';
  return STAFF_ROLES.includes(value) ? value : 'citizen';
}

export function resolveRoadSignJurisdiction(publicMetadata) {
  const value = typeof publicMetadata?.jurisdiction === 'string' ? publicMetadata.jurisdiction.trim() : '';
  if (value) return value.slice(0, 32);
  return resolveRole(publicMetadata) === 'admin' ? '*' : '';
}

export async function defaultVerifyRoadSignActor(req) {
  const token = bearerToken(req.headers || {});
  if (!token) return { ok: false, status: 401, code: 'unauthenticated', error: 'Authentication required.' };
  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) return { ok: false, status: 503, code: 'auth_unavailable', error: 'Authentication service is not configured.' };
  try {
    const { verifyToken, createClerkClient } = await import('@clerk/backend');
    const claims = await verifyToken(token, { secretKey });
    const clerk = createClerkClient({ secretKey });
    const user = await clerk.users.getUser(claims.sub);
    return {
      ok: true,
      actorId: claims.sub,
      role: resolveRoadSignStaffRole(user?.publicMetadata),
      jurisdiction: resolveRoadSignJurisdiction(user?.publicMetadata),
    };
  } catch {
    return { ok: false, status: 401, code: 'unauthenticated', error: 'Invalid or expired authentication token.' };
  }
}

/** Salted SHA-256 reference so stored records never contain the Clerk user id. */
export function pseudonymousActorRef(actorId, salt = process.env.ROAD_SIGN_ACTOR_REF_SALT || 'civic-help-setu-road-sign-inspections') {
  return `act-${createHash('sha256').update(`${salt}|${String(actorId)}`).digest('hex').slice(0, 24)}`;
}

async function defaultGetStore() {
  const { getProductionRoadSignInspectionStore } = await import('../roadSignInspectionStore.js');
  return getProductionRoadSignInspectionStore();
}

function parseBody(body) {
  if (body === undefined || body === null || body === '') return { value: {} };
  if (typeof body === 'string') {
    if (body.length > MAX_BODY_BYTES) return { tooLarge: true };
    try {
      const parsed = JSON.parse(body);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? { value: parsed } : { invalid: true };
    } catch {
      return { invalid: true };
    }
  }
  if (typeof body !== 'object' || Array.isArray(body)) return { invalid: true };
  if (JSON.stringify(body).length > MAX_BODY_BYTES) return { tooLarge: true };
  return { value: body };
}

function routeParts(req) {
  const url = new URL(req.url || '/', 'http://localhost');
  const segments = url.pathname.split('/').filter(Boolean).map((s) => decodeURIComponent(s));
  const start = segments[0] === 'api' ? 2 : 1;
  const query = Object.fromEntries(url.searchParams.entries());
  for (const [key, value] of Object.entries(req.query || {})) {
    if (key !== 'path' && typeof value === 'string' && !(key in query)) query[key] = value;
  }
  return { rest: segments.slice(start), query };
}

function sendError(res, err) {
  const code = typeof err?.code === 'string' ? err.code : 'internal_error';
  const known = typeof err?.code === 'string' && err.name === 'RoadSignError';
  const status = known ? statusForErrorCode(code) : 500;
  const body = known
    ? { error: err.message, code, ...(Array.isArray(err.details) ? { details: err.details } : {}) }
    : { error: 'Internal error. Nothing was changed.', code: 'internal_error' };
  return res.status(status).json(body);
}

export function createRoadSignInspectionHandler({
  verifyActor = defaultVerifyRoadSignActor,
  getStore = defaultGetStore,
  getInventory = () => defaultInventory,
  rateLimiter = defaultRateLimiter,
  writeLimiter = defaultWriteLimiter,
  clock,
  actorSalt,
} = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json');
    const method = (req.method || 'GET').toUpperCase();
    const { rest, query } = routeParts(req);
    const path = rest.join('/');

    const ip = clientKey(req.headers || {});
    if (ip) {
      const rate = rateLimiter.take(`ip:${ip}`);
      if (!rate.allowed) {
        res.setHeader('Retry-After', String(rate.retryAfterSeconds));
        return res.status(429).json({ error: 'Too many requests.', code: 'rate_limited' });
      }
    }

    const inventory = getInventory();
    // A missing store leaves health working and makes every other route answer 503.
    const store = await Promise.resolve()
      .then(() => getStore())
      .catch(() => null);

    if (method === 'GET' && path === '') {
      return res.status(200).json({
        service: SERVICE_NAME,
        status: store ? 'healthy' : 'degraded',
        storage: store ? { kind: store.kind || 'custom', persistent: Boolean(store.persistent) } : { kind: 'unavailable', persistent: false },
        inventory: { id: inventory?.id || 'custom', synthetic: Boolean(inventory?.synthetic) },
        versions: { rules: RULES_VERSION, workflow: WORKFLOW_VERSION },
      });
    }

    const auth = await verifyActor(req);
    if (!auth?.ok) {
      return res.status(auth?.status || 401).json({ error: auth?.error || 'Authentication required.', code: auth?.code || 'unauthenticated' });
    }
    if (!STAFF_ROLES.includes(auth.role)) {
      return res.status(403).json({ error: 'An inspector or supervisor role is required.', code: 'forbidden' });
    }
    if (!store) {
      return res.status(503).json({ error: 'Inspection storage is not available. Nothing was saved.', code: 'storage_unavailable' });
    }

    const actor = {
      type: 'human',
      id: actorSalt === undefined ? pseudonymousActorRef(auth.actorId) : pseudonymousActorRef(auth.actorId, actorSalt),
      role: auth.role,
      jurisdiction: typeof auth.jurisdiction === 'string' ? auth.jurisdiction : '',
    };

    let body = {};
    if (method === 'POST') {
      const write = writeLimiter.take(`actor:${actor.id}`);
      if (!write.allowed) {
        res.setHeader('Retry-After', String(write.retryAfterSeconds));
        return res.status(429).json({ error: 'Too many changes. Wait a minute and try again.', code: 'rate_limited' });
      }
      const parsed = parseBody(req.body);
      if (parsed.tooLarge) return res.status(413).json({ error: 'Request body is too large.', code: 'body_too_large' });
      if (parsed.invalid) return res.status(400).json({ error: 'Request body must be a JSON object.', code: 'invalid_body' });
      body = parsed.value;
    } else if (method !== 'GET') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ error: 'Method not allowed.', code: 'method_not_allowed' });
    }

    const workflow = createRoadSignInspectionWorkflow({ store, inventory, ...(clock ? { clock } : {}) });
    const [first, id, action] = rest;
    if (rest.length > 3 || (id !== undefined && !ID_SEGMENT.test(id))) {
      return res.status(404).json({ error: 'Road-sign inspection endpoint not found.', code: 'not_found' });
    }

    try {
      if (method === 'GET') {
        if (path === 'summary') return res.status(200).json(await workflow.summary(actor));
        if (path === 'segments') return res.status(200).json(await workflow.listSegments(actor));
        if (path === 'inventory') return res.status(200).json(await workflow.listAssets(actor, { segmentId: query.segmentId }));
        if (path === 'inventory/match') return res.status(200).json(await workflow.locateSign(actor, query));
        if (path === 'reports') return res.status(200).json(await workflow.listReports(actor, query));
        if (first === 'reports' && id && !action) return res.status(200).json(await workflow.getReport(actor, id));
        if (path === 'tasks') return res.status(200).json(await workflow.listTasks(actor, query));
        if (path === 'inventory-changes') return res.status(200).json(await workflow.listChanges(actor, query));
        if (path === 'notifications') return res.status(200).json(await workflow.listNotifications(actor));
      } else {
        if (path === 'reports') {
          const result = await workflow.submitReport(actor, body);
          return res.status(result.duplicate ? 200 : 201).json(result);
        }
        if (first === 'reports' && action === 'review') return res.status(200).json(await workflow.reviewReport(actor, id, body));
        if (first === 'tasks' && action === 'status') return res.status(200).json(await workflow.updateTask(actor, id, body));
        if (path === 'inventory-changes') return res.status(201).json(await workflow.proposeChange(actor, body));
        if (first === 'inventory-changes' && action === 'review') return res.status(200).json(await workflow.reviewChange(actor, id, body));
        if (first === 'notifications' && action === 'read') return res.status(200).json(await workflow.markNotificationRead(actor, id));
      }
    } catch (err) {
      return sendError(res, err);
    }
    return res.status(404).json({ error: 'Road-sign inspection endpoint not found.', code: 'not_found' });
  };
}

export default createRoadSignInspectionHandler();

/* global process */
/**
 * api/_lib/handlers/toilet-inspections.js
 *
 * Public toilet inspection checklist and maintenance workflow API (#2746).
 * Thin HTTP adapter over src/services/toiletInspectionWorkflow.js, which applies the
 * rules of the merged inspection core (src/services/toiletInspectionService.js).
 *
 *   GET  /api/toilet-inspections                          health + checklist config (public, no records)
 *   GET  /api/toilet-inspections/me                       role, jurisdiction, permissions, storage mode
 *   GET  /api/toilet-inspections/facilities               facilities in jurisdiction (+ condition summary for view_all)
 *   GET  /api/toilet-inspections/facilities/:id/history   confirmed score history and current condition (view_all)
 *   GET  /api/toilet-inspections/inspections              ?status=&facilityId=&limit= (own only for inspectors)
 *   GET  /api/toilet-inspections/inspections/:id          one inspection with its tickets
 *   POST /api/toilet-inspections/inspections              submit a checklist (inspector, supervisor)
 *   POST /api/toilet-inspections/inspections/:id/review   confirm or correct, or reject (supervisor, not own)
 *   GET  /api/toilet-inspections/tickets                  ?status=&facilityId=&limit=
 *   POST /api/toilet-inspections/tickets/:id/status       in_progress or done (maintenance)
 *   GET  /api/toilet-inspections/notifications            in-app notifications for the caller
 *   GET  /api/toilet-inspections/audit-log                latest audit entries + chain check (auditor)
 *
 * Mutations reach this handler only through api/[...path].js, which applies the
 * CSRF / Origin / CORS policy (api/_lib/requestSecurity.js).
 */
import { createRateLimiter, clientKey } from '../abuseGuard.js';
import { bearerToken } from '../firebaseToken.js';
import { resolveRole } from '../../../src/services/roleService.js';
import { DEFAULT_SCORING } from '../../../src/services/toiletInspectionService.js';
import {
  CHECKLIST_SCHEMA_VERSION,
  DEMO_FACILITIES,
  checklistConfig,
  createToiletInspectionWorkflow,
  findPersonalData,
  pseudonymousActorRef,
  resolveInspectionJurisdiction,
  resolveInspectionRole,
} from '../../../src/services/toiletInspectionWorkflow.js';
import { getProductionToiletInspectionStore } from '../toiletInspectionStore.js';

const ID_SEGMENT = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_BODY_CHARS = 8000;
const defaultRateLimiter = createRateLimiter({ limit: 60, windowMs: 60 * 1000 });

const STATUS_BY_CODE = Object.freeze({
  forbidden: 403,
  wrong_jurisdiction: 403,
  self_review_not_allowed: 403,
  staff_role_required: 403,
  not_found: 404,
  conflict: 409,
  already_reviewed: 409,
  bad_state: 409,
  no_change: 409,
});

/** Verified Clerk session plus server-side metadata. UI role selectors are never trusted. */
export async function defaultVerifyToiletInspectionActor(req) {
  const token = bearerToken(req.headers || {});
  if (!token) return { ok: false, status: 401, error: 'authentication_required' };
  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) return { ok: false, status: 503, error: 'authentication_not_configured' };
  try {
    const { verifyToken, createClerkClient } = await import('@clerk/backend');
    const claims = await verifyToken(token, { secretKey });
    if (typeof claims.sub !== 'string' || !claims.sub) return { ok: false, status: 401, error: 'invalid_token' };
    const user = await createClerkClient({ secretKey }).users.getUser(claims.sub);
    const appRole = resolveRole(user?.publicMetadata);
    return {
      ok: true,
      actorId: claims.sub,
      inspectionRole: resolveInspectionRole(user?.publicMetadata, appRole),
      jurisdiction: resolveInspectionJurisdiction(user?.publicMetadata, appRole),
    };
  } catch {
    return { ok: false, status: 401, error: 'invalid_token' };
  }
}

function parseBody(body) {
  if (body === undefined || body === null || body === '') return {};
  if (typeof body === 'string') {
    if (body.length > MAX_BODY_CHARS) return null;
    try {
      const parsed = JSON.parse(body);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  if (typeof body !== 'object' || Array.isArray(body)) return null;
  return JSON.stringify(body).length > MAX_BODY_CHARS ? null : body;
}

function parseUrl(req) {
  const url = String(req.url || '');
  const [pathname, search = ''] = url.split('?');
  const segments = pathname.split('/').filter(Boolean);
  const start = segments.indexOf('toilet-inspections');
  const rest = start === -1 ? [] : segments.slice(start + 1);
  const query = {};
  for (const [k, v] of new URLSearchParams(search)) query[k] = v;
  for (const [k, v] of Object.entries(req.query || {})) if (k !== 'path' && typeof v === 'string') query[k] = v;
  return { rest, query };
}

function send(res, result, okStatus = 200) {
  if (result && result.ok) return res.status(okStatus).json(result);
  const code = (result && result.code) || 'request_failed';
  const status = STATUS_BY_CODE[code] || 400;
  return res.status(status).json({ ok: false, code, error: code, ...(Array.isArray(result?.errors) ? { errors: result.errors.slice(0, 10) } : {}) });
}

export function createToiletInspectionsHandler({
  verifyActor = defaultVerifyToiletInspectionActor,
  getStore = getProductionToiletInspectionStore,
  rateLimiter = defaultRateLimiter,
  facilities = DEMO_FACILITIES,
  scoring = DEFAULT_SCORING,
  now,
  nowMs,
} = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    const method = String(req.method || 'GET').toUpperCase();
    const { rest, query } = parseUrl(req);

    const rate = rateLimiter.take(clientKey(req.headers || {}) || 'unknown');
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      return res.status(429).json({ ok: false, code: 'rate_limited', error: 'rate_limited' });
    }

    if (method !== 'GET' && method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ ok: false, code: 'method_not_allowed', error: 'method_not_allowed' });
    }
    if (rest.some((s) => !ID_SEGMENT.test(s))) return res.status(400).json({ ok: false, code: 'invalid_path', error: 'invalid_path' });

    if (method === 'GET' && rest.length === 0) {
      // Health and checklist config only: no records, no auth needed.
      return res.status(200).json({
        ok: true, service: 'toilet-inspections', status: 'healthy', schemaVersion: CHECKLIST_SCHEMA_VERSION,
        checklist: checklistConfig(scoring), scoring,
      });
    }

    const auth = await verifyActor(req);
    if (!auth || !auth.ok) {
      const error = (auth && auth.error) || 'authentication_required';
      return res.status((auth && auth.status) || 401).json({ ok: false, code: error, error });
    }
    if (!auth.inspectionRole) return res.status(403).json({ ok: false, code: 'staff_role_required', error: 'staff_role_required' });
    const actor = { ref: pseudonymousActorRef(auth.actorId), role: auth.inspectionRole, jurisdiction: auth.jurisdiction || '' };

    let body = {};
    if (method === 'POST') {
      body = parseBody(req.body);
      if (!body) return res.status(400).json({ ok: false, code: 'invalid_body', error: 'invalid_body' });
      if (findPersonalData(body).length) return res.status(400).json({ ok: false, code: 'personal_data_rejected', error: 'personal_data_rejected' });
    }

    let store;
    try {
      store = await getStore();
    } catch {
      return res.status(503).json({ ok: false, code: 'storage_unavailable', error: 'storage_unavailable' });
    }
    const workflow = createToiletInspectionWorkflow({ store, facilities, scoring, ...(now ? { now } : {}), ...(nowMs ? { nowMs } : {}) });
    const [a, b, c] = rest;

    try {
      if (method === 'GET') {
        if (a === 'me' && rest.length === 1) return send(res, await workflow.whoami(actor));
        if (a === 'facilities' && rest.length === 1) return send(res, await workflow.listFacilities(actor));
        if (a === 'facilities' && rest.length === 3 && c === 'history') return send(res, await workflow.facilityHistory(actor, b));
        if (a === 'inspections' && rest.length === 1) return send(res, await workflow.listInspections(actor, query));
        if (a === 'inspections' && rest.length === 2) return send(res, await workflow.getInspection(actor, b));
        if (a === 'tickets' && rest.length === 1) return send(res, await workflow.listTickets(actor, query));
        if (a === 'notifications' && rest.length === 1) return send(res, await workflow.listNotifications(actor, query));
        if (a === 'audit-log' && rest.length === 1) return send(res, await workflow.auditLog(actor, query));
      } else {
        if (a === 'inspections' && rest.length === 1) {
          const result = await workflow.submit(actor, body);
          return send(res, result, result.duplicate ? 200 : 201);
        }
        if (a === 'inspections' && rest.length === 3 && c === 'review') return send(res, await workflow.review(actor, b, body));
        if (a === 'tickets' && rest.length === 3 && c === 'status') return send(res, await workflow.updateTicket(actor, b, body));
      }
    } catch {
      return res.status(503).json({ ok: false, code: 'storage_unavailable', error: 'storage_unavailable' });
    }
    return res.status(404).json({ ok: false, code: 'not_found', error: 'not_found' });
  };
}

export default createToiletInspectionsHandler();

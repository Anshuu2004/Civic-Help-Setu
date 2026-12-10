/* global process */
/**
 * api/_lib/handlers/duplicate-grievances.js
 *
 * Cross-channel complaint intake and duplicate review API (#2753). Thin HTTP adapter over
 * src/services/duplicateGrievanceWorkflow.js, which applies the rules of the merged core
 * (src/services/semanticDuplicateGrievanceService.js, PR #2870).
 *
 *   GET  /api/duplicate-grievances                              public: channels, wards, assets, constraints, retention, storage
 *   GET  /api/duplicate-grievances/track/:code?lang=            public: status by tracking code (no text)
 *   GET  /api/duplicate-grievances/me                           role, wards, permissions, storage mode
 *   POST /api/duplicate-grievances/complaints                   file: citizen (web, mobile) or staff (email_import, call_centre)
 *   GET  /api/duplicate-grievances/complaints?ward=&limit=      staff: complaints in their wards
 *   GET  /api/duplicate-grievances/complaints/mine              citizen: own complaints with link status
 *   POST /api/duplicate-grievances/complaints/claim             citizen: add a staff-entered complaint by tracking code
 *   POST /api/duplicate-grievances/complaints/:id/correct       citizen owner: correction, then detection runs again
 *   POST /api/duplicate-grievances/complaints/:id/recheck       reviewer, supervisor: run detection again
 *   GET  /api/duplicate-grievances/queue?status=&ward=&band=&lang=   reviewer, supervisor: pairs with explanation and constraints
 *   GET  /api/duplicate-grievances/appeals?ward=&lang=          reviewer, supervisor: open appeals
 *   GET  /api/duplicate-grievances/pairs/:id?lang=              reviewer, supervisor: pair, history and confirmed groups
 *   POST /api/duplicate-grievances/pairs/:id/decision           reviewer, supervisor: { decision: confirm|reject, reason }
 *   POST /api/duplicate-grievances/pairs/:id/undo               reviewer, supervisor: { reason }
 *   POST /api/duplicate-grievances/pairs/:id/appeal             citizen party: { complaintId, reason }
 *   POST /api/duplicate-grievances/pairs/:id/appeal-resolution  another reviewer: { outcome: upheld|reversed, reason }
 *   GET  /api/duplicate-grievances/notifications?lang=          citizen: in-app notifications, translated
 *   POST /api/duplicate-grievances/notifications/:id/read       citizen: mark read
 *   GET  /api/duplicate-grievances/audit-log?limit=             supervisor, auditor: entries + chain check
 *   POST /api/duplicate-grievances/retention/run                supervisor: retention enforcement batch
 *
 * Mutations reach this handler only through api/[...path].js, which applies the CSRF /
 * Origin / CORS policy (api/_lib/requestSecurity.js). Roles and wards come only from
 * server-side Clerk publicMetadata (grievanceRole, grievanceWards or jurisdiction).
 */
import { createRateLimiter, clientKey } from '../abuseGuard.js';
import { bearerToken } from '../firebaseToken.js';
import { resolveRole } from '../../../src/services/roleService.js';
import { DEFAULT_CONFIG, MODEL_VERSION, RULE_VERSION } from '../../../src/services/semanticDuplicateGrievanceService.js';
import {
  CITIZEN_CHANNELS,
  DEFAULT_RETENTION,
  DEFAULT_WORKFLOW_OPTIONS,
  NOTIFICATION_CODES,
  STAFF_CHANNELS,
  WORKFLOW_VERSION,
  createDuplicateGrievanceWorkflow,
  findPersonalData,
  matchingConstraints,
  pseudonymousRef,
  resolveGrievanceJurisdiction,
  resolveGrievanceRole,
  resolveRefSalt,
} from '../../../src/services/duplicateGrievanceWorkflow.js';
import { COMPLAINT_LANGUAGES, GRIEVANCE_UI_LANGUAGES } from '../../../src/data/duplicateGrievanceStrings.js';
import { DEMO_GRIEVANCE_ASSETS, DEMO_GRIEVANCE_WARDS, GRIEVANCE_CATEGORIES } from '../../../src/data/duplicateGrievanceWards.js';
import { getProductionDuplicateGrievanceStore } from '../duplicateGrievanceStore.js';

const SERVICE = 'duplicate-grievances';
const SEGMENT_RE = /^[A-Za-z0-9_-]{1,80}$/;
const MAX_BODY_CHARS = 8000;

const STATUS_BY_CODE = Object.freeze({
  forbidden: 403,
  wrong_jurisdiction: 403,
  no_jurisdiction: 403,
  not_found: 404,
  conflict: 409,
  bad_state: 409,
  stale_version: 409,
  already_claimed: 409,
  no_change: 409,
  too_many_corrections: 409,
});

/** Verified Clerk session plus server-side metadata. Roles in the request body are never read. */
export async function defaultVerifyGrievanceActor(req) {
  const token = bearerToken(req.headers || {});
  if (!token) return { ok: false, status: 401, error: 'authentication_required' };
  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) return { ok: false, status: 503, error: 'authentication_not_configured' };
  try {
    const { verifyToken, createClerkClient } = await import('@clerk/backend');
    const claims = await verifyToken(token, { secretKey });
    if (typeof claims.sub !== 'string' || !claims.sub) return { ok: false, status: 401, error: 'invalid_token' };
    const user = await createClerkClient({ secretKey }).users.getUser(claims.sub);
    const meta = user?.publicMetadata || {};
    const appRole = resolveRole(meta);
    const grievanceRole = resolveGrievanceRole(meta, appRole);
    return { ok: true, actorId: claims.sub, grievanceRole, jurisdiction: resolveGrievanceJurisdiction(meta, grievanceRole, appRole) };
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
  const [pathname, search = ''] = String(req.url || '').split('?');
  const segments = pathname.split('/').filter(Boolean);
  const start = segments.indexOf(SERVICE);
  const rest = start === -1 ? [] : segments.slice(start + 1);
  const query = {};
  for (const [k, v] of new URLSearchParams(search)) query[k] = v;
  for (const [k, v] of Object.entries(req.query || {})) if (k !== 'path' && typeof v === 'string') query[k] = v;
  return { rest, query };
}

function send(res, result, okStatus = 200) {
  if (result && result.ok) return res.status(okStatus).json(result);
  const code = (result && result.code) || 'request_failed';
  return res.status(STATUS_BY_CODE[code] || 400).json({ ok: false, code, error: code, ...(Array.isArray(result?.errors) ? { errors: result.errors.slice(0, 10) } : {}) });
}

const plain = (res, status, code, extra = {}) => res.status(status).json({ ok: false, code, error: code, ...extra });

export function createDuplicateGrievancesHandler({
  verifyActor = defaultVerifyGrievanceActor,
  getStore = getProductionDuplicateGrievanceStore,
  rateLimiter = createRateLimiter({ limit: 60, windowMs: 60 * 1000 }),
  trackLimiter = createRateLimiter({ limit: 20, windowMs: 10 * 60 * 1000 }),
  intakeLimiter = createRateLimiter({ limit: 20, windowMs: 60 * 60 * 1000 }),
  wards = DEMO_GRIEVANCE_WARDS,
  assets = DEMO_GRIEVANCE_ASSETS,
  config = {},
  retention = {},
  refSalt,
  nowMs = () => Date.now(),
} = {}) {
  const cfg = { ...DEFAULT_CONFIG, ...config, weights: { ...DEFAULT_CONFIG.weights, ...(config.weights || {}) } };
  const keep = { ...DEFAULT_RETENTION, ...retention };

  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    const method = String(req.method || 'GET').toUpperCase();
    const { rest, query } = parseUrl(req);
    const ip = clientKey(req.headers || {}) || 'unknown';

    const rate = rateLimiter.take(ip);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      return plain(res, 429, 'rate_limited');
    }
    if (method !== 'GET' && method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return plain(res, 405, 'method_not_allowed');
    }
    if (rest.some((s) => !SEGMENT_RE.test(s))) return plain(res, 400, 'invalid_path');

    // The salt protects account references and tracking codes. Missing or short in production: fail closed.
    const salt = refSalt !== undefined ? refSalt : resolveRefSalt(process.env || {});
    const saltOk = typeof salt === 'string' && salt.length >= 16;

    if (method === 'GET' && rest.length === 0) {
      let storage = { available: false, mode: null };
      try {
        const store = await getStore();
        storage = { available: true, mode: store.mode };
      } catch {
        // reported through storage.available
      }
      return res.status(200).json({
        ok: true,
        service: SERVICE,
        status: saltOk && storage.available ? 'healthy' : 'unavailable',
        configured: saltOk,
        workflowVersion: WORKFLOW_VERSION,
        modelVersion: MODEL_VERSION,
        ruleVersion: RULE_VERSION,
        channels: { citizen: CITIZEN_CHANNELS, staff: STAFF_CHANNELS },
        wards: wards.map((w) => ({ id: w.id, label: w.label })),
        assets: assets.map((a) => ({ id: a.id, ward: a.ward, category: a.category, label: a.label })),
        categories: GRIEVANCE_CATEGORIES,
        complaintLanguages: COMPLAINT_LANGUAGES,
        uiLanguages: GRIEVANCE_UI_LANGUAGES,
        notificationCodes: NOTIFICATION_CODES,
        constraints: matchingConstraints(cfg, DEFAULT_WORKFLOW_OPTIONS),
        retention: keep,
        storage,
      });
    }

    if (!saltOk) return plain(res, 503, 'service_not_configured');

    let store;
    try {
      store = await getStore();
    } catch {
      return plain(res, 503, 'storage_unavailable');
    }
    const workflow = createDuplicateGrievanceWorkflow({ store, salt, wards, assets, config: cfg, retention: keep, nowMs });
    const [a, b, c] = rest;

    try {
      if (method === 'GET' && a === 'track' && rest.length === 2) {
        const limit = trackLimiter.take(ip);
        if (!limit.allowed) {
          res.setHeader('Retry-After', String(limit.retryAfterSeconds));
          return plain(res, 429, 'rate_limited');
        }
        return send(res, await workflow.track(b, { lang: query.lang }));
      }

      const auth = await verifyActor(req);
      if (!auth || !auth.ok) {
        const error = (auth && auth.error) || 'authentication_required';
        return plain(res, (auth && auth.status) || 401, error);
      }
      const actor = { ref: pseudonymousRef(auth.actorId, salt), role: auth.grievanceRole || 'citizen', jurisdiction: auth.jurisdiction || [] };

      let body = {};
      if (method === 'POST') {
        body = parseBody(req.body);
        if (!body) return plain(res, 400, 'invalid_body');
        if (findPersonalData(body).length) return plain(res, 400, 'personal_data_rejected');
      }

      if (method === 'GET') {
        if (a === 'me' && rest.length === 1) return send(res, workflow.whoami(actor));
        if (a === 'complaints' && rest.length === 1) return send(res, await workflow.listComplaints(actor, query));
        if (a === 'complaints' && rest.length === 2 && b === 'mine') return send(res, await workflow.myComplaints(actor));
        if (a === 'queue' && rest.length === 1) return send(res, await workflow.reviewQueue(actor, query));
        if (a === 'appeals' && rest.length === 1) return send(res, await workflow.listAppeals(actor, query));
        if (a === 'pairs' && rest.length === 2) return send(res, await workflow.getPair(actor, b, query));
        if (a === 'notifications' && rest.length === 1) return send(res, await workflow.notifications(actor, query));
        if (a === 'audit-log' && rest.length === 1) return send(res, await workflow.auditLog(actor, query));
      } else {
        if (a === 'complaints' && rest.length === 1) {
          if (actor.role === 'citizen') {
            const limit = intakeLimiter.take(actor.ref);
            if (!limit.allowed) {
              res.setHeader('Retry-After', String(limit.retryAfterSeconds));
              return plain(res, 429, 'rate_limited');
            }
          }
          const result = await workflow.fileComplaint(actor, body);
          return send(res, result, result.ok && !result.duplicate ? 201 : 200);
        }
        if (a === 'complaints' && rest.length === 2 && b === 'claim') return send(res, await workflow.claimComplaint(actor, body));
        if (a === 'complaints' && rest.length === 3 && c === 'correct') return send(res, await workflow.correctComplaint(actor, b, body));
        if (a === 'complaints' && rest.length === 3 && c === 'recheck') return send(res, await workflow.recheck(actor, b));
        if (a === 'pairs' && rest.length === 3) {
          if (c === 'decision') return send(res, await workflow.decide(actor, b, body));
          if (c === 'undo') return send(res, await workflow.undo(actor, b, body));
          if (c === 'appeal') return send(res, await workflow.appeal(actor, b, body));
          if (c === 'appeal-resolution') return send(res, await workflow.resolveAppeal(actor, b, body));
        }
        if (a === 'notifications' && rest.length === 3 && c === 'read') return send(res, await workflow.markNotificationRead(actor, b));
        if (a === 'retention' && rest.length === 2 && b === 'run') return send(res, await workflow.runRetention(actor));
      }
    } catch {
      return plain(res, 503, 'storage_unavailable');
    }
    return plain(res, 404, 'not_found');
  };
}

export default createDuplicateGrievancesHandler();

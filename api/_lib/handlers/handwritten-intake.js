/* global process */
/**
 * api/_lib/handlers/handwritten-intake.js
 *
 * Sync API for handwritten applications digitised at civic counters (#2756). A thin HTTP
 * layer over src/services/handwrittenIntakeWorkflow.js, which checks payloads built with the
 * counter intake core merged in #2901 (src/services/handwrittenCounterIntakeService.js).
 *
 *   GET  /api/handwritten-intake                      health, form layouts, disclaimer (public, no records)
 *   GET  /api/handwritten-intake/me                   role, office, permissions, storage mode
 *   POST /api/handwritten-intake/records              submit one completed record (idempotent by intakeId)
 *   GET  /api/handwritten-intake/records/:intakeId    status of one record (no values)
 *   GET  /api/handwritten-intake/records              recent records of the office (supervisor, no values)
 *   POST /api/handwritten-intake/records/:intakeId/delete   delete the values of a record (supervisor)
 *   POST /api/handwritten-intake/retention/run        delete the values of records past retention (supervisor)
 *   GET  /api/handwritten-intake/audit-log            value-free audit chain and its check (supervisor)
 *
 * Security:
 *  - Every route but health needs a Clerk session (Bearer token). The role comes only from
 *    publicMetadata.counterIntakeRole (`counter_staff` | `supervisor`; an app admin is a
 *    supervisor) and the office from publicMetadata.counterOfficeId (an admin covers all).
 *  - Records are only accepted for the caller's office.
 *  - Clerk ids are never stored: staff are a salted SHA-256 reference. The salt
 *    HANDWRITTEN_INTAKE_ACTOR_SALT must be set (16+ characters) in production and preview,
 *    otherwise every authenticated route answers 503.
 *  - Idempotency uses the intakeId in the body and the record store, not the dispatcher's
 *    generic Idempotency-Key cache: that cache replays 4xx answers such as an expired
 *    session (401), which would block a retry after the staff member signs in again.
 *  - Mutations reach this handler through api/[...path].js, which applies the CSRF, Origin
 *    and CORS policy. Responses are `no-store`. 60 requests a minute per client, 64 KB bodies.
 */
import { createHash } from 'node:crypto';
import { createRateLimiter, clientKey } from '../abuseGuard.js';
import { bearerToken } from '../firebaseToken.js';
import { resolveRole } from '../../../src/services/roleService.js';
import { DISCLAIMER, SERVICE_VERSION } from '../../../src/services/handwrittenCounterIntakeService.js';
import {
  DEFAULT_RETENTION_DAYS,
  INTAKE_WORKFLOW_VERSION,
  MAX_SUBMISSION_CHARS,
  createHandwrittenIntakeWorkflow,
  listIntakeForms,
  resolveIntakeOffice,
  resolveIntakeRole,
} from '../../../src/services/handwrittenIntakeWorkflow.js';
import { getProductionHandwrittenIntakeStore } from '../handwrittenIntakeStore.js';

export const SERVICE_NAME = 'handwritten-intake';
const ID_SEGMENT = /^[A-Za-z0-9_-]{1,64}$/;
const MIN_SALT_LENGTH = 16;
const DEV_ACTOR_SALT = 'handwritten-intake-dev-salt-set-HANDWRITTEN_INTAKE_ACTOR_SALT';
const defaultRateLimiter = createRateLimiter({ limit: 60, windowMs: 60 * 1000 });

const STATUS_BY_CODE = Object.freeze({
  forbidden: 403,
  staff_role_required: 403,
  office_required: 403,
  wrong_office: 403,
  not_found: 404,
  idempotency_conflict: 409,
});

const isDeployedEnv = (env) => env.NODE_ENV === 'production' || env.VERCEL_ENV === 'production' || env.VERCEL_ENV === 'preview';

/** The salt, or null when it must not be used (missing in production/preview, or too short). */
export function resolveActorSalt(env = process.env || {}) {
  const salt = typeof env.HANDWRITTEN_INTAKE_ACTOR_SALT === 'string' ? env.HANDWRITTEN_INTAKE_ACTOR_SALT : '';
  if (salt) return salt.length >= MIN_SALT_LENGTH ? salt : null;
  return isDeployedEnv(env) ? null : DEV_ACTOR_SALT;
}

export function resolveRetentionDays(env = process.env || {}) {
  const n = Number.parseInt(env.HANDWRITTEN_INTAKE_RETENTION_DAYS, 10);
  return Number.isInteger(n) && n >= 1 && n <= 3650 ? n : DEFAULT_RETENTION_DAYS;
}

/** Salted SHA-256 reference, so stored records and audit entries never hold the Clerk user id. */
export function pseudonymousActorRef(actorId, salt) {
  return `stf-${createHash('sha256').update(`${salt}|${String(actorId)}`).digest('hex').slice(0, 24)}`;
}

/** Verified Clerk session plus server-side metadata. Roles sent by the browser are never trusted. */
export async function defaultVerifyIntakeActor(req) {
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
      role: resolveIntakeRole(user?.publicMetadata, appRole),
      officeId: resolveIntakeOffice(user?.publicMetadata, appRole),
    };
  } catch {
    return { ok: false, status: 401, error: 'invalid_token' };
  }
}

function parseBody(body) {
  if (body === undefined || body === null || body === '') return { value: {} };
  if (typeof body === 'string') {
    if (body.length > MAX_SUBMISSION_CHARS) return { tooLarge: true };
    try {
      const parsed = JSON.parse(body);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? { value: parsed } : { invalid: true };
    } catch {
      return { invalid: true };
    }
  }
  if (typeof body !== 'object' || Array.isArray(body)) return { invalid: true };
  if (JSON.stringify(body).length > MAX_SUBMISSION_CHARS) return { tooLarge: true };
  return { value: body };
}

function parseUrl(req) {
  const [pathname, search = ''] = String(req.url || '').split('?');
  const segments = pathname.split('/').filter(Boolean);
  const start = segments.indexOf(SERVICE_NAME);
  const rest = start === -1 ? [] : segments.slice(start + 1);
  const query = {};
  for (const [k, v] of new URLSearchParams(search)) query[k] = v;
  for (const [k, v] of Object.entries(req.query || {})) if (k !== 'path' && typeof v === 'string') query[k] = v;
  return { rest, query };
}

const fail = (res, status, code) => res.status(status).json({ ok: false, code, error: code });

function send(res, result, okStatus = 200) {
  if (result && result.ok) return res.status(okStatus).json(result);
  const code = (result && result.code) || 'request_failed';
  return res.status(STATUS_BY_CODE[code] || 400).json({ ok: false, code, error: code, ...(Array.isArray(result?.errors) ? { errors: result.errors.slice(0, 20) } : {}) });
}

export function createHandwrittenIntakeHandler({
  verifyActor = defaultVerifyIntakeActor,
  getStore = getProductionHandwrittenIntakeStore,
  rateLimiter = defaultRateLimiter,
  env = null,
  nowMs,
} = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    const environment = env || process.env || {};
    const method = String(req.method || 'GET').toUpperCase();
    const { rest, query } = parseUrl(req);

    const rate = rateLimiter.take(clientKey(req.headers || {}) || 'unknown');
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      return fail(res, 429, 'rate_limited');
    }
    if (method !== 'GET' && method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return fail(res, 405, 'method_not_allowed');
    }
    if (rest.some((s) => !ID_SEGMENT.test(s))) return fail(res, 400, 'invalid_path');

    if (method === 'GET' && rest.length === 0) {
      return res.status(200).json({
        ok: true,
        service: SERVICE_NAME,
        status: 'healthy',
        version: INTAKE_WORKFLOW_VERSION,
        serviceVersion: SERVICE_VERSION,
        disclaimer: DISCLAIMER,
        retentionDays: resolveRetentionDays(environment),
        recogniser: 'none',
        forms: listIntakeForms(),
      });
    }

    const auth = await verifyActor(req);
    if (!auth || !auth.ok) return fail(res, (auth && auth.status) || 401, (auth && auth.error) || 'authentication_required');
    if (!auth.role) return fail(res, 403, 'staff_role_required');
    const salt = resolveActorSalt(environment);
    if (!salt) return fail(res, 503, 'actor_salt_not_configured');
    const actor = { ref: pseudonymousActorRef(auth.actorId, salt), role: auth.role, officeId: auth.officeId || '' };

    let body = {};
    if (method === 'POST') {
      const parsed = parseBody(req.body);
      if (parsed.tooLarge) return fail(res, 413, 'body_too_large');
      if (parsed.invalid) return fail(res, 400, 'invalid_body');
      body = parsed.value;
    }

    let store;
    try {
      store = await getStore();
    } catch {
      return fail(res, 503, 'storage_unavailable');
    }
    const workflow = createHandwrittenIntakeWorkflow({ store, retentionDays: resolveRetentionDays(environment), ...(nowMs ? { nowMs } : {}) });
    const [a, b, c] = rest;

    try {
      if (method === 'GET') {
        if (a === 'me' && rest.length === 1) return send(res, await workflow.whoami(actor));
        if (a === 'records' && rest.length === 1) return send(res, await workflow.listRecords(actor, query));
        if (a === 'records' && rest.length === 2) return send(res, await workflow.getRecord(actor, b));
        if (a === 'audit-log' && rest.length === 1) return send(res, await workflow.auditLog(actor, query));
      } else {
        if (a === 'records' && rest.length === 1) {
          const result = await workflow.submit(actor, body);
          return send(res, result, result && result.duplicate ? 200 : 201);
        }
        if (a === 'records' && rest.length === 3 && c === 'delete') return send(res, await workflow.deleteRecord(actor, b, body));
        if (a === 'retention' && b === 'run' && rest.length === 2) return send(res, await workflow.runRetention(actor));
      }
    } catch {
      return fail(res, 503, 'storage_unavailable');
    }
    return fail(res, 404, 'not_found');
  };
}

export default createHandwrittenIntakeHandler();

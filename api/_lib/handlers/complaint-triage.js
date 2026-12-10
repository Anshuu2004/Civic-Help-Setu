/* global process */
/**
 * api/_lib/handlers/complaint-triage.js
 *
 * Complaint triage workflow API (#2752). A thin HTTP layer over
 * src/services/complaintTriageWorkflowService.js, which connects the multilingual
 * triage service from #2907 (#2732) to the grievance routing and municipal grievance
 * workflows already in the repo.
 *
 *   GET  /api/complaint-triage                                  health, form options, storage (public)
 *   GET  /api/complaint-triage/me                               role and area of the caller
 *   GET  /api/complaint-triage/summary?jurisdiction=            dashboard counts, suggestion quality
 *   POST /api/complaint-triage/complaints                       citizen submission (structured form)
 *   GET  /api/complaint-triage/complaints/mine?cursor=          the caller's complaints (tracking)
 *   GET  /api/complaint-triage/complaints/:id?as=citizen        one complaint (citizen or staff view)
 *   POST /api/complaint-triage/complaints/:id/corrections       owner asks for a correction or adds details
 *   POST /api/complaint-triage/complaints/:id/corrections/:cid/decision   staff accept or decline
 *   POST /api/complaint-triage/complaints/:id/appeal            owner appeals a decision
 *   POST /api/complaint-triage/complaints/:id/appeal/decision   supervisor upholds or overturns
 *   POST /api/complaint-triage/complaints/:id/confirm-resolution owner confirms the fix
 *   POST /api/complaint-triage/complaints/:id/withdraw          owner deletes or withdraws
 *   POST /api/complaint-triage/complaints/:id/review            approve | correct | reject (routing)
 *   POST /api/complaint-triage/complaints/:id/department-action START_WORK | RETURN_FOR_INFO | ESCALATE | RESOLVE | REJECT
 *   POST /api/complaint-triage/complaints/:id/close             close after confirmation or the appeal time
 *   GET  /api/complaint-triage/queue?queue=&jurisdiction=&cursor=
 *   GET  /api/complaint-triage/notifications
 *   POST /api/complaint-triage/notifications/:id/read
 *   GET  /api/complaint-triage/audit-log?jurisdiction=
 *   POST /api/complaint-triage/retention/run
 *
 * Security:
 *  - Every route except health needs a Clerk session (Bearer token). Any signed-in
 *    person can file and track their own complaints. Staff roles come only from
 *    Clerk publicMetadata: `complaintTriageRole` (triage_officer, supervisor,
 *    department_officer, auditor) and `jurisdiction`. An app admin without a
 *    complaint role acts as supervisor for every area.
 *  - The Clerk user id is never stored: the workflow gets an HMAC reference keyed
 *    with COMPLAINT_TRIAGE_REF_SALT. In production and preview a missing or short
 *    salt makes the API answer 503 instead of using a known default.
 *  - POST requests go through the dispatcher's CSRF and Origin checks
 *    (api/_lib/requestSecurity.js). Per-address, per-person write and per-person
 *    submission rate limits; bodies over 16 KB are refused.
 */
import { createHash, createHmac } from 'node:crypto';
import { createRateLimiter, clientKey } from '../abuseGuard.js';
import { bearerToken } from '../firebaseToken.js';
import { resolveRole } from '../../../src/services/roleService.js';
import {
  ComplaintWorkflowError,
  STAFF_ROLES,
  createComplaintTriageWorkflow,
  isKnownErrorCode,
  statusForErrorCode,
} from '../../../src/services/complaintTriageWorkflowService.js';
import { DEMO_COMPLAINT_AREAS } from '../../../src/data/complaintTriageAreas.js';
import { getProductionComplaintTriageStore, isProductionLike } from '../complaintTriageStore.js';

export const SERVICE_NAME = 'complaint-triage';
const MAX_BODY_BYTES = 16 * 1024;
const ID_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;
const DEV_REF_SALT = 'complaint-triage-development-salt';
export const MIN_SALT_LENGTH = 16;

/** Staff role from Clerk publicMetadata only; everyone else is a citizen. */
export function resolveComplaintTriageRole(publicMetadata) {
  const value = typeof publicMetadata?.complaintTriageRole === 'string' ? publicMetadata.complaintTriageRole.trim().toLowerCase() : '';
  if (STAFF_ROLES.includes(value)) return value;
  return resolveRole(publicMetadata) === 'admin' ? 'supervisor' : 'citizen';
}

/** Area id from publicMetadata.jurisdiction. Admins without one cover every area ("*"). */
export function resolveComplaintTriageJurisdiction(publicMetadata) {
  const value = typeof publicMetadata?.jurisdiction === 'string' ? publicMetadata.jurisdiction.trim().toLowerCase() : '';
  if (value) return value.slice(0, 40);
  return resolveRole(publicMetadata) === 'admin' ? '*' : '';
}

export async function defaultVerifyComplaintTriageActor(req) {
  const token = bearerToken(req.headers || {});
  if (!token) return { ok: false, status: 401, code: 'unauthenticated', error: 'Sign in to continue.' };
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
      role: resolveComplaintTriageRole(user?.publicMetadata),
      jurisdiction: resolveComplaintTriageJurisdiction(user?.publicMetadata),
    };
  } catch {
    return { ok: false, status: 401, code: 'unauthenticated', error: 'Invalid or expired sign-in. Sign in again.' };
  }
}

/**
 * The salt for pseudonymous references. Fails closed (null) in production and
 * preview when COMPLAINT_TRIAGE_REF_SALT is missing or shorter than 16 characters.
 */
export function refSaltFrom(env = process.env || {}) {
  const salt = env.COMPLAINT_TRIAGE_REF_SALT;
  if (typeof salt === 'string' && salt.length >= MIN_SALT_LENGTH) return salt;
  return isProductionLike(env) ? null : DEV_REF_SALT;
}

/** HMAC-SHA256 reference, so stored records never contain the Clerk user id. */
export function pseudonymousRef(actorId, salt) {
  return `ref-${createHmac('sha256', salt).update(String(actorId)).digest('hex').slice(0, 32)}`;
}

/** SHA-256 for the audit hash chain and request fingerprints on the server. */
export function sha256Hex(text) {
  return createHash('sha256').update(String(text)).digest('hex');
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
  let segments;
  try {
    segments = url.pathname.split('/').filter(Boolean).map((s) => decodeURIComponent(s));
  } catch {
    segments = [];
  }
  const start = segments[0] === 'api' ? 2 : 1;
  const query = Object.fromEntries(url.searchParams.entries());
  for (const [key, value] of Object.entries(req.query || {})) {
    if (key !== 'path' && typeof value === 'string' && !(key in query)) query[key] = value;
  }
  return { rest: segments.slice(start), query };
}

function sendError(res, err) {
  if (err instanceof ComplaintWorkflowError || (err && err.name === 'ComplaintStoreError' && isKnownErrorCode(err.code))) {
    const body = { error: err.message, code: err.code };
    if (Array.isArray(err.details)) body.details = err.details;
    return res.status(statusForErrorCode(err.code)).json(body);
  }
  return res.status(503).json({ error: 'The complaint service could not complete the request. Nothing was changed; try again.', code: 'storage_error' });
}

const NULL_STORE = Object.freeze({ kind: 'unavailable', persistent: false });

export function createComplaintTriageHandler({
  verifyActor = defaultVerifyComplaintTriageActor,
  getStore = () => getProductionComplaintTriageStore(),
  rateLimiter = createRateLimiter({ limit: 120, windowMs: 60 * 1000 }),
  writeLimiter = createRateLimiter({ limit: 30, windowMs: 60 * 1000 }),
  submitLimiter = createRateLimiter({ limit: 10, windowMs: 60 * 60 * 1000 }),
  areas = DEMO_COMPLAINT_AREAS,
  model = null,
  clock,
  env = process.env || {},
} = {}) {
  const workflowFor = (store) => createComplaintTriageWorkflow({ store, areas, model, hash: sha256Hex, ...(clock ? { clock } : {}) });
  const configWorkflow = workflowFor(NULL_STORE);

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
        return res.status(429).json({ error: 'Too many requests. Wait a minute and try again.', code: 'rate_limited' });
      }
    }

    // A missing store leaves health working and makes every other route answer 503.
    const store = await Promise.resolve()
      .then(() => getStore())
      .catch(() => null);
    const salt = refSaltFrom(env);

    if (method === 'GET' && path === '') {
      return res.status(200).json({
        ...configWorkflow.config(),
        status: store && salt ? 'healthy' : 'degraded',
        storage: store ? { kind: store.kind || 'custom', persistent: Boolean(store.persistent) } : { kind: 'unavailable', persistent: false },
        areasSynthetic: areas.every((a) => a.synthetic),
      });
    }

    if (method !== 'GET' && method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ error: 'Method not allowed.', code: 'method_not_allowed' });
    }

    const auth = await verifyActor(req);
    if (!auth?.ok) {
      return res.status(auth?.status || 401).json({ error: auth?.error || 'Sign in to continue.', code: auth?.code || 'unauthenticated' });
    }
    if (!salt) {
      return res.status(503).json({ error: 'The complaint service is not configured (reference salt). Nothing was saved.', code: 'configuration_missing' });
    }
    if (!store) {
      return res.status(503).json({ error: 'Complaint storage is not available. Nothing was saved.', code: 'storage_unavailable' });
    }

    const actor = {
      type: 'human',
      id: pseudonymousRef(auth.actorId, salt),
      role: STAFF_ROLES.includes(auth.role) ? auth.role : 'citizen',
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
    }

    if (rest.length > 5 || rest.slice(1).some((segment) => !ID_SEGMENT.test(segment))) {
      return res.status(404).json({ error: 'Complaint triage endpoint not found.', code: 'not_found' });
    }

    const workflow = workflowFor(store);
    const [first, id, action, sub, subAction] = rest;
    try {
      if (method === 'GET') {
        if (path === 'me') {
          return res.status(200).json({ role: actor.role, jurisdiction: actor.jurisdiction, storage: { kind: store.kind || 'custom', persistent: Boolean(store.persistent) } });
        }
        if (path === 'summary') return res.status(200).json(await workflow.summary(actor, { jurisdiction: query.jurisdiction }));
        if (path === 'complaints/mine') return res.status(200).json(await workflow.listMine(actor, { cursor: query.cursor, limit: query.limit }));
        if (first === 'complaints' && id && !action) return res.status(200).json(await workflow.getComplaint(actor, id, { as: query.as }));
        if (path === 'queue') return res.status(200).json(await workflow.listQueue(actor, { queue: query.queue, jurisdiction: query.jurisdiction, cursor: query.cursor, limit: query.limit }));
        if (path === 'notifications') return res.status(200).json(await workflow.listNotifications(actor));
        if (path === 'audit-log') return res.status(200).json(await workflow.auditLog(actor, { jurisdiction: query.jurisdiction, limit: query.limit }));
      } else {
        if (path === 'complaints') {
          const limit = submitLimiter.take(`submit:${actor.id}`);
          if (!limit.allowed) {
            res.setHeader('Retry-After', String(limit.retryAfterSeconds));
            return res.status(429).json({ error: 'You have sent many complaints in the last hour. Try again later.', code: 'rate_limited' });
          }
          const result = await workflow.submitComplaint(actor, body);
          return res.status(result.replay ? 200 : 201).json(result);
        }
        if (first === 'complaints' && id) {
          if (action === 'review' && !sub) return res.status(200).json(await workflow.reviewComplaint(actor, id, body));
          if (action === 'corrections' && !sub) return res.status(201).json(await workflow.requestCorrection(actor, id, body));
          if (action === 'corrections' && sub && subAction === 'decision') return res.status(200).json(await workflow.decideCorrection(actor, id, sub, body));
          if (action === 'appeal' && !sub) return res.status(201).json(await workflow.fileAppeal(actor, id, body));
          if (action === 'appeal' && sub === 'decision' && !subAction) return res.status(200).json(await workflow.decideAppeal(actor, id, body));
          if (action === 'confirm-resolution' && !sub) return res.status(200).json(await workflow.confirmResolution(actor, id, body));
          if (action === 'withdraw' && !sub) return res.status(200).json(await workflow.withdraw(actor, id, body));
          if (action === 'department-action' && !sub) return res.status(200).json(await workflow.departmentAction(actor, id, body));
          if (action === 'close' && !sub) return res.status(200).json(await workflow.closeComplaint(actor, id, body));
        }
        if (first === 'notifications' && id && action === 'read' && !sub) return res.status(200).json(await workflow.markNotificationRead(actor, id));
        if (path === 'retention/run') return res.status(200).json(await workflow.runRetention(actor));
      }
    } catch (err) {
      return sendError(res, err);
    }
    return res.status(404).json({ error: 'Complaint triage endpoint not found.', code: 'not_found' });
  };
}

export default createComplaintTriageHandler();

/* global process */
/**
 * api/_lib/handlers/eligibility-policies.js
 *
 * Eligibility policy workflow API (#2754). A thin HTTP layer over
 * src/services/eligibilityPolicyWorkflowService.js, which reuses the versioned
 * eligibility rules engine merged in #2878 (src/services/versionedEligibilityPolicyService.js).
 *
 * Public (no sign-in, nothing stored):
 *   GET  /api/eligibility-policies                         health, storage and versions
 *   GET  /api/eligibility-policies/policies                published rules in effect today
 *   GET  /api/eligibility-policies/policies/:service       one published policy (questions, sources)
 *   POST /api/eligibility-policies/check                   advice for answers; not stored
 * Signed in (any account):
 *   GET  /api/eligibility-policies/me
 *   GET  /api/eligibility-policies/cases                   the caller's own requests
 *   POST /api/eligibility-policies/cases                   ask an officer to decide (stores answers)
 *   GET  /api/eligibility-policies/cases/:id
 *   POST /api/eligibility-policies/cases/:id/correction    corrected answers, re-evaluated
 *   POST /api/eligibility-policies/cases/:id/appeal
 *   POST /api/eligibility-policies/cases/:id/delete
 *   GET  /api/eligibility-policies/notifications
 *   POST /api/eligibility-policies/notifications/:id/read
 * Staff (Clerk publicMetadata.eligibilityPolicyRole = author | approver | officer):
 *   GET  /api/eligibility-policies/staff/policies
 *   POST /api/eligibility-policies/staff/policies/import-official                  author
 *   POST /api/eligibility-policies/staff/policies/:service/versions                author: new draft
 *   GET  /api/eligibility-policies/staff/policies/:service/versions/:v
 *   POST /api/eligibility-policies/staff/policies/:service/versions/:v             author: edit draft
 *   GET  /api/eligibility-policies/staff/policies/:service/versions/:v/simulation
 *   POST /api/eligibility-policies/staff/policies/:service/versions/:v/submit      author
 *   POST /api/eligibility-policies/staff/policies/:service/versions/:v/review      approver
 *   POST /api/eligibility-policies/staff/policies/:service/versions/:v/publish     approver
 *   POST /api/eligibility-policies/staff/policies/:service/versions/:v/withdraw    approver
 *   POST /api/eligibility-policies/staff/policies/:service/rollback                approver
 *   GET  /api/eligibility-policies/staff/cases?status=                             officer
 *   POST /api/eligibility-policies/staff/cases/:id/decision                        officer
 *   POST /api/eligibility-policies/staff/cases/:id/appeal-resolution               officer
 *   GET  /api/eligibility-policies/staff/audit                                     approver
 *   POST /api/eligibility-policies/staff/retention/run                             approver
 *
 * Security:
 *  - Sign-in is the Clerk session token (Bearer). The staff role and the area
 *    (publicMetadata.eligibilityPolicyJurisdiction, else publicMetadata.jurisdiction:
 *    "*" or a State/UT name) are read on the server only. An app admin without a role
 *    is an approver for all areas.
 *  - Clerk ids are never stored: records hold a salted SHA-256 reference. The salt
 *    (ELIGIBILITY_POLICY_ACTOR_SALT, 16+ characters) is required in production and
 *    preview; without it every signed-in route answers 503 and nothing is saved.
 *  - Mutations reach this handler through api/[...path].js, which applies the CSRF /
 *    Origin / CORS policy (api/_lib/requestSecurity.js).
 *  - Rate limits per address and per person, a body limit, personal-data refusal, and
 *    generic 500 responses.
 */
import { createHash } from 'node:crypto';
import { createRateLimiter, clientKey } from '../abuseGuard.js';
import { bearerToken } from '../firebaseToken.js';
import { resolveRole } from '../../../src/services/roleService.js';
import { ENGINE_VERSION } from '../../../src/services/versionedEligibilityPolicyService.js';
import {
  STAFF_ROLES,
  WORKFLOW_VERSION,
  createEligibilityPolicyWorkflow,
  normaliseScope,
  statusForErrorCode,
} from '../../../src/services/eligibilityPolicyWorkflowService.js';
import { isDeployedEnv } from '../eligibilityPolicyStore.js';

export const SERVICE_NAME = 'eligibility-policies';
const MAX_BODY_CHARS = 8000;
const MAX_PACKAGE_BODY_CHARS = 70000;
const ID_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const DEV_ACTOR_SALT = 'eligibility-policy-dev-salt-not-for-production';
const PERSONAL_KEY_RE = /^(name|full_?name|phone|mobile|email|e_?mail|aadhaar\w*|aadhar\w*|pan|pan_?number|address|dob|date_?of_?birth|bank\w*|account_?number|ifsc|photo\w*|voter_?id|passport\w*)$/i;

const defaultRateLimiter = createRateLimiter({ limit: 120, windowMs: 60 * 1000 });
const defaultCheckLimiter = createRateLimiter({ limit: 30, windowMs: 60 * 1000 });
const defaultWriteLimiter = createRateLimiter({ limit: 30, windowMs: 60 * 1000 });

/** Staff role from Clerk publicMetadata only. Everyone else is a citizen. */
export function resolveEligibilityPolicyRole(publicMetadata) {
  const value = typeof publicMetadata?.eligibilityPolicyRole === 'string' ? publicMetadata.eligibilityPolicyRole.trim().toLowerCase() : '';
  if (STAFF_ROLES.includes(value)) return value;
  return resolveRole(publicMetadata) === 'admin' ? 'approver' : 'citizen';
}

/** "*" (all of India), a State/UT name, or "" (none). An admin without one gets "*". */
export function resolveEligibilityPolicyScope(publicMetadata) {
  const raw = publicMetadata?.eligibilityPolicyJurisdiction ?? publicMetadata?.jurisdiction;
  const scope = normaliseScope(typeof raw === 'string' ? raw : '');
  if (scope) return scope;
  return resolveRole(publicMetadata) === 'admin' ? '*' : '';
}

export async function defaultVerifyEligibilityActor(req) {
  const token = bearerToken(req.headers || {});
  if (!token) return { ok: false, status: 401, code: 'unauthenticated', error: 'Sign in to continue.' };
  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) return { ok: false, status: 503, code: 'auth_unavailable', error: 'Sign-in is not configured on this server.' };
  try {
    const { verifyToken, createClerkClient } = await import('@clerk/backend');
    const claims = await verifyToken(token, { secretKey });
    if (typeof claims.sub !== 'string' || !claims.sub) return { ok: false, status: 401, code: 'unauthenticated', error: 'Invalid or expired sign-in.' };
    const user = await createClerkClient({ secretKey }).users.getUser(claims.sub);
    return {
      ok: true,
      actorId: claims.sub,
      role: resolveEligibilityPolicyRole(user?.publicMetadata),
      scope: resolveEligibilityPolicyScope(user?.publicMetadata),
    };
  } catch {
    return { ok: false, status: 401, code: 'unauthenticated', error: 'Invalid or expired sign-in.' };
  }
}

/**
 * Salt for pseudonymous references. Production and preview fail closed: null when the
 * variable is missing or shorter than 16 characters. Elsewhere a fixed development salt.
 */
export function resolveActorSalt(env = process.env || {}) {
  const salt = env.ELIGIBILITY_POLICY_ACTOR_SALT;
  if (typeof salt === 'string' && salt.length >= 16) return salt;
  return isDeployedEnv(env) ? null : DEV_ACTOR_SALT;
}

export function pseudonymousActorRef(actorId, salt) {
  return `act-${createHash('sha256').update(`${salt}|${String(actorId)}`).digest('hex').slice(0, 24)}`;
}

async function defaultGetStore() {
  const { getProductionEligibilityPolicyStore } = await import('../eligibilityPolicyStore.js');
  return getProductionEligibilityPolicyStore();
}

function parseBody(body, max) {
  if (body === undefined || body === null || body === '') return { value: {} };
  if (typeof body === 'string') {
    if (body.length > max) return { tooLarge: true };
    try {
      const parsed = JSON.parse(body);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? { value: parsed } : { invalid: true };
    } catch {
      return { invalid: true };
    }
  }
  if (typeof body !== 'object' || Array.isArray(body)) return { invalid: true };
  let size;
  try {
    size = JSON.stringify(body).length;
  } catch {
    return { invalid: true };
  }
  return size > max ? { tooLarge: true } : { value: body };
}

function routeParts(req) {
  const url = new URL(req.url || '/', 'http://localhost');
  const segments = url.pathname.split('/').filter(Boolean);
  const start = segments.indexOf(SERVICE_NAME);
  const rest = start === -1 ? [] : segments.slice(start + 1);
  const query = {};
  for (const [k, v] of url.searchParams.entries()) query[k] = v;
  for (const [k, v] of Object.entries(req.query || {})) if (k !== 'path' && typeof v === 'string' && !(k in query)) query[k] = v;
  let decoded;
  try {
    decoded = rest.map((s) => decodeURIComponent(s));
  } catch {
    decoded = null;
  }
  return { rest: decoded, query };
}

function hasPersonalKeys(body) {
  const keys = [...Object.keys(body)];
  if (body.answers && typeof body.answers === 'object' && !Array.isArray(body.answers)) keys.push(...Object.keys(body.answers));
  return keys.some((k) => PERSONAL_KEY_RE.test(k));
}

function sendError(res, err) {
  const code = typeof err?.code === 'string' ? err.code : 'internal_error';
  if (err?.name === 'PolicyWorkflowError') {
    const status = statusForErrorCode(code);
    const body = { ok: false, code, error: err.message || code };
    if (Array.isArray(err.details)) body.details = err.details.slice(0, 50);
    return res.status(status).json(body);
  }
  if (code === 'storage_unavailable') return res.status(503).json({ ok: false, code, error: 'Storage is not available. Nothing was saved.' });
  return res.status(500).json({ ok: false, code: 'internal_error', error: 'Internal error. Nothing was changed.' });
}

export function createEligibilityPoliciesHandler({
  verifyActor = defaultVerifyEligibilityActor,
  getStore = defaultGetStore,
  rateLimiter = defaultRateLimiter,
  checkLimiter = defaultCheckLimiter,
  writeLimiter = defaultWriteLimiter,
  now,
  env,
  actorSalt,
} = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json');
    const method = String(req.method || 'GET').toUpperCase();
    const { rest, query } = routeParts(req);
    const fail = (status, code, error) => res.status(status).json({ ok: false, code, error });

    const ip = clientKey(req.headers || {}) || 'unknown';
    const rate = rateLimiter.take(`ip:${ip}`);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      return fail(429, 'rate_limited', 'Too many requests. Wait a minute and try again.');
    }
    if (method !== 'GET' && method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return fail(405, 'method_not_allowed', 'Method not allowed.');
    }
    if (!rest || rest.length > 6 || rest.some((s) => !ID_SEGMENT.test(s))) return fail(404, 'not_found', 'Endpoint not found.');
    const path = rest.join('/');

    const store = await Promise.resolve()
      .then(() => getStore())
      .catch(() => null);

    if (method === 'GET' && rest.length === 0) {
      return res.status(200).json({
        ok: true,
        service: SERVICE_NAME,
        status: store ? 'healthy' : 'degraded',
        storage: store ? { kind: store.kind || 'custom', persistent: Boolean(store.persistent) } : { kind: 'unavailable', persistent: false },
        versions: { engine: ENGINE_VERSION, workflow: WORKFLOW_VERSION },
      });
    }

    const isPackageWrite = method === 'POST' && rest[0] === 'staff' && rest[1] === 'policies' && (rest.length === 4 || rest.length === 5);
    let body = {};
    if (method === 'POST') {
      const parsed = parseBody(req.body, isPackageWrite ? MAX_PACKAGE_BODY_CHARS : MAX_BODY_CHARS);
      if (parsed.tooLarge) return fail(413, 'body_too_large', 'Request body is too large.');
      if (parsed.invalid) return fail(400, 'invalid_body', 'Request body must be a JSON object.');
      body = parsed.value;
      if (!isPackageWrite && hasPersonalKeys(body)) return fail(400, 'personal_data_rejected', 'Names, contact details, identity and bank numbers are not accepted.');
    }

    if (!store) return fail(503, 'storage_unavailable', 'Storage is not available. Nothing was saved.');
    const workflow = createEligibilityPolicyWorkflow({ store, ...(now ? { now } : {}) });

    // ---- public routes -----------------------------------------------------
    try {
      if (method === 'GET' && path === 'policies') return res.status(200).json({ ok: true, ...(await workflow.listPublished()) });
      if (method === 'GET' && rest[0] === 'policies' && rest.length === 2) return res.status(200).json({ ok: true, policy: await workflow.getPublishedPolicy(rest[1]) });
      if (method === 'POST' && path === 'check') {
        const limited = checkLimiter.take(`ip:${ip}`);
        if (!limited.allowed) {
          res.setHeader('Retry-After', String(limited.retryAfterSeconds));
          return fail(429, 'rate_limited', 'Too many checks. Wait a minute and try again.');
        }
        return res.status(200).json({ ok: true, ...(await workflow.check(body)) });
      }
    } catch (err) {
      return sendError(res, err);
    }

    // ---- signed-in routes --------------------------------------------------
    const salt = actorSalt !== undefined ? actorSalt : resolveActorSalt(env || process.env || {});
    if (!salt) return fail(503, 'pseudonym_salt_missing', 'This server is not configured to store requests. Nothing was saved.');
    const auth = await verifyActor(req);
    if (!auth?.ok) return fail(auth?.status || 401, auth?.code || 'unauthenticated', auth?.error || 'Sign in to continue.');
    const role = STAFF_ROLES.includes(auth.role) ? auth.role : 'citizen';
    const actor = { ref: pseudonymousActorRef(auth.actorId, salt), role, scope: role === 'citizen' ? '' : normaliseScope(auth.scope) };

    if (method === 'POST') {
      const write = writeLimiter.take(`actor:${actor.ref}`);
      if (!write.allowed) {
        res.setHeader('Retry-After', String(write.retryAfterSeconds));
        return fail(429, 'rate_limited', 'Too many changes. Wait a minute and try again.');
      }
    }

    const [a, b, c, d, e, f] = rest;
    try {
      if (method === 'GET') {
        if (path === 'me') return res.status(200).json({ ok: true, ...(await workflow.whoami(actor)) });
        if (path === 'cases') return res.status(200).json({ ok: true, ...(await workflow.listMyCases(actor)) });
        if (a === 'cases' && rest.length === 2) return res.status(200).json({ ok: true, case: await workflow.getCase(actor, b) });
        if (path === 'notifications') return res.status(200).json({ ok: true, ...(await workflow.listNotifications(actor)) });
        if (path === 'staff/policies') return res.status(200).json({ ok: true, ...(await workflow.listPolicies(actor)) });
        if (a === 'staff' && b === 'policies' && rest.length === 5 && d === 'versions') {
          return res.status(200).json({ ok: true, version: await workflow.getVersion(actor, c, Number.parseInt(e, 10)) });
        }
        if (a === 'staff' && b === 'policies' && rest.length === 6 && d === 'versions' && f === 'simulation') {
          return res.status(200).json({ ok: true, ...(await workflow.simulateVersion(actor, c, Number.parseInt(e, 10))) });
        }
        if (path === 'staff/cases') return res.status(200).json({ ok: true, ...(await workflow.listCases(actor, { status: query.status || undefined })) });
        if (path === 'staff/audit') return res.status(200).json({ ok: true, ...(await workflow.auditLog(actor, { limit: query.limit })) });
      } else {
        if (path === 'cases') {
          const result = await workflow.createCase(actor, body);
          return res.status(result.duplicate ? 200 : 201).json({ ok: true, ...result });
        }
        if (a === 'cases' && rest.length === 3 && c === 'correction') return res.status(200).json({ ok: true, case: await workflow.correctCase(actor, b, body) });
        if (a === 'cases' && rest.length === 3 && c === 'appeal') return res.status(200).json({ ok: true, case: await workflow.appealCase(actor, b, body) });
        if (a === 'cases' && rest.length === 3 && c === 'delete') return res.status(200).json({ ok: true, ...(await workflow.deleteCase(actor, b)) });
        if (a === 'notifications' && rest.length === 3 && c === 'read') return res.status(200).json({ ok: true, ...(await workflow.markNotificationRead(actor, b)) });
        if (path === 'staff/policies/import-official') return res.status(200).json({ ok: true, ...(await workflow.importOfficialPackages(actor)) });
        if (a === 'staff' && b === 'policies' && rest.length === 4 && d === 'versions') {
          const input = { service: c };
          if (body.copyFrom !== undefined) input.copyFrom = Number.parseInt(body.copyFrom, 10);
          else input.package = body.package;
          return res.status(201).json({ ok: true, version: await workflow.createDraft(actor, input) });
        }
        if (a === 'staff' && b === 'policies' && rest.length === 4 && d === 'rollback') {
          return res.status(201).json({ ok: true, version: await workflow.rollbackVersion(actor, c, { toVersion: Number.parseInt(body.toVersion, 10), effectiveFrom: body.effectiveFrom, reason: body.reason }) });
        }
        if (a === 'staff' && b === 'policies' && d === 'versions' && rest.length === 5) {
          return res.status(200).json({ ok: true, version: await workflow.updateDraft(actor, c, Number.parseInt(e, 10), { package: body.package, expectedUpdatedAtMs: body.expectedUpdatedAtMs }) });
        }
        if (a === 'staff' && b === 'policies' && d === 'versions' && rest.length === 6) {
          const v = Number.parseInt(e, 10);
          if (f === 'submit') return res.status(200).json({ ok: true, version: await workflow.submitForReview(actor, c, v) });
          if (f === 'review') return res.status(200).json({ ok: true, version: await workflow.reviewVersion(actor, c, v, { decision: body.decision, reason: body.reason, sourcesChecked: body.sourcesChecked === true }) });
          if (f === 'publish') return res.status(200).json({ ok: true, version: await workflow.publishVersion(actor, c, v) });
          if (f === 'withdraw') return res.status(200).json({ ok: true, version: await workflow.withdrawVersion(actor, c, v, { reason: body.reason }) });
        }
        if (a === 'staff' && b === 'cases' && rest.length === 4 && d === 'decision') return res.status(200).json({ ok: true, case: await workflow.recordDecision(actor, c, { decision: body.decision, reason: body.reason }) });
        if (a === 'staff' && b === 'cases' && rest.length === 4 && d === 'appeal-resolution') return res.status(200).json({ ok: true, case: await workflow.resolveAppeal(actor, c, { outcome: body.outcome, reason: body.reason }) });
        if (path === 'staff/retention/run') return res.status(200).json({ ok: true, ...(await workflow.runRetention(actor)) });
      }
    } catch (err) {
      return sendError(res, err);
    }
    return fail(404, 'not_found', 'Endpoint not found.');
  };
}

export default createEligibilityPoliciesHandler();

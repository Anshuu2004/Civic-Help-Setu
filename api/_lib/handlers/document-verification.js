/* global process */
/**
 * api/_lib/handlers/document-verification.js
 *
 * Document verification API over the transparency log (#2757). Thin HTTP adapter over
 * src/services/documentVerificationWorkflow.js, which uses the merged log core
 * (src/services/documentTransparencyLogService.js, PR #2912) for every append, proof,
 * signed head and status.
 *
 * Public, read-only (no sign-in; nothing personal is stored or returned):
 *   GET  /api/document-verification                  health, issuers, document types, reason codes
 *   GET  /api/document-verification/keys             public keyring (and key fingerprints)
 *   GET  /api/document-verification/head             latest signed tree head
 *   GET  /api/document-verification/lookup?prefix=   proof bundles for fingerprints with that prefix
 *   GET  /api/document-verification/consistency?from=&to=   consistency proof between two sizes
 *   GET  /api/document-verification/export?from=&limit=     log entries (mirror feed)
 *   GET  /api/document-verification/checkpoints?from=&limit= signed heads (mirror feed)
 * Signed in (Clerk session; role from publicMetadata.documentLogRole):
 *   GET  /api/document-verification/me               role, issuer, permissions, storage mode
 *   GET  /api/document-verification/records          own records (issuer) or all (log_admin, auditor)
 *   GET  /api/document-verification/audit            refused and accepted actions (log_admin, auditor)
 *   POST /api/document-verification/issue            issuer: record a fingerprint
 *   POST /api/document-verification/revoke           issuer (own) or log_admin: revoke with a reason
 *   POST /api/document-verification/replace          issuer (own) or log_admin: replace with a reason
 *   POST /api/document-verification/key-rotation     log_admin: record a published key rotation
 *
 * Document contents are never accepted: the browser hashes the file and sends only the
 * fingerprint (to issue) or a 4-character prefix (to check). Mutations reach this handler
 * only through api/[...path].js, which applies the CSRF / Origin / CORS policy.
 */
import { createRateLimiter, clientKey } from '../abuseGuard.js';
import { bearerToken } from '../firebaseToken.js';
import { resolveRole } from '../../../src/services/roleService.js';
import { DEMO_ISSUERS } from '../../../src/data/documentVerificationIssuers.js';
import {
  DEFAULT_LOG_ID,
  DEFAULT_HEAD_REFRESH_MS,
  DocumentLogError,
  createDocumentVerificationWorkflow,
  findPersonalData,
  pseudonymousActorRef,
  resolveIssuerId,
  resolveLogRole,
  validateIssuerRegistry,
} from '../../../src/services/documentVerificationWorkflow.js';
import { getProductionDocumentLogStore, isDeployedEnv } from '../documentTransparencyLogStore.js';
import { keyFingerprint, loadDocumentLogKeys } from '../documentLogSigning.js';

const ID_SEGMENT = /^[A-Za-z0-9_-]{1,64}$/;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const MAX_BODY_CHARS = 4000;
const DEV_ACTOR_SALT = 'development-only-document-log-actor-salt';
const defaultRateLimiter = createRateLimiter({ limit: 60, windowMs: 60 * 1000 });

const STATUS_BY_CODE = Object.freeze({
  forbidden: 403,
  log_role_required: 403,
  issuer_not_registered: 403,
  issuer_suspended: 403,
  synthetic_issuer_not_allowed: 403,
  read_only_mirror: 405,
  unknown_document: 404,
  not_found: 404,
  already_issued: 409,
  bad_state: 409,
  conflict: 409,
  signing_unavailable: 503,
  no_signed_head: 503,
  log_full: 503,
});

/** Verified Clerk session plus server-side metadata. Nothing from the request body decides a role. */
export async function defaultVerifyDocumentLogActor(req, env = process.env || {}) {
  const token = bearerToken(req.headers || {});
  if (!token) return { ok: false, status: 401, error: 'authentication_required' };
  const secretKey = env.CLERK_SECRET_KEY;
  if (!secretKey) return { ok: false, status: 503, error: 'authentication_not_configured' };
  try {
    const { verifyToken, createClerkClient } = await import('@clerk/backend');
    const claims = await verifyToken(token, { secretKey });
    if (typeof claims.sub !== 'string' || !claims.sub) return { ok: false, status: 401, error: 'invalid_token' };
    const user = await createClerkClient({ secretKey }).users.getUser(claims.sub);
    const meta = user?.publicMetadata;
    const logRole = resolveLogRole(meta, resolveRole(meta));
    return { ok: true, actorId: claims.sub, logRole, issuerId: logRole === 'issuer' ? resolveIssuerId(meta) : null };
  } catch {
    return { ok: false, status: 401, error: 'invalid_token' };
  }
}

/** Salt for pseudonymous actor references. Fails closed when deployed without a real one. */
export function actorSaltFor(env) {
  const salt = env.DOCUMENT_LOG_ACTOR_SALT;
  if (typeof salt === 'string' && salt.length >= 16) return salt;
  return isDeployedEnv(env) ? null : DEV_ACTOR_SALT;
}

/** Issuer registry: DOCUMENT_VERIFICATION_ISSUERS_JSON when set (validated), else the synthetic demo list. */
export function issuersFor(env, fallback = DEMO_ISSUERS) {
  const raw = env.DOCUMENT_VERIFICATION_ISSUERS_JSON;
  if (!raw) return { ok: true, issuers: fallback };
  try {
    const checked = validateIssuerRegistry(JSON.parse(raw));
    return checked.ok ? { ok: true, issuers: checked.issuers } : { ok: false, issuers: [] };
  } catch {
    return { ok: false, issuers: [] };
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
  const start = segments.indexOf('document-verification');
  const rest = start === -1 ? [] : segments.slice(start + 1);
  const query = {};
  for (const [k, v] of new URLSearchParams(search)) query[k] = v;
  for (const [k, v] of Object.entries(req.query || {})) if (k !== 'path' && typeof v === 'string') query[k] = v;
  return { rest, query };
}

const errorBody = (code, extra = {}) => ({ ok: false, code, error: code, ...extra });

function send(res, result, okStatus = 200) {
  if (result && result.ok) return res.status(okStatus).json(result);
  const code = (result && result.code) || 'request_failed';
  return res.status(STATUS_BY_CODE[code] || 400).json(errorBody(code, Array.isArray(result?.errors) ? { errors: result.errors.slice(0, 10) } : {}));
}

export function createDocumentVerificationHandler({
  verifyActor = null,
  getStore = getProductionDocumentLogStore,
  getKeys = loadDocumentLogKeys,
  rateLimiter = defaultRateLimiter,
  issuers = null,
  env = null,
  nowMs = () => Date.now(),
} = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    const environment = env || process.env || {};
    const method = String(req.method || 'GET').toUpperCase();
    const { rest, query } = parseUrl(req);

    const rate = rateLimiter.take(clientKey(req.headers || {}) || 'unknown');
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      return res.status(429).json(errorBody('rate_limited'));
    }
    if (method !== 'GET' && method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json(errorBody('method_not_allowed'));
    }
    if (rest.length > 2 || rest.some((s) => !ID_SEGMENT.test(s))) return res.status(400).json(errorBody('invalid_path'));

    const registry = issuers ? { ok: true, issuers } : issuersFor(environment);
    if (!registry.ok) return res.status(503).json(errorBody('issuer_registry_invalid'));
    const logId = environment.DOCUMENT_LOG_ID || DEFAULT_LOG_ID;
    if (!ID_RE.test(logId)) return res.status(503).json(errorBody('log_id_invalid'));
    const refreshMinutes = Number(environment.DOCUMENT_LOG_HEAD_REFRESH_MINUTES);
    const headRefreshMs = Number.isFinite(refreshMinutes) && refreshMinutes >= 1 && refreshMinutes <= 24 * 60 ? refreshMinutes * 60 * 1000 : DEFAULT_HEAD_REFRESH_MS;

    let keys;
    let store;
    try {
      keys = await getKeys({ env: environment, nowMs });
      store = await getStore();
    } catch {
      return res.status(503).json(errorBody('storage_unavailable'));
    }
    const workflow = createDocumentVerificationWorkflow({
      store,
      logId,
      issuers: registry.issuers,
      signer: keys.signer,
      keyring: keys.keyring,
      readOnly: keys.mode === 'mirror',
      allowSyntheticIssuers: !isDeployedEnv(environment) || environment.DOCUMENT_LOG_ALLOW_SYNTHETIC_ISSUERS === 'true',
      nowMs,
      headRefreshMs,
    });
    const [a, b] = rest;

    try {
      // Public, read-only routes.
      if (method === 'GET' && rest.length === 0) {
        const config = workflow.config();
        return res.status(200).json({ ...config, ...(keys.error ? { writesEnabled: false, keyStatus: keys.error } : {}) });
      }
      if (method === 'GET' && rest.length === 1 && a === 'keys') {
        return res.status(200).json({
          ok: true,
          keys: keys.keys,
          fingerprints: keys.keys.map((k) => ({ keyId: k.keyId, fingerprint: keyFingerprint(k.publicKeyHex) })),
          ephemeral: keys.ephemeral,
          mode: keys.mode,
          ...(keys.error ? { keyStatus: keys.error } : {}),
        });
      }
      if (method === 'GET' && rest.length === 1 && a === 'head') return send(res, await workflow.signedHead());
      if (method === 'GET' && rest.length === 1 && a === 'lookup') return send(res, await workflow.lookup(query.prefix));
      if (method === 'GET' && rest.length === 1 && a === 'consistency') return send(res, await workflow.consistency(query.from, query.to));
      if (method === 'GET' && rest.length === 1 && a === 'export') return send(res, await workflow.exportPage(query.from ?? 0, query.limit ?? 100));
      if (method === 'GET' && rest.length === 1 && a === 'checkpoints') return send(res, await workflow.checkpointsPage(query.from ?? 0, query.limit ?? 100));

      const known = ['me', 'records', 'audit', 'issue', 'revoke', 'replace', 'key-rotation'];
      if (rest.length !== 1 || !known.includes(a) || b !== undefined) return res.status(404).json(errorBody('not_found'));
      if (method === 'POST' && keys.mode === 'mirror') return res.status(405).json(errorBody('read_only_mirror'));

      const auth = await (verifyActor ? verifyActor(req) : defaultVerifyDocumentLogActor(req, environment));
      if (!auth || !auth.ok) {
        const code = (auth && auth.error) || 'authentication_required';
        return res.status((auth && auth.status) || 401).json(errorBody(code));
      }
      if (!auth.logRole) return res.status(403).json(errorBody('log_role_required'));
      const salt = actorSaltFor(environment);
      if (!salt) return res.status(503).json(errorBody('actor_salt_not_configured'));
      const actor = { ref: pseudonymousActorRef(auth.actorId, salt), role: auth.logRole, issuerId: auth.logRole === 'issuer' ? auth.issuerId || null : null };

      if (method === 'GET') {
        if (a === 'me') return send(res, await workflow.whoami(actor));
        if (a === 'records') return send(res, await workflow.listRecords(actor, { limit: query.limit, before: query.before }));
        if (a === 'audit') return send(res, await workflow.auditLog(actor, { limit: query.limit }));
        return res.status(405).json(errorBody('method_not_allowed'));
      }

      const body = parseBody(req.body);
      if (!body) return res.status(400).json(errorBody('invalid_body'));
      if (findPersonalData(body).length) return res.status(400).json(errorBody('personal_data_rejected'));
      if (keys.error && keys.error !== 'signing_unavailable') return res.status(503).json(errorBody('signing_unavailable'));
      let result;
      if (a === 'issue') result = await workflow.issue(actor, body);
      else if (a === 'revoke') result = await workflow.revoke(actor, body);
      else if (a === 'replace') result = await workflow.replace(actor, body);
      else if (a === 'key-rotation') result = await workflow.recordKeyRotation(actor, body);
      else return res.status(405).json(errorBody('method_not_allowed'));
      return send(res, result, result.ok && !result.duplicate ? 201 : 200);
    } catch (err) {
      if (err instanceof DocumentLogError && (err.code === 'log_integrity_error' || err.code === 'signing_misconfigured')) {
        return res.status(503).json(errorBody(err.code));
      }
      return res.status(503).json(errorBody('storage_unavailable'));
    }
  };
}

export default createDocumentVerificationHandler();

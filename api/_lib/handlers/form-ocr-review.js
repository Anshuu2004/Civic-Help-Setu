/* global process */
/**
 * api/_lib/handlers/form-ocr-review.js
 *
 * Government-form OCR review API (#2755). Thin HTTP adapter over
 * src/services/formOcrReviewWorkflow.js, which re-checks every submission with the merged
 * review core (src/services/formOcrCorrectionService.js) and hands it to the form's existing
 * service workflow. No image or document is ever accepted: OCR results arrive as structured
 * text in the browser, and only the reviewed values are sent here.
 *
 *   GET  /api/form-ocr-review                           health, forms, languages, retention (public, no records)
 *   GET  /api/form-ocr-review/me                        role, jurisdiction, permissions, storage mode
 *   POST /api/form-ocr-review/submissions               submit a reviewed form (any signed-in person; assisted: staff)
 *   GET  /api/form-ocr-review/submissions               the caller's own submissions
 *   GET  /api/form-ocr-review/submissions/:id           one own submission (no values)
 *   GET  /api/form-ocr-review/submissions/:id/values    own values (audited)
 *   POST /api/form-ocr-review/submissions/:id/resubmit  corrected form after staff asked for it
 *   POST /api/form-ocr-review/submissions/:id/delete    delete the submission now
 *   GET  /api/form-ocr-review/queue                     staff queue in the caller's jurisdiction (?status=)
 *   GET  /api/form-ocr-review/queue/:id                 one submission for staff (no values)
 *   GET  /api/form-ocr-review/queue/:id/values          values for an officer (audited)
 *   POST /api/form-ocr-review/queue/:id/status          in_review | action_required | completed (officer)
 *   POST /api/form-ocr-review/receipt/status            status by receipt code (assisted submissions, public)
 *   POST /api/form-ocr-review/receipt/delete            delete by receipt code (public)
 *   GET  /api/form-ocr-review/analytics                 value-free counts and correction rates (officer, auditor)
 *   GET  /api/form-ocr-review/audit-log                 latest audit entries + chain check (auditor)
 *   POST /api/form-ocr-review/retention/purge           delete submissions past their deadline (officer, auditor)
 *
 * Mutations reach this handler only through api/[...path].js, which applies the
 * CSRF / Origin / CORS policy (api/_lib/requestSecurity.js).
 */
import { createRateLimiter, clientKey } from '../abuseGuard.js';
import { bearerToken } from '../firebaseToken.js';
import { resolveRole } from '../../../src/services/roleService.js';
import { SERVICE_VERSION } from '../../../src/services/formOcrCorrectionService.js';
import { FORM_REVIEW_LANGUAGES, publicFormList } from '../../../src/data/formOcrGovernmentForms.js';
import {
  ACTION_REASON_CODES,
  SUBMISSION_STATUSES,
  WORKFLOW_VERSION,
  clampRetentionDays,
  createFormOcrReviewWorkflow,
  resolveFormReviewJurisdiction,
  resolveFormReviewRole,
} from '../../../src/services/formOcrReviewWorkflow.js';
import { getProductionFormOcrReviewStore } from '../formOcrReviewStore.js';
import { createServerFormReviewCrypto, resolveFormReviewSecret } from '../formOcrReviewSecrets.js';

const SERVICE = 'form-ocr-review';
const ID_SEGMENT = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_BODY_CHARS = 20000;

const STATUS_BY_CODE = Object.freeze({
  forbidden: 403,
  wrong_jurisdiction: 403,
  jurisdiction_required: 403,
  not_found: 404,
  bad_state: 409,
  values_erased: 410,
  not_ready: 422,
  values_unreadable: 503,
});

/** Verified Clerk session plus server-side metadata. Roles chosen in the browser are never trusted. */
export async function defaultVerifyFormReviewActor(req) {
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
      role: resolveFormReviewRole(user?.publicMetadata, appRole),
      jurisdiction: resolveFormReviewJurisdiction(user?.publicMetadata, appRole),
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
  try {
    return JSON.stringify(body).length > MAX_BODY_CHARS ? null : body;
  } catch {
    return null;
  }
}

function parseUrl(req) {
  const url = String(req.url || '');
  const [pathname, search = ''] = url.split('?');
  const segments = pathname.split('/').filter(Boolean);
  const start = segments.indexOf(SERVICE);
  const rest = start === -1 ? [] : segments.slice(start + 1);
  const query = {};
  for (const [k, v] of new URLSearchParams(search)) query[k] = v;
  for (const [k, v] of Object.entries(req.query || {})) if (k !== 'path' && typeof v === 'string') query[k] = v;
  return { rest, query };
}

const failure = (res, status, code, extra = {}) => res.status(status).json({ ok: false, code, error: code, ...extra });

function send(res, result, okStatus = 200) {
  if (result && result.ok) return res.status(okStatus).json(result);
  const code = (result && result.code) || 'request_failed';
  const extra = {};
  if (Array.isArray(result?.errors)) extra.errors = result.errors.slice(0, 20);
  if (Array.isArray(result?.unreviewed)) extra.unreviewed = result.unreviewed;
  if (Array.isArray(result?.unacknowledged)) extra.unacknowledged = result.unacknowledged;
  if (typeof result?.field === 'string') extra.field = result.field;
  return failure(res, STATUS_BY_CODE[code] || 400, code, extra);
}

export function createFormOcrReviewHandler({
  verifyActor = defaultVerifyFormReviewActor,
  getStore = getProductionFormOcrReviewStore,
  resolveSecret = resolveFormReviewSecret,
  rateLimiter = createRateLimiter({ limit: 60, windowMs: 60 * 1000 }),
  receiptLimiter = createRateLimiter({ limit: 10, windowMs: 60 * 1000 }),
  submitLimiter = createRateLimiter({ limit: 20, windowMs: 60 * 60 * 1000 }),
  retentionDays = clampRetentionDays(process.env.FORM_OCR_RETENTION_DAYS || undefined),
  nowMs = () => Date.now(),
} = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    const method = String(req.method || 'GET').toUpperCase();
    const { rest, query } = parseUrl(req);
    const ip = clientKey(req.headers || {}) || 'unknown';

    const rate = rateLimiter.take(ip);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      return failure(res, 429, 'rate_limited');
    }
    if (method !== 'GET' && method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return failure(res, 405, 'method_not_allowed');
    }
    if (rest.some((s) => !ID_SEGMENT.test(s))) return failure(res, 400, 'invalid_path');

    if (method === 'GET' && rest.length === 0) {
      // Health and form configuration only: no records, no sign-in needed.
      let storage = { available: false };
      try {
        const store = await getStore();
        storage = { available: true, mode: store.mode };
      } catch {
        // reported through storage.available
      }
      return res.status(200).json({
        ok: true,
        service: SERVICE,
        status: 'healthy',
        workflowVersion: WORKFLOW_VERSION,
        coreServiceVersion: SERVICE_VERSION,
        languages: FORM_REVIEW_LANGUAGES,
        forms: publicFormList(),
        statuses: SUBMISSION_STATUSES,
        reasonCodes: ACTION_REASON_CODES,
        retentionDays,
        storage,
      });
    }

    const secret = resolveSecret();
    if (!secret || !secret.ok) return failure(res, 503, 'secret_not_configured');
    const keys = createServerFormReviewCrypto(secret.secret);

    let body = {};
    if (method === 'POST') {
      body = parseBody(req.body);
      if (!body) return failure(res, 400, 'invalid_body');
    }

    let store;
    try {
      store = await getStore();
    } catch {
      return failure(res, 503, 'storage_unavailable');
    }
    const workflow = createFormOcrReviewWorkflow({ store, sealer: keys.sealer, keyedHash: keys.keyedHash, randomBytes: keys.randomBytes, nowMs, retentionDays });
    const [a, b, c] = rest;

    try {
      // Receipt codes: for applicants helped at a counter without an account of their own.
      if (a === 'receipt' && rest.length === 2 && method === 'POST' && (b === 'status' || b === 'delete')) {
        const limited = receiptLimiter.take(ip);
        if (!limited.allowed) {
          res.setHeader('Retry-After', String(limited.retryAfterSeconds));
          return failure(res, 429, 'rate_limited');
        }
        if (Object.keys(body).some((k) => k !== 'receiptCode') || typeof body.receiptCode !== 'string') return failure(res, 400, 'invalid_body');
        return send(res, b === 'status' ? await workflow.receiptStatus(body.receiptCode) : await workflow.receiptDelete(body.receiptCode));
      }

      const auth = await verifyActor(req);
      if (!auth || !auth.ok) {
        const error = (auth && auth.error) || 'authentication_required';
        return failure(res, (auth && auth.status) || 401, error);
      }
      const actor = { ref: keys.actorRef(auth.actorId), role: auth.role || 'citizen', jurisdiction: auth.jurisdiction || '' };

      if (method === 'GET') {
        if (a === 'me' && rest.length === 1) return send(res, { ...(await workflow.whoami(actor)), secret: secret.ephemeral ? 'ephemeral' : 'configured' });
        if (a === 'submissions' && rest.length === 1) return send(res, await workflow.listOwn(actor));
        if (a === 'submissions' && rest.length === 2) return send(res, await workflow.getOwn(actor, b));
        if (a === 'submissions' && rest.length === 3 && c === 'values') return send(res, await workflow.ownValues(actor, b));
        if (a === 'queue' && rest.length === 1) return send(res, await workflow.listQueue(actor, query));
        if (a === 'queue' && rest.length === 2) return send(res, await workflow.getForStaff(actor, b));
        if (a === 'queue' && rest.length === 3 && c === 'values') return send(res, await workflow.staffValues(actor, b));
        if (a === 'analytics' && rest.length === 1) return send(res, await workflow.analytics(actor));
        if (a === 'audit-log' && rest.length === 1) return send(res, await workflow.auditLog(actor, query));
      } else {
        if (a === 'submissions' && rest.length === 1) {
          const limited = submitLimiter.take(actor.ref);
          if (!limited.allowed) {
            res.setHeader('Retry-After', String(limited.retryAfterSeconds));
            return failure(res, 429, 'rate_limited');
          }
          const submitted = await workflow.submit(actor, body);
          return send(res, submitted, submitted.duplicate ? 200 : 201);
        }
        if (a === 'submissions' && rest.length === 3 && c === 'resubmit') return send(res, await workflow.resubmit(actor, b, body));
        if (a === 'submissions' && rest.length === 3 && c === 'delete') return send(res, await workflow.deleteOwn(actor, b));
        if (a === 'queue' && rest.length === 3 && c === 'status') return send(res, await workflow.setStatus(actor, b, body));
        if (a === 'retention' && rest.length === 2 && b === 'purge') return send(res, await workflow.purgeExpired(actor));
      }
    } catch {
      return failure(res, 503, 'storage_unavailable');
    }
    return failure(res, 404, 'not_found');
  };
}

export default createFormOcrReviewHandler();

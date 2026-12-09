/* global process */
/**
 * api/_lib/handlers/streetlight-outage-reports.js
 *
 * Streetlight outage reporting and municipal review API (#2744). Uses the core
 * service from #2724 through src/services/streetlightOutageWorkflow.js.
 *
 *   GET  /api/streetlight-outage-reports                         public: areas, poles, options, storage mode
 *   GET  /api/streetlight-outage-reports/outages?jurisdiction=&state=open|closed&limit=
 *                                                                public list with status and priority
 *   GET  /api/streetlight-outage-reports/track/:trackingCode     public status timeline for one report
 *   POST /api/streetlight-outage-reports/reports                 signed in: citizen report
 *   GET  /api/streetlight-outage-reports/review-queue?jurisdiction=&state=
 *                                                                staff with "list": queue, notifications, clusters
 *   POST /api/streetlight-outage-reports/outages/:id/verify      reviewer, operator, supervisor
 *   POST /api/streetlight-outage-reports/outages/:id/update      reviewer, operator, supervisor
 *   POST /api/streetlight-outage-reports/outages/:id/resolve     operator, supervisor
 *   GET  /api/streetlight-outage-reports/audit-log?jurisdiction=&limit=   supervisor, auditor
 *
 * POST requests go through the dispatcher's CSRF, Origin and CORS checks
 * (api/_lib/requestSecurity.js). Staff roles come only from server-side Clerk
 * publicMetadata (role "admin" plus optional streetlightRole and jurisdiction).
 */
import { createRateLimiter, clientKey } from '../abuseGuard.js';
import { bearerToken } from '../firebaseToken.js';
import { resolveRole } from '../../../src/services/roleService.js';
import {
  DEFAULT_POLICY,
  RULE_VERSION,
  SCHEMA_VERSION,
  SCENE_LABELS,
  CRITICAL_CLASSES,
  findForbiddenContent,
  sha256Hex,
  stableStringify,
} from '../../../src/services/streetlightOutageService.js';
import {
  WORKFLOW_VERSION,
  CITIZEN_DECLARED_STATES,
  VERIFY_DECISIONS,
  WORK_STAGES,
  AUDIT_READER_ROLES,
  TRACKING_CODE_RE,
  OUTAGE_ID_RE,
  validateJurisdictions,
  publicJurisdiction,
  resolveStreetlightRole,
  can,
  isJurisdictionAuthorized,
  scopeTouchesJurisdiction,
  pseudonymousRef,
  validateCitizenReport,
  assessCitizenReport,
  planIngest,
  verifyOutage,
  updateOutage,
  resolveOutage,
  publicOutageView,
  staffOutageView,
  trackingView,
  sortByPriority,
  feederClusters,
  verifyAuditEntries,
} from '../../../src/services/streetlightOutageWorkflow.js';
import { DEMO_STREETLIGHT_JURISDICTIONS } from '../../../src/data/streetlightOutageJurisdictions.js';
import { getProductionStreetlightOutageStore } from '../streetlightOutageReportStore.js';

const SERVICE = 'streetlight-outage-reports';
const DEV_ACTOR_SALT = 'streetlight-dev-salt-set-STREETLIGHT_ACTOR_SALT';

const STATUS_BY_CODE = {
  forbidden: 403,
  jurisdiction_forbidden: 403,
  not_found: 404,
  bad_state: 409,
  stale_version: 409,
  pole_has_open_outage: 409,
  idempotency_conflict: 409,
  duplicate_report_id: 409,
  report_limit_reached: 409,
  no_change: 409,
  store_full: 503,
};

const ERROR_TEXT = {
  forbidden: 'Your role does not allow this action.',
  jurisdiction_forbidden: 'This outage is outside your area.',
  not_found: 'Outage not found.',
  bad_state: 'This action is not allowed in the current status of the outage.',
  stale_version: 'Someone else changed this outage. Reload it and try again.',
  pole_has_open_outage: 'That pole already has an open outage. Dismiss this one as a duplicate instead.',
  idempotency_conflict: 'This tracking code was already used for a different report. Start a new report.',
  duplicate_report_id: 'This report was already added to the outage.',
  report_limit_reached: 'This outage already has the maximum number of reports.',
  no_change: 'Nothing changed.',
  nothing_to_update: 'Choose a repair stage or a pole to update.',
  invalid_decision: `Decision must be one of: ${VERIFY_DECISIONS.join(', ')}.`,
  final_label_required: `A corrected decision needs a label: ${SCENE_LABELS.join(', ')}.`,
  invalid_note: 'Notes must be under 500 characters and must not contain contact details.',
  note_required: 'Add a short reason for this decision.',
  invalid_work_stage: `Repair stage must be one of: ${WORK_STAGES.join(', ')}.`,
  unknown_pole: 'That pole is not in the inventory for this area.',
  store_full: 'Storage is full. Contact the administrator.',
};

function parseBody(body) {
  if (typeof body === 'string') {
    try {
      const parsed = JSON.parse(body);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
}

function parseUrl(url) {
  const [pathname, search = ''] = String(url || '').split('?');
  const query = {};
  for (const pair of search.split('&')) {
    if (!pair) continue;
    const eq = pair.indexOf('=');
    try {
      if (eq === -1) query[decodeURIComponent(pair)] = '';
      else query[decodeURIComponent(pair.slice(0, eq))] = decodeURIComponent(pair.slice(eq + 1).replace(/\+/g, ' '));
    } catch {
      // ignore malformed escapes
    }
  }
  const segments = pathname.split('/').filter(Boolean);
  return { query, rest: segments[0] === 'api' ? segments.slice(2) : segments.slice(1) };
}

const firstString = (v) => (Array.isArray(v) ? v[0] : v);

/** Clerk verification. Returns { ok, actorId, role, streetlightRole, jurisdiction } or { ok:false, status, error }. */
export async function defaultVerifyStreetlightActor(req) {
  const token = bearerToken(req.headers || {});
  if (!token) return { ok: false, status: 401, error: 'Sign in to continue.' };
  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) return { ok: false, status: 503, error: 'Authentication service is not configured.' };
  try {
    const { verifyToken, createClerkClient } = await import('@clerk/backend');
    const claims = await verifyToken(token, { secretKey });
    const clerk = createClerkClient({ secretKey });
    const user = await clerk.users.getUser(claims.sub);
    const meta = user?.publicMetadata || {};
    return {
      ok: true,
      actorId: claims.sub,
      role: resolveRole(meta),
      streetlightRole: typeof meta.streetlightRole === 'string' ? meta.streetlightRole : null,
      jurisdiction: typeof meta.jurisdiction === 'string' && meta.jurisdiction.trim() ? meta.jurisdiction.trim() : '*',
    };
  } catch {
    return { ok: false, status: 401, error: 'Invalid or expired sign-in. Sign in again.' };
  }
}

export function createStreetlightOutageReportsHandler({
  verifyActor = defaultVerifyStreetlightActor,
  getStore = getProductionStreetlightOutageStore,
  rateLimiter = createRateLimiter({ limit: 60, windowMs: 60 * 1000 }),
  reportLimiter = createRateLimiter({ limit: 10, windowMs: 60 * 60 * 1000 }),
  jurisdictions = DEMO_STREETLIGHT_JURISDICTIONS,
  policy = DEFAULT_POLICY,
  now = () => Date.now(),
  actorSalt = process.env.STREETLIGHT_ACTOR_SALT || DEV_ACTOR_SALT,
} = {}) {
  validateJurisdictions(jurisdictions);
  const byId = new Map(jurisdictions.map((j) => [j.id, j]));
  const pickJurisdiction = (value) => (value === undefined || value === '' ? jurisdictions[0] : byId.get(value) || null);

  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json');
    const send = (status, body) => res.status(status).json(body);
    const fail = (code, fallbackStatus = 400) => send(STATUS_BY_CODE[code] || fallbackStatus, { error: ERROR_TEXT[code] || 'Request not accepted.', code });

    const method = (req.method || 'GET').toUpperCase();
    const parsed = parseUrl(req.url);
    const rawQuery = { ...parsed.query, ...(req.query || {}) };
    delete rawQuery.path;
    const query = Object.fromEntries(Object.entries(rawQuery).map(([k, v]) => [k, firstString(v)]));
    const rest = parsed.rest;

    const ip = clientKey(req.headers || {});
    if (ip) {
      const rate = rateLimiter.take(ip);
      if (!rate.allowed) {
        res.setHeader('Retry-After', String(rate.retryAfterSeconds));
        return send(429, { error: 'Too many requests. Wait a minute and try again.', code: 'ERR_RATE_LIMIT' });
      }
    }

    const nowMs = now();
    const nowIso = new Date(nowMs).toISOString();

    // Public configuration. Works without storage so the page can explain an outage of the store.
    if (method === 'GET' && rest.length === 0) {
      let storage = { available: false, persistent: false };
      try {
        const store = await getStore();
        storage = { available: true, persistent: Boolean(store.persistent) };
      } catch {
        // reported through storage.available
      }
      return send(200, {
        service: SERVICE,
        workflowVersion: WORKFLOW_VERSION,
        ruleVersion: RULE_VERSION,
        coreSchemaVersion: SCHEMA_VERSION,
        jurisdictions: jurisdictions.map(publicJurisdiction),
        declaredStates: CITIZEN_DECLARED_STATES,
        verifyDecisions: VERIFY_DECISIONS,
        finalLabels: SCENE_LABELS,
        workStages: WORK_STAGES,
        criticalClasses: CRITICAL_CLASSES,
        policy: {
          verificationSlaHours: policy.verificationSlaHours,
          ageHours: policy.ageHours,
          criticalAgeFactor: policy.criticalAgeFactor,
          repeatBumpAt: policy.repeatBumpAt,
        },
        storage,
      });
    }

    let store;
    try {
      store = await getStore();
    } catch {
      return send(503, { error: 'Streetlight outage storage is not available. Nothing was saved.', code: 'ERR_STORAGE_UNAVAILABLE' });
    }

    try {
      // ---- public reads -------------------------------------------------------------
      if (method === 'GET' && rest[0] === 'outages' && rest.length === 1) {
        const jurisdiction = pickJurisdiction(query.jurisdiction);
        if (!jurisdiction) return send(400, { error: 'Unknown area.', code: 'ERR_UNKNOWN_JURISDICTION' });
        const state = query.state === 'closed' ? 'closed' : 'open';
        const rows = await store.listOutages({ jurisdiction: jurisdiction.id, state, limit: query.limit });
        const views = rows.map((o) => publicOutageView(o, nowMs, policy));
        return send(200, {
          jurisdiction: jurisdiction.id,
          state,
          generatedAt: nowIso,
          persistent: Boolean(store.persistent),
          outages: state === 'open' ? sortByPriority(views) : views,
        });
      }

      if (method === 'GET' && rest[0] === 'track' && rest.length === 2) {
        const code = rest[1];
        if (!TRACKING_CODE_RE.test(code)) return send(400, { error: 'Tracking codes look like SL-ABCD-EFGH-JKMN-PQRS.', code: 'ERR_INVALID_TRACKING_CODE' });
        const receipt = await store.getReceipt(code);
        const outage = receipt ? await store.getOutage(receipt.outageId) : null;
        if (!outage) return send(404, { error: 'No report with this tracking code.', code: 'not_found' });
        return send(200, { generatedAt: nowIso, outage: trackingView(outage, code, nowMs, { policy }) });
      }

      // ---- everything below needs a signed-in account ----------------------------------
      const auth = await verifyActor(req);
      if (!auth || !auth.ok) return send((auth && auth.status) || 401, { error: (auth && auth.error) || 'Sign in to continue.', code: 'ERR_AUTH' });
      const role = resolveStreetlightRole(auth.role, auth.streetlightRole);
      const scope = typeof auth.jurisdiction === 'string' && auth.jurisdiction.trim() ? auth.jurisdiction.trim() : '*';
      const actorRef = pseudonymousRef(auth.actorId, actorSalt);

      if (method === 'GET' && rest[0] === 'review-queue' && rest.length === 1) {
        if (!can(role, 'list')) return fail('forbidden');
        const jurisdiction = pickJurisdiction(query.jurisdiction);
        if (!jurisdiction) return send(400, { error: 'Unknown area.', code: 'ERR_UNKNOWN_JURISDICTION' });
        if (!scopeTouchesJurisdiction(scope, jurisdiction)) return fail('jurisdiction_forbidden');
        const state = query.state === 'closed' ? 'closed' : 'open';
        const rows = (await store.listOutages({ jurisdiction: jurisdiction.id, state, limit: query.limit }))
          .filter((o) => isJurisdictionAuthorized(scope, o));
        const views = rows.map((o) => staffOutageView(o, nowMs, { policy }));
        const sorted = state === 'open' ? sortByPriority(views) : views;
        return send(200, {
          jurisdiction: jurisdiction.id,
          state,
          role,
          scope,
          generatedAt: nowIso,
          persistent: Boolean(store.persistent),
          outages: sorted,
          notifications: sorted.filter((o) => o.priority.notification).map((o) => ({ ...o.priority.notification, band: o.priority.band })),
          clusters: state === 'open' ? feederClusters(rows, jurisdiction.poles, policy) : [],
        });
      }

      if (method === 'GET' && rest[0] === 'audit-log' && rest.length === 1) {
        if (!AUDIT_READER_ROLES.includes(role)) return fail('forbidden');
        const jurisdiction = pickJurisdiction(query.jurisdiction);
        if (!jurisdiction) return send(400, { error: 'Unknown area.', code: 'ERR_UNKNOWN_JURISDICTION' });
        if (scope !== '*' && scope.toLowerCase() !== jurisdiction.id) return fail('jurisdiction_forbidden');
        const entries = await store.listAudit({ jurisdiction: jurisdiction.id, limit: query.limit });
        return send(200, { jurisdiction: jurisdiction.id, entries, verification: verifyAuditEntries(entries) });
      }

      if (method !== 'POST') return send(404, { error: 'Streetlight outage endpoint not found.', code: 'not_found' });

      const body = parseBody(req.body);
      if (!body) return send(400, { error: 'Request body must be a JSON object.', code: 'ERR_INVALID_JSON' });

      // ---- citizen report -------------------------------------------------------------------
      if (rest[0] === 'reports' && rest.length === 1) {
        const v = validateCitizenReport(body, { jurisdictions, nowMs });
        if (!v.ok) {
          return send(400, {
            error: v.errors[0],
            code: v.code === 'personal_data' ? 'ERR_PERSONAL_DATA' : 'ERR_INVALID_REPORT',
            details: v.errors,
          });
        }
        const limit = reportLimiter.take(actorRef);
        if (!limit.allowed) {
          res.setHeader('Retry-After', String(limit.retryAfterSeconds));
          return send(429, { error: 'You have sent many reports in the last hour. Try again later.', code: 'ERR_REPORT_LIMIT' });
        }
        const report = { ...v.report, reporterBucket: actorRef };
        const assessment = assessCitizenReport(report, v.jurisdiction, policy);
        const result = await store.ingestReport({
          jurisdiction: v.jurisdiction.id,
          reportId: report.reportId,
          payloadHash: sha256Hex(stableStringify(body)),
          poleId: assessment.match.poleId || null,
          nowIso,
          plan: (candidates, id) => planIngest(candidates, { id, jurisdiction: v.jurisdiction, report, assessment, nowIso, actorRef, policy }),
        });
        if (!result.ok) return fail(result.code);
        if (!result.outage) return fail('not_found');
        return send(result.replay ? 200 : 201, {
          trackingCode: report.reportId,
          merged: result.merged,
          replay: result.replay,
          explanation: assessment.explanation.lines,
          poleMatch: { reason: assessment.match.reason, poleId: assessment.match.poleId || null },
          outage: trackingView(result.outage, report.reportId, nowMs, { policy }),
        });
      }

      // ---- municipal review actions ----------------------------------------------------------
      if (rest[0] === 'outages' && rest.length === 3 && ['verify', 'update', 'resolve'].includes(rest[2])) {
        const action = rest[2];
        const needed = action === 'resolve' ? 'resolve_outage' : 'decide';
        if (!can(role, needed)) return fail('forbidden');
        const id = rest[1];
        if (!OUTAGE_ID_RE.test(id)) return send(400, { error: 'Invalid outage id.', code: 'ERR_INVALID_ID' });
        const forbidden = findForbiddenContent(body);
        if (forbidden.length) {
          return send(400, { error: 'Personal data is not accepted in review notes.', code: 'ERR_PERSONAL_DATA', details: forbidden.slice(0, 3) });
        }
        const { expectedVersion } = body;
        if (expectedVersion !== undefined && !Number.isInteger(expectedVersion)) return send(400, { error: 'expectedVersion must be an integer.', code: 'ERR_INVALID_VERSION' });
        const ctx = { role, actorRef, nowIso };
        const mutate = (current) => {
          if (!isJurisdictionAuthorized(scope, current)) return { ok: false, code: 'jurisdiction_forbidden' };
          if (expectedVersion !== undefined && current.version !== expectedVersion) return { ok: false, code: 'stale_version' };
          if (action === 'verify') return verifyOutage(current, body, ctx);
          if (action === 'resolve') return resolveOutage(current, body, ctx);
          const jurisdiction = byId.get(current.jurisdiction);
          return updateOutage(current, body, { ...ctx, poles: jurisdiction ? jurisdiction.poles : [] });
        };
        const result = await store.mutateOutage(id, mutate, { nowIso });
        if (!result.ok) return fail(result.code);
        return send(200, { outage: staffOutageView(result.outage, nowMs, { policy }) });
      }

      return send(404, { error: 'Streetlight outage endpoint not found.', code: 'not_found' });
    } catch {
      return send(503, { error: 'The streetlight service could not complete the request. Nothing was changed; try again.', code: 'ERR_STORAGE' });
    }
  };
}

export default createStreetlightOutageReportsHandler();

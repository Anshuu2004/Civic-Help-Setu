/* global process */
/**
 * api/_lib/handlers/tree-health-reports.js
 *
 * Citizen tree-health reporting and arborist inspection API (#2747). The rules are the merged
 * core in src/services/treeHealthReportingService.js (#2727), connected through
 * src/services/treeHealthReportWorkflow.js. Storage: api/_lib/treeHealthReportStore.js.
 *
 *   GET  /api/tree-health-reports                          service info, storage mode, form options (public)
 *   GET  /api/tree-health-reports/public?jurisdictionId=   reported trees with coarse locations (public)
 *   GET  /api/tree-health-reports/registry?jurisdictionId= registered trees for the form, no precise position (public)
 *   GET  /api/tree-health-reports/weather?jurisdictionId=  current and upcoming weather alerts (public)
 *   POST /api/tree-health-reports/reports                  citizen report (signed in)
 *   GET  /api/tree-health-reports/reports/mine             the caller's reports with status notices (signed in)
 *   GET  /api/tree-health-reports/cases?jurisdictionId=&open=   arborist dashboard (tree staff, own jurisdiction)
 *   GET  /api/tree-health-reports/cases/:id                case detail with trace and audit (tree staff)
 *   POST /api/tree-health-reports/cases/:id/actions        claim | decide | schedule | assess | second_approval | close
 *   POST /api/tree-health-reports/weather                  manual weather alert (supervisor)
 *   GET  /api/tree-health-reports/audit?subjectId=         audit entries and chain check (supervisor, auditor)
 *
 * Mutations pass the dispatcher's CSRF/Origin checks (api/_lib/requestSecurity.js). Removal is
 * never authorised here: it can only be recorded as an arborist assessment, with a second
 * supervisor for protected or unregistered trees, and every response says removalAuthorized: false.
 */

import { createRateLimiter, clientKey } from '../abuseGuard.js';
import { bearerToken } from '../firebaseToken.js';
import { resolveRole } from '../../../src/services/roleService.js';
import { DEFAULT_POLICY, findForbiddenContent } from '../../../src/services/treeHealthReportingService.js';
import {
  ASSESSMENT_ACTIONS, CASE_ACTIONS, CASE_ID_RE, DEFAULT_JURISDICTION_RULES, INSPECTION_STATUSES, OBSERVED_SIGNS,
  REPORTABLE_ISSUES, REPORT_EXPOSURES, REVIEW_DECISIONS, WEATHER_SEVERITIES, WEATHER_TYPES, WORKFLOW_VERSION,
  applyCaseAction, canAccessJurisdiction, canWorkflow, createStaticRegistryProvider, currentAlerts,
  defaultJurisdictionFor, deriveInspectionStatus, isKnownJurisdiction, listJurisdictions, prepareWeatherAlert,
  reprioritiseForWeather, resolveWorkflowActor, submitCitizenReport, toPublicAlert, toPublicCase,
  toPublicRegistryEntry, toReporterCase, toStaffCase,
} from '../../../src/services/treeHealthReportWorkflow.js';
import { getProductionTreeHealthStore } from '../treeHealthReportStore.js';

const ROUTE = 'tree-health-reports';
const DEFAULT_ID_SALT = 'civic-help-setu-tree-health-v1';
const MAX_REPRIORITISE = 200;
const defaultRateLimiter = createRateLimiter({ limit: 60, windowMs: 60 * 1000 });
const defaultSubmitLimiter = createRateLimiter({ limit: 10, windowMs: 60 * 60 * 1000 });

const STATUS_FOR_CODE = Object.freeze({
  forbidden: 403,
  not_found: 404,
  no_review_item: 409,
  bad_state: 409,
  review_required: 409,
  four_eyes_required: 409,
  conflict: 409,
  exists: 409,
  duplicate_report: 409,
});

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

function parseRequest(req) {
  const url = req.url || '';
  const query = {};
  const idx = url.indexOf('?');
  if (idx !== -1) {
    for (const pair of url.slice(idx + 1).split('&')) {
      if (!pair) continue;
      const eq = pair.indexOf('=');
      try {
        if (eq === -1) query[decodeURIComponent(pair)] = '';
        else query[decodeURIComponent(pair.slice(0, eq))] = decodeURIComponent(pair.slice(eq + 1).replace(/\+/g, ' '));
      } catch {
        // Ignore a malformed pair rather than fail the whole request.
      }
    }
  }
  for (const [k, v] of Object.entries(req.query || {})) if (k !== 'path' && typeof v === 'string') query[k] = v;
  const segments = url.split('?')[0].split('/').filter(Boolean);
  const start = segments.indexOf(ROUTE);
  return { query, rest: start === -1 ? [] : segments.slice(start + 1) };
}

/** Clerk session check. Returns the claims resolveWorkflowActor needs; never trusts the request body. */
export async function defaultVerifyTreeHealthActor(req) {
  const token = bearerToken(req.headers || {});
  if (!token) return { ok: false, status: 401, error: 'Sign in to continue.' };
  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) return { ok: false, status: 503, error: 'Authentication service is not configured.' };
  try {
    const { verifyToken, createClerkClient } = await import('@clerk/backend');
    const claims = await verifyToken(token, { secretKey });
    const clerk = createClerkClient({ secretKey });
    const user = await clerk.users.getUser(claims.sub);
    const md = user?.publicMetadata || {};
    const jurisdiction = typeof md.jurisdictionId === 'string' ? md.jurisdictionId : typeof md.jurisdiction === 'string' ? md.jurisdiction : null;
    return {
      ok: true,
      actorId: claims.sub,
      role: resolveRole(md),
      treeRole: typeof md.treeRole === 'string' ? md.treeRole : null,
      jurisdictionId: jurisdiction ? jurisdiction.trim() : null,
    };
  } catch {
    return { ok: false, status: 401, error: 'Invalid or expired sign-in. Sign in again.' };
  }
}

const iso = (ms) => new Date(ms).toISOString();
const send = (res, status, body) => res.status(status).json(body);
const fail = (res, status, code, error, extra = {}) => send(res, status, { error, code, ...extra });

export function createTreeHealthReportsHandler({
  verifyActor = defaultVerifyTreeHealthActor,
  getStore = getProductionTreeHealthStore,
  rateLimiter = defaultRateLimiter,
  submitLimiter = defaultSubmitLimiter,
  registry = createStaticRegistryProvider(),
  weather = null,
  now = Date.now,
  idSalt = process.env.TREE_HEALTH_ID_SALT || DEFAULT_ID_SALT,
  policy = DEFAULT_POLICY,
  jurisdictionRules = DEFAULT_JURISDICTION_RULES,
} = {}) {
  return async function treeHealthReportsHandler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json');
    const method = (req.method || 'GET').toUpperCase();
    const { query, rest } = parseRequest(req);
    const path = rest.join('/');

    const rate = rateLimiter.take(clientKey(req.headers || {}) || 'unknown');
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      return fail(res, 429, 'rate_limited', 'Too many requests. Wait a minute and try again.');
    }

    let store;
    try {
      store = await getStore();
    } catch {
      return fail(res, 503, 'storage_unavailable', 'Report storage is not available. Nothing was saved. If a tree is an immediate danger, call the emergency number 112.');
    }
    // Weather provider interface: { listAlerts({ jurisdictionId }) }. Default: alerts entered by a supervisor.
    const weatherProvider = weather || { listAlerts: ({ jurisdictionId }) => store.listWeatherAlerts({ jurisdictionId }) };
    const nowMs = now();
    const storage = { storage: store.kind, persistent: !!store.persistent };

    const jurisdictionFromQuery = (fallback) => {
      const id = query.jurisdictionId || fallback;
      return isKnownJurisdiction(id) ? id : null;
    };

    // ---- public reads ---------------------------------------------------------------
    if (method === 'GET' && path === '') {
      return send(res, 200, {
        service: ROUTE, status: 'ok', schemaVersion: WORKFLOW_VERSION, ...storage,
        jurisdictions: listJurisdictions(),
        options: {
          issues: REPORTABLE_ISSUES, exposures: REPORT_EXPOSURES, observedSigns: OBSERVED_SIGNS,
          weatherTypes: WEATHER_TYPES, weatherSeverities: WEATHER_SEVERITIES, inspectionStatuses: INSPECTION_STATUSES,
          reviewDecisions: REVIEW_DECISIONS, assessmentActions: ASSESSMENT_ACTIONS, caseActions: CASE_ACTIONS,
        },
        removalAuthorized: false,
      });
    }

    if (method === 'GET' && (path === 'public' || path === 'registry' || path === 'weather')) {
      const jurisdictionId = jurisdictionFromQuery(listJurisdictions()[0].id);
      if (!jurisdictionId) return fail(res, 400, 'invalid_jurisdiction', 'Unknown jurisdiction.');
      if (path === 'registry') {
        const trees = await registry.listTrees(jurisdictionId);
        return send(res, 200, { jurisdictionId, trees: trees.map(toPublicRegistryEntry), source: 'tree-inventory-demo-register' });
      }
      const alerts = currentAlerts(await weatherProvider.listAlerts({ jurisdictionId }), nowMs).map(toPublicAlert);
      if (path === 'weather') return send(res, 200, { jurisdictionId, alerts });
      let page;
      try {
        page = await store.listCases({ jurisdictionId, open: true, limit: query.limit, cursor: query.cursor });
      } catch (err) {
        if (err?.code === 'invalid_cursor') return fail(res, 400, 'invalid_cursor', 'Invalid page cursor.');
        throw err;
      }
      const items = page.items.filter((c) => deriveInspectionStatus(c) !== 'dismissed').map(toPublicCase);
      return send(res, 200, { jurisdictionId, items, nextCursor: page.nextCursor, alerts, ...storage, removalAuthorized: false });
    }

    // ---- everything below needs a signed-in account -------------------------------------
    const auth = await verifyActor(req);
    if (!auth?.ok) {
      const status = auth?.status || 401;
      return fail(res, status, status === 503 ? 'auth_unavailable' : 'unauthenticated', auth?.error || 'Sign in to continue.');
    }
    const actor = resolveWorkflowActor(auth, { salt: idSalt });
    if (!actor) return fail(res, 401, 'unauthenticated', 'Sign in to continue.');

    const body = method === 'POST' ? parseBody(req.body) : null;
    if (method === 'POST') {
      if (!body) return fail(res, 400, 'invalid_body', 'Request body must be a JSON object.');
      const forbidden = findForbiddenContent(body);
      if (forbidden.length) {
        await store.appendAudit([{ at: iso(nowMs), type: 'request.rejected', actorId: actor.ref, actorRole: actor.role, subjectId: null, data: { reason: 'personal_data' } }]);
        return fail(res, 400, 'personal_data_rejected', 'Names, phone numbers, e-mail addresses, faces, vehicle plates and photos are not accepted. Remove them and try again.');
      }
    }

    // ---- citizen report -----------------------------------------------------------------
    if (method === 'POST' && path === 'reports') {
      const quota = submitLimiter.take(actor.ref);
      if (!quota.allowed) {
        res.setHeader('Retry-After', String(quota.retryAfterSeconds));
        return fail(res, 429, 'report_quota', 'You have sent many reports in the last hour. Try again later.');
      }
      const jurisdictionId = isKnownJurisdiction(body.jurisdictionId) ? body.jurisdictionId : null;
      const trees = jurisdictionId ? await registry.listTrees(jurisdictionId) : [];
      const openCases = jurisdictionId
        ? await store.listRecentOpenCases({ jurisdictionId, sinceIso: iso(nowMs - policy.dedupe.windowHours * 3600000) })
        : [];
      const alerts = jurisdictionId ? await weatherProvider.listAlerts({ jurisdictionId }) : [];
      const result = submitCitizenReport({ body, actor, nowMs, trees, openCases, alerts, policy, jurisdictionRules });
      if (!result.ok) {
        if (result.auditEntries?.length) await store.appendAudit(result.auditEntries);
        if (result.code === 'duplicate_report' && result.caseId) {
          const existing = await store.getCase(result.caseId);
          if (existing && existing.reporterBuckets?.includes(actor.ref)) return send(res, 200, { replayed: true, case: toReporterCase(existing), removalAuthorized: false });
        }
        const status = STATUS_FOR_CODE[result.code] || 400;
        return fail(res, status, result.code, status === 409 ? 'This report id was already used. Start a new report.' : 'The report could not be accepted.', { details: result.errors || [] });
      }
      try {
        const saved = await store.commitCase({ record: result.record, expectedVersion: result.expectedVersion, auditEntries: result.auditEntries });
        return send(res, result.created ? 201 : 200, { created: result.created, case: toReporterCase(saved), ...storage, removalAuthorized: false });
      } catch (err) {
        if (err?.code === 'exists') {
          const existing = await store.getCase(result.record.id);
          if (existing && existing.reporterBuckets?.includes(actor.ref) && existing.reports?.some((r) => r.reportId === body.reportId)) {
            return send(res, 200, { replayed: true, case: toReporterCase(existing), removalAuthorized: false });
          }
          return fail(res, 409, 'duplicate_report', 'This report id was already used. Start a new report.');
        }
        if (err?.code === 'conflict') return fail(res, 409, 'conflict', 'Another report for this tree arrived at the same time. Send it again.');
        if (err?.code === 'store_full') return fail(res, 503, 'storage_full', 'Report storage is full. Nothing was saved.');
        throw err;
      }
    }

    if (method === 'GET' && path === 'reports/mine') {
      const items = await store.listCasesByReporter(actor.ref, { limit: query.limit });
      return send(res, 200, { items: items.map(toReporterCase), ...storage, removalAuthorized: false });
    }

    // ---- staff ----------------------------------------------------------------------------
    const denyStaff = async (subjectId, action) => {
      await store.appendAudit([{ at: iso(nowMs), type: 'access.denied', actorId: actor.ref, actorRole: actor.role, subjectId: subjectId || null, data: { action } }]);
      return fail(res, 403, 'forbidden', 'Your account cannot do this for this jurisdiction.');
    };

    if (method === 'GET' && path === 'cases') {
      if (!canWorkflow(actor, 'view_cases')) return denyStaff(null, 'view_cases');
      const jurisdictionId = jurisdictionFromQuery(defaultJurisdictionFor(actor));
      if (!jurisdictionId) return fail(res, 400, 'invalid_jurisdiction', 'Unknown jurisdiction.');
      if (!canAccessJurisdiction(actor, jurisdictionId)) return denyStaff(null, 'view_cases');
      let page;
      try {
        page = await store.listCases({ jurisdictionId, open: query.open !== 'false', limit: query.limit, cursor: query.cursor });
      } catch (err) {
        if (err?.code === 'invalid_cursor') return fail(res, 400, 'invalid_cursor', 'Invalid page cursor.');
        throw err;
      }
      const items = page.items.map((c) => toStaffCase(c, nowMs, policy));
      const attention = {
        reviewOverdue: items.filter((c) => c.attention.reviewOverdue).length,
        inspectionOverdue: items.filter((c) => c.attention.inspectionOverdue).length,
      };
      const alerts = currentAlerts(await weatherProvider.listAlerts({ jurisdictionId }), nowMs).map(toPublicAlert);
      return send(res, 200, { jurisdictionId, role: actor.role, items, nextCursor: page.nextCursor, attention, alerts, ...storage, removalAuthorized: false });
    }

    if (rest[0] === 'cases' && rest.length >= 2) {
      const caseId = rest[1];
      if (!CASE_ID_RE.test(caseId)) return fail(res, 400, 'invalid_case_id', 'Invalid case id.');
      if (!canWorkflow(actor, 'view_cases')) return denyStaff(caseId, 'view_cases');
      const record = await store.getCase(caseId);
      if (!record) return fail(res, 404, 'not_found', 'Case not found.');
      if (!canAccessJurisdiction(actor, record.jurisdictionId)) return denyStaff(caseId, 'jurisdiction');

      if (method === 'GET' && rest.length === 2) {
        const audit = await store.listAudit({ subjectId: caseId, limit: 50 });
        return send(res, 200, { case: toStaffCase(record, nowMs, policy), audit, removalAuthorized: false });
      }

      if (method === 'POST' && rest.length === 3 && rest[2] === 'actions') {
        const { action, expectedVersion, ...input } = body;
        if (expectedVersion !== undefined && expectedVersion !== record.version) {
          return fail(res, 409, 'stale_case', 'This case changed since you opened it. Reload it and try again.');
        }
        const trees = await registry.listTrees(record.jurisdictionId);
        const alerts = await weatherProvider.listAlerts({ jurisdictionId: record.jurisdictionId });
        const result = applyCaseAction({ record, action, input, actor, nowMs, trees, alerts, policy });
        if (!result.ok) {
          if (result.auditEntries?.length) await store.appendAudit(result.auditEntries);
          const status = STATUS_FOR_CODE[result.code] || 400;
          return fail(res, status, result.code, status === 403 ? 'Your role cannot do this.' : 'The action could not be recorded.', result.detail ? { details: [result.detail] } : {});
        }
        try {
          const saved = await store.commitCase({ record: result.record, expectedVersion: result.expectedVersion, auditEntries: result.auditEntries });
          return send(res, 200, { case: toStaffCase(saved, nowMs, policy), removalAuthorized: false });
        } catch (err) {
          if (err?.code === 'conflict') return fail(res, 409, 'stale_case', 'This case changed since you opened it. Reload it and try again.');
          throw err;
        }
      }
      return fail(res, 404, 'not_found', 'Tree health endpoint not found.');
    }

    if (method === 'POST' && path === 'weather') {
      if (!canWorkflow(actor, 'record_weather')) return denyStaff(null, 'record_weather');
      const { jurisdictionId, ...input } = body;
      if (!isKnownJurisdiction(jurisdictionId)) return fail(res, 400, 'invalid_jurisdiction', 'Unknown jurisdiction.');
      if (!canAccessJurisdiction(actor, jurisdictionId)) return denyStaff(null, 'record_weather');
      const prepared = prepareWeatherAlert(input, { jurisdictionId, nowMs, actorRef: actor.ref });
      if (!prepared.ok) return fail(res, 400, prepared.code, 'The weather alert could not be accepted.', { details: prepared.errors });
      const saved = await store.saveWeatherAlert(prepared.alert);
      await store.appendAudit([{ at: iso(nowMs), type: 'weather.recorded', actorId: actor.ref, actorRole: actor.role, subjectId: prepared.alert.id, data: { jurisdictionId, type: prepared.alert.type, severity: prepared.alert.severity, created: saved.created } }]);
      // Re-rank open cases in the jurisdiction with the new alert (bounded).
      const alerts = await weatherProvider.listAlerts({ jurisdictionId });
      let reprioritised = 0;
      let cursor = null;
      let seen = 0;
      do {
        const page = await store.listCases({ jurisdictionId, open: true, limit: 50, cursor });
        for (const c of page.items) {
          const next = reprioritiseForWeather(c, alerts, nowMs, policy);
          if (next) {
            try {
              await store.commitCase({
                record: next, expectedVersion: c.version,
                auditEntries: [{ at: iso(nowMs), type: 'case.reprioritised', actorId: actor.ref, actorRole: actor.role, subjectId: c.id, data: { tier: next.tier, alertId: prepared.alert.id } }],
              });
              reprioritised += 1;
            } catch (err) {
              if (err?.code !== 'conflict') throw err;
            }
          }
        }
        seen += page.items.length;
        cursor = page.nextCursor;
      } while (cursor && seen < MAX_REPRIORITISE);
      return send(res, saved.created ? 201 : 200, { alert: toPublicAlert(saved.alert), created: saved.created, reprioritised });
    }

    if (method === 'GET' && path === 'audit') {
      if (!canWorkflow(actor, 'view_audit')) return denyStaff(null, 'view_audit');
      const subjectId = typeof query.subjectId === 'string' && query.subjectId ? query.subjectId : null;
      if (subjectId) {
        if (!CASE_ID_RE.test(subjectId)) return fail(res, 400, 'invalid_case_id', 'Invalid case id.');
        const record = await store.getCase(subjectId);
        if (!record) return fail(res, 404, 'not_found', 'Case not found.');
        if (!canAccessJurisdiction(actor, record.jurisdictionId)) return denyStaff(subjectId, 'view_audit');
      } else if (actor.scope !== '*') {
        return denyStaff(null, 'view_audit');
      }
      const entries = await store.listAudit({ subjectId, limit: query.limit });
      const chain = subjectId ? null : await store.verifyAudit();
      return send(res, 200, { entries, chain });
    }

    return fail(res, 404, 'not_found', 'Tree health endpoint not found.');
  };
}

export default createTreeHealthReportsHandler();

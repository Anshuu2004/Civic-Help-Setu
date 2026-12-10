/* global process */
/**
 * api/_lib/handlers/signal-outage-reports.js
 *
 * Traffic-signal outage and pedestrian-crossing visibility reports (#2743):
 *   GET  /api/signal-outage-reports                                  public form configuration
 *   POST /api/signal-outage-reports/reports                          signed in: submit a report
 *   GET  /api/signal-outage-reports/reports/mine                     signed in: own reports and status
 *   GET  /api/signal-outage-reports/incidents?jurisdiction=&view=    staff: review queue
 *   POST /api/signal-outage-reports/incidents/:id/claim              reviewer, supervisor
 *   POST /api/signal-outage-reports/incidents/:id/decide             reviewer who claimed it: confirm, correct, dismiss
 *   POST /api/signal-outage-reports/incidents/:id/resolve            maintenance, supervisor: repaired
 *   POST /api/signal-outage-reports/incidents/:id/appeal             a reporter of this incident
 *   POST /api/signal-outage-reports/incidents/:id/appeal-decision    supervisor other than the original reviewer
 *   POST /api/signal-outage-reports/escalations/run                  supervisor: SLA escalation sweep
 *   GET  /api/signal-outage-reports/notifications?jurisdiction=      staff
 *   GET  /api/signal-outage-reports/audit?jurisdiction=              supervisor, auditor
 *
 * The rules live in src/services/signalCrossingMonitorService.js (#2723) and
 * src/services/signalOutageWorkflowService.js; this file does authentication,
 * jurisdiction scoping, rate limits, input limits and HTTP mapping. Mutations also pass
 * the dispatcher's CSRF, Origin and CORS checks (api/_lib/requestSecurity.js).
 *
 * Clerk user ids are never stored. Each person is represented by an HMAC of their id
 * (SIGNAL_OUTAGE_ACTOR_PEPPER), used as the reporter bucket and as the audit actor id.
 */

import { createHmac, randomInt, randomUUID } from 'node:crypto';
import { createRateLimiter, clientKey } from '../abuseGuard.js';
import { bearerToken } from '../firebaseToken.js';
import { resolveRole } from '../../../src/services/roleService.js';
import {
  DEFAULT_POLICY,
  SCHEMA_VERSION,
  findForbiddenContent,
  verifyAuditChain,
} from '../../../src/services/signalCrossingMonitorService.js';
import {
  DEMO_ASSETS,
  DEMO_JURISDICTIONS,
  WORKFLOW_PERMISSIONS,
  applyIncidentAction,
  buildCitizenReport,
  buildPublicConfig,
  buildWorkflowContext,
  canDo,
  citizenStatusFor,
  runEscalationSweep,
  sortIncidentsForQueue,
  submitCitizenReport,
  toCitizenReportView,
  toStaffIncidentView,
  workflowCatalog,
  workflowRoleFor,
} from '../../../src/services/signalOutageWorkflowService.js';
import { getProductionSignalOutageStore } from '../signalOutageStore.js';

const SERVICE = 'signal-outage-reports';
const DEV_PEPPER = 'civic-help-setu/signal-outage/dev-only';
const MAX_BODY_CHARS = 4096;
const INCIDENT_ID = /^inc-[A-Za-z0-9_-]{1,60}$/;
const CLIENT_REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

const defaultRateLimiter = createRateLimiter({ limit: 60, windowMs: 60 * 1000 });
const defaultSubmitLimiter = createRateLimiter({ limit: 10, windowMs: 10 * 60 * 1000 });

/**
 * The HMAC key for actor pseudonyms. The built-in development key is public, so it is
 * refused in production: without SIGNAL_OUTAGE_ACTOR_PEPPER the API answers 503.
 */
export function resolveActorPepper(env = process.env || {}) {
  if (typeof env.SIGNAL_OUTAGE_ACTOR_PEPPER === 'string' && env.SIGNAL_OUTAGE_ACTOR_PEPPER.length >= 16) return env.SIGNAL_OUTAGE_ACTOR_PEPPER;
  const production = env.NODE_ENV === 'production' || env.VERCEL_ENV === 'production' || env.VERCEL_ENV === 'preview';
  return production ? null : DEV_PEPPER;
}

const ACTION_BY_SEGMENT = Object.freeze({
  claim: 'claim',
  decide: 'decide',
  resolve: 'resolve',
  appeal: 'appeal',
  'appeal-decision': 'resolve_appeal',
});

const ALLOWED_KEYS = Object.freeze({
  claim: [],
  decide: ['decision', 'finalLabel', 'note'],
  resolve: ['note'],
  appeal: ['reason'],
  resolve_appeal: ['outcome', 'finalLabel', 'note'],
});

const ERROR_STATUS = Object.freeze({
  forbidden: 403,
  not_your_report: 403,
  not_found: 404,
  bad_state: 409,
  appeal_pending: 409,
  four_eyes_required: 409,
  duplicate_report_id: 409,
});

const ERROR_MESSAGES = Object.freeze({
  forbidden: 'Your role cannot do this.',
  not_your_report: 'Only a person who reported this incident can appeal.',
  not_found: 'Incident not found.',
  bad_state: 'This step is not possible in the current state. Refresh and try again.',
  appeal_pending: 'An appeal is pending. Decide the appeal first.',
  four_eyes_required: 'A different supervisor must decide this appeal.',
  duplicate_report_id: 'This report was already received.',
  invalid_decision: 'Choose confirm, correct or dismiss.',
  final_label_required: 'Choose the correct condition.',
  invalid_final_label: 'That condition does not fit this kind of asset.',
  invalid_note: 'The note is too long or contains contact details.',
  invalid_reason: 'Give a reason of up to 500 characters without contact details.',
  invalid_outcome: 'Choose upheld or rejected.',
});

// Uses the shared error contract code, so the public message stays specific after
// api/_lib/errorContract.js replaces handler messages in production.
const PERSONAL_DATA_BODY = Object.freeze({
  errorVersion: 1,
  code: 'SENSITIVE_DATA_REJECTED',
  error: 'Remove names, phone numbers, e-mail addresses, vehicle numbers and other personal details.',
});

const errorBody = (code, detail) => ({ error: ERROR_MESSAGES[code] || 'The request could not be completed.', code, ...(detail ? { detail } : {}) });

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

function parseUrlQuery(url) {
  const q = {};
  const idx = (url || '').indexOf('?');
  if (idx === -1) return q;
  for (const pair of url.slice(idx + 1).split('&')) {
    if (!pair) continue;
    const eq = pair.indexOf('=');
    try {
      if (eq === -1) q[decodeURIComponent(pair)] = '';
      else q[decodeURIComponent(pair.slice(0, eq))] = decodeURIComponent(pair.slice(eq + 1));
    } catch {
      // Ignore a malformed pair rather than failing the request.
    }
  }
  return q;
}

const firstValue = (v) => (Array.isArray(v) ? v[0] : v);

export function actorRefFor(pepper, actorId) {
  return createHmac('sha256', pepper).update(`actor:${actorId}`).digest('hex').slice(0, 32);
}

function reportIdFor(pepper, actorRef, clientRequestId) {
  return createHmac('sha256', pepper).update(`report:${actorRef}:${clientRequestId}`).digest('hex').slice(0, 32);
}

/** Letters only: a digit run in an id could look like a phone number to the privacy scan. */
function defaultIncidentId() {
  let id = 'inc-';
  for (let i = 0; i < 12; i += 1) id += LETTERS[randomInt(LETTERS.length)];
  return id;
}

export async function defaultVerifySignalActor(req) {
  const token = bearerToken(req.headers || {});
  if (!token) return { ok: false, status: 401, error: 'Sign in to use this service.' };
  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) return { ok: false, status: 503, error: 'Sign-in is not configured on this deployment.' };
  try {
    const { verifyToken, createClerkClient } = await import('@clerk/backend');
    const claims = await verifyToken(token, { secretKey });
    const clerk = createClerkClient({ secretKey });
    const user = await clerk.users.getUser(claims.sub);
    const meta = user?.publicMetadata || {};
    const jurisdiction = typeof meta.jurisdiction === 'string' && meta.jurisdiction.trim() ? meta.jurisdiction.trim() : '*';
    const municipalRole = typeof meta.municipalRole === 'string' ? meta.municipalRole.trim().toLowerCase() : null;
    return { ok: true, actorId: claims.sub, role: resolveRole(meta), jurisdiction, municipalRole };
  } catch {
    return { ok: false, status: 401, error: 'Your sign-in has expired. Sign in again.' };
  }
}

export function createSignalOutageReportsHandler({
  verifyActor = defaultVerifySignalActor,
  getStore = getProductionSignalOutageStore,
  rateLimiter = defaultRateLimiter,
  submitLimiter = defaultSubmitLimiter,
  nowMs = () => Date.now(),
  pepper = null,
  newId = () => randomUUID().replace(/-/g, ''),
  newIncidentId = defaultIncidentId,
  jurisdictions = DEMO_JURISDICTIONS,
  assets = DEMO_ASSETS,
  policy = DEFAULT_POLICY,
} = {}) {
  const known = (code) => typeof code === 'string' && Object.prototype.hasOwnProperty.call(jurisdictions, code);
  const ctxFor = (code) => buildWorkflowContext({ jurisdictionCode: code, jurisdictions, assets, policy, nowMs, newIncidentId, newId });

  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json');

    const method = (req.method || 'GET').toUpperCase();
    const url = req.url || '';
    const query = { ...parseUrlQuery(url), ...(req.query || {}) };
    const segments = url.split('?')[0].split('/').filter(Boolean);
    const rest = segments[0] === 'api' ? segments.slice(2) : segments.slice(1);

    const ip = clientKey(req.headers || {});
    if (ip) {
      const rate = rateLimiter.take(ip);
      if (!rate.allowed) {
        res.setHeader('Retry-After', String(rate.retryAfterSeconds));
        return res.status(429).json({ error: 'Too many requests. Wait a minute and try again.', code: 'ERR_RATE_LIMIT' });
      }
    }

    let store;
    try {
      store = await getStore();
    } catch {
      return res.status(503).json({ error: 'Report storage is not configured on this deployment.', code: 'ERR_STORAGE_UNAVAILABLE' });
    }

    try {
      if (method === 'GET' && rest.length === 0) {
        return res.status(200).json({
          schemaVersion: SCHEMA_VERSION,
          service: SERVICE,
          status: 'ok',
          storage: store.info(),
          ...buildPublicConfig({ jurisdictions, assets }),
        });
      }

      const auth = await verifyActor(req);
      if (!auth || !auth.ok) {
        return res.status(auth?.status || 401).json({ error: auth?.error || 'Sign in to use this service.', code: 'ERR_AUTH' });
      }
      const actorPepper = pepper || resolveActorPepper();
      if (!actorPepper) {
        return res.status(503).json({ error: 'The report service is not configured on this deployment.', code: 'ERR_NOT_CONFIGURED' });
      }
      const actorRef = actorRefFor(actorPepper, String(auth.actorId));
      const role = workflowRoleFor(auth.role, auth.municipalRole);
      const actor = { id: actorRef, role };
      const staffJurisdiction = typeof auth.jurisdiction === 'string' && auth.jurisdiction.trim() ? auth.jurisdiction.trim().toUpperCase() : '*';

      const resolveStaffJurisdiction = (requestedRaw) => {
        const requested = typeof requestedRaw === 'string' && requestedRaw ? requestedRaw.trim().toUpperCase() : '';
        if (staffJurisdiction === '*') {
          return known(requested) ? { ok: true, code: requested } : { ok: false, status: 400, error: 'Choose a supported jurisdiction.' };
        }
        if (requested && requested !== staffJurisdiction) return { ok: false, status: 403, error: 'You can only work on your own jurisdiction.' };
        return known(staffJurisdiction) ? { ok: true, code: staffJurisdiction } : { ok: false, status: 403, error: 'Your jurisdiction is not set up for this workflow.' };
      };
      const staffCanSee = (target) => staffJurisdiction === '*' || staffJurisdiction === String(target || '').toUpperCase();

      let body = null;
      if (method === 'POST') {
        body = parseBody(req.body);
        if (!body) return res.status(400).json({ error: 'The request body must be a JSON object.', code: 'ERR_VALIDATION' });
        if (JSON.stringify(body).length > MAX_BODY_CHARS) return res.status(413).json({ error: 'The request is too large.', code: 'ERR_TOO_LARGE' });
        if (findForbiddenContent(body).length) return res.status(422).json(PERSONAL_DATA_BODY);
      }

      // ---- citizen: submit -------------------------------------------------------
      if (method === 'POST' && rest[0] === 'reports' && rest.length === 1) {
        const limit = submitLimiter.take(actorRef);
        if (!limit.allowed) {
          res.setHeader('Retry-After', String(limit.retryAfterSeconds));
          return res.status(429).json({ error: 'You have sent many reports in a short time. Try again later.', code: 'ERR_RATE_LIMIT' });
        }
        const reportId = typeof body.clientRequestId === 'string' && CLIENT_REQUEST_ID.test(body.clientRequestId)
          ? reportIdFor(actorPepper, actorRef, body.clientRequestId)
          : newId();
        const built = buildCitizenReport(body, { reportId, reporterBucket: actorRef, nowMs: nowMs(), jurisdictions, assets });
        if (!built.ok) {
          if (built.code === 'personal_data') return res.status(422).json(PERSONAL_DATA_BODY);
          return res.status(400).json({ error: built.errors[0], details: built.errors, code: 'ERR_VALIDATION' });
        }
        const ctx = ctxFor(built.jurisdiction.code);
        const result = await store.transact(ctx.jurisdictionCode, { loadOpen: true, reportId }, (state) => submitCitizenReport(state, built, ctx));
        if (!result.ok) return res.status(ERROR_STATUS[result.code] || 400).json(errorBody(result.code));
        if (result.replay) {
          const incident = await store.getIncident(result.report.incidentId);
          return res.status(200).json({ schemaVersion: SCHEMA_VERSION, replay: true, merged: false, report: toCitizenReportView(result.report, incident, { actorRef, assets }) });
        }
        return res.status(201).json({
          schemaVersion: SCHEMA_VERSION,
          replay: false,
          merged: result.merged,
          report: toCitizenReportView(result.report, result.incident, { actorRef, assets }),
          notice: workflowCatalog.t('en', 'review.notice'),
        });
      }

      // ---- citizen: own reports ------------------------------------------------
      if (method === 'GET' && rest[0] === 'reports' && rest[1] === 'mine' && rest.length === 2) {
        const reports = await store.listReportsByReporter(actorRef, { limit: 50 });
        const incidents = await store.getIncidents(reports.map((r) => r.incidentId));
        const byId = new Map(incidents.map((i) => [i.id, i]));
        return res.status(200).json({
          schemaVersion: SCHEMA_VERSION,
          reports: reports.map((r) => toCitizenReportView(r, byId.get(r.incidentId) || null, { actorRef, assets })),
        });
      }

      // ---- staff: queue ----------------------------------------------------------
      if (method === 'GET' && rest[0] === 'incidents' && rest.length === 1) {
        if (!canDo(role, 'list')) return res.status(403).json({ error: 'Municipal staff only.', code: 'forbidden' });
        const j = resolveStaffJurisdiction(firstValue(query.jurisdiction));
        if (!j.ok) return res.status(j.status).json({ error: j.error, code: 'ERR_JURISDICTION' });
        const view = ['open', 'closed', 'all'].includes(query.view) ? query.view : 'open';
        const docs = await store.listIncidents(j.code, { view, limit: 100 });
        const now = nowMs();
        return res.status(200).json({
          schemaVersion: SCHEMA_VERSION,
          actor: { role, jurisdiction: j.code, permissions: [...(WORKFLOW_PERMISSIONS[role] || [])] },
          view,
          incidents: sortIncidentsForQueue(docs).map((d) => toStaffIncidentView(d, { actor, nowMs: now, policy, assets })),
        });
      }

      // ---- staff and reporter: one step on an incident --------------------------
      if (method === 'POST' && rest[0] === 'incidents' && rest.length === 3 && Object.prototype.hasOwnProperty.call(ACTION_BY_SEGMENT, rest[2])) {
        const action = ACTION_BY_SEGMENT[rest[2]];
        const incidentId = rest[1];
        if (!INCIDENT_ID.test(incidentId)) return res.status(400).json({ error: 'Invalid incident id.', code: 'ERR_VALIDATION' });
        if (action !== 'appeal' && role === 'reporter') return res.status(403).json({ error: 'Municipal staff only.', code: 'forbidden' });
        const unknown = Object.keys(body).filter((k) => !ALLOWED_KEYS[action].includes(k));
        if (unknown.length) return res.status(400).json({ error: `Unknown field: ${unknown[0]}`, code: 'ERR_VALIDATION' });

        const existing = await store.getIncident(incidentId);
        if (!existing || !known(existing.jurisdiction)) return res.status(404).json(errorBody('not_found'));
        if (action !== 'appeal' && !staffCanSee(existing.jurisdiction)) {
          return res.status(403).json({ error: 'This incident belongs to another jurisdiction.', code: 'ERR_JURISDICTION' });
        }
        const ctx = ctxFor(existing.jurisdiction);
        const result = await store.transact(existing.jurisdiction, { incidentId }, (state) =>
          applyIncidentAction(state, { action, incidentId, actor, input: body }, ctx));
        if (!result.ok) return res.status(ERROR_STATUS[result.code] || 400).json(errorBody(result.code, result.detail));
        if (action === 'appeal') {
          return res.status(200).json({ schemaVersion: SCHEMA_VERSION, incidentId, status: citizenStatusFor(result.incident) });
        }
        return res.status(200).json({ schemaVersion: SCHEMA_VERSION, incident: toStaffIncidentView(result.incident, { actor, nowMs: nowMs(), policy, assets }) });
      }

      // ---- supervisor: escalation sweep ----------------------------------------
      if (method === 'POST' && rest[0] === 'escalations' && rest[1] === 'run' && rest.length === 2) {
        if (!canDo(role, 'run_escalation')) return res.status(403).json({ error: 'Supervisors only.', code: 'forbidden' });
        const unknown = Object.keys(body).filter((k) => k !== 'jurisdiction');
        if (unknown.length) return res.status(400).json({ error: `Unknown field: ${unknown[0]}`, code: 'ERR_VALIDATION' });
        const j = resolveStaffJurisdiction(body.jurisdiction);
        if (!j.ok) return res.status(j.status).json({ error: j.error, code: 'ERR_JURISDICTION' });
        const ctx = ctxFor(j.code);
        const result = await store.transact(j.code, { loadOpen: true }, (state) => runEscalationSweep(state, { actor }, ctx));
        if (!result.ok) return res.status(ERROR_STATUS[result.code] || 400).json(errorBody(result.code));
        return res.status(200).json({ schemaVersion: SCHEMA_VERSION, checked: result.checked, notified: result.notified, notifications: result.notifications });
      }

      // ---- staff: notifications ---------------------------------------------------
      if (method === 'GET' && rest[0] === 'notifications' && rest.length === 1) {
        if (!canDo(role, 'view_notifications')) return res.status(403).json({ error: 'Municipal staff only.', code: 'forbidden' });
        const j = resolveStaffJurisdiction(firstValue(query.jurisdiction));
        if (!j.ok) return res.status(j.status).json({ error: j.error, code: 'ERR_JURISDICTION' });
        const notifications = await store.listNotifications(j.code, { limit: 50 });
        return res.status(200).json({ schemaVersion: SCHEMA_VERSION, notifications });
      }

      // ---- supervisor and auditor: audit trail -------------------------------------
      if (method === 'GET' && rest[0] === 'audit' && rest.length === 1) {
        if (!canDo(role, 'view_audit')) return res.status(403).json({ error: 'Supervisors and auditors only.', code: 'forbidden' });
        const j = resolveStaffJurisdiction(firstValue(query.jurisdiction));
        if (!j.ok) return res.status(j.status).json({ error: j.error, code: 'ERR_JURISDICTION' });
        const entries = await store.listAudit(j.code, { limit: query.limit || 100 });
        const head = await store.getAuditHead(j.code);
        const ascending = [...entries].reverse();
        const window = ascending.length
          ? verifyAuditChain(ascending, { startSeq: ascending[0].seq, prevHash: ascending[0].prevHash })
          : { ok: true, length: 0 };
        const headMatches = !head || !ascending.length || ascending[ascending.length - 1].hash === head.hash;
        return res.status(200).json({
          schemaVersion: SCHEMA_VERSION,
          entries,
          chain: { ok: window.ok && headMatches, checkedEntries: ascending.length, headSeq: head ? head.seq : 0, headHash: head ? head.hash : null },
        });
      }

      return res.status(404).json({ error: 'Signal outage endpoint not found.', code: 'ERR_NOT_FOUND' });
    } catch (err) {
      // No request data in the log line: only the error class and code.
      console.error(`[${SERVICE}] storage step failed: ${err?.name || 'Error'} ${err?.code || ''}`.trim());
      return res.status(503).json({ error: 'The change could not be saved. Nothing was changed; try again.', code: 'ERR_STORAGE' });
    }
  };
}

export default createSignalOutageReportsHandler();

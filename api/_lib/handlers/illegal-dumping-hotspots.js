/* global process */
/**
 * api/_lib/handlers/illegal-dumping-hotspots.js
 *
 * Illegal-dumping reporting and hotspot inspection workflow (#2745). Uses the existing hotspot service
 * (src/services/dumpingHotspotService.js) through src/services/illegalDumpingWorkflowService.js.
 *
 * Public (no sign-in):
 *   GET  /api/illegal-dumping-hotspots                       wards, waste categories, rules, storage kind
 *   GET  /api/illegal-dumping-hotspots/summary               ward heatmap (small cells withheld), confirmed hotspots
 * Signed-in resident:
 *   GET  /api/illegal-dumping-hotspots/me                    staff role and wards, if any
 *   POST /api/illegal-dumping-hotspots/reports               send a report (place, category, date, description)
 *   GET  /api/illegal-dumping-hotspots/reports/mine          own reports with status
 *   GET  /api/illegal-dumping-hotspots/notifications         own notifications (+ ward feeds for staff)
 * Staff (Clerk publicMetadata.role "admin"; dumpingHotspotRole reviewer | supervisor | inspector | auditor):
 *   GET  /api/illegal-dumping-hotspots/dashboard             review queue, hotspots, tasks in the actor's wards
 *   POST /api/illegal-dumping-hotspots/analyze               run clustering and thresholds (reviewer, supervisor)
 *   POST /api/illegal-dumping-hotspots/reports/:id/review    dumping | not_dumping (reviewer, supervisor)
 *   POST /api/illegal-dumping-hotspots/hotspots/:key/decide  confirmed | dismissed | corrected (reviewer, supervisor)
 *   POST /api/illegal-dumping-hotspots/hotspots/:key/boundary  corrected boundary (supervisor)
 *   POST /api/illegal-dumping-hotspots/hotspots/:key/task    approve an inspection task (supervisor)
 *   POST /api/illegal-dumping-hotspots/tasks/:id/status      inspection progress (supervisor, inspector)
 *   GET  /api/illegal-dumping-hotspots/audit                 recent audit events (supervisor, auditor)
 *
 * POSTs pass the dispatcher's CSRF / Origin checks (api/_lib/requestSecurity.js). Account ids are
 * never stored: reporters and staff are recorded as salted pseudonyms (ILLEGAL_DUMPING_PSEUDONYM_SALT).
 * In production (VERCEL_ENV=production) signed-in routes answer 503 until that salt is set, so the
 * public development salt is never used for real accounts.
 */

import { clientKey, createRateLimiter } from '../abuseGuard.js';
import { bearerToken } from '../firebaseToken.js';
import { resolveRole } from '../../../src/services/roleService.js';
import { findForbiddenContent, sanitizeNote, validateCitizenReport } from '../../../src/services/dumpingHotspotService.js';
import {
  DESCRIPTION_MAX,
  DESCRIPTION_MIN,
  MAX_REPORTS_PER_REPORTER_PER_DAY,
  WARD_IDS,
  WORKFLOW_VERSION,
  buildService,
  citizenReportView,
  collectChanges,
  inWardScope,
  isOpaqueId,
  locationInWard,
  normalizeWardScope,
  pseudonymFor,
  publicConfig,
  publicSummary,
  recentReportCount,
  reportIdFor,
  resolveStaffRole,
  staffCan,
  staffDashboard,
  verifyAuditWindow,
} from '../../../src/services/illegalDumpingWorkflowService.js';
import { getProductionIllegalDumpingStore } from '../illegalDumpingHotspotStore.js';

const SERVICE = 'illegal-dumping-hotspots';
const ID_SEGMENT = /^[A-Za-z0-9_-]{1,64}$/;
const REPORT_BODY_KEYS = new Set(['submissionId', 'wardId', 'location', 'observedOn', 'wasteType', 'description', 'schemaVersion']);
const DEV_SALT = 'civic-help-setu-dev-only-salt';
const MAX_COMMIT_ATTEMPTS = 3;
const defaultRateLimiter = createRateLimiter({ limit: 60, windowMs: 60 * 1000 });

const STATUS_FOR_CODE = {
  forbidden: 403,
  not_found: 404,
  bad_state: 409,
  task_exists: 409,
  hotspot_not_confirmed: 409,
  rule_not_met: 409,
  invalid_transition: 409,
  duplicate_report: 409,
  duplicate_report_id: 409,
  version_conflict: 409,
  task_id_conflict: 409,
};
const MESSAGE_FOR_CODE = {
  forbidden: 'Your account cannot do this.',
  not_found: 'Not found.',
  bad_state: 'This item has changed or is being reviewed by someone else. Refresh and try again.',
  task_exists: 'An inspection task already exists for this hotspot.',
  hotspot_not_confirmed: 'Only a hotspot confirmed by a reviewer can get an inspection task.',
  rule_not_met: 'The hotspot no longer meets the rule (distinct reporters, distinct days, confirmed reports).',
  invalid_transition: 'That status change is not allowed from the current status.',
  duplicate_report: 'You already sent a report for this place, date and category.',
  invalid_note: 'The note must be short and must not contain contact details.',
  invalid_decision: 'Choose confirmed, dismissed or corrected.',
  final_label_required: 'A corrected decision needs a final label (confirmed or false_positive).',
  invalid_label: 'Choose dumping or not_dumping.',
  invalid_boundary: 'A boundary needs 3 to 12 valid points.',
  boundary_area_out_of_range: 'The boundary area is outside the allowed range.',
  outcome_required: 'Choose an outcome to complete the inspection.',
  outcome_not_allowed: 'An outcome can only be recorded when the inspection is completed.',
  invalid_schedule_date: 'The scheduled date must be a valid date (YYYY-MM-DD).',
  reason_required: 'Give a reason to cancel the inspection.',
  invalid_outcome: 'This review result cannot be applied to the hotspot.',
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
      // ignore a malformed pair
    }
  }
  return q;
}

/** Verifies the Clerk session. Returns the raw account facts; the handler turns them into pseudonyms. */
export async function defaultVerifyDumpingActor(req) {
  const token = bearerToken(req.headers || {});
  if (!token) return { ok: false, status: 401, error: 'Sign in to continue.' };
  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) return { ok: false, status: 503, error: 'Sign-in is not configured on this server.' };
  try {
    const { verifyToken, createClerkClient } = await import('@clerk/backend');
    const claims = await verifyToken(token, { secretKey });
    const clerk = createClerkClient({ secretKey });
    const user = await clerk.users.getUser(claims.sub);
    const md = (user && user.publicMetadata) || {};
    return {
      ok: true,
      userId: claims.sub,
      appRole: resolveRole(md),
      dumpingRole: typeof md.dumpingHotspotRole === 'string' ? md.dumpingHotspotRole : null,
      wardIds: Array.isArray(md.dumpingWardIds) ? md.dumpingWardIds : Array.isArray(md.wardIds) ? md.wardIds : null,
    };
  } catch {
    return { ok: false, status: 401, error: 'Your sign-in has expired. Sign in again.' };
  }
}

/** Salt for reporter and staff pseudonyms. Null in production when not configured (fail closed). */
export function defaultPseudonymSalt(env = process.env) {
  if (env && typeof env.ILLEGAL_DUMPING_PSEUDONYM_SALT === 'string' && env.ILLEGAL_DUMPING_PSEUDONYM_SALT.length >= 16) {
    return env.ILLEGAL_DUMPING_PSEUDONYM_SALT;
  }
  return env && env.VERCEL_ENV === 'production' ? null : DEV_SALT;
}

function fail(res, code, extra = {}) {
  return res.status(STATUS_FOR_CODE[code] || 400).json({ error: MESSAGE_FOR_CODE[code] || 'The request could not be completed.', code, ...extra });
}

export function createIllegalDumpingHotspotHandler({
  verifyActor = defaultVerifyDumpingActor,
  getStore = getProductionIllegalDumpingStore,
  rateLimiter = defaultRateLimiter,
  nowMs = () => Date.now(),
  pseudonymSalt = () => defaultPseudonymSalt(),
} = {}) {
  /**
   * Load, run one service operation, persist what changed. Retries when another request committed
   * in between. `op` returns { result, after? }; anything it changed in the service is committed,
   * including audit events for refused actions.
   */
  async function mutate(store, op) {
    for (let attempt = 1; attempt <= MAX_COMMIT_ATTEMPTS; attempt += 1) {
      const state = await store.loadState();
      const at = nowMs();
      const svc = buildService(state, { now: () => new Date(at).toISOString(), nowMs: () => at });
      const result = op(svc, state, at);
      if (result && result.early) return result;
      const exported = svc.exportState();
      const changes = collectChanges(state, exported, { nowIso: new Date(at).toISOString() });
      if (changes.empty) return { ...result, exported };
      try {
        await store.commit({ ...changes, expectedVersion: state.version });
        return { ...result, exported };
      } catch (err) {
        if (err && err.code === 'version_conflict' && attempt < MAX_COMMIT_ATTEMPTS) continue;
        throw err;
      }
    }
    return { result: { ok: false, code: 'version_conflict' } };
  }

  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json');

    const method = (req.method || 'GET').toUpperCase();
    const url = req.url || '';
    const query = { ...parseUrlQuery(url), ...(req.query || {}) };
    const segments = url.split('?')[0].split('/').filter(Boolean);
    const rest = segments[0] === 'api' ? segments.slice(2) : segments.slice(1);
    const route = rest.join('/');

    const rate = rateLimiter.take(clientKey(req.headers || {}) || 'unknown');
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      return res.status(429).json({ error: 'Too many requests. Wait a minute and try again.', code: 'ERR_RATE_LIMIT' });
    }

    let store;
    try {
      store = await getStore();
    } catch {
      return res.status(503).json({ error: 'Report storage is not available right now. Nothing was saved.', code: 'storage_unavailable' });
    }
    const storage = store.kind || 'unknown';

    try {
      if (method === 'GET' && rest.length === 0) {
        return res.status(200).json({ service: SERVICE, status: 'healthy', workflowVersion: WORKFLOW_VERSION, storage, ...publicConfig() });
      }
      if (method === 'GET' && route === 'summary') {
        const state = await store.loadState();
        return res.status(200).json({ storage, summary: publicSummary(state, nowMs()) });
      }

      const auth = await verifyActor(req);
      if (!auth || !auth.ok) {
        return res.status((auth && auth.status) || 401).json({ error: (auth && auth.error) || 'Sign in to continue.', code: 'unauthenticated' });
      }
      if (typeof auth.userId !== 'string' || !auth.userId) return res.status(401).json({ error: 'Sign in to continue.', code: 'unauthenticated' });
      const salt = pseudonymSalt();
      if (!salt) {
        return res.status(503).json({ error: 'Reporting is not configured on this server yet. Nothing was saved.', code: 'pseudonym_salt_missing' });
      }
      const reporterBucket = pseudonymFor('reporter', auth.userId, salt);
      const staffRole = resolveStaffRole({ appRole: auth.appRole, requestedRole: auth.dumpingRole });
      const wardScope = staffRole ? normalizeWardScope(auth.wardIds) : [];
      const staffActor = staffRole ? { id: pseudonymFor('staff', auth.userId, salt), role: staffRole } : null;
      const requireStaff = (action) => {
        if (!staffRole) return { status: 403, error: 'Municipal staff role required.' };
        if (action && !staffCan(staffRole, action)) return { status: 403, error: `The ${staffRole} role cannot do this.` };
        return null;
      };

      if (method === 'GET' && route === 'me') {
        return res.status(200).json({ storage, signedIn: true, staffRole, wardScope, canReport: true });
      }

      if (method === 'GET' && route === 'reports/mine') {
        const state = await store.loadState();
        const mine = state.reports.filter((r) => r.reporterBucket === reporterBucket)
          .sort((a, b) => ((a.submittedAt || '') < (b.submittedAt || '') ? 1 : -1))
          .map((r) => citizenReportView(r, state.hotspots, state.tasks));
        return res.status(200).json({ storage, reports: mine });
      }

      if (method === 'GET' && route === 'notifications') {
        const items = await store.listNotifications({ reporter: reporterBucket, staffWards: staffRole ? wardScope : null, limit: query.limit });
        return res.status(200).json({ storage, notifications: items.map(({ recipient, ...n }) => ({ ...n, forStaff: recipient !== reporterBucket })) });
      }

      if (method === 'GET' && route === 'dashboard') {
        const denied = requireStaff(null);
        if (denied) return res.status(denied.status).json({ error: denied.error, code: 'forbidden' });
        const state = await store.loadState();
        return res.status(200).json({ storage, dashboard: staffDashboard(state, { actorId: staffActor.id, staffRole, wardScope }) });
      }

      if (method === 'GET' && route === 'audit') {
        if (!staffRole || !['supervisor', 'auditor'].includes(staffRole)) return res.status(403).json({ error: 'Supervisor or auditor role required.', code: 'forbidden' });
        const entries = await store.listAudit({ limit: query.limit });
        return res.status(200).json({ storage, entries, window: verifyAuditWindow([...entries].reverse()) });
      }

      if (method !== 'POST') return res.status(404).json({ error: 'Illegal-dumping endpoint not found.', code: 'not_found' });

      const body = parseBody(req.body);
      if (!body) return res.status(400).json({ error: 'Request body must be a JSON object.', code: 'invalid_body' });
      const personal = findForbiddenContent(body);
      if (personal.length) {
        return res.status(400).json({
          error: 'Remove personal details (names, phone numbers, e-mail addresses, vehicle numbers, images) and try again.',
          code: 'personal_data_rejected', details: personal.slice(0, 5),
        });
      }

      // ---- resident report -----------------------------------------------------------------------
      if (route === 'reports') {
        const unknown = Object.keys(body).filter((k) => !REPORT_BODY_KEYS.has(k));
        if (unknown.length) return res.status(400).json({ error: `Unknown field: ${unknown[0]}`, code: 'invalid_report', details: unknown.map((k) => `unknown field: ${k}`) });
        if (!isOpaqueId(body.submissionId) || body.submissionId.length < 8) {
          return res.status(400).json({ error: 'submissionId must be 8 to 64 letters, digits, - or _.', code: 'invalid_report', details: ['submissionId invalid'] });
        }
        const reportId = reportIdFor(reporterBucket, body.submissionId);
        const input = { reportId, wardId: body.wardId, location: body.location, observedOn: body.observedOn, wasteType: body.wasteType, description: body.description };
        if (body.schemaVersion !== undefined) input.schemaVersion = body.schemaVersion;
        const pre = validateCitizenReport(input, { wards: WARD_IDS, nowMs: nowMs(), descriptionMin: DESCRIPTION_MIN, descriptionMax: DESCRIPTION_MAX });
        if (!pre.ok) return res.status(400).json({ error: 'Check the highlighted fields.', code: 'invalid_report', details: pre.errors });
        if (!locationInWard(body.wardId, body.location)) {
          return res.status(400).json({ error: 'The location is outside the selected ward. Check the ward or the coordinates.', code: 'location_outside_ward', details: ['location outside ward'] });
        }
        const out = await mutate(store, (svc, state, at) => {
          const existing = state.reports.find((r) => r.reportId === reportId);
          if (existing) return { early: true, result: { ok: true, replay: true }, report: existing, state };
          if (recentReportCount(state.reports, reporterBucket, at) >= MAX_REPORTS_PER_REPORTER_PER_DAY) return { early: true, result: { ok: false, code: 'daily_limit' } };
          return { result: svc.submitCitizenReport(input, { reporterBucket }) };
        });
        if (out.result.code === 'daily_limit') {
          return res.status(429).json({ error: `You can send up to ${MAX_REPORTS_PER_REPORTER_PER_DAY} reports in 24 hours. Try again later.`, code: 'daily_limit' });
        }
        if (!out.result.ok) return fail(res, out.result.code, out.result.errors ? { details: out.result.errors } : {});
        if (out.result.replay) {
          return res.status(200).json({ storage, replay: true, report: citizenReportView(out.report, out.state.hotspots, out.state.tasks) });
        }
        const saved = out.exported.reports.find((r) => r.reportId === reportId);
        return res.status(201).json({
          storage,
          report: citizenReportView({ ...saved, submittedAt: new Date(nowMs()).toISOString() }, out.exported.hotspots, out.exported.tasks),
          explanation: out.result.explanation ? out.result.explanation.lines : [],
        });
      }

      // ---- staff actions ---------------------------------------------------------------------------
      if (route === 'analyze') {
        const denied = requireStaff('review_report');
        if (denied) return res.status(denied.status).json({ error: denied.error, code: 'forbidden' });
        const out = await mutate(store, (svc) => ({ result: { ok: true, ...svc.analyze() } }));
        return res.status(200).json({ storage, proposed: out.result.proposed.length });
      }

      const [kind, id, action] = rest;
      if (rest.length !== 3 || !ID_SEGMENT.test(id || '')) return res.status(404).json({ error: 'Illegal-dumping endpoint not found.', code: 'not_found' });

      if (kind === 'reports' && action === 'review') {
        const denied = requireStaff('review_report');
        if (denied) return res.status(denied.status).json({ error: denied.error, code: 'forbidden' });
        if (!['dumping', 'not_dumping'].includes(body.label)) return fail(res, 'invalid_label');
        const note = sanitizeNote(body.note ?? '');
        if (!note.ok) return fail(res, 'invalid_note');
        const out = await mutate(store, (svc, state) => {
          const r = state.reports.find((x) => x.reportId === id);
          if (!r) return { early: true, result: { ok: false, code: 'not_found' } };
          if (!inWardScope(wardScope, r.wardId)) return { early: true, result: { ok: false, code: 'out_of_ward' } };
          const reviewed = svc.reviewReport(staffActor, id, body.label, note.value);
          // A reviewed report can complete a cluster: run the deterministic rules again.
          const analysis = reviewed.ok ? svc.analyze() : { proposed: [] };
          return { result: { ...reviewed, proposed: analysis.proposed.length } };
        });
        if (out.result.code === 'out_of_ward') return res.status(403).json({ error: 'This report is outside your wards.', code: 'out_of_ward' });
        if (!out.result.ok) return fail(res, out.result.code);
        return res.status(200).json({ storage, reportId: id, humanLabel: body.label, modelDisagreed: !!out.result.modelDisagreed, proposed: out.result.proposed });
      }

      if (kind === 'hotspots' && ['decide', 'boundary', 'task'].includes(action)) {
        const needed = { decide: 'decide', boundary: 'edit_boundary', task: 'create_task' }[action];
        const denied = requireStaff(needed);
        if (denied) return res.status(denied.status).json({ error: denied.error, code: 'forbidden' });
        const note = sanitizeNote(body.note ?? '');
        if (!note.ok) return fail(res, 'invalid_note');
        if (action === 'decide') {
          if (!['confirmed', 'dismissed', 'corrected'].includes(body.decision)) return fail(res, 'invalid_decision');
          if (body.decision === 'corrected' && !['confirmed', 'false_positive'].includes(body.finalLabel)) return fail(res, 'final_label_required');
        }
        if (action === 'boundary' && (!Array.isArray(body.vertices) || body.vertices.length > 12)) return fail(res, 'invalid_boundary');
        const out = await mutate(store, (svc, state) => {
          const h = state.hotspots.find((x) => x.key === id);
          if (!h) return { early: true, result: { ok: false, code: 'not_found' } };
          if (!inWardScope(wardScope, h.wardId)) return { early: true, result: { ok: false, code: 'out_of_ward' } };
          if (action === 'boundary') {
            const vertices = body.vertices.map((v) => ({ lat: Number(v && v.lat), lon: Number(v && v.lon) }));
            return { result: svc.registry.correctBoundary(staffActor, id, vertices) };
          }
          if (action === 'task') return { result: svc.createInspectionTask(staffActor, id, { note: note.value }) };
          const itemId = `rev-${id}`;
          const item = svc.queue.get(itemId);
          if (!item) return { early: true, result: { ok: false, code: 'not_found' } };
          if (item.status === 'pending') {
            const claimed = svc.queue.claim(staffActor, itemId);
            if (!claimed.ok) return { result: claimed };
          }
          const decided = svc.queue.decide(staffActor, itemId, { decision: body.decision, finalLabel: body.decision === 'corrected' ? body.finalLabel : null, note: note.value });
          if (!decided.ok) return { result: decided };
          return { result: svc.registry.applyReview(id, decided.item) };
        });
        if (out.result.code === 'out_of_ward') return res.status(403).json({ error: 'This hotspot is outside your wards.', code: 'out_of_ward' });
        if (!out.result.ok) return fail(res, out.result.code);
        return res.status(200).json({
          storage,
          hotspotKey: id,
          status: out.result.hotspot ? out.result.hotspot.status : 'task_created',
          taskId: out.result.task ? out.result.task.id : undefined,
        });
      }

      if (kind === 'tasks' && action === 'status') {
        const denied = requireStaff('update_task');
        if (denied) return res.status(denied.status).json({ error: denied.error, code: 'forbidden' });
        const note = sanitizeNote(body.note ?? '');
        if (!note.ok) return fail(res, 'invalid_note');
        const out = await mutate(store, (svc, state) => {
          const task = state.tasks.find((x) => x.id === id);
          if (!task) return { early: true, result: { ok: false, code: 'not_found' } };
          if (!inWardScope(wardScope, task.wardId)) return { early: true, result: { ok: false, code: 'out_of_ward' } };
          return {
            result: svc.registry.updateTaskStatus(staffActor, id, {
              status: body.status, outcome: body.outcome ?? null, scheduledFor: body.scheduledFor ?? null, note: note.value,
            }),
          };
        });
        if (out.result.code === 'out_of_ward') return res.status(403).json({ error: 'This task is outside your wards.', code: 'out_of_ward' });
        if (!out.result.ok) return fail(res, out.result.code);
        return res.status(200).json({ storage, taskId: id, status: out.result.task.status, outcome: out.result.task.outcome || null });
      }

      return res.status(404).json({ error: 'Illegal-dumping endpoint not found.', code: 'not_found' });
    } catch (err) {
      if (err && err.code === 'version_conflict') return fail(res, 'version_conflict', { error: 'Many changes at once. Nothing was lost; try again.' });
      if (err && (err.code === 'storage_unavailable' || err.code === 'commit_too_large' || err.code === 'audit_chain_mismatch')) {
        return res.status(503).json({ error: 'Report storage is not available right now. Nothing was saved.', code: err.code });
      }
      return res.status(500).json({ error: 'Something went wrong. Nothing was saved.', code: 'internal_error' });
    }
  };
}

export default createIllegalDumpingHotspotHandler();

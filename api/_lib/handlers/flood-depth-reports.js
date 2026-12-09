/* global process */
/**
 * api/_lib/handlers/flood-depth-reports.js
 *
 * Flood-depth reporting and advisory workflow API (#2748). Builds on the estimation
 * service merged in #2868 (src/services/floodDepthEstimationService.js) through
 * src/services/floodReportWorkflowService.js; nothing here estimates depth itself.
 *
 *   GET  /api/flood-depth-reports                          public: form reference data, storage mode
 *   GET  /api/flood-depth-reports/advisories?locale=       public: published advisories and report locations per area
 *   GET  /api/flood-depth-reports/notifications?areaId=    public: notifications about published advisories
 *   GET  /api/flood-depth-reports/reports/:id/status       public with the receipt number: report status
 *   POST /api/flood-depth-reports/reports                  signed in: submit a report (the area is re-assessed)
 *   GET  /api/flood-depth-reports/dashboard                officer: assessments, reports, readings in scope
 *   GET  /api/flood-depth-reports/audit-log                officer: hash-chained audit entries in scope
 *   POST /api/flood-depth-reports/assessments/:id/decision   officer: { decision: approve|reject, note }
 *   POST /api/flood-depth-reports/assessments/:id/correction officer: { lowCm, highCm|null, note }
 *   POST /api/flood-depth-reports/readings                 officer: official gauge, rainfall or elevation reading
 *   POST /api/flood-depth-reports/areas/:areaId/reassess   officer: run the assessment again now
 *
 * Officers are Clerk users whose server-controlled publicMetadata has
 * `floodRole: "duty_officer" | "emergency_officer"` and a `jurisdiction` ('*' or a
 * comma-separated list). Everyone else who signs in is a resident. CSRF and Origin
 * checks for the POST routes come from the dispatcher (api/_lib/requestSecurity.js).
 * Audit entries and stored decisions use a one-way reference of the user id, never
 * the id, name or contact details.
 */

import { createHash, randomUUID } from 'node:crypto';
import { createRateLimiter, clientKey } from '../abuseGuard.js';
import { bearerToken } from '../firebaseToken.js';
import { FloodStoreError, getProductionFloodDepthStore } from '../floodDepthReportStore.js';
import {
  FLOOD_WORKFLOW_SCHEMA_VERSION,
  FloodWorkflowError,
  MAX_REPORTS_PER_ASSESSMENT,
  OFFICER_ROLES,
  REPORT_WINDOW_MINUTES,
  buildAssessment,
  buildPublicAreaSummaries,
  correctAssessment,
  createFloodRegistry,
  createReportRecord,
  decideAssessment,
  describeRegistry,
  findPersonalData,
  jurisdictionCovers,
  notificationsFor,
  prepareAuditEntry,
  reportStatusView,
  toOfficerAssessment,
  validateFloodReportInput,
} from '../../../src/services/floodReportWorkflowService.js';
import {
  createCompositeProvider,
  createManualEntryProvider,
  createSyntheticFixtureProvider,
  validateOfficialReading,
} from '../../../src/services/floodEvidenceProviders.js';
import { floodText, levelWord, pickLabel, resolveFloodLocale } from '../../../src/services/floodReportingI18n.js';

const SERVICE = 'flood-depth-reports';
const MS_MIN = 60000;
const RECEIPT_RE = /^FDR-[a-f0-9]{20}$/;
const ASSESSMENT_RE = /^FDA-[a-f0-9]{20}$/;
const AREA_RE = /^[a-z0-9][a-z0-9_-]{1,63}$/i;
const IDEMPOTENCY_RE = /^[A-Za-z0-9._:-]{8,128}$/;

const defaultRateLimiter = createRateLimiter({ limit: 60, windowMs: MS_MIN });
const defaultReportLimiter = createRateLimiter({ limit: 6, windowMs: 10 * MS_MIN });

const STORE_ERROR_STATUS = {
  idempotency_conflict: 409,
  version_conflict: 409,
  duplicate_id: 409,
  not_found: 404,
  invalid_cursor: 400,
  storage_unavailable: 503,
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
      else q[decodeURIComponent(pair.slice(0, eq))] = decodeURIComponent(pair.slice(eq + 1).replace(/\+/g, ' '));
    } catch {
      // ignore malformed pairs
    }
  }
  return q;
}

function header(req, name) {
  const headers = req.headers || {};
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name);
  const value = key ? headers[key] : undefined;
  return Array.isArray(value) ? value[0] : value;
}

const sha256 = (text) => createHash('sha256').update(text).digest('hex');

/** One-way, stable reference for a signed-in user. Used in audit entries and decisions. */
export function actorReference(actorId) {
  return `u-${sha256(`flood-depth-reports:${actorId}`).slice(0, 20)}`;
}

export async function defaultVerifyFloodActor(req) {
  const token = bearerToken(req.headers || {});
  if (!token) return { ok: false, status: 401, error: 'unauthenticated' };
  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) return { ok: false, status: 503, error: 'auth_not_configured' };
  try {
    const { verifyToken, createClerkClient } = await import('@clerk/backend');
    const claims = await verifyToken(token, { secretKey });
    const clerk = createClerkClient({ secretKey });
    const user = await clerk.users.getUser(claims.sub);
    const meta = user?.publicMetadata || {};
    const floodRole = typeof meta.floodRole === 'string' ? meta.floodRole.trim().toLowerCase() : '';
    const role = OFFICER_ROLES.includes(floodRole) ? floodRole : 'citizen';
    const jurisdiction = typeof meta.jurisdiction === 'string' ? meta.jurisdiction.trim() : '';
    return { ok: true, actorId: claims.sub, role, jurisdiction };
  } catch {
    return { ok: false, status: 401, error: 'invalid_token' };
  }
}

function defaultIdFactory(prefix) {
  return `${prefix}-${randomUUID().replace(/-/g, '').slice(0, 20)}`;
}

export function createFloodDepthReportsHandler({
  verifyActor = defaultVerifyFloodActor,
  getStore = getProductionFloodDepthStore,
  rateLimiter = defaultRateLimiter,
  reportLimiter = defaultReportLimiter,
  registry = createFloodRegistry(),
  evidenceProvider = null,
  now = () => Date.now(),
  newId = defaultIdFactory,
} = {}) {
  const providerFor = (store) =>
    evidenceProvider ||
    createCompositeProvider([
      ...(process.env.FLOOD_DEPTH_SYNTHETIC_EVIDENCE === 'false' ? [] : [createSyntheticFixtureProvider()]),
      createManualEntryProvider({ listReadings: (q) => store.listReadings(q) }),
    ]);

  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json');
    const send = (status, body) => res.status(status).json({ schemaVersion: FLOOD_WORKFLOW_SCHEMA_VERSION, ...body });
    const fail = (status, error, details) => res.status(status).json({ error, ...(details ? { details } : {}) });

    const method = (req.method || 'GET').toUpperCase();
    const url = req.url || '';
    const query = { ...parseUrlQuery(url), ...(req.query || {}) };
    const segments = url.split('?')[0].split('/').filter(Boolean);
    const rest = segments[0] === 'api' ? segments.slice(2) : segments.slice(1);
    const locale = resolveFloodLocale(query.locale);

    const ip = clientKey(req.headers || {});
    if (ip) {
      const rate = rateLimiter.take(`ip:${ip}`);
      if (!rate.allowed) {
        res.setHeader('Retry-After', String(rate.retryAfterSeconds));
        return fail(429, 'rate_limited');
      }
    }

    let store = null;
    let storeError = null;
    try {
      store = await getStore();
    } catch (err) {
      storeError = err;
    }
    const storage = store ? { kind: store.kind, persistent: Boolean(store.persistent) } : { kind: 'unavailable', persistent: false };
    const nowMs = now();

    if (method === 'GET' && rest.length === 0) {
      return send(200, { service: SERVICE, storage, ...describeRegistry(registry, { now: nowMs, locale }) });
    }
    if (!store) {
      return fail(503, storeError instanceof FloodStoreError ? storeError.code : 'storage_unavailable');
    }

    const audit = async (type, actorRef, subjectId, detail, extra = {}) => {
      const entry = prepareAuditEntry(type, actorRef, subjectId, detail, nowMs);
      await store.appendAudit({ ...entry, ...extra });
    };

    const assessArea = async (area, trigger, actorRef) => {
      const reports = await store.listReports({
        areaId: area.areaId,
        sinceMs: nowMs - REPORT_WINDOW_MINUTES * MS_MIN,
        limit: MAX_REPORTS_PER_ASSESSMENT,
      });
      const evidence = await providerFor(store).getEvidence({ areaId: area.areaId, now: nowMs });
      const record = buildAssessment({ id: newId('FDA'), area, reports, evidence, registry, now: nowMs, trigger });
      const { superseded } = await store.createAssessment(record);
      for (const n of notificationsFor(record, { newId: () => newId('FDN'), now: nowMs })) await store.appendNotification(n);
      await audit('flood.assessment_created', actorRef, record.id, {
        areaId: area.areaId,
        level: record.advisory.level,
        status: record.status,
        trigger,
        reportCount: record.reportIds.length,
        supersededCount: superseded.length,
      }, { role: 'system', jurisdiction: area.jurisdiction });
      return record;
    };

    const reportsByIdFor = async (items) => {
      const map = new Map();
      const byArea = new Map();
      for (const r of items) {
        const t = Date.parse(r.createdAt);
        byArea.set(r.areaId, Math.min(byArea.get(r.areaId) ?? t, t));
      }
      for (const [areaId, oldest] of byArea) {
        const reports = await store.listReports({ areaId, sinceMs: oldest - REPORT_WINDOW_MINUTES * MS_MIN, limit: 500 });
        for (const rep of reports) map.set(rep.id, rep);
      }
      return map;
    };

    const notificationView = (n) => {
      const area = registry.getArea(n.areaId);
      const areaLabel = pickLabel(area && area.label, locale) || n.areaId;
      return {
        id: n.id,
        at: n.at,
        kind: n.kind,
        areaId: n.areaId,
        assessmentId: n.assessmentId,
        level: n.level,
        requiredRole: n.requiredRole,
        message: floodText(locale, `notif.${n.kind}`, { level: levelWord(locale, n.level), area: areaLabel }),
        ariaLive: n.audience === 'public' && ['warning', 'emergency_candidate'].includes(n.level) ? 'assertive' : 'polite',
      };
    };

    try {
      /* ------------------------------------------------------------ public reads */
      if (method === 'GET' && rest[0] === 'advisories' && rest.length === 1) {
        const { items } = await store.listAssessments({ limit: 200 });
        const reports = await store.listReports({ sinceMs: nowMs - REPORT_WINDOW_MINUTES * MS_MIN, limit: 500 });
        const areas = buildPublicAreaSummaries({ assessments: items, reports, registry, now: nowMs, locale });
        return send(200, { generatedAt: new Date(nowMs).toISOString(), storage, areas });
      }

      if (method === 'GET' && rest[0] === 'notifications' && rest.length === 1) {
        const areaId = typeof query.areaId === 'string' && registry.getArea(query.areaId) ? query.areaId : null;
        const items = await store.listNotifications({ audience: 'public', areaId, limit: query.limit });
        return send(200, { notifications: items.map(notificationView) });
      }

      if (method === 'GET' && rest[0] === 'reports' && rest.length === 3 && rest[2] === 'status') {
        if (!RECEIPT_RE.test(rest[1])) return fail(400, 'invalid_receipt');
        const report = await store.getReport(rest[1]);
        if (!report) return fail(404, 'not_found');
        const assessment = report.assessmentId ? await store.getAssessment(report.assessmentId) : null;
        return send(200, { status: reportStatusView(report, assessment, { now: nowMs, registry, locale }) });
      }

      /* -------------------------------------------------------- signed-in routes */
      const auth = await verifyActor(req);
      if (!auth?.ok) return fail(auth?.status || 401, auth?.error || 'unauthenticated');
      const actorRef = actorReference(auth.actorId);
      const isOfficer = OFFICER_ROLES.includes(auth.role);
      const requireOfficer = () => {
        if (!isOfficer) return fail(403, 'officer_role_required');
        if (!auth.jurisdiction) return fail(403, 'no_jurisdiction_assigned');
        return null;
      };

      if (method === 'POST' && rest[0] === 'reports' && rest.length === 1) {
        const limited = reportLimiter.take(`actor:${actorRef}`);
        if (!limited.allowed) {
          res.setHeader('Retry-After', String(limited.retryAfterSeconds));
          return fail(429, 'rate_limited');
        }
        const body = parseBody(req.body);
        if (!body) return fail(400, 'invalid_body');
        const valid = validateFloodReportInput(body, { now: nowMs, registry });
        if (!valid.ok) return fail(400, valid.personalData ? 'personal_data_not_accepted' : 'invalid_report', valid.errors);
        const rawKey = header(req, 'idempotency-key');
        if (rawKey !== undefined && !IDEMPOTENCY_RE.test(String(rawKey))) return fail(400, 'invalid_idempotency_key');
        const idempotencyKey = rawKey ? sha256(`${actorRef}:${rawKey}`) : null;
        const fingerprint = sha256(JSON.stringify(valid.report));
        const record = createReportRecord(valid.report, { id: newId('FDR'), now: nowMs });
        const { report, replayed } = await store.createReport(record, { idempotencyKey, fingerprint });
        let assessment = null;
        if (replayed) {
          assessment = report.assessmentId ? await store.getAssessment(report.assessmentId) : null;
        } else {
          await audit('flood.report_received', actorRef, report.id, {
            areaId: report.areaId,
            measurementType: report.measurement.type,
            atReferenceSite: Boolean(report.siteId),
          }, { role: 'citizen', jurisdiction: report.jurisdiction });
        }
        // A replay whose first attempt stored the report but failed before the assessment
        // finished is assessed now, so a retry always ends with an assessed report.
        if (!assessment) {
          assessment = await assessArea(registry.getArea(report.areaId), 'report', 'system');
          report.assessmentId = assessment.id;
        }
        return send(replayed ? 200 : 201, {
          replayed,
          report: { id: report.id, receivedAt: report.receivedAt },
          status: reportStatusView(report, assessment, { now: nowMs, registry, locale }),
        });
      }

      if (method === 'GET' && rest[0] === 'dashboard' && rest.length === 1) {
        const denied = requireOfficer();
        if (denied) return denied;
        const areaId = typeof query.areaId === 'string' && registry.getArea(query.areaId) ? query.areaId : null;
        const page = await store.listAssessments({ jurisdictions: auth.jurisdiction, areaId, limit: query.limit || 30, cursor: query.cursor });
        const reportsById = await reportsByIdFor(page.items);
        const readings = await store.listReadings({ jurisdictions: auth.jurisdiction, limit: 20 });
        const notifications = await store.listNotifications({ audience: 'officers', jurisdictions: auth.jurisdiction, limit: 20 });
        const areas = registry.areas
          .filter((a) => jurisdictionCovers(auth.jurisdiction, a.jurisdiction))
          .map((a) => ({ areaId: a.areaId, label: pickLabel(a.label, locale) }));
        return send(200, {
          role: auth.role,
          storage,
          areas,
          assessments: page.items.map((r) => toOfficerAssessment(r, { now: nowMs, registry, locale, reportsById })),
          nextCursor: page.nextCursor,
          readings,
          notifications: notifications.map(notificationView),
        });
      }

      if (method === 'GET' && rest[0] === 'audit-log' && rest.length === 1) {
        const denied = requireOfficer();
        if (denied) return denied;
        const entries = await store.listAudit({ jurisdictions: auth.jurisdiction, limit: query.limit });
        return send(200, { entries });
      }

      if (method === 'POST' && rest[0] === 'assessments' && rest.length === 3 && ['decision', 'correction'].includes(rest[2])) {
        const denied = requireOfficer();
        if (denied) return denied;
        if (!ASSESSMENT_RE.test(rest[1])) return fail(400, 'invalid_assessment_id');
        const body = parseBody(req.body);
        if (!body) return fail(400, 'invalid_body');
        const personal = findPersonalData(body, []);
        if (personal.length) return fail(400, 'personal_data_not_accepted', personal);
        const record = await store.getAssessment(rest[1]);
        if (!record) return fail(404, 'not_found');
        if (!jurisdictionCovers(auth.jurisdiction, record.jurisdiction)) return fail(403, 'outside_jurisdiction');
        const actor = { type: 'human', id: actorRef, role: auth.role };
        const result = rest[2] === 'decision'
          ? decideAssessment(record, actor, { decision: body.decision, note: body.note }, nowMs)
          : correctAssessment(record, actor, { lowCm: body.lowCm, highCm: body.highCm === undefined ? null : body.highCm, note: body.note }, nowMs);
        const { superseded } = await store.updateAssessment(result.record, record.version);
        const extra = { role: auth.role, jurisdiction: record.jurisdiction };
        for (const e of result.auditEvents) {
          await store.appendAudit({ at: e.at, type: e.type, actorRef: e.actorId, subjectId: e.subjectId, detail: e.detail, ...extra });
        }
        await audit(rest[2] === 'decision' ? 'flood.advisory_decided' : 'flood.advisory_corrected', actorRef, record.id, {
          status: result.record.status,
          level: result.record.advisory.level,
          fromLevel: record.advisory.level,
          supersededCount: superseded.length,
        }, extra);
        for (const n of notificationsFor(result.record, { newId: () => newId('FDN'), now: nowMs })) await store.appendNotification(n);
        const reportsById = await reportsByIdFor([result.record]);
        return send(200, { assessment: toOfficerAssessment(result.record, { now: nowMs, registry, locale, reportsById }) });
      }

      if (method === 'POST' && rest[0] === 'readings' && rest.length === 1) {
        const denied = requireOfficer();
        if (denied) return denied;
        const body = parseBody(req.body);
        if (!body) return fail(400, 'invalid_body');
        const personal = findPersonalData(body, []);
        if (personal.length) return fail(400, 'personal_data_not_accepted', personal);
        const valid = validateOfficialReading(body, { now: nowMs, isKnownArea: (id) => Boolean(registry.getArea(id)) });
        if (!valid.ok) return fail(400, 'invalid_reading', valid.errors);
        const area = registry.getArea(valid.reading.areaId);
        if (!jurisdictionCovers(auth.jurisdiction, area.jurisdiction)) return fail(403, 'outside_jurisdiction');
        const reading = {
          ...valid.reading,
          id: newId('FDO'),
          jurisdiction: area.jurisdiction,
          enteredByRef: actorRef,
          enteredAt: new Date(nowMs).toISOString(),
        };
        await store.addReading(reading);
        await audit('flood.reading_recorded', actorRef, reading.id, { areaId: area.areaId, kind: reading.kind }, { role: auth.role, jurisdiction: area.jurisdiction });
        const record = await assessArea(area, 'reading', actorRef);
        const reportsById = await reportsByIdFor([record]);
        return send(201, { reading, assessment: toOfficerAssessment(record, { now: nowMs, registry, locale, reportsById }) });
      }

      if (method === 'POST' && rest[0] === 'areas' && rest.length === 3 && rest[2] === 'reassess') {
        const denied = requireOfficer();
        if (denied) return denied;
        const area = AREA_RE.test(rest[1]) ? registry.getArea(rest[1]) : null;
        if (!area) return fail(404, 'unknown_area');
        if (!jurisdictionCovers(auth.jurisdiction, area.jurisdiction)) return fail(403, 'outside_jurisdiction');
        const record = await assessArea(area, 'reassess', actorRef);
        const reportsById = await reportsByIdFor([record]);
        return send(201, { assessment: toOfficerAssessment(record, { now: nowMs, registry, locale, reportsById }) });
      }

      return fail(404, 'not_found');
    } catch (err) {
      if (err instanceof FloodWorkflowError) return fail(err.status, err.code, err.details);
      if (err instanceof FloodStoreError) return fail(STORE_ERROR_STATUS[err.code] || 503, err.code);
      return fail(503, 'storage_error');
    }
  };
}

export default createFloodDepthReportsHandler();

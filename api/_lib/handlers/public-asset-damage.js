/* global process */
/**
 * api/_lib/handlers/public-asset-damage.js
 *
 * Public-asset damage reporting and repair tracking (#2749). Wires the merged
 * service (src/services/publicAssetDamageService.js, #2729) to storage through the
 * workflow layer (src/services/publicAssetDamageWorkflow.js).
 *
 *   GET  /api/public-asset-damage                         health and storage kind (public)
 *   GET  /api/public-asset-damage/registry                asset registry search for the form (public)
 *   POST /api/public-asset-damage/reports                 send a report (signed in)
 *   GET  /api/public-asset-damage/my-reports              own reports and updates (signed in)
 *   POST /api/public-asset-damage/reports/:id/reopen      owner reopens a resolved report
 *   POST /api/public-asset-damage/reports/:id/appeal      owner asks for review of a rejection
 *   GET  /api/public-asset-damage/reports                 staff queue (admin, own jurisdiction)
 *   GET  /api/public-asset-damage/reports/:id             staff detail
 *   POST /api/public-asset-damage/reports/:id/actions     staff action (approve, correct, assign, ...)
 *   POST /api/public-asset-damage/reports/:id/merge       staff merge of a duplicate into a primary
 *   GET  /api/public-asset-damage/notifications           staff updates for the jurisdiction
 *   GET  /api/public-asset-damage/audit-log               staff audit log
 *
 * Mutations pass through the dispatcher's CSRF/Origin checks (api/_lib/requestSecurity.js).
 * Staff are Clerk users with role "admin"; publicMetadata.publicAssetRole "supervisor"
 * makes them a supervisor, otherwise they are a reviewer. publicMetadata.jurisdiction
 * limits them to one jurisdiction ("*" or missing means all).
 */

import { randomUUID } from 'node:crypto';
import { createRateLimiter, clientKey } from '../abuseGuard.js';
import { bearerToken } from '../firebaseToken.js';
import { resolveRole } from '../../../src/services/roleService.js';
import { ASSET_CLASSES, DEFAULT_POLICY, PublicAssetError, RULES_VERSION } from '../../../src/services/publicAssetDamageService.js';
import {
  CITIZEN_ACTIONS,
  STAFF_ACTIONS,
  WORKFLOW_VERSION,
  WorkflowError,
  applyCitizenAction,
  applyStaffAction,
  createIntakeRecord,
  findPersonalData,
  globalAuditEntry,
  mergeDuplicateRecords,
  normaliseCitizenSubmission,
  reporterHashFor,
  sortForQueue,
  staffPseudonym,
  submissionFingerprint,
  toCitizenView,
  toStaffView,
} from '../../../src/services/publicAssetDamageWorkflow.js';
import { getDefaultPublicAssetRegistry } from '../../../src/services/publicAssetRegistry.js';
import { PublicAssetStoreError, getProductionPublicAssetDamageStore, isProductionRuntime } from '../publicAssetDamageStore.js';

const ID_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;
const STATUSES = ['triage', 'validated', 'assigned', 'in_repair', 'resolved', 'closed', 'rejected', 'reopened', 'duplicate_merged'];
const STAFF_FIELDS = ['note', 'reason', 'assetClass', 'defects', 'assetId', 'ownerBody', 'crewId', 'stage', 'percent', 'evidenceRef', 'outcome'];
const DEV_SALT = 'public-asset-damage-dev-salt';

const defaultRateLimiter = createRateLimiter({ limit: 60, windowMs: 60 * 1000 });
const defaultSubmitLimiter = createRateLimiter({ limit: 6, windowMs: 60 * 1000 });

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

/** Clerk verification. Tests inject their own `verifyActor`. */
export async function defaultVerifyPublicAssetActor(req) {
  const token = bearerToken(req.headers || {});
  if (!token) return { ok: false, status: 401, error: 'Authentication required.' };
  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) return { ok: false, status: 503, error: 'Authentication service is not configured.' };
  try {
    const { verifyToken, createClerkClient } = await import('@clerk/backend');
    const claims = await verifyToken(token, { secretKey });
    const clerk = createClerkClient({ secretKey });
    const user = await clerk.users.getUser(claims.sub);
    const role = resolveRole(user?.publicMetadata);
    const assetRole = String(user?.publicMetadata?.publicAssetRole || '').trim().toLowerCase();
    const jurisdiction =
      typeof user?.publicMetadata?.jurisdiction === 'string' && user.publicMetadata.jurisdiction.trim()
        ? user.publicMetadata.jurisdiction.trim()
        : '*';
    return { ok: true, actorId: claims.sub, role, staffRole: role === 'admin' ? (assetRole === 'supervisor' ? 'supervisor' : 'reviewer') : null, jurisdiction };
  } catch {
    return { ok: false, status: 401, error: 'Invalid or expired authentication token.' };
  }
}

function defaultSalt() {
  const salt = process.env.PUBLIC_ASSET_DAMAGE_SALT;
  if (typeof salt === 'string' && salt.length >= 16) return salt;
  return isProductionRuntime() ? null : DEV_SALT;
}

function jurisdictionAllowed(operatorJurisdiction, target) {
  if (!operatorJurisdiction || operatorJurisdiction === '*') return true;
  return typeof target === 'string' && operatorJurisdiction.trim().toLowerCase() === target.trim().toLowerCase();
}

const SERVICE_403 = new Set(['forbidden', 'human_required', 'four_eyes', 'system_only']);
const SERVICE_409 = new Set(['invalid_transition', 'not_validated', 'not_pending', 'not_open', 'self_merge', 'already_appealed', 'no_open_appeal', 'duplicate']);

function sendError(res, err) {
  if (err instanceof PublicAssetStoreError) {
    if (err.code === 'not_found') return res.status(404).json({ error: 'Report not found.', code: 'ERR_NOT_FOUND' });
    if (err.code === 'version_conflict') return res.status(409).json({ error: 'The report changed since you loaded it. Reload and try again.', code: 'ERR_VERSION_CONFLICT' });
    if (err.code === 'idempotency_conflict' || err.code === 'duplicate_id') return res.status(409).json({ error: 'This request id was already used for a different report.', code: 'ERR_IDEMPOTENCY_CONFLICT' });
    if (err.code === 'invalid_cursor') return res.status(400).json({ error: 'Invalid cursor.', code: 'ERR_VALIDATION' });
    return res.status(503).json({ error: 'Report storage is unavailable. Nothing was saved.', code: 'ERR_STORAGE_UNAVAILABLE' });
  }
  if (err instanceof WorkflowError) {
    if (err.code === 'not_owner') return res.status(404).json({ error: 'Report not found.', code: 'ERR_NOT_FOUND' });
    return res.status(err.status || 400).json({ error: err.message, code: err.code });
  }
  if (err instanceof PublicAssetError) {
    const status = SERVICE_403.has(err.code) ? 403 : SERVICE_409.has(err.code) ? 409 : 400;
    return res.status(status).json({ error: err.message, code: err.code });
  }
  return res.status(500).json({ error: 'Internal error. Nothing was saved.', code: 'ERR_INTERNAL' });
}

function publicNotification(n) {
  return { notificationId: n.notificationId, reportId: n.reportId, type: n.type, status: n.status, fromStatus: n.fromStatus, urgency: n.urgency, at: new Date(n.atMs).toISOString() };
}

export function createPublicAssetDamageHandler({
  verifyActor = defaultVerifyPublicAssetActor,
  getStore = getProductionPublicAssetDamageStore,
  getRegistry = getDefaultPublicAssetRegistry,
  rateLimiter = defaultRateLimiter,
  submitLimiter = defaultSubmitLimiter,
  now = () => Date.now(),
  getSalt = defaultSalt,
  newReportId = () => `PAD-${randomUUID()}`,
} = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json');

    const method = (req.method || 'GET').toUpperCase();
    const url = req.url || '';
    const query = { ...parseUrlQuery(url), ...(req.query || {}) };
    delete query.path;
    const segments = url.split('?')[0].split('/').filter(Boolean);
    const rest = segments[0] === 'api' ? segments.slice(2) : segments.slice(1);

    const rate = rateLimiter.take(`ip:${clientKey(req.headers || {}) || 'unknown'}`);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      return res.status(429).json({ error: 'Rate limit exceeded.', code: 'ERR_RATE_LIMIT' });
    }

    if (method === 'GET' && rest.length === 0) {
      let storage;
      try {
        storage = (await getStore()).kind || 'custom';
      } catch {
        storage = 'unavailable';
      }
      return res.status(storage === 'unavailable' ? 503 : 200).json({
        service: 'public-asset-damage',
        status: storage === 'unavailable' ? 'degraded' : 'healthy',
        storage,
        persistent: storage === 'firestore',
        rulesVersion: RULES_VERSION,
        workflowVersion: WORKFLOW_VERSION,
      });
    }

    if (method === 'GET' && rest[0] === 'registry' && rest.length === 1) {
      const registry = getRegistry();
      if (query.assetClass && !ASSET_CLASSES.includes(query.assetClass)) return res.status(400).json({ error: 'Unknown asset type.', code: 'ERR_VALIDATION' });
      const assets = registry.search({ assetClass: query.assetClass || undefined, jurisdiction: query.jurisdiction || undefined, q: query.q, limit: query.limit });
      return res.status(200).json({
        source: registry.source,
        jurisdictions: registry.jurisdictions(),
        assets: assets.map((a) => ({ assetId: a.assetId, assetClass: a.assetClass, label: a.label, jurisdiction: a.jurisdiction, lat: a.lat, lng: a.lng, ownerBody: a.ownerBody })),
      });
    }

    let store;
    try {
      store = await getStore();
    } catch {
      return res.status(503).json({ error: 'Report storage is unavailable. Nothing was saved.', code: 'ERR_STORAGE_UNAVAILABLE' });
    }

    const auth = await verifyActor(req);
    if (!auth?.ok) return res.status(auth?.status || 401).json({ error: auth?.error || 'Authentication required.', code: 'ERR_AUTH' });
    const salt = getSalt();
    if (!salt) return res.status(503).json({ error: 'The reporting service is not configured.', code: 'ERR_NOT_CONFIGURED' });
    const isStaff = auth.role === 'admin';
    const staffJurisdiction = auth.jurisdiction || '*';
    const reporterHash = reporterHashFor(auth.actorId, salt);
    const nowMs = now();

    let body = null;
    if (method === 'POST') {
      body = parseBody(req.body);
      if (!body) return res.status(400).json({ error: 'Request body must be a JSON object.', code: 'ERR_VALIDATION' });
      const personal = findPersonalData(body);
      if (!personal.ok) {
        return res.status(400).json({ error: 'Personal details and media are not accepted.', code: 'ERR_PERSONAL_DATA', details: personal.violations });
      }
    }

    try {
      /* ---------------- citizen: send a report */
      if (method === 'POST' && rest[0] === 'reports' && rest.length === 1) {
        const submitRate = submitLimiter.take(`actor:${reporterHash}`);
        if (!submitRate.allowed) {
          res.setHeader('Retry-After', String(submitRate.retryAfterSeconds));
          return res.status(429).json({ error: 'Too many reports. Wait a minute.', code: 'ERR_RATE_LIMIT' });
        }
        const registry = getRegistry();
        const checked = normaliseCitizenSubmission(body, { now: nowMs, registry });
        if (!checked.ok) {
          return res.status(400).json({
            error: checked.personalData ? 'Personal details and media are not accepted.' : 'Some fields are missing or not valid.',
            code: checked.personalData ? 'ERR_PERSONAL_DATA' : 'ERR_VALIDATION',
            details: checked.errors,
          });
        }
        const value = checked.value;
        const openRecords = await store.listRecentReports({
          jurisdiction: value.jurisdiction,
          sinceMs: nowMs - DEFAULT_POLICY.duplicateWindowDays * 86400000,
          limit: 200,
        });
        const { record, notifications } = createIntakeRecord(value, {
          reportId: newReportId(),
          reporterRef: auth.actorId,
          registry,
          openRecords,
          now: nowMs,
          salt,
        });
        const saved = await store.createReport({
          record,
          clientRequestId: value.clientRequestId,
          fingerprint: submissionFingerprint(value),
          notifications,
          auditEntries: [globalAuditEntry(record, { action: 'report.submitted', actorRole: 'citizen', actorRef: 'citizen', atMs: nowMs })],
        });
        return res.status(saved.replayed ? 200 : 201).json({ report: toCitizenView(saved.record, { now: nowMs }), replayed: saved.replayed, storage: store.kind });
      }

      /* ---------------- citizen: own reports and updates */
      if (method === 'GET' && rest[0] === 'my-reports' && rest.length === 1) {
        const items = await store.listReportsByReporter(reporterHash, { limit: 50 });
        const notes = await store.listNotifications({ recipientKey: `reporter:${reporterHash}`, limit: 30 });
        return res.status(200).json({ reports: items.map((r) => toCitizenView(r, { now: nowMs })), notifications: notes.map(publicNotification), storage: store.kind });
      }

      /* ---------------- citizen: reopen or appeal */
      if (method === 'POST' && rest[0] === 'reports' && rest.length === 3 && CITIZEN_ACTIONS.includes(rest[2])) {
        if (!ID_SEGMENT.test(rest[1])) return res.status(400).json({ error: 'Invalid report id.', code: 'ERR_VALIDATION' });
        const type = rest[2];
        const updated = await store.updateReport(rest[1], body.expectedVersion, (current) => {
          const out = applyCitizenAction(current, { type, reason: body.reason }, { reporterHash, now: nowMs });
          return { record: out.record, notifications: out.notifications, auditEntries: [globalAuditEntry(out.record, { action: `citizen.${type}`, actorRole: 'citizen', actorRef: 'citizen', atMs: nowMs })] };
        });
        return res.status(200).json({ report: toCitizenView(updated, { now: nowMs }) });
      }

      /* ---------------- staff only below */
      const staffRoute =
        (method === 'GET' && rest[0] === 'reports') ||
        (method === 'POST' && rest[0] === 'reports' && rest.length === 3 && (rest[2] === 'actions' || rest[2] === 'merge')) ||
        (method === 'GET' && (rest[0] === 'notifications' || rest[0] === 'audit-log') && rest.length === 1);
      if (!staffRoute) return res.status(404).json({ error: 'Public asset damage endpoint not found.', code: 'ERR_NOT_FOUND' });
      if (!isStaff) return res.status(403).json({ error: 'A municipal staff account is required.', code: 'ERR_FORBIDDEN' });
      const actor = { type: 'human', id: staffPseudonym(auth.actorId, salt), role: auth.staffRole === 'supervisor' ? 'supervisor' : 'reviewer' };

      if (method === 'GET' && rest[0] === 'reports' && rest.length === 1) {
        if (query.status && !STATUSES.includes(query.status)) return res.status(400).json({ error: 'Unknown status filter.', code: 'ERR_VALIDATION' });
        const page = await store.listReports({ jurisdiction: staffJurisdiction, status: query.status || undefined, limit: query.limit, cursor: query.cursor });
        return res.status(200).json({
          items: sortForQueue(page.items.map((r) => toStaffView(r, { now: nowMs }))),
          nextCursor: page.nextCursor,
          jurisdiction: staffJurisdiction,
          staffRole: actor.role,
          storage: store.kind,
        });
      }

      if (method === 'GET' && rest[0] === 'reports' && rest.length === 2) {
        if (!ID_SEGMENT.test(rest[1])) return res.status(400).json({ error: 'Invalid report id.', code: 'ERR_VALIDATION' });
        const record = await store.getReport(rest[1]);
        if (!record) return res.status(404).json({ error: 'Report not found.', code: 'ERR_NOT_FOUND' });
        if (!jurisdictionAllowed(staffJurisdiction, record.jurisdiction)) return res.status(403).json({ error: 'This report is outside your jurisdiction.', code: 'ERR_JURISDICTION' });
        return res.status(200).json({ report: toStaffView(record, { now: nowMs }) });
      }

      if (method === 'POST' && rest[0] === 'reports' && rest[2] === 'actions') {
        if (!ID_SEGMENT.test(rest[1])) return res.status(400).json({ error: 'Invalid report id.', code: 'ERR_VALIDATION' });
        if (!STAFF_ACTIONS.includes(body.action)) return res.status(400).json({ error: `action must be one of ${STAFF_ACTIONS.join(', ')}.`, code: 'ERR_VALIDATION' });
        if (!Number.isInteger(body.expectedVersion)) return res.status(400).json({ error: 'expectedVersion is required.', code: 'ERR_VALIDATION' });
        const unknown = Object.keys(body).filter((k) => k !== 'action' && k !== 'expectedVersion' && !STAFF_FIELDS.includes(k));
        if (unknown.length) return res.status(400).json({ error: 'Unexpected fields.', code: 'ERR_VALIDATION', details: unknown.map((k) => k.slice(0, 40)) });
        const existing = await store.getReport(rest[1]);
        if (!existing) return res.status(404).json({ error: 'Report not found.', code: 'ERR_NOT_FOUND' });
        if (!jurisdictionAllowed(staffJurisdiction, existing.jurisdiction)) return res.status(403).json({ error: 'This report is outside your jurisdiction.', code: 'ERR_JURISDICTION' });
        const action = { type: body.action };
        for (const field of STAFF_FIELDS) if (body[field] !== undefined) action[field] = body[field];
        const registry = getRegistry();
        const updated = await store.updateReport(rest[1], body.expectedVersion, (current) => {
          if (!jurisdictionAllowed(staffJurisdiction, current.jurisdiction)) throw new WorkflowError('forbidden', 'This report is outside your jurisdiction.', 403);
          const out = applyStaffAction(current, action, { actor, now: nowMs, registry });
          return { record: out.record, notifications: out.notifications, auditEntries: [globalAuditEntry(out.record, { action: `staff.${action.type}`, actorRole: actor.role, actorRef: actor.id, atMs: nowMs })] };
        });
        return res.status(200).json({ report: toStaffView(updated, { now: nowMs }) });
      }

      if (method === 'POST' && rest[0] === 'reports' && rest[2] === 'merge') {
        if (!ID_SEGMENT.test(rest[1]) || typeof body.primaryReportId !== 'string' || !ID_SEGMENT.test(body.primaryReportId)) {
          return res.status(400).json({ error: 'Invalid report id.', code: 'ERR_VALIDATION' });
        }
        if (!Number.isInteger(body.expectedVersion) || !Number.isInteger(body.primaryExpectedVersion)) return res.status(400).json({ error: 'expectedVersion and primaryExpectedVersion are required.', code: 'ERR_VALIDATION' });
        const [dup, primary] = await Promise.all([store.getReport(rest[1]), store.getReport(body.primaryReportId)]);
        if (!dup || !primary) return res.status(404).json({ error: 'Report not found.', code: 'ERR_NOT_FOUND' });
        if (!jurisdictionAllowed(staffJurisdiction, dup.jurisdiction) || !jurisdictionAllowed(staffJurisdiction, primary.jurisdiction)) {
          return res.status(403).json({ error: 'This report is outside your jurisdiction.', code: 'ERR_JURISDICTION' });
        }
        const out = await store.mergeReports(body.primaryReportId, rest[1], { primary: body.primaryExpectedVersion, duplicate: body.expectedVersion }, (p, d) => {
          const merged = mergeDuplicateRecords(p, d, { actor, now: nowMs });
          return {
            primary: merged.primary,
            duplicate: merged.duplicate,
            notifications: merged.notifications,
            auditEntries: [
              globalAuditEntry(merged.primary, { action: 'staff.merge_primary', actorRole: actor.role, actorRef: actor.id, atMs: nowMs }),
              globalAuditEntry(merged.duplicate, { action: 'staff.merge_duplicate', actorRole: actor.role, actorRef: actor.id, atMs: nowMs }),
            ],
          };
        });
        return res.status(200).json({ primary: toStaffView(out.primary, { now: nowMs }), duplicate: toStaffView(out.duplicate, { now: nowMs }) });
      }

      if (method === 'GET' && rest[0] === 'notifications') {
        const notes =
          staffJurisdiction === '*'
            ? await store.listNotifications({ audience: 'staff', limit: query.limit || 30 })
            : await store.listNotifications({ recipientKey: `staff:${staffJurisdiction.toLowerCase()}`, limit: query.limit || 30 });
        return res.status(200).json({ notifications: notes.map(publicNotification) });
      }

      if (method === 'GET' && rest[0] === 'audit-log') {
        const entries = await store.listAuditLog({ limit: query.limit });
        return res.status(200).json({ entries: entries.filter((e) => jurisdictionAllowed(staffJurisdiction, e.jurisdiction)) });
      }

      return res.status(404).json({ error: 'Public asset damage endpoint not found.', code: 'ERR_NOT_FOUND' });
    } catch (err) {
      return sendError(res, err);
    }
  };
}

export default createPublicAssetDamageHandler();

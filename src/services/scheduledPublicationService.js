/**
 * Scheduled Publication for Verified Service Updates (#1575)
 *
 * Allows authorized maintainers and admins to stage verified service updates
 * for a future `publishAt` timestamp without mutating the live catalog early.
 * Enforces future-date validation, official HTTP/HTTPS source context, zero-PII
 * checks, role/jurisdiction authorization, recoverable cancellation, and audit logging.
 */

import { getAllServices, CUSTOM_SERVICES_KEY } from './serviceCatalog.js';
import { safeHttpUrl } from '../utils/safeContent.js';

export const SCHEDULED_PUBLICATIONS_KEY = 'civicbridge_scheduled_publications_v1';
export const SCHEDULED_PUBLICATION_AUDIT_KEY = 'civicbridge_scheduled_publication_audit_v1';
export const ALLOWED_PUBLISHER_ROLES = Object.freeze(['admin', 'maintainer']);

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?\d[\d\s-]{8,}\d)/;
const AADHAAR_RE = /\b\d{4}\s?\d{4}\s?\d{4}\b/;

let inMemorySchedules = [];
let inMemoryOverrides = new Map();
let inMemoryAuditLog = [];

const getStorage = () => (typeof localStorage !== 'undefined' ? localStorage : null);

export function hasForbiddenPII(text) {
  if (!text || typeof text !== 'string') return false;
  return EMAIL_RE.test(text) || PHONE_RE.test(text) || AADHAAR_RE.test(text);
}

export function authorizePublisher(actor, requiredJurisdiction = null) {
  if (!actor || !actor.role) {
    return { authorized: false, status: 401, error: 'Authentication required for scheduled publication actions.' };
  }
  const role = String(actor.role).toLowerCase();
  if (!ALLOWED_PUBLISHER_ROLES.includes(role)) {
    return {
      authorized: false,
      status: 403,
      error: `Role "${actor.role}" is not permitted to schedule or publish service updates.`,
    };
  }
  if (
    requiredJurisdiction &&
    role !== 'admin' &&
    actor.jurisdiction &&
    String(actor.jurisdiction).toLowerCase() !== String(requiredJurisdiction).toLowerCase()
  ) {
    return {
      authorized: false,
      status: 403,
      error: `Jurisdiction mismatch: actor is scoped to "${actor.jurisdiction}", not "${requiredJurisdiction}".`,
    };
  }
  return { authorized: true, role };
}

function readSchedules() {
  const storage = getStorage();
  if (storage) {
    try {
      const parsed = JSON.parse(storage.getItem(SCHEDULED_PUBLICATIONS_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [...inMemorySchedules];
    }
  }
  return [...inMemorySchedules];
}

function writeSchedules(list) {
  inMemorySchedules = [...list];
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(SCHEDULED_PUBLICATIONS_KEY, JSON.stringify(inMemorySchedules));
    } catch {
      // ignore
    }
  }
}

function appendAuditEntry(entry) {
  const storage = getStorage();
  if (storage) {
    try {
      const existing = JSON.parse(storage.getItem(SCHEDULED_PUBLICATION_AUDIT_KEY) || '[]');
      const next = [entry, ...(Array.isArray(existing) ? existing : [])].slice(0, 100);
      storage.setItem(SCHEDULED_PUBLICATION_AUDIT_KEY, JSON.stringify(next));
      return;
    } catch {
      // fallback
    }
  }
  inMemoryAuditLog = [entry, ...inMemoryAuditLog].slice(0, 100);
}

export function getScheduledPublicationAuditLog({ actor = null } = {}) {
  const auth = authorizePublisher(actor);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }
  const storage = getStorage();
  if (storage) {
    try {
      const parsed = JSON.parse(storage.getItem(SCHEDULED_PUBLICATION_AUDIT_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [...inMemoryAuditLog];
    }
  }
  return [...inMemoryAuditLog];
}

export function listCatalogServicesForScheduling({ services = null } = {}) {
  const base = Array.isArray(services) ? services : getAllServices({ includeArchived: true });
  return base.map((svc) => {
    const override = inMemoryOverrides.get(svc.id);
    return override ? { ...svc, ...override } : svc;
  });
}

export function listScheduledPublications({ status = 'all', jurisdiction = 'all', search = '' } = {}) {
  const items = readSchedules();
  const jur = String(jurisdiction || 'all').trim().toLowerCase();
  const q = String(search || '').trim().toLowerCase();

  return items.filter((item) => {
    if (status !== 'all' && item.status !== status) return false;
    if (jur !== 'all' && String(item.jurisdiction || 'National').toLowerCase() !== jur) return false;
    if (q) {
      const hay = `${item.scheduleId} ${item.serviceId} ${item.serviceName} ${item.changeSummary}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function scheduleVerifiedServiceUpdate({
  serviceId,
  updates = {},
  publishAt,
  sourceUrl = '',
  changeSummary = '',
  actor = null,
  services = null,
  nowMs = Date.now(),
} = {}) {
  if (!serviceId || typeof serviceId !== 'string' || !serviceId.trim()) {
    const err = new Error('A valid serviceId is required.');
    err.status = 400;
    throw err;
  }

  const publishMs = Date.parse(publishAt);
  if (!publishAt || Number.isNaN(publishMs) || publishMs <= nowMs) {
    const err = new Error('publishAt must be a valid ISO timestamp strictly in the future.');
    err.status = 400;
    err.code = 'invalid_publish_at';
    throw err;
  }

  const cleanSummary = typeof changeSummary === 'string' ? changeSummary.trim() : '';
  if (cleanSummary.length < 5) {
    const err = new Error('A changeSummary (at least 5 characters) is required.');
    err.status = 400;
    throw err;
  }

  if (hasForbiddenPII(cleanSummary)) {
    const err = new Error('changeSummary must not contain personal data (email, phone, or 12-digit ID).');
    err.status = 400;
    err.code = 'pii_rejected';
    throw err;
  }

  const safeUpdates = updates && typeof updates === 'object' ? updates : {};
  for (const val of Object.values(safeUpdates)) {
    if (typeof val === 'string' && hasForbiddenPII(val)) {
      const err = new Error('Scheduled updates must not contain personal data (email, phone, or 12-digit ID).');
      err.status = 400;
      err.code = 'pii_rejected';
      throw err;
    }
  }

  const catalog = listCatalogServicesForScheduling({ services });
  const target = catalog.find((s) => s.id === serviceId);
  if (!target) {
    const err = new Error(`Service "${serviceId}" not found.`);
    err.status = 404;
    throw err;
  }

  const targetJurisdiction = typeof target.jurisdiction === 'string'
    ? target.jurisdiction
    : typeof target.state === 'string'
      ? target.state
      : 'National';

  const auth = authorizePublisher(actor, targetJurisdiction);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }

  const resolvedSource = sourceUrl
    ? safeHttpUrl(sourceUrl)
    : safeHttpUrl(target.sourceUrl || target.officialUrl || target.applyUrl);

  if (!resolvedSource) {
    const err = new Error('A valid official HTTP/HTTPS sourceUrl is required to schedule publication.');
    err.status = 400;
    err.code = 'invalid_source_url';
    throw err;
  }

  const nowIso = new Date(nowMs).toISOString();
  const schedule = {
    scheduleId: `sched-${target.id}-${nowMs}`,
    serviceId: target.id,
    serviceName: target.name || target.title || target.id,
    jurisdiction: targetJurisdiction,
    publishAt: new Date(publishMs).toISOString(),
    sourceUrl: resolvedSource,
    changeSummary: cleanSummary,
    updates: safeUpdates,
    status: 'scheduled',
    scheduledByRole: auth.role,
    createdAt: nowIso,
  };

  const current = readSchedules();
  writeSchedules([schedule, ...current]);

  appendAuditEntry({
    action: 'SCHEDULED',
    scheduleId: schedule.scheduleId,
    serviceId: target.id,
    publishAt: schedule.publishAt,
    actorRole: auth.role,
    jurisdiction: targetJurisdiction,
    timestamp: nowIso,
  });

  return {
    schedule,
    liveCatalogMutated: false,
  };
}

export function cancelScheduledPublication({ scheduleId, reason = '', actor = null } = {}) {
  if (!scheduleId || typeof scheduleId !== 'string') {
    const err = new Error('A valid scheduleId is required.');
    err.status = 400;
    throw err;
  }

  const cleanReason = typeof reason === 'string' ? reason.trim() : '';
  if (hasForbiddenPII(cleanReason)) {
    const err = new Error('Cancellation reason must not contain personal data.');
    err.status = 400;
    err.code = 'pii_rejected';
    throw err;
  }

  const schedules = readSchedules();
  const idx = schedules.findIndex((s) => s.scheduleId === scheduleId);
  if (idx < 0) {
    const err = new Error(`Scheduled publication "${scheduleId}" not found.`);
    err.status = 404;
    throw err;
  }

  const item = schedules[idx];
  const auth = authorizePublisher(actor, item.jurisdiction);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }

  if (item.status !== 'scheduled') {
    const err = new Error(`Cannot cancel publication in status "${item.status}".`);
    err.status = 400;
    throw err;
  }

  const nowIso = new Date().toISOString();
  const updatedItem = {
    ...item,
    status: 'cancelled',
    cancelReason: cleanReason || 'Cancelled prior to publication',
    cancelledByRole: auth.role,
    cancelledAt: nowIso,
  };
  const next = [...schedules];
  next[idx] = updatedItem;
  writeSchedules(next);

  appendAuditEntry({
    action: 'CANCELLED',
    scheduleId: item.scheduleId,
    serviceId: item.serviceId,
    actorRole: auth.role,
    jurisdiction: item.jurisdiction,
    timestamp: nowIso,
  });

  return { schedule: updatedItem, liveCatalogMutated: false };
}

export function publishDueScheduledUpdates({
  actor = null,
  nowMs = Date.now(),
  services = null,
} = {}) {
  const auth = authorizePublisher(actor);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }

  const schedules = readSchedules();
  const catalog = listCatalogServicesForScheduling({ services });
  const nowIso = new Date(nowMs).toISOString();
  const today = nowIso.split('T')[0];
  const published = [];

  const nextSchedules = schedules.map((item) => {
    if (item.status !== 'scheduled') return item;
    if (Date.parse(item.publishAt) > nowMs) return item;

    const jurAuth = authorizePublisher(actor, item.jurisdiction);
    if (!jurAuth.authorized) return item;

    const target = catalog.find((s) => s.id === item.serviceId);
    if (target) {
      const updatedService = {
        ...target,
        ...item.updates,
        id: target.id,
        sourceUrl: item.sourceUrl,
        lastVerified: today,
        lastPublishedScheduleId: item.scheduleId,
      };
      inMemoryOverrides.set(target.id, updatedService);

      const storage = getStorage();
      if (storage) {
        try {
          const raw = storage.getItem(CUSTOM_SERVICES_KEY);
          const custom = raw ? JSON.parse(raw) : [];
          if (Array.isArray(custom)) {
            const cIdx = custom.findIndex((s) => s.id === target.id);
            const nextCustom = [...custom];
            if (cIdx >= 0) nextCustom[cIdx] = updatedService;
            else nextCustom.unshift(updatedService);
            storage.setItem(CUSTOM_SERVICES_KEY, JSON.stringify(nextCustom));
          }
        } catch {
          // ignore
        }
      }
    }

    const doneItem = { ...item, status: 'published', publishedAt: nowIso, publishedByRole: auth.role };
    published.push(doneItem);
    appendAuditEntry({
      action: 'PUBLISHED',
      scheduleId: item.scheduleId,
      serviceId: item.serviceId,
      actorRole: auth.role,
      jurisdiction: item.jurisdiction,
      timestamp: nowIso,
    });
    return doneItem;
  });

  writeSchedules(nextSchedules);
  return { publishedCount: published.length, published };
}

export function clearScheduledPublicationsForTesting() {
  inMemorySchedules = [];
  inMemoryOverrides = new Map();
  inMemoryAuditLog = [];
}

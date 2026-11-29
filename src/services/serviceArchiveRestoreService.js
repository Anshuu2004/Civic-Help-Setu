/**
 * Reversible Service Entry Archive & Restore Service (#1579)
 *
 * Provides auditable, reversible archiving and restoration for civic service entries
 * while preserving official source/verification context, enforcing role & jurisdiction
 * authorization, and rejecting PII in archive/restore reasons.
 */

import { getAllServices, CUSTOM_SERVICES_KEY } from './serviceCatalog.js';

export const ARCHIVE_AUDIT_LOG_KEY = 'civicbridge_service_archive_audit_log';
export const ALLOWED_ARCHIVE_ROLES = Object.freeze(['admin', 'maintainer']);

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?\d[\d\s-]{8,}\d)/;
const AADHAAR_RE = /\b\d{4}\s?\d{4}\s?\d{4}\b/;

let inMemoryOverrides = new Map();
let inMemoryAuditLog = [];

const getStorage = () => (typeof localStorage !== 'undefined' ? localStorage : null);

export function hasForbiddenPII(text) {
  if (!text || typeof text !== 'string') return false;
  return EMAIL_RE.test(text) || PHONE_RE.test(text) || AADHAAR_RE.test(text);
}

export function authorizeArchiveActor(actor, requiredJurisdiction = null) {
  if (!actor || !actor.role) {
    return { authorized: false, status: 401, error: 'Authentication required for archive/restore actions.' };
  }
  const role = String(actor.role).toLowerCase();
  if (!ALLOWED_ARCHIVE_ROLES.includes(role)) {
    return {
      authorized: false,
      status: 403,
      error: `Role "${actor.role}" is not permitted to archive or restore service entries.`,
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

function readStoredCustomServices() {
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(CUSTOM_SERVICES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeStoredCustomServices(list) {
  const storage = getStorage();
  if (!storage) return false;
  try {
    storage.setItem(CUSTOM_SERVICES_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

function appendAuditEntry(entry) {
  const storage = getStorage();
  if (storage) {
    try {
      const existing = JSON.parse(storage.getItem(ARCHIVE_AUDIT_LOG_KEY) || '[]');
      const next = [entry, ...(Array.isArray(existing) ? existing : [])].slice(0, 100);
      storage.setItem(ARCHIVE_AUDIT_LOG_KEY, JSON.stringify(next));
      return;
    } catch {
      // fallback
    }
  }
  inMemoryAuditLog = [entry, ...inMemoryAuditLog].slice(0, 100);
}

export function listLifecycleServices({
  services = null,
  filter = 'all',
  search = '',
  jurisdiction = 'all',
} = {}) {
  const base = Array.isArray(services) ? services : getAllServices({ includeArchived: true });
  const merged = base.map((svc) => {
    const override = inMemoryOverrides.get(svc.id);
    return override ? { ...svc, ...override } : svc;
  });

  const q = String(search || '').trim().toLowerCase();
  const jur = String(jurisdiction || 'all').trim().toLowerCase();

  return merged.filter((svc) => {
    const isArchived = svc.archived === true;
    if (filter === 'active' && isArchived) return false;
    if (filter === 'archived' && !isArchived) return false;

    const svcJur = String(svc.jurisdiction || svc.state || 'National').toLowerCase();
    if (jur !== 'all' && svcJur !== jur) return false;

    if (q) {
      const text = [svc.id, svc.name, svc.title, svc.department, svc.jurisdiction, svc.state]
        .filter((v) => typeof v === 'string')
        .join(' ')
        .toLowerCase();
      if (!text.includes(q)) return false;
    }
    return true;
  });
}

export function getServiceArchiveAuditLog({ actor = null } = {}) {
  const auth = authorizeArchiveActor(actor);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }
  const storage = getStorage();
  if (storage) {
    try {
      const parsed = JSON.parse(storage.getItem(ARCHIVE_AUDIT_LOG_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [...inMemoryAuditLog];
    }
  }
  return [...inMemoryAuditLog];
}

function transitionServiceArchiveState({
  serviceId,
  targetArchived,
  reason = '',
  actor = null,
  services = null,
}) {
  if (!serviceId || typeof serviceId !== 'string' || !serviceId.trim()) {
    const err = new Error('A valid serviceId is required.');
    err.status = 400;
    throw err;
  }

  const cleanReason = typeof reason === 'string' ? reason.trim() : '';
  if (targetArchived && cleanReason.length < 3) {
    const err = new Error('An archive reason (at least 3 characters) is required for auditability.');
    err.status = 400;
    throw err;
  }
  if (hasForbiddenPII(cleanReason)) {
    const err = new Error('Reason must not contain personal data (email, phone, or 12-digit ID).');
    err.status = 400;
    err.code = 'pii_rejected';
    throw err;
  }

  const catalog = listLifecycleServices({ services });
  const target = catalog.find((s) => s.id === serviceId);
  if (!target) {
    const err = new Error(`Service "${serviceId}" not found.`);
    err.status = 404;
    throw err;
  }

  const serviceJurisdiction = typeof target.jurisdiction === 'string'
    ? target.jurisdiction
    : typeof target.state === 'string'
      ? target.state
      : null;

  const auth = authorizeArchiveActor(actor, serviceJurisdiction);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }

  const now = new Date().toISOString();
  const updated = targetArchived
    ? {
        ...target,
        archived: true,
        archivedAt: now,
        archiveReason: cleanReason,
        archivedByRole: auth.role,
      }
    : {
        ...target,
        archived: false,
        restoredAt: now,
        restoreReason: cleanReason || 'Restored to active catalog',
        restoredByRole: auth.role,
      };

  inMemoryOverrides.set(target.id, updated);

  const stored = readStoredCustomServices();
  if (stored !== null) {
    const idx = stored.findIndex((s) => s.id === target.id);
    const next = [...stored];
    if (idx >= 0) next[idx] = updated;
    else next.unshift(updated);
    writeStoredCustomServices(next);
  }

  const auditEntry = {
    serviceId: target.id,
    serviceName: target.name || target.title || target.id,
    action: targetArchived ? 'ARCHIVE' : 'RESTORE',
    reason: updated.archiveReason || updated.restoreReason,
    actorRole: auth.role,
    jurisdiction: serviceJurisdiction || 'National',
    timestamp: now,
    sourcePreserved: Boolean(target.officialUrl || target.applyUrl || target.sourceUrl),
  };
  appendAuditEntry(auditEntry);

  return {
    service: updated,
    auditEntry,
    reversible: true,
  };
}

export function archiveServiceEntry({ serviceId, reason, actor, services = null } = {}) {
  return transitionServiceArchiveState({
    serviceId,
    targetArchived: true,
    reason,
    actor,
    services,
  });
}

export function restoreServiceEntry({ serviceId, reason = '', actor, services = null } = {}) {
  return transitionServiceArchiveState({
    serviceId,
    targetArchived: false,
    reason,
    actor,
    services,
  });
}

export function clearArchiveOverridesForTesting() {
  inMemoryOverrides = new Map();
  inMemoryAuditLog = [];
}

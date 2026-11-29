/**
 * Role-Scoped Admin Permissions for Catalog Editing (#1577)
 *
 * Enforces fine-grained, jurisdiction-scoped catalog editing permissions
 * across roles (super_admin, admin, jurisdiction_editor, maintainer, reviewer, citizen)
 * with explainable denial reasons, zero-PII enforcement, and an auditable decision log.
 */

import { getAllServices, CUSTOM_SERVICES_KEY } from './serviceCatalog.js';
import { safeHttpUrl } from '../utils/safeContent.js';

export const CATALOG_PERMISSION_AUDIT_KEY = 'civicbridge_catalog_permission_audit_v1';
export const CATALOG_ROLE_ASSIGNMENTS_KEY = 'civicbridge_catalog_role_assignments_v1';

export const CATALOG_ACTIONS = Object.freeze([
  'read',
  'verify_source',
  'edit',
  'archive',
  'delete',
  'assign_roles',
]);

export const CATALOG_ROLE_MATRIX = Object.freeze({
  super_admin: {
    actions: ['read', 'verify_source', 'edit', 'archive', 'delete', 'assign_roles'],
    jurisdictionScoped: false,
    description: 'Full catalog administration across all jurisdictions and role assignments.',
  },
  admin: {
    actions: ['read', 'verify_source', 'edit', 'archive', 'delete', 'assign_roles'],
    jurisdictionScoped: false,
    description: 'Full catalog administration across all jurisdictions.',
  },
  jurisdiction_editor: {
    actions: ['read', 'verify_source', 'edit', 'archive'],
    jurisdictionScoped: true,
    description: 'Can edit, verify sources, and archive services within assigned jurisdictions.',
  },
  maintainer: {
    actions: ['read', 'verify_source', 'edit', 'archive'],
    jurisdictionScoped: true,
    description: 'Can maintain and verify service entries within assigned jurisdictions.',
  },
  reviewer: {
    actions: ['read', 'verify_source'],
    jurisdictionScoped: true,
    description: 'Read-only catalog access with ability to record source verification checks.',
  },
  citizen: {
    actions: ['read'],
    jurisdictionScoped: false,
    description: 'Public read-only access to active catalog entries.',
  },
});

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?\d[\d\s-]{8,}\d)/;
const AADHAAR_RE = /\b\d{4}\s?\d{4}\s?\d{4}\b/;

let inMemoryAssignments = {};
let inMemoryOverrides = new Map();
let inMemoryAuditLog = [];

const getStorage = () => (typeof localStorage !== 'undefined' ? localStorage : null);

export function hasForbiddenPII(text) {
  if (!text || typeof text !== 'string') return false;
  return EMAIL_RE.test(text) || PHONE_RE.test(text) || AADHAAR_RE.test(text);
}

function normalizeJurisdictions(actor) {
  if (!actor) return [];
  if (Array.isArray(actor.jurisdictions)) {
    return actor.jurisdictions.map((j) => String(j).trim().toLowerCase()).filter(Boolean);
  }
  if (typeof actor.jurisdiction === 'string' && actor.jurisdiction.trim()) {
    return [actor.jurisdiction.trim().toLowerCase()];
  }
  return [];
}

export function evaluateCatalogPermission({
  actor,
  action = 'edit',
  targetJurisdiction = null,
} = {}) {
  if (!CATALOG_ACTIONS.includes(action)) {
    return {
      allowed: false,
      status: 400,
      role: null,
      reason: `Unknown catalog action "${action}".`,
    };
  }

  if (!actor || !actor.role) {
    if (action === 'read') {
      return { allowed: true, status: 200, role: 'citizen', reason: 'Public read access.' };
    }
    return {
      allowed: false,
      status: 401,
      role: null,
      reason: 'Authentication required for catalog write or review actions.',
    };
  }

  const role = String(actor.role).toLowerCase();
  const policy = CATALOG_ROLE_MATRIX[role];
  if (!policy) {
    return {
      allowed: false,
      status: 403,
      role,
      reason: `Unrecognized role "${actor.role}" is denied by default.`,
    };
  }

  if (!policy.actions.includes(action)) {
    return {
      allowed: false,
      status: 403,
      role,
      reason: `Role "${role}" is not permitted to perform "${action}" on catalog entries.`,
    };
  }

  if (policy.jurisdictionScoped && targetJurisdiction && action !== 'read') {
    const allowedJurisdictions = normalizeJurisdictions(actor);
    const target = String(targetJurisdiction).trim().toLowerCase();
    if (allowedJurisdictions.length === 0) {
      return {
        allowed: false,
        status: 403,
        role,
        reason: `Role "${role}" requires an assigned jurisdiction to perform "${action}".`,
      };
    }
    if (!allowedJurisdictions.includes(target) && !allowedJurisdictions.includes('all')) {
      return {
        allowed: false,
        status: 403,
        role,
        reason: `Jurisdiction scope mismatch: "${role}" is scoped to [${allowedJurisdictions.join(', ')}], not "${targetJurisdiction}".`,
      };
    }
  }

  return {
    allowed: true,
    status: 200,
    role,
    reason: `Allowed "${action}" for role "${role}".`,
  };
}

function appendAuditEntry(entry) {
  const storage = getStorage();
  if (storage) {
    try {
      const existing = JSON.parse(storage.getItem(CATALOG_PERMISSION_AUDIT_KEY) || '[]');
      const next = [entry, ...(Array.isArray(existing) ? existing : [])].slice(0, 100);
      storage.setItem(CATALOG_PERMISSION_AUDIT_KEY, JSON.stringify(next));
      return;
    } catch {
      // fallback
    }
  }
  inMemoryAuditLog = [entry, ...inMemoryAuditLog].slice(0, 100);
}

export function getCatalogPermissionAuditLog({ actor = null } = {}) {
  const evalRes = evaluateCatalogPermission({ actor, action: 'assign_roles' });
  if (!evalRes.allowed) {
    const err = new Error(evalRes.reason);
    err.status = evalRes.status;
    throw err;
  }

  const storage = getStorage();
  if (storage) {
    try {
      const parsed = JSON.parse(storage.getItem(CATALOG_PERMISSION_AUDIT_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [...inMemoryAuditLog];
    }
  }
  return [...inMemoryAuditLog];
}

export function assignCatalogRoleScope({
  targetActorId,
  role,
  jurisdictions = [],
  actor = null,
} = {}) {
  const auth = evaluateCatalogPermission({ actor, action: 'assign_roles' });
  if (!auth.allowed) {
    const err = new Error(auth.reason);
    err.status = auth.status;
    throw err;
  }

  if (!targetActorId || typeof targetActorId !== 'string' || !targetActorId.trim()) {
    const err = new Error('A non-empty opaque targetActorId is required.');
    err.status = 400;
    throw err;
  }
  if (hasForbiddenPII(targetActorId)) {
    const err = new Error('targetActorId must be an opaque handle and not contain PII.');
    err.status = 400;
    err.code = 'pii_rejected';
    throw err;
  }

  const normalizedRole = String(role || '').toLowerCase();
  if (!CATALOG_ROLE_MATRIX[normalizedRole]) {
    const err = new Error(`Invalid catalog role "${role}".`);
    err.status = 400;
    throw err;
  }

  const cleanJurisdictions = Array.isArray(jurisdictions)
    ? jurisdictions.map((j) => String(j).trim()).filter(Boolean)
    : [];

  const assignment = {
    targetActorId: targetActorId.trim(),
    role: normalizedRole,
    jurisdictions: cleanJurisdictions,
    assignedByRole: auth.role,
    updatedAt: new Date().toISOString(),
  };

  inMemoryAssignments[assignment.targetActorId] = assignment;
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(CATALOG_ROLE_ASSIGNMENTS_KEY, JSON.stringify(inMemoryAssignments));
    } catch {
      // ignore
    }
  }

  appendAuditEntry({
    type: 'ROLE_ASSIGNED',
    targetActorId: assignment.targetActorId,
    role: normalizedRole,
    jurisdictions: cleanJurisdictions,
    actorRole: auth.role,
    outcome: 'ALLOWED',
    timestamp: assignment.updatedAt,
  });

  return assignment;
}

export function listScopedCatalogServices({ services = null } = {}) {
  const base = Array.isArray(services) ? services : getAllServices({ includeArchived: true });
  return base.map((svc) => {
    const override = inMemoryOverrides.get(svc.id);
    return override ? { ...svc, ...override } : svc;
  });
}

export function applyScopedCatalogEdit({
  serviceId,
  updates = {},
  action = 'edit',
  actor = null,
  services = null,
} = {}) {
  if (!serviceId || typeof serviceId !== 'string' || !serviceId.trim()) {
    const err = new Error('A valid serviceId is required.');
    err.status = 400;
    throw err;
  }

  const catalog = listScopedCatalogServices({ services });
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

  const evalRes = evaluateCatalogPermission({ actor, action, targetJurisdiction });
  if (!evalRes.allowed) {
    appendAuditEntry({
      type: 'CATALOG_ACTION',
      serviceId: target.id,
      action,
      targetJurisdiction,
      actorRole: evalRes.role || 'anonymous',
      outcome: 'DENIED',
      reason: evalRes.reason,
      timestamp: new Date().toISOString(),
    });
    const err = new Error(evalRes.reason);
    err.status = evalRes.status;
    throw err;
  }

  const safeUpdates = updates && typeof updates === 'object' ? updates : {};
  for (const val of Object.values(safeUpdates)) {
    if (typeof val === 'string' && hasForbiddenPII(val)) {
      const err = new Error('Catalog updates must not contain personal data (email, phone, or 12-digit ID).');
      err.status = 400;
      err.code = 'pii_rejected';
      throw err;
    }
  }

  if (safeUpdates.sourceUrl && !safeHttpUrl(safeUpdates.sourceUrl)) {
    const err = new Error('sourceUrl must be a valid HTTP/HTTPS URL.');
    err.status = 400;
    throw err;
  }

  const now = new Date().toISOString();
  const updated = {
    ...target,
    ...safeUpdates,
    id: target.id,
    lastVerified: safeUpdates.lastVerified || now.split('T')[0],
    lastEditedByRole: evalRes.role,
    lastEditedAt: now,
  };

  inMemoryOverrides.set(target.id, updated);

  const storage = getStorage();
  if (storage) {
    try {
      const raw = storage.getItem(CUSTOM_SERVICES_KEY);
      const custom = raw ? JSON.parse(raw) : [];
      if (Array.isArray(custom)) {
        const idx = custom.findIndex((s) => s.id === target.id);
        const next = [...custom];
        if (idx >= 0) next[idx] = updated;
        else next.unshift(updated);
        storage.setItem(CUSTOM_SERVICES_KEY, JSON.stringify(next));
      }
    } catch {
      // ignore
    }
  }

  appendAuditEntry({
    type: 'CATALOG_ACTION',
    serviceId: target.id,
    action,
    targetJurisdiction,
    actorRole: evalRes.role,
    outcome: 'ALLOWED',
    timestamp: now,
  });

  return {
    service: updated,
    permission: evalRes,
  };
}

export function clearRoleScopedPermissionsForTesting() {
  inMemoryAssignments = {};
  inMemoryOverrides = new Map();
  inMemoryAuditLog = [];
}

/**
 * Admin Bulk-Edit Preview with Per-Record Validation (#1574)
 *
 * Provides a dry-run preview with per-record validation and field-level diffs
 * before any catalog mutation, re-validates at apply time, requires explicit
 * confirmation + PII-free change reason, supports batch rollback, and logs audits.
 */

import { getAllServices, CUSTOM_SERVICES_KEY } from './serviceCatalog.js';
import { safeHttpUrl } from '../utils/safeContent.js';

export const BULK_EDIT_AUDIT_KEY = 'civicbridge_bulk_edit_audit_v1';
export const BULK_EDIT_SNAPSHOTS_KEY = 'civicbridge_bulk_edit_snapshots_v1';
export const ALLOWED_BULK_EDIT_ROLES = Object.freeze(['admin', 'maintainer']);
export const EDITABLE_FIELDS = Object.freeze([
  'name',
  'title',
  'department',
  'description',
  'fees',
  'officialUrl',
  'applyUrl',
  'sourceUrl',
  'lastVerified',
]);

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?\d[\d\s-]{8,}\d)/;
const AADHAAR_RE = /\b\d{4}\s?\d{4}\s?\d{4}\b/;

let inMemoryOverrides = new Map();
let inMemorySnapshots = new Map();
let inMemoryAuditLog = [];

const getStorage = () => (typeof localStorage !== 'undefined' ? localStorage : null);

export function hasForbiddenPII(text) {
  if (!text || typeof text !== 'string') return false;
  return EMAIL_RE.test(text) || PHONE_RE.test(text) || AADHAAR_RE.test(text);
}

export function authorizeBulkEditor(actor, requiredJurisdiction = null) {
  if (!actor || !actor.role) {
    return { authorized: false, status: 401, error: 'Authentication required for bulk-edit operations.' };
  }
  const role = String(actor.role).toLowerCase();
  if (!ALLOWED_BULK_EDIT_ROLES.includes(role)) {
    return {
      authorized: false,
      status: 403,
      error: `Role "${actor.role}" is not permitted to preview or apply bulk catalog edits.`,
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
      error: `Jurisdiction mismatch: editor is scoped to "${actor.jurisdiction}", not "${requiredJurisdiction}".`,
    };
  }
  return { authorized: true, role };
}

export function listCatalogServicesForBulkEdit({ services = null } = {}) {
  const base = Array.isArray(services) ? services : getAllServices({ includeArchived: true });
  return base.map((svc) => {
    const override = inMemoryOverrides.get(svc.id);
    return override ? { ...svc, ...override } : svc;
  });
}

function appendAuditEntry(entry) {
  const storage = getStorage();
  if (storage) {
    try {
      const existing = JSON.parse(storage.getItem(BULK_EDIT_AUDIT_KEY) || '[]');
      const next = [entry, ...(Array.isArray(existing) ? existing : [])].slice(0, 100);
      storage.setItem(BULK_EDIT_AUDIT_KEY, JSON.stringify(next));
      return;
    } catch {
      // fallback
    }
  }
  inMemoryAuditLog = [entry, ...inMemoryAuditLog].slice(0, 100);
}

export function getBulkEditAuditLog({ actor = null } = {}) {
  const auth = authorizeBulkEditor(actor);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }
  const storage = getStorage();
  if (storage) {
    try {
      const parsed = JSON.parse(storage.getItem(BULK_EDIT_AUDIT_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [...inMemoryAuditLog];
    }
  }
  return [...inMemoryAuditLog];
}

function validateOperationRecord(op, catalogById, actor) {
  const serviceId = op?.serviceId;
  const updates = op?.updates;

  if (!serviceId || typeof serviceId !== 'string') {
    return { serviceId: String(serviceId || ''), valid: false, errors: ['Missing valid serviceId'], diffs: [] };
  }

  const target = catalogById.get(serviceId);
  if (!target) {
    return { serviceId, valid: false, errors: [`Service "${serviceId}" not found`], diffs: [] };
  }

  const targetJur = typeof target.jurisdiction === 'string'
    ? target.jurisdiction
    : typeof target.state === 'string'
      ? target.state
      : 'National';

  const auth = authorizeBulkEditor(actor, targetJur);
  if (!auth.authorized) {
    return { serviceId, serviceName: target.name || target.title || serviceId, valid: false, errors: [auth.error], diffs: [] };
  }

  if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
    return { serviceId, serviceName: target.name || target.title || serviceId, valid: false, errors: ['updates must be an object'], diffs: [] };
  }

  const errors = [];
  const diffs = [];
  const sanitizedUpdates = {};

  for (const [field, value] of Object.entries(updates)) {
    if (!EDITABLE_FIELDS.includes(field)) {
      errors.push(`Field "${field}" is not editable in bulk mode`);
      continue;
    }
    if (typeof value === 'string' && hasForbiddenPII(value)) {
      errors.push(`Field "${field}" contains personal data (PII)`);
      continue;
    }
    if ((field === 'officialUrl' || field === 'applyUrl' || field === 'sourceUrl') && value) {
      const safeUrl = safeHttpUrl(value);
      if (!safeUrl) {
        errors.push(`Field "${field}" must be a valid HTTP/HTTPS URL`);
        continue;
      }
      sanitizedUpdates[field] = safeUrl;
    } else {
      sanitizedUpdates[field] = value;
    }

    if (target[field] !== sanitizedUpdates[field]) {
      diffs.push({
        field,
        before: target[field] ?? null,
        after: sanitizedUpdates[field],
      });
    }
  }

  if (diffs.length === 0 && errors.length === 0) {
    errors.push('No effective field changes detected');
  }

  return {
    serviceId,
    serviceName: target.name || target.title || serviceId,
    jurisdiction: targetJur,
    valid: errors.length === 0,
    errors,
    diffs,
    sanitizedUpdates,
  };
}

export function previewBulkCatalogEdit({
  operations = [],
  actor = null,
  services = null,
} = {}) {
  const auth = authorizeBulkEditor(actor);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }

  if (!Array.isArray(operations) || operations.length === 0) {
    const err = new Error('At least one bulk-edit operation is required for preview.');
    err.status = 400;
    throw err;
  }

  const catalog = listCatalogServicesForBulkEdit({ services });
  const catalogById = new Map(catalog.map((s) => [s.id, s]));
  const records = operations.map((op) => validateOperationRecord(op, catalogById, actor));
  const validCount = records.filter((r) => r.valid).length;

  return {
    previewId: `preview-${Date.now()}`,
    summary: {
      total: records.length,
      validCount,
      invalidCount: records.length - validCount,
    },
    records,
    liveCatalogMutated: false,
  };
}

export function applyBulkEditPreview({
  operations = [],
  changeReason = '',
  confirmed = false,
  actor = null,
  services = null,
} = {}) {
  const auth = authorizeBulkEditor(actor);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }

  if (confirmed !== true) {
    const err = new Error('Explicit confirmation (confirmed: true) is required before applying bulk edits.');
    err.status = 400;
    err.code = 'confirmation_required';
    throw err;
  }

  const cleanReason = typeof changeReason === 'string' ? changeReason.trim() : '';
  if (cleanReason.length < 5) {
    const err = new Error('A changeReason (at least 5 characters) is required for bulk edits.');
    err.status = 400;
    throw err;
  }
  if (hasForbiddenPII(cleanReason)) {
    const err = new Error('changeReason must not contain personal data (email, phone, or 12-digit ID).');
    err.status = 400;
    err.code = 'pii_rejected';
    throw err;
  }

  const preview = previewBulkCatalogEdit({ operations, actor, services });
  const validRecords = preview.records.filter((r) => r.valid);
  if (validRecords.length === 0) {
    const err = new Error('No valid records to apply; fix validation errors first.');
    err.status = 400;
    err.code = 'no_valid_records';
    throw err;
  }

  const catalog = listCatalogServicesForBulkEdit({ services });
  const catalogById = new Map(catalog.map((s) => [s.id, s]));
  const now = new Date().toISOString();
  const today = now.split('T')[0];
  const batchId = `bulk-${Date.now()}`;
  const snapshotBefore = [];
  const appliedIds = [];

  const storage = getStorage();
  let storedCustom = null;
  if (storage) {
    try {
      const raw = storage.getItem(CUSTOM_SERVICES_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      storedCustom = Array.isArray(parsed) ? [...parsed] : [];
    } catch {
      storedCustom = null;
    }
  }

  for (const rec of validRecords) {
    const existing = catalogById.get(rec.serviceId);
    snapshotBefore.push({ ...existing });
    const updated = {
      ...existing,
      ...rec.sanitizedUpdates,
      lastVerified: rec.sanitizedUpdates.lastVerified || today,
      lastBulkBatchId: batchId,
    };
    inMemoryOverrides.set(rec.serviceId, updated);
    appliedIds.push(rec.serviceId);

    if (storedCustom !== null) {
      const idx = storedCustom.findIndex((s) => s.id === rec.serviceId);
      if (idx >= 0) storedCustom[idx] = updated;
      else storedCustom.unshift(updated);
    }
  }

  if (storage && storedCustom !== null) {
    try {
      storage.setItem(CUSTOM_SERVICES_KEY, JSON.stringify(storedCustom));
    } catch {
      // ignore
    }
  }

  inMemorySnapshots.set(batchId, snapshotBefore);
  appendAuditEntry({
    action: 'BULK_EDIT_APPLIED',
    batchId,
    appliedCount: appliedIds.length,
    skippedCount: preview.summary.invalidCount,
    appliedIds,
    changeReason: cleanReason,
    actorRole: auth.role,
    timestamp: now,
  });

  return {
    batchId,
    appliedCount: appliedIds.length,
    skippedCount: preview.summary.invalidCount,
    appliedIds,
    records: preview.records,
    recoverable: true,
  };
}

export function rollbackBulkEditBatch({ batchId, actor = null } = {}) {
  const auth = authorizeBulkEditor(actor);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }
  const snapshot = inMemorySnapshots.get(batchId);
  if (!snapshot) {
    const err = new Error(`Bulk edit batch "${batchId}" not found for rollback.`);
    err.status = 404;
    throw err;
  }

  for (const prev of snapshot) {
    inMemoryOverrides.set(prev.id, prev);
  }
  inMemorySnapshots.delete(batchId);

  appendAuditEntry({
    action: 'BULK_EDIT_ROLLED_BACK',
    batchId,
    restoredCount: snapshot.length,
    actorRole: auth.role,
    timestamp: new Date().toISOString(),
  });

  return { batchId, restoredCount: snapshot.length, rolledBack: true };
}

export function clearBulkEditStateForTesting() {
  inMemoryOverrides = new Map();
  inMemorySnapshots = new Map();
  inMemoryAuditLog = [];
}

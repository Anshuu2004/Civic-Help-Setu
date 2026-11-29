/**
 * Admin Change-Reason Service for Catalog Updates (#1578)
 *
 * Validates structured change reasons on civic service catalog updates,
 * enforces role/jurisdiction authorization, rejects PII, preserves official
 * source & verification context, and maintains an auditable change log.
 */

import { getAllServices, CUSTOM_SERVICES_KEY } from './serviceCatalog.js';
import { safeHttpUrl } from '../utils/safeContent.js';

export const CATALOG_CHANGE_REASON_LOG_KEY = 'civicbridge_catalog_change_reasons';
export const ALLOWED_CATALOG_ROLES = Object.freeze(['admin', 'maintainer']);
export const CHANGE_REASON_CATEGORIES = Object.freeze([
  'policy_update',
  'fee_or_sla_change',
  'url_or_source_update',
  'eligibility_correction',
  'typo_or_clarity',
  'other',
]);

export const MIN_CHANGE_REASON_LENGTH = 8;
export const MAX_CHANGE_REASON_LENGTH = 300;

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?\d[\d\s-]{8,}\d)/;
const AADHAAR_RE = /\b\d{4}\s?\d{4}\s?\d{4}\b/;

let inMemoryOverrides = new Map();
let inMemoryHistory = [];

const getStorage = () => (typeof localStorage !== 'undefined' ? localStorage : null);

export function hasForbiddenPII(text) {
  if (!text || typeof text !== 'string') return false;
  return EMAIL_RE.test(text) || PHONE_RE.test(text) || AADHAAR_RE.test(text);
}

export function validateChangeReason({ category = 'other', reason = '' } = {}) {
  const cleanCategory = String(category || 'other').trim();
  if (!CHANGE_REASON_CATEGORIES.includes(cleanCategory)) {
    return {
      valid: false,
      code: 'invalid_category',
      error: `Invalid change-reason category "${cleanCategory}".`,
    };
  }

  const cleanReason = typeof reason === 'string' ? reason.trim() : '';
  if (cleanReason.length < MIN_CHANGE_REASON_LENGTH) {
    return {
      valid: false,
      code: 'reason_too_short',
      error: `Change reason must be at least ${MIN_CHANGE_REASON_LENGTH} characters.`,
    };
  }
  if (cleanReason.length > MAX_CHANGE_REASON_LENGTH) {
    return {
      valid: false,
      code: 'reason_too_long',
      error: `Change reason must not exceed ${MAX_CHANGE_REASON_LENGTH} characters.`,
    };
  }
  if (hasForbiddenPII(cleanReason)) {
    return {
      valid: false,
      code: 'pii_rejected',
      error: 'Change reason must not contain personal data (email, phone, or 12-digit ID).',
    };
  }

  return { valid: true, category: cleanCategory, reason: cleanReason };
}

export function authorizeCatalogUpdater(actor, requiredJurisdiction = null) {
  if (!actor || !actor.role) {
    return { authorized: false, status: 401, error: 'Authentication required for catalog updates.' };
  }
  const role = String(actor.role).toLowerCase();
  if (!ALLOWED_CATALOG_ROLES.includes(role)) {
    return {
      authorized: false,
      status: 403,
      error: `Role "${actor.role}" is not permitted to submit catalog updates.`,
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

export function listCatalogServicesForUpdate({ services = null } = {}) {
  const base = Array.isArray(services) ? services : getAllServices({ includeArchived: true });
  return base.map((svc) => {
    const override = inMemoryOverrides.get(svc.id);
    return override ? { ...svc, ...override } : svc;
  });
}

function appendHistoryEntry(entry) {
  const storage = getStorage();
  if (storage) {
    try {
      const existing = JSON.parse(storage.getItem(CATALOG_CHANGE_REASON_LOG_KEY) || '[]');
      const next = [entry, ...(Array.isArray(existing) ? existing : [])].slice(0, 100);
      storage.setItem(CATALOG_CHANGE_REASON_LOG_KEY, JSON.stringify(next));
      return;
    } catch {
      // fallback
    }
  }
  inMemoryHistory = [entry, ...inMemoryHistory].slice(0, 100);
}

export function getCatalogChangeReasonHistory({ serviceId = '' } = {}) {
  let entries;
  const storage = getStorage();
  if (storage) {
    try {
      const parsed = JSON.parse(storage.getItem(CATALOG_CHANGE_REASON_LOG_KEY) || '[]');
      entries = Array.isArray(parsed) ? parsed : [];
    } catch {
      entries = [...inMemoryHistory];
    }
  } else {
    entries = [...inMemoryHistory];
  }

  if (!serviceId) return entries;
  return entries.filter((e) => e.serviceId === serviceId);
}

export function recordCatalogUpdateWithReason({
  serviceId,
  updates = {},
  category = 'other',
  reason = '',
  sourceUrl = '',
  actor = null,
  services = null,
} = {}) {
  if (!serviceId || typeof serviceId !== 'string' || !serviceId.trim()) {
    const err = new Error('A valid serviceId is required.');
    err.status = 400;
    throw err;
  }

  const validation = validateChangeReason({ category, reason });
  if (!validation.valid) {
    const err = new Error(validation.error);
    err.status = 400;
    err.code = validation.code;
    throw err;
  }

  const catalog = listCatalogServicesForUpdate({ services });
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

  const auth = authorizeCatalogUpdater(actor, serviceJurisdiction);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }

  const safeSource = sourceUrl ? safeHttpUrl(sourceUrl) : safeHttpUrl(target.sourceUrl || target.officialUrl || target.applyUrl);
  if (sourceUrl && !safeSource) {
    const err = new Error('Provided sourceUrl must be a valid HTTP/HTTPS URL.');
    err.status = 400;
    err.code = 'invalid_source_url';
    throw err;
  }

  const now = new Date().toISOString();
  const safeUpdates = updates && typeof updates === 'object' ? updates : {};
  const updated = {
    ...target,
    ...safeUpdates,
    id: target.id,
    sourceUrl: safeSource || target.sourceUrl || target.officialUrl || '',
    lastVerified: safeUpdates.lastVerified || now.split('T')[0],
    lastChangeCategory: validation.category,
    lastChangeReason: validation.reason,
    lastUpdatedAt: now,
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
      // ignore storage errors
    }
  }

  const entry = {
    serviceId: target.id,
    serviceName: updated.name || updated.title || target.id,
    category: validation.category,
    reason: validation.reason,
    sourceUrl: updated.sourceUrl,
    lastVerified: updated.lastVerified,
    actorRole: auth.role,
    jurisdiction: serviceJurisdiction || 'National',
    updatedAt: now,
  };
  appendHistoryEntry(entry);

  return {
    service: updated,
    changeEntry: entry,
  };
}

export function clearChangeReasonStateForTesting() {
  inMemoryOverrides = new Map();
  inMemoryHistory = [];
}

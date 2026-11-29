/**
 * Admin Review Queue for Stale Service Records (#1576)
 *
 * Identifies aging, unverified, or source-missing service catalog records,
 * prioritizes them for maintainer review, enforces role/jurisdiction authorization
 * and zero-PII notes, and supports recoverable review decisions + audit logging.
 */

import { getAllServices, CUSTOM_SERVICES_KEY } from './serviceCatalog.js';
import { safeHttpUrl } from '../utils/safeContent.js';

export const STALE_QUEUE_STATE_KEY = 'civicbridge_stale_review_queue_v1';
export const STALE_QUEUE_AUDIT_KEY = 'civicbridge_stale_review_audit_v1';
export const DEFAULT_STALE_DAYS = 180;
export const DEFAULT_AGING_DAYS = 90;
export const ALLOWED_QUEUE_ROLES = Object.freeze(['admin', 'maintainer']);
export const VALID_QUEUE_ACTIONS = Object.freeze(['reverified', 'snoozed', 'needs_update', 'reopen']);

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?\d[\d\s-]{8,}\d)/;
const AADHAAR_RE = /\b\d{4}\s?\d{4}\s?\d{4}\b/;

let inMemoryQueueStates = {};
let inMemoryAuditLog = [];

const getStorage = () => (typeof localStorage !== 'undefined' ? localStorage : null);

export function hasForbiddenPII(text) {
  if (!text || typeof text !== 'string') return false;
  return EMAIL_RE.test(text) || PHONE_RE.test(text) || AADHAAR_RE.test(text);
}

export function authorizeQueueReviewer(actor, requiredJurisdiction = null) {
  if (!actor || !actor.role) {
    return { authorized: false, status: 401, error: 'Authentication required for stale review queue actions.' };
  }
  const role = String(actor.role).toLowerCase();
  if (!ALLOWED_QUEUE_ROLES.includes(role)) {
    return {
      authorized: false,
      status: 403,
      error: `Role "${actor.role}" is not permitted to review stale service records.`,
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
      error: `Jurisdiction mismatch: reviewer is scoped to "${actor.jurisdiction}", not "${requiredJurisdiction}".`,
    };
  }
  return { authorized: true, role };
}

function readQueueStates() {
  const storage = getStorage();
  if (storage) {
    try {
      const parsed = JSON.parse(storage.getItem(STALE_QUEUE_STATE_KEY) || '{}');
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return { ...inMemoryQueueStates };
    }
  }
  return { ...inMemoryQueueStates };
}

function writeQueueStates(states) {
  inMemoryQueueStates = { ...states };
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(STALE_QUEUE_STATE_KEY, JSON.stringify(inMemoryQueueStates));
    } catch {
      // ignore
    }
  }
}

function appendAuditEntry(entry) {
  const storage = getStorage();
  if (storage) {
    try {
      const existing = JSON.parse(storage.getItem(STALE_QUEUE_AUDIT_KEY) || '[]');
      const next = [entry, ...(Array.isArray(existing) ? existing : [])].slice(0, 100);
      storage.setItem(STALE_QUEUE_AUDIT_KEY, JSON.stringify(next));
      return;
    } catch {
      // fallback
    }
  }
  inMemoryAuditLog = [entry, ...inMemoryAuditLog].slice(0, 100);
}

export function getStaleReviewAuditLog({ actor = null } = {}) {
  const auth = authorizeQueueReviewer(actor);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }
  const storage = getStorage();
  if (storage) {
    try {
      const parsed = JSON.parse(storage.getItem(STALE_QUEUE_AUDIT_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [...inMemoryAuditLog];
    }
  }
  return [...inMemoryAuditLog];
}

export function evaluateServiceStaleness(
  svc,
  { nowMs = Date.now(), staleThresholdDays = DEFAULT_STALE_DAYS, agingThresholdDays = DEFAULT_AGING_DAYS } = {}
) {
  const reasons = [];
  let ageDays = null;
  const officialUrl = safeHttpUrl(svc.officialUrl || svc.applyUrl || svc.sourceUrl);

  if (!officialUrl) {
    reasons.push('Missing valid official HTTP/HTTPS source URL');
  }

  if (!svc.lastVerified) {
    reasons.push('Missing lastVerified date');
  } else {
    const verifiedMs = Date.parse(svc.lastVerified);
    if (Number.isNaN(verifiedMs)) {
      reasons.push('Unparseable lastVerified timestamp');
    } else {
      ageDays = Math.max(0, Math.floor((nowMs - verifiedMs) / 86_400_000));
      if (ageDays >= staleThresholdDays) {
        reasons.push(`Last verified ${ageDays} days ago (>= ${staleThresholdDays}d threshold)`);
      } else if (ageDays >= agingThresholdDays) {
        reasons.push(`Last verified ${ageDays} days ago (approaching staleness)`);
      }
    }
  }

  let severity = 'fresh';
  if (!svc.lastVerified || !officialUrl || (ageDays !== null && ageDays >= staleThresholdDays * 1.5)) {
    severity = 'critical';
  } else if (ageDays !== null && ageDays >= staleThresholdDays) {
    severity = 'stale';
  } else if (ageDays !== null && ageDays >= agingThresholdDays) {
    severity = 'aging';
  }

  return { severity, ageDays, officialUrl, reasons };
}

export function listStaleServiceQueue({
  services = null,
  staleThresholdDays = DEFAULT_STALE_DAYS,
  agingThresholdDays = DEFAULT_AGING_DAYS,
  severity = 'all',
  status = 'all',
  jurisdiction = 'all',
  search = '',
  nowMs = Date.now(),
} = {}) {
  const threshold = Number(staleThresholdDays);
  if (Number.isNaN(threshold) || threshold < 1) {
    throw new Error('staleThresholdDays must be a positive number.');
  }

  const catalog = Array.isArray(services) ? services : getAllServices();
  const states = readQueueStates();
  const sevOrder = { critical: 0, stale: 1, aging: 2, fresh: 3 };
  const q = String(search || '').trim().toLowerCase();
  const jurFilter = String(jurisdiction || 'all').trim().toLowerCase();

  return catalog
    .map((svc) => {
      const state = states[svc.id] || { queueStatus: 'pending', notes: '' };
      const effectiveSvc = state.updatedRecord ? { ...svc, ...state.updatedRecord } : svc;
      const evalRes = evaluateServiceStaleness(effectiveSvc, {
        nowMs,
        staleThresholdDays: threshold,
        agingThresholdDays,
      });
      const svcJur = typeof effectiveSvc.jurisdiction === 'string'
        ? effectiveSvc.jurisdiction
        : typeof effectiveSvc.state === 'string'
          ? effectiveSvc.state
          : 'National';

      return {
        serviceId: effectiveSvc.id,
        serviceName: effectiveSvc.name || effectiveSvc.title || effectiveSvc.id,
        department: effectiveSvc.department || 'Unspecified',
        jurisdiction: svcJur,
        lastVerified: effectiveSvc.lastVerified || null,
        officialUrl: evalRes.officialUrl,
        severity: evalRes.severity,
        ageDays: evalRes.ageDays,
        reasons: evalRes.reasons,
        queueStatus: state.queueStatus || 'pending',
        notes: state.notes || '',
        reviewedAt: state.reviewedAt || null,
      };
    })
    .filter((item) => {
      if (severity === 'all') {
        if (item.severity === 'fresh' && item.queueStatus === 'pending') return false;
      } else if (item.severity !== severity) {
        return false;
      }
      if (status !== 'all' && item.queueStatus !== status) return false;
      if (jurFilter !== 'all' && item.jurisdiction.toLowerCase() !== jurFilter) return false;
      if (q) {
        const hay = `${item.serviceId} ${item.serviceName} ${item.department} ${item.jurisdiction}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => (sevOrder[a.severity] ?? 9) - (sevOrder[b.severity] ?? 9));
}

export function resolveStaleServiceReview({
  serviceId,
  action,
  sourceUrl = '',
  notes = '',
  actor = null,
  services = null,
} = {}) {
  if (!serviceId || typeof serviceId !== 'string' || !serviceId.trim()) {
    const err = new Error('A valid serviceId is required.');
    err.status = 400;
    throw err;
  }

  if (!VALID_QUEUE_ACTIONS.includes(action)) {
    const err = new Error(`Invalid queue action "${action}".`);
    err.status = 400;
    throw err;
  }

  const cleanNotes = typeof notes === 'string' ? notes.trim() : '';
  if (hasForbiddenPII(cleanNotes)) {
    const err = new Error('Reviewer notes must not contain personal data (email, phone, or 12-digit ID).');
    err.status = 400;
    err.code = 'pii_rejected';
    throw err;
  }

  if (sourceUrl && !safeHttpUrl(sourceUrl)) {
    const err = new Error('Provided sourceUrl must be a valid HTTP/HTTPS URL.');
    err.status = 400;
    err.code = 'invalid_source_url';
    throw err;
  }

  const catalog = Array.isArray(services) ? services : getAllServices();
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
      : null;

  const auth = authorizeQueueReviewer(actor, targetJurisdiction);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }

  const now = new Date().toISOString();
  const today = now.split('T')[0];
  const states = readQueueStates();
  const prevState = states[target.id] || { queueStatus: 'pending' };

  const updatedRecord = action === 'reverified'
    ? {
        lastVerified: today,
        ...(sourceUrl ? { sourceUrl: safeHttpUrl(sourceUrl), officialUrl: safeHttpUrl(sourceUrl) } : {}),
      }
    : prevState.updatedRecord || null;

  const nextQueueStatus = action === 'reopen' ? 'pending' : action;
  states[target.id] = {
    queueStatus: nextQueueStatus,
    notes: cleanNotes,
    reviewedByRole: auth.role,
    reviewedAt: now,
    updatedRecord,
  };
  writeQueueStates(states);

  const storage = getStorage();
  if (storage && action === 'reverified') {
    try {
      const raw = storage.getItem(CUSTOM_SERVICES_KEY);
      const custom = raw ? JSON.parse(raw) : [];
      if (Array.isArray(custom)) {
        const merged = { ...target, ...updatedRecord };
        const idx = custom.findIndex((s) => s.id === target.id);
        const next = [...custom];
        if (idx >= 0) next[idx] = merged;
        else next.unshift(merged);
        storage.setItem(CUSTOM_SERVICES_KEY, JSON.stringify(next));
      }
    } catch {
      // ignore
    }
  }

  const auditEntry = {
    serviceId: target.id,
    serviceName: target.name || target.title || target.id,
    previousStatus: prevState.queueStatus || 'pending',
    action,
    newStatus: nextQueueStatus,
    notes: cleanNotes,
    reviewerRole: auth.role,
    jurisdiction: targetJurisdiction || 'National',
    timestamp: now,
  };
  appendAuditEntry(auditEntry);

  return {
    serviceId: target.id,
    queueStatus: nextQueueStatus,
    updatedRecord,
    auditEntry,
    recoverable: true,
  };
}

export function clearStaleQueueForTesting() {
  inMemoryQueueStates = {};
  inMemoryAuditLog = [];
}

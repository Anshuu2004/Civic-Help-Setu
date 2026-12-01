/**
 * Citizen-Visible Audit Trail for Application Status Changes (#1573)
 *
 * Maintains an append-only, citizen-visible audit trail of application status
 * transitions with strict separation between official authority records and
 * citizen-entered notes, role/jurisdiction enforcement, zero-PII checks, and
 * recoverable superseding corrections (never deleting history).
 */

import { EVENT_SOURCE } from './applicationEventService.js';
import { safeHttpUrl } from '../utils/safeContent.js';

export const APPLICATION_STATUS_AUDIT_KEY = 'civicbridge_application_status_audit_v1';
export const VALID_APPLICATION_STATUSES = Object.freeze([
  'draft',
  'submitted',
  'acknowledged',
  'under_review',
  'query_raised',
  'approved',
  'rejected',
  'withdrawn',
]);
export const OFFICIAL_TRANSITION_ROLES = Object.freeze(['admin', 'maintainer', 'officer']);

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?\d[\d\s-]{8,}\d)/;
const AADHAAR_RE = /\b\d{4}\s?\d{4}\s?\d{4}\b/;

let inMemoryAuditEntries = [];

const getStorage = () => (typeof localStorage !== 'undefined' ? localStorage : null);

export function hasForbiddenPII(text) {
  if (!text || typeof text !== 'string') return false;
  return EMAIL_RE.test(text) || PHONE_RE.test(text) || AADHAAR_RE.test(text);
}

export function authorizeOfficialTransition(actor, requiredJurisdiction = null) {
  if (!actor || !actor.role) {
    return { authorized: false, status: 401, error: 'Authentication required for official status changes.' };
  }
  const role = String(actor.role).toLowerCase();
  if (!OFFICIAL_TRANSITION_ROLES.includes(role)) {
    return {
      authorized: false,
      status: 403,
      error: `Role "${actor.role}" cannot record official application status transitions.`,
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

function readEntries() {
  const storage = getStorage();
  if (storage) {
    try {
      const parsed = JSON.parse(storage.getItem(APPLICATION_STATUS_AUDIT_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [...inMemoryAuditEntries];
    }
  }
  return [...inMemoryAuditEntries];
}

function writeEntries(list) {
  inMemoryAuditEntries = [...list];
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(APPLICATION_STATUS_AUDIT_KEY, JSON.stringify(inMemoryAuditEntries));
    } catch {
      // ignore
    }
  }
}

export function recordOfficialStatusChange({
  applicationId,
  fromStatus = null,
  toStatus,
  reason = '',
  sourceType = EVENT_SOURCE.OFFICIAL_PORTAL,
  sourceUrl = '',
  jurisdiction = 'National',
  actor = null,
} = {}) {
  const auth = authorizeOfficialTransition(actor, jurisdiction);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }

  if (!applicationId || typeof applicationId !== 'string' || !applicationId.trim()) {
    const err = new Error('A valid opaque applicationId is required.');
    err.status = 400;
    throw err;
  }
  if (hasForbiddenPII(applicationId)) {
    const err = new Error('applicationId must be an opaque reference and not contain PII.');
    err.status = 400;
    err.code = 'pii_rejected';
    throw err;
  }

  if (!VALID_APPLICATION_STATUSES.includes(toStatus)) {
    const err = new Error(`Invalid target status "${toStatus}".`);
    err.status = 400;
    throw err;
  }
  if (fromStatus && !VALID_APPLICATION_STATUSES.includes(fromStatus)) {
    const err = new Error(`Invalid previous status "${fromStatus}".`);
    err.status = 400;
    throw err;
  }

  const cleanReason = typeof reason === 'string' ? reason.trim() : '';
  if (cleanReason.length < 4) {
    const err = new Error('An official transition reason (at least 4 characters) is required.');
    err.status = 400;
    throw err;
  }
  if (hasForbiddenPII(cleanReason)) {
    const err = new Error('Reason must not contain personal data (email, phone, or 12-digit ID).');
    err.status = 400;
    err.code = 'pii_rejected';
    throw err;
  }

  const resolvedSourceUrl = sourceUrl ? safeHttpUrl(sourceUrl) : '';
  if (sourceUrl && !resolvedSourceUrl) {
    const err = new Error('sourceUrl must be a valid HTTP/HTTPS URL.');
    err.status = 400;
    err.code = 'invalid_source_url';
    throw err;
  }

  const officialSource =
    sourceType === EVENT_SOURCE.OFFICIAL_OFFICE ? EVENT_SOURCE.OFFICIAL_OFFICE : EVENT_SOURCE.OFFICIAL_PORTAL;

  const now = new Date().toISOString();
  const entry = {
    entryId: `audit-${applicationId.trim()}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    applicationId: applicationId.trim(),
    fromStatus: fromStatus || null,
    toStatus,
    reason: cleanReason,
    sourceType: officialSource,
    isOfficial: true,
    sourceUrl: resolvedSourceUrl,
    jurisdiction: String(jurisdiction || 'National'),
    actorRole: auth.role,
    supersedesEntryId: null,
    timestamp: now,
  };

  const current = readEntries();
  writeEntries([...current, entry]);
  return entry;
}

export function recordStatusCorrection({
  applicationId,
  supersedesEntryId,
  correctedToStatus,
  reason = '',
  sourceUrl = '',
  jurisdiction = 'National',
  actor = null,
} = {}) {
  const auth = authorizeOfficialTransition(actor, jurisdiction);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }

  const current = readEntries();
  const original = current.find(
    (e) => e.entryId === supersedesEntryId && e.applicationId === applicationId
  );
  if (!original) {
    const err = new Error(`Original audit entry "${supersedesEntryId}" not found for application.`);
    err.status = 404;
    throw err;
  }

  const correction = recordOfficialStatusChange({
    applicationId,
    fromStatus: original.toStatus,
    toStatus: correctedToStatus,
    reason,
    sourceType: original.sourceType,
    sourceUrl: sourceUrl || original.sourceUrl,
    jurisdiction,
    actor,
  });

  // Update only the new entry's supersedesEntryId pointer; original remains intact (append-only)
  const updated = readEntries().map((e) =>
    e.entryId === correction.entryId ? { ...e, supersedesEntryId } : e
  );
  writeEntries(updated);
  return { ...correction, supersedesEntryId };
}

export function addCitizenStatusNote({ applicationId, note = '' } = {}) {
  if (!applicationId || typeof applicationId !== 'string' || !applicationId.trim()) {
    const err = new Error('A valid opaque applicationId is required.');
    err.status = 400;
    throw err;
  }
  const cleanNote = typeof note === 'string' ? note.trim() : '';
  if (cleanNote.length < 3) {
    const err = new Error('Citizen note must be at least 3 characters.');
    err.status = 400;
    throw err;
  }
  if (hasForbiddenPII(cleanNote)) {
    const err = new Error('Citizen note must not contain personal data (email, phone, or 12-digit ID).');
    err.status = 400;
    err.code = 'pii_rejected';
    throw err;
  }

  const entry = {
    entryId: `note-${applicationId.trim()}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    applicationId: applicationId.trim(),
    fromStatus: null,
    toStatus: null,
    reason: cleanNote,
    sourceType: EVENT_SOURCE.CITIZEN_NOTE,
    isOfficial: false,
    sourceUrl: '',
    jurisdiction: null,
    actorRole: 'citizen',
    supersedesEntryId: null,
    timestamp: new Date().toISOString(),
  };

  const current = readEntries();
  writeEntries([...current, entry]);
  return entry;
}

export function getCitizenVisibleAuditTrail({
  applicationId = '',
  sourceFilter = 'all',
} = {}) {
  const entries = readEntries();
  const appId = String(applicationId || '').trim();

  const filtered = entries.filter((e) => {
    if (appId && e.applicationId !== appId) return false;
    if (sourceFilter === 'official' && !e.isOfficial) return false;
    if (sourceFilter === 'citizen_note' && e.isOfficial) return false;
    return true;
  });

  return {
    applicationId: appId || null,
    total: filtered.length,
    officialCount: filtered.filter((e) => e.isOfficial).length,
    citizenNoteCount: filtered.filter((e) => !e.isOfficial).length,
    entries: filtered,
  };
}

export function clearStatusAuditTrailForTesting() {
  inMemoryAuditEntries = [];
}

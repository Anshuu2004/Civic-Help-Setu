import { requirePermission } from './accessControl.js';

export const CHANGE_HISTORY_RETENTION_DAYS = 90;
export const MAX_CHANGE_HISTORY_ENTRIES = 200;

export const PUBLIC_SERVICE_FIELDS = Object.freeze([
  'name',
  'shortDescription',
  'category',
  'department',
  'type',
  'difficulty',
  'fees',
  'processingTime',
  'jurisdiction',
  'eligibility',
  'documents',
  'documentRequirements',
  'officialSources',
  'lastReviewedAt',
  'reviewDate',
  'lastVerified'
]);

const SOURCE_OR_REVIEW_FIELDS = new Set([
  'officialSources',
  'lastReviewedAt',
  'reviewDate',
  'lastVerified'
]);

const MAINTAINER_ROLES = new Set(['admin', 'maintainer']);

function isPlainObject(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function toValidDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

export function authorizeChangeSummaryActor(actor, action = 'read') {
  const role = String(actor?.role || 'citizen').trim().toLowerCase();
  const actorId = typeof actor?.id === 'string' ? actor.id.trim() : '';

  if (!actor || !actorId || !MAINTAINER_ROLES.has(role)) {
    return {
      allowed: false,
      errorStatus: 403,
      message: `Access denied: role "${role}" lacks maintainer permission for "${action}".`
    };
  }

  return { allowed: true, role, actorId };
}

export function sanitizePublicServiceSnapshot(record) {
  if (!isPlainObject(record)) return {};

  const clean = {};
  for (const field of PUBLIC_SERVICE_FIELDS) {
    if (record[field] !== undefined) {
      clean[field] = record[field];
    }
  }
  return clean;
}

export function computePublicServiceDiff(previousRecord = {}, currentRecord = {}) {
  const prevPublic = sanitizePublicServiceSnapshot(previousRecord);
  const currPublic = sanitizePublicServiceSnapshot(currentRecord);
  const allFields = new Set([...Object.keys(prevPublic), ...Object.keys(currPublic)]);

  const changes = [];
  for (const field of allFields) {
    const prevVal = prevPublic[field];
    const currVal = currPublic[field];

    if (Object.is(prevVal, currVal) || JSON.stringify(prevVal) === JSON.stringify(currVal)) {
      continue;
    }

    let changeType = 'MODIFIED';
    if (prevVal === undefined) changeType = 'ADDED';
    else if (currVal === undefined) changeType = 'REMOVED';

    changes.push({
      field,
      changeType,
      isSourceOrReviewChange: SOURCE_OR_REVIEW_FIELDS.has(field),
      previousValue: prevVal ?? null,
      currentValue: currVal ?? null
    });
  }

  return changes;
}

export class ContentChangeSummaryService {
  constructor() {
    this.entries = [];
    this.seq = 0;
  }

  recordChangeSummary({
    serviceId,
    previousRecord = {},
    currentRecord = {},
    actor = null,
    auditPolicyPermitsActor = false,
    useClientAccessControl = false,
    now = new Date()
  } = {}) {
    if (typeof serviceId !== 'string' || !serviceId.trim()) {
      return { ok: false, errorStatus: 400, message: 'serviceId is required.' };
    }

    if (
      (previousRecord !== null && previousRecord !== undefined && !isPlainObject(previousRecord)) ||
      (currentRecord !== null && currentRecord !== undefined && !isPlainObject(currentRecord))
    ) {
      return {
        ok: false,
        errorStatus: 400,
        message: 'previousRecord and currentRecord must be plain objects.'
      };
    }

    if (useClientAccessControl) {
      requirePermission('audit.write');
    } else if (actor) {
      const auth = authorizeChangeSummaryActor(actor, 'write');
      if (!auth.allowed) {
        return { ok: false, errorStatus: auth.errorStatus, message: auth.message };
      }
    }

    const changes = computePublicServiceDiff(previousRecord, currentRecord);
    if (changes.length === 0) {
      return { ok: true, entry: null, message: 'No public content changes detected.' };
    }

    const normalizedActorId = typeof actor?.id === 'string' ? actor.id.trim() : '';
    // Record who changed content ONLY where existing audit policy permits (never store email/PII)
    const changedBy =
      auditPolicyPermitsActor && normalizedActorId
        ? {
            actorId: normalizedActorId,
            role: String(actor.role || 'maintainer').trim().toLowerCase()
          }
        : null;

    this.seq += 1;
    const timestamp = toValidDate(now).toISOString();
    const entry = {
      summaryId: `CHG-${this.seq}`,
      serviceId: serviceId.trim(),
      recordedAt: timestamp,
      changedBy,
      sourceOrReviewChanged: changes.some((c) => c.isSourceOrReviewChange),
      changes
    };

    this.entries.push(entry);
    this.purgeExpired(now);
    if (this.entries.length > MAX_CHANGE_HISTORY_ENTRIES) {
      this.entries = this.entries.slice(-MAX_CHANGE_HISTORY_ENTRIES);
    }

    return { ok: true, entry };
  }

  listChangeSummaries({
    serviceId = null,
    actor = null,
    useClientAccessControl = false,
    now = new Date()
  } = {}) {
    if (useClientAccessControl) {
      requirePermission('audit.read');
    } else {
      const auth = authorizeChangeSummaryActor(actor, 'read');
      if (!auth.allowed) {
        return { ok: false, errorStatus: auth.errorStatus, message: auth.message, entries: [] };
      }
    }

    this.purgeExpired(now);

    const normalizedServiceId =
      typeof serviceId === 'string' && serviceId.trim() ? serviceId.trim() : null;
    const filtered = normalizedServiceId
      ? this.entries.filter((e) => e.serviceId === normalizedServiceId)
      : this.entries;

    return { ok: true, entries: [...filtered].reverse() };
  }

  purgeExpired(now = new Date()) {
    const cutoffMs = toValidDate(now).getTime() - CHANGE_HISTORY_RETENTION_DAYS * 86_400_000;
    const before = this.entries.length;
    this.entries = this.entries.filter((entry) => new Date(entry.recordedAt).getTime() >= cutoffMs);
    return before - this.entries.length;
  }

  clearForTesting() {
    this.entries = [];
    this.seq = 0;
  }
}

export const contentChangeSummaryService = new ContentChangeSummaryService();

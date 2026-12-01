/**
 * Structured Civic-Service Feedback Categories Service (#1548)
 *
 * Provides structured, actionable feedback categories for civic service entries,
 * clearly separating official service metadata (source URL, lastVerified) from
 * user-provided feedback, with zero-PII enforcement, backward-compatible migration,
 * and role-gated moderation + audit logging.
 */

import { getAllServices } from './serviceCatalog.js';
import { safeHttpUrl } from '../utils/safeContent.js';

export const STRUCTURED_FEEDBACK_KEY = 'civicbridge_structured_feedback_v1';
export const STRUCTURED_FEEDBACK_AUDIT_KEY = 'civicbridge_structured_feedback_audit_v1';
export const MODERATION_ROLES = Object.freeze(['admin', 'maintainer', 'moderator']);
export const VALID_MODERATION_STATUSES = Object.freeze(['pending', 'reviewed', 'resolved', 'dismissed']);

export const FEEDBACK_CATEGORIES = Object.freeze([
  {
    id: 'outdated_official_link',
    label: 'Broken or Outdated Official Link',
    description: 'Official portal link returns 404, redirects unexpectedly, or moved.',
    severity: 'high',
    recommendedNextAction: 'Check the official authority homepage or report via URL validator.',
  },
  {
    id: 'incorrect_fee_or_timeline',
    label: 'Incorrect Fee or Processing Timeline',
    description: 'Listed government fee or expected SLA differs from current official notice.',
    severity: 'medium',
    recommendedNextAction: 'Verify latest fee circular on the official portal before paying.',
  },
  {
    id: 'missing_document_guidance',
    label: 'Missing or Unclear Document Requirement',
    description: 'Required supporting document or attestation rule is missing or ambiguous.',
    severity: 'medium',
    recommendedNextAction: 'Keep original identity and residence proofs ready for counter check.',
  },
  {
    id: 'accessibility_or_language_barrier',
    label: 'Accessibility or Language Barrier',
    description: 'Screen-reader, keyboard navigation, contrast, or translation issue.',
    severity: 'high',
    recommendedNextAction: 'Flag for accessibility review and plain-language simplification.',
  },
  {
    id: 'counter_or_portal_downtime',
    label: 'Portal or Office Counter Downtime',
    description: 'Official portal or service counter is temporarily unavailable.',
    severity: 'medium',
    recommendedNextAction: 'Check service availability notices or retry during office hours.',
  },
  {
    id: 'positive_verification',
    label: 'Confirmed Accurate Guidance',
    description: 'Steps, documents, and official links matched the real-world experience.',
    severity: 'low',
    recommendedNextAction: 'No action needed; contributes to community confidence signal.',
  },
]);

const CATEGORY_MAP = new Map(FEEDBACK_CATEGORIES.map((c) => [c.id, c]));

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?\d[\d\s-]{8,}\d)/;
const AADHAAR_RE = /\b\d{4}\s?\d{4}\s?\d{4}\b/;

let inMemoryFeedback = [];
let inMemoryAuditLog = [];

const getStorage = () => (typeof localStorage !== 'undefined' ? localStorage : null);

export function hasForbiddenPII(text) {
  if (!text || typeof text !== 'string') return false;
  return EMAIL_RE.test(text) || PHONE_RE.test(text) || AADHAAR_RE.test(text);
}

export function authorizeModerator(actor) {
  if (!actor || !actor.role) {
    return { authorized: false, status: 401, error: 'Authentication required for feedback moderation.' };
  }
  const role = String(actor.role).toLowerCase();
  if (!MODERATION_ROLES.includes(role)) {
    return {
      authorized: false,
      status: 403,
      error: `Role "${actor.role}" is not permitted to moderate structured feedback.`,
    };
  }
  return { authorized: true, role };
}

export function migrateLegacyFeedbackRecord(rec) {
  if (!rec || typeof rec !== 'object') return null;
  const categoryId = CATEGORY_MAP.has(rec.categoryId) ? rec.categoryId : 'missing_document_guidance';
  const category = CATEGORY_MAP.get(categoryId);
  return {
    feedbackId: String(rec.feedbackId || rec.id || `fb-migrated-${Date.now()}`),
    serviceId: String(rec.serviceId || 'general'),
    serviceName: String(rec.serviceName || 'Civic Public Service'),
    categoryId,
    categoryLabel: category.label,
    summary: String(rec.summary || rec.comment || 'Migrated feedback entry'),
    observedUrl: safeHttpUrl(rec.observedUrl || '') || '',
    officialUrl: safeHttpUrl(rec.officialUrl || '') || '',
    lastVerified: rec.lastVerified || null,
    status: VALID_MODERATION_STATUSES.includes(rec.status) ? rec.status : 'pending',
    isOfficialClaim: false,
    provenance: 'user_feedback',
    submittedAt: rec.submittedAt || new Date().toISOString(),
  };
}

function readFeedbackList() {
  const storage = getStorage();
  if (storage) {
    try {
      const parsed = JSON.parse(storage.getItem(STRUCTURED_FEEDBACK_KEY) || '[]');
      if (Array.isArray(parsed)) {
        return parsed.map(migrateLegacyFeedbackRecord).filter(Boolean);
      }
    } catch {
      return [...inMemoryFeedback];
    }
  }
  return [...inMemoryFeedback];
}

function writeFeedbackList(list) {
  inMemoryFeedback = [...list];
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(STRUCTURED_FEEDBACK_KEY, JSON.stringify(inMemoryFeedback));
    } catch {
      // ignore
    }
  }
}

function appendAuditEntry(entry) {
  const storage = getStorage();
  if (storage) {
    try {
      const existing = JSON.parse(storage.getItem(STRUCTURED_FEEDBACK_AUDIT_KEY) || '[]');
      const next = [entry, ...(Array.isArray(existing) ? existing : [])].slice(0, 100);
      storage.setItem(STRUCTURED_FEEDBACK_AUDIT_KEY, JSON.stringify(next));
      return;
    } catch {
      // fallback
    }
  }
  inMemoryAuditLog = [entry, ...inMemoryAuditLog].slice(0, 100);
}

export function getStructuredFeedbackAuditLog({ actor = null } = {}) {
  const auth = authorizeModerator(actor);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }
  const storage = getStorage();
  if (storage) {
    try {
      const parsed = JSON.parse(storage.getItem(STRUCTURED_FEEDBACK_AUDIT_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [...inMemoryAuditLog];
    }
  }
  return [...inMemoryAuditLog];
}

export function submitStructuredFeedback({
  serviceId,
  categoryId,
  summary = '',
  observedUrl = '',
  services = null,
} = {}) {
  const category = CATEGORY_MAP.get(categoryId);
  if (!category) {
    const err = new Error(`Invalid feedback category "${categoryId}".`);
    err.status = 400;
    err.code = 'invalid_category';
    throw err;
  }

  const cleanSummary = typeof summary === 'string' ? summary.trim() : '';
  if (cleanSummary.length < 5 || cleanSummary.length > 300) {
    const err = new Error('Feedback summary must be between 5 and 300 characters.');
    err.status = 400;
    throw err;
  }
  if (hasForbiddenPII(cleanSummary)) {
    const err = new Error('Feedback must not contain personal data (email, phone, or 12-digit ID).');
    err.status = 400;
    err.code = 'pii_rejected';
    throw err;
  }

  const resolvedObservedUrl = observedUrl ? safeHttpUrl(observedUrl) : '';
  if (observedUrl && !resolvedObservedUrl) {
    const err = new Error('observedUrl must be a valid HTTP/HTTPS URL.');
    err.status = 400;
    err.code = 'invalid_url';
    throw err;
  }

  const catalog = Array.isArray(services) ? services : getAllServices();
  const target = serviceId ? catalog.find((s) => s.id === serviceId) : catalog[0] || null;
  if (serviceId && !target) {
    const err = new Error(`Service "${serviceId}" not found.`);
    err.status = 404;
    throw err;
  }

  const nowIso = new Date().toISOString();
  const entry = {
    feedbackId: `fb-${target?.id || 'general'}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    serviceId: target?.id || 'general',
    serviceName: target?.name || target?.title || 'Civic Public Service',
    categoryId: category.id,
    categoryLabel: category.label,
    severity: category.severity,
    recommendedNextAction: category.recommendedNextAction,
    summary: cleanSummary,
    observedUrl: resolvedObservedUrl,
    officialUrl: safeHttpUrl(target?.officialUrl || target?.applyUrl || target?.sourceUrl || '') || '',
    lastVerified: target?.lastVerified || null,
    status: 'pending',
    isOfficialClaim: false,
    provenance: 'user_feedback',
    submittedAt: nowIso,
  };

  const current = readFeedbackList();
  writeFeedbackList([entry, ...current]);
  return entry;
}

export function moderateStructuredFeedback({
  feedbackId,
  status,
  moderatorNote = '',
  actor = null,
} = {}) {
  const auth = authorizeModerator(actor);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }

  if (!VALID_MODERATION_STATUSES.includes(status)) {
    const err = new Error(`Invalid moderation status "${status}".`);
    err.status = 400;
    throw err;
  }

  const cleanNote = typeof moderatorNote === 'string' ? moderatorNote.trim() : '';
  if (hasForbiddenPII(cleanNote)) {
    const err = new Error('Moderator note must not contain personal data.');
    err.status = 400;
    err.code = 'pii_rejected';
    throw err;
  }

  const current = readFeedbackList();
  const idx = current.findIndex((f) => f.feedbackId === feedbackId);
  if (idx < 0) {
    const err = new Error(`Feedback "${feedbackId}" not found.`);
    err.status = 404;
    throw err;
  }

  const nowIso = new Date().toISOString();
  const updated = {
    ...current[idx],
    status,
    moderatorNote: cleanNote,
    moderatedByRole: auth.role,
    moderatedAt: nowIso,
  };
  const next = [...current];
  next[idx] = updated;
  writeFeedbackList(next);

  appendAuditEntry({
    action: 'FEEDBACK_MODERATED',
    feedbackId,
    newStatus: status,
    actorRole: auth.role,
    timestamp: nowIso,
  });

  return updated;
}

export function getStructuredFeedbackSummary({
  serviceId = '',
  categoryId = 'all',
  status = 'all',
} = {}) {
  const all = readFeedbackList();
  const filtered = all.filter((item) => {
    if (serviceId && item.serviceId !== serviceId) return false;
    if (categoryId !== 'all' && item.categoryId !== categoryId) return false;
    if (status !== 'all' && item.status !== status) return false;
    return true;
  });

  const byCategory = {};
  for (const cat of FEEDBACK_CATEGORIES) {
    byCategory[cat.id] = 0;
  }
  for (const item of filtered) {
    byCategory[item.categoryId] = (byCategory[item.categoryId] || 0) + 1;
  }

  return {
    categories: FEEDBACK_CATEGORIES,
    total: filtered.length,
    byCategory,
    entries: filtered,
  };
}

export function clearStructuredFeedbackForTesting() {
  inMemoryFeedback = [];
  inMemoryAuditLog = [];
}

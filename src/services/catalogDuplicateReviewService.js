/**
 * Service Catalog Duplicate-Candidate Review Service (#1580)
 *
 * Extends duplicateServiceDetector.js with:
 * - Role & jurisdiction authorization checks (admin / maintainer)
 * - Zero-PII enforcement on reviewer notes
 * - Explainable canonical-record recommendation preserving official source & verification context
 * - Auditable review decision log (never auto-deletes or auto-merges catalog records)
 */

import {
  findDuplicateCandidates,
  setPairReviewStatus,
  getReviewStates,
  REVIEW_STATUS,
  DEFAULT_SIMILARITY_THRESHOLD,
} from './duplicateServiceDetector.js';
import { getAllServices } from './serviceCatalog.js';
import { safeHttpUrl } from '../utils/safeContent.js';

export const DUPLICATE_REVIEW_AUDIT_KEY = 'civicbridge_duplicate_review_audit_log';
export const ALLOWED_REVIEW_ROLES = Object.freeze(['admin', 'maintainer']);
export const VALID_REVIEW_DECISIONS = Object.freeze([
  REVIEW_STATUS.PENDING,
  REVIEW_STATUS.CONFIRMED_DUPLICATE,
  REVIEW_STATUS.MARKED_DISTINCT,
]);

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?\d[\d\s-]{8,}\d)/;
const AADHAAR_RE = /\b\d{4}\s?\d{4}\s?\d{4}\b/;

let inMemoryAuditLog = [];

const getStorage = () => (typeof localStorage !== 'undefined' ? localStorage : null);

export function hasForbiddenPII(text) {
  if (!text || typeof text !== 'string') return false;
  return EMAIL_RE.test(text) || PHONE_RE.test(text) || AADHAAR_RE.test(text);
}

export function authorizeDuplicateReviewer(actor, requiredJurisdiction = null) {
  if (!actor || !actor.role) {
    return { authorized: false, status: 401, error: 'Authentication required for duplicate review actions.' };
  }
  const role = String(actor.role).toLowerCase();
  if (!ALLOWED_REVIEW_ROLES.includes(role)) {
    return {
      authorized: false,
      status: 403,
      error: `Role "${actor.role}" is not permitted to review or adjudicate catalog duplicates.`,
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

function toSafeString(val, fallback = '') {
  if (typeof val === 'string') return val;
  if (Array.isArray(val)) return val.filter((v) => typeof v === 'string').join(', ') || fallback;
  return fallback;
}

function normalizeServiceForDetection(svc) {
  if (!svc || typeof svc !== 'object') return null;
  const title = toSafeString(svc.title) || toSafeString(svc.name);
  const officialUrl = toSafeString(svc.officialUrl) || toSafeString(svc.applyUrl) || toSafeString(svc.url);
  const jurisdiction = toSafeString(svc.jurisdiction) || toSafeString(svc.state) || 'National';
  return {
    ...svc,
    title,
    department: toSafeString(svc.department),
    description: toSafeString(svc.description),
    officialUrl: safeHttpUrl(officialUrl) || officialUrl,
    jurisdiction,
    state: jurisdiction,
  };
}

function scoreCanonicalCandidate(svc) {
  let score = 0;
  const reasons = [];
  if (safeHttpUrl(svc.officialUrl || svc.applyUrl)) {
    score += 35;
    reasons.push('Valid official HTTP(S) URL');
  }
  if (svc.lastVerified || svc.verifiedAt) {
    score += 25;
    reasons.push(`Verified (${svc.lastVerified || svc.verifiedAt})`);
  }
  if (svc.sourceUrl || svc.source) {
    score += 20;
    reasons.push('Retains official source reference');
  }
  if (svc.description && svc.description.length >= 40) {
    score += 10;
    reasons.push('Complete service description');
  }
  if (svc.department) {
    score += 10;
    reasons.push('Department metadata present');
  }
  return { score, reasons };
}

export function buildCanonicalRecommendation(serviceA, serviceB) {
  const evalA = scoreCanonicalCandidate(serviceA);
  const evalB = scoreCanonicalCandidate(serviceB);
  const recommended = evalA.score >= evalB.score ? serviceA : serviceB;
  const secondary = recommended.id === serviceA.id ? serviceB : serviceA;
  const winnerEval = evalA.score >= evalB.score ? evalA : evalB;

  return {
    recommendedCanonicalId: recommended.id,
    recommendedTitle: recommended.title || recommended.name || recommended.id,
    secondaryId: secondary.id,
    scoreDelta: Math.abs(evalA.score - evalB.score),
    rationale: winnerEval.reasons,
    autoMergeDisabled: true,
  };
}

export function listDuplicateReviewCandidates({
  services = null,
  threshold = DEFAULT_SIMILARITY_THRESHOLD,
  statusFilter = 'ALL',
  jurisdiction = '',
  search = '',
} = {}) {
  const numericThreshold = Number(threshold);
  if (Number.isNaN(numericThreshold) || numericThreshold < 0 || numericThreshold > 1) {
    throw new Error('Threshold must be a number between 0 and 1.');
  }

  const rawServices = Array.isArray(services) ? services : getAllServices();
  const normalized = rawServices.map(normalizeServiceForDetection).filter(Boolean);
  const candidates = findDuplicateCandidates(normalized, {
    threshold: numericThreshold,
    statusFilter,
  });

  const jurFilter = String(jurisdiction || '').trim().toLowerCase();
  const query = String(search || '').trim().toLowerCase();

  return candidates
    .filter((c) => {
      if (jurFilter && jurFilter !== 'all') {
        const jA = String(c.serviceA.jurisdiction || '').toLowerCase();
        const jB = String(c.serviceB.jurisdiction || '').toLowerCase();
        if (jA !== jurFilter && jB !== jurFilter) return false;
      }
      if (query) {
        const haystack = [
          c.serviceA.title,
          c.serviceB.title,
          c.serviceA.department,
          c.serviceB.department,
          c.serviceA.jurisdiction,
          c.serviceB.jurisdiction,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    })
    .map((candidate) => ({
      ...candidate,
      canonicalRecommendation: buildCanonicalRecommendation(candidate.serviceA, candidate.serviceB),
    }));
}

function appendAuditEntry(entry) {
  const storage = getStorage();
  if (storage) {
    try {
      const existing = JSON.parse(storage.getItem(DUPLICATE_REVIEW_AUDIT_KEY) || '[]');
      const next = [entry, ...(Array.isArray(existing) ? existing : [])].slice(0, 100);
      storage.setItem(DUPLICATE_REVIEW_AUDIT_KEY, JSON.stringify(next));
      return;
    } catch {
      // Fallback to in-memory
    }
  }
  inMemoryAuditLog = [entry, ...inMemoryAuditLog].slice(0, 100);
}

export function getDuplicateReviewAuditLog({ actor = null } = {}) {
  const auth = authorizeDuplicateReviewer(actor);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }

  const storage = getStorage();
  if (storage) {
    try {
      const parsed = JSON.parse(storage.getItem(DUPLICATE_REVIEW_AUDIT_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [...inMemoryAuditLog];
    }
  }
  return [...inMemoryAuditLog];
}

export function submitDuplicateReviewDecision({
  pairId,
  decision,
  notes = '',
  jurisdiction = null,
  actor = null,
} = {}) {
  const auth = authorizeDuplicateReviewer(actor, jurisdiction);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }

  if (!pairId || typeof pairId !== 'string' || !pairId.includes('___')) {
    const err = new Error('A valid pairId ("idA___idB") is required.');
    err.status = 400;
    throw err;
  }

  if (!VALID_REVIEW_DECISIONS.includes(decision)) {
    const err = new Error(`Invalid review decision "${decision}".`);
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

  const allStates = getReviewStates();
  const previous = allStates[pairId] || { status: REVIEW_STATUS.PENDING };
  const updated = setPairReviewStatus(pairId, decision, cleanNotes, actor.role);
  if (!updated) {
    const err = new Error('Failed to persist duplicate review decision.');
    err.status = 500;
    throw err;
  }

  const auditEntry = {
    pairId,
    previousStatus: previous.status,
    newStatus: decision,
    reviewerRole: auth.role,
    jurisdiction: jurisdiction || actor.jurisdiction || 'National',
    notes: cleanNotes,
    decidedAt: new Date().toISOString(),
  };
  appendAuditEntry(auditEntry);

  return {
    pairId,
    status: decision,
    notes: cleanNotes,
    auditEntry,
    catalogMutated: false,
  };
}

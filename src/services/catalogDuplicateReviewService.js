/**
 * Service Catalog Duplicate-Candidate Review Service (#1580, #1953)
 *
 * Extends duplicateServiceDetector.js with:
 * - Role & jurisdiction authorization checks (admin / maintainer)
 * - Zero-PII enforcement on reviewer notes
 * - Explainable canonical-record recommendation preserving official source & verification context
 * - Human-confirmed merge (archiving duplicate with redirect reference, never auto-deleting)
 *   and dismissal (retaining both records)
 * - Source attribution, official reference, and correction-feedback consolidation on merge
 * - Auditable review & merge decision log
 */

import {
  findDuplicateCandidates,
  setPairReviewStatus,
  getReviewStates,
  buildMergePreview,
  extractTitleText,
  extractDescriptionText,
  extractJurisdictionText,
  extractOfficialUrls,
  getPairId,
  REVIEW_STATUS,
  DEFAULT_SIMILARITY_THRESHOLD,
} from './duplicateServiceDetector.js';
import { getAllServices, CUSTOM_SERVICES_KEY } from './serviceCatalog.js';
import { roleOf } from './accessControl.js';
import { safeHttpUrl } from '../utils/safeContent.js';

export const DUPLICATE_REVIEW_AUDIT_KEY = 'civicbridge_duplicate_review_audit_log';
export const ERROR_REPORTS_KEY = 'civicbridge_error_reports';
export const ALLOWED_REVIEW_ROLES = Object.freeze(['admin', 'maintainer']);
export const VALID_REVIEW_DECISIONS = Object.freeze([
  REVIEW_STATUS.PENDING,
  REVIEW_STATUS.CONFIRMED_DUPLICATE,
  REVIEW_STATUS.MARKED_DISTINCT,
  REVIEW_STATUS.MERGED,
]);

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?\d[\d\s-]{8,}\d)/;
const AADHAAR_RE = /\b\d{4}\s?\d{4}\s?\d{4}\b/;

let inMemoryAuditLog = [];

const getStorage = () =>
  typeof localStorage !== 'undefined' &&
  typeof localStorage.getItem === 'function' &&
  typeof localStorage.setItem === 'function'
    ? localStorage
    : null;

export function hasForbiddenPII(text) {
  if (!text || typeof text !== 'string') return false;
  return EMAIL_RE.test(text) || PHONE_RE.test(text) || AADHAAR_RE.test(text);
}

/**
 * The reviewer for the browser workspace: the signed-in user, with the role taken from the account
 * and nothing else (#1973). roleOf gives exactly "admin" or "citizen", so only an admin account
 * passes authorizeDuplicateReviewer; a role chosen on the page or sent by the caller never counts.
 */
export function reviewerFromUser(user) {
  if (!user || typeof user !== 'object') return null;
  return {
    id: user.id,
    role: roleOf(user),
    jurisdiction: typeof user.jurisdiction === 'string' && user.jurisdiction ? user.jurisdiction : undefined,
  };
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
  const title = extractTitleText(svc);
  const extractedUrls = extractOfficialUrls(svc);
  const rawUrl = toSafeString(svc.officialUrl) || toSafeString(svc.applyUrl) || toSafeString(svc.url) || extractedUrls[0] || '';
  const jurisdiction = extractJurisdictionText(svc);
  const description = extractDescriptionText(svc);
  return {
    ...svc,
    title,
    department: toSafeString(svc.department),
    description,
    officialUrl: safeHttpUrl(rawUrl) || rawUrl,
    jurisdiction: typeof svc.jurisdiction === 'object' && svc.jurisdiction !== null ? svc.jurisdiction : jurisdiction,
    state: jurisdiction,
  };
}

function scoreCanonicalCandidate(svc) {
  let score = 0;
  const reasons = [];
  const urls = extractOfficialUrls(svc);
  if (urls.some((u) => Boolean(safeHttpUrl(u)))) {
    score += 35;
    reasons.push('Valid official HTTP(S) URL');
  }
  if (svc.lastVerified || svc.verifiedAt) {
    score += 25;
    reasons.push(`Verified (${svc.lastVerified || svc.verifiedAt})`);
  }
  if (svc.sourceUrl || svc.source || svc.attribution || (Array.isArray(svc.officialSources) && svc.officialSources.length > 0)) {
    score += 20;
    reasons.push('Retains official source attribution');
  }
  const desc = extractDescriptionText(svc);
  if (desc && desc.length >= 40) {
    score += 10;
    reasons.push('Complete service description');
  }
  if (svc.department) {
    score += 10;
    reasons.push('Department metadata present');
  }
  if (svc.id && typeof svc.id === 'string' && svc.id.trim()) {
    score += 5;
    reasons.push('Stable record ID present');
  }
  return { score, reasons };
}

export function buildCanonicalRecommendation(serviceA, serviceB) {
  const evalA = scoreCanonicalCandidate(serviceA);
  const evalB = scoreCanonicalCandidate(serviceB);
  const recommended = evalA.score >= evalB.score ? serviceA : serviceB;
  const secondary = recommended === serviceA ? serviceB : serviceA;
  const winnerEval = evalA.score >= evalB.score ? evalA : evalB;

  return {
    recommendedCanonicalId: recommended.id || null,
    recommendedTitle: extractTitleText(recommended) || recommended.id || 'Record 1',
    secondaryId: secondary.id || null,
    scoreDelta: Math.abs(evalA.score - evalB.score),
    rationale: winnerEval.reasons,
    autoMergeDisabled: true,
  };
}

export function countCorrectionFeedbackByService(reports = null) {
  let list = Array.isArray(reports) ? reports : null;
  if (!list) {
    const storage = getStorage();
    if (storage) {
      try {
        const raw = storage.getItem(ERROR_REPORTS_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        list = Array.isArray(parsed) ? parsed : [];
      } catch {
        list = [];
      }
    } else {
      list = [];
    }
  }
  const counts = {};
  for (const r of list) {
    if (!r || !r.serviceId) continue;
    counts[r.serviceId] = (counts[r.serviceId] || 0) + 1;
  }
  return counts;
}

export function listDuplicateReviewCandidates({
  services = null,
  reports = null,
  threshold = DEFAULT_SIMILARITY_THRESHOLD,
  statusFilter = 'ALL',
  jurisdiction = '',
  search = '',
  includeArchived = false,
} = {}) {
  const numericThreshold = Number(threshold);
  if (Number.isNaN(numericThreshold) || numericThreshold < 0 || numericThreshold > 1) {
    throw new Error('Threshold must be a number between 0 and 1.');
  }

  const rawServices = Array.isArray(services) ? services : getAllServices({ includeArchived });
  const normalized = rawServices.map(normalizeServiceForDetection).filter(Boolean);
  const candidates = findDuplicateCandidates(normalized, {
    threshold: numericThreshold,
    statusFilter,
    includeArchived,
  });

  const feedbackCounts = countCorrectionFeedbackByService(reports);
  const jurFilter = String(jurisdiction || '').trim().toLowerCase();
  const query = String(search || '').trim().toLowerCase();

  return candidates
    .filter((c) => {
      if (jurFilter && jurFilter !== 'all') {
        const jA = extractJurisdictionText(c.serviceA).toLowerCase();
        const jB = extractJurisdictionText(c.serviceB).toLowerCase();
        if (jA !== jurFilter && jB !== jurFilter) return false;
      }
      if (query) {
        const haystack = [
          c.serviceA.id,
          c.serviceB.id,
          c.serviceA.serviceCode,
          c.serviceB.serviceCode,
          c.serviceA.title,
          c.serviceB.title,
          c.serviceA.department,
          c.serviceB.department,
          extractJurisdictionText(c.serviceA),
          extractJurisdictionText(c.serviceB),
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
      feedbackCounts: {
        serviceA: candidate.serviceA?.id ? feedbackCounts[candidate.serviceA.id] || 0 : 0,
        serviceB: candidate.serviceB?.id ? feedbackCounts[candidate.serviceB.id] || 0 : 0,
      },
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
  confirmed = true,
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

  if (decision === REVIEW_STATUS.MERGED) {
    const err = new Error('Use mergeDuplicateRecords with explicit human confirmation (confirmed: true) to merge records.');
    err.status = 400;
    err.code = 'human_confirmation_required';
    throw err;
  }

  if (confirmed !== true) {
    const err = new Error('Explicit human decision confirmation is required before recording a review decision.');
    err.status = 400;
    err.code = 'human_confirmation_required';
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
    action: decision === REVIEW_STATUS.MARKED_DISTINCT ? 'DUPLICATE_DISMISSED' : 'REVIEW_DECISION',
    pairId,
    previousStatus: previous.status,
    newStatus: decision,
    reviewerRole: auth.role,
    jurisdiction: jurisdiction || actor.jurisdiction || 'National',
    notes: cleanNotes,
    catalogMutated: false,
    deletedCount: 0,
    decidedAt: new Date().toISOString(),
  };
  appendAuditEntry(auditEntry);

  return {
    pairId,
    status: decision,
    notes: cleanNotes,
    auditEntry,
    catalogMutated: false,
    deletedCount: 0,
  };
}

/**
 * Preview a human-reviewed merge without mutating any records
 */
export function previewDuplicateMerge({ primaryId, secondaryId, services = null, reports = null } = {}) {
  const catalog = Array.isArray(services) ? services : getAllServices({ includeArchived: true });
  const primary = catalog.find((s) => s && s.id === primaryId);
  const secondary = catalog.find((s) => s && s.id === secondaryId);
  if (!primary || !secondary) {
    const err = new Error('Both primary and secondary records must exist in the directory to preview a merge.');
    err.status = 404;
    err.code = 'record_not_found';
    throw err;
  }
  if (primary === secondary || primaryId === secondaryId) {
    const err = new Error('Primary and secondary records must be distinct entries.');
    err.status = 400;
    throw err;
  }

  const preview = buildMergePreview(primary, secondary);
  const feedbackCounts = countCorrectionFeedbackByService(reports);
  return {
    ...preview,
    relinkableFeedbackCount: feedbackCounts[secondaryId] || 0,
  };
}

/**
 * Execute a human-confirmed merge of two duplicate directory records.
 * - Requires authenticated admin/maintainer actor and `confirmed === true`.
 * - NEVER deletes records: marks secondary archived with `mergedIntoId: primaryId`.
 * - Preserves all officialSources, sourceAttributions, aliases, and mergedFromIds.
 * - Consolidates split correction feedback / error reports onto primaryId while
 *   preserving `originalServiceId` on each re-linked report.
 */
export function mergeDuplicateRecords({
  pairId = '',
  primaryId,
  secondaryId,
  services = null,
  reports = null,
  notes = '',
  jurisdiction = null,
  actor = null,
  confirmed = false,
  persistToCatalog = true,
} = {}) {
  const auth = authorizeDuplicateReviewer(actor, jurisdiction);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }

  if (confirmed !== true) {
    const err = new Error('Explicit human decision (confirmed: true) is required before merging duplicate records.');
    err.status = 400;
    err.code = 'human_confirmation_required';
    throw err;
  }

  if (!primaryId || !secondaryId || primaryId === secondaryId) {
    const err = new Error('Distinct primaryId and secondaryId are required for merge.');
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

  const catalog = Array.isArray(services) ? services : getAllServices({ includeArchived: true });
  const primary = catalog.find((s) => s && s.id === primaryId);
  const secondary = catalog.find((s) => s && s.id === secondaryId);
  if (!primary || !secondary) {
    const err = new Error('Cannot merge: primary or secondary service record was not found.');
    err.status = 404;
    err.code = 'record_not_found';
    throw err;
  }

  const mergePlan = buildMergePreview(primary, secondary);
  const effectivePairId = pairId && pairId.includes('___') ? pairId : getPairId(primaryId, secondaryId);

  // Consolidate split correction feedback onto the primary record while keeping originalServiceId
  const storage = getStorage();
  let sourceReports = Array.isArray(reports) ? reports : null;
  if (!sourceReports && storage) {
    try {
      const rawReports = storage.getItem(ERROR_REPORTS_KEY);
      sourceReports = rawReports ? JSON.parse(rawReports) : [];
    } catch {
      sourceReports = [];
    }
  }
  const relinkedReports = [];
  const updatedReports = Array.isArray(sourceReports)
    ? sourceReports.map((rep) => {
        if (rep && rep.serviceId === secondaryId) {
          const relinked = {
            ...rep,
            serviceId: primaryId,
            serviceName: mergePlan.mergedRecord.name || mergePlan.mergedRecord.title || rep.serviceName,
            originalServiceId: rep.originalServiceId || secondaryId,
            consolidatedFromDuplicateAt: mergePlan.mergedRecord.mergedAt,
          };
          relinkedReports.push(relinked);
          return relinked;
        }
        return rep;
      })
    : [];

  if (persistToCatalog && storage) {
    try {
      const rawCustom = storage.getItem(CUSTOM_SERVICES_KEY);
      const custom = rawCustom ? JSON.parse(rawCustom) : [];
      const nextCustom = Array.isArray(custom) ? [...custom] : [];

      const upsertCustom = (record) => {
        const idx = nextCustom.findIndex((item) => item && item.id === record.id);
        if (idx >= 0) nextCustom[idx] = record;
        else nextCustom.unshift(record);
      };

      upsertCustom(mergePlan.mergedRecord);
      upsertCustom(mergePlan.secondaryArchivedRecord);
      storage.setItem(CUSTOM_SERVICES_KEY, JSON.stringify(nextCustom));

      if (relinkedReports.length > 0 && Array.isArray(sourceReports)) {
        storage.setItem(ERROR_REPORTS_KEY, JSON.stringify(updatedReports));
      }
    } catch {
      // Non-fatal in read-only or restricted environments; caller still gets mergePlan
    }
  }

  const allStates = getReviewStates();
  const previous = allStates[effectivePairId] || { status: REVIEW_STATUS.PENDING };
  setPairReviewStatus(effectivePairId, REVIEW_STATUS.MERGED, cleanNotes, actor.role, {
    mergedIntoId: primaryId,
    secondaryId,
  });

  const auditEntry = {
    action: 'DUPLICATE_MERGED',
    pairId: effectivePairId,
    primaryId,
    secondaryId,
    previousStatus: previous.status,
    newStatus: REVIEW_STATUS.MERGED,
    reviewerRole: auth.role,
    jurisdiction: jurisdiction || actor.jurisdiction || extractJurisdictionText(primary),
    notes: cleanNotes,
    preservedSourceCount: mergePlan.preservedSources.length,
    preservedSources: mergePlan.preservedSources.map((s) => s.url),
    mergedFromIds: mergePlan.mergedFromIds,
    relinkedReportCount: relinkedReports.length,
    deletedCount: 0,
    decidedAt: mergePlan.mergedRecord.mergedAt,
  };
  appendAuditEntry(auditEntry);

  return {
    ok: true,
    pairId: effectivePairId,
    status: REVIEW_STATUS.MERGED,
    primaryId,
    secondaryId,
    mergedRecord: mergePlan.mergedRecord,
    secondaryArchivedRecord: mergePlan.secondaryArchivedRecord,
    preservedSources: mergePlan.preservedSources,
    preservedAttributions: mergePlan.preservedAttributions,
    mergedFromIds: mergePlan.mergedFromIds,
    aliases: mergePlan.aliases,
    relinkedReports,
    relinkedReportCount: relinkedReports.length,
    updatedReports,
    catalogMutated: true,
    deletedCount: 0,
    auditEntry,
  };
}

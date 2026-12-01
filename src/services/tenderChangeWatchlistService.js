/**
 * Public Procurement Conflict & Tender Change Watchlist (#1413)
 *
 * Extends src/data/tenders.js (VERIFIED_GOVERNMENT_TENDERS) to track original
 * and revised tender notices, diff changed clauses/closing dates factually,
 * cite official corrigendum source documents, notify opaque-handle subscribers,
 * and avoid unsupported allegations or automated bidder scoring.
 */

import { VERIFIED_GOVERNMENT_TENDERS } from '../data/tenders.js';
import { safeHttpUrl } from '../utils/safeContent.js';

export const TENDER_WATCHLIST_KEY = 'civicbridge_tender_watchlist_v1';
export const TENDER_WATCHLIST_AUDIT_KEY = 'civicbridge_tender_watchlist_audit_v1';
export const ALLOWED_TENDER_ADMINS = Object.freeze(['admin', 'maintainer']);

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?\d[\d\s-]{8,}\d)/;
const AADHAAR_RE = /\b\d{4}\s?\d{4}\s?\d{4}\b/;
const SENSITIVE_RE = /\b(?:otp|password|pin|biometric)\s*[:=]\s*\S+/i;

let inMemoryVersions = new Map();
let inMemorySubscriptions = [];
let inMemoryAlerts = [];
let inMemoryObservations = [];
let inMemoryAuditLog = [];

const getStorage = () => (typeof localStorage !== 'undefined' ? localStorage : null);

export function hasForbiddenPII(text) {
  if (!text || typeof text !== 'string') return false;
  return EMAIL_RE.test(text) || PHONE_RE.test(text) || AADHAAR_RE.test(text) || SENSITIVE_RE.test(text);
}

export function authorizeTenderAdmin(actor, requiredJurisdiction = null) {
  if (!actor || !actor.role) {
    return { authorized: false, status: 401, error: 'Authentication required for corrigendum updates.' };
  }
  const role = String(actor.role).toLowerCase();
  if (!ALLOWED_TENDER_ADMINS.includes(role)) {
    return {
      authorized: false,
      status: 403,
      error: `Role "${actor.role}" is not permitted to publish official tender corrigenda.`,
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

function appendAuditEntry(entry) {
  const storage = getStorage();
  if (storage) {
    try {
      const existing = JSON.parse(storage.getItem(TENDER_WATCHLIST_AUDIT_KEY) || '[]');
      const next = [entry, ...(Array.isArray(existing) ? existing : [])].slice(0, 100);
      storage.setItem(TENDER_WATCHLIST_AUDIT_KEY, JSON.stringify(next));
      return;
    } catch {
      // fallback
    }
  }
  inMemoryAuditLog = [entry, ...inMemoryAuditLog].slice(0, 100);
}

export function getTenderWatchlistAuditLog({ actor = null } = {}) {
  const auth = authorizeTenderAdmin(actor);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }
  const storage = getStorage();
  if (storage) {
    try {
      const parsed = JSON.parse(storage.getItem(TENDER_WATCHLIST_AUDIT_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [...inMemoryAuditLog];
    }
  }
  return [...inMemoryAuditLog];
}

function getTenderJurisdictionLabel(tender) {
  const jur = tender?.jurisdiction;
  if (!jur || typeof jur !== 'object') return 'Unknown / Unverified';
  if (Array.isArray(jur.states) && jur.states.length > 0) return jur.states[0];
  return jur.level === 'national' ? 'National' : jur.level || 'Unknown / Unverified';
}

function getInitialVersions(tender) {
  const custom = inMemoryVersions.get(tender.id);
  if (custom) return custom;
  const sourceUrl = safeHttpUrl(tender.sourceUrl || '') || '';
  return [
    {
      version: 1,
      closingDate: tender.closingSchedule?.closingDate || 'Unverified',
      estimatedValueText: tender.financials?.estimatedValue?.statedText || 'Not disclosed',
      clauseSummary: 'Original published tender notice.',
      sourceUrl,
      effectiveDate: tender.publishedDate || 'Unverified',
      lastVerified: tender.lastVerifiedDate || tender.publishedDate || 'Unverified',
      diffs: [],
      factualDiffOnly: true,
      isOfficialRecord: true,
    },
  ];
}

export function listTenderWatchlist({
  search = '',
  jurisdiction = 'all',
  tenders = null,
} = {}) {
  const sourceList = Array.isArray(tenders) ? tenders : VERIFIED_GOVERNMENT_TENDERS;
  const q = String(search || '').trim().toLowerCase();
  const jurFilter = String(jurisdiction || 'all').trim().toLowerCase();

  return sourceList
    .map((tender) => {
      const jurLabel = getTenderJurisdictionLabel(tender);
      const versions = getInitialVersions(tender);
      const latest = versions[versions.length - 1];
      const observations = inMemoryObservations.filter((o) => o.tenderId === tender.id);

      return {
        tenderId: tender.id,
        tenderRefNumber: tender.tenderRefNumber || tender.id,
        title: tender.title,
        authority: tender.authority || 'Public Authority',
        jurisdiction: jurLabel,
        versionCount: versions.length,
        versions,
        latestVersion: latest,
        observations,
        factualDiffOnly: true,
        automatedBidderScoringDisabled: true,
      };
    })
    .filter((item) => {
      if (jurFilter !== 'all' && item.jurisdiction.toLowerCase() !== jurFilter) return false;
      if (q) {
        const hay = `${item.tenderId} ${item.tenderRefNumber} ${item.title} ${item.authority} ${item.jurisdiction}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
}

export function subscribeToTenderWatchlist({ tenderId, subscriberHandle } = {}) {
  if (!tenderId || typeof tenderId !== 'string') {
    const err = new Error('A valid tenderId is required.');
    err.status = 400;
    throw err;
  }
  const cleanHandle = typeof subscriberHandle === 'string' ? subscriberHandle.trim() : '';
  if (cleanHandle.length < 3) {
    const err = new Error('An opaque subscriberHandle (min 3 characters) is required.');
    err.status = 400;
    throw err;
  }
  if (hasForbiddenPII(cleanHandle)) {
    const err = new Error('subscriberHandle must be an opaque handle and not contain email, phone, or Aadhaar.');
    err.status = 400;
    err.code = 'pii_rejected';
    throw err;
  }

  const sub = {
    tenderId: tenderId.trim(),
    subscriberHandle: cleanHandle,
    subscribedAt: new Date().toISOString(),
  };
  if (!inMemorySubscriptions.some((s) => s.tenderId === sub.tenderId && s.subscriberHandle === sub.subscriberHandle)) {
    inMemorySubscriptions = [sub, ...inMemorySubscriptions];
  }
  return sub;
}

export function recordTenderCorrigendum({
  tenderId,
  revisedClosingDate = '',
  revisedEstimatedValueText = '',
  clauseChangeSummary = '',
  corrigendumSourceUrl = '',
  effectiveDate = '',
  actor = null,
  tenders = null,
} = {}) {
  const sourceList = Array.isArray(tenders) ? tenders : VERIFIED_GOVERNMENT_TENDERS;
  const tender = sourceList.find((t) => t.id === tenderId);
  if (!tender) {
    const err = new Error(`Tender "${tenderId}" not found.`);
    err.status = 404;
    throw err;
  }

  const jurLabel = getTenderJurisdictionLabel(tender);
  const auth = authorizeTenderAdmin(actor, jurLabel);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }

  const cleanSummary = typeof clauseChangeSummary === 'string' ? clauseChangeSummary.trim() : '';
  if (cleanSummary.length < 5) {
    const err = new Error('A factual clauseChangeSummary (at least 5 characters) is required.');
    err.status = 400;
    throw err;
  }
  if (hasForbiddenPII(cleanSummary) || hasForbiddenPII(revisedEstimatedValueText)) {
    const err = new Error('Corrigendum details must not contain personal data (PII).');
    err.status = 400;
    err.code = 'pii_rejected';
    throw err;
  }

  const safeUrl = safeHttpUrl(corrigendumSourceUrl);
  if (!safeUrl) {
    const err = new Error('A valid official HTTP/HTTPS corrigendumSourceUrl is required.');
    err.status = 400;
    err.code = 'invalid_source_url';
    throw err;
  }

  const versions = getInitialVersions(tender);
  const prev = versions[versions.length - 1];
  const nextClosing = revisedClosingDate || prev.closingDate;
  const nextVal = revisedEstimatedValueText || prev.estimatedValueText;

  const diffs = [];
  if (nextClosing !== prev.closingDate) {
    diffs.push({ field: 'closingDate', before: prev.closingDate, after: nextClosing });
  }
  if (nextVal !== prev.estimatedValueText) {
    diffs.push({ field: 'estimatedValue', before: prev.estimatedValueText, after: nextVal });
  }
  diffs.push({ field: 'clauseSummary', before: prev.clauseSummary, after: cleanSummary });

  const nowIso = new Date().toISOString();
  const nextVersion = {
    version: prev.version + 1,
    closingDate: nextClosing,
    estimatedValueText: nextVal,
    clauseSummary: cleanSummary,
    sourceUrl: safeUrl,
    effectiveDate: effectiveDate || nowIso.split('T')[0],
    lastVerified: nowIso.split('T')[0],
    diffs,
    factualDiffOnly: true,
    isOfficialRecord: true,
  };

  inMemoryVersions.set(tender.id, [...versions, nextVersion]);

  const subs = inMemorySubscriptions.filter((s) => s.tenderId === tender.id);
  const createdAlerts = subs.map((s) => ({
    alertId: `alert-${tender.id}-v${nextVersion.version}-${s.subscriberHandle}`,
    tenderId: tender.id,
    subscriberHandle: s.subscriberHandle,
    version: nextVersion.version,
    message: `Corrigendum v${nextVersion.version} published for ${tender.tenderRefNumber || tender.id}: ${cleanSummary}`,
    sourceUrl: safeUrl,
    createdAt: nowIso,
  }));
  inMemoryAlerts = [...createdAlerts, ...inMemoryAlerts];

  appendAuditEntry({
    action: 'TENDER_CORRIGENDUM_RECORDED',
    tenderId: tender.id,
    version: nextVersion.version,
    actorRole: auth.role,
    jurisdiction: jurLabel,
    timestamp: nowIso,
  });

  return {
    tenderId: tender.id,
    version: nextVersion,
    notifiedSubscribers: createdAlerts.length,
  };
}

export function reportTenderChangeObservation({
  tenderId,
  observation = '',
  sourceUrl = '',
  tenders = null,
} = {}) {
  const sourceList = Array.isArray(tenders) ? tenders : VERIFIED_GOVERNMENT_TENDERS;
  if (!sourceList.some((t) => t.id === tenderId)) {
    const err = new Error(`Tender "${tenderId}" not found.`);
    err.status = 404;
    throw err;
  }
  const cleanObs = typeof observation === 'string' ? observation.trim() : '';
  if (cleanObs.length < 5) {
    const err = new Error('Observation must be at least 5 characters.');
    err.status = 400;
    throw err;
  }
  if (hasForbiddenPII(cleanObs)) {
    const err = new Error('Observation must not contain personal data (PII).');
    err.status = 400;
    err.code = 'pii_rejected';
    throw err;
  }
  const safeUrl = sourceUrl ? safeHttpUrl(sourceUrl) : '';
  if (sourceUrl && !safeUrl) {
    const err = new Error('sourceUrl must be a valid HTTP/HTTPS URL.');
    err.status = 400;
    throw err;
  }

  const entry = {
    observationId: `obs-${tenderId}-${Date.now()}`,
    tenderId,
    observation: cleanObs,
    sourceUrl: safeUrl,
    isOfficialClaim: false,
    provenance: 'observer_submission',
    submittedAt: new Date().toISOString(),
  };
  inMemoryObservations = [entry, ...inMemoryObservations];
  return entry;
}

export function listWatchlistAlerts({ subscriberHandle = '' } = {}) {
  if (!subscriberHandle) return inMemoryAlerts;
  return inMemoryAlerts.filter((a) => a.subscriberHandle === subscriberHandle);
}

export function clearTenderWatchlistForTesting() {
  inMemoryVersions = new Map();
  inMemorySubscriptions = [];
  inMemoryAlerts = [];
  inMemoryObservations = [];
  inMemoryAuditLog = [];
}

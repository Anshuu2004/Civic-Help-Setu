/**
 * Submission Receipts with Reference & Next Steps (#1572)
 *
 * Extends submissionReceiptService.js and serviceCatalog.js to issue
 * tamper-evident submission receipts with deterministic reference numbers,
 * official source context, ordered next steps, zero-PII enforcement,
 * role-gated re-issuance, and an auditable receipt log.
 */

import { generateReceiptSha256Digest } from './submissionReceiptService.js';
import { getAllServices } from './serviceCatalog.js';
import { safeHttpUrl } from '../utils/safeContent.js';

export const RECEIPTS_STORE_KEY = 'civicbridge_submission_receipts_v1';
export const RECEIPTS_AUDIT_KEY = 'civicbridge_submission_receipts_audit_v1';
export const OFFICIAL_RECEIPT_ROLES = Object.freeze(['admin', 'maintainer', 'officer']);

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?\d[\d\s-]{8,}\d)/;
const AADHAAR_RE = /\b\d{4}\s?\d{4}\s?\d{4}\b/;

let inMemoryReceipts = [];
let inMemoryAuditLog = [];

const getStorage = () => (typeof localStorage !== 'undefined' ? localStorage : null);

export function hasForbiddenPII(text) {
  if (!text || typeof text !== 'string') return false;
  return EMAIL_RE.test(text) || PHONE_RE.test(text) || AADHAAR_RE.test(text);
}

export function authorizeReceiptAdmin(actor, requiredJurisdiction = null) {
  if (!actor || !actor.role) {
    return { authorized: false, status: 401, error: 'Authentication required for official receipt actions.' };
  }
  const role = String(actor.role).toLowerCase();
  if (!OFFICIAL_RECEIPT_ROLES.includes(role)) {
    return {
      authorized: false,
      status: 403,
      error: `Role "${actor.role}" is not permitted to void or reissue official receipts.`,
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

function readReceipts() {
  const storage = getStorage();
  if (storage) {
    try {
      const parsed = JSON.parse(storage.getItem(RECEIPTS_STORE_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [...inMemoryReceipts];
    }
  }
  return [...inMemoryReceipts];
}

function writeReceipts(list) {
  inMemoryReceipts = [...list];
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(RECEIPTS_STORE_KEY, JSON.stringify(inMemoryReceipts));
    } catch {
      // ignore
    }
  }
}

function appendAuditEntry(entry) {
  const storage = getStorage();
  if (storage) {
    try {
      const existing = JSON.parse(storage.getItem(RECEIPTS_AUDIT_KEY) || '[]');
      const next = [entry, ...(Array.isArray(existing) ? existing : [])].slice(0, 100);
      storage.setItem(RECEIPTS_AUDIT_KEY, JSON.stringify(next));
      return;
    } catch {
      // fallback
    }
  }
  inMemoryAuditLog = [entry, ...inMemoryAuditLog].slice(0, 100);
}

export function getSubmissionReceiptAuditLog({ actor = null } = {}) {
  const auth = authorizeReceiptAdmin(actor);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }
  const storage = getStorage();
  if (storage) {
    try {
      const parsed = JSON.parse(storage.getItem(RECEIPTS_AUDIT_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [...inMemoryAuditLog];
    }
  }
  return [...inMemoryAuditLog];
}

function buildDefaultNextSteps(service) {
  const officialUrl = safeHttpUrl(service?.officialUrl || service?.applyUrl || service?.sourceUrl);
  const steps = [
    {
      step: 1,
      title: 'Retain your submission reference number',
      detail: 'Keep the reference number below for status tracking and counter inquiries.',
      isOfficialGuidance: true,
    },
    {
      step: 2,
      title: 'Monitor official acknowledgement & verification',
      detail: service?.timeline
        ? `Expected processing window: ${service.timeline}.`
        : 'Check the official authority portal for acknowledgement and document review updates.',
      isOfficialGuidance: true,
    },
    {
      step: 3,
      title: 'Prepare original supporting documents if requested',
      detail: Array.isArray(service?.documents) && service.documents.length > 0
        ? `Keep ready: ${service.documents.slice(0, 4).join(', ')}.`
        : 'Keep original identity and supporting records ready for counter verification.',
      isOfficialGuidance: true,
    },
  ];

  if (officialUrl) {
    steps.push({
      step: 4,
      title: 'Verify updates on the official portal',
      detail: `Official portal: ${officialUrl}`,
      isOfficialGuidance: true,
    });
  }

  return steps;
}

export function issueSubmissionReceipt({
  applicationId,
  serviceId = '',
  citizenNote = '',
  customNextSteps = null,
  services = null,
} = {}) {
  if (!applicationId || typeof applicationId !== 'string' || !applicationId.trim()) {
    const err = new Error('A valid opaque applicationId is required.');
    err.status = 400;
    throw err;
  }
  const cleanAppId = applicationId.trim();
  if (hasForbiddenPII(cleanAppId)) {
    const err = new Error('applicationId must be an opaque reference and not contain PII.');
    err.status = 400;
    err.code = 'pii_rejected';
    throw err;
  }

  const cleanNote = typeof citizenNote === 'string' ? citizenNote.trim() : '';
  if (hasForbiddenPII(cleanNote)) {
    const err = new Error('Citizen note must not contain personal data (email, phone, or 12-digit ID).');
    err.status = 400;
    err.code = 'pii_rejected';
    throw err;
  }

  const catalog = Array.isArray(services) ? services : getAllServices();
  const matchedService = serviceId ? catalog.find((s) => s.id === serviceId) : catalog[0] || null;
  const serviceName = matchedService?.name || matchedService?.title || 'Civic Public Service';
  const officialUrl = safeHttpUrl(
    matchedService?.officialUrl || matchedService?.applyUrl || matchedService?.sourceUrl || ''
  );
  const jurisdiction = typeof matchedService?.jurisdiction === 'string'
    ? matchedService.jurisdiction
    : typeof matchedService?.state === 'string'
      ? matchedService.state
      : 'National';

  const nowIso = new Date().toISOString();
  const receiptNumber = `REC-${cleanAppId.toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;
  const nextSteps = Array.isArray(customNextSteps) && customNextSteps.length > 0
    ? customNextSteps
    : buildDefaultNextSteps(matchedService);

  const sha256Digest = generateReceiptSha256Digest({
    receiptNumber,
    applicationId: cleanAppId,
    serviceName,
    submissionDate: nowIso.split('T')[0],
    stages: nextSteps.map((s) => ({ step: s.step, title: s.title, status: 'PENDING' })),
  });

  const receipt = {
    receiptNumber,
    applicationId: cleanAppId,
    serviceId: matchedService?.id || serviceId || 'general',
    serviceName,
    jurisdiction,
    officialUrl: officialUrl || '',
    lastVerified: matchedService?.lastVerified || null,
    issuedAt: nowIso,
    status: 'active',
    sha256Digest,
    nextSteps,
    citizenNote: cleanNote || null,
    citizenNoteIsOfficial: false,
    reissuedFromReceiptNumber: null,
  };

  const current = readReceipts();
  writeReceipts([receipt, ...current]);

  appendAuditEntry({
    action: 'RECEIPT_ISSUED',
    receiptNumber,
    applicationId: cleanAppId,
    jurisdiction,
    actorRole: 'system',
    timestamp: nowIso,
  });

  return receipt;
}

export function reissueSubmissionReceipt({
  receiptNumber,
  reason = '',
  actor = null,
  services = null,
} = {}) {
  const current = readReceipts();
  const idx = current.findIndex((r) => r.receiptNumber === receiptNumber);
  if (idx < 0) {
    const err = new Error(`Receipt "${receiptNumber}" not found.`);
    err.status = 404;
    throw err;
  }

  const original = current[idx];
  const auth = authorizeReceiptAdmin(actor, original.jurisdiction);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }

  const cleanReason = typeof reason === 'string' ? reason.trim() : '';
  if (cleanReason.length < 4) {
    const err = new Error('A reissue reason (at least 4 characters) is required.');
    err.status = 400;
    throw err;
  }
  if (hasForbiddenPII(cleanReason)) {
    const err = new Error('Reissue reason must not contain personal data.');
    err.status = 400;
    err.code = 'pii_rejected';
    throw err;
  }

  const nowIso = new Date().toISOString();
  const voidedOriginal = {
    ...original,
    status: 'voided',
    voidReason: cleanReason,
    voidedAt: nowIso,
  };

  const updatedList = [...current];
  updatedList[idx] = voidedOriginal;
  writeReceipts(updatedList);

  const reissued = issueSubmissionReceipt({
    applicationId: original.applicationId,
    serviceId: original.serviceId,
    citizenNote: original.citizenNote || '',
    services,
  });

  const finalReceipt = { ...reissued, reissuedFromReceiptNumber: original.receiptNumber };
  const afterIssue = readReceipts().map((r) =>
    r.receiptNumber === reissued.receiptNumber ? finalReceipt : r
  );
  writeReceipts(afterIssue);

  appendAuditEntry({
    action: 'RECEIPT_REISSUED',
    receiptNumber: finalReceipt.receiptNumber,
    replacesReceiptNumber: original.receiptNumber,
    reason: cleanReason,
    actorRole: auth.role,
    jurisdiction: original.jurisdiction,
    timestamp: nowIso,
  });

  return { voidedOriginal, reissued: finalReceipt };
}

export function listSubmissionReceipts({ applicationId = '' } = {}) {
  const all = readReceipts();
  const appId = String(applicationId || '').trim();
  if (!appId) return all;
  return all.filter((r) => r.applicationId === appId);
}

export function clearSubmissionReceiptsForTesting() {
  inMemoryReceipts = [];
  inMemoryAuditLog = [];
}

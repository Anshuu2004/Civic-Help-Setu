/**
 * Public Service Fee & Receipt Verification Directory (#1416)
 *
 * Extends src/data/serviceFeeBreakdowns.js and serviceCatalog.js to provide
 * a service- and jurisdiction-specific directory of statutory fees, optional
 * assistance charges, accepted payment modes, receipt expectations, unofficial
 * payment warnings, and a moderated, zero-PII discrepancy reporting workflow.
 */

import { SERVICE_FEE_BREAKDOWNS } from '../data/serviceFeeBreakdowns.js';
import { getAllServices } from './serviceCatalog.js';
import { safeHttpUrl } from '../utils/safeContent.js';

export const FEE_DIRECTORY_REPORTS_KEY = 'civicbridge_fee_directory_reports_v1';
export const FEE_DIRECTORY_AUDIT_KEY = 'civicbridge_fee_directory_audit_v1';
export const ALLOWED_FEE_MODERATORS = Object.freeze(['admin', 'maintainer', 'moderator']);
export const DISCREPANCY_TYPES = Object.freeze([
  'overcharge_above_statutory',
  'unofficial_payment_requested',
  'missing_itemized_receipt',
  'outdated_fee_schedule',
]);
export const VALID_REPORT_STATUSES = Object.freeze(['pending', 'verified_issue', 'resolved', 'dismissed']);

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?\d[\d\s-]{8,}\d)/;
const AADHAAR_RE = /\b\d{4}\s?\d{4}\s?\d{4}\b/;
const SENSITIVE_RE = /\b(?:otp|password|pin|biometric)\s*[:=]\s*\S+/i;

let inMemoryReports = [];
let inMemoryAuditLog = [];

const getStorage = () => (typeof localStorage !== 'undefined' ? localStorage : null);

export function hasForbiddenPII(text) {
  if (!text || typeof text !== 'string') return false;
  return EMAIL_RE.test(text) || PHONE_RE.test(text) || AADHAAR_RE.test(text) || SENSITIVE_RE.test(text);
}

export function authorizeFeeModerator(actor, requiredJurisdiction = null) {
  if (!actor || !actor.role) {
    return { authorized: false, status: 401, error: 'Authentication required for fee report moderation.' };
  }
  const role = String(actor.role).toLowerCase();
  if (!ALLOWED_FEE_MODERATORS.includes(role)) {
    return {
      authorized: false,
      status: 403,
      error: `Role "${actor.role}" is not permitted to moderate fee discrepancy reports.`,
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
      error: `Jurisdiction mismatch: moderator is scoped to "${actor.jurisdiction}", not "${requiredJurisdiction}".`,
    };
  }
  return { authorized: true, role };
}

export function evaluateUnofficialPaymentRisk({ paymentChannel = '', note = '' } = {}) {
  const combined = `${paymentChannel} ${note}`.toLowerCase();
  const warnings = [];
  if (/\b(?:personal\s+upi|cash\s+without\s+receipt|agent\s+wallet|whatsapp\s+pay)\b/.test(combined)) {
    warnings.push('Unofficial payment channel detected: always pay only on official .gov.in / .nic.in portals or authorized counters with an itemized receipt.');
  }
  if (/\b(?:no\s+receipt|cash\s+only)\b/.test(combined)) {
    warnings.push('Missing receipt warning: statutory and authorized service-centre payments must issue a stamped or digital receipt.');
  }
  return {
    highRisk: warnings.length > 0,
    warnings,
  };
}

function normalizeFeeEntry(breakdown, catalogSvc) {
  const jurObj = breakdown?.jurisdiction;
  const jurisdiction = typeof jurObj === 'object' && jurObj
    ? jurObj.state || jurObj.level || 'National'
    : typeof catalogSvc?.jurisdiction === 'string'
      ? catalogSvc.jurisdiction
      : typeof catalogSvc?.state === 'string'
        ? catalogSvc.state
        : 'Unknown / Unverified';

  const officialUrl = safeHttpUrl(
    breakdown?.sourceUrl || catalogSvc?.officialUrl || catalogSvc?.applyUrl || catalogSvc?.sourceUrl || ''
  ) || '';

  const statutoryFee = breakdown?.statutoryFee ?? (breakdown?.isFreeService ? 'INR 0 (Free)' : catalogSvc?.fees || 'Unverified / Check official portal');
  const optionalAssistanceCap = breakdown?.authorizedCentreCap ?? breakdown?.optionalServiceCharge ?? 'Optional / Not applicable';
  const paymentModes = Array.isArray(breakdown?.acceptedPaymentModes) && breakdown.acceptedPaymentModes.length > 0
    ? breakdown.acceptedPaymentModes
    : ['Official Portal / Authorized Counter'];

  return {
    serviceId: breakdown?.serviceId || catalogSvc?.id,
    serviceName: breakdown?.serviceName || catalogSvc?.name || catalogSvc?.title || breakdown?.serviceId,
    jurisdiction,
    statutoryFee,
    optionalAssistanceCap,
    paymentModes,
    receiptExpectations: [
      'Official application/transaction reference number',
      'Separate line items for statutory fee vs optional assistance charge',
      'Date/time stamp and issuing authority or centre identifier',
    ],
    effectiveDate: breakdown?.effectiveDate || 'Unverified / Not listed',
    lastVerified: breakdown?.verificationDate || breakdown?.lastReviewedDate || catalogSvc?.lastVerified || 'Unverified / Not listed',
    sourceReference: breakdown?.versionHistory?.[breakdown.versionHistory.length - 1]?.source || (officialUrl || 'Unverified source'),
    officialUrl,
    isVerified: Boolean(officialUrl && (breakdown?.effectiveDate || catalogSvc?.lastVerified)),
    isOfficialRecord: true,
  };
}

export function listFeeReceiptDirectory({
  search = '',
  jurisdiction = 'all',
  services = null,
} = {}) {
  const catalog = Array.isArray(services) ? services : getAllServices();
  const catalogById = new Map(catalog.map((s) => [s.id, s]));
  const entries = [];
  const seen = new Set();

  for (const [id, breakdown] of Object.entries(SERVICE_FEE_BREAKDOWNS)) {
    seen.add(id);
    entries.push(normalizeFeeEntry(breakdown, catalogById.get(id)));
  }

  for (const svc of catalog) {
    if (!svc || !svc.id || seen.has(svc.id)) continue;
    entries.push(normalizeFeeEntry(null, svc));
  }

  const q = String(search || '').trim().toLowerCase();
  const jur = String(jurisdiction || 'all').trim().toLowerCase();

  return entries.filter((item) => {
    if (jur !== 'all' && item.jurisdiction.toLowerCase() !== jur) return false;
    if (q) {
      const hay = `${item.serviceId} ${item.serviceName} ${item.jurisdiction} ${item.statutoryFee}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function readReports() {
  const storage = getStorage();
  if (storage) {
    try {
      const parsed = JSON.parse(storage.getItem(FEE_DIRECTORY_REPORTS_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [...inMemoryReports];
    }
  }
  return [...inMemoryReports];
}

function writeReports(list) {
  inMemoryReports = [...list];
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(FEE_DIRECTORY_REPORTS_KEY, JSON.stringify(inMemoryReports));
    } catch {
      // ignore
    }
  }
}

function appendAuditEntry(entry) {
  const storage = getStorage();
  if (storage) {
    try {
      const existing = JSON.parse(storage.getItem(FEE_DIRECTORY_AUDIT_KEY) || '[]');
      const next = [entry, ...(Array.isArray(existing) ? existing : [])].slice(0, 100);
      storage.setItem(FEE_DIRECTORY_AUDIT_KEY, JSON.stringify(next));
      return;
    } catch {
      // fallback
    }
  }
  inMemoryAuditLog = [entry, ...inMemoryAuditLog].slice(0, 100);
}

export function getFeeDirectoryAuditLog({ actor = null } = {}) {
  const auth = authorizeFeeModerator(actor);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }
  const storage = getStorage();
  if (storage) {
    try {
      const parsed = JSON.parse(storage.getItem(FEE_DIRECTORY_AUDIT_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [...inMemoryAuditLog];
    }
  }
  return [...inMemoryAuditLog];
}

export function reportFeeOrReceiptDiscrepancy({
  serviceId,
  jurisdiction = 'National',
  discrepancyType,
  reportedAmountInr = null,
  paymentChannel = '',
  description = '',
} = {}) {
  if (!serviceId || typeof serviceId !== 'string' || !serviceId.trim()) {
    const err = new Error('A valid serviceId is required.');
    err.status = 400;
    throw err;
  }
  if (!DISCREPANCY_TYPES.includes(discrepancyType)) {
    const err = new Error(`Invalid discrepancyType "${discrepancyType}".`);
    err.status = 400;
    throw err;
  }
  const cleanDesc = typeof description === 'string' ? description.trim() : '';
  if (cleanDesc.length < 5 || cleanDesc.length > 350) {
    const err = new Error('Description must be between 5 and 350 characters.');
    err.status = 400;
    throw err;
  }
  if (hasForbiddenPII(cleanDesc) || hasForbiddenPII(paymentChannel)) {
    const err = new Error('Discrepancy report must not contain Aadhaar numbers, emails, phone numbers, passwords, or OTPs.');
    err.status = 400;
    err.code = 'pii_rejected';
    throw err;
  }

  const risk = evaluateUnofficialPaymentRisk({ paymentChannel, note: cleanDesc });
  const report = {
    reportId: `fr-${serviceId.trim()}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    serviceId: serviceId.trim(),
    jurisdiction: String(jurisdiction || 'National'),
    discrepancyType,
    reportedAmountInr: reportedAmountInr !== null && reportedAmountInr !== '' ? Number(reportedAmountInr) : null,
    paymentChannel: String(paymentChannel || 'Unspecified').trim(),
    description: cleanDesc,
    unofficialPaymentWarning: risk.highRisk,
    warnings: risk.warnings,
    status: 'pending',
    isOfficialClaim: false,
    provenance: 'citizen_discrepancy_report',
    submittedAt: new Date().toISOString(),
  };

  const current = readReports();
  writeReports([report, ...current]);
  return report;
}

export function listFeeDiscrepancyReports({ serviceId = '', status = 'all' } = {}) {
  const all = readReports();
  return all.filter((r) => {
    if (serviceId && r.serviceId !== serviceId) return false;
    if (status !== 'all' && r.status !== status) return false;
    return true;
  });
}

export function moderateFeeDiscrepancyReport({
  reportId,
  status,
  moderatorNote = '',
  actor = null,
} = {}) {
  if (!VALID_REPORT_STATUSES.includes(status)) {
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

  const current = readReports();
  const idx = current.findIndex((r) => r.reportId === reportId);
  if (idx < 0) {
    const err = new Error(`Discrepancy report "${reportId}" not found.`);
    err.status = 404;
    throw err;
  }

  const target = current[idx];
  const auth = authorizeFeeModerator(actor, target.jurisdiction);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }

  const nowIso = new Date().toISOString();
  const updated = {
    ...target,
    status,
    moderatorNote: cleanNote,
    moderatedByRole: auth.role,
    moderatedAt: nowIso,
  };
  const next = [...current];
  next[idx] = updated;
  writeReports(next);

  appendAuditEntry({
    action: 'FEE_DISCREPANCY_MODERATED',
    reportId,
    newStatus: status,
    actorRole: auth.role,
    jurisdiction: target.jurisdiction,
    timestamp: nowIso,
  });

  return updated;
}

export function clearFeeDirectoryForTesting() {
  inMemoryReports = [];
  inMemoryAuditLog = [];
}

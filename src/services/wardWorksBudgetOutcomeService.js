/**
 * Ward Public Works Budget-to-Outcome Explorer (#1412)
 *
 * Links official ward-wise budget, tender, and work-order sources (with
 * source URL, publication date, and SHA-256 document hash) to milestones and
 * community verification. Shows sanctioned vs reported spend ONLY when
 * scopes are comparable, maintains append-only correction history, and
 * generates downloadable PII-free ward summaries.
 */

import { sha256Hex, canonicalStringify } from './privacyIntegrityService.js';
import { safeHttpUrl } from '../utils/safeContent.js';

export const WARD_WORKS_AUDIT_KEY = 'civicbridge_ward_works_audit_v1';
export const ALLOWED_WARD_WORK_ADMINS = Object.freeze(['admin', 'maintainer']);
export const VALID_VERIFICATION_STATUSES = Object.freeze([
  'verified_complete',
  'in_progress',
  'stalled_or_issue',
]);

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?\d[\d\s-]{8,}\d)/;
const AADHAAR_RE = /\b\d{4}\s?\d{4}\s?\d{4}\b/;
const SENSITIVE_RE = /\b(?:otp|password|pin|biometric)\s*[:=]\s*\S+/i;

function computeWorkDocHash(work) {
  return sha256Hex(
    canonicalStringify({
      workId: work.workId,
      ward: work.ward,
      tenderRef: work.tenderRef,
      workOrderRef: work.workOrderRef,
      sourceUrl: work.sourceUrl,
      publicationDate: work.publicationDate,
      sanctionedAmountInr: work.sanctionedAmountInr,
      reportedSpendInr: work.reportedSpendInr,
    })
  );
}

const RAW_SEED_WORKS = [
  {
    workId: 'WW-BLR-W150-001',
    ward: 'Ward 150 - Bellandur',
    jurisdiction: 'Karnataka',
    title: 'Footpath Restoration and Tactile Paving on 14th Main Road',
    tenderRef: 'BBMP/W150/TND/2026-14',
    workOrderRef: 'WO-2026-W150-091',
    sourceUrl: 'https://bbmp.gov.in/works/WW-BLR-W150-001',
    publicationDate: '2026-08-10',
    effectiveDate: '2026-08-15',
    lastVerified: '2026-10-12',
    sanctionedAmountInr: 4500000,
    reportedSpendInr: 3150000,
    spendScopeComparable: true,
    milestones: [
      { step: 1, title: 'Work order issued & site handover', status: 'COMPLETED' },
      { step: 2, title: 'Kerb & tactile paver laying (1.2km)', status: 'IN_PROGRESS' },
      { step: 3, title: 'Final quality inspection & completion certificate', status: 'PENDING' },
    ],
  },
  {
    workId: 'WW-MUM-W64-002',
    ward: 'Ward 64 - K/West',
    jurisdiction: 'Maharashtra',
    title: 'Stormwater Drain Desilting & Grating Replacement',
    tenderRef: 'BMC/KW/2026-88',
    workOrderRef: 'WO-2026-KW-304',
    sourceUrl: 'https://portal.mcgm.gov.in/works/WW-MUM-W64-002',
    publicationDate: '2026-07-05',
    effectiveDate: '2026-07-10',
    lastVerified: '2026-10-01',
    sanctionedAmountInr: 6200000,
    reportedSpendInr: 5800000,
    spendScopeComparable: false, // Multi-ward bundled spend; not 1:1 comparable
    nonComparableReason: 'Reported spend covers bundled ward cluster; not directly comparable to single-work sanctioned amount.',
    milestones: [
      { step: 1, title: 'Pre-monsoon desilting', status: 'COMPLETED' },
      { step: 2, title: 'Grating replacement', status: 'COMPLETED' },
    ],
  },
];

let inMemoryWorks = new Map();
let inMemoryVerifications = [];
let inMemoryAuditLog = [];

function getSeedWorksMap() {
  const map = new Map();
  for (const w of RAW_SEED_WORKS) {
    map.set(w.workId, {
      ...w,
      documentHash: computeWorkDocHash(w),
      correctionHistory: [],
      isOfficialRecord: true,
    });
  }
  for (const [id, override] of inMemoryWorks.entries()) {
    map.set(id, override);
  }
  return map;
}

export function hasForbiddenPII(text) {
  if (!text || typeof text !== 'string') return false;
  return EMAIL_RE.test(text) || PHONE_RE.test(text) || AADHAAR_RE.test(text) || SENSITIVE_RE.test(text);
}

export function authorizeWardWorkAdmin(actor, requiredJurisdiction = null) {
  if (!actor || !actor.role) {
    return { authorized: false, status: 401, error: 'Authentication required for official ledger corrections.' };
  }
  const role = String(actor.role).toLowerCase();
  if (!ALLOWED_WARD_WORK_ADMINS.includes(role)) {
    return {
      authorized: false,
      status: 403,
      error: `Role "${actor.role}" is not permitted to record official public-works corrections.`,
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

export function getComparableSpendSummary(work) {
  if (
    work?.spendScopeComparable === true &&
    typeof work.sanctionedAmountInr === 'number' &&
    typeof work.reportedSpendInr === 'number'
  ) {
    const varianceInr = work.reportedSpendInr - work.sanctionedAmountInr;
    const utilizationPercent = work.sanctionedAmountInr > 0
      ? Math.round((work.reportedSpendInr / work.sanctionedAmountInr) * 100)
      : 0;
    return {
      comparable: true,
      sanctionedAmountInr: work.sanctionedAmountInr,
      reportedSpendInr: work.reportedSpendInr,
      varianceInr,
      utilizationPercent,
      notice: 'Comparable scope: sanctioned budget and reported spend cover the same work order.',
    };
  }
  return {
    comparable: false,
    sanctionedAmountInr: work?.sanctionedAmountInr ?? null,
    reportedSpendInr: null,
    notice: work?.nonComparableReason || 'Sanctioned vs reported spend omitted because accounting scopes are not directly comparable.',
  };
}

export function listWardPublicWorks({ ward = 'all', search = '' } = {}) {
  const works = Array.from(getSeedWorksMap().values());
  const wFilter = String(ward || 'all').trim().toLowerCase();
  const q = String(search || '').trim().toLowerCase();

  return works
    .filter((w) => {
      if (wFilter !== 'all' && w.ward.toLowerCase() !== wFilter) return false;
      if (q) {
        const hay = `${w.workId} ${w.ward} ${w.title} ${w.tenderRef} ${w.workOrderRef}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .map((w) => ({
      ...w,
      spendSummary: getComparableSpendSummary(w),
      communityVerifications: inMemoryVerifications.filter((v) => v.workId === w.workId),
    }));
}

export function submitCommunityWorkVerification({
  workId,
  status,
  observation = '',
} = {}) {
  const worksMap = getSeedWorksMap();
  if (!workId || !worksMap.has(workId)) {
    const err = new Error(`Public work "${workId}" not found.`);
    err.status = 404;
    throw err;
  }
  if (!VALID_VERIFICATION_STATUSES.includes(status)) {
    const err = new Error(`Invalid verification status "${status}".`);
    err.status = 400;
    throw err;
  }
  const cleanObs = typeof observation === 'string' ? observation.trim() : '';
  if (cleanObs.length < 5 || cleanObs.length > 300) {
    const err = new Error('Observation must be between 5 and 300 characters.');
    err.status = 400;
    throw err;
  }
  if (hasForbiddenPII(cleanObs)) {
    const err = new Error('Verification must not contain Aadhaar numbers, emails, phone numbers, passwords, or OTPs.');
    err.status = 400;
    err.code = 'pii_rejected';
    throw err;
  }

  const entry = {
    verificationId: `cv-${workId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    workId,
    status,
    observation: cleanObs,
    isOfficialClaim: false,
    provenance: 'community_verification',
    submittedAt: new Date().toISOString(),
  };
  inMemoryVerifications = [entry, ...inMemoryVerifications];
  return entry;
}

export function recordOfficialWorkCorrection({
  workId,
  reportedSpendInr,
  spendScopeComparable,
  correctionReason = '',
  sourceUrl = '',
  publicationDate = '',
  actor = null,
} = {}) {
  const worksMap = getSeedWorksMap();
  const existing = worksMap.get(workId);
  if (!existing) {
    const err = new Error(`Public work "${workId}" not found.`);
    err.status = 404;
    throw err;
  }

  const auth = authorizeWardWorkAdmin(actor, existing.jurisdiction);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }

  const cleanReason = typeof correctionReason === 'string' ? correctionReason.trim() : '';
  if (cleanReason.length < 5) {
    const err = new Error('A correctionReason (at least 5 characters) is required.');
    err.status = 400;
    throw err;
  }
  if (hasForbiddenPII(cleanReason)) {
    const err = new Error('correctionReason must not contain personal data (PII).');
    err.status = 400;
    err.code = 'pii_rejected';
    throw err;
  }

  const safeUrl = sourceUrl ? safeHttpUrl(sourceUrl) : existing.sourceUrl;
  if (sourceUrl && !safeUrl) {
    const err = new Error('sourceUrl must be a valid HTTP/HTTPS URL.');
    err.status = 400;
    err.code = 'invalid_source_url';
    throw err;
  }

  const nowIso = new Date().toISOString();
  const nextSpend = reportedSpendInr !== undefined && reportedSpendInr !== null
    ? Number(reportedSpendInr)
    : existing.reportedSpendInr;

  const correctionRecord = {
    correctedAt: nowIso,
    actorRole: auth.role,
    reason: cleanReason,
    previousReportedSpendInr: existing.reportedSpendInr,
    newReportedSpendInr: nextSpend,
    sourceUrl: safeUrl,
  };

  const updated = {
    ...existing,
    reportedSpendInr: nextSpend,
    spendScopeComparable: typeof spendScopeComparable === 'boolean' ? spendScopeComparable : existing.spendScopeComparable,
    sourceUrl: safeUrl,
    publicationDate: publicationDate || existing.publicationDate,
    lastVerified: nowIso.split('T')[0],
    correctionHistory: [correctionRecord, ...(existing.correctionHistory || [])],
  };
  updated.documentHash = computeWorkDocHash(updated);

  inMemoryWorks.set(workId, updated);
  inMemoryAuditLog = [
    {
      action: 'WARD_WORK_CORRECTED',
      workId,
      actorRole: auth.role,
      jurisdiction: existing.jurisdiction,
      documentHash: updated.documentHash,
      timestamp: nowIso,
    },
    ...inMemoryAuditLog,
  ].slice(0, 100);

  return updated;
}

export function generateDownloadableWardSummary({ ward = 'all' } = {}) {
  const works = listWardPublicWorks({ ward });
  const comparableWorks = works.filter((w) => w.spendSummary.comparable);
  const totalSanctionedComparableInr = comparableWorks.reduce(
    (sum, w) => sum + w.spendSummary.sanctionedAmountInr,
    0
  );
  const totalReportedComparableInr = comparableWorks.reduce(
    (sum, w) => sum + w.spendSummary.reportedSpendInr,
    0
  );

  const summary = {
    ward,
    generatedAt: new Date().toISOString(),
    worksCount: works.length,
    comparableWorksCount: comparableWorks.length,
    totalSanctionedComparableInr,
    totalReportedComparableInr,
    works: works.map((w) => ({
      workId: w.workId,
      title: w.title,
      tenderRef: w.tenderRef,
      sourceUrl: w.sourceUrl,
      publicationDate: w.publicationDate,
      documentHash: w.documentHash,
      spendComparable: w.spendSummary.comparable,
      sanctionedAmountInr: w.spendSummary.sanctionedAmountInr,
      reportedSpendInr: w.spendSummary.reportedSpendInr,
      correctionCount: w.correctionHistory.length,
    })),
  };

  const textSummary = [
    `WARD PUBLIC WORKS SUMMARY (${ward})`,
    `Generated: ${summary.generatedAt}`,
    `Total Works: ${summary.worksCount} (${summary.comparableWorksCount} with comparable spend)`,
    `Comparable Sanctioned Total: INR ${summary.totalSanctionedComparableInr}`,
    `Comparable Reported Spend Total: INR ${summary.totalReportedComparableInr}`,
    ...summary.works.map(
      (w) =>
        `- ${w.workId}: ${w.title} | Hash: ${w.documentHash.slice(0, 12)}... | Source: ${w.sourceUrl}`
    ),
  ].join('\n');

  return { summary, textSummary };
}

export function getWardWorksAuditLog({ actor = null } = {}) {
  const auth = authorizeWardWorkAdmin(actor);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }
  return [...inMemoryAuditLog];
}

export function clearWardWorksForTesting() {
  inMemoryWorks = new Map();
  inMemoryVerifications = [];
  inMemoryAuditLog = [];
}

/**
 * publicNoticeArchiveService.js
 *
 * Civic Public Notice Archive with Effective-Date Search (#1911)
 *
 * - Reuses RULE_STATUS, validateRuleTemporalRange, resolveRuleStatus from
 *   temporalJurisdictionRetrievalService.js
 * - Searchable, versioned archive with effectiveFrom/effectiveTo (timezone-aware),
 *   sourceFileUrl, and supersedes/supersededBy links
 * - Distinguishes archived/superseded historical guidance from current active rules
 * - Detects overlapping effective-date ranges without supersession links
 * - Enforces zero-PII, least-privilege role/jurisdiction auth, and audit log
 */

import {
  RULE_STATUS,
  resolveRuleStatus,
  validateRuleTemporalRange
} from './temporalJurisdictionRetrievalService.js';
import { safeHttpUrl } from '../utils/safeContent.js';

export { RULE_STATUS };

export const ALLOWED_ARCHIVE_EDITORS = ['archivist', 'gazette_officer', 'operator', 'admin', 'reviewer'];

const ARC_AADHAAR_RE = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/;
const ARC_PAN_RE = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i;
const ARC_PHONE_RE = /(?:\+91[\s-]?)?[6-9]\d{9}\b/;
const ARC_EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const ARC_SENSITIVE_RE = /\b(?:otp|password|biometric|fingerprint|iris)\b/i;

export function hasForbiddenArchivePII(payload) {
  const str = typeof payload === 'string' ? payload : JSON.stringify(payload || {});
  return (
    ARC_AADHAAR_RE.test(str) ||
    ARC_PAN_RE.test(str) ||
    ARC_PHONE_RE.test(str) ||
    ARC_EMAIL_RE.test(str) ||
    ARC_SENSITIVE_RE.test(str)
  );
}

export function authorizeArchiveEditor(actor, targetJurisdiction) {
  if (!actor || !actor.userId) {
    return { allowed: false, reason: 'authentication_required' };
  }
  const role = String(actor.role || '').toLowerCase();
  if (!ALLOWED_ARCHIVE_EDITORS.includes(role)) {
    return { allowed: false, reason: 'insufficient_role' };
  }
  const actorJurisdiction = String(actor.jurisdiction || '').trim();
  if (
    actorJurisdiction &&
    actorJurisdiction !== '*' &&
    targetJurisdiction &&
    !String(targetJurisdiction).toLowerCase().includes(actorJurisdiction.toLowerCase())
  ) {
    return { allowed: false, reason: 'jurisdiction_mismatch' };
  }
  return { allowed: true };
}

export function parseAsOfTimestamp(asOfInput) {
  if (!asOfInput) return Date.now();
  const raw = String(asOfInput).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    // Anchor plain dates to noon IST (+05:30) to avoid UTC midnight day-shift surprises
    return new Date(`${raw}T12:00:00+05:30`).getTime();
  }
  const ts = new Date(raw).getTime();
  return Number.isFinite(ts) ? ts : NaN;
}

export function noticesOverlap(a, b) {
  if (!a || !b || a.noticeId === b.noticeId) return false;
  if (a.topicKey !== b.topicKey || a.jurisdictionCode !== b.jurisdictionCode) return false;
  if (a.supersededBy === b.noticeId || b.supersededBy === a.noticeId) return false;

  const aStart = new Date(a.effectiveFrom).getTime();
  const aEnd = a.effectiveTo ? new Date(a.effectiveTo).getTime() : Infinity;
  const bStart = new Date(b.effectiveFrom).getTime();
  const bEnd = b.effectiveTo ? new Date(b.effectiveTo).getTime() : Infinity;

  return aStart <= bEnd && bStart <= aEnd;
}

const INITIAL_NOTICES = [
  {
    noticeId: 'not_dl_tax_2025_v1',
    topicKey: 'property_tax_rebate',
    version: 1,
    title: 'MCD Property Tax Early-Bird Rebate Circular (FY 2025-26)',
    issuingAuthority: 'Municipal Corporation of Delhi (MCD)',
    jurisdictionCode: 'IN-DL',
    effectiveFrom: '2025-04-01T00:00:00+05:30',
    effectiveTo: '2026-03-31T23:59:59+05:30',
    supersedes: null,
    supersededBy: 'not_dl_tax_2026_v2',
    sourceFileUrl: 'https://mcdonline.nic.in/notices/rebate-2025-26.pdf',
    lastVerifiedAt: '2025-04-05T10:00:00Z',
    summary: '10% lump-sum rebate applicable for annual tax payments completed before June 30, 2025.'
  },
  {
    noticeId: 'not_dl_tax_2026_v2',
    topicKey: 'property_tax_rebate',
    version: 2,
    title: 'MCD Property Tax Early-Bird Rebate Circular (FY 2026-27)',
    issuingAuthority: 'Municipal Corporation of Delhi (MCD)',
    jurisdictionCode: 'IN-DL',
    effectiveFrom: '2026-04-01T00:00:00+05:30',
    effectiveTo: null,
    supersedes: 'not_dl_tax_2025_v1',
    supersededBy: null,
    sourceFileUrl: 'https://mcdonline.nic.in/notices/rebate-2026-27.pdf',
    lastVerifiedAt: '2026-11-20T09:00:00Z',
    summary: '10% lump-sum rebate extended for FY 2026-27 up to June 30, 2026; supersedes FY 2025-26 circular.'
  },
  {
    noticeId: 'not_ka_water_2026_v1',
    topicKey: 'water_tariff_revision',
    version: 1,
    title: 'BWSSB Domestic Water Tariff & Meter Inspection Notice',
    issuingAuthority: 'Bangalore Water Supply and Sewerage Board (BWSSB)',
    jurisdictionCode: 'IN-KA',
    effectiveFrom: '2026-01-01T00:00:00+05:30',
    effectiveTo: null,
    supersedes: null,
    supersededBy: null,
    sourceFileUrl: 'https://bwssb.karnataka.gov.in/notices/tariff-2026.pdf',
    lastVerifiedAt: '2026-11-18T10:00:00Z',
    summary: 'Published domestic slab tariff and 15-day meter re-verification window.'
  }
];

export class PublicNoticeArchiveService {
  constructor({ seed = true } = {}) {
    this.notices = seed ? INITIAL_NOTICES.map((n) => ({ ...n })) : [];
    this.auditLog = [];
  }

  searchNotices({ asOfDate = '', query = '', jurisdictionCode = 'all', includeArchived = true, nowMs = Date.now() } = {}) {
    const refMs = parseAsOfTimestamp(asOfDate);
    if (Number.isNaN(refMs)) {
      throw new Error('Invalid asOfDate format.');
    }
    const q = String(query || '').trim().toLowerCase();

    return this.notices
      .filter((n) => {
        if (jurisdictionCode !== 'all' && n.jurisdictionCode !== jurisdictionCode) return false;
        if (q && !`${n.title} ${n.issuingAuthority} ${n.summary} ${n.topicKey}`.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .map((notice) => {
        const fromMs = new Date(notice.effectiveFrom).getTime();
        const toMs = notice.effectiveTo ? new Date(notice.effectiveTo).getTime() : Infinity;
        const activeOnAsOfDate = refMs >= fromMs && refMs <= toMs;
        const currentLifecycle = resolveRuleStatus(notice, nowMs);
        const isCurrentGuidance = currentLifecycle === RULE_STATUS.CURRENT;
        const overlaps = this.notices.filter((other) => noticesOverlap(notice, other)).map((o) => o.noticeId);

        return {
          ...notice,
          activeOnAsOfDate,
          currentLifecycle,
          isCurrentGuidance,
          guidanceBadge: isCurrentGuidance ? 'Current Active Guidance' : 'Archived / Superseded Historical Notice',
          overlappingNoticeIds: overlaps,
          hasOverlapUncertainty: overlaps.length > 0
        };
      })
      .filter((item) => {
        if (asOfDate && !item.activeOnAsOfDate) return false;
        if (!includeArchived && !item.isCurrentGuidance) return false;
        return true;
      });
  }

  publishNotice({
    topicKey,
    title,
    issuingAuthority,
    jurisdictionCode,
    effectiveFrom,
    effectiveTo = null,
    supersedes = null,
    sourceFileUrl,
    summary = '',
    actor
  }) {
    const auth = authorizeArchiveEditor(actor, jurisdictionCode);
    if (!auth.allowed) {
      throw new Error(`Unauthorized notice publication: ${auth.reason}`);
    }
    if (!topicKey || !title || !issuingAuthority || !jurisdictionCode) {
      throw new Error('topicKey, title, issuingAuthority, and jurisdictionCode are required.');
    }
    if (hasForbiddenArchivePII({ title, issuingAuthority, summary, topicKey })) {
      throw new Error('Rejected: notice contains forbidden PII.');
    }
    const rangeCheck = validateRuleTemporalRange({ effectiveFrom, effectiveTo });
    if (!rangeCheck.valid) {
      throw new Error(rangeCheck.error);
    }
    const safeUrl = safeHttpUrl(sourceFileUrl);
    if (!safeUrl) {
      throw new Error('Invalid sourceFileUrl: only http/https official URLs are permitted.');
    }

    const existingSameTopic = this.notices.filter(
      (n) => n.topicKey === topicKey && n.jurisdictionCode === jurisdictionCode
    );
    const nextVersion = existingSameTopic.reduce((m, n) => Math.max(m, n.version || 0), 0) + 1;
    const nowIso = new Date().toISOString();

    const record = {
      noticeId: `not_${jurisdictionCode.toLowerCase()}_${Date.now()}_v${nextVersion}`,
      topicKey,
      version: nextVersion,
      title: String(title).slice(0, 160),
      issuingAuthority: String(issuingAuthority).slice(0, 120),
      jurisdictionCode,
      effectiveFrom,
      effectiveTo,
      supersedes,
      supersededBy: null,
      sourceFileUrl: safeUrl,
      lastVerifiedAt: nowIso,
      summary: String(summary || '').slice(0, 240)
    };

    if (supersedes) {
      const oldNotice = this.notices.find((n) => n.noticeId === supersedes);
      if (oldNotice) {
        oldNotice.supersededBy = record.noticeId;
      }
    }

    this.notices.unshift(record);
    this.auditLog.unshift({
      auditId: `naa_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      action: 'notice_published',
      noticeId: record.noticeId,
      jurisdictionCode,
      actorRole: actor.role,
      timestamp: nowIso
    });

    return { ...record };
  }

  getAuditLog() {
    return [...this.auditLog];
  }
}

export const publicNoticeArchiveService = new PublicNoticeArchiveService({ seed: true });

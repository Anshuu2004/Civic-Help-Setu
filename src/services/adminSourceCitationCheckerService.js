/**
 * src/services/adminSourceCitationCheckerService.js
 *
 * Admin Source Citation Checker for Service Records (#1592).
 *
 * Extends `sourceVerificationService.js` (`getVerificationFreshness`) and `serviceCatalog.js`:
 *   - Validates official source URLs, government domain patterns, jurisdiction, effectiveDate, and lastVerifiedAt
 *   - Classifies records into `valid_official`, `needs_review`, or `missing_or_invalid` with explainable issues
 *   - Enforces `admin` / `reviewer` / `maintainer` authorization (`401`/`403`)
 *   - Rejects sensitive PII and records non-PII audit logs
 */

import { getVerificationFreshness } from './sourceVerificationService.js';
import { getAllServices } from './serviceCatalog.js';

export const CITATION_CHECKER_STORAGE_KEY = 'civicbridge_admin_citation_checker_v1';

const GOV_DOMAIN_PATTERNS = [
  /\.gov\.in$/i,
  /\.nic\.in$/i,
  /\.gov$/i,
  /\.ac\.in$/i,
  /\.edu\.in$/i,
  /\.org\.in$/i,
];

const AADHAAR_RE = /\b\d{4}\s?\d{4}\s?\d{4}\b/;
const PAN_RE = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i;
const SENSITIVE_KEY_RE = /\b(aadhaar|password|otp|biometric|fingerprint|iris)\b/i;

export function hasForbiddenPII(input) {
  if (!input) return false;
  if (typeof input === 'string') {
    return AADHAAR_RE.test(input) || PAN_RE.test(input);
  }
  if (typeof input === 'object') {
    for (const [k, v] of Object.entries(input)) {
      if (SENSITIVE_KEY_RE.test(k) && v !== undefined && v !== null && String(v).trim() !== '') {
        return true;
      }
      if (hasForbiddenPII(v)) return true;
    }
  }
  return false;
}

const getDefaultStorage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

function readStore(storage = getDefaultStorage()) {
  if (!storage) return { reviews: {}, auditLog: [] };
  try {
    const raw = storage.getItem(CITATION_CHECKER_STORAGE_KEY);
    if (!raw) return { reviews: {}, auditLog: [] };
    const parsed = JSON.parse(raw);
    return {
      reviews: parsed?.reviews && typeof parsed.reviews === 'object' ? parsed.reviews : {},
      auditLog: Array.isArray(parsed?.auditLog) ? parsed.auditLog : [],
    };
  } catch {
    return { reviews: {}, auditLog: [] };
  }
}

function writeStore(store, storage = getDefaultStorage()) {
  if (!storage) return false;
  storage.setItem(CITATION_CHECKER_STORAGE_KEY, JSON.stringify(store));
  return true;
}

function makeId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function isOfficialGovDomain(urlStr) {
  try {
    const parsed = new URL(String(urlStr || ''));
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    return GOV_DOMAIN_PATTERNS.some((re) => re.test(parsed.hostname));
  } catch {
    return false;
  }
}

export function checkServiceRecordCitation(record, reviewOverride = null) {
  const effective = { ...record, ...(reviewOverride || {}) };
  const sourceUrl = effective.sourceUrl || effective.officialUrl || effective.url || '';
  const issues = [];

  if (!sourceUrl) {
    issues.push({ code: 'missing_source_url', severity: 'critical', message: 'Missing official source URL.' });
  } else {
    let parsedOk = false;
    try {
      const u = new URL(sourceUrl);
      parsedOk = u.protocol === 'https:' || u.protocol === 'http:';
      if (u.protocol === 'http:') {
        issues.push({ code: 'insecure_http_url', severity: 'warning', message: 'Source URL uses http:// instead of https://.' });
      }
      if (!GOV_DOMAIN_PATTERNS.some((re) => re.test(u.hostname))) {
        issues.push({ code: 'non_official_domain', severity: 'warning', message: `Host "${u.hostname}" is not a recognized .gov/.nic domain.` });
      }
    } catch {
      // malformed URL
    }
    if (!parsedOk) {
      issues.push({ code: 'invalid_source_url', severity: 'critical', message: 'Source URL is malformed.' });
    }
  }

  if (!effective.jurisdiction) {
    issues.push({ code: 'missing_jurisdiction', severity: 'warning', message: 'Jurisdiction metadata is missing.' });
  }
  if (!effective.effectiveDate) {
    issues.push({ code: 'missing_effective_date', severity: 'warning', message: 'Effective date is missing.' });
  }

  const freshness = getVerificationFreshness(effective.lastVerifiedAt);
  if (freshness.status === 'unverified' || freshness.status === 'overdue') {
    issues.push({
      code: 'verification_freshness',
      severity: freshness.status === 'unverified' ? 'critical' : 'warning',
      message: `Verification freshness: ${freshness.label}`,
    });
  }

  const hasCritical = issues.some((i) => i.severity === 'critical');
  const citationStatus = hasCritical
    ? 'missing_or_invalid'
    : issues.length > 0
      ? 'needs_review'
      : 'valid_official';

  return {
    serviceId: effective.id || 'unknown',
    name: effective.name || 'Unnamed Service',
    sourceUrl: sourceUrl || null,
    jurisdiction: effective.jurisdiction || 'UNVERIFIED',
    effectiveDate: effective.effectiveDate || null,
    lastVerifiedAt: effective.lastVerifiedAt || null,
    citationStatus,
    freshnessStatus: freshness.status,
    issues,
    provenance: 'official_record',
  };
}

export function runAdminCitationAudit({
  actorId,
  role = 'citizen',
  records = null,
  storage = getDefaultStorage(),
} = {}) {
  if (!actorId) return { ok: false, code: 401, error: 'Authentication required.' };
  if (!['admin', 'reviewer', 'maintainer'].includes(role)) {
    return { ok: false, code: 403, error: 'Admin, reviewer, or maintainer role required to run citation audits.' };
  }

  const store = readStore(storage);
  const sourceRecords = Array.isArray(records) ? records : getAllServices();
  const findings = sourceRecords.map((rec) =>
    checkServiceRecordCitation(rec, store.reviews[rec.id] || null)
  );

  return {
    ok: true,
    auditedAt: new Date().toISOString(),
    totalScanned: findings.length,
    validCount: findings.filter((f) => f.citationStatus === 'valid_official').length,
    needsReviewCount: findings.filter((f) => f.citationStatus === 'needs_review').length,
    criticalCount: findings.filter((f) => f.citationStatus === 'missing_or_invalid').length,
    findings,
  };
}

export function reviewServiceCitation({
  actorId,
  role = 'citizen',
  serviceId,
  sourceUrl,
  jurisdiction,
  effectiveDate,
  lastVerifiedAt = new Date().toISOString().slice(0, 10),
  decision = 'approved',
  note = '',
  storage = getDefaultStorage(),
}) {
  if (!actorId) return { ok: false, code: 401, error: 'Authentication required.' };
  if (!['admin', 'reviewer', 'maintainer'].includes(role)) {
    return { ok: false, code: 403, error: 'Admin, reviewer, or maintainer role required to review citations.' };
  }
  if (hasForbiddenPII({ serviceId, sourceUrl, jurisdiction, note })) {
    return { ok: false, code: 400, error: 'Sensitive PII is forbidden.' };
  }
  if (!serviceId || !String(serviceId).trim()) {
    return { ok: false, code: 400, error: 'serviceId is required.' };
  }

  const store = readStore(storage);
  store.reviews[serviceId] = {
    sourceUrl: sourceUrl || null,
    jurisdiction: jurisdiction || null,
    effectiveDate: effectiveDate || null,
    lastVerifiedAt,
    decision,
    note: String(note || '').trim(),
    reviewedBy: actorId,
    reviewedAt: new Date().toISOString(),
  };
  store.auditLog.push({
    auditId: makeId('aud'),
    timestamp: new Date().toISOString(),
    actorId,
    role,
    action: 'review_citation',
    serviceId,
    decision,
  });
  writeStore(store, storage);
  return { ok: true, review: store.reviews[serviceId] };
}

export function getCitationAuditLog({ actorId, role = 'citizen', storage = getDefaultStorage() }) {
  if (!actorId) return { ok: false, code: 401, error: 'Authentication required.' };
  if (!['admin', 'reviewer', 'maintainer'].includes(role)) {
    return { ok: false, code: 403, error: 'Admin, reviewer, or maintainer role required to read citation audit logs.' };
  }
  const store = readStore(storage);
  return { ok: true, entries: store.auditLog };
}

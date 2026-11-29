/**
 * src/services/officialUrlValidatorService.js
 *
 * Automated Validation for Official Service URLs (#1581).
 *
 * Extends `safeHttpUrl` (`src/utils/safeContent.js`) and `getAllServices` (`serviceCatalog.js`):
 *   - Rejects unsafe schemes (javascript:, data:, file:), embedded credentials, SSRF private IPs, and URL shorteners
 *   - Checks HTTPS transport & official government domain suffixes (.gov.in, .nic.in, .gov, etc.)
 *   - Supports batch catalog validation and admin-managed custom statutory domain allowlist
 *   - Enforces `admin` / `maintainer` authorization on allowlist & audit logs
 */

import { safeHttpUrl } from '../utils/safeContent.js';
import { getAllServices } from './serviceCatalog.js';

export const URL_VALIDATOR_STORAGE_KEY = 'civicbridge_official_url_validator_v1';

const GOV_DOMAIN_RE = /\.(gov\.in|nic\.in|gov|ac\.in|edu\.in|org\.in)$/i;
const SHORTENER_HOSTS = new Set(['bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd']);
const PRIVATE_HOST_RE = /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|169\.254\.\d+\.\d+|0\.0\.0\.0)$/i;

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
  if (!storage) return { allowedDomains: [], auditLog: [] };
  try {
    const raw = storage.getItem(URL_VALIDATOR_STORAGE_KEY);
    if (!raw) return { allowedDomains: [], auditLog: [] };
    const parsed = JSON.parse(raw);
    return {
      allowedDomains: Array.isArray(parsed?.allowedDomains) ? parsed.allowedDomains : [],
      auditLog: Array.isArray(parsed?.auditLog) ? parsed.auditLog : [],
    };
  } catch {
    return { allowedDomains: [], auditLog: [] };
  }
}

function writeStore(store, storage = getDefaultStorage()) {
  if (!storage) return false;
  storage.setItem(URL_VALIDATOR_STORAGE_KEY, JSON.stringify(store));
  return true;
}

export function validateOfficialServiceUrl(rawUrl, { allowedDomains = [] } = {}) {
  const str = String(rawUrl || '').trim();
  if (!str) {
    return {
      valid: false,
      status: 'invalid',
      normalizedUrl: null,
      hostname: null,
      issues: [{ code: 'missing_url', severity: 'critical', message: 'URL is empty.' }],
      provenance: 'official_record',
    };
  }

  const safe = safeHttpUrl(str);
  if (!safe) {
    return {
      valid: false,
      status: 'invalid',
      normalizedUrl: null,
      hostname: null,
      issues: [{ code: 'unsafe_or_malformed_url', severity: 'critical', message: 'URL failed safe http(s) validation or contains embedded credentials.' }],
      provenance: 'official_record',
    };
  }

  const parsed = new URL(safe);
  const host = parsed.hostname.toLowerCase();
  const issues = [];

  if (PRIVATE_HOST_RE.test(host)) {
    issues.push({ code: 'private_or_loopback_host', severity: 'critical', message: 'Loopback and private network hosts are forbidden.' });
  }
  if (SHORTENER_HOSTS.has(host)) {
    issues.push({ code: 'url_shortener_forbidden', severity: 'critical', message: 'URL shorteners are not allowed for official civic links.' });
  }
  if (parsed.protocol !== 'https:') {
    issues.push({ code: 'insecure_http', severity: 'warning', message: 'Official URL should use https:// instead of http://.' });
  }

  const isAllowlisted = allowedDomains.some((d) => host === d || host.endsWith(`.${d}`));
  if (!GOV_DOMAIN_RE.test(host) && !isAllowlisted) {
    issues.push({ code: 'non_official_domain', severity: 'warning', message: `Host "${host}" is not a recognized .gov/.nic domain.` });
  }

  const hasCritical = issues.some((i) => i.severity === 'critical');
  const status = hasCritical ? 'invalid' : issues.length > 0 ? 'needs_review' : 'valid_official';

  return {
    valid: !hasCritical,
    status,
    normalizedUrl: safe,
    hostname: host,
    issues,
    provenance: 'official_record',
  };
}

export function runBatchOfficialUrlValidation({ records = null, storage = getDefaultStorage() } = {}) {
  const store = readStore(storage);
  const source = Array.isArray(records) ? records : getAllServices();
  const findings = source.map((svc) => {
    const targetUrl = svc.officialUrl || svc.sourceUrl || svc.url || '';
    const res = validateOfficialServiceUrl(targetUrl, { allowedDomains: store.allowedDomains });
    return {
      serviceId: svc.id || 'unknown',
      name: svc.name || 'Unnamed Service',
      ...res,
    };
  });

  return {
    ok: true,
    validatedAt: new Date().toISOString(),
    totalChecked: findings.length,
    validOfficialCount: findings.filter((f) => f.status === 'valid_official').length,
    needsReviewCount: findings.filter((f) => f.status === 'needs_review').length,
    invalidCount: findings.filter((f) => f.status === 'invalid').length,
    findings,
  };
}

export function registerAllowedOfficialDomain({
  actorId,
  role = 'citizen',
  domain,
  storage = getDefaultStorage(),
}) {
  if (!actorId) return { ok: false, code: 401, error: 'Authentication required.' };
  if (!['admin', 'maintainer'].includes(role)) {
    return { ok: false, code: 403, error: 'Only admins or maintainers can allowlist statutory domains.' };
  }
  const cleanDomain = String(domain || '').trim().toLowerCase();
  if (!cleanDomain || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(cleanDomain) || SHORTENER_HOSTS.has(cleanDomain)) {
    return { ok: false, code: 400, error: 'Valid non-shortener domain name is required.' };
  }

  const store = readStore(storage);
  if (!store.allowedDomains.includes(cleanDomain)) {
    store.allowedDomains.push(cleanDomain);
  }
  store.auditLog.push({
    auditId: `aud-${Date.now().toString(36)}`,
    timestamp: new Date().toISOString(),
    actorId,
    role,
    action: 'allowlist_official_domain',
    domain: cleanDomain,
  });
  writeStore(store, storage);
  return { ok: true, allowedDomains: store.allowedDomains };
}

export function getUrlValidationAuditLog({ actorId, role = 'citizen', storage = getDefaultStorage() }) {
  if (!actorId) return { ok: false, code: 401, error: 'Authentication required.' };
  if (!['admin', 'maintainer'].includes(role)) {
    return { ok: false, code: 403, error: 'Only admins or maintainers can read audit logs.' };
  }
  const store = readStore(storage);
  return { ok: true, entries: store.auditLog };
}

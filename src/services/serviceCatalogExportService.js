/**
 * src/services/serviceCatalogExportService.js
 *
 * Service Catalog Export with Field-Level Controls (#1594).
 *
 * Extends `serviceCatalog.js` (`getAllServices`) and `privacyExportCsv.js`
 * (CSV formula-injection neutralization):
 *   - Explicit field-level allowlist (`PUBLIC_EXPORT_FIELDS` vs `ADMIN_ONLY_EXPORT_FIELDS`)
 *   - Role enforcement for restricted/archived fields (`admin` / `maintainer`)
 *   - JSON & RFC-safe CSV export with formula-injection protection
 *   - Provenance tagging (`official_record` vs `UNVERIFIED`) and zero-PII guard
 */

import { getAllServices } from './serviceCatalog.js';

export const CATALOG_EXPORT_AUDIT_KEY = 'civicbridge_catalog_export_audit_v1';

export const PUBLIC_EXPORT_FIELDS = Object.freeze([
  'id',
  'name',
  'category',
  'jurisdiction',
  'fees',
  'processingTime',
  'documents',
  'steps',
  'officialUrl',
  'lastVerifiedAt',
  'verificationStatus',
  'provenance',
]);

export const ADMIN_ONLY_EXPORT_FIELDS = Object.freeze([
  'archived',
  'internalNotes',
  'maintainerOwner',
  'reviewStatus',
]);

export const ALL_EXPORT_FIELDS = Object.freeze([
  ...PUBLIC_EXPORT_FIELDS,
  ...ADMIN_ONLY_EXPORT_FIELDS,
]);

const FORMULA_START = /^[\s]*[=+\-@]|^[\t\r]/;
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

function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (typeof value === 'string' && FORMULA_START.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

const getDefaultStorage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

function appendAudit(entry, storage = getDefaultStorage()) {
  if (!storage) return;
  try {
    const raw = storage.getItem(CATALOG_EXPORT_AUDIT_KEY);
    const list = raw ? JSON.parse(raw) : [];
    const safeList = Array.isArray(list) ? list : [];
    safeList.push({
      auditId: `exp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      ...entry,
    });
    storage.setItem(CATALOG_EXPORT_AUDIT_KEY, JSON.stringify(safeList.slice(-200)));
  } catch {
    // ignore storage failures
  }
}

export function exportServiceCatalog({
  actorId = 'anonymous',
  role = 'citizen',
  selectedFields = ['id', 'name', 'category', 'jurisdiction', 'fees', 'officialUrl', 'verificationStatus', 'provenance'],
  category = 'all',
  jurisdiction = 'all',
  includeArchived = false,
  format = 'json',
  servicesOverride = null,
  storage = getDefaultStorage(),
} = {}) {
  if (hasForbiddenPII({ category, jurisdiction, selectedFields })) {
    return { ok: false, code: 400, error: 'Export filters must not contain Aadhaar, PAN, OTPs, or passwords.' };
  }
  if (!['json', 'csv'].includes(format)) {
    return { ok: false, code: 400, error: 'format must be json or csv.' };
  }
  if (!Array.isArray(selectedFields) || selectedFields.length === 0) {
    return { ok: false, code: 400, error: 'At least one export field must be selected.' };
  }

  const invalidFields = selectedFields.filter((f) => !ALL_EXPORT_FIELDS.includes(f));
  if (invalidFields.length > 0) {
    return { ok: false, code: 400, error: `Unknown export field(s): ${invalidFields.join(', ')}` };
  }

  const isMaintainer = ['admin', 'maintainer', 'reviewer'].includes(role);
  const requestedAdminFields = selectedFields.filter((f) => ADMIN_ONLY_EXPORT_FIELDS.includes(f));
  if ((requestedAdminFields.length > 0 || includeArchived) && !isMaintainer) {
    appendAudit({ actorId, role, action: 'export_catalog', outcome: 'denied', reason: 'admin_fields_restricted' }, storage);
    return {
      ok: false,
      code: 403,
      error: 'Admin or maintainer role is required to export restricted or archived fields.',
    };
  }

  const sourceServices = Array.isArray(servicesOverride)
    ? servicesOverride
    : getAllServices({ includeArchived: Boolean(includeArchived) });

  const filtered = sourceServices.filter((svc) => {
    if (!includeArchived && svc.archived === true) return false;
    if (category && category !== 'all' && svc.category !== category) return false;
    if (jurisdiction && jurisdiction !== 'all' && (svc.jurisdiction || 'India') !== jurisdiction) return false;
    return true;
  });

  const records = filtered.map((svc) => {
    const normalized = {
      ...svc,
      jurisdiction: svc.jurisdiction || 'India',
      officialUrl: svc.officialUrl || svc.url || null,
      lastVerifiedAt: svc.lastVerifiedAt || null,
      verificationStatus: (svc.officialUrl || svc.url) && svc.lastVerifiedAt ? 'VERIFIED' : 'UNVERIFIED',
      provenance: svc.provenance || 'official_record',
    };

    const projected = {};
    for (const field of selectedFields) {
      projected[field] = normalized[field] ?? null;
    }
    return projected;
  });

  appendAudit(
    {
      actorId,
      role,
      action: 'export_catalog',
      outcome: 'allowed',
      format,
      fieldCount: selectedFields.length,
      recordCount: records.length,
    },
    storage
  );

  if (format === 'csv') {
    const header = selectedFields.map(csvCell).join(',');
    const body = records.map((rec) =>
      selectedFields
        .map((f) => {
          const val = rec[f];
          return csvCell(Array.isArray(val) ? val.join('; ') : val);
        })
        .join(',')
    );
    return {
      ok: true,
      format: 'csv',
      recordCount: records.length,
      selectedFields,
      content: `${[header, ...body].join('\r\n')}\r\n`,
    };
  }

  return {
    ok: true,
    format: 'json',
    recordCount: records.length,
    selectedFields,
    records,
    exportedAt: new Date().toISOString(),
  };
}

export function getCatalogExportAuditLog({ actorId, role = 'citizen', storage = getDefaultStorage() }) {
  if (!actorId) return { ok: false, code: 401, error: 'Authentication required.' };
  if (!['admin', 'maintainer', 'reviewer'].includes(role)) {
    return { ok: false, code: 403, error: 'Only admins or maintainers can read export audit logs.' };
  }
  if (!storage) return { ok: true, entries: [] };
  try {
    const raw = storage.getItem(CATALOG_EXPORT_AUDIT_KEY);
    return { ok: true, entries: raw ? JSON.parse(raw) : [] };
  } catch {
    return { ok: true, entries: [] };
  }
}

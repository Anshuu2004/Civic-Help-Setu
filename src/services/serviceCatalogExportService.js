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
 *   - Export of only the records a user picked (`selectedIds`), always with the official
 *     link and the verification date, and a notice that the data may be out of date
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

// Added to every selected-records export, so the link and the date travel with the data.
export const SELECTED_EXPORT_METADATA_FIELDS = Object.freeze(['officialUrl', 'lastVerifiedAt']);

// Far more than the catalogue holds. It stops a request from sending, and getting echoed back, a huge list.
export const MAX_SELECTED_IDS = 1000;

export const EXPORT_FRESHNESS_NOTICE =
  'Service rules, fees and links change. This export may be out of date, so check the official source before you rely on it.';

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

// The built-in catalogue keeps its link and date inside `officialSources`/`lastVerified`.
function sourceUrlOf(svc) {
  if (svc.officialUrl) return svc.officialUrl;
  if (svc.url) return svc.url;
  const source = Array.isArray(svc.officialSources) ? svc.officialSources.find((s) => s && s.url) : null;
  return source ? source.url : null;
}

function verifiedAtOf(svc) {
  if (svc.lastVerifiedAt) return svc.lastVerifiedAt;
  if (svc.lastVerified) return svc.lastVerified;
  const dates = Array.isArray(svc.officialSources)
    ? svc.officialSources.map((s) => s && s.lastVerified).filter(Boolean).sort()
    : [];
  return dates.length > 0 ? dates[dates.length - 1] : null;
}

function jurisdictionText(value) {
  const places = [value.localBody, ...(value.districts || []), ...(value.states || [])].filter(Boolean);
  const label = places.join(', ');
  if (value.level) return label ? `${label} (${value.level})` : String(value.level);
  return label;
}

// Plain text for a spreadsheet cell: lists are joined, and nested values are never "[object Object]".
function cellText(value) {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.map(cellText).filter(Boolean).join('; ');
  if (typeof value === 'object') {
    if (value.level || value.states || value.districts) return jurisdictionText(value);
    const label = value.title ?? value.name ?? value.label;
    return label === undefined ? JSON.stringify(value) : String(label);
  }
  return String(value);
}

// `null` means "no selection": export everything that matches the filters.
function readSelection(selectedIds) {
  if (selectedIds === null || selectedIds === undefined) return { ids: null };
  if (!Array.isArray(selectedIds) || selectedIds.length === 0 || selectedIds.some((id) => typeof id !== 'string' || id.trim() === '')) {
    return { error: 'Select at least one record to export.' };
  }
  if (selectedIds.length > MAX_SELECTED_IDS) {
    return { error: `Select at most ${MAX_SELECTED_IDS} records at a time.` };
  }
  return { ids: [...new Set(selectedIds)] };
}

function csvCell(value) {
  let text = cellText(value);
  // Numbers are written as they are, everything else is text a spreadsheet could read as a formula.
  if (typeof value !== 'number' && FORMULA_START.test(text)) text = `'${text}`;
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
  selectedIds = null,
  format = 'json',
  servicesOverride = null,
  storage = getDefaultStorage(),
} = {}) {
  if (hasForbiddenPII({ category, jurisdiction, selectedFields, selectedIds })) {
    return { ok: false, code: 400, error: 'Export filters must not contain Aadhaar, PAN, OTPs, or passwords.' };
  }
  if (!['json', 'csv'].includes(format)) {
    return { ok: false, code: 400, error: 'format must be json or csv.' };
  }
  if (!Array.isArray(selectedFields) || selectedFields.length === 0) {
    return { ok: false, code: 400, error: 'At least one export field must be selected.' };
  }

  const selection = readSelection(selectedIds);
  if (selection.error) {
    return { ok: false, code: 400, error: selection.error };
  }
  const wantedIds = selection.ids;

  // A selected-records export always carries the official link and the verification date.
  const exportFields = wantedIds
    ? [...selectedFields, ...SELECTED_EXPORT_METADATA_FIELDS.filter((f) => !selectedFields.includes(f))]
    : selectedFields;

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

  // Only the picked records, in catalog order. Ids that are not exportable are reported, not dropped.
  const wanted = wantedIds ? new Set(wantedIds) : null;
  const matched = wanted ? filtered.filter((svc) => wanted.has(svc.id)) : filtered;
  const foundIds = new Set(matched.map((svc) => svc.id));
  const missingIds = wantedIds ? wantedIds.filter((id) => !foundIds.has(id)) : undefined;
  if (wantedIds && matched.length === 0) {
    return { ok: false, code: 404, error: 'None of the selected records could be exported.', missingIds };
  }

  const records = matched.map((svc) => {
    const officialUrl = sourceUrlOf(svc);
    const lastVerifiedAt = verifiedAtOf(svc);
    const normalized = {
      ...svc,
      jurisdiction: svc.jurisdiction || 'India',
      officialUrl,
      lastVerifiedAt,
      verificationStatus: officialUrl && lastVerifiedAt ? 'VERIFIED' : 'UNVERIFIED',
      provenance: svc.provenance || 'official_record',
    };

    const projected = {};
    for (const field of exportFields) {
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
      fieldCount: exportFields.length,
      recordCount: records.length,
      ...(wantedIds ? { selectedCount: wantedIds.length } : {}),
    },
    storage
  );

  const exportedAt = new Date().toISOString();
  const extras = { exportedAt, notice: EXPORT_FRESHNESS_NOTICE, ...(wantedIds ? { missingIds } : {}) };

  if (format === 'csv') {
    const header = exportFields.map(csvCell).join(',');
    const body = records.map((rec) =>
      exportFields
        .map((f) => {
          const val = rec[f];
          return csvCell(val);
        })
        .join(',')
    );
    return {
      ok: true,
      format: 'csv',
      recordCount: records.length,
      selectedFields: exportFields,
      content: `${[header, ...body].join('\r\n')}\r\n`,
      ...extras,
    };
  }

  return {
    ok: true,
    format: 'json',
    recordCount: records.length,
    selectedFields: exportFields,
    records,
    ...extras,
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

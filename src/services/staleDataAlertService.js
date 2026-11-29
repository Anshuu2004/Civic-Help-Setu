/**
 * src/services/staleDataAlertService.js
 *
 * Stale-Data Alerts with Configurable Verification Windows (#1593).
 *
 * Extends `dataFreshnessTrustService.js` (`TRUST_DISCLAIMER`) and `serviceCatalog.js`:
 *   - Configurable verification windows (`warningDays`, `staleDays`, `criticalDays`) per category
 *   - Deterministic staleness classification (`fresh`, `warning_due_soon`, `stale`, `critical_stale`)
 *   - Keeps Official Verification Windows/Alerts (`official_record`) distinct from Citizen Tips (`citizen_entered`)
 *   - Enforces maintainer/admin authorization on window configuration & re-verification
 *   - Rejects sensitive PII & logs non-PII audit events
 */

import { TRUST_DISCLAIMER } from './dataFreshnessTrustService.js';
import { getAllServices } from './serviceCatalog.js';

export const STALE_ALERTS_STORAGE_KEY = 'civicbridge_stale_data_alerts_v1';

export const DEFAULT_VERIFICATION_WINDOWS = Object.freeze({
  service_guides: {
    category: 'service_guides',
    label: 'Service Guides',
    warningDays: 60,
    staleDays: 90,
    criticalDays: 180,
    jurisdiction: 'Civic Help Setu Platform',
    effectiveDate: '2026-01-01',
    lastVerifiedAt: '2026-02-01',
    provenance: 'official_record',
  },
  office_contacts: {
    category: 'office_contacts',
    label: 'Office Contact Directories',
    warningDays: 45,
    staleDays: 75,
    criticalDays: 120,
    jurisdiction: 'Civic Help Setu Platform',
    effectiveDate: '2026-01-01',
    lastVerifiedAt: '2026-02-01',
    provenance: 'official_record',
  },
  fee_and_deadline_rules: {
    category: 'fee_and_deadline_rules',
    label: 'Fees & Statutory Deadlines',
    warningDays: 30,
    staleDays: 45,
    criticalDays: 90,
    jurisdiction: 'Civic Help Setu Platform',
    effectiveDate: '2026-01-01',
    lastVerifiedAt: '2026-02-01',
    provenance: 'official_record',
  },
});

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
  if (!storage) return { windowOverrides: {}, reverifications: {}, citizenTips: [], auditLog: [] };
  try {
    const raw = storage.getItem(STALE_ALERTS_STORAGE_KEY);
    if (!raw) return { windowOverrides: {}, reverifications: {}, citizenTips: [], auditLog: [] };
    const parsed = JSON.parse(raw);
    return {
      windowOverrides: parsed?.windowOverrides && typeof parsed.windowOverrides === 'object' ? parsed.windowOverrides : {},
      reverifications: parsed?.reverifications && typeof parsed.reverifications === 'object' ? parsed.reverifications : {},
      citizenTips: Array.isArray(parsed?.citizenTips) ? parsed.citizenTips : [],
      auditLog: Array.isArray(parsed?.auditLog) ? parsed.auditLog : [],
    };
  } catch {
    return { windowOverrides: {}, reverifications: {}, citizenTips: [], auditLog: [] };
  }
}

function writeStore(store, storage = getDefaultStorage()) {
  if (!storage) return false;
  storage.setItem(STALE_ALERTS_STORAGE_KEY, JSON.stringify(store));
  return true;
}

function makeId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function listVerificationWindows(storage = getDefaultStorage()) {
  const store = readStore(storage);
  return Object.values(DEFAULT_VERIFICATION_WINDOWS).map((w) => ({
    ...w,
    ...(store.windowOverrides[w.category] || {}),
  }));
}

export function evaluateRecordFreshness({
  record,
  windowConfig = DEFAULT_VERIFICATION_WINDOWS.service_guides,
  nowMs = Date.now(),
}) {
  const verifiedAtStr = record?.lastVerifiedAt || null;
  const verifiedMs = verifiedAtStr ? Date.parse(verifiedAtStr) : NaN;

  if (!verifiedAtStr || Number.isNaN(verifiedMs)) {
    return {
      recordId: record?.id || 'unknown',
      name: record?.name || 'Unnamed Record',
      alertLevel: 'critical_stale',
      ageDays: null,
      verificationStatus: 'UNVERIFIED',
      reason: 'Missing or invalid lastVerifiedAt timestamp',
      provenance: 'official_record',
    };
  }

  const ageDays = Math.max(0, Math.floor((nowMs - verifiedMs) / 86_400_000));
  let alertLevel = 'fresh';
  let reason = 'Within verification window';

  if (ageDays >= windowConfig.criticalDays) {
    alertLevel = 'critical_stale';
    reason = `Age ${ageDays}d exceeds critical threshold (${windowConfig.criticalDays}d)`;
  } else if (ageDays >= windowConfig.staleDays) {
    alertLevel = 'stale';
    reason = `Age ${ageDays}d exceeds stale threshold (${windowConfig.staleDays}d)`;
  } else if (ageDays >= windowConfig.warningDays) {
    alertLevel = 'warning_due_soon';
    reason = `Age ${ageDays}d approaching stale threshold (${windowConfig.staleDays}d)`;
  }

  return {
    recordId: record?.id || 'unknown',
    name: record?.name || 'Unnamed Record',
    alertLevel,
    ageDays,
    lastVerifiedAt: verifiedAtStr,
    verificationStatus: alertLevel === 'critical_stale' || alertLevel === 'stale' ? 'NEEDS_REVERIFICATION' : 'VERIFIED',
    reason,
    provenance: 'official_record',
  };
}

export function scanStaleDataAlerts({
  records = null,
  category = 'service_guides',
  nowMs = Date.now(),
  storage = getDefaultStorage(),
} = {}) {
  const store = readStore(storage);
  const windows = listVerificationWindows(storage);
  const windowConfig = windows.find((w) => w.category === category) || DEFAULT_VERIFICATION_WINDOWS.service_guides;
  const sourceRecords = Array.isArray(records) ? records : getAllServices();

  const evaluated = sourceRecords.map((rec) => {
    const rev = store.reverifications[rec.id];
    const effectiveRecord = rev?.lastVerifiedAt ? { ...rec, lastVerifiedAt: rev.lastVerifiedAt } : rec;
    return evaluateRecordFreshness({ record: effectiveRecord, windowConfig, nowMs });
  });

  const alerts = evaluated.filter((e) => e.alertLevel !== 'fresh');
  return {
    scannedAt: new Date(nowMs).toISOString(),
    category: windowConfig.category,
    windowConfig,
    totalScanned: evaluated.length,
    alertCount: alerts.length,
    alerts,
    citizenTips: store.citizenTips,
    disclaimer: TRUST_DISCLAIMER,
  };
}

export function updateVerificationWindow({
  category,
  actorId,
  role = 'citizen',
  warningDays,
  staleDays,
  criticalDays,
  storage = getDefaultStorage(),
}) {
  if (!actorId) return { ok: false, code: 401, error: 'Authentication required.' };
  if (!['admin', 'maintainer', 'reviewer'].includes(role)) {
    return { ok: false, code: 403, error: 'Only admins or maintainers can configure verification windows.' };
  }
  if (!DEFAULT_VERIFICATION_WINDOWS[category]) {
    return { ok: false, code: 404, error: 'Verification window category not found.' };
  }

  const w = Number(warningDays);
  const s = Number(staleDays);
  const c = Number(criticalDays);
  if (!Number.isFinite(w) || !Number.isFinite(s) || !Number.isFinite(c) || w < 1 || w >= s || s >= c || c > 730) {
    return { ok: false, code: 400, error: 'Windows must satisfy 1 <= warningDays < staleDays < criticalDays <= 730.' };
  }

  const store = readStore(storage);
  store.windowOverrides[category] = {
    warningDays: w,
    staleDays: s,
    criticalDays: c,
    lastVerifiedAt: new Date().toISOString().slice(0, 10),
    updatedBy: actorId,
  };
  store.auditLog.push({
    auditId: makeId('aud'),
    timestamp: new Date().toISOString(),
    actorId,
    role,
    action: 'update_verification_window',
    category,
    warningDays: w,
    staleDays: s,
    criticalDays: c,
  });
  writeStore(store, storage);
  return { ok: true, windowConfig: { ...DEFAULT_VERIFICATION_WINDOWS[category], ...store.windowOverrides[category] } };
}

export function reverifyStaleRecord({
  recordId,
  actorId,
  role = 'citizen',
  sourceUrl = '',
  note = '',
  nowMs = Date.now(),
  storage = getDefaultStorage(),
}) {
  if (!actorId) return { ok: false, code: 401, error: 'Authentication required.' };
  if (!['admin', 'maintainer', 'reviewer'].includes(role)) {
    return { ok: false, code: 403, error: 'Only admins or maintainers can mark a record as re-verified.' };
  }
  if (hasForbiddenPII({ recordId, sourceUrl, note })) {
    return { ok: false, code: 400, error: 'Sensitive PII is forbidden.' };
  }
  if (!recordId || !String(recordId).trim()) {
    return { ok: false, code: 400, error: 'recordId is required.' };
  }

  const store = readStore(storage);
  const verifiedIso = new Date(nowMs).toISOString();
  store.reverifications[recordId] = {
    recordId,
    lastVerifiedAt: verifiedIso,
    sourceUrl: sourceUrl || null,
    note: String(note || '').trim(),
    verifiedBy: actorId,
  };
  store.auditLog.push({
    auditId: makeId('aud'),
    timestamp: verifiedIso,
    actorId,
    role,
    action: 'reverify_record',
    recordId,
  });
  writeStore(store, storage);
  return { ok: true, reverification: store.reverifications[recordId] };
}

export function submitCitizenStalenessTip({
  actorId,
  recordId,
  note,
  storage = getDefaultStorage(),
}) {
  if (!actorId) return { ok: false, code: 401, error: 'Authentication required.' };
  if (hasForbiddenPII({ recordId, note })) {
    return { ok: false, code: 400, error: 'Tips must not contain Aadhaar, PAN, OTPs, or passwords.' };
  }
  if (!recordId || !note || !String(note).trim()) {
    return { ok: false, code: 400, error: 'recordId and note are required.' };
  }

  const store = readStore(storage);
  const tip = {
    tipId: makeId('tip'),
    recordId: String(recordId).trim(),
    note: String(note).trim().slice(0, 280),
    provenance: 'citizen_entered',
    submittedAt: new Date().toISOString(),
  };
  store.citizenTips.unshift(tip);
  writeStore(store, storage);
  return { ok: true, tip };
}

export function getStaleAlertsAuditLog({ actorId, role = 'citizen', storage = getDefaultStorage() }) {
  if (!actorId) return { ok: false, code: 401, error: 'Authentication required.' };
  if (!['admin', 'maintainer', 'reviewer'].includes(role)) {
    return { ok: false, code: 403, error: 'Only admins or maintainers can read the audit log.' };
  }
  const store = readStore(storage);
  return { ok: true, entries: store.auditLog };
}

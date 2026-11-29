/**
 * src/services/privacySafeFeatureAnalyticsService.js
 *
 * Privacy-Safe Analytics for Feature Usage (#1587).
 *
 * Extends `HighCardinalityTelemetryGuardService` (`highCardinalityTelemetryGuardService.js`):
 *   - Strict allowlist of feature keys & event types (no free-text payloads)
 *   - Zero user IDs, IP addresses, or session tokens stored
 *   - Opt-out respect (`optInAnalytics: false` skips recording)
 *   - K-anonymity suppression for low-count buckets (`< kAnonymityThreshold`)
 *   - Enforces `admin` / `maintainer` / `analyst` authorization on summaries & config
 */

import { HighCardinalityTelemetryGuardService } from './highCardinalityTelemetryGuardService.js';

export const PRIVACY_ANALYTICS_STORAGE_KEY = 'civicbridge_privacy_safe_analytics_v1';

export const ALLOWLISTED_FEATURES = Object.freeze([
  'service_search',
  'eligibility_wizard',
  'document_checklist',
  'grievance_evidence',
  'application_tracking',
  'notice_explainer',
  'status_page',
]);

export const ALLOWLISTED_EVENTS = Object.freeze([
  'page_view',
  'workflow_started',
  'workflow_completed',
  'export_triggered',
  'error_encountered',
]);

const telemetryGuard = new HighCardinalityTelemetryGuardService({ maxCardinalityBudget: 50 });

const AADHAAR_RE = /\b\d{4}\s?\d{4}\s?\d{4}\b/;
const PAN_RE = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i;
const SENSITIVE_KEY_RE = /\b(aadhaar|password|otp|biometric|fingerprint|iris|email|phone|userId|ip)\b/i;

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
  if (!storage) return { counters: {}, config: { enabled: true, kAnonymityThreshold: 5 }, auditLog: [] };
  try {
    const raw = storage.getItem(PRIVACY_ANALYTICS_STORAGE_KEY);
    if (!raw) return { counters: {}, config: { enabled: true, kAnonymityThreshold: 5 }, auditLog: [] };
    const parsed = JSON.parse(raw);
    return {
      counters: parsed?.counters && typeof parsed.counters === 'object' ? parsed.counters : {},
      config: parsed?.config && typeof parsed.config === 'object'
        ? parsed.config
        : { enabled: true, kAnonymityThreshold: 5 },
      auditLog: Array.isArray(parsed?.auditLog) ? parsed.auditLog : [],
    };
  } catch {
    return { counters: {}, config: { enabled: true, kAnonymityThreshold: 5 }, auditLog: [] };
  }
}

function writeStore(store, storage = getDefaultStorage()) {
  if (!storage) return false;
  storage.setItem(PRIVACY_ANALYTICS_STORAGE_KEY, JSON.stringify(store));
  return true;
}

export function recordFeatureUsageEvent({
  featureKey,
  eventType,
  coarseRegion = 'all',
  optInAnalytics = true,
  storage = getDefaultStorage(),
} = {}) {
  if (!optInAnalytics) {
    return { ok: true, recorded: false, reason: 'analytics_opted_out' };
  }
  if (hasForbiddenPII({ featureKey, eventType, coarseRegion })) {
    return { ok: false, code: 400, error: 'Analytics events must not contain PII or user identifiers.' };
  }
  if (!ALLOWLISTED_FEATURES.includes(featureKey)) {
    return { ok: false, code: 400, error: `Unknown featureKey: ${featureKey}` };
  }
  if (!ALLOWLISTED_EVENTS.includes(eventType)) {
    return { ok: false, code: 400, error: `Unknown eventType: ${eventType}` };
  }

  const store = readStore(storage);
  if (!store.config.enabled) {
    return { ok: true, recorded: false, reason: 'analytics_disabled_by_config' };
  }

  const safeRegion = telemetryGuard.sanitizeLabelValue('region', coarseRegion || 'all');
  const day = new Date().toISOString().slice(0, 10);
  const bucketKey = `${day}|${featureKey}|${eventType}|${safeRegion}`;

  store.counters[bucketKey] = (store.counters[bucketKey] || 0) + 1;
  writeStore(store, storage);

  return {
    ok: true,
    recorded: true,
    bucketKey,
    count: store.counters[bucketKey],
    provenance: 'official_record',
  };
}

export function getFeatureUsageSummary({
  actorId,
  role = 'citizen',
  enforceKAnonymity = true,
  storage = getDefaultStorage(),
} = {}) {
  if (!actorId) return { ok: false, code: 401, error: 'Authentication required.' };
  if (!['admin', 'maintainer', 'analyst'].includes(role)) {
    return { ok: false, code: 403, error: 'Admin, maintainer, or analyst role required to inspect feature usage aggregates.' };
  }

  const store = readStore(storage);
  const threshold = Number(store.config.kAnonymityThreshold || 5);
  const buckets = [];
  let suppressedBuckets = 0;

  for (const [key, count] of Object.entries(store.counters)) {
    const [date, featureKey, eventType, coarseRegion] = key.split('|');
    if (enforceKAnonymity && count < threshold) {
      suppressedBuckets += 1;
      continue;
    }
    buckets.push({ date, featureKey, eventType, coarseRegion, count });
  }

  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    config: store.config,
    suppressedBuckets,
    buckets,
  };
}

export function updateAnalyticsConfig({
  actorId,
  role = 'citizen',
  enabled = true,
  kAnonymityThreshold = 5,
  storage = getDefaultStorage(),
}) {
  if (!actorId) return { ok: false, code: 401, error: 'Authentication required.' };
  if (!['admin', 'maintainer'].includes(role)) {
    return { ok: false, code: 403, error: 'Only admins or maintainers can update analytics configuration.' };
  }
  const threshold = Number(kAnonymityThreshold);
  if (!Number.isInteger(threshold) || threshold < 1 || threshold > 100) {
    return { ok: false, code: 400, error: 'kAnonymityThreshold must be an integer between 1 and 100.' };
  }

  const store = readStore(storage);
  store.config = { enabled: Boolean(enabled), kAnonymityThreshold: threshold };
  store.auditLog.push({
    auditId: `aud-${Date.now().toString(36)}`,
    timestamp: new Date().toISOString(),
    actorId,
    role,
    action: 'update_analytics_config',
    enabled: store.config.enabled,
    kAnonymityThreshold: threshold,
  });
  writeStore(store, storage);
  return { ok: true, config: store.config };
}

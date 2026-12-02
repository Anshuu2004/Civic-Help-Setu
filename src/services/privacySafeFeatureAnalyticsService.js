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

export const ALLOWLISTED_WORKFLOW_STEPS = Object.freeze({
  certificate_readiness: ['select_type', 'select_jurisdiction', 'check_documents', 'print_checklist'],
  grievance_sla_planner: ['select_portal', 'enter_dates', 'review_escalation', 'export_plan'],
  birth_death_correction: ['classify_change', 'select_registrar', 'build_chronology', 'print_packet'],
  pension_life_certificate: ['select_pathway', 'choose_channel', 'review_checklist', 'save_reminder']
});

const PROHIBITED_TRACKING_KEY_RE = /\b(sessionId|session_id|sessionReplay|session_replay|domSnapshot|mouseEvents|keystrokes|deviceId|device_id|cookie|fingerprint|userId|user_id|ip|email|phone|aadhaar|pan|otp|password)\b/i;

export function hasProhibitedTrackingPayload(payload) {
  if (!payload || typeof payload !== 'object') return false;
  if (hasForbiddenPII(payload)) return true;
  for (const [k, v] of Object.entries(payload)) {
    if (PROHIBITED_TRACKING_KEY_RE.test(k) && v !== undefined && v !== null && String(v).trim() !== '') {
      return true;
    }
    if (v && typeof v === 'object' && hasProhibitedTrackingPayload(v)) {
      return true;
    }
  }
  return false;
}

export function authorizeAnalyticsMaintainer(actor) {
  if (!actor || !actor.userId) {
    return { allowed: false, reason: 'authentication_required' };
  }
  const role = String(actor.role || '').toLowerCase();
  if (!['maintainer', 'analyst', 'admin'].includes(role)) {
    return { allowed: false, reason: 'insufficient_role' };
  }
  return { allowed: true };
}

export class WorkflowCompletionAnalyticsService {
  constructor({ minCohortThreshold = 10, retentionDays = 30 } = {}) {
    this.minCohortThreshold = minCohortThreshold;
    this.retentionDays = retentionDays;
    // Map key: `${dateKey}::${workflowKey}::${stepKey}` -> { entered, completed, abandoned }
    this.buckets = new Map();
    this.auditLog = [];
  }

  recordStepEvent({
    workflowKey,
    stepKey,
    outcome = 'entered',
    optInAnalytics = true,
    extra = null,
    nowMs = Date.now()
  }) {
    if (optInAnalytics === false) {
      return { ok: true, recorded: false, reason: 'opted_out' };
    }
    if (extra && hasProhibitedTrackingPayload(extra)) {
      return {
        ok: false,
        code: 400,
        error: 'prohibited_tracking_or_identifier',
        message: 'Identifiers and session replay payloads are strictly prohibited.'
      };
    }
    const allowedSteps = ALLOWLISTED_WORKFLOW_STEPS[workflowKey];
    if (!allowedSteps || !allowedSteps.includes(stepKey)) {
      return {
        ok: false,
        code: 400,
        error: 'invalid_workflow_or_step',
        message: 'Only allowlisted workflowKey and stepKey values are accepted.'
      };
    }
    if (!['entered', 'completed', 'abandoned'].includes(outcome)) {
      return {
        ok: false,
        code: 400,
        error: 'invalid_outcome',
        message: 'outcome must be entered, completed, or abandoned.'
      };
    }

    const dateKey = new Date(nowMs).toISOString().slice(0, 10);
    const key = `${dateKey}::${workflowKey}::${stepKey}`;
    const bucket = this.buckets.get(key) || {
      dateKey,
      workflowKey,
      stepKey,
      entered: 0,
      completed: 0,
      abandoned: 0
    };
    bucket[outcome] += 1;
    this.buckets.set(key, bucket);

    return { ok: true, recorded: true };
  }

  purgeExpiredBuckets(nowMs = Date.now()) {
    const cutoffMs = nowMs - this.retentionDays * 24 * 60 * 60 * 1000;
    let purgedCount = 0;
    for (const [key, bucket] of this.buckets.entries()) {
      const bucketMs = new Date(`${bucket.dateKey}T00:00:00Z`).getTime();
      if (bucketMs < cutoffMs) {
        this.buckets.delete(key);
        purgedCount += 1;
      }
    }
    return purgedCount;
  }

  getStepCompletionSummary({ workflowKey = 'all', actor, nowMs = Date.now() } = {}) {
    const auth = authorizeAnalyticsMaintainer(actor);
    if (!auth.allowed) {
      return {
        ok: false,
        code: auth.reason === 'authentication_required' ? 401 : 403,
        error: auth.reason
      };
    }

    this.purgeExpiredBuckets(nowMs);

    // Aggregate across retained dates per (workflowKey, stepKey)
    const grouped = new Map();
    for (const bucket of this.buckets.values()) {
      if (workflowKey !== 'all' && bucket.workflowKey !== workflowKey) continue;
      const gKey = `${bucket.workflowKey}::${bucket.stepKey}`;
      const agg = grouped.get(gKey) || {
        workflowKey: bucket.workflowKey,
        stepKey: bucket.stepKey,
        entered: 0,
        completed: 0,
        abandoned: 0
      };
      agg.entered += bucket.entered;
      agg.completed += bucket.completed;
      agg.abandoned += bucket.abandoned;
      grouped.set(gKey, agg);
    }

    const steps = [];
    let suppressedCount = 0;

    for (const agg of grouped.values()) {
      const totalObserved = Math.max(agg.entered, agg.completed + agg.abandoned);
      if (totalObserved < this.minCohortThreshold) {
        suppressedCount += 1;
        steps.push({
          workflowKey: agg.workflowKey,
          stepKey: agg.stepKey,
          suppressed: true,
          reason: `Suppressed: cohort size < ${this.minCohortThreshold}`,
          entered: null,
          completed: null,
          abandoned: null,
          completionRatePercent: null,
          abandonmentRatePercent: null
        });
      } else {
        const completionRatePercent = Math.round((agg.completed / totalObserved) * 100);
        const abandonmentRatePercent = Math.round((agg.abandoned / totalObserved) * 100);
        steps.push({
          workflowKey: agg.workflowKey,
          stepKey: agg.stepKey,
          suppressed: false,
          entered: agg.entered,
          completed: agg.completed,
          abandoned: agg.abandoned,
          completionRatePercent,
          abandonmentRatePercent
        });
      }
    }

    return {
      ok: true,
      minCohortThreshold: this.minCohortThreshold,
      retentionDays: this.retentionDays,
      suppressedCount,
      steps
    };
  }

  updatePolicy({ minCohortThreshold, retentionDays, actor }) {
    const auth = authorizeAnalyticsMaintainer(actor);
    if (!auth.allowed) {
      return {
        ok: false,
        code: auth.reason === 'authentication_required' ? 401 : 403,
        error: auth.reason
      };
    }
    if (String(actor.role).toLowerCase() === 'analyst') {
      return { ok: false, code: 403, error: 'only_admin_or_maintainer_can_update_policy' };
    }
    const cohort = Number(minCohortThreshold ?? this.minCohortThreshold);
    const retention = Number(retentionDays ?? this.retentionDays);
    if (!Number.isInteger(cohort) || cohort < 5 || cohort > 500) {
      return { ok: false, code: 400, error: 'minCohortThreshold must be an integer between 5 and 500.' };
    }
    if (!Number.isInteger(retention) || retention < 1 || retention > 90) {
      return { ok: false, code: 400, error: 'retentionDays must be an integer between 1 and 90.' };
    }
    this.minCohortThreshold = cohort;
    this.retentionDays = retention;
    this.auditLog.unshift({
      auditId: `wfa_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      action: 'workflow_analytics_policy_updated',
      minCohortThreshold: cohort,
      retentionDays: retention,
      actorRole: actor.role,
      timestamp: new Date().toISOString()
    });
    return { ok: true, minCohortThreshold: cohort, retentionDays: retention };
  }

  getAuditLog() {
    return [...this.auditLog];
  }
}

export const workflowCompletionAnalyticsService = new WorkflowCompletionAnalyticsService();

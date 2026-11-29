/**
 * src/services/performanceBudgetService.js
 *
 * Application Performance Budget and Regression Checks (#1588).
 *
 * Extends `SLO_TIER` (`featureAvailabilitySloService.js`):
 *   - Declarative budgets for bundle sizes, API P95 latency, LCP, and CLS
 *   - Regression detection against both absolute budgets and baseline measurements
 *   - Enforces `admin` / `maintainer` role authorization on budget updates & audit logs
 *   - Rejects sensitive PII and records non-PII audit events
 */

import { SLO_TIER } from './featureAvailabilitySloService.js';

export const PERFORMANCE_BUDGET_STORAGE_KEY = 'civicbridge_performance_budgets_v1';

export const DEFAULT_PERFORMANCE_BUDGETS = Object.freeze({
  initial_bundle_gzip_kb: {
    metricId: 'initial_bundle_gzip_kb',
    label: 'Initial Bundle Size (gzip)',
    unit: 'kB',
    maxBudget: 260,
    warningRatio: 0.9,
    provenance: 'official_record',
  },
  route_chunk_gzip_kb: {
    metricId: 'route_chunk_gzip_kb',
    label: 'Route Chunk Size (gzip)',
    unit: 'kB',
    maxBudget: 120,
    warningRatio: 0.85,
    provenance: 'official_record',
  },
  api_p95_latency_ms: {
    metricId: 'api_p95_latency_ms',
    label: 'Tier-1 API P95 Latency',
    unit: 'ms',
    maxBudget: SLO_TIER.TIER_1_CRITICAL.targetP95LatencyMs,
    warningRatio: 0.85,
    provenance: 'official_record',
  },
  lcp_ms: {
    metricId: 'lcp_ms',
    label: 'Largest Contentful Paint (LCP)',
    unit: 'ms',
    maxBudget: 2500,
    warningRatio: 0.85,
    provenance: 'official_record',
  },
  cls_score: {
    metricId: 'cls_score',
    label: 'Cumulative Layout Shift (CLS)',
    unit: 'score',
    maxBudget: 0.1,
    warningRatio: 0.8,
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
  if (!storage) return { budgetOverrides: {}, auditLog: [] };
  try {
    const raw = storage.getItem(PERFORMANCE_BUDGET_STORAGE_KEY);
    if (!raw) return { budgetOverrides: {}, auditLog: [] };
    const parsed = JSON.parse(raw);
    return {
      budgetOverrides: parsed?.budgetOverrides && typeof parsed.budgetOverrides === 'object' ? parsed.budgetOverrides : {},
      auditLog: Array.isArray(parsed?.auditLog) ? parsed.auditLog : [],
    };
  } catch {
    return { budgetOverrides: {}, auditLog: [] };
  }
}

function writeStore(store, storage = getDefaultStorage()) {
  if (!storage) return false;
  storage.setItem(PERFORMANCE_BUDGET_STORAGE_KEY, JSON.stringify(store));
  return true;
}

export function listPerformanceBudgets(storage = getDefaultStorage()) {
  const store = readStore(storage);
  return Object.values(DEFAULT_PERFORMANCE_BUDGETS).map((b) => ({
    ...b,
    ...(store.budgetOverrides[b.metricId] || {}),
  }));
}

export function evaluatePerformanceRegression({
  measurements = {},
  baselineMeasurements = {},
  storage = getDefaultStorage(),
} = {}) {
  if (hasForbiddenPII({ measurements, baselineMeasurements })) {
    return { ok: false, code: 400, error: 'Measurements must not contain sensitive PII.' };
  }
  if (!measurements || typeof measurements !== 'object' || Object.keys(measurements).length === 0) {
    return { ok: false, code: 400, error: 'At least one performance measurement is required.' };
  }

  const budgets = Object.fromEntries(listPerformanceBudgets(storage).map((b) => [b.metricId, b]));
  const checks = [];

  for (const [metricId, rawVal] of Object.entries(measurements)) {
    const val = Number(rawVal);
    if (!Number.isFinite(val) || val < 0) {
      return { ok: false, code: 400, error: `Invalid non-negative measurement for ${metricId}.` };
    }
    const budget = budgets[metricId];
    if (!budget) {
      checks.push({
        metricId,
        label: metricId,
        measuredValue: val,
        maxBudget: null,
        status: 'warning',
        regressionDetected: false,
        reason: 'No official budget configured for metric (UNVERIFIED)',
        provenance: 'citizen_entered',
      });
      continue;
    }

    const baseline = baselineMeasurements[metricId] !== undefined ? Number(baselineMeasurements[metricId]) : null;
    const baselineDeltaPct = baseline && baseline > 0 ? Number((((val - baseline) / baseline) * 100).toFixed(1)) : null;
    const exceedsBudget = val > budget.maxBudget;
    const regressedVsBaseline = baselineDeltaPct !== null && baselineDeltaPct > 15;
    const nearBudget = val >= budget.maxBudget * budget.warningRatio;

    let status = 'pass';
    let reason = `Within budget (${val} <= ${budget.maxBudget} ${budget.unit})`;
    if (exceedsBudget) {
      status = 'fail';
      reason = `Exceeded budget (${val} > ${budget.maxBudget} ${budget.unit})`;
    } else if (regressedVsBaseline) {
      status = 'fail';
      reason = `Regressed by +${baselineDeltaPct}% vs baseline (> 15% threshold)`;
    } else if (nearBudget) {
      status = 'warning';
      reason = `Approaching budget (${val} >= ${Math.round(budget.warningRatio * 100)}% of ${budget.maxBudget} ${budget.unit})`;
    }

    checks.push({
      metricId,
      label: budget.label,
      unit: budget.unit,
      measuredValue: val,
      maxBudget: budget.maxBudget,
      baselineDeltaPct,
      status,
      regressionDetected: exceedsBudget || regressedVsBaseline,
      reason,
      provenance: 'official_record',
    });
  }

  const failCount = checks.filter((c) => c.status === 'fail').length;
  const warningCount = checks.filter((c) => c.status === 'warning').length;
  const gateStatus = failCount > 0 ? 'blocked' : warningCount > 0 ? 'warning' : 'passed';

  return {
    ok: true,
    checkedAt: new Date().toISOString(),
    gateStatus,
    failCount,
    warningCount,
    checks,
  };
}

export function updatePerformanceBudget({
  metricId,
  actorId,
  role = 'citizen',
  maxBudget,
  warningRatio = 0.85,
  storage = getDefaultStorage(),
}) {
  if (!actorId) return { ok: false, code: 401, error: 'Authentication required.' };
  if (!['admin', 'maintainer'].includes(role)) {
    return { ok: false, code: 403, error: 'Only admins or maintainers can update performance budgets.' };
  }
  if (!DEFAULT_PERFORMANCE_BUDGETS[metricId]) {
    return { ok: false, code: 404, error: 'Performance budget metric not found.' };
  }
  const budgetNum = Number(maxBudget);
  const ratioNum = Number(warningRatio);
  if (!Number.isFinite(budgetNum) || budgetNum <= 0 || !Number.isFinite(ratioNum) || ratioNum <= 0 || ratioNum >= 1) {
    return { ok: false, code: 400, error: 'maxBudget must be > 0 and warningRatio must be in (0, 1).' };
  }

  const store = readStore(storage);
  store.budgetOverrides[metricId] = {
    maxBudget: budgetNum,
    warningRatio: ratioNum,
    updatedBy: actorId,
    updatedAt: new Date().toISOString(),
  };
  store.auditLog.push({
    auditId: `aud-${Date.now().toString(36)}`,
    timestamp: new Date().toISOString(),
    actorId,
    role,
    action: 'update_performance_budget',
    metricId,
    maxBudget: budgetNum,
  });
  writeStore(store, storage);
  return { ok: true, budget: { ...DEFAULT_PERFORMANCE_BUDGETS[metricId], ...store.budgetOverrides[metricId] } };
}

export function getPerformanceBudgetAuditLog({ actorId, role = 'citizen', storage = getDefaultStorage() }) {
  if (!actorId) return { ok: false, code: 401, error: 'Authentication required.' };
  if (!['admin', 'maintainer'].includes(role)) {
    return { ok: false, code: 403, error: 'Only admins or maintainers can read audit logs.' };
  }
  const store = readStore(storage);
  return { ok: true, entries: store.auditLog };
}

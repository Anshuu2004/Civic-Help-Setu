/**
 * src/services/recommendationFeedbackLoopService.js
 *
 * Civic-Service Recommendation Feedback Loop (#1590).
 *
 * Extends `recommendationEngine.js` (`RECOMMENDATION_DISCLAIMER`, `INTENT_MAPPINGS`):
 *   - Collects privacy-safe citizen feedback on service recommendations (`citizen_entered`)
 *   - Aggregates signals without auto-modifying official rules
 *   - Generates bounded, human-reviewed adjustment proposals (`[-0.15, +0.15]`)
 *   - Enforces `admin` / `reviewer` / `maintainer` authorization on approvals & audit logs
 *   - Rejects sensitive PII (Aadhaar, PAN, OTPs, passwords, biometrics)
 */

import { RECOMMENDATION_DISCLAIMER, INTENT_MAPPINGS } from './recommendationEngine.js';

export const FEEDBACK_LOOP_STORAGE_KEY = 'civicbridge_recommendation_feedback_loop_v1';

export const VALID_FEEDBACK_OUTCOMES = Object.freeze([
  'helpful',
  'not_relevant',
  'wrong_jurisdiction',
  'outdated_prerequisites',
]);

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
  if (!storage) return { feedback: [], adjustments: {}, auditLog: [] };
  try {
    const raw = storage.getItem(FEEDBACK_LOOP_STORAGE_KEY);
    if (!raw) return { feedback: [], adjustments: {}, auditLog: [] };
    const parsed = JSON.parse(raw);
    return {
      feedback: Array.isArray(parsed?.feedback) ? parsed.feedback : [],
      adjustments: parsed?.adjustments && typeof parsed.adjustments === 'object' ? parsed.adjustments : {},
      auditLog: Array.isArray(parsed?.auditLog) ? parsed.auditLog : [],
    };
  } catch {
    return { feedback: [], adjustments: {}, auditLog: [] };
  }
}

function writeStore(store, storage = getDefaultStorage()) {
  if (!storage) return false;
  storage.setItem(FEEDBACK_LOOP_STORAGE_KEY, JSON.stringify(store));
  return true;
}

function makeId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function submitRecommendationFeedback({
  actorId,
  serviceId,
  intent = '',
  outcome,
  note = '',
  storage = getDefaultStorage(),
}) {
  if (!actorId) return { ok: false, code: 401, error: 'Authentication required.' };
  if (hasForbiddenPII({ serviceId, intent, note })) {
    return { ok: false, code: 400, error: 'Feedback must not contain Aadhaar, PAN, OTPs, or passwords.' };
  }
  if (!serviceId || !String(serviceId).trim()) {
    return { ok: false, code: 400, error: 'serviceId is required.' };
  }
  if (!VALID_FEEDBACK_OUTCOMES.includes(outcome)) {
    return { ok: false, code: 400, error: 'Invalid feedback outcome.' };
  }

  const store = readStore(storage);
  const entry = {
    feedbackId: makeId('fb'),
    serviceId: String(serviceId).trim(),
    intent: String(intent || '').trim(),
    outcome,
    note: String(note || '').trim().slice(0, 280),
    provenance: 'citizen_entered',
    submittedAt: new Date().toISOString(),
  };

  store.feedback.unshift(entry);
  writeStore(store, storage);
  return { ok: true, entry };
}

export function getFeedbackLoopSummary({ serviceId = null, storage = getDefaultStorage() } = {}) {
  const store = readStore(storage);
  const filtered = serviceId
    ? store.feedback.filter((f) => f.serviceId === serviceId)
    : store.feedback;

  const byService = {};
  for (const item of filtered) {
    if (!byService[item.serviceId]) {
      byService[item.serviceId] = {
        serviceId: item.serviceId,
        total: 0,
        helpful: 0,
        negative: 0,
        outcomes: {},
      };
    }
    const bucket = byService[item.serviceId];
    bucket.total += 1;
    if (item.outcome === 'helpful') bucket.helpful += 1;
    else bucket.negative += 1;
    bucket.outcomes[item.outcome] = (bucket.outcomes[item.outcome] || 0) + 1;
  }

  const aggregates = Object.values(byService).map((b) => {
    const helpfulRate = b.total > 0 ? Number((b.helpful / b.total).toFixed(2)) : 0;
    const needsReview = b.negative >= 2 && helpfulRate < 0.5;
    return {
      ...b,
      helpfulRate,
      needsReview,
      suggestedAction: needsReview
        ? 'Flagged for human reviewer: inspect jurisdiction/intent mapping'
        : 'Within normal feedback range',
      approvedAdjustment: store.adjustments[b.serviceId] || null,
      provenance: 'ai_suggestion',
    };
  });

  return {
    generatedAt: new Date().toISOString(),
    totalFeedbackCount: filtered.length,
    knownIntents: Object.keys(INTENT_MAPPINGS),
    aggregates,
    recentFeedback: filtered.slice(0, 15),
    disclaimer: RECOMMENDATION_DISCLAIMER,
  };
}

export function reviewFeedbackAdjustment({
  actorId,
  role = 'citizen',
  serviceId,
  decision = 'approved',
  weightDelta = 0,
  note = '',
  storage = getDefaultStorage(),
}) {
  if (!actorId) return { ok: false, code: 401, error: 'Authentication required.' };
  if (!['admin', 'reviewer', 'maintainer'].includes(role)) {
    return { ok: false, code: 403, error: 'Only admins, reviewers, or maintainers can approve ranking adjustments.' };
  }
  if (hasForbiddenPII({ serviceId, note })) {
    return { ok: false, code: 400, error: 'Sensitive PII is forbidden.' };
  }
  if (!serviceId || !String(serviceId).trim()) {
    return { ok: false, code: 400, error: 'serviceId is required.' };
  }
  const delta = Number(weightDelta);
  if (!Number.isFinite(delta) || delta < -0.15 || delta > 0.15) {
    return { ok: false, code: 400, error: 'weightDelta must be bounded between -0.15 and +0.15.' };
  }
  if (!['approved', 'rejected'].includes(decision)) {
    return { ok: false, code: 400, error: 'decision must be approved or rejected.' };
  }

  const store = readStore(storage);
  const adjustment = {
    serviceId: String(serviceId).trim(),
    decision,
    weightDelta: decision === 'approved' ? Number(delta.toFixed(3)) : 0,
    note: String(note || '').trim(),
    reviewedBy: actorId,
    reviewedAt: new Date().toISOString(),
    provenance: 'official_record',
  };

  store.adjustments[adjustment.serviceId] = adjustment;
  store.auditLog.push({
    auditId: makeId('aud'),
    timestamp: adjustment.reviewedAt,
    actorId,
    role,
    action: 'review_feedback_adjustment',
    serviceId: adjustment.serviceId,
    decision,
    weightDelta: adjustment.weightDelta,
  });
  writeStore(store, storage);
  return { ok: true, adjustment };
}

export function getFeedbackAuditLog({ actorId, role = 'citizen', storage = getDefaultStorage() }) {
  if (!actorId) return { ok: false, code: 401, error: 'Authentication required.' };
  if (!['admin', 'reviewer', 'maintainer'].includes(role)) {
    return { ok: false, code: 403, error: 'Only admins, reviewers, or maintainers can read audit logs.' };
  }
  const store = readStore(storage);
  return { ok: true, entries: store.auditLog };
}

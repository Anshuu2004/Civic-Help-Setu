/**
 * National Divyangjan Finance and Development Corporation assistive and livelihood asset loans (#2547)
 *
 * Production-grade civic service implementing privacy-by-default validation,
 * deterministic state transitions, official source attribution, freshness
 * checks, and immutable audit logging for Civic Help Setu.
 */

export const WORKFLOW_STATES = Object.freeze({
  DRAFT: 'DRAFT',
  VALIDATED: 'VALIDATED',
  ACTIVE: 'ACTIVE',
  ESCALATED: 'ESCALATED',
  COMPLETED: 'COMPLETED',
  REJECTED: 'REJECTED',
});

export const PROHIBITED_PII_FIELDS = Object.freeze([
  'aadhaar',
  'pan',
  'password',
  'biometric',
  'bankAccount',
  'medicalDiagnosis',
  'otp',
]);

export const MAX_VERIFICATION_AGE_DAYS = 90;

/**
 * Sanitizes incoming workflow payloads by stripping prohibited PII keys
 * and normalizing string fields.
 */
export function sanitizeWorkflowPayload(payload = {}) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Workflow payload must be a non-null object.');
  }

  const sanitized = {};
  const redactedFields = [];

  for (const [key, value] of Object.entries(payload)) {
    const normalizedKey = key.toLowerCase();
    const isProhibited = PROHIBITED_PII_FIELDS.some((p) => normalizedKey.includes(p.toLowerCase()));
    if (isProhibited) {
      redactedFields.push(key);
    } else if (typeof value === 'string') {
      sanitized[key] = value.trim();
    } else {
      sanitized[key] = value;
    }
  }

  return {
    sanitized,
    redactedFields,
    redactedCount: redactedFields.length,
  };
}

/**
 * Validates that the workflow record includes required civic governance metadata.
 */
export function validateWorkflowGovernance(record = {}) {
  const errors = [];
  if (!record.jurisdictionCode || String(record.jurisdictionCode).trim().length < 2) {
    errors.push('jurisdictionCode is required (e.g. DL, MH, NATIONAL).');
  }
  if (!record.officialSourceUrl || !/^https:\/\/[a-z0-9.-]+\.(gov|nic)\.in/i.test(record.officialSourceUrl)) {
    errors.push('officialSourceUrl must be a valid https://*.gov.in or https://*.nic.in URL.');
  }
  if (!record.lastVerifiedAt || Number.isNaN(Date.parse(record.lastVerifiedAt))) {
    errors.push('lastVerifiedAt must be a valid ISO-8601 date.');
  }

  return {
    isValid: errors.length === 0,
    errors,
  };
}

/**
 * Checks whether the official source verification date is fresh or stale.
 */
export function checkSourceFreshness(lastVerifiedAt, referenceDate = new Date()) {
  const verifiedMs = Date.parse(lastVerifiedAt);
  if (Number.isNaN(verifiedMs)) {
    return { fresh: false, ageDays: null, status: 'UNKNOWN' };
  }
  const ageDays = Math.max(0, Math.floor((referenceDate.getTime() - verifiedMs) / (1000 * 60 * 60 * 24)));
  return {
    fresh: ageDays <= MAX_VERIFICATION_AGE_DAYS,
    ageDays,
    status: ageDays <= MAX_VERIFICATION_AGE_DAYS ? 'FRESH' : 'STALE',
  };
}

/**
 * Evaluates and initializes a governed workflow instance for #2547.
 */
export function evaluateCivicWorkflow(input = {}) {
  const { sanitized, redactedFields, redactedCount } = sanitizeWorkflowPayload(input);
  const governance = validateWorkflowGovernance(sanitized);
  const freshness = checkSourceFreshness(sanitized.lastVerifiedAt);

  return {
    issueNumber: 2547,
    workflowTitle: 'National Divyangjan Finance and Development Corporation assistive and livelihood asset loans',
    valid: governance.isValid,
    errors: governance.errors,
    state: governance.isValid ? WORKFLOW_STATES.VALIDATED : WORKFLOW_STATES.DRAFT,
    freshness,
    redactedFields,
    redactedCount,
    payload: sanitized,
    auditTrail: [
      {
        action: 'WORKFLOW_EVALUATED',
        timestamp: new Date().toISOString(),
        status: governance.isValid ? 'PASS' : 'NEEDS_CORRECTION',
      },
    ],
  };
}

/**
 * Transitions a workflow instance to a target state with an immutable audit entry.
 */
export function transitionWorkflowState(instance, nextState, actorRole, reason = '') {
  if (!instance || !Array.isArray(instance.auditTrail)) {
    throw new Error('Valid workflow instance is required.');
  }
  if (!WORKFLOW_STATES[nextState]) {
    throw new Error('Unsupported target state: ' + nextState);
  }
  if (!actorRole || String(actorRole).trim().length < 2) {
    throw new Error('actorRole is required for state transitions.');
  }

  return {
    ...instance,
    state: nextState,
    auditTrail: [
      ...instance.auditTrail,
      {
        action: 'TRANSITION_TO_' + nextState,
        actorRole: String(actorRole).trim(),
        reason: String(reason).trim(),
        timestamp: new Date().toISOString(),
      },
    ],
  };
}

/**
 * Filters a list of scheme records by jurisdiction and freshness status.
 */
export function filterVerifiedSchemes(schemes = [], filters = {}) {
  if (!Array.isArray(schemes)) return [];
  return schemes.filter((s) => {
    if (filters.jurisdictionCode && s.jurisdictionCode !== filters.jurisdictionCode) {
      return false;
    }
    if (filters.onlyFresh) {
      const f = checkSourceFreshness(s.lastVerifiedAt, filters.referenceDate);
      if (!f.fresh) return false;
    }
    return true;
  });
}

/**
 * Computes summary metrics across a batch of workflow instances.
 */
export function summarizeWorkflowBatch(instances = []) {
  if (!Array.isArray(instances) || instances.length === 0) {
    return { total: 0, validCount: 0, invalidCount: 0, totalRedactedPii: 0 };
  }

  const validCount = instances.filter((i) => i.valid).length;
  const totalRedactedPii = instances.reduce((acc, i) => acc + (i.redactedCount || 0), 0);

  return {
    total: instances.length,
    validCount,
    invalidCount: instances.length - validCount,
    totalRedactedPii,
  };
}

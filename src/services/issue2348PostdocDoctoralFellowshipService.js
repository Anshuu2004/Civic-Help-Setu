/**
 * National: Postdoctoral and doctoral fellowship eligibility, host-institute rules and renewal guide (#2348)
 *
 * Production-grade civic scholarship guidance service implementing privacy-by-default
 * validation, deterministic state transitions, official source attribution,
 * and immutable audit logging for Civic Help Setu.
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
]);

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
 * Evaluates and initializes a governed workflow instance for #2348.
 */
export function evaluateCivicWorkflow(input = {}) {
  const { sanitized, redactedFields, redactedCount } = sanitizeWorkflowPayload(input);
  const governance = validateWorkflowGovernance(sanitized);

  return {
    issueNumber: 2348,
    workflowTitle: 'National: Postdoctoral and doctoral fellowship eligibility, host-institute rules and renewal guide',
    valid: governance.isValid,
    errors: governance.errors,
    state: governance.isValid ? WORKFLOW_STATES.VALIDATED : WORKFLOW_STATES.DRAFT,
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

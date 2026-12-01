/**
 * Civic Platform Tenant & Jurisdiction Isolation Service (#1901)
 *
 * Enforces strict tenant and state/municipal jurisdiction boundaries across
 * civic service queries, draft records, and administrative exports. Prevents
 * cross-tenant data leakage and validates jurisdiction-scoped access tokens.
 */

export const ISOLATION_DECISIONS = Object.freeze({
  ALLOW: 'ALLOW',
  DENY_TENANT_MISMATCH: 'DENY_TENANT_MISMATCH',
  DENY_JURISDICTION_MISMATCH: 'DENY_JURISDICTION_MISMATCH',
  DENY_MISSING_CONTEXT: 'DENY_MISSING_CONTEXT',
});

/**
 * Validates that an actor's session context contains required tenant and jurisdiction scope.
 */
export function validateIsolationContext(context) {
  const errors = [];
  if (!context || typeof context !== 'object') {
    return { isValid: false, errors: ['Isolation context must be an object.'] };
  }
  if (!context.tenantId || String(context.tenantId).trim().length < 2) {
    errors.push('Missing or invalid tenantId in isolation context.');
  }
  if (!context.jurisdictionCode || String(context.jurisdictionCode).trim().length < 2) {
    errors.push('Missing or invalid jurisdictionCode in isolation context.');
  }
  return { isValid: errors.length === 0, errors };
}

/**
 * Evaluates whether a requested resource is accessible under the given tenant & jurisdiction context.
 */
export function evaluateTenantJurisdictionAccess(context, resource) {
  const ctxCheck = validateIsolationContext(context);
  if (!ctxCheck.isValid || !resource || typeof resource !== 'object') {
    return {
      allowed: false,
      decision: ISOLATION_DECISIONS.DENY_MISSING_CONTEXT,
      reason: ctxCheck.errors.join('; ') || 'Resource metadata is missing.',
    };
  }

  const reqTenant = String(context.tenantId).trim().toLowerCase();
  const resTenant = String(resource.tenantId || '').trim().toLowerCase();

  if (!resTenant || reqTenant !== resTenant) {
    return {
      allowed: false,
      decision: ISOLATION_DECISIONS.DENY_TENANT_MISMATCH,
      reason: `Tenant mismatch: context "${context.tenantId}" cannot access "${resource.tenantId || 'unknown'}".`,
    };
  }

  const reqJurisdiction = String(context.jurisdictionCode).trim().toUpperCase();
  const resJurisdiction = String(resource.jurisdictionCode || '').trim().toUpperCase();

  if (reqJurisdiction !== 'NATIONAL' && resJurisdiction !== reqJurisdiction) {
    return {
      allowed: false,
      decision: ISOLATION_DECISIONS.DENY_JURISDICTION_MISMATCH,
      reason: `Jurisdiction mismatch: "${reqJurisdiction}" cannot access "${resJurisdiction || 'unknown'}".`,
    };
  }

  return {
    allowed: true,
    decision: ISOLATION_DECISIONS.ALLOW,
    reason: 'Tenant and jurisdiction boundaries verified.',
  };
}

/**
 * Filters a collection of civic records to only those strictly belonging to the caller's tenant and jurisdiction.
 */
export function filterRecordsByIsolationScope(context, records = []) {
  if (!Array.isArray(records)) return { allowedRecords: [], blockedCount: 0 };

  const allowedRecords = [];
  let blockedCount = 0;

  for (const record of records) {
    const verdict = evaluateTenantJurisdictionAccess(context, record);
    if (verdict.allowed) {
      allowedRecords.push(record);
    } else {
      blockedCount += 1;
    }
  }

  return {
    allowedRecords,
    blockedCount,
    totalEvaluated: records.length,
  };
}

/**
 * Runs a synthetic isolation test matrix to verify zero cross-tenant or cross-jurisdiction leakage.
 */
export function runIsolationVerificationSuite(testCases = []) {
  if (!Array.isArray(testCases) || testCases.length === 0) {
    return { totalCases: 0, passed: 0, failed: 0, allPassed: true, failures: [] };
  }

  const failures = [];
  for (const tc of testCases) {
    const verdict = evaluateTenantJurisdictionAccess(tc.context, tc.resource);
    if (verdict.allowed !== tc.expectedAllowed || (tc.expectedDecision && verdict.decision !== tc.expectedDecision)) {
      failures.push({
        caseId: tc.id || 'unnamed',
        expectedAllowed: tc.expectedAllowed,
        actualAllowed: verdict.allowed,
        actualDecision: verdict.decision,
      });
    }
  }

  return {
    totalCases: testCases.length,
    passed: testCases.length - failures.length,
    failed: failures.length,
    allPassed: failures.length === 0,
    failures,
  };
}

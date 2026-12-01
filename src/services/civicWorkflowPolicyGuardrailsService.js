/**
 * Civic Workflow Policy-as-Code Guardrails Service (#1896)
 *
 * Evaluates civic workflows against declarative policy rules (privacy-by-default,
 * official source attribution, consent gating, and accessibility checks) before
 * permitting publication or state transitions.
 */

export const GUARDRAIL_SEVERITY = Object.freeze({
  BLOCKING: 'BLOCKING',
  WARNING: 'WARNING',
});

export const DEFAULT_CIVIC_POLICIES = Object.freeze([
  {
    id: 'POL-001-OFFICIAL-SOURCE',
    severity: GUARDRAIL_SEVERITY.BLOCKING,
    description: 'Civic guidance must cite an official .gov.in or .nic.in source URL.',
    check: (wf) => Boolean(wf?.officialSourceUrl && /\.(gov|nic)\.in/i.test(wf.officialSourceUrl)),
  },
  {
    id: 'POL-002-NO-RAW-PII',
    severity: GUARDRAIL_SEVERITY.BLOCKING,
    description: 'Workflow payload must not store raw Aadhaar, PAN, or biometric fields.',
    check: (wf) => !wf?.collectsAadhaar && !wf?.collectsBiometrics,
  },
  {
    id: 'POL-003-CONSENT-REQUIRED',
    severity: GUARDRAIL_SEVERITY.BLOCKING,
    description: 'Any citizen data sharing step must require explicit opt-in consent.',
    check: (wf) => (!wf?.sharesCitizenData ? true : Boolean(wf.explicitConsentRequired)),
  },
  {
    id: 'POL-004-LAST-VERIFIED',
    severity: GUARDRAIL_SEVERITY.WARNING,
    description: 'Workflow should include a lastVerifiedAt ISO date.',
    check: (wf) => Boolean(wf?.lastVerifiedAt && !Number.isNaN(Date.parse(wf.lastVerifiedAt))),
  },
]);

export function evaluateWorkflowPolicies(workflow, policies = DEFAULT_CIVIC_POLICIES) {
  if (!workflow || typeof workflow !== 'object') {
    throw new Error('Workflow definition must be an object.');
  }

  const violations = [];
  const warnings = [];

  for (const policy of policies) {
    const passed = Boolean(policy.check(workflow));
    if (!passed) {
      const entry = { policyId: policy.id, severity: policy.severity, description: policy.description };
      if (policy.severity === GUARDRAIL_SEVERITY.BLOCKING) {
        violations.push(entry);
      } else {
        warnings.push(entry);
      }
    }
  }

  return {
    workflowId: workflow.id || 'unnamed-workflow',
    allowed: violations.length === 0,
    blockingCount: violations.length,
    warningCount: warnings.length,
    violations,
    warnings,
  };
}

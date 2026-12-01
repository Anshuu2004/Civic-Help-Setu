import { describe, it, expect } from 'vitest';
import { evaluateWorkflowPolicies } from './civicWorkflowPolicyGuardrailsService';

describe('Civic Workflow Policy-as-Code Guardrails (#1896)', () => {
  it('allows compliant civic workflow', () => {
    const res = evaluateWorkflowPolicies({
      id: 'wf-ration',
      officialSourceUrl: 'https://nfsa.gov.in',
      collectsAadhaar: false,
      collectsBiometrics: false,
      sharesCitizenData: true,
      explicitConsentRequired: true,
      lastVerifiedAt: '2026-03-15',
    });
    expect(res.allowed).toBe(true);
    expect(res.blockingCount).toBe(0);
    expect(res.warningCount).toBe(0);
  });

  it('blocks workflows missing official .gov.in/.nic.in source or collecting raw Aadhaar', () => {
    const res = evaluateWorkflowPolicies({
      id: 'wf-unsafe',
      officialSourceUrl: 'https://unofficial-blog.com',
      collectsAadhaar: true,
      sharesCitizenData: true,
      explicitConsentRequired: false,
    });
    expect(res.allowed).toBe(false);
    expect(res.blockingCount).toBe(3);
    expect(res.warningCount).toBe(1);
  });
});

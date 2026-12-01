import { describe, it, expect } from 'vitest';
import {
  ISOLATION_DECISIONS,
  validateIsolationContext,
  evaluateTenantJurisdictionAccess,
  filterRecordsByIsolationScope,
  runIsolationVerificationSuite,
} from './civicPlatformTenantIsolationService';

const DELHI_CONTEXT = { tenantId: 'delhi-civic', jurisdictionCode: 'DL' };
const MH_CONTEXT = { tenantId: 'mh-civic', jurisdictionCode: 'MH' };
const NATIONAL_ADMIN_DELHI = { tenantId: 'delhi-civic', jurisdictionCode: 'NATIONAL' };

describe('Civic Platform Tenant & Jurisdiction Isolation Service (#1901)', () => {
  it('validates isolation context fields', () => {
    expect(validateIsolationContext(DELHI_CONTEXT).isValid).toBe(true);
    expect(validateIsolationContext({}).isValid).toBe(false);
    expect(validateIsolationContext(null).isValid).toBe(false);
  });

  it('allows access when tenant and jurisdiction match', () => {
    const verdict = evaluateTenantJurisdictionAccess(DELHI_CONTEXT, {
      id: 'rec-1',
      tenantId: 'delhi-civic',
      jurisdictionCode: 'DL',
    });
    expect(verdict.allowed).toBe(true);
    expect(verdict.decision).toBe(ISOLATION_DECISIONS.ALLOW);
  });

  it('denies access on tenant mismatch', () => {
    const verdict = evaluateTenantJurisdictionAccess(DELHI_CONTEXT, {
      id: 'rec-2',
      tenantId: 'mh-civic',
      jurisdictionCode: 'DL',
    });
    expect(verdict.allowed).toBe(false);
    expect(verdict.decision).toBe(ISOLATION_DECISIONS.DENY_TENANT_MISMATCH);
  });

  it('denies access on jurisdiction mismatch', () => {
    const verdict = evaluateTenantJurisdictionAccess(DELHI_CONTEXT, {
      id: 'rec-3',
      tenantId: 'delhi-civic',
      jurisdictionCode: 'MH',
    });
    expect(verdict.allowed).toBe(false);
    expect(verdict.decision).toBe(ISOLATION_DECISIONS.DENY_JURISDICTION_MISMATCH);
  });

  it('allows NATIONAL jurisdiction within the same tenant', () => {
    const verdict = evaluateTenantJurisdictionAccess(NATIONAL_ADMIN_DELHI, {
      id: 'rec-4',
      tenantId: 'delhi-civic',
      jurisdictionCode: 'DL',
    });
    expect(verdict.allowed).toBe(true);
  });

  it('filters records strictly by isolation scope and counts blocked items', () => {
    const records = [
      { id: '1', tenantId: 'delhi-civic', jurisdictionCode: 'DL' },
      { id: '2', tenantId: 'mh-civic', jurisdictionCode: 'MH' },
      { id: '3', tenantId: 'delhi-civic', jurisdictionCode: 'UP' },
    ];
    const res = filterRecordsByIsolationScope(DELHI_CONTEXT, records);
    expect(res.allowedRecords.length).toBe(1);
    expect(res.allowedRecords[0].id).toBe('1');
    expect(res.blockedCount).toBe(2);
  });

  it('runs synthetic isolation verification suite', () => {
    const suite = runIsolationVerificationSuite([
      {
        id: 'same-tenant-same-state',
        context: MH_CONTEXT,
        resource: { tenantId: 'mh-civic', jurisdictionCode: 'MH' },
        expectedAllowed: true,
        expectedDecision: ISOLATION_DECISIONS.ALLOW,
      },
      {
        id: 'cross-tenant-blocked',
        context: MH_CONTEXT,
        resource: { tenantId: 'delhi-civic', jurisdictionCode: 'MH' },
        expectedAllowed: false,
        expectedDecision: ISOLATION_DECISIONS.DENY_TENANT_MISMATCH,
      },
    ]);
    expect(suite.allPassed).toBe(true);
    expect(suite.passed).toBe(2);
    expect(suite.failed).toBe(0);
  });
});

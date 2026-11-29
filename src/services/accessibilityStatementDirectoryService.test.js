import { describe, it, expect, beforeEach } from 'vitest';
import {
  AccessibilityStatementDirectoryService,
  CONFORMANCE_TIER
} from './accessibilityStatementDirectoryService';

describe('AccessibilityStatementDirectoryService', () => {
  let service;

  beforeEach(() => {
    service = new AccessibilityStatementDirectoryService();
  });

  it('retrieves detailed accessibility statement by service code', () => {
    const stmt = service.getStatement('IN-UIDAI-MYAADHAAR');
    expect(stmt).toBeDefined();
    expect(stmt.conformanceTier).toBe(CONFORMANCE_TIER.WCAG_2_1_AA);
    expect(stmt.screenReaderCompatibility).toContain('NVDA');
    expect(stmt.keyboardNavigable).toBe(true);
    expect(stmt.grievanceEmail).toBeDefined();
  });

  it('filters directory by conformance tier', () => {
    const partiallyConformant = service.listStatements({
      conformanceTier: CONFORMANCE_TIER.PARTIALLY_CONFORMANT
    });
    expect(partiallyConformant.length).toBeGreaterThan(0);
    expect(partiallyConformant[0].serviceCode).toBe('IN-EPFO-PORTAL');
  });

  it('permits authorized accessibility auditors to register statements', () => {
    const newStmt = {
      serviceCode: 'IN-SARATHI-PARIVAHAN',
      serviceName: 'Sarathi Driving License Portal',
      portalUrl: 'https://sarathi.parivahan.gov.in',
      conformanceTier: CONFORMANCE_TIER.WCAG_2_1_AA,
      keyboardNavigable: true
    };

    const unauth = service.registerStatement(newStmt, 'CITIZEN');
    expect(unauth.success).toBe(false);
    expect(unauth.code).toBe('UNAUTHORIZED');

    const auth = service.registerStatement(newStmt, 'ACCESSIBILITY_AUDITOR');
    expect(auth.success).toBe(true);
    expect(service.getStatement('IN-SARATHI-PARIVAHAN')).toBeDefined();
  });
});

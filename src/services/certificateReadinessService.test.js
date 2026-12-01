import { describe, it, expect, beforeEach } from 'vitest';
import {
  CertificateReadinessService,
  authorizeCertificateRuleAdmin,
  hasForbiddenCertificatePII
} from './certificateReadinessService';

describe('CertificateReadinessService', () => {
  let service;

  beforeEach(() => {
    service = new CertificateReadinessService();
  });

  it('evaluates jurisdiction-specific and conditional document rules and marks unknown rules unverified', () => {
    const res = service.evaluateCertificateReadiness({
      certificateType: 'income',
      jurisdictionId: 'IN-DL',
      circumstances: { isRentedResidence: true }
    });

    expect(res.isVerifiedRule).toBe(true);
    expect(res.rule.sourceUrl).toBe('https://edistrict.delhigovt.nic.in');
    expect(res.rule.documents.some((d) => d.includes('Conditional: isRentedResidence'))).toBe(true);
    expect(res.questionnaire.questions.length).toBeGreaterThan(0);

    const unknown = service.evaluateCertificateReadiness({
      certificateType: 'income',
      jurisdictionId: 'IN-UNVERIFIED'
    });
    expect(unknown.isVerifiedRule).toBe(false);
    expect(unknown.evaluation.status).toBe('UNVERIFIED_JURISDICTION_RULE');
  });

  it('rejects PII and enforces revenue/admin authorization for rule updates with audit logging', () => {
    expect(hasForbiddenCertificatePII('Aadhaar 1234 5678 9012')).toBe(true);
    expect(authorizeCertificateRuleAdmin(null, 'Delhi').allowed).toBe(false);
    expect(authorizeCertificateRuleAdmin({ userId: 'u1', role: 'citizen', jurisdiction: 'Delhi' }, 'Delhi').allowed).toBe(false);
    expect(authorizeCertificateRuleAdmin({ userId: 'r1', role: 'revenue_officer', jurisdiction: 'Karnataka' }, 'Delhi').allowed).toBe(false);

    const updated = service.upsertCertificateRule({
      certificateType: 'domicile',
      jurisdictionId: 'IN-KA',
      jurisdiction: 'Karnataka (Revenue)',
      name: 'Karnataka Domicile Certificate',
      sourceUrl: 'https://nadakacheri.karnataka.gov.in',
      eligibility: ['Resides in Karnataka'],
      documents: ['Residence proof'],
      actor: { userId: 'r2', role: 'revenue_officer', jurisdiction: 'Karnataka' }
    });
    expect(updated.isVerifiedRule).toBe(true);
    expect(service.getAuditLog()).toHaveLength(1);
  });
});

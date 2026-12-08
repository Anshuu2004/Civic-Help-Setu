import { describe, it, expect, beforeEach } from 'vitest';
import {
  ServiceDataQualityRemediationService,
  DEFECT_SEVERITY,
  REMEDIATION_STATUS
} from './serviceDataQualityRemediationService';

describe('ServiceDataQualityRemediationService', () => {
  let service;

  beforeEach(() => {
    service = new ServiceDataQualityRemediationService({ staleThresholdDays: 90 });
  });

  const validRecord = {
    serviceCode: 'IN-EPFO-CLAIM',
    serviceTitle: 'EPF Withdrawal Claim',
    department: 'Employees Provident Fund Organisation',
    officialPortalUrl: 'https://unifiedportal-mem.epfindia.gov.in',
    statutorySlaDays: 20,
    statutoryFee: 0,
    lastVerifiedDate: '2026-11-01'
  };

  it('evaluates high-quality records with explainable check scores', () => {
    const res = service.evaluateQuality(validRecord, new Date('2026-11-15'));
    expect(res.qualityScore).toBe(100);
    expect(res.isCompliant).toBe(true);
    expect(res.hasCriticalDefects).toBe(false);
    expect(res.checks.length).toBe(5);
  });

  it('flags defective records with granular defect list and critical warnings', () => {
    const badRecord = {
      serviceCode: 'IN-BAD-01',
      serviceTitle: 'Incomplete Service',
      department: 'Unknown Dept',
      officialPortalUrl: 'http://insecure-site.com', // Insecure HTTP & non-gov
      statutoryFee: -10 // Negative fee
    };

    const res = service.evaluateQuality(badRecord, new Date('2026-11-15'));
    expect(res.qualityScore).toBeLessThan(50);
    expect(res.hasCriticalDefects).toBe(true);
    expect(res.defects.some(d => d.code === 'INVALID_OFFICIAL_URL')).toBe(true);
  });

  it('enqueues defective records and allows authorized staff to resolve remediation', () => {
    const defective = {
      serviceCode: 'IN-DEF-02',
      serviceTitle: 'Stale Info',
      department: 'Revenue Dept',
      officialPortalUrl: 'https://revenue.up.gov.in',
      statutorySlaDays: 15,
      statutoryFee: 20,
      lastVerifiedDate: '2025-01-01' // Stale (> 90 days)
    };

    const qRes = service.queueForRemediation(defective);
    expect(qRes.success).toBe(true);
    expect(qRes.ticketId).toBeDefined();

    // Staff remedies the defect by updating verification date
    const fixedRecord = {
      ...defective,
      lastVerifiedDate: '2026-11-20'
    };

    const resolveRes = service.resolveRemediation(
      qRes.ticketId,
      fixedRecord,
      { actorId: 'staff_1', role: 'STAFF' }
    );

    expect(resolveRes.success).toBe(true);
    expect(resolveRes.status).toBe(REMEDIATION_STATUS.RESOLVED);
    expect(resolveRes.newScore).toBe(100);
  });

  it('blocks unauthorized actors from modifying remediation tickets', () => {
    const defective = { serviceCode: 'IN-DEF-03', serviceTitle: 'Title', department: 'Dept' };
    const qRes = service.queueForRemediation(defective);

    const attack = service.resolveRemediation(
      qRes.ticketId,
      defective,
      { actorId: 'user_anon', role: 'CITIZEN' }
    );
    expect(attack.success).toBe(false);
    expect(attack.code).toBe('UNAUTHORIZED');
  });
});

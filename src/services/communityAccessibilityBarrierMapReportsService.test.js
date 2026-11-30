import { describe, it, expect, beforeEach } from 'vitest';
import { CommunityAccessibilityBarrierMapReportsService, BARRIER_TYPES, BARRIER_SEVERITY, BARRIER_STATUS } from './communityAccessibilityBarrierMapReportsService';

describe('CommunityAccessibilityBarrierMapReportsService', () => {
  let service;

  beforeEach(() => {
    service = new CommunityAccessibilityBarrierMapReportsService();
  });

  it('records barrier, processes community audit, and tracks PWD remediation', () => {
    const barrier = service.reportBarrier({
      wardId: 'ward-08',
      facilityName: 'Malleshwaram Government Hospital',
      barrierType: BARRIER_TYPES.WHEELCHAIR_RAMP_MISSING,
      severity: BARRIER_SEVERITY.HIGH,
      description: 'Main entrance has four steep steps without ramp.'
    });

    expect(barrier.status).toBe(BARRIER_STATUS.REPORTED);

    // Audit
    service.auditBarrier(barrier.barrierId, 'auditor_kavita', 'Site verified; wheelchair users cannot enter unassisted.');
    let summary = service.getWardAccessibilitySummary('ward-08');
    expect(summary.activeBarriersCount).toBe(1);
    expect(summary.highSeverityCount).toBe(1);

    // Remediate
    service.remediateBarrier(barrier.barrierId, {
      officerId: 'pwd_ae_suresh',
      remediationSummary: 'Constructed 1:12 slope ramp with stainless steel handrails.'
    });

    summary = service.getWardAccessibilitySummary('ward-08');
    expect(summary.activeBarriersCount).toBe(0);
    expect(summary.remediatedCount).toBe(1);
  });
});

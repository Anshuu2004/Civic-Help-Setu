import { describe, it, expect, beforeEach } from 'vitest';
import {
  ServiceOutageVerificationService,
  OUTAGE_VERIFICATION_STATUS,
  OUTAGE_SEVERITY
} from './serviceOutageVerificationService';

describe('ServiceOutageVerificationService', () => {
  let service;

  beforeEach(() => {
    service = new ServiceOutageVerificationService({
      outageTtlHours: 12,
      corroborationThreshold: 2
    });
  });

  it('records initial outage report as UNVERIFIED with an official alternative', () => {
    const res = service.reportOutage({
      serviceCode: 'IN-SARATHI-DL',
      serviceName: 'Sarathi Driving License Portal',
      location: 'Delhi RTO Zone',
      severity: OUTAGE_SEVERITY.FULL_OUTAGE,
      description: 'Payment gateway throws 504 Gateway Timeout.',
      officialAlternative: 'Visit Sarathi Zonal Office counter 2 for offline challan.'
    });

    expect(res.success).toBe(true);
    expect(res.status).toBe(OUTAGE_VERIFICATION_STATUS.UNVERIFIED);
    expect(res.corroborated).toBe(false);
  });

  it('corroborates and clusters multiple matching reports for the same location', () => {
    const rep1 = service.reportOutage({
      serviceCode: 'IN-EPFO-PORTAL',
      location: 'National Server'
    });

    const rep2 = service.reportOutage({
      serviceCode: 'IN-EPFO-PORTAL',
      location: 'National Server'
    });

    expect(rep2.corroborated).toBe(true);
    expect(rep2.totalReportsCount).toBe(2);
    expect(rep2.status).toBe(OUTAGE_VERIFICATION_STATUS.CORROBORATED);
  });

  it('allows authorized administrative officers to verify or resolve outages', () => {
    const created = service.reportOutage({
      serviceCode: 'IN-VAHAN-RC',
      location: 'Bangalore South'
    });

    // Verification
    const verified = service.verifyOutage(
      created.reportId,
      'VERIFY',
      { actorId: 'officer_vahan', role: 'OFFICER' }
    );
    expect(verified.success).toBe(true);
    expect(verified.status).toBe(OUTAGE_VERIFICATION_STATUS.OFFICIALLY_VERIFIED);

    // Resolution
    const resolved = service.verifyOutage(
      created.reportId,
      'RESOLVE',
      { actorId: 'officer_vahan', role: 'OFFICER' }
    );
    expect(resolved.success).toBe(true);
    expect(resolved.status).toBe(OUTAGE_VERIFICATION_STATUS.RESOLVED);
  });

  it('automatically excludes expired reports past their TTL window', () => {
    const created = service.reportOutage({
      serviceCode: 'IN-ELECTRICITY-BILL',
      location: 'Pune Central'
    });

    // Reference time 14 hours later (TTL is 12 hours)
    const futureDate = new Date(Date.now() + 14 * 60 * 60 * 1000);
    const activeList = service.getActiveOutages(futureDate);

    expect(activeList.some(r => r.reportId === created.reportId)).toBe(false);
  });
});

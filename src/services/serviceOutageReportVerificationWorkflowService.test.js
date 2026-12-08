import { describe, it, expect, beforeEach } from 'vitest';
import { ServiceOutageReportVerificationWorkflowService, OUTAGE_STATUS, OUTAGE_TYPES } from './serviceOutageReportVerificationWorkflowService';

describe('ServiceOutageReportVerificationWorkflowService', () => {
  let service;

  beforeEach(() => {
    service = new ServiceOutageReportVerificationWorkflowService(3);
  });

  it('aggregates reports and elevates to CORROBORATED once threshold is reached', () => {
    service.submitOutageReport({
      wardId: 'ward-12',
      locality: 'Indiranagar 2nd Stage',
      outageType: OUTAGE_TYPES.WATER_SUPPLY,
      reporterHash: 'user_a'
    });

    service.submitOutageReport({
      wardId: 'ward-12',
      locality: 'Indiranagar 2nd Stage',
      outageType: OUTAGE_TYPES.WATER_SUPPLY,
      reporterHash: 'user_b'
    });

    let status = service.getClusterStatus('ward-12_WATER_SUPPLY');
    expect(status.status).toBe(OUTAGE_STATUS.REPORTED);

    // Third unique reporter crosses threshold
    service.submitOutageReport({
      wardId: 'ward-12',
      locality: 'Indiranagar 2nd Stage',
      outageType: OUTAGE_TYPES.WATER_SUPPLY,
      reporterHash: 'user_c'
    });

    status = service.getClusterStatus('ward-12_WATER_SUPPLY');
    expect(status.status).toBe(OUTAGE_STATUS.CORROBORATED);
  });

  it('allows municipal engineer verification and resolution tracking', () => {
    service.submitOutageReport({
      wardId: 'ward-05',
      outageType: OUTAGE_TYPES.POWER_OUTAGE,
      reporterHash: 'citizen_1'
    });

    const key = 'ward-05_POWER_OUTAGE';

    // Verify
    service.verifyOutage(key, {
      engineerId: 'eng_raman_bescom',
      estimatedResolutionHours: 4,
      verifiedNote: 'Transformer feeder line tripped due to fallen branch.'
    });

    let cluster = service.getClusterStatus(key);
    expect(cluster.status).toBe(OUTAGE_STATUS.VERIFIED_BY_ENGINEER);
    expect(cluster.verifiedBy).toBe('eng_raman_bescom');
    expect(cluster.estimatedResolutionHours).toBe(4);

    // Resolve
    service.resolveOutage(key, {
      engineerId: 'eng_raman_bescom',
      resolutionSummary: 'Transformer branch cleared and power restored.'
    });

    cluster = service.getClusterStatus(key);
    expect(cluster.status).toBe(OUTAGE_STATUS.RESOLVED);
  });
});

import { describe, it, expect, beforeEach } from 'vitest';
import {
  RESOLUTION_STATUS,
  WasteCollectionReliabilityService,
  authorizeSanitationActor,
  hasForbiddenWastePII
} from './wasteCollectionReliabilityService';

describe('WasteCollectionReliabilityService', () => {
  let service;

  beforeEach(() => {
    service = new WasteCollectionReliabilityService({ seed: false });
  });

  it('publishes versioned schedules, clusters duplicate missed-pickup reports, and computes reliability metrics', () => {
    const officer = { userId: 'san1', role: 'sanitation_officer', jurisdiction: 'Bengaluru' };

    const v1 = service.publishScheduleVersion({
      wardId: 'BLR-W151',
      wardName: 'Koramangala Ward 151',
      routeCode: 'KRM-R04',
      jurisdiction: 'Bengaluru, Karnataka',
      timeWindow: '07:00 AM - 09:30 AM',
      scheduledPickupsPerMonth: 20,
      sourceUrl: 'https://bbmp.gov.in/swm-schedules',
      actor: officer
    });
    expect(v1.version).toBe(1);
    expect(v1.isVerifiedSchedule).toBe(true);

    const first = service.reportMissedPickup({
      wardId: 'BLR-W151',
      routeCode: 'KRM-R04',
      missedDate: '2026-12-01',
      wasteStream: 'wet',
      notes: 'Skipped 4th Cross'
    });
    expect(first.clustered).toBe(false);
    expect(first.cluster.observationCount).toBe(1);

    const duplicate = service.reportMissedPickup({
      wardId: 'BLR-W151',
      routeCode: 'KRM-R04',
      missedDate: '2026-12-01',
      wasteStream: 'wet',
      notes: 'Also missed at corner'
    });
    expect(duplicate.clustered).toBe(true);
    expect(duplicate.cluster.observationCount).toBe(2);

    const resolved = service.respondToCluster({
      clusterId: first.cluster.clusterId,
      status: RESOLUTION_STATUS.RESOLVED_COLLECTED,
      note: 'Cleared by afternoon backup van',
      actor: officer
    });
    expect(resolved.authorityResponseHistory).toHaveLength(1);

    const metrics = service.getWardReliabilityMetrics('BLR-W151');
    expect(metrics).toHaveLength(1);
    expect(metrics[0].onTimeReliabilityPercent).toBe(95);
    expect(metrics[0].resolutionRatePercent).toBe(100);
  });

  it('rejects PII and enforces sanitation role/jurisdiction authorization', () => {
    expect(hasForbiddenWastePII('Aadhaar 1234 5678 9012')).toBe(true);
    expect(authorizeSanitationActor(null, 'Bengaluru').allowed).toBe(false);
    expect(authorizeSanitationActor({ userId: 'u1', role: 'citizen', jurisdiction: 'Bengaluru' }, 'Bengaluru').allowed).toBe(false);
    expect(authorizeSanitationActor({ userId: 's1', role: 'sanitation_officer', jurisdiction: 'Delhi' }, 'Bengaluru, Karnataka').allowed).toBe(false);
  });
});

import { describe, it, expect, beforeEach } from 'vitest';
import {
  CommunityAccessibilityBarrierMapService,
  BARRIER_TYPES,
  BARRIER_STATUS
} from './communityAccessibilityBarrierMapService';

describe('CommunityAccessibilityBarrierMapService', () => {
  let service;

  beforeEach(() => {
    service = new CommunityAccessibilityBarrierMapService();
  });

  it('records an accessibility barrier and ensures public view strictly omits reporter identity', () => {
    const res = service.reportBarrier(
      {
        facilityName: 'District Collectorate West Wing',
        barrierType: BARRIER_TYPES.WHEELCHAIR_RAMP_BLOCKED,
        latitude: 28.6139,
        longitude: 77.209,
        description: 'Permanent iron gate locked at ramp entrance.'
      },
      { reporterId: 'citizen_99@test.com' }
    );

    expect(res.success).toBe(true);
    expect(res.barrierId).toBeDefined();

    const publicPins = service.getPublicBarrierPins();
    expect(publicPins.length).toBe(1);
    expect(publicPins[0].facilityName).toBe('District Collectorate West Wing');
    expect(publicPins[0]._reporterHash).toBeUndefined();
    expect(JSON.stringify(publicPins[0])).not.toContain('citizen_99@test.com');
  });

  it('corroborates and links duplicate barrier reports for the same facility', () => {
    service.reportBarrier({
      facilityName: 'Tehsil Seva Kendra Building 3',
      barrierType: BARRIER_TYPES.ELEVATOR_OUT_OF_SERVICE
    });

    const secondReport = service.reportBarrier({
      facilityName: 'Tehsil Seva Kendra Building 3',
      barrierType: BARRIER_TYPES.ELEVATOR_OUT_OF_SERVICE
    });

    expect(secondReport.linkedDuplicate).toBe(true);
    expect(secondReport.totalReports).toBe(2);
  });

  it('allows municipal officers to mark barriers as resolved with audit details', () => {
    const rep = service.reportBarrier({
      facilityName: 'Sub-Registrar Office',
      barrierType: BARRIER_TYPES.TACTILE_PAVING_DAMAGED
    });

    const update = service.updateResolutionStatus(
      rep.barrierId,
      BARRIER_STATUS.RESOLVED,
      { remarks: 'Replaced broken tactile tiles and cleared walkway.' },
      { role: 'MUNICIPAL_OFFICER' }
    );

    expect(update.success).toBe(true);
    expect(update.newStatus).toBe(BARRIER_STATUS.RESOLVED);
    expect(update.resolutionDetails.remarks).toContain('Replaced broken tactile tiles');
  });

  it('blocks regular citizens from modifying resolution status', () => {
    const rep = service.reportBarrier({
      facilityName: 'Post Office Main',
      barrierType: BARRIER_TYPES.NARROW_ENTRANCE_INACCESSIBLE
    });

    const attempt = service.updateResolutionStatus(rep.barrierId, BARRIER_STATUS.RESOLVED, {}, { role: 'CITIZEN' });
    expect(attempt.success).toBe(false);
    expect(attempt.code).toBe('UNAUTHORIZED');
  });
});

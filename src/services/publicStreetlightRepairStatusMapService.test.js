import { describe, it, expect, beforeEach } from 'vitest';
import {
  PublicStreetlightRepairStatusMapService,
  LIGHT_STATUS
} from './publicStreetlightRepairStatusMapService';

describe('PublicStreetlightRepairStatusMapService', () => {
  let service;

  beforeEach(() => {
    service = new PublicStreetlightRepairStatusMapService();
  });

  it('approximates coordinates, merges duplicates, and tracks repair status', () => {
    // Report 1
    const rep1 = service.reportStreetlight({
      poleIdentifier: 'POLE_IND_101',
      wardId: 'ward-80',
      streetName: '12th Main Indiranagar',
      lat: 12.971644,
      lng: 77.594612,
      reporterHash: 'user_1'
    });

    expect(rep1.isMergedDuplicate).toBe(false);
    expect(rep1.reportCount).toBe(1);

    // Duplicate Report 2 for same pole
    const rep2 = service.reportStreetlight({
      poleIdentifier: 'POLE_IND_101',
      wardId: 'ward-80',
      streetName: '12th Main Indiranagar',
      lat: 12.971688,
      lng: 77.594655,
      reporterHash: 'user_2'
    });

    expect(rep2.isMergedDuplicate).toBe(true);
    expect(rep2.reportCount).toBe(2);

    // Update repair status
    service.updateRepairProgress(rep1.ticketId, LIGHT_STATUS.VERIFIED_OPERATIONAL, 'LED luminaire replaced.');

    // Query public map feed
    const points = service.getPublicMapPoints('ward-80');
    expect(points.length).toBe(1);
    expect(points[0].status).toBe(LIGHT_STATUS.VERIFIED_OPERATIONAL);
    expect(points[0].approximateLocation.lat).toBe(12.972); // rounded to 3 decimals
    expect(points[0].approximateLocation.lng).toBe(77.595);
  });
});

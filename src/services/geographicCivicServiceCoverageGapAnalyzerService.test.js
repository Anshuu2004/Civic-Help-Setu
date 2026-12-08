import { describe, it, expect, beforeEach } from 'vitest';
import { GeographicCivicServiceCoverageGapAnalyzerService, CIVIC_FACILITY_TYPES } from './geographicCivicServiceCoverageGapAnalyzerService';

describe('GeographicCivicServiceCoverageGapAnalyzerService', () => {
  let service;

  beforeEach(() => {
    service = new GeographicCivicServiceCoverageGapAnalyzerService();
  });

  it('identifies urban ward deficit when nearest health PHC exceeds 1.5 km benchmark', () => {
    // Ward centroid at (12.9716, 77.5946)
    service.registerWard({
      wardId: 'ward-peri-urban-10',
      name: 'Peri-Urban Suburb 10',
      isUrban: true,
      population: 25000,
      centroidLat: 12.9716,
      centroidLng: 77.5946
    });

    // Facility placed ~4.5 km away
    service.registerFacility({
      facilityId: 'phc_central_01',
      name: 'Central Municipal Dispensary',
      type: CIVIC_FACILITY_TYPES.HEALTH_PHC,
      lat: 13.0100,
      lng: 77.5946
    });

    const analysis = service.analyzeGaps();
    expect(analysis.length).toBe(1);

    const wardReport = analysis[0];
    const phcDeficit = wardReport.deficits.find(d => d.facilityType === CIVIC_FACILITY_TYPES.HEALTH_PHC);
    expect(phcDeficit.isDeficit).toBe(true);
    expect(phcDeficit.nearestDistanceKm).toBeGreaterThan(1.5);
    expect(phcDeficit.reason).toContain('Exceeds maximum benchmark of 1.5 km');
  });
});

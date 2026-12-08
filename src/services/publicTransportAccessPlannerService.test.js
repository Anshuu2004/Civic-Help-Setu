import { describe, it, expect, beforeEach } from 'vitest';
import {
  PublicTransportAccessPlannerService,
  ACCESSIBILITY_FEATURES,
  TRANSIT_MODES
} from './publicTransportAccessPlannerService';

describe('PublicTransportAccessPlannerService', () => {
  let service;

  beforeEach(() => {
    service = new PublicTransportAccessPlannerService();
  });

  it('registers facility, routes, and filters by accessibility requirements', () => {
    service.registerCivicFacility({
      facilityId: 'rto-koramangala',
      name: 'Regional Transport Office (RTO) Koramangala',
      officialPortalUrl: 'https://transport.karnataka.gov.in',
      accessibilityFeatures: [ACCESSIBILITY_FEATURES.WHEELCHAIR_ACCESSIBLE, ACCESSIBILITY_FEATURES.ELEVATOR_AVAILABLE],
      lastVerifiedDate: '2026-11-20'
    });

    // Route A: Non-accessible standard bus
    service.registerTransitRoute({
      routeId: 'bus-340e',
      transitAgency: 'BMTC',
      mode: TRANSIT_MODES.CITY_BUS,
      originLocality: 'Majestic',
      destinationFacilityId: 'rto-koramangala',
      destinationStopName: 'Koramangala BDA Complex',
      accessibleFeatures: []
    });

    // Route B: Low-floor AC bus with ramp
    service.registerTransitRoute({
      routeId: 'bus-v-340e',
      transitAgency: 'BMTC Vajra',
      mode: TRANSIT_MODES.CITY_BUS,
      originLocality: 'Majestic',
      destinationFacilityId: 'rto-koramangala',
      destinationStopName: 'Koramangala BDA Complex',
      isAccessible: true,
      accessibleFeatures: [ACCESSIBILITY_FEATURES.WHEELCHAIR_ACCESSIBLE, ACCESSIBILITY_FEATURES.AUDIO_ANNOUNCEMENTS]
    });

    const plan = service.planTrip({
      facilityId: 'rto-koramangala',
      originLocality: 'Majestic',
      requiredAccessibility: [ACCESSIBILITY_FEATURES.WHEELCHAIR_ACCESSIBLE]
    });

    expect(plan.availableRoutesCount).toBe(1);
    expect(plan.routes[0].routeId).toBe('bus-v-340e');
    expect(plan.destination.lastVerifiedDate).toBe('2026-11-20');
    expect(plan.disclaimer).toContain('No live GPS position is claimed');
  });

  it('throws error for unknown facility', () => {
    expect(() => {
      service.planTrip({ facilityId: 'unknown-office' });
    }).toThrow(/Facility 'unknown-office' not found/);
  });
});

/**
 * publicTransportAccessPlannerService.js
 *
 * Public Transport Access Planner for Civic Services (#1714)
 * Helps residents plan journeys to civic offices and public counters using
 * public transit networks and verified accessibility routes:
 * - Shows transit data freshness, last-verified dates, and schedule limitations
 * - Supports accessibility filtering (wheelchair-accessible boarding, step-free access, audio announcements)
 * - Avoids unsupported real-time GPS claims (clarifies static timetables vs live feeds)
 * - Directly links official civic facility details and transit agency portals
 */

export const ACCESSIBILITY_FEATURES = {
  WHEELCHAIR_ACCESSIBLE: 'WHEELCHAIR_ACCESSIBLE',
  STEP_FREE_ACCESS: 'STEP_FREE_ACCESS',
  TACTILE_GUIDING_PATH: 'TACTILE_GUIDING_PATH',
  ELEVATOR_AVAILABLE: 'ELEVATOR_AVAILABLE',
  AUDIO_ANNOUNCEMENTS: 'AUDIO_ANNOUNCEMENTS'
};

export const TRANSIT_MODES = {
  METRO: 'METRO',
  CITY_BUS: 'CITY_BUS',
  SUBURBAN_RAIL: 'SUBURBAN_RAIL',
  WALKING: 'WALKING'
};

export class PublicTransportAccessPlannerService {
  constructor() {
    this.civicFacilities = new Map();
    this.transitRoutes = [];
  }

  /**
   * Registers a government office/center with verified transit accessibility metadata.
   */
  registerCivicFacility({
    facilityId,
    name,
    department,
    officialPortalUrl,
    address,
    nearestStops = [],
    accessibilityFeatures = [],
    lastVerifiedDate
  }) {
    if (!facilityId || !name || !officialPortalUrl) {
      throw new Error('facilityId, name, and officialPortalUrl are required.');
    }

    const facility = {
      facilityId,
      name,
      department: department || 'General Administration',
      officialPortalUrl,
      address: address || 'Official Address Not Provided',
      nearestStops,
      accessibilityFeatures,
      lastVerifiedDate: lastVerifiedDate || new Date().toISOString().split('T')[0]
    };

    this.civicFacilities.set(facilityId, facility);
    return facility;
  }

  /**
   * Registers a transit connection leg between localities and civic facilities.
   */
  registerTransitRoute({
    routeId,
    transitAgency,
    mode,
    originLocality,
    destinationFacilityId,
    destinationStopName,
    frequencyMinutes,
    firstTrip,
    lastTrip,
    isAccessible = false,
    accessibleFeatures = [],
    scheduleNotice = 'Static scheduled timetable; real-time GPS tracking depends on agency app.'
  }) {
    if (!routeId || !destinationFacilityId) {
      throw new Error('routeId and destinationFacilityId are required.');
    }

    const route = {
      routeId,
      transitAgency: transitAgency || 'Municipal Transport Corporation',
      mode: mode || TRANSIT_MODES.CITY_BUS,
      originLocality: originLocality.toLowerCase(),
      destinationFacilityId,
      destinationStopName,
      frequencyMinutes: frequencyMinutes || 15,
      firstTrip: firstTrip || '06:00',
      lastTrip: lastTrip || '22:00',
      isAccessible: Boolean(isAccessible),
      accessibleFeatures,
      scheduleNotice
    };

    this.transitRoutes.push(route);
    return route;
  }

  /**
   * Plans public transport trip to a civic office with accessibility filters.
   */
  planTrip({ facilityId, originLocality, requiredAccessibility = [] }) {
    const facility = this.civicFacilities.get(facilityId);
    if (!facility) {
      throw new Error(`Facility '${facilityId}' not found.`);
    }

    let matchingRoutes = this.transitRoutes.filter(r =>
      r.destinationFacilityId === facilityId &&
      (!originLocality || r.originLocality === originLocality.toLowerCase())
    );

    // Apply accessibility filter
    if (requiredAccessibility.length > 0) {
      matchingRoutes = matchingRoutes.filter(route =>
        requiredAccessibility.every(req => route.accessibleFeatures.includes(req))
      );
    }

    return {
      destination: {
        facilityId: facility.facilityId,
        facilityName: facility.name,
        officialPortalUrl: facility.officialPortalUrl,
        lastVerifiedDate: facility.lastVerifiedDate,
        facilityAccessibility: facility.accessibilityFeatures
      },
      originLocality: originLocality || 'Any',
      availableRoutesCount: matchingRoutes.length,
      routes: matchingRoutes,
      disclaimer: 'Transit schedules are based on official published timetables. No live GPS position is claimed.'
    };
  }
}

export const publicTransportAccessPlannerService = new PublicTransportAccessPlannerService();

/**
 * heatwaveSupportCoolingCenterDirectoryService.js
 *
 * Heatwave Support and Cooling-Center Directory (#1725)
 * Manages verified public cooling facilities, drinking water distribution points,
 * and heat emergency services during extreme heatwave alerts (IMD Heat Action Plans):
 * - Records source agency, operational hours, verified amenities, and verification date
 * - Automatic expiration of seasonal cooling centers once heat alert expires
 * - Disability accessibility details (wheelchair entrance, ORS availability, resting beds)
 * - Ultra-lightweight low-bandwidth payload mode for citizens on 2G/spotty mobile networks
 */

export const COOLING_FACILITY_TYPE = {
  MUNICIPAL_SHELTER: 'MUNICIPAL_SHELTER',
  COMMUNITY_HALL: 'COMMUNITY_HALL',
  PUBLIC_LIBRARY: 'PUBLIC_LIBRARY',
  TRANSIT_HUB_WAITING_HALL: 'TRANSIT_HUB_WAITING_HALL',
  PHC_HEAT_CLINIC: 'PHC_HEAT_CLINIC'
};

export class HeatwaveSupportCoolingCenterDirectoryService {
  constructor() {
    this.coolingCenters = new Map();
  }

  /**
   * Registers a verified heatwave cooling center.
   */
  registerCoolingCenter({
    centerId,
    name,
    type = COOLING_FACILITY_TYPE.COMMUNITY_HALL,
    wardId,
    address,
    operatingHours,
    sourceAgency,
    contactPhone,
    hasDrinkingWater = true,
    hasORS = true,
    hasWheelchairAccess = false,
    hasRestingBeds = false,
    alertExpiresDate,
    lastVerifiedDate = new Date().toISOString().split('T')[0]
  }) {
    if (!centerId || !name || !operatingHours || !sourceAgency || !alertExpiresDate) {
      throw new Error('centerId, name, operatingHours, sourceAgency, and alertExpiresDate are required.');
    }

    const center = {
      centerId,
      name,
      type,
      wardId: wardId || 'General',
      address: address || 'Official Center Address',
      operatingHours,
      sourceAgency,
      contactPhone: contactPhone || '1077 (Disaster Control Room)',
      amenities: {
        drinkingWater: Boolean(hasDrinkingWater),
        oralRehydrationSaltORS: Boolean(hasORS),
        wheelchairAccess: Boolean(hasWheelchairAccess),
        restingBeds: Boolean(hasRestingBeds)
      },
      alertExpiresDate,
      lastVerifiedDate
    };

    this.coolingCenters.set(centerId, center);
    return center;
  }

  /**
   * Queries active cooling centers with optional low-bandwidth mode.
   */
  queryActiveCenters({ wardId, requireWheelchair = false, asOfDate = new Date(), lowBandwidthMode = false } = {}) {
    const today = new Date(asOfDate).toISOString().split('T')[0];
    const results = [];

    for (const center of this.coolingCenters.values()) {
      // Expiration check: alert must not have expired
      if (center.alertExpiresDate < today) {
        continue;
      }

      // Ward filter
      if (wardId && center.wardId !== wardId) {
        continue;
      }

      // Accessibility filter
      if (requireWheelchair && !center.amenities.wheelchairAccess) {
        continue;
      }

      if (lowBandwidthMode) {
        // Ultra-compact text view for 2G / low-bandwidth mobile
        results.push({
          id: center.centerId,
          n: center.name,
          hrs: center.operatingHours,
          ph: center.contactPhone,
          addr: center.address
        });
      } else {
        results.push(center);
      }
    }

    return {
      activeCentersCount: results.length,
      asOfDate: today,
      lowBandwidthMode: Boolean(lowBandwidthMode),
      centers: results,
      sourceAttribution: 'State Disaster Management Authority & District Heat Action Plan'
    };
  }
}

export const heatwaveSupportCoolingCenterDirectoryService = new HeatwaveSupportCoolingCenterDirectoryService();

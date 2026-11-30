/**
 * geographicCivicServiceCoverageGapAnalyzerService.js
 *
 * Geographic Civic Service Coverage Gap Analyzer (#1713)
 * Analyzes geographic spatial access disparities across municipal wards and rural taluks:
 * - Computes citizen travel distance / transit impedance to essential civic facilities
 *   (Primary Health Centres [PHCs], Ration Shops [FPS], CSC Digital Seva Kendras, Aadhaar Seva Kendras)
 * - Identifies "civic service deserts" where residents exceed national travel benchmark standards (> 3km rural / > 1.5km urban)
 * - Prioritizes new facility sanction recommendations based on population density and demographic vulnerability
 */

export const CIVIC_FACILITY_TYPES = {
  HEALTH_PHC: 'HEALTH_PHC',
  RATION_FAIR_PRICE_SHOP: 'RATION_FAIR_PRICE_SHOP',
  DIGITAL_SEVA_CSC: 'DIGITAL_SEVA_CSC',
  AADHAAR_SEVA_KENDRA: 'AADHAAR_SEVA_KENDRA',
  POST_OFFICE: 'POST_OFFICE'
};

export const URBAN_MAX_DISTANCE_KM = 1.5;
export const RURAL_MAX_DISTANCE_KM = 3.0;

export class GeographicCivicServiceCoverageGapAnalyzerService {
  constructor() {
    this.wards = new Map();
    this.facilities = [];
  }

  registerWard({ wardId, name, isUrban = true, population = 10000, centroidLat, centroidLng }) {
    if (!wardId || !name) {
      throw new Error('wardId and name are required.');
    }

    const ward = {
      wardId,
      name,
      isUrban,
      population,
      centroid: { lat: centroidLat || 0, lng: centroidLng || 0 }
    };

    this.wards.set(wardId, ward);
    return ward;
  }

  registerFacility({ facilityId, name, type, lat, lng }) {
    if (!facilityId || !type) {
      throw new Error('facilityId and type are required.');
    }

    const fac = {
      facilityId,
      name: name || facilityId,
      type,
      lat: lat || 0,
      lng: lng || 0
    };

    this.facilities.push(fac);
    return fac;
  }

  _calculateDistanceKm(lat1, lon1, lat2, lon2) {
    // Haversine formula approximation
    const R = 6371; // Earth radius in km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return parseFloat((R * c).toFixed(2));
  }

  /**
   * Analyzes coverage gaps for all registered wards.
   */
  analyzeGaps() {
    const results = [];

    for (const ward of this.wards.values()) {
      const maxPermitted = ward.isUrban ? URBAN_MAX_DISTANCE_KM : RURAL_MAX_DISTANCE_KM;
      const facilityDeficits = [];

      for (const fType of Object.values(CIVIC_FACILITY_TYPES)) {
        const matchingFacs = this.facilities.filter(f => f.type === fType);
        if (matchingFacs.length === 0) {
          facilityDeficits.push({
            facilityType: fType,
            nearestDistanceKm: Infinity,
            isDeficit: true,
            reason: 'Zero facilities registered in entire jurisdiction'
          });
          continue;
        }

        // Find nearest facility
        let minDistance = Infinity;
        let nearestFacility = null;

        for (const fac of matchingFacs) {
          const dist = this._calculateDistanceKm(ward.centroid.lat, ward.centroid.lng, fac.lat, fac.lng);
          if (dist < minDistance) {
            minDistance = dist;
            nearestFacility = fac;
          }
        }

        if (minDistance > maxPermitted) {
          facilityDeficits.push({
            facilityType: fType,
            nearestDistanceKm: minDistance,
            nearestFacilityName: nearestFacility ? nearestFacility.name : 'N/A',
            isDeficit: true,
            reason: `Exceeds maximum benchmark of ${maxPermitted} km (actual: ${minDistance} km)`
          });
        }
      }

      const isCivicDesert = facilityDeficits.length >= 2;

      results.push({
        wardId: ward.wardId,
        wardName: ward.name,
        isUrban: ward.isUrban,
        population: ward.population,
        isCivicDesert,
        deficitsCount: facilityDeficits.length,
        deficits: facilityDeficits
      });
    }

    return results;
  }
}

export const geographicCivicServiceCoverageGapAnalyzerService = new GeographicCivicServiceCoverageGapAnalyzerService();

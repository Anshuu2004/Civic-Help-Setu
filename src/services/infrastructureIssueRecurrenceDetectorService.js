/**
 * infrastructureIssueRecurrenceDetectorService.js
 *
 * Infrastructure Issue Recurrence Detector (#1723)
 * Analyzes recurring civic infrastructure complaints (potholes, water leaks, streetlight failures, drainage blocks)
 * within configurable spatial and temporal windows to flag systemic engineering failures:
 * - Spatial radius clustering (e.g. within 100 meters) and time windows (e.g. past 90 days)
 * - Traceability preserved by individual complaint ticket ID while completely excluding reporter identities
 * - Explainable recurrence severity signals (RECURRENCE_LOW, RECURRENCE_MEDIUM, CHRONIC_RECURRENCE)
 * - Identifies failed patch jobs vs systemic pipeline/sub-base structural flaws
 */

export const RECURRENCE_LEVEL = {
  ISOLATED: 'ISOLATED',             // 1 report
  MODERATE_RECURRENCE: 'MODERATE_RECURRENCE', // 2 - 3 reports within window
  CHRONIC_SYSTEMIC: 'CHRONIC_SYSTEMIC'        // >= 4 reports within window (signals systemic failure)
};

export class InfrastructureIssueRecurrenceDetectorService {
  constructor(defaultRadiusMeters = 150, defaultWindowDays = 90) {
    this.defaultRadiusMeters = defaultRadiusMeters;
    this.defaultWindowDays = defaultWindowDays;
    this.incidents = [];
  }

  /**
   * Distance calculation in meters between two coordinates.
   */
  _calculateDistanceMeters(lat1, lon1, lat2, lon2) {
    const R = 6371e3; // Earth radius in meters
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Math.round(R * c);
  }

  /**
   * Logs an infrastructure complaint ticket (reporter identity excluded).
   */
  logIncident({
    ticketId,
    category, // 'POTHOLE', 'DRAINAGE_OVERFLOW', 'STREETLIGHT', 'WATER_LEAK'
    wardId,
    lat,
    lng,
    description,
    reportedDate = new Date().toISOString()
  }) {
    if (!ticketId || !category || lat === undefined || lng === undefined) {
      throw new Error('ticketId, category, lat, and lng are required.');
    }

    const incident = {
      ticketId,
      category: category.toUpperCase(),
      wardId: wardId || 'Citywide',
      lat: Number(lat),
      lng: Number(lng),
      description: description || 'Civic infrastructure complaint',
      reportedDate: new Date(reportedDate).toISOString()
    };

    this.incidents.push(incident);
    return incident;
  }

  /**
   * Evaluates recurrence for a specific target location and category.
   */
  detectRecurrence({
    lat,
    lng,
    category,
    radiusMeters = this.defaultRadiusMeters,
    windowDays = this.defaultWindowDays,
    asOfDate = new Date()
  }) {
    const targetCat = category.toUpperCase();
    const cutoffTime = new Date(asOfDate).getTime() - windowDays * 24 * 60 * 60 * 1000;

    const nearbyIncidents = this.incidents.filter(inc => {
      if (inc.category !== targetCat) return false;
      const incidentTime = new Date(inc.reportedDate).getTime();
      if (incidentTime < cutoffTime) return false;

      const dist = this._calculateDistanceMeters(lat, lng, inc.lat, inc.lng);
      return dist <= radiusMeters;
    });

    const count = nearbyIncidents.length;
    let recurrenceLevel = RECURRENCE_LEVEL.ISOLATED;
    let engineeringDiagnosis = 'Isolated incident. Standard routine maintenance ticket.';

    if (count >= 4) {
      recurrenceLevel = RECURRENCE_LEVEL.CHRONIC_SYSTEMIC;
      engineeringDiagnosis = `Chronic systemic failure (${count} repeated reports within ${radiusMeters}m over ${windowDays} days). Indicates underlying structural defect, water table erosion, or sub-base failure.`;
    } else if (count >= 2) {
      recurrenceLevel = RECURRENCE_LEVEL.MODERATE_RECURRENCE;
      engineeringDiagnosis = `Moderate recurrence detected (${count} reports within ${radiusMeters}m). Prioritize verification of recent patch durability.`;
    }

    return {
      category: targetCat,
      clusterCount: count,
      recurrenceLevel,
      engineeringDiagnosis,
      radiusMetersChecked: radiusMeters,
      windowDaysChecked: windowDays,
      correlatedTicketIds: nearbyIncidents.map(i => i.ticketId),
      privacyGuarantee: 'Zero reporter PII processed or stored.'
    };
  }
}

export const infrastructureIssueRecurrenceDetectorService = new InfrastructureIssueRecurrenceDetectorService();

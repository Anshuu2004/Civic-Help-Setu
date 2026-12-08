/**
 * publicStreetlightRepairStatusMapService.js
 *
 * Public Streetlight Repair Status Map (#1729)
 * Allows residents to report broken streetlights and track verified repairs
 * without exposing individual reporters' exact addresses:
 * - Emits rounded/approximate coordinates publicly (~100m grid cell) to safeguard privacy
 * - Merges duplicate outage reports for the same pole or street section
 * - Timestamped repair state transitions (REPORTED, DISPATCHED_TO_CONTRACTOR, BULB_REPLACED, VERIFIED_OPERATIONAL)
 * - Explicit attribution of responsible electrical division/DISCOM maintenance channel
 */

export const LIGHT_STATUS = {
  REPORTED: 'REPORTED',
  DISPATCHED_TO_MAINTENANCE: 'DISPATCHED_TO_MAINTENANCE',
  REPAIRED: 'REPAIRED',
  VERIFIED_OPERATIONAL: 'VERIFIED_OPERATIONAL'
};

export class PublicStreetlightRepairStatusMapService {
  constructor() {
    this.streetlights = new Map(); // poleRefOrClusterKey -> record
  }

  /**
   * Rounds coordinate to 3 decimal places (~110 meters) for public privacy.
   */
  _approximateCoord(coord) {
    return parseFloat(Number(coord).toFixed(3));
  }

  /**
   * Reports a dark street or dysfunctional streetlight pole.
   */
  reportStreetlight({
    poleIdentifier,
    wardId,
    streetName,
    lat,
    lng,
    responsibleDiscom = 'BESCOM / BBMP Electrical Division',
    reporterHash = 'anon'
  }) {
    if (!wardId || !streetName || lat === undefined || lng === undefined) {
      throw new Error('wardId, streetName, lat, and lng are required.');
    }

    const approxLat = this._approximateCoord(lat);
    const approxLng = this._approximateCoord(lng);
    const clusterKey = poleIdentifier || `${wardId}_${approxLat}_${approxLng}`;

    let record = this.streetlights.get(clusterKey);

    if (record) {
      // Merge duplicate report
      record.reportCount += 1;
      record.uniqueReporters.add(reporterHash);
      record.lastReportedAt = new Date().toISOString();
      return {
        ticketId: record.ticketId,
        isMergedDuplicate: true,
        reportCount: record.reportCount,
        status: record.status
      };
    }

    const ticketId = `lt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    record = {
      ticketId,
      poleIdentifier: poleIdentifier || 'Unmarked Pole',
      wardId,
      streetName,
      approximateLocation: { lat: approxLat, lng: approxLng },
      responsibleDiscom,
      status: LIGHT_STATUS.REPORTED,
      reportCount: 1,
      uniqueReporters: new Set([reporterHash]),
      firstReportedAt: new Date().toISOString(),
      lastReportedAt: new Date().toISOString(),
      verifiedAt: null,
      verificationNote: null
    };

    this.streetlights.set(clusterKey, record);
    return {
      ticketId,
      isMergedDuplicate: false,
      reportCount: 1,
      status: record.status
    };
  }

  /**
   * Updates repair progress by maintenance dispatch.
   */
  updateRepairProgress(ticketId, newStatus, verificationNote = '') {
    for (const record of this.streetlights.values()) {
      if (record.ticketId === ticketId) {
        record.status = newStatus;
        record.verificationNote = verificationNote;
        if (newStatus === LIGHT_STATUS.VERIFIED_OPERATIONAL || newStatus === LIGHT_STATUS.REPAIRED) {
          record.verifiedAt = new Date().toISOString();
        }
        return record;
      }
    }
    throw new Error(`Ticket '${ticketId}' not found.`);
  }

  /**
   * Public map feed returning privacy-safe approximate coordinates.
   */
  getPublicMapPoints(wardId) {
    let records = Array.from(this.streetlights.values());
    if (wardId) {
      records = records.filter(r => r.wardId === wardId);
    }

    return records.map(r => ({
      ticketId: r.ticketId,
      wardId: r.wardId,
      streetName: r.streetName,
      poleIdentifier: r.poleIdentifier,
      approximateLocation: r.approximateLocation,
      status: r.status,
      reportCount: r.reportCount,
      responsibleDiscom: r.responsibleDiscom,
      verifiedAt: r.verifiedAt
    }));
  }
}

export const publicStreetlightRepairStatusMapService = new PublicStreetlightRepairStatusMapService();

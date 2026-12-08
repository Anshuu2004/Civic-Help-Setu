/**
 * communityAccessibilityBarrierMapReportsService.js
 *
 * Community Accessibility Barrier Map Reports (#1701)
 * Enables citizens to report and visualize physical and digital accessibility barriers:
 * - Physical barriers: Missing wheelchair ramps, broken tactile paving, inaccessible bus stops, dysfunctional lifts
 * - Ward-level spatial categorization and severity grading
 * - Verification status: REPORTED -> AUDITED_BY_COMMUNITY -> ACKNOWLEDGED_BY_PWD -> REMEDIATED
 * - Generates structured accessibility summaries for civic planning and disability welfare audits
 */

export const BARRIER_TYPES = {
  WHEELCHAIR_RAMP_MISSING: 'WHEELCHAIR_RAMP_MISSING',
  TACTILE_PAVING_BROKEN: 'TACTILE_PAVING_BROKEN',
  ELEVATOR_DYSFUNCTIONAL: 'ELEVATOR_DYSFUNCTIONAL',
  INACCESSIBLE_TRANSIT_STOP: 'INACCESSIBLE_TRANSIT_STOP',
  SIDEWALK_OBSTRUCTION: 'SIDEWALK_OBSTRUCTION',
  AUDITORY_SIGNAL_MISSING: 'AUDITORY_SIGNAL_MISSING'
};

export const BARRIER_SEVERITY = {
  HIGH: 'HIGH',       // Completely prevents independent access
  MEDIUM: 'MEDIUM',   // Significant hazard or impedance
  LOW: 'LOW'          // Minor inconvenience or suboptimal gradient
};

export const BARRIER_STATUS = {
  REPORTED: 'REPORTED',
  AUDITED: 'AUDITED',
  ACKNOWLEDGED: 'ACKNOWLEDGED',
  REMEDIATED: 'REMEDIATED'
};

export class CommunityAccessibilityBarrierMapReportsService {
  constructor() {
    this.barriers = new Map();
  }

  /**
   * Reports a physical or infrastructural accessibility barrier.
   */
  reportBarrier({ wardId, facilityName, barrierType, severity = BARRIER_SEVERITY.HIGH, description, lat, lng }) {
    if (!wardId || !facilityName || !barrierType) {
      throw new Error('wardId, facilityName, and barrierType are required.');
    }

    const barrierId = `bar_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const barrier = {
      barrierId,
      wardId,
      facilityName,
      barrierType,
      severity,
      description: description || 'No detailed description provided',
      coordinates: (lat && lng) ? { lat, lng } : null,
      status: BARRIER_STATUS.REPORTED,
      reportedAt: new Date().toISOString(),
      verifiedByAuditor: null,
      remediationNotes: null,
      remediatedAt: null
    };

    this.barriers.set(barrierId, barrier);
    return barrier;
  }

  /**
   * Disability advocate / community auditor validates barrier on-site.
   */
  auditBarrier(barrierId, auditorId, auditNotes) {
    const barrier = this.barriers.get(barrierId);
    if (!barrier) {
      throw new Error(`Barrier '${barrierId}' not found.`);
    }

    barrier.status = BARRIER_STATUS.AUDITED;
    barrier.verifiedByAuditor = auditorId;
    barrier.auditNotes = auditNotes;
    barrier.auditedAt = new Date().toISOString();
    return barrier;
  }

  /**
   * Municipal PWD marks barrier remediated with completion notes.
   */
  remediateBarrier(barrierId, { officerId, remediationSummary }) {
    const barrier = this.barriers.get(barrierId);
    if (!barrier) {
      throw new Error(`Barrier '${barrierId}' not found.`);
    }

    barrier.status = BARRIER_STATUS.REMEDIATED;
    barrier.remediatedBy = officerId;
    barrier.remediationSummary = remediationSummary;
    barrier.remediatedAt = new Date().toISOString();
    return barrier;
  }

  /**
   * Generates ward-level accessibility score and barrier counts.
   */
  getWardAccessibilitySummary(wardId) {
    const wardBarriers = Array.from(this.barriers.values()).filter(b => b.wardId === wardId);
    const openBarriers = wardBarriers.filter(b => b.status !== BARRIER_STATUS.REMEDIATED);

    return {
      wardId,
      totalReported: wardBarriers.length,
      activeBarriersCount: openBarriers.length,
      remediatedCount: wardBarriers.length - openBarriers.length,
      highSeverityCount: openBarriers.filter(b => b.severity === BARRIER_SEVERITY.HIGH).length,
      barriers: wardBarriers
    };
  }
}

export const communityAccessibilityBarrierMapReportsService = new CommunityAccessibilityBarrierMapReportsService();

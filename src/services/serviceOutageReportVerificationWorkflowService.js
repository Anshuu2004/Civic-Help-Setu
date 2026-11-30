/**
 * serviceOutageReportVerificationWorkflowService.js
 *
 * Service Outage Report Verification Workflow (#1695)
 * Handles citizen crowdsourced outage reports for municipal and utility infrastructure:
 * - Geotagged aggregation and clustering across wards/zones
 * - Multi-report correlation to prevent single-actor spam
 * - Threshold-triggered verification escalations to municipal engineers
 * - Status lifecycle: REPORTED -> CORROBORATED -> VERIFIED_BY_ENGINEER -> RESOLVED
 * - Public status transparency with resolution ETA estimates
 */

export const OUTAGE_TYPES = {
  WATER_SUPPLY: 'WATER_SUPPLY',
  POWER_OUTAGE: 'POWER_OUTAGE',
  SEWAGE_OVERFLOW: 'SEWAGE_OVERFLOW',
  ROAD_BLOCKAGE: 'ROAD_BLOCKAGE',
  STREETLIGHT_GRID: 'STREETLIGHT_GRID'
};

export const OUTAGE_STATUS = {
  REPORTED: 'REPORTED',
  CORROBORATED: 'CORROBORATED',
  VERIFIED_BY_ENGINEER: 'VERIFIED_BY_ENGINEER',
  IN_PROGRESS: 'IN_PROGRESS',
  RESOLVED: 'RESOLVED',
  FALSE_REPORT: 'FALSE_REPORT'
};

export class ServiceOutageReportVerificationWorkflowService {
  constructor(corroborationThreshold = 3) {
    this.corroborationThreshold = corroborationThreshold;
    this.outageClusters = new Map();
  }

  /**
   * Generates a spatial cluster key from ward and service type.
   */
  _buildClusterKey(wardId, outageType) {
    return `${wardId}_${outageType}`.toLowerCase();
  }

  /**
   * Submits a citizen outage report and updates cluster state.
   */
  submitOutageReport({ wardId, locality, outageType, description, reporterHash = 'anon' }) {
    if (!wardId || !outageType) {
      throw new Error('wardId and outageType are required to submit an outage report.');
    }

    const clusterKey = this._buildClusterKey(wardId, outageType);
    let cluster = this.outageClusters.get(clusterKey);

    if (!cluster) {
      cluster = {
        clusterId: `outage_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        wardId,
        locality: locality || 'Ward Central',
        outageType,
        status: OUTAGE_STATUS.REPORTED,
        reportCount: 0,
        uniqueReporters: new Set(),
        firstReportedAt: new Date().toISOString(),
        lastReportedAt: new Date().toISOString(),
        verifiedBy: null,
        estimatedResolutionHours: null,
        resolutionNotes: null
      };
      this.outageClusters.set(clusterKey, cluster);
    }

    cluster.reportCount += 1;
    cluster.uniqueReporters.add(reporterHash);
    cluster.lastReportedAt = new Date().toISOString();

    // Check corroboration threshold
    if (cluster.uniqueReporters.size >= this.corroborationThreshold && cluster.status === OUTAGE_STATUS.REPORTED) {
      cluster.status = OUTAGE_STATUS.CORROBORATED;
    }

    return {
      clusterId: cluster.clusterId,
      wardId: cluster.wardId,
      status: cluster.status,
      totalReports: cluster.reportCount,
      uniqueCitizenReports: cluster.uniqueReporters.size
    };
  }

  /**
   * Official municipal review / engineering verification.
   */
  verifyOutage(clusterKey, { engineerId, estimatedResolutionHours, verifiedNote }) {
    const cluster = this.outageClusters.get(clusterKey.toLowerCase());
    if (!cluster) {
      throw new Error(`Outage cluster '${clusterKey}' not found.`);
    }

    cluster.status = OUTAGE_STATUS.VERIFIED_BY_ENGINEER;
    cluster.verifiedBy = engineerId;
    cluster.estimatedResolutionHours = estimatedResolutionHours || 24;
    cluster.resolutionNotes = verifiedNote || 'Issue inspected and verified on site.';
    cluster.verifiedAt = new Date().toISOString();

    return cluster;
  }

  /**
   * Marks an outage as resolved with completion summary.
   */
  resolveOutage(clusterKey, { engineerId, resolutionSummary }) {
    const cluster = this.outageClusters.get(clusterKey.toLowerCase());
    if (!cluster) {
      throw new Error(`Outage cluster '${clusterKey}' not found.`);
    }

    cluster.status = OUTAGE_STATUS.RESOLVED;
    cluster.resolvedBy = engineerId;
    cluster.resolutionSummary = resolutionSummary;
    cluster.resolvedAt = new Date().toISOString();

    return cluster;
  }

  /**
   * Retrieves active cluster status for public dashboard.
   */
  getClusterStatus(clusterKey) {
    const cluster = this.outageClusters.get(clusterKey.toLowerCase());
    if (!cluster) return null;

    return {
      clusterId: cluster.clusterId,
      wardId: cluster.wardId,
      locality: cluster.locality,
      outageType: cluster.outageType,
      status: cluster.status,
      reportCount: cluster.reportCount,
      verifiedBy: cluster.verifiedBy,
      estimatedResolutionHours: cluster.estimatedResolutionHours,
      firstReportedAt: cluster.firstReportedAt,
      resolvedAt: cluster.resolvedAt || null
    };
  }
}

export const serviceOutageReportVerificationWorkflowService = new ServiceOutageReportVerificationWorkflowService();

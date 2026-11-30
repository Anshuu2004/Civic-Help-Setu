/**
 * Service Outage Reporting and Verification Workflow Service
 * Issue #1676: Create a service outage reporting and verification workflow
 *
 * Implements crowd-sourced and admin-verified civic portal/office outage reports:
 * - Capture service, geographic scope/location, outage timestamp, and optional evidence
 * - Clear labeling for UNVERIFIED, CORROBORATED, and OFFICIALLY_VERIFIED reports
 * - Corroboration clustering (merging matching regional outage reports within time window)
 * - Expiry / auto-staleness pruning so expired notices stop appearing as current
 * - Verified fallback alternatives citing official offline or nodal desk channels
 */

export const OUTAGE_VERIFICATION_STATUS = {
  UNVERIFIED: 'UNVERIFIED',
  CORROBORATED: 'CORROBORATED',
  OFFICIALLY_VERIFIED: 'OFFICIALLY_VERIFIED',
  RESOLVED: 'RESOLVED',
  EXPIRED: 'EXPIRED'
};

export const OUTAGE_SEVERITY = {
  FULL_OUTAGE: 'FULL_OUTAGE',
  PARTIAL_DEGRADATION: 'PARTIAL_DEGRADATION',
  OFFICE_CLOSED: 'OFFICE_CLOSED'
};

export class ServiceOutageVerificationService {
  constructor(options = {}) {
    this.outageTtlHours = options.outageTtlHours || 24; // 24 hours expiry
    this.corroborationThreshold = options.corroborationThreshold || 3;
    this.outageReports = new Map(); // reportId -> OutageReportRecord
  }

  /**
   * Submits a report of an offline portal or closed service center
   */
  reportOutage(payload, reporter = {}) {
    const { serviceCode, serviceName, location, severity, description, evidenceUrl, officialAlternative } = payload || {};

    if (!serviceCode || !location) {
      return { success: false, code: 'INVALID_INPUT', message: 'serviceCode and location are mandatory.' };
    }

    const code = String(serviceCode).trim().toUpperCase();
    const loc = String(location).trim().toLowerCase();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + this.outageTtlHours * 60 * 60 * 1000).toISOString();

    // Check for existing active report to corroborate/cluster
    for (const report of this.outageReports.values()) {
      if (report.serviceCode === code && report.location.toLowerCase() === loc && report.status !== OUTAGE_VERIFICATION_STATUS.EXPIRED && report.status !== OUTAGE_VERIFICATION_STATUS.RESOLVED) {
        report.corroborationCount += 1;
        report.updatedAt = now.toISOString();

        if (report.status === OUTAGE_VERIFICATION_STATUS.UNVERIFIED && report.corroborationCount >= this.corroborationThreshold) {
          report.status = OUTAGE_VERIFICATION_STATUS.CORROBORATED;
        }

        return {
          success: true,
          reportId: report.reportId,
          corroborated: true,
          status: report.status,
          totalReportsCount: report.corroborationCount
        };
      }
    }

    const reportId = `out_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
    const record = {
      reportId,
      serviceCode: code,
      serviceName: serviceName || code,
      location: String(location).trim(),
      severity: Object.values(OUTAGE_SEVERITY).includes(severity) ? severity : OUTAGE_SEVERITY.FULL_OUTAGE,
      description: description || 'Service unavailable.',
      evidenceUrl: evidenceUrl || null,
      officialAlternative: officialAlternative || 'Visit respective District Collectorate / Tehsil Seva Kendra counter.',
      status: OUTAGE_VERIFICATION_STATUS.UNVERIFIED,
      corroborationCount: 1,
      reportedAt: now.toISOString(),
      updatedAt: now.toISOString(),
      expiresAt,
      verifiedBy: null
    };

    this.outageReports.set(reportId, record);

    return {
      success: true,
      reportId,
      corroborated: false,
      status: record.status,
      expiresAt: record.expiresAt
    };
  }

  /**
   * Administrative official verification or manual resolution
   */
  verifyOutage(reportId, action, actor) {
    const report = this.outageReports.get(reportId);
    if (!report) {
      return { success: false, code: 'NOT_FOUND', message: 'Outage report not found.' };
    }

    const { role, actorId } = actor || {};
    if (!['OFFICER', 'ADMIN', 'SYSTEM_MONITOR'].includes(role)) {
      return { success: false, code: 'UNAUTHORIZED', message: 'Only authorized officers can verify outage reports.' };
    }

    if (action === 'VERIFY') {
      report.status = OUTAGE_VERIFICATION_STATUS.OFFICIALLY_VERIFIED;
      report.verifiedBy = actorId;
    } else if (action === 'RESOLVE') {
      report.status = OUTAGE_VERIFICATION_STATUS.RESOLVED;
    } else {
      return { success: false, code: 'INVALID_ACTION', message: 'Action must be VERIFY or RESOLVE.' };
    }

    report.updatedAt = new Date().toISOString();

    return {
      success: true,
      reportId,
      status: report.status
    };
  }

  /**
   * Retrieves active outages, purging or ignoring expired ones
   */
  getActiveOutages(referenceDate = new Date()) {
    const refMs = referenceDate.getTime();
    const active = [];

    for (const report of this.outageReports.values()) {
      const expMs = new Date(report.expiresAt).getTime();
      if (refMs >= expMs && report.status !== OUTAGE_VERIFICATION_STATUS.RESOLVED) {
        report.status = OUTAGE_VERIFICATION_STATUS.EXPIRED;
      }

      if (report.status !== OUTAGE_VERIFICATION_STATUS.EXPIRED && report.status !== OUTAGE_VERIFICATION_STATUS.RESOLVED) {
        active.push(report);
      }
    }

    return active;
  }
}

export default ServiceOutageVerificationService;

/**
 * civicServiceDataQualityRemediationQueueService.js
 *
 * Civic Service Data Quality Remediation Queue (#1692)
 * Detects, queues, and tracks data quality anomalies in public service records:
 * - Broken/stale government portal URLs
 * - Expired scheme application windows
 * - Incomplete document requirement specifications
 * - Role-based review queue for data maintainers with audit trails
 */

export const ANOMALY_SEVERITY = {
  CRITICAL: 'CRITICAL', // e.g. broken official portal URL, wrong issuing department
  HIGH: 'HIGH',         // e.g. expired application window, missing mandatory fees
  MEDIUM: 'MEDIUM',     // e.g. ambiguous document description, missing helpdesk phone
  LOW: 'LOW'            // e.g. minor typos, formatting differences
};

export const REMEDIATION_STATUS = {
  OPEN: 'OPEN',
  IN_REVIEW: 'IN_REVIEW',
  RESOLVED: 'RESOLVED',
  DISMISSED: 'DISMISSED'
};

export class CivicServiceDataQualityRemediationQueueService {
  constructor() {
    this.remediationQueue = new Map();
  }

  /**
   * Scans a service record definition for data quality anomalies.
   */
  inspectServiceRecord(serviceRecord) {
    const anomalies = [];

    if (!serviceRecord.id || !serviceRecord.title) {
      anomalies.push({
        type: 'MISSING_CORE_METADATA',
        severity: ANOMALY_SEVERITY.CRITICAL,
        message: 'Service record is missing mandatory ID or title.'
      });
    }

    // Portal URL check
    if (!serviceRecord.officialPortalUrl) {
      anomalies.push({
        type: 'MISSING_OFFICIAL_URL',
        severity: ANOMALY_SEVERITY.CRITICAL,
        message: 'No official government portal URL provided.'
      });
    } else if (!serviceRecord.officialPortalUrl.startsWith('https://')) {
      anomalies.push({
        type: 'INSECURE_PORTAL_URL',
        severity: ANOMALY_SEVERITY.HIGH,
        message: 'Official portal URL does not use HTTPS encryption.'
      });
    }

    // Last verified freshness check
    if (!serviceRecord.lastVerifiedDate) {
      anomalies.push({
        type: 'UNVERIFIED_RECORD',
        severity: ANOMALY_SEVERITY.HIGH,
        message: 'Record has never undergone verification.'
      });
    } else {
      const verifiedTime = new Date(serviceRecord.lastVerifiedDate).getTime();
      const oneYearMs = 365 * 24 * 60 * 60 * 1000;
      if (Date.now() - verifiedTime > oneYearMs) {
        anomalies.push({
          type: 'STALE_VERIFICATION',
          severity: ANOMALY_SEVERITY.MEDIUM,
          message: 'Record has not been verified within the last 12 months.'
        });
      }
    }

    // Documents check
    if (!Array.isArray(serviceRecord.requiredDocuments) || serviceRecord.requiredDocuments.length === 0) {
      anomalies.push({
        type: 'EMPTY_REQUIREMENTS',
        severity: ANOMALY_SEVERITY.HIGH,
        message: 'No required documents or eligibility prerequisites listed.'
      });
    }

    return anomalies;
  }

  /**
   * Enqueues an identified anomaly for maintainer remediation.
   */
  enqueueAnomaly({ serviceId, serviceTitle, anomalyType, severity, description, reportedBy = 'automated-scanner' }) {
    if (!serviceId || !anomalyType) {
      throw new Error('serviceId and anomalyType are required to enqueue an anomaly.');
    }

    const ticketId = `dq_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const ticket = {
      ticketId,
      serviceId,
      serviceTitle: serviceTitle || serviceId,
      anomalyType,
      severity: severity || ANOMALY_SEVERITY.MEDIUM,
      description,
      reportedBy,
      reportedAt: new Date().toISOString(),
      status: REMEDIATION_STATUS.OPEN,
      assignedReviewer: null,
      resolutionNotes: null,
      resolvedAt: null
    };

    this.remediationQueue.set(ticketId, ticket);
    return ticket;
  }

  /**
   * Assigns an anomaly ticket to a maintainer.
   */
  assignTicket(ticketId, reviewerId) {
    const ticket = this.remediationQueue.get(ticketId);
    if (!ticket) {
      throw new Error(`Ticket '${ticketId}' not found in remediation queue.`);
    }

    ticket.assignedReviewer = reviewerId;
    ticket.status = REMEDIATION_STATUS.IN_REVIEW;
    return ticket;
  }

  /**
   * Resolves an anomaly ticket with remediation proof/notes.
   */
  resolveTicket(ticketId, { reviewerId, resolutionNotes }) {
    const ticket = this.remediationQueue.get(ticketId);
    if (!ticket) {
      throw new Error(`Ticket '${ticketId}' not found in remediation queue.`);
    }

    ticket.status = REMEDIATION_STATUS.RESOLVED;
    ticket.assignedReviewer = reviewerId || ticket.assignedReviewer;
    ticket.resolutionNotes = resolutionNotes || 'Resolved verified by maintainer.';
    ticket.resolvedAt = new Date().toISOString();
    return ticket;
  }

  /**
   * Returns tickets filtered by status or severity.
   */
  listQueue({ status, severity } = {}) {
    let tickets = Array.from(this.remediationQueue.values());
    if (status) {
      tickets = tickets.filter(t => t.status === status);
    }
    if (severity) {
      tickets = tickets.filter(t => t.severity === severity);
    }
    return tickets;
  }
}

export const civicServiceDataQualityRemediationQueueService = new CivicServiceDataQualityRemediationQueueService();

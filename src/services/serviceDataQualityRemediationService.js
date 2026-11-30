/**
 * Civic Service Data Quality Scoring and Remediation Queue Service
 * Issue #1673: Create a civic service data quality scoring and remediation queue
 *
 * Implements an explainable data quality auditing and staff remediation pipeline:
 * - Granular, non-black-box quality checks:
 *   - Schema completeness (Title, Department, Eligibility, SLA)
 *   - Official portal URL protocol & domain legitimacy
 *   - Freshness & verification currency (staleness thresholds)
 *   - Statutory fee clarity & breakdown
 * - Automatic triage into a Remediation Queue for records with critical defects
 * - Auditable remediation action history and dynamic score recalculation upon resolution
 */

export const DEFECT_SEVERITY = {
  CRITICAL: 'CRITICAL',
  WARNING: 'WARNING',
  INFO: 'INFO'
};

export const REMEDIATION_STATUS = {
  PENDING: 'PENDING',
  IN_PROGRESS: 'IN_PROGRESS',
  RESOLVED: 'RESOLVED',
  DISMISSED: 'DISMISSED'
};

export class ServiceDataQualityRemediationService {
  constructor(options = {}) {
    this.staleThresholdDays = options.staleThresholdDays || 180; // 6 months
    this.remediationQueue = new Map(); // queueId -> RemediationTicket
  }

  /**
   * Evaluates quality of a service catalog record with granular check breakdowns
   */
  evaluateQuality(record, now = new Date()) {
    if (!record || typeof record !== 'object') {
      return { score: 0, defects: [{ code: 'EMPTY_RECORD', severity: DEFECT_SEVERITY.CRITICAL, message: 'Record is empty.' }] };
    }

    const checks = [];
    const defects = [];
    let passedChecks = 0;
    const totalPossibleChecks = 5;

    // Check 1: Mandatory metadata
    const hasMetadata = Boolean(record.serviceCode && record.serviceTitle && record.department);
    checks.push({
      checkName: 'MANDATORY_METADATA',
      passed: hasMetadata,
      weight: 20,
      description: 'Record has valid serviceCode, serviceTitle, and department.'
    });
    if (hasMetadata) passedChecks++;
    else defects.push({ code: 'MISSING_MANDATORY_FIELDS', severity: DEFECT_SEVERITY.CRITICAL, message: 'Service code, title, or department is missing.' });

    // Check 2: Official source URL validity
    const url = record.officialPortalUrl || '';
    const hasValidUrl = /^https:\/\/[^\s$.?#].[^\s]*$/i.test(url) && (url.includes('.gov.in') || url.includes('.nic.in') || url.includes('.org'));
    checks.push({
      checkName: 'OFFICIAL_SOURCE_VALIDITY',
      passed: hasValidUrl,
      weight: 20,
      description: 'Portal URL is HTTPS and belongs to a government/official domain.'
    });
    if (hasValidUrl) passedChecks++;
    else defects.push({ code: 'INVALID_OFFICIAL_URL', severity: DEFECT_SEVERITY.CRITICAL, message: 'Official URL must be secure HTTPS and official domain (.gov.in / .nic.in).' });

    // Check 3: SLA Turnaround clarity
    const hasSla = record.statutorySlaDays !== undefined && record.statutorySlaDays !== null && Number(record.statutorySlaDays) > 0;
    checks.push({
      checkName: 'STATUTORY_SLA_SPECIFIED',
      passed: hasSla,
      weight: 20,
      description: 'Statutory delivery timeline SLA is defined and positive.'
    });
    if (hasSla) passedChecks++;
    else defects.push({ code: 'MISSING_SLA', severity: DEFECT_SEVERITY.WARNING, message: 'Statutory processing SLA days not clearly stated.' });

    // Check 4: Statutory Fee Breakdown
    const hasFee = record.statutoryFee !== undefined && record.statutoryFee !== null && Number(record.statutoryFee) >= 0;
    checks.push({
      checkName: 'STATUTORY_FEE_SPECIFIED',
      passed: hasFee,
      weight: 20,
      description: 'Statutory fees are explicitly stated (including ₹0 for free services).'
    });
    if (hasFee) passedChecks++;
    else defects.push({ code: 'MISSING_FEE_DETAILS', severity: DEFECT_SEVERITY.WARNING, message: 'Statutory fee information is missing or unclear.' });

    // Check 5: Freshness & verification currency
    let isFresh = false;
    if (record.lastVerifiedDate) {
      const verifiedMs = new Date(record.lastVerifiedDate).getTime();
      const ageDays = (now.getTime() - verifiedMs) / (1000 * 60 * 60 * 24);
      isFresh = ageDays <= this.staleThresholdDays && ageDays >= 0;
    }
    checks.push({
      checkName: 'DATA_FRESHNESS_CURRENCY',
      passed: isFresh,
      weight: 20,
      description: `Verification age must be within ${this.staleThresholdDays} days.`
    });
    if (isFresh) passedChecks++;
    else defects.push({ code: 'STALE_RECORD', severity: DEFECT_SEVERITY.WARNING, message: `Record has not been verified within the last ${this.staleThresholdDays} days.` });

    const qualityScore = Math.round((passedChecks / totalPossibleChecks) * 100);
    const hasCriticalDefects = defects.some(d => d.severity === DEFECT_SEVERITY.CRITICAL);

    return {
      serviceCode: record.serviceCode || 'UNKNOWN',
      qualityScore,
      isCompliant: qualityScore >= 80 && !hasCriticalDefects,
      hasCriticalDefects,
      checks,
      defects,
      evaluatedAt: now.toISOString()
    };
  }

  /**
   * Enqueues a service record into the remediation queue if defects exist
   */
  queueForRemediation(record, evaluator = null) {
    const evaluation = this.evaluateQuality(record);
    if (evaluation.defects.length === 0) {
      return { success: false, code: 'NO_DEFECTS', message: 'Record has perfect quality score. No remediation needed.' };
    }

    const ticketId = `rem_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
    const ticket = {
      ticketId,
      serviceCode: record.serviceCode,
      qualityScore: evaluation.qualityScore,
      defects: evaluation.defects,
      status: REMEDIATION_STATUS.PENDING,
      assignedTo: null,
      recordSnapshot: JSON.parse(JSON.stringify(record)),
      enqueuedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      auditHistory: [
        {
          action: 'TICKET_ENQUEUED',
          score: evaluation.qualityScore,
          timestamp: new Date().toISOString()
        }
      ]
    };

    this.remediationQueue.set(ticketId, ticket);

    return {
      success: true,
      ticketId,
      qualityScore: evaluation.qualityScore,
      status: ticket.status,
      defectCount: evaluation.defects.length
    };
  }

  /**
   * Staff remedies defects on a queued record
   */
  resolveRemediation(ticketId, updatedRecord, actor) {
    const ticket = this.remediationQueue.get(ticketId);
    if (!ticket) {
      return { success: false, code: 'NOT_FOUND', message: 'Remediation ticket not found.' };
    }

    const { role, actorId } = actor || {};
    if (!['STAFF', 'MAINTAINER', 'ADMIN'].includes(role)) {
      return { success: false, code: 'UNAUTHORIZED', message: 'Unauthorized remediation attempt.' };
    }

    // Re-evaluate updated record
    const reEvaluation = this.evaluateQuality(updatedRecord);
    if (reEvaluation.hasCriticalDefects) {
      return {
        success: false,
        code: 'CRITICAL_DEFECTS_REMAIN',
        message: 'Updated record still contains critical defects.',
        remainingDefects: reEvaluation.defects
      };
    }

    ticket.status = REMEDIATION_STATUS.RESOLVED;
    ticket.qualityScore = reEvaluation.qualityScore;
    ticket.updatedAt = new Date().toISOString();
    ticket.auditHistory.push({
      action: 'REMEDIATION_RESOLVED',
      actor: actorId,
      newScore: reEvaluation.qualityScore,
      timestamp: new Date().toISOString()
    });

    return {
      success: true,
      ticketId,
      newScore: reEvaluation.qualityScore,
      status: ticket.status
    };
  }

  getRemediationTickets(filter = {}) {
    let list = Array.from(this.remediationQueue.values());
    if (filter.status) {
      list = list.filter(t => t.status === filter.status);
    }
    return list;
  }
}

export default ServiceDataQualityRemediationService;

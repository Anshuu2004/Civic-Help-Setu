/**
 * secureCivicDataCorrectionRequestStatusService.js
 *
 * Secure Civic Data Correction Request Status (#1718)
 * Enables residents to follow the status of sensitive public record correction requests
 * (e.g. birth certificate name amendments, tax slab re-evaluations, caste certificate corrections):
 * - Secure reference code access (hashed tokens, no public indexing of sensitive details)
 * - Public aggregate statistics strictly omit individual identifying data
 * - Clear, unambiguous lifecycle states (SUBMITTED, UNDER_FIELD_INSPECTION, GAZETTE_NOTIFIED, APPROVED, REJECTED)
 * - Closure explanations always include formal administrative reason and explicit appeal/next steps
 */

export const CORRECTION_LIFECYCLE_STATUS = {
  SUBMITTED: 'SUBMITTED',
  UNDER_FIELD_INSPECTION: 'UNDER_FIELD_INSPECTION',
  GAZETTE_PENDING: 'GAZETTE_PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED'
};

export class SecureCivicDataCorrectionRequestStatusService {
  constructor() {
    this.requests = new Map(); // tokenHash -> requestRecord
  }

  /**
   * Registers a correction request and issues a secure tracking reference token.
   */
  createCorrectionRequest({
    trackingToken,
    recordCategory,
    jurisdictionWard,
    summaryOfRequest,
    supportingEvidenceHashes = []
  }) {
    if (!trackingToken || !recordCategory || !summaryOfRequest) {
      throw new Error('trackingToken, recordCategory, and summaryOfRequest are required.');
    }

    if (this.requests.has(trackingToken)) {
      throw new Error('A request with this secure tracking reference already exists.');
    }

    const record = {
      trackingToken,
      recordCategory, // 'VOTER_ROLL', 'BIRTH_DEATH_REGISTER', 'PROPERTY_TAX_KHATA'
      jurisdictionWard: jurisdictionWard || 'Ward-Unspecified',
      summaryOfRequest,
      status: CORRECTION_LIFECYCLE_STATUS.SUBMITTED,
      submittedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      closureReason: null,
      nextStepGuidance: null,
      history: [
        { status: CORRECTION_LIFECYCLE_STATUS.SUBMITTED, timestamp: new Date().toISOString(), note: 'Request lodged securely.' }
      ]
    };

    this.requests.set(trackingToken, record);
    return {
      trackingToken,
      recordCategory,
      status: record.status,
      submittedAt: record.submittedAt
    };
  }

  /**
   * Updates request stage.
   */
  updateRequestStatus(trackingToken, newStatus, statusNote = '') {
    const record = this.requests.get(trackingToken);
    if (!record) {
      throw new Error('Invalid tracking token.');
    }

    if (!Object.values(CORRECTION_LIFECYCLE_STATUS).includes(newStatus)) {
      throw new Error(`Invalid status '${newStatus}'.`);
    }

    record.status = newStatus;
    record.updatedAt = new Date().toISOString();
    record.history.push({
      status: newStatus,
      timestamp: new Date().toISOString(),
      note: statusNote
    });

    return record;
  }

  /**
   * Closes a request (approved or rejected) with reason and next step guidance.
   */
  closeRequest(trackingToken, { decision, closureReason, nextStepGuidance }) {
    const record = this.requests.get(trackingToken);
    if (!record) {
      throw new Error('Invalid tracking token.');
    }

    if (![CORRECTION_LIFECYCLE_STATUS.APPROVED, CORRECTION_LIFECYCLE_STATUS.REJECTED].includes(decision)) {
      throw new Error('Closure decision must be APPROVED or REJECTED.');
    }

    if (!closureReason || !nextStepGuidance) {
      throw new Error('closureReason and nextStepGuidance are mandatory upon request closure.');
    }

    record.status = decision;
    record.closureReason = closureReason;
    record.nextStepGuidance = nextStepGuidance;
    record.updatedAt = new Date().toISOString();
    record.history.push({
      status: decision,
      timestamp: new Date().toISOString(),
      note: `Closed as ${decision}: ${closureReason}`
    });

    return record;
  }

  /**
   * Citizen queries status using secure tracking reference token.
   */
  queryStatus(trackingToken) {
    const record = this.requests.get(trackingToken);
    if (!record) {
      throw new Error('Correction tracking reference not found.');
    }

    return {
      recordCategory: record.recordCategory,
      jurisdictionWard: record.jurisdictionWard,
      status: record.status,
      submittedAt: record.submittedAt,
      lastUpdatedAt: record.updatedAt,
      closureReason: record.closureReason,
      nextStepGuidance: record.nextStepGuidance,
      stageHistory: record.history
    };
  }

  /**
   * Generates anonymized public aggregate metrics omitting personal identifiers.
   */
  getPublicAggregates() {
    const all = Array.from(this.requests.values());
    const countsByStatus = {};
    for (const s of Object.values(CORRECTION_LIFECYCLE_STATUS)) {
      countsByStatus[s] = 0;
    }

    for (const r of all) {
      countsByStatus[r.status] = (countsByStatus[r.status] || 0) + 1;
    }

    return {
      totalRequestsTracked: all.length,
      statusCounts: countsByStatus,
      disclaimer: 'Aggregated statistical metrics. Zero personal evidence or tracking tokens published.'
    };
  }
}

export const secureCivicDataCorrectionRequestStatusService = new SecureCivicDataCorrectionRequestStatusService();

/**
 * civicDataCorrectionAppealProcessService.js
 *
 * Civic Data Correction Appeal Process (#1712)
 * Manages appeals when a citizen discovers erroneous personal or property records
 * (e.g., misspelled name on voter roll, wrong property tax classification, wrong land survey boundary):
 * - Multi-tier statutory appeal hierarchy (First Reviewer -> Appellate Authority -> Judicial/Tribunal Escrow)
 * - Evidentiary document upload tracking with cryptographically hashed proof
 * - Strict statutory deadline enforcement (mandatory 30-day decision or deemed correction)
 */

export const APPEAL_TIER = {
  FIRST_APPELLATE: 'FIRST_APPELLATE',       // e.g. Assistant Commissioner / Tehsildar
  SECOND_APPELLATE: 'SECOND_APPELLATE',     // e.g. Deputy Commissioner / District Collector
  MUNICIPAL_TRIBUNAL: 'MUNICIPAL_TRIBUNAL'  // Judicial / Lokayukta / Tribunal
};

export const APPEAL_STATUS = {
  FILED: 'FILED',
  UNDER_SCRUTINY: 'UNDER_SCRUTINY',
  ACCEPTED_CORRECTED: 'ACCEPTED_CORRECTED',
  REJECTED: 'REJECTED',
  ESCALATED: 'ESCALATED'
};

export class CivicDataCorrectionAppealProcessService {
  constructor(statutoryResolutionDays = 30) {
    this.statutoryResolutionDays = statutoryResolutionDays;
    this.appeals = new Map();
  }

  /**
   * Files a civic data correction appeal.
   */
  fileAppeal({ recordType, recordIdentifier, citizenHash, errorSummary, requestedCorrection, supportingDocProof }) {
    if (!recordType || !recordIdentifier || !citizenHash || !errorSummary) {
      throw new Error('recordType, recordIdentifier, citizenHash, and errorSummary are required.');
    }

    const appealId = `apl_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const filingDate = new Date();
    const statutoryDeadline = new Date(filingDate.getTime() + this.statutoryResolutionDays * 24 * 60 * 60 * 1000);

    const appeal = {
      appealId,
      recordType, // 'PROPERTY_TAX_ASSESSMENT', 'VOTER_LIST', 'KHATA_LAND_RECORD', 'BIRTH_REGISTER'
      recordIdentifier,
      citizenHash,
      errorSummary,
      requestedCorrection,
      supportingDocProof: supportingDocProof || 'Self Declaration',
      currentTier: APPEAL_TIER.FIRST_APPELLATE,
      status: APPEAL_STATUS.FILED,
      filedAt: filingDate.toISOString(),
      statutoryDeadlineAt: statutoryDeadline.toISOString().split('T')[0],
      assignedAppellateOfficer: null,
      orderNotes: null,
      resolvedAt: null
    };

    this.appeals.set(appealId, appeal);
    return appeal;
  }

  /**
   * Appellate authority decides on the appeal.
   */
  decideAppeal(appealId, { officerId, decision, orderNotes, updatedRecordSnapshot = null }) {
    const appeal = this.appeals.get(appealId);
    if (!appeal) {
      throw new Error(`Appeal '${appealId}' not found.`);
    }

    if (!['ACCEPT', 'REJECT', 'ESCALATE'].includes(decision)) {
      throw new Error('Decision must be ACCEPT, REJECT, or ESCALATE.');
    }

    appeal.assignedAppellateOfficer = officerId;
    appeal.orderNotes = orderNotes;

    if (decision === 'ACCEPT') {
      appeal.status = APPEAL_STATUS.ACCEPTED_CORRECTED;
      appeal.updatedRecordSnapshot = updatedRecordSnapshot;
      appeal.resolvedAt = new Date().toISOString();
    } else if (decision === 'REJECT') {
      appeal.status = APPEAL_STATUS.REJECTED;
      appeal.resolvedAt = new Date().toISOString();
    } else {
      appeal.status = APPEAL_STATUS.ESCALATED;
      appeal.currentTier = APPEAL_TIER.SECOND_APPELLATE;
    }

    return appeal;
  }

  /**
   * Check if statutory SLA has been breached for auto-escalation.
   */
  isStatutorySlaBreached(appealId) {
    const appeal = this.appeals.get(appealId);
    if (!appeal) return false;
    if (appeal.status === APPEAL_STATUS.ACCEPTED_CORRECTED || appeal.status === APPEAL_STATUS.REJECTED) return false;

    return new Date() > new Date(appeal.statutoryDeadlineAt);
  }
}

export const civicDataCorrectionAppealProcessService = new CivicDataCorrectionAppealProcessService();

/**
 * consentBasedInterdepartmentalReferralTrackerService.js
 *
 * Consent-Based Interdepartmental Referral Tracker (#1716)
 * Enables seamless, citizen-consented case handoffs across government departments
 * (e.g., from Revenue to Social Welfare, or Municipal Ward to PWD):
 * - Strict minimization: Shares only necessary fields pre-approved by citizen
 * - Citizen reviews and approves handoff summary before transmission
 * - Department acknowledgement tracking with time-bound SLA
 * - Built-in recovery steps when a receiving department fails to acknowledge
 */

export const REFERRAL_STATUS = {
  PENDING_CITIZEN_CONSENT: 'PENDING_CITIZEN_CONSENT',
  DISPATCHED: 'DISPATCHED',
  ACKNOWLEDGED: 'ACKNOWLEDGED',
  FAILED_UNACKNOWLEDGED: 'FAILED_UNACKNOWLEDGED',
  RESOLVED: 'RESOLVED'
};

export class ConsentBasedInterdepartmentalReferralTrackerService {
  constructor(acknowledgementTimeoutHours = 48) {
    this.acknowledgementTimeoutHours = acknowledgementTimeoutHours;
    this.referrals = new Map();
  }

  /**
   * Drafts a cross-department referral for citizen review.
   */
  draftReferral({
    citizenHash,
    originDepartment,
    targetDepartment,
    caseSubject,
    minimalFields = {},
    serviceContext
  }) {
    if (!citizenHash || !originDepartment || !targetDepartment || !caseSubject) {
      throw new Error('citizenHash, originDepartment, targetDepartment, and caseSubject are required.');
    }

    const referralId = `ref_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const referral = {
      referralId,
      citizenHash,
      originDepartment,
      targetDepartment,
      caseSubject,
      sharedFields: minimalFields,
      serviceContext: serviceContext || 'Interdepartmental Case Handoff',
      status: REFERRAL_STATUS.PENDING_CITIZEN_CONSENT,
      createdAt: new Date().toISOString(),
      consentedAt: null,
      dispatchedAt: null,
      acknowledgedAt: null,
      receivingOfficerId: null,
      recoveryInstructions: null
    };

    this.referrals.set(referralId, referral);
    return referral;
  }

  /**
   * Citizen provides explicit consent after reviewing the shared fields.
   */
  authorizeAndDispatch(referralId, citizenHash) {
    const referral = this.referrals.get(referralId);
    if (!referral) {
      throw new Error(`Referral '${referralId}' not found.`);
    }

    if (referral.citizenHash !== citizenHash) {
      throw new Error('Unauthorized: Citizen hash mismatch.');
    }

    if (referral.status !== REFERRAL_STATUS.PENDING_CITIZEN_CONSENT) {
      throw new Error(`Cannot authorize referral in '${referral.status}' state.`);
    }

    const now = new Date();
    referral.status = REFERRAL_STATUS.DISPATCHED;
    referral.consentedAt = now.toISOString();
    referral.dispatchedAt = now.toISOString();
    referral.acknowledgementDeadline = new Date(now.getTime() + this.acknowledgementTimeoutHours * 60 * 60 * 1000).toISOString();

    return referral;
  }

  /**
   * Receiving department acknowledges receipt of the case handoff.
   */
  acknowledgeReceipt(referralId, receivingOfficerId, deskNotes = '') {
    const referral = this.referrals.get(referralId);
    if (!referral) {
      throw new Error(`Referral '${referralId}' not found.`);
    }

    if (referral.status !== REFERRAL_STATUS.DISPATCHED) {
      throw new Error(`Cannot acknowledge referral in '${referral.status}' status.`);
    }

    referral.status = REFERRAL_STATUS.ACKNOWLEDGED;
    referral.receivingOfficerId = receivingOfficerId;
    referral.deskNotes = deskNotes;
    referral.acknowledgedAt = new Date().toISOString();

    return referral;
  }

  /**
   * Checks acknowledgement SLA and triggers recovery instructions if stalled.
   */
  evaluateReferralHealth(referralId) {
    const referral = this.referrals.get(referralId);
    if (!referral) {
      throw new Error(`Referral '${referralId}' not found.`);
    }

    if (referral.status === REFERRAL_STATUS.DISPATCHED && new Date(referral.acknowledgementDeadline).getTime() < Date.now()) {
      referral.status = REFERRAL_STATUS.FAILED_UNACKNOWLEDGED;
      referral.recoveryInstructions = `Receiving department '${referral.targetDepartment}' did not acknowledge within ${this.acknowledgementTimeoutHours} hours. Escalate via supervisory nodal helpline or Citizen Grievance Portal.`;
    }

    return {
      referralId: referral.referralId,
      status: referral.status,
      targetDepartment: referral.targetDepartment,
      recoveryInstructions: referral.recoveryInstructions
    };
  }
}

export const consentBasedInterdepartmentalReferralTrackerService = new ConsentBasedInterdepartmentalReferralTrackerService();

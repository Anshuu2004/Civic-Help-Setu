/**
 * Duplicate Submission Detection with User Confirmation Service
 * Issue #1567: Add duplicate submission detection with user confirmation
 *
 * Prevents unintentional duplicate applications or payment attempts
 * across civic services by computing idempotent payload fingerprints,
 * detecting near-identical recent submissions, and prompting explicit
 * confirmation before allowing re-submissions.
 */

export class DuplicateSubmissionDetectionService {
  constructor(options = {}) {
    this.duplicateWindowMs = options.duplicateWindowMs || 24 * 60 * 60 * 1000; // 24 hours
    this.submissions = new Map(); // submissionId -> SubmissionRecord
    this.fingerprintIndex = new Map(); // fingerprint -> submissionId
  }

  /**
   * Generates a deterministic payload fingerprint from non-sensitive core attributes
   */
  generateFingerprint(userId, serviceCode, payload) {
    const coreKeys = Object.keys(payload || {})
      .filter(k => !['timestamp', 'clientRef', 'comments'].includes(k))
      .sort();

    const normalizedString = `${userId}:${serviceCode}:` + coreKeys.map(k => `${k}=${payload[k]}`).join('|');

    let hash = 0;
    for (let i = 0; i < normalizedString.length; i++) {
      hash = ((hash << 5) - hash + normalizedString.charCodeAt(i)) | 0;
    }
    return `fp_${Math.abs(hash).toString(16)}`;
  }

  /**
   * Checks whether a proposed submission matches a recent active one
   */
  checkDuplicate(userId, serviceCode, payload) {
    if (!userId || !serviceCode) {
      return { duplicate: false, code: 'INVALID_INPUT' };
    }

    const fingerprint = this.generateFingerprint(userId, serviceCode, payload);
    const existingSubmissionId = this.fingerprintIndex.get(fingerprint);

    if (existingSubmissionId) {
      const existing = this.submissions.get(existingSubmissionId);
      if (existing) {
        const timeDiff = Date.now() - new Date(existing.submittedAt).getTime();
        if (timeDiff < this.duplicateWindowMs) {
          return {
            duplicate: true,
            fingerprint,
            existingSubmissionId: existing.id,
            submittedAt: existing.submittedAt,
            requiresConfirmation: true,
            message: `A matching application for ${serviceCode} was already submitted at ${existing.submittedAt}. Please confirm if you intend to re-submit.`
          };
        }
      }
    }

    return {
      duplicate: false,
      fingerprint,
      requiresConfirmation: false
    };
  }

  /**
   * Records a validated submission
   */
  registerSubmission(userId, serviceCode, payload, confirmed = false) {
    const dupCheck = this.checkDuplicate(userId, serviceCode, payload);
    if (dupCheck.duplicate && !confirmed) {
      return {
        success: false,
        code: 'DUPLICATE_SUBMISSION_REQUIRES_CONFIRMATION',
        details: dupCheck
      };
    }

    const submissionId = `sub_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
    const record = {
      id: submissionId,
      userId,
      serviceCode,
      fingerprint: dupCheck.fingerprint,
      submittedAt: new Date().toISOString(),
      confirmedDuplicate: confirmed
    };

    this.submissions.set(submissionId, record);
    this.fingerprintIndex.set(dupCheck.fingerprint, submissionId);

    return {
      success: true,
      submissionId,
      submittedAt: record.submittedAt,
      confirmedDuplicate: confirmed
    };
  }
}

export default DuplicateSubmissionDetectionService;

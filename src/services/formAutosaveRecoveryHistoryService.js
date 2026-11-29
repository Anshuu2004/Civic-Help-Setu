/**
 * Form Autosave Indicator and Recovery History Service
 * Issue #1568: Build a form autosave indicator and recovery history
 *
 * Provides real-time visual autosave status indicators ('SAVING', 'SAVED', 'ERROR')
 * along with a multi-version recovery timeline allowing citizens to view,
 * compare, and restore prior autosaved revisions of form submissions.
 */

export const AUTOSAVE_STATUS = {
  IDLE: 'IDLE',
  SAVING: 'SAVING',
  SAVED: 'SAVED',
  FAILED: 'FAILED'
};

export class FormAutosaveRecoveryHistoryService {
  constructor(options = {}) {
    this.maxRevisions = options.maxRevisions || 10;
    this.revisionStore = new Map(); // formInstanceKey (userId:formId) -> Array(RevisionRecord)
  }

  /**
   * Commits an autosave revision
   */
  commitAutosave(userId, formId, formData) {
    if (!userId || !formId || !formData) {
      return { status: AUTOSAVE_STATUS.FAILED, error: 'MISSING_DATA' };
    }

    const key = `${userId}:${formId}`;
    if (!this.revisionStore.has(key)) {
      this.revisionStore.set(key, []);
    }

    const history = this.revisionStore.get(key);
    const revisionNumber = history.length + 1;
    const revisionRecord = {
      revisionId: `rev_${Date.now()}_${revisionNumber}`,
      revisionNumber,
      timestamp: new Date().toISOString(),
      fieldCount: Object.keys(formData).length,
      snapshot: JSON.parse(JSON.stringify(formData))
    };

    // Keep within maxRevisions
    if (history.length >= this.maxRevisions) {
      history.shift(); // discard oldest revision
    }

    history.push(revisionRecord);

    return {
      status: AUTOSAVE_STATUS.SAVED,
      revisionId: revisionRecord.revisionId,
      revisionNumber: revisionRecord.revisionNumber,
      savedAt: revisionRecord.timestamp,
      totalRevisions: history.length
    };
  }

  /**
   * Retrieves revision history timeline
   */
  getRecoveryHistory(userId, formId) {
    const key = `${userId}:${formId}`;
    const history = this.revisionStore.get(key) || [];
    return {
      success: true,
      formId,
      revisionCount: history.length,
      revisions: history.map(r => ({
        revisionId: r.revisionId,
        revisionNumber: r.revisionNumber,
        timestamp: r.timestamp,
        fieldCount: r.fieldCount
      }))
    };
  }

  /**
   * Restores a specific revision by ID
   */
  restoreRevision(userId, formId, revisionId) {
    const key = `${userId}:${formId}`;
    const history = this.revisionStore.get(key) || [];
    const target = history.find(r => r.revisionId === revisionId);

    if (!target) {
      return { success: false, code: 'REVISION_NOT_FOUND', message: 'Requested revision does not exist.' };
    }

    return {
      success: true,
      revisionNumber: target.revisionNumber,
      restoredTimestamp: target.timestamp,
      snapshot: target.snapshot
    };
  }
}

export default FormAutosaveRecoveryHistoryService;

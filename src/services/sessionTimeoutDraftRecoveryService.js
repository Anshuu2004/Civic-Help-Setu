/**
 * Session Timeout Warning and Safe Draft Recovery Service
 * Issue #1557: Add session timeout warnings and safe draft recovery
 *
 * Implements inactivity monitoring, progressive warning stages, and safe client/server
 * draft snapshots to prevent citizen data loss during lengthy application journeys.
 */

export const SESSION_STATE = {
  ACTIVE: 'ACTIVE',
  WARNING: 'WARNING',
  EXPIRED: 'EXPIRED'
};

export class SessionTimeoutDraftRecoveryService {
  constructor(options = {}) {
    this.sessionTimeoutMs = options.sessionTimeoutMs || 15 * 60 * 1000; // 15 mins default
    this.warningWindowMs = options.warningWindowMs || 2 * 60 * 1000; // 2 mins warning
    this.sessions = new Map(); // sessionId -> SessionRecord
    this.drafts = new Map(); // draftKey (userId:formId) -> DraftRecord
  }

  /**
   * Initializes or refreshes a citizen session
   */
  touchSession(sessionId, userId) {
    if (!sessionId || !userId) {
      return { success: false, code: 'INVALID_SESSION', message: 'Session ID and User ID required.' };
    }

    const now = Date.now();
    const session = {
      sessionId,
      userId,
      lastActivityTime: now,
      expiresAt: now + this.sessionTimeoutMs,
      warningAt: now + this.sessionTimeoutMs - this.warningWindowMs
    };
    this.sessions.set(sessionId, session);

    return { success: true, session };
  }

  /**
   * Checks the status of a session against a reference timestamp
   */
  evaluateSession(sessionId, currentTime = Date.now()) {
    const session = this.sessions.get(sessionId);
    if (!session) {
      return { state: SESSION_STATE.EXPIRED, timeRemainingMs: 0 };
    }

    const timeRemainingMs = session.expiresAt - currentTime;
    if (timeRemainingMs <= 0) {
      return {
        state: SESSION_STATE.EXPIRED,
        timeRemainingMs: 0,
        message: 'Your session has expired due to inactivity. Unsaved drafts can be recovered upon sign-in.'
      };
    }

    if (currentTime >= session.warningAt) {
      return {
        state: SESSION_STATE.WARNING,
        timeRemainingMs,
        secondsRemaining: Math.ceil(timeRemainingMs / 1000),
        message: 'Your session will expire soon due to inactivity. Extend session or save your draft.'
      };
    }

    return {
      state: SESSION_STATE.ACTIVE,
      timeRemainingMs
    };
  }

  /**
   * Saves a safe draft snapshot without storing sensitive password or PIN fields
   */
  saveDraft(userId, formId, formData) {
    if (!userId || !formId) {
      return { success: false, code: 'INVALID_INPUT', message: 'User ID and Form ID required.' };
    }

    // Sanitize any accidentally submitted passwords or OTP fields
    const sanitizedData = { ...formData };
    delete sanitizedData.password;
    delete sanitizedData.otp;
    delete sanitizedData.pin;
    delete sanitizedData.aadhaarNumber;

    const draftKey = `${userId}:${formId}`;
    const draftRecord = {
      draftKey,
      userId,
      formId,
      formData: sanitizedData,
      savedAt: new Date().toISOString(),
      version: 1
    };

    if (this.drafts.has(draftKey)) {
      draftRecord.version = this.drafts.get(draftKey).version + 1;
    }

    this.drafts.set(draftKey, draftRecord);

    return {
      success: true,
      draftKey,
      savedAt: draftRecord.savedAt,
      version: draftRecord.version
    };
  }

  /**
   * Recovers a saved draft upon re-authentication
   */
  recoverDraft(userId, formId) {
    const draftKey = `${userId}:${formId}`;
    const draft = this.drafts.get(draftKey);
    if (!draft) {
      return { success: false, code: 'NO_DRAFT_FOUND', message: 'No draft found for this form.' };
    }

    return {
      success: true,
      draft
    };
  }

  clearDraft(userId, formId) {
    const draftKey = `${userId}:${formId}`;
    this.drafts.delete(draftKey);
    return { success: true };
  }
}

export default SessionTimeoutDraftRecoveryService;

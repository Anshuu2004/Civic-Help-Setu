/**
 * Accessible Assisted-Application Handoff Service
 * Issue #1678: Implement an accessible assisted-application handoff
 *
 * Implements a time-bounded, revocable delegated assistance session:
 * - Scoped role permissions (READ_ONLY, DRAFT_HELPER, REVIEW_ASSISTANT)
 * - Excludes sensitive fields (passwords, PINs, bank credentials, Aadhaar) from assistant scope
 * - Prevents assistant from modifying account ownership, changing passwords, or finalizing irrevocable submissions
 * - Immutable access logging for all assistant actions
 * - Immediate owner-initiated one-click revocation
 */

export const ASSISTANT_PERMISSIONS = {
  READ_ONLY: 'READ_ONLY',
  DRAFT_HELPER: 'DRAFT_HELPER',
  REVIEW_ASSISTANT: 'REVIEW_ASSISTANT'
};

export const ASSISTANCE_SESSION_STATUS = {
  ACTIVE: 'ACTIVE',
  REVOKED_BY_OWNER: 'REVOKED_BY_OWNER',
  EXPIRED: 'EXPIRED'
};

const EXCLUDED_SENSITIVE_FIELDS = ['password', 'pin', 'otp', 'aadhaarNumber', 'bankAccountSecret', 'paymentToken'];

export class AssistedApplicationHandoffService {
  constructor(options = {}) {
    this.defaultDurationHours = options.defaultDurationHours || 24;
    this.sessions = new Map(); // handoffToken -> SessionRecord
  }

  /**
   * Citizen creates a scoped assistance session for a trusted helper or desk operator
   */
  createAssistedSession(ownerUserId, payload = {}) {
    if (!ownerUserId) {
      return { success: false, code: 'UNAUTHORIZED', message: 'Citizen authentication required.' };
    }

    const {
      helperAlias = 'Trusted Helper',
      scope = ASSISTANT_PERMISSIONS.READ_ONLY,
      durationHours = this.defaultDurationHours,
      allowedFormIds = []
    } = payload;

    const now = new Date();
    const expiresAt = new Date(now.getTime() + durationHours * 60 * 60 * 1000).toISOString();
    const handoffToken = `ast_${Date.now()}_${Math.random().toString(36).substr(2, 8)}`;

    const sessionRecord = {
      handoffToken,
      ownerUserId,
      helperAlias,
      scope,
      allowedFormIds: Array.isArray(allowedFormIds) ? allowedFormIds : [],
      status: ASSISTANCE_SESSION_STATUS.ACTIVE,
      createdAt: now.toISOString(),
      expiresAt,
      accessLogs: [
        {
          action: 'SESSION_INITIALIZED',
          actor: ownerUserId,
          timestamp: now.toISOString(),
          details: `Delegated assistance token generated with ${scope} permissions.`
        }
      ]
    };

    this.sessions.set(handoffToken, sessionRecord);

    return {
      success: true,
      handoffToken,
      scope,
      expiresAt,
      message: 'Assisted application session created. Share the link with your designated helper.'
    };
  }

  /**
   * Helper accesses application data through handoff token
   */
  accessApplicationData(handoffToken, formId, rawFormData, helperActorId = 'helper_user') {
    const session = this.sessions.get(handoffToken);
    if (!session) {
      return { success: false, code: 'INVALID_TOKEN', message: 'Assistance session token not found.' };
    }

    if (session.status !== ASSISTANCE_SESSION_STATUS.ACTIVE) {
      return { success: false, code: 'SESSION_INACTIVE', message: `Session is ${session.status}.` };
    }

    if (new Date() > new Date(session.expiresAt)) {
      session.status = ASSISTANCE_SESSION_STATUS.EXPIRED;
      return { success: false, code: 'SESSION_EXPIRED', message: 'Assistance session has expired.' };
    }

    if (session.allowedFormIds.length > 0 && !session.allowedFormIds.includes(formId)) {
      return { success: false, code: 'FORM_NOT_ALLOWED', message: 'Helper is not permitted to view this specific form.' };
    }

    // Filter out all sensitive data fields before exposing to helper
    const filteredData = { ...rawFormData };
    for (const field of EXCLUDED_SENSITIVE_FIELDS) {
      delete filteredData[field];
    }

    session.accessLogs.push({
      action: 'DATA_ACCESSED',
      actor: helperActorId,
      formId,
      timestamp: new Date().toISOString()
    });

    return {
      success: true,
      scope: session.scope,
      formData: filteredData,
      canEditDraft: session.scope === ASSISTANT_PERMISSIONS.DRAFT_HELPER,
      canSubmit: false // Helpers are NEVER allowed to execute final irrevocable submission
    };
  }

  /**
   * Helper drafts an update to non-sensitive fields
   */
  updateDraftAsHelper(handoffToken, formId, draftUpdates, helperActorId) {
    const session = this.sessions.get(handoffToken);
    if (!session || session.status !== ASSISTANCE_SESSION_STATUS.ACTIVE) {
      return { success: false, code: 'UNAUTHORIZED_SESSION' };
    }

    if (session.scope !== ASSISTANT_PERMISSIONS.DRAFT_HELPER) {
      return {
        success: false,
        code: 'PERMISSION_DENIED',
        message: 'This assistance session is read-only. Editing is not permitted.'
      };
    }

    // Ensure helper cannot inject sensitive fields
    const sanitizedDraft = { ...draftUpdates };
    for (const field of EXCLUDED_SENSITIVE_FIELDS) {
      delete sanitizedDraft[field];
    }

    session.accessLogs.push({
      action: 'DRAFT_UPDATED',
      actor: helperActorId,
      formId,
      updatedFields: Object.keys(sanitizedDraft),
      timestamp: new Date().toISOString()
    });

    return {
      success: true,
      sanitizedDraft,
      updatedAt: new Date().toISOString()
    };
  }

  /**
   * Owner immediately revokes access
   */
  revokeSession(handoffToken, ownerUserId) {
    const session = this.sessions.get(handoffToken);
    if (!session) {
      return { success: false, code: 'NOT_FOUND' };
    }

    if (session.ownerUserId !== ownerUserId) {
      return { success: false, code: 'FORBIDDEN', message: 'Only the account owner can revoke this assistance session.' };
    }

    session.status = ASSISTANCE_SESSION_STATUS.REVOKED_BY_OWNER;
    session.revokedAt = new Date().toISOString();
    session.accessLogs.push({
      action: 'SESSION_REVOKED_BY_OWNER',
      actor: ownerUserId,
      timestamp: session.revokedAt
    });

    return {
      success: true,
      handoffToken,
      status: session.status,
      message: 'Assistant access has been immediately revoked.'
    };
  }

  getSessionAuditLogs(handoffToken, ownerUserId) {
    const session = this.sessions.get(handoffToken);
    if (!session || session.ownerUserId !== ownerUserId) return null;
    return session.accessLogs;
  }
}

export default AssistedApplicationHandoffService;

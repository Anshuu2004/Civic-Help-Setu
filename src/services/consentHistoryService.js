/**
 * Consent History for Optional Data Processing Service
 * Issue #1556: Build a consent history page for optional data processing
 *
 * Implements granular, auditable consent management for optional civic features
 * (e.g. SMS updates, offline caching, localized scheme recommendations, AI explanation logs)
 * with timestamped consent grant, revocation, and version history.
 */

export const CONSENT_PURPOSES = {
  SMS_APPLICATION_UPDATES: 'SMS_APPLICATION_UPDATES',
  OFFLINE_STORAGE_SYNC: 'OFFLINE_STORAGE_SYNC',
  LOCALIZED_SCHEME_RECOMMENDATIONS: 'LOCALIZED_SCHEME_RECOMMENDATIONS',
  ANALYTICS_EXPERIENCE_IMPROVEMENT: 'ANALYTICS_EXPERIENCE_IMPROVEMENT'
};

export const CONSENT_ACTIONS = {
  GRANTED: 'GRANTED',
  REVOKED: 'REVOKED'
};

export class ConsentHistoryService {
  constructor() {
    this.userConsentStates = new Map(); // userId -> Map(purpose -> boolean)
    this.auditLogs = new Map(); // userId -> Array(AuditEntry)
  }

  /**
   * Records a user's consent choice (grant or revoke)
   */
  recordConsentDecision(userId, purpose, action, context = {}) {
    if (!userId || typeof userId !== 'string') {
      return { success: false, code: 'UNAUTHORIZED', message: 'Valid user identification required.' };
    }

    if (!Object.values(CONSENT_PURPOSES).includes(purpose)) {
      return { success: false, code: 'INVALID_PURPOSE', message: 'Unknown consent purpose specified.' };
    }

    if (!Object.values(CONSENT_ACTIONS).includes(action)) {
      return { success: false, code: 'INVALID_ACTION', message: 'Action must be GRANTED or REVOKED.' };
    }

    if (!this.userConsentStates.has(userId)) {
      this.userConsentStates.set(userId, new Map());
    }
    const userMap = this.userConsentStates.get(userId);
    const isGranted = action === CONSENT_ACTIONS.GRANTED;
    userMap.set(purpose, isGranted);

    if (!this.auditLogs.has(userId)) {
      this.auditLogs.set(userId, []);
    }
    const logList = this.auditLogs.get(userId);

    const logEntry = {
      logId: `cns_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
      purpose,
      action,
      timestamp: new Date().toISOString(),
      policyVersion: context.policyVersion || 'v1.0-2026',
      consentChannel: context.channel || 'WEB_PORTAL'
    };
    logList.unshift(logEntry); // Most recent first

    return {
      success: true,
      purpose,
      action,
      effectiveTimestamp: logEntry.timestamp
    };
  }

  /**
   * Retrieves active consents and full chronological audit history
   */
  getUserConsentOverview(userId) {
    if (!userId) {
      return { success: false, code: 'UNAUTHORIZED', message: 'User identification required.' };
    }

    const userMap = this.userConsentStates.get(userId) || new Map();
    const currentConsents = {};
    for (const p of Object.values(CONSENT_PURPOSES)) {
      currentConsents[p] = userMap.get(p) || false;
    }

    const history = this.auditLogs.get(userId) || [];

    return {
      success: true,
      currentConsents,
      history
    };
  }

  /**
   * Checks if an optional processing activity is allowed for a user
   */
  hasConsent(userId, purpose) {
    const userMap = this.userConsentStates.get(userId);
    if (!userMap) return false;
    return Boolean(userMap.get(purpose));
  }
}

export default ConsentHistoryService;

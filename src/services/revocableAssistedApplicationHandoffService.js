/**
 * revocableAssistedApplicationHandoffService.js
 *
 * Revocable Assisted-Application Handoff (#1697)
 * Enables vulnerable, elderly, or digitally illiterate citizens to delegate
 * application drafting to a trusted helper, CSC VLE operator, or family member:
 * - Granular, time-bound delegation tokens
 * - Principle of least privilege: Read-only draft assistance, no auto-submission or payment delegation
 * - Instant citizen one-click revocation
 * - Immutable access logging
 */

export const DELEGATION_SCOPES = {
  VIEW_DRAFT: 'VIEW_DRAFT',
  EDIT_DRAFT: 'EDIT_DRAFT',
  UPLOAD_ATTACHMENT: 'UPLOAD_ATTACHMENT'
};

export const DELEGATION_STATUS = {
  ACTIVE: 'ACTIVE',
  REVOKED: 'REVOKED',
  EXPIRED: 'EXPIRED'
};

export class RevocableAssistedApplicationHandoffService {
  constructor() {
    this.delegations = new Map();
    this.auditLogs = [];
  }

  /**
   * Citizen grants assisted-drafting access to a helper.
   */
  createDelegation({ citizenId, helperId, applicationId, scopes = [DELEGATION_SCOPES.VIEW_DRAFT, DELEGATION_SCOPES.EDIT_DRAFT], expiresInHours = 24 }) {
    if (!citizenId || !helperId || !applicationId) {
      throw new Error('citizenId, helperId, and applicationId are required.');
    }

    const delegationId = `del_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const expiresAt = new Date(Date.now() + expiresInHours * 60 * 60 * 1000).toISOString();

    const delegation = {
      delegationId,
      citizenId,
      helperId,
      applicationId,
      scopes,
      status: DELEGATION_STATUS.ACTIVE,
      createdAt: new Date().toISOString(),
      expiresAt,
      revokedAt: null
    };

    this.delegations.set(delegationId, delegation);
    this._logAction(delegationId, 'DELEGATION_GRANTED', citizenId, `Access granted for ${expiresInHours}h.`);

    return delegation;
  }

  /**
   * Helper attempts to access or modify the application draft.
   */
  assertAccess(delegationId, helperId, requestedScope) {
    const delegation = this.delegations.get(delegationId);
    if (!delegation) {
      throw new Error('Delegation authorization token not found.');
    }

    if (delegation.status === DELEGATION_STATUS.REVOKED) {
      throw new Error('Access denied: Citizen has revoked this delegation.');
    }

    if (new Date(delegation.expiresAt).getTime() < Date.now()) {
      delegation.status = DELEGATION_STATUS.EXPIRED;
      throw new Error('Access denied: Delegation token has expired.');
    }

    if (delegation.helperId !== helperId) {
      throw new Error('Access denied: Unauthorized helper.');
    }

    if (!delegation.scopes.includes(requestedScope)) {
      throw new Error(`Access denied: Scope '${requestedScope}' is not permitted by citizen.`);
    }

    this._logAction(delegationId, 'DRAFT_ACCESSED', helperId, `Exercised scope '${requestedScope}'.`);
    return true;
  }

  /**
   * Immediate citizen revocation.
   */
  revokeDelegation(delegationId, citizenId, reason = 'Citizen revoked access') {
    const delegation = this.delegations.get(delegationId);
    if (!delegation) {
      throw new Error('Delegation not found.');
    }

    if (delegation.citizenId !== citizenId) {
      throw new Error('Unauthorized: Only the granting citizen can revoke this delegation.');
    }

    delegation.status = DELEGATION_STATUS.REVOKED;
    delegation.revokedAt = new Date().toISOString();
    delegation.revocationReason = reason;

    this._logAction(delegationId, 'DELEGATION_REVOKED', citizenId, reason);
    return delegation;
  }

  _logAction(delegationId, action, actorId, details) {
    this.auditLogs.push({
      logId: `log_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
      delegationId,
      action,
      actorId,
      details,
      timestamp: new Date().toISOString()
    });
  }

  getAuditLogs(delegationId) {
    return this.auditLogs.filter(l => l.delegationId === delegationId);
  }
}

export const revocableAssistedApplicationHandoffService = new RevocableAssistedApplicationHandoffService();

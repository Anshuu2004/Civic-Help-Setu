/**
 * consentAwareCivicDataSharingGatewayService.js
 *
 * Consent-Aware Civic Data Sharing Gateway (#1746)
 * Enforces citizen-controlled, purpose-limited data sharing between civic workflows and government systems:
 * - Deny-by-default architecture: No cross-service data transmission without active, verified citizen consent
 * - Granular scope specification (e.g. `SCOPE_ADDRESS_VERIFICATION`, `SCOPE_INCOME_BRACKET`)
 * - Time-bound consent expiration and instant one-click citizen revocation
 * - Immutable transfer audit logging
 */

export const CONSENT_STATUS = {
  ACTIVE: 'ACTIVE',
  EXPIRED: 'EXPIRED',
  REVOKED: 'REVOKED'
};

export class ConsentAwareCivicDataSharingGatewayService {
  constructor() {
    this.consents = new Map(); // consentId -> ConsentRecord
    this.auditLogs = [];
  }

  /**
   * Registers explicit, purpose-limited consent granted by a citizen.
   */
  grantConsent({
    citizenHash,
    requestingServiceId,
    purpose,
    allowedScopes = [],
    validityHours = 24
  }) {
    if (!citizenHash || !requestingServiceId || !purpose || allowedScopes.length === 0) {
      throw new Error('citizenHash, requestingServiceId, purpose, and allowedScopes are required.');
    }

    const consentId = `cst_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const expiresAt = new Date(Date.now() + validityHours * 60 * 60 * 1000).toISOString();

    const consent = {
      consentId,
      citizenHash,
      requestingServiceId,
      purpose,
      allowedScopes,
      status: CONSENT_STATUS.ACTIVE,
      grantedAt: new Date().toISOString(),
      expiresAt,
      revokedAt: null
    };

    this.consents.set(consentId, consent);
    this._logTransfer(consentId, 'CONSENT_GRANTED', citizenHash, requestingServiceId, allowedScopes);
    return consent;
  }

  /**
   * Evaluates whether a requested data exchange is authorized under active consent.
   * Throws an error if consent is missing, expired, revoked, or scope not allowed.
   */
  authorizeDataTransfer(consentId, requestingServiceId, requestedScope) {
    const consent = this.consents.get(consentId);

    // Deny by default
    if (!consent) {
      throw new Error('Access Denied: No consent record found. Deny-by-default policy enforced.');
    }

    if (consent.status === CONSENT_STATUS.REVOKED) {
      throw new Error('Access Denied: Citizen has explicitly revoked consent for this data sharing.');
    }

    if (new Date(consent.expiresAt).getTime() < Date.now()) {
      consent.status = CONSENT_STATUS.EXPIRED;
      throw new Error('Access Denied: Consent authorization has expired.');
    }

    if (consent.requestingServiceId !== requestingServiceId) {
      throw new Error(`Access Denied: Service '${requestingServiceId}' is not authorized under this consent.`);
    }

    if (!consent.allowedScopes.includes(requestedScope)) {
      throw new Error(`Access Denied: Scope '${requestedScope}' is not permitted by citizen.`);
    }

    this._logTransfer(consentId, 'DATA_DISPATCHED', consent.citizenHash, requestingServiceId, [requestedScope]);
    return {
      authorized: true,
      consentId,
      requestedScope,
      dispatchedAt: new Date().toISOString()
    };
  }

  /**
   * Immediate citizen revocation of granted consent.
   */
  revokeConsent(consentId, citizenHash, reason = 'Citizen revoked consent') {
    const consent = this.consents.get(consentId);
    if (!consent) {
      throw new Error('Consent record not found.');
    }

    if (consent.citizenHash !== citizenHash) {
      throw new Error('Unauthorized: Only the citizen owner can revoke this consent.');
    }

    consent.status = CONSENT_STATUS.REVOKED;
    consent.revokedAt = new Date().toISOString();
    consent.revocationReason = reason;

    this._logTransfer(consentId, 'CONSENT_REVOKED', citizenHash, consent.requestingServiceId, []);
    return consent;
  }

  _logTransfer(consentId, action, citizenHash, targetService, scopes) {
    this.auditLogs.push({
      logId: `log_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
      consentId,
      action,
      citizenHash,
      targetService,
      scopes,
      timestamp: new Date().toISOString()
    });
  }

  getAuditTrail(consentId) {
    return this.auditLogs.filter(l => l.consentId === consentId);
  }
}

export const consentAwareCivicDataSharingGatewayService = new ConsentAwareCivicDataSharingGatewayService();

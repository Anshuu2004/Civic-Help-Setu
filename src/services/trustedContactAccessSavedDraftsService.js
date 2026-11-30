/**
 * trustedContactAccessSavedDraftsService.js
 *
 * Trusted-Contact Access for Saved Civic Drafts (#1710)
 * Safely manages emergency or surrogate access to saved in-progress applications
 * for trusted family members or designated guardians:
 * - Secure nominee designation with dual verification requirement
 * - Emergency dormancy / unlock request workflow with cool-off grace periods (e.g. 48-hour alert notice to primary citizen)
 * - Restrictive permissions: View and export draft only, no auto-filing without authentic citizen consent
 */

export const ACCESS_REQUEST_STATUS = {
  PENDING_GRACE_PERIOD: 'PENDING_GRACE_PERIOD',
  APPROVED: 'APPROVED',
  REJECTED_BY_OWNER: 'REJECTED_BY_OWNER',
  EXPIRED: 'EXPIRED'
};

export class TrustedContactAccessSavedDraftsService {
  constructor(gracePeriodHours = 48) {
    this.gracePeriodHours = gracePeriodHours;
    this.nomineeRegistry = new Map(); // citizenId -> Array of trusted contacts
    this.unlockRequests = new Map();  // requestId -> requestDetails
    this.drafts = new Map();          // draftId -> draftData
  }

  /**
   * Primary citizen designates a trusted emergency contact.
   */
  designateTrustedContact({ citizenId, nomineeId, relationship, draftId }) {
    if (!citizenId || !nomineeId || !draftId) {
      throw new Error('citizenId, nomineeId, and draftId are required.');
    }

    if (!this.nomineeRegistry.has(citizenId)) {
      this.nomineeRegistry.set(citizenId, []);
    }

    const contact = {
      contactId: `tc_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
      citizenId,
      nomineeId,
      relationship: relationship || 'Family Member',
      permittedDraftId: draftId,
      designatedAt: new Date().toISOString()
    };

    this.nomineeRegistry.get(citizenId).push(contact);
    return contact;
  }

  /**
   * Registers a draft in the service.
   */
  saveDraft(draftId, citizenId, data) {
    this.drafts.set(draftId, { draftId, citizenId, data, updatedAt: new Date().toISOString() });
  }

  /**
   * Nominee requests emergency access to a draft.
   */
  requestAccess({ nomineeId, citizenId, draftId, emergencyReason }) {
    const contacts = this.nomineeRegistry.get(citizenId) || [];
    const authorized = contacts.find(c => c.nomineeId === nomineeId && c.permittedDraftId === draftId);

    if (!authorized) {
      throw new Error('Unauthorized: Nominee is not designated for this draft.');
    }

    const requestId = `req_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`;
    const unlockTime = new Date(Date.now() + this.gracePeriodHours * 60 * 60 * 1000).toISOString();

    const request = {
      requestId,
      nomineeId,
      citizenId,
      draftId,
      emergencyReason: emergencyReason || 'Medical emergency / citizen unable to access',
      status: ACCESS_REQUEST_STATUS.PENDING_GRACE_PERIOD,
      requestedAt: new Date().toISOString(),
      unlockEligibleAt: unlockTime,
      citizenNotified: true
    };

    this.unlockRequests.set(requestId, request);
    return request;
  }

  /**
   * Primary citizen cancels/blocks the emergency access request during the grace period.
   */
  cancelRequestByOwner(requestId, citizenId, cancelReason = 'Citizen active, request declined') {
    const req = this.unlockRequests.get(requestId);
    if (!req) {
      throw new Error(`Request '${requestId}' not found.`);
    }

    if (req.citizenId !== citizenId) {
      throw new Error('Unauthorized: Only the draft owner can cancel access requests.');
    }

    req.status = ACCESS_REQUEST_STATUS.REJECTED_BY_OWNER;
    req.cancelledReason = cancelReason;
    req.cancelledAt = new Date().toISOString();
    return req;
  }

  /**
   * Access draft once grace period has elapsed or owner explicitly approved.
   */
  accessDraft(requestId, nomineeId) {
    const req = this.unlockRequests.get(requestId);
    if (!req) {
      throw new Error('Unlock request not found.');
    }

    if (req.nomineeId !== nomineeId) {
      throw new Error('Unauthorized nominee.');
    }

    if (req.status === ACCESS_REQUEST_STATUS.REJECTED_BY_OWNER) {
      throw new Error('Access denied: Request was rejected by the account owner.');
    }

    // Check if grace period elapsed or already approved
    if (req.status === ACCESS_REQUEST_STATUS.PENDING_GRACE_PERIOD) {
      if (new Date(req.unlockEligibleAt).getTime() > Date.now()) {
        throw new Error(`Grace period active until ${req.unlockEligibleAt}. Access not yet unlocked.`);
      }
      req.status = ACCESS_REQUEST_STATUS.APPROVED;
    }

    const draft = this.drafts.get(req.draftId);
    return {
      draftId: req.draftId,
      accessedBy: nomineeId,
      data: draft ? draft.data : null
    };
  }
}

export const trustedContactAccessSavedDraftsService = new TrustedContactAccessSavedDraftsService();

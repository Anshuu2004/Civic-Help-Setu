/**
 * Civic Appointment Waitlist and Cancellation Notification Flow Service
 * Issue #1677: Build a civic appointment waitlist and cancellation notification flow
 *
 * Implements a fair, privacy-safe appointment waitlist system:
 * - Transparent FIFO / Priority ordering rules
 * - Slot cancellation release triggers automated offer generation
 * - Configurable offer acceptance window (e.g., 30 minutes)
 * - Automatic cascade to the next queued person if an offer lapses
 * - Privacy-preserving notifications with zero sensitive PII or Aadhaar leakage
 */

export const WAITLIST_STATUS = {
  QUEUED: 'QUEUED',
  OFFERED: 'OFFERED',
  ACCEPTED: 'ACCEPTED',
  EXPIRED: 'EXPIRED',
  CANCELLED_BY_USER: 'CANCELLED_BY_USER'
};

export class CivicAppointmentWaitlistService {
  constructor(options = {}) {
    this.offerWindowMinutes = options.offerWindowMinutes || 30;
    this.waitlists = new Map(); // centerSlotKey -> Array(WaitlistEntry)
    this.activeOffers = new Map(); // offerId -> OfferRecord
  }

  /**
   * Joins the waitlist for a specific service center and date
   */
  joinWaitlist(centerCode, slotDate, userId, userContactAlias = 'anon') {
    if (!centerCode || !slotDate || !userId) {
      return { success: false, code: 'INVALID_INPUT', message: 'Center, slot date, and user ID required.' };
    }

    const key = `${centerCode}:${slotDate}`;
    if (!this.waitlists.has(key)) {
      this.waitlists.set(key, []);
    }

    const queue = this.waitlists.get(key);
    const existing = queue.find(e => e.userId === userId && [WAITLIST_STATUS.QUEUED, WAITLIST_STATUS.OFFERED].includes(e.status));
    if (existing) {
      return { success: false, code: 'ALREADY_QUEUED', message: 'Citizen is already on the active waitlist for this slot.' };
    }

    const queuePosition = queue.filter(e => e.status === WAITLIST_STATUS.QUEUED).length + 1;
    const entryId = `wtl_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;

    const entry = {
      entryId,
      userId,
      userContactAlias, // e.g. masked phone/email token, never raw PII
      centerCode,
      slotDate,
      joinedAt: new Date().toISOString(),
      status: WAITLIST_STATUS.QUEUED
    };

    queue.push(entry);

    return {
      success: true,
      entryId,
      queuePosition,
      orderingPolicy: 'FAIR_FIFO_WITH_TIME_WINDOWED_OFFERS'
    };
  }

  /**
   * Citizen voluntarily leaves the waitlist
   */
  leaveWaitlist(centerCode, slotDate, userId) {
    const key = `${centerCode}:${slotDate}`;
    const queue = this.waitlists.get(key) || [];
    const entry = queue.find(e => e.userId === userId && e.status === WAITLIST_STATUS.QUEUED);

    if (!entry) {
      return { success: false, code: 'NOT_FOUND', message: 'Active waitlist entry not found.' };
    }

    entry.status = WAITLIST_STATUS.CANCELLED_BY_USER;
    entry.cancelledAt = new Date().toISOString();

    return { success: true, message: 'Successfully removed from the waitlist.' };
  }

  /**
   * Releases a cancelled slot, triggering an offer to the next eligible person in queue
   */
  releaseCancelledSlot(centerCode, slotDate, slotTime, now = new Date()) {
    const key = `${centerCode}:${slotDate}`;
    const queue = this.waitlists.get(key) || [];

    const nextApplicant = queue.find(e => e.status === WAITLIST_STATUS.QUEUED);
    if (!nextApplicant) {
      return { success: true, message: 'Slot released, but no queued citizens waiting for this date.', offerGenerated: false };
    }

    const offerId = `ofr_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
    const expiresAt = new Date(now.getTime() + this.offerWindowMinutes * 60 * 1000).toISOString();

    nextApplicant.status = WAITLIST_STATUS.OFFERED;
    nextApplicant.offeredAt = now.toISOString();

    const offer = {
      offerId,
      entryId: nextApplicant.entryId,
      userId: nextApplicant.userId,
      centerCode,
      slotDate,
      slotTime,
      expiresAt,
      claimed: false,
      notificationPayload: {
        title: 'Appointment Slot Available',
        body: `A slot opened at center ${centerCode} on ${slotDate} (${slotTime}). Accept within ${this.offerWindowMinutes} minutes.`,
        sensitiveDataRedacted: true
      }
    };

    this.activeOffers.set(offerId, offer);

    return {
      success: true,
      offerGenerated: true,
      offerId,
      offeredToUser: nextApplicant.userId,
      expiresAt,
      notification: offer.notificationPayload
    };
  }

  /**
   * Applicant accepts the offered slot
   */
  acceptOffer(offerId, userId) {
    const offer = this.activeOffers.get(offerId);
    if (!offer) {
      return { success: false, code: 'OFFER_NOT_FOUND', message: 'Offer does not exist.' };
    }

    if (offer.userId !== userId) {
      return { success: false, code: 'FORBIDDEN', message: 'Cannot claim another citizen’s slot offer.' };
    }

    if (new Date() > new Date(offer.expiresAt)) {
      return { success: false, code: 'OFFER_EXPIRED', message: 'Slot offer has lapsed.' };
    }

    offer.claimed = true;
    const key = `${offer.centerCode}:${offer.slotDate}`;
    const queue = this.waitlists.get(key) || [];
    const entry = queue.find(e => e.entryId === offer.entryId);
    if (entry) {
      entry.status = WAITLIST_STATUS.ACCEPTED;
    }

    return {
      success: true,
      centerCode: offer.centerCode,
      slotDate: offer.slotDate,
      slotTime: offer.slotTime,
      confirmed: true
    };
  }

  /**
   * Evaluates expired offers and cascades the slot to the next applicant in line
   */
  cascadeExpiredOffers(now = new Date()) {
    const cascaded = [];
    const nowMs = now.getTime();

    for (const [offerId, offer] of this.activeOffers.entries()) {
      if (!offer.claimed) {
        const expMs = new Date(offer.expiresAt).getTime();
        if (nowMs > expMs) {
          const key = `${offer.centerCode}:${offer.slotDate}`;
          const queue = this.waitlists.get(key) || [];
          const entry = queue.find(e => e.entryId === offer.entryId);
          if (entry && entry.status === WAITLIST_STATUS.OFFERED) {
            entry.status = WAITLIST_STATUS.EXPIRED;
          }

          this.activeOffers.delete(offerId);

          // Re-offer slot to the next queued person
          const nextOffer = this.releaseCancelledSlot(offer.centerCode, offer.slotDate, offer.slotTime, now);
          cascaded.push({ expiredOfferId: offerId, nextOffer });
        }
      }
    }

    return cascaded;
  }
}

export default CivicAppointmentWaitlistService;

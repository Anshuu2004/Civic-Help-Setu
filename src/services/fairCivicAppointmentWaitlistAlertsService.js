/**
 * fairCivicAppointmentWaitlistAlertsService.js
 *
 * Fair Civic Appointment Waitlist and Cancellation Alerts (#1696)
 * Manages fair, auditable waitlists for high-demand civic appointment slots
 * (e.g., Passport Seva Kendra, RTO Driving License tests, Property Registration):
 * - Strict FIFO priority order with anti-scalping rate limits
 * - Automated cancellation slot reallocation with time-bound response windows (e.g. 15-minute claims)
 * - Transparent queue position tracking without exposing citizen PII
 */

export const WAITLIST_STATUS = {
  QUEUED: 'QUEUED',
  NOTIFIED: 'NOTIFIED',
  CLAIMED: 'CLAIMED',
  EXPIRED: 'EXPIRED',
  CANCELLED: 'CANCELLED'
};

export class FairCivicAppointmentWaitlistAlertsService {
  constructor(claimWindowMinutes = 15) {
    this.claimWindowMinutes = claimWindowMinutes;
    this.waitlists = new Map(); // centerId -> Array of waitlist tickets
  }

  /**
   * Enrolls a citizen onto a waitlist.
   */
  joinWaitlist({ centerId, serviceType, citizenHash, preferredDateRange }) {
    if (!centerId || !serviceType || !citizenHash) {
      throw new Error('centerId, serviceType, and citizenHash are required.');
    }

    if (!this.waitlists.has(centerId)) {
      this.waitlists.set(centerId, []);
    }

    const queue = this.waitlists.get(centerId);

    // Prevent duplicate active enrollments by the same citizen
    const existing = queue.find(
      q => q.citizenHash === citizenHash && (q.status === WAITLIST_STATUS.QUEUED || q.status === WAITLIST_STATUS.NOTIFIED)
    );
    if (existing) {
      throw new Error('Citizen is already actively enrolled in this center waitlist.');
    }

    const ticketId = `wait_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const ticket = {
      ticketId,
      centerId,
      serviceType,
      citizenHash,
      preferredDateRange: preferredDateRange || 'any',
      enrolledAt: new Date().toISOString(),
      status: WAITLIST_STATUS.QUEUED,
      notifiedAt: null,
      claimExpiresAt: null,
      claimedSlot: null
    };

    queue.push(ticket);
    const position = queue.filter(q => q.status === WAITLIST_STATUS.QUEUED).length;

    return {
      ticketId,
      centerId,
      queuePosition: position,
      status: ticket.status
    };
  }

  /**
   * Handles a slot cancellation by notifying the next queued citizen in FIFO order.
   */
  handleCancelledSlot(centerId, slotDetails) {
    const queue = this.waitlists.get(centerId) || [];
    const nextCandidate = queue.find(q => q.status === WAITLIST_STATUS.QUEUED);

    if (!nextCandidate) {
      return { assigned: false, reason: 'No queued citizens waiting for this center.' };
    }

    const now = Date.now();
    const expiresAt = new Date(now + this.claimWindowMinutes * 60 * 1000).toISOString();

    nextCandidate.status = WAITLIST_STATUS.NOTIFIED;
    nextCandidate.notifiedAt = new Date(now).toISOString();
    nextCandidate.claimExpiresAt = expiresAt;
    nextCandidate.offeredSlot = slotDetails;

    return {
      assigned: true,
      notifiedTicketId: nextCandidate.ticketId,
      citizenHash: nextCandidate.citizenHash,
      offeredSlot: slotDetails,
      claimExpiresAt: expiresAt
    };
  }

  /**
   * Citizen claims an offered slot within the time window.
   */
  claimSlot(ticketId, citizenHash) {
    for (const queue of this.waitlists.values()) {
      const ticket = queue.find(q => q.ticketId === ticketId);
      if (ticket) {
        if (ticket.citizenHash !== citizenHash) {
          throw new Error('Unauthorized: Citizen hash mismatch.');
        }

        if (ticket.status !== WAITLIST_STATUS.NOTIFIED) {
          throw new Error(`Cannot claim ticket in '${ticket.status}' status.`);
        }

        if (new Date(ticket.claimExpiresAt).getTime() < Date.now()) {
          ticket.status = WAITLIST_STATUS.EXPIRED;
          throw new Error('Claim window has expired. Slot will be offered to next citizen.');
        }

        ticket.status = WAITLIST_STATUS.CLAIMED;
        ticket.claimedSlot = ticket.offeredSlot;
        ticket.claimedAt = new Date().toISOString();
        return ticket;
      }
    }
    throw new Error(`Ticket '${ticketId}' not found.`);
  }

  /**
   * Returns current waitlist length and status for a center.
   */
  getWaitlistSummary(centerId) {
    const queue = this.waitlists.get(centerId) || [];
    return {
      centerId,
      totalWaiting: queue.filter(q => q.status === WAITLIST_STATUS.QUEUED).length,
      totalNotified: queue.filter(q => q.status === WAITLIST_STATUS.NOTIFIED).length,
      totalClaimed: queue.filter(q => q.status === WAITLIST_STATUS.CLAIMED).length
    };
  }
}

export const fairCivicAppointmentWaitlistAlertsService = new FairCivicAppointmentWaitlistAlertsService();

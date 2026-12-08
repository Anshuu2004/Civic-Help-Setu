/**
 * Screen-Reader Live Region & Async Form Announcements Service
 * Issue #1561: Add screen-reader announcements for asynchronous form states
 *
 * Coordinates accessible live-region messages (polite vs. assertive)
 * for asynchronous civic operations: background validation, draft auto-saving,
 * network retry cycles, and dynamic field injections.
 */

export const ANNOUNCEMENT_PRIORITY = {
  POLITE: 'polite', // aria-live="polite" (waits for speaker pause)
  ASSERTIVE: 'assertive' // aria-live="assertive" (interrupts immediately for errors)
};

export class ScreenReaderAnnouncerService {
  constructor() {
    this.announcementQueue = [];
    this.activeMessages = {
      polite: '',
      assertive: ''
    };
  }

  /**
   * Dispatches an accessible message to screen readers
   */
  announce(message, priority = ANNOUNCEMENT_PRIORITY.POLITE) {
    if (!message || typeof message !== 'string') {
      return { announced: false, code: 'EMPTY_MESSAGE' };
    }

    const cleanMessage = message.trim();
    const livePriority = priority === ANNOUNCEMENT_PRIORITY.ASSERTIVE
      ? ANNOUNCEMENT_PRIORITY.ASSERTIVE
      : ANNOUNCEMENT_PRIORITY.POLITE;

    this.activeMessages[livePriority] = cleanMessage;

    const entry = {
      id: `ann_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      message: cleanMessage,
      priority: livePriority,
      timestamp: new Date().toISOString()
    };

    this.announcementQueue.push(entry);

    return {
      announced: true,
      entry
    };
  }

  /**
   * Helper generator for standard civic form state announcements
   */
  announceFormState(eventType, context = {}) {
    switch (eventType) {
      case 'AUTOSAVE_SUCCESS':
        return this.announce(
          `Draft auto-saved successfully at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`,
          ANNOUNCEMENT_PRIORITY.POLITE
        );

      case 'VALIDATION_ERRORS':
        const count = context.errorCount || 1;
        return this.announce(
          `Form submission contains ${count} error${count > 1 ? 's' : ''}. Please review invalid fields above.`,
          ANNOUNCEMENT_PRIORITY.ASSERTIVE
        );

      case 'NETWORK_RETRYING':
        return this.announce(
          'Network connection interrupted. Retrying document submission in 5 seconds...',
          ANNOUNCEMENT_PRIORITY.POLITE
        );

      case 'SUBMISSION_CONFIRMED':
        return this.announce(
          `Application submitted successfully. Your acknowledgment tracking reference is ${context.refNo || 'generated'}.`,
          ANNOUNCEMENT_PRIORITY.POLITE
        );

      default:
        return this.announce(context.message || 'Status updated.', ANNOUNCEMENT_PRIORITY.POLITE);
    }
  }

  getActivePoliteMessage() {
    return this.activeMessages.polite;
  }

  getActiveAssertiveMessage() {
    return this.activeMessages.assertive;
  }

  clearAnnouncements() {
    this.activeMessages.polite = '';
    this.activeMessages.assertive = '';
    this.announcementQueue = [];
  }
}

export default ScreenReaderAnnouncerService;

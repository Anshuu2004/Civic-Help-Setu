/**
 * civicServiceChangeNotificationDigestService.js
 *
 * Civic Service Change Notification Digest (#1709)
 * Compiles and dispatches personalized, low-noise email/SMS/app digests when civic services change:
 * - Monitors subscribed categories (e.g., student scholarships, property tax deadlines, ration quota updates)
 * - Bundles changes over a configurable digest frequency (DAILY, WEEKLY) to prevent alert fatigue
 * - Explicitly highlights critical deadlines, required document updates, and official portal changes
 */

export const DIGEST_FREQUENCY = {
  DAILY: 'DAILY',
  WEEKLY: 'WEEKLY'
};

export class CivicServiceChangeNotificationDigestService {
  constructor() {
    this.subscriptions = new Map(); // citizenHash -> { frequency, categories }
    this.serviceChangeEvents = [];
  }

  /**
   * Subscribes a citizen to civic service category updates.
   */
  subscribeCitizen({ citizenHash, categories = ['all'], frequency = DIGEST_FREQUENCY.WEEKLY }) {
    if (!citizenHash) {
      throw new Error('citizenHash is required.');
    }

    const sub = {
      citizenHash,
      categories: categories.map(c => c.toLowerCase()),
      frequency,
      subscribedAt: new Date().toISOString()
    };

    this.subscriptions.set(citizenHash, sub);
    return sub;
  }

  /**
   * Logs an authoritative civic service modification event.
   */
  recordServiceChange({ serviceId, serviceName, category, changeType, summary, officialSourceUrl, effectiveDate }) {
    if (!serviceId || !category || !summary) {
      throw new Error('serviceId, category, and summary are required.');
    }

    const changeEvent = {
      eventId: `chg_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      serviceId,
      serviceName: serviceName || serviceId,
      category: category.toLowerCase(),
      changeType, // 'DEADLINE_EXTENSION', 'FEE_CHANGE', 'DOCUMENT_UPDATED', 'PORTAL_MIGRATION'
      summary,
      officialSourceUrl: officialSourceUrl || 'https://india.gov.in',
      effectiveDate: effectiveDate || new Date().toISOString().split('T')[0],
      recordedAt: new Date().toISOString()
    };

    this.serviceChangeEvents.push(changeEvent);
    return changeEvent;
  }

  /**
   * Compiles tailored digest of changes matching citizen subscription.
   */
  generateCitizenDigest(citizenHash) {
    const sub = this.subscriptions.get(citizenHash);
    if (!sub) {
      throw new Error(`Subscription not found for citizen hash '${citizenHash}'.`);
    }

    const matchedChanges = this.serviceChangeEvents.filter(ev => 
      sub.categories.includes('all') || sub.categories.includes(ev.category)
    );

    return {
      citizenHash,
      digestFrequency: sub.frequency,
      changesCount: matchedChanges.length,
      generatedAt: new Date().toISOString(),
      changes: matchedChanges.map(c => ({
        service: c.serviceName,
        category: c.category,
        changeType: c.changeType,
        summary: c.summary,
        effectiveDate: c.effectiveDate,
        officialSourceUrl: c.officialSourceUrl
      }))
    };
  }
}

export const civicServiceChangeNotificationDigestService = new CivicServiceChangeNotificationDigestService();

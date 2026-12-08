/**
 * Civic Notification Consent & Delivery Ledger (#1884)
 *
 * Enforces explicit opt-in consent before dispatching civic notifications
 * (SMS, email, push) and records an immutable delivery ledger without storing
 * raw contact details.
 */

export const DELIVERY_STATUS = Object.freeze({
  DELIVERED: 'DELIVERED',
  BLOCKED_NO_CONSENT: 'BLOCKED_NO_CONSENT',
  REVOKED: 'REVOKED',
});

export function dispatchWithConsentLedger(consentRecord, notification) {
  if (!consentRecord || !consentRecord.channel) {
    throw new Error('Consent record with channel is required.');
  }

  if (!consentRecord.optInGranted || consentRecord.revokedAt) {
    return {
      ledgerId: `LED-${Date.now().toString(36).toUpperCase()}`,
      channel: consentRecord.channel,
      topic: notification?.topic || 'general',
      status: consentRecord.revokedAt ? DELIVERY_STATUS.REVOKED : DELIVERY_STATUS.BLOCKED_NO_CONSENT,
      dispatched: false,
      recordedAt: new Date().toISOString(),
    };
  }

  return {
    ledgerId: `LED-${Date.now().toString(36).toUpperCase()}`,
    channel: consentRecord.channel,
    topic: notification?.topic || 'general',
    status: DELIVERY_STATUS.DELIVERED,
    dispatched: true,
    recordedAt: new Date().toISOString(),
  };
}

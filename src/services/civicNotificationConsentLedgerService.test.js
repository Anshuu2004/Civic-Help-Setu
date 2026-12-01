import { describe, it, expect } from 'vitest';
import { DELIVERY_STATUS, dispatchWithConsentLedger } from './civicNotificationConsentLedgerService';

describe('Civic Notification Consent & Delivery Ledger (#1884)', () => {
  it('delivers notification when explicit opt-in consent is active', () => {
    const res = dispatchWithConsentLedger(
      { channel: 'SMS', optInGranted: true, revokedAt: null },
      { topic: 'Ration Renewal Reminder' }
    );
    expect(res.dispatched).toBe(true);
    expect(res.status).toBe(DELIVERY_STATUS.DELIVERED);
  });

  it('blocks notification when consent is missing or revoked', () => {
    const noConsent = dispatchWithConsentLedger({ channel: 'EMAIL', optInGranted: false }, {});
    expect(noConsent.dispatched).toBe(false);
    expect(noConsent.status).toBe(DELIVERY_STATUS.BLOCKED_NO_CONSENT);

    const revoked = dispatchWithConsentLedger(
      { channel: 'SMS', optInGranted: true, revokedAt: '2026-03-10T00:00:00Z' },
      {}
    );
    expect(revoked.dispatched).toBe(false);
    expect(revoked.status).toBe(DELIVERY_STATUS.REVOKED);
  });
});

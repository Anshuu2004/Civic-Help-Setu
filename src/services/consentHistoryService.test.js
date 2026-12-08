import { describe, it, expect, beforeEach } from 'vitest';
import {
  ConsentHistoryService,
  CONSENT_PURPOSES,
  CONSENT_ACTIONS
} from './consentHistoryService';

describe('ConsentHistoryService', () => {
  let service;

  beforeEach(() => {
    service = new ConsentHistoryService();
  });

  it('records consent grant and maintains accurate consent checking', () => {
    const grant = service.recordConsentDecision(
      'citizen_alpha',
      CONSENT_PURPOSES.SMS_APPLICATION_UPDATES,
      CONSENT_ACTIONS.GRANTED,
      { policyVersion: 'v2.1' }
    );

    expect(grant.success).toBe(true);
    expect(service.hasConsent('citizen_alpha', CONSENT_PURPOSES.SMS_APPLICATION_UPDATES)).toBe(true);
    expect(service.hasConsent('citizen_alpha', CONSENT_PURPOSES.OFFLINE_STORAGE_SYNC)).toBe(false);
  });

  it('allows citizens to revoke previously granted consent', () => {
    service.recordConsentDecision('citizen_beta', CONSENT_PURPOSES.LOCALIZED_SCHEME_RECOMMENDATIONS, CONSENT_ACTIONS.GRANTED);
    expect(service.hasConsent('citizen_beta', CONSENT_PURPOSES.LOCALIZED_SCHEME_RECOMMENDATIONS)).toBe(true);

    const revoke = service.recordConsentDecision('citizen_beta', CONSENT_PURPOSES.LOCALIZED_SCHEME_RECOMMENDATIONS, CONSENT_ACTIONS.REVOKED);
    expect(revoke.success).toBe(true);
    expect(service.hasConsent('citizen_beta', CONSENT_PURPOSES.LOCALIZED_SCHEME_RECOMMENDATIONS)).toBe(false);
  });

  it('preserves an immutable audit history with policy versions', () => {
    service.recordConsentDecision('citizen_gamma', CONSENT_PURPOSES.ANALYTICS_EXPERIENCE_IMPROVEMENT, CONSENT_ACTIONS.GRANTED, { policyVersion: 'v1.0' });
    service.recordConsentDecision('citizen_gamma', CONSENT_PURPOSES.ANALYTICS_EXPERIENCE_IMPROVEMENT, CONSENT_ACTIONS.REVOKED, { policyVersion: 'v1.1' });

    const overview = service.getUserConsentOverview('citizen_gamma');
    expect(overview.success).toBe(true);
    expect(overview.history.length).toBe(2);
    expect(overview.history[0].action).toBe(CONSENT_ACTIONS.REVOKED);
    expect(overview.history[1].action).toBe(CONSENT_ACTIONS.GRANTED);
  });

  it('rejects invalid purposes and unauthenticated calls', () => {
    const invalidPurpose = service.recordConsentDecision('citizen_delta', 'RANDOM_PURPOSE', CONSENT_ACTIONS.GRANTED);
    expect(invalidPurpose.success).toBe(false);
    expect(invalidPurpose.code).toBe('INVALID_PURPOSE');

    const unauth = service.recordConsentDecision(null, CONSENT_PURPOSES.SMS_APPLICATION_UPDATES, CONSENT_ACTIONS.GRANTED);
    expect(unauth.success).toBe(false);
    expect(unauth.code).toBe('UNAUTHORIZED');
  });
});

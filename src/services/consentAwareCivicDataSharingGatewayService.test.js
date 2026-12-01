import { describe, it, expect, beforeEach } from 'vitest';
import {
  ConsentAwareCivicDataSharingGatewayService,
  CONSENT_STATUS
} from './consentAwareCivicDataSharingGatewayService';

describe('ConsentAwareCivicDataSharingGatewayService', () => {
  let service;

  beforeEach(() => {
    service = new ConsentAwareCivicDataSharingGatewayService();
  });

  it('enforces deny-by-default and authorizes data transfer under active consent', () => {
    const consent = service.grantConsent({
      citizenHash: 'cit_user_arun',
      requestingServiceId: 'scholarship_portal',
      purpose: 'Verification of income bracket for post-matric scholarship',
      allowedScopes: ['SCOPE_INCOME_BRACKET'],
      validityHours: 12
    });

    expect(consent.status).toBe(CONSENT_STATUS.ACTIVE);

    // Permitted transfer
    const auth = service.authorizeDataTransfer(consent.consentId, 'scholarship_portal', 'SCOPE_INCOME_BRACKET');
    expect(auth.authorized).toBe(true);

    const audit = service.getAuditTrail(consent.consentId);
    expect(audit.length).toBeGreaterThanOrEqual(2);
    expect(audit.some(a => a.action === 'DATA_DISPATCHED')).toBe(true);
  });

  it('blocks transfer when unconsented scope or wrong requesting service is attempted', () => {
    const consent = service.grantConsent({
      citizenHash: 'cit_user_arun',
      requestingServiceId: 'scholarship_portal',
      purpose: 'Address check',
      allowedScopes: ['SCOPE_ADDRESS_VERIFY']
    });

    // Unconsented scope
    expect(() => {
      service.authorizeDataTransfer(consent.consentId, 'scholarship_portal', 'SCOPE_BANK_ACCOUNT');
    }).toThrow(/Scope 'SCOPE_BANK_ACCOUNT' is not permitted/);

    // Wrong service
    expect(() => {
      service.authorizeDataTransfer(consent.consentId, 'third_party_ad_agency', 'SCOPE_ADDRESS_VERIFY');
    }).toThrow(/is not authorized under this consent/);
  });

  it('immediately blocks sharing upon citizen revocation', () => {
    const consent = service.grantConsent({
      citizenHash: 'cit_user_priya',
      requestingServiceId: 'housing_board',
      purpose: 'EWS category verification',
      allowedScopes: ['SCOPE_EWS_STATUS']
    });

    service.revokeConsent(consent.consentId, 'cit_user_priya');

    expect(() => {
      service.authorizeDataTransfer(consent.consentId, 'housing_board', 'SCOPE_EWS_STATUS');
    }).toThrow(/Citizen has explicitly revoked consent/);
  });
});

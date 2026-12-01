import { describe, it, expect } from 'vitest';
import { getDocumentVerificationGuidance } from './civicDocumentAuthenticityGuidanceService';

describe('Civic Document Authenticity Verification Guidance (#1891)', () => {
  it('returns official verification steps and privacy notice for DigiLocker QR', () => {
    const guide = getDocumentVerificationGuidance('DIGILOCKER_QR');
    expect(guide.portalUrl).toBe('https://www.digilocker.gov.in');
    expect(guide.steps.length).toBeGreaterThanOrEqual(2);
    expect(guide.privacyNotice).toContain('never collects or stores');
  });

  it('throws on unsupported verification channel', () => {
    expect(() => getDocumentVerificationGuidance('UNKNOWN')).toThrow(/Unsupported verification channel/);
  });
});

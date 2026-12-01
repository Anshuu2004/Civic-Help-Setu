/**
 * Civic Document Authenticity Verification Guidance Service (#1891)
 *
 * Provides official, non-storage verification guidance for civic documents
 * (DigiLocker QR, e-District certificate number, Passport Seva verification)
 * without ever collecting or storing citizen document numbers.
 */

export const DOCUMENT_VERIFICATION_CHANNELS = Object.freeze({
  DIGILOCKER_QR: {
    id: 'DIGILOCKER_QR',
    issuer: 'Ministry of Electronics & IT (MeitY)',
    portalUrl: 'https://www.digilocker.gov.in',
    steps: [
      'Scan the embedded QR code using the official DigiLocker mobile app.',
      'Confirm the digital signature badge and issuer authority name.',
    ],
  },
  EDISTRICT_CERT: {
    id: 'EDISTRICT_CERT',
    issuer: 'State e-District Portal',
    portalUrl: 'https://edistrict.gov.in',
    steps: [
      'Open the official state e-District "Verify Certificate" page.',
      'Enter the certificate reference number directly on the official portal (never on third-party sites).',
    ],
  },
});

export function getDocumentVerificationGuidance(channelId) {
  const channel = DOCUMENT_VERIFICATION_CHANNELS[channelId];
  if (!channel) {
    throw new Error(`Unsupported verification channel: ${channelId}`);
  }
  return {
    ...channel,
    privacyNotice: 'Civic Help Setu never collects or stores your document numbers or QR payloads.',
  };
}

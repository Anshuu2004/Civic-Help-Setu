/**
 * Public Consultation Participation Accessibility Audit (#1880)
 *
 * Audits public consultation portals for multilingual availability,
 * screen-reader compatibility, and offline/phone submission alternatives.
 */

export function auditConsultationAccessibility(consultation = {}) {
  const checks = {
    hasScreenReaderSupport: Boolean(consultation.screenReaderTested),
    hasLocalLanguageOptions: Array.isArray(consultation.languages) && consultation.languages.length >= 2,
    hasOfflineOrPhoneChannel: Boolean(consultation.offlineSubmissionSupported || consultation.helplineNumber),
  };

  const missing = Object.entries(checks)
    .filter(([, passed]) => !passed)
    .map(([key]) => key);

  return {
    consultationId: consultation.id || 'unnamed',
    accessible: missing.length === 0,
    missingCriteria: missing,
  };
}

/**
 * Civic Assistance Handover to Human Support Service (#1898)
 *
 * Packages a privacy-safe, structured context summary when an automated
 * civic assistant escalates a citizen's session to a human support officer.
 * Strips raw PII while preserving service category, language preference,
 * and unresolved blocker context.
 */

export const HANDOVER_REASONS = Object.freeze({
  LOW_CONFIDENCE: 'LOW_CONFIDENCE',
  USER_REQUESTED_HUMAN: 'USER_REQUESTED_HUMAN',
  COMPLEX_ELIGIBILITY_EDGE_CASE: 'COMPLEX_ELIGIBILITY_EDGE_CASE',
  ACCESSIBILITY_ASSISTANCE: 'ACCESSIBILITY_ASSISTANCE',
});

export function redactHandoverNotes(text = '') {
  if (typeof text !== 'string') return '';
  return text
    .replace(/\b\d{4}\s?\d{4}\s?\d{4}\b/g, '[REDACTED-ID]')
    .replace(/\b\d{10}\b/g, '[REDACTED-PHONE]')
    .trim();
}

export function createHumanSupportHandoverPacket(session) {
  if (!session || !session.serviceCategory || !HANDOVER_REASONS[session.reason]) {
    throw new Error('Handover packet requires a valid serviceCategory and reason.');
  }

  return {
    handoverId: `HND-${Date.now().toString(36).toUpperCase()}`,
    serviceCategory: String(session.serviceCategory).trim(),
    preferredLanguage: session.preferredLanguage || 'en',
    reason: session.reason,
    sanitizedSummary: redactHandoverNotes(session.summary || 'Citizen requested human assistance.'),
    attemptedSteps: Array.isArray(session.attemptedSteps) ? session.attemptedSteps.slice(0, 10) : [],
    consentGranted: Boolean(session.consentGranted),
    createdAt: new Date().toISOString(),
    status: 'QUEUED_FOR_AGENT',
  };
}

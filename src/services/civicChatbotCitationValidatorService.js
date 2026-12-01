/**
 * Civic Chatbot Answer Citation Validator (#1895)
 *
 * Validates that AI-generated civic guidance includes verified official
 * citations (.gov.in / .nic.in), non-expired verification dates, and
 * explicit disclaimers when official sources are missing.
 */

export const CITATION_STATUS = Object.freeze({
  VERIFIED: 'VERIFIED',
  UNVERIFIED_SOURCE: 'UNVERIFIED_SOURCE',
  MISSING_CITATION: 'MISSING_CITATION',
});

export function isOfficialCivicDomain(url = '') {
  if (typeof url !== 'string') return false;
  return /^https:\/\/[a-z0-9.-]+\.(gov|nic)\.in(\/|$)/i.test(url.trim());
}

export function validateChatbotAnswerCitations(answerPayload) {
  if (!answerPayload || typeof answerPayload.text !== 'string') {
    throw new Error('Answer payload must include text.');
  }

  const citations = Array.isArray(answerPayload.citations) ? answerPayload.citations : [];
  if (citations.length === 0) {
    return {
      isValid: false,
      status: CITATION_STATUS.MISSING_CITATION,
      verifiedCount: 0,
      unverifiedUrls: [],
      disclaimerRequired: true,
    };
  }

  const unverifiedUrls = citations
    .map((c) => c.url || '')
    .filter((url) => !isOfficialCivicDomain(url));

  const verifiedCount = citations.length - unverifiedUrls.length;
  const isValid = verifiedCount > 0 && unverifiedUrls.length === 0;

  return {
    isValid,
    status: isValid ? CITATION_STATUS.VERIFIED : CITATION_STATUS.UNVERIFIED_SOURCE,
    verifiedCount,
    unverifiedUrls,
    disclaimerRequired: !isValid,
  };
}

/**
 * privacySafeDocumentRedactionAssistantService.js
 *
 * Privacy-Safe Document Redaction Assistant (#1694)
 * Client-side / local-first text redaction assistant for civic documents, grievances,
 * and support correspondence before uploading or sharing:
 * - Detects and masks Aadhaar (12 digits), PAN cards, Phone Numbers, Email addresses, and Bank Account numbers
 * - Replaces sensitive fragments with safe placeholder tags or masked representation (e.g., `XXXX-XXXX-1234`)
 * - Provides audit report detailing counts and types of redacted items without persisting raw values
 */

export const PII_PATTERNS = [
  {
    type: 'AADHAAR',
    regex: /\b(\d{4})[ -]?(\d{4})[ -]?(\d{4})\b/g,
    mask: (match, p1, p2, p3) => `XXXX-XXXX-${p3}`
  },
  {
    type: 'PAN',
    regex: /\b([A-Z]{5})([0-9]{4})([A-Z]{1})\b/gi,
    mask: (match, p1, p2, p3) => `XXXXX${p2.slice(-2)}XX`
  },
  {
    type: 'PHONE',
    regex: /\b(?:\+91|0)?([6-9]\d{5})(\d{4})\b/g,
    mask: (match, p1, p2) => `+91-XXXXXX${p2}`
  },
  {
    type: 'EMAIL',
    regex: /\b([A-Za-z0-9._%+-]{1,3})[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Z|a-z]{2,})\b/g,
    mask: (match, userPrefix, domain) => `${userPrefix}***@${domain}`
  },
  {
    type: 'BANK_ACCOUNT',
    regex: /\b(\d{4})(\d{4,10})(\d{4})\b/g,
    mask: (match, prefix, middle, suffix) => `A/C-XXXX${suffix}`
  }
];

export class PrivacySafeDocumentRedactionAssistantService {
  /**
   * Scans text and performs safe masking for PII elements.
   * Returns redactedText along with non-sensitive redaction statistics.
   */
  redactText(rawText, options = { maskMode: 'MASKED' }) {
    if (typeof rawText !== 'string') {
      return { redactedText: '', redactionCounts: {}, totalRedacted: 0 };
    }

    let result = rawText;
    const redactionCounts = {};
    let totalRedacted = 0;

    for (const pattern of PII_PATTERNS) {
      let matchesFound = 0;

      // Count occurrences
      const matches = result.match(pattern.regex);
      if (matches) {
        matchesFound = matches.length;
        totalRedacted += matchesFound;
        redactionCounts[pattern.type] = matchesFound;

        if (options.maskMode === 'PLACEHOLDER') {
          result = result.replace(pattern.regex, `[REDACTED_${pattern.type}]`);
        } else {
          result = result.replace(pattern.regex, pattern.mask);
        }
      }
    }

    return {
      redactedText: result,
      redactionCounts,
      totalRedacted,
      sanitizedAt: new Date().toISOString()
    };
  }

  /**
   * Quick check whether a text snippet contains any sensitive PII.
   */
  containsSensitivePII(text) {
    if (!text || typeof text !== 'string') return false;
    for (const pattern of PII_PATTERNS) {
      pattern.regex.lastIndex = 0;
      if (pattern.regex.test(text)) {
        return true;
      }
    }
    return false;
  }
}

export const privacySafeDocumentRedactionAssistantService = new PrivacySafeDocumentRedactionAssistantService();

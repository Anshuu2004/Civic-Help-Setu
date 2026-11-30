import { describe, it, expect } from 'vitest';
import { privacySafeDocumentRedactionAssistantService } from './privacySafeDocumentRedactionAssistantService';

describe('PrivacySafeDocumentRedactionAssistantService', () => {
  it('masks Aadhaar, PAN, phone number, and email in citizen query', () => {
    const input = 'My Aadhaar is 5432 9876 1234, PAN is ABCDE1234F, phone is 9876543210 and email is citizen.help@example.com';
    const result = privacySafeDocumentRedactionAssistantService.redactText(input, { maskMode: 'MASKED' });

    expect(result.totalRedacted).toBe(4);
    expect(result.redactedText).toContain('XXXX-XXXX-1234');
    expect(result.redactedText).not.toContain('5432 9876 1234');
    expect(result.redactedText).not.toContain('ABCDE1234F');
    expect(result.redactedText).toContain('+91-XXXXXX3210');
    expect(result.redactionCounts['AADHAAR']).toBe(1);
    expect(result.redactionCounts['PAN']).toBe(1);
    expect(result.redactionCounts['PHONE']).toBe(1);
    expect(result.redactionCounts['EMAIL']).toBe(1);
  });

  it('supports placeholder mode for strict anonymization', () => {
    const input = 'Call 9876543210 regarding Aadhaar 1111 2222 3333';
    const result = privacySafeDocumentRedactionAssistantService.redactText(input, { maskMode: 'PLACEHOLDER' });

    expect(result.redactedText).toContain('[REDACTED_PHONE]');
    expect(result.redactedText).toContain('[REDACTED_AADHAAR]');
  });

  it('accurately identifies whether sensitive PII exists', () => {
    expect(privacySafeDocumentRedactionAssistantService.containsSensitivePII('Hello, I need help with garbage collection.')).toBe(false);
    expect(privacySafeDocumentRedactionAssistantService.containsSensitivePII('My mobile is 9988776655')).toBe(true);
  });
});

import { describe, it, expect } from 'vitest';
import {
  MAX_NOTE_LENGTH,
  MAX_RECORD_REF_LENGTH,
  detectAccidentalSensitiveData,
  validateServiceFeedbackPayload
} from './privacySafeServiceFeedbackService.js';

describe('privacySafeServiceFeedbackService (#1947)', () => {
  it('accepts valid category, publicRecordRef, and optional non-sensitive note', () => {
    const res = validateServiceFeedbackPayload({
      category: 'outdated_link',
      publicRecordRef: 'birth-certificate',
      note: 'The official portal URL returns a 404 page.'
    });
    expect(res.ok).toBe(true);
    expect(res.sanitizedPayload).toEqual({
      category: 'outdated_link',
      publicRecordRef: 'birth-certificate',
      note: 'The official portal URL returns a 404 page.'
    });
  });

  it('rejects personal fields, oversized inputs, and accidental sensitive data', () => {
    const personal = validateServiceFeedbackPayload({
      category: 'incorrect_hours',
      publicRecordRef: 'birth-certificate',
      email: 'resident@example.com'
    });
    expect(personal.ok).toBe(false);
    expect(personal.errorCode).toBe('personal_field_rejected');

    const tooLong = validateServiceFeedbackPayload({
      category: 'unclear_instructions',
      publicRecordRef: 'a'.repeat(MAX_RECORD_REF_LENGTH + 1),
      note: 'x'.repeat(MAX_NOTE_LENGTH + 1)
    });
    expect(tooLong.ok).toBe(false);

    const aadhaarWarn = detectAccidentalSensitiveData('My Aadhaar 1234 5678 9012 was rejected');
    expect(aadhaarWarn.hasSensitiveData).toBe(true);

    const panCheck = validateServiceFeedbackPayload({
      category: 'unclear_instructions',
      publicRecordRef: 'income-certificate',
      note: 'Check PAN ABCDE1234F status'
    });
    expect(panCheck.ok).toBe(false);
    expect(panCheck.errorCode).toBe('sensitive_data_detected');
  });
});

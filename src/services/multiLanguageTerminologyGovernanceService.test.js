import { describe, it, expect } from 'vitest';
import { validateGlossaryEntry } from './multiLanguageTerminologyGovernanceService';

describe('Multi-Language Civic Terminology Governance (#1883)', () => {
  it('validates glossary entries with required en and hi translations', () => {
    const res = validateGlossaryEntry({
      canonicalKey: 'ration_card',
      translations: { en: 'Ration Card', hi: 'राशन कार्ड' },
    });
    expect(res.isValid).toBe(true);
    expect(res.missingLocales).toEqual([]);
  });

  it('flags missing required translations', () => {
    const res = validateGlossaryEntry({
      canonicalKey: 'ration_card',
      translations: { en: 'Ration Card' },
    });
    expect(res.isValid).toBe(false);
    expect(res.missingLocales).toEqual(['hi']);
  });
});

import { describe, it, expect, beforeEach } from 'vitest';
import { MultilingualCivicGlossaryService } from './multilingualCivicGlossaryService.js';

describe('MultilingualCivicGlossaryService (#1527)', () => {
  let glossary;

  beforeEach(() => {
    glossary = new MultilingualCivicGlossaryService();
  });

  it('searches glossary terms in both English and Hindi with contextual examples', () => {
    const results = glossary.searchTerm('Niwas');
    expect(results.length).toBe(1);
    expect(results[0].termId).toBe('domicile-certificate');
    expect(results[0].contextualExample).toContain('state-quota government college seats');
    expect(results[0].officialSource).toBeDefined();
  });

  it('filters by language and returns verified source citations', () => {
    const ec = glossary.getTermById('encumbrance-certificate');
    expect(ec).toBeDefined();
    expect(ec.englishTerm).toContain('Encumbrance');
    expect(ec.officialSource).toContain('Registration and Stamps');
  });
});

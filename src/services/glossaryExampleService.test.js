import { describe, it, expect, afterEach, vi } from 'vitest';
import { CIVIC_GLOSSARY, searchTranslationMemoryInGlossary } from '../data/civicGlossary.js';
import { CIVIC_GLOSSARY_EXAMPLES } from '../data/civicGlossaryExamples.js';
import { describeEntry, lookUpTerms } from './glossaryExampleService.js';

describe('glossaryExampleService', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('has an English and Hindi example for every curated term and no orphans', () => {
    expect(Object.keys(CIVIC_GLOSSARY_EXAMPLES).sort()).toEqual(CIVIC_GLOSSARY.map((e) => e.id).sort());
    for (const example of Object.values(CIVIC_GLOSSARY_EXAMPLES)) {
      expect(example.en).toBeTruthy();
      expect(example.hi).toBeTruthy();
    }
  });

  it('shows a term, meaning and example in the chosen language', () => {
    const [entry] = lookUpTerms('affidavit', 'hi').entries;
    expect(entry.term).toContain('शपथ');
    expect(entry.meaningIsFallback).toBe(false);
    expect(entry.exampleLang).toBe('hi');
  });

  it('flags an English example when the language has none', () => {
    const [entry] = lookUpTerms('affidavit', 'ta').entries;
    expect(entry.exampleIsFallback).toBe(true);
    expect(entry.exampleLang).toBe('en');
  });

  it('copes with a missing translation and an unknown language', () => {
    const entry = describeEntry({ id: 'new-term', term: 'New term', simpleMeaning: 'Meaning' }, 'xx');
    expect(entry.meaning).toBe('Meaning');
    expect(entry.example).toBeNull();
    expect(entry.exampleIsFallback).toBe(false);
  });

  it('returns nothing for a query with no match', () => {
    expect(lookUpTerms('qqqqqqqqqq').entries).toEqual([]);
  });

  it('finds saved translation memory entries', () => {
    const saved = JSON.stringify([{ sourceTerm: 'Ration card', approvedTranslation: 'राशन कार्ड' }]);
    vi.stubGlobal('localStorage', {
      getItem: (key) => (key === 'civic_translation_memory' ? saved : null),
    });
    expect(searchTranslationMemoryInGlossary('ration')).toHaveLength(1);
  });
});

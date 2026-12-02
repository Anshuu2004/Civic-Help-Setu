import { describe, expect, it } from 'vitest';
import {
  CIVIC_GLOSSARY,
  GLOSSARY_CATEGORIES,
  GLOSSARY_QUERY_MAX_LENGTH,
  getAcronymFullForms,
  searchGlossary,
  searchGlossaryWithTypos,
} from './civicGlossary.js';
import { MOCK_SERVICES } from './services.js';

const ids = (query) => searchGlossaryWithTypos(query).results.map((item) => item.id);
const idOf = (abbreviation) => CIVIC_GLOSSARY.find((item) => item.abbreviations.includes(abbreviation)).id;

describe('searchGlossaryWithTypos', () => {
  it.each([
    ['affidvit', 'AFF'],
    ['afidavit', 'AFF'],
    ['gazzete', 'Gazette'],
    ['chalan', 'E-Challan'],
    ['Encumberance certificte', 'EC'],
    ['annexrue', 'Annexure'],
  ])('finds the entry for the misspelling "%s"', (query, abbreviation) => {
    expect(ids(query)[0]).toBe(idOf(abbreviation));
    expect(searchGlossaryWithTypos(query).isCloseMatch).toBe(true);
  });

  it('does not mark exact matches as close matches', () => {
    expect(searchGlossaryWithTypos('affidavit').isCloseMatch).toBe(false);
    expect(searchGlossaryWithTypos('').results).toHaveLength(CIVIC_GLOSSARY.length);
  });

  it.each(['zzzzzzzz', 'qq', '???', 'affidvit qqqqqq'])('returns nothing for "%s"', (query) => {
    expect(searchGlossaryWithTypos(query)).toEqual({ results: [], isCloseMatch: false });
  });

  it('does not guess between short acronyms', () => {
    expect(ids('xrc')).toEqual([]);
  });

  it('skips fuzzy matching for over-long or non-text input', () => {
    expect(ids(`affidvit${' '.repeat(GLOSSARY_QUERY_MAX_LENGTH)}x`)).toEqual([]);
    expect(searchGlossaryWithTypos(null).isCloseMatch).toBe(false);
  });
});

describe('CIVIC_GLOSSARY metadata and acronym full forms (#1939)', () => {
  const validCategories = new Set(Object.values(GLOSSARY_CATEGORIES).filter((c) => c !== GLOSSARY_CATEGORIES.ALL));
  const validServiceIds = new Set(MOCK_SERVICES.map((s) => s.id));

  it('assigns a valid category, review metadata, and valid service links to every entry', () => {
    for (const entry of CIVIC_GLOSSARY) {
      expect(validCategories.has(entry.category)).toBe(true);
      expect(entry.reviewedSource).toBeDefined();
      expect(entry.reviewedSource.name).toBeTruthy();
      expect(entry.reviewedSource.reviewDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Array.isArray(entry.relatedServiceIds)).toBe(true);
      expect(entry.relatedServiceIds.length).toBeGreaterThan(0);
      for (const serviceId of entry.relatedServiceIds) {
        expect(validServiceIds.has(serviceId)).toBe(true);
      }
    }
  });

  it('provides explicit full forms for acronyms and supports searching by full form', () => {
    const ec = CIVIC_GLOSSARY.find((item) => item.id === 'encumbrance');
    expect(getAcronymFullForms(ec)).toEqual([{ acronym: 'EC', fullForm: 'Encumbrance Certificate' }]);

    const rtiMatches = searchGlossary('Public Information Officer');
    expect(rtiMatches.some((item) => item.id === 'right_to_information')).toBe(true);
  });

  it('flags entries that still need verification', () => {
    const flagged = CIVIC_GLOSSARY.filter((item) => item.verificationStatus === 'needs-verification' || item.needsVerification);
    expect(flagged.length).toBeGreaterThan(0);
    expect(flagged[0].verificationReason).toBeTruthy();
  });
});

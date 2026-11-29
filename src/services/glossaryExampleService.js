import { searchGlossaryWithTypos } from '../data/civicGlossary.js';
import { CIVIC_GLOSSARY_EXAMPLES } from '../data/civicGlossaryExamples.js';

export const GLOSSARY_LANGUAGES = [
  { code: 'en', label: 'English', termKey: 'term', meaningKey: 'simpleMeaning' },
  { code: 'hi', label: 'हिन्दी', termKey: 'hiTerm', meaningKey: 'simpleMeaningHi' },
  { code: 'bn', label: 'বাংলা', termKey: 'bnTerm', meaningKey: 'simpleMeaningBn' },
  { code: 'ta', label: 'தமிழ்', termKey: 'taTerm', meaningKey: 'simpleMeaningTa' },
];

const languageFor = (code) => GLOSSARY_LANGUAGES.find((item) => item.code === code) || GLOSSARY_LANGUAGES[0];

/**
 * One glossary entry in the chosen language. Anything missing falls back to English and is
 * flagged so the page can say so.
 */
export function describeEntry(entry, code = 'en') {
  const language = languageFor(code);
  const examples = CIVIC_GLOSSARY_EXAMPLES[entry.id] || {};
  const meaning = entry[language.meaningKey];
  const example = examples[language.code];
  return {
    id: entry.id,
    term: entry[language.termKey] || entry.term,
    englishTerm: entry.term,
    meaning: meaning || entry.simpleMeaning,
    meaningLang: meaning ? language.code : 'en',
    meaningIsFallback: !meaning,
    example: example || examples.en || null,
    exampleLang: example ? language.code : 'en',
    exampleIsFallback: !example && Boolean(examples.en),
    abbreviations: entry.abbreviations || [],
    context: entry.context || '',
    source: entry.reviewedSource || null,
  };
}

/** Search results ready for display. `isCloseMatch` means the spelling was corrected. */
export function lookUpTerms(query = '', code = 'en') {
  const { results, isCloseMatch } = searchGlossaryWithTypos(query);
  return { entries: results.map((entry) => describeEntry(entry, code)), isCloseMatch };
}

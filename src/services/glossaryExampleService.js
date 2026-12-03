import {
  GLOSSARY_CATEGORIES,
  GLOSSARY_CATEGORY_LABELS,
  getAcronymFullForms,
} from '../data/civicGlossary.js';
import { CIVIC_GLOSSARY_EXAMPLES } from '../data/civicGlossaryExamples.js';
import {
  GLOSSARY_DISCLAIMER,
  filterGlossaryEntries,
  getGlossaryVerificationStatus,
  resolveRelatedServiceGuides,
} from './civicGlossaryService.js';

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
  const examples = {
    ...(CIVIC_GLOSSARY_EXAMPLES[entry.id] || {}),
    ...(entry.examples || {}),
  };
  const meaning = entry[language.meaningKey];
  const example = examples[language.code];
  const category = entry.category || GLOSSARY_CATEGORIES.PROCEDURES;
  const verification = getGlossaryVerificationStatus(entry);

  return {
    id: entry.id,
    term: entry[language.termKey] || entry.term,
    englishTerm: entry.term,
    category,
    categoryLabel: GLOSSARY_CATEGORY_LABELS[category] || GLOSSARY_CATEGORY_LABELS[GLOSSARY_CATEGORIES.PROCEDURES],
    meaning: meaning || entry.simpleMeaning,
    meaningLang: meaning ? language.code : 'en',
    meaningIsFallback: !meaning,
    example: example || examples.en || null,
    exampleLang: example ? language.code : 'en',
    exampleIsFallback: !example && Boolean(examples.en),
    abbreviations: entry.abbreviations || [],
    acronymFullForms: getAcronymFullForms(entry),
    context: entry.context || '',
    source: entry.reviewedSource || null,
    verificationStatus: verification.status,
    needsVerification: verification.needsVerification,
    verificationReasons: verification.reasons,
    relatedServices: entry.relatedServices || [],
    relatedServiceLinks: resolveRelatedServiceGuides(entry),
    disclaimer: GLOSSARY_DISCLAIMER,
  };
}

/** Search results ready for display. `isCloseMatch` means the spelling was corrected. */
export function lookUpTerms(query = '', code = 'en', options = {}) {
  const {
    category = GLOSSARY_CATEGORIES.ALL,
    verificationFilter = 'all',
    storage,
  } = options || {};

  const {
    results,
    isCloseMatch,
    totalCount,
    categoryCounts,
    needsVerificationCount,
    categoryLabels,
  } = filterGlossaryEntries({
    query,
    category,
    verificationFilter,
    storage,
  });

  return {
    entries: results.map((entry) => describeEntry(entry, code)),
    isCloseMatch,
    totalCount,
    categoryCounts,
    needsVerificationCount,
    categoryLabels,
    disclaimer: GLOSSARY_DISCLAIMER,
  };
}

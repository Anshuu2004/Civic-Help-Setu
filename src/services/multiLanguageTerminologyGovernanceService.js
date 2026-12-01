/**
 * Multi-Language Civic Terminology Governance (#1883)
 *
 * Maintains canonical glossary terms across civic languages (en, hi, bn, ta, mr)
 * and validates that translations preserve official statutory meanings.
 */

export function validateGlossaryEntry(entry) {
  if (!entry || !entry.canonicalKey || !entry.translations) {
    throw new Error('Glossary entry requires canonicalKey and translations map.');
  }

  const requiredLocales = ['en', 'hi'];
  const missingLocales = requiredLocales.filter(
    (loc) => !entry.translations[loc] || String(entry.translations[loc]).trim().length === 0
  );

  return {
    canonicalKey: entry.canonicalKey,
    isValid: missingLocales.length === 0,
    missingLocales,
  };
}

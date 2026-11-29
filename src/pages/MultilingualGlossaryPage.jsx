import { useState } from 'react';
import { GLOSSARY_QUERY_MAX_LENGTH } from '../data/civicGlossary.js';
import { GLOSSARY_LANGUAGES, lookUpTerms } from '../services/glossaryExampleService.js';
import { safeHttpUrl } from '../utils/safeContent.js';

export default function MultilingualGlossaryPage() {
  const [query, setQuery] = useState('');
  const [language, setLanguage] = useState('en');
  const { entries, isCloseMatch } = lookUpTerms(query, language);

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 820 }}>
        <h1>Civic words in plain language</h1>
        <p>
          Look up a word you met on a form. Examples are written to help you understand the word and
          are not official wording. Check the linked source for the rule itself.
        </p>

        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
          <label>
            Search a word
            <input
              type="search"
              maxLength={GLOSSARY_QUERY_MAX_LENGTH}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <label>
            Language
            <select value={language} onChange={(e) => setLanguage(e.target.value)}>
              {GLOSSARY_LANGUAGES.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <p aria-live="polite">
          {entries.length === 0
            ? 'No curated word matches. Try another spelling or an abbreviation.'
            : `${entries.length} word${entries.length === 1 ? '' : 's'} shown${isCloseMatch ? ' (closest spellings)' : ''}.`}
        </p>
        {entries.length === 0 && (
          <button type="button" className="btn" onClick={() => setQuery('')}>
            Show all words
          </button>
        )}

        {entries.map((entry) => (
          <article key={entry.id} className="card" style={{ padding: '1rem', marginBottom: '1rem' }}>
            <h2>{entry.term}</h2>
            {entry.term !== entry.englishTerm && <p>{entry.englishTerm}</p>}
            {entry.abbreviations.length > 0 && <p>Also written as: {entry.abbreviations.join(', ')}</p>}
            <p lang={entry.meaningLang}>{entry.meaning}</p>
            {entry.meaningIsFallback && <p>Meaning is not translated yet, so English is shown.</p>}
            {entry.example ? (
              <p>
                <strong>Example:</strong> <span lang={entry.exampleLang}>{entry.example}</span>
                {entry.exampleIsFallback && ' (English; no example in this language yet)'}
              </p>
            ) : (
              <p>No example yet.</p>
            )}
            {entry.context && <p>When you may see it: {entry.context}</p>}
            <p>
              {entry.source ? (
                <>
                  Source:{' '}
                  <a href={safeHttpUrl(entry.source.url) || undefined} target="_blank" rel="noopener noreferrer">
                    {entry.source.name}
                  </a>
                  . Last verified: {entry.source.reviewDate || 'unknown'}.
                </>
              ) : (
                'No source is recorded for this word.'
              )}
            </p>
          </article>
        ))}
      </div>
    </div>
  );
}

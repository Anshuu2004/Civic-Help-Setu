import { useState } from 'react';
import { GLOSSARY_QUERY_MAX_LENGTH } from '../data/civicGlossary.js';
import { GLOSSARY_LANGUAGES, lookUpTerms } from '../services/glossaryExampleService.js';
import { safeHttpUrl } from '../utils/safeContent.js';

function search(query, language) {
  if (typeof query !== 'string' || query.length > GLOSSARY_QUERY_MAX_LENGTH) {
    throw new Error(`Search must be ${GLOSSARY_QUERY_MAX_LENGTH} characters or fewer.`);
  }
  return lookUpTerms(query.trim(), language);
}

export default function MultilingualGlossaryPage() {
  const [query, setQuery] = useState('');
  const [language, setLanguage] = useState('en');
  const [result, setResult] = useState(() => search('', 'en'));
  const [status, setStatus] = useState('ready');
  const [error, setError] = useState('');

  const runSearch = async (nextQuery = query, nextLanguage = language) => {
    setStatus('loading');
    setError('');
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    try {
      setResult(search(nextQuery, nextLanguage));
      setStatus('ready');
    } catch (searchError) {
      setError(searchError instanceof Error ? searchError.message : 'Search failed. Please try again.');
      setStatus('error');
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    runSearch();
  };

  const handleLanguageChange = (event) => {
    const nextLanguage = event.target.value;
    setLanguage(nextLanguage);
    runSearch(query, nextLanguage);
  };

  const { entries, isCloseMatch } = result;

  return (
    <main className="section civic-glossary-page">
      <div className="container civic-glossary-container">
        <h1>Civic words in plain language</h1>
        <p>
          Look up a word you met on a form. Examples are written to help you understand the word and
          are not official wording. Check the linked source for the rule itself.
        </p>

        <form className="civic-glossary-search" role="search" onSubmit={handleSubmit}>
          <label className="civic-glossary-field" htmlFor="glossary-query">
            Search a word
            <input
              id="glossary-query"
              name="query"
              type="search"
              maxLength={GLOSSARY_QUERY_MAX_LENGTH}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-describedby="glossary-search-help"
              autoComplete="off"
            />
          </label>
          <label className="civic-glossary-field" htmlFor="glossary-language">
            Language
            <select id="glossary-language" value={language} onChange={handleLanguageChange}>
              {GLOSSARY_LANGUAGES.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <button className="btn civic-glossary-submit" type="submit" disabled={status === 'loading'}>
            Search
          </button>
          <span id="glossary-search-help" className="civic-glossary-help">
            Up to {GLOSSARY_QUERY_MAX_LENGTH} characters. Common spelling mistakes are matched to curated terms.
          </span>
        </form>

        <div className="civic-glossary-status" aria-live="polite" aria-atomic="true">
          {status === 'loading' && <p role="status">Searching the civic glossary…</p>}
          {status === 'error' && (
            <div className="civic-glossary-error" role="alert">
              <p>{error}</p>
              <button type="button" className="btn" onClick={() => runSearch()}>
                Retry search
              </button>
            </div>
          )}
          {status === 'ready' && (entries.length === 0 ? (
            <div className="civic-glossary-empty">
              <p>No curated word matches. Try another spelling or an abbreviation.</p>
              <button type="button" className="btn" onClick={() => { setQuery(''); runSearch(''); }}>
                Show all words
              </button>
            </div>
          ) : (
            <p>{entries.length} word{entries.length === 1 ? '' : 's'} shown{isCloseMatch ? ' (closest spellings)' : ''}.</p>
          ))}
        </div>

        {status === 'ready' && entries.map((entry) => (
          <article key={entry.id} className="card civic-glossary-entry">
            <h2>{entry.term}</h2>
            {entry.term !== entry.englishTerm && <p>{entry.englishTerm}</p>}
            {entry.abbreviations.length > 0 && <p>Also written as: {entry.abbreviations.join(', ')}</p>}
            <p lang={entry.meaningLang}>{entry.meaning}</p>
            {entry.meaningIsFallback && <p className="civic-glossary-note">Meaning is not translated yet, so English is shown.</p>}
            {entry.example ? (
              <p>
                <strong>Example:</strong> <span lang={entry.exampleLang}>{entry.example}</span>
                {entry.exampleIsFallback && ' (English; no example in this language yet)'}
              </p>
            ) : (
              <p className="civic-glossary-note">No example yet.</p>
            )}
            {entry.context && <p>When you may see it: {entry.context}</p>}
            <p className="civic-glossary-source">
              {entry.source ? (
                <>
                  Source:{' '}
                  {safeHttpUrl(entry.source.url) ? (
                    <a href={safeHttpUrl(entry.source.url)} target="_blank" rel="noopener noreferrer">
                      {entry.source.name}
                    </a>
                  ) : entry.source.name}
                  . Last verified: {entry.source.reviewDate || 'unknown'}.
                </>
              ) : (
                'Source unverified: no source is recorded for this word.'
              )}
            </p>
          </article>
        ))}
      </div>
    </main>
  );
}

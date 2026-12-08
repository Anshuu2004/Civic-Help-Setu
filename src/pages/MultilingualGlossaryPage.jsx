import { useEffect, useRef, useState } from 'react';
import { Link, useInRouterContext } from 'react-router-dom';
import { GLOSSARY_CATEGORIES, GLOSSARY_CATEGORY_LABELS, GLOSSARY_QUERY_MAX_LENGTH } from '../data/civicGlossary.js';
import { GLOSSARY_LANGUAGES, lookUpTerms } from '../services/glossaryExampleService.js';
import { safeHttpUrl } from '../utils/safeContent.js';

function search(query, language, options = {}) {
  if (typeof query !== 'string' || query.length > GLOSSARY_QUERY_MAX_LENGTH) {
    throw new Error(`Search must be ${GLOSSARY_QUERY_MAX_LENGTH} characters or fewer.`);
  }
  return lookUpTerms(query.trim(), language, options);
}

function ServiceGuidanceLink({ service }) {
  const inRouter = useInRouterContext();
  const target = `/services/${service.id}`;
  const style = {
    display: 'inline-block',
    padding: '0.2rem 0.55rem',
    borderRadius: '999px',
    fontSize: '0.8rem',
    border: '1px solid var(--border-light)',
    background: 'rgba(56, 189, 248, 0.1)',
    color: 'var(--accent-main)',
    textDecoration: 'none',
    fontWeight: '600',
  };

  if (inRouter) {
    return (
      <Link to={target} style={style}>
        {service.name}
      </Link>
    );
  }
  return (
    <a href={target} style={style}>
      {service.name}
    </a>
  );
}

export default function MultilingualGlossaryPage() {
  const [query, setQuery] = useState('');
  const [language, setLanguage] = useState('en');
  const [selectedCategory, setSelectedCategory] = useState(GLOSSARY_CATEGORIES.ALL);
  const [verificationFilter, setVerificationFilter] = useState('all');
  const [result, setResult] = useState(() =>
    search('', 'en', { category: GLOSSARY_CATEGORIES.ALL, verificationFilter: 'all' })
  );
  const [status, setStatus] = useState('ready');
  const [error, setError] = useState('');
  const searchInputRef = useRef(null);
  const categoryButtonRefs = useRef([]);

  const runSearch = async (
    nextQuery = query,
    nextLanguage = language,
    nextCategory = selectedCategory,
    nextVerification = verificationFilter
  ) => {
    setStatus('loading');
    setError('');
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    try {
      setResult(
        search(nextQuery, nextLanguage, {
          category: nextCategory,
          verificationFilter: nextVerification,
        })
      );
      setStatus('ready');
    } catch (searchError) {
      setError(searchError instanceof Error ? searchError.message : 'Search failed. Please try again.');
      setStatus('error');
    }
  };

  useEffect(() => {
    const handleGlobalKeyDown = (event) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      const tag = event.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || event.target?.isContentEditable) {
        return;
      }
      event.preventDefault();
      searchInputRef.current?.focus();
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);

  const handleSubmit = (event) => {
    event.preventDefault();
    runSearch();
  };

  const handleLanguageChange = (event) => {
    const nextLanguage = event.target.value;
    setLanguage(nextLanguage);
    runSearch(query, nextLanguage, selectedCategory, verificationFilter);
  };

  const handleCategoryChange = (catKey) => {
    setSelectedCategory(catKey);
    runSearch(query, language, catKey, verificationFilter);
  };

  const handleVerificationChange = (event) => {
    const nextVerification = event.target.value;
    setVerificationFilter(nextVerification);
    runSearch(query, language, selectedCategory, nextVerification);
  };

  const hasActiveFilters = Boolean(
    query.trim() || selectedCategory !== GLOSSARY_CATEGORIES.ALL || verificationFilter !== 'all'
  );

  const resetAllFilters = () => {
    setQuery('');
    setSelectedCategory(GLOSSARY_CATEGORIES.ALL);
    setVerificationFilter('all');
    runSearch('', language, GLOSSARY_CATEGORIES.ALL, 'all');
    searchInputRef.current?.focus();
  };

  const handleSearchKeyDown = (event) => {
    if (event.key === 'Escape' && query) {
      event.preventDefault();
      setQuery('');
      runSearch('', language, selectedCategory, verificationFilter);
    }
  };

  const categoryEntries = Object.entries(GLOSSARY_CATEGORY_LABELS);

  const handleCategoryKeyDown = (event, index) => {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      const next = (index + 1) % categoryEntries.length;
      categoryButtonRefs.current[next]?.focus();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      const prev = (index - 1 + categoryEntries.length) % categoryEntries.length;
      categoryButtonRefs.current[prev]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      categoryButtonRefs.current[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      categoryButtonRefs.current[categoryEntries.length - 1]?.focus();
    }
  };

  const {
    entries,
    isCloseMatch,
    totalCount,
    categoryCounts,
    needsVerificationCount,
    disclaimer,
  } = result;

  return (
    <main className="section civic-glossary-page">
      <div className="container civic-glossary-container" style={{ maxWidth: 880 }}>
        <h1>Civic words in plain language</h1>
        <p>
          Look up an acronym or administrative term you met on a government form. Press{' '}
          <kbd>/</kbd> to jump to search, or filter by category and verification status.
        </p>

        {disclaimer && (
          <div
            role="note"
            aria-label="Glossary scope and legal advice disclaimer"
            style={{
              padding: '0.75rem 1rem',
              marginBottom: '1rem',
              borderRadius: '0.6rem',
              border: '1px solid var(--border-light)',
              background: 'rgba(56, 189, 248, 0.08)',
              fontSize: '0.88rem',
              lineHeight: 1.5,
            }}
          >
            <strong>Not legal advice:</strong> {disclaimer}
          </div>
        )}

        <form
          className="civic-glossary-search"
          role="search"
          onSubmit={handleSubmit}
          style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: '0.9rem' }}
        >
          <label
            className="civic-glossary-field"
            htmlFor="glossary-query"
            style={{ flex: '1 1 260px', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}
          >
            <span>Search a word or acronym</span>
            <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
              <input
                ref={searchInputRef}
                id="glossary-query"
                name="query"
                type="search"
                className="input-field"
                maxLength={GLOSSARY_QUERY_MAX_LENGTH}
                placeholder="e.g. EC, NOC, RTI, affidavit, domicile..."
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={handleSearchKeyDown}
                aria-describedby="glossary-search-help"
                autoComplete="off"
                style={{ width: '100%' }}
              />
              {query && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  aria-label="Clear search"
                  onClick={() => {
                    setQuery('');
                    runSearch('', language, selectedCategory, verificationFilter);
                    searchInputRef.current?.focus();
                  }}
                >
                  Clear
                </button>
              )}
            </div>
          </label>

          <label
            className="civic-glossary-field"
            htmlFor="glossary-language"
            style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}
          >
            <span>Language</span>
            <select
              id="glossary-language"
              className="input-field"
              value={language}
              onChange={handleLanguageChange}
            >
              {GLOSSARY_LANGUAGES.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>

          <label
            className="civic-glossary-field"
            htmlFor="glossary-verification"
            style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}
          >
            <span>Verification</span>
            <select
              id="glossary-verification"
              className="input-field"
              aria-label="Verification status filter"
              value={verificationFilter}
              onChange={handleVerificationChange}
            >
              <option value="all">All ({totalCount ?? entries.length})</option>
              <option value="verified">Verified only</option>
              <option value="needs-verification">Needs verification ({needsVerificationCount ?? 0})</option>
            </select>
          </label>

          <button className="btn civic-glossary-submit" type="submit" disabled={status === 'loading'}>
            Search
          </button>

          <span id="glossary-search-help" className="civic-glossary-help" style={{ width: '100%' }}>
            Up to {GLOSSARY_QUERY_MAX_LENGTH} characters. Common spelling mistakes are matched to curated terms.
          </span>
        </form>

        <div
          role="group"
          aria-label="Filter glossary by category"
          style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', marginBottom: '1rem' }}
        >
          {categoryEntries.map(([catKey, catLabel], idx) => {
            const isSelected = selectedCategory === catKey;
            const count = categoryCounts?.[catKey] ?? 0;
            return (
              <button
                key={catKey}
                ref={(el) => {
                  categoryButtonRefs.current[idx] = el;
                }}
                type="button"
                aria-pressed={isSelected}
                onClick={() => handleCategoryChange(catKey)}
                onKeyDown={(e) => handleCategoryKeyDown(e, idx)}
                style={{
                  padding: '0.35rem 0.75rem',
                  borderRadius: '999px',
                  fontSize: '0.82rem',
                  fontWeight: isSelected ? '700' : '500',
                  border: isSelected ? '1px solid var(--accent-main)' : '1px solid var(--border-light)',
                  background: isSelected ? 'var(--accent-main)' : 'var(--glass-bg)',
                  color: isSelected ? '#000000' : 'var(--text-secondary)',
                  cursor: 'pointer',
                }}
              >
                {catLabel} ({count})
              </button>
            );
          })}
        </div>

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
            <div
              className="civic-glossary-empty"
              role="status"
              style={{
                padding: '1.25rem',
                borderRadius: '0.75rem',
                border: '1px solid rgba(234, 179, 8, 0.35)',
                background: 'rgba(234, 179, 8, 0.08)',
                marginBottom: '1rem',
              }}
            >
              <p style={{ margin: '0 0 0.5rem', fontWeight: '700' }}>
                No curated word matches. Try another spelling, category, or clear filters.
              </p>
              <p style={{ margin: '0 0 0.85rem', fontSize: '0.88rem' }}>
                Civic Help Setu does not invent unverified definitions or legal advice. Check the official portal for your form or reset filters below.
              </p>
              <button type="button" className="btn btn-secondary" onClick={resetAllFilters}>
                Show all words
              </button>
            </div>
          ) : (
            <p style={{ marginBottom: '0.75rem', fontSize: '0.9rem' }}>
              {entries.length} word{entries.length === 1 ? '' : 's'} shown{isCloseMatch ? ' (closest spellings)' : ''}.
            </p>
          ))}
        </div>

        {status === 'ready' && hasActiveFilters && entries.length > 0 && (
          <div style={{ marginBottom: '0.75rem' }}>
            <button type="button" className="btn btn-secondary" onClick={resetAllFilters}>
              Reset filters
            </button>
          </div>
        )}

        {status === 'ready' && entries.map((entry) => (
          <article key={entry.id} className="card civic-glossary-entry" style={{ padding: '1.1rem', marginBottom: '1rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.4rem' }}>
              <div>
                <h2 style={{ margin: 0 }}>{entry.term}</h2>
                {entry.term !== entry.englishTerm && (
                  <p style={{ margin: '0.15rem 0 0', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                    {entry.englishTerm}
                  </p>
                )}
              </div>
              <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
                {entry.categoryLabel && (
                  <span
                    style={{
                      fontSize: '0.75rem',
                      padding: '0.15rem 0.55rem',
                      borderRadius: '999px',
                      border: '1px solid var(--border-light)',
                      background: 'var(--glass-bg)',
                    }}
                  >
                    {entry.categoryLabel}
                  </span>
                )}
                {typeof entry.needsVerification === 'boolean' && (
                  <span
                    style={{
                      fontSize: '0.75rem',
                      fontWeight: '700',
                      padding: '0.15rem 0.55rem',
                      borderRadius: '999px',
                      border: entry.needsVerification
                        ? '1px solid rgba(234, 179, 8, 0.5)'
                        : '1px solid rgba(34, 197, 94, 0.45)',
                      background: entry.needsVerification
                        ? 'rgba(234, 179, 8, 0.14)'
                        : 'rgba(34, 197, 94, 0.12)',
                      color: entry.needsVerification ? '#eab308' : '#22c55e',
                    }}
                  >
                    {entry.needsVerification ? 'Needs verification' : 'Verified definition'}
                  </span>
                )}
              </div>
            </div>

            {entry.needsVerification && entry.verificationReasons?.length > 0 && (
              <p
                role="note"
                style={{
                  fontSize: '0.82rem',
                  padding: '0.45rem 0.65rem',
                  borderRadius: '0.45rem',
                  background: 'rgba(234, 179, 8, 0.08)',
                  border: '1px solid rgba(234, 179, 8, 0.25)',
                  marginBottom: '0.55rem',
                }}
              >
                <strong>Verification needed:</strong> {entry.verificationReasons.join(' ')}
              </p>
            )}

            {entry.acronymFullForms && entry.acronymFullForms.length > 0 && (
              <p style={{ margin: '0 0 0.5rem', fontSize: '0.88rem' }}>
                <strong>Full forms:</strong>{' '}
                {entry.acronymFullForms.map((pair) => `${pair.acronym} — ${pair.fullForm}`).join('; ')}
              </p>
            )}

            {entry.abbreviations.length > 0 && (
              <p style={{ margin: '0 0 0.5rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                Also written as: {entry.abbreviations.join(', ')}
              </p>
            )}

            <p lang={entry.meaningLang} style={{ margin: '0 0 0.5rem' }}>
              {entry.meaning}
            </p>
            {entry.meaningIsFallback && (
              <p className="civic-glossary-note" style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                Meaning is not translated yet, so English is shown.
              </p>
            )}

            {entry.example ? (
              <p style={{ margin: '0 0 0.5rem' }}>
                <strong>Example:</strong> <span lang={entry.exampleLang}>{entry.example}</span>
                {entry.exampleIsFallback && ' (English; no example in this language yet)'}
              </p>
            ) : (
              <p className="civic-glossary-note" style={{ margin: '0 0 0.5rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                No example yet.
              </p>
            )}

            {entry.context && (
              <p style={{ margin: '0 0 0.55rem', fontSize: '0.88rem' }}>
                <strong>When you may see it:</strong> {entry.context}
              </p>
            )}

            {entry.relatedServiceLinks && entry.relatedServiceLinks.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem', marginBottom: '0.6rem' }}>
                <span style={{ fontSize: '0.82rem', fontWeight: '600' }}>Service guidance:</span>
                {entry.relatedServiceLinks.map((service) => (
                  <ServiceGuidanceLink key={service.id} service={service} />
                ))}
              </div>
            )}

            <p className="civic-glossary-source" style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              {entry.source ? (
                <>
                  Source:{' '}
                  {safeHttpUrl(entry.source.url) ? (
                    <a href={safeHttpUrl(entry.source.url)} target="_blank" rel="noopener noreferrer">
                      {entry.source.name}
                    </a>
                  ) : (
                    <span>{entry.source.name}</span>
                  )}
                  . Last verified: {entry.source.reviewDate || 'unknown'}.
                  {entry.source.reviewedBy ? ` Reviewed by: ${entry.source.reviewedBy}.` : ''}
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
import { useEffect, useRef, useState } from 'react';
import { Link, useInRouterContext } from 'react-router-dom';
import { GLOSSARY_CATEGORIES, GLOSSARY_CATEGORY_LABELS, GLOSSARY_QUERY_MAX_LENGTH } from '../data/civicGlossary.js';
import { GLOSSARY_LANGUAGES, lookUpTerms } from '../services/glossaryExampleService.js';
import { safeHttpUrl } from '../utils/safeContent.js';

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
  const searchInputRef = useRef(null);
  const categoryButtonRefs = useRef([]);

  const {
    entries,
    isCloseMatch,
    totalCount,
    categoryCounts,
    needsVerificationCount,
    disclaimer,
  } = lookUpTerms(query, language, {
    category: selectedCategory,
    verificationFilter,
  });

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

  const hasActiveFilters = Boolean(
    query.trim() || selectedCategory !== GLOSSARY_CATEGORIES.ALL || verificationFilter !== 'all'
  );

  const resetAllFilters = () => {
    setQuery('');
    setSelectedCategory(GLOSSARY_CATEGORIES.ALL);
    setVerificationFilter('all');
    searchInputRef.current?.focus();
  };

  const handleSearchKeyDown = (event) => {
    if (event.key === 'Escape' && query) {
      event.preventDefault();
      setQuery('');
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

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 880 }}>
        <h1>Civic words in plain language</h1>
        <p>
          Look up an acronym or administrative term you met on a government form. Press{' '}
          <kbd>/</kbd> to jump to search, or filter by category and verification status.
        </p>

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

        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: '0.9rem' }}>
          <label style={{ flex: '1 1 260px', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
            <span>Search a word or acronym</span>
            <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
              <input
                ref={searchInputRef}
                type="search"
                className="input-field"
                maxLength={GLOSSARY_QUERY_MAX_LENGTH}
                placeholder="e.g. EC, NOC, RTI, affidavit, domicile..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                style={{ width: '100%' }}
              />
              {query && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  aria-label="Clear search"
                  onClick={() => {
                    setQuery('');
                    searchInputRef.current?.focus();
                  }}
                >
                  Clear
                </button>
              )}
            </div>
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
            <span>Language</span>
            <select
              className="input-field"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
            >
              {GLOSSARY_LANGUAGES.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
            <span>Verification</span>
            <select
              className="input-field"
              aria-label="Verification status filter"
              value={verificationFilter}
              onChange={(e) => setVerificationFilter(e.target.value)}
            >
              <option value="all">All ({totalCount})</option>
              <option value="verified">Verified only</option>
              <option value="needs-verification">Needs verification ({needsVerificationCount})</option>
            </select>
          </label>
        </div>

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
                onClick={() => setSelectedCategory(catKey)}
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

        <p aria-live="polite" style={{ marginBottom: '0.75rem', fontSize: '0.9rem' }}>
          {entries.length === 0
            ? 'No curated word matches. Try another spelling, category, or clear filters.'
            : `${entries.length} word${entries.length === 1 ? '' : 's'} shown${isCloseMatch ? ' (closest spellings)' : ''}.`}
        </p>

        {entries.length === 0 && (
          <div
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
              No verified glossary entry matched your search.
            </p>
            <p style={{ margin: '0 0 0.85rem', fontSize: '0.88rem' }}>
              Civic Help Setu does not invent unverified definitions or legal advice. Check the official portal for your form or reset filters below.
            </p>
            <button type="button" className="btn btn-secondary" onClick={resetAllFilters}>
              Show all words
            </button>
          </div>
        )}

        {hasActiveFilters && entries.length > 0 && (
          <div style={{ marginBottom: '0.75rem' }}>
            <button type="button" className="btn btn-secondary" onClick={resetAllFilters}>
              Reset filters
            </button>
          </div>
        )}

        {entries.map((entry) => (
          <article key={entry.id} className="card" style={{ padding: '1.1rem', marginBottom: '1rem' }}>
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
              <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                Meaning is not translated yet, so English is shown.
              </p>
            )}

            {entry.example ? (
              <p style={{ margin: '0 0 0.5rem' }}>
                <strong>Example:</strong> <span lang={entry.exampleLang}>{entry.example}</span>
                {entry.exampleIsFallback && ' (English; no example in this language yet)'}
              </p>
            ) : (
              <p style={{ margin: '0 0 0.5rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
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

            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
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
                'No source is recorded for this word.'
              )}
            </p>
          </article>
        ))}
      </div>
    </div>
  );
}

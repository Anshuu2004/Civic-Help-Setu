import { useState, useMemo } from 'react';
import {
  INDIAN_STATES_AND_UTS,
  JURISDICTION_LEVELS,
  JURISDICTION_LEVEL_LABELS,
} from '../data/jurisdictions';
import {
  searchServicesByJurisdiction,
  saveUserJurisdictionPreference,
  getUserJurisdictionPreference,
  hasForbiddenPII,
} from '../services/jurisdictionSearchService';
import { safeHttpUrl } from '../utils/safeContent';

export default function JurisdictionSearchWorkspace({ initialServices = null }) {
  const initialPref = getUserJurisdictionPreference();
  const [query, setQuery] = useState('');
  const [selectedState, setSelectedState] = useState(initialPref.state);
  const [selectedLevel, setSelectedLevel] = useState(initialPref.level);
  const [includeNational, setIncludeNational] = useState(true);
  const [includeUnknown, setIncludeUnknown] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const { results, count, error } = useMemo(() => {
    void refreshNonce;
    try {
      const res = searchServicesByJurisdiction({
        query,
        level: selectedLevel,
        state: selectedState,
        includeNational,
        includeUnknown,
        services: initialServices,
      });
      return { results: res.results, count: res.count, error: null };
    } catch (err) {
      return {
        results: [],
        count: 0,
        error: err.message || 'Unable to run jurisdiction-aware service search.',
      };
    }
  }, [query, selectedLevel, selectedState, includeNational, includeUnknown, initialServices, refreshNonce]);

  const handleSavePreference = () => {
    setFeedback(null);
    if (hasForbiddenPII(selectedState)) {
      setFeedback({ type: 'error', text: 'Jurisdiction preference must not contain personal data.' });
      return;
    }
    const saved = saveUserJurisdictionPreference({ state: selectedState, level: selectedLevel });
    setFeedback({
      type: 'success',
      text: `Saved preference: ${saved.state || 'All states'} (${saved.level}).`,
    });
  };

  return (
    <main className="page-container" style={{ maxWidth: '1120px', margin: '0 auto', padding: '1.5rem' }}>
      <header style={{ marginBottom: '1.25rem' }}>
        <h1 style={{ fontSize: '1.6rem', fontWeight: 700, marginBottom: '0.35rem' }}>
          Jurisdiction-Aware Service Search &amp; Filtering
        </h1>
        <p style={{ color: 'var(--color-text-secondary, #475569)', margin: 0 }}>
          Find civic services scoped to your State/UT or administrative level. Services without
          verified jurisdiction metadata are marked &ldquo;unknown&rdquo; and never assumed national.
        </p>
      </header>

      <section
        aria-label="Jurisdiction search filters"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: '0.75rem',
          padding: '1rem',
          borderRadius: '0.75rem',
          border: '1px solid var(--color-border, #e2e8f0)',
          backgroundColor: 'var(--color-surface, #ffffff)',
          marginBottom: '1rem',
        }}
      >
        <div>
          <label htmlFor="js-query" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
            Search services (no PII)
          </label>
          <input
            id="js-query"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Certificate, licence, tax..."
            style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
          />
        </div>

        <div>
          <label htmlFor="js-state" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
            State / Union Territory
          </label>
          <select
            id="js-state"
            value={selectedState}
            onChange={(e) => setSelectedState(e.target.value)}
            style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
          >
            <option value="">All States / UTs</option>
            {INDIAN_STATES_AND_UTS.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="js-level" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
            Jurisdiction level
          </label>
          <select
            id="js-level"
            value={selectedLevel}
            onChange={(e) => setSelectedLevel(e.target.value)}
            style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
          >
            <option value="all">All verified levels</option>
            {JURISDICTION_LEVELS.map((lvl) => (
              <option key={lvl} value={lvl}>
                {JURISDICTION_LEVEL_LABELS[lvl] || lvl}
              </option>
            ))}
            <option value="unknown">Unknown / Unverified</option>
          </select>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: '0.35rem' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.82rem' }}>
            <input
              type="checkbox"
              checked={includeNational}
              onChange={(e) => setIncludeNational(e.target.checked)}
            />
            <span>Include National services</span>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.82rem' }}>
            <input
              type="checkbox"
              checked={includeUnknown}
              onChange={(e) => setIncludeUnknown(e.target.checked)}
            />
            <span>Include Unknown jurisdiction</span>
          </label>
        </div>

        <div style={{ display: 'flex', alignItems: 'flex-end' }}>
          <button type="button" onClick={handleSavePreference}>
            Save State Preference
          </button>
        </div>
      </section>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          style={{
            padding: '0.75rem 1rem',
            borderRadius: '0.5rem',
            marginBottom: '1rem',
            backgroundColor: feedback.type === 'error' ? '#fef2f2' : '#f0fdf4',
            color: feedback.type === 'error' ? '#b91c1c' : '#166534',
            border: `1px solid ${feedback.type === 'error' ? '#fecaca' : '#bbf7d0'}`,
          }}
        >
          {feedback.text}
        </div>
      )}

      {error && (
        <div role="alert" style={{ padding: '1rem', border: '1px solid #fecaca', borderRadius: '0.75rem', marginBottom: '1rem' }}>
          <p style={{ margin: '0 0 0.5rem 0', color: '#b91c1c' }}>{error}</p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setRefreshNonce((n) => n + 1);
            }}
          >
            Retry
          </button>
        </div>
      )}

      {!error && count === 0 && (
        <div role="status" style={{ padding: '2rem', textAlign: 'center', border: '1px dashed #cbd5e1', borderRadius: '0.75rem' }}>
          <p style={{ margin: '0 0 0.75rem 0' }}>
            No civic services matched your jurisdiction filters.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setSelectedState('');
              setSelectedLevel('all');
              setIncludeNational(true);
            }}
          >
            Reset Filters
          </button>
        </div>
      )}

      {!error && count > 0 && (
        <section aria-label="Jurisdiction search results">
          <p style={{ fontSize: '0.88rem', color: '#475569', marginBottom: '0.75rem' }}>
            Showing {count} matching service(s)
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(270px, 1fr))', gap: '0.85rem' }}>
            {results.map((item) => {
              const safeUrl = safeHttpUrl(item.officialUrl);
              return (
                <article
                  key={item.id}
                  style={{
                    padding: '1rem',
                    borderRadius: '0.75rem',
                    border: '1px solid var(--color-border, #e2e8f0)',
                    backgroundColor: 'var(--color-surface, #ffffff)',
                  }}
                >
                  <h2 style={{ fontSize: '1rem', margin: '0 0 0.25rem 0' }}>{item.name}</h2>
                  <div style={{ fontSize: '0.78rem', fontWeight: 600, color: '#0369a1', marginBottom: '0.3rem' }}>
                    {item.matchReason}
                  </div>
                  <div style={{ fontSize: '0.8rem', color: '#475569', marginBottom: '0.4rem' }}>
                    {item.department}
                    {item.lastVerified ? ` · Verified: ${item.lastVerified}` : ''}
                  </div>
                  {item.description && (
                    <p style={{ fontSize: '0.84rem', margin: '0 0 0.5rem 0', color: '#334155' }}>
                      {item.description}
                    </p>
                  )}
                  {safeUrl && (
                    <a href={safeUrl} target="_blank" rel="noopener noreferrer" style={{ fontSize: '0.8rem' }}>
                      Official Source
                    </a>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}
    </main>
  );
}

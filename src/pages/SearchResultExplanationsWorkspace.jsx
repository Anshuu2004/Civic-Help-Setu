import { useState, useEffect, useCallback } from 'react';
import { searchWithExplanations } from '../services/searchResultExplanationService.js';

export default function SearchResultExplanationsWorkspace() {
  const [query, setQuery] = useState('birth certificate');
  const [stateFilter, setStateFilter] = useState('');
  const [searchResult, setSearchResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    if (typeof window !== 'undefined') {
      window.addEventListener('online', onOnline);
      window.addEventListener('offline', onOffline);
      return () => {
        window.removeEventListener('online', onOnline);
        window.removeEventListener('offline', onOffline);
      };
    }
    return undefined;
  }, []);

  const handleSearch = useCallback((e) => {
    if (e) e.preventDefault();
    setLoading(true);
    setError('');
    const res = searchWithExplanations({ query, stateFilter });
    setLoading(false);
    if (!res.ok) {
      setError(res.error);
      setSearchResult(null);
      return;
    }
    setSearchResult(res);
  }, [query, stateFilter]);

  return (
    <main style={{ maxWidth: 920, margin: '0 auto', padding: '1.5rem' }} aria-label="Service Directory Search Result Explanations">
      <header style={{ marginBottom: '1.5rem' }}>
        <h1>Service Directory Search Result Explanations</h1>
        <p>
          Inspect why each civic service matched your query, including title hits, civic synonyms,
          transliterations, and jurisdiction alignment. Never enter Aadhaar numbers, PAN, OTPs, or passwords.
        </p>
      </header>

      {isOffline && (
        <div role="status" aria-live="polite" style={{ padding: '0.75rem', background: '#fef3c7', border: '1px solid #f59e0b', marginBottom: '1rem' }}>
          Offline mode: searching and explaining locally cached service directory records.
        </div>
      )}

      {error && (
        <div role="alert" style={{ padding: '0.75rem', background: '#fee2e2', border: '1px solid #ef4444', marginBottom: '1rem', display: 'flex', justifyContent: 'space-between' }}>
          <span>{error}</span>
          <button type="button" onClick={() => handleSearch()}>Retry</button>
        </div>
      )}

      {loading && <p role="status" aria-live="polite">Searching and generating explanations...</p>}

      <section aria-label="Search Query Form" style={{ marginBottom: '1.5rem' }}>
        <form onSubmit={handleSearch} style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <input
            aria-label="Search Query"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="e.g., janm, dl, birth certificate"
            required
          />
          <input
            aria-label="State Jurisdiction Filter"
            type="text"
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value)}
            placeholder="Optional state (e.g., Tamil Nadu)"
          />
          <button type="submit" disabled={loading}>Search &amp; Explain Results</button>
        </form>
      </section>

      <section aria-label="Explained Search Results">
        <h2>Explained Results</h2>
        {!searchResult ? (
          <p>Enter a query above and click &quot;Search &amp; Explain Results&quot; to inspect ranking factors.</p>
        ) : searchResult.results.length === 0 ? (
          <p>No matching services found for &quot;{searchResult.originalQuery}&quot;.</p>
        ) : (
          <>
            <p>
              Original Query: <code>{searchResult.originalQuery}</code> ({searchResult.queryProvenance}) |{' '}
              Matches: <strong>{searchResult.totalResults}</strong>
            </p>
            <ul style={{ listStyle: 'none', paddingLeft: 0 }}>
              {searchResult.results.map((r) => (
                <li key={r.serviceId} style={{ border: '1px solid #cbd5e1', padding: '0.75rem', borderRadius: 6, marginBottom: '0.75rem' }}>
                  <strong>{r.name}</strong> ({r.category}) — Score: {r.score} | Status: {r.verificationStatus} [{r.provenance}]
                  <ul>
                    {r.factors.map((f, idx) => (
                      <li key={idx}>
                        <code>{f.factor}</code>{r.showFactorWeights ? ` (+${f.points})` : ''}: {f.detail}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </main>
  );
}

import { useState, useEffect, useCallback } from 'react';
import { evaluateCatalogCompleteness } from '../services/catalogCompletenessScoreService.js';

export default function CatalogCompletenessWorkspace() {
  const [tierFilter, setTierFilter] = useState('all');
  const [report, setReport] = useState(() => evaluateCatalogCompleteness());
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

  const refreshReport = useCallback(() => {
    setLoading(true);
    setError('');
    const res = evaluateCatalogCompleteness();
    setLoading(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setReport(res);
  }, []);

  const evaluations = report?.ok
    ? report.evaluations.filter((e) => tierFilter === 'all' || e.tier === tierFilter)
    : [];

  return (
    <main style={{ maxWidth: 960, margin: '0 auto', padding: '1.5rem' }} aria-label="Explainable Catalog Completeness Score">
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1.5rem' }}>
        <div>
          <h1>Explainable Catalog Completeness Score</h1>
          <p>{report?.disclaimer}</p>
        </div>
        <button type="button" onClick={refreshReport} disabled={loading}>
          {loading ? 'Evaluating...' : 'Retry / Refresh Score'}
        </button>
      </header>

      {isOffline && (
        <div role="status" aria-live="polite" style={{ padding: '0.75rem', background: '#fef3c7', border: '1px solid #f59e0b', marginBottom: '1rem' }}>
          Offline mode: scoring locally cached service catalog records.
        </div>
      )}

      {(error || !report?.ok) && (
        <div role="alert" style={{ padding: '0.75rem', background: '#fee2e2', border: '1px solid #ef4444', marginBottom: '1rem', display: 'flex', justifyContent: 'space-between' }}>
          <span>{error || report?.error}</span>
          <button type="button" onClick={refreshReport}>Retry</button>
        </div>
      )}

      {loading && <p role="status" aria-live="polite">Calculating catalog completeness scores...</p>}

      {report?.ok && (
        <>
          <section aria-label="Catalog Completeness Summary" style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', marginBottom: '1.5rem' }}>
            <div><strong>Average Score:</strong> {report.averageScore} / 100</div>
            <div><strong>Complete (80+):</strong> {report.completeCount}</div>
            <div><strong>Partial (50-79):</strong> {report.partialCount}</div>
            <div><strong>Incomplete (&lt;50):</strong> {report.incompleteCount}</div>
            <label>
              Tier Filter:{' '}
              <select aria-label="Tier Filter" value={tierFilter} onChange={(e) => setTierFilter(e.target.value)}>
                <option value="all">All</option>
                <option value="complete">Complete</option>
                <option value="partial">Partial</option>
                <option value="incomplete">Incomplete</option>
              </select>
            </label>
          </section>

          <section aria-label="Service Score Breakdowns">
            <h2>Service Breakdowns ({evaluations.length})</h2>
            {evaluations.length === 0 ? (
              <p>No service records match the selected completeness tier.</p>
            ) : (
              <ul style={{ listStyle: 'none', paddingLeft: 0 }}>
                {evaluations.slice(0, 12).map((ev) => (
                  <li key={ev.serviceId} style={{ border: '1px solid #cbd5e1', padding: '0.75rem', borderRadius: 6, marginBottom: '0.75rem' }}>
                    <strong>{ev.name}</strong> ({ev.category}) — Score: <strong>{ev.score}/100</strong> ({ev.tier}) [{ev.provenance}]
                    <ul>
                      {ev.factors.map((f) => (
                        <li key={f.criterion}>
                          <code>{f.criterion}</code>: {f.earned}/{f.maxPoints} — {f.detail}
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </main>
  );
}

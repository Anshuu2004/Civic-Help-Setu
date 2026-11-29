import { useState, useEffect, useCallback } from 'react';
import {
  listPerformanceBudgets,
  evaluatePerformanceRegression,
} from '../services/performanceBudgetService.js';

export default function PerformanceBudgetWorkspace() {
  const [budgets, setBudgets] = useState(() => listPerformanceBudgets());
  const [bundleKb, setBundleKb] = useState('210');
  const [apiP95Ms, setApiP95Ms] = useState('180');
  const [lcpMs, setLcpMs] = useState('1900');
  const [clsScore, setClsScore] = useState('0.04');
  const [checkResult, setCheckResult] = useState(null);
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

  const refreshBudgets = useCallback(() => {
    setLoading(true);
    setError('');
    try {
      setBudgets(listPerformanceBudgets());
    } catch (err) {
      setError(err?.message || 'Unable to load performance budgets.');
    } finally {
      setLoading(false);
    }
  }, []);

  const handleRunCheck = (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    const res = evaluatePerformanceRegression({
      measurements: {
        initial_bundle_gzip_kb: bundleKb,
        api_p95_latency_ms: apiP95Ms,
        lcp_ms: lcpMs,
        cls_score: clsScore,
      },
    });
    setLoading(false);
    if (!res.ok) {
      setError(res.error);
      setCheckResult(null);
      return;
    }
    setCheckResult(res);
  };

  return (
    <main style={{ maxWidth: 920, margin: '0 auto', padding: '1.5rem' }} aria-label="Application Performance Budget and Regression Checks">
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1.5rem' }}>
        <div>
          <h1>Application Performance Budget &amp; Regression Checks</h1>
          <p>
            Evaluate build bundle sizes, API P95 latency, LCP, and CLS against official SLO-aligned budgets
            to detect regressions before release.
          </p>
        </div>
        <button type="button" onClick={refreshBudgets} disabled={loading}>
          {loading ? 'Refreshing...' : 'Retry / Refresh Budgets'}
        </button>
      </header>

      {isOffline && (
        <div role="status" aria-live="polite" style={{ padding: '0.75rem', background: '#fef3c7', border: '1px solid #f59e0b', marginBottom: '1rem' }}>
          Offline mode: regression checks run locally against configured budgets.
        </div>
      )}

      {error && (
        <div role="alert" style={{ padding: '0.75rem', background: '#fee2e2', border: '1px solid #ef4444', marginBottom: '1rem', display: 'flex', justifyContent: 'space-between' }}>
          <span>{error}</span>
          <button type="button" onClick={refreshBudgets}>Retry</button>
        </div>
      )}

      {loading && <p role="status" aria-live="polite">Evaluating performance budgets...</p>}

      <section aria-label="Configured Performance Budgets" style={{ marginBottom: '1.5rem' }}>
        <h2>Configured Budgets (Official Record)</h2>
        {budgets.length === 0 ? (
          <p>No performance budgets configured.</p>
        ) : (
          <ul>
            {budgets.map((b) => (
              <li key={b.metricId}>
                <strong>{b.label}</strong>: max <code>{b.maxBudget} {b.unit}</code> (warn at {Math.round(b.warningRatio * 100)}%) [{b.provenance}]
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Run Regression Check" style={{ marginBottom: '1.5rem' }}>
        <h2>Run Regression Check</h2>
        <form onSubmit={handleRunCheck} style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <label>
            Initial Bundle (kB){' '}
            <input type="number" step="0.1" value={bundleKb} onChange={(e) => setBundleKb(e.target.value)} required />
          </label>
          <label>
            API P95 (ms){' '}
            <input type="number" value={apiP95Ms} onChange={(e) => setApiP95Ms(e.target.value)} required />
          </label>
          <label>
            LCP (ms){' '}
            <input type="number" value={lcpMs} onChange={(e) => setLcpMs(e.target.value)} required />
          </label>
          <label>
            CLS{' '}
            <input type="number" step="0.01" value={clsScore} onChange={(e) => setClsScore(e.target.value)} required />
          </label>
          <button type="submit" disabled={loading}>Evaluate Budgets</button>
        </form>
      </section>

      <section aria-label="Regression Gate Result">
        <h2>Regression Gate Result</h2>
        {!checkResult ? (
          <p>Enter measurements above and click &quot;Evaluate Budgets&quot; to check for regressions.</p>
        ) : (
          <div>
            <p>
              Gate Status: <strong>{checkResult.gateStatus}</strong> (Failures: {checkResult.failCount}, Warnings: {checkResult.warningCount})
            </p>
            <ul>
              {checkResult.checks.map((c) => (
                <li key={c.metricId}>
                  <strong>{c.label}</strong>: <code>{c.status}</code> — {c.reason} [{c.provenance}]
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </main>
  );
}

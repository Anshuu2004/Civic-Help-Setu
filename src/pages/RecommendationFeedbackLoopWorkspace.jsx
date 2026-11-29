import { useState, useEffect, useCallback } from 'react';
import {
  submitRecommendationFeedback,
  getFeedbackLoopSummary,
  VALID_FEEDBACK_OUTCOMES,
} from '../services/recommendationFeedbackLoopService.js';

export default function RecommendationFeedbackLoopWorkspace({ actorId = 'citizen-demo' }) {
  const [summary, setSummary] = useState(() => getFeedbackLoopSummary());
  const [serviceId, setServiceId] = useState('birth-certificate');
  const [intent, setIntent] = useState('birth_registration');
  const [outcome, setOutcome] = useState('helpful');
  const [note, setNote] = useState('');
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

  const refreshSummary = useCallback(() => {
    setLoading(true);
    setError('');
    try {
      setSummary(getFeedbackLoopSummary());
    } catch (err) {
      setError(err?.message || 'Unable to load recommendation feedback summary.');
    } finally {
      setLoading(false);
    }
  }, []);

  const handleSubmit = (e) => {
    e.preventDefault();
    setError('');
    const res = submitRecommendationFeedback({
      actorId,
      serviceId,
      intent,
      outcome,
      note,
    });
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setNote('');
    refreshSummary();
  };

  return (
    <main style={{ maxWidth: 920, margin: '0 auto', padding: '1.5rem' }} aria-label="Civic-Service Recommendation Feedback Loop">
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1.5rem' }}>
        <div>
          <h1>Civic-Service Recommendation Feedback Loop</h1>
          <p>{summary?.disclaimer}</p>
        </div>
        <button type="button" onClick={refreshSummary} disabled={loading}>
          {loading ? 'Refreshing...' : 'Retry / Refresh Summary'}
        </button>
      </header>

      {isOffline && (
        <div role="status" aria-live="polite" style={{ padding: '0.75rem', background: '#fef3c7', border: '1px solid #f59e0b', marginBottom: '1rem' }}>
          Offline mode: feedback signals are persisted locally until synced.
        </div>
      )}

      {error && (
        <div role="alert" style={{ padding: '0.75rem', background: '#fee2e2', border: '1px solid #ef4444', marginBottom: '1rem', display: 'flex', justifyContent: 'space-between' }}>
          <span>{error}</span>
          <button type="button" onClick={refreshSummary}>Retry</button>
        </div>
      )}

      {loading && <p role="status" aria-live="polite">Loading feedback signals...</p>}

      <section aria-label="Submit Recommendation Feedback" style={{ marginBottom: '1.5rem' }}>
        <h2>Share Recommendation Feedback (Citizen-Entered Fact)</h2>
        <form onSubmit={handleSubmit} style={{ display: 'grid', gap: '0.75rem', maxWidth: 520 }}>
          <label>
            Service ID
            <input type="text" value={serviceId} onChange={(e) => setServiceId(e.target.value)} required />
          </label>
          <label>
            Intent
            <input type="text" value={intent} onChange={(e) => setIntent(e.target.value)} />
          </label>
          <label>
            Outcome
            <select value={outcome} onChange={(e) => setOutcome(e.target.value)}>
              {VALID_FEEDBACK_OUTCOMES.map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
            </select>
          </label>
          <label>
            Optional Note (no Aadhaar, PAN, OTPs, or passwords)
            <input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g., Matched my local office" />
          </label>
          <button type="submit">Submit Recommendation Feedback</button>
        </form>
      </section>

      <section aria-label="Aggregated Feedback Signals">
        <h2>Aggregated Signals &amp; Review Proposals ({summary?.totalFeedbackCount || 0} total)</h2>
        {!summary?.aggregates || summary.aggregates.length === 0 ? (
          <p>No recommendation feedback recorded yet.</p>
        ) : (
          <ul>
            {summary.aggregates.map((agg) => (
              <li key={agg.serviceId} style={{ marginBottom: '0.5rem' }}>
                <strong>{agg.serviceId}</strong> — Helpful Rate: {Math.round(agg.helpfulRate * 100)}% ({agg.helpful}/{agg.total}) |{' '}
                {agg.suggestedAction} [{agg.provenance}]
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

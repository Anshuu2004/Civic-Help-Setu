import { useState, useEffect, useCallback } from 'react';
import {
  ALLOWLISTED_FEATURES,
  ALLOWLISTED_EVENTS,
  recordFeatureUsageEvent,
  getFeatureUsageSummary,
} from '../services/privacySafeFeatureAnalyticsService.js';

export default function PrivacySafeAnalyticsWorkspace({
  actorId = 'analyst-demo',
  role = 'analyst',
}) {
  const [optIn, setOptIn] = useState(true);
  const [featureKey, setFeatureKey] = useState(ALLOWLISTED_FEATURES[0]);
  const [eventType, setEventType] = useState(ALLOWLISTED_EVENTS[0]);
  const [summary, setSummary] = useState(() => getFeatureUsageSummary({ actorId, role }));
  const [lastEventStatus, setLastEventStatus] = useState('');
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
    const res = getFeatureUsageSummary({ actorId, role });
    setLoading(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setSummary(res);
  }, [actorId, role]);

  const handleRecord = (e) => {
    e.preventDefault();
    setError('');
    const res = recordFeatureUsageEvent({
      featureKey,
      eventType,
      coarseRegion: 'all',
      optInAnalytics: optIn,
    });
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setLastEventStatus(res.recorded ? `Recorded (${res.bucketKey}: ${res.count})` : `Skipped (${res.reason})`);
    refreshSummary();
  };

  return (
    <main style={{ maxWidth: 920, margin: '0 auto', padding: '1.5rem' }} aria-label="Privacy-Safe Feature Usage Analytics">
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1.5rem' }}>
        <div>
          <h1>Privacy-Safe Feature Usage Analytics</h1>
          <p>
            Coarse, allowlisted feature counts with zero user IDs, zero IPs, opt-out support, and k-anonymity
            suppression for small buckets.
          </p>
        </div>
        <button type="button" onClick={refreshSummary} disabled={loading}>
          {loading ? 'Refreshing...' : 'Retry / Refresh Summary'}
        </button>
      </header>

      {isOffline && (
        <div role="status" aria-live="polite" style={{ padding: '0.75rem', background: '#fef3c7', border: '1px solid #f59e0b', marginBottom: '1rem' }}>
          Offline mode: coarse analytics counters are stored locally.
        </div>
      )}

      {(error || !summary?.ok) && (
        <div role="alert" style={{ padding: '0.75rem', background: '#fee2e2', border: '1px solid #ef4444', marginBottom: '1rem', display: 'flex', justifyContent: 'space-between' }}>
          <span>{error || summary?.error}</span>
          <button type="button" onClick={refreshSummary}>Retry</button>
        </div>
      )}

      {loading && <p role="status" aria-live="polite">Loading aggregated feature usage...</p>}

      <section aria-label="Analytics Consent and Event Test" style={{ marginBottom: '1.5rem' }}>
        <h2>Consent &amp; Allowlisted Event Recorder</h2>
        <form onSubmit={handleRecord} style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <label>
            <input type="checkbox" checked={optIn} onChange={(e) => setOptIn(e.target.checked)} /> Opt in to privacy-safe analytics
          </label>
          <select aria-label="Feature Key" value={featureKey} onChange={(e) => setFeatureKey(e.target.value)}>
            {ALLOWLISTED_FEATURES.map((f) => (
              <option key={f} value={f}>{f}</option>
            ))}
          </select>
          <select aria-label="Event Type" value={eventType} onChange={(e) => setEventType(e.target.value)}>
            {ALLOWLISTED_EVENTS.map((ev) => (
              <option key={ev} value={ev}>{ev}</option>
            ))}
          </select>
          <button type="submit">Record Usage Signal</button>
        </form>
        {lastEventStatus && <p role="status" style={{ marginTop: '0.5rem' }}>{lastEventStatus}</p>}
      </section>

      {summary?.ok && (
        <section aria-label="Aggregated Feature Usage">
          <h2>
            Aggregated Buckets (k-anonymity threshold: {summary.config.kAnonymityThreshold}, suppressed: {summary.suppressedBuckets})
          </h2>
          {summary.buckets.length === 0 ? (
            <p>No buckets currently meet the k-anonymity threshold ({summary.config.kAnonymityThreshold}+ events).</p>
          ) : (
            <ul>
              {summary.buckets.map((b) => (
                <li key={`${b.date}-${b.featureKey}-${b.eventType}`}>
                  <code>{b.date}</code> — <strong>{b.featureKey}</strong> / {b.eventType}: {b.count}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </main>
  );
}

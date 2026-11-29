import { useState, useEffect, useCallback } from 'react';
import {
  getServiceAvailabilitySnapshot,
  submitCitizenOutageSignal,
  COMPONENT_CATALOG,
} from '../services/serviceAvailabilityStatusPageService.js';

const STATUS_LABELS = {
  operational: { label: 'All Systems Operational', bg: '#dcfce7', color: '#166534' },
  degraded: { label: 'Degraded Performance', bg: '#fef3c7', color: '#92400e' },
  partial_outage: { label: 'Partial Outage', bg: '#ffedd5', color: '#9a3412' },
  major_outage: { label: 'Major Outage', bg: '#fee2e2', color: '#991b1b' },
};

export default function ServiceAvailabilityStatusPage({ actorId = 'citizen-demo' }) {
  const [snapshot, setSnapshot] = useState(() => getServiceAvailabilitySnapshot());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );

  // Citizen outage signal form
  const [signalComponentId, setSignalComponentId] = useState(COMPONENT_CATALOG[0].id);
  const [signalNote, setSignalNote] = useState('');

  const refreshStatus = useCallback(() => {
    setLoading(true);
    setError('');
    try {
      setSnapshot(getServiceAvailabilitySnapshot());
    } catch (err) {
      setError(err?.message || 'Unable to load service availability status.');
    } finally {
      setLoading(false);
    }
  }, []);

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

  const handleSubmitSignal = (e) => {
    e.preventDefault();
    setError('');
    const res = submitCitizenOutageSignal({
      actorId,
      componentId: signalComponentId,
      note: signalNote,
    });
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setSignalNote('');
    refreshStatus();
  };

  const overallBadge = STATUS_LABELS[snapshot?.overallStatus] || STATUS_LABELS.operational;

  return (
    <main style={{ maxWidth: 960, margin: '0 auto', padding: '1.5rem' }} aria-label="Civic Help Setu Service Availability Status Page">
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1.5rem' }}>
        <div>
          <h1>Civic Help Setu Service Availability Status</h1>
          <p>
            Official platform SLO telemetry and maintainer-verified incidents are displayed separately from
            citizen-reported issue signals. Timezone: {snapshot?.timeZoneLabel || 'IST'} ({snapshot?.timeZone || 'Asia/Kolkata'}).
          </p>
        </div>
        <button type="button" onClick={refreshStatus} disabled={loading}>
          {loading ? 'Refreshing...' : 'Retry / Refresh Status'}
        </button>
      </header>

      {isOffline && (
        <div role="status" aria-live="polite" style={{ padding: '0.75rem', background: '#fef3c7', border: '1px solid #f59e0b', marginBottom: '1rem' }}>
          Offline mode: showing cached local availability status.
        </div>
      )}

      {error && (
        <div role="alert" style={{ padding: '0.75rem', background: '#fee2e2', border: '1px solid #ef4444', marginBottom: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{error}</span>
          <button type="button" onClick={refreshStatus}>Retry</button>
        </div>
      )}

      {loading && <p role="status" aria-live="polite">Loading service availability...</p>}

      <section aria-label="Overall Platform Status" style={{ background: overallBadge.bg, color: overallBadge.color, padding: '1rem', borderRadius: 6, marginBottom: '1.5rem' }}>
        <strong>Overall Status: {overallBadge.label}</strong>{' '}
        <span>(Official Telemetry — Last Checked: {snapshot?.generatedAt})</span>
      </section>

      <section aria-label="Component Availability" style={{ marginBottom: '1.5rem' }}>
        <h2>Core Services (Official Record)</h2>
        {!snapshot?.components || snapshot.components.length === 0 ? (
          <p>No service components available.</p>
        ) : (
          <ul style={{ listStyle: 'none', paddingLeft: 0, display: 'grid', gap: '0.5rem' }}>
            {snapshot.components.map((comp) => {
              const badge = STATUS_LABELS[comp.status] || STATUS_LABELS.operational;
              return (
                <li key={comp.componentId} style={{ border: '1px solid #cbd5e1', padding: '0.75rem', borderRadius: 6, display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div>
                    <strong>{comp.name}</strong> ({comp.tier})
                    <div style={{ fontSize: '0.875rem', color: '#475569' }}>
                      Availability: {comp.availabilityPercent}% | P95 Latency: {comp.p95LatencyMs} ms | Provenance: {comp.provenance}
                    </div>
                  </div>
                  <span style={{ background: badge.bg, color: badge.color, padding: '0.25rem 0.6rem', borderRadius: 4, alignSelf: 'center', fontWeight: 600 }}>
                    {badge.label}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-label="Official Maintainer Incidents" style={{ marginBottom: '1.5rem' }}>
        <h2>Official Maintainer Incidents &amp; Maintenance</h2>
        {snapshot?.incidents?.length === 0 ? (
          <p>No active or recent official incidents reported.</p>
        ) : (
          <ul>
            {snapshot.incidents.map((inc) => (
              <li key={inc.incidentId}>
                <strong>{inc.title}</strong> ({inc.status}) — {inc.summary} [{inc.provenance}]
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Citizen-Reported Signals" style={{ borderTop: '1px solid #e2e8f0', paddingTop: '1rem' }}>
        <h2>Citizen-Reported Availability Signals (Unverified)</h2>
        <p>Do not include Aadhaar numbers, PAN, passwords, OTPs, or personal contact details.</p>
        <form onSubmit={handleSubmitSignal} style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
          <select aria-label="Affected Service" value={signalComponentId} onChange={(e) => setSignalComponentId(e.target.value)}>
            {COMPONENT_CATALOG.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <input
            aria-label="Issue Description"
            type="text"
            value={signalNote}
            onChange={(e) => setSignalNote(e.target.value)}
            placeholder="Describe what failed (no PII)"
            required
          />
          <button type="submit">Report Availability Issue</button>
        </form>

        {snapshot?.citizenSignals?.length === 0 ? (
          <p>No citizen availability signals submitted yet.</p>
        ) : (
          <ul>
            {snapshot.citizenSignals.map((sig) => (
              <li key={sig.signalId}>
                <code>{sig.componentId}</code>: {sig.note} [{sig.provenance}]
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}


import { useState, useEffect, useCallback } from 'react';
import {
  scanStaleDataAlerts,
  updateVerificationWindow,
  submitCitizenStalenessTip,
} from '../services/staleDataAlertService.js';

export default function StaleDataAlertsWorkspace({
  actorId = 'maintainer-demo',
  role = 'maintainer',
}) {
  const [category, setCategory] = useState('service_guides');
  const [scanResult, setScanResult] = useState(() => scanStaleDataAlerts({ category: 'service_guides' }));
  const [warningDays, setWarningDays] = useState(60);
  const [staleDays, setStaleDays] = useState(90);
  const [criticalDays, setCriticalDays] = useState(180);
  const [tipRecordId, setTipRecordId] = useState('');
  const [tipNote, setTipNote] = useState('');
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

  const refreshScan = useCallback((cat = category) => {
    setLoading(true);
    setError('');
    try {
      const res = scanStaleDataAlerts({ category: cat });
      setScanResult(res);
      setWarningDays(res.windowConfig.warningDays);
      setStaleDays(res.windowConfig.staleDays);
      setCriticalDays(res.windowConfig.criticalDays);
    } catch (err) {
      setError(err?.message || 'Unable to scan stale records.');
    } finally {
      setLoading(false);
    }
  }, [category]);

  const handleSaveWindow = (e) => {
    e.preventDefault();
    setError('');
    const res = updateVerificationWindow({
      category,
      actorId,
      role,
      warningDays,
      staleDays,
      criticalDays,
    });
    if (!res.ok) {
      setError(res.error);
      return;
    }
    refreshScan(category);
  };

  const handleCitizenTip = (e) => {
    e.preventDefault();
    setError('');
    const res = submitCitizenStalenessTip({
      actorId,
      recordId: tipRecordId,
      note: tipNote,
    });
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setTipRecordId('');
    setTipNote('');
    refreshScan(category);
  };

  return (
    <main style={{ maxWidth: 960, margin: '0 auto', padding: '1.5rem' }} aria-label="Stale-Data Alerts and Verification Windows">
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1.5rem' }}>
        <div>
          <h1>Stale-Data Alerts &amp; Verification Windows</h1>
          <p>{scanResult?.disclaimer}</p>
        </div>
        <button type="button" onClick={() => refreshScan(category)} disabled={loading}>
          {loading ? 'Scanning...' : 'Retry / Refresh Scan'}
        </button>
      </header>

      {isOffline && (
        <div role="status" aria-live="polite" style={{ padding: '0.75rem', background: '#fef3c7', border: '1px solid #f59e0b', marginBottom: '1rem' }}>
          Offline mode: scanning locally cached service catalog records.
        </div>
      )}

      {error && (
        <div role="alert" style={{ padding: '0.75rem', background: '#fee2e2', border: '1px solid #ef4444', marginBottom: '1rem', display: 'flex', justifyContent: 'space-between' }}>
          <span>{error}</span>
          <button type="button" onClick={() => refreshScan(category)}>Retry</button>
        </div>
      )}

      {loading && <p role="status" aria-live="polite">Scanning records against verification windows...</p>}

      <section aria-label="Configurable Verification Windows" style={{ marginBottom: '1.5rem' }}>
        <h2>Verification Window Configuration (Official Record)</h2>
        <form onSubmit={handleSaveWindow} style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <select
            aria-label="Window Category"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              refreshScan(e.target.value);
            }}
          >
            <option value="service_guides">Service Guides</option>
            <option value="office_contacts">Office Contact Directories</option>
            <option value="fee_and_deadline_rules">Fees &amp; Statutory Deadlines</option>
          </select>
          <label>
            Warn (days){' '}
            <input type="number" min={1} value={warningDays} onChange={(e) => setWarningDays(e.target.value)} />
          </label>
          <label>
            Stale (days){' '}
            <input type="number" min={2} value={staleDays} onChange={(e) => setStaleDays(e.target.value)} />
          </label>
          <label>
            Critical (days){' '}
            <input type="number" min={3} value={criticalDays} onChange={(e) => setCriticalDays(e.target.value)} />
          </label>
          <button type="submit">Update Verification Window</button>
        </form>
      </section>

      <section aria-label="Active Stale-Data Alerts" style={{ marginBottom: '1.5rem' }}>
        <h2>
          Stale-Data Alerts ({scanResult?.alertCount || 0} of {scanResult?.totalScanned || 0} scanned)
        </h2>
        {!scanResult?.alerts || scanResult.alerts.length === 0 ? (
          <p>All scanned records are within their configured verification window.</p>
        ) : (
          <ul>
            {scanResult.alerts.slice(0, 10).map((alert) => (
              <li key={alert.recordId}>
                <strong>{alert.name}</strong> — <code>{alert.alertLevel}</code> ({alert.verificationStatus}) — {alert.reason} [{alert.provenance}]
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Citizen Staleness Tips" style={{ borderTop: '1px solid #e2e8f0', paddingTop: '1rem' }}>
        <h2>Citizen-Reported Staleness Tips (Unverified)</h2>
        <form onSubmit={handleCitizenTip} style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
          <input
            aria-label="Service or Record ID"
            type="text"
            value={tipRecordId}
            onChange={(e) => setTipRecordId(e.target.value)}
            placeholder="Record ID"
            required
          />
          <input
            aria-label="Outdated Info Note"
            type="text"
            value={tipNote}
            onChange={(e) => setTipNote(e.target.value)}
            placeholder="What looks outdated? (no PII)"
            required
          />
          <button type="submit">Submit Staleness Tip</button>
        </form>

        {scanResult?.citizenTips?.length === 0 ? (
          <p>No citizen staleness tips submitted yet.</p>
        ) : (
          <ul>
            {scanResult.citizenTips.map((tip) => (
              <li key={tip.tipId}>
                <code>{tip.recordId}</code>: {tip.note} [{tip.provenance}]
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

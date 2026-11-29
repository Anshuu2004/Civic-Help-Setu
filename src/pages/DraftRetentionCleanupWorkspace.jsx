import { useState, useEffect, useCallback } from 'react';
import {
  listDraftRetentionPolicies,
  registerDraftForRetention,
  runDraftCleanupJob,
} from '../services/draftRetentionPolicyService.js';

export default function DraftRetentionCleanupWorkspace({
  actorId = 'maintainer-demo',
  role = 'maintainer',
}) {
  const [policies, setPolicies] = useState(() => listDraftRetentionPolicies());
  const [cleanupResult, setCleanupResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );

  // Sample draft registration form
  const [draftTitle, setDraftTitle] = useState('');
  const [policyId, setPolicyId] = useState('application_drafts');
  const [legalHold, setLegalHold] = useState(false);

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

  const refreshPolicies = useCallback(() => {
    setLoading(true);
    setError('');
    try {
      setPolicies(listDraftRetentionPolicies());
    } catch (err) {
      setError(err?.message || 'Unable to load draft retention policies.');
    } finally {
      setLoading(false);
    }
  }, []);

  const handleRegisterDraft = (e) => {
    e.preventDefault();
    setError('');
    const res = registerDraftForRetention({
      ownerId: actorId,
      policyId,
      title: draftTitle,
      legalHold,
    });
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setDraftTitle('');
  };

  const handleRunCleanup = (mode) => {
    setLoading(true);
    setError('');
    const res = runDraftCleanupJob({ actorId, role, mode });
    setLoading(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setCleanupResult(res);
  };

  return (
    <main style={{ maxWidth: 920, margin: '0 auto', padding: '1.5rem' }} aria-label="Draft Data Retention Policy and Cleanup Workspace">
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1.5rem' }}>
        <div>
          <h1>Draft Data Retention Policy &amp; Cleanup</h1>
          <p>
            Manage declarative TTL/grace-period policies for drafts, preview cleanup in dry-run mode, and protect
            active disputes with legal holds. Do not store Aadhaar, PAN, OTPs, or passwords in draft titles.
          </p>
        </div>
        <button type="button" onClick={refreshPolicies} disabled={loading}>
          {loading ? 'Refreshing...' : 'Retry / Refresh Policies'}
        </button>
      </header>

      {isOffline && (
        <div role="status" aria-live="polite" style={{ padding: '0.75rem', background: '#fef3c7', border: '1px solid #f59e0b', marginBottom: '1rem' }}>
          Offline mode: retention policy rules and local draft cleanup remain available.
        </div>
      )}

      {error && (
        <div role="alert" style={{ padding: '0.75rem', background: '#fee2e2', border: '1px solid #ef4444', marginBottom: '1rem', display: 'flex', justifyContent: 'space-between' }}>
          <span>{error}</span>
          <button type="button" onClick={refreshPolicies}>Retry</button>
        </div>
      )}

      {loading && <p role="status" aria-live="polite">Processing retention job...</p>}

      <section aria-label="Official Draft Retention Policies" style={{ marginBottom: '1.5rem' }}>
        <h2>Published Draft Retention Policies (Official Record)</h2>
        {policies.length === 0 ? (
          <p>No retention policies configured.</p>
        ) : (
          <ul>
            {policies.map((p) => (
              <li key={p.policyId}>
                <strong>{p.label}</strong> — TTL: {p.ttlDays} days (+ {p.graceDays}d grace) | Legal Hold Exempt:{' '}
                {String(p.legalHoldExempt)} | Verified: {p.lastVerifiedAt} [{p.provenance}]
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Register Draft for Retention" style={{ marginBottom: '1.5rem' }}>
        <h2>Register Citizen Draft (Citizen-Entered Fact)</h2>
        <form onSubmit={handleRegisterDraft} style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <input
            aria-label="Draft Title"
            type="text"
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            placeholder="Draft title (no PII)"
            required
          />
          <select aria-label="Retention Category" value={policyId} onChange={(e) => setPolicyId(e.target.value)}>
            {policies.map((p) => (
              <option key={p.policyId} value={p.policyId}>{p.label}</option>
            ))}
          </select>
          <label>
            <input type="checkbox" checked={legalHold} onChange={(e) => setLegalHold(e.target.checked)} /> Legal Hold
          </label>
          <button type="submit">Register Draft</button>
        </form>
      </section>

      <section aria-label="Cleanup Job Controls" style={{ borderTop: '1px solid #e2e8f0', paddingTop: '1rem' }}>
        <h2>Cleanup Job Execution</h2>
        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
          <button type="button" onClick={() => handleRunCleanup('dry-run')}>Run Dry-Run Preview</button>
          <button type="button" onClick={() => handleRunCleanup('enforce')}>Enforce Cleanup (Admin/Maintainer)</button>
        </div>

        {!cleanupResult ? (
          <p>Run a dry-run preview to see which expired drafts are eligible for cleanup.</p>
        ) : (
          <div role="status" aria-live="polite" style={{ background: '#f8fafc', padding: '0.75rem', borderRadius: 6 }}>
            <strong>Mode:</strong> {cleanupResult.mode} | <strong>Eligible:</strong> {cleanupResult.eligibleForCleanup.length} |{' '}
            <strong>Skipped (Legal Hold):</strong> {cleanupResult.skippedLegalHold.length} |{' '}
            <strong>Purged:</strong> {cleanupResult.purgedCount} | <strong>Retained:</strong> {cleanupResult.retainedCount}
          </div>
        )}
      </section>
    </main>
  );
}

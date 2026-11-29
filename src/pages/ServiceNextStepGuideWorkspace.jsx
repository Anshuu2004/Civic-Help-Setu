import { useState, useEffect, useCallback } from 'react';
import {
  listSelectableServices,
  evaluateNextSteps,
} from '../services/serviceNextStepRulesService.js';

export default function ServiceNextStepGuideWorkspace() {
  const [services] = useState(() => listSelectableServices());
  const [selectedServiceId, setSelectedServiceId] = useState(() => services[0]?.id || '');
  const [hasRequiredDocuments, setHasRequiredDocuments] = useState(false);
  const [submissionMode, setSubmissionMode] = useState('undecided');
  const [applicationStatus, setApplicationStatus] = useState('none');
  const [guide, setGuide] = useState(null);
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

  const handleEvaluate = useCallback((e) => {
    if (e) e.preventDefault();
    setLoading(true);
    setError('');
    const res = evaluateNextSteps({
      serviceId: selectedServiceId,
      context: { hasRequiredDocuments, submissionMode, applicationStatus },
    });
    setLoading(false);
    if (!res.ok) {
      setError(res.error);
      setGuide(null);
      return;
    }
    setGuide(res);
  }, [selectedServiceId, hasRequiredDocuments, submissionMode, applicationStatus]);

  return (
    <main style={{ maxWidth: 920, margin: '0 auto', padding: '1.5rem' }} aria-label="Rules-Based Next-Step Guide">
      <header style={{ marginBottom: '1.5rem' }}>
        <h1>Rules-Based Next-Step Guide</h1>
        <p>
          Select a civic service and your current preparation state to get explainable, rule-backed next steps.
          Official service facts and citizen-entered context are kept visibly distinct.
        </p>
      </header>

      {isOffline && (
        <div role="status" aria-live="polite" style={{ padding: '0.75rem', background: '#fef3c7', border: '1px solid #f59e0b', marginBottom: '1rem' }}>
          Offline mode: deterministic next-step rules run locally without network access.
        </div>
      )}

      {error && (
        <div role="alert" style={{ padding: '0.75rem', background: '#fee2e2', border: '1px solid #ef4444', marginBottom: '1rem', display: 'flex', justifyContent: 'space-between' }}>
          <span>{error}</span>
          <button type="button" onClick={() => handleEvaluate()}>Retry</button>
        </div>
      )}

      {loading && <p role="status" aria-live="polite">Evaluating next-step rules...</p>}

      <section aria-label="Service Selection and Citizen Context" style={{ marginBottom: '1.5rem' }}>
        <h2>Step 1: Select Service &amp; Current State (Citizen-Entered Context)</h2>
        <form onSubmit={handleEvaluate} style={{ display: 'grid', gap: '0.75rem', maxWidth: 520 }}>
          <label>
            Civic Service
            <select value={selectedServiceId} onChange={(e) => setSelectedServiceId(e.target.value)}>
              {services.map((s) => (
                <option key={s.id} value={s.id}>{s.name} ({s.category})</option>
              ))}
            </select>
          </label>

          <label>
            Preferred Channel
            <select value={submissionMode} onChange={(e) => setSubmissionMode(e.target.value)}>
              <option value="undecided">Undecided</option>
              <option value="online">Online Portal</option>
              <option value="offline">In-Person Counter</option>
            </select>
          </label>

          <label>
            Application Status
            <select value={applicationStatus} onChange={(e) => setApplicationStatus(e.target.value)}>
              <option value="none">Not Applied Yet</option>
              <option value="submitted">Submitted</option>
              <option value="delayed">Delayed Beyond Expected Time</option>
              <option value="rejected">Rejected / Returned</option>
            </select>
          </label>

          <label>
            <input
              type="checkbox"
              checked={hasRequiredDocuments}
              onChange={(e) => setHasRequiredDocuments(e.target.checked)}
            />{' '}
            I have already gathered the required documents
          </label>

          <button type="submit">Show Recommended Next Steps</button>
        </form>
      </section>

      <section aria-label="Recommended Next Steps">
        <h2>Recommended Next Steps</h2>
        {!guide ? (
          <p>Select a service and click &quot;Show Recommended Next Steps&quot; to view your action plan.</p>
        ) : guide.nextSteps.length === 0 ? (
          <p>No active next-step rules matched this configuration.</p>
        ) : (
          <ol style={{ paddingLeft: '1.25rem' }}>
            {guide.nextSteps.map((step) => (
              <li key={step.stepId} style={{ marginBottom: '0.75rem' }}>
                <strong>{step.title}</strong> ({step.priority}) — {step.action}
                <div style={{ fontSize: '0.875rem', color: '#475569' }}>
                  {step.reason} | Provenance: <code>{step.provenance}</code> | Status: <strong>{step.verificationStatus}</strong>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}

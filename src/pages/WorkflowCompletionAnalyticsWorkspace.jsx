import { useCallback, useEffect, useState } from 'react';
import {
  ALLOWLISTED_WORKFLOW_STEPS
} from '../services/privacySafeFeatureAnalyticsService';

export default function WorkflowCompletionAnalyticsWorkspace() {
  const [workflowKey, setWorkflowKey] = useState('all');
  const [optInAnalytics, setOptInAnalytics] = useState(true);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  const fetchSummary = useCallback(async () => {
    setLoading(true);
    setError('');

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOffline(true);
      setLoading(false);
      return;
    }

    try {
      const res = await fetch(
        `/api/workflow-completion-analytics/summary?workflowKey=${encodeURIComponent(workflowKey)}`
      );
      if (res.status === 401 || res.status === 403) {
        setError('Maintainer, analyst, or admin role required to view aggregate step metrics.');
        setSummary(null);
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setSummary(data);
      setIsOffline(false);
    } catch {
      setError('Live maintainer analytics endpoint unavailable.');
    } finally {
      setLoading(false);
    }
  }, [workflowKey]);

  useEffect(() => {
    let active = true;

    async function loadInitial() {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (active) {
          setIsOffline(true);
          setLoading(false);
        }
        return;
      }

      try {
        const res = await fetch(
          `/api/workflow-completion-analytics/summary?workflowKey=${encodeURIComponent(workflowKey)}`
        );
        if (res.status === 401 || res.status === 403) {
          if (active) {
            setError('Maintainer, analyst, or admin role required to view aggregate step metrics.');
            setSummary(null);
          }
          return;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (active) {
          setSummary(data);
          setIsOffline(false);
          setError('');
        }
      } catch {
        if (active) {
          setError('Live maintainer analytics endpoint unavailable.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadInitial();
    return () => {
      active = false;
    };
  }, [workflowKey]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onOnline = () => {
      setIsOffline(false);
      fetchSummary();
    };
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [fetchSummary]);

  return (
    <main className="mx-auto max-w-6xl px-4 py-8" aria-label="Civic Service Workflow Completion Analytics for Maintainers">
      <header className="mb-6 border-b border-slate-200 pb-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">
          Privacy-Safe Maintainer Telemetry
        </p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">
          Civic Service Workflow Completion Analytics
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Aggregate step-level completion and abandonment insights with minimum cohort thresholds and automatic
          retention cleanup. User identifiers, IP addresses, and session replay are strictly prohibited.
        </p>
      </header>

      {isOffline && (
        <div role="status" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Offline mode active: maintainer aggregate metrics require an authenticated connection.
        </div>
      )}

      {error && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span>{error}</span>
          <button type="button" onClick={fetchSummary} className="rounded border border-amber-400 bg-white px-3 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100">
            Retry
          </button>
        </div>
      )}

      <section aria-label="Analytics controls and opt-out preference" className="mb-6 flex flex-wrap items-end justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4">
        <div>
          <label htmlFor="wf-filter" className="block text-xs font-semibold text-slate-700">Workflow</label>
          <select id="wf-filter" value={workflowKey} onChange={(e) => setWorkflowKey(e.target.value)} className="mt-1 rounded-md border border-slate-300 px-3 py-2 text-sm">
            <option value="all">All Allowlisted Workflows</option>
            {Object.keys(ALLOWLISTED_WORKFLOW_STEPS).map((wf) => (
              <option key={wf} value={wf}>{wf}</option>
            ))}
          </select>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={optInAnalytics}
            onChange={(e) => setOptInAnalytics(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300"
          />
          Opt-in to aggregate step completion metrics (zero identifiers)
        </label>
      </section>

      <section aria-label="Aggregate step metrics" aria-live="polite">
        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            Loading aggregate workflow completion metrics...
          </div>
        ) : !summary || summary.steps.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            No aggregate workflow step metrics available yet.
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="mb-3 text-xs text-slate-600">
              Minimum Cohort Threshold: {summary.minCohortThreshold} &bull; Retention Window: {summary.retentionDays} days &bull; Suppressed Small Cohorts: {summary.suppressedCount}
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-600">
                    <th className="py-2 pr-4">Workflow</th>
                    <th className="py-2 pr-4">Step</th>
                    <th className="py-2 pr-4">Entered</th>
                    <th className="py-2 pr-4">Completed</th>
                    <th className="py-2 pr-4">Abandoned</th>
                    <th className="py-2">Abandonment %</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.steps.map((s) => (
                    <tr key={`${s.workflowKey}-${s.stepKey}`} className="border-b border-slate-100">
                      <td className="py-2 pr-4 font-semibold text-slate-900">{s.workflowKey}</td>
                      <td className="py-2 pr-4 text-slate-700">{s.stepKey}</td>
                      {s.suppressed ? (
                        <td colSpan={4} className="py-2 italic text-slate-500">
                          {s.reason}
                        </td>
                      ) : (
                        <>
                          <td className="py-2 pr-4">{s.entered}</td>
                          <td className="py-2 pr-4">{s.completed}</td>
                          <td className="py-2 pr-4">{s.abandoned}</td>
                          <td className="py-2 font-semibold">{s.abandonmentRatePercent}%</td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}

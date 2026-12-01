import { useCallback, useEffect, useState } from 'react';
import {
  BLO_ERO_SOURCES,
  ELECTORAL_TASKS,
  TRACKER_STATUSES,
  hasForbiddenElectoralPII,
  recommendElectoralForm,
  voterRollAssistantService
} from '../services/voterRollAssistantService';

export default function VoterRollAssistantWorkspace() {
  const [selectedTask, setSelectedTask] = useState('new_inclusion');
  const [bloSources, setBloSources] = useState(BLO_ERO_SOURCES);
  const [tracked, setTracked] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  const [refNo, setRefNo] = useState('');
  const [trackState, setTrackState] = useState('Delhi');
  const [trackStatus, setTrackStatus] = useState('submitted_on_eci');
  const [trackNotes, setTrackNotes] = useState('');
  const [trackError, setTrackError] = useState('');
  const [trackSuccess, setTrackSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const recommendation = recommendElectoralForm(selectedTask);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError('');

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOffline(true);
      const local = voterRollAssistantService.getDashboardData();
      setBloSources(local.bloSources);
      setTracked(local.trackedApplications);
      setLoading(false);
      return;
    }

    try {
      const res = await fetch('/api/voter-roll-assistant');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setBloSources(Array.isArray(data.bloSources) ? data.bloSources : BLO_ERO_SOURCES);
      setTracked(Array.isArray(data.trackedApplications) ? data.trackedApplications : []);
      setIsOffline(false);
    } catch {
      const local = voterRollAssistantService.getDashboardData();
      setBloSources(local.bloSources);
      setTracked(local.trackedApplications);
      setError('Live electoral assistant endpoint unavailable; using cached ECI form rules and local reference tracker.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function loadInitial() {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (active) {
          setIsOffline(true);
          const local = voterRollAssistantService.getDashboardData();
          setBloSources(local.bloSources);
          setTracked(local.trackedApplications);
          setLoading(false);
        }
        return;
      }

      try {
        const res = await fetch('/api/voter-roll-assistant');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (active) {
          setBloSources(Array.isArray(data.bloSources) ? data.bloSources : BLO_ERO_SOURCES);
          setTracked(Array.isArray(data.trackedApplications) ? data.trackedApplications : []);
          setIsOffline(false);
          setError('');
        }
      } catch {
        if (active) {
          const local = voterRollAssistantService.getDashboardData();
          setBloSources(local.bloSources);
          setTracked(local.trackedApplications);
          setError('Live electoral assistant endpoint unavailable; using cached ECI form rules and local reference tracker.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadInitial();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onOnline = () => {
      setIsOffline(false);
      fetchData();
    };
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [fetchData]);

  const handleTrackSubmit = async (e) => {
    e.preventDefault();
    setTrackError('');
    setTrackSuccess('');

    if (hasForbiddenElectoralPII({ refNo, trackNotes, trackState })) {
      setTrackError('Rejected: Do not enter Aadhaar, PAN, phone numbers, emails, OTPs, or biometrics.');
      return;
    }

    setSubmitting(true);
    const payload = {
      eciReferenceNo: refNo.trim(),
      formCode: recommendation.formCode,
      taskId: selectedTask,
      state: trackState.trim(),
      status: trackStatus,
      notes: trackNotes.trim()
    };

    try {
      const res = await fetch('/api/voter-roll-assistant/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || `HTTP ${res.status}`);
      }
      setTrackSuccess('ECI application reference saved to your tracker.');
      setRefNo('');
      setTrackNotes('');
      await fetchData();
    } catch {
      try {
        voterRollAssistantService.trackApplication(payload);
        setTracked(voterRollAssistantService.getDashboardData().trackedApplications);
        setTrackSuccess('Saved locally in offline/fallback mode.');
        setRefNo('');
        setTrackNotes('');
      } catch (localErr) {
        setTrackError(localErr.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-8" aria-label="Voter Roll Inclusion and Electoral Detail Correction Assistant">
      <header className="mb-6 border-b border-slate-200 pb-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">
          Electoral-Service Navigator (Guidance Only)
        </p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">
          Voter Roll Inclusion &amp; Electoral Detail Correction Assistant
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Select your electoral task to identify the official ECI form, review document checklists, find verified
          BLO/ERO lookup sources, and track your ECI reference number.
        </p>
      </header>

      <div role="note" className="mb-6 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
        <strong>Guidance vs. Official Submission:</strong> {recommendation.guidanceDisclaimer}
      </div>

      {isOffline && (
        <div role="status" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Offline mode active: ECI form guidance and local reference tracking remain available.
        </div>
      )}

      {error && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span>{error}</span>
          <button
            type="button"
            onClick={fetchData}
            className="rounded border border-amber-400 bg-white px-3 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            Retry live sync
          </button>
        </div>
      )}

      <section aria-label="Electoral task and form guidance" className="mb-8 rounded-xl border border-slate-200 bg-white p-5">
        <label htmlFor="electoral-task" className="block text-xs font-semibold text-slate-700">
          What do you need to do?
        </label>
        <select
          id="electoral-task"
          value={selectedTask}
          onChange={(e) => setSelectedTask(e.target.value)}
          className="mt-1 w-full max-w-xl rounded-md border border-slate-300 px-3 py-2 text-sm"
        >
          {ELECTORAL_TASKS.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>

        <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-slate-900">
              Recommended Official Form: {recommendation.formCode}
            </h2>
            <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-800">
              Official ECI Rule (Effective {recommendation.effectiveDate || 'Unverified'})
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-700">{recommendation.title}</p>

          <h3 className="mt-4 text-xs font-bold uppercase tracking-wide text-slate-600">Document Checklist</h3>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-xs text-slate-700">
            {recommendation.documentChecklist.map((doc) => (
              <li key={doc}>{doc}</li>
            ))}
          </ul>

          <div className="mt-4 flex flex-wrap gap-4 text-xs">
            <a
              href={recommendation.officialSubmissionUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-indigo-700 underline"
            >
              Submit Officially on Voters&rsquo; Service Portal (voters.eci.gov.in)
            </a>
            {recommendation.sourceUrl && (
              <a
                href={recommendation.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-slate-600 underline"
              >
                ECI Rule Source
              </a>
            )}
          </div>
        </div>
      </section>

      <section aria-label="BLO and ERO official contact sources" className="mb-8 rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-bold text-slate-900">Verified BLO / ERO Contact Lookup Sources</h2>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          {bloSources.map((src) => (
            <div key={src.sourceId} className="rounded-lg border border-slate-200 p-4 text-xs">
              <p className="font-bold text-slate-900">{src.authorityName}</p>
              <p className="mt-0.5 text-slate-600">
                {src.jurisdiction} &bull; Helpline: {src.helpline} &bull; Effective {src.effectiveDate}
              </p>
              <p className="mt-2 text-slate-700">{src.notes}</p>
              <a href={src.lookupUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block font-semibold text-indigo-700 underline">
                Open Official Directory
              </a>
            </div>
          ))}
        </div>
      </section>

      <section aria-label="Application reference tracker" className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-bold text-slate-900">Application Reference Tracker (Privacy-Preserving)</h2>
        <p className="mt-1 text-xs text-slate-600">
          Track your ECI reference number locally. Never enter Aadhaar numbers, phone numbers, emails, OTPs, or passwords.
        </p>

        <form onSubmit={handleTrackSubmit} className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="eci-ref" className="block text-xs font-semibold text-slate-700">ECI Reference No.</label>
            <input id="eci-ref" type="text" required minLength={6} value={refNo} onChange={(e) => setRefNo(e.target.value)} placeholder="e.g. S12026004819" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label htmlFor="eci-state" className="block text-xs font-semibold text-slate-700">State / UT</label>
            <input id="eci-state" type="text" required value={trackState} onChange={(e) => setTrackState(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label htmlFor="eci-status" className="block text-xs font-semibold text-slate-700">Current Stage</label>
            <select id="eci-status" value={trackStatus} onChange={(e) => setTrackStatus(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
              {TRACKER_STATUSES.map((st) => (
                <option key={st} value={st}>{st}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="eci-notes" className="block text-xs font-semibold text-slate-700">Notes (no PII)</label>
            <input id="eci-notes" type="text" maxLength={200} value={trackNotes} onChange={(e) => setTrackNotes(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>

          <div className="sm:col-span-2 lg:col-span-4">
            {trackError && <p role="alert" className="mb-2 text-xs font-semibold text-red-700">{trackError}</p>}
            {trackSuccess && <p role="status" className="mb-2 text-xs font-semibold text-emerald-700">{trackSuccess}</p>}
            <button type="submit" disabled={submitting} className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60">
              {submitting ? 'Saving...' : 'Save Application Reference'}
            </button>
          </div>
        </form>

        <div className="mt-6">
          <h3 className="text-sm font-bold text-slate-900">Tracked Applications</h3>
          {loading ? (
            <p className="mt-2 text-xs text-slate-600">Loading tracked references...</p>
          ) : tracked.length === 0 ? (
            <p className="mt-2 text-xs text-slate-600">No tracked application references yet.</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {tracked.map((item) => (
                <li key={item.trackerId} className="rounded-lg border border-slate-200 p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">{item.eciReferenceNo} ({item.formCode})</span>
                    <span className="rounded-full border border-purple-200 bg-purple-50 px-2.5 py-0.5 font-semibold text-purple-800">
                      Citizen Tracked &bull; {item.status}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-600">{item.state} &bull; Submitted {item.submittedDate}</p>
                  {item.notes && <p className="mt-1 text-slate-700">{item.notes}</p>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </main>
  );
}

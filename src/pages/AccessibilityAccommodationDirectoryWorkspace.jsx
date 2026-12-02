import { useCallback, useEffect, useState } from 'react';
import {
  ACCOMMODATION_STATUS,
  accommodationDirectoryStore,
  hasForbiddenAccommodationData
} from '../services/civicOfficeAccessibilityDirectoryService';

const CHANNEL_LABELS = {
  wheelchairRamp: 'Wheelchair Ramp',
  elevator: 'Elevator',
  accessibleRestroom: 'Accessible Restroom',
  brailleSignage: 'Braille Signage',
  assistiveListening: 'Assistive Listening',
  signLanguageSupport: 'Sign Language Desk',
  tactilePaving: 'Tactile Paving'
};

const STATUS_BADGE = {
  verified: { label: 'Verified', cls: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  not_available: { label: 'Not Available', cls: 'border-rose-200 bg-rose-50 text-rose-800' },
  unknown: { label: 'Unknown', cls: 'border-slate-300 bg-slate-100 text-slate-700' }
};

export default function AccessibilityAccommodationDirectoryWorkspace() {
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  const [query, setQuery] = useState('');
  const [channel, setChannel] = useState('all');
  const [includeStale, setIncludeStale] = useState(true);

  const [corrOfficeId, setCorrOfficeId] = useState('delhi-south-collectorate');
  const [corrChannel, setCorrChannel] = useState('wheelchairRamp');
  const [corrStatus, setCorrStatus] = useState(ACCOMMODATION_STATUS.VERIFIED);
  const [corrNotes, setCorrNotes] = useState('');
  const [corrError, setCorrError] = useState('');
  const [corrSuccess, setCorrSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadLocal = useCallback((filters) => {
    return accommodationDirectoryStore.listRecords(filters);
  }, []);

  const fetchRecords = useCallback(async () => {
    setLoading(true);
    setError('');
    const filters = { query, channel, includeStale };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOffline(true);
      setRecords(loadLocal(filters));
      setLoading(false);
      return;
    }

    try {
      const params = new URLSearchParams({
        query: filters.query,
        channel: filters.channel,
        includeStale: String(filters.includeStale)
      });
      const res = await fetch(`/api/accessibility-accommodation?${params.toString()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setRecords(Array.isArray(data.records) ? data.records : []);
      setIsOffline(false);
    } catch {
      setRecords(loadLocal(filters));
      setError('Live accommodation directory unavailable; displaying cached verified & unknown records.');
    } finally {
      setLoading(false);
    }
  }, [query, channel, includeStale, loadLocal]);

  useEffect(() => {
    let active = true;
    const filters = { query, channel, includeStale };

    async function loadInitial() {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (active) {
          setIsOffline(true);
          setRecords(loadLocal(filters));
          setLoading(false);
        }
        return;
      }

      try {
        const params = new URLSearchParams({
          query: filters.query,
          channel: filters.channel,
          includeStale: String(filters.includeStale)
        });
        const res = await fetch(`/api/accessibility-accommodation?${params.toString()}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (active) {
          setRecords(Array.isArray(data.records) ? data.records : []);
          setIsOffline(false);
          setError('');
        }
      } catch {
        if (active) {
          setRecords(loadLocal(filters));
          setError('Live accommodation directory unavailable; displaying cached verified & unknown records.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadInitial();
    return () => {
      active = false;
    };
  }, [query, channel, includeStale, loadLocal]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onOnline = () => {
      setIsOffline(false);
      fetchRecords();
    };
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [fetchRecords]);

  const handleSubmitCorrection = async (e) => {
    e.preventDefault();
    setCorrError('');
    setCorrSuccess('');

    if (hasForbiddenAccommodationData(corrNotes)) {
      setCorrError('Rejected: Do not enter personal disability/diagnosis details, Aadhaar, phone, email, or OTPs.');
      return;
    }

    setSubmitting(true);
    const payload = {
      officeId: corrOfficeId,
      channelKey: corrChannel,
      observedStatus: corrStatus,
      notes: corrNotes.trim()
    };

    try {
      const res = await fetch('/api/accessibility-accommodation/correction', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || `HTTP ${res.status}`);
      }
      setCorrSuccess('Correction queued for human review before publishing.');
      setCorrNotes('');
    } catch {
      try {
        accommodationDirectoryStore.submitCorrection(payload);
        setCorrSuccess('Saved locally for human review (offline/fallback mode).');
        setCorrNotes('');
      } catch (localErr) {
        setCorrError(localErr.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-8" aria-label="Civic Service Accessibility Accommodation Directory">
      <header className="mb-6 border-b border-slate-200 pb-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">
          Verified Infrastructure &amp; Accommodation Channels
        </p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">
          Civic Service Accessibility Accommodation Directory
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Inspect source-backed office accessibility features, accommodation desks, evidence review dates, and stale
          evidence flags. Verified features are clearly separated from unknown fields, and personal disability data
          is never collected.
        </p>
      </header>

      {isOffline && (
        <div role="status" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Offline mode active: displaying cached accommodation records.
        </div>
      )}

      {error && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span>{error}</span>
          <button type="button" onClick={fetchRecords} className="rounded border border-amber-400 bg-white px-3 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100">
            Retry live sync
          </button>
        </div>
      )}

      <section aria-label="Filter accommodation directory" className="mb-6 grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-3">
        <div>
          <label htmlFor="acc-search" className="block text-xs font-semibold text-slate-700">Search Office or District</label>
          <input id="acc-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="e.g. South Delhi, Saket..." className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div>
          <label htmlFor="acc-channel" className="block text-xs font-semibold text-slate-700">Verified Accommodation Filter</label>
          <select id="acc-channel" value={channel} onChange={(e) => setChannel(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
            <option value="all">All Offices</option>
            {Object.entries(CHANNEL_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>{lbl} (Verified)</option>
            ))}
          </select>
        </div>
        <div className="flex items-end pb-2">
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={includeStale} onChange={(e) => setIncludeStale(e.target.checked)} className="h-4 w-4 rounded border-slate-300" />
            Include stale evidence (&gt;180 days)
          </label>
        </div>
      </section>

      <section aria-label="Accommodation records" aria-live="polite" className="mb-8">
        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            Loading accessibility accommodation directory...
          </div>
        ) : records.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            No accommodation records match your current filters.
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {records.map((rec) => (
              <article key={rec.officeId} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">{rec.officeName}</h2>
                    <p className="text-xs text-slate-600">{rec.jurisdiction} &bull; Assisted Desk: {rec.assistedDeskPhone}</p>
                  </div>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                      rec.freshness?.isStale
                        ? 'border-amber-300 bg-amber-50 text-amber-900'
                        : 'border-blue-200 bg-blue-50 text-blue-800'
                    }`}
                  >
                    {rec.freshness?.isStale ? `Stale Evidence (${rec.reviewDate})` : `Reviewed ${rec.reviewDate}`}
                  </span>
                </div>

                <ul className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  {Object.entries(rec.accommodationChannels).map(([key, status]) => {
                    const badge = STATUS_BADGE[status] || STATUS_BADGE.unknown;
                    return (
                      <li key={key} className="flex items-center justify-between rounded border border-slate-100 bg-slate-50 px-2 py-1">
                        <span className="text-slate-700">{CHANNEL_LABELS[key] || key}</span>
                        <span className={`rounded border px-1.5 py-0.5 font-semibold ${badge.cls}`}>{badge.label}</span>
                      </li>
                    );
                  })}
                </ul>

                <p className="mt-3 text-xs text-slate-600">
                  Evidence: {rec.evidence.summary}{' '}
                  {rec.evidence.sourceUrl ? (
                    <a href={rec.evidence.sourceUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-indigo-700 underline">
                      Official Audit Source
                    </a>
                  ) : (
                    <span className="italic text-slate-500">(Source unverified)</span>
                  )}
                </p>
              </article>
            ))}
          </div>
        )}
      </section>

      <section aria-label="Submit infrastructure-only accommodation correction" className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-bold text-slate-900">Submit an Accommodation Correction (Human-Reviewed)</h2>
        <p className="mt-1 text-xs text-slate-600">
          Privacy rule: Report office infrastructure only. Never enter personal disability details, medical diagnoses, Aadhaar, phone, or email.
        </p>

        <form onSubmit={handleSubmitCorrection} className="mt-4 grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="corr-office" className="block text-xs font-semibold text-slate-700">Office</label>
            <select id="corr-office" value={corrOfficeId} onChange={(e) => setCorrOfficeId(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
              {accommodationDirectoryStore.records.map((r) => (
                <option key={r.officeId} value={r.officeId}>{r.officeName}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="corr-channel" className="block text-xs font-semibold text-slate-700">Accommodation Feature</label>
            <select id="corr-channel" value={corrChannel} onChange={(e) => setCorrChannel(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
              {Object.entries(CHANNEL_LABELS).map(([k, lbl]) => (
                <option key={k} value={k}>{lbl}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="corr-status" className="block text-xs font-semibold text-slate-700">Observed Status</label>
            <select id="corr-status" value={corrStatus} onChange={(e) => setCorrStatus(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
              <option value={ACCOMMODATION_STATUS.VERIFIED}>Verified Available</option>
              <option value={ACCOMMODATION_STATUS.NOT_AVAILABLE}>Not Available</option>
              <option value={ACCOMMODATION_STATUS.UNKNOWN}>Unknown / Unclear</option>
            </select>
          </div>
          <div className="sm:col-span-3">
            <label htmlFor="corr-notes" className="block text-xs font-semibold text-slate-700">Infrastructure Observation (no disability/PII data)</label>
            <input id="corr-notes" type="text" maxLength={200} value={corrNotes} onChange={(e) => setCorrNotes(e.target.value)} placeholder="e.g. Ground-floor tactile paving installed at east entrance." className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div className="sm:col-span-3">
            {corrError && <p role="alert" className="mb-2 text-xs font-semibold text-red-700">{corrError}</p>}
            {corrSuccess && <p role="status" className="mb-2 text-xs font-semibold text-emerald-700">{corrSuccess}</p>}
            <button type="submit" disabled={submitting} className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60">
              {submitting ? 'Submitting...' : 'Submit Correction for Review'}
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}

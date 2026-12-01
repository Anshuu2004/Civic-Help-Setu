import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CROWD_LEVEL,
  COUNTER_INTERRUPTION,
  QUEUE_SOURCE_TYPE,
  SERVICE_COUNTERS,
  civicOfficeQueueStatusBoardService,
  hasForbiddenQueuePII
} from '../services/civicOfficeQueueStatusBoardService';
import { CIVIC_OFFICES } from '../data/locationOffices';

const CONFIDENCE_STYLES = {
  high: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  medium: 'bg-amber-50 text-amber-800 border-amber-200',
  low: 'bg-orange-50 text-orange-800 border-orange-200',
  unverified: 'bg-slate-100 text-slate-700 border-slate-300'
};

const FRESHNESS_LABELS = {
  fresh: 'Fresh (<30m)',
  aging: 'Aging (30-60m)',
  expired: 'Expired (>60m)',
  unverified: 'Unverified'
};

export default function OfficeQueueObservatoryWorkspace() {
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  const [serviceCounter, setServiceCounter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [includeExpired, setIncludeExpired] = useState(false);
  const [search, setSearch] = useState('');

  const [obsOfficeId, setObsOfficeId] = useState(CIVIC_OFFICES[0]?.id || 'delhi-south-collectorate');
  const [obsCounter, setObsCounter] = useState('certificates');
  const [obsCrowd, setObsCrowd] = useState(CROWD_LEVEL.MODERATE);
  const [obsWait, setObsWait] = useState('25');
  const [obsInterruption, setObsInterruption] = useState(COUNTER_INTERRUPTION.NONE);
  const [obsNotes, setObsNotes] = useState('');
  const [obsFeedback, setObsFeedback] = useState('');
  const [obsError, setObsError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadLocalFallback = useCallback((filters) => {
    return civicOfficeQueueStatusBoardService.listObservatoryEntries({
      serviceCounter: filters.serviceCounter,
      sourceFilter: filters.sourceFilter,
      includeExpired: filters.includeExpired,
      search: filters.search
    });
  }, []);

  const fetchEntries = useCallback(async () => {
    setLoading(true);
    setError('');
    const filters = { serviceCounter, sourceFilter, includeExpired, search };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOffline(true);
      setEntries(loadLocalFallback(filters));
      setLoading(false);
      return;
    }

    try {
      const params = new URLSearchParams({
        serviceCounter,
        sourceFilter,
        includeExpired: String(includeExpired),
        search
      });
      const res = await fetch(`/api/office-queue-observatory?${params.toString()}`);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      setEntries(Array.isArray(data.entries) ? data.entries : []);
      setIsOffline(false);
    } catch {
      setEntries(loadLocalFallback(filters));
      setError('Live observatory endpoint unavailable; showing local verified & cached queue board.');
    } finally {
      setLoading(false);
    }
  }, [serviceCounter, sourceFilter, includeExpired, search, loadLocalFallback]);

  useEffect(() => {
    let active = true;
    const filters = { serviceCounter, sourceFilter, includeExpired, search };

    async function loadInitial() {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (active) {
          setIsOffline(true);
          setEntries(loadLocalFallback(filters));
          setLoading(false);
        }
        return;
      }

      try {
        const params = new URLSearchParams({
          serviceCounter: filters.serviceCounter,
          sourceFilter: filters.sourceFilter,
          includeExpired: String(filters.includeExpired),
          search: filters.search
        });
        const res = await fetch(`/api/office-queue-observatory?${params.toString()}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (active) {
          setEntries(Array.isArray(data.entries) ? data.entries : []);
          setIsOffline(false);
          setError('');
        }
      } catch {
        if (active) {
          setEntries(loadLocalFallback(filters));
          setError('Live observatory endpoint unavailable; showing local verified & cached queue board.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadInitial();
    return () => {
      active = false;
    };
  }, [serviceCounter, sourceFilter, includeExpired, search, loadLocalFallback]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onOnline = () => {
      setIsOffline(false);
      fetchEntries();
    };
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [fetchEntries]);

  const selectedOffice = useMemo(
    () => CIVIC_OFFICES.find((o) => o.id === obsOfficeId) || CIVIC_OFFICES[0],
    [obsOfficeId]
  );

  const handleObservationSubmit = async (e) => {
    e.preventDefault();
    setObsError('');
    setObsFeedback('');

    if (hasForbiddenQueuePII(obsNotes)) {
      setObsError('Rejected: Do not include Aadhaar, PAN, phone, email, OTPs, or personal token numbers.');
      return;
    }

    setSubmitting(true);
    const payload = {
      officeId: selectedOffice.id,
      officeName: selectedOffice.name,
      state: selectedOffice.state,
      district: selectedOffice.district,
      serviceCounter: obsCounter,
      crowdLevel: obsCrowd,
      estimatedWaitMinutes: Number(obsWait) || 20,
      counterInterruption: obsInterruption,
      notes: obsNotes.trim()
    };

    try {
      const res = await fetch('/api/office-queue-observatory/observe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || `HTTP ${res.status}`);
      }
      setObsFeedback('Anonymized community observation recorded. Thank you for helping fellow residents.');
      setObsNotes('');
      await fetchEntries();
    } catch {
      try {
        civicOfficeQueueStatusBoardService.postQueueStatus({
          ...payload,
          sourceType: QUEUE_SOURCE_TYPE.CROWDSOURCED_COMMUNITY,
          sourceAttribution: 'Anonymized Resident Observation (Opt-in)'
        });
        setObsFeedback('Saved locally (offline/fallback mode). Visible in current session queue board.');
        setObsNotes('');
        setEntries(loadLocalFallback({ serviceCounter, sourceFilter, includeExpired, search }));
      } catch (localErr) {
        setObsError(localErr.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-8" aria-label="Government Office Queue and Token Wait-Time Observatory">
      <header className="mb-6 border-b border-slate-200 pb-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">
          Opt-in Civic Queue Observatory
        </p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">
          Government Office Queue &amp; Token Wait-Time Observatory
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Compare verified official counter dispatches with anonymized resident observations. Stale estimates expire
          automatically after 60 minutes, with official helpline and portal fallbacks always shown.
        </p>
      </header>

      {isOffline && (
        <div
          role="status"
          className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          Offline mode active: displaying cached office directory and local queue estimates. Use official helplines to confirm live tokens.
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={fetchEntries}
            className="rounded border border-amber-400 bg-white px-3 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            Retry live sync
          </button>
        </div>
      )}

      <section aria-label="Queue filters" className="mb-6 grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label htmlFor="queue-search" className="block text-xs font-semibold text-slate-700">
            Search Office or District
          </label>
          <input
            id="queue-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="e.g. South Delhi, Saket..."
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label htmlFor="counter-filter" className="block text-xs font-semibold text-slate-700">
            Service Counter
          </label>
          <select
            id="counter-filter"
            value={serviceCounter}
            onChange={(e) => setServiceCounter(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          >
            {SERVICE_COUNTERS.map((counter) => (
              <option key={counter.id} value={counter.id}>
                {counter.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="source-filter" className="block text-xs font-semibold text-slate-700">
            Record Type
          </label>
          <select
            id="source-filter"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="all">All Sources</option>
            <option value="official">Official Records Only</option>
            <option value="community">Community Observations Only</option>
          </select>
        </div>

        <div className="flex items-end pb-2">
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={includeExpired}
              onChange={(e) => setIncludeExpired(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300"
            />
            Show expired estimates (&gt;60m)
          </label>
        </div>
      </section>

      <section aria-label="Live queue status board" aria-live="polite" className="mb-8">
        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            Loading office queue and token status...
          </div>
        ) : entries.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
            <p className="text-sm font-medium text-slate-800">
              No active queue estimates match your current filters.
            </p>
            <p className="mt-1 text-xs text-slate-600">
              Enable &ldquo;Show expired estimates&rdquo; or use an office&rsquo;s official helpline before visiting.
            </p>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {entries.map((entry) => (
              <article
                key={entry.reportId}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="text-base font-bold text-slate-900">{entry.officeName}</h2>
                      <p className="text-xs text-slate-600">
                        {entry.district}, {entry.state} &bull; Counter: {entry.serviceCounter}
                      </p>
                    </div>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                        entry.isOfficialSource
                          ? 'border-blue-200 bg-blue-50 text-blue-800'
                          : 'border-purple-200 bg-purple-50 text-purple-800'
                      }`}
                    >
                      {entry.isOfficialSource ? 'Official Record' : 'Community Observation'}
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2 text-xs">
                    <span className={`rounded border px-2 py-0.5 font-medium ${CONFIDENCE_STYLES[entry.confidence] || CONFIDENCE_STYLES.unverified}`}>
                      Confidence: {entry.confidence}
                    </span>
                    <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-700">
                      Freshness: {FRESHNESS_LABELS[entry.freshness] || entry.freshness} ({entry.ageMinutes}m ago)
                    </span>
                    <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-semibold text-slate-800">
                      Est. Wait: {entry.isExpired ? 'Expired / Unverified' : `${entry.estimatedWaitMinutes} mins (${entry.crowdLevel})`}
                    </span>
                  </div>

                  <dl className="mt-3 grid grid-cols-2 gap-2 text-xs text-slate-700">
                    <div>
                      <dt className="font-semibold text-slate-500">Token Status</dt>
                      <dd>
                        {entry.tokenDistributionStatus}
                        {entry.tokensRemaining !== null && entry.tokensRemaining !== undefined
                          ? ` (${entry.tokensRemaining} left)`
                          : ''}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-semibold text-slate-500">Counter Interruptions</dt>
                      <dd>{entry.counterInterruption === 'none' ? 'None reported' : entry.counterInterruption}</dd>
                    </div>
                    {entry.isOfficialSource && (
                      <>
                        <div>
                          <dt className="font-semibold text-slate-500">Effective / Verified</dt>
                          <dd>{entry.effectiveDate || 'Unverified'}</dd>
                        </div>
                        <div>
                          <dt className="font-semibold text-slate-500">Official Source</dt>
                          <dd>
                            {entry.sourceUrl ? (
                              <a
                                href={entry.sourceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-indigo-700 underline"
                              >
                                Verify portal
                              </a>
                            ) : (
                              'Unverified'
                            )}
                          </dd>
                        </div>
                      </>
                    )}
                  </dl>

                  {entry.notes && (
                    <p className="mt-3 rounded bg-slate-50 p-2 text-xs text-slate-700">{entry.notes}</p>
                  )}
                </div>

                {entry.manualFallback && (
                  <div className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-600">
                    <p className="font-semibold text-slate-800">Manual Fallback:</p>
                    <p>
                      Helpline: {entry.manualFallback.helpline} &bull; Hours: {entry.manualFallback.officeHours}
                    </p>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      <section aria-label="Submit opt-in anonymized queue observation" className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-bold text-slate-900">Share an Opt-In Anonymized Queue Observation</h2>
        <p className="mt-1 text-xs text-slate-600">
          Privacy notice: Never enter Aadhaar numbers, phone numbers, emails, OTPs, passwords, biometrics, or personal token numbers.
        </p>

        <form onSubmit={handleObservationSubmit} className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="obs-office" className="block text-xs font-semibold text-slate-700">
              Office
            </label>
            <select
              id="obs-office"
              value={obsOfficeId}
              onChange={(e) => setObsOfficeId(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              {CIVIC_OFFICES.slice(0, 12).map((office) => (
                <option key={office.id} value={office.id}>
                  {office.name} ({office.state})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="obs-counter" className="block text-xs font-semibold text-slate-700">
              Service Counter
            </label>
            <select
              id="obs-counter"
              value={obsCounter}
              onChange={(e) => setObsCounter(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              {SERVICE_COUNTERS.filter((c) => c.id !== 'all').map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="obs-wait" className="block text-xs font-semibold text-slate-700">
              Observed Wait Time (minutes)
            </label>
            <input
              id="obs-wait"
              type="number"
              min="0"
              max="480"
              value={obsWait}
              onChange={(e) => setObsWait(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="obs-crowd" className="block text-xs font-semibold text-slate-700">
              Crowd Level
            </label>
            <select
              id="obs-crowd"
              value={obsCrowd}
              onChange={(e) => setObsCrowd(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              {Object.values(CROWD_LEVEL).map((lvl) => (
                <option key={lvl} value={lvl}>
                  {lvl}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="obs-interruption" className="block text-xs font-semibold text-slate-700">
              Counter Interruption
            </label>
            <select
              id="obs-interruption"
              value={obsInterruption}
              onChange={(e) => setObsInterruption(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              {Object.values(COUNTER_INTERRUPTION).map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="obs-notes" className="block text-xs font-semibold text-slate-700">
              Anonymized Notes (optional, no PII)
            </label>
            <input
              id="obs-notes"
              type="text"
              maxLength={200}
              value={obsNotes}
              onChange={(e) => setObsNotes(e.target.value)}
              placeholder="e.g. Counter 2 moving steadily after lunch"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="sm:col-span-2">
            {obsError && (
              <p role="alert" className="mb-2 text-xs font-semibold text-red-700">
                {obsError}
              </p>
            )}
            {obsFeedback && (
              <p role="status" className="mb-2 text-xs font-semibold text-emerald-700">
                {obsFeedback}
              </p>
            )}
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60"
            >
              {submitting ? 'Submitting...' : 'Submit Anonymized Observation'}
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}

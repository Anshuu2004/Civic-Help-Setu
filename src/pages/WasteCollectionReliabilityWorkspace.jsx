import { useCallback, useEffect, useState } from 'react';
import {
  WASTE_STREAMS,
  hasForbiddenWastePII,
  wasteCollectionReliabilityService
} from '../services/wasteCollectionReliabilityService';

export default function WasteCollectionReliabilityWorkspace() {
  const [schedules, setSchedules] = useState([]);
  const [clusters, setClusters] = useState([]);
  const [metrics, setMetrics] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  const [wardFilter, setWardFilter] = useState('all');

  const [reportWardId, setReportWardId] = useState('BLR-W151');
  const [reportRouteCode, setReportRouteCode] = useState('KRM-R04');
  const [reportDate, setReportDate] = useState('2026-12-01');
  const [reportStream, setReportStream] = useState('wet');
  const [reportNotes, setReportNotes] = useState('');
  const [reportError, setReportError] = useState('');
  const [reportSuccess, setReportSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadLocal = useCallback((wardId) => {
    return wasteCollectionReliabilityService.listDashboardData({ wardId });
  }, []);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError('');

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOffline(true);
      const local = loadLocal(wardFilter);
      setSchedules(local.schedules);
      setClusters(local.clusters);
      setMetrics(local.metrics);
      setLoading(false);
      return;
    }

    try {
      const res = await fetch(`/api/waste-collection-reliability?wardId=${encodeURIComponent(wardFilter)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setSchedules(Array.isArray(data.schedules) ? data.schedules : []);
      setClusters(Array.isArray(data.clusters) ? data.clusters : []);
      setMetrics(Array.isArray(data.metrics) ? data.metrics : []);
      setIsOffline(false);
    } catch {
      const local = loadLocal(wardFilter);
      setSchedules(local.schedules);
      setClusters(local.clusters);
      setMetrics(local.metrics);
      setError('Live sanitation tracker API unavailable; showing cached ward schedules and clusters.');
    } finally {
      setLoading(false);
    }
  }, [wardFilter, loadLocal]);

  useEffect(() => {
    let active = true;

    async function loadInitial() {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (active) {
          setIsOffline(true);
          const local = loadLocal(wardFilter);
          setSchedules(local.schedules);
          setClusters(local.clusters);
          setMetrics(local.metrics);
          setLoading(false);
        }
        return;
      }

      try {
        const res = await fetch(`/api/waste-collection-reliability?wardId=${encodeURIComponent(wardFilter)}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (active) {
          setSchedules(Array.isArray(data.schedules) ? data.schedules : []);
          setClusters(Array.isArray(data.clusters) ? data.clusters : []);
          setMetrics(Array.isArray(data.metrics) ? data.metrics : []);
          setIsOffline(false);
          setError('');
        }
      } catch {
        if (active) {
          const local = loadLocal(wardFilter);
          setSchedules(local.schedules);
          setClusters(local.clusters);
          setMetrics(local.metrics);
          setError('Live sanitation tracker API unavailable; showing cached ward schedules and clusters.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadInitial();
    return () => {
      active = false;
    };
  }, [wardFilter, loadLocal]);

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

  const handleReportSubmit = async (e) => {
    e.preventDefault();
    setReportError('');
    setReportSuccess('');

    if (hasForbiddenWastePII(reportNotes)) {
      setReportError('Rejected: Do not enter Aadhaar, PAN, phone numbers, emails, OTPs, or biometrics.');
      return;
    }

    setSubmitting(true);
    const payload = {
      wardId: reportWardId,
      routeCode: reportRouteCode.trim(),
      missedDate: reportDate,
      wasteStream: reportStream,
      notes: reportNotes.trim()
    };

    try {
      const res = await fetch('/api/waste-collection-reliability/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || `HTTP ${res.status}`);
      }
      const data = await res.json();
      setReportSuccess(
        data.clustered
          ? 'Added to existing route/date missed-pickup cluster to avoid duplicate tickets.'
          : 'New missed-pickup cluster logged for sanitation authority response.'
      );
      setReportNotes('');
      await fetchData();
    } catch {
      try {
        const localRes = wasteCollectionReliabilityService.reportMissedPickup(payload);
        setReportSuccess(
          localRes.clustered
            ? 'Saved locally: grouped into existing missed-pickup cluster.'
            : 'Saved locally: new missed-pickup cluster logged.'
        );
        setReportNotes('');
        const local = loadLocal(wardFilter);
        setClusters(local.clusters);
        setMetrics(local.metrics);
      } catch (localErr) {
        setReportError(localErr.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-8" aria-label="Household Waste Collection Missed-Pickup Reliability Tracker">
      <header className="mb-6 border-b border-slate-200 pb-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">
          Door-to-Door Sanitation Schedule &amp; Reliability
        </p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">
          Household Waste Collection Missed-Pickup Reliability Tracker
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Track verified ward collection schedule versions, clustered resident missed-pickup observations, and
          sanitation authority resolution history — kept distinct from general open-dumping/litter reporting.
        </p>
      </header>

      {isOffline && (
        <div role="status" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Offline mode active: displaying cached ward schedules and local missed-pickup clusters.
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

      <section aria-label="Ward filter" className="mb-6 rounded-xl border border-slate-200 bg-white p-4">
        <label htmlFor="ward-filter" className="block text-xs font-semibold text-slate-700">
          Filter by Ward
        </label>
        <select
          id="ward-filter"
          value={wardFilter}
          onChange={(e) => setWardFilter(e.target.value)}
          className="mt-1 w-full max-w-sm rounded-md border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="all">All Monitored Wards</option>
          <option value="BLR-W151">Koramangala Ward 151 (BLR-W151)</option>
          <option value="DEL-S12">Saket Ward S-12 (DEL-S12)</option>
          <option value="MUM-GN05">Dadar East Ward G/N-05 (MUM-GN05)</option>
        </select>
      </section>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          Loading ward collection schedules and reliability metrics...
        </div>
      ) : (
        <>
          <section aria-label="Aggregate ward reliability metrics" className="mb-8">
            <h2 className="mb-3 text-lg font-bold text-slate-900">Aggregate Route Reliability Metrics</h2>
            {metrics.length === 0 ? (
              <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
                No reliability metrics available for the selected ward.
              </p>
            ) : (
              <div className="grid gap-4 md:grid-cols-3">
                {metrics.map((m) => (
                  <div key={`${m.wardId}-${m.routeCode}`} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                    <p className="text-sm font-bold text-slate-900">{m.wardName}</p>
                    <p className="text-xs text-slate-600">Route {m.routeCode} &bull; Schedule v{m.scheduleVersion}</p>
                    <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded bg-slate-50 p-2">
                        <span className="block text-slate-500">On-Time Reliability</span>
                        <span className="text-base font-bold text-slate-900">{m.onTimeReliabilityPercent}%</span>
                      </div>
                      <div className="rounded bg-slate-50 p-2">
                        <span className="block text-slate-500">Resolution Rate</span>
                        <span className="text-base font-bold text-slate-900">{m.resolutionRatePercent}%</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section aria-label="Official collection schedules" className="mb-8">
            <h2 className="mb-3 text-lg font-bold text-slate-900">Verified Collection Schedule Versions</h2>
            <div className="grid gap-4 md:grid-cols-2">
              {schedules.map((s) => (
                <article key={s.scheduleId} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-base font-bold text-slate-900">{s.wardName}</h3>
                      <p className="text-xs text-slate-600">Route {s.routeCode} &bull; {s.jurisdiction}</p>
                    </div>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                        s.isVerifiedSchedule
                          ? 'border-blue-200 bg-blue-50 text-blue-800'
                          : 'border-slate-300 bg-slate-100 text-slate-700'
                      }`}
                    >
                      {s.isVerifiedSchedule ? `Verified Schedule v${s.version}` : 'Unverified Schedule'}
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-slate-700">
                    Window: {s.timeWindow} &bull; Days: {s.collectionDays.join(', ')}
                  </p>
                  <p className="mt-1 text-xs text-slate-600">
                    Streams: {s.wasteStreams.join(', ')} &bull; Effective: {s.effectiveDate || 'Unverified'}
                  </p>
                  {s.sourceUrl && (
                    <a href={s.sourceUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-xs text-indigo-700 underline">
                      Official municipal schedule source
                    </a>
                  )}
                </article>
              ))}
            </div>
          </section>

          <section aria-label="Clustered missed-pickup observations and authority responses" className="mb-8">
            <h2 className="mb-3 text-lg font-bold text-slate-900">Missed-Pickup Clusters &amp; Authority Response History</h2>
            {clusters.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600">
                No missed-pickup clusters reported for this ward.
              </div>
            ) : (
              <div className="space-y-4">
                {clusters.map((c) => (
                  <article key={c.clusterId} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="text-base font-bold text-slate-900">
                          {c.wardName} &bull; Route {c.routeCode} ({c.missedDate})
                        </h3>
                        <p className="text-xs text-slate-600">
                          Stream: {c.wasteStream} &bull; Clustered Observations: {c.observationCount}
                        </p>
                      </div>
                      <span className="rounded-full border border-purple-200 bg-purple-50 px-2.5 py-0.5 text-xs font-semibold text-purple-800">
                        Community Cluster &bull; {c.resolutionStatus}
                      </span>
                    </div>
                    <p className="mt-2 text-xs text-slate-700">{c.latestNotes}</p>
                    {c.authorityResponseHistory.length > 0 && (
                      <div className="mt-3 border-t border-slate-100 pt-2">
                        <p className="text-xs font-semibold text-slate-800">Authority Response History:</p>
                        <ul className="mt-1 space-y-1 text-xs text-slate-600">
                          {c.authorityResponseHistory.map((h) => (
                            <li key={h.responseId}>
                              [{h.status}] {h.note} ({h.actorRole})
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      <section aria-label="Report a missed household pickup" className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-bold text-slate-900">Report a Missed Household Waste Pickup</h2>
        <p className="mt-1 text-xs text-slate-600">
          Duplicate reports on the same ward, route, date, and waste stream are automatically clustered. Never enter
          Aadhaar, phone numbers, emails, OTPs, or exact house numbers.
        </p>

        <form onSubmit={handleReportSubmit} className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="pickup-ward" className="block text-xs font-semibold text-slate-700">
              Ward
            </label>
            <select
              id="pickup-ward"
              value={reportWardId}
              onChange={(e) => setReportWardId(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="BLR-W151">Koramangala Ward 151 (BLR-W151)</option>
              <option value="DEL-S12">Saket Ward S-12 (DEL-S12)</option>
              <option value="MUM-GN05">Dadar East Ward G/N-05 (MUM-GN05)</option>
            </select>
          </div>

          <div>
            <label htmlFor="pickup-route" className="block text-xs font-semibold text-slate-700">
              Route Code
            </label>
            <input
              id="pickup-route"
              type="text"
              required
              value={reportRouteCode}
              onChange={(e) => setReportRouteCode(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="pickup-date" className="block text-xs font-semibold text-slate-700">
              Missed Collection Date
            </label>
            <input
              id="pickup-date"
              type="date"
              required
              value={reportDate}
              onChange={(e) => setReportDate(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="pickup-stream" className="block text-xs font-semibold text-slate-700">
              Waste Stream
            </label>
            <select
              id="pickup-stream"
              value={reportStream}
              onChange={(e) => setReportStream(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              {WASTE_STREAMS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="pickup-notes" className="block text-xs font-semibold text-slate-700">
              Lane / Street-Level Observation (no PII)
            </label>
            <input
              id="pickup-notes"
              type="text"
              maxLength={200}
              value={reportNotes}
              onChange={(e) => setReportNotes(e.target.value)}
              placeholder="e.g. Morning tipper skipped 4th Cross lane."
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="sm:col-span-2">
            {reportError && (
              <p role="alert" className="mb-2 text-xs font-semibold text-red-700">
                {reportError}
              </p>
            )}
            {reportSuccess && (
              <p role="status" className="mb-2 text-xs font-semibold text-emerald-700">
                {reportSuccess}
              </p>
            )}
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60"
            >
              {submitting ? 'Submitting...' : 'Submit Missed-Pickup Report'}
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}

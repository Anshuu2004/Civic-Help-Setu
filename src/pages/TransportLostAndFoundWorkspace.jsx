import { useCallback, useEffect, useState } from 'react';
import {
  LOST_ITEM_CATEGORIES,
  OFFICIAL_OPERATOR_DESKS,
  TRANSIT_MODES,
  hasForbiddenLostFoundPII,
  transportLostAndFoundService
} from '../services/transportLostAndFoundService';

export default function TransportLostAndFoundWorkspace() {
  const [reports, setReports] = useState([]);
  const [desks, setDesks] = useState(OFFICIAL_OPERATOR_DESKS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  const [category, setCategory] = useState('all');
  const [transitMode, setTransitMode] = useState('all');
  const [reportType, setReportType] = useState('all');
  const [routeQuery, setRouteQuery] = useState('');

  const [formType, setFormType] = useState('lost');
  const [formCategory, setFormCategory] = useState('baggage_backpack');
  const [formMode, setFormMode] = useState(TRANSIT_MODES.METRO);
  const [formJurisdiction, setFormJurisdiction] = useState('Delhi NCR');
  const [formRoute, setFormRoute] = useState('');
  const [formCorridor, setFormCorridor] = useState('');
  const [formTime, setFormTime] = useState('');
  const [formSummary, setFormSummary] = useState('');
  const [formError, setFormError] = useState('');
  const [formSuccess, setFormSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadLocal = useCallback((filters) => {
    return transportLostAndFoundService.listPublicReports(filters);
  }, []);

  const fetchReports = useCallback(async () => {
    setLoading(true);
    setError('');
    const filters = { category, transitMode, reportType, routeQuery };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOffline(true);
      setReports(loadLocal(filters));
      setDesks(transportLostAndFoundService.getOfficialDesks());
      setLoading(false);
      return;
    }

    try {
      const params = new URLSearchParams(filters);
      const res = await fetch(`/api/transport-lost-and-found?${params.toString()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setReports(Array.isArray(data.reports) ? data.reports : []);
      if (Array.isArray(data.officialDesks)) setDesks(data.officialDesks);
      setIsOffline(false);
    } catch {
      setReports(loadLocal(filters));
      setError('Live coordination API unavailable; displaying local redacted board & official operator desks.');
    } finally {
      setLoading(false);
    }
  }, [category, transitMode, reportType, routeQuery, loadLocal]);

  useEffect(() => {
    let active = true;
    const filters = { category, transitMode, reportType, routeQuery };

    async function loadInitial() {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (active) {
          setIsOffline(true);
          setReports(loadLocal(filters));
          setLoading(false);
        }
        return;
      }

      try {
        const params = new URLSearchParams(filters);
        const res = await fetch(`/api/transport-lost-and-found?${params.toString()}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (active) {
          setReports(Array.isArray(data.reports) ? data.reports : []);
          if (Array.isArray(data.officialDesks)) setDesks(data.officialDesks);
          setIsOffline(false);
          setError('');
        }
      } catch {
        if (active) {
          setReports(loadLocal(filters));
          setError('Live coordination API unavailable; displaying local redacted board & official operator desks.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadInitial();
    return () => {
      active = false;
    };
  }, [category, transitMode, reportType, routeQuery, loadLocal]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onOnline = () => {
      setIsOffline(false);
      fetchReports();
    };
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [fetchReports]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    setFormSuccess('');

    const payload = {
      reportType: formType,
      category: formCategory,
      transitMode: formMode,
      jurisdiction: formJurisdiction,
      routeLabel: formRoute.trim(),
      stopCorridor: formCorridor.trim(),
      approximateTime: formTime.trim() || 'Unverified',
      itemSummary: formSummary.trim()
    };

    if (hasForbiddenLostFoundPII(payload)) {
      setFormError('Rejected: Do not enter Aadhaar, PAN, OTPs, passwords, or biometric details.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/transport-lost-and-found/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || `HTTP ${res.status}`);
      }
      setFormSuccess('Report logged with contact & exact-location redaction applied.');
      setFormRoute('');
      setFormCorridor('');
      setFormTime('');
      setFormSummary('');
      await fetchReports();
    } catch {
      try {
        transportLostAndFoundService.submitReport(payload);
        setFormSuccess('Saved locally in offline/fallback mode with contact & location redaction.');
        setFormRoute('');
        setFormCorridor('');
        setFormTime('');
        setFormSummary('');
        setReports(loadLocal({ category, transitMode, reportType, routeQuery }));
      } catch (localErr) {
        setFormError(localErr.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-8" aria-label="Public Transport Lost-and-Found Claim Coordination Portal">
      <header className="mb-6 border-b border-slate-200 pb-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">
          Privacy-Preserving Transit Recovery
        </p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">
          Public Transport Lost-and-Found Claim Coordination Portal
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Coordinate lost and found items across metro, bus, and suburban rail desks using category, time window,
          route, and stop-corridor attributes. Personal contacts and exact seat/GPS locations are redacted publicly;
          matching and proof-of-ownership decisions are controlled by verified operators.
        </p>
      </header>

      {isOffline && (
        <div role="status" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Offline mode active: showing cached redacted reports and official operator handoff desks.
        </div>
      )}

      {error && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span>{error}</span>
          <button
            type="button"
            onClick={fetchReports}
            className="rounded border border-amber-400 bg-white px-3 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            Retry live sync
          </button>
        </div>
      )}

      <section aria-label="Filter lost and found reports" className="mb-6 grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label htmlFor="lf-search" className="block text-xs font-semibold text-slate-700">
            Route or Corridor Search
          </label>
          <input
            id="lf-search"
            type="search"
            value={routeQuery}
            onChange={(e) => setRouteQuery(e.target.value)}
            placeholder="e.g. Yellow Line, 500D..."
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label htmlFor="lf-category" className="block text-xs font-semibold text-slate-700">
            Item Category
          </label>
          <select
            id="lf-category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          >
            {LOST_ITEM_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="lf-mode" className="block text-xs font-semibold text-slate-700">
            Transit Mode
          </label>
          <select
            id="lf-mode"
            value={transitMode}
            onChange={(e) => setTransitMode(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="all">All Modes</option>
            {Object.values(TRANSIT_MODES).filter((m) => m !== TRANSIT_MODES.WALKING).map((mode) => (
              <option key={mode} value={mode}>
                {mode}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="lf-type" className="block text-xs font-semibold text-slate-700">
            Report Type
          </label>
          <select
            id="lf-type"
            value={reportType}
            onChange={(e) => setReportType(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="all">Lost &amp; Found</option>
            <option value="found">Found Items (Depot / Citizen)</option>
            <option value="lost">Lost Item Reports</option>
          </select>
        </div>
      </section>

      <section aria-label="Public redacted reports" aria-live="polite" className="mb-8">
        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            Loading redacted lost-and-found coordination board...
          </div>
        ) : reports.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
            <p className="text-sm font-medium text-slate-800">No reports match your current filters.</p>
            <p className="mt-1 text-xs text-slate-600">
              Check the official operator handoff desks below or submit a privacy-safe lost report.
            </p>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {reports.map((rep) => (
              <article key={rep.reportId} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <span className="text-xs font-bold uppercase tracking-wide text-slate-500">
                      {rep.reportType} &bull; {rep.transitMode}
                    </span>
                    <h2 className="text-base font-bold text-slate-900">{rep.routeLabel}</h2>
                  </div>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                      rep.isOfficialRecord
                        ? 'border-blue-200 bg-blue-50 text-blue-800'
                        : 'border-purple-200 bg-purple-50 text-purple-800'
                    }`}
                  >
                    {rep.recordLabel}
                  </span>
                </div>

                <dl className="mt-3 grid grid-cols-2 gap-2 text-xs text-slate-700">
                  <div>
                    <dt className="font-semibold text-slate-500">Stop Corridor</dt>
                    <dd>{rep.stopCorridor}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-slate-500">Approx. Time</dt>
                    <dd>{rep.approximateTime}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-slate-500">Jurisdiction</dt>
                    <dd>{rep.jurisdiction}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-slate-500">Claim Status</dt>
                    <dd className="font-semibold text-slate-900">{rep.status}</dd>
                  </div>
                </dl>

                <p className="mt-3 rounded bg-slate-50 p-2 text-xs text-slate-700">{rep.itemSummary}</p>

                {rep.isOfficialRecord && rep.sourceUrl && (
                  <p className="mt-3 text-xs text-slate-600">
                    Effective: {rep.effectiveDate} &bull;{' '}
                    <a href={rep.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-indigo-700 underline">
                      Official operator handoff
                    </a>
                  </p>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      <section aria-label="Official operator handoff desks" className="mb-8 rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-bold text-slate-900">Official Operator &amp; Depot Handoff Desks</h2>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          {desks.map((desk) => (
            <div key={desk.deskId} className="rounded-lg border border-slate-200 p-4 text-xs">
              <p className="font-bold text-slate-900">{desk.operatorName}</p>
              <p className="mt-0.5 text-slate-600">
                {desk.jurisdiction} &bull; Effective {desk.effectiveDate}
              </p>
              <p className="mt-2 text-slate-700">{desk.handoffInstructions}</p>
              <a
                href={desk.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-block font-semibold text-indigo-700 underline"
              >
                Visit Official Desk Portal
              </a>
            </div>
          ))}
        </div>
      </section>

      <section aria-label="Submit privacy-preserving lost or found report" className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-bold text-slate-900">Report a Lost or Found Item (Privacy-Preserving)</h2>
        <p className="mt-1 text-xs text-slate-600">
          Do not include phone numbers, emails, Aadhaar, PAN, OTPs, or exact seat/home addresses. Public listings
          automatically redact contact details and exact location markers.
        </p>

        <form onSubmit={handleSubmit} className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="form-type" className="block text-xs font-semibold text-slate-700">
              Report Type
            </label>
            <select
              id="form-type"
              value={formType}
              onChange={(e) => setFormType(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="lost">Lost Item</option>
              <option value="found">Found Item</option>
            </select>
          </div>

          <div>
            <label htmlFor="form-category" className="block text-xs font-semibold text-slate-700">
              Category
            </label>
            <select
              id="form-category"
              value={formCategory}
              onChange={(e) => setFormCategory(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              {LOST_ITEM_CATEGORIES.filter((c) => c.id !== 'all').map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="form-mode" className="block text-xs font-semibold text-slate-700">
              Transit Mode
            </label>
            <select
              id="form-mode"
              value={formMode}
              onChange={(e) => setFormMode(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              {Object.values(TRANSIT_MODES).filter((m) => m !== TRANSIT_MODES.WALKING).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="form-jurisdiction" className="block text-xs font-semibold text-slate-700">
              City / Jurisdiction
            </label>
            <input
              id="form-jurisdiction"
              type="text"
              required
              value={formJurisdiction}
              onChange={(e) => setFormJurisdiction(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="form-route" className="block text-xs font-semibold text-slate-700">
              Route / Line Name
            </label>
            <input
              id="form-route"
              type="text"
              required
              value={formRoute}
              onChange={(e) => setFormRoute(e.target.value)}
              placeholder="e.g. Yellow Line / Bus 500D"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="form-corridor" className="block text-xs font-semibold text-slate-700">
              Stop Corridor (No exact seat/address)
            </label>
            <input
              id="form-corridor"
              type="text"
              required
              value={formCorridor}
              onChange={(e) => setFormCorridor(e.target.value)}
              placeholder="e.g. Rajiv Chowk - AIIMS Corridor"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="form-time" className="block text-xs font-semibold text-slate-700">
              Approximate Date &amp; Time Window
            </label>
            <input
              id="form-time"
              type="text"
              value={formTime}
              onChange={(e) => setFormTime(e.target.value)}
              placeholder="e.g. 2026-12-01 09:00-09:30 AM"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="form-summary" className="block text-xs font-semibold text-slate-700">
              Non-identifying Item Description
            </label>
            <input
              id="form-summary"
              type="text"
              required
              maxLength={240}
              value={formSummary}
              onChange={(e) => setFormSummary(e.target.value)}
              placeholder="e.g. Blue canvas backpack with silver zipper"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="sm:col-span-2">
            {formError && (
              <p role="alert" className="mb-2 text-xs font-semibold text-red-700">
                {formError}
              </p>
            )}
            {formSuccess && (
              <p role="status" className="mb-2 text-xs font-semibold text-emerald-700">
                {formSuccess}
              </p>
            )}
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60"
            >
              {submitting ? 'Submitting...' : 'Submit Redacted Report'}
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}

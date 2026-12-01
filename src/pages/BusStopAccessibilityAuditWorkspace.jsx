import { useCallback, useEffect, useState } from 'react';
import {
  ACCESSIBILITY_FEATURES,
  AMENITY_FEATURES,
  BUS_STOP_AUDIT_DIRECTORY,
  VERIFICATION_STATUSES,
  busStopAccessibilityAuditStore,
  hasForbiddenStopAuditPII
} from '../services/transitAccessibilityService';

const PROVENANCE_BADGE = {
  official_gtfs_audit: {
    label: 'Official Agency Audit',
    cls: 'border-blue-200 bg-blue-50 text-blue-800'
  },
  community_moderated: {
    label: 'Moderated Community Audit',
    cls: 'border-purple-200 bg-purple-50 text-purple-800'
  },
  unverified: {
    label: 'Unverified / Pending Audit',
    cls: 'border-slate-300 bg-slate-100 text-slate-700'
  }
};

export default function BusStopAccessibilityAuditWorkspace() {
  const [stops, setStops] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  const [query, setQuery] = useState('');
  const [wheelchairOnly, setWheelchairOnly] = useState(false);
  const [strollerOnly, setStrollerOnly] = useState(false);
  const [verificationFilter, setVerificationFilter] = useState('all');

  const [reportStopId, setReportStopId] = useState(BUS_STOP_AUDIT_DIRECTORY[0].stopId);
  const [featureCode, setFeatureCode] = useState('WHEELCHAIR_RAMP');
  const [discrepancy, setDiscrepancy] = useState('');
  const [exifStripped, setExifStripped] = useState(true);
  const [facesRedacted, setFacesRedacted] = useState(true);
  const [reportError, setReportError] = useState('');
  const [reportSuccess, setReportSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadLocal = useCallback((filters) => {
    return busStopAccessibilityAuditStore.listStops(filters);
  }, []);

  const fetchStops = useCallback(async () => {
    setLoading(true);
    setError('');
    const filters = {
      query,
      wheelchairAccessibleOnly: wheelchairOnly,
      strollerFriendlyOnly: strollerOnly,
      verificationStatus: verificationFilter
    };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOffline(true);
      setStops(loadLocal(filters));
      setLoading(false);
      return;
    }

    try {
      const params = new URLSearchParams({
        query: filters.query,
        wheelchairAccessibleOnly: String(filters.wheelchairAccessibleOnly),
        strollerFriendlyOnly: String(filters.strollerFriendlyOnly),
        verificationStatus: filters.verificationStatus
      });
      const res = await fetch(`/api/bus-stop-accessibility-audit?${params.toString()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setStops(Array.isArray(data.stops) ? data.stops : []);
      setIsOffline(false);
    } catch {
      setStops(loadLocal(filters));
      setError('Live audit API unavailable; displaying cached verified stop directory.');
    } finally {
      setLoading(false);
    }
  }, [query, wheelchairOnly, strollerOnly, verificationFilter, loadLocal]);

  useEffect(() => {
    let active = true;
    const filters = {
      query,
      wheelchairAccessibleOnly: wheelchairOnly,
      strollerFriendlyOnly: strollerOnly,
      verificationStatus: verificationFilter
    };

    async function loadInitial() {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (active) {
          setIsOffline(true);
          setStops(loadLocal(filters));
          setLoading(false);
        }
        return;
      }

      try {
        const params = new URLSearchParams({
          query: filters.query,
          wheelchairAccessibleOnly: String(filters.wheelchairAccessibleOnly),
          strollerFriendlyOnly: String(filters.strollerFriendlyOnly),
          verificationStatus: filters.verificationStatus
        });
        const res = await fetch(`/api/bus-stop-accessibility-audit?${params.toString()}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (active) {
          setStops(Array.isArray(data.stops) ? data.stops : []);
          setIsOffline(false);
          setError('');
        }
      } catch {
        if (active) {
          setStops(loadLocal(filters));
          setError('Live audit API unavailable; displaying cached verified stop directory.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadInitial();
    return () => {
      active = false;
    };
  }, [query, wheelchairOnly, strollerOnly, verificationFilter, loadLocal]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onOnline = () => {
      setIsOffline(false);
      fetchStops();
    };
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [fetchStops]);

  const handleReportSubmit = async (e) => {
    e.preventDefault();
    setReportError('');
    setReportSuccess('');

    if (hasForbiddenStopAuditPII(discrepancy)) {
      setReportError('Rejected: Do not include Aadhaar, PAN, phone numbers, emails, OTPs, or biometrics.');
      return;
    }

    if (!exifStripped || !facesRedacted) {
      setReportError('Photo privacy controls require EXIF stripping and face/plate redaction confirmation.');
      return;
    }

    setSubmitting(true);
    const payload = {
      stopId: reportStopId,
      featureCode,
      observedDiscrepancy: discrepancy.trim(),
      photoMeta: {
        exifStripped,
        facesAndPlatesRedacted: facesRedacted,
        caption: 'Stop infrastructure condition'
      }
    };

    try {
      const res = await fetch('/api/bus-stop-accessibility-audit/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || `HTTP ${res.status}`);
      }
      setReportSuccess('Correction queued for operator moderation. Thank you for improving stop accessibility data.');
      setDiscrepancy('');
    } catch {
      const localRes = busStopAccessibilityAuditStore.submitModeratedAuditReport(payload);
      if (localRes.success) {
        setReportSuccess('Saved locally in offline/fallback mode for operator review.');
        setDiscrepancy('');
      } else {
        setReportError(localRes.message || localRes.error);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-8" aria-label="Public Bus Stop Accessibility and Amenity Audit">
      <header className="mb-6 border-b border-slate-200 pb-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">
          Non-Map Accessible Stop Directory
        </p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">
          Public Bus Stop Accessibility &amp; Amenity Audit
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Search verified bus stops in a screen-reader-friendly list view with amenity provenance, last-verified dates,
          and explicit wheelchair/stroller boarding caveats.
        </p>
      </header>

      {isOffline && (
        <div role="status" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Offline mode active: showing cached bus stop accessibility directory.
        </div>
      )}

      {error && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span>{error}</span>
          <button
            type="button"
            onClick={fetchStops}
            className="rounded border border-amber-400 bg-white px-3 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            Retry live sync
          </button>
        </div>
      )}

      <section aria-label="Bus stop search and accessibility filters" className="mb-6 rounded-xl border border-slate-200 bg-white p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="stop-search" className="block text-xs font-semibold text-slate-700">
              Search Stop, ID, or Corridor
            </label>
            <input
              id="stop-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. Koramangala, AIIMS, BMTC_1042"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="verification-filter" className="block text-xs font-semibold text-slate-700">
              Provenance / Verification
            </label>
            <select
              id="verification-filter"
              value={verificationFilter}
              onChange={(e) => setVerificationFilter(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="all">All Verification States</option>
              <option value={VERIFICATION_STATUSES.VERIFIED_OFFICIAL}>Official Agency Verified</option>
              <option value={VERIFICATION_STATUSES.COMMUNITY_AUDITED}>Moderated Community Audited</option>
              <option value={VERIFICATION_STATUSES.PENDING_INSPECTION}>Unverified / Pending Inspection</option>
            </select>
          </div>

          <div className="flex items-end pb-2">
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={wheelchairOnly}
                onChange={(e) => setWheelchairOnly(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Wheelchair ramp / level curb
            </label>
          </div>

          <div className="flex items-end pb-2">
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={strollerOnly}
                onChange={(e) => setStrollerOnly(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Stroller-accessible boarding
            </label>
          </div>
        </div>

        {(wheelchairOnly || strollerOnly) && (
          <p className="mt-3 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            Accessibility caveat: Stop-level ramps and level curbs do not guarantee every scheduled bus is low-floor.
            Always check per-stop caveats and last-verified dates below.
          </p>
        )}
      </section>

      <section aria-label="Bus stop accessibility directory list" aria-live="polite" className="mb-8">
        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            Loading bus stop accessibility directory...
          </div>
        ) : stops.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
            <p className="text-sm font-medium text-slate-800">No bus stops match your selected filters.</p>
            <p className="mt-1 text-xs text-slate-600">Try clearing the search query or relaxing accessibility filters.</p>
          </div>
        ) : (
          <ul className="space-y-4">
            {stops.map((stop) => {
              const badge = PROVENANCE_BADGE[stop.amenityProvenance] || PROVENANCE_BADGE.unverified;
              return (
                <li key={stop.stopId} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="text-base font-bold text-slate-900">
                        {stop.stopName} <span className="text-xs font-normal text-slate-500">({stop.stopId})</span>
                      </h2>
                      <p className="text-xs text-slate-600">
                        {stop.operatorName} &bull; {stop.jurisdiction} &bull; {stop.corridor}
                      </p>
                    </div>
                    <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${badge.cls}`}>
                      {badge.label}
                    </span>
                  </div>

                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div>
                      <p className="text-xs font-semibold text-slate-700">Accessibility Features</p>
                      <ul className="mt-1 flex flex-wrap gap-1.5 text-xs">
                        {(stop.accessibilityFeatures || []).map((code) => (
                          <li key={code} className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-800">
                            {ACCESSIBILITY_FEATURES[code]?.label || code}
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div>
                      <p className="text-xs font-semibold text-slate-700">Amenities</p>
                      <ul className="mt-1 flex flex-wrap gap-1.5 text-xs">
                        {(stop.amenities || []).map((code) => (
                          <li key={code} className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-700">
                            {AMENITY_FEATURES[code]?.label || code}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  <div className="mt-3 rounded border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
                    <p><strong>Wheelchair Caveat:</strong> {stop.wheelchairCaveat}</p>
                    <p className="mt-1"><strong>Stroller Caveat:</strong> {stop.strollerCaveat}</p>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                    <span>
                      Last Verified: {stop.lastInspectedAt ? stop.lastInspectedAt.split('T')[0] : 'Unverified'} &bull;
                      Effective: {stop.effectiveDate || 'Unverified'}
                    </span>
                    {stop.sourceUrl ? (
                      <a href={stop.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-indigo-700 underline">
                        Official transit source
                      </a>
                    ) : (
                      <span className="italic text-slate-500">Official source unverified</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-label="Submit moderated stop accessibility audit" className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-bold text-slate-900">Report a Stop Amenity or Accessibility Discrepancy</h2>
        <p className="mt-1 text-xs text-slate-600">
          Reports are queued for operator moderation. Photo privacy controls enforce EXIF metadata removal and
          redaction of bystander faces and vehicle license plates.
        </p>

        <form onSubmit={handleReportSubmit} className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="audit-stop" className="block text-xs font-semibold text-slate-700">
              Bus Stop
            </label>
            <select
              id="audit-stop"
              value={reportStopId}
              onChange={(e) => setReportStopId(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              {BUS_STOP_AUDIT_DIRECTORY.map((s) => (
                <option key={s.stopId} value={s.stopId}>
                  {s.stopName} ({s.stopId})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="audit-feature" className="block text-xs font-semibold text-slate-700">
              Feature / Amenity
            </label>
            <select
              id="audit-feature"
              value={featureCode}
              onChange={(e) => setFeatureCode(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              {Object.values(ACCESSIBILITY_FEATURES).map((f) => (
                <option key={f.code} value={f.code}>
                  {f.label}
                </option>
              ))}
              {Object.values(AMENITY_FEATURES).map((a) => (
                <option key={a.code} value={a.code}>
                  {a.label}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="audit-discrepancy" className="block text-xs font-semibold text-slate-700">
              Observed Discrepancy (min 10 chars, no PII)
            </label>
            <textarea
              id="audit-discrepancy"
              rows={2}
              required
              minLength={10}
              value={discrepancy}
              onChange={(e) => setDiscrepancy(e.target.value)}
              placeholder="e.g. Tactile paving tiles near north shelter entry are broken."
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="sm:col-span-2 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
            <p className="font-semibold text-slate-900">Photo Privacy Controls</p>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={exifStripped} onChange={(e) => setExifStripped(e.target.checked)} />
              Confirm EXIF / GPS metadata stripped from any attached stop photo
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={facesRedacted} onChange={(e) => setFacesRedacted(e.target.checked)} />
              Confirm bystander faces and vehicle license plates are blurred/redacted
            </label>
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
              {submitting ? 'Submitting...' : 'Submit Moderated Audit Report'}
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}

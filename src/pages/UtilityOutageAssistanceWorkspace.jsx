import { useCallback, useEffect, useState } from 'react';
import {
  URGENCY_LEVEL,
  UTILITY_TYPES,
  hasForbiddenOutagePII,
  utilityOutageAssistanceService
} from '../services/utilityOutageAssistanceService';

export default function UtilityOutageAssistanceWorkspace() {
  const [utilityType, setUtilityType] = useState('electricity');
  const [jurisdictionId, setJurisdictionId] = useState('IN-DL');
  const [urgency, setUrgency] = useState(URGENCY_LEVEL.ROUTINE_OUTAGE);
  const [pathway, setPathway] = useState(() =>
    utilityOutageAssistanceService.getOutagePathway({
      utilityType: 'electricity',
      jurisdictionId: 'IN-DL',
      urgency: URGENCY_LEVEL.ROUTINE_OUTAGE
    })
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  const [localityCorridor, setLocalityCorridor] = useState('');
  const [notes, setNotes] = useState('');
  const [reportError, setReportError] = useState('');
  const [reportSuccess, setReportSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const fetchPathway = useCallback(async () => {
    setLoading(true);
    setError('');

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOffline(true);
      setPathway(utilityOutageAssistanceService.getOutagePathway({ utilityType, jurisdictionId, urgency }));
      setLoading(false);
      return;
    }

    try {
      const params = new URLSearchParams({ utilityType, jurisdictionId, urgency });
      const res = await fetch(`/api/utility-outage-assistance?${params.toString()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setPathway(data);
      setIsOffline(false);
    } catch {
      setPathway(utilityOutageAssistanceService.getOutagePathway({ utilityType, jurisdictionId, urgency }));
      setError('Live outage guidance endpoint unavailable; displaying cached official contacts and safety notices.');
    } finally {
      setLoading(false);
    }
  }, [utilityType, jurisdictionId, urgency]);

  useEffect(() => {
    let active = true;

    async function loadInitial() {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (active) {
          setIsOffline(true);
          setPathway(utilityOutageAssistanceService.getOutagePathway({ utilityType, jurisdictionId, urgency }));
          setLoading(false);
        }
        return;
      }

      try {
        const params = new URLSearchParams({ utilityType, jurisdictionId, urgency });
        const res = await fetch(`/api/utility-outage-assistance?${params.toString()}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (active) {
          setPathway(data);
          setIsOffline(false);
          setError('');
        }
      } catch {
        if (active) {
          setPathway(utilityOutageAssistanceService.getOutagePathway({ utilityType, jurisdictionId, urgency }));
          setError('Live outage guidance endpoint unavailable; displaying cached official contacts and safety notices.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadInitial();
    return () => {
      active = false;
    };
  }, [utilityType, jurisdictionId, urgency]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onOnline = () => {
      setIsOffline(false);
      fetchPathway();
    };
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [fetchPathway]);

  const handleReportSubmit = async (e) => {
    e.preventDefault();
    setReportError('');
    setReportSuccess('');

    if (hasForbiddenOutagePII({ localityCorridor, notes })) {
      setReportError('Rejected: Do not enter Aadhaar, PAN, phone, email, OTPs, or biometrics.');
      return;
    }

    setSubmitting(true);
    const payload = {
      utilityType,
      jurisdictionId,
      urgency,
      localityCorridor: localityCorridor.trim(),
      notes: notes.trim()
    };

    try {
      const res = await fetch('/api/utility-outage-assistance/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || `HTTP ${res.status}`);
      }
      setReportSuccess('Outage observation queued for human verification.');
      setLocalityCorridor('');
      setNotes('');
      await fetchPathway();
    } catch {
      try {
        utilityOutageAssistanceService.submitOutageReport(payload);
        setPathway(utilityOutageAssistanceService.getOutagePathway({ utilityType, jurisdictionId, urgency }));
        setReportSuccess('Saved locally for review (offline/fallback mode).');
        setLocalityCorridor('');
        setNotes('');
      } catch (localErr) {
        setReportError(localErr.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-8" aria-label="Civic Utility Outage Assistance Pathway">
      <header className="mb-6 border-b border-slate-200 pb-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">
          Jurisdiction-Specific Utility Support
        </p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">
          Civic Utility Outage Assistance Pathway
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Separates urgent life-safety hazards from routine outage tickets, displays verified official utility
          contacts with freshness timestamps, and flags stale contacts.
        </p>
      </header>

      {isOffline && (
        <div role="status" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Offline mode active: emergency safety notices and cached utility helplines remain accessible.
        </div>
      )}

      {error && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span>{error}</span>
          <button type="button" onClick={fetchPathway} className="rounded border border-amber-400 bg-white px-3 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100">
            Retry live sync
          </button>
        </div>
      )}

      <section aria-label="Select utility, jurisdiction, and urgency" className="mb-6 grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-3">
        <div>
          <label htmlFor="out-utility" className="block text-xs font-semibold text-slate-700">Utility Service</label>
          <select id="out-utility" value={utilityType} onChange={(e) => setUtilityType(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
            {UTILITY_TYPES.map((u) => (
              <option key={u.id} value={u.id}>{u.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="out-jurisdiction" className="block text-xs font-semibold text-slate-700">Jurisdiction</label>
          <select id="out-jurisdiction" value={jurisdictionId} onChange={(e) => setJurisdictionId(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
            <option value="IN-DL">Delhi</option>
            <option value="IN-UP">Uttar Pradesh</option>
            <option value="IN-KA">Bengaluru, Karnataka</option>
            <option value="IN-UNVERIFIED">Other / Unverified</option>
          </select>
        </div>
        <div>
          <label htmlFor="out-urgency" className="block text-xs font-semibold text-slate-700">Situation Urgency</label>
          <select id="out-urgency" value={urgency} onChange={(e) => setUrgency(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
            <option value={URGENCY_LEVEL.ROUTINE_OUTAGE}>Routine Outage / Supply Interruption</option>
            <option value={URGENCY_LEVEL.EMERGENCY_HAZARD}>Emergency Hazard (Live Wire / Gas Leak / Burst Main)</option>
          </select>
        </div>
      </section>

      <section
        aria-label="Emergency hazard safety notices"
        className={`mb-6 rounded-xl border p-5 ${
          pathway.isEmergency ? 'border-red-300 bg-red-50 text-red-950' : 'border-amber-200 bg-amber-50 text-amber-950'
        }`}
      >
        <h2 className="text-base font-bold">
          {pathway.isEmergency ? 'EMERGENCY HAZARD GUIDANCE — ACT IMMEDIATELY' : 'Safety Notice (For Hazards)'}
        </h2>
        <p className="mt-1 text-xs font-semibold">
          Emergency Helpline: {pathway.emergencyGuidance?.emergencyNumber}
        </p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
          {(pathway.emergencyGuidance?.safetyNotices || []).map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </section>

      <section aria-label="Official utility channels" aria-live="polite" className="mb-8">
        <h2 className="mb-3 text-lg font-bold text-slate-900">Official Reporting &amp; Support Channels</h2>
        {loading ? (
          <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">Loading utility channels...</p>
        ) : !pathway.hasVerifiedChannels ? (
          <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-amber-900">{pathway.unverifiedNotice}</p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {pathway.officialChannels.map((ch) => (
              <article key={ch.contactId} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">{ch.providerName}</h3>
                    <p className="text-xs text-slate-600">{ch.jurisdiction} &bull; Helpline: {ch.emergencyHelpline}</p>
                  </div>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                      ch.freshness?.isStale
                        ? 'border-amber-300 bg-amber-50 text-amber-900'
                        : 'border-blue-200 bg-blue-50 text-blue-800'
                    }`}
                  >
                    {ch.freshness?.isStale ? 'Stale Contact (>90d)' : 'Verified Current'}
                  </span>
                </div>
                <p className="mt-2 text-xs text-slate-600">
                  Last Verified: {ch.lastVerifiedAt ? ch.lastVerifiedAt.slice(0, 10) : 'Unverified'} &bull; Effective {ch.effectiveDate}
                </p>
                <div className="mt-2 flex gap-4 text-xs">
                  {ch.routinePortalUrl && (
                    <a href={ch.routinePortalUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-indigo-700 underline">
                      Routine Outage Portal
                    </a>
                  )}
                  {ch.sourceUrl && (
                    <a href={ch.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-slate-600 underline">
                      Official Source
                    </a>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section aria-label="Submit locality outage observation" className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-bold text-slate-900">Report Locality Outage Observation (Human-Reviewed)</h2>
        <p className="mt-1 text-xs text-slate-600">
          For life-threatening hazards, call emergency helplines first. Never enter house numbers, Aadhaar, phone, or email.
        </p>

        <form onSubmit={handleReportSubmit} className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="out-corridor" className="block text-xs font-semibold text-slate-700">Locality / Feeder Corridor</label>
            <input id="out-corridor" type="text" required minLength={4} value={localityCorridor} onChange={(e) => setLocalityCorridor(e.target.value)} placeholder="e.g. Saket Block J Feeder" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label htmlFor="out-notes" className="block text-xs font-semibold text-slate-700">Observation Notes (no PII)</label>
            <input id="out-notes" type="text" maxLength={200} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Supply off since 06:30 AM" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div className="sm:col-span-2">
            {reportError && <p role="alert" className="mb-2 text-xs font-semibold text-red-700">{reportError}</p>}
            {reportSuccess && <p role="status" className="mb-2 text-xs font-semibold text-emerald-700">{reportSuccess}</p>}
            <button type="submit" disabled={submitting} className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60">
              {submitting ? 'Submitting...' : 'Submit Outage Observation'}
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}

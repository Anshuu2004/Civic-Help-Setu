import { useCallback, useEffect, useState } from 'react';
import {
  DISBURSEMENT_STAGES,
  getSchemeProvenance,
  hasForbiddenScholarshipPII,
  scholarshipDelayTrackerService
} from '../services/scholarshipDelayTrackerService';
import { SCHOLARSHIP_DIRECTORY } from '../data/scholarshipDirectoryData';

export default function ScholarshipDelayTrackerWorkspace() {
  const [schemeId, setSchemeId] = useState(SCHOLARSHIP_DIRECTORY[0]?.id || 'sch_post_matric_sc_st');
  const [stageId, setStageId] = useState('institute_verified');
  const [stageDate, setStageDate] = useState('2026-11-01');
  const [maskedRef, setMaskedRef] = useState('NSP-2026-XXXX-419');
  const [evidenceRef, setEvidenceRef] = useState('local-ref:bonafide-slip');
  const [notes, setNotes] = useState('');

  const [entries, setEntries] = useState([]);
  const [escalationDraft, setEscalationDraft] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [formSuccess, setFormSuccess] = useState('');
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  const schemeInfo = getSchemeProvenance(schemeId);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError('');

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOffline(true);
      setEntries(scholarshipDelayTrackerService.getDashboardData().timelineEntries);
      setLoading(false);
      return;
    }

    try {
      const res = await fetch('/api/scholarship-delay-tracker');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setEntries(Array.isArray(data.timelineEntries) ? data.timelineEntries : []);
      setIsOffline(false);
    } catch {
      setEntries(scholarshipDelayTrackerService.getDashboardData().timelineEntries);
      setError('Live scholarship tracker API unavailable; using local scheme rules and timeline.');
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
          setEntries(scholarshipDelayTrackerService.getDashboardData().timelineEntries);
          setLoading(false);
        }
        return;
      }

      try {
        const res = await fetch('/api/scholarship-delay-tracker');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (active) {
          setEntries(Array.isArray(data.timelineEntries) ? data.timelineEntries : []);
          setIsOffline(false);
          setError('');
        }
      } catch {
        if (active) {
          setEntries(scholarshipDelayTrackerService.getDashboardData().timelineEntries);
          setError('Live scholarship tracker API unavailable; using local scheme rules and timeline.');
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

  const handleRecordEntry = async (e) => {
    e.preventDefault();
    setFormError('');
    setFormSuccess('');

    if (hasForbiddenScholarshipPII({ maskedRef, evidenceRef, notes })) {
      setFormError('Rejected: Do not enter Aadhaar, PAN, bank account/IFSC, phone, email, OTPs, or biometrics.');
      return;
    }

    const payload = {
      schemeId,
      stageId,
      stageDate,
      maskedReferenceNo: maskedRef.trim(),
      evidenceRef: evidenceRef.trim(),
      notes: notes.trim()
    };

    try {
      const res = await fetch('/api/scholarship-delay-tracker/entry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || `HTTP ${res.status}`);
      }
      setFormSuccess('Stage milestone recorded (labeled unverified applicant-entered status).');
      setNotes('');
      await fetchData();
    } catch {
      try {
        scholarshipDelayTrackerService.recordStageEntry(payload);
        setEntries(scholarshipDelayTrackerService.getDashboardData().timelineEntries);
        setFormSuccess('Saved locally in offline/fallback mode.');
        setNotes('');
      } catch (localErr) {
        setFormError(localErr.message);
      }
    }
  };

  const handleGenerateEscalation = (entry) => {
    const draft = scholarshipDelayTrackerService.prepareEscalationDraft({
      entryId: entry.entryId,
      schemeId: entry.schemeId,
      stageId: entry.stageId,
      stageDate: entry.stageDate,
      maskedReferenceNo: entry.maskedReferenceNo
    });
    setEscalationDraft(draft);
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-8" aria-label="Scholarship Disbursement Delay and Appeal Tracker">
      <header className="mb-6 border-b border-slate-200 pb-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">
          Scheme-Aware DBT &amp; Sanction Timeline
        </p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">
          Scholarship Disbursement Delay &amp; Appeal Tracker
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Distinguish application approval, institute verification, nodal sanction, and PFMS bank-credit stages,
          calculate elapsed days against published timelines, and prepare nodal escalation representations.
        </p>
      </header>

      {isOffline && (
        <div role="status" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Offline mode active: stage timeline and escalation drafts work locally.
        </div>
      )}

      {error && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span>{error}</span>
          <button type="button" onClick={fetchData} className="rounded border border-amber-400 bg-white px-3 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100">
            Retry live sync
          </button>
        </div>
      )}

      <section aria-label="Select scholarship scheme and view official portal" className="mb-6 rounded-xl border border-slate-200 bg-white p-5">
        <label htmlFor="sch-scheme" className="block text-xs font-semibold text-slate-700">Scholarship Scheme</label>
        <select id="sch-scheme" value={schemeId} onChange={(e) => setSchemeId(e.target.value)} className="mt-1 w-full max-w-xl rounded-md border border-slate-300 px-3 py-2 text-sm">
          {SCHOLARSHIP_DIRECTORY.map((s) => (
            <option key={s.id} value={s.id}>{s.name} ({s.jurisdiction})</option>
          ))}
        </select>

        <div className="mt-3 text-xs text-slate-700">
          <p>
            <strong>Official Scheme Provenance:</strong> {schemeInfo.administeringBody} &bull; Verified {schemeInfo.effectiveDate}
          </p>
          <div className="mt-1 flex flex-wrap gap-4">
            {schemeInfo.portalUrl && (
              <a href={schemeInfo.portalUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-indigo-700 underline">
                Open Official Portal ({schemeInfo.portalName})
              </a>
            )}
            {schemeInfo.sourceUrl && (
              <a href={schemeInfo.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-slate-600 underline">
                Official Guidelines
              </a>
            )}
          </div>
        </div>
      </section>

      <section aria-label="Record applicant stage status" className="mb-8 rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-bold text-slate-900">Record Application Stage &amp; Evidence (User-Entered / Unverified)</h2>
        <p className="mt-1 text-xs text-slate-600">
          Never enter Aadhaar, bank account numbers, IFSC codes, phone numbers, emails, or OTPs.
        </p>

        <form onSubmit={handleRecordEntry} className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="sch-stage" className="block text-xs font-semibold text-slate-700">Current Stage</label>
            <select id="sch-stage" value={stageId} onChange={(e) => setStageId(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
              {DISBURSEMENT_STAGES.map((st) => (
                <option key={st.id} value={st.id}>{st.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="sch-date" className="block text-xs font-semibold text-slate-700">Stage Updated Date</label>
            <input id="sch-date" type="date" required value={stageDate} onChange={(e) => setStageDate(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label htmlFor="sch-ref" className="block text-xs font-semibold text-slate-700">Masked Reference No.</label>
            <input id="sch-ref" type="text" required value={maskedRef} onChange={(e) => setMaskedRef(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label htmlFor="sch-evidence" className="block text-xs font-semibold text-slate-700">Evidence Ref (`local-ref:...`)</label>
            <input id="sch-evidence" type="text" value={evidenceRef} onChange={(e) => setEvidenceRef(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="sch-notes" className="block text-xs font-semibold text-slate-700">Notes (no PII)</label>
            <input id="sch-notes" type="text" value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>

          <div className="sm:col-span-2 lg:col-span-3">
            {formError && <p role="alert" className="mb-2 text-xs font-semibold text-red-700">{formError}</p>}
            {formSuccess && <p role="status" className="mb-2 text-xs font-semibold text-emerald-700">{formSuccess}</p>}
            <button type="submit" className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800">
              Record Stage Entry
            </button>
          </div>
        </form>
      </section>

      <section aria-label="Tracked timeline entries" aria-live="polite" className="mb-8">
        <h2 className="mb-3 text-lg font-bold text-slate-900">Recorded Stage Timeline &amp; Delay Calculation</h2>
        {loading ? (
          <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">Loading timeline...</p>
        ) : entries.length === 0 ? (
          <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">No stage entries recorded yet.</p>
        ) : (
          <div className="space-y-3">
            {entries.map((entry) => (
              <article key={entry.entryId} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      {entry.maskedReferenceNo} &bull; {entry.delayEvaluation?.stageLabel}
                    </h3>
                    <p className="text-xs text-slate-600">
                      Since {entry.stageDate} ({entry.delayEvaluation?.elapsedDays} days elapsed; published SLA: {entry.delayEvaluation?.expectedMaxDays} days)
                    </p>
                  </div>
                  <div className="flex gap-2 text-xs">
                    <span className="rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-700">
                      Unverified (User-Entered)
                    </span>
                    {entry.delayEvaluation?.isDelayed && (
                      <span className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 font-semibold text-amber-900">
                        Delayed by {entry.delayEvaluation.overdueDays}d
                      </span>
                    )}
                  </div>
                </div>
                {entry.notes && <p className="mt-2 text-xs text-slate-700">{entry.notes}</p>}
                <button
                  type="button"
                  onClick={() => handleGenerateEscalation(entry)}
                  className="mt-3 rounded border border-indigo-300 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
                >
                  Prepare Nodal Escalation Draft
                </button>
              </article>
            ))}
          </div>
        )}
      </section>

      {escalationDraft && (
        <section aria-label="Escalation representation draft" className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-lg font-bold text-slate-900">Follow-Up Representation Draft</h2>
          <p className="mt-1 text-xs text-slate-600">Recipient: {escalationDraft.recipient}</p>
          <p className="mt-2 text-xs font-semibold text-slate-900">Subject: {escalationDraft.subject}</p>
          <p className="mt-2 rounded bg-slate-50 p-3 text-xs text-slate-800">{escalationDraft.body}</p>
        </section>
      )}
    </main>
  );
}

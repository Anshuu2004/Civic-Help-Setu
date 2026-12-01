import { useCallback, useEffect, useState } from 'react';
import {
  NO_DIAGNOSIS_DISCLAIMER,
  UDID_JOURNEY_STAGES,
  UDID_JURISDICTIONS,
  getUdidJourneyGuide,
  hasForbiddenUdidPII,
  udidJourneyNavigatorService
} from '../services/udidJourneyNavigatorService';

export default function UdidJourneyNavigatorWorkspace() {
  const [stageId, setStageId] = useState('new_application');
  const [jurisdictionId, setJurisdictionId] = useState('IN-CENTRAL');
  const [diaryEntries, setDiaryEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  const [milestoneDate, setMilestoneDate] = useState('2026-12-01');
  const [diaryStatus, setDiaryStatus] = useState('appointment_scheduled');
  const [documentRef, setDocumentRef] = useState('local-ref:udid-slip-01');
  const [diaryNotes, setDiaryNotes] = useState('');
  const [diaryError, setDiaryError] = useState('');
  const [diarySuccess, setDiarySuccess] = useState('');

  const [maskedUdidRef, setMaskedUdidRef] = useState('UDID-XXXX-2048');
  const [correctionType, setCorrectionType] = useState('spelling');
  const [correctionSummary, setCorrectionSummary] = useState('');
  const [correctionDraft, setCorrectionDraft] = useState(null);
  const [correctionError, setCorrectionError] = useState('');

  const guide = getUdidJourneyGuide(stageId, jurisdictionId);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError('');

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOffline(true);
      const local = udidJourneyNavigatorService.getDashboardData(stageId, jurisdictionId);
      setDiaryEntries(local.diaryEntries);
      setLoading(false);
      return;
    }

    try {
      const res = await fetch(
        `/api/udid-journey-navigator?stageId=${encodeURIComponent(stageId)}&jurisdictionId=${encodeURIComponent(jurisdictionId)}`
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setDiaryEntries(Array.isArray(data.diaryEntries) ? data.diaryEntries : []);
      setIsOffline(false);
    } catch {
      const local = udidJourneyNavigatorService.getDashboardData(stageId, jurisdictionId);
      setDiaryEntries(local.diaryEntries);
      setError('Live UDID navigator endpoint unavailable; using cached official guidance and local status diary.');
    } finally {
      setLoading(false);
    }
  }, [stageId, jurisdictionId]);

  useEffect(() => {
    let active = true;

    async function loadInitial() {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (active) {
          setIsOffline(true);
          const local = udidJourneyNavigatorService.getDashboardData(stageId, jurisdictionId);
          setDiaryEntries(local.diaryEntries);
          setLoading(false);
        }
        return;
      }

      try {
        const res = await fetch(
          `/api/udid-journey-navigator?stageId=${encodeURIComponent(stageId)}&jurisdictionId=${encodeURIComponent(jurisdictionId)}`
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (active) {
          setDiaryEntries(Array.isArray(data.diaryEntries) ? data.diaryEntries : []);
          setIsOffline(false);
          setError('');
        }
      } catch {
        if (active) {
          const local = udidJourneyNavigatorService.getDashboardData(stageId, jurisdictionId);
          setDiaryEntries(local.diaryEntries);
          setError('Live UDID navigator endpoint unavailable; using cached official guidance and local status diary.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadInitial();
    return () => {
      active = false;
    };
  }, [stageId, jurisdictionId]);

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

  const handleAddDiary = async (e) => {
    e.preventDefault();
    setDiaryError('');
    setDiarySuccess('');

    if (hasForbiddenUdidPII({ documentRef, diaryNotes })) {
      setDiaryError('Rejected: Do not enter Aadhaar, PAN, phone, email, OTPs, or biometrics.');
      return;
    }

    const payload = {
      stageId,
      jurisdictionId,
      milestoneDate,
      status: diaryStatus,
      documentRef: documentRef.trim(),
      notes: diaryNotes.trim()
    };

    try {
      const res = await fetch('/api/udid-journey-navigator/diary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || `HTTP ${res.status}`);
      }
      setDiarySuccess('Status diary milestone saved.');
      setDiaryNotes('');
      await fetchData();
    } catch {
      try {
        udidJourneyNavigatorService.addDiaryEntry(payload);
        setDiaryEntries(udidJourneyNavigatorService.getDashboardData(stageId, jurisdictionId).diaryEntries);
        setDiarySuccess('Saved locally in offline/fallback mode.');
        setDiaryNotes('');
      } catch (localErr) {
        setDiaryError(localErr.message);
      }
    }
  };

  const handlePrepareCorrection = (e) => {
    e.preventDefault();
    setCorrectionError('');
    if (hasForbiddenUdidPII({ maskedUdidRef, correctionSummary })) {
      setCorrectionError('Rejected: Do not enter Aadhaar, PAN, phone, email, OTPs, or biometrics.');
      return;
    }
    try {
      const draft = udidJourneyNavigatorService.prepareCorrectionDraft({
        maskedUdidRef: maskedUdidRef.trim(),
        correctionType,
        summary: correctionSummary.trim()
      });
      setCorrectionDraft(draft);
    } catch (err) {
      setCorrectionError(err.message);
    }
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-8" aria-label="Disability Certificate and UDID Journey Navigator">
      <header className="mb-6 border-b border-slate-200 pb-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">
          Accessible Certification &amp; Assessment Guidance
        </p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">
          Disability Certificate &amp; UDID Journey Navigator
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Jurisdiction-aware guidance for UDID applications, Medical Board assessment appointments, corrections,
          renewals, and appellate board preparation.
        </p>
      </header>

      <div role="note" className="mb-6 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
        <strong>Medical Board Boundary:</strong> {NO_DIAGNOSIS_DISCLAIMER}
      </div>

      {isOffline && (
        <div role="status" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Offline mode active: official checklists and local status diary remain accessible.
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

      <section aria-label="Select journey stage and jurisdiction" className="mb-8 rounded-xl border border-slate-200 bg-white p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="udid-stage" className="block text-xs font-semibold text-slate-700">Journey Stage</label>
            <select id="udid-stage" value={stageId} onChange={(e) => setStageId(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
              {UDID_JOURNEY_STAGES.map((s) => (
                <option key={s.id} value={s.id}>{s.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="udid-jurisdiction" className="block text-xs font-semibold text-slate-700">State / Jurisdiction</label>
            <select id="udid-jurisdiction" value={jurisdictionId} onChange={(e) => setJurisdictionId(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
              {Object.values(UDID_JURISDICTIONS).map((j) => (
                <option key={j.jurisdictionId} value={j.jurisdictionId}>{j.jurisdiction}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900">{guide.stage.label}</h2>
            <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-800">
              {guide.jurisdiction.isVerifiedRule ? `Official Rule (Effective ${guide.jurisdiction.effectiveDate})` : 'Unverified Jurisdiction'}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-600">{guide.jurisdiction.authorityName}</p>

          <h3 className="mt-3 text-xs font-bold uppercase tracking-wide text-slate-600">Procedure Steps</h3>
          <ol className="mt-1 list-decimal space-y-1 pl-5 text-xs text-slate-700">
            {guide.stage.steps.map((st) => (
              <li key={st}>{st}</li>
            ))}
          </ol>

          <h3 className="mt-3 text-xs font-bold uppercase tracking-wide text-slate-600">Appointment &amp; Document Checklist</h3>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-xs text-slate-700">
            {guide.stage.appointmentChecklist.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>

          {guide.jurisdiction.sourceUrl && (
            <div className="mt-3 flex flex-wrap gap-4 text-xs">
              <a href={guide.jurisdiction.sourceUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-indigo-700 underline">
                Official Swavlamban UDID Portal
              </a>
              {guide.jurisdiction.guidelinesUrl && (
                <a href={guide.jurisdiction.guidelinesUrl} target="_blank" rel="noopener noreferrer" className="text-slate-600 underline">
                  Jurisdiction Guidelines
                </a>
              )}
            </div>
          )}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-label="Privacy-safe status diary" className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-lg font-bold text-slate-900">Privacy-Safe Status Diary</h2>
          <p className="mt-1 text-xs text-slate-600">
            Track milestones with privacy-safe document references (`local-ref:...`). Never enter Aadhaar, OTPs, or medical diagnoses.
          </p>

          <form onSubmit={handleAddDiary} className="mt-4 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="ud-date" className="block text-xs font-semibold text-slate-700">Milestone Date</label>
                <input id="ud-date" type="date" required value={milestoneDate} onChange={(e) => setMilestoneDate(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label htmlFor="ud-status" className="block text-xs font-semibold text-slate-700">Status</label>
                <input id="ud-status" type="text" required value={diaryStatus} onChange={(e) => setDiaryStatus(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
              </div>
            </div>
            <div>
              <label htmlFor="ud-ref" className="block text-xs font-semibold text-slate-700">Privacy-Safe Document Reference</label>
              <input id="ud-ref" type="text" value={documentRef} onChange={(e) => setDocumentRef(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label htmlFor="ud-notes" className="block text-xs font-semibold text-slate-700">Notes (no PII or diagnosis)</label>
              <input id="ud-notes" type="text" value={diaryNotes} onChange={(e) => setDiaryNotes(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
            </div>
            {diaryError && <p role="alert" className="text-xs font-semibold text-red-700">{diaryError}</p>}
            {diarySuccess && <p role="status" className="text-xs font-semibold text-emerald-700">{diarySuccess}</p>}
            <button type="submit" className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800">
              Add Diary Milestone
            </button>
          </form>

          <div className="mt-4">
            {loading ? (
              <p className="text-xs text-slate-600">Loading diary...</p>
            ) : diaryEntries.length === 0 ? (
              <p className="text-xs text-slate-600">No milestones logged yet.</p>
            ) : (
              <ul className="space-y-2">
                {diaryEntries.map((d) => (
                  <li key={d.entryId} className="rounded border border-slate-200 p-2.5 text-xs">
                    <span className="font-bold text-slate-900">{d.milestoneDate}</span> &bull; {d.status}
                    {d.documentRef && <span className="block text-slate-500">Ref: {d.documentRef}</span>}
                    {d.notes && <span className="block text-slate-700">{d.notes}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section aria-label="Correction and renewal preparation" className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-lg font-bold text-slate-900">Correction / Renewal / Appeal Draft</h2>
          <form onSubmit={handlePrepareCorrection} className="mt-4 space-y-3">
            <div>
              <label htmlFor="udc-ref" className="block text-xs font-semibold text-slate-700">Masked UDID / Enrollment Ref</label>
              <input id="udc-ref" type="text" value={maskedUdidRef} onChange={(e) => setMaskedUdidRef(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label htmlFor="udc-type" className="block text-xs font-semibold text-slate-700">Request Type</label>
              <select id="udc-type" value={correctionType} onChange={(e) => setCorrectionType(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
                <option value="spelling">Name / Demographic Spelling Correction</option>
                <option value="renewal">Temporary Certificate Renewal</option>
                <option value="appeal">Appellate Medical Board Re-Assessment</option>
              </select>
            </div>
            <div>
              <label htmlFor="udc-summary" className="block text-xs font-semibold text-slate-700">Summary (min 10 chars, no PII)</label>
              <textarea id="udc-summary" rows={2} required minLength={10} value={correctionSummary} onChange={(e) => setCorrectionSummary(e.target.value)} placeholder="e.g. Correct surname spelling on UDID card as per Voter ID." className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
            </div>
            {correctionError && <p role="alert" className="text-xs font-semibold text-red-700">{correctionError}</p>}
            <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800">
              Prepare Request Summary
            </button>
          </form>

          {correctionDraft && (
            <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
              <p className="font-bold text-slate-900">Draft Prepared ({correctionDraft.draftId})</p>
              <p className="mt-1 text-slate-700">{correctionDraft.summary}</p>
              <p className="mt-2 text-amber-800">{correctionDraft.noDiagnosisDisclaimer}</p>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

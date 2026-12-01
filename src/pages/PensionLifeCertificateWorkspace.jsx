import { useCallback, useEffect, useState } from 'react';
import {
  NEVER_CLAIM_SUBMITTED_NOTICE,
  PENSION_CHANNEL_GUIDES,
  PENSION_PATHWAY,
  PENSION_PATHWAY_SPECS,
  PROXY_HELPER_GUIDANCE,
  SUBMISSION_MODE,
  generateFamilyHelperChecklist,
  hasForbiddenPensionPII,
  pensionNavigatorStore
} from '../services/jeevanPramaanReadinessService';

export default function PensionLifeCertificateWorkspace() {
  const [pathway, setPathway] = useState(PENSION_PATHWAY.CENTRAL_CIVIL);
  const [largeText, setLargeText] = useState(false);
  const [checkedSteps, setCheckedSteps] = useState({});
  const [reminders, setReminders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  const [reminderDate, setReminderDate] = useState('2026-11-05');
  const [preferredMode, setPreferredMode] = useState(SUBMISSION_MODE.DIGITAL_FACE_AUTHENTICATION);
  const [reminderNotes, setReminderNotes] = useState('');
  const [reminderError, setReminderError] = useState('');
  const [reminderSuccess, setReminderSuccess] = useState('');

  const bundle = pensionNavigatorStore.getNavigatorBundle(pathway);
  const spec = PENSION_PATHWAY_SPECS[pathway];
  const checklist = generateFamilyHelperChecklist({
    disbursingAuthority: spec?.disbursingAuthority || 'Pension Disbursing Authority',
    trackingPortal: spec?.trackingPortal || 'Official Portal'
  });

  const fetchBundle = useCallback(async () => {
    setLoading(true);
    setError('');
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOffline(true);
      setReminders(pensionNavigatorStore.getNavigatorBundle(pathway).reminders);
      setLoading(false);
      return;
    }

    try {
      const res = await fetch(`/api/pension-life-certificate?pathway=${encodeURIComponent(pathway)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setReminders(Array.isArray(data.reminders) ? data.reminders : []);
      setIsOffline(false);
    } catch {
      setReminders(pensionNavigatorStore.getNavigatorBundle(pathway).reminders);
      setError('Live pension navigator API unavailable; offline calendar and checklist active.');
    } finally {
      setLoading(false);
    }
  }, [pathway]);

  useEffect(() => {
    let active = true;

    async function loadInitial() {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (active) {
          setIsOffline(true);
          setReminders(pensionNavigatorStore.getNavigatorBundle(pathway).reminders);
          setLoading(false);
        }
        return;
      }

      try {
        const res = await fetch(`/api/pension-life-certificate?pathway=${encodeURIComponent(pathway)}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (active) {
          setReminders(Array.isArray(data.reminders) ? data.reminders : []);
          setIsOffline(false);
          setError('');
        }
      } catch {
        if (active) {
          setReminders(pensionNavigatorStore.getNavigatorBundle(pathway).reminders);
          setError('Live pension navigator API unavailable; offline calendar and checklist active.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadInitial();
    return () => {
      active = false;
    };
  }, [pathway]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onOnline = () => {
      setIsOffline(false);
      fetchBundle();
    };
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [fetchBundle]);

  const handleAddReminder = async (e) => {
    e.preventDefault();
    setReminderError('');
    setReminderSuccess('');

    if (hasForbiddenPensionPII(reminderNotes)) {
      setReminderError('Rejected: Do not enter Aadhaar, PAN, phone, email, OTPs, passwords, or biometrics.');
      return;
    }

    const payload = {
      pathway,
      reminderDate,
      preferredMode,
      notes: reminderNotes.trim()
    };

    try {
      const res = await fetch('/api/pension-life-certificate/reminder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || `HTTP ${res.status}`);
      }
      setReminderSuccess('Preparation reminder saved (does NOT submit your Life Certificate).');
      setReminderNotes('');
      await fetchBundle();
    } catch {
      try {
        pensionNavigatorStore.addReminder(payload);
        setReminders(pensionNavigatorStore.getNavigatorBundle(pathway).reminders);
        setReminderSuccess('Saved locally in offline/fallback mode (preparation only).');
        setReminderNotes('');
      } catch (localErr) {
        setReminderError(localErr.message);
      }
    }
  };

  return (
    <main
      className={`mx-auto max-w-6xl px-4 py-8 ${largeText ? 'text-lg leading-relaxed' : 'text-sm'}`}
      aria-label="Pension Life-Certificate and Annual Verification Navigator"
    >
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">
            Senior-Friendly Annual Verification Guide
          </p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">
            Pension Life-Certificate &amp; Annual Verification Navigator
          </h1>
          <p className="mt-2 text-slate-600">
            Explore official digital, doorstep, and physical verification windows for your pension pathway without
            entering credentials, Aadhaar OTPs, or biometrics.
          </p>
        </div>

        <button
          type="button"
          aria-pressed={largeText}
          onClick={() => setLargeText((v) => !v)}
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-100"
        >
          {largeText ? 'Standard Text Size' : 'Large Text Mode (Accessible)'}
        </button>
      </header>

      <div role="note" className="mb-6 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-blue-900">
        <strong>Important Boundary:</strong> {NEVER_CLAIM_SUBMITTED_NOTICE}
      </div>

      {isOffline && (
        <div role="status" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900">
          Offline mode active: verified pension windows, checklists, and local reminders remain available.
        </div>
      )}

      {error && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900">
          <span>{error}</span>
          <button type="button" onClick={fetchBundle} className="rounded border border-amber-400 bg-white px-3 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100">
            Retry live sync
          </button>
        </div>
      )}

      <section aria-label="Select pension pathway and view deadlines" className="mb-8 rounded-xl border border-slate-200 bg-white p-5">
        <label htmlFor="pension-pathway" className="block text-xs font-semibold text-slate-700">
          Pension Type / Disbursing Authority
        </label>
        <select
          id="pension-pathway"
          value={pathway}
          onChange={(e) => setPathway(e.target.value)}
          className="mt-1 w-full max-w-xl rounded-md border border-slate-300 px-3 py-2 text-sm"
        >
          {Object.entries(PENSION_PATHWAY_SPECS).map(([key, val]) => (
            <option key={key} value={key}>{val.name}</option>
          ))}
          <option value="UNVERIFIED">Other / Unverified Pension Authority</option>
        </select>

        <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
          {spec && bundle.provenance?.isVerifiedRule ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900">{spec.name}</h2>
                <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-800">
                  Official Rule (Effective {bundle.provenance.effectiveDate})
                </span>
              </div>
              <p className="mt-1 text-slate-700">Authority: {spec.disbursingAuthority}</p>
              <p className="mt-1 text-slate-700">Standard Window: <strong>{spec.statutoryWindowStandard}</strong></p>
              <p className="mt-1 text-slate-700">Super-Senior (80+) Window: <strong>{spec.superSeniorWindow}</strong></p>
              {bundle.provenance.sourceUrl && (
                <a href={bundle.provenance.sourceUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block font-semibold text-indigo-700 underline">
                  Open Official Disbursing Portal
                </a>
              )}
            </>
          ) : (
            <p className="font-semibold text-amber-800">
              Unverified Pension Authority: Confirm annual verification window directly with your disbursing bank or treasury.
            </p>
          )}
        </div>
      </section>

      <section aria-label="Official verification channels" className="mb-8 rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-bold text-slate-900">Available Official Verification Channels</h2>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          {PENSION_CHANNEL_GUIDES.map((ch) => (
            <div key={ch.mode} className="rounded-lg border border-slate-200 p-4">
              <p className="font-bold text-slate-900">{ch.title}</p>
              <p className="mt-1 text-xs text-slate-600">{ch.feeNote}</p>
              <p className="mt-2 text-slate-700">{ch.summary}</p>
              <a href={ch.officialUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-xs font-semibold text-indigo-700 underline">
                Official Channel Info
              </a>
            </div>
          ))}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-label="Proxy and helper completion checklist" className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-lg font-bold text-slate-900">Proxy / Helper Guidance &amp; Completion Checklist</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-700">
            {PROXY_HELPER_GUIDANCE.map((tip) => (
              <li key={tip}>{tip}</li>
            ))}
          </ul>

          <h3 className="mt-4 text-sm font-bold text-slate-900">Preparation Checklist (Local Only)</h3>
          <ul className="mt-2 space-y-2">
            {checklist.map((item) => (
              <li key={item.step} className="rounded border border-slate-200 p-2.5">
                <label className="flex cursor-pointer items-start gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(checkedSteps[item.step])}
                    onChange={(e) => setCheckedSteps((prev) => ({ ...prev, [item.step]: e.target.checked }))}
                    className="mt-1 h-4 w-4"
                  />
                  <span>
                    <strong className="block text-slate-900">Step {item.step}: {item.label}</strong>
                    <span className="text-xs text-slate-600">{item.note}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </section>

        <section aria-label="Annual verification reminders" className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-lg font-bold text-slate-900">Annual Verification Reminders</h2>
          <p className="mt-1 text-xs text-slate-600">
            Never enter Aadhaar numbers, PPO passwords, OTPs, or biometrics.
          </p>

          <form onSubmit={handleAddReminder} className="mt-4 space-y-3">
            <div>
              <label htmlFor="pen-date" className="block text-xs font-semibold text-slate-700">Reminder Date</label>
              <input id="pen-date" type="date" required value={reminderDate} onChange={(e) => setReminderDate(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label htmlFor="pen-mode" className="block text-xs font-semibold text-slate-700">Preferred Channel</label>
              <select id="pen-mode" value={preferredMode} onChange={(e) => setPreferredMode(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
                {PENSION_CHANNEL_GUIDES.map((ch) => (
                  <option key={ch.mode} value={ch.mode}>{ch.title}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="pen-notes" className="block text-xs font-semibold text-slate-700">Helper Notes (no PII)</label>
              <input id="pen-notes" type="text" value={reminderNotes} onChange={(e) => setReminderNotes(e.target.value)} placeholder="e.g. Remind family helper to book IPPB slot" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
            </div>
            {reminderError && <p role="alert" className="text-xs font-semibold text-red-700">{reminderError}</p>}
            {reminderSuccess && <p role="status" className="text-xs font-semibold text-emerald-700">{reminderSuccess}</p>}
            <button type="submit" className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800">
              Save Preparation Reminder
            </button>
          </form>

          <div className="mt-4">
            {loading ? (
              <p className="text-xs text-slate-600">Loading reminders...</p>
            ) : reminders.length === 0 ? (
              <p className="text-xs text-slate-600">No reminders saved yet.</p>
            ) : (
              <ul className="space-y-2">
                {reminders.map((r) => (
                  <li key={r.reminderId} className="rounded border border-slate-200 p-2.5 text-xs">
                    <strong>{r.reminderDate}</strong> &bull; {r.preferredMode}
                    {r.notes && <span className="block text-slate-700">{r.notes}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}

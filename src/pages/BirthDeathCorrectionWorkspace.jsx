import { useEffect, useState } from 'react';
import {
  COMPETENT_REGISTRARS,
  CORRECTION_CATEGORIES,
  buildCorrectionCasePacket,
  hasForbiddenCivilRecordPII
} from '../services/birthDeathCorrectionCaseService';

export default function BirthDeathCorrectionWorkspace() {
  const [recordType, setRecordType] = useState('birth');
  const [categoryId, setCategoryId] = useState('clerical_spelling');
  const [registrarId, setRegistrarId] = useState('CRS_NATIONAL_URBAN');
  const [delayDays, setDelayDays] = useState('45');
  const [maskedRegNo, setMaskedRegNo] = useState('REG-XXXX-1024');
  const [requestedSummary, setRequestedSummary] = useState('');
  const [eventDate, setEventDate] = useState('2026-10-05');
  const [eventDesc, setEventDesc] = useState('Original certificate issued with spelling typo.');
  const [chronology, setChronology] = useState([
    { date: '2026-10-05', event: 'Original certificate issued at local registrar office.' }
  ]);

  const [packet, setPacket] = useState(null);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const selectedRegistrar = COMPETENT_REGISTRARS[registrarId] || COMPETENT_REGISTRARS.UNVERIFIED_LOCAL;

  const handleAddTimelineEvent = () => {
    if (!eventDate || !eventDesc.trim()) return;
    setChronology((prev) => [...prev, { date: eventDate, event: eventDesc.trim() }]);
    setEventDesc('');
  };

  const handleBuildPacket = async (e) => {
    e.preventDefault();
    setError('');

    if (hasForbiddenCivilRecordPII({ maskedRegNo, requestedSummary, chronology })) {
      setError('Rejected: Do not enter Aadhaar, PAN, OTPs, passwords, or biometric details.');
      return;
    }

    const payload = {
      recordType,
      categoryId,
      registrarId,
      delayDays: Number(delayDays) || 0,
      maskedRegistrationNo: maskedRegNo.trim(),
      requestedChangeSummary: requestedSummary.trim(),
      chronology
    };

    setSubmitting(true);
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        throw new Error('offline');
      }
      const res = await fetch('/api/birth-death-correction/case', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || `HTTP ${res.status}`);
      }
      const data = await res.json();
      setPacket(data.packet);
    } catch {
      try {
        const localPacket = buildCorrectionCasePacket(payload);
        setPacket(localPacket);
      } catch (localErr) {
        setError(localErr.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-8" aria-label="Birth and Death Record Correction Case Builder">
      <header className="mb-6 border-b border-slate-200 pb-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">
          Civil Registration Guidance &amp; Printable Packet
        </p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">
          Birth &amp; Death Record Correction Case Builder
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Classify your correction request, identify the competent registrar, review verified affidavit/fee sources,
          organize your event chronology, and generate a printable application packet.
        </p>
        <p className="mt-2 text-sm">
          <a className="font-semibold text-indigo-700 underline" href="/form-ocr-review?form=civil-record-correction">
            Already filled in a correction request? Check the details read from it, correct them and build the case from them.
          </a>
        </p>
      </header>

      <div role="note" className="mb-6 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <strong>Legal-Review Disclaimer:</strong> Guidance Only — Not Legal Advice. Confirm exact state rules,
        affidavit format, and prescribed fees with your competent Registrar or District Magistrate before filing.
      </div>

      {isOffline && (
        <div role="status" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Offline mode active: case packets are generated locally using cached RBD Act &amp; registrar rules.
        </div>
      )}

      <section aria-label="Case classification and registrar selection" className="mb-8 rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-bold text-slate-900">1. Classify Correction &amp; Identify Competent Registrar</h2>

        <form onSubmit={handleBuildPacket} className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="bd-record-type" className="block text-xs font-semibold text-slate-700">Record Type</label>
            <select id="bd-record-type" value={recordType} onChange={(e) => setRecordType(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
              <option value="birth">Birth Record</option>
              <option value="death">Death Record</option>
            </select>
          </div>

          <div>
            <label htmlFor="bd-category" className="block text-xs font-semibold text-slate-700">Correction Category</label>
            <select id="bd-category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
              {CORRECTION_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="bd-registrar" className="block text-xs font-semibold text-slate-700">Competent Registrar / Jurisdiction</label>
            <select id="bd-registrar" value={registrarId} onChange={(e) => setRegistrarId(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
              {Object.values(COMPETENT_REGISTRARS).map((r) => (
                <option key={r.registrarId} value={r.registrarId}>{r.jurisdiction}</option>
              ))}
            </select>
          </div>

          {categoryId === 'delayed_registration' && (
            <div>
              <label htmlFor="bd-delay" className="block text-xs font-semibold text-slate-700">Delay Since Event (Days)</label>
              <input id="bd-delay" type="number" min="0" value={delayDays} onChange={(e) => setDelayDays(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
            </div>
          )}

          <div>
            <label htmlFor="bd-reg-no" className="block text-xs font-semibold text-slate-700">Masked Certificate / Registration Ref</label>
            <input id="bd-reg-no" type="text" value={maskedRegNo} onChange={(e) => setMaskedRegNo(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="bd-summary" className="block text-xs font-semibold text-slate-700">Requested Change Summary (min 10 chars, no Aadhaar/OTP)</label>
            <textarea id="bd-summary" rows={2} required minLength={10} value={requestedSummary} onChange={(e) => setRequestedSummary(e.target.value)} placeholder="e.g. Correct mother's middle name spelling as per hospital discharge slip." className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>

          <div className="sm:col-span-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
            <p className="font-semibold text-slate-900">
              Official Registrar Provenance: {selectedRegistrar.isVerifiedRule ? `Verified (Effective ${selectedRegistrar.effectiveDate})` : 'Unverified Jurisdiction'}
            </p>
            <p className="mt-1 text-slate-700">{selectedRegistrar.registrarTitle}</p>
            {selectedRegistrar.sourceUrl && (
              <div className="mt-1 flex flex-wrap gap-4">
                <a href={selectedRegistrar.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-indigo-700 underline">
                  Official CRS / Registrar Portal
                </a>
                {selectedRegistrar.affidavitAndFeeSourceUrl && (
                  <a href={selectedRegistrar.affidavitAndFeeSourceUrl} target="_blank" rel="noopener noreferrer" className="text-indigo-700 underline">
                    Official Affidavit &amp; Fee Rules
                  </a>
                )}
              </div>
            )}
          </div>

          <div className="sm:col-span-2 rounded-lg border border-slate-200 p-3">
            <p className="text-xs font-bold text-slate-900">Event &amp; Filing Chronology</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <input type="date" aria-label="Chronology event date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} className="rounded border border-slate-300 px-2 py-1 text-xs" />
              <input type="text" aria-label="Chronology event description" value={eventDesc} onChange={(e) => setEventDesc(e.target.value)} placeholder="Describe milestone..." className="flex-1 rounded border border-slate-300 px-2 py-1 text-xs" />
              <button type="button" onClick={handleAddTimelineEvent} className="rounded border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-100">
                Add Milestone
              </button>
            </div>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-slate-700">
              {chronology.map((c, i) => (
                <li key={`${c.date}-${i}`}>{c.date}: {c.event}</li>
              ))}
            </ul>
          </div>

          <div className="sm:col-span-2">
            {error && <p role="alert" className="mb-2 text-xs font-semibold text-red-700">{error}</p>}
            <button type="submit" disabled={submitting} className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60">
              {submitting ? 'Building Packet...' : 'Build Printable Application Packet'}
            </button>
          </div>
        </form>
      </section>

      {packet && (
        <section aria-label="Printable application packet" aria-live="polite" className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-slate-900">2. Printable Application Packet ({packet.caseId})</h2>
            <button type="button" onClick={() => typeof window !== 'undefined' && window.print?.()} className="rounded border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-100">
              Print Packet
            </button>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            Statutory Basis: {packet.classification.statutoryBasis}
            {packet.classification.delayTier ? ` • Delay Tier: ${packet.classification.delayTier} (Statutory Fee: Rs ${packet.classification.statutoryFeeINR})` : ''}
          </p>
          <div className="mt-3 rounded bg-slate-50 p-3 text-xs text-slate-800">
            <p className="font-semibold">Application Draft:</p>
            <p className="mt-1">{packet.printableApplicationDraft}</p>
          </div>
          <div className="mt-3">
            <p className="text-xs font-semibold text-slate-900">Required Evidence Checklist:</p>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-xs text-slate-700">
              {packet.evidenceChecklist.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
          <p className="mt-3 text-xs font-semibold text-amber-800">{packet.legalReviewDisclaimer}</p>
        </section>
      )}
    </main>
  );
}

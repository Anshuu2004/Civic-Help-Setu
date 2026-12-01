import { useCallback, useEffect, useState } from 'react';
import {
  WATER_BOARD_AUTHORITIES,
  generateDisputeComplaintPacket,
  hasForbiddenWaterDisputePII,
  waterMeterDisputeService
} from '../services/waterMeterDisputeService';

export default function WaterMeterDisputeWorkspace() {
  const [boardKey, setBoardKey] = useState('DJB_DELHI');
  const [authority, setAuthority] = useState(WATER_BOARD_AUTHORITIES.DJB_DELHI);
  const [readings, setReadings] = useState([]);
  const [comparison, setComparison] = useState({ hasComparison: false, anomalies: [], summary: '' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  const [readingDate, setReadingDate] = useState('2026-12-01');
  const [readingType, setReadingType] = useState('user_actual');
  const [meterValueKl, setMeterValueKl] = useState('');
  const [consumptionKl, setConsumptionKl] = useState('');
  const [billedAmountInr, setBilledAmountInr] = useState('');
  const [photoRef, setPhotoRef] = useState('');
  const [readingNotes, setReadingNotes] = useState('');
  const [readingFeedback, setReadingFeedback] = useState('');
  const [readingError, setReadingError] = useState('');

  const [disputeReason, setDisputeReason] = useState('');
  const [maskedConsumerRef, setMaskedConsumerRef] = useState('XXXX-4821');
  const [exportedPacket, setExportedPacket] = useState(null);
  const [disputeError, setDisputeError] = useState('');

  const loadLocal = useCallback((selectedBoard) => {
    return waterMeterDisputeService.getDashboardState(selectedBoard);
  }, []);

  const fetchState = useCallback(async () => {
    setLoading(true);
    setError('');

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOffline(true);
      const local = loadLocal(boardKey);
      setAuthority(local.authority);
      setReadings(local.readings);
      setComparison(local.comparison);
      setLoading(false);
      return;
    }

    try {
      const res = await fetch(`/api/water-meter-dispute?boardKey=${encodeURIComponent(boardKey)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setAuthority(data.authority || WATER_BOARD_AUTHORITIES[boardKey]);
      setReadings(Array.isArray(data.readings) ? data.readings : []);
      setComparison(data.comparison || { hasComparison: false, anomalies: [], summary: '' });
      setIsOffline(false);
    } catch {
      const local = loadLocal(boardKey);
      setAuthority(local.authority);
      setReadings(local.readings);
      setComparison(local.comparison);
      setError('Live water dispute endpoint unavailable; offline entry & local comparison active.');
    } finally {
      setLoading(false);
    }
  }, [boardKey, loadLocal]);

  useEffect(() => {
    let active = true;

    async function loadInitial() {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (active) {
          setIsOffline(true);
          const local = loadLocal(boardKey);
          setAuthority(local.authority);
          setReadings(local.readings);
          setComparison(local.comparison);
          setLoading(false);
        }
        return;
      }

      try {
        const res = await fetch(`/api/water-meter-dispute?boardKey=${encodeURIComponent(boardKey)}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (active) {
          setAuthority(data.authority || WATER_BOARD_AUTHORITIES[boardKey]);
          setReadings(Array.isArray(data.readings) ? data.readings : []);
          setComparison(data.comparison || { hasComparison: false, anomalies: [], summary: '' });
          setIsOffline(false);
          setError('');
        }
      } catch {
        if (active) {
          const local = loadLocal(boardKey);
          setAuthority(local.authority);
          setReadings(local.readings);
          setComparison(local.comparison);
          setError('Live water dispute endpoint unavailable; offline entry & local comparison active.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadInitial();
    return () => {
      active = false;
    };
  }, [boardKey, loadLocal]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onOnline = () => {
      setIsOffline(false);
      fetchState();
    };
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [fetchState]);

  const handleAddReading = async (e) => {
    e.preventDefault();
    setReadingError('');
    setReadingFeedback('');

    if (hasForbiddenWaterDisputePII({ readingNotes, photoRef })) {
      setReadingError('Rejected: Do not enter Aadhaar, PAN, OTPs, passwords, or biometrics.');
      return;
    }

    const payload = {
      boardKey,
      readingDate,
      readingType,
      meterValueKl: Number(meterValueKl),
      consumptionKl: Number(consumptionKl) || 0,
      billedAmountInr: Number(billedAmountInr) || 0,
      photoRef: photoRef.trim() || null,
      notes: readingNotes.trim()
    };

    try {
      const res = await fetch('/api/water-meter-dispute/reading', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || `HTTP ${res.status}`);
      }
      setReadingFeedback('Timestamped meter reading added to chronology.');
      setMeterValueKl('');
      setConsumptionKl('');
      setBilledAmountInr('');
      setPhotoRef('');
      setReadingNotes('');
      await fetchState();
    } catch {
      try {
        waterMeterDisputeService.addReading(payload);
        const local = loadLocal(boardKey);
        setReadings(local.readings);
        setComparison(local.comparison);
        setReadingFeedback('Saved offline in local reading chronology.');
        setMeterValueKl('');
        setConsumptionKl('');
        setBilledAmountInr('');
        setPhotoRef('');
        setReadingNotes('');
      } catch (localErr) {
        setReadingError(localErr.message);
      }
    }
  };

  const handlePreparePacket = (e) => {
    e.preventDefault();
    setDisputeError('');
    if (hasForbiddenWaterDisputePII({ disputeReason, maskedConsumerRef })) {
      setDisputeError('Rejected: Do not include Aadhaar, PAN, OTPs, or passwords.');
      return;
    }
    const packet = generateDisputeComplaintPacket({
      boardKey,
      readings,
      disputeReason,
      maskedConsumerRef
    });
    setExportedPacket(packet);
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-8" aria-label="Municipal Water-Bill Meter Reading Dispute Workspace">
      <header className="mb-6 border-b border-slate-200 pb-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">
          Water Billing &amp; Meter Inspection Support
        </p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">
          Municipal Water-Bill Meter Reading Dispute Workspace
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Log chronological meter readings, compare billing periods to flag anomalous spikes or estimated bills without
          asserting fraud, and prepare a privacy-safe complaint packet for your water board.
        </p>
      </header>

      {isOffline && (
        <div role="status" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Offline mode active: meter readings and complaint packets can still be recorded locally.
        </div>
      )}

      {error && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span>{error}</span>
          <button
            type="button"
            onClick={fetchState}
            className="rounded border border-amber-400 bg-white px-3 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            Retry live sync
          </button>
        </div>
      )}

      <section aria-label="Select municipal water board" className="mb-6 rounded-xl border border-slate-200 bg-white p-4">
        <label htmlFor="water-board-select" className="block text-xs font-semibold text-slate-700">
          Municipal Water Board
        </label>
        <select
          id="water-board-select"
          value={boardKey}
          onChange={(e) => setBoardKey(e.target.value)}
          className="mt-1 w-full max-w-md rounded-md border border-slate-300 px-3 py-2 text-sm"
        >
          {Object.values(WATER_BOARD_AUTHORITIES).map((b) => (
            <option key={b.boardKey} value={b.boardKey}>
              {b.boardName} ({b.jurisdiction})
            </option>
          ))}
        </select>

        {authority && (
          <p className="mt-2 text-xs text-slate-600">
            Status: {authority.isVerifiedRule ? `Official Tariff v${authority.tariffVersion} (Effective ${authority.effectiveDate})` : 'Unverified local rules'} &bull;{' '}
            {authority.grievanceChannel}
            {authority.sourceUrl && (
              <>
                {' '}
                &bull;{' '}
                <a href={authority.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-indigo-700 underline">
                  Official board portal
                </a>
              </>
            )}
          </p>
        )}
      </section>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          Loading meter reading chronology and billing comparison...
        </div>
      ) : (
        <div className="mb-8 grid gap-6 lg:grid-cols-2">
          <section aria-label="Meter reading chronology" className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-lg font-bold text-slate-900">Chronological Meter Readings</h2>
            {readings.length === 0 ? (
              <p className="mt-3 text-sm text-slate-600">No readings recorded yet for this board.</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {readings.map((r) => (
                  <li key={r.readingId} className="rounded-lg border border-slate-200 p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900">{r.readingDate}</span>
                      <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-semibold text-slate-700">
                        {r.readingType}
                      </span>
                    </div>
                    <p className="mt-1 text-slate-700">
                      Index: {r.meterValueKl} kL &bull; Consumption: {r.consumptionKl} kL &bull; Bill: Rs {r.billedAmountInr}
                    </p>
                    {r.notes && <p className="mt-1 text-slate-600">{r.notes}</p>}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-label="Billing period comparison and anomaly check" className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-lg font-bold text-slate-900">Billing-Period Comparison &amp; Anomaly Check</h2>
            <p className="mt-2 text-sm text-slate-700">{comparison.summary}</p>
            {comparison.anomalies?.length > 0 && (
              <ul className="mt-3 space-y-2">
                {comparison.anomalies.map((a) => (
                  <li key={a.code} className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                    <strong className="uppercase">{a.code}:</strong> {a.message}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      <section aria-label="Add timestamped meter reading" className="mb-8 rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-bold text-slate-900">Add Timestamped Meter Reading (Offline-Capable)</h2>
        <form onSubmit={handleAddReading} className="mt-4 grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="read-date" className="block text-xs font-semibold text-slate-700">Reading Date</label>
            <input id="read-date" type="date" required value={readingDate} onChange={(e) => setReadingDate(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label htmlFor="read-type" className="block text-xs font-semibold text-slate-700">Reading Source</label>
            <select id="read-type" value={readingType} onChange={(e) => setReadingType(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
              <option value="user_actual">Citizen Observed Meter Read</option>
              <option value="billed_actual">Official Bill (Actual Read)</option>
              <option value="billed_estimated">Official Bill (Estimated)</option>
            </select>
          </div>
          <div>
            <label htmlFor="read-index" className="block text-xs font-semibold text-slate-700">Meter Index (kL)</label>
            <input id="read-index" type="number" min="0" required value={meterValueKl} onChange={(e) => setMeterValueKl(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label htmlFor="read-cons" className="block text-xs font-semibold text-slate-700">Period Consumption (kL)</label>
            <input id="read-cons" type="number" min="0" value={consumptionKl} onChange={(e) => setConsumptionKl(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label htmlFor="read-bill" className="block text-xs font-semibold text-slate-700">Billed Amount (Rs)</label>
            <input id="read-bill" type="number" min="0" value={billedAmountInr} onChange={(e) => setBilledAmountInr(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label htmlFor="read-photo" className="block text-xs font-semibold text-slate-700">Meter Photo Reference (optional)</label>
            <input id="read-photo" type="text" value={photoRef} onChange={(e) => setPhotoRef(e.target.value)} placeholder="local-ref:meter-dec-01" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div className="sm:col-span-3">
            <label htmlFor="read-notes" className="block text-xs font-semibold text-slate-700">Notes (address/account IDs auto-redacted)</label>
            <input id="read-notes" type="text" value={readingNotes} onChange={(e) => setReadingNotes(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div className="sm:col-span-3">
            {readingError && <p role="alert" className="mb-2 text-xs font-semibold text-red-700">{readingError}</p>}
            {readingFeedback && <p role="status" className="mb-2 text-xs font-semibold text-emerald-700">{readingFeedback}</p>}
            <button type="submit" className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800">
              Add Reading to Chronology
            </button>
          </div>
        </form>
      </section>

      <section aria-label="Export authority complaint packet" className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-bold text-slate-900">Prepare &amp; Export Inspection Complaint Packet</h2>
        <form onSubmit={handlePreparePacket} className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="masked-ref" className="block text-xs font-semibold text-slate-700">Masked Consumer Reference (e.g. XXXX-4821)</label>
            <input id="masked-ref" type="text" value={maskedConsumerRef} onChange={(e) => setMaskedConsumerRef(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label htmlFor="dispute-reason" className="block text-xs font-semibold text-slate-700">Inspection Request Summary</label>
            <input id="dispute-reason" type="text" required minLength={10} value={disputeReason} onChange={(e) => setDisputeReason(e.target.value)} placeholder="e.g. Estimated bill spike despite normal household occupancy" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div className="sm:col-span-2">
            {disputeError && <p role="alert" className="mb-2 text-xs font-semibold text-red-700">{disputeError}</p>}
            <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800">
              Generate Complaint Packet
            </button>
          </div>
        </form>

        {exportedPacket && (
          <pre className="mt-4 overflow-x-auto rounded-lg bg-slate-900 p-4 text-xs text-slate-100">
            {JSON.stringify(exportedPacket, null, 2)}
          </pre>
        )}
      </section>
    </main>
  );
}

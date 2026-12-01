import { useEffect, useState } from 'react';
import {
  MUNICIPAL_RATE_SCHEDULES,
  generateObjectionDossier,
  hasForbiddenPropertyTaxPII
} from '../services/propertyTaxObjectionCalculatorService';

export default function PropertyTaxObjectionWorkspace() {
  const [jurisdictionId, setJurisdictionId] = useState('IN-DL-MCD');
  const [coveredAreaSqM, setCoveredAreaSqM] = useState('85');
  const [occupancyType, setOccupancyType] = useState('self_occupied');
  const [buildingAgeYears, setBuildingAgeYears] = useState('12');
  const [assessedAnnualTaxInr, setAssessedAnnualTaxInr] = useState('3400');
  const [earlyPaymentEligible, setEarlyPaymentEligible] = useState(true);
  const [seniorCitizenEligible, setSeniorCitizenEligible] = useState(false);
  const [maskedPropertyRef, setMaskedPropertyRef] = useState('UPIC-XXXX-1042');
  const [objectionReason, setObjectionReason] = useState('');

  const [dossier, setDossier] = useState(null);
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

  const selectedRule = MUNICIPAL_RATE_SCHEDULES[jurisdictionId] || MUNICIPAL_RATE_SCHEDULES['IN-UNVERIFIED'];

  const handleCalculate = async (e) => {
    e.preventDefault();
    setError('');

    if (hasForbiddenPropertyTaxPII({ maskedPropertyRef, objectionReason })) {
      setError('Rejected: Do not enter Aadhaar, PAN, OTPs, passwords, or biometric details.');
      return;
    }

    const payload = {
      jurisdictionId,
      coveredAreaSqM: Number(coveredAreaSqM),
      occupancyType,
      buildingAgeYears: Number(buildingAgeYears) || 0,
      assessedAnnualTaxInr: Number(assessedAnnualTaxInr) || 0,
      earlyPaymentEligible,
      seniorCitizenEligible,
      maskedPropertyRef: maskedPropertyRef.trim(),
      objectionReason: objectionReason.trim()
    };

    setSubmitting(true);
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        throw new Error('offline');
      }
      const res = await fetch('/api/property-tax-objection/calculate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || `HTTP ${res.status}`);
      }
      const data = await res.json();
      setDossier(data.dossier);
    } catch {
      try {
        const localDossier = generateObjectionDossier(payload);
        setDossier(localDossier);
      } catch (localErr) {
        setError(localErr.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-8" aria-label="Property-Tax Assessment Objection and Rebate Calculator">
      <header className="mb-6 border-b border-slate-200 pb-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">
          Municipality-Configurable Tax Explainer &amp; Objection Dossier
        </p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">
          Property-Tax Assessment Objection &amp; Rebate Calculator
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Break down user-entered assessment values using published municipal rates, inspect rule sources and effective
          dates, flag missing rate data, and generate an evidence checklist and objection draft.
        </p>
      </header>

      {isOffline && (
        <div role="status" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Offline mode active: calculations and objection dossiers run locally using cached published municipal rules.
        </div>
      )}

      <section aria-label="Municipality rule provenance" className="mb-6 rounded-xl border border-slate-200 bg-white p-4">
        <label htmlFor="tax-municipality" className="block text-xs font-semibold text-slate-700">
          Municipality / Urban Local Body
        </label>
        <select
          id="tax-municipality"
          value={jurisdictionId}
          onChange={(e) => setJurisdictionId(e.target.value)}
          className="mt-1 w-full max-w-md rounded-md border border-slate-300 px-3 py-2 text-sm"
        >
          {Object.values(MUNICIPAL_RATE_SCHEDULES).map((r) => (
            <option key={r.jurisdictionId} value={r.jurisdictionId}>
              {r.municipality} ({r.jurisdictionId})
            </option>
          ))}
        </select>

        <div className="mt-2 text-xs text-slate-600">
          {selectedRule.isVerifiedRule ? (
            <p>
              <span className="font-semibold text-blue-800">Official Published Rule:</span>{' '}
              {selectedRule.assessmentSystem} &bull; Effective {selectedRule.effectiveDate} &bull;{' '}
              <a href={selectedRule.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-indigo-700 underline">
                Official Municipal Portal
              </a>
            </p>
          ) : (
            <p className="font-semibold text-amber-800">
              Unverified / Missing Rate Data: Published rates are not available for this local body.
            </p>
          )}
        </div>
      </section>

      <section aria-label="Assessment input form" className="mb-8 rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-bold text-slate-900">Enter Assessment Details (Citizen-Entered Values)</h2>
        <form onSubmit={handleCalculate} className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="tax-area" className="block text-xs font-semibold text-slate-700">Covered Area (sq.m)</label>
            <input id="tax-area" type="number" min="0.1" step="0.1" required value={coveredAreaSqM} onChange={(e) => setCoveredAreaSqM(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label htmlFor="tax-occupancy" className="block text-xs font-semibold text-slate-700">Occupancy Type</label>
            <select id="tax-occupancy" value={occupancyType} onChange={(e) => setOccupancyType(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
              <option value="self_occupied">Self-Occupied Residential</option>
              <option value="rented_residential">Rented Residential</option>
              <option value="commercial">Commercial</option>
            </select>
          </div>
          <div>
            <label htmlFor="tax-age" className="block text-xs font-semibold text-slate-700">Building Age (years)</label>
            <input id="tax-age" type="number" min="0" max="150" value={buildingAgeYears} onChange={(e) => setBuildingAgeYears(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label htmlFor="tax-notice" className="block text-xs font-semibold text-slate-700">Notice Demand Amount (Rs)</label>
            <input id="tax-notice" type="number" min="0" value={assessedAnnualTaxInr} onChange={(e) => setAssessedAnnualTaxInr(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label htmlFor="tax-prop-ref" className="block text-xs font-semibold text-slate-700">Masked Property Ref (e.g. UPIC-XXXX)</label>
            <input id="tax-prop-ref" type="text" value={maskedPropertyRef} onChange={(e) => setMaskedPropertyRef(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label htmlFor="tax-reason" className="block text-xs font-semibold text-slate-700">Objection Ground (optional)</label>
            <input id="tax-reason" type="text" value={objectionReason} onChange={(e) => setObjectionReason(e.target.value)} placeholder="e.g. Commercial multiplier applied to self-occupied flat" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>

          <div className="flex items-center gap-4 sm:col-span-2 lg:col-span-3">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700">
              <input type="checkbox" checked={earlyPaymentEligible} onChange={(e) => setEarlyPaymentEligible(e.target.checked)} />
              Early-bird full payment rebate window
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700">
              <input type="checkbox" checked={seniorCitizenEligible} onChange={(e) => setSeniorCitizenEligible(e.target.checked)} />
              Senior citizen / women / specially-abled rebate
            </label>
          </div>

          <div className="sm:col-span-2 lg:col-span-3">
            {error && <p role="alert" className="mb-2 text-xs font-semibold text-red-700">{error}</p>}
            <button type="submit" disabled={submitting} className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60">
              {submitting ? 'Calculating...' : 'Calculate Breakdown & Generate Objection Dossier'}
            </button>
          </div>
        </form>
      </section>

      {dossier && (
        <section aria-label="Assessment breakdown and objection dossier" aria-live="polite" className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-lg font-bold text-slate-900">Assessment Breakdown &amp; Objection Dossier</h2>
          {dossier.calculation.missingRateData ? (
            <p className="mt-2 rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              {dossier.calculation.message}
            </p>
          ) : (
            <dl className="mt-3 grid gap-3 text-xs sm:grid-cols-3">
              <div className="rounded bg-slate-50 p-3">
                <dt className="text-slate-500">Base Valuation</dt>
                <dd className="text-base font-bold text-slate-900">Rs {dossier.calculation.breakdown.baseValuation}</dd>
              </div>
              <div className="rounded bg-slate-50 p-3">
                <dt className="text-slate-500">Net Estimated Tax (after {dossier.calculation.breakdown.cappedRebatePercent}% rebate)</dt>
                <dd className="text-base font-bold text-slate-900">Rs {dossier.calculation.breakdown.netEstimatedTax}</dd>
              </div>
              <div className="rounded bg-slate-50 p-3">
                <dt className="text-slate-500">Variance vs. Notice Demand</dt>
                <dd className="text-base font-bold text-slate-900">Rs {dossier.calculation.breakdown.varianceFromNoticeInr}</dd>
              </div>
            </dl>
          )}

          <div className="mt-4">
            <h3 className="text-sm font-bold text-slate-900">Draft Objection Text</h3>
            <p className="mt-1 rounded bg-slate-50 p-3 text-xs text-slate-800">{dossier.objectionDraft}</p>
          </div>

          <div className="mt-4">
            <h3 className="text-sm font-bold text-slate-900">Evidence Checklist</h3>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-xs text-slate-700">
              {dossier.evidenceChecklist.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </section>
      )}
    </main>
  );
}

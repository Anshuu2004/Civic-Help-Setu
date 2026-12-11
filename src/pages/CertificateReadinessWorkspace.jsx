import { useEffect, useState } from 'react';
import {
  CERTIFICATE_JURISDICTIONS,
  CERTIFICATE_TYPES,
  certificateReadinessService
} from '../services/certificateReadinessService';

export default function CertificateReadinessWorkspace() {
  const [certificateType, setCertificateType] = useState('income');
  const [jurisdictionId, setJurisdictionId] = useState('IN-DL');
  const [circumstances, setCircumstances] = useState({
    isRentedResidence: false,
    isMinor: false,
    isDelayedOver1Year: false,
    isMarriedWoman: false
  });
  const [answers, setAnswers] = useState({});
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

  const result = certificateReadinessService.evaluateCertificateReadiness({
    certificateType,
    jurisdictionId,
    circumstances,
    answers
  });

  const handleToggleCircumstance = (key) => {
    setCircumstances((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleAnswer = (qId, val) => {
    setAnswers((prev) => ({ ...prev, [qId]: val }));
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-8" aria-label="Unified Government Certificate Application Readiness Checker">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">
            File-Free Pre-Flight Document Checker
          </p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">
            Unified Government Certificate Application Readiness Checker
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Verify jurisdiction-specific and conditional document requirements for Birth, Death, Income, Domicile,
            Caste, and Residence certificates without uploading files or sharing Aadhaar/OTP credentials.
          </p>
          <p className="mt-2 text-sm">
            <a className="font-semibold text-indigo-700 underline" href="/form-ocr-review?form=certificate-application">
              Already filled in a certificate form? Check the details read from it, correct them and send them to this checker.
            </a>
          </p>
        </div>

        <button
          type="button"
          onClick={() => typeof window !== 'undefined' && window.print?.()}
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-100"
        >
          Print Checklist
        </button>
      </header>

      {isOffline && (
        <div role="status" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Offline mode active: readiness rules and printable checklist remain available locally.
        </div>
      )}

      <section aria-label="Select certificate type, jurisdiction, and applicant circumstances" className="mb-8 rounded-xl border border-slate-200 bg-white p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="cert-type" className="block text-xs font-semibold text-slate-700">Certificate Type</label>
            <select
              id="cert-type"
              value={certificateType}
              onChange={(e) => {
                setCertificateType(e.target.value);
                setAnswers({});
              }}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              {CERTIFICATE_TYPES.map((t) => (
                <option key={t.id} value={t.id}>{t.label}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="cert-jurisdiction" className="block text-xs font-semibold text-slate-700">State / Jurisdiction</label>
            <select
              id="cert-jurisdiction"
              value={jurisdictionId}
              onChange={(e) => {
                setJurisdictionId(e.target.value);
                setAnswers({});
              }}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              {CERTIFICATE_JURISDICTIONS.map((j) => (
                <option key={j.id} value={j.id}>{j.label}</option>
              ))}
            </select>
          </div>
        </div>

        <fieldset className="mt-4">
          <legend className="text-xs font-semibold text-slate-700">Conditional Applicant Circumstances</legend>
          <div className="mt-2 flex flex-wrap gap-4 text-xs text-slate-700">
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" checked={circumstances.isRentedResidence} onChange={() => handleToggleCircumstance('isRentedResidence')} />
              Rented residence
            </label>
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" checked={circumstances.isMinor} onChange={() => handleToggleCircumstance('isMinor')} />
              Applicant is a minor
            </label>
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" checked={circumstances.isDelayedOver1Year} onChange={() => handleToggleCircumstance('isDelayedOver1Year')} />
              Delayed registration (&gt; 1 year)
            </label>
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" checked={circumstances.isMarriedWoman} onChange={() => handleToggleCircumstance('isMarriedWoman')} />
              Married woman (pre-marriage caste proof)
            </label>
          </div>
        </fieldset>

        <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
          {result.isVerifiedRule ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong className="text-blue-800">Official Rule:</strong> {result.rule.name} &bull; Effective {result.rule.effectiveDate}
              </span>
              {result.rule.sourceUrl && (
                <a href={result.rule.sourceUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-indigo-700 underline">
                  Official Department Source
                </a>
              )}
            </div>
          ) : (
            <p className="font-semibold text-amber-800">
              Unverified / Unknown Jurisdiction Rule: {result.rule.message}
            </p>
          )}
        </div>
      </section>

      {result.isVerifiedRule && (
        <section aria-label="File-free readiness checklist" aria-live="polite" className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-slate-900">File-Free Readiness Checklist</h2>
            <span className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-800">
              Status: {result.evaluation.status} ({result.evaluation.score}%)
            </span>
          </div>

          <ul className="mt-4 space-y-3">
            {result.questionnaire.questions.map((q) => (
              <li key={q.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                <p className="font-semibold text-slate-900">{q.prompt}</p>
                <div className="mt-2 flex flex-wrap gap-3">
                  {q.options.map((opt) => (
                    <label key={opt.value} className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700">
                      <input
                        type="radio"
                        name={q.id}
                        value={opt.value}
                        checked={answers[q.id] === opt.value}
                        onChange={() => handleAnswer(q.id, opt.value)}
                      />
                      {opt.label}
                    </label>
                  ))}
                </div>
              </li>
            ))}
          </ul>

          <p className="mt-4 text-xs text-slate-600">{result.evaluation.disclaimer}</p>
        </section>
      )}
    </main>
  );
}

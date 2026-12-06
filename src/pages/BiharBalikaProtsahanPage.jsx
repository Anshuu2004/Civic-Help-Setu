import { useState } from 'react';
import {
  BIHAR_COMMON_MISMATCH_ISSUES,
  BIHAR_ELIGIBILITY_AND_VERIFICATION,
  BIHAR_PROTSAHAN_CYCLES,
  BIHAR_PROTSAHAN_PROVENANCE,
  SEPARATE_BIHAR_SUPPORT_CATEGORIES,
  buildPrintableHindiChecklist
} from '../services/biharBalikaProtsahanService';

export default function BiharBalikaProtsahanPage({ initialLanguage = 'en' }) {
  const [language, setLanguage] = useState(initialLanguage === 'hi' ? 'hi' : 'en');
  const [printNotice, setPrintNotice] = useState('');

  const checklist = buildPrintableHindiChecklist(language);

  function handlePrintChecklist() {
    try {
      if (typeof window !== 'undefined' && typeof window.print === 'function') {
        window.print();
        setPrintNotice('Print dialog opened.');
        return;
      }
    } catch {
      // Fall through to manual print guidance
    }
    setPrintNotice('Automatic print unavailable. Press Ctrl+P (or Cmd+P) to print this checklist.');
  }

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 text-slate-900 dark:text-slate-100">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
            {BIHAR_PROTSAHAN_PROVENANCE.state} · {BIHAR_PROTSAHAN_PROVENANCE.administeringDepartment}
          </p>
          <h1 className="mt-1 text-2xl font-bold">
            {BIHAR_PROTSAHAN_PROVENANCE.schemeName}
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Academic Year {BIHAR_PROTSAHAN_PROVENANCE.academicYear} · Last verified:{' '}
            <time dateTime={BIHAR_PROTSAHAN_PROVENANCE.lastVerified}>
              {BIHAR_PROTSAHAN_PROVENANCE.lastVerified}
            </time>
          </p>
        </div>

        <div className="print:hidden flex gap-2" role="group" aria-label="Guide language">
          <button
            type="button"
            aria-pressed={language === 'en'}
            onClick={() => setLanguage('en')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
              language === 'en' ? 'bg-blue-700 text-white' : 'border border-slate-300 dark:border-slate-600'
            }`}
          >
            English
          </button>
          <button
            type="button"
            aria-pressed={language === 'hi'}
            onClick={() => setLanguage('hi')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
              language === 'hi' ? 'bg-blue-700 text-white' : 'border border-slate-300 dark:border-slate-600'
            }`}
          >
            हिन्दी (Hindi)
          </button>
        </div>
      </header>

      <div
        role="note"
        className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
      >
        <strong>Important:</strong> {BIHAR_PROTSAHAN_PROVENANCE.disclaimer}
      </div>

      <section aria-labelledby="cycles-heading" className="mb-8">
        <h2 id="cycles-heading" className="text-lg font-semibold">
          1. Current vs Historical Application Cycles
        </h2>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          {BIHAR_PROTSAHAN_CYCLES.map((cycle) => (
            <article
              key={cycle.academicYear}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold">AY {cycle.academicYear}</span>
                <span
                  className={`rounded px-2 py-0.5 text-[11px] font-semibold uppercase ${
                    cycle.status === 'active'
                      ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200'
                      : 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-200'
                  }`}
                >
                  {cycle.status}
                </span>
              </div>
              <h3 className="mt-2 text-sm font-semibold">{cycle.label}</h3>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{cycle.note}</p>
            </article>
          ))}
        </div>
      </section>

      <section
        aria-labelledby="verification-heading"
        className="mb-8 rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900"
      >
        <h2 id="verification-heading" className="text-lg font-semibold">
          2. Eligibility &amp; Board Result Verification (No Private Credentials Collected)
        </h2>
        <p className="mt-2 text-sm text-slate-700 dark:text-slate-300">
          {BIHAR_ELIGIBILITY_AND_VERIFICATION.eligibilitySummary[language]}
        </p>
        <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm">
          {BIHAR_ELIGIBILITY_AND_VERIFICATION.boardVerificationSteps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <p className="mt-3 text-xs font-medium text-blue-800 dark:text-blue-300">
          Payment Status Route: {BIHAR_ELIGIBILITY_AND_VERIFICATION.paymentStatusRoute}
        </p>
      </section>

      <section aria-labelledby="separation-heading" className="mb-8">
        <h2 id="separation-heading" className="text-lg font-semibold">
          3. Separate Student Support Categories (Incentives vs Post-Matric Scholarships)
        </h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {SEPARATE_BIHAR_SUPPORT_CATEGORIES.map((item) => (
            <article
              key={item.id}
              className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs dark:border-slate-700 dark:bg-slate-800/60"
            >
              <h3 className="font-bold">{item.category}</h3>
              <p className="mt-1 font-medium text-slate-700 dark:text-slate-200">{item.example}</p>
              <p className="mt-1 text-slate-600 dark:text-slate-400">{item.note}</p>
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby="mismatch-heading" className="mb-8">
        <h2 id="mismatch-heading" className="text-lg font-semibold">
          4. Common Data-Mismatch Troubleshooting
        </h2>
        <ul className="mt-3 space-y-2 text-sm">
          {BIHAR_COMMON_MISMATCH_ISSUES.map((item) => (
            <li key={item.id} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
              <div className="font-semibold">{item.issue}</div>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{item.guidance}</p>
            </li>
          ))}
        </ul>
      </section>

      <section
        aria-labelledby="checklist-heading"
        className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="checklist-heading" className="text-base font-semibold">
            {checklist.title}
          </h2>
          <button
            type="button"
            onClick={handlePrintChecklist}
            className="print:hidden rounded-md bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
          >
            Print Checklist
          </button>
        </div>
        {printNotice && (
          <p role="status" aria-live="polite" className="mt-2 text-xs text-slate-600 dark:text-slate-300">
            {printNotice}
          </p>
        )}
        <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-xs sm:text-sm">
          {checklist.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ol>
      </section>
    </main>
  );
}

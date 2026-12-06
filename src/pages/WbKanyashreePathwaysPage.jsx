import { useState } from 'react';
import {
  KANYASHREE_COMMON_ISSUES,
  KANYASHREE_PROVENANCE,
  KANYASHREE_TIERS,
  SEPARATE_SUPPORT_CATEGORIES,
  buildPrintableKanyashreeChecklist
} from '../services/wbKanyashreePathwaysService';

export default function WbKanyashreePathwaysPage({ initialLanguage = 'en', initialTier = 'k1' }) {
  const [language, setLanguage] = useState(initialLanguage === 'bn' ? 'bn' : 'en');
  const [selectedTierId, setSelectedTierId] = useState(initialTier);
  const [printNotice, setPrintNotice] = useState('');

  const checklist = buildPrintableKanyashreeChecklist(selectedTierId);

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
            West Bengal · Academic Year {KANYASHREE_PROVENANCE.academicYear}
          </p>
          <h1 className="mt-1 text-2xl font-bold">
            Kanyashree K1 / K2 / K3 Pathways &amp; Higher-Education Continuity
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Last verified: <time dateTime={KANYASHREE_PROVENANCE.lastVerified}>{KANYASHREE_PROVENANCE.lastVerified}</time>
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
            aria-pressed={language === 'bn'}
            onClick={() => setLanguage('bn')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
              language === 'bn' ? 'bg-blue-700 text-white' : 'border border-slate-300 dark:border-slate-600'
            }`}
          >
            বাংলা (Bengali)
          </button>
        </div>
      </header>

      <div
        role="note"
        className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
      >
        <strong>Important:</strong> {KANYASHREE_PROVENANCE.disclaimer}
      </div>

      <section aria-labelledby="tiers-heading" className="mb-8">
        <h2 id="tiers-heading" className="text-lg font-semibold">
          1. K1, K2 &amp; K3 Study-Stage Timeline (Distinct Rules)
        </h2>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          {KANYASHREE_TIERS.map((tier) => (
            <article
              key={tier.id}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded bg-blue-100 px-2 py-0.5 text-xs font-bold text-blue-900 dark:bg-blue-900/40 dark:text-blue-200">
                    {tier.code}
                  </span>
                  <span className="text-[11px] text-slate-500">AY {tier.academicYear}</span>
                </div>
                <h3 className="mt-2 text-sm font-bold">{tier.title}</h3>
                <p className="mt-1 text-xs text-slate-700 dark:text-slate-300">
                  {tier.bilingualSummary[language]}
                </p>
                <dl className="mt-3 space-y-1.5 text-xs">
                  <div>
                    <dt className="font-semibold">Age Rule:</dt>
                    <dd className="text-slate-600 dark:text-slate-400">{tier.ageRule}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold">Education:</dt>
                    <dd className="text-slate-600 dark:text-slate-400">{tier.educationRule}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold">Benefit:</dt>
                    <dd className="text-slate-600 dark:text-slate-400">{tier.benefitSummary}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold">Department:</dt>
                    <dd className="text-slate-600 dark:text-slate-400">{tier.administeringDepartment}</dd>
                  </div>
                </dl>
              </div>
              <div className="mt-3 border-t border-slate-200 pt-2 text-[11px] dark:border-slate-700">
                <a
                  href={tier.officialSourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="break-all text-blue-700 underline dark:text-blue-300"
                >
                  {tier.officialSourceUrl}
                </a>
                <div className="text-slate-500">Verified: {tier.lastVerified}</div>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby="separation-heading" className="mb-8">
        <h2 id="separation-heading" className="text-lg font-semibold">
          2. Separate Student Support Categories (Not Interchangeable)
        </h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {SEPARATE_SUPPORT_CATEGORIES.map((item) => (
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

      <section aria-labelledby="issues-heading" className="mb-8">
        <h2 id="issues-heading" className="text-lg font-semibold">
          3. Common Application Issues &amp; Official Support Routes
        </h2>
        <ul className="mt-3 space-y-2 text-sm">
          {KANYASHREE_COMMON_ISSUES.map((item) => (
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
          <div className="print:hidden flex flex-wrap items-center gap-2">
            <label htmlFor="kanyashree-tier-select" className="text-xs font-medium">
              Stage:
            </label>
            <select
              id="kanyashree-tier-select"
              value={selectedTierId}
              onChange={(e) => setSelectedTierId(e.target.value)}
              className="rounded border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-600 dark:bg-slate-800"
            >
              {KANYASHREE_TIERS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.code}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handlePrintChecklist}
              className="rounded-md bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
            >
              Print Checklist
            </button>
          </div>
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

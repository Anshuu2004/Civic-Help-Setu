import { useMemo, useState } from 'react';
import {
  MP_BIRTH_CORRECTION_PROVENANCE,
  MP_CORRECTION_CATEGORIES,
  MP_OFFICIAL_SOURCES,
  MP_REGISTRAR_ROUTES,
  buildMpBirthCorrectionGuidance
} from '../services/mpBirthCorrectionGuideService';

export default function MpBirthCorrectionGuidePage({
  initialLocality = 'urban',
  initialCategory = 'clerical_spelling',
  initialHasExisting = true,
  initialNote = ''
}) {
  const [localityType, setLocalityType] = useState(initialLocality);
  const [categoryId, setCategoryId] = useState(initialCategory);
  const [hasExistingRegistration, setHasExistingRegistration] = useState(initialHasExisting);
  const [optionalNote, setOptionalNote] = useState(initialNote);

  const guidance = useMemo(
    () =>
      buildMpBirthCorrectionGuidance({
        localityType,
        categoryId,
        hasExistingRegistration,
        optionalNote
      }),
    [localityType, categoryId, hasExistingRegistration, optionalNote]
  );

  return (
    <main className="mx-auto max-w-4xl px-4 py-8 text-slate-900 dark:text-slate-100">
      <header className="mb-6">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
          Madhya Pradesh Civil Registration Guide
        </p>
        <h1 className="mt-1 text-2xl font-bold">
          Madhya Pradesh Birth Registration Correction Guide
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          {MP_BIRTH_CORRECTION_PROVENANCE.statute} · Last verified:{' '}
          <time dateTime={MP_BIRTH_CORRECTION_PROVENANCE.lastVerified}>
            {MP_BIRTH_CORRECTION_PROVENANCE.lastVerified}
          </time>
        </p>
      </header>

      <div
        role="note"
        className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
      >
        <strong>Important:</strong> {MP_BIRTH_CORRECTION_PROVENANCE.disclaimer} Do not enter Aadhaar numbers, PAN, passwords, OTPs, full bank details, or medical diagnoses.
      </div>

      <section
        aria-labelledby="mp-route-selector-heading"
        className="mb-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900"
      >
        <h2 id="mp-route-selector-heading" className="text-base font-semibold">
          Identify Your Registrar &amp; Correction Type
        </h2>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="mp-locality-select" className="block text-xs font-semibold">
              Place of Birth Jurisdiction
            </label>
            <select
              id="mp-locality-select"
              value={localityType}
              onChange={(e) => setLocalityType(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-800"
            >
              {Object.values(MP_REGISTRAR_ROUTES).map((route) => (
                <option key={route.id} value={route.id}>
                  {route.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="mp-category-select" className="block text-xs font-semibold">
              Requested Correction Category
            </label>
            <select
              id="mp-category-select"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-800"
            >
              {MP_CORRECTION_CATEGORIES.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <fieldset className="mt-4">
          <legend className="text-xs font-semibold">
            Is this birth already recorded in an existing register?
          </legend>
          <div className="mt-2 flex flex-wrap gap-4 text-xs">
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="mp-existing-reg"
                checked={hasExistingRegistration === true}
                onChange={() => setHasExistingRegistration(true)}
              />
              <span>Yes — Existing entry needs correction (Section 15)</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="mp-existing-reg"
                checked={hasExistingRegistration === false}
                onChange={() => setHasExistingRegistration(false)}
              />
              <span>No — Never registered (Delayed Registration, Section 13)</span>
            </label>
          </div>
        </fieldset>

        <div className="mt-4">
          <label htmlFor="mp-optional-note" className="block text-xs font-semibold">
            Optional Non-Sensitive Preparation Note (Local Only)
          </label>
          <input
            id="mp-optional-note"
            type="text"
            maxLength={160}
            value={optionalNote}
            onChange={(e) => setOptionalNote(e.target.value)}
            placeholder="e.g. Confirming ward office hours before visiting"
            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-800"
          />
        </div>
      </section>

      {!guidance.ok ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-300 bg-rose-50 p-5 text-sm text-rose-900 dark:border-rose-700 dark:bg-rose-950/40 dark:text-rose-200"
        >
          <p className="font-semibold">Input Blocked for Privacy / Validation</p>
          <p className="mt-1">{guidance.message}</p>
        </div>
      ) : guidance.mode === 'delayed_registration_redirect' ? (
        <section
          role="status"
          aria-live="polite"
          className="space-y-4 rounded-xl border border-blue-300 bg-blue-50/70 p-5 dark:border-blue-700 dark:bg-blue-950/30"
        >
          <h2 className="text-lg font-semibold">Delayed Registration Required (Section 13)</h2>
          <p className="text-sm">{guidance.notice}</p>
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide">Next Steps</h3>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
              {guidance.followUpOptions.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ul>
          </div>
        </section>
      ) : (
        <div className="space-y-6">
          <section
            aria-labelledby="mp-authority-heading"
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900"
          >
            <h2 id="mp-authority-heading" className="text-lg font-semibold">
              Competent Registrar &amp; Route
            </h2>
            <p className="mt-1 text-sm font-medium">{guidance.route.responsibleAuthority}</p>
            <p className="text-xs text-slate-600 dark:text-slate-400">{guidance.route.department}</p>
            <p className="mt-2 rounded bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              {guidance.route.localitySpecificNote}
            </p>

            <h3 className="mt-4 text-sm font-semibold">Steps</h3>
            <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm">
              {guidance.route.routeSteps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </section>

          <section
            aria-labelledby="mp-docs-heading"
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900"
          >
            <h2 id="mp-docs-heading" className="text-lg font-semibold">
              {guidance.category.label}
            </h2>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              Legal basis: {guidance.category.legalBasis} · {guidance.category.distinctionNote}
            </p>

            <h3 className="mt-4 text-sm font-semibold">Conditional Supporting Documents</h3>
            <ul className="mt-2 space-y-2 text-sm">
              {guidance.category.conditionalDocuments.map((doc) => (
                <li
                  key={doc.label}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 px-3 py-2 dark:border-slate-700"
                >
                  <span>{doc.label}</span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium uppercase text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    {doc.status}
                  </span>
                </li>
              ))}
            </ul>

            <h3 className="mt-4 text-sm font-semibold">Fee Guidance</h3>
            <p className="mt-1 text-xs text-amber-900 dark:text-amber-200">
              {guidance.category.feeGuidance}
            </p>

            <h3 className="mt-4 text-sm font-semibold">Follow-Up Options</h3>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
              {guidance.followUpOptions.map((opt) => (
                <li key={opt}>{opt}</li>
              ))}
            </ul>
          </section>
        </div>
      )}

      <section
        aria-labelledby="mp-sources-heading"
        className="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900"
      >
        <h2 id="mp-sources-heading" className="text-base font-semibold">
          Official Sources
        </h2>
        <ul className="mt-3 space-y-2 text-xs">
          {MP_OFFICIAL_SOURCES.map((src) => (
            <li key={src.id} className="rounded border border-slate-200 p-3 dark:border-slate-700">
              <div className="font-semibold">{src.name}</div>
              <a
                href={src.url}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-0.5 block break-all text-blue-700 underline dark:text-blue-300"
              >
                {src.url}
              </a>
              <div className="mt-0.5 text-slate-500">
                {src.scope} · Last verified: {src.lastVerified}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}


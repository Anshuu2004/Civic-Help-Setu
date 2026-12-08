import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { getAllServices } from '../services/serviceCatalog';
import {
  MAX_COMPARED_JURISDICTIONS,
  NO_ELIGIBILITY_DISCLAIMER,
  buildJurisdictionComparison
} from '../services/jurisdictionRequirementComparisonService';

function loadCatalogSafely() {
  try {
    const items = getAllServices();
    return { services: Array.isArray(items) ? items : [], error: '' };
  } catch {
    return { services: [], error: 'Unable to load civic service records right now.' };
  }
}

export default function JurisdictionRequirementComparisonPage({
  initialServices = null,
  initialSelectedIds = null
}) {
  const [catalogState, setCatalogState] = useState(() =>
    Array.isArray(initialServices)
      ? { services: initialServices, error: '' }
      : loadCatalogSafely()
  );

  const [selectedIds, setSelectedIds] = useState(() => {
    if (Array.isArray(initialSelectedIds)) return initialSelectedIds;
    return catalogState.services.slice(0, 2).map((s) => s.id);
  });

  const comparison = useMemo(
    () => buildJurisdictionComparison(catalogState.services, selectedIds),
    [catalogState.services, selectedIds]
  );

  function toggleSelection(id) {
    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        return prev.filter((item) => item !== id);
      }
      if (prev.length >= MAX_COMPARED_JURISDICTIONS) {
        return prev;
      }
      return [...prev, id];
    });
  }

  function handleRetryCatalog() {
    const next = loadCatalogSafely();
    setCatalogState(next);
    if (next.services.length > 0 && selectedIds.length === 0) {
      setSelectedIds(next.services.slice(0, 2).map((s) => s.id));
    }
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 text-slate-900 dark:text-slate-100">
      <header className="mb-6">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
          Cross-Jurisdiction Reference
        </p>
        <h1 className="mt-1 text-2xl font-bold">Compare Service Requirements Across Jurisdictions</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Compare verified public service records side by side across states or districts (up to {MAX_COMPARED_JURISDICTIONS} records).
        </p>
      </header>

      <div
        role="note"
        className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
      >
        {NO_ELIGIBILITY_DISCLAIMER}
      </div>

      {catalogState.error ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-300 bg-rose-50 p-5 text-sm text-rose-900 dark:border-rose-700 dark:bg-rose-950/40 dark:text-rose-200"
        >
          <p className="font-semibold">{catalogState.error}</p>
          <button
            type="button"
            onClick={handleRetryCatalog}
            className="mt-3 rounded-md bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800"
          >
            Retry Loading Records
          </button>
        </div>
      ) : (
        <>
          <section
            aria-labelledby="select-services-heading"
            className="mb-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="select-services-heading" className="text-sm font-semibold">
                Select Service Records to Compare ({selectedIds.length}/{MAX_COMPARED_JURISDICTIONS})
              </h2>
              {selectedIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="text-xs font-medium text-blue-700 underline dark:text-blue-300"
                >
                  Clear Selection
                </button>
              )}
            </div>
            <div className="mt-3 grid max-h-48 gap-2 overflow-y-auto sm:grid-cols-2 md:grid-cols-3">
              {catalogState.services.map((svc) => {
                const checked = selectedIds.includes(svc.id);
                const disabled = !checked && selectedIds.length >= MAX_COMPARED_JURISDICTIONS;
                return (
                  <label
                    key={svc.id}
                    className={`flex items-start gap-2 rounded-md border p-2 text-xs ${
                      checked
                        ? 'border-blue-500 bg-blue-50/60 dark:border-blue-400 dark:bg-blue-950/30'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={disabled}
                      onChange={() => toggleSelection(svc.id)}
                      className="mt-0.5"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{svc.name}</span>
                      <span className="block text-slate-500">
                        {svc.jurisdiction?.states?.join(', ') || svc.jurisdiction?.level || 'Unknown jurisdiction'}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </section>

          {!comparison.ok ? (
            <p
              role="status"
              aria-live="polite"
              className="rounded-xl border border-slate-200 bg-slate-50 p-5 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              {comparison.message}
            </p>
          ) : (
            <div className="space-y-6">
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900">
                <table className="w-full min-w-[600px] border-collapse text-left text-xs sm:text-sm">
                  <caption className="sr-only">
                    Side-by-side comparison of verified service requirements across jurisdictions
                  </caption>
                  <thead className="bg-slate-100 dark:bg-slate-800">
                    <tr>
                      <th scope="col" className="p-3 font-semibold">Field</th>
                      {comparison.columns.map((col) => (
                        <th key={col.id} scope="col" className="p-3 font-semibold">
                          <Link
                            to={`/services/${col.id}`}
                            className="text-blue-700 hover:underline dark:text-blue-300"
                          >
                            {col.name}
                          </Link>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    <tr>
                      <th scope="row" className="p-3 font-semibold">Jurisdiction</th>
                      {comparison.columns.map((col) => (
                        <td key={col.id} className="p-3">
                          <span className={col.jurisdictionKnown ? '' : 'italic text-amber-800 dark:text-amber-300'}>
                            {col.jurisdictionLabel}
                          </span>
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <th scope="row" className="p-3 font-semibold">Fees</th>
                      {comparison.columns.map((col) => (
                        <td key={col.id} className="p-3">
                          <span className={col.feesKnown ? '' : 'italic text-amber-800 dark:text-amber-300'}>
                            {col.fees}
                          </span>
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <th scope="row" className="p-3 font-semibold">Processing Time</th>
                      {comparison.columns.map((col) => (
                        <td key={col.id} className="p-3">
                          <span className={col.processingTimeKnown ? '' : 'italic text-amber-800 dark:text-amber-300'}>
                            {col.processingTime}
                          </span>
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <th scope="row" className="p-3 font-semibold">Latest Source Date</th>
                      {comparison.columns.map((col) => (
                        <td key={col.id} className="p-3">
                          <span className={col.sourceDateKnown ? '' : 'italic text-amber-800 dark:text-amber-300'}>
                            {col.latestSourceDate}
                          </span>
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <th scope="row" className="p-3 font-semibold">Official Sources</th>
                      {comparison.columns.map((col) => (
                        <td key={col.id} className="p-3">
                          {col.sourceUrls.length === 0 ? (
                            <span className="italic text-amber-800 dark:text-amber-300">
                              No verified source link recorded
                            </span>
                          ) : (
                            <ul className="space-y-1">
                              {col.sourceUrls.map((src) => (
                                <li key={src.url}>
                                  <a
                                    href={src.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="break-all text-xs text-blue-700 underline dark:text-blue-300"
                                  >
                                    {src.name}
                                  </a>
                                </li>
                              ))}
                            </ul>
                          )}
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>

              <section
                aria-labelledby="doc-matrix-heading"
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900"
              >
                <h2 id="doc-matrix-heading" className="text-base font-semibold">
                  Document Requirements Comparison
                </h2>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  Documents are matched on exact wording only; differently worded or missing lists are kept separate rather than assumed equal.
                </p>

                {comparison.documentMatrix.shared.length > 0 && (
                  <div className="mt-4">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
                      Shared Across Compared Lists ({comparison.documentMatrix.shared.length})
                    </h3>
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
                      {comparison.documentMatrix.shared.map((row) => (
                        <li key={row.id}>{row.label}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {comparison.documentMatrix.partial.length > 0 && (
                  <div className="mt-4">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                      Jurisdiction-Specific or Differently Worded ({comparison.documentMatrix.partial.length})
                    </h3>
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
                      {comparison.documentMatrix.partial.map((row) => (
                        <li key={row.id}>
                          <span>{row.label}</span>{' '}
                          <span className="text-slate-500">
                            ({row.entries.map((e) => e.serviceName).join(', ')})
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {comparison.documentMatrix.withoutList.length > 0 && (
                  <p className="mt-4 text-xs italic text-amber-800 dark:text-amber-300">
                    No verified document list recorded for:{' '}
                    {comparison.documentMatrix.withoutList.map((s) => s.name).join(', ')}.
                  </p>
                )}
              </section>
            </div>
          )}
        </>
      )}
    </main>
  );
}

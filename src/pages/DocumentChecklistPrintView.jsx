import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { MOCK_SERVICES } from '../data/services';
import { buildSanitizedPrintChecklist } from '../services/documentChecklistPrintService';
import './DocumentChecklistPrintView.css';

export default function DocumentChecklistPrintView({ initialService = null, initialSelectedDocs = null }) {
  const params = useParams();
  const [searchParams] = useSearchParams();

  const routeServiceId = params?.id || searchParams.get('service') || '';
  const defaultService =
    initialService ||
    MOCK_SERVICES.find((s) => s.id === routeServiceId) ||
    MOCK_SERVICES[0] ||
    null;

  const [selectedServiceId, setSelectedServiceId] = useState(defaultService?.id || '');

  const activeService = useMemo(() => {
    if (initialService) return initialService;
    return MOCK_SERVICES.find((s) => s.id === selectedServiceId) || defaultService;
  }, [initialService, selectedServiceId, defaultService]);

  const queryItems = useMemo(() => {
    if (Array.isArray(initialSelectedDocs)) return initialSelectedDocs;
    const raw = searchParams.get('items');
    if (!raw) return null;
    return raw
      .split('||')
      .map((item) => item.trim())
      .filter(Boolean);
  }, [initialSelectedDocs, searchParams]);

  const [excludedDocs, setExcludedDocs] = useState(() => new Set());
  const [printNotice, setPrintNotice] = useState('');

  function handlePrint() {
    try {
      if (typeof window !== 'undefined' && typeof window.print === 'function') {
        window.print();
        setPrintNotice('Print dialog opened.');
        return;
      }
    } catch {
      // Fall through to manual print guidance
    }
    setPrintNotice('Automatic print dialog is unavailable. Press Ctrl+P (or Cmd+P) to print this checklist.');
  }

  const allServiceDocs = useMemo(
    () => (Array.isArray(activeService?.documents) ? activeService.documents : []),
    [activeService]
  );

  const selectedDocuments = useMemo(() => {
    if (queryItems) return queryItems;
    return allServiceDocs.filter((doc) => !excludedDocs.has(doc));
  }, [queryItems, allServiceDocs, excludedDocs]);

  const checklist = useMemo(
    () => buildSanitizedPrintChecklist(activeService, selectedDocuments),
    [activeService, selectedDocuments]
  );

  function handleServiceChange(nextId) {
    setSelectedServiceId(nextId);
    setExcludedDocs(new Set());
  }

  function toggleDocument(docLabel) {
    setExcludedDocs((prev) => {
      const next = new Set(prev);
      if (next.has(docLabel)) {
        next.delete(docLabel);
      } else {
        next.add(docLabel);
      }
      return next;
    });
  }

  return (
    <main className="mx-auto max-w-3xl px-4 py-6 text-slate-900 dark:text-slate-100">
      <section
        aria-label="Checklist print controls"
        className="checklist-print-controls print:hidden mb-6 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Print Preparation Controls</h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Select public service requirements to include. Account details and personal notes are never printed.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {activeService?.id && (
              <Link
                to={`/services/${activeService.id}`}
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
              >
                Back to Service
              </Link>
            )}
            <button
              type="button"
              onClick={handlePrint}
              className="rounded-md bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              Print Checklist
            </button>
          </div>
        </div>
        {printNotice && (
          <p role="status" aria-live="polite" className="mt-2 text-xs text-slate-700 dark:text-slate-300">
            {printNotice}
          </p>
        )}

        {!initialService && MOCK_SERVICES.length > 0 && (
          <div className="mt-4">
            <label htmlFor="print-service-select" className="block text-xs font-medium">
              Civic Service
            </label>
            <select
              id="print-service-select"
              value={activeService?.id || ''}
              onChange={(e) => handleServiceChange(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-800"
            >
              {MOCK_SERVICES.map((svc) => (
                <option key={svc.id} value={svc.id}>
                  {svc.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {!queryItems && allServiceDocs.length > 0 && (
          <fieldset className="mt-4">
            <legend className="text-xs font-medium">Include Requirements in Printout</legend>
            <div className="mt-2 space-y-1.5">
              {allServiceDocs.map((doc) => (
                <label key={doc} className="flex items-start gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={!excludedDocs.has(doc)}
                    onChange={() => toggleDocument(doc)}
                    className="mt-0.5"
                  />
                  <span>{doc}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
      </section>

      {checklist ? (
        <article className="checklist-print-sheet rounded-xl border border-slate-300 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-950 sm:p-8">
          <header className="border-b border-slate-200 pb-4 dark:border-slate-800">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
              Civic Help Setu · Public Document Checklist
            </p>
            <h1 className="mt-1 text-2xl font-bold">{checklist.serviceName}</h1>
            <dl className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
              <div>
                <dt className="font-semibold text-slate-600 dark:text-slate-400">Jurisdiction</dt>
                <dd>{checklist.jurisdictionLabel}</dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-600 dark:text-slate-400">Last Reviewed / Verified</dt>
                <dd>{checklist.reviewDate || 'Not dated — verify with official portal'}</dd>
              </div>
              {checklist.department && (
                <div className="sm:col-span-2">
                  <dt className="font-semibold text-slate-600 dark:text-slate-400">Department / Authority</dt>
                  <dd>{checklist.department}</dd>
                </div>
              )}
            </dl>
          </header>

          <div
            role="note"
            className="checklist-print-reminder mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-200"
          >
            <strong>Reminder:</strong> {checklist.verificationReminder} This printout contains only selected public guidance and excludes account or personal data.
          </div>

          <section aria-labelledby="print-docs-heading" className="mt-6">
            <h2 id="print-docs-heading" className="text-base font-semibold">
              Selected Document Requirements ({checklist.items.length})
            </h2>
            {checklist.items.length === 0 ? (
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                No requirements selected. Select at least one requirement above or check the official source.
              </p>
            ) : (
              <ol className="mt-3 space-y-2.5">
                {checklist.items.map((item) => (
                  <li
                    key={`${item.order}-${item.label}`}
                    className="checklist-print-item flex items-start gap-3 rounded-md border border-slate-200 p-3 text-sm dark:border-slate-800"
                  >
                    <span
                      aria-hidden="true"
                      className="mt-0.5 inline-block h-4 w-4 shrink-0 rounded-sm border border-slate-500"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-medium leading-snug">
                        {item.order}. {item.label}
                      </p>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                        Type: {item.requirementType}
                        {item.condition ? ` · Condition: ${item.condition}` : ''}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section aria-labelledby="print-sources-heading" className="mt-6 border-t border-slate-200 pt-4 dark:border-slate-800">
            <h2 id="print-sources-heading" className="text-base font-semibold">
              Official Source Links
            </h2>
            {checklist.officialSources.length === 0 ? (
              <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
                No official source URL recorded. Confirm with the local civic office.
              </p>
            ) : (
              <ul className="mt-2 space-y-2">
                {checklist.officialSources.map((src) => (
                  <li
                    key={src.url}
                    className="checklist-print-source rounded border border-slate-200 p-2.5 text-xs dark:border-slate-800"
                  >
                    <div className="font-semibold">{src.name}</div>
                    <a
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="checklist-print-url mt-0.5 block break-all text-blue-700 underline dark:text-blue-300"
                    >
                      {src.url}
                    </a>
                    {src.lastVerified && (
                      <div className="mt-0.5 text-slate-500">Verified: {src.lastVerified}</div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </article>
      ) : (
        <p className="text-sm text-slate-600 dark:text-slate-400">
          No service selected for printing.
        </p>
      )}
    </main>
  );
}

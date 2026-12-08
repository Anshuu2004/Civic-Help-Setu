import { AlertTriangle, Loader2, RefreshCw, RotateCcw } from 'lucide-react';
import DirectoryEmptyState from './DirectoryEmptyState';

export default function DirectoryStatePanel({
  status = 'empty',
  errorMessage = '',
  searchQuery = '',
  activeCategory = 'All',
  hasActiveFilters = false,
  totalServices = 0,
  onReset,
  onClearSearch,
  onRetry
}) {
  if (status === 'loading') {
    return (
      <section
        role="status"
        aria-live="polite"
        aria-busy="true"
        className="mx-auto my-6 max-w-2xl rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-7 w-7 animate-spin text-blue-600" aria-hidden="true" />
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Loading Civic Service Directory
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Fetching public service guides and eligibility summaries. Please wait.
          </p>
        </div>
      </section>
    );
  }

  if (status === 'error') {
    return (
      <section
        role="alert"
        aria-live="assertive"
        className="mx-auto my-6 max-w-2xl rounded-xl border border-rose-300 bg-rose-50 p-6 shadow-sm dark:border-rose-700 dark:bg-rose-950/40"
      >
        <div className="flex flex-col items-start gap-3 sm:flex-row">
          <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-rose-700 dark:text-rose-300" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold text-rose-950 dark:text-rose-100">
              Service Directory Data Temporarily Unavailable
            </h2>
            <p className="mt-1 text-sm text-rose-900 dark:text-rose-200">
              {errorMessage || 'We could not load the civic service catalog right now. This is a data-loading issue — it does not mean no government services exist.'}
            </p>
            <p className="mt-2 text-xs text-rose-800 dark:text-rose-300">
              Next steps: retry loading the directory below, or check official state/national portals directly if the issue persists.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="inline-flex items-center gap-2 rounded-md bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800 focus:outline-none focus:ring-2 focus:ring-rose-500"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Retry Loading Directory</span>
                </button>
              )}
              {hasActiveFilters && onReset && (
                <button
                  type="button"
                  onClick={onReset}
                  className="inline-flex items-center gap-2 rounded-md border border-rose-300 bg-white px-4 py-2 text-xs font-semibold text-rose-900 hover:bg-rose-100 focus:outline-none focus:ring-2 focus:ring-rose-500 dark:border-rose-600 dark:bg-slate-900 dark:text-rose-100"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reset Filters</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <div role="status" aria-live="polite" className="space-y-4">
      <DirectoryEmptyState
        searchQuery={searchQuery}
        activeCategory={activeCategory}
        hasActiveFilters={hasActiveFilters}
        totalServices={totalServices}
        onReset={onReset}
        onClearSearch={onClearSearch}
      />
      <p className="mx-auto max-w-2xl rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-center text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
        Note: Zero matching entries in this directory view does not mean an official government service does not exist. Try resetting filters or checking your local civic office.
      </p>
    </div>
  );
}

import { useMemo, useState } from 'react';
import {
  CHANGE_HISTORY_RETENTION_DAYS,
  authorizeChangeSummaryActor,
  computePublicServiceDiff
} from '../services/contentChangeSummaryService';

const SAMPLE_PREVIOUS_RECORD = {
  name: 'Birth Certificate',
  fees: 'Normal registration within 21 days: free.',
  lastReviewedAt: '2026-10-01',
  officialSources: [
    { name: 'CRSTN Portal', url: 'https://www.crstn.org/birth_death_tn/crs', lastVerified: '2026-10-01' }
  ]
};

const SAMPLE_CURRENT_RECORD = {
  name: 'Birth Certificate',
  fees: 'Normal registration within 21 days: free. Rule 9(1) delayed fee: ₹100.',
  lastReviewedAt: '2026-11-05',
  processingTime: '30-day statutory window',
  officialSources: [
    { name: 'CRSTN Portal', url: 'https://www.crstn.org/birth_death_tn/crs', lastVerified: '2026-11-05' }
  ]
};

function formatDiffValue(val) {
  if (val === null || val === undefined) return '—';
  if (typeof val === 'string') return val;
  return JSON.stringify(val, null, 2);
}

export default function ContentChangeSummaryWorkspace({
  actor = { id: 'maintainer-preview', role: 'maintainer' },
  previousRecord = SAMPLE_PREVIOUS_RECORD,
  currentRecord = SAMPLE_CURRENT_RECORD,
  changedBy = null
}) {
  const [filterType, setFilterType] = useState('ALL');
  const auth = authorizeChangeSummaryActor(actor, 'read');

  const changes = useMemo(() => {
    if (!auth.allowed) return [];
    const diff = computePublicServiceDiff(previousRecord, currentRecord);
    if (filterType === 'SOURCE_REVIEW') {
      return diff.filter((item) => item.isSourceOrReviewChange);
    }
    if (filterType === 'ALL') return diff;
    return diff.filter((item) => item.changeType === filterType);
  }, [auth.allowed, previousRecord, currentRecord, filterType]);

  if (!auth.allowed) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-8">
        <div
          role="alert"
          className="rounded-xl border border-rose-300 bg-rose-50 p-5 text-sm text-rose-900 dark:border-rose-700 dark:bg-rose-950/40 dark:text-rose-200"
        >
          <h1 className="text-lg font-bold">Maintainer Access Required</h1>
          <p className="mt-1">{auth.message}</p>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 text-slate-900 dark:text-slate-100">
      <header className="mb-6">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
          Maintainer Audit Workspace
        </p>
        <h1 className="mt-1 text-2xl font-bold">Civic Service Content Change Summary</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Field-level before/after diff for public service guidance, including official sources and review dates.
          Personal data is excluded; entries are retained for {CHANGE_HISTORY_RETENTION_DAYS} days.
        </p>
        {changedBy && (
          <p className="mt-2 text-xs text-slate-500">
            Recorded actor (audit-policy permitted): {changedBy.actorId} ({changedBy.role})
          </p>
        )}
      </header>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <label htmlFor="change-filter-select" className="text-xs font-semibold">
            Filter changes:
          </label>
          <select
            id="change-filter-select"
            value={filterType}
            onChange={(e) => setFilterType(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-800"
          >
            <option value="ALL">All changed fields</option>
            <option value="SOURCE_REVIEW">Source &amp; review-date changes only</option>
            <option value="ADDED">Added fields</option>
            <option value="MODIFIED">Modified fields</option>
            <option value="REMOVED">Removed fields</option>
          </select>
        </div>
        <span role="status" aria-live="polite" className="text-xs text-slate-600 dark:text-slate-400">
          Showing {changes.length} changed {changes.length === 1 ? 'field' : 'fields'}
        </span>
      </div>

      {changes.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-slate-50 p-5 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
          No matching public field changes found.
        </p>
      ) : (
        <div className="space-y-3">
          {changes.map((item) => (
            <article
              key={item.field}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-mono text-sm font-semibold">{item.field}</h2>
                <div className="flex items-center gap-2">
                  {item.isSourceOrReviewChange && (
                    <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">
                      Source / Review Metadata
                    </span>
                  )}
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                    {item.changeType}
                  </span>
                </div>
              </div>

              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-3 dark:border-rose-900 dark:bg-rose-950/30">
                  <p className="text-xs font-semibold text-rose-800 dark:text-rose-300">Previous</p>
                  <pre className="mt-1 whitespace-pre-wrap break-words font-mono text-xs">
                    {formatDiffValue(item.previousValue)}
                  </pre>
                </div>
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 dark:border-emerald-900 dark:bg-emerald-950/30">
                  <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">Current</p>
                  <pre className="mt-1 whitespace-pre-wrap break-words font-mono text-xs">
                    {formatDiffValue(item.currentValue)}
                  </pre>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
